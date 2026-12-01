import { NextResponse } from 'next/server'
import { requireExec } from '@/lib/admin'
import { db } from '@/lib/db'

// GET /api/admin/exec/pool-stats — the freshness census lens. The boss's law
// ("ALL leads in the pool are fresh and useful") needs a number to aim at:
// this is the platform-wide age distribution of the verified LeadPool and of
// every member's working pipeline, plus the one number that measures the
// Kabir failure mode — NEW-stage rows older than 60 days (stale hope sitting
// in a member's view). Exec only, read-only, no member names (counts only —
// the per-member lens stays in member-leads).
//
// NOTE the two different clocks: the pool ages by lastSeenAt (every scan
// that re-sees a business bumps it — that IS the pool's freshness signal),
// member pipelines age by createdAt (when the lead entered the member's
// CRM).
export async function GET() {
  const gate = await requireExec()
  if (!gate.ok) return gate.res

  const DAY = 86_400_000
  const now = Date.now()
  const seenBucket = (gte: number, lt: number) => ({
    lastSeenAt: { gte: new Date(now - gte * DAY), lt: new Date(now - lt * DAY) },
  })
  const createdBucket = (gte: number, lt: number) => ({
    createdAt: { gte: new Date(now - gte * DAY), lt: new Date(now - lt * DAY) },
  })

  const [poolTotal, poolStates, poolSeen, poolStale, leadTotal, leadAges, leadStages, leadStaleNew, leadFreshWeek] =
    await Promise.all([
      db.leadPool.count(),
      db.leadPool.groupBy({ by: ['verifyState'], _count: { _all: true } }),
      Promise.all([
        db.leadPool.count({ where: seenBucket(7, 0) }),
        db.leadPool.count({ where: seenBucket(30, 7) }),
        db.leadPool.count({ where: seenBucket(60, 30) }),
        db.leadPool.count({ where: seenBucket(90, 60) }),
        db.leadPool.count({ where: { lastSeenAt: { lt: new Date(now - 90 * DAY) } } }),
      ]),
      db.leadPool.count({ where: { verifyState: 'stale' } }),
      db.lead.count(),
      Promise.all([
        db.lead.count({ where: createdBucket(7, 0) }),
        db.lead.count({ where: createdBucket(30, 7) }),
        db.lead.count({ where: createdBucket(60, 30) }),
        db.lead.count({ where: createdBucket(90, 60) }),
        db.lead.count({ where: { createdAt: { lt: new Date(now - 90 * DAY) } } }),
      ]),
      db.lead.groupBy({ by: ['stage'], _count: { _all: true } }),
      // The Kabir metric: locked-in-NEW hope, 60+ days old, platform-wide.
      db.lead.count({ where: { stage: 'NEW', createdAt: { lt: new Date(now - 60 * DAY) } } }),
      db.lead.count({ where: { createdAt: { gte: new Date(now - 7 * DAY) } } }),
    ])

  return NextResponse.json({
    ok: true,
    pool: {
      total: poolTotal,
      byVerifyState: poolStates.map((s) => ({ state: s.verifyState, count: s._count._all })),
      staleMarked: poolStale,
      lastSeenBuckets: { d0_7: poolSeen[0], d7_30: poolSeen[1], d30_60: poolSeen[2], d60_90: poolSeen[3], d90plus: poolSeen[4] },
    },
    memberPipelines: {
      total: leadTotal,
      freshLast7d: leadFreshWeek,
      ageBuckets: { d0_7: leadAges[0], d7_30: leadAges[1], d30_60: leadAges[2], d60_90: leadAges[3], d90plus: leadAges[4] },
      byStage: leadStages.map((s) => ({ stage: s.stage, count: s._count._all })),
      staleNewOver60d: leadStaleNew,
    },
    generatedAt: new Date().toISOString(),
  })
}
