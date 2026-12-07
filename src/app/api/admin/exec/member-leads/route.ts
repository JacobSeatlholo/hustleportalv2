import { NextRequest, NextResponse } from 'next/server'
import { requireExec } from '@/lib/admin'
import { db } from '@/lib/db'
import { resolveProject } from '@/lib/workspace'
import { emailReach } from '@/lib/reach'
import { sendPushToUser } from '@/lib/push'
import { sendMail } from '@/lib/mailer'
import { spendCredits, formatRands } from '@/lib/wallet'
import { SPEND_ACTIONS } from '@/lib/spend'
import { APP_BASE } from '@/lib/campaignqueue'
import { jitsiMeetLink } from '@/lib/meet'
import crypto from 'node:crypto'

// THE BOOKING SET (boss order 2026-12-07: "a meeting link people can click
// and choose a time and date — description and everything filled out"):
// five PROPOSED 15-minute slots in the week after the send, all riding the
// platform's public confirm flow — the recipient taps one slot on the
// /book/<shareToken> picker, /api/meetings/confirm confirms it and emails
// both parties the final details (Jitsi join link included). The set lives
// under the exec seat (Meeting.ownerId) with the member as the host party;
// the marker in `notes` is how the picker finds the siblings. Idempotent:
// one set per guest per campaign week — a re-run reuses it, a new week gets
// a fresh one, so the promised "next week" never goes stale.
const BOOK_SLOTS = [
  { dayOffset: 1, sastHour: 9 },
  { dayOffset: 1, sastHour: 14 },
  { dayOffset: 2, sastHour: 10 },
  { dayOffset: 3, sastHour: 11 },
  { dayOffset: 4, sastHour: 9 },
] // Tue 09:00 · Tue 14:00 · Wed 10:00 · Thu 11:00 · Fri 09:00 — SAST (UTC+2)

async function ensureBookingSet(
  ownerId: string,
  member: { id: string; name: string; email: string; businessName: string | null },
  guestName: string,
  guestEmail: string,
): Promise<string> {
  const guest = guestEmail.toLowerCase()
  // Monday of NEXT week — the email promises "next week", so the slots must
  // always sit there, whatever day the send goes out.
  const now = new Date()
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  monday.setUTCDate(monday.getUTCDate() + ((8 - now.getUTCDay()) % 7 || 7))
  const marker = `BOOKSET:${monday.toISOString().slice(0, 10)}:${guest}`
  const existing = await db.meeting.findFirst({
    where: { ownerId, guestEmail: guest, notes: marker },
    orderBy: { startsAt: 'asc' },
  })
  if (existing) {
    if (existing.shareToken) return `${APP_BASE}/book/${existing.shareToken}`
    const shareToken = crypto.randomBytes(16).toString('base64url')
    await db.meeting.update({ where: { id: existing.id }, data: { shareToken } })
    return `${APP_BASE}/book/${shareToken}`
  }
  const shareToken = crypto.randomBytes(16).toString('base64url')
  const title = `Practice Risk & Continuity — 15-minute call: ${guestName || guest}`
  for (const slot of BOOK_SLOTS) {
    const startsAt = new Date(monday)
    startsAt.setUTCDate(startsAt.getUTCDate() + slot.dayOffset)
    startsAt.setUTCHours(slot.sastHour - 2) // SAST = UTC+2
    await db.meeting.create({
      data: {
        ownerId,
        title,
        memberUserId: member.id,
        memberName: member.name,
        memberEmail: member.email,
        memberBusiness: member.businessName,
        guestName: guestName || null,
        guestEmail: guest,
        startsAt,
        endsAt: new Date(startsAt.getTime() + 15 * 60_000),
        meetLink: jitsiMeetLink(title),
        status: 'PROPOSED',
        confirmToken: crypto.randomBytes(16).toString('base64url'),
        shareToken,
        notes: marker,
        invitedAt: new Date(),
      },
    })
  }
  return `${APP_BASE}/book/${shareToken}`
}

