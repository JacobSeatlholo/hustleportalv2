#!/usr/bin/env node
/**
 * TREG founder supply for THE BOSS's own outreach (boss order 2026-12-08:
 * "use treg to get the leads as there is balance there").
 *
 * 1. Checks the prepaid treg balance (pool/verify door).
 * 2. Three metered descovo natural-language company searches through the exec
 *    probe door — the Founding-100 recruitment ICP per metro (accountants
 *    JHB, law + vets PTA, estate agencies + home services CPT), 20 rows each.
 * 3. Finds a work email per row via treg.people.email.find (best-of-35
 *    routing, ~$0.001/email) for rows with a domain.
 * 4. Lands every row on ceo@businesshustle.co.za's bench via the exec
 *    member-leads door (campaign-tagged, why-fit + verifiable source on each).
 * Non-ZA rows are dropped (the whole engine is ZA-locked).
 * Receipt → scripts/boss_treg_supply_result.json.
 * Usage: OPS_SEAT_EMAIL=... OPS_SEAT_PASSWORD=... node scripts/boss_treg_supply.mjs
 */
import { login, apiGet, apiPost } from './xpitch_common.mjs'
import { writeFileSync } from 'node:fs'

const BOSS = 'ceo@businesshustle.co.za'
const CAMPAIGN = 'Founding 100 — boss recruitment outreach (treg)'
const PROBE = '/api/admin/exec/treg/catalog'
const SEARCHES = [
  { city: 'Johannesburg', q: 'owner-operated accounting firms and bookkeeping practices in Johannesburg South Africa' },
  { city: 'Pretoria', q: 'owner-operated law firms and veterinary clinics in Pretoria South Africa' },
  { city: 'Cape Town', q: 'owner-operated estate agencies and home services businesses in Cape Town South Africa' },
]
const PAGE = 20
const EMAIL_FIND_CAP = 40

const cookie = await login('boss_treg_supply')

const bal = (await apiGet(cookie, '/api/admin/exec/pool/verify', 60_000)).json || {}
const balanceUsd = bal?.treg?.balanceUsd ?? null
console.log('treg balance before: $' + (balanceUsd ?? 'unknown'))

// the email finder's call template, read free from the catalog
const spec = (await apiPost(cookie, PROBE, { tool: 'catalog_get', args: { endpoint_id: 'treg.people.email.find' } }, 60_000)).json?.body?.endpoint || {}
const tpl = spec?.example?.call_template || spec?.call_template || null
console.log('email.find template:', tpl ? 'found' : 'none — will use {domain, name}')

const rows = []
const searchReceipts = []
for (const s of SEARCHES) {
  const r = await apiPost(cookie, PROBE, {
    tool: 'call',
    endpointId: 'descovo.companies.search.natural_language',
    args: { params: { query: s.q, pageSize: PAGE } },
    maxCostUsd: 0.7,
  }, 60_000)
  const j = r.json || {}
  const data = j?.body?.data?.data || []
  console.log(`[${s.city}] ok=${j.ok} cost=$${j.costUsd} rows=${data.length} ${j.error || ''}`)
  searchReceipts.push({ city: s.city, query: s.q, ok: j.ok, costUsd: j.costUsd, rows: data.length, error: j.error, budget: j.budget })
  for (const c of data) {
    const country = c?.location_consensus?.country_code || c?.location_name || ''
    if (country && !/ZAF|South Africa/i.test(String(country))) continue
    const domain = Array.isArray(c.domains) && c.domains[0] ? c.domains[0] : null
    const website = Array.isArray(c.websites) && c.websites[0] ? c.websites[0] : (domain ? `https://${domain}` : null)
    const name = c.preferred_name || (Array.isArray(c.names) && c.names[0]) || (domain ? domain.replace(/\.[a-z.]+$/, '') : null)
    if (!name) continue
    rows.push({
      company: String(name).trim().slice(0, 120),
      website,
      domain,
      city: c?.location_consensus?.city || s.city,
      industry: Array.isArray(c.li_industries) && c.li_industries[0]?.name ? c.li_industries[0].name : (Array.isArray(c.standard_industries) && c.standard_industries[0] ? String(c.standard_industries[0]) : null),
      employees: c?.employee_count_consensus?.gte ?? null,
      desc: String(c.li_description || c.li_headline || '').slice(0, 220),
      linkedin: c.linkedin_primary_slug ? `https://www.linkedin.com/company/${c.linkedin_primary_slug}` : null,
    })
  }
}
console.log('ZA rows collected:', rows.length)

