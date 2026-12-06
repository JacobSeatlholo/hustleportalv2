#!/usr/bin/env node
/**
 * Pool hygiene walk (Option D, boss order 2026-12-06): drive POST
 * /api/admin/exec/pool/verify { mode: "all", take: 50 } with the returned
 * cursor until nextCursor is null — the full-pool re-verify through the
 * mailbox gate (DNS kills free, millionverifier paid at ~$0.00178/row,
 * lifetime sweep budget $3.00 live on prod since 881d6c8).
 *
 * The route self-guards budget + clock; this driver just turns the crank
 * and logs every batch. Cached verdicts re-sweep free, so a killed run
 * resumes with zero double-spend. COMMITTED so a sandbox recycle cannot
 * eat it again (the first copy was uncommitted and died with the sandbox).
 *
 * Usage: OPS_SEAT_EMAIL=... OPS_SEAT_PASSWORD=... node scripts/pool_hygiene_walk.mjs
 * Output: batch log on stdout + summary JSON at scripts/hygiene_walk_result.json
 */
import { login, apiPost } from './xpitch_common.mjs'
import { writeFileSync } from 'node:fs'

const NAME = 'pool_hygiene_walk'
const cookie = await login(NAME)

const totals = { batches: 0, swept: 0, processed: 0, valid: 0, invalid: 0, catchAll: 0, unknown: 0, dnsDead: 0, skipped: 0, costUsd: 0 }
let cursor = undefined
let budgetReached = false
let errors = 0
const t0 = Date.now()

for (let i = 0; i < 200; i++) {
  const r = await apiPost(cookie, '/api/admin/exec/pool/verify', { mode: 'all', take: 50, ...(cursor ? { cursor } : {}) }, 360_000)
  const j = r.json || {}
  if (r.status !== 200 || !j.ok) {
    errors++
    console.log(`[${NAME}] batch ${i + 1} FAIL ${r.status}: ${JSON.stringify(j).slice(0, 200)}`)
    if (errors >= 3) { console.log(`[${NAME}] 3 consecutive failures — stopping the walk.`); break }
    await new Promise((res) => setTimeout(res, 15_000))
    continue
  }
  errors = 0
  totals.batches++
  totals.swept += j.swept || 0
  totals.processed += j.processed || 0
  totals.valid += j.valid || 0
  totals.invalid += j.invalid || 0
  totals.catchAll += j.catchAll || 0
  totals.unknown += j.unknown || 0
  totals.dnsDead += j.dnsDead || 0
  totals.skipped += j.skippedCachedOrJunk || 0
  totals.costUsd += j.costUsd || 0
  console.log(`[${NAME}] batch ${i + 1}: processed=${j.processed} valid=${j.valid} invalid=${j.invalid} catchAll=${j.catchAll} dnsDead=${j.dnsDead} skipped=${j.skippedCachedOrJunk} cost=$${(j.costUsd || 0).toFixed(4)} remaining=$${j.budget?.remainingUsd} next=${j.nextCursor ? 'yes' : 'null'}`)
  if (j.budgetReached || j.budget?.reached) { budgetReached = true; console.log(`[${NAME}] budget reached — walk stops by the cap's own law.`); break }
  if (!j.nextCursor) { console.log(`[${NAME}] nextCursor null — walk complete.`); break }
  cursor = j.nextCursor
  await new Promise((res) => setTimeout(res, 2_000))
}

totals.wallMinutes = Number(((Date.now() - t0) / 60_000).toFixed(1))
totals.budgetReached = budgetReached
writeFileSync('/home/z/my-project/scripts/hygiene_walk_result.json', JSON.stringify(totals, null, 2))
console.log(`[${NAME}] WALK DONE: ${JSON.stringify(totals)}`)
