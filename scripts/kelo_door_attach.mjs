#!/usr/bin/env node
/**
 * Re-attach the four REAL apply-flow accounts to Kelo's trinitydirect door
 * (boss confirmation 2026-12-07: johann@1618partners.com,
 * kilder@realestateservices.co.za, ricardo@kgoritraining.co.za,
 * sapcpgau@gmail.com — "these are real; none have paid real money as yet").
 * team@businesshustle.co.za stays detached: BH's own seat, funnel testing.
 *
 * BEFORE tiles (should read all-zero after this morning's door clear) →
 * POST attach-partner-accounts (old builds answer 400 'Unknown action' →
 * exit 4 for the deploy poll) → AFTER tiles (accounts tile must read 4) →
 * receipt to scripts/kelo_door_attach_result.json.
 * Usage: OPS_SEAT_EMAIL=... OPS_SEAT_PASSWORD=... node scripts/kelo_door_attach.mjs
 */
import { login, apiPost } from './xpitch_common.mjs'
import { readFileSync, writeFileSync } from 'node:fs'

const BASE = 'https://www.hustleportal.online'
const SLUG = 'trinitydirect'
const NAME = 'kelo_door_attach'
const EMAILS = [
  'johann@1618partners.com',
  'kilder@realestateservices.co.za',
  'ricardo@kgoritraining.co.za',
  'sapcpgau@gmail.com',
]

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

console.log('BEFORE:')
const before = await tiles()
if (before.tiles) for (const [label, big] of before.tiles) console.log(`  ${big.padStart(8)}  ${label}`)
writeFileSync('scripts/kelo_door_attach_before.json', JSON.stringify(before, null, 1))

const cookie = await login(NAME)
const res = await apiPost(cookie, '/api/admin/exec/corporate', { action: 'attach-partner-accounts', slug: SLUG, emails: EMAILS }, 60_000)
console.log('attach status:', res.status, '|', JSON.stringify(res.json).slice(0, 400))
if (String(res.json?.error || '').includes('Unknown action')) {
  console.log('OLD BUILD LIVE: attach-partner-accounts not deployed yet. Nothing was touched — re-run after the deploy.')
  process.exit(4)
}
if (!res.json?.ok) process.exit(6)
if (res.json.missing?.length) console.log('WARNING: emails not found in prod:', res.json.missing)

console.log('AFTER:')
const after = await tiles()
if (after.tiles) for (const [label, big] of after.tiles) console.log(`  ${big.padStart(8)}  ${label}`)
const accounts = Number((after.tiles || []).find(([l]) => l.includes('corporate accounts'))?.[1] ?? '0')
if (accounts !== res.json.attached) {
  console.log(`WARNING: accounts tile reads ${accounts}, expected ${res.json.attached}`)
  process.exit(7)
}
console.log(`accounts tile reads ${accounts} — the real book is back on the door.`)
writeFileSync('scripts/kelo_door_attach_result.json', JSON.stringify({ before, after, attached: res.json }, null, 1))
console.log('saved scripts/kelo_door_attach_result.json')
