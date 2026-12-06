#!/usr/bin/env node
/**
 * Boss-approved purge (2026-12-06): strip the off-vertical rows from Kabir's
 * Sanlam pool — 3 TikTok trades (mechanic, shisanyama, plumber), the 10
 * anonymous wave-1 demand posts (no contact channel — the audit's unreachable
 * set), and Cape Town Day Tours (pre-campaign "Avenzara ecosystem intro"
 * setup noise, off-vertical, wrong city). Pool afterwards = 100% wave-2
 * finance-perfect practice leads (28). The DELETE door is exec-only, id-capped
 * at 50, and re-checks every id against THIS member's pool.
 * Usage: OPS_SEAT_EMAIL=... OPS_SEAT_PASSWORD=... node scripts/kabir_strip.mjs
 */
import { login, apiDelete, apiGet } from './xpitch_common.mjs'

const NAME = 'kabir_strip'
const cookie = await login(NAME)
const EMAIL = 'wealthykabir@gmail.com'

const IDS = [
  // TikTok trades — wrong vertical (boss named them "wrong for his project")
  'cmxbmdsue000djm07lcsfpsq0', // Mobile-Mechanics 256 (tiktok @woodz_80)
  'cmxbmdsua000bjm07vpwt9h57', // Mvelo shisanyama Soweto (tiktok)
  'cmxbmdsu20009jm07ebb7il75', // Plumber cmboya (tiktok)
  // Wave-1 anonymous demand posts — no contact channel, unreachable
  'cmx3b8pn10011jp083ty836na', // Policyholder asking which life insurer (FB)
  'cmx3b8pmt000zjp08tadp6zte', // Life cover seeker (MyBroadband)
  'cmx3b8pml000xjp08ox7dqc7k', // Small-amount investor (r/askSouthAfrica)
  'cmx3b8pme000vjp0888q3as1q', // Funeral cover for parents (r/askSouthAfrica)
  'cmx3b8pm6000tjp08nhnwt8j3', // Cape Town professional seeking an adviser
  'cmx3b8ply000rjp08ea0ur7ub', // Investor seeking portfolio review
  'cmx3b8plr000pjp087fal5xcc', // First-time saver R500/month
  'cmx3b8plk000njp08nmyueemo', // Emigrating family
  'cmx3b8plc000ljp08usql4v38', // Thinks an adviser is out of reach
  'cmx3b8pl2000jjp08jbx08aj9', // Looking for a financial advisor (18-y-o)
  // Off-vertical pre-campaign setup noise, wrong city
  'cmw1rvjz9000hl308l23arzff', // Cape Town Day Tours ("Avenzara ecosystem intro")
]

const del = await apiDelete(cookie, `/api/admin/exec/member-leads?email=${EMAIL}&ids=${IDS.join(',')}`)
console.log('delete status:', del.status, '| removed:', del.json?.removed, 'of', IDS.length, 'named')
if (del.json?.error) console.log('error:', del.json.error)

const lens = await apiGet(cookie, `/api/admin/exec/member-leads?email=${EMAIL}&take=200`, 90_000)
console.log('pool after strip — total:', lens.json?.total, '| byStage:', JSON.stringify(lens.json?.byStage))
const old = (lens.json?.newest || []).filter((r) => !(r.notes || '').includes('wave 2'))
console.log('rows NOT from wave 2 remaining:', old.length, old.map((r) => r.company))
