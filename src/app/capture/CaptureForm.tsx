'use client'

import { useState } from 'react'

// The capture form: three fields, one permission box, zero friction. Every
// element earns its place — a sales page that asks more loses the lead.

const NEEDS = [
  'Life cover',
  'Funeral cover',
  'Investments & savings',
  'Retirement planning',
  'Medical aid',
  'Business cover',
  'Not sure — help me choose',
]

export default function CaptureForm({ token }: { token: string }) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [need, setNeed] = useState(NEEDS[0])
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      const res = await fetch('/api/capture', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ c: token || 'kbir1', name, phone, email, need, consent, hp: '' }),
      })
      const j = await res.json().catch(() => null)
      if (!res.ok) {
        setError(j?.error || 'Something went wrong — try again.')
        return
      }
      setDone(true)
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-background px-4 py-10">
        <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 space-y-4 text-center">
          <p className="font-display text-3xl leading-snug">
            Done, <span className="text-brand">{name.split(/\s+/)[0] || 'friend'}</span>.
          </p>
          <p className="text-muted-foreground text-sm">
            Your request is in. A qualified financial adviser will reach you on{' '}
            <span className="font-semibold text-foreground">{phone || email}</span> within one working day.
          </p>
          <div className="text-left space-y-2.5 text-sm rounded-xl border border-brand/30 bg-brand/5 p-4">
            <p className="font-medium">What happens next</p>
            <p className="text-muted-foreground">1. The adviser calls and listens first — your situation, your goals, your questions.</p>
            <p className="text-muted-foreground">2. You get a clear needs analysis in plain language. Costs explained before anything else.</p>
            <p className="text-muted-foreground">3. You decide in your own time. The first conversation costs nothing, ever.</p>
          </div>
        </div>
      </main>
    )
  }

  return (
    <main className="min-h-screen bg-background">
      <section className="max-w-lg mx-auto px-5 py-12 md:py-16 space-y-7">
        <header className="space-y-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-brand">
            Free financial needs analysis · South Africa
          </p>
          <h1 className="font-display text-3xl md:text-4xl leading-tight">
            Your money questions deserve a <span className="text-brand">real person</span>, not a comment section.
          </h1>
          <p className="text-muted-foreground text-sm md:text-base">
            Life cover, funeral cover, investments, retirement — tell us where you are and what you need.
            A qualified financial adviser calls you back within one working day. The first conversation is
            free, and it stays free until you decide it is worth going further.
          </p>
        </header>

        <form onSubmit={submit} className="rounded-2xl border border-border bg-card p-5 md:p-6 space-y-4" noValidate>
          <div className="space-y-1.5">
            <label htmlFor="need" className="text-xs font-semibold text-muted-foreground">What do you need help with?</label>
            <select
              id="need"
              value={need}
              onChange={(e) => setNeed(e.target.value)}
              className="w-full h-11 rounded-lg border border-border bg-background px-3 text-sm"
            >
              {NEEDS.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="name" className="text-xs font-semibold text-muted-foreground">Your name</label>
            <input
              id="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              placeholder="Thabo Mokoena"
              className="w-full h-11 rounded-lg border border-border bg-background px-3 text-sm"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="phone" className="text-xs font-semibold text-muted-foreground">Phone (or email below)</label>
              <input
                id="phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                autoComplete="tel"
                placeholder="082 123 4567"
                className="w-full h-11 rounded-lg border border-border bg-background px-3 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="email" className="text-xs font-semibold text-muted-foreground">Email</label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                placeholder="you@example.co.za"
                className="w-full h-11 rounded-lg border border-border bg-background px-3 text-sm"
              />
            </div>
          </div>

          {/* Honeypot: invisible to humans, irresistible to bots */}
          <input type="text" name="hp" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" />

          <label className="flex items-start gap-2.5 text-[13px] text-muted-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[hsl(var(--brand))]"
            />
            <span>
              Yes, an adviser may contact me about my request. POPIA: your details are used only for this
              conversation, kept private, and never sold or shared.
            </span>
          </label>

          {error && (
            <p className="text-sm text-destructive bg-destructive/10 border border-destructive/30 rounded-lg px-3 py-2">{error}</p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full h-12 rounded-xl bg-brand text-black font-semibold text-sm hover:bg-brand/90 transition disabled:opacity-60"
          >
            {busy ? 'Sending…' : 'Book my free conversation'}
          </button>
          <p className="text-center text-[11px] text-muted-foreground">
            No upfront fees · Your details stay private · A real adviser, not a call-centre script
          </p>
        </form>
      </section>
    </main>
  )
}