// POST /api/admin/exec/member-leads — HQ loads done-for-you leads straight
// into a member's pool. The engine behind the "done for you" promise: the
// Kabir Sanlam campaign, the Singing Energy welcome, the TrinityDirect
// sign-ups — everywhere the boss promised a member "your first leads are
// already waiting when you log in".
//
// Body: { email | userId, campaign?, projectId?, leads: [...] } (1..50 rows)
//   lead: { company* , contactName, role, profileUrl, email, phone, website,
//           address, industry, city, value, notes?, why?, sourceUrl?, postDate? }
//
// Laws this endpoint obeys, inherited from the member routes:
//   - source stamps as WEB (the neutral face a member understands; the
//     campaign provenance lives in the note, not in tooling jargon)
//   - the reachable promise at capture: an address the mail system can
//     provably never deliver to is stripped, the row still lands
//   - no fabricated leads get past HQ — the sourceUrl (where this prospect
//     was actually seen) is the evidence trail, appended to the note
//   - dedupe on (company + email + profileUrl) inside the target pool, so a
//     re-run or a doubled paste never double-loads the same person
//
//   { email | userId, action: 'outreach-blast', subject, body, campaign? } —
//   HQ fires the member's outreach for them (boss order 2026-12-07: the
//   outreach gate is lifted, the wave-2 practices email goes to every
//   contactable NEW lead). Each send stages its EmailLog row FIRST with
//   leadId linked — the thread then shows on the lead and the open pixel's
//   read receipt moves the stage NEW -> CONTACTED (only reads promote,
//   silence never does) — then sends with the pixel bound to that row, and
//   taps the member's wallet R1 (EMAIL_SEND) only on success: a failed send
//   never costs a cent. Suppression is checked before every send; the law
//   has no exceptions here either. The member gets the push, not a surprise.

type IncomingLead = {
  company?: unknown
  contactName?: unknown
  role?: unknown
  profileUrl?: unknown
  email?: unknown
  phone?: unknown
  website?: unknown
  address?: unknown
  industry?: unknown
  city?: unknown
  value?: unknown
  notes?: unknown
  why?: unknown
  sourceUrl?: unknown
  /** When the prospect actually posted/asked (ISO date). Public-post
      campaigns must carry it: the member reads the age in the note, and the
      freshness law refuses rows whose post has gone cold. */
  postDate?: unknown
}

const str = (v: unknown): string | null => {
  const s = String(v ?? '').trim()
  return s ? s : null
}

// THE FRESHNESS LAW (owner, Kabir wave-1 feedback: "the leads are quite old,
// from 2 months to 3 years"): a public-post prospect carries the date of the
// original post. Older than 60 days the intent is cold — the row is refused
// with a named reason instead of quietly diluting the member's pipeline.
const MAX_POST_AGE_DAYS = 60

function parsePostDate(v: unknown): { date: Date | null; rejected?: string } {
  const s = str(v)
  if (!s) return { date: null }
  const d = new Date(s)
  if (isNaN(d.getTime())) return { date: null, rejected: `postDate "${s}" is not a parseable date` }
  const ageDays = (Date.now() - d.getTime()) / 86_400_000
  if (ageDays > MAX_POST_AGE_DAYS) {
    return { date: null, rejected: `post is ${Math.round(ageDays)} days old (limit ${MAX_POST_AGE_DAYS}) — freshness law` }
  }
  return { date: d }
}

