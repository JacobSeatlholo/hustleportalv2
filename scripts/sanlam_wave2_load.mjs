#!/usr/bin/env node
/**
 * Sanlam DFU wave-2 load (boss order 2026-12-06): 28 contactable,
 * finance-relevant professional-practice leads in and around Pietermaritzburg
 * — the boss's "SME founders & directors of professional practices" segment.
 * Every row carries a working channel (email or phone/WhatsApp) seen verbatim
 * in the firm's own listing/site snippet; sourceUrl points at that evidence.
 * NO demand-post rows this wave: Reddit/fetch date verification failed (403s),
 * and the freshness law exists because of Kabir's wave-1 complaint — rows
 * without a proven date would recreate it.
 *
 * POST /api/admin/exec/member-leads (50/call cap, dead emails auto-stripped,
 * push notification fires to Kabir's pocket). Read-back via the GET lens.
 *
 * Usage: OPS_SEAT_EMAIL=... OPS_SEAT_PASSWORD=... node scripts/sanlam_wave2_load.mjs
 */
import { login, apiPost, apiGet } from './xpitch_common.mjs'
import { writeFileSync } from 'node:fs'

const NAME = 'sanlam_wave2_load'
const cookie = await login(NAME)

const P = 'Pietermaritzburg'
const CITY = { P, H: 'Hilton' }
const WHY_PRACTICE = 'SME founder/director of a professional practice — the Sanlam fit: business assurance, key-person cover, group retirement/medical schemes for staff, buy-sell funding, plus the owner’s personal wealth and estate planning.'

