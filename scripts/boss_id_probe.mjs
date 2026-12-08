import { login, apiGet } from './xpitch_common.mjs'
const cookie = await login('boss_id_probe')
const lens = (await apiGet(cookie, '/api/admin/exec/member-leads?email=ceo@businesshustle.co.za&take=50', 60_000)).json
console.log('member-leads lens for ceo@:', JSON.stringify(lens).slice(0, 400))
const sweep = (await apiGet(cookie, '/api/admin/exec/welcome-sweep?email=ceo@businesshustle.co.za', 60_000)).json
console.log('welcome-sweep:', JSON.stringify(sweep).slice(0, 400))
