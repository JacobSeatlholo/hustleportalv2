import { db } from '@/lib/db'
import { sendSystemMail } from '@/lib/mailer'
import { isExecEmail } from '@/lib/admin'
import { isProbeEmail, isInternalEmail } from '@/lib/probe'

/**
 * The onboarding sequence: automated how-to-use mail that carries a fresh
 * signup from "I have an account" to "I know exactly what to do each day".
 * The boss's retention law: every new member gets reached often — the software
 * teaches itself through the inbox, on a fixed rhythm, until the habits land.
 *
 *   D0  — welcome + the first ten minutes (profile, pipeline, credit)
 *   D3  — the working rhythm (stage rules, the 48-hour touch, AI lead scan)
 *   D10 — week-one check-in (reports, the mail log, Grow & Earn, support)
 *
 * Laws:
 *   - Each stage sends AT MOST ONCE per account, forever: the send is marked
 *     in ScanRun (mode ONBOARD_D0 / D3 / D10, topic onboarding) before the
 *     mail goes, so a cron retry can never double-send.
 *   - The bench guard holds: probe seats, internal accounts and staff seats
 *     never get the sequence; suspended accounts are skipped.
 *   - System mail voice: full Gold Rush print, no unsubscribe footer (the
 *     same law as the welcome mail — these are account service letters).
 *   - Bounded per run: the daily cron passes a small cap, the pool drains
 *     over a few nights if a wave of signups arrives together.
 */

export type OnboardingStage = 'D0' | 'D1' | 'D3' | 'D10'

const DAY = 24 * 60 * 60 * 1000
const TOPIC = 'onboarding'
const APP_URL = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '') || 'https://www.hustleportal.online'

// Day windows (account age): [minDays, maxDays). D0 catches fresh signups;
// D1 lands the unlock guide the morning after — before they stall on a
// locked lead and quietly decide the system "does not work" (the exact gap
// Kabir hit: "awaiting on guide to unlock leads").
const WINDOWS: Record<OnboardingStage, [number, number]> = {
  D0: [0, 3],
  D1: [1, 4],
  D3: [2, 7],
  D10: [9, 21],
}

function ageDays(createdAt: Date): number {
  return (Date.now() - createdAt.getTime()) / DAY
}

function stageMail(stage: OnboardingStage, name: string): { subject: string; body: string; ctaLabel?: string; ctaUrl?: string; headline?: string } {
  const first = name?.trim()?.split(/\s+/)[0] || 'there'
  if (stage === 'D0') {
    return {
      headline: 'Welcome aboard',
      subject: `${first}, your first ten minutes in HustlePortal`,
      body: [
        `Hi ${first},`,
        `Your account is live, and this letter walks your first ten minutes. Nothing here needs preparation — it is just the shortest path from "I have a login" to "I know what today looks like".`,
        `First: finish your business profile (Profile & Team). The profile is what the lead engine matches prospects against — a complete profile is the difference between generic leads and leads that fit what you actually sell.`,
        `Second: open Leads & CRM. Your first leads may already be waiting — the platform seats verified prospects into a fresh pipeline automatically, and HQ loads the first batch for done-for-you members. Each lead carries a note on where it was found and why it fits.`,
        `Third: check your Wallet. That is your credit for revealing contact details and running the outreach engine. The Dashboard shows everything at a glance.`,
        `One habit to start today: whatever you do in the portal, leave a note. The trail is your memory, your proof of work, and your weekly report.`,
      ].join('\n\n'),
      ctaLabel: 'Open my dashboard',
      ctaUrl: `${APP_URL}/?view=dashboard`,
    }
  }
  if (stage === 'D1') {
    return {
      headline: 'How to unlock a lead',
      subject: `${first}, how to unlock a lead: credits, reveals and your wallet`,
      body: [
        `Hi ${first}, quick guide today — the mechanics of turning a locked lead into a phone call. This is the one that saves people.`,
        `Some leads arrive with contact details already visible. Others arrive locked: you can read who they are, what they need and why they fit, but the phone number and email wait behind one click.`,
        `That click is called a REVEAL. Open the lead, press Reveal contact details, and the platform spends a little wallet credit to unlock the full record — phone, email, website, everything, logged on the lead forever.`,
        `Your wallet credit comes from your plan: every account starts with credit on the card, and the Wallet view shows the balance and the full history — every reveal, every top-up, nothing hidden. When the meter runs low, the Wallet tops it up in a minute.`,
        `When to spend a reveal is the skill: unlock the leads you will actually contact THIS WEEK. A revealed number you call within 48 hours is the best money the platform spends for you. A reveal that sits untouched for three weeks is a lesson, not a loss — and now you know.`,
      ].join('\n\n'),
      ctaLabel: 'Open my wallet',
      ctaUrl: `${APP_URL}/?view=wallet`,
    }
  }
  if (stage === 'D3') {
    return {
      headline: 'The rhythm that gets results',
      subject: `The three-touch rhythm — how members turn leads into deals`,
      body: [
        `Hi ${first}, three days in. This is the letter that separates the members who close from the members who browse.`,
        `The pipeline is a set of promises. NEW means read the lead's note and open the source. CONTACTED means you made the first touch and logged it — the note goes in BEFORE the stage moves. QUALIFIED means the conversation became two-way. Everything after that is deal work.`,
        `The rhythm: touch new leads within 48 hours, follow up once on day three, one last light touch on day seven. Replies get answers within a day. That is the whole discipline — small, daily, logged.`,
        `Need more prospects? The AI Co-Founder scans the real web for businesses that need what you sell, ranked and South-Africa-verified — every scan is honest about what it found and why.`,
        `If a stage is stuck, the bottleneck is almost always the note. Write the one line first; the stage click is just the receipt.`,
      ].join('\n\n'),
      ctaLabel: 'Work my pipeline',
      ctaUrl: `${APP_URL}/?view=leads`,
    }
  }
  return {
    headline: 'Your week-one check-in',
    subject: `${first}, ten days in — the features most members miss`,
    body: [
      `Hi ${first}, ten days in — time for the check-in.`,
      `Three features members discover too late. Reports turns your logged work into a weekly scorecard — what moved, what stalled, what to touch next. The Mail log shows every email the platform sent in your name, with delivery status, so nothing you sent is ever a mystery. Grow & Earn puts your invite link to work: every business owner who opens an account through it earns you R10 on the spot.`,
      `An honest question: how many of your leads have you touched so far? If the answer is zero, that is the most common answer at day ten, and it is fixable in one sitting — open the pipeline, pick the top lead, send one message, log it. Momentum does the rest from there.`,
      `Anything blocking you, the Support door in the menu reaches a real person. We read every message.`,
    ].join('\n\n'),
    ctaLabel: 'See my week in Reports',
    ctaUrl: `${APP_URL}/?view=reports`,
  }
}

