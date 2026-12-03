import { NextRequest, NextResponse } from 'next/server'
import crypto from 'node:crypto'
import { db } from '@/lib/db'
import { getUserId, hashPassword } from '@/lib/auth'
import { isExecUser } from '@/lib/admin'
import { ensureWallet, addCredits } from '@/lib/wallet'
import { getConfig, CONFIG_KEYS } from '@/lib/config'
import { awardXp } from '@/lib/gamification'
import { sendSystemMail } from '@/lib/mailer'
import { jitsiMeetLink } from '@/lib/meet'
import { welcomeEmail, inviteEmail, meetingWhen } from '@/lib/meeting'
import { confirmAndNotify } from '@/lib/meetingConfirm'
import { resolveProject } from '@/lib/workspace'

export const dynamic = 'force-dynamic'

const RESET_TTL_MS = 48 * 60 * 60 * 1000 // the welcome link gets 48 hours, not 30 minutes

function sha256(s: string): string {
  return crypto.createHash('sha256').update(s).digest('hex')
}

function normalizeEmail(v: unknown): string {
  return String(v || '').toLowerCase().trim()
}

// GET /api/meetings, exec sees every facilitated meeting; a member sees the
// ones they are part of (so their own views can surface them later). Every row
// carries its share link token (generated on the spot for meetings set before
// sharing existed) so the owner can copy the /m/<token> link straight out of
// the Meetings card, plus the note count from the shared page.
export async function GET() {
  const userId = await getUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const me = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, role: true, platformAdmin: true },
  })
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const exec = isExecUser(me)
  const meetings = await db.meeting.findMany({
    where: exec ? {} : { memberUserId: me.id },
    orderBy: { createdAt: 'desc' },
    take: 50,
    include: { _count: { select: { comments: true } } },
  })
  // Meetings set before sharing existed get their token on first sight,
  // idempotent, and the token only ever reaches the owner and the parties.
  const rows = await Promise.all(
    meetings.map(async (m) => {
      let shareToken = m.shareToken
      if (!shareToken) {
        shareToken = crypto.randomBytes(16).toString('base64url')
        await db.meeting.update({ where: { id: m.id }, data: { shareToken } }).catch(() => {})
      }
      const { _count, ...rest } = m
      return { ...rest, shareToken, comments: _count.comments }
    }),
  )
  return NextResponse.json({ meetings: rows })
}

