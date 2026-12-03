import { NextRequest, NextResponse } from 'next/server'
import crypto from 'node:crypto'
import { db } from '@/lib/db'
import { sendPushToUser } from '@/lib/push'
import { globalCooldown } from '@/lib/ratelimit'
import { sendSystemMail } from '@/lib/mailer'
import { jitsiMeetLink } from '@/lib/meet'
import { inviteEmail, meetingWhen } from '@/lib/meeting'

// POST /api/capture — the ads landing page's lead door. Public (no auth):
// this is where a Meta/Google campaign sends a person who just filled in the
// form on the capture page. The lead lands straight in the campaign member's
// pool, stamped with TODAY as the moment of intent — the freshness the free
// sources can never guarantee (Kabir wave-1 feedback: "bring on leads from
// today that are interested").
//
// Body: { c: campaign token, name, phone?, email?, need, consent: true, hp? }
// Laws:
//   - Token = targeting: only campaigns HQ registered can capture. The token
//     maps to ONE member whose pool receives the lead. Unknown token = a
//     clean 404-shaped error, indistinguishable from a dead route.
//   - POPIA consent is not optional: consent !== true refuses the row.
//   - Honeypot + per-IP cooldown: a bot hammering the form costs one row and
//     one cooldown tick, nothing more.
//   - Dedupe on (email | phone) inside the target pool: the same person who
//     submits twice absorbs into their first row — no double-call awkwardness.
//   - The member gets the pocket push + the bell dot the moment it lands.

// Campaign registry: token → the member who owns the campaign's leads.
// HQ registers a campaign by adding one line here (env override for
// firefights: CAPTURE_TARGETS_JSON={"token":"member@email"}).
const BUILT_IN_TARGETS: Record<string, string> = {
  // Kabir Sanlam done-for-you, wave ads (the boss-approved ads package prep).
  kbir1: 'wealthykabir@gmail.com',
}

function resolveTarget(token: string): string | null {
  const env = process.env.CAPTURE_TARGETS_JSON?.trim()
  if (env) {
    try {
      const map = JSON.parse(env) as Record<string, string>
      if (map[token]) return String(map[token]).toLowerCase()
    } catch { /* bad env falls through to built-ins */ }
  }
  return BUILT_IN_TARGETS[token] ?? null
}

const NEEDS = [
  'Life cover',
  'Funeral cover',
  'Investments & savings',
  'Retirement planning',
  'Medical aid',
  'Business cover',
  'Not sure — help me choose',
]