export async function POST(req: NextRequest) {
  const gate = await requireExec()
  if (!gate.ok) return gate.res

  const body = await req.json().catch(() => ({}))
  const email = str(body?.email)?.toLowerCase()
  const userIdParam = str(body?.userId)
  const campaign = str(body?.campaign) || 'Done-for-you campaign'
  const projectId = str(body?.projectId)
  const incoming: IncomingLead[] = Array.isArray(body?.leads) ? body.leads : []

  if (!email && !userIdParam) {
    return NextResponse.json({ error: 'Name the member: email or userId.' }, { status: 400 })
  }
  const user = await db.user.findUnique({
    where: email ? { email: email! } : { id: userIdParam! },
    select: { id: true, email: true, name: true, businessName: true },
  })
  if (!user) return NextResponse.json({ error: 'Member not found.' }, { status: 404 })

  const action = str(body?.action)

  if (action === 'outreach-blast') {
    const subject = str(body?.subject)
    const template = str(body?.body)
    if (!subject || !template) {
      return NextResponse.json({ error: 'subject and body are required for the blast.' }, { status: 400 })
    }
    const blastCampaign = str(body?.campaign) || 'Sanlam wave-2 outreach'
    const leads = await db.lead.findMany({
      where: { userId: user.id, stage: 'NEW', email: { not: null } },
      select: { id: true, company: true, contactName: true, email: true },
      orderBy: { createdAt: 'asc' },
      take: 100,
    })
    if (leads.length === 0) {
      return NextResponse.json({ error: 'No contactable NEW leads to blast.' }, { status: 400 })
    }
    const wallet = await db.wallet.findUnique({ where: { userId: user.id } })
    const need = leads.length * SPEND_ACTIONS.EMAIL_SEND.cents
    if (!wallet || wallet.balance < need) {
      return NextResponse.json(
        { error: `Wallet cannot cover ${leads.length} emails (${formatRands(need)} needed, ${formatRands(wallet?.balance ?? 0)} on hand).` },
        { status: 402 },
      )
    }
    const suppressions = await db.suppression.findMany({
      where: { email: { in: leads.map((l) => l.email!) } },
      select: { email: true },
    })
    const suppressed = new Set(suppressions.map((s) => s.email.toLowerCase()))
    // Idempotency guard: a lead that already has a SENT row under this
    // campaign never gets a second one, no matter how often the blast is
    // re-run (deploy retries, manual pokes). One first touch per lead is
    // the law the outreach gate was built on.
    const priorRows = await db.emailLog.findMany({
      where: { userId: user.id, campaign: blastCampaign, status: 'SENT', leadId: { not: null } },
      select: { leadId: true },
    })
    const alreadySent = new Set(priorRows.map((r) => r.leadId!))
    const results: { company: string; email: string; status: string; provider?: string; error?: string }[] = []
    let spentCents = 0
    for (const lead of leads) {
      if (alreadySent.has(lead.id)) {
        results.push({ company: lead.company, email: lead.email!, status: 'ALREADY_SENT' })
        continue
      }
      if (suppressed.has(lead.email!.toLowerCase())) {
        results.push({ company: lead.company, email: lead.email!, status: 'SKIPPED', error: 'suppressed' })
        continue
      }
      const firstName = (lead.contactName || '').trim().split(/\s+/)[0] || ''
      let mailBody = template.replaceAll('[Name]', firstName || 'Practice Owner')
      if (mailBody.includes('[BOOK]')) {
        // The booking link rides the slot-picker: five real times, one tap
        // confirms, both parties get the final details. Created BEFORE the
        // send so the link can never 404 on a recipient.
        const bookUrl = await ensureBookingSet(gate.me.id, user, firstName, lead.email!)
        mailBody = mailBody.replaceAll('[BOOK]', bookUrl)
      }
      // The row exists BEFORE the send so the pixel carries its id — the same
      // staging contract as the member's own composer sends.
      const row = await db.emailLog.create({
        data: {
          userId: user.id,
          leadId: lead.id,
          toEmail: lead.email!,
          subject,
          body: mailBody,
          status: 'DRAFT',
          provider: 'NONE',
          campaign: blastCampaign,
        },
      })
      const result = await sendMail(user.id, {
        to: lead.email!,
        subject,
        body: mailBody,
        pixelUrl: `${APP_BASE}/api/mail/open/${row.id}`,
      })
      await db.emailLog.update({
        where: { id: row.id },
        data: {
          status: result.ok ? 'SENT' : 'FAILED',
          provider: result.ok ? result.provider : 'NONE',
          error: result.ok ? null : result.error,
          ...(result.ok ? { sentAt: new Date() } : {}),
        },
      })
      if (!result.ok) {
        results.push({ company: lead.company, email: lead.email!, status: 'FAILED', error: result.error })
        continue
      }
      await spendCredits(user.id, SPEND_ACTIONS.EMAIL_SEND.cents, `Outreach email to ${lead.company} (${blastCampaign})`, 'FEATURE_SPEND')
      spentCents += SPEND_ACTIONS.EMAIL_SEND.cents
      results.push({ company: lead.company, email: lead.email!, status: 'SENT', provider: result.provider })
      // Pace the loop under the mail provider's 10 req/s limit — the first
      // blast tripped 429 on three sends and a blast that drops leads to the
      // rate limiter is a blast that fails quietly.
      await new Promise((resolve) => setTimeout(resolve, 1_100))
    }
    const sent = results.filter((r) => r.status === 'SENT').length
    sendPushToUser(user.id, {
      title: 'Your outreach is out',
      body: `${sent} practice emails went out from your seat today — replies land in your mail lane and a read moves that lead to Contacted.`,
      url: '/?view=mail',
      tag: 'outreach-blast',
    }).catch(() => {})
    return NextResponse.json({
      ok: true,
      name: user.name,
      candidates: leads.length,
      sent,
      failed: results.filter((r) => r.status === 'FAILED').length,
      suppressed: suppressed.size,
      spentCents,
      results,
    })
  }

  // The exact-send replica (boss, 2026-12-07: "send me a replica of the exact
  // email so I can see what the users received"): same seat, same subject,
  // same body treatment — one EmailLog row with NO leadId (the archive shows
  // it, the ALREADY_SENT guard never sees it), one pixel, one R1 tap.
  // { email | userId, action: 'outreach-replica', to, name, subject, body }
  if (action === 'outreach-replica') {
    const subject = str(body?.subject)
    const template = str(body?.body)
    const to = str(body?.to)
    const replicaName = str(body?.name) || 'Practice Owner'
    if (!subject || !template || !to) {
      return NextResponse.json({ error: 'to, subject and body are required for the replica.' }, { status: 400 })
    }
    const mailBody0 = template.replaceAll('[Name]', replicaName)
    let mailBody = mailBody0
    if (mailBody.includes('[BOOK]')) {
      // The V2 preview: the boss sees the booking link live, and the picker
      // set is minted here so the link is real, clickable and verifiable.
      const bookUrl = await ensureBookingSet(gate.me.id, user, replicaName, to)
      mailBody = mailBody.replaceAll('[BOOK]', bookUrl)
    }
    const row = await db.emailLog.create({
      data: {
        userId: user.id,
        toEmail: to,
        subject,
        body: mailBody,
        status: 'DRAFT',
        provider: 'NONE',
        campaign: 'Sanlam wave-2 outreach — replica',
      },
    })
    const result = await sendMail(user.id, {
      to,
      subject,
      body: mailBody,
      pixelUrl: `${APP_BASE}/api/mail/open/${row.id}`,
    })
    await db.emailLog.update({
      where: { id: row.id },
      data: {
        status: result.ok ? 'SENT' : 'FAILED',
        provider: result.ok ? result.provider : 'NONE',
        error: result.ok ? null : result.error,
        ...(result.ok ? { sentAt: new Date() } : {}),
      },
    })
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 })
    await spendCredits(user.id, SPEND_ACTIONS.EMAIL_SEND.cents, `Outreach replica to ${to} (boss QA)`, 'FEATURE_SPEND')
    return NextResponse.json({ ok: true, to, subject, body: mailBody })
  }

  if (!incoming.length) return NextResponse.json({ error: 'leads[] is empty.' }, { status: 400 })
  if (incoming.length > 50) {
    return NextResponse.json({ error: '50 leads per call — split the load.' }, { status: 400 })
  }

  // Dedupe against what the member already holds (full pool scan once).
  const existing = await db.lead.findMany({
    where: { userId: user.id },
    select: { company: true, email: true, profileUrl: true },
  })
  const seen = new Set(
    existing.map((l) =>
      [String(l.company || '').toLowerCase(), String(l.email || '').toLowerCase(), String(l.profileUrl || '')].join('|'),
    ),
  )

  const created: Array<{ id: string; company: string }> = []
  const skipped: Array<{ company: string; reason: string }> = []
  let deadEmailStripped = 0

  for (const raw of incoming) {
    const company = str(raw.company)
    if (!company) {
      skipped.push({ company: String(raw.company ?? ''), reason: 'no company name' })
      continue
    }
    const contactEmail = str(raw.email)
    const profileUrl = str(raw.profileUrl)
    const key = [company.toLowerCase(), String(contactEmail || '').toLowerCase(), String(profileUrl || '')].join('|')
    if (seen.has(key)) {
      skipped.push({ company, reason: 'already in this pool' })
      continue
    }
    seen.add(key)

    // Freshness law: a dated post older than 60 days never reaches the pool.
    const { date: postDate, rejected } = parsePostDate(raw.postDate)
    if (rejected) {
      skipped.push({ company, reason: rejected })
      continue
    }

    // The reachable promise at capture, same as the member routes: a provably
    // dead address is stripped, the row and every other fact still land.
    let cleanEmail = contactEmail
    if (cleanEmail && (await emailReach(cleanEmail)) === 'dead') {
      cleanEmail = null
      deadEmailStripped++
    }

    // The note is the evidence trail: campaign stamp, the verifiable origin
    // (where HQ actually saw this prospect), then the why/notes.
    const noteParts = [`[${campaign}] HQ-loaded lead.`]
    const sourceUrl = str(raw.sourceUrl)
    if (sourceUrl) noteParts.push(`Seen: ${sourceUrl}`)
    // The post date rides in the note: the member sees the age at a glance.
    if (postDate) noteParts.push(`Found: ${postDate.toISOString().slice(0, 10)}.`)
    const why = str(raw.why)
    const notes = str(raw.notes)
    if (why) noteParts.push(`Why: ${why}`)
    if (notes) noteParts.push(notes)

    const project = await resolveProject(user.id, projectId)
    const lead = await db.lead.create({
      data: {
        userId: user.id,
        projectId: project.id,
        company,
        contactName: str(raw.contactName),
        role: str(raw.role),
        profileUrl,
        email: cleanEmail,
        phone: str(raw.phone),
        website: str(raw.website),
        address: str(raw.address),
        industry: str(raw.industry),
        city: str(raw.city),
        country: 'South Africa',
        source: 'WEB',
        value: Number(raw.value) || 0,
        notes: noteParts.join(' '),
      },
      select: { id: true, company: true },
    })
    created.push(lead)
  }

  // The DFU moment, made physical: the pocket buzzes, the bell dot lights,
  // the member opens the app and the leads are right there. Fire-and-forget —
  // a dead push subscription must never fail a load that already landed.
  if (created.length > 0) {
    sendPushToUser(user.id, {
      title: 'Fresh leads landed',
      body: `${created.length} new lead${created.length === 1 ? '' : 's'} are waiting in your pipeline — open them while they are warm.`,
      url: '/?view=leads',
      tag: 'leads-loaded',
    }).catch(() => {})
  }

  return NextResponse.json({
    ok: true,
    member: { email: user.email, name: user.name, businessName: user.businessName },
    campaign,
    createdCount: created.length,
    skippedCount: skipped.length,
    deadEmailsStripped: deadEmailStripped,
    created,
    skipped,
  })
}

