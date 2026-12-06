import { db } from '@/lib/db'
import { getConfig, setConfig, CONFIG_KEYS } from '@/lib/config'
import { isProbeEmail, isInternalEmail } from '@/lib/probe'
import { isExecEmail } from '@/lib/admin'
import { alreadySent, sendMilestone } from '@/lib/lifecycle'

/**
 * The salesflow machine — the close-lane automations this platform was missing,
 * copied from the GoHighLevel playbook the boss found (2026-12-06: "let's copy
 * what is relevant to improve"). GHL sells these as workflow recipes; here they
 * run under the same laws the lifecycle machine already proved:
 *   - the probe/internal/exec lens decides who is a human (no bench spam)
 *   - one touch per milestone EVER (EmailLog campaign tag dedupe)
 *   - suppression checked before every send (inside sendMilestone)
 *   - a dry mode reports who WOULD hear from us without sending a thing
 *   - a mail or push hiccup never throws, and one dead lane never kills the sweep
 *
 *   lane 1  meeting reminders — CONFIRMED meetings starting within 90 minutes
 *           get the "it starts in X minutes" touch (GHL Appointment Reminders);
 *           PROPOSED capture-door meetings in the same window get the adviser
 *           a "your guest has not confirmed yet" nudge instead of silence
 *   lane 2  won-lead review asks — a lead marked WON in the last 7 days whose
 *           owner has never logged a testimonial gets ONE ask: capture the
 *           story while the win is fresh (GHL Automated Review Requests)
 *
 * The campaign-tick heartbeat calls this hourly; ?dry=1 reports the plan.
 */

const APP_ORIGIN = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '') || 'https://www.hustleportal.online'
const DAY = 86_400_000
const THROTTLE_MS = 55 * 60_000 // hourly against the campaign heartbeat
const SOON_WINDOW_MS = 90 * 60_000

export interface SalesflowReport {
  ran: boolean
  checked: number
  meetingReminders: string[]
  unconfirmedNudges: string[]
  wonReviewAsks: string[]
  sent: number
  wouldSend: number
  skippedThrottle?: boolean
}

const sast = (d: Date) =>
  d.toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Johannesburg' })

const isHuman = (email: string | null | undefined) =>
  !!email && !isExecEmail(email) && !isProbeEmail(email) && !isInternalEmail(email)

const firstName = (name: string | null | undefined) => (name || '').trim().split(' ')[0] || 'there'

/** Lane 1: meetings starting inside the next 90 minutes. */
async function meetingReminders(dry: boolean, report: SalesflowReport) {
  const soon = await db.meeting.findMany({
    where: {
      startsAt: { gte: new Date(Date.now()), lte: new Date(Date.now() + SOON_WINDOW_MS) },
      status: { in: ['CONFIRMED', 'PROPOSED'] },
    },
    select: {
      id: true, title: true, startsAt: true, status: true, meetLink: true, location: true, shareToken: true,
      memberUserId: true, memberName: true, guestName: true, guestEmail: true,
      owner: { select: { id: true, name: true, email: true } },
      member: { select: { id: true, name: true, email: true } },
    },
    take: 50,
  })

  for (const m of soon) {
    report.checked++
    const starts = sast(new Date(m.startsAt))
    const mins = Math.max(1, Math.round((new Date(m.startsAt).getTime() - Date.now()) / 60_000))
    const who = m.guestName || m.memberName || m.guestEmail
    const detailUrl = m.shareToken ? `${APP_ORIGIN}/m/${m.shareToken}` : m.meetLink || `${APP_ORIGIN}/?view=meetings`

    const recipients: Array<{ id: string; name: string; email: string }> = []
    if (m.member && m.memberUserId && isHuman(m.member.email)) {
      recipients.push({ id: m.member.id, name: m.member.name || '', email: m.member.email })
    }
    if (m.owner && isHuman(m.owner.email) && !recipients.some((r) => r.id === m.owner!.id)) {
      recipients.push({ id: m.owner.id, name: m.owner.name || '', email: m.owner.email })
    }

    for (const u of recipients) {
      if (m.status === 'CONFIRMED') {
        const tag = `meeting-soon-${m.id}`
        if (await alreadySent(u.id, tag)) continue
        const subject = `${starts} SAST — your meeting starts in about ${mins} minutes`
        const body = [
          `Hi ${firstName(u.name)},`,
          '',
          `"${m.title.slice(0, 60)}" with ${who} starts at ${starts} SAST — about ${mins} minutes from now.`,
          m.location ? `Venue: ${m.location}` : m.meetLink ? `Join online: ${m.meetLink}` : '',
          '',
          `Details, comments and updates live here: ${detailUrl}`,
          '',
          'Show up two minutes early. The slot offer worked — now close.',
          'Business Hustle · businesshustle.co.za',
        ].filter(Boolean).join('\n')
        const push = {
          title: `Meeting in ~${mins} min: ${who}`,
          body: `"${m.title.slice(0, 60)}" starts at ${starts} SAST.`,
          url: m.shareToken ? `/m/${m.shareToken}` : '/?view=meetings',
        }
        if (dry) {
          report.meetingReminders.push(`${u.email} · ${m.title.slice(0, 40)}`)
          report.wouldSend++
          continue
        }
        if (await sendMilestone(u, subject, body, tag, push)) {
          report.meetingReminders.push(`${u.email} · ${m.title.slice(0, 40)}`)
          report.sent++
        }
      } else {
        // PROPOSED and starting soon: the guest never tapped confirm. Silence
        // here is how meetings die — the adviser gets the nudge instead.
        const tag = `meeting-unconfirmed-${m.id}`
        if (await alreadySent(u.id, tag)) continue
        const subject = `${starts} SAST — ${who} has not confirmed the meeting yet`
        const body = [
          `Hi ${firstName(u.name)},`,
          '',
          `The meeting "${m.title.slice(0, 60)}" with ${who} is on the calendar for ${starts} SAST,`,
          'but the confirmation tap never came.',
          '',
          'One line to them now — "still good for ' + starts + '? Here is the details page:" —',
          `saves the slot. Details page: ${detailUrl}`,
          '',
          'Go get paid,',
          'The HustlePortal team',
        ].join('\n')
        const push = {
          title: `${starts} SAST meeting has no confirmation yet`,
          body: `${who} has not confirmed "${m.title.slice(0, 50)}". One WhatsApp line saves the slot.`,
          url: m.shareToken ? `/m/${m.shareToken}` : '/?view=meetings',
        }
        if (dry) {
          report.unconfirmedNudges.push(`${u.email} · ${m.title.slice(0, 40)}`)
          report.wouldSend++
          continue
        }
        if (await sendMilestone(u, subject, body, tag, push)) {
          report.unconfirmedNudges.push(`${u.email} · ${m.title.slice(0, 40)}`)
          report.sent++
        }
      }
    }
  }
}

