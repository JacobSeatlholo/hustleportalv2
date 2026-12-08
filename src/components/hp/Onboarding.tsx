'use client'

/**
 * Onboarding, the two question survey that meets every new account the
 * moment the app opens, before anything else asks for attention.
 *
 * WHY IT EXISTS
 *  People use software they feel was made for them. Two answers (what they
 *  do, what they want first) let the whole product talk back in their words:
 *  the dashboard track, the greeting line, the tutorials they are offered.
 *
 * THE PSYCHOLOGY, DELIBERATE AND HONEST
 *  1. Commitment: small self authored answers prime the real work that
 *     follows. They told us the goal; the app holds them to it.
 *  2. Anticipation: the last step shows their three move plan before they
 *     ever see a dashboard, so the first screen already feels earned.
 *  3. Momentum: progress dots, then a track that fills as real work happens.
 *
 * ORDERING LAW: this survey owns the first moment. The welcome tour waits
 * for it, and a checkout chosen on the landing page waits too (the charge
 * now intent fires the moment this survey settles, so the card form is one
 * tap after the last answer).
 */
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { Loader2, ArrowRight } from 'lucide-react'
import { api } from './shared'
import { useHp, type ViewKey } from './store'
import { PERSONAS, PROFESSIONS, personaOf, professionLabel, type Persona, type Profession } from './tracks'

const DISMISS_KEY = 'hp_onboard_dismissed'
const SETTLE_EVENT = 'hp:onboard-settle'
const OPEN_EVENT = 'hp:onboard-open'
const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000

function recentlyDismissed(): boolean {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY) || 0)
    return at > 0 && Date.now() - at < SEVEN_DAYS
  } catch {
    return false
  }
}

/** True while a brand new account has not answered (or bowed out) yet. */
export function onboardingStillPending(): boolean {
  if (typeof window === 'undefined') return false
  if (recentlyDismissed()) return false
  const user = useHp.getState().session?.user
  if (!user) return false // session not ready: never block a flow on a guess
  return !user.onboardedAt
}

/** Profile replay entry: clear the snooze and ask again. */
export function openOnboarding() {
  try { localStorage.removeItem(DISMISS_KEY) } catch { /* private mode */ }
  window.dispatchEvent(new CustomEvent(OPEN_EVENT))
}

