#!/usr/bin/env node
/**
 * Fresh lead supply for THE BOSS's own outreach (boss order 2026-12-08):
 * run the live Explee client-campaign door three times (Johannesburg,
 * Pretoria, Cape Town) with the Founding-100 recruitment ICP and pour the
 * results onto ceo@businesshustle.co.za's bench (status NEW) for review.
 * Receipt → scripts/boss_fresh_leads_result.json.
 * Usage: OPS_SEAT_EMAIL=... OPS_SEAT_PASSWORD=... node scripts/boss_fresh_leads.mjs
 */
import { login, apiGet, apiPost } from './xpitch_common.mjs'
import { writeFileSync } from 'node:fs'

const BOSS = 'ceo@businesshustle.co.za'
const CAMPAIGN = 'Founding 100 — boss recruitment outreach'
const DEFINITION =
  'South African owner-operated small businesses and professional practices actively looking for more customers: accounting firms, law practices, veterinary clinics, estate agencies, trades contractors, consultancies and SMME founders marketing their services'
const CITIES = ['Johannesburg', 'Pretoria', 'Cape Town']

const cookie = await login('boss_fresh_leads')

// the pool door now answers by email or id (resolveTarget in the route) —
// the owner's account predates the roster's newest-500 window, so email is
// the reliable handle.
const boss = { email: BOSS, id: BOSS }
console.log('target:', boss.email)

const runs = []
for (const city of CITIES) {
  const r = await apiPost(cookie, `/api/admin/exec/client/${boss.id}/pool`, { definition: DEFINITION, city, limit: 40 }, 150_000)
  const j = r.json || {}
  console.log(`[${city}]`, j.message || JSON.stringify(j).slice(0, 200), '| pool:', JSON.stringify(j.poolCounts))
  runs.push({ city, message: j.message, mode: j.mode, served: j.served, added: j.added, skipped: j.skipped, poolCounts: j.poolCounts, note: j.note })
}

// read-back: the bench comes back inside each POST's poolCounts; no GET exists
// on this door, so the runs' messages are the receipt.
writeFileSync('scripts/boss_fresh_leads_result.json', JSON.stringify({ boss: { email: BOSS }, campaign: CAMPAIGN, definition: DEFINITION, runs }, null, 1))
console.log('saved scripts/boss_fresh_leads_result.json')
