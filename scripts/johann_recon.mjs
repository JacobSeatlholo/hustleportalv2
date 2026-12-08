#!/usr/bin/env node
/**
 * Johann Malherbe recon (boss order 2026-12-07): he ran a search, captured
 * details, requested a free assessment — and can't find any of it. Read his
 * prod state through the exec doors: pipeline (total/byStage/newest), the
 * exec-lens slice (profile, wallet, activity), and Kelo's strategist seat
 * (trinitydirectint@gmail.com) the draft must be staged into.
 * Receipt → scripts/johann_recon.json.
 * Usage: OPS_SEAT_EMAIL=... OPS_SEAT_PASSWORD=... node scripts/johann_recon.mjs
 */
import { login, apiGet } from './xpitch_common.mjs'
import { writeFileSync } from 'node:fs'

const JOHANN = 'johann@1618partners.com'
const KELO = 'trinitydirectint@gmail.com'

const cookie = await login('johann_recon')

const leads = await apiGet(cookie, `/api/admin/exec/member-leads?email=${JOHANN}&take=200`, 90_000)
console.log('== Johann pipeline ==', 'status:', leads.status)
console.log('total:', leads.json?.total, '| byStage:', JSON.stringify(leads.json?.byStage))
console.log('newest:', JSON.stringify((leads.json?.newest || []).slice(0, 12).map(l => ({
  company: l.company, stage: l.stage, email: l.email, city: l.city, industry: l.industry,
  notes: (l.notes || '').slice(0, 80),
})), null, 1))

const lens = await apiGet(cookie, '/api/admin/exec', 120_000)
let slice = null
const walk = (o) => {
  if (!o || typeof o !== 'object' || slice) return
  if (Array.isArray(o)) return o.forEach(walk)
  if (String(o.email || '').toLowerCase() === JOHANN) slice = o
  for (const k of Object.keys(o)) walk(o[k])
}
walk(lens.json)
console.log('\n== Johann lens slice ==')
console.log(JSON.stringify(slice, null, 1)?.slice(0, 1600) || 'NOT FOUND in lens')

const kelo = await apiGet(cookie, `/api/admin/exec/member-leads?email=${KELO}&take=1`, 60_000)
console.log('\n== Kelo seat ==', KELO, 'status:', kelo.status, '| exists:', kelo.json?.total != null)
if (kelo.json?.member) console.log('member:', JSON.stringify(kelo.json.member).slice(0, 300))

writeFileSync('scripts/johann_recon.json', JSON.stringify({
  johannLeads: { total: leads.json?.total ?? null, byStage: leads.json?.byStage ?? null, newest: leads.json?.newest ?? null },
  johannLens: slice,
  keloSeat: { status: kelo.status, total: kelo.json?.total ?? null, member: kelo.json?.member ?? null },
}, null, 1))
console.log('\nsaved scripts/johann_recon.json')
