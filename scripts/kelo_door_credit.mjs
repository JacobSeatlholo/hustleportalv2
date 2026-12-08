#!/usr/bin/env node
/**
 * Kelo's client-stuck report → the fix (boss order 2026-12-08): the four real
 * apply-flow accounts on Kelo's trinitydirect door carried funnel-QA credit
 * (R550 each), deliberately zeroed this morning because no real money had
 * moved. Johann already got his named R550 evaluation grant back; Kelo's
 * screenshot shows the other three stuck at R0 and his clients cannot pull
 * managed leads (reveals are wallet spends; the "5 free leads" allowance is
 * legacy — welcome credit superseded it, and R550 = exactly 5 managed
 * reveals at the corporate R110 rate). This grants the SAME named evaluation
 * credit to the remaining three, so the whole door cohort carries R550.
 * Books stay honest: real TopUp rows (MANUAL, PAID) + a ledger line per
 * account naming why. Receipt → scripts/kelo_door_credit_result.json.
 * Usage: OPS_SEAT_EMAIL=... OPS_SEAT_PASSWORD=... node scripts/kelo_door_credit.mjs
 */
import { login, apiGet, apiPost } from './xpitch_common.mjs'
import { writeFileSync } from 'node:fs'

const THREE = [
  'ricardo@kgoritraining.co.za',        // Ricardo Josephs — Kgori Training
  'kilder@realestateservices.co.za',    // Kilder Khwareli — Real Estate Services
  'sapcpgau@gmail.com',                 // Stephen Katz — SAP CPD Gauteng
]
const AMOUNT = 55000

const cookie = await login('kelo_door_credit')
const lens = await apiGet(cookie, '/api/admin/exec', 120_000)
const ids = new Map()
const walk = (o) => {
  if (!o || typeof o !== 'object') return
  if (Array.isArray(o)) return o.forEach(walk)
  if (o.id && THREE.includes(String(o.email || '').toLowerCase())) ids.set(o.email, o.id)
  for (const k of Object.keys(o)) walk(o[k])
}
walk(lens.json)
if (ids.size < THREE.length) { console.log('ids found:', [...ids.entries()]); process.exit(6) }

const results = []
for (const [email, id] of ids) {
  const before = await apiGet(cookie, `/api/admin/exec/client/${id}`, 60_000)
  const wBefore = before.json?.client?.wallet?.balance
  const note = `Evaluation credit (boss order 2026-12-08, per Kelo\u2019s client-stuck report): reveal allowance for the ${email} account — 5 managed reveals at the corporate rate (R110 \u00d7 5). Manual top-up, no auto campaign.`
  const credit = await apiPost(cookie, `/api/admin/exec/client/${id}/credit`, { amountCents: AMOUNT, note }, 60_000)
  const after = await apiGet(cookie, `/api/admin/exec/client/${id}`, 60_000)
  const wAfter = after.json?.client?.wallet?.balance
  const ok = credit.json?.ok && Number(wAfter) === Number(wBefore ?? 0) + AMOUNT
  console.log(`${email}: before ${wBefore} → after ${wAfter} ${ok ? '✓' : '✗ MISMATCH'}`)
  results.push({ email, id, before: wBefore, credited: AMOUNT, after: wAfter, ok, topUp: credit.json?.topUp, ledger: credit.json?.ledger })
  if (!ok) process.exit(7)
}

writeFileSync('scripts/kelo_door_credit_result.json', JSON.stringify({ credited: results }, null, 1))
console.log('\nsaved scripts/kelo_door_credit_result.json')
