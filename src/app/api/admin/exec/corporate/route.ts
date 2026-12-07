import { NextRequest } from 'next/server'
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireExec } from '@/lib/admin'
import { STRATEGISTS, REFERRAL_PER_LEAD_CENTS, MEMBER_SPLIT_CENTS } from '@/lib/corporate'
import { generateAccessCode } from '@/lib/corporateAccess'

// GET /api/admin/exec/corporate — the brand-strategist tracking door (Task 208).
// Every corporate claim, newest first, with its referral attribution, plus a
// per-strategist summary so the boss can see at a glance who is working the
// market and what the referral ledger owes once the referred accounts start
// taking managed leads.
//
// The payout column is a PROJECTION: claims x R50/lead assumes every referred
// office buys managed leads at some future volume. Real payouts accrue when
// DFY billing ships (Task 203 roadmap); this page never pretends otherwise.

const PAGE = 100

export async function GET(req: NextRequest) {
  const gate = await requireExec()
  if (!gate.ok) return gate.res

  const url = new URL(req.url)
  const limit = Math.min(Number(url.searchParams.get('limit')) || PAGE, 200)
  const offset = Math.max(Number(url.searchParams.get('offset')) || 0, 0)

  // ?action=codes — the access-code hand-out ledger (Task 215).
  if (url.searchParams.get('action') === 'codes') {
    const codes = await db.corporateAccessCode.findMany({ orderBy: { createdAt: 'desc' }, take: 100 })
    return NextResponse.json({
      codes: codes.map((c) => ({
        id: c.id,
        code: c.code,
        label: c.label,
        slug: c.slug,
        viaCode: c.viaCode,
        maxUses: c.maxUses,
        usedCount: c.usedCount,
        active: c.active,
        expiresAt: c.expiresAt,
        createdAt: c.createdAt,
      })),
    })
  }

  const [rows, total] = await Promise.all([
    db.corporateLead.findMany({
      orderBy: { createdAt: 'desc' },
      take: limit,
      skip: offset,
    }),
    db.corporateLead.count(),
  ])

  // Per-strategist rollup: claims, member-sourced share, and the projection.
  const byStrategist = STRATEGISTS.map((s) => {
    const mine = rows.filter((r) => r.refSlug === s.slug)
    const memberSourced = mine.filter((r) => r.refMember).length
    return {
      slug: s.slug,
      name: s.name,
      company: s.company,
      claims: mine.length,
      memberSourced,
      directSourced: mine.length - memberSourced,
      projectedRand: (mine.length * REFERRAL_PER_LEAD_CENTS) / 100,
      splitNote: `R${(REFERRAL_PER_LEAD_CENTS - MEMBER_SPLIT_CENTS) / 100} strategist / R${MEMBER_SPLIT_CENTS / 100} member per managed lead, once accounts take managed leads`,
    }
  })

  return NextResponse.json({
    total,
    rows: rows.map((r) => ({
      id: r.id,
      business: r.business,
      contactName: r.contactName,
      email: r.email,
      phone: r.phone,
      teamSize: r.teamSize,
      industry: r.industry,
      leadsNeeded: r.leadsNeeded,
      message: r.message,
      source: r.source,
      status: r.status,
      refSlug: r.refSlug,
      refMember: r.refMember,
      createdAt: r.createdAt,
    })),
    byStrategist,
    referralLaw: {
      perLeadRand: REFERRAL_PER_LEAD_CENTS / 100,
      memberSplitRand: MEMBER_SPLIT_CENTS / 100,
      note: 'Projected only. Real payouts accrue with DFY billing.',
    },
  })
}

