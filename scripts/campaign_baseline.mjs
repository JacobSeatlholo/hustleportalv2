// Baseline v2: top-level keys + kpis + money numbers for the signup campaign.
import { login, apiGet } from './xpitch_common.mjs'
import { writeFileSync } from 'node:fs'
const cookie = await login('campaign_baseline')
const j = (await apiGet(cookie, '/api/admin/exec', 120_000)).json || {}
console.log('top-level keys:', Object.keys(j).join(', '))
console.log('kpis:', JSON.stringify(j.kpis))
const moneyKeys = Object.fromEntries(Object.entries(j).filter(([k, v]) => /money|topup|revenue|cash|mrr/i.test(k)))
console.log('money-ish:', JSON.stringify(moneyKeys).slice(0, 600))
writeFileSync('scripts/campaign_baseline.json', JSON.stringify({ topLevel: Object.keys(j), kpis: j.kpis, moneyKeys }, null, 1))
console.log('saved scripts/campaign_baseline.json')
