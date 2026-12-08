// Find the owner/boss account among internal/exec accounts on the roster.
import { login, apiGet } from './xpitch_common.mjs'
import { writeFileSync } from 'node:fs'
const cookie = await login('boss_account_lookup')
const j = (await apiGet(cookie, '/api/admin/exec?scope=roster', 120_000)).json || {}
const roster = j.roster || []
const internal = roster.filter(r => /businesshustle|@hustleportal|hustle\.co|boss|owner/i.test(r.email || ''))
console.log('roster rows:', roster.length)
console.log('candidate boss rows:', JSON.stringify(internal.map(r => ({ email: r.email, name: r.name, id: r.id, role: r.role })), null, 1))
writeFileSync('scripts/boss_account_lookup.json', JSON.stringify({ candidates: internal.map(r => ({ email: r.email, name: r.name, id: r.id })) }, null, 1))
