#!/usr/bin/env node
/**
 * Johann Malherbe rescue (boss order 2026-12-07): his first search served
 * wellness/local-service pool leads (physio, yoga, biokinetics, interior
 * design) to a commercialization consultant for ENGINEERED products — that
 * is why he walked. This script:
 *   1. LOADS 11 ICP-aligned leads into his pipeline via the exec member-leads
 *      door: engineered-product companies (industrial IoT, med-device
 *      manufacturers, wearables, agritech scale-up) + operator-investor VCs,
 *      every row carrying the sourced contact, the why-fit against his four
 *      criteria and the verifiable source URL. The loader dedupes, strips
 *      provably dead addresses and pushes a "Fresh leads landed" notification.
 *   2. STAGES the follow-up email to Johann as a DRAFT in Kelo's Mail
 *      (trinitydirectint@gmail.com) via the client mail-drafts door — Kelo
 *      sees "1 draft waiting for your approval", checks it, presses Send.
 *      Nothing auto-sends: the press of Send is the approval.
 * Receipt → scripts/johann_leads_load_result.json.
 * Usage: OPS_SEAT_EMAIL=... OPS_SEAT_PASSWORD=... node scripts/johann_leads_load.mjs
 */
import { login, apiPost, apiGet } from './xpitch_common.mjs'
import { writeFileSync } from 'node:fs'

const JOHANN = 'johann@1618partners.com'
const KELO = 'trinitydirectint@gmail.com'
const CAMPAIGN = '1618 ICP rerun — engineered product & capital'

