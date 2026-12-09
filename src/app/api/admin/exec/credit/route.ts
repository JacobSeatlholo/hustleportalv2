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
//
// REVERSE (boss order 2026-12-07): { email, rands, action: 'REVERSE', note? }
// removes HQ-loaded team credit. The reversal rides the SAME ledger signature
// the dashboard lens sums (type BONUS, description starting TEAM_CREDIT) with
// a negative amount, so "team credit" on the exec side nets back to zero —
// the ledger stays the single truth, no side number. Refuses to reverse more
// than was ever loaded, or more than the wallet can cover. Quiet by design:
// no push fires — the ledger line IS the transparency, and a pocket buzz for
// a subtraction would only confuse the member.
export async function POST(req: NextRequest) {
  const gate = await requireExec()
  if (!gate.ok) return gate.res

  const body = await req.json().catch(() => ({}))
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
  const rands = Number(body?.rands)
  const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 140) : ''
  const action = typeof body?.action === 'string' ? body.action.trim().toUpperCase() : ''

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

  if (action === 'REVERSE') {
    const teamCredit = await db.creditTx.aggregate({
      where: { userId: user.id, type: 'BONUS', description: { startsWith: 'TEAM_CREDIT' } },
      _sum: { amount: true },
    })
    const loaded = teamCredit._sum.amount ?? 0
    if (loaded <= 0) {
      return NextResponse.json({ error: `${user.name} has no TEAM_CREDIT on the ledger to reverse.`, teamCreditCents: 0 }, { status: 400 })
    }
    if (cents > loaded) {
      return NextResponse.json(
        { error: `Only R${(loaded / 100).toFixed(2)} of TEAM_CREDIT was ever loaded — refusing to reverse more than that.`, teamCreditCents: loaded },
        { status: 400 },
      )
    }
    // Same conditional-decrement shape as spendCredits (wallet.ts): the balance
    // gate and the ledger row commit or roll back together, so a concurrent
    // member spend can never push the wallet negative under a reversal.
    const wallet = await db.$transaction(async (tx) => {
      const claim = await tx.wallet.updateMany({
        where: { userId: user.id, balance: { gte: cents } },
        data: { balance: { decrement: cents } },
      })
      if (claim.count === 0) return null
      const after = await tx.wallet.findUnique({ where: { userId: user.id } })
      await tx.creditTx.create({
        data: {
          userId: user.id,
          type: 'BONUS',
          amount: -cents,
          description: `TEAM_CREDIT reversal · R${rands.toLocaleString('en-ZA')} removed by HQ${note ? ` — ${note}` : ''}`,
          balanceAfter: after?.balance ?? 0,
        },
      })
      return after
    })
    if (!wallet) {
      return NextResponse.json(
        { error: `Wallet balance is below R${rands.toLocaleString('en-ZA')} — the reversal would overdraw it. Reverse a smaller amount or top up first.` },
        { status: 400 },
      )
    }
    return NextResponse.json({ ok: true, name: user.name, walletCents: wallet.balance, removedCents: cents, reversed: true })
  }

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

// GET /api/admin/exec/credit?email=... — the wallet lens: what a member's
// wallet can actually cover before HQ fires something that spends it (a
// blast, a supply run). Read-only; the ledger stays the single truth.
export async function GET(req: NextRequest) {
  const gate = await requireExec()
  if (!gate.ok) return gate.res

  const url = new URL(req.url)
  const email = url.searchParams.get('email')?.trim().toLowerCase() || ''
  const userIdParam = url.searchParams.get('userId')?.trim() || ''
  if (!email && !userIdParam) {
    return NextResponse.json({ error: 'Name the member: email or userId.' }, { status: 400 })
  }
  const user = await db.user.findUnique({
    where: email ? { email } : { id: userIdParam },
    select: { id: true, name: true, email: true },
  })
  if (!user) return NextResponse.json({ error: 'Member not found.' }, { status: 404 })
  const wallet = await db.wallet.findUnique({ where: { userId: user.id } })
  return NextResponse.json({
    ok: true,
    member: { email: user.email, name: user.name },
    balanceRands: Number(((wallet?.balance ?? 0) / 100).toFixed(2)),
  })
}
