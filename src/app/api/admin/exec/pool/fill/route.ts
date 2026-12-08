import { NextRequest, NextResponse } from 'next/server'
import { requireExec } from '@/lib/admin'
import { db } from '@/lib/db'
import { autoFillPoolForIndustry, tradeWordsFor, poolRowRelevant, AUTOFILL_COVERAGE_MIN, AUTOFILL_TOPIC_TTL_MS } from '@/lib/tregpoolfill'
import { tregAutofillSpendMicro, tregBalanceMicro, TREG_AUTOFILL_DAILY_BUDGET_USD } from '@/lib/tregverify'

/**
 * GET  /api/admin/exec/pool/fill — the auto pool filler's lens: today's spend
 * against its daily cap, the prepaid balance, and the guard settings.
 *
 * POST /api/admin/exec/pool/fill — run the on-signup pool fill on demand.
 * Body: { industry, city?, force? }. Same guarded lane the signup hook rides
 * (daily budget, balance floor, coverage check, 7-day topic TTL); force=1
 * bypasses the coverage and TTL checks (NEVER the budget) for an ops run.
 * This door is also how a fill is tested with eyes open before a signup
 * ever spends on it.
 *
 * Purge mode: body { mode: 'purge', industry, city? } — the first live run
 * taught that the provider can answer a trade query with big corporates. The
 * filler now gates inserts on trade relevance, but the rows that slipped in
 * before the gate need an honest exit: autofill-tagged rows for this
 * industry+city that FAIL the same relevance test (on their own stored words)
 * are deleted. Rows that pass stay untouched. Costs nothing: it reads our own
 * pool, never the provider.
 */

function status(spendMicro: number, balanceMicro: number | null) {
  return {
    spendTodayUsd: Number((spendMicro / 1e6).toFixed(4)),
    dailyCapUsd: TREG_AUTOFILL_DAILY_BUDGET_USD,
    remainingTodayUsd: Number((Math.max(0, TREG_AUTOFILL_DAILY_BUDGET_USD * 1e6 - spendMicro) / 1e6).toFixed(4)),
    balanceUsd: balanceMicro === null ? null : Number((balanceMicro / 1e6).toFixed(4)),
    coverageMin: AUTOFILL_COVERAGE_MIN,
    topicTtlDays: Math.round(AUTOFILL_TOPIC_TTL_MS / 86_400_000),
  }
}

export async function GET() {
  const gate = await requireExec()
  if (!gate.ok) return gate.res
  const [spendMicro, balanceMicro] = await Promise.all([
    tregAutofillSpendMicro(),
    tregBalanceMicro().catch(() => null),
  ])
  return NextResponse.json({ ok: true, ...status(spendMicro, balanceMicro) })
}

export async function POST(req: NextRequest) {
  const gate = await requireExec()
  if (!gate.ok) return gate.res

  const body = (await req.json().catch(() => ({}))) as { mode?: string; industry?: string; city?: string; force?: boolean }

  // Purge mode: remove autofill rows that fail the trade-relevance test.
  if (body.mode === 'purge') {
    const industry = String(body.industry || '').trim()
    if (!industry) return NextResponse.json({ error: 'Send { mode: "purge", industry, city? }.' }, { status: 400 })
    const city = String(body.city || '').trim()
    const words = tradeWordsFor(industry)
    const rows = await db.leadPool.findMany({
      where: {
        poolTag: 'autofill',
        source: 'TREG',
        ...(city
          ? { OR: [{ city: { contains: city, mode: 'insensitive' as const } }, { areaLabel: { contains: city, mode: 'insensitive' as const } }] }
          : {}),
      },
      select: { id: true, company: true, industry: true, why: true, website: true, sourceRef: true, fingerprint: true },
    })
    const failing = rows.filter((r) => !poolRowRelevant(r, words))
    await db.leadPool.deleteMany({ where: { id: { in: failing.map((r) => r.id) } } })
    return NextResponse.json({
      ok: true,
      purged: failing.length,
      kept: rows.length - failing.length,
      deletedCompanies: failing.slice(0, 25).map((r) => r.company),
      testWords: words,
    })
  }

  const industry = String(body.industry || '').trim()
  if (!industry) {
    return NextResponse.json({ error: 'Send { industry, city?, force? } — the trade to fill the pool for.' }, { status: 400 })
  }

  const spendBefore = await tregAutofillSpendMicro()
  const result = await autoFillPoolForIndustry(industry, body.city, { force: body.force === true })
  const [spendAfter, balanceMicro] = await Promise.all([
    tregAutofillSpendMicro(),
    tregBalanceMicro().catch(() => null),
  ])

  return NextResponse.json({ ok: true, result, lane: status(spendAfter, balanceMicro), spendBeforeUsd: Number((spendBefore / 1e6).toFixed(4)) })
}