const LEADS = [
  {
    company: 'Addanode',
    contactName: 'Frank Guo',
    role: 'Founder',
    email: 'info@addanode.co.za',
    website: 'https://addanode.co.za',
    city: 'Johannesburg',
    industry: 'Industrial IoT hardware & machine vision',
    why: 'In-house engineered product (4G/LoRa field terminals, industrial gateways, 120k+ devices deployed) with addaScan machine vision — mining, manufacturing and water customers: exactly the commercial/supply-chain scaling brief.',
    sourceUrl: 'https://addanode.co.za/about',
    notes: 'Criterion 1+2. Sister brand addaScan (surface defect / dimensional inspection). Contact inbox info@ listed on the About page.',
  },
  {
    company: 'The Awareness Company',
    contactName: 'Priaash Ramadeen',
    role: 'Co-Founder & CEO',
    email: 'priaash@awarenesscompany.co.za',
    website: 'https://awarenesscompany.co.za',
    city: 'Johannesburg',
    industry: 'Deep tech — operational intelligence (HYDRA)',
    why: 'Validated product, $1.6M seed (Jan 2025, NEXT176/Old Mutual, Holocene, Catalyst Fund, E Squared, Jozi Angels) — now needs the commercial plan and operational infrastructure that hold up at Series A: criterion 3 verbatim.',
    sourceUrl: 'https://priaash.com/cv',
    notes: 'Criterion 3 + technical founder (ex-CSIR, ex-ThoroughTec). Personal address published by the CEO himself on his CV site.',
  },
  {
    company: 'Khoi Tech',
    contactName: 'Seati Moloi',
    role: 'CEO',
    email: 'info@khoi.africa',
    website: 'https://www.khoi.africa',
    city: 'Soweto, Johannesburg',
    industry: 'Consumer electronics — wearables & digital health',
    why: '100% black-owned hardware company building wearables against global brands — consumer electronics at retail scale needs exactly the commercialization, channel and supply-chain partner Johann offers.',
    sourceUrl: 'https://www.khoi.africa/contacts',
    notes: 'Criterion 1+2, technical founder-led. Corporate/bulk-order channel already active (Proudly SA directory, Instagram bulk enquiries). info@ published on the Contacts page.',
  },
  {
    company: 'Aerobotics',
    contactName: 'James Paterson',
    role: 'Co-Founder & CEO',
    email: 'hiring@aerobotics.com',
    website: 'https://www.aerobotics.com',
    city: 'Cape Town',
    industry: 'Agri-tech — crop analytics (drones + AI)',
    why: 'Scale-up growing pains: R452m raised over five rounds, global packhouse customers (SA, US, Chile), TrueFruit product suite commercialized across borders — margin, team and ops execution is the known breaking point at this stage.',
    sourceUrl: 'https://www.itweb.co.za/article/aerobotics-secures-r8m-seed-funding/VKA3WwMd1K9qrydZ',
    notes: 'Criterion 2+3. hiring@aerobotics.com is the founder-published inbox (Benji Meltzer, co-founder, posted it himself on LinkedIn for roles-contact). Verify-fit on first touch before pitching.',
  },
  {
    company: 'Lodox',
    role: 'Executive team',
    email: 'info@lodox.com',
    website: 'https://www.lodox.com',
    city: 'Johannesburg',
    industry: 'Medical imaging — digital X-ray manufacturing',
    why: 'Established SA manufacturer (Xmplar-DR trauma imaging, Exero-DR forensic) exporting through a North American office — international scaling of an engineered product: supply-chain, distribution and commercial infrastructure brief.',
    sourceUrl: 'https://www.lodox.com/contact',
    notes: 'Criterion 1+2. Role inboxes (info@/sales@) published on the Contact page; ask for the MD/COO on first touch.',
  },
  {
    company: 'Qwili',
    contactName: 'Thandwe',
    role: 'Co-founder team',
    email: 'info@qwili.africa',
    website: 'https://qwili.africa',
    city: 'Cape Town',
    industry: 'Fintech hardware — NFC smartcard device + app',
    why: '$1.2M seed (TechCrunch) to scale a physical device + app product into informal retail — hardware manufacturing ramp, unit economics and merchant channel build is the commercialization brief Johann serves.',
    sourceUrl: 'https://techcrunch.com/2022/07/28/south-african-startup-qwili-gets-1-2m-to-scale-its-app-and-low-cost-nfc-enabled-smartcard/',
    notes: 'Criterion 1+3. info@ published on the official site (qwili.africa security-notice page); crunchbase also lists thandwe@qwili.africa.',
  },
  {
    company: 'CapeBio',
    role: 'Executive team',
    email: 'info@capebiosa.com',
    website: 'https://capebiosa.com',
    city: 'Pretoria',
    industry: 'Molecular diagnostics manufacturing (genomics kits)',
    why: 'Established genomics-kit manufacturer with sales/distribution desks — production ramp, regulatory-led commercial plans and investor scrutiny preparation are the gap between a diagnostics lab and a scaled device business.',
    sourceUrl: 'https://capebiosa.com/contact.html',
    notes: 'Criterion 1+3. info@ (sales enquiries) + admin@ (general) published on the Contact page.',
  },
  {
    company: 'DISA Medinotec',
    role: 'Executive team',
    email: 'info@disamedinotec.co.za',
    website: 'https://www.disamedinotec.com',
    city: 'Northriding, Gauteng',
    industry: 'Medical devices — cardiovascular & airway (Outflo, CapeCross, Trachealator)',
    why: '201-500 employee device manufacturer with US distribution — engineered product at scale with regulatory, supply-chain and commercial infrastructure demands; the exact growing-pains profile.',
    sourceUrl: 'https://www.disamedinotec.com/contact',
    notes: 'Criterion 1+2. Successor/related to DISA Vascular (cardiology devices since 1999). info@ published on the Contact page (SA entity).',
  },
  {
    company: 'Cape Biologix',
    role: 'Commercial team',
    email: 'sales@capebiologix.com',
    website: 'https://capebiologix.com',
    city: 'Ndabeni, Cape Town',
    industry: 'Biotech manufacturing — plant-based recombinant proteins',
    why: 'ISO 13485 production subsidiary of Cape Bio Pharms manufacturing for research/diagnostic applications — production scaling, distributor network (EU/UK partners) and commercial planning fit the brief.',
    sourceUrl: 'https://capebiologix.com/contact',
    notes: 'Criterion 1. sales@ published on the Contact page (techsupport@ and people@ also listed).',
  },
  {
    company: 'Secha Capital',
    contactName: 'Masedi Madisha',
    role: 'Operator Investor',
    email: 'associate@sechacapital.com',
    website: 'https://www.sechacapital.com',
    city: 'Houghton, Johannesburg',
    industry: 'Venture capital — operator-investor model',
    why: 'Criterion 4 verbatim: hands-on investors fixing operational bottlenecks inside portfolio companies in SA traditional industries — a referral partner for Johann\u2019s commercialization work, not just a lead.',
    sourceUrl: 'https://www.sechacapital.com/contact',
    notes: 'associate@ published on the firm\u2019s Contact page. ZoomInfo lists Masedi Madisha as Operator Investor — ask for him/her by the firm inbox.',
  },
  {
    company: 'Agile Capital',
    role: 'Investments team',
    email: 'info@agilecapital.co.za',
    website: 'https://agilecapital.co.za',
    city: 'Illovo, Johannesburg',
    industry: 'Private equity — portfolio operational input',
    why: 'Black-owned PE firm whose stated model is active strategic input into portfolio companies — the PE-operating-partner channel for operational-fix mandates (criterion 4).',
    sourceUrl: 'https://agilecapital.co.za/landing',
    notes: 'info@ published on the landing page (+27 10 476 0690).',
  },
]

const cookie = await login('johann_leads_load')

console.log('== 1. load', LEADS.length, 'ICP-aligned leads into', JOHANN, '==')
const load = await apiPost(cookie, '/api/admin/exec/member-leads', {
  email: JOHANN,
  campaign: CAMPAIGN,
  leads: LEADS,
}, 120_000)
console.log('load status:', load.status, '|', JSON.stringify(load.json).slice(0, 500))
if (!load.json?.ok) process.exit(6)

