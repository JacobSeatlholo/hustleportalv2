#!/usr/bin/env node
/**
 * Clear Kelo's partner door (boss order 2026-12-07): the Trinity Direct
 * dashboard showed QA-era figures (21 accounts, R2030 "real money" top-ups,
 * R11,420 credit on hand, R2050 accrued share) — the funnel QA benches and
 * demo seeds clicked through the trinitydirect door and the privacy-law
 * attribution counted them.
 *
 * Steps:
 *  1. BEFORE — fetch the dashboard HTML with its server-only key (parsed from
 *     src/lib/corporateKeys.ts at runtime, never hardcoded here) and read the
 *     nine tiles.
 *  2. POST /api/admin/exec/corporate { action:'clear-partner-door', slug } —
 *     sets corporatePartner=null on every attributed account. Old builds
 *     answer 400 'Unknown action' (safe: nothing happens), so the script
 *     exits 4 and the deploy poll retries.
 *  3. AFTER — re-fetch the dashboard and verify every tile reads zero; save
 *     the receipt (before/after tiles + the detached emails) to
 *     scripts/kelo_door_clear_result.json.
 * Usage: OPS_SEAT_EMAIL=... OPS_SEAT_PASSWORD=... node scripts/kelo_door_clear.mjs
 */
import { login, apiPost } from './xpitch_common.mjs'
import { readFileSync, writeFileSync } from 'node:fs'

const BASE = 'https://www.hustleportal.online'
const SLUG = 'trinitydirect'
const NAME = 'kelo_door_clear'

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
writeFileSync('scripts/kelo_door_before.json', JSON.stringify(before, null, 1))

const cookie = await login(NAME)
const res = await apiPost(cookie, '/api/admin/exec/corporate', { action: 'clear-partner-door', slug: SLUG }, 60_000)
console.log('clear status:', res.status, '|', JSON.stringify(res.json).slice(0, 300))
if (String(res.json?.error || '').includes('Unknown action')) {
  console.log('OLD BUILD LIVE: clear-partner-door not deployed yet. Nothing was touched — re-run after the deploy.')
  process.exit(4)
}
if (!res.json?.ok) process.exit(6)
console.log(`detached ${res.json.detached} accounts from the ${SLUG} door`)

console.log('AFTER:')
const after = await tiles()
if (after.tiles) for (const [label, big] of after.tiles) console.log(`  ${big.padStart(8)}  ${label}`)
const nonZero = (after.tiles || []).filter(([label, big]) => {
  const n = Number(String(big).replace(/[^0-9.]/g, ''))
  return Number.isFinite(n) && n !== 0
})
if (nonZero.length > 0) {
  console.log('WARNING: non-zero tiles remain:', JSON.stringify(nonZero))
  process.exit(7)
}
console.log('all tiles read zero — clean baseline confirmed.')
writeFileSync('scripts/kelo_door_clear_result.json', JSON.stringify({ before, after, cleared: res.json }, null, 1))
console.log('saved scripts/kelo_door_clear_result.json')