/** Lane 2: WON in the last 7 days, no testimonial story logged yet. */
async function wonReviewAsks(dry: boolean, report: SalesflowReport) {
  const humans = await db.user.findMany({
    where: { accountStatus: 'ACTIVE' },
    select: { id: true, name: true, email: true },
    take: 1000,
  })
  const humanIds = humans.filter((u) => isHuman(u.email)).map((u) => u.id)
  if (!humanIds.length) return

  const weekAgo = new Date(Date.now() - 7 * DAY)
  const wons = await db.lead.findMany({
    where: { userId: { in: humanIds }, stage: 'WON', updatedAt: { gte: weekAgo } },
    select: { id: true, company: true, contactName: true, userId: true },
    orderBy: { updatedAt: 'desc' },
    take: 25,
  })
  if (!wons.length) return

  const ownerIds = [...new Set(wons.map((w) => w.userId))]
  const withStories = new Set(
    (await db.testimonial.findMany({ where: { userId: { in: ownerIds } }, select: { userId: true } })).map((t) => t.userId),
  )

  for (const w of wons) {
    report.checked++
    if (withStories.has(w.userId)) continue
    const owner = humans.find((u) => u.id === w.userId)
    if (!owner) continue
    const tag = `won-review-${w.id}`
    if (await alreadySent(owner.id, tag)) continue
    const client = w.contactName || 'your client'
    const subject = `You closed ${w.company} — capture the story while it is fresh`
    const body = [
      `Hi ${firstName(owner.name)},`,
      '',
      `${w.company} said yes. That win is worth more than the premium — it is proof.`,
      '',
      `Two moves while it is fresh: ask ${client} for three sentences about why they`,
      'said yes (a WhatsApp is enough), and log it on the lead card so the story',
      'sells the next client for you.',
      '',
      `Your leads: ${APP_ORIGIN}/?view=leads`,
      '',
      'Go get paid,',
      'The HustlePortal team',
      'Business Hustle · businesshustle.co.za',
    ].join('\n')
    const push = {
      title: `You closed ${w.company} 🏆`,
      body: `Ask ${client} for three sentences on why they said yes — their story sells your next client.`,
      url: '/?view=leads',
    }
    if (dry) {
      report.wonReviewAsks.push(`${owner.email} · ${w.company}`)
      report.wouldSend++
      continue
    }
    if (await sendMilestone(owner, subject, body, tag, push)) {
      report.wonReviewAsks.push(`${owner.email} · ${w.company}`)
      report.sent++
    }
  }
}

/** The heartbeat entry point. Dry mode reports the plan without sending or writing throttle state. */
export async function runSalesflowSweep(dry = false): Promise<SalesflowReport> {
  const report: SalesflowReport = {
    ran: false, checked: 0, meetingReminders: [], unconfirmedNudges: [], wonReviewAsks: [], sent: 0, wouldSend: 0,
  }
  if (!dry) {
    const last = Number((await getConfig(CONFIG_KEYS.SALESFLOW_LAST_RUN)) || '0')
    if (last && Date.now() - last < THROTTLE_MS) return { ...report, skippedThrottle: true }
  }
  report.ran = true
  try {
    await meetingReminders(dry, report)
  } catch {
    // one dead lane never kills the sweep
  }
  try {
    await wonReviewAsks(dry, report)
  } catch {
    // one dead lane never kills the sweep
  }
  if (!dry) await setConfig(CONFIG_KEYS.SALESFLOW_LAST_RUN, String(Date.now()))
  return report
}
