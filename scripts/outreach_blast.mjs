#!/usr/bin/env node
/**
 * The wave-2 outreach blast (boss order 2026-12-07, gate lifted): the boss's
 * practices email — verbatim, [Name] personalized per lead, sign-off added —
 * to every contactable NEW lead on Kabir's pipeline, from Kabir's own seat.
 * Reads (open pixel) move each lead NEW -> CONTACTED and put the thread on
 * the lead; silence never promotes.
 *
 * Old builds have no outreach-blast action: the loader answers 400
 * 'leads[] is empty' — the liveness signal to keep polling (exit 4).
 * Receipt → scripts/outreach_blast_result.json.
 * Usage: OPS_SEAT_EMAIL=... OPS_SEAT_PASSWORD=... node scripts/outreach_blast.mjs
 */
import { login, apiPost, apiGet } from './xpitch_common.mjs'
import { writeFileSync } from 'node:fs'

const NAME = 'outreach_blast'
const KABIR = 'wealthykabir@gmail.com'
const SUBJECT = 'A complimentary Practice Risk & Continuity Checklist for your practice'
const BODY = `Dear [Name],

I'm Kabir Singh, a Sanlam-accredited financial adviser based in Pietermaritzburg. I work with professional practice owners across the Midlands to help them protect what they've built, plan for the unexpected and make informed decisions about their long-term financial position.

There are two questions I find particularly important for practice owners:

If you were suddenly unable to work, how financially resilient would your practice be? And when the time comes to step away, is there a clear plan for protecting the value you've spent years building?

These are areas that can easily be overlooked when running a busy practice.

I'd welcome 15 minutes to introduce a complimentary Practice Risk & Continuity Checklist, which I use to help identify potential gaps in areas such as partner buy-and-sell arrangements, key-person protection, employee benefits, retirement planning and personal estate planning.

There's no obligation attached, and the checklist is yours to keep and use as you see fit.

Would you be available for a brief meeting next week? I'm happy to pop into your office or arrange a quick online conversation, whichever is more convenient.

Warm regards,
Kabir Singh`

const cookie = await login(NAME)
const res = await apiPost(cookie, '/api/admin/exec/member-leads', {
  email: KABIR,
  action: 'outreach-blast',
  subject: SUBJECT,
  body: BODY,
  campaign: 'Sanlam wave-2 outreach',
}, 240_000)
console.log('blast status:', res.status)
if (res.status === 400 && String(res.json?.error || '').includes('leads[] is empty')) {
  console.log('OLD BUILD LIVE: outreach-blast not deployed yet. Nothing was sent — re-run after the deploy.')
  process.exit(4)
}
const r = res.json || {}
console.log(`candidates: ${r.candidates} | sent: ${r.sent} | failed: ${r.failed} | suppressed: ${r.suppressed} | spent: R${((r.spentCents || 0) / 100).toFixed(2)}`)
for (const row of (r.results || []).filter((x) => x.status !== 'SENT')) {
  console.log('  NON-SENT:', row.status, row.company, row.email, row.error || '')
}
if (!r.ok) {
  console.log('blast error:', JSON.stringify(res.json).slice(0, 400))
  process.exit(6)
}

const lens = await apiGet(cookie, `/api/admin/exec/member-leads?email=${KABIR}&take=200`, 90_000)
console.log('lens after blast: total:', lens.json?.total, '| byStage:', JSON.stringify(lens.json?.byStage), '(CONTACTED climbs as the opens land — reads promote, silence does not)')
writeFileSync('scripts/outreach_blast_result.json', JSON.stringify({ blast: r, lensAfter: lens.json }, null, 1))
console.log('saved scripts/outreach_blast_result.json')
