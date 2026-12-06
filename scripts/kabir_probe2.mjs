#!/usr/bin/env node
/**
 * Kabir probe part 2 — close every channel: the one CONTACTED lead's mail,
 * his drafts, WhatsApp traffic, meetings, wallet/subscription, and the
 * intent leads' notes (where the demand signal was seen). Read-only GETs.
 */
import { login, apiGet } from './xpitch_common.mjs'
import { writeFileSync } from 'node:fs'

const NAME = 'kabir_probe2'
const cookie = await login(NAME)
const out = {}

// 1. The contacted lead — any mail to it, any member? (subject/to search)
const ct = await apiGet(cookie, '/api/admin/exec/mail?q=capetowndaytours&limit=50', 60_000)
out.capeTownMail = ct.json?.emails?.map(e => ({ to: e.toEmail, subject: e.subject, status: e.status, sentAt: e.sentAt, from: e.fromEmail, body: e.body, openedAt: e.openedAt, openCount: e.openCount, campaign: e.campaign, sender: e.user })) || []
console.log('capetowndaytours mail rows:', out.capeTownMail.length)

// 2. Mail archive filtered by sender name variants (q matches user.name/businessName too)
for (const q of ['Kabir Singh', 'Sanlam', 'wealthykabir']) {
  const m = await apiGet(cookie, `/api/admin/exec/mail?q=${encodeURIComponent(q)}&limit=100`, 60_000)
  const rows = m.json?.emails || []
  console.log(`mail q=${q}:`, rows.length, rows.slice(0, 5).map(e => `[${e.status}]→${e.toEmail}`).join(' | '))
  out[`mail_${q.replace(/\s/g, '_')}`] = rows.map(e => ({ id: e.id, to: e.toEmail, subject: e.subject, status: e.status, sentAt: e.sentAt, createdAt: e.createdAt, body: e.body, openedAt: e.openedAt, openCount: e.openCount, campaign: e.campaign, sender: e.sender }))
}

// 3. Kabir's user id via the member-leads lens (member object), then the client lens
const lens = await apiGet(cookie, '/api/admin/exec/member-leads?email=wealthykabir@gmail.com&take=200', 90_000)
const leads = lens.json?.newest || []
const anyId = leads[0]?.id
console.log('sample lead id:', anyId)

// 4. Intent leads: full notes (sourceUrl of the demand signal)
out.intentNotes = leads.filter(l => !l.email && !l.phone).map(l => ({ company: l.company, industry: l.industry, notes: l.notes, createdAt: l.createdAt }))
console.log('intent leads:', out.intentNotes.length)

writeFileSync('scripts/kabir_probe2.json', JSON.stringify(out, null, 1))
console.log('saved scripts/kabir_probe2.json')
