import { login, apiGet } from './xpitch_common.mjs'
const cookie = await login('engine_diag_check')
const j = (await apiGet(cookie, '/api/admin/exec/engine-diag', 90_000)).json || {}
console.log(JSON.stringify(j).slice(0, 700))
