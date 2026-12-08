// DISA Medinotec email fix: the .co.za inbox failed reachability (stripped at
// load). Their contact page also publishes info@disamedinotec.com (US) —
// delete the row and reload it with the .com address. The loader re-checks
// reachability; the row lands with whatever address survives.
import { login, apiPost, apiDelete, apiGet } from './xpitch_common.mjs'
import { readFileSync, writeFileSync } from 'node:fs'
const receipt = JSON.parse(readFileSync('scripts/johann_leads_load_result.json', 'utf8'))
const disa = receipt.loaded.created.find((c) => c.company === 'DISA Medinotec')
if (!disa) { console.log('DISA row id not found in receipt'); process.exit(1) }
const cookie = await login('johann_disa_fix')
const del = await apiDelete(cookie, `/api/admin/exec/member-leads?email=johann@1618partners.com&ids=${disa.id}`)
console.log('delete:', del.status, '| removed:', del.json?.removed)
if (!del.json?.removed) process.exit(6)
const load = await apiPost(cookie, '/api/admin/exec/member-leads', {
  email: 'johann@1618partners.com',
  campaign: '1618 ICP rerun — engineered product & capital',
  leads: [{
    company: 'DISA Medinotec',
    role: 'Executive team',
    email: 'info@disamedinotec.com',
    website: 'https://www.disamedinotec.com',
    city: 'Northriding, Gauteng',
    industry: 'Medical devices — cardiovascular & airway (Outflo, CapeCross, Trachealator)',
    why: '201-500 employee device manufacturer with US distribution — engineered product at scale with regulatory, supply-chain and commercial infrastructure demands; the exact growing-pains profile.',
    sourceUrl: 'https://www.disamedinotec.com/contact',
    notes: 'Criterion 1+2. Successor/related to DISA Vascular (cardiology devices since 1999). info@ published on the Contact page (US entity inbox; the .co.za inbox failed reachability and was swapped for this one).',
  }],
}, 120_000)
console.log('reload:', load.status, '| created:', load.json?.createdCount, '| deadStripped:', load.json?.deadEmailsStripped)
const after = await apiGet(cookie, '/api/admin/exec/member-leads?email=johann@1618partners.com&take=200', 90_000)
const rows = (after.json?.newest || []).filter((l) => (l.notes || '').includes('HQ-loaded lead'))
const disa2 = rows.find((l) => l.company === 'DISA Medinotec')
console.log('pipeline total:', after.json?.total, '| HQ rows:', rows.length, '| DISA email now:', disa2?.email || 'STILL NONE')
writeFileSync('scripts/johann_disa_fix_result.json', { total: after.json?.total, hqRows: rows.length, disaEmail: disa2?.email ?? null })
