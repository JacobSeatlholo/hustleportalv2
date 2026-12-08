// ONE metered probe: the boss's ICP through the natural-language company search.
import { login, apiPost } from './xpitch_common.mjs'
import { writeFileSync } from 'node:fs'
const cookie = await login('treg_probe_descovo')
const r = await apiPost(cookie, '/api/admin/exec/treg/catalog', {
  tool: 'call',
  endpointId: 'descovo.companies.search.natural_language',
  args: { params: { query: 'owner-operated small businesses and professional practices in South Africa looking for more customers', pageSize: 10 } },
  maxCostUsd: 0.5,
}, 60_000)
const j = r.json || {}
console.log('ok:', j.ok, '| cost:', j.costUsd, '| callId:', j.callId)
console.log('budget:', JSON.stringify(j.budget))
console.log('body:', JSON.stringify(j.body, null, 1).slice(0, 2500))
writeFileSync('scripts/treg_descovo_probe.json', JSON.stringify(j, null, 1))
