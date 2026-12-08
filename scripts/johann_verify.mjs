// Verify Johann's 11 HQ-loaded rows: company → email (find the stripped one).
import { login, apiGet } from './xpitch_common.mjs'
import { writeFileSync } from 'node:fs'
const cookie = await login('johann_verify')
const r = await apiGet(cookie, '/api/admin/exec/member-leads?email=johann@1618partners.com&take=200', 90_000)
const rows = (r.json?.newest || []).filter((l) => (l.notes || '').includes('HQ-loaded lead'))
for (const l of rows) console.log(`${l.email ? 'OK ' : 'NO-EMAIL'} | ${l.company} | ${l.email || '—'} | ${l.role || ''} | ${(l.notes || '').slice(0, 60)}`)
writeFileSync('scripts/johann_verify.json', JSON.stringify(rows.map((l) => ({ company: l.company, email: l.email, role: l.role })), null, 1))
