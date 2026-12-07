import { db } from '@/lib/db'
import { notFound } from 'next/navigation'
import { CalendarClock, Video, Clock, ShieldCheck, MapPin } from 'lucide-react'
import { meetingDay, meetingTime } from '@/lib/meeting'

export const dynamic = 'force-dynamic'

// PUBLIC slot picker behind an unguessable shareToken (boss order 2026-12-07:
// "a meeting link people can click and choose a time and date — the
// description and everything must be filled out"). The token belongs to one
// meeting of a booking set; the page lists that set's PROPOSED siblings and
// each tap posts the platform's public confirm flow — the same one-tap
// confirm the invite emails use, which emails BOTH parties the final details
// (Jitsi join link included). Wrong or reused token = indistinguishable dead
// end, exactly like the confirm/decline links. Nothing here is authenticated
// because nothing here needs to be: the token IS the permission.
const AGENDA = [
  'The two continuity questions every practice owner faces: if you couldn\u2019t work tomorrow, how resilient is the practice — and is there a clear plan for the value you\u2019ve built when you eventually step away?',
  'A walk-through of the complimentary Practice Risk & Continuity Checklist — partner buy-and-sell arrangements, key-person protection, employee benefits, retirement planning and personal estate planning.',
  'The checklist is yours to keep and use as you see fit. No obligation, and nothing to prepare beforehand.',
]

export default async function BookPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const first = await db.meeting.findUnique({ where: { shareToken: token } })
  if (!first) notFound()
  const set = await db.meeting.findMany({
    where: { ownerId: first.ownerId, guestEmail: first.guestEmail, notes: first.notes },
    orderBy: { startsAt: 'asc' },
  })
  const booked = set.find((m) => m.status === 'CONFIRMED')
  const slots = set.filter((m) => m.status === 'PROPOSED' && m.startsAt.getTime() > Date.now())
  const guestFirst = (first.guestName || '').trim().split(/\s+/)[0]

  return (
    <main className="min-h-screen bg-background px-4 py-10">
      <div className="mx-auto max-w-xl space-y-5">
        <header className="space-y-2 text-center">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-brand flex items-center justify-center gap-2">
            <CalendarClock className="h-3.5 w-3.5" /> Pick a time that suits you
          </p>
          <h1 className="font-display text-3xl leading-tight">
            {guestFirst ? `Hi ${guestFirst}, ` : ''}when should we talk?
          </h1>
          <p className="text-sm text-muted-foreground">
            Fifteen minutes with <span className="font-medium text-foreground">{first.memberName}</span>
            {first.memberBusiness ? ` · ${first.memberBusiness}` : ''}. Tap a slot to book it —
            you&apos;ll both get the confirmed details and the join link by email straight away.
          </p>
        </header>

        {booked && (
          <section className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-5 text-center space-y-1">
            <p className="flex items-center justify-center gap-2 font-semibold text-emerald-700">
              <ShieldCheck className="h-4 w-4" /> You&apos;re booked
            </p>
            <p className="text-sm text-foreground">
              {meetingDay(booked.startsAt)} at {meetingTime(booked.startsAt)} (SAST) — the confirmation email
              has everything. If something comes up, reply to that email and we&apos;ll move it.
            </p>
          </section>
        )}

        <section className="rounded-2xl border border-border bg-card p-5 space-y-3">
          <p className="font-semibold text-sm">What the 15 minutes covers</p>
          <ul className="space-y-2 text-sm text-muted-foreground">
            {AGENDA.map((line, i) => (
              <li key={i} className="flex gap-2">
                <span className="text-brand mt-0.5">•</span>
                <span>{line}</span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground pt-1">
            <span className="flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" /> 15 minutes, one-on-one</span>
            <span className="flex items-center gap-1.5"><Video className="h-3.5 w-3.5" /> Online by default — the join link arrives with your confirmation</span>
            <span className="flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" /> Prefer a visit to your practice? Say so when we confirm</span>
          </div>
        </section>

        <section className="rounded-2xl border border-border bg-card p-5 space-y-3">
          <p className="font-semibold text-sm">Available times — next week (all times SAST)</p>
          {slots.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              The proposed times have all been taken or passed. Reply to the email you received and a
              fresh set of times will be set up for you.
            </p>
          ) : (
            <div className="grid gap-2">
              {slots.map((slot) => (
                <form key={slot.id} method="POST" action="/api/meetings/confirm">
                  <input type="hidden" name="token" value={slot.confirmToken} />
                  <button
                    type="submit"
                    className="w-full rounded-xl border border-brand/40 bg-brand/10 px-4 py-3 text-left text-sm font-medium text-foreground hover:bg-brand/20 transition-colors flex items-center justify-between gap-3"
                  >
                    <span className="flex items-center gap-2">
                      <CalendarClock className="h-4 w-4 text-brand" />
                      {meetingDay(slot.startsAt)} · {meetingTime(slot.startsAt)}
                    </span>
                    <span className="text-xs text-muted-foreground">book this →</span>
                  </button>
                </form>
              ))}
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            None of these suit? Reply to the email and we&apos;ll find a time that does — or tell us
            and you won&apos;t be contacted again.
          </p>
        </section>
      </div>
    </main>
  )
}
