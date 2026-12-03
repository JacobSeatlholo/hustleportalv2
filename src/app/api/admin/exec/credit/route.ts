import { NextRequest, NextResponse } from 'next/server'
import { requireExec } from '@/lib/admin'
import { db } from '@/lib/db'
import { addCredits } from '@/lib/wallet'
import { sendPushToUser } from '@/lib/push'

// POST /api/admin/exec/credit — HQ loads team credit onto a member's wallet.
// The Hayley McCabe round (boss, 2026-12-03): R6,000 of campaign credit the
// member doesn't have to buy first — the done-for-you promise working ahead
// of the money, and the boss seeing exactly what the team is working with on
// the Executive Dashboard ("team credit").
//
// The ledger line rides type BONUS (WalletView already draws the gift icon
// for it) with a TEAM_CREDIT marker in the description — the dashboard lens
// sums that marker, so "team credit" on the exec side is an honest sum of
// these ledger rows, not a separate made-up number.
//
// Body: { email, rands, note? } — rands 1..100,000, whole rands or cents.
export async function POST(req: NextRequest) {
  const gate = await requireExec()
  if (!gate.ok) return gate.res

  const body = await req.json().catch(() => ({}))
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
  const rands = Number(body?.rands)
  const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 140) : ''

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: 'A valid member email is required.' }, { status: 400 })
  }
  if (!Number.isFinite(rands) || rands < 1 || rands > 100_000 || Math.round(rands * 100) !== rands * 100) {
    return NextResponse.json({ error: 'Amount must be between R1 and R100,000, whole rands.' }, { status: 400 })
  }

  const user = await db.user.findUnique({
    where: { email },
    select: { id: true, name: true },
  })
  if (!user) return NextResponse.json({ error: 'No member with that email.' }, { status: 404 })

  const cents = Math.round(rands * 100)
  const { wallet } = await addCredits(
    user.id,
    cents,
    'BONUS',
    `TEAM_CREDIT · R${rands.toLocaleString('en-ZA')} loaded by HQ${note ? ` — ${note}` : ''}`,
  )

  sendPushToUser(user.id, {
    title: 'Team credit loaded',
    body: `R${rands.toLocaleString('en-ZA')} of team credit just landed in your wallet — spend it on lead reveals, not on waiting.`,
    url: '/?view=wallet',
    tag: 'team-credit',
  }).catch(() => {})

  return NextResponse.json({ ok: true, name: user.name, walletCents: wallet.balance, addedCents: cents })
}