// POST /api/meetings, exec only: set a facilitated meeting.
// Creates the member's account when it does not exist yet (with the standard
// welcome credit), sends the welcome email (password link + Google Calendar
// how to), then the proposal email with the one tap confirm link.
export async function POST(req: NextRequest) {
  const userId = await getUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const me = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, role: true, platformAdmin: true },
  })
  if (!me || !isExecUser(me)) {
    return NextResponse.json({ error: 'Exec access required.' }, { status: 403 })
  }

  const body = await req.json().catch(() => ({}))
  const memberName = String(body.memberName || '').trim()
  const memberEmail = normalizeEmail(body.memberEmail)
  const guestEmail = normalizeEmail(body.guestEmail)
  const guestName = String(body.guestName || '').trim() || null
  const memberBusiness = String(body.memberBusiness || '').trim() || null
  const memberPhone = String(body.memberPhone || '').trim() || null
  const memberCity = String(body.memberCity || '').trim() || null
  const memberIndustry = String(body.memberIndustry || '').trim() || null
  const notes = String(body.notes || '').trim() || null
  // A physical venue means the meeting is in person: no Jitsi link is created,
  // and every page and email shows the venue instead of "Online".
  const location = String(body.location || '').trim().slice(0, 200) || null
  // The operator can bring their own meeting link (Zoom, Google Meet, Teams).
  // Real people meet on the tools they already use; the generated backup link
  // exists only when they bring nothing.
  const customLink = /^https?:\/\//i.test(String(body.meetLink || '').trim())
    ? String(body.meetLink).trim().slice(0, 500)
    : null
  let title = String(body.title || '').trim()
  const startsAt = body.startsAt ? new Date(body.startsAt) : null
  const durationMin = Math.min(Math.max(Number(body.durationMin) || 60, 15), 240)

  if (!memberName || !memberEmail.includes('@') || !guestEmail.includes('@')) {
    return NextResponse.json({ error: 'Member name, member email and guest email are required.' }, { status: 400 })
  }
  if (!startsAt || Number.isNaN(startsAt.getTime())) {
    return NextResponse.json({ error: 'A valid date and time is required.' }, { status: 400 })
  }
  if (startsAt.getTime() < Date.now() - 60_000) {
    return NextResponse.json({ error: 'The meeting time is in the past.' }, { status: 400 })
  }
  if (!title) {
    title = `Introduction: ${memberName} and ${guestName || guestEmail}`
  }
  const endsAt = new Date(startsAt.getTime() + durationMin * 60_000)

  // Member account: reuse it when the email already exists, otherwise set one
  // up exactly like a signup would (wallet, welcome credit) minus the session
  //, the operator is creating it, so nobody gets signed in here.
  let member = await db.user.findUnique({ where: { email: memberEmail } })
  let accountCreated = false
  let passwordUrl: string | null = null
  // The welcome the new account actually received, so the email states the
  // real amount (Task 217: never hardcoded copy next to a configured grant).
  let welcomeRands = 99
  if (!member) {
    const tempPassword = crypto.randomBytes(18).toString('base64url')
    member = await db.user.create({
      data: {
        email: memberEmail,
        passwordHash: await hashPassword(tempPassword),
        name: memberName,
        businessName: memberBusiness,
        industry: memberIndustry,
        city: memberCity,
        phone: memberPhone,
        role: 'MEMBER',
      },
    })
    await ensureWallet(member.id)
    const welcomeCents = parseInt(await getConfig(CONFIG_KEYS.WELCOME_CREDIT_CENTS)) || 9900
    if (welcomeCents > 0) {
      await addCredits(member.id, welcomeCents, 'BONUS', `Welcome bonus, R${Math.round(welcomeCents / 100)} in lead credits`)
    }
    welcomeRands = Math.round(welcomeCents / 100)
    await awardXp(member.id, 'SIGNUP', 50, 'Joined HustlePortal').catch(() => {})
    // Direct "choose your password" link (48 hour window), friendlier than
    // asking a brand new member to find the Forgot password button.
    const token = crypto.randomBytes(32).toString('hex')
    await db.user.update({
      where: { id: member.id },
      data: { resetTokenHash: sha256(token), resetTokenExpiry: new Date(Date.now() + RESET_TTL_MS) },
    })
    passwordUrl = `${process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://hustleportal.online'}/reset?token=${token}`
    accountCreated = true
  }

  const meeting = await db.meeting.create({
    data: {
      ownerId: me.id,
      memberUserId: member.id,
      title,
      memberName,
      memberEmail,
      memberBusiness,
      memberPhone,
      guestName,
      guestEmail,
      startsAt,
      endsAt,
      meetLink: customLink || (location ? null : jitsiMeetLink(title)),
      location,
      confirmToken: crypto.randomBytes(24).toString('hex'),
      shareToken: crypto.randomBytes(16).toString('base64url'),
      notes,
      invitedAt: new Date(),
    },
  })

  // Welcome email goes only to a brand new account; the invite goes always.
  let welcomeError: string | null = null
  if (accountCreated) {
    const w = welcomeEmail({
      memberName,
      memberBusiness,
      passwordUrl: passwordUrl as string,
      proposedWhen: meetingWhen(startsAt),
      welcomeRands,
    })
    const sent = await sendSystemMail({ to: memberEmail, ...w, mascot: 'wave' })
    if (!sent.ok) welcomeError = sent.error || 'Welcome email failed'
  }
  const inv = inviteEmail(meeting)
  const invite = await sendSystemMail({ to: memberEmail, ...inv, mascot: 'calendar' })

  return NextResponse.json(
    {
      meeting,
      accountCreated,
      welcomeSent: accountCreated && !welcomeError,
      welcomeError,
      inviteSent: invite.ok,
      inviteError: invite.ok ? null : invite.error,
    },
    { status: 201 },
  )
}

