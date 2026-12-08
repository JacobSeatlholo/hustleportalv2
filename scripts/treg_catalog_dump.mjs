import { login, apiGet } from './xpitch_common.mjs'
import { writeFileSync } from 'node:fs'
const cookie = await login('treg_catalog_dump')
const c = (await apiGet(cookie, '/api/admin/exec/treg/catalog', 90_000)).json || {}
writeFileSync('scripts/treg_catalog.json', JSON.stringify(c, null, 1))
for (const t of c.tools || []) {
  console.log(`\n== ${t.name} :: ${String(t.description || '').slice(0, 200)}`)
  const keys = Object.keys(t).filter(k => k !== 'description')
  for (const k of keys) {
    const v = t[k]
    if (v == null) continue
    const s = typeof v === 'string' ? v : JSON.stringify(v)
    console.log(`   ${k}: ${s.slice(0, 260)}`)
  }
}
