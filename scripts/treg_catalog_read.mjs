import { login, apiGet } from './xpitch_common.mjs'
const cookie = await login('treg_catalog_read')
const c = (await apiGet(cookie, '/api/admin/exec/treg/catalog?fresh=1', 90_000)).json || {}
console.log('ok:', c.ok, '| tools:', c.toolCount, '| endpoints:', c.endpointCount, c.error || '')
for (const t of c.tools || []) {
  for (const e of t.endpoints || []) {
    console.log(`- [${t.name}] ${e.id || e.endpointId || e.name} :: ${String(e.description || t.description || '').slice(0, 110)}`)
  }
}
