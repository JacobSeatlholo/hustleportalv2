import { NextRequest, NextResponse } from 'next/server'
import { requireExec } from '@/lib/admin'
import { db } from '@/lib/db'
import { sendSystemMail } from '@/lib/mailer'

// POST /api/admin/exec/member-brief — HQ sends one member a briefing email
// through the system mailer (full Gold Rush print, straight to their inbox
// and their portal account). The done-for-you channel's voice: the pack that
// tells Kabir where his campaign playbook lives, the heads-up that a lead
// load landed, the onboarding nudge. Exec only, one recipient per call —
// bulk mail stays the campaigns engine's job.
//
// Body: { email | userId, subject, body, ctaLabel?, ctaUrl?, headline?, preheader? }
// body is plain text; paragraphs split on blank lines.
export async function POST(req: NextRequest) {
  const gate = await requireExec()
  if (!gate.ok) return gate.res

  const body = await req.json().catch(() => ({}))
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
  const userId = typeof body?.userId === 'string' ? body.userId.trim() : ''
  const subject = typeof body?.subject === 'string' ? body.subject.trim() : ''
  const text = typeof body?.body === 'string' ? body.body.trim() : ''
  if (!email && !userId) return NextResponse.json({ error: 'Name the member: email or userId.' }, { status: 400 })
  if (!subject) return NextResponse.json({ error: 'Subject is required.' }, { status: 400 })
  if (text.length < 20) return NextResponse.json({ error: 'Body is required (20+ chars).' }, { status: 400 })

  const user = await db.user.findUnique({
    where: email ? { email } : { id: userId },
    select: { id: true, email: true, name: true, businessName: true },
  })
  if (!user) return NextResponse.json({ error: 'Member not found.' }, { status: 404 })

  const result = await sendSystemMail({
    to: user.email,
    subject,
    body: text,
    headline: typeof body?.headline === 'string' ? body.headline : undefined,
    title: typeof body?.title === 'string' ? body.title : undefined,
    preheader: typeof body?.preheader === 'string' ? body.preheader : undefined,
    ctaLabel: typeof body?.ctaLabel === 'string' ? body.ctaLabel : undefined,
    ctaUrl: typeof body?.ctaUrl === 'string' ? body.ctaUrl : undefined,
  })
  if (!result.ok) return NextResponse.json({ error: result.error || 'Send failed.' }, { status: 502 })
  return NextResponse.json({ ok: true, to: user.email, subject })
}
