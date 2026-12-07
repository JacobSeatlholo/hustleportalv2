#!/usr/bin/env node
/**
 * Clear Kelo's door money figures (boss order 2026-12-07, round 2): after the
 * door clear + the 4-real-accounts re-attach, the Trinity Direct dashboard
 * reads accounts=4 but 'client credit on hand' = R2200 — funnel-QA credit
 * sitting on the four REAL accounts (none have paid real money as yet).
 * POST clear-partner-money { slug } zeroes those wallets with an ADJUSTMENT
 * ledger line each (auditable, nothing deleted), so every money tile reads a
 * true zero while the four real referral accounts stay exactly where they are.
 *
 * Old builds answer 400 'Unknown action' → exit 4 for the deploy poll.
 * Receipt → scripts/kelo_money_clear_result.json.
 * Usage: OPS_SEAT_EMAIL=... OPS_SEAT_PASSWORD=... node scripts/kelo_money_clear.mjs
 */
import { login, apiPost } from './xpitch_common.mjs'
import { readFileSync, writeFileSync } from 'node:fs'

const BASE = 'https://www.hustleportal.online'
const SLUG = 'trinitydirect'
const NAME = 'kelo_money_clear'

function dashKey() {
  const src = readFileSync('/home/z/my-project/src/lib/corporateKeys.ts', 'utf8')
  const m = src.match(new RegExp(`${SLUG}:\\s*'([^']+)'`))
  if (!m) throw new Error('dashboard key not found in corporateKeys.ts')
  return m[1]
}

async function tiles() {
  const res = await fetch(`${BASE}/corporate/${SLUG}/dashboard?key=${dashKey()}`, { redirect: 'manual' })
  if (res.status !== 200) return { httpStatus: res.status, tiles: null }
  const html = await res.text()
  const pairs = [...html.matchAll(/font-display text-2xl">([^<]+)<\/p><p class="text-xs text-muted-foreground">([^<]+)</g)]
    .map((m) => [m[2], m[1].trim()])
  return { httpStatus: res.status, tiles: pairs }
}

const pick = (t, needle) => (t.tiles || []).find(([label]) => label.includes(needle))?.[1] ?? 'n/a'

console.log('BEFORE:')
const before = await tiles()
if (before.tiles) for (const [label, big] of before.tiles) console.log(`  ${big.padStart(8)}  ${label}`)
else console.log('  dashboard fetch status:', before.httpStatus)

const cookie = await login(NAME)
const res = await apiPost(cookie, '/api/admin/exec/corporate', { action: 'clear-partner-money', slug: SLUG }, 120_000)
console.log('clear status:', res.status, '|', JSON.stringify(res.json).slice(0, 400))
if (String(res.json?.error || '').includes('Unknown action')) {
  console.log('OLD BUILD LIVE: clear-partner-money not deployed yet. Nothing was touched — re-run after the deploy.')
  process.exit(4)
}
if (!res.json?.ok) process.exit(6)

console.log('AFTER:')
const after = await tiles()
if (after.tiles) for (const [label, big] of after.tiles) console.log(`  ${big.padStart(8)}  ${label}`)

// The law: money tiles all read R0, the four real accounts stay attached.
const money = ['accrued share', 'topped up', 'credit on hand']
const moneyZero = money.every((m) => (pick(after, m) || '').startsWith('R0'))
const accountsFour = (pick(after, 'corporate accounts') || '') === '4'
console.log('money tiles all R0:', moneyZero, '| accounts still 4:', accountsFour)

writeFileSync('scripts/kelo_money_clear_result.json', JSON.stringify({
  before, cleared: res.json, after,
  moneyZero, accountsFour,
}, null, 1))
console.log('saved scripts/kelo_money_clear_result.json')
if (!moneyZero || !accountsFour) process.exit(7)
