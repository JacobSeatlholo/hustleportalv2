import { NextResponse } from 'next/server'
import { getUserId } from '@/lib/auth'
import { computeNotifications } from '@/lib/notifications'

// GET /api/notifications — the in-app notification brain: one honest count
// per surface (open tasks, fresh leads since last visit, new sign-ups).
// The shell polls this for the nav dots and the bell panel.
export async function GET() {
  const userId = await getUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const summary = await computeNotifications(userId)
  return NextResponse.json(summary)
}