const rows = [
  // ── Accountants & tax ──
  { company: 'FAS Chartered Accountants', email: 'faizshafiq@FASCharteredAccountants.com', phone: '078 459 6633', address: '565 Jabu Ndlovu Street', city: CITY.P, industry: 'Accountants — chartered', website: 'https://fascharteredaccountants.co.za', sourceUrl: 'https://fascharteredaccountants.co.za', why: WHY_PRACTICE, notes: 'Owner-run chartered practice; contact email and phone published on the firm’s own site. Open line: staff group schemes + the owner’s own retirement planning.' },
  { company: 'Latiff Accounting Incorporated', email: 'latiff@latiffinc.co.za', phone: '033 811 1846', city: CITY.P, industry: 'Accountants', website: 'https://latiffinc.co.za', sourceUrl: 'https://latiffinc.co.za/contact-us', why: WHY_PRACTICE, notes: 'Contact published on the firm’s contact page (phone 033 8111 846 on site).' },
  { company: 'SRD Accountants (Chartered)', email: 'info@srd-accountants.co.za', city: CITY.P, industry: 'Accountants — chartered', website: 'https://srd-accountants.co.za', sourceUrl: 'https://srd-accountants.co.za/contact.html', why: WHY_PRACTICE, notes: 'Email published on the practice contact page; serves Pietermaritzburg and greater KZN. Also covers Hilton (srd-accountants.co.za/areas/hilton-accountants.html).' },
  { company: 'M R Parak Incorporated', email: 'info@mrparakinc.co.za', address: '63 Howick Road, Wembley', city: CITY.P, industry: 'Accountants', website: 'https://mrparakinc.co.za', sourceUrl: 'https://mrparakinc.co.za', why: WHY_PRACTICE, notes: 'Email + Wembley address published on the firm’s home page. (Phone on site was truncated in the listing — do not dial blind, confirm on the site first.)' },

  // ── Attorneys & fiduciary ──
  { company: 'Tatham Wilkes Attorneys', email: 'info@tathamwilkes.co.za', phone: '033 345 3501 / 082 900 6891', city: CITY.P, industry: 'Attorneys — family law, estate planning', website: 'https://www.tathamwilkes.co.za', sourceUrl: 'https://www.tathamwilkes.co.za/OurExpertise/ExpertiseDetail.aspx?ServiceID=28', why: WHY_PRACTICE + ' Estate-planning practice = bond/moving and retire segments adjacent.', notes: 'Estate planning and administration is a listed expertise; numbers published on their expertise page.' },
  { company: 'MDP Attorneys', email: 'morne@mdpattorneys.co.za', phone: '033 342 0738', address: '32 Taunton Road area', city: CITY.P, industry: 'Attorneys', website: 'https://www.mdpattorneys.co.za', sourceUrl: 'https://www.mdpattorneys.co.za', why: WHY_PRACTICE, notes: 'Two partner emails published (morne@, alysha@); start with morne@.' },
  { company: 'MGF Attorneys', email: 'mike@mgfattorneys.co.za', phone: '033 343 1100 / 082 800 5257', city: CITY.P, industry: 'Attorneys', website: 'https://www.lawyer.co.za', sourceUrl: 'https://www.lawyer.co.za/Attorney%20search%20results.php?category=General&province=KWAZULU-NATAL&town=DURBAN&submit=', why: WHY_PRACTICE, notes: 'Listed on the lawyer.co.za attorney search with KZN Midlands numbers.' },
  { company: 'Deale Attorneys', email: 'patrick@deale.co.za', phone: '083 375 8771', city: CITY.H, industry: 'Attorneys', sourceUrl: 'https://www.attorneys.co.za/CompanyHomePage.asp?CompanyID=1770', why: WHY_PRACTICE, notes: 'Hilton practice, contact details from its attorneys.co.za directory page (name suffix on the email suggests the principal is Patrick Deale — confirm on first call).' },
  { company: 'AG Jenkins Attorneys', email: 'mail@agjenkins.co.za', phone: '033 386 2509', city: CITY.H, industry: 'Attorneys — wills, trusts, estate planning', website: 'https://agjenkins.co.za', sourceUrl: 'https://agjenkins.co.za', why: WHY_PRACTICE + ' Fiduciary/wills practice: their clients ARE the first-time homebuyers and retiring segments — a two-way referral partnership.', notes: 'Hilton and Gillitts offices; fiduciary, wills, trusts, estate planning, conveyancing.' },
  { company: 'PP Ngubane Attorneys', email: 'phumlanippn@outlook.com', phone: '063 051 0185', address: 'Building B, Top Floor, Bird Street area', city: CITY.P, industry: 'Attorneys — boutique', sourceUrl: 'https://www.facebook.com/KasiEconomy/posts/ngubane-pp-attorneys-is-a-pietermaritzburg-firm-offering-strategic-legal-support/1553171373511518', why: WHY_PRACTICE, notes: 'Black-owned boutique PMB firm featured by Kasi Economy; contact published in the feature. Confirm the street address on first touch.' },
  { company: 'Hollander Inc (PH Attorneys correspondent practice)', email: 'claims@phattorneys.co.za', phone: '011 472 8700 (contact centre)', city: CITY.P, industry: 'Attorneys — correspondent network', website: 'https://phattorneys.co.za', sourceUrl: 'https://phattorneys.co.za', why: WHY_PRACTICE, notes: 'Correspondent firm covering PMB, Howick, Pinetown, Chatsworth, Umlazi; the 011 number is the national contact centre, not a PMB line.' },

  // ── Dental ──
  { company: 'Dr John Bronner Dental', email: 'info@jwbronner.co.za', phone: '033 347 7540', city: CITY.P, industry: 'Dental practice', website: 'https://jwbronner.co.za', sourceUrl: 'https://jwbronner.co.za/contact', why: WHY_PRACTICE, notes: 'Practices in PMB and Durban; contact page carries the email + practice line.' },
  { company: 'LRM Dental Care', email: 'info@lrmdentalcare.co.za', phone: '033 342 0232', city: CITY.P, industry: 'Dental practice', website: 'https://lrmdentalcare.co.za', sourceUrl: 'https://www.pietermaritzburgtourism.co.za/listings/services/medical', why: WHY_PRACTICE, notes: 'Also on the PMB tourism services listing (phone 033 342 0232). WhatsApp chat available on their site.' },
  { company: 'Cassimjee Dental', email: 'info@cassimjeedental.co.za', phone: '033 345 3143 / WhatsApp 064 843 9170', address: '420 Jabu Ndlovu Street', city: CITY.P, industry: 'Dental practice', website: 'https://www.cassimjeedental.co.za', sourceUrl: 'https://www.cassimjeedental.co.za/contact.html', why: WHY_PRACTICE, notes: 'WhatsApp line published — the friendliest channel for a personal introduction.' },
  { company: 'Central Dental (Dr Naidu)', email: 'drnaidudental2@gmail.com', phone: '033 345 0090', city: CITY.P, industry: 'Dental practice', website: 'https://centraldental.co.za', sourceUrl: 'https://centraldental.co.za', why: WHY_PRACTICE, notes: 'Owner-dentist practice; email + phone on the home page.' },
  { company: 'M M Zuma Dental Therapy', contactName: 'Mbali Mitchell Zuma', email: 'MITCHY.ZUMA@GMAIL.COM', phone: '063 544 0534', address: '108 Retief Street', city: CITY.P, industry: 'Dental therapy — owner-operator', sourceUrl: 'https://doctorsnearme.co.za/drWebsite/Mbali%20Mitchell%20Zuma@1e3', why: WHY_PRACTICE, notes: 'Owner-operator listed with full contact details on the doctorsnearme directory.' },
  { company: 'Parklane Dental', phone: '033 342 7420 / WhatsApp 076 805 3056', address: '12 Chief Albert Luthuli Road', city: CITY.P, industry: 'Dental practice', website: 'https://www.parklanedental.co.za', sourceUrl: 'https://www.parklanedental.co.za/contact-us', why: WHY_PRACTICE, notes: 'No email published — WhatsApp is the open channel.' },
  { company: 'Dr Bhagwan Dental', phone: '033 391 0674 / WhatsApp 082 974 1284', address: 'Shop 10 Truro Plaza, Khan Road, Northdale', city: CITY.P, industry: 'Dental practice', website: 'https://drbhagwan.co.za', sourceUrl: 'https://drbhagwan.co.za/contact-us', why: WHY_PRACTICE, notes: 'WhatsApp published on the contact page.' },

  // ── Optometry ──
  { company: 'SF Ndlovu Optometrist', phone: '033 345 4848', address: 'Shop 14, Laager Centre, 88 Church Street', city: CITY.P, industry: 'Optometry — independent', sourceUrl: 'https://www.gems.gov.za/-/media/Healthcare-Providers-PDFS/network-of-healthcare-providers-pdfs-monthly-update/Primary-healthcare/optometry/GEMS-Optometry-Network-Providers---KwaZulu-Natal.pdf', why: WHY_PRACTICE, notes: 'Independent practice on the GEMS KZN optometry network list (practice number 0678821).' },
  { company: 'Deresh Panday Optometrist t/a Osman’s Optical', phone: '033 342 2294 / 033 387 1585', address: 'Rose Medical Centre, 13 Bombay Road, Northdale', city: CITY.P, industry: 'Optometry — owner-operator', sourceUrl: 'https://www.facebook.com/KasiHustler/posts/ncedile-ngobese-is-an-optometrist-by-profession-her-company-optical-inc-is-based/422112729620477', why: WHY_PRACTICE, notes: 'Owner-optometrist practice with both PMB numbers published in the Kasi Hustler feature.' },
  { company: 'Moffatt Optical Cascades', phone: '033 347 1888 / WhatsApp 079 096 7840', city: CITY.P, industry: 'Optometry — franchise store', website: 'https://www.vsion.co.za/moffatt-optical', sourceUrl: 'https://www.vsion.co.za/moffatt-optical', why: WHY_PRACTICE, notes: 'Franchise store owner-operator at Cascades; store email truncated in the listing — phone/WhatsApp first.' },

  // ── Veterinary ──
  { company: 'Clarendon Veterinary Clinic', email: 'admin@clarendonvet.co.za', address: '101 Roberts Road, Clarendon', city: CITY.P, industry: 'Veterinary clinic — owner-operated', website: 'https://www.clarendonvet.co.za', sourceUrl: 'https://www.clarendonvet.co.za/contact', why: WHY_PRACTICE, notes: 'Email on the clinic contact page.' },
  { company: 'Vet House', email: 'vethouse@mweb.co.za', phone: '033 342 4698', address: '339 Prince Alfred Street (Hilton branch too)', city: CITY.P, industry: 'Veterinary hospital', website: 'https://vethouse.co.za', sourceUrl: 'https://vethouse.co.za/contact', why: WHY_PRACTICE, notes: 'Main hospital + Hilton branch — two locations, one owner group.' },
  { company: 'Hayfields Vet', email: 'admin@hayfieldsvet.co.za', phone: '083 977 7652 (after hours)', address: '86 Cleland Road, Hayfields', city: CITY.P, industry: 'Veterinary clinic', website: 'https://www.hayfieldsvet.co.za', sourceUrl: 'https://www.hayfieldsvet.co.za', why: WHY_PRACTICE, notes: 'Email + WhatsApp on the site.' },

  // ── Security & SME services ──
  { company: 'MIT Security', email: 'info@mitsecurity.co.za', phone: '033 817 1111 / 079 751 9237', address: 'Viola Place', city: CITY.P, industry: 'Security services SME', website: 'https://mitsecurity.co.za', sourceUrl: 'https://mitsecurity.co.za/contact-us', why: WHY_PRACTICE, notes: 'Owner-run security SME; contact page carries email + cell.' },
  { company: 'Khuselani Security', email: 'mail@khuselani.co.za', city: CITY.P, industry: 'Security services SME', sourceUrl: 'https://www.facebook.com/groups/211474239611769/posts/2030031997755975', why: WHY_PRACTICE, notes: 'PMB company email published in the local business-contacts Facebook group post.' },
  { company: 'Vusa Security PMB', email: 'admin@vusapmb.co.za', city: CITY.P, industry: 'Security services SME', sourceUrl: 'https://www.facebook.com/groups/211474239611769/posts/2030031997755975', why: WHY_PRACTICE, notes: 'Same local contacts listing.' },
  { company: 'PMB Security', email: 'info@pmbsecurity.co.za', city: CITY.P, industry: 'Security services SME', sourceUrl: 'https://www.facebook.com/groups/211474239611769/posts/2030031997755975', why: WHY_PRACTICE, notes: 'Same local contacts listing.' },
]

console.log('rows to load:', rows.length)
const post = await apiPost(cookie, '/api/admin/exec/member-leads', {
  email: 'wealthykabir@gmail.com',
  campaign: 'Sanlam done-for-you campaign (wave 2 — finance perfect, PMB/KZN)',
  leads: rows,
}, 120_000)
console.log('status:', post.status)
console.log('created:', post.json?.createdCount, '| skipped:', post.json?.skippedCount, '| deadEmailsStripped:', post.json?.deadEmailsStripped)
for (const s of post.json?.skipped || []) console.log('  SKIPPED:', s.company, '—', s.reason)

// Read-back verification
const lens = await apiGet(cookie, '/api/admin/exec/member-leads?email=wealthykabir@gmail.com&take=200', 90_000)
const stages = JSON.stringify(lens.json?.byStage)
console.log('pool after load — total:', lens.json?.total, 'byStage:', stages)
writeFileSync('scripts/sanlam_wave2_result.json', JSON.stringify({ post: post.json, lens: lens.json }, null, 1))
console.log('saved scripts/sanlam_wave2_result.json')
