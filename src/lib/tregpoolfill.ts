import { db } from '@/lib/db'
import { normKey } from '@/lib/leadpool'
import {
  tregEnabled,
  tregAutofillCall,
  tregAutofillSpendMicro,
  tregBalanceMicro,
  TREG_AUTOFILL_DAILY_BUDGET_USD,
} from '@/lib/tregverify'

/**
 * tregpoolfill.ts — THE ON-SIGNUP POOL FILLER (owner order 2026-12-08).
 *
 * When a member signs up the engine already learns two things: what they do
 * (industry, from the signup form) and where they work (city, from signup or
 * onboarding question 4). This module turns those two lines into an automatic
 * house-pool fill: one guarded treg natural-language company search for that
 * industry+city, the ZA rows landed straight into LeadPool, so the member's
 * very first scan — and the AI co-founder's chat answers — serve real,
 * relevant faces instead of an empty pool.
 *
 * Money law (this runs AUTOMATICALLY on signups, so it is guarded four ways):
 *  1. Daily budget — TREG_AUTOFILL_DAILY_BUDGET_USD ($1.00) on a durable,
 *     SAST-day-reset counter, separate from the probe lane. When the day's
 *     cap is spent, fills skip honestly until tomorrow.
 *  2. Balance floor — no fill when the prepaid balance is under $0.50.
 *  3. Coverage — if the pool already holds AUTOFILL_COVERAGE_MIN active rows
 *     for that industry+city, the fill is skipped: the pool is already deep.
 *  4. Topic TTL — one fill per industry+city per AUTOFILL_TOPIC_TTL_MS (7
 *     days), so a wave of same-trade signups costs one search, not twenty.
 * A fill never throws and never delays a signup: it runs fire-and-forget and
 * every failure is an honest result object, not an exception.
 */

export const AUTOFILL_COVERAGE_MIN = 40
export const AUTOFILL_TOPIC_TTL_MS = 7 * 24 * 60 * 60 * 1000
const AUTOFILL_PAGE_SIZE = 20
const AUTOFILL_MAX_COST_USD = 0.55
const AUTOFILL_BALANCE_FLOOR_USD = 0.5
const SOURCE = 'TREG'

export interface AutofillResult {
  /** True when a treg search ran to completion (rows or none). */
  ran: boolean
  /** The honest reason nothing ran or nothing inserted. */
  reason?: string
  industry: string | null
  city: string | null
  query?: string
  fetched?: number
  zaRows?: number
  /** Rows that passed the trade-relevance gate. */
  relevant?: number
  droppedIrrelevant?: number
  inserted?: number
  costUsd?: number
  companies?: string[]
}

interface DescovoRow {
  preferred_name?: string
  names?: string[]
  domains?: string[]
  websites?: string[]
  emails?: string[]
  li_industries?: { name?: string; primary?: boolean }[]
  standard_industries?: unknown[]
  li_description?: string
  li_headline?: string
  linkedin_primary_slug?: string
  location_consensus?: { city?: string | null; country_code?: string | null } | null
  location_name?: string
  employee_count_consensus?: { gte?: number; lte?: number } | null
}

function topicKey(industry: string, city: string): string {
  return `TREG_AUTOFILL_LAST:${normKey(industry)}|${normKey(city || 'za')}`
}

// ---------- the relevance gate ----------
//
// Lesson of the first live run: the natural-language provider answers a
// trade+city query with big city-headquartered companies (a "wedding
// photographers in Durban" search returned Mr Price and Transnet). The house
// pool feeds member scans and the co-founder's chat — irrelevant rows there
// are bad leads served with confidence. So the filler NEVER inserts a row the
// provider itself does not tie to the trade: every candidate is tested
// against the industry's trade words before it may enter the pool. Fewer
// relevant rows beat padded irrelevant ones — the boss's law, applied to the
// pool's front door.

const TRADE_STOPWORDS = new Set(['business', 'businesses', 'services', 'service', 'companies', 'company', 'firms', 'firm', 'owner', 'operated', 'small', 'local', 'town', 'south', 'africa', 'za'])

/** The trade words a candidate must echo: "wedding photographers" → wedding, photograph. */
export function tradeWordsFor(industry: string): string[] {
  return String(industry || '')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 4 && !TRADE_STOPWORDS.has(w))
    .map((w) => w.replace(/(ers|ings|ing|es|s)$/, ''))
    .filter((w) => w.length >= 4)
}

/** Does a text haystack itself talk about the trade? Never guesses — reads the row's own words. */
function haystackRelevant(hay: string, words: string[]): boolean {
  if (words.length === 0) return true // no testable words: the row passes unjudged
  const low = hay.toLowerCase()
  return words.some((w) => low.includes(w))
}

