#!/usr/bin/env node
/**
 * Kabir's Sanlam PMB wave-3 push (boss order 2026-12-08: make the campaign
 * succeed — the whole Sanlam PMB branch sits at 17% of monthly target with a
 * cut-off on the 12th). The data says the offer WORKS: 25 sends on 7 Dec, 6
 * PMB practices opened (several within a minute), engine-lane tracking live,
 * the only failures were transient 429 rate-limit bursts that healed on
 * retry. This script does the three things that compound before the 12th:
 *   1. LOADS 14 fresh PMB practice-owner leads (accountants, attorneys, vets
 *      — the exact verticals that opened) into Kabir's pipeline via the exec
 *      member-leads door: every row with a sourced contact, why-fit and the
 *      verifiable source URL. Loader dedupes against his 28 existing leads
 *      and strips provably dead addresses.
 *   2. RESENDS only where every row FAILED (never delivered): the wave-2
 *      body WITH the booking link, staged as a DRAFT.
 *   3. STAGES warm follow-ups to the 6 practices that OPENED but have not
 *      replied — into Kabir's Mail as DRAFT rows under campaign tag
 *      'sanlam-wave2 followup'. Nothing auto-sends: Kabir opens each draft,
 *      edits if he wants, and presses Send himself. Cost if he sends all:
 *      ~R25 against his R356 wallet (EMAIL_SEND = R1 per real send).
 * Receipt → scripts/kabir_wave3_result.json.
 * Usage: OPS_SEAT_EMAIL=... OPS_SEAT_PASSWORD=... node scripts/kabir_wave3.mjs
 */
import { login, apiGet, apiPost } from './xpitch_common.mjs'
import { writeFileSync } from 'node:fs'

const KABIR = 'wealthykabir@gmail.com'
const KABIR_ID = 'cmvf3zwps0000jt08ito66agv'
const BOOK = 'https://www.hustleportal.online/book/l9ppafbfJe_9Jmcg'

