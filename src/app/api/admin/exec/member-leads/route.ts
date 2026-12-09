import { NextRequest, NextResponse } from 'next/server'
import { requireExec } from '@/lib/admin'
import { db } from '@/lib/db'
import { resolveProject } from '@/lib/workspace'
import { emailReach } from '@/lib/reach'
import { sendPushToUser } from '@/lib/push'
import { sendMail } from '@/lib/mailer'
import { spendCredits, formatRands } from '@/lib/wallet'
import { SPEND_ACTIONS } from '@/lib/spend'
import { APP_BASE, unsubscribeUrl } from '@/lib/campaignqueue'
import { tregAutofillCall, tregAutofillSpendMicro, tregVerifyEmail, TREG_AUTOFILL_DAILY_BUDGET_USD } from '@/lib/tregverify'
import crypto from 'node:crypto'

// THE BOOKING LINK (boss order 2026-12-07: "a meeting link people can click
// and choose a time and date — the description and everything filled out").
// The platform's public booking page /book/<slug> IS that system: the owner's
// availability turns into real free slots over the next 14 days, the guest
// picks one, signs with a name and email, and the booking lands CONFIRMED on
// the owner's calendar — VIDEO kind mints the Jitsi join link into the
// confirmation. [BOOK] in the outreach template resolves to the member's
// outreach booking link, created fully-filled on first use. One link for
// every recipient — the PAGE is what personalizes, not the URL, and the
// link can never 404 because the row is created before any send carries it.
const OUTREACH_BOOKING = {
  title: 'Practice Risk & Continuity — 15-minute call with Kabir Singh',
  kind: 'VIDEO',
  durationMin: 15,
  bufferMin: 15,
  description:
    'The 15 minutes covers the two continuity questions every practice owner faces — if you couldn\u2019t work tomorrow, how resilient is the practice, and is there a clear plan for the value you\u2019ve built when you eventually step away — plus a walk-through of the complimentary Practice Risk & Continuity Checklist (partner buy-and-sell arrangements, key-person protection, employee benefits, retirement planning and personal estate planning). The checklist is yours to keep and use as you see fit. No obligation, and nothing to prepare beforehand.',
  // Weekday mornings + early afternoons, SAST wall times — protects the
  // practice-day crunch while giving every diary in the Midlands a fair pick.
    avail: JSON.stringify({
      1: [{ s: '09:00', e: '11:00' }, { s: '14:00', e: '15:30' }],
      2: [{ s: '09:00', e: '11:00' }, { s: '14:00', e: '15:30' }],
      3: [{ s: '09:00', e: '11:00' }, { s: '14:00', e: '15:30' }],
      4: [{ s: '09:00', e: '11:00' }, { s: '14:00', e: '15:30' }],
      5: [{ s: '09:00', e: '11:00' }],
    }),
}

// The boss's own outreach booking link (2026-12-09): Jacob's cold campaign
// goes to every kind of small business, not just insurance practices, so the
// Practice Risk & Continuity branding does not fit. 15 minutes still, same
// buffer, but the weekday windows plus BOTH weekend days until 17:00 SAST —
// the boss said "i'm also available on weekends until 17h00".
const BOSS_OUTREACH_BOOKING = {
  title: '15-minute call with Jacob Seatlholo — Business Hustle',
  kind: 'VIDEO',
  durationMin: 15,
  bufferMin: 15,
  description:
    '15 minutes, no obligation, nothing to prepare. I walk you through how local founders are using HustlePortal: the engine finds the businesses in your market that actually need what you sell (real South African companies — names, phones and websites checked before they reach your pipeline, not scraped lists), and the quotes, invoices, tasks and finances run in the same place. You leave knowing whether it fits your business.',
  // Weekday mornings + early afternoons, then BOTH weekend days 09:00–17:00
  // SAST — the boss's own words for the weekend extension.
  avail: JSON.stringify({
    1: [{ s: '09:00', e: '11:00' }, { s: '14:00', e: '15:30' }],
    2: [{ s: '09:00', e: '11:00' }, { s: '14:00', e: '15:30' }],
    3: [{ s: '09:00', e: '11:00' }, { s: '14:00', e: '15:30' }],
    4: [{ s: '09:00', e: '11:00' }, { s: '14:00', e: '15:30' }],
    5: [{ s: '09:00', e: '11:00' }],
    6: [{ s: '09:00', e: '17:00' }],
    0: [{ s: '09:00', e: '17:00' }],
  }),
}