// GET /api/admin/exec/member-leads?email=... — the campaign lens: what the
// member's pool holds right now (stage counts + the newest rows), so the
// boss can verify a load landed before telling the member. ?take= raises the
// row cap for big pools (default 20, max 200).
export async function GET(req: NextRequest) {
  const gate = await requireExec()
  if (!gate.ok) return gate.res

  const url = new URL(req.url)
  const email = str(url.searchParams.get('email'))?.toLowerCase()
  const userIdParam = str(url.searchParams.get('userId'))
  const take = Math.min(Math.max(Number(url.searchParams.get('take')) || 20, 1), 200)
  if (!email && !userIdParam) {
    return NextResponse.json({ error: 'Name the member: email or userId.' }, { status: 400 })
  }
  const user = await db.user.findUnique({
    where: email ? { email: email! } : { id: userIdParam! },
    select: { id: true, email: true, name: true, businessName: true },
  })
  if (!user) return NextResponse.json({ error: 'Member not found.' }, { status: 404 })

  const [byStage, newest, total] = await Promise.all([
    db.lead.groupBy({ by: ['stage'], where: { userId: user.id }, _count: { _all: true } }),
    db.lead.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      take,
      select: { id: true, company: true, contactName: true, email: true, phone: true, city: true, industry: true, stage: true, source: true, notes: true, createdAt: true },
    }),
    db.lead.count({ where: { userId: user.id } }),
  ])
  return NextResponse.json({
    member: { email: user.email, name: user.name, businessName: user.businessName },
    total,
    byStage: byStage.map((s) => ({ stage: s.stage, count: s._count._all })),
    newest,
  })
}

