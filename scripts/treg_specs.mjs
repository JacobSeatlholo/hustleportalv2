// Full input specs for the two finalist endpoints (free catalog_get calls).
import { login, apiPost } from './xpitch_common.mjs'
const cookie = await login('treg_specs')
for (const id of ['oceanio.companies.search', 'descovo.companies.search.natural_language', 'quickenrich.companies.search']) {
  const g = await apiPost(cookie, '/api/admin/exec/treg/catalog', { tool: 'catalog_get', args: { endpoint_id: id } }, 60_000)
  const e = g.json?.body?.endpoint || {}
  console.log(`\n===== ${id}`)
  console.log('cost:', JSON.stringify(e.cost?.usd ?? e.cost), '| works:', e.works)
  console.log('input body:', JSON.stringify(e.input?.body ?? {}, null, 1).slice(0, 2200))
  console.log('example:', JSON.stringify(e.example ?? e.examples ?? null).slice(0, 500))
  console.log('output fields:', JSON.stringify(e.output ?? e.response ?? e.returns ?? null).slice(0, 800))
}