// Next weekday 09:00 South African time (UTC+2 year-round, no DST): a fresh
// capture on Friday evening proposes Monday morning, never a weekend slot.
function nextWeekdayMorning(from: Date): Date {
  const d = new Date(from.getTime() + 24 * 60 * 60_000)
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setTime(d.getTime() + 24 * 60 * 60_000)
  d.setUTCHours(7, 0, 0, 0)
  return d
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))

  // Honeypot first: real humans never fill the invisible field.
  const hp = typeof body?.hp === 'string' ? body.hp : ''
  if (hp) return NextResponse.json({ ok: true }) // swallow bots silently

  // Per-IP cooldown (the honest version of what the header comment claimed):
  // one key per source address, so two different humans submitting around the
  // same moment never block each other — only the same one hammering the form.
  const ip = (req.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim()
  const cooldown = globalCooldown(`capture:${ip}`, 5_000)
  if (!cooldown.ran) {
    return NextResponse.json({ error: 'One moment — try again in a few seconds.' }, { status: 429 })
  }

  const token = typeof body?.c === 'string' ? body.c.trim().toLowerCase() : ''
  const targetEmail = token ? resolveTarget(token) : null
  if (!targetEmail) {
    return NextResponse.json({ error: 'This campaign link is not active.' }, { status: 404 })
  }

  const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 80) : ''
  const phone = typeof body?.phone === 'string' ? body.phone.trim().slice(0, 24) : ''
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase().slice(0, 120) : ''
  const needRaw = typeof body?.need === 'string' ? body.need.trim() : ''
  const need = NEEDS.includes(needRaw) ? needRaw : 'Not sure — help me choose'
  const consent = body?.consent === true

  if (name.length < 2) return NextResponse.json({ error: 'Your name helps the adviser greet you properly.' }, { status: 400 })
  if (!phone && !email) return NextResponse.json({ error: 'Leave a phone number or an email so the adviser can reach you.' }, { status: 400 })
  if (phone && !/^[+\d][\d\s()-]{6,23}$/.test(phone)) return NextResponse.json({ error: 'That phone number does not look right.' }, { status: 400 })
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: 'That email address does not look right.' }, { status: 400 })
  if (!consent) return NextResponse.json({ error: 'The adviser can only call you if you tick the contact permission box.' }, { status: 400 })

  const member = await db.user.findUnique({
    where: { email: targetEmail },
    select: { id: true, email: true, name: true, businessName: true },
  })
  if (!member) return NextResponse.json({ error: 'This campaign link is not active.' }, { status: 404 })

  // Dedupe inside the member's own pool: same person twice absorbs quietly.
  const clash = await db.lead.findFirst({
    where: {
      userId: member.id,
      OR: [
        ...(email ? [{ email }] : []),
        ...(phone ? [{ phone }] : []),
      ],
    },
    select: { id: true },
  })
  if (clash) return NextResponse.json({ ok: true, duplicate: true })

  const today = new Date().toISOString().slice(0, 10)
  const lead = await db.lead.create({
    data: {
      userId: member.id,
      company: `${name} (private client)`,
      contactName: name,
      email: email || null,
      phone: phone || null,
      industry: need,
      country: 'South Africa',
      source: 'WEB',
      value: 0,
      notes: `[Ads campaign ${token}] Form submission ${today}. Need: ${need}. POPIA consent: yes. Reach on: ${[phone, email].filter(Boolean).join(' · ')}.`,
    },
    select: { id: true },
  })

  sendPushToUser(member.id, {
    title: 'New campaign lead',
    body: `${name} just asked for help with ${need.toLowerCase()} — contact them today while the intent is hot.`,
    url: '/?view=leads',
    tag: 'capture-lead',
  }).catch(() => {})

  // The Explee lesson (boss, 2026-12-03): the agencies that win don't stop
  // at a captured lead — they propose the meeting in the same breath, and the
  // "email → meeting booked" ratio is the north-star metric. So when the
  // lead left an email, this door opens a PROPOSED meeting on the adviser's
  // calendar for the next weekday morning and the guest confirms or declines
  // with one tap from the invite mail. Phone-only leads stay call-first — no
  // fabricated addresses in the meetings book. A meeting glitch must never
  // eat the lead, so the whole proposal is wrapped and the lead stands alone.
  let meetingProposed = false
  if (email) {
    try {
      const startsAt = nextWeekdayMorning(new Date())
      const meeting = await db.meeting.create({
        data: {
          ownerId: member.id,
          title: `Adviser call — ${name}`,
          memberUserId: member.id,
          memberName: member.name || 'Your adviser',
          memberEmail: member.email,
          memberBusiness: member.businessName || null,
          guestName: name,
          guestEmail: email,
          startsAt,
          endsAt: new Date(startsAt.getTime() + 45 * 60_000),
          meetLink: jitsiMeetLink(`adviser-call-${name}`),
          notes: `[Ads campaign ${token}] Need: ${need}. POPIA consent: yes. Lead id: ${lead.id}. Proposed automatically by the capture door.`,
          confirmToken: crypto.randomBytes(24).toString('hex'),
          invitedAt: new Date(),
        },
      })
      const inv = inviteEmail(meeting)
      sendSystemMail({ to: email, ...inv, mascot: 'calendar' }).catch(() => {})
      sendPushToUser(member.id, {
        title: 'Meeting proposed',
        body: `${name} asked for help with ${need.toLowerCase()} — the invite went out for ${meetingWhen(startsAt)}. Confirm the calendar slot.`,
        url: '/?view=meetings',
        tag: 'capture-meeting',
      }).catch(() => {})
      meetingProposed = true
    } catch {
      // The lead is the paid thing; the meeting is the bonus. Lead already saved.
    }
  }

  return NextResponse.json({ ok: true, id: lead.id, meeting: meetingProposed })
}
