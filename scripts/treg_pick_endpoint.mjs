// Pick the right treg endpoint for SA lead sourcing: full search results + catalog_get on finalists.
import { login, apiPost } from './xpitch_common.mjs'
const cookie = await login('treg_pick_endpoint')
const search = async (q, limit = 10) => {
  const r = await apiPost(cookie, '/api/admin/exec/treg/catalog', { tool: 'catalog_search', args: { query: q, limit } }, 60_000)
  return (r.json?.body?.results) || []
}
const cands = await search('search companies by industry country city')
console.log('## candidates for company search:')
for (const c of cands) console.log(`- ${c.endpoint_id} | $${c.usd_per_call ?? '?'} | works=${c.works} | ${c.name}`)
const desc = await search('business email addresses contact finder')
console.log('## candidates for email/contact finder:')
for (const c of desc.slice(0, 6)) console.log(`- ${c.endpoint_id} | $${c.usd_per_call ?? '?'} | works=${c.works} | ${c.name}`)
// full spec on the two most promising
for (const id of ['oceanio.companies.search', 'descovo.companies.search.natural_language']) {
  const g = await apiPost(cookie, '/api/admin/exec/treg/catalog', { tool: 'catalog_get', args: { endpoint_id: id } }, 60_000)
  const b = g.json?.body || {}
  console.log(`\n## SPEC ${id}`)
  console.log(JSON.stringify(b, null, 1).slice(0, 1500))
}
