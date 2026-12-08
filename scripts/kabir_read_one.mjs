// Read one wave-2 SENT row's body (the offer copy Kabir actually sent).
import { login, apiGet } from './xpitch_common.mjs'
const cookie = await login('kabir_read_one')
const r = await apiGet(cookie, '/api/admin/exec/mail?q=seatlholojacob&limit=3', 60_000)
for (const row of (r.json?.emails || []).slice(0, 2)) {
  console.log('===', row.status, row.provider, '| to', row.toEmail, '| [', row.campaign, ']')
  console.log('SUBJECT:', row.subject)
  console.log('BODY:')
  console.log(row.body)
  console.log()
}
