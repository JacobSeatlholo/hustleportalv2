#!/usr/bin/env node
// Trace the R6,000 on Kabir's budget: wallet balance + the last 20 credit
// transactions (type, amount, description, balance-after, when). Read-only.
// Usage: node scripts/wallet_probe.mjs [email]
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const require = createRequire(fileURLToPath(import.meta.url))
const { Client } = require('/home/z/my-project/pgtools/node_modules/pg')

const EMAIL = process.argv[2] || 'wealthykabir@gmail.com'
const c = new Client({ host: '127.0.0.1', port: 54329, user: 'postgres', database: 'hustleportal' })
await c.connect()
const u = (await c.query('SELECT id, email, name, "businessName" FROM "User" WHERE lower(email)=$1', [EMAIL])).rows
if (!u.length) { console.log('no user with email', EMAIL); await c.end(); process.exit(1) }
const uid = u[0].id
console.log('user:', u[0].name, '|', u[0].email, '|', u[0].businessName)
const w = (await c.query('SELECT balance, "updatedAt" FROM "Wallet" WHERE "userId"=$1', [uid])).rows
console.log('wallet balance:', w[0]?.balance, 'cents => R' + ((w[0]?.balance || 0) / 100).toFixed(2), '| updatedAt:', w[0]?.["updatedAt"]?.toISOString?.())
const txs = (await c.query('SELECT type, amount, description, "balanceAfter", "createdAt" FROM "CreditTx" WHERE "userId"=$1 ORDER BY "createdAt" DESC LIMIT 20', [uid])).rows
console.log('credit transactions (newest first):')
for (const t of txs) {
  console.log(' ', (t.createdAt?.toISOString?.() || t.createdAt)?.slice(0, 16), '|', t.type.padEnd(12), '|', String(t.amount).padStart(8), 'cents | bal', String(t.balanceAfter).padStart(8), '|', t.description)
}
const tops = (await c.query('SELECT "packageId", "amountCents", "creditCents", status, provider, reference, "createdAt", "paidAt" FROM "TopUp" WHERE "userId"=$1 ORDER BY "createdAt" DESC LIMIT 10', [uid])).rows
console.log('topups:', tops.length ? '' : 'none')
for (const t of tops) console.log(' ', (t.createdAt?.toISOString?.() || t.createdAt)?.slice(0, 16), '|', t.packageId, '| pay', t.amountCents, '| credit', t.creditCents, '|', t.status, '|', t.provider, '|', t.reference)
await c.end()
