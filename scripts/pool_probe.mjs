import { login, apiGet, apiPost } from './xpitch_common.mjs'
const cookie = await login('pool_probe')
const stats = (await apiGet(cookie, '/api/admin/exec/pool-stats', 60_000)).json || {}
console.log('pool-stats:', JSON.stringify(stats).slice(0, 400))
// one broader-definition probe to see if the pool can serve the boss anything
const probe = await apiPost(cookie, '/api/admin/exec/client/ceo@businesshustle.co.za/pool',
  { definition: 'South African small businesses and owner-operated companies needing more customers', city: 'Johannesburg', limit: 40 }, 150_000)
console.log('probe:', JSON.stringify(probe.json).slice(0, 300))