// PATCH /api/meetings, exec only: reschedule a proposed meeting and/or
// record a confirmation on the member's behalf (she confirmed in person).
// Confirmation runs through the same engine as the member's own one tap, so
// both parties get the identical final-details email with the new time.
export async function PATCH(req: NextRequest) {
  const userId = await getUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const me = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, role: true, platformAdmin: true },
  })
  if (!me || !isExecUser(me)) {
    return NextResponse.json({ error: 'Exec access required.' }, { status: 403 })
  }

  const body = await req.json().catch(() => ({}))
  const id = String(body.id || '').trim()
  if (!id) return NextResponse.json({ error: 'Meeting id is required.' }, { status: 400 })
  const meeting = await db.meeting.findUnique({ where: { id } })
  if (!meeting) return NextResponse.json({ error: 'Meeting not found.' }, { status: 404 })

  let current = meeting

  if (body.startsAt) {
    if (meeting.status !== 'PROPOSED') {
      return NextResponse.json({ error: 'Only a proposed meeting can be rescheduled.' }, { status: 400 })
    }
    const startsAt = new Date(String(body.startsAt))
    if (Number.isNaN(startsAt.getTime())) {
      return NextResponse.json({ error: 'A valid date and time is required.' }, { status: 400 })
    }
    if (startsAt.getTime() < Date.now() - 60_000) {
      return NextResponse.json({ error: 'The meeting time is in the past.' }, { status: 400 })
    }
    // Keep the existing duration unless the operator asks for a new one.
    const durationMin = Math.min(
      Math.max(
        Number(body.durationMin) ||
          (meeting.endsAt
            ? Math.round((meeting.endsAt.getTime() - meeting.startsAt.getTime()) / 60_000)
            : 60),
        15,
      ),
      240,
    )
    const endsAt = new Date(startsAt.getTime() + durationMin * 60_000)
    current = await db.meeting.update({ where: { id }, data: { startsAt, endsAt } })
  }

  if (body.notes !== undefined) {
    const notes = String(body.notes || '').trim() || null
    current = await db.meeting.update({ where: { id }, data: { notes } })
  }

  // Venue fix: set a physical location ("Medispa, 99 Kloof Street") or clear
  // it to fall back to the online join link. The meet link itself can also be
  // replaced or cleared the same way, so the owner can flip a meeting between
  // in person and online without touching the database.
  if (body.location !== undefined) {
    const location = String(body.location || '').trim().slice(0, 200) || null
    current = await db.meeting.update({ where: { id }, data: { location } })
  }

  if (body.meetLink !== undefined) {
    const raw = String(body.meetLink || '').trim()
    const meetLink = raw && /^https?:\/\//.test(raw) ? raw : null
    current = await db.meeting.update({ where: { id }, data: { meetLink } })
  }

  // The B2C bridge (boss, 2026-11-25): guests who came in through the social
  // media booking and meeting links live here on the exec desk — this action
  // feeds one into a member's pipeline as a SOCIAL lead, where the normal
  // follow-up machinery (stages, tasks, campaigns) takes over. Idempotent:
  // the same guest email maps onto the same SOCIAL lead per member.
  if (body.toSocialLead) {
    const targetUserId = String(body.toSocialLead.userId || '').trim()
    if (!targetUserId) return NextResponse.json({ error: 'Pick the member whose pipeline this lead feeds.' }, { status: 400 })
    const member = await db.user.findUnique({ where: { id: targetUserId }, select: { id: true } })
    if (!member) return NextResponse.json({ error: 'That member has no account.' }, { status: 404 })
    const personName = (meeting.guestName || meeting.memberName || '').trim()
    const personEmail = normalizeEmail(meeting.guestEmail || meeting.memberEmail)
    if (!personEmail) return NextResponse.json({ error: 'This meeting has no guest email to feed across.' }, { status: 400 })
    const project = await resolveProject(targetUserId, body.toSocialLead.projectId ?? null)
    const existing = await db.lead.findFirst({
      where: { userId: targetUserId, source: 'SOCIAL', email: { equals: personEmail, mode: 'insensitive' } },
      select: { id: true },
    })
    if (existing) {
      return NextResponse.json({ lead: await db.lead.findUnique({ where: { id: existing.id } }), alreadyFed: true })
    }
    const lead = await db.lead.create({
      data: {
        userId: targetUserId,
        projectId: project.id,
        company: personName || 'Social lead',
        contactName: personName || null,
        email: personEmail,
        phone: meeting.memberPhone || null,
        source: 'SOCIAL',
        stage: 'NEW',
        unlocked: true, // they handed over their details to book — no reveal wall on our own capture
        notes: `B2C social lead, captured from the executive desk. Came in via "${meeting.title}" (${meeting.startsAt.toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' })}), status ${meeting.status}.`,
      },
    })
    return NextResponse.json({ lead, alreadyFed: false }, { status: 201 })
  }

  // The owner's housekeeping: the capture door is public, so stray or spam
  // proposals are possible and must be scrubbable without a database shell.
  // Quiet decline — no party emails, the row just lands DECLINED and drops
  // out of every human count through the noise/status lenses.
  if (body.decline) {
    if (current.status === 'CONFIRMED') {
      return NextResponse.json({ error: 'A confirmed meeting cannot be scrubbed here.' }, { status: 400 })
    }
    current = await db.meeting.update({ where: { id }, data: { status: 'DECLINED' } })
  }

  if (body.confirm) {
    if (current.status === 'DECLINED') {
      return NextResponse.json({ error: 'This meeting was declined.' }, { status: 400 })
    }
    if (current.status === 'CONFIRMED') {
      return NextResponse.json({ meeting: current, alreadyConfirmed: true, emails: null })
    }
    const emails = await confirmAndNotify(current)
    current = (await db.meeting.findUnique({ where: { id } })) || current
    return NextResponse.json({
      meeting: current,
      alreadyConfirmed: false,
      emails: { member: emails.member.ok, guest: emails.guest.ok },
    })
  }

  return NextResponse.json({ meeting: current })
}