/** Does a provider row itself talk about the trade? Never guesses — reads the row's own words. */
export function isTradeRelevant(row: DescovoRow, words: string[]): boolean {
  return haystackRelevant(
    [
      row.li_headline || '',
      row.li_description || '',
      Array.isArray(row.li_industries) ? row.li_industries.map((x) => x?.name || '').join(' ') : '',
      Array.isArray(row.standard_industries) ? row.standard_industries.map((x) => String(x)).join(' ') : '',
      Array.isArray(row.domains) ? row.domains.join(' ') : '',
    ].join(' '),
    words
  )
}

/**
 * The same gate for rows ALREADY in the pool (purge mode): judged on what the
 * PROVIDER said about the row — company, industry, website, source ref. The
 * why line is deliberately excluded: it is our own text and it names the
 * trade by construction ("a wedding photographers seller joined…"), which
 * made the first purge self-fulfilling. Only the provider's own labels count.
 */
export function poolRowRelevant(row: { company?: string | null; industry?: string | null; website?: string | null; sourceRef?: string | null }, words: string[]): boolean {
  return haystackRelevant(
    [row.company, row.industry, row.website, row.sourceRef].map((x) => String(x || '')).join(' '),
    words
  )
}

async function markTopicFilled(industry: string, city: string, inserted: number, costUsd: number): Promise<void> {
  try {
    await db.platformConfig.upsert({
      where: { key: topicKey(industry, city) },
      update: { value: JSON.stringify({ at: Date.now(), inserted, costUsd }) },
      create: { key: topicKey(industry, city), value: JSON.stringify({ at: Date.now(), inserted, costUsd }) },
    })
  } catch { /* the marker is an optimisation, never a dependency */ }
}

async function topicRecentlyFilled(industry: string, city: string): Promise<boolean> {
  try {
    const row = await db.platformConfig.findUnique({ where: { key: topicKey(industry, city) } })
    if (!row?.value) return false
    const v = JSON.parse(row.value) as { at?: number }
    return typeof v.at === 'number' && Date.now() - v.at < AUTOFILL_TOPIC_TTL_MS
  } catch {
    return false
  }
}

/**
 * How deep is the house pool for this industry+city? Counted on the same
 * words the cofounder chat searches with, so "deep" means the member will
 * actually see rows. City is optional: an industry-wide count uses a higher
 * bar because rows across all of SA count toward it.
 */
async function poolCoverage(industry: string, city: string | null): Promise<number> {
  const word = industry.trim().split(/\s+/)[0] || ''
  if (!word) return 0
  const industryMatch = {
    OR: [
      { industry: { contains: word, mode: 'insensitive' as const } },
      { company: { contains: word, mode: 'insensitive' as const } },
    ],
  }
  const where = city
    ? {
        active: true,
        AND: [
          industryMatch,
          {
            OR: [
              { city: { contains: city, mode: 'insensitive' as const } },
              { areaLabel: { contains: city, mode: 'insensitive' as const } },
            ],
          },
        ],
      }
    : { active: true, AND: [industryMatch] }
  return db.leadPool.count({ where })
}

