#!/usr/bin/env node
/**
 * Kabir probe (boss order 2026-12-06): the full picture of one member's lane —
 * who Kabir is on prod, every lead on his desk with its contact status, and
 * every email the engine sent in his name (subject + body + opens + replies).
 * Read-only: three exec GETs through the ops seat, JSON saved for the report.
 *
 * Usage: OPS_SEAT_EMAIL=... OPS_SEAT_PASSWORD=... node scripts/kabir_probe.mjs
 * Output: scripts/kabir_probe.json
 */
import { login, apiGet } from './xpitch_common.mjs'
import { writeFileSync } from 'node:fs'

const NAME = 'kabir_probe'
const cookie = await login(NAME)
const out = {}

// 1. The platform-wide sent-mail archive searched for kabir — finds the
// member's address even if I don't know it yet (rows carry the sending member).
const mail = await apiGet(cookie, '/api/admin/exec/mail?q=kabir&limit=200', 60_000)
console.log('mail top-level keys:', Object.keys(mail.json || {}))
const rows = mail.json?.rows || mail.json?.logs || mail.json?.items || (Array.isArray(mail.json) ? mail.json : [])
out.mailSearch = { status: mail.status, rows: rows.length, raw: mail.json }
const tos = [...new Set(rows.map(r => r.toEmail).filter(Boolean))]
const senders = [...new Set(rows.map(r => r.userId || r.user?.email).filter(Boolean))]
console.log('mail rows:', rows.length, '| distinct recipients:', tos.length, '| sender ids:', senders.length)
console.log('sample recipients:', tos.slice(0, 10).join(', '))

// 2. The member's address (from the dashboard hit) → the campaign lens:
// every lead on his desk with contact status, the why/notes, sourceUrl, and
// the emails bound to each lead.
const MEMBER = 'wealthykabir@gmail.com'
const lens = await apiGet(cookie, `/api/admin/exec/member-leads?email=${encodeURIComponent(MEMBER)}&take=200`, 90_000)
console.log('member-leads status:', lens.status, 'keys:', Object.keys(lens.json || {}))
out.memberEmail = MEMBER
out.memberLeads = lens.json
const lensStr = JSON.stringify(lens.json)
console.log('lens size:', (lensStr.length / 1024).toFixed(0), 'KB')
// quick counts off the JSON
try {
  const leads = lens.json?.leads || []
  console.log('leads:', leads.length)
  const st = {}
  for (const l of leads) { st[l.status || l.contactStatus || '?'] = (st[l.status || l.contactStatus || '?'] || 0) + 1 }
  console.log('status counts:', JSON.stringify(st))
  const emails = lens.json?.emails || []
  console.log('emails attached:', emails.length, emails.slice(0, 3).map(e => `[${e.status}] ${e.subject}`).join(' | '))
} catch (e) { console.log('lens shape:', lensStr.slice(0, 600)) }

// 3. Exec dashboard aggregate — catch Kabir's signup/subscription/wallet rows
const dash = await apiGet(cookie, '/api/admin/exec', 60_000)
out.dash = dash.json
const dashStr = JSON.stringify(dash.json)
const kabirHit = dashStr.match(/[\w.+-]*kabir[\w.+-]*@[\w.-]+/gi) || []
console.log('kabir addresses seen in dashboard:', [...new Set(kabirHit)])

writeFileSync('scripts/kabir_probe.json', JSON.stringify(out, null, 1))
console.log('saved scripts/kabir_probe.json')
