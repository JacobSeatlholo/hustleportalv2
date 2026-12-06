import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireExec } from '@/lib/admin'
import { sendPushToUser } from '@/lib/push'
import { globalCooldown } from '@/lib/ratelimit'
import { isProbeEmail, isInternalEmail } from '@/lib/probe'
import { isExecEmail } from '@/lib/admin'

export const maxDuration = 60

/**
 * The morning brief, Vercel Cron hits this every day (05:00 UTC / 07:00 SAST).
 * One push per user with something on today: tasks due, meetings on the
 * calendar (the GoHighLevel appointment-reminder copy, 2026-12-06), and the
 * stale-NEW nudge when a member's pipeline is quietly going cold.
 *
 * ?dry=1 reports who WOULD be briefed and what the brief says, without sending
 * a push or touching the cooldown — the QA door for the brief's content.
 *
 * Auth: Vercel Cron sends `Authorization: Bearer $CRON_SECRET` when CRON_SECRET is set.
 * If the env is absent we accept the call (it only sends notifications, harmless),
 * BUT behind a 10-minute global cooldown: the scheduled pinger fires once a day and
 * sails through, while a stranger hammering the URL gets honest "already ran" answers
 * instead of a push blast to every user on the platform.
 */
function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim()
  if (!secret) return true // no secret configured, cooldown below keeps abuse bounded
  const header = req.headers.get('authorization') || ''
  return header === `Bearer ${secret}`
}

const isHumanEmail = (email: string | null | undefined) =>
  !!email && !isExecEmail(email) && !isProbeEmail(email) && !isInternalEmail(email)

const DAY_MS = 86_400_000
/** Three untouched NEW leads is a queue going cold; one is just a to-do. */
const STALE_NEW_NUDGE_MIN = 3
const STALE_NEW_AFTER_DAYS = 3

