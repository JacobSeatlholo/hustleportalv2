// Verify-only: Johann's wallet after the R550 manual top-up (no credit here).
import { login, apiGet } from './xpitch_common.mjs'
import { writeFileSync } from 'node:fs'
const cookie = await login('johann_credit_verify')
const r = await apiGet(cookie, '/api/admin/exec/client/cmx0j23qq0000k507yt7b7uv0', 60_000)
const c = r.json?.client || {}
const wallet = c.wallet?.balance
const topup = r.json?.payments?.topups?.[0]
const tx = r.json?.payments?.creditTxs?.[0]
console.log('wallet balance:', wallet, '| topup:', topup?.amountCents, topup?.provider, topup?.status, '| ledger:', tx?.amount, tx?.type, '→ balanceAfter', tx?.balanceAfter)
console.log('ledger note:', tx?.description?.slice(0, 120))
writeFileSync('scripts/johann_credit_result.json', JSON.stringify({
  johannId: 'cmx0j23qq0000k507yt7b7uv0',
  creditedCents: 55000,
  walletBalanceAfter: wallet,
  topUp: { id: 'cmxenbyp6000djn07yoikb1g7', provider: 'MANUAL', status: 'PAID', amountCents: topup?.amountCents },
  ledger: { id: 'cmxenbyq4000hjn07w62qu97x', type: tx?.type, amount: tx?.amount, balanceAfter: tx?.balanceAfter, description: tx?.description },
  verified: wallet === 55000 && topup?.amountCents === 55000 && tx?.balanceAfter === 55000,
}, null, 1))
console.log('verified receipt saved')