console.log('\n== 2. verify his pipeline ==')
const after = await apiGet(cookie, `/api/admin/exec/member-leads?email=${JOHANN}&take=200`, 90_000)
console.log('total:', after.json?.total, '| byStage:', JSON.stringify(after.json?.byStage))
const mine = (after.json?.newest || []).filter((l) => (l.notes || '').includes('HQ-loaded lead'))
console.log('HQ-loaded rows visible:', mine.length)

console.log('\n== 3. find Kelo\u2019s seat id ==')
const lens = await apiGet(cookie, '/api/admin/exec', 120_000)
let keloId = null
const walk = (o) => {
  if (!o || typeof o !== 'object' || keloId) return
  if (Array.isArray(o)) return o.forEach(walk)
  if (String(o.email || '').toLowerCase() === KELO && o.id) keloId = o.id
  for (const k of Object.keys(o)) walk(o[k])
}
walk(lens.json)
console.log('kelo id:', keloId || 'NOT IN LENS — check member row of member-leads GET')

if (!keloId) {
  const krow = await apiGet(cookie, `/api/admin/exec/member-leads?email=${KELO}&take=1`, 60_000)
  console.log('member row full:', JSON.stringify(krow.json?.member))
  if (krow.json?.member?.id) keloId = krow.json.member.id
}
if (!keloId) process.exit(7)

console.log('\n== 4. stage the DRAFT into Kelo\u2019s Mail ==')
const SUBJECT = 'We reran your search, Johann — 11 aligned leads are in your pipeline'
const BODY = [
  'Hi Johann,',
  '',
  'Thank you for your patience, and my apologies for the silence — your message deserved a faster answer than it got.',
  '',
  'Straight answer first: your original search results were wrong for your business. The pipeline was serving pool leads from wellness and local-service categories (physiotherapy, yoga, interior design), which is nothing like the engineered-product and scale-stage companies you work with. I understand completely why that made you question whether the platform can serve you.',
  '',
  'So we reran the search properly against your own criteria: engineered or industrial product companies that need commercial, supply-chain and operational infrastructure; businesses where revenue is growing but margins and execution are straining; validated products preparing commercial plans for investors or boards; and the investors and operating partners who fix those bottlenecks. 11 leads are now loaded in your pipeline, each with the contact, a note on why it fits your brief, and the source link so you can check it yourself:',
  '',
  'Engineered product & manufacturing: Addanode (industrial IoT + machine vision, founder Frank Guo), Lodox (digital X-ray systems exported to North America), CapeBio (genomics diagnostics, Pretoria), DISA Medinotec (cardiovascular devices, US distribution), Cape Biologix (ISO 13485 biotech manufacturing, Cape Town), Khoi Tech (wearables, CEO Seati Moloi), Qwili (NFC fintech hardware, seed-funded).',
  '',
  'Scale-ups under growth strain: Aerobotics (R452m raised, global packhouse customers — CEO James Paterson) and The Awareness Company ($1.6M seed from Old Mutual\u2019s NEXT176 and others — CEO Priaash Ramadeen).',
  '',
  'Investor channel: Secha Capital (operator-investor model — Masedi Madisha\u2019s team) and Agile Capital (active portfolio operational input). Both are potential referral partners for your practice as much as clients.',
  '',
  'Where to find everything: log in at app.trinitydirect.co.za with your johann@1618partners.com account and open the Leads view. Your captured details from the first round are there too (the four original rows plus this batch, tagged "1618 ICP rerun — engineered product & capital"). The assessment you requested via the portal is effectively this rerun — consider it done, with this email as the input you asked for.',
  '',
  'One request: look at the batch and tell me honestly whether these are aligned. If they are, the platform continues exactly as we discussed — the starter commitment is R550 for five managed leads, and nothing is payable until you decide the platform earns it. If they are not aligned, tell me where the search is wrong and we will tune it before you pay a cent.',
  '',
  'I would also gladly walk you through the pipeline on a 15-minute call this week — reply with a day and time that suits you and I will send the link.',
  '',
  'Best,',
  'Kelo',
  '',
  'Kelo Martins · Trinity Direct Consortium · app.trinitydirect.co.za',
].join('\n')

const draft = await apiPost(cookie, `/api/admin/exec/client/${keloId}/mail-drafts`, {
  campaign: 'johann-1618-partners-followup',
  drafts: [{ to: JOHANN, subject: SUBJECT, body: BODY }],
}, 60_000)
console.log('draft status:', draft.status, '|', JSON.stringify(draft.json))
if (!draft.json?.ok) process.exit(8)

writeFileSync('scripts/johann_leads_load_result.json', JSON.stringify({
  loaded: load.json,
  pipelineAfter: { total: after.json?.total, byStage: after.json?.byStage, hqLoaded: mine.length },
  keloId,
  draft: draft.json,
}, null, 1))
console.log('\nsaved scripts/johann_leads_load_result.json')