export default function Onboarding() {
  const session = useHp((s) => s.session)
  const setView = useHp((s) => s.setView)
  const loadSession = useHp((s) => s.loadSession)
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState(0)
  const [profession, setProfession] = useState<Profession | null>(null)
  const [persona, setPersona] = useState<Persona | null>(null)
  // The one line about the business the hints promise: the AI grounds on it
  // (leads, pitches, emails, the plan), so the survey collects it right here
  // instead of sending people hunting for a field that hid in Profile.
  const [valueProp, setValueProp] = useState('')
  // Question 4: who they want as customers + where. The lead engine grounds
  // its whole search definition on these two, so the survey collects them
  // right here — the sharpest accuracy inputs, one screen after the offer.
  const [targetMarket, setTargetMarket] = useState('')
  const [city, setCity] = useState('')
  const [saving, setSaving] = useState(false)

  // Auto open for accounts that never answered. A settle (answered, or
  // maybe later) closes the door for seven days; Profile can reopen it.
  useEffect(() => {
    const u = session?.user
    if (!u) return
    if (u.onboardedAt) return
    if (recentlyDismissed()) return
    const t = setTimeout(() => setOpen(true), 700)
    return () => clearTimeout(t)
  }, [session])

  // Replay hook from Profile.
  useEffect(() => {
    const fire = () => { setStep(0); setOpen(true) }
    window.addEventListener(OPEN_EVENT, fire)
    return () => window.removeEventListener(OPEN_EVENT, fire)
  }, [])

  function settle() {
    window.dispatchEvent(new CustomEvent(SETTLE_EVENT))
  }

  function maybeLater() {
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())) } catch { /* private mode */ }
    setOpen(false)
    settle()
  }

  async function finish() {
    if (!profession || !persona || saving) return
    setSaving(true)
    try {
      await api('/api/onboard', {
        method: 'POST',
        body: JSON.stringify({
          persona,
          profession,
          valueProp: valueProp.trim().slice(0, 280),
          targetMarket: targetMarket.trim().slice(0, 280),
          city: city.trim().slice(0, 80),
        }),
      })
      try { localStorage.removeItem(DISMISS_KEY) } catch { /* private mode */ }
      await loadSession(true)
      setOpen(false)
      settle()
      // A plan chosen on the landing page is still waiting in hp_plan_intent:
      // the Grow view consumes it on this settle event and opens checkout.
      const intent = typeof window !== 'undefined' ? localStorage.getItem('hp_plan_intent') : null
      if (intent === 'HUSTLER' || intent === 'BOSS') {
        setView('grow')
      } else {
        const home = personaOf(persona)?.homeView as ViewKey | undefined
        if (home) setView(home)
      }
    } catch {
      // The toastless path: the dialog stays open, the button recovers.
    } finally {
      setSaving(false)
    }
  }

  const u = session?.user
  if (!u || u.onboardedAt) return null
  if (!open) return null

  const first = u.name.split(' ')[0] || 'there'
  const pDef = persona ? personaOf(persona) : null
  const fLabel = professionLabel(profession)
  const intent = typeof window !== 'undefined' ? localStorage.getItem('hp_plan_intent') : null
  const planName = intent === 'HUSTLER' ? 'Operator' : intent === 'BOSS' ? 'Boss' : null

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) maybeLater() }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="flex items-center justify-between gap-3 mb-1">
            <span className="text-[11px] font-semibold tracking-[0.18em] uppercase text-brand">
              {step === 0 ? 'One minute, four questions' : step === 4 ? 'Your plan is ready' : `Question ${step + 1} of 4`}
            </span>
            <div className="flex gap-1.5">
              {[0, 1, 2, 3, 4].map((i) => (
                <span
                  key={i}
                  className={`h-1.5 rounded-full transition-all ${i === step ? 'w-5 bg-brand' : i < step ? 'w-1.5 bg-brand/60' : 'w-1.5 bg-muted-foreground/30'}`}
                />
              ))}
            </div>
          </div>

          {step === 0 && (
            <>
              <DialogTitle className="font-display text-2xl">Welcome, {first}. What do you do?</DialogTitle>
              <DialogDescription className="text-sm">
                We shape HustlePortal around your kind of work. Pick the closest fit.
              </DialogDescription>
            </>
          )}
          {step === 1 && (
            <>
              <DialogTitle className="font-display text-2xl">What do you want first?</DialogTitle>
              <DialogDescription className="text-sm">
                One goal to start. The rest stays one tap away.
              </DialogDescription>
            </>
          )}
          {step === 2 && (
            <>
              <DialogTitle className="font-display text-2xl">In one line, what does your business do?</DialogTitle>
              <DialogDescription className="text-sm">
                This one line sharpens every lead, pitch and email the AI writes for you. You can change it any time in Profile.
              </DialogDescription>
            </>
          )}
          {step === 3 && (
            <>
              <DialogTitle className="font-display text-2xl">Who is your ideal customer?</DialogTitle>
              <DialogDescription className="text-sm">
                The kinds of businesses or people you want as clients, and where they are. This is what makes your leads land on target.
              </DialogDescription>
            </>
          )}
          {step === 4 && (
            <>
              <DialogTitle className="font-display text-2xl">You are set, {first}.</DialogTitle>
              <DialogDescription className="text-sm">
                {pDef
                  ? <>You want to <b className="text-foreground">{pDef.verb}</b>. Here is how you master it.</>
                  : 'Here is how you master it.'}
              </DialogDescription>
            </>
          )}
        </DialogHeader>

        {step === 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {PROFESSIONS.map((p) => (
              <button
                key={p.key}
                onClick={() => { setProfession(p.key); setStep(1) }}
                className={`text-left rounded-xl border p-3.5 transition hover:border-brand/60 ${profession === p.key ? 'border-brand bg-brand/5' : 'border-border'}`}
              >
                <div className="text-sm font-semibold">{p.label}</div>
                <div className="text-xs text-muted-foreground mt-0.5">{p.blurb}</div>
              </button>
            ))}
          </div>
        )}

        {step === 1 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {Object.values(PERSONAS).map((p) => (
              <button
                key={p.key}
                onClick={() => { setPersona(p.key); setStep(2) }}
                className={`text-left rounded-xl border p-3.5 transition hover:border-brand/60 ${persona === p.key ? 'border-brand bg-brand/5' : 'border-border'}`}
              >
                <div className="text-sm font-semibold">{p.label}</div>
                <div className="text-xs text-muted-foreground mt-0.5">{p.blurb}</div>
              </button>
            ))}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-3">
            <Textarea
              rows={3}
              value={valueProp}
              onChange={(e) => setValueProp(e.target.value)}
              placeholder="e.g. We fix and service cars at people's homes, around Soweto, same day."
              className="text-sm"
              autoFocus
            />
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">Optional, but it makes everything sharper. One sentence is enough.</p>
              <Button
                onClick={() => setStep(3)}
                disabled={saving}
                className="bg-brand text-black hover:bg-brand/90 font-semibold shrink-0"
              >
                Next <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-3">
            <Textarea
              rows={3}
              value={targetMarket}
              onChange={(e) => setTargetMarket(e.target.value)}
              placeholder="e.g. Vet practices, accountants and law firms in Pretoria that want a steady flow of new clients"
              className="text-sm"
              autoFocus
            />
            <Input
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Your city or area (optional) — e.g. Pretoria"
              className="text-sm"
            />
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">Optional — every lead search you run starts from this, so make it specific.</p>
              <Button
                onClick={() => setStep(4)}
                disabled={saving}
                className="bg-brand text-black hover:bg-brand/90 font-semibold shrink-0"
              >
                Those are my clients <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        )}

        {step === 4 && pDef && (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              {fLabel && <Badge variant="secondary">{fLabel}</Badge>}
              <Badge className="bg-brand text-black hover:bg-brand">{pDef.label}</Badge>
            </div>
            <div className="rounded-xl border border-border p-4 space-y-2.5">
              {pDef.track.map((s, i) => (
                <div key={s.label} className="flex items-center gap-3">
                  <span className="h-6 w-6 shrink-0 rounded-full bg-brand/15 text-brand text-xs font-bold flex items-center justify-center">{i + 1}</span>
                  <div>
                    <div className="text-sm font-medium leading-tight">{s.label}</div>
                    <div className="text-xs text-muted-foreground">{s.why}</div>
                  </div>
                </div>
              ))}
            </div>
            {planName && (
              <div className="rounded-xl border border-brand/40 bg-brand/5 p-3.5 text-sm">
                <b className="text-brand">Your {planName} plan is waiting.</b> The next tap opens the secure card form.
              </div>
            )}
            <Button
              onClick={finish}
              disabled={saving}
              className="w-full h-11 bg-brand text-black hover:bg-brand/90 font-semibold"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : planName ? 'Continue to secure checkout' : 'Open my plan'}
            </Button>
          </div>
        )}

        <div className="flex items-center justify-between pt-1">
          <button onClick={maybeLater} className="text-xs text-muted-foreground hover:text-foreground transition">
            Maybe later
          </button>
          {step > 0 && (
            <Button variant="outline" size="sm" onClick={() => setStep((v) => Math.max(0, v - 1))} disabled={saving}>
              Back
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
