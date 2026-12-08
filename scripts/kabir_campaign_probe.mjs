#!/usr/bin/env node
/**
 * Kabir's Sanlam PMB campaign health check (boss question 2026-12-08):
 * "how is his sent emails doing? any reads? should we send more?"
 * Pulls every EmailLog row that belongs to Kabir (exec mail door, open
 * tracking included), aggregates by status/provider/campaign, and reads his
 * client desk: wallet, campaign queues, pipeline. Receipt →
 * scripts/kabir_campaign_probe.json.
 * Usage: OPS_SEAT_EMAIL=... OPS_SEAT_PASSWORD=... node scripts/kabir_campaign_probe.mjs
 */
import { login, apiGet } from './xpitch_common.mjs'
import { writeFileSync } from 'node:fs'

const KABIR = 'wealthykabir@gmail.com'

const cookie = await login('kabir_probe')

console.log('== 1. Kabir EmailLog rows (exec mail door) ==')
const mail = await apiGet(cookie, `/api/admin/exec/mail?q=${encodeURIComponent(KABIR)}&limit=200`, 90_000)
const rows = mail.json?.emails || []
console.log('rows returned:', rows.length, '| total matching:', mail.json?.total)

const by = (k) => rows.reduce((a, r) => { const v = String(r[k] ?? '—'); a[v] = (a[v] || 0) + 1; return a }, {})
console.log('by status:', JSON.stringify(by('status')))
console.log('by provider:', JSON.stringify(by('provider')))
console.log('by direction:', JSON.stringify(by('direction')))

// Open tracking: engine lane only (Gmail sends carry no pixel).
const engine = rows.filter((r) => r.provider === 'RESEND' || r.provider === 'PLATFORM')
const opens = rows.filter((r) => (r.openCount || 0) > 0)
console.log('\n-- reads --')
console.log('engine-lane rows:', engine.length, '| rows with ≥1 open:', opens.length)
for (const o of opens) {
  console.log(`  OPEN ×${o.openCount} first ${o.openedAt?.slice(0, 16) || '?'} | "${(o.subject || '').slice(0, 60)}" → ${o.toEmail} (${o.provider}, ${o.createdAt?.slice(0, 10)})`)
}

// Per-campaign: sent vs opened.
const camp = {}
for (const r of rows) {
  const c = String(r.campaign || '(no campaign tag)')
  camp[c] ||= { total: 0, sent: 0, failed: 0, draft: 0, opens: 0 }
  camp[c].total++
  if (r.status === 'SENT') camp[c].sent++
  if (r.status === 'FAILED') camp[c].failed++
  if (r.status === 'DRAFT') camp[c].draft++
  camp[c].opens += (r.openCount || 0)
}
console.log('\n-- by campaign tag --')
for (const [c, s] of Object.entries(camp)) console.log(`  ${c}: ${JSON.stringify(s)}`)

console.log('\n-- newest 12 rows --')
for (const r of rows.slice(0, 12)) {
  console.log(`  ${r.status.padEnd(7)} ${r.provider || '—'} ${r.createdAt?.slice(0, 16)} | "${(r.subject || '').slice(0, 52)}" → ${r.toEmail} ${r.campaign ? `[${r.campaign}]` : ''} ${r.error ? 'ERR:' + String(r.error).slice(0, 40) : ''}`)
}

console.log('\n== 2. Kabir client desk ==')
const lens = await apiGet(cookie, '/api/admin/exec', 120_000)
let kabirId = null
const walk = (o) => {
  if (!o || typeof o !== 'object' || kabirId) return
  if (Array.isArray(o)) return o.forEach(walk)
  if (String(o.email || '').toLowerCase() === KABIR && o.id) kabirId = o.id
  for (const k of Object.keys(o)) walk(o[k])
}
walk(lens.json)
console.log('kabir id:', kabirId || 'not found')
let client = null
if (kabirId) {
  const det = await apiGet(cookie, `/api/admin/exec/client/${kabirId}`, 60_000)
  client = det.json
  console.log('wallet:', JSON.stringify(client?.client?.wallet))
  console.log('pipeline:', JSON.stringify(client?.pipeline?.stages), 'total', client?.pipeline?.total)
  console.log('campaigns:', JSON.stringify((client?.campaigns || []).slice(0, 6)))
}

writeFileSync('scripts/kabir_campaign_probe.json', JSON.stringify({
  rowsTotal: mail.json?.total ?? rows.length,
  byStatus: by('status'), byProvider: by('provider'),
  engineRows: engine.length, openRows: opens.length,
  opens: opens.map((o) => ({ subject: o.subject, to: o.toEmail, openCount: o.openCount, openedAt: o.openedAt, provider: o.provider, createdAt: o.createdAt })),
  byCampaign: camp,
  newest: rows.slice(0, 12).map((r) => ({ status: r.status, provider: r.provider, subject: r.subject, to: r.toEmail, campaign: r.campaign, createdAt: r.createdAt, error: r.error, openCount: r.openCount })),
  kabirId, wallet: client?.client?.wallet ?? null, pipeline: client?.pipeline ? { stages: client.pipeline.stages, total: client.pipeline.total } : null,
  campaigns: client?.campaigns ?? null,
}, null, 1))
console.log('\nsaved scripts/kabir_campaign_probe.json')
