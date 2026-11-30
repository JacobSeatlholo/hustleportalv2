import { NextRequest, NextResponse } from 'next/server'
import { requireExec } from '@/lib/admin'
import { db } from '@/lib/db'
import { resolveProject } from '@/lib/workspace'
import { emailReach } from '@/lib/reach'

// POST /api/admin/exec/member-leads — HQ loads done-for-you leads straight
// into a member's pool. The engine behind the "done for you" promise: the
// Kabir Sanlam campaign, the Singing Energy welcome, the TrinityDirect
// sign-ups — everywhere the boss promised a member "your first leads are
// already waiting when you log in".
//
// Body: { email | userId, campaign?, projectId?, leads: [...] } (1..50 rows)
//   lead: { company* , contactName, role, profileUrl, email, phone, website,
//           address, industry, city, value, notes?, why?, sourceUrl? }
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
}

const str = (v: unknown): string | null => {
  const s = String(v ?? '').trim()
  return s ? s : null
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
// member's pool holds right now (stage counts + the newest 20 rows), so the
// boss can verify a load landed before telling the member.
export async function GET(req: NextRequest) {
  const gate = await requireExec()
  if (!gate.ok) return gate.res

  const email = str(new URL(req.url).searchParams.get('email'))?.toLowerCase()
  const userIdParam = str(new URL(req.url).searchParams.get('userId'))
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
      take: 20,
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
