import { db } from '@/lib/db'

/**
 * The notification brain: one honest count per surface, computed from data
 * that already exists — no new tables, no read-state bookkeeping to lie.
 *
 * Sources and their semantics:
 *   - TASKS   — every task carrying your name that is not DONE yet. Not
 *               "new today": a standing workload meter. The dot on Tasks is
 *               the boss's literal ask ("new tasks allocated to me, I need
 *               to see it") and unfinished work is exactly what a dot means.
 *   - LEADS   — leads seated in your pool since you were last here, still
 *               NEW stage. Fresh arrivals, the DFU moment: HQ loaded them,
 *               you have not opened them yet.
 *   - SIGNUPS — businesses that came through your invite link since you
 *               were last here (the Grow & Earn flywheel).
 *
 * "Since you were last here" rides User.lastLoginAt (set at every login),
 * with a 7-day fallback for accounts that never logged in twice. All copy
 * follows the retention law: specific number, consequence, one action verb.
 */

export interface NotificationItem {
  key: string
  count: number
  label: string
  line: string
  view: string
}

export interface NotificationSummary {
  total: number
  items: NotificationItem[]
}

const FALLBACK_WINDOW_DAYS = 7

export async function computeNotifications(userId: string): Promise<NotificationSummary> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { lastLoginAt: true },
  })
  const since = user?.lastLoginAt ?? new Date(Date.now() - FALLBACK_WINDOW_DAYS * 86_400_000)

  const [tasks, leads, signups] = await Promise.all([
    db.task.count({ where: { assigneeId: userId, status: { not: 'DONE' } } }),
    db.lead.count({ where: { userId, createdAt: { gte: since }, stage: 'NEW' } }),
    db.referral.count({ where: { referrerId: userId, createdAt: { gte: since } } }),
  ])

  const items: NotificationItem[] = []
  if (leads > 0) {
    items.push({
      key: 'leads',
      count: leads,
      label: 'Fresh leads',
      line: `${leads} new lead${leads === 1 ? '' : 's'} landed since your last visit — open them while they are still warm.`,
      view: 'leads',
    })
  }
  if (tasks > 0) {
    items.push({
      key: 'tasks',
      count: tasks,
      label: 'Your tasks',
      line: `${tasks} task${tasks === 1 ? '' : 's'} carry your name. One move today keeps the week honest.`,
      view: 'tasks',
    })
  }
  if (signups > 0) {
    items.push({
      key: 'signups',
      count: signups,
      label: 'New sign-ups',
      line: `${signups} business owner${signups === 1 ? '' : 's'} came through your link — welcome them personally today.`,
      view: 'grow',
    })
  }
  return { total: leads + tasks + signups, items }
}