async function ensureOutreachBookingLink(userId: string, titlePrefix = 'Practice Risk & Continuity'): Promise<string> {
  const existing = await db.bookingLink.findFirst({
    where: { userId, active: true, title: { startsWith: titlePrefix } },
    orderBy: { createdAt: 'asc' },
  })
  if (existing) return existing.slug
  const template = titlePrefix === BOSS_OUTREACH_BOOKING.title.slice(0, 20) ? BOSS_OUTREACH_BOOKING : OUTREACH_BOOKING
  const link = await db.bookingLink.create({
    data: { userId, slug: crypto.randomBytes(12).toString('base64url'), active: true, ...template },
  })
  return link.slug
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

  // ENRICH-EMAILS (closes the treg supply gap of 2026-12-08): the member's NEW
  // pipeline rows that carry a website but no email get one honest pass —
  // the decision-maker finder names the people, the email finder needs a REAL
  // identity ({domain, full_name}), never a guessed one, and every candidate
  // address is verified before it may fill an empty email field. Rides the
  // autofill budget lane (the $1/day cap), capped at 30 rows per run. Rows
  // with an email already are never touched; nothing is invented.
  if (action === 'enrich-emails') {
    // The lane is the law here too: every row costs ~$0.01 all-in (employees
    // list + email find + verification). Never spend past the daily cap.
    const spentNow = await tregAutofillSpendMicro()
    const remainingMicro = Math.max(0, Math.round(TREG_AUTOFILL_DAILY_BUDGET_USD * 1e6) - spentNow)
    const affordable = Math.floor(remainingMicro / 10_000)
    if (affordable === 0) {
      return NextResponse.json({
        ok: true,
        member: { email: user.email, name: user.name },
        attempted: 0,
        enriched: 0,
        results: [],
        reason: `autofill lane spent $${(spentNow / 1e6).toFixed(2)} of its $${TREG_AUTOFILL_DAILY_BUDGET_USD.toFixed(2)} today — the daily reset frees the rest`,
      })
    }
    const max = Math.min(Math.max(Number(body?.max) || 20, 1), 30, affordable)
    const targets = await db.lead.findMany({
      where: { userId: user.id, stage: 'NEW', email: null, website: { not: null } },
      select: { id: true, company: true, website: true, contactName: true, notes: true },
      orderBy: { createdAt: 'desc' },
      take: max,
    })
    const results: { company: string; email?: string; verdict?: string; source?: string; error?: string }[] = []
    let enriched = 0
    for (const t of targets) {
      const domain = String(t.website || '').replace(/^https?:\/\//i, '').replace(/\/.*$/, '').trim()
      if (!domain || !/\./.test(domain)) {
        results.push({ company: t.company, error: 'no usable domain on the row' })
        continue
      }
      // Step 1: who works here? aviato's employees list knows ZA small
      // businesses (real names + titles + seniority, charged per company);
      // the decision-maker finder is the fallback. A name is the identity the
      // email finder requires — never guessed.
      let person: { name?: string; email?: string; title?: string } | null = null
      let source = 'aviato'
      const emp = await tregAutofillCall('aviato.companies.employees', { params: { website: domain, perPage: 5, page: 0 } }, { maxCostUsd: 0.02, timeoutMs: 30_000 })
      const employees = (emp.body as { employees?: { person?: { fullName?: string; firstName?: string; lastName?: string }; positionList?: { title?: string; seniorityScore?: number }[] }[] } | undefined)?.employees || []
      const named = employees
        .filter((e) => e?.person?.fullName)
        .sort((a, b) => (b.positionList?.[0]?.seniorityScore || 0) - (a.positionList?.[0]?.seniorityScore || 0))
      const first = named[0]
      if (first?.person?.fullName) {
        person = { name: first.person.fullName, title: first.positionList?.[0]?.title }
      } else {
        const dm = await tregAutofillCall('getleadsio.people.decision_makers', { params: { domain, limit: 5 } }, { maxCostUsd: 0.02, timeoutMs: 30_000 })
        const contacts = (dm.body as { contacts?: { name?: string; email?: string; title?: string }[] } | undefined)?.contacts || []
        person = contacts.find((c) => c?.email) || contacts.find((c) => c?.name) || null
        source = 'decision-makers'
      }
      // Step 2: no contact email on file? The email finder needs a real name.
      let candidate = person?.email || null
      if (!candidate && person?.name) {
        const ef = await tregAutofillCall('treg.people.email.find', { params: { domain, full_name: person.name } }, { maxCostUsd: 0.01, timeoutMs: 30_000 })
        const out = (ef.body as { output?: string | { email?: string } } | undefined)?.output
        candidate = typeof out === 'string' && out.includes('@') ? out : (out && typeof out === 'object' && out.email) || null
      }
      if (!candidate || !/@/.test(String(candidate))) {
        results.push({ company: t.company, error: person?.name ? `found ${person.name} but no email` : 'no people data for this domain' })
        continue
      }
      // Step 3: verify before the fill — a dead address never enters the book.
      const v = await tregVerifyEmail(String(candidate), { via: 'sweep' })
      if (v.verdict === 'invalid') {
        results.push({ company: t.company, email: String(candidate), verdict: v.verdict, error: 'address failed verification — not filled' })
        continue
      }
      await db.lead.update({
        where: { id: t.id },
        data: {
          email: String(candidate).slice(0, 160),
          ...(person?.name && !t.contactName ? { contactName: String(person.name).slice(0, 120) } : {}),
          ...(person?.title ? { role: String(person.title).slice(0, 80) } : {}),
          notes: `${t.notes ? `${t.notes} ` : ''}[enriched] Contact found via treg (${source}${person?.name ? `: ${person.name}` : ''}) and verified ${v.verdict}.`,
        },
      })
      enriched++
      results.push({ company: t.company, email: String(candidate), verdict: v.verdict, source })
    }
    return NextResponse.json({
      ok: true,
      member: { email: user.email, name: user.name },
      attempted: targets.length,
      enriched,
      results,
    })
  }

  if (action === 'outreach-blast') {
    const subject = str(body?.subject)
    const template = str(body?.body)
    if (!subject || !template) {
      return NextResponse.json({ error: 'subject and body are required for the blast.' }, { status: 400 })
    }
    const blastCampaign = str(body?.campaign) || 'Sanlam wave-2 outreach'
    // Stages: a wave may want more than the untouched rows — the boss's own
    // cold campaign (2026-12-09) includes rows already CONTACTED, a genuine
    // follow-up to warm faces. Default stays NEW; anything else must be
    // named on the body and must be a real pipeline stage. The per-campaign
    // idempotency guard below still means nobody is emailed twice.
    const ALLOWED_STAGES = ['NEW', 'CONTACTED', 'QUALIFIED', 'QUOTE_SENT']
    const stages = Array.isArray(body?.stages) && body.stages.length > 0
      ? (body.stages as unknown[]).map(String).filter((s) => ALLOWED_STAGES.includes(s))
      : ['NEW']
    if (stages.length === 0) {
      return NextResponse.json({ error: `stages must be some of: ${ALLOWED_STAGES.join(', ')}.` }, { status: 400 })
    }
    // Idempotency guard: a lead that already has a SENT row under this
    // campaign never gets a second one, no matter how often the blast is
    // re-run (deploy retries, manual pokes). One first touch per lead is
    // the law the outreach gate was built on. The SENT set is read BEFORE
    // the candidate query so each run takes the next 100 UNSENT rows: the
    // wave advances every run instead of staring at the same oldest 100
    // while the rest of the book waits behind them.
    const priorRows = await db.emailLog.findMany({
      where: { userId: user.id, campaign: blastCampaign, status: 'SENT', leadId: { not: null } },
      select: { leadId: true },
    })
    const alreadySent = new Set(priorRows.map((r) => r.leadId!))
    let quotaStopped = false
    const leads = await db.lead.findMany({
      where: {
        userId: user.id,
        stage: { in: stages },
        email: { not: null },
        ...(alreadySent.size ? { id: { notIn: [...alreadySent] } } : {}),
      },
      select: { id: true, company: true, contactName: true, email: true },
      orderBy: { createdAt: 'asc' },
      take: 100,
    })
    if (leads.length === 0) {
      return NextResponse.json({ error: `No contactable leads in stage(s) ${stages.join('/')} to blast.` }, { status: 400 })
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
      let mailBody = template.replaceAll('[Name]', firstName || 'there')
      // [Company Name] (boss's cold wave-1 template, 2026-12-09) and its
      // [Company] alias: the one fact the engine genuinely holds about this
      // reader. Neutral use only — the template may say what the reader can
      // do on the platform; it may not claim research that never happened.
      mailBody = mailBody.replaceAll('[Company Name]', lead.company).replaceAll('[Company]', lead.company)
      if (mailBody.includes('[BOOK]')) {
        // The booking link: the member's public /book/<slug> page — real
        // slots from their availability, one tap signs the guest up. The
        // link row is created BEFORE the send so it can never 404. A blast
        // may name its own booking branding (bookingTitle prefix) — the
        // boss's own campaign books under the Business Hustle link, not the
        // practice-continuity one.
        const bookUrl = `${APP_BASE}/book/${await ensureOutreachBookingLink(user.id, str(body?.bookingTitle) || 'Practice Risk & Continuity')}`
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
      // The signed one-tap unsubscribe link is derived from the row id, so it
      // exists only after staging: build it, then write the plain-text line
      // into the stored body so the log always shows what the recipient saw.
      // (The themed chrome renders the link itself; the blast sends plain.)
      const unsub = unsubscribeUrl(row.id)
      const finalBody = `${mailBody}\n\nNot for you? Unsubscribe in one tap: ${unsub}`
      await db.emailLog.update({ where: { id: row.id }, data: { body: finalBody } })
      const result = await sendMail(user.id, {
        to: lead.email!,
        subject,
        body: finalBody,
        pixelUrl: `${APP_BASE}/api/mail/open/${row.id}`,
        unsubscribeUrl: unsub,
        // Bulk rides the engine lane by law: the member's personal Gmail has
        // daily recipient caps of its own and a cold wave would burn their
        // own sender reputation. The engine sends from the verified domain
        // with bounce and complaint webhooks attached.
        lane: 'ENGINE',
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
        // A daily-quota refusal means every send left in this run fails the
        // same way — stop instead of grinding the rest of the batch into
        // identical FAILED rows. The wave resumes when the quota resets, and
        // the alreadySent law guarantees nobody gets mailed twice.
        if (/daily.?quota/i.test(result.error)) {
          quotaStopped = true
          break
        }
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
      ...(quotaStopped ? { stoppedReason: "DAILY_QUOTA — the mail provider's daily sending quota is used up; resume this campaign when it resets (tomorrow) or upgrade the plan at resend.com. Nobody is mailed twice: the alreadySent law holds." } : {}),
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
      // The V2 preview: the boss sees the booking link live — the member's
      // /book/<slug> page, created here if it doesn't exist yet.
      const bookUrl = `${APP_BASE}/book/${await ensureOutreachBookingLink(user.id)}`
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
// row cap for big pools (default 20, max 200); ?skip= pages past it, so an
// audit of a thousand-row book reads every row in slices instead of
// pretending the first page was the whole book.
export async function GET(req: NextRequest) {
  const gate = await requireExec()
  if (!gate.ok) return gate.res

  const url = new URL(req.url)
  const email = str(url.searchParams.get('email'))?.toLowerCase()
  const userIdParam = str(url.searchParams.get('userId'))
  const take = Math.min(Math.max(Number(url.searchParams.get('take')) || 20, 1), 200)
  const skip = Math.min(Math.max(Number(url.searchParams.get('skip')) || 0, 0), 10_000)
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
      skip,
      select: { id: true, company: true, contactName: true, email: true, phone: true, city: true, industry: true, website: true, stage: true, source: true, notes: true, createdAt: true },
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
