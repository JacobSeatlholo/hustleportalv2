#!/usr/bin/env node
/**
 * Boss QA replica (2026-12-07): the EXACT email the 23 wave-2 leads received
 * — same seat (Kabir's), same subject, same body treatment, [Name]
 * personalized the same way ("Dear Seatlholo,") — sent to
 * seatlholojacob@gmail.com so the boss sees what landed in real inboxes.
 * No leadId on the log row: the archive shows it, the ALREADY_SENT guard
 * never sees it. Old builds answer 400 'leads[] is empty' → exit 4.
 * Receipt → scripts/outreach_replica_result.json (includes the verbatim body).
 * Usage: OPS_SEAT_EMAIL=... OPS_SEAT_PASSWORD=... node scripts/outreach_replica.mjs
 */
import { login, apiPost } from './xpitch_common.mjs'
import { writeFileSync } from 'node:fs'

const NAME = 'outreach_replica'
const KABIR = 'wealthykabir@gmail.com'
const TO = 'seatlholojacob@gmail.com'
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

// (a) The EXACT replica — byte-for-byte what the 23 leads received.
const res = await apiPost(cookie, '/api/admin/exec/member-leads', {
  email: KABIR,
  action: 'outreach-replica',
  to: TO,
  name: 'Seatlholo',
  subject: SUBJECT,
  body: BODY,
}, 120_000)
console.log('replica status:', res.status)
if (res.status === 400 && String(res.json?.error || '').includes('leads[] is empty')) {
  console.log('OLD BUILD LIVE: outreach-replica not deployed yet. Nothing was sent — re-run after the deploy.')
  process.exit(4)
}
if (!res.json?.ok) {
  console.log('replica error:', JSON.stringify(res.json).slice(0, 300))
  process.exit(6)
}
const expected = BODY.replaceAll('[Name]', 'Seatlholo')
console.log('body byte-identical to template with [Name]→Seatlholo:', res.json.body === expected)
console.log('sent to:', res.json.to, '| subject:', res.json.subject)

// (b) The V2 preview — the same email WITH the booking link ([BOOK] minted
// into a real slot-picker set under the boss's own email, so the link in it
// is live and the boss can literally test-book a slot).
const BODY_V2 = BODY.replace(
  'Would you be available for a brief meeting next week? I\'m happy to pop into your office or arrange a quick online conversation, whichever is more convenient.',
  'Would you be available for a brief meeting next week? Pick whichever time suits you best here: [BOOK] — I\'m happy to pop into your office or arrange a quick online conversation, whichever is more convenient.',
)
console.log('V2 template contains [BOOK]:', BODY_V2.includes('[BOOK]'))
const res2 = await apiPost(cookie, '/api/admin/exec/member-leads', {
  email: KABIR,
  action: 'outreach-replica',
  to: TO,
  name: 'Seatlholo',
  subject: SUBJECT,
  body: BODY_V2,
}, 120_000)
console.log('preview status:', res2.status, '| ok:', res2.json?.ok === true)
const bookUrl = res2.json?.ok ? (res2.json.body.match(/https:\/\/www\.hustleportal\.online\/book\/[A-Za-z0-9_-]+/) || [null])[0] : null
console.log('live booking link minted:', bookUrl)
if (!bookUrl) process.exit(7)

// Verify the picker page renders the five slots for real.
const page = await fetch(bookUrl)
const html = await page.text()
const slotButtons = (html.match(/book this/g) || []).length
console.log('picker page status:', page.status, '| slot buttons rendered:', slotButtons)
if (page.status !== 200 || slotButtons !== 5) {
  console.log('PICKER NOT CORRECT — check deploy before telling the boss')
  process.exit(8)
}

writeFileSync('scripts/outreach_replica_result.json', JSON.stringify({
  replica: res.json,
  preview: { ...res2.json, bookUrl, slotButtons },
}, null, 1))
console.log('saved scripts/outreach_replica_result.json')
