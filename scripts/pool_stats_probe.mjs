// One-shot: exec lens → pool + team counters for the Discord update copy.
import { login, apiGet } from './xpitch_common.mjs'
import { writeFileSync } from 'node:fs'
const cookie = await login('pool_stats_probe')
const lens = await apiGet(cookie, '/api/admin/exec', 120_000)
const found = {}
const walk = (o, path) => {
  if (!o || typeof o !== 'object' || found.pool) return
  if (Array.isArray(o)) return o.forEach((x, i) => walk(x, `${path}[${i}]`))
  for (const [k, v] of Object.entries(o)) {
    if (/pool|verified|leadPool|aggregate/i.test(k) && v != null && typeof v !== 'object') {
      ;(found[path + '.' + k] = found[path + '.' + k] || []).push(String(v))
    }
    walk(v, `${path}.${k}`)
  }
}
walk(lens.json, 'root')
console.log(JSON.stringify(found, null, 1).slice(0, 3000))
writeFileSync('scripts/pool_stats_probe.json', JSON.stringify(found, null, 1))