export async function GET(req: NextRequest) {
  if (!authorized(req)) {
    // The bearer door is for cron-job.org/Vercel Cron; a trusted exec session
    // may tap it too — same law as the campaign heartbeat, and what makes
    // ?dry=1 QA possible without holding the cron secret.
    const gate = await requireExec()
    if (!gate.ok) return gate.res
  }
  const dry = new URL(req.url).searchParams.get('dry') === '1'
  if (!dry) {
    const cooldown = globalCooldown('cron:daily-reminders', 10 * 60 * 1000)
    if (!cooldown.ran) {
      return NextResponse.json({ ok: true, skipped: 'cooldown', retryAfterSec: cooldown.retryAfterSec })
    }
  }

  // "Today" in South Africa, the whole customer base is SAST (UTC+2) today.
  const now = new Date()
  const start = new Date(now.toLocaleString('en-US', { timeZone: 'Africa/Johannesburg' }))
  start.setHours(0, 0, 0, 0)
  const end = new Date(start)
  end.setHours(23, 59, 59, 999)
  // Convert SAST wall clock back to UTC instants (+2h ahead → subtract 2h)
  const startUtc = new Date(start.getTime() - 2 * 60 * 60 * 1000)
  const endUtc = new Date(end.getTime() - 2 * 60 * 60 * 1000)

  const due = await db.task.findMany({
    where: {
      status: { not: 'DONE' },
      dueDate: { gte: startUtc, lte: endUtc },
    },
    select: { assigneeId: true, creatorId: true, title: true, dueDate: true },
    orderBy: { dueDate: 'asc' },
    take: 2000,
  })

  // group per recipient: assignee wins, else creator, and keep the day's schedule
  // (times shown in SAST, the timezone this whole customer base lives in)
  const taskCount = new Map<string, number>()
  const taskLines = new Map<string, string[]>()
  for (const t of due) {
    const uid = t.assigneeId || t.creatorId
    if (!uid) continue
    taskCount.set(uid, (taskCount.get(uid) || 0) + 1)
    const lines = taskLines.get(uid) || []
    if (lines.length < 3) {
      const time = t.dueDate
        ? new Date(t.dueDate).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Johannesburg' })
        : null
      const hasTime = t.dueDate && (new Date(t.dueDate).getUTCHours() !== 0 || new Date(t.dueDate).getUTCMinutes() !== 0)
      lines.push(`${hasTime && time ? `${time} ` : ''}${t.title.slice(0, 60)}`)
      taskLines.set(uid, lines)
    }
  }

  // Today's meetings — the agenda half of the brief. CONFIRMED meetings get a
  // line each; PROPOSED ones read "(unconfirmed)" so the adviser nudges the
  // guest before the slot dies. Recipients: the adviser seat (member) and the
  // meeting owner, always through the probe/internal/exec lens.
  const meetings = await db.meeting.findMany({
    where: { startsAt: { gte: startUtc, lte: endUtc }, status: { in: ['CONFIRMED', 'PROPOSED'] } },
    select: {
      title: true, startsAt: true, status: true, guestName: true, memberName: true,
      ownerId: true, memberUserId: true,
      owner: { select: { id: true, email: true } },
      member: { select: { id: true, email: true } },
    },
    orderBy: { startsAt: 'asc' },
    take: 300,
  })
  const meetingCount = new Map<string, number>()
  const meetingLines = new Map<string, string[]>()
  for (const m of meetings) {
    const time = new Date(m.startsAt).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Johannesburg' })
    const who = m.guestName || m.memberName || 'guest'
    const line = `${time} ${m.status === 'PROPOSED' ? '(unconfirmed) ' : ''}— ${who}: ${m.title.slice(0, 44)}`
    for (const u of [m.member, m.owner]) {
      if (!u || !isHumanEmail(u.email)) continue
      meetingCount.set(u.id, (meetingCount.get(u.id) || 0) + 1)
      const lines = meetingLines.get(u.id) || []
      if (lines.length < 3) lines.push(line)
      meetingLines.set(u.id, lines)
    }
  }

  // The stale-NEW nudge (GHL pipeline automation under our freshness law):
  // leads parked in NEW for 3+ days. Three or more is a queue going cold — the
  // brief says so, with the age of the oldest one.
  const users = await db.user.findMany({
    where: { accountStatus: 'ACTIVE' },
    select: { id: true, email: true },
    take: 1000,
  })
  const humanIds = users.filter((u) => isHumanEmail(u.email)).map((u) => u.id)
  const staleGroups = humanIds.length
    ? await db.lead.groupBy({
        by: ['userId'],
        where: {
          userId: { in: humanIds },
          stage: 'NEW',
          updatedAt: { lt: new Date(now.getTime() - STALE_NEW_AFTER_DAYS * DAY_MS) },
        },
        _count: { _all: true },
        _min: { updatedAt: true },
      })
    : []
  const staleCount = new Map<string, number>()
  const staleSince = new Map<string, string>()
  for (const g of staleGroups) {
    staleCount.set(g.userId, g._count._all)
    if (g._min.updatedAt) {
      staleSince.set(g.userId, new Date(g._min.updatedAt).toLocaleDateString('en-ZA', { timeZone: 'Africa/Johannesburg' }))
    }
  }

  // One brief per user: tasks first, meetings second, the stale queue last.
  const recipientIds = [...new Set([...taskCount.keys(), ...meetingCount.keys(), ...staleCount.keys()])]
  // Paused accounts get silence: a suspended owner's tasks stay due, but the
  // push door stays shut until the exec restores them.
  const statusRows = recipientIds.length
    ? await db.user.findMany({ where: { id: { in: recipientIds } }, select: { id: true, accountStatus: true } })
    : []
  const activeIds = new Set(statusRows.filter((s) => s.accountStatus !== 'SUSPENDED').map((s) => s.id))

  let notified = 0
  let skippedSuspended = 0
  const briefs: Record<string, { title: string; body: string }> = {}
  for (const userId of recipientIds) {
    if (!activeIds.has(userId)) { skippedSuspended++; continue }
    const tasks = taskCount.get(userId) || 0
    const tLines = taskLines.get(userId) || []
    const mLines = meetingLines.get(userId) || []
    const mCount = meetingCount.get(userId) || 0
    const sCount = staleCount.get(userId) || 0
    const since = staleSince.get(userId)

    const sections: string[] = []
    if (tasks > 0) {
      sections.push(['Tasks due today:', ...tLines, tasks > tLines.length ? `+ ${tasks - tLines.length} more` : ''].filter(Boolean).join('\n'))
    }
    if (mCount > 0) {
      sections.push(['Meetings today:', ...mLines].join('\n'))
    }
    if (sCount >= STALE_NEW_NUDGE_MIN) {
      sections.push(
        `${sCount} leads have been waiting in NEW${since ? ` (oldest since ${since})` : ''} — offer one a slot today: "Tuesday 10:00 or Thursday 14:30?"`,
      )
    }
    if (!sections.length) continue

    const categories = [tasks > 0, mCount > 0, sCount >= STALE_NEW_NUDGE_MIN].filter(Boolean).length
    let title = 'Your morning brief 📌'
    if (categories === 1) {
      if (tasks > 0) title = tasks === 1 ? '1 task due today 📌' : `${tasks} tasks due today 📌`
      else if (mCount > 0) title = mCount === 1 ? '1 meeting today 📅' : `${mCount} meetings today 📅`
      else title = 'Leads waiting in NEW 📌'
    }
    const body = [
      ...sections,
      'Open HustlePortal to knock them out, small daily wins compound.',
    ].join('\n\n')
    briefs[userId] = { title, body }
    if (dry) continue
    const r = await sendPushToUser(userId, {
      title,
      body,
      url: '/?view=tasks',
      tag: 'daily-tasks',
    })
    if (r.sent > 0) notified++
  }

  return NextResponse.json({
    ok: true,
    dry,
    usersWithDueTasks: taskCount.size,
    meetingsToday: meetings.length,
    usersWithStaleNew: staleGroups.length,
    ...(dry ? { briefs } : {}),
    notified,
    skippedSuspended,
  })
}