/** The guarded fill. NEVER THROWS — callers fire-and-forget this on purpose. */
export async function autoFillPoolForIndustry(
  industry?: string | null,
  city?: string | null,
  opts?: { force?: boolean }
): Promise<AutofillResult> {
  const ind = String(industry || '').trim().slice(0, 80)
  const cityTrim = String(city || '').trim().slice(0, 80)
  const base: AutofillResult = { ran: false, industry: ind || null, city: cityTrim || null }
  if (!ind) return { ...base, reason: 'no industry on the account — nothing to search for' }
  if (!tregEnabled) return { ...base, reason: 'TREG_TOKEN not set — the filler lane is off' }

  try {
    // Guard 1: today's spend. Read BEFORE anything is bought.
    const spentMicro = await tregAutofillSpendMicro()
    const budgetMicro = Math.round(TREG_AUTOFILL_DAILY_BUDGET_USD * 1e6)
    if (!opts?.force && spentMicro >= budgetMicro) {
      return { ...base, reason: `daily autofill budget spent ($${(spentMicro / 1e6).toFixed(2)} of $${TREG_AUTOFILL_DAILY_BUDGET_USD.toFixed(2)}) — tries again tomorrow` }
    }

    // Guard 2: never drain the prepaid balance.
    const balance = await tregBalanceMicro().catch(() => null)
    if (balance !== null && balance < AUTOFILL_BALANCE_FLOOR_USD * 1e6) {
      return { ...base, reason: `treg balance $${(balance / 1e6).toFixed(2)} is under the $${AUTOFILL_BALANCE_FLOOR_USD.toFixed(2)} floor — owner tops it up` }
    }

    // Guard 3: coverage — a deep pool needs no fill.
    const coverage = await poolCoverage(ind, cityTrim || null).catch(() => 0)
    const min = cityTrim ? AUTOFILL_COVERAGE_MIN : AUTOFILL_COVERAGE_MIN * 2
    if (!opts?.force && coverage >= min) {
      return { ...base, reason: `pool already holds ${coverage} active rows for this industry${cityTrim ? ` in ${cityTrim}` : ''} — deep enough` }
    }

    // Guard 4: one fill per topic per TTL window.
    if (!opts?.force && (await topicRecentlyFilled(ind, cityTrim))) {
      return { ...base, reason: 'this industry+city was filled inside the last 7 days' }
    }

    const query = `${ind}${cityTrim ? ` in ${cityTrim}` : ' in South Africa'}`
    const r = await tregAutofillCall(
      'descovo.companies.search.natural_language',
      { params: { query, pageSize: AUTOFILL_PAGE_SIZE } },
      { maxCostUsd: AUTOFILL_MAX_COST_USD, timeoutMs: 45_000 }
    )
    if (!r.ok) {
      return { ...base, query, costUsd: r.costUsd ?? 0, reason: `treg search failed: ${r.error || 'unknown'}` }
    }

    const body = (r.body ?? {}) as { data?: { data?: DescovoRow[] } | DescovoRow[] }
    const rows: DescovoRow[] = Array.isArray(body.data) ? body.data : (body.data?.data || [])

    // ZA only: the whole engine is South-Africa-locked, rows abroad are noise.
    const za = rows.filter((c) => {
      const cc = c?.location_consensus?.country_code || ''
      const ln = c?.location_name || ''
      return /ZAF/i.test(cc) || /south africa|za\b/i.test(ln)
    })

    // The relevance gate: a row enters the pool only if the provider's own
    // words tie it to the trade (see tradeWordsFor / isTradeRelevant above).
    const words = tradeWordsFor(ind)
    const relevant = za.filter((c) => isTradeRelevant(c, words))
    const dropped = za.length - relevant.length

    const candidates = relevant
      .map((c) => {
        const company = String(c.preferred_name || (Array.isArray(c.names) && c.names[0]) || '').trim()
        if (!company) return null
        const domain = Array.isArray(c.domains) && c.domains[0] ? c.domains[0] : null
        const website = Array.isArray(c.websites) && c.websites[0] ? c.websites[0] : (domain ? `https://${domain}` : null)
        const rowCity = c?.location_consensus?.city || cityTrim || null
        const industryName = (Array.isArray(c.li_industries) && (c.li_industries.find((x) => x?.primary)?.name || c.li_industries[0]?.name)) || (Array.isArray(c.standard_industries) && c.standard_industries[0] ? String(c.standard_industries[0]) : null)
        const employees = c?.employee_count_consensus?.gte ?? null
        const email = Array.isArray(c.emails) && c.emails[0] ? String(c.emails[0]).slice(0, 160) : null
        return {
          fingerprint: `${normKey(company)}|${normKey(rowCity || '')}`,
          company: company.slice(0, 160),
          industry: industryName || ind,
          city: rowCity,
          website,
          email,
          sourceRef: website || (c.linkedin_primary_slug ? `https://www.linkedin.com/company/${c.linkedin_primary_slug}` : null),
          why: `Auto-found when a ${ind} seller joined${cityTrim ? ` in ${cityTrim}` : ''}: a real business matching their trade and area, waiting in the house pool for their first scan. Provider-sourced (treg), not yet phone-verified.${employees ? ` ~${employees} people.` : ''}${c.li_description ? ` Their words: ${String(c.li_description).slice(0, 180)}` : ''}`,
        }
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)

    // dedupe against the pool's own fingerprints, then create what is new.
    const fps = candidates.map((c) => c.fingerprint)
    const existing = new Set(
      fps.length
        ? (await db.leadPool.findMany({ where: { fingerprint: { in: fps } }, select: { fingerprint: true } })).map((r) => r.fingerprint)
        : []
    )
    const fresh = candidates.filter((c) => !existing.has(c.fingerprint))
    if (fresh.length > 0) {
      await db.leadPool.createMany({
        data: fresh.map((c) => ({
          fingerprint: c.fingerprint,
          company: c.company,
          industry: c.industry,
          city: c.city,
          website: c.website,
          email: c.email,
          source: SOURCE,
          poolTag: 'autofill',
          sourceRef: c.sourceRef,
          why: c.why,
          verifyState: 'new',
          verifyScore: 0,
          lastSeenAt: new Date(),
        })),
        skipDuplicates: true,
      })
    }

    await markTopicFilled(ind, cityTrim, fresh.length, r.costUsd ?? 0)
    return {
      ran: true,
      industry: ind,
      city: cityTrim || null,
      query,
      fetched: rows.length,
      zaRows: za.length,
      relevant: relevant.length,
      droppedIrrelevant: dropped,
      inserted: fresh.length,
      costUsd: r.costUsd ?? 0,
      companies: fresh.slice(0, 10).map((c) => c.company),
      ...(fresh.length === 0 ? { reason: `provider returned ${za.length} ZA rows, ${relevant.length} passed the trade-relevance gate — nothing inserted (never padding)` } : {}),
    }
  } catch (e) {
    return { ...base, reason: `fill failed safely: ${e instanceof Error ? e.message : String(e)}` }
  }
}