// dedupe by company+domain
const seen = new Set()
const deduped = rows.filter((r) => {
  const k = (r.company || '').toLowerCase() + '|' + (r.domain || '')
  if (seen.has(k)) return false
  seen.add(k)
  return true
})
console.log('after dedupe:', deduped.length)

// find a work email per row (cheap, best-of-35 routing)
let emailCost = 0
let emailsFound = 0
for (const r of deduped.slice(0, EMAIL_FIND_CAP)) {
  if (!r.domain) continue
  const params = tpl ? safeTemplate(tpl, r) : { domain: r.domain, name: r.company }
  const f = await apiPost(cookie, PROBE, {
    tool: 'call',
    endpointId: 'treg.people.email.find',
    args: { params },
    maxCostUsd: 0.01,
  }, 45_000)
  const j = f.json || {}
  emailCost += Number(j.costUsd || 0)
  const body = j.body ?? {}
  const email = body.email || body.data?.email || body.data?.emails?.[0] || (typeof body === 'string' ? body : null)
  if (email && /@/.test(String(email))) { r.email = String(email).slice(0, 160); emailsFound++ }
}
console.log(`emails found: ${emailsFound}/${Math.min(deduped.length, EMAIL_FIND_CAP)} (cost $${emailCost.toFixed(4)})`)

// land on the boss's bench, 50 per call (door cap)
const leadRows = deduped.map((r) => ({
  company: r.company,
  ...(r.email ? { email: r.email } : {}),
  website: r.website,
  city: r.city,
  industry: r.industry || 'Owner-operated business',
  why: `Founder-led ${r.industry || 'owner-operated'} business in ${r.city}${r.employees ? ` (${r.employees} people)` : ''} — matches your Founding-100 recruitment ICP: an owner-operator who markets for clients and would subscribe for a steady lead flow.${r.desc ? ` Their own words: "${r.desc}"` : ''}`,
  sourceUrl: r.website || r.linkedin,
  notes: `Sourced via treg (descovo natural-language company search, ${CAMPAIGN}).${r.linkedin ? ` LinkedIn: ${r.linkedin}` : ''}${r.email ? ' Email: provider-found, verify before send.' : ' No email on file yet — work the website.'}`,
}))

const posted = []
for (let i = 0; i < leadRows.length; i += 50) {
  const chunk = leadRows.slice(i, i + 50)
  const p = await apiPost(cookie, '/api/admin/exec/member-leads', { email: BOSS, campaign: CAMPAIGN, leads: chunk }, 90_000)
  console.log(`bench load ${i / 50 + 1}:`, JSON.stringify(p.json).slice(0, 220))
  posted.push(p.json)
}

// read-back
const lens = (await apiGet(cookie, `/api/admin/exec/member-leads?email=${BOSS}&take=1`, 60_000)).json || {}
console.log('book now:', JSON.stringify({ total: lens.total, byStage: lens.byStage }))

const balAfter = (await apiGet(cookie, '/api/admin/exec/pool/verify', 60_000)).json || {}
console.log('treg balance after: $' + (balAfter?.treg?.balanceUsd ?? 'unknown'))

writeFileSync('scripts/boss_treg_supply_result.json', JSON.stringify({
  boss: BOSS, campaign: CAMPAIGN, balanceBefore: balanceUsd, balanceAfter: balAfter?.treg?.balanceUsd ?? null,
  searches: searchReceipts, zaRowsCollected: rows.length, deduped: deduped.length, emailsFound, emailCostUsd: emailCost,
  benchPosts: posted, bookNow: { total: lens.total, byStage: lens.byStage },
}, null, 1))
console.log('saved scripts/boss_treg_supply_result.json')

function safeTemplate(tpl, r) {
  try {
    const parsed = JSON.parse(tpl)
    const s = JSON.stringify(parsed.params || {})
      .replaceAll('example.com', r.domain || '')
      .replaceAll('Stripe', r.company || '')
    return JSON.parse(s)
  } catch {
    return { domain: r.domain, name: r.company }
  }
}
