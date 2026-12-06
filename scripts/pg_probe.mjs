#!/usr/bin/env node
// List databases + row counts in the embedded Postgres cluster (db_admin.mjs
// hardcodes the hustleportal DB name, which hides what actually exists).
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const require = createRequire(fileURLToPath(import.meta.url))
const { Client } = require('/home/z/my-project/pgtools/node_modules/pg')

const c = new Client({ host: '127.0.0.1', port: 54329, user: 'postgres', database: 'postgres' })
await c.connect()
const dbs = (await c.query("SELECT datname, pg_size_pretty(pg_database_size(datname)) sz FROM pg_database WHERE datistemplate=false ORDER BY pg_database_size(datname) DESC")).rows
console.log('databases:', JSON.stringify(dbs, null, 1))
for (const { datname } of dbs) {
  try {
    const cl = new Client({ host: '127.0.0.1', port: 54329, user: 'postgres', database: datname })
    await cl.connect()
    const t = (await cl.query("SELECT count(*) n FROM information_schema.tables WHERE table_schema='public'")).rows[0].n
    console.log(`  ${datname}: ${t} public tables`)
    if (t > 0) {
      const names = (await cl.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name LIMIT 80")).rows.map(r => r.table_name)
      console.log('   ', names.join(', '))
    }
    await cl.end()
  } catch (e) { console.log(`  ${datname}: ${e.message}`) }
}
await c.end()
