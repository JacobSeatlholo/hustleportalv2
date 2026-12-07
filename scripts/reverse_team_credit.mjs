#!/usr/bin/env node
/**
 * Reverse the R6,000 TEAM_CREDIT on Kabir's wallet (boss order 2026-12-07:
 * "lets remove it to avoid billing confusion").
 *
 * Liveness gate FIRST: a REVERSE probe against the ops seat proves the new
 * build is live before anything touches Kabir — the OLD build would IGNORE
 * the action field and LOAD rands as fresh credit instead (the exact opposite
 * of the order). Signals:
 *   - error mentions 'no TEAM_CREDIT' → new build live → proceed
 *   - ok:true / addedCents present    → old build (R1 noise on the probe
 *     wallet, documented) → keep waiting, retry
 * Then: POST REVERSE rands=6000 for Kabir, verify via the exec lens slice
 * (teamCreditCents → 0, walletCents → 38100).
 * Usage: OPS_SEAT_EMAIL=... OPS_SEAT_PASSWORD=... node scripts/reverse_team_credit.mjs
 */
import { login, apiPost, apiGet } from './xpitch_common.mjs'
import { writeFileSync } from 'node:fs'

const NAME = 'reverse_team_credit'
const cookie = await login(NAME)
const KABIR = 'wealthykabir@gmail.com'
const PROBE = 'ops@hustleqa.example.com'
const RANDS = Number(process.env.REVERSE_RANDS || 6000)

console.log('liveness probe: REVERSE against', PROBE)
const probe = await apiPost(cookie, '/api/admin/exec/credit', { email: PROBE, rands: 1, action: 'REVERSE' }, 60_000)
const probeErr = String(probe.json?.error || '')
console.log('probe status:', probe.status, '|', probeErr || JSON.stringify(probe.json).slice(0, 120))
if (probe.status === 404) {
  console.log('PROBE_MEMBER_MISSING: ops seat has no member row — pick a probe member that does. Nothing was spent on Kabir.')
  process.exit(3)
}
if (probe.json?.ok || probe.json?.addedCents != null) {
  console.log('OLD BUILD LIVE: the action field was ignored and R1 was loaded as credit to the probe wallet. NOT touching Kabir — wait for the deploy and re-run.')
  process.exit(4)
}
if (probe.status !== 400 || !probeErr.includes('no TEAM_CREDIT')) {
  console.log('UNKNOWN PROBE STATE — do not proceed blind. Nothing was spent on Kabir.')
  process.exit(5)
}
console.log('new build confirmed live.')

const res = await apiPost(cookie, '/api/admin/exec/credit', {
  email: KABIR,
  rands: RANDS,
  action: 'REVERSE',
  note: 'boss order 2026-12-07 — billing clarity',
}, 60_000)
console.log('reversal status:', res.status, '|', JSON.stringify(res.json))
if (!res.json?.ok) process.exit(6)

const lens = await apiGet(cookie, '/api/admin/exec', 120_000)
let slice = null
const walk = (o) => {
  if (!o || typeof o !== 'object' || slice) return
  if (Array.isArray(o)) return o.forEach(walk)
  if (String(o.email || '').toLowerCase() === KABIR && o.teamCreditCents != null) slice = o
  for (const k of Object.keys(o)) walk(o[k])
}
walk(lens.json)
console.log('lens slice after reversal:', JSON.stringify(slice, null, 1)?.slice(0, 600))
writeFileSync('scripts/reverse_team_credit_result.json', JSON.stringify({ probe: probe.json, reversal: res.json, lensSlice: slice }, null, 1))
console.log('saved scripts/reverse_team_credit_result.json')
