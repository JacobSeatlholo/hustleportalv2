import { NextRequest, NextResponse, after } from 'next/server'
import crypto from 'node:crypto'
import { db } from '@/lib/db'
import { hashPassword, createSession, verifyPassword } from '@/lib/auth'
import { rateLimit, rateLimitClear, clientIp, tooMany } from '@/lib/ratelimit'
import { ensureWallet, addCredits } from '@/lib/wallet'
import { getConfig, CONFIG_KEYS } from '@/lib/config'
import { awardXp, bumpChallenge } from '@/lib/gamification'
import { isEmail } from '@/lib/quality'
import { attributeSignup } from '@/lib/referral'
import { sendSystemMail, recordNoAccountReset } from '@/lib/mailer'
import { ensureExecAdmin } from '@/lib/admin'
import { runWelcomeSweep } from '@/lib/welcomesweep'
import { autoFillPoolForIndustry } from '@/lib/tregpoolfill'
import { STANDARD_REVEAL_PRICE_CENTS, revealPriceFor, cohortFor } from '@/lib/levels'
import { getStrategist } from '@/lib/corporate'

// The welcome sweep runs after the response ships (Vercel keeps the function
// alive for after() work): a fresh signup should wake up to real,
// relevance-gated leads already in the pipeline. The sweep is guarded end to
// end and must never delay or break registration, so the budget here is
// generous while the response itself stays fast.
export const maxDuration = 60

const RESET_TTL_MS = 30 * 60 * 1000