const FRESH = [
  { company: 'Buhr Chartered Accountants', email: 'info@buhr.co.za', website: 'https://www.buhraccountants.co.za', city: 'Pietermaritzburg', industry: 'Chartered accountants & tax specialists', sourceUrl: 'https://www.buhraccountants.co.za/contact-us', why: 'PMB chartered-accountancy practice — key-person dependency on the principals and a client-book with continuity value: the buy-and-sell / key-person checklist conversation.', },
  { company: 'NKS Chartered Accountants', email: 'info@nkscasa.co.za', website: 'https://www.nkscasa.co.za', city: 'Clarendon, Pietermaritzburg', industry: 'Chartered accountants, outsourced accounting', sourceUrl: 'https://www.nkscasa.co.za/contact-us', why: 'Outsourced-accounting practice in Clarendon — small team carrying large client load: key-person protection and succession planning fit.', },
  { company: 'FAS Chartered Accountants', contactName: 'Faiz Shafiq', role: 'Principal', email: 'faizshafiq@fascharteredaccountants.com', website: 'https://fascharteredaccountants.co.za', city: 'Pietermaritzburg', industry: 'Chartered accountants', sourceUrl: 'https://fascharteredaccountants.co.za', why: 'Owner-led PMB accountancy — the principal IS the firm, which is exactly the key-person risk the checklist quantifies.', },
  { company: 'EZEE Chartered Accountants', email: 'info@ezeeca.com', website: 'https://www.ezeeca.com', city: 'Pietermaritzburg', industry: 'Accounting, audit & CFO outsourcing', sourceUrl: 'https://www.ezeeca.com/contact-us', why: 'PMB practice offering CFO outsourcing — embedded in client businesses, aware of continuity gaps; natural referral source too.', },
  { company: 'CLB Care Accountants', contactName: 'Carol', role: 'Principal', email: 'carol@careaccounting.co.za', website: 'https://clbcareaccountants.co.za', city: 'Pietermaritzburg', industry: 'Accounting & bookkeeping', sourceUrl: 'https://clbcareaccountants.co.za/contact', why: 'Owner-run bookkeeping practice on Pietermaritz St — personal goodwill concentrated in one person: the retirement / estate-planning angle.', },
  { company: 'Moore Stephens PMB', email: 'info@pmb.moorestephens.co.za', website: 'https://accounting.sageone.co.za/marketing/FindAnAccountant.aspx?category=2&page=19', city: 'Pietermaritzburg', industry: 'Chartered accountants (national network office)', sourceUrl: 'https://accounting.sageone.co.za/marketing/FindAnAccountant.aspx?category=2&page=19', why: 'Established PMB office of a national firm — employee-benefits and partner-continuity structures for a multi-partner practice.', },
  { company: 'ITS Accounting', email: 'admin@itsaccounting.co.za', website: 'https://itsaccounting.co.za', city: 'Montrose, Pietermaritzburg', industry: 'Accounting services', sourceUrl: 'https://itsaccounting.co.za/about-us', why: 'PMB accounting practice (Montrose Park Blvd) — practice-continuity checklist fits; also sits in the referral path of many small-business clients.', },
  { company: 'Singh & Singh Attorneys', email: 'admin@singhandsingh.co.za', website: 'https://www.singhandsingh.co.za', city: 'Longmarket St, Pietermaritzburg', industry: 'Law firm', sourceUrl: 'https://www.singhandsingh.co.za/contact-us', why: 'PMB law practice — attorneys see estate and succession failures weekly: highly qualified audience for the continuity checklist.', },
  { company: 'Pi Attorneys', email: 'reception@pi-attorneys.co.za', website: 'https://pi-attorneys.co.za', city: 'Pietermaritzburg', industry: 'Law firm', sourceUrl: 'https://pi-attorneys.co.za/get-in-touch', why: 'PMB firm (Lahore Rd) — partner-practice structure: buy-and-sell funding and key-person cover questions land naturally.', },
  { company: 'Anand Pillay Inc', email: 'admin@anandpillayinc.co.za', website: 'https://anandpillayinc.co.za', city: 'Henrietta St, Pietermaritzburg', industry: 'Law firm (incorporated)', sourceUrl: 'https://anandpillayinc.co.za/contact-us', why: 'Incorporated PMB attorney practice — incorporated practices carry the same shareholder-continuity needs the checklist covers.', },
  { company: 'PGPS Attorneys', email: 'info@pgpslaw.co.za', website: 'https://pgpslaw.co.za', city: 'Pietermaritzburg', industry: 'Law firm', sourceUrl: 'https://pgpslaw.co.za/contact', why: 'PMB law office — professional-practice owners with liability + continuity exposure: strong fit for the 15-minute checklist conversation.', },
  { company: 'ER Browne Attorneys', email: 'mail@erbrowne.co.za', website: 'https://erbrowne.co.za', city: 'Pietermaritzburg', industry: 'Law firm', sourceUrl: 'https://erbrowne.co.za/contact-us', why: 'Long-established PMB practice — an older partner book: retirement and practice-exit planning conversation fits.', },
  { company: 'TM Mfeka Attorneys', email: 'info@tmmfeka.co.za', website: 'https://tmmfeka.co.za', city: 'Pietermaritzburg', industry: 'Law firm', sourceUrl: 'https://tmmfeka.co.za/contact', why: 'PMB firm (Armitage Rd) — growing practice, founder-dependent: key-person and employee-benefits checklist fit.', },
  { company: 'Longmarket Veterinary Clinic', email: 'longmarketvetclinic@gmail.com', website: 'https://savet.co.za/vet/longmarket-veterinary-clinic', city: 'Clarendon, Pietermaritzburg', industry: 'Veterinary clinic', sourceUrl: 'https://savet.co.za/vet/longmarket-veterinary-clinic', why: 'PMB vet practice — the wave-2 pattern says vets open and engage (Clarendon, Hayfields, Vethouse all did); same checklist, same angle.', },
]

const OPENERS = [
  { to: 'seatlholojacob@gmail.com', greet: 'Dear Seatlholo', hot: true },
  { to: 'admin@vusapmb.co.za', greet: 'Dear Vusa PMB team' },
  { to: 'admin@clarendonvet.co.za', greet: 'Dear Clarendon Veterinary team' },
  { to: 'mail@agjenkins.co.za', greet: 'Dear AG Jenkins team' },
  { to: 'info@tathamwilkes.co.za', greet: 'Dear Tatham Wilkes team' },
  { to: 'info@srd-accountants.co.za', greet: 'Dear SRD Accountants team' },
]