/** Send one stage to one user now (idempotent — marker first, then mail). */
export async function sendOnboardingStage(
  userId: string,
  stage: OnboardingStage,
): Promise<{ ok: boolean; skipped?: string; error?: string }> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true, accountStatus: true },
  })
  if (!user) return { ok: false, skipped: 'user not found' }
  if (user.accountStatus === 'SUSPENDED') return { ok: false, skipped: 'suspended' }
  if (isProbeEmail(user.email) || isInternalEmail(user.email) || isExecEmail(user.email)) {
    return { ok: false, skipped: 'bench account' }
  }
  const prior = await db.scanRun.findFirst({
    where: { userId: user.id, mode: `ONBOARD_${stage}`, topicFp: TOPIC },
    select: { id: true },
  })
  if (prior) return { ok: false, skipped: 'already sent' }

  // The marker lands BEFORE the send: a cron crash mid-send costs one letter,
  // a retry loop costs the member's inbox. One is the smaller crime.
  await db.scanRun.create({
    data: { userId: user.id, mode: `ONBOARD_${stage}`, topicFp: TOPIC, leadCount: 0 },
  })
  const mail = stageMail(stage, user.name)
  const r = await sendSystemMail({
    to: user.email,
    subject: mail.subject,
    body: mail.body,
    headline: mail.headline,
    ctaLabel: mail.ctaLabel,
    ctaUrl: mail.ctaUrl,
  })
  return { ok: r.ok, error: r.ok ? undefined : r.error }
}

/** The daily sweep: every eligible account gets its next due letter. */
export async function sweepPendingOnboarding(
  maxPerStage = 6,
): Promise<Array<{ email: string; stage: OnboardingStage; ok: boolean; skipped?: string; error?: string }>> {
  const out: Array<{ email: string; stage: OnboardingStage; ok: boolean; skipped?: string; error?: string }> = []
  const stages: OnboardingStage[] = ['D0', 'D1', 'D3', 'D10']
  for (const stage of stages) {
    const [minDays, maxDays] = WINDOWS[stage]
    const rows = await db.user.findMany({
      where: {
        createdAt: { gte: new Date(Date.now() - maxDays * DAY), lt: new Date(Date.now() - minDays * DAY) },
        accountStatus: { not: 'SUSPENDED' },
      },
      select: { id: true, email: true },
      orderBy: { createdAt: 'asc' },
      take: 60,
    })
    for (const u of rows) {
      if (out.filter((r) => r.stage === stage).length >= maxPerStage) break
      if (isProbeEmail(u.email) || isInternalEmail(u.email) || isExecEmail(u.email)) continue
      const prior = await db.scanRun.findFirst({
        where: { userId: u.id, mode: `ONBOARD_${stage}`, topicFp: TOPIC },
        select: { id: true },
      })
      if (prior) continue
      const r = await sendOnboardingStage(u.id, stage)
      out.push({ email: u.email, stage, ...r })
    }
  }
  return out
}