function sha256(s: string): string {
  return crypto.createHash('sha256').update(s).digest('hex')
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { action } = body

    if (action === 'register') {
      const { email, password, name, businessName, industry, city, phone } = body
      // Corporate sign-up (owner, Task 215): the partner doors carry an open
      // "no credit card needed" registration. A valid strategist slug on the
      // body opens the account on the PREMIUM_DFY track — the R110 managed
      // rate, the exact-five starting credit, and the B2C ladder hidden.
      const signupPartner = body.corporatePartner ? getStrategist(String(body.corporatePartner)) : undefined
      // Account-creation flood guard: stops scripted mass registration and the
      // welcome-mail noise it would generate. Generous for a real human.
      const regGate = rateLimit(`register:ip:${clientIp(req)}`, 10, 60 * 60 * 1000)
      if (!regGate.ok) {
        return NextResponse.json(tooMany(regGate.retryAfterSec), { status: 429 })
      }
      // Honeypot: a hidden field real humans never see or fill. Bots fill
      // every input they find. One silent refusal, no account, no email.
      if (typeof body.companyWebsite === 'string' && body.companyWebsite.trim() !== '') {
        return NextResponse.json({ error: 'Registration could not be completed. Please try again.' }, { status: 400 })
      }
      if (!email || !password || !name) {
        return NextResponse.json({ error: 'Name, email and password are required.' }, { status: 400 })
      }
      if (String(password).length < 6) {
        return NextResponse.json({ error: 'Password must be at least 6 characters.' }, { status: 400 })
      }
      const normalized = String(email).toLowerCase().trim()
      // Lead-quality law starts at the front door: a malformed address would
      // never receive the welcome email, the reset link, or a single invoice.
      if (!isEmail(normalized)) {
        return NextResponse.json({ error: 'That email address does not look right, check it and try again.' }, { status: 400 })
      }
      const exists = await db.user.findUnique({ where: { email: normalized } })
      if (exists) {
        return NextResponse.json({ error: 'An account with this email already exists.' }, { status: 409 })
      }
      const userCount = await db.user.count()
      const user = await db.user.create({
        data: {
          email: normalized,
          passwordHash: await hashPassword(String(password)),
          name: String(name),
          businessName: businessName || null,
          industry: industry || null,
          city: city || null,
          phone: phone || null,
          role: userCount === 0 ? 'ADMIN' : 'MEMBER',
          pricingTier: signupPartner ? 'PREMIUM_DFY' : 'SELF_SERVE',
          corporatePartner: signupPartner?.slug ?? null,
        },
      })
      await createSession(user.id)
      await ensureWallet(user.id)
      // Master account (exec email): make sure its exec flags exist. Idempotent,
      // touches nothing besides the two privilege flags on that one email.
      await ensureExecAdmin(user).catch(() => {})
      // Referral attribution FIRST (teams invite teams): whether the member
      // arrived via someone's ?ref= link decides their welcome amount, so the
      // attribution must land before the grant. R10 still flows to the
      // referrer; attribution failure never blocks registration.
      // Task 221 round 4 (owner, network effect): attribution no longer skips
      // corporate signups. A floor member's Grow & Share link now points at
      // the strategist's own domain (?ref=CODE), so a signup can carry BOTH
      // the strategist attribution (corporatePartner, the funnel) and the
      // member attribution (Referral row, the split trail). The welcome
      // priority below is unchanged: the corporate door credit outranks the
      // referral credit, so the two loops never fight over the wallet.
      let referrerId: string | null = null
      try {
        referrerId = await attributeSignup(user.id, normalized, body.refCode)
      } catch { /* attribution must never block registration */ }
      // welcome bonus (Task 215, owner's rule): R99 when you joined on your
      // own, R120 when you came through someone's referral link — the R21
      // difference is the visible reward for the distribution loop.
      const welcomeCents = signupPartner
        ? (parseInt(await getConfig(CONFIG_KEYS.WELCOME_CREDIT_CORPORATE_CENTS)) || 55000)
        : referrerId
          ? (parseInt(await getConfig(CONFIG_KEYS.WELCOME_CREDIT_REFERRAL_CENTS)) || 12000)
          : (parseInt(await getConfig(CONFIG_KEYS.WELCOME_CREDIT_CENTS)) || 9900)
      // Task 206: frame the welcome as the OUTCOME it buys, never as a price.
      // Numbers computed, never hardcoded, so a configured credit change keeps
      // the copy honest. Task 215/217: the outcome divides by the member's OWN
      // first-reveal price (R60 on the ladder, live 18 Nov 2026; R18 stays
      // grandfathered for accounts before that date) — a legacy divisor would
      // promise five leads to a member who can only buy one. On the ladder the
      // R120 referral welcome buys exactly two verified leads, the R99 direct
      // welcome one — the parity Kelo flagged is gone at the till, not just in
      // the copy.
      const firstRevealCents = revealPriceFor(user.pricingTier, 1, cohortFor(user.createdAt))
      const welcomeReveals = Math.floor(welcomeCents / firstRevealCents)
      const welcomeLeftoverRands = Math.round((welcomeCents - welcomeReveals * firstRevealCents) / 100)
      const welcomeLeadLine = signupPartner
        ? `Your wallet is already loaded: ${welcomeReveals} verified leads, on us. The R${Math.round(welcomeCents / 100)} starting credit is exactly ${welcomeReveals} managed leads at your flat corporate rate — no card needed.`
        : welcomeReveals >= 1
          ? `Your wallet is already loaded: ${welcomeReveals} verified leads, on us, with R${welcomeLeftoverRands} still on the card after that.`
          : `Your wallet is already loaded with R${Math.round(welcomeCents / 100)} in lead credits.`
      if (welcomeCents > 0) {
        await addCredits(user.id, welcomeCents, 'BONUS', signupPartner
          ? `Welcome bonus, R${Math.round(welcomeCents / 100)} starting credit (corporate account via ${signupPartner.company})`
          : `Welcome bonus, R${Math.round(welcomeCents / 100)} in lead credits${referrerId ? ' (joined via referral)' : ''}`)
      }
      await awardXp(user.id, 'SIGNUP', 50, 'Joined HustlePortal')
      await bumpChallenge(user.id, 'login')
      // Welcome email, the first branded message of the relationship. Awaited
      // (serverless freezes unawaited promises after the response) but wrapped
      // so a failed send can never block registration.
      try {
        const first = String(name).trim().split(/\s+/)[0] || 'there'
        const base = process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://hustleportal.online'
        const creditRand = Math.round(welcomeCents / 100)
        await sendSystemMail({
          to: normalized,
          subject: signupPartner
            ? `Welcome${first !== 'there' ? ` ${first}` : ''}, your ${welcomeReveals} verified leads are loaded`
            : welcomeReveals >= 1
              ? `Welcome${first !== 'there' ? ` ${first}` : ''}, ${welcomeReveals} verified leads are on us`
              : `Welcome${first !== 'there' ? ` ${first}` : ''}, your R${creditRand} lead credit is ready`,
          // The PostHog treatment: eyebrow, big headline, the credit as the
          // hero number. Copy stays verbatim; the chrome only frames it.
          headline: 'WELCOME ABOARD',
          title: signupPartner ? 'Your corporate pipeline is live' : 'Your Business OS is live',
          value: welcomeReveals >= 1
            ? { text: `${welcomeReveals}`, caption: `Verified leads, already loaded — R${creditRand} in credits waiting` }
            : { text: `R${creditRand}`, caption: 'Lead credits already loaded in your wallet' },
          mascot: 'wave',
          body: (signupPartner ? [
            `Hi ${first},`,
            '',
            'Welcome to HustlePortal. Your corporate pipeline is live.',
            '',
            welcomeLeadLine,
            'Your account runs on the done-for-you rate: one flat managed price per verified',
            'lead, no ladder, no promos. Our engine finds and verifies the businesses;',
            'your sellers close them. If a lead can\'t be verified, you\'re not charged for it.',
            '',
            'Three quick moves to make this week:',
            '',
            '1. Complete your profile. The more the engine knows about what you sell',
            '   and to whom, the sharper your verified leads get.',
            '2. Run your first Lead Finder search. Pick your city and industry,',
            '   then reveal the businesses that fit your pipeline.',
            '3. Save your best find to the pipeline. Invoices, tasks and finance',
            '   all hang off that pipeline.',
            '',
            `Start here, it drops you straight into the Lead Finder:`,
            `${base}/?view=leads`,
            '',
            `Your account manager is ${signupPartner.company}${signupPartner.name ? ` (${signupPartner.name})` : ''} — they look`,
            'after your account, and top-ups go through them when your credit runs low.',
            'Anything on the product itself: just reply to this email, a human reads every reply.',
            '',
            'Go get paid,',
            'The HustlePortal team',
            'Business Hustle · businesshustle.co.za',
          ] : [
            `Hi ${first},`,
            '',
            'Welcome to HustlePortal. Your Business OS is live.',
            '',
            welcomeLeadLine,
            'Open the AI Lead Finder, type your city, and reveal verified',
            "businesses around you. If a lead can't be verified, you're not charged for it.",
            'No gimmicks. Only leads that answer back.',
            '',
            'Three quick moves to make this week:',
            '',
            '1. Complete your profile. The more the AI knows about your business,',
            '   the sharper your leads and emails get. Two minutes, biggest pay-off.',
            '2. Run your first Lead Finder search. Pick your city and industry,',
            '   then reveal the businesses that fit what you sell.',
            '3. Save your best find to the pipeline. Invoices, tasks and finance',
            '   all hang off that pipeline.',
            '',
            `Start here, it drops you straight into the Lead Finder:`,
            `${base}/?view=leads`,
            '',
            'Stuck on anything? Just reply to this email. A human reads every reply.',
            '',
            'Go get paid,',
            'The HustlePortal team',
            'Business Hustle · businesshustle.co.za',
          ]).join('\n'),
        })
      } catch (e) {
        console.error('[auth] welcome email failed for', normalized, e)
      }
      // Seamless teams: any pending invites for this email attach the new account
      // to those teams automatically, no "ask them to register first, then invite".
      const joinedTeams: string[] = []
      try {
        const pending = await db.teamInvite.findMany({
          where: { email: normalized, acceptedAt: null },
          include: { team: { select: { name: true } } },
        })
        for (const inv of pending) {
          const already = await db.teamMember.findUnique({
            where: { teamId_userId: { teamId: inv.teamId, userId: user.id } },
          })
          if (!already) {
            await db.teamMember.create({ data: { teamId: inv.teamId, userId: user.id, role: inv.role } })
            joinedTeams.push(inv.team.name)
          }
          await db.teamInvite.update({ where: { id: inv.id }, data: { acceptedAt: new Date() } })
        }
      } catch { /* team attach must never block registration */ }
      // THE WELCOME SWEEP: real, relevance-gated leads already waiting. Fires
      // after the response; bench accounts skip themselves inside the sweep.
      after(async () => {
        try {
          // THE ON-SIGNUP POOL FILL (owner order 2026-12-08): the engine takes
          // the industry and city the signup form carried and automatically
          // sources real businesses into the house pool — this member's first
          // scan, and the AI co-founder's chat answers, start from a warm
          // pool, not an empty one. Runs on its own budget lane (daily cap,
          // balance floor, coverage check, 7-day topic TTL), so a wave of
          // same-trade signups costs one search, not twenty. Runs BEFORE the
          // sweep so the freshest industry faces are already in the pool.
          const fill = await autoFillPoolForIndustry(industry, city)
          console.log('[pool-autofill]', normalized, JSON.stringify(fill))
        } catch (e) {
          console.error('[pool-autofill] failed for', normalized, e)
        }
        try {
          const r = await runWelcomeSweep(user.id)
          console.log('[welcome-sweep]', normalized, JSON.stringify(r))
        } catch (e) {
          console.error('[welcome-sweep] failed for', normalized, e)
        }
      })
      return NextResponse.json({ ok: true, joinedTeams })
    }

    if (action === 'login') {
      const { email, password } = body
      if (!email || !password) {
        return NextResponse.json({ error: 'Email and password are required.' }, { status: 400 })
      }
      // Brute-force doors: a wide per-IP door for whole offices behind one NAT,
      // and a narrow per-email door that ONLY failed attempts open. The owner
      // typing the right password can never be locked out by an attacker
      // hammering their address, success clears the failure counter.
      const ipGate = rateLimit(`login:ip:${clientIp(req)}`, 60, 5 * 60 * 1000)
      const emailKey = `login:fail:${String(email).toLowerCase().trim()}`
      if (!ipGate.ok) {
        return NextResponse.json(tooMany(ipGate.retryAfterSec), { status: 429 })
      }
      const failGate = rateLimit(emailKey, 8, 15 * 60 * 1000)
      if (!failGate.ok) {
        return NextResponse.json(tooMany(failGate.retryAfterSec), { status: 429 })
      }
      const user = await db.user.findUnique({ where: { email: String(email).toLowerCase().trim() } })
      if (!user || !(await verifyPassword(String(password), user.passwordHash))) {
        return NextResponse.json({ error: 'Invalid email or password.' }, { status: 401 })
      }
      rateLimitClear(emailKey)
      if (user.accountStatus === 'SUSPENDED') {
        return NextResponse.json(
          { error: 'This account is paused. Reply to any HustlePortal email or contact support@hustleportal.online and we will restore it for you.' },
          { status: 403 }
        )
      }
      await createSession(user.id)
      await ensureWallet(user.id)
      await ensureExecAdmin(user).catch(() => {})
      await bumpChallenge(user.id, 'login')
      return NextResponse.json({ ok: true })
    }

    if (action === 'forgot') {
      const email = String(body.email || '').toLowerCase().trim()
      if (!email || !email.includes('@')) {
        return NextResponse.json({ error: 'A valid email is required.' }, { status: 400 })
      }
      // Mail-bombing doors: every request here sends a real email, so both the
      // requester's IP and the victim's inbox get their own narrow limits.
      const ipGate = rateLimit(`forgot:ip:${clientIp(req)}`, 5, 60 * 60 * 1000)
      const emailGate = rateLimit(`forgot:email:${email}`, 3, 60 * 60 * 1000)
      if (!ipGate.ok || !emailGate.ok) {
        // Same neutral message as a miss, no new information for an attacker.
        return NextResponse.json({
          ok: true,
          message: 'If an account exists for that email, a reset link is on its way, check your inbox (and spam, just in case).',
        })
      }
      const user = await db.user.findUnique({ where: { email } })
      if (!user) {
        // Diagnostic truth-stamp: the request happened, but no account matches,
        // the #1 cause of "the reset email never arrived". Admins see it in
        // Integrations → Mail; the requester still gets the same neutral reply.
        await recordNoAccountReset(email).catch(() => {})
      }
      if (user) {
        // Single-use token: only its sha256 is stored, 30-minute window.
        const token = crypto.randomBytes(32).toString('hex')
        await db.user.update({
          where: { id: user.id },
          data: {
            resetTokenHash: sha256(token),
            resetTokenExpiry: new Date(Date.now() + RESET_TTL_MS),
          },
        })
        const base = process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://hustleportal.online'
        const resetUrl = `${base}/reset?token=${token}`
        const sent = await sendSystemMail({
          to: user.email,
          subject: 'Reset your HustlePortal password',
          headline: 'SECURITY REQUEST',
          title: 'Reset your password',
          ctaLabel: 'Reset my password',
          ctaUrl: resetUrl,
          preheader: 'The link works for 30 minutes and can be used once.',
          mascot: 'lock',
          body: [
            `Hi ${user.name || 'there'},`,
            '',
            'Someone (hopefully you) asked to reset the password for your HustlePortal account.',
            '',
            'Reset it here, the link works for 30 minutes and can be used once:',
            resetUrl,
            '',
            'If you didn\'t ask for this, ignore this email, your password stays as it was.',
            '',
            'HustlePortal · the Business OS for South African businesses',
          ].join('\n'),
        })
        if (!sent.ok) console.error('[auth] reset email failed for', email)
      }
      // Same response whether or not the account exists, no account enumeration.
      return NextResponse.json({
        ok: true,
        message: 'If an account exists for that email, a reset link is on its way, check your inbox (and spam, just in case).',
      })
    }

    if (action === 'reset') {
      const token = String(body.token || '').trim()
      const password = String(body.password || '')
      const resetGate = rateLimit(`reset:ip:${clientIp(req)}`, 10, 60 * 60 * 1000)
      if (!resetGate.ok) {
        return NextResponse.json(tooMany(resetGate.retryAfterSec), { status: 429 })
      }
      if (!token) return NextResponse.json({ error: 'Reset link is missing its token.' }, { status: 400 })
      if (password.length < 6) {
        return NextResponse.json({ error: 'Password must be at least 6 characters.' }, { status: 400 })
      }
      const user = await db.user.findFirst({
        where: { resetTokenHash: sha256(token), resetTokenExpiry: { gt: new Date() } },
      })
      if (!user) {
        return NextResponse.json({ error: 'This reset link is invalid or has expired, request a fresh one.' }, { status: 400 })
      }
      await db.user.update({
        where: { id: user.id },
        data: {
          passwordHash: await hashPassword(password),
          resetTokenHash: null,
          resetTokenExpiry: null,
          // New epoch: every session cookie issued before this reset is dead
          // on its next request, a stolen cookie cannot outlive the fix.
          sessionEpoch: { increment: 1 },
        },
      })
      // Sign them straight in, one less step on a small screen.
      await createSession(user.id)
      await ensureWallet(user.id)
      return NextResponse.json({ ok: true })
    }

    return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
  } catch (e) {
    console.error('auth error', e)
    return NextResponse.json({ error: 'Something went wrong. Try again.' }, { status: 500 })
  }
}
