// Find lead-sourcing capabilities in the treg catalog (free searches only).
import { login, apiPost } from './xpitch_common.mjs'
const cookie = await login('treg_search_caps')
const QUERIES = [
  'company search by industry and country',
  'find business email addresses of companies',
  'search businesses South Africa',
]
for (const q of QUERIES) {
  const r = await apiPost(cookie, '/api/admin/exec/treg/catalog', { tool: 'catalog_search', args: { query: q, limit: 8 } }, 60_000)
  const j = r.json || {}
  console.log(`\n### ${q}`)
  const rows = j.result || j.data || j.tools || []
  const list = Array.isArray(rows) ? rows : (rows.content || [])
  if (Array.isArray(list)) {
    for (const it of list.slice(0, 8)) {
      if (typeof it === 'string') { console.log('  ' + it.slice(0, 160)); continue }
      const t = it.text || ''
      console.log('  ' + String(t).slice(0, 400))
    }
  } else {
    console.log(JSON.stringify(j).slice(0, 500))
  }
  if (j.error) console.log('ERR:', j.error)
}