function followupBody(greet) {
  return [
    `${greet},`,
    '',
    'I wanted to follow up on the Practice Risk & Continuity Checklist I sent through earlier this week.',
    '',
    'Practices often mean to get to it and it slips — which is exactly why I keep the checklist short and practical: it flags the gaps (partner buy-and-sell arrangements, key-person protection, employee benefits, retirement planning and personal estate planning) before they become expensive lessons.',
    '',
    'Year-end is when I see the most practice owners reviewing their cover, so I have kept a few 15-minute slots open this week. If you would like to walk through the checklist — or simply have it in hand — grab a time that suits you here: ' + BOOK,
    '',
    'I am happy to pop into your office or keep it online, whichever is easier. No obligation; the checklist is yours either way.',
    '',
    'Warm regards,',
    'Kabir Singh',
    'Sanlam-accredited financial adviser · Pietermaritzburg',
  ].join('\n')
}

const cookie = await login('kabir_wave3')

console.log('== 1. load', FRESH.length, 'fresh wave-3 leads ==')
const load = await apiPost(cookie, '/api/admin/exec/member-leads', {
  email: KABIR,
  campaign: 'Sanlam wave-3 — PMB practices',
  leads: FRESH,
}, 120_000)
console.log('load status:', load.status, '| created:', load.json?.createdCount, '| skipped:', load.json?.skippedCount, '| deadStripped:', load.json?.deadEmailsStripped)
if (!load.json?.ok) process.exit(6)
for (const s of load.json?.skipped || []) console.log('  skipped:', s.company, '—', s.reason)

console.log('\n== 2. find never-delivered recipients (all rows FAILED) ==')
const mail = await apiGet(cookie, `/api/admin/exec/mail?q=${encodeURIComponent(KABIR)}&limit=200`, 90_000)
const rows = mail.json?.emails || []
const perTo = {}
for (const r of rows) (perTo[r.toEmail] ||= []).push(r)
const never = Object.entries(perTo)
  .filter(([, rs]) => rs.every((r) => r.status === 'FAILED' && !r.direction))
  .map(([to]) => to)
console.log('never-delivered:', never)
const resends = never.map((to) => {
  const failed = perTo[to].find((r) => r.status === 'FAILED')
  return { to, subject: failed?.subject || 'A complimentary Practice Risk & Continuity Checklist for your practice', body: (failed?.body || '').trim() }
}).filter((d) => d.body.length > 50)

console.log('\n== 3. stage follow-up + resend drafts into Kabir\u2019s Mail ==')
const drafts = [
  ...OPENERS.map((o) => ({
    to: o.to,
    subject: 'Following up: your Practice Risk & Continuity Checklist',
    body: followupBody(o.greet) + (o.hot ? '\n\nP.S. I kept tomorrow open for the Midlands practices — if a morning slot suits you better, say the word and I will make it work.' : ''),
  })),
  ...resends,
]
const stage = await apiPost(cookie, `/api/admin/exec/client/${KABIR_ID}/mail-drafts`, {
  campaign: 'sanlam-wave2 followup',
  drafts,
}, 60_000)
console.log('stage status:', stage.status, '|', JSON.stringify(stage.json))
if (!stage.json?.ok) process.exit(7)

console.log('\n== 4. verify pipeline ==')
const after = await apiGet(cookie, `/api/admin/exec/member-leads?email=${KABIR}&take=200`, 90_000)
console.log('pipeline total:', after.json?.total, '| byStage:', JSON.stringify(after.json?.byStage))

writeFileSync('scripts/kabir_wave3_result.json', JSON.stringify({
  loaded: { created: load.json?.createdCount, skipped: load.json?.skippedCount, deadStripped: load.json?.deadEmailsStripped, skippedDetail: load.json?.skipped },
  neverDelivered: never,
  draftsStaged: stage.json?.created,
  draftsSkipped: stage.json?.skipped,
  pipelineAfter: { total: after.json?.total, byStage: after.json?.byStage },
  walletAtRun: 35600, // R356 — ~R25 covers every staged send (EMAIL_SEND R1)
}, null, 1))
console.log('\nsaved scripts/kabir_wave3_result.json')
