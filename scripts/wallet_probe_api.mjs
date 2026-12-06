#!/usr/bin/env node
// Kabir's wallet slice from the exec dashboard lens (GET /api/admin/exec):
// current balance + team-credit fields + last credit activity, deep-walked so
// whatever shape the lens uses, his row is found. Read-only, output capped.
// Usage: OPS_SEAT_EMAIL=... OPS_SEAT_PASSWORD=... node scripts/wallet_probe_api.mjs
import { login, apiGet } from './xpitch_common.mjs'

const cookie = await login('wallet_probe_api')
const r = await apiGet(cookie, '/api/admin/exec', 120_000)
console.log('status:', r.status)
const j = r.json || {}
const hits = []
const walk = (o, path) => {
  if (!o || typeof o !== 'object' || hits.length > 8) return
  if (Array.isArray(o)) { o.forEach((x, i) => walk(x, `${path}[${i}]`)); return }
  if (String(o.email || '').toLowerCase().includes('wealthykabir')) hits.push([path, o])
  for (const k of Object.keys(o)) walk(o[k], `${path}.${k}`)
}
walk(j, '$')
for (const [path, o] of hits) {
  console.log('HIT', path, '→', JSON.stringify(o, null, 1).slice(0, 1600))
}
if (!hits.length) console.log('no wealthykabir row; top keys:', Object.keys(j).join(', '))
