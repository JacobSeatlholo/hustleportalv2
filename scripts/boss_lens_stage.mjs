// Stage spread within the newest rows the UI can actually show (take 200/500 window check).
import { login, apiGet } from './xpitch_common.mjs'
const cookie = await login('boss_lens_stage')
const lens = (await apiGet(cookie, '/api/admin/exec/member-leads?email=ceo@businesshustle.co.za&take=200', 90_000)).json || {}
const rows = lens.newest || []
const byStage = {}
for (const r of rows) byStage[r.stage] = (byStage[r.stage] || 0) + 1
console.log('newest-200 stage mix:', JSON.stringify(byStage))
console.log('newest createdAt:', rows[0]?.createdAt, '| oldest in window:', rows[rows.length - 1]?.createdAt)
console.log('total book:', lens.total, '| byStage all:', JSON.stringify(lens.byStage))
