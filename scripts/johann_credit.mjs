#!/usr/bin/env node
/**
 * Johann's R550 evaluation credit (boss order 2026-12-08: "he still needs his
 * R550 credit on his dashboard so he can reveal the leads"). The morning
 * zeroing removed funnel-QA credit because no real money had moved; this is a
 * NEW, deliberate manual top-up — the boss's evaluation grant for the 1618
 * ICP rerun — so the books stay honest: a real TopUp row (MANUAL, PAID) plus
 * the credit ledger line, both naming why. Reveal prices in-app run R15–R60,
 * so R550 covers every lead in the loaded batch with room to spare.
 * Receipt → scripts/johann_credit_result.json.
 * Usage: OPS_SEAT_EMAIL=... OPS_SEAT_PASSWORD=... node scripts/johann_credit.mjs
 */
import { login, apiPost, apiGet } from './xpitch_common.mjs'
import { writeFileSync } from 'node:fs'

const JOHANN = 'johann@1618partners.com'
const AMOUNT_CENTS = 55000 // R550 — five managed leads at the corporate rate
const NOTE = 'Evaluation credit (boss order 2026-12-08): 1618 Partners reveal allowance for the 1618 ICP rerun — 11 aligned leads loaded; covers the batch\u2019s reveals. Manual top-up, no auto campaign.'

const cookie = await login('johann_credit')

console.log('== find Johann\u2019s user id ==')
const lens = await apiGet(cookie, '/api/admin/exec', 120_000)
let johannId = null
const walk = (o) => {
  if (!o || typeof o !== 'object' || johannId) return
  if (Array.isArray(o)) return o.forEach(walk)
  if (String(o.email || '').toLowerCase() === JOHANN && o.id) johannId = o.id
  for (const k of Object.keys(o)) walk(o[k])
}
walk(lens.json)
if (!johannId) { console.log('id not found in lens'); process.exit(6) }
console.log('johann id:', johannId)

const before = await apiGet(cookie, `/api/admin/exec/client/${johannId}`, 60_000)
const wBefore = before.json?.wallet?.balance ?? before.json?.walletCents ?? null
console.log('wallet BEFORE:', wBefore)

console.log('== credit R550 ==')
const credit = await apiPost(cookie, `/api/admin/exec/client/${johannId}/credit`, {
  amountCents: AMOUNT_CENTS,
  note: NOTE,
}, 60_000)
console.log('credit status:', credit.status, '|', JSON.stringify(credit.json).slice(0, 400))
if (!credit.json?.ok) process.exit(7)

console.log('== verify wallet AFTER ==')
const after = await apiGet(cookie, `/api/admin/exec/client/${johannId}`, 60_000)
const wAfter = after.json?.wallet?.balance ?? after.json?.walletCents ?? null
console.log('wallet AFTER:', wAfter)
if (Number(wAfter) !== Number(wBefore ?? 0) + AMOUNT_CENTS) { console.log('MISMATCH'); process.exit(8) }

writeFileSync('scripts/johann_credit_result.json', JSON.stringify({
  johannId,
  walletBefore: wBefore,
  creditedCents: AMOUNT_CENTS,
  walletAfter: wAfter,
  topUp: credit.json.topUp,
  ledger: credit.json.ledger,
  message: credit.json.message,
}, null, 1))
console.log('\nsaved scripts/johann_credit_result.json')