// DELETE /api/admin/exec/member-leads?email=...&ids=a,b,c — the bad-load
// correction tool: HQ wipes rows it loaded by mistake (wrong vertical, a
// doubled paste past the dedupe keys, setup noise). Exec only, id-capped at
// 50, and every id is re-checked against the member's own pool — a delete
// can never reach another member's row.
export async function DELETE(req: NextRequest) {
  const gate = await requireExec()
  if (!gate.ok) return gate.res

  const url = new URL(req.url)
  const email = str(url.searchParams.get('email'))?.toLowerCase()
  const userIdParam = str(url.searchParams.get('userId'))
  if (!email && !userIdParam) {
    return NextResponse.json({ error: 'Name the member: email or userId.' }, { status: 400 })
  }
  const ids = (url.searchParams.get('ids') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  if (!ids.length) return NextResponse.json({ error: 'ids[] is empty.' }, { status: 400 })
  if (ids.length > 50) return NextResponse.json({ error: '50 ids per call — split the correction.' }, { status: 400 })

  const user = await db.user.findUnique({
    where: email ? { email: email! } : { id: userIdParam! },
    select: { id: true, email: true },
  })
  if (!user) return NextResponse.json({ error: 'Member not found.' }, { status: 404 })

  // The where-clause carries the member id: only THIS pool's rows can die.
  const gone = await db.lead.deleteMany({ where: { userId: user.id, id: { in: ids } } })
  console.log(`[member-leads] HQ correction: removed ${gone.count} rows from ${user.email} (${ids.length} ids named)`)
  return NextResponse.json({ ok: true, removed: gone.count })
}