// POST /api/admin/exec/corporate — the access-code mint and the application
// workflow (Task 215). Actions:
//   { action: 'mint-code', label?, slug?, viaCode?, maxUses?, expiresInDays? }
//       → a hand-out code for the locked corporate door. Attribution is baked
//         into the code so claims that ride it land on the right strategist.
//   { action: 'deactivate-code', codeId } → pull a code off the street.
//   { action: 'mark-application', leadId, status } → APPROVED | REJECTED | CONTACTED.
//   { action: 'clear-partner-door', slug } → detach every QA-era account from a
//     strategist's door (corporatePartner → null). Boss order 2026-12-07: the
//     funnel QA benches and demo seeds clicked through Kelo's door, so his
//     dashboard showed 21 accounts, R2030 "real money" top-ups and R11,420
//     credit on hand that were never real commerce. Clear the door, not the
//     data: every tile drops to a true zero, nothing is deleted, the ledger is
//     untouched. Reversible — re-point an account by setting the slug back.
//   { action: 'clear-partner-money', slug } → zero the QA-seeded credit on
//     every account attributed to a strategist's door (boss order 2026-12-07,
//     Kelo round 2: the four REAL apply-flow accounts carry funnel-QA wallet
//     credit — "none have paid real money as yet" — and the door's 'client
//     credit on hand' tile read R2200 of it). Each wallet is brought to zero
//     with the conditional-decrement shape + an ADJUSTMENT ledger line, so the
//     correction is auditable on the member's own history. Nothing is deleted:
//     accounts, emails and spend history all stay exactly where they are.
//   { action: 'attach-partner-accounts', slug, emails[] } → the scoped reverse:
//     re-point specific real accounts onto a strategist's door without
//     touching the benches. Boss round 2026-12-07: the four apply-flow
//     accounts behind 1618 Partners / Real Estate Services / Kgori Training /
//     sapcpgau are REAL — back on the door; demo + QA benches stay off.
export async function POST(req: NextRequest) {
  const gate = await requireExec()
  if (!gate.ok) return gate.res

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 })
  }
  const action = typeof body.action === 'string' ? body.action : ''

  if (action === 'mint-code') {
    const label = typeof body.label === 'string' ? body.label.trim().slice(0, 120) || null : null
    const slug = typeof body.slug === 'string' && STRATEGISTS.some((s) => s.slug === body.slug) ? body.slug : null
    const viaCode = typeof body.viaCode === 'string' ? body.viaCode.trim().toUpperCase().slice(0, 40) || null : null
    const maxUses = Math.min(Math.max(Number(body.maxUses) || 1, 1), 500)
    const expiresInDays = Math.min(Math.max(Number(body.expiresInDays) || 0, 0), 365)
    const row = await db.corporateAccessCode.create({
      data: {
        code: generateAccessCode(),
        label,
        slug,
        viaCode: slug ? viaCode : null, // member attribution only makes sense with its door
        maxUses,
        expiresAt: expiresInDays > 0 ? new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000) : null,
        createdBy: gate.me.id,
      },
    })
    return NextResponse.json({ ok: true, code: row.code, id: row.id, maxUses: row.maxUses, expiresAt: row.expiresAt })
  }

  if (action === 'deactivate-code') {
    const codeId = typeof body.codeId === 'string' ? body.codeId : ''
    if (!codeId) return NextResponse.json({ error: 'codeId is required.' }, { status: 400 })
    const row = await db.corporateAccessCode.update({ where: { id: codeId }, data: { active: false } })
    return NextResponse.json({ ok: true, id: row.id, active: row.active })
  }

  if (action === 'mark-application') {
    const leadId = typeof body.leadId === 'string' ? body.leadId : ''
    const status = typeof body.status === 'string' ? body.status : ''
    if (!leadId || !['CONTACTED', 'APPROVED', 'REJECTED', 'WON', 'LOST'].includes(status)) {
      return NextResponse.json({ error: 'leadId and a valid status are required.' }, { status: 400 })
    }
    const row = await db.corporateLead.update({ where: { id: leadId }, data: { status } })
    return NextResponse.json({ ok: true, id: row.id, status: row.status })
  }

  if (action === 'clear-partner-door') {
    const slug = typeof body.slug === 'string' ? body.slug.toLowerCase().trim() : ''
    if (!STRATEGISTS.some((s) => s.slug === slug)) {
      return NextResponse.json({ error: 'Unknown strategist slug.' }, { status: 400 })
    }
    const attributed = await db.user.findMany({
      where: { corporatePartner: slug },
      select: { email: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    })
    const cleared = await db.user.updateMany({
      where: { corporatePartner: slug },
      data: { corporatePartner: null },
    })
    return NextResponse.json({ ok: true, slug, detached: cleared.count, emails: attributed.map((a) => a.email) })
  }

  if (action === 'attach-partner-accounts') {
    const slug = typeof body.slug === 'string' ? body.slug.toLowerCase().trim() : ''
    const emails = Array.isArray(body.emails)
      ? body.emails.filter((e): e is string => typeof e === 'string').map((e) => e.trim().toLowerCase()).filter(Boolean)
      : []
    if (!STRATEGISTS.some((s) => s.slug === slug)) {
      return NextResponse.json({ error: 'Unknown strategist slug.' }, { status: 400 })
    }
    if (emails.length === 0 || emails.length > 200) {
      return NextResponse.json({ error: 'Provide 1..200 emails to attach.' }, { status: 400 })
    }
    const found = await db.user.findMany({
      where: { email: { in: emails } },
      select: { email: true, businessName: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    })
    const missing = emails.filter((e) => !found.some((f) => f.email === e))
    const attached = await db.user.updateMany({
      where: { email: { in: emails } },
      data: { corporatePartner: slug },
    })
    return NextResponse.json({
      ok: true,
      slug,
      attached: attached.count,
      accounts: found.map((f) => ({ email: f.email, businessName: f.businessName, createdAt: f.createdAt })),
      missing,
    })
  }

  if (action === 'clear-partner-money') {
    const slug = typeof body.slug === 'string' ? body.slug.toLowerCase().trim() : ''
    if (!STRATEGISTS.some((s) => s.slug === slug)) {
      return NextResponse.json({ error: 'Unknown strategist slug.' }, { status: 400 })
    }
    const attributed = await db.user.findMany({
      where: { corporatePartner: slug },
      select: { id: true, email: true },
      orderBy: { createdAt: 'asc' },
    })
    const cleared: { email: string; removedCents: number }[] = []
    for (const u of attributed) {
      const removed = await db.$transaction(async (tx) => {
        const w = await tx.wallet.findUnique({ where: { userId: u.id } })
        if (!w || w.balance <= 0) return 0
        // Conditional decrement (the REVERSE shape): a concurrent spend can
        // never race the correction into an overdrawn wallet.
        const after = await tx.wallet.update({
          where: { id: w.id, balance: { gte: w.balance } },
          data: { balance: { decrement: w.balance } },
        })
        await tx.creditTx.create({
          data: {
            userId: u.id,
            type: 'ADJUSTMENT',
            amount: -w.balance,
            description: 'QA credit cleared from the strategist door — the dashboard must show real money only (boss order 2026-12-07)',
            balanceAfter: after.balance,
          },
        })
        return w.balance
      })
      if (removed > 0) cleared.push({ email: u.email, removedCents: removed })
    }
    return NextResponse.json({
      ok: true,
      slug,
      accountsChecked: attributed.length,
      cleared,
      totalRemovedCents: cleared.reduce((n, c) => n + c.removedCents, 0),
    })
  }

  return NextResponse.json({ error: 'Unknown action. Use mint-code, deactivate-code or mark-application.' }, { status: 400 })
}
