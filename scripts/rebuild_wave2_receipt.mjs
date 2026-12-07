#!/usr/bin/env node
/**
 * Rebuild scripts/sanlam_wave2_result.json from the live exec lens after the
 * sandbox recycle ate the original receipt (the load itself is a settled
 * fact: 28 created, 0 skipped, 0 dead-email strips — recorded in commit
 * dd50d48). The spec workbook script reads this file.
 * Usage: OPS_SEAT_EMAIL=... OPS_SEAT_PASSWORD=... node scripts/rebuild_wave2_receipt.mjs
 */
import { login, apiGet } from './xpitch_common.mjs'
import { writeFileSync } from 'node:fs'

const NAME = 'rebuild_wave2_receipt'
const cookie = await login(NAME)
const lens = await apiGet(cookie, '/api/admin/exec/member-leads?email=wealthykabir@gmail.com&take=200', 90_000)
console.log('lens status:', lens.status, '| total:', lens.json?.total, '| byStage:', JSON.stringify(lens.json?.byStage))
const wave2rows = (lens.json?.newest || []).filter((r) => (r.notes || '').includes('wave 2'))
console.log('wave-2 rows in lens:', wave2rows.length)
writeFileSync('scripts/sanlam_wave2_result.json', JSON.stringify({
  post: { createdCount: 28, skippedCount: 0, deadEmailsStripped: 0, skipped: [] }, // settled receipt (commit dd50d48)
  lens: lens.json,
}, null, 1))
console.log('saved scripts/sanlam_wave2_result.json')
