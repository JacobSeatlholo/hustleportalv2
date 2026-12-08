// Why can't the boss see their 618 NEW leads? Client desk read-back: projects + pipeline.
import { login, apiGet } from './xpitch_common.mjs'
import { writeFileSync } from 'node:fs'
const cookie = await login('boss_desk_read')
const d = (await apiGet(cookie, '/api/admin/exec/client/ceo@businesshustle.co.za', 90_000)).json || {}
writeFileSync('scripts/boss_desk.json', JSON.stringify(d, null, 1))
console.log('keys:', Object.keys(d).join(','))
if (d.projects) console.log('projects:', JSON.stringify(d.projects, null, 1).slice(0, 600))
if (d.pipeline || d.leads) console.log('pipeline/leads sample:', JSON.stringify((d.pipeline || d.leads).slice?.(0, 3), null, 1).slice(0, 500))
if (d.stats || d.counts) console.log('stats:', JSON.stringify(d.stats || d.counts).slice(0, 400))
if (d.member) console.log('member:', JSON.stringify(d.member))
