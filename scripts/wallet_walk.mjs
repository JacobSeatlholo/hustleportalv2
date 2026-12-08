// Read-only BEFORE state: every REAL (non-QA, non-internal) account + wallet.
import { login, apiGet } from './xpitch_common.mjs'
import { writeFileSync } from 'node:fs'
const cookie = await login('wallet_walk')
const lens = await apiGet(cookie, '/api/admin/exec', 120_000)
const seen = new Map()
const noise = (e) => /@bhqa\.co\.za|@hustleqa\.example\.com|@businesshustle\.co\.za|probe|noreply|@hustleportal\./i.test(e)
const walk = (o) => {
  if (!o || typeof o !== 'object') return
  if (Array.isArray(o)) return o.forEach(walk)
  if (o.id && o.email && typeof o.email === 'string' && o.name !== undefined && !o.subject && !o.company) {
    if (!seen.has(o.id)) seen.set(o.id, { id: o.id, email: o.email, name: o.name || '' })
  }
  for (const k of Object.keys(o)) walk(o[k])
}
walk(lens.json)
const humans = [...seen.values()].filter((u) => u.email && !noise(u.email))
console.log('real accounts:', humans.length)
const out = []
for (const u of humans) {
  let w = null, err = ''
  try {
    const d = await apiGet(cookie, `/api/admin/exec/client/${u.id}`, 45_000)
    w = d.json?.client?.wallet?.balance ?? null
    if (w === null) err = 'no-wallet-field'
  } catch (e) { err = String(e).slice(0, 40) }
  console.log(`${String(w).padStart(8)} | ${u.email.padEnd(36)} | ${u.name.slice(0, 26).padEnd(26)} | ${u.id}`)
  out.push({ ...u, walletBefore: w, err })
}
writeFileSync('scripts/wallet_walk_before.json', JSON.stringify(out, null, 1))
