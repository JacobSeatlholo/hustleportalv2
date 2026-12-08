import { login, apiPost } from './xpitch_common.mjs'
const cookie = await login('email_find_diag')
// try the routed endpoint with just a domain
let r = await apiPost(cookie, '/api/admin/exec/treg/catalog', { tool: 'call', endpointId: 'treg.people.email.find', args: { params: { domain: 'compujobs.co.za' } }, maxCostUsd: 0.01 }, 45_000)
console.log('A domain-only:', JSON.stringify(r.json).slice(0, 400))
