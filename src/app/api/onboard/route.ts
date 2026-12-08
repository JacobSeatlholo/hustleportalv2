import { NextRequest, NextResponse, after } from 'next/server'
import { db } from '@/lib/db'
import { getUserId } from '@/lib/auth'
import { rateLimit, clientIp, tooMany } from '@/lib/ratelimit'
import { getOrCreateDefaultProject } from '@/lib/workspace'
import { autoFillPoolForIndustry } from '@/lib/tregpoolfill'

export const dynamic = 'force-dynamic'

const PERSONAS = ['FIND_CLIENTS', 'GET_PAID', 'STAY_ON_TOP', 'RUN_EVERYTHING']
const PROFESSIONS = ['ACCOUNTANT', 'ADVISOR', 'LAWYER', 'ENTREPRENEUR', 'SOLOPRENEUR', 'OTHER']

/**
 * POST /api/onboard, save the three question post signup survey: how they
 * work (profession), what they want first (persona) and the one line about
 * their business (valueProp, optional, lands on the default workspace).
 * Idempotent: answering again from Profile simply updates the answers, so
 * personalization can follow the user as their business changes. First
 * completion stamps onboardedAt, which releases the checkout intent handoff
 * and the welcome tour in the right order.
 */
export async function POST(req: NextRequest) {
  const userId = await getUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const gate = rateLimit(`onboard:ip:${clientIp(req)}`, 30, 60 * 60 * 1000)
  if (!gate.ok) return NextResponse.json(tooMany(gate.retryAfterSec), { status: 429 })

  try {
    const body = await req.json().catch(() => ({}))
    const persona = String(body.persona || '').trim()
    const profession = String(body.profession || '').trim()
    if (!PERSONAS.includes(persona)) {
      return NextResponse.json({ error: 'Choose what you want to do first.' }, { status: 400 })
    }
    if (!PROFESSIONS.includes(profession)) {
      return NextResponse.json({ error: 'Choose what you do.' }, { status: 400 })
    }

    const before = await db.user.findUnique({ where: { id: userId }, select: { onboardedAt: true } })
    if (!before) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    // The one line about the business the survey promised: it lands on the
    // default company workspace, the profile every AI surface grounds on
    // (lead pitches, emails, the business plan). Empty stays allowed, the
    // question is optional so momentum never breaks, and a line already on
    // the workspace is never overwritten by a later replay of the survey.
    const valueProp = String(body.valueProp || '').trim().slice(0, 280)
    if (valueProp) {
      const workspace = await getOrCreateDefaultProject(userId)
      if (!workspace.valueProp) {
        await db.project.update({ where: { id: workspace.id }, data: { valueProp } })
      }
    }

    // Question 4, the ideal customer: the single sharpest accuracy input the
    // lead engine has (the search definition grounds on WHO the seller wants,
    // not just what they sell). Lands on the default workspace next to the
    // valueProp line; a saved line is never overwritten by a survey replay,
    // same law as above. Empty stays allowed so momentum never breaks. The
    // area rides on the user: scans fall back to it when none is supplied.
    const targetMarket = String(body.targetMarket || '').trim().slice(0, 280)
    const city = String(body.city || '').trim().slice(0, 80)
    if (targetMarket) {
      const workspace = await getOrCreateDefaultProject(userId)
      if (!workspace.targetMarket) {
        await db.project.update({ where: { id: workspace.id }, data: { targetMarket } })
      }
    }

    const user = await db.user.update({
      where: { id: userId },
      data: {
        persona,
        profession,
        ...(city ? { city } : {}),
        ...(before.onboardedAt ? {} : { onboardedAt: new Date() }),
      },
      select: { persona: true, profession: true, onboardedAt: true, industry: true },
    })

    // The pool fill's second door: signups that skipped the city field arrive
    // here with one (onboarding question 4). Same guarded lane as the signup
    // hook — budget, coverage and TTL guards decide inside — so a first
    // completion and a survey replay can never double-spend.
    if (!before.onboardedAt && user.industry && city) {
      after(async () => {
        try {
          const fill = await autoFillPoolForIndustry(user.industry, city)
          console.log('[pool-autofill:onboard]', userId, JSON.stringify(fill))
        } catch (e) {
          console.error('[pool-autofill:onboard] failed for', userId, e)
        }
      })
    }

    return NextResponse.json({ ok: true, user })
  } catch (e) {
    console.error('onboard error', e)
    return NextResponse.json({ error: 'Could not save your answers. Try again.' }, { status: 500 })
  }
}
