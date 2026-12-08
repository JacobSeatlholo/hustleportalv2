'use client'

import { useCallback, useEffect, useMemo, useState, memo } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { Progress } from '@/components/ui/progress'
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useToast } from '@/hooks/use-toast'
import { api, rands, randsPlain, STAGES, FEEDBACK_REASON_LABELS, type Lead, type LeadEmailLog, type Task, type TopUpPack } from './shared'
import { EmailPreviewDialog } from './EmailPreviewDialog'
import { useHp } from './store'
import { levelFor, revealPriceFor, tillAnchorLine } from '@/lib/levels'
import { usePlan, requestUpgrade } from './useUpgrade'
import CityField from './CityField'
import { consumePendingLead } from './leadBus'
import { queueOfflineWrite, isOfflineFailure } from '@/lib/offlineOutbox'
import {
  Plus, Upload, Sparkles, Loader2, Lock, Eye, Trash2, Phone, Mail, Globe, User,
  Search, RefreshCw, X, HandCoins, MapPin, MailCheck, CalendarPlus, Check,
  ThumbsUp, ThumbsDown, RotateCcw, Pencil, Lightbulb, HelpCircle,
} from 'lucide-react'
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from '@/components/ui/accordion'

// Where a lead came from, in words a member understands. Internal tooling
// names stay internal: the pipeline always shows the honest, neutral face.
function sourceLabel(s?: string | null): string {
  switch (String(s || '').toUpperCase()) {
    case 'TEAM':
    case 'EXPLEE':
      return 'Team verified'
    case 'POOL':
      return 'Verified pool'
    case 'OSM':
      return 'Map listed'
    case 'MANUAL':
      return 'Added by you'
    case 'CSV':
      return 'Imported'
    default:
      return 'Web found' // WEB, ZAI, GEMINI and anything new
  }
}

export default function LeadsView() {
  const { session, activeProjectId, loadSession, bumpRefresh } = useHp()
  const { toast } = useToast()
  const [leads, setLeads] = useState<Lead[]>([])
  // who already opened our email, keyed by lead id (read receipts at a glance)
  const [opens, setOpens] = useState<Record<string, { openedAt: string; openCount: number }>>({})
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState<'kanban' | 'list'>('kanban')
  const [scope, setScope] = useState<'all' | 'mine' | 'team'>('all')
  const [stageFilter, setStageFilter] = useState<string>('ALL')
  // The list window cap: when the fetch comes back full, the member knows the
  // board shows the newest 1000 and filters/search reach the rest.
  const [listCapped, setListCapped] = useState(false)
  const [showFaq, setShowFaq] = useState(false)
  const [q, setQ] = useState('')
  const [qDebounced, setQDebounced] = useState('')
  // Workspace focus: follows the active workspace (top nav switcher) until the user picks explicitly.
  const [leadProject, setLeadProject] = useState('')
  const effProject = leadProject || activeProjectId || 'ALL'

  // The top-bar switcher always wins: if the user picked a workspace here explicitly,
  // switching projects in the top nav re-follows the new active one so the pipeline
  // repopulates seamlessly.
  useEffect(() => {
    setLeadProject('')
  }, [activeProjectId])

  // dialogs
  const [showAdd, setShowAdd] = useState(false)
  const [showDiscover, setShowDiscover] = useState(false)
  const [showImport, setShowImport] = useState(false)
  const [detail, setDetail] = useState<Lead | null>(null)

  // Notion-style stage names: the KEYS never move (every lead keeps its stage,
  // reports stay comparable), only the words on the board are yours.
  const [stageLabels, setStageLabels] = useState<Record<string, string>>({})
  const [renamingStage, setRenamingStage] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')

  const stageLabel = useCallback((key: string) => {
    const custom = stageLabels[key]
    if (custom && custom.trim()) return custom.trim()
    return STAGES.find((s) => s.key === key)?.label || key
  }, [stageLabels])

  useEffect(() => {
    api<{ settings: { key: string; value: string }[] }>('/api/settings')
      .then((r) => {
        const row = r.settings.find((s) => s.key === 'PIPELINE_STAGES')
        if (row?.value) {
          try { setStageLabels(JSON.parse(row.value) as Record<string, string>) } catch { /* junk setting reads as defaults */ }
        }
      })
      .catch(() => {})
  }, [])

  async function saveStageLabel(key: string, raw: string) {
    const label = raw.trim().slice(0, 24)
    const def = STAGES.find((s) => s.key === key)?.label || key
    const next = { ...stageLabels }
    if (!label || label === def) delete next[key]
    else next[key] = label
    setStageLabels(next)
    setRenamingStage(null)
    setRenameDraft('')
    if (!label || label === def) {
      // clearing the field resets to the platform name
    } else {
      toast({ title: 'Stage renamed', description: `“${def}” is now “${label}” on your pipeline.` })
    }
    try {
      await api('/api/settings', { method: 'PUT', body: JSON.stringify({ key: 'PIPELINE_STAGES', value: JSON.stringify(next) }) })
      bumpRefresh()
    } catch {
      toast({ title: 'Could not save the stage name', description: 'Try again in a moment.', variant: 'destructive' })
      setStageLabels((prev) => {
        const roll = { ...prev }
        if (!label || label === def) delete roll[key]
        else roll[key] = label
        return roll
      })
    }
  }

  async function load() {
    // Soft refresh: only show skeletons on a cold board. With data on screen the
    // board stays put while the fresh list arrives, no jarring flash.
    if (leads.length === 0) setLoading(true)
    try {
      const pid = effProject && effProject !== 'ALL' ? `&projectId=${encodeURIComponent(effProject)}` : ''
      // Stage filtering runs server side: the client-side filter could only
      // sift the fetched window, so rows beyond it were invisible no matter
      // what the stage dropdown said.
      const st = stageFilter !== 'ALL' ? `&stage=${encodeURIComponent(stageFilter)}` : ''
      const res = await api<{ leads: Lead[]; opens?: Record<string, { openedAt: string; openCount: number }> }>(`/api/leads?scope=${scope}${pid}${st}${qDebounced ? `&q=${encodeURIComponent(qDebounced)}` : ''}`)
      setLeads(res.leads)
      setOpens(res.opens || {})
      // The list window is capped; say so instead of silently hiding a big book.
      setListCapped(res.leads.length >= 1000)
    } catch {
      toast({ title: 'Failed to load leads', variant: 'destructive' })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()

    // Dashboard AI-scout teaser card (and any touchpoint) can open the Lead Finder
    const openDiscover = () => setShowDiscover(true)
    window.addEventListener('hp:discover', openDiscover)
    return () => window.removeEventListener('hp:discover', openDiscover)
  }, [scope, qDebounced, effProject, stageFilter])

  // Typing stays instant; the server search trails 350ms behind.
  useEffect(() => {
    const t = setTimeout(() => setQDebounced(q), 350)
    return () => clearTimeout(t)
  }, [q])

  async function moveStage(lead: Lead, stage: string) {
    setLeads((prev) => prev.map((l) => (l.id === lead.id ? { ...l, stage } : l)))
    try {
      await api(`/api/leads/${lead.id}`, { method: 'PATCH', body: JSON.stringify({ stage }) })
      bumpRefresh()
    } catch {
      toast({ title: 'Could not move lead', variant: 'destructive' })
      load()
    }
  }

  // The quality verdict, the loop's one tap. Optimistic on the board, truth
  // from the server wins: the row may come back released (sent back to the
  // pool) and the toast carries the loop's own words.
  async function rateLead(lead: Lead, payload: { feedback: string; reason?: string | null; note?: string | null }) {
    try {
      const res = await api<{ lead: Lead; released: boolean; poolMatched: boolean; message: string }>('/api/leads/feedback', {
        method: 'POST',
        body: JSON.stringify({ leadId: lead.id, ...payload }),
      })
      setLeads((prev) => prev.map((l) => (l.id === lead.id ? res.lead : l)))
      setDetail((d) => (d && d.id === lead.id ? res.lead : d))
      toast({
        title: payload.feedback === 'GOOD_FIT' ? 'Good fit logged' : payload.feedback === 'CLEAR' ? 'Verdict cleared' : 'Reported',
        description: res.message,
      })
      return res
    } catch (e) {
      toast({ title: 'Could not save that verdict', description: e instanceof Error ? e.message : '', variant: 'destructive' })
      return null
    }
  }

  async function reveal(lead: Lead) {
    try {
      const res = await api<{ lead: Lead; spent: number; charged?: boolean; message?: string; sourceNote?: string }>('/api/leads/reveal', {
        method: 'POST',
        body: JSON.stringify({ leadId: lead.id }),
      })
      setLeads((prev) => prev.map((l) => (l.id === lead.id ? res.lead : l)))
      setDetail(res.lead)
      if (res.charged === false) {
        // Honesty contract: nothing verified → nothing charged.
        toast({ title: 'Nothing charged', description: res.message || 'No verified public contact found.' })
      } else {
        toast({
          title: 'Contact revealed',
          description: `${rands(res.spent)} spent from your wallet${res.sourceNote ? ` · ${res.sourceNote}` : ''}`,
        })
        loadSession()
      }
    } catch (e) {
      const err = e as Error & { status?: number; data?: { price?: number } }
      if (err.status === 402) {
        toast({
          title: 'Not enough credits',
          description: `Revealing this contact costs ${rands(err.data?.price || 1500)}. Top up your wallet.`,
          variant: 'destructive',
          action: (
            <Button size="sm" onClick={() => window.dispatchEvent(new CustomEvent('hp:navigate', { detail: 'wallet' }))}>
              Top up
            </Button>
          ),
        })
      } else {
        toast({ title: 'Reveal failed', description: err.message, variant: 'destructive' })
      }
    }
  }

  const openLead = useCallback((l: Lead) => setDetail(l), [])

  // Mail campaigns (and any other view) can ask the pipeline to open one contact.
  // The pending slot covers "Leads still has to mount after the view switch",
  // the event covers "Leads is already on screen".
  const openLeadById = useCallback(async (leadId: string) => {
    const local = leads.find((l) => l.id === leadId)
    if (local) { setDetail(local); return }
    try {
      const res = await api<{ lead: Lead }>(`/api/leads/${leadId}`)
      setDetail(res.lead)
    } catch {
      toast({ title: 'Could not open that contact', variant: 'destructive' })
    }
  }, [leads, toast])

  useEffect(() => {
    const pending = consumePendingLead()
    if (pending) openLeadById(pending)
    const handler = (e: Event) => {
      const id = (e as CustomEvent<{ leadId?: string }>).detail?.leadId
      if (id) openLeadById(id)
    }
    window.addEventListener('hp:open-lead', handler)
    return () => window.removeEventListener('hp:open-lead', handler)
  }, [openLeadById])

  const pipelineValue = useMemo(() => leads.filter((l) => !['WON', 'LOST'].includes(l.stage)).reduce((a, l) => a + l.value, 0), [leads])
  const filteredLeads = useMemo(() => (stageFilter === 'ALL' ? leads : leads.filter((l) => l.stage === stageFilter)), [leads, stageFilter])
  const visibleStages = stageFilter === 'ALL' ? STAGES : STAGES.filter((s) => s.key === stageFilter)

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl">Leads &amp; Pipeline</h1>
          <p className="text-sm text-muted-foreground">
            {leads.length} leads · {randsPlain(pipelineValue)} in play
          </p>
          {/* Expectations, in one honest line: the finder is young, it learns
              from every search and every verdict, and the seller's one tap is
              the tuition. Same message the tutorial carries, for members who
              already saw the walkthrough. */}
          <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-brand/40 text-brand shrink-0">EARLY ACCESS</Badge>
            <span className="truncate">The finder learns from every search and every lead you rate — rate them and it sharpens its aim.</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setShowImport(true)}><Upload className="h-4 w-4 mr-1" /> Import CSV</Button>
          <Button onClick={() => setShowDiscover(true)} className="bg-sidebar hover:bg-sidebar/90 text-white">
            <Sparkles className="h-4 w-4 mr-1 text-brand" /> Find leads with AI
          </Button>
          <Button onClick={() => setShowAdd(true)}><Plus className="h-4 w-4 mr-1" /> Quick capture</Button>
        </div>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-2">
        <Tabs value={view} onValueChange={(v) => setView(v as 'kanban' | 'list')}>
          <TabsList>
            <TabsTrigger value="kanban">Kanban</TabsTrigger>
            <TabsTrigger value="list">List</TabsTrigger>
          </TabsList>
        </Tabs>
        <Tabs value={scope} onValueChange={(v) => setScope(v as typeof scope)}>
          <TabsList>
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="mine">Mine</TabsTrigger>
            {session?.team && <TabsTrigger value="team">{session.team.name}</TabsTrigger>}
          </TabsList>
        </Tabs>
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search company…" className="pl-9" />
        </div>
        {(session?.projects?.length ?? 0) > 1 && (
          <Select value={effProject} onValueChange={setLeadProject}>
            <SelectTrigger className="w-[170px]" aria-label="Workspace"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All workspaces</SelectItem>
              {session!.projects.map((p) => (
                <SelectItem key={p.id} value={p.id}>{p.name}{p.isDefault ? ' (default)' : ''}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <Select value={stageFilter} onValueChange={setStageFilter}>
          <SelectTrigger className="w-[170px]" aria-label="Filter by stage"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All stages</SelectItem>
            {STAGES.map((s) => (
              <SelectItem key={s.key} value={s.key}>{stageLabel(s.key)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="ghost" size="icon" onClick={load} title="Refresh"><RefreshCw className="h-4 w-4" /></Button>
        <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => setShowFaq(true)}>
          <HelpCircle className="h-4 w-4 mr-1" /> How leads work
        </Button>
      </div>

      {listCapped && (
        <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          Showing your newest 1,000 leads. Use the stage filter or search to reach the rest — nothing is missing, the list just starts at the newest.
        </div>
      )}

      {/* Content */}
      {loading ? (
        <div className="flex gap-3 overflow-hidden">{[...Array(4)].map((_, i) => <Skeleton key={i} className="kanban-col h-72 rounded-lg" />)}</div>
      ) : view === 'kanban' ? (
        <div className="flex gap-3 overflow-x-auto hp-scroll pb-3">
          {visibleStages.map((s) => {
            const items = filteredLeads.filter((l) => l.stage === s.key)
            const stageTotal = items.reduce((a, l) => a + (l.value || 0), 0)
            return (
              <div key={s.key} className="kanban-col shrink-0">
                <div className="flex items-center justify-between px-1 py-2 gap-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`h-2 w-2 rounded-full shrink-0 ${s.color}`} />
                    {renamingStage === s.key ? (
                      <Input
                        autoFocus
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onBlur={() => saveStageLabel(s.key, renameDraft)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') saveStageLabel(s.key, renameDraft)
                          if (e.key === 'Escape') { setRenamingStage(null); setRenameDraft('') }
                        }}
                        maxLength={24}
                        aria-label={`Rename stage ${s.label}`}
                        className="h-7 w-32 text-sm"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => { setRenamingStage(s.key); setRenameDraft(stageLabels[s.key] || s.label) }}
                        className="text-sm font-medium truncate group/rename flex items-center gap-1"
                        title="Click to rename this stage"
                      >
                        <span className="truncate group-hover/rename:underline decoration-dotted underline-offset-4">{stageLabel(s.key)}</span>
                        <Pencil className="h-3 w-3 text-muted-foreground opacity-0 group-hover/rename:opacity-100 transition shrink-0" />
                      </button>
                    )}
                  </div>
                  <Badge variant="secondary" className="text-xs shrink-0">{items.length}</Badge>
                </div>
                <p className={`px-1 pb-1.5 text-[11px] ${stageTotal > 0 ? 'font-medium text-brand' : 'text-muted-foreground/60'}`} title="Deal value total in this stage">
                  {randsPlain(stageTotal)} in stage
                </p>
                <div className="space-y-2 min-h-[120px] max-h-[62vh] overflow-y-auto hp-scroll pr-1">
                  {items.map((l) => (
                    <LeadCard key={l.id} lead={l} onOpen={openLead} read={Boolean(opens[l.id])} />
                  ))}
                  {items.length === 0 && (
                    <div className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
                      {s.key === 'NEW' ? 'Capture or import leads here' : 'Drop leads here'}
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="divide-y">
              {filteredLeads.map((l) => (
                <button key={l.id} className="w-full text-left p-4 hover:bg-muted/40 flex items-center gap-4" onClick={() => setDetail(l)}>
                  <div className="h-9 w-9 rounded-full bg-brand/15 text-brand flex items-center justify-center text-sm font-bold shrink-0">
                    {l.company.slice(0, 1).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-sm">{l.company}</div>
                    <div className="text-xs text-muted-foreground truncate">{l.city || 'SA'} · {l.industry || 'Business'} · {sourceLabel(l.source)}</div>
                  </div>
                  <Badge variant="outline" className="text-xs hidden sm:inline-flex">{stageLabel(l.stage)}</Badge>
                  {l.qualityFeedback === 'GOOD_FIT' && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 shrink-0" title="You rated this a good fit"><ThumbsUp className="h-3.5 w-3.5" /> fit</span>
                  )}
                  {l.qualityFeedback === 'BAD_FIT' && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-amber-600 shrink-0" title={l.releasedAt ? 'Back in the pool, your scans skip it' : 'Reported not-a-fit'}>
                      <ThumbsDown className="h-3.5 w-3.5" /> {FEEDBACK_REASON_LABELS[l.feedbackReason || ''] || 'reported'}
                    </span>
                  )}
                  {opens[l.id] && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 shrink-0" title={`Email opened ${new Date(opens[l.id].openedAt).toLocaleString('en-ZA')}${opens[l.id].openCount > 1 ? ` · ${opens[l.id].openCount} times` : ''}`}>
                      <MailCheck className="h-4 w-4" /> read
                    </span>
                  )}
                  <span className="text-sm font-medium w-20 text-right">{l.value > 0 ? randsPlain(l.value) : '—'}</span>
                </button>
              ))}
              {filteredLeads.length === 0 && (
                <div className="p-10 text-center text-sm text-muted-foreground">No leads found.</div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <AddLeadDialog open={showAdd} onOpenChange={setShowAdd} onSaved={() => { load(); bumpRefresh() }} />
      <DiscoverDialog open={showDiscover} onOpenChange={setShowDiscover} onSaved={() => { load(); bumpRefresh() }} />
      <ImportDialog open={showImport} onOpenChange={setShowImport} onSaved={() => { load(); bumpRefresh() }} />

      {/* The lead engine, explained once, where people actually use it. Honest
          answers only: where rows come from, why contact details vary, what
          spends wallet money, what makes results sharper. */}
      <Dialog open={showFaq} onOpenChange={setShowFaq}>
        <DialogContent className="sm:max-w-xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-display text-xl">How leads work</DialogTitle>
            <DialogDescription className="text-sm">
              Short, honest answers about the lead engine.
            </DialogDescription>
          </DialogHeader>
          <Accordion type="single" collapsible className="w-full">
            <AccordionItem value="q1">
              <AccordionTrigger className="text-sm font-semibold">How does the lead engine find leads?</AccordionTrigger>
              <AccordionContent className="text-sm text-muted-foreground">
                Every search starts from one profile line — <b>who you sell to, what you sell, and where</b>. That line comes from what you typed at signup (your one-line business description and your ideal-customer answer) and your saved profile. The engine then matches real businesses from open business directories and verified data providers against that line, and ranks each one by how likely it is to buy what you sell. The sharper your ideal-customer line, the sharper every result.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="q2">
              <AccordionTrigger className="text-sm font-semibold">Where do my leads actually come from?</AccordionTrigger>
              <AccordionContent className="text-sm text-muted-foreground">
                Three real sources, never invented ones. 1) The OpenStreetMap business directory — real places, listed contact details. 2) Verified data providers — companies checked and enriched, used when configured. 3) The house pool — rows already found and verified in earlier scans that match what you asked for; serving them is instant and free. If a source is down or a search comes back empty, the app tells you exactly that instead of making faces up.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="q3">
              <AccordionTrigger className="text-sm font-semibold">Why did my first search feel off-target?</AccordionTrigger>
              <AccordionContent className="text-sm text-muted-foreground">
                Almost always the profile line, not the engine. A vague description like &ldquo;we help businesses grow&rdquo; makes every business look like a buyer. Say the concrete who: &ldquo;vet practices and accountants in Pretoria that want a steady flow of new clients&rdquo;. Set it once — at signup question 4, or any time in Profile under your ideal customer — and every scan after that runs on it. Saving or dismissing rows also teaches the engine your taste.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="q4">
              <AccordionTrigger className="text-sm font-semibold">Why do some leads have no email or phone?</AccordionTrigger>
              <AccordionContent className="text-sm text-muted-foreground">
                The engine only shows contact details it actually found in a public source — never a guessed address. Directory rows often carry a website or phone but not a named email; verified rows carry checked addresses. Use the reveal on a card to unlock the verified contact where one exists.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="q5">
              <AccordionTrigger className="text-sm font-semibold">What costs wallet money here?</AccordionTrigger>
              <AccordionContent className="text-sm text-muted-foreground">
                Reveals — unlocking a verified email or phone on a lead — spend wallet credit; scans themselves run on the plan. Failed sends never charge, and the app says so on the card when a reveal has a cost before you tap it.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="q6">
              <AccordionTrigger className="text-sm font-semibold">Why can&rsquo;t I see all my leads in the list?</AccordionTrigger>
              <AccordionContent className="text-sm text-muted-foreground">
                The board loads your newest 1,000 rows so it stays fast. Nothing is hidden or lost: pick a stage in the filter (e.g. New) or search a company name and the server fetches exactly those, including older rows. The counts you see on stage columns reflect the loaded window.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="q7">
              <AccordionTrigger className="text-sm font-semibold">What is the difference between a scan result and a pipeline lead?</AccordionTrigger>
              <AccordionContent className="text-sm text-muted-foreground">
                A scan (Find leads with AI) proposes faces; you review and save the ones you want — saved rows land in your pipeline as New. Rows from a campaign run by the team land on your review bench first: they only join your pipeline when you add them. You always get the final say on what enters your book.
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </DialogContent>
      </Dialog>

      <LeadDetailDialog lead={detail} onOpenChange={(o) => !o && setDetail(null)} onReveal={() => reveal(detail!)} onMoved={(s) => detail && moveStage(detail, s)} onVerdict={rateLead} onChanged={() => { load(); bumpRefresh() }} projects={session?.projects ?? []} stageLabels={stageLabels} />
    </div>
  )
}

const LeadCard = memo(function LeadCard({ lead, onOpen, read }: { lead: Lead; onOpen: (l: Lead) => void; read?: boolean }) {
  return (
    <button
      onClick={() => onOpen(lead)}
      className="w-full text-left rounded-lg border bg-card p-3 shadow-sm hover:shadow-md hover:border-brand/60 transition"
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-sm font-medium leading-snug">{lead.company}</span>
        {lead.value > 0 && <span className="text-xs font-semibold text-brand shrink-0">{randsPlain(lead.value)}</span>}
      </div>
      <div className="mt-1 text-xs text-muted-foreground">
        {lead.city || 'South Africa'}
      </div>
      <div className="mt-2 flex items-center gap-1 flex-wrap">
        <Badge variant="outline" className="text-[10px]">{sourceLabel(lead.source)}</Badge>
        {lead.industry && <Badge variant="secondary" className="text-[10px]">{lead.industry}</Badge>}
        {lead.qualityFeedback === 'GOOD_FIT' && (
          <span className="inline-flex items-center gap-0.5 text-[10px] text-emerald-600 font-medium"><ThumbsUp className="h-3 w-3" /> good fit</span>
        )}
        {lead.qualityFeedback === 'BAD_FIT' && (
          <span
            className="inline-flex items-center gap-0.5 text-[10px] text-amber-600 font-medium"
            title={lead.releasedAt ? 'Reported not-a-fit: back in the pool, your scans skip it' : 'Reported not-a-fit'}
          >
            <ThumbsDown className="h-3 w-3" /> {FEEDBACK_REASON_LABELS[lead.feedbackReason || ''] || 'reported'}
          </span>
        )}
        {read && (
          <span className="ml-auto inline-flex items-center gap-1 text-[10px] text-emerald-600 font-medium"><MailCheck className="h-3 w-3" /> read</span>
        )}
        {!lead.unlocked ? (
          <span className={read ? 'inline-flex items-center gap-1 text-[10px] text-muted-foreground' : 'ml-auto inline-flex items-center gap-1 text-[10px] text-muted-foreground'}><Lock className="h-3 w-3" /> locked</span>
        ) : !read ? (
          <span className="ml-auto inline-flex items-center gap-1 text-[10px] text-emerald-600"><Eye className="h-3 w-3" /> revealed</span>
        ) : null}
      </div>
    </button>
  )
})

function AddLeadDialog({ open, onOpenChange, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; onSaved: () => void }) {
  const { activeProjectId } = useHp()
  const { toast } = useToast()
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({ company: '', contactName: '', email: '', phone: '', industry: '', city: '', value: '' })

  async function save() {
    if (!form.company.trim()) return
    setBusy(true)
    try {
      const leadPayload = { ...form, projectId: activeProjectId || undefined, value: parseFloat(form.value) || 0, source: 'MANUAL', unlocked: Boolean(form.email || form.phone) }
      try {
        await api('/api/leads', { method: 'POST', body: JSON.stringify(leadPayload) })
        toast({ title: 'Lead captured' })
      } catch (err) {
        if (!isOfflineFailure(err)) throw err
        // Offline capture: queues on this device, replays with an idempotency
        // key on reconnect.
        queueOfflineWrite('/api/leads', leadPayload)
        toast({ title: 'Lead captured on this device', description: "You're offline — it lands in your pipeline the moment you reconnect." })
      }
      setForm({ company: '', contactName: '', email: '', phone: '', industry: '', city: '', value: '' })
      onOpenChange(false)
      if (navigator.onLine) onSaved()
    } catch (e) {
      toast({ title: 'Failed', description: e instanceof Error ? e.message : '', variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Quick capture</DialogTitle>
          <DialogDescription>Add a lead manually. Contact details you enter are free, no reveal cost.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5"><Label>Company *</Label><Input value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} placeholder="Nkosi Brands" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Contact</Label><Input value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} placeholder="Sipho Nkosi" /></div>
            <div className="space-y-1.5"><Label>Industry</Label><Input value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })} /></div>
          </div>
          <CityField value={form.city} onChange={(v) => setForm({ ...form, city: v })} hint="" />
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Email</Label><Input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
            <div className="space-y-1.5"><Label>Phone</Label><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
          </div>
          <div className="space-y-1.5"><Label>Deal value (R)</Label><Input type="number" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} /></div>
          <Button onClick={save} disabled={busy || !form.company.trim()} className="w-full">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save lead'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

interface DiscoverResult {
  company: string
  contactName?: string
  role?: string
  profileUrl?: string
  email?: string
  phone?: string
  website?: string
  industry?: string
  city?: string
  why?: string
  score?: number
  verified?: string
  seenAgo?: string
  verifyScore?: number
  sourceRef?: string
  local?: boolean
  fitScore?: number
  categoryKey?: string | null
}

type DiscoverMode = 'AI_SEARCH' | 'OSM' | 'LIVE' | 'POOL' | 'SCARCE' | 'NONE'

// A B2C social lead as the side-lane shows it: already in the pipeline, source SOCIAL.
interface SocialLeadRow {
  id: string
  company: string
  contactName: string | null
  email: string | null
  phone: string | null
  city: string | null
  stage: string
  createdAt: string
}

// The learning loop's one tap reasons, shown right on the card the seller
// dismissed. WRONG_INDUSTRY teaches the engine loudest, so it leads.
const DISMISS_REASONS: { key: string; label: string }[] = [
  { key: 'WRONG_INDUSTRY', label: 'Wrong industry' },
  { key: 'TOO_FAR', label: 'Too far away' },
  { key: 'TOO_BIG', label: 'Too big for me' },
  { key: 'TOO_SMALL', label: 'Too small for me' },
  { key: 'ALREADY_CLIENT', label: 'Already a client' },
  { key: 'NOT_NOW', label: 'Just not now' },
]

// Per workspace memory: the Lead Finder remembers the last hunt per project.
// Switch the target project and its own search comes back.
interface DiscMem { definition?: string; city?: string; siteUrl?: string; limit?: string }
const DISC_MEM_KEY = 'hp_discover_mem'
function loadDiscMem(pid: string): DiscMem {
  try { return (JSON.parse(localStorage.getItem(DISC_MEM_KEY) || '{}') as Record<string, DiscMem>)[pid] || {} } catch { return {} }
}
function saveDiscMem(pid: string, mem: DiscMem) {
  if (!pid) return
  try {
    const all = JSON.parse(localStorage.getItem(DISC_MEM_KEY) || '{}') as Record<string, DiscMem>
    all[pid] = { ...all[pid], ...mem }
    localStorage.setItem(DISC_MEM_KEY, JSON.stringify(all))
  } catch { /* private mode */ }
}

const DISCOVER_STEPS = [
  'Scanning the live web for real businesses…',
  'Checking public directories near you…',
  'Pulling websites, phone numbers and emails…',
  'Verifying every business is real…',
  'Ranking the best fits for you…',
]

function DiscoverDialog({ open, onOpenChange, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; onSaved: () => void }) {
  const { session, activeProjectId, setView } = useHp()
  const { toast } = useToast()
  const { paid } = usePlan()
  const [definition, setDefinition] = useState('')
  const [city, setCity] = useState(session?.user.city || '')
  const [siteUrl, setSiteUrl] = useState('')
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null)
  // Target project: found leads land in THIS workspace's pipeline. Starts on the
  // active workspace (top nav switcher), user can re-aim without leaving the dialog.
  const projects = session?.projects ?? []
  const [targetProject, setTargetProject] = useState('')
  // Free plan finds 5 real leads per search; Operator widens the net. The server
  // enforces it (402 → upgrade dialog), this default just starts everyone honest.
  const [limit, setLimit] = useState('5')
  const [busy, setBusy] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [step, setStep] = useState(0)
  const [results, setResults] = useState<DiscoverResult[]>([])
  const [mode, setMode] = useState<DiscoverMode>('NONE')
  const [resSource, setResSource] = useState('WEB')
  const [note, setNote] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)
  // Seamless by default: finds land in the pipeline the moment the search answers.
  // Persisted so the user chooses once and the app remembers.
  const [autoAdd, setAutoAdd] = useState(true)
  const [addedKeys, setAddedKeys] = useState<Set<string>>(new Set())
  // B2C side-lane (boss, 2026-11-25): "include social media leads" — when the
  // toggle is on, every search also lines up the SOCIAL leads already captured
  // in your pipeline (guests who booked through social links, fed across from
  // the executive desk), so one search covers the businesses AND the consumers.
  const [socialOn, setSocialOn] = useState(false)
  const [socialLeads, setSocialLeads] = useState<SocialLeadRow[]>([])
  // The dismiss flow: which card is showing its reason chips right now.
  const [dismissFor, setDismissFor] = useState<string | null>(null)
  // Profile nudge: one gentle tip when BOTH the hunt description and the
  // workspace's saved business profile are empty, the scan would run blind
  // (or refuse at the server). Dismiss is per open, not per lifetime: the
  // point is to teach once, not to nag forever.
  const [nudgeClosed, setNudgeClosed] = useState(false)

  useEffect(() => {
    try { setAutoAdd(localStorage.getItem('hp_discover_autoadd') !== '0') } catch { /* default on */ }
    try { setSocialOn(localStorage.getItem('hp_discover_social') === '1') } catch { /* default off */ }
  }, [])

  // Every open: aim at the active workspace and restore that project's remembered search.
  useEffect(() => {
    if (!open) return
    const pid = activeProjectId || projects.find((p) => p.isDefault)?.id || projects[0]?.id || ''
    setTargetProject(pid)
    const mem = pid ? loadDiscMem(pid) : {}
    setDefinition(mem.definition || '')
    setCity(mem.city || session?.user.city || '')
    // A saved business profile website grounds every scan, so it walks in
    // front: typed-this-session wins, the workspace profile fills the rest.
    setSiteUrl(mem.siteUrl || projects.find((p) => p.id === pid)?.website || '')
    setLimit(mem.limit || '5')
    setCoords(null)
    setResults([])
    setNote('')
    setMode('NONE')
    setAddedKeys(new Set())
    setSocialLeads([])
    setNudgeClosed(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // Re-aim mid dialog: stash the current hunt under its project, restore the other's.
  function pickProject(id: string) {
    if (!id || id === targetProject) return
    saveDiscMem(targetProject, { definition, city, siteUrl, limit })
    setTargetProject(id)
    const mem = loadDiscMem(id)
    setDefinition(mem.definition || '')
    setCity(mem.city || '')
    setSiteUrl(mem.siteUrl || projects.find((p) => p.id === id)?.website || '')
    setLimit(mem.limit || '5')
    setCoords(null)
    setResults([])
    setNote('')
    setMode('NONE')
    setAddedKeys(new Set())
    setSocialLeads([])
  }

  // Engagement loop while the search runs: rotating status + a live seconds counter
  // (the honest search can take up to ~40s, silence would feel like a hang).
  useEffect(() => {
    if (!busy) { setElapsed(0); setStep(0); return }
    const t = setInterval(() => setElapsed((s) => s + 1), 1000)
    const s = setInterval(() => setStep((i) => (i + 1) % DISCOVER_STEPS.length), 4000)
    return () => { clearInterval(t); clearInterval(s) }
  }, [busy])

  // A saved lead is a right swipe: fire and forget, the engine learns either way.
  function sendSignal(r: DiscoverResult, signal: 'SAVE' | 'DISMISS', reason?: string) {
    api('/api/leads/signal', {
      method: 'POST',
      body: JSON.stringify({
        signal,
        ...(reason ? { reason } : {}),
        company: r.company,
        industry: r.industry || undefined,
        city: r.city || undefined,
        source: resSource,
      }),
    }).catch(() => { /* the loop is sugar: a failed signal never blocks a save */ })
  }

  async function saveLeads(list: DiscoverResult[]) {
    // Parallel saves: five leads land in one round trip, not five.
    const res = await Promise.allSettled(
      list.map((r) =>
        api('/api/leads', {
          method: 'POST',
          body: JSON.stringify({
            ...r,
            projectId: targetProject || undefined,
            country: 'South Africa',
            source: resSource,
            // Contact details the search itself surfaced are real public info, free, like manual capture.
            unlocked: Boolean(r.email || r.phone),
          }),
        })
      )
    )
    const okCount = res.filter((x) => x.status === 'fulfilled').length
    if (okCount > 0) for (const r of list) sendSignal(r, 'SAVE')
    return okCount
  }

  function dismissLead(r: DiscoverResult, reason?: string) {
    sendSignal(r, 'DISMISS', reason)
    setResults((prev) => prev.filter((x) => x.company !== r.company))
    setSelected((prev) => {
      const next = new Set(prev)
      next.delete(r.company)
      return next
    })
    setDismissFor(null)
    toast({ title: 'Noted. The engine learns every scan.', description: `${r.company} will not come back, and ${reason === 'WRONG_INDUSTRY' ? 'this industry now ranks lower for you' : 'your taste profile just got sharper'}.` })
  }

  async function search() {
    // Empty description is allowed, the server then scouts from the saved profile
    // (website, offerings, city) and returns REAL businesses as a free teaser.
    setBusy(true)
    setResults([])
    setAddedKeys(new Set())
    try {
      const res = await api<{ leads: DiscoverResult[]; mode: DiscoverMode; source?: string; note?: string; notice?: string }>('/api/leads/discover', {
        method: 'POST',
        body: JSON.stringify({
          definition,
          city,
          projectId: targetProject || undefined,
          website: siteUrl.trim() || undefined,
          limit: parseInt(limit),
          ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
        }),
      })
      // The search itself is remembered per project, come back later and it is still here.
      saveDiscMem(targetProject, { definition, city, siteUrl, limit })
      setResults(res.leads)
      setMode(res.mode)
      setResSource(res.source || (res.mode === 'LIVE' ? 'TEAM' : 'WEB'))
      setNote(res.notice ? `${res.notice} ${res.note || ''}`.trim() : res.note || '')
      setSelected(new Set(res.leads.map((l) => l.company)))
      // The B2C side-lane rides along when the toggle is on: the SOCIAL leads
      // already captured in this pipeline, newest first. Non-fatal — a failed
      // side fetch never breaks the search itself.
      if (socialOn) {
        try {
          const own = await api<{ leads: (SocialLeadRow & { source?: string })[] }>('/api/leads?scope=mine')
          setSocialLeads(own.leads.filter((l) => l.source === 'SOCIAL').slice(0, 12))
        } catch { setSocialLeads([]) }
      } else {
        setSocialLeads([])
      }
      if (autoAdd && res.leads.length > 0) {
        const added = await saveLeads(res.leads)
        setAddedKeys(new Set(res.leads.map((l) => l.company)))
        toast({ title: `${added} lead${added === 1 ? '' : 's'} added to your pipeline`, description: 'They are waiting in Leads & Pipeline, start with the best fit.' })
        onSaved()
      }
    } catch (e) {
      toast({ title: 'Search failed', description: e instanceof Error ? e.message : '', variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  async function saveSelected() {
    setSaving(true)
    try {
      const picked = results.filter((r) => selected.has(r.company) && !addedKeys.has(r.company))
      const added = await saveLeads(picked)
      setAddedKeys((prev) => new Set([...prev, ...picked.map((r) => r.company)]))
      toast({ title: `${added} lead${added === 1 ? '' : 's'} added to your pipeline` })
      onOpenChange(false)
      setResults([])
      setDefinition('')
      onSaved()
    } catch (e) {
      toast({ title: 'Save failed', description: e instanceof Error ? e.message : '', variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  // The nudge fires exactly when a scan would run blind: no hunt description
  // typed, and the target workspace carries no website, offerings or value
  // proposition it could fall back on. The moment either fills, it steps aside.
  const activeProject = projects.find((p) => p.id === targetProject)
  const showNudge = Boolean(open && !nudgeClosed && activeProject && !activeProject.profileReady && definition.trim() === '')

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-brand" /> AI Lead Finder</DialogTitle>
          <DialogDescription>
            Describe who you want to sell to, Gemini searches the live web and returns REAL, publicly findable businesses. Leave it empty to scout straight from your saved website &amp; profile.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {showNudge && activeProject && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 space-y-2">
              <p className="text-xs text-amber-700 dark:text-amber-400 flex items-start gap-1.5">
                <Lightbulb className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                <span>
                  <span className="font-medium">Sharper leads start with your details.</span>{' '}
                  The AI hunts best when it knows what you sell. Save your website &amp; offerings on “{activeProject.name}” and every scan grounds itself in your real business, not a guess.
                </span>
              </p>
              <div className="flex items-center gap-2 pl-5">
                <Button size="sm" className="h-7 text-xs" onClick={() => { setView('profile'); onOpenChange(false) }}>
                  Fill in my details
                </Button>
                <button
                  type="button"
                  className="text-[11px] text-muted-foreground hover:underline"
                  onClick={() => setNudgeClosed(true)}
                >
                  Maybe later
                </button>
              </div>
            </div>
          )}
          <div className="space-y-1.5">
            <Label>Save leads to</Label>
            <Select value={targetProject} onValueChange={pickProject}>
              <SelectTrigger aria-label="Target project"><SelectValue placeholder="Choose a project" /></SelectTrigger>
              <SelectContent>
                {projects.map((p) => (
                  <SelectItem key={p.id} value={p.id}>{p.name}{p.isDefault ? ' (default)' : ''}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[11px] text-muted-foreground">
              Each project keeps its own pipeline and remembers its own last search. Switch and pick up where that project left off.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label>Who is your ideal client?</Label>
            <Textarea
              value={definition}
              onChange={(e) => setDefinition(e.target.value)}
              placeholder="e.g. coffee shops and restaurants that need social media management"
              rows={2}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Your website, let the AI think like your business</Label>
            <Input
              value={siteUrl}
              onChange={(e) => setSiteUrl(e.target.value)}
              placeholder="yourbusiness.co.za (optional)"
              inputMode="url"
              autoComplete="off"
            />
            <p className="text-[11px] text-muted-foreground">
              We read your site and hunt for businesses that need exactly what you sell, matched to your real offering, not a guess.
            </p>
          </div>
          <CityField
            label="Location focus"
            value={city}
            onChange={setCity}
            onCoords={setCoords}
            hint="Type any city, township or suburb, or tap Tag location to search a 5 km radius around you. Leave empty to search all of SA."
          />
          {coords && (
            <p className="text-xs text-emerald-600 bg-emerald-500/10 rounded-lg p-2 flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5" /> Searching within 5 km of your GPS location{city ? ` (${city})` : ''}.
            </p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>How many</Label>
              <Select
                value={limit}
                onValueChange={(v) => {
                  if (!paid && parseInt(v) > 5) {
                    requestUpgrade('discover')
                    return
                  }
                  setLimit(v)
                }}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {['5', '10', '15', '20', '30'].map((n) => {
                    const locked = !paid && parseInt(n) > 5
                    return (
                      <SelectItem key={n} value={n}>
                        {n} leads{locked ? ' · Operator' : ''}
                      </SelectItem>
                    )
                  })}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">
                {paid
                  ? 'Operator: up to 30 real leads per search.'
                  : 'Free finds 5 real leads per search. Operator widens the net to 30.'}
              </p>
            </div>
          </div>
          <Button onClick={search} disabled={busy} className="w-full">
            {busy ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Sparkles className="h-4 w-4 mr-1" />}
            {busy ? `Searching… ${elapsed}s` : definition.trim() ? 'Find leads' : 'Scout real leads from my profile'}
          </Button>

          {/* Engagement while the (honest, up-to-~40s) search runs, never a silent hang */}
          {busy && (
            <div className="rounded-lg border border-brand/30 bg-brand/5 p-4 space-y-2" aria-live="polite">
              <div className="flex items-center gap-2 text-sm font-medium">
                <Loader2 className="h-4 w-4 animate-spin text-brand" />
                {DISCOVER_STEPS[step]}
              </div>
              <div className="h-1.5 rounded-full bg-brand/15 overflow-hidden">
                <div className="h-full bg-brand rounded-full animate-pulse" style={{ width: `${Math.min(92, 12 + elapsed * 2.5)}%` }} />
              </div>
              <p className="text-[11px] text-muted-foreground">
                {elapsed}s so far, the AI is reading live search results, not a cached list. Real businesses take a moment.
              </p>
            </div>
          )}
          {!busy && !definition.trim() && (
            <p className="text-[11px] text-muted-foreground text-center">
              Uses your saved website &amp; profile to find a few REAL businesses in your area, free.
            </p>
          )}

          {!busy && (
            <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={autoAdd}
                onChange={(e) => {
                  setAutoAdd(e.target.checked)
                  try { localStorage.setItem('hp_discover_autoadd', e.target.checked ? '1' : '0') } catch { /* private mode */ }
                }}
                className="h-4 w-4 accent-brand"
              />
              Add found leads to my pipeline automatically
            </label>
          )}
          {!busy && (
            <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={socialOn}
                onChange={(e) => {
                  setSocialOn(e.target.checked)
                  try { localStorage.setItem('hp_discover_social', e.target.checked ? '1' : '0') } catch { /* private mode */ }
                }}
                className="h-4 w-4 accent-brand"
              />
              Include social media leads <span className="text-[10px] text-muted-foreground/80">(B2C — the guests captured from your social bookings)</span>
            </label>
          )}

          {note && (
            <p className="text-xs text-muted-foreground bg-muted rounded-lg p-2">{note}</p>
          )}

          {results.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span>
                  {results.length} match{results.length === 1 ? '' : 'es'} found
                  {autoAdd && <span className="text-emerald-600 font-medium"> · already in your pipeline</span>}
                </span>
                <Badge className={mode === 'AI_SEARCH' ? 'bg-emerald-500/15 text-emerald-400' : mode === 'OSM' ? 'bg-sky-500/15 text-sky-400' : mode === 'POOL' ? 'bg-brand/20 text-brand' : mode === 'SCARCE' ? 'bg-amber-500/15 text-amber-500' : 'bg-brand/20 text-brand'}>
                  {mode === 'AI_SEARCH' ? 'Live web results' : mode === 'OSM' ? 'OpenStreetMap listings' : mode === 'POOL' ? 'Verified pool' : mode === 'SCARCE' ? 'Honest scan' : 'Verified data'}
                </Badge>
              </div>
              {/* Results grow with the dialog's own scroll, one scroll
                  context, no thumb fight on phones. */}
              <div className="space-y-1.5">
                {results.map((r) => {
                  const alreadyIn = addedKeys.has(r.company)
                  const dismissing = dismissFor === r.company
                  return (
                    <div key={r.company} className={`rounded-lg border p-2.5 ${alreadyIn ? 'border-emerald-500/40 bg-emerald-500/5' : ''}`}>
                      <div className="flex items-start gap-3">
                        <label className="flex items-start gap-3 min-w-0 flex-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={alreadyIn || selected.has(r.company)}
                            disabled={alreadyIn}
                            onChange={(e) => {
                              const next = new Set(selected)
                              if (e.target.checked) next.add(r.company)
                              else next.delete(r.company)
                              setSelected(next)
                            }}
                            className="h-4 w-4 accent-brand mt-0.5"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-medium truncate">{r.company}</div>
                            <div className="text-xs text-muted-foreground flex items-center gap-1.5">
                              <span className="truncate">{r.industry || 'Business'} · {r.city || 'SA'}</span>
                              {r.local && (
                                <span className="shrink-0 rounded-full bg-emerald-500/15 text-emerald-600 px-1.5 py-0.5 text-[10px] font-medium">in your area</span>
                              )}
                            </div>
                            {(r.contactName || r.profileUrl) && (
                              <div className="text-[11px] text-brand mt-0.5 flex items-center gap-1 min-w-0">
                                <User className="h-3 w-3 shrink-0" />
                                <span className="truncate">{r.contactName ? `Ask for ${r.contactName}${r.role ? ` (${r.role})` : ''}` : 'Decision maker on file'}</span>
                                {r.profileUrl && <a className="underline shrink-0" href={r.profileUrl} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>public profile</a>}
                              </div>
                            )}
                            {r.why && <div className="text-[11px] text-muted-foreground mt-1 leading-snug">{r.why}</div>}
                            {r.website && <div className="text-[11px] text-brand mt-0.5 truncate">{r.website}</div>}
                            <div className="flex gap-2 mt-1 text-[11px]">
                              {r.phone && <span className="text-muted-foreground">☎ {r.phone}</span>}
                              {r.email && <span className="text-muted-foreground truncate">✉ {r.email}</span>}
                            </div>
                            {(r.verified || r.seenAgo) && (
                              <div className="mt-1 text-[10px] text-emerald-600">
                                {r.verified ? `✓ ${r.verified}` : ''}{r.verified && r.seenAgo ? ' · ' : ''}{r.seenAgo || ''}
                              </div>
                            )}
                          </div>
                        </label>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          {alreadyIn ? (
                            <Badge className="bg-emerald-500/15 text-emerald-600 text-[10px]">✓ in pipeline</Badge>
                          ) : r.fitScore != null ? (
                            <Badge variant="outline" className="text-[10px]">match {r.fitScore}%</Badge>
                          ) : r.score != null ? (
                            <Badge variant="outline" className="text-[10px]">fit {r.score}/5</Badge>
                          ) : null}
                          {!alreadyIn && (
                            <button
                              type="button"
                              aria-label={`Not for me: ${r.company}`}
                              onClick={() => setDismissFor(dismissing ? null : r.company)}
                              className="text-[10px] text-muted-foreground hover:text-destructive transition-colors px-1.5 py-0.5 rounded-md hover:bg-destructive/10"
                            >
                              Not for me
                            </button>
                          )}
                        </div>
                      </div>
                      {dismissing && (
                        <div className="mt-2 pt-2 border-t border-border/60">
                          <p className="text-[11px] text-muted-foreground mb-1.5">Why is {r.company} not for you? The engine learns from every answer.</p>
                          <div className="flex flex-wrap gap-1.5">
                            {DISMISS_REASONS.map((d) => (
                              <button
                                key={d.key}
                                type="button"
                                onClick={() => dismissLead(r, d.key)}
                                className="text-[11px] px-2 py-1 rounded-full border border-border hover:border-destructive hover:text-destructive transition-colors"
                              >
                                {d.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
              {addedKeys.size < results.length && (
                <Button onClick={saveSelected} disabled={saving || selected.size === 0} className="w-full">
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : `Add ${selected.size} leads to pipeline`}
                </Button>
              )}
            </div>
          )}

          {/* The B2C side-lane: your captured social leads, riding next to the
              AI's business results when the toggle is on. They are already in
              the pipeline — this surfaces them at search time, one screen for
              both kinds of selling. */}
          {!busy && socialOn && socialLeads.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span>{socialLeads.length} social media lead{socialLeads.length === 1 ? '' : 's'} · B2C</span>
                <Badge className="bg-fuchsia-500/15 text-fuchsia-400">From your social bookings</Badge>
              </div>
              <div className="space-y-1.5">
                {socialLeads.map((s) => (
                  <div key={s.id} className="rounded-lg border border-fuchsia-500/30 bg-fuchsia-500/5 p-2.5">
                    <div className="text-sm font-medium truncate">{s.contactName || s.company}</div>
                    <div className="text-xs text-muted-foreground flex items-center gap-1.5">
                      <span className="truncate">
                        {s.email || 'no email'}{s.phone ? ` · ${s.phone}` : ''}{s.city ? ` · ${s.city}` : ''}
                      </span>
                      <span className="shrink-0 rounded-full bg-fuchsia-500/15 text-fuchsia-500 px-1.5 py-0.5 text-[10px] font-medium">
                        {s.stage}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground">
                Already in your pipeline (Leads &amp; Pipeline → source Social). Feed more across from the executive desk's Meetings card.
              </p>
            </div>
          )}
          {!busy && socialOn && results.length > 0 && socialLeads.length === 0 && (
            <p className="text-[11px] text-muted-foreground">
              No social media leads captured yet — guests who book through your social links can be fed into the pipeline from the executive desk's Meetings card.
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function ImportDialog({ open, onOpenChange, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; onSaved: () => void }) {
  const { activeProjectId } = useHp()
  const { toast } = useToast()
  const [csv, setCsv] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ imported: number; skipped: number; total: number } | null>(null)

  function handleFile(file: File) {
    const reader = new FileReader()
    reader.onload = () => setCsv(String(reader.result || ''))
    reader.readAsText(file)
  }

  async function doImport() {
    setBusy(true)
    setResult(null)
    try {
      const res = await api<{ imported: number; skipped: number; total: number }>('/api/leads/import', {
        method: 'POST',
        body: JSON.stringify({ csv, projectId: activeProjectId || undefined }),
      })
      setResult(res)
      if (res.imported > 0) {
        toast({ title: `Imported ${res.imported} leads` })
        onSaved()
      } else {
        toast({ title: 'Nothing imported', description: 'Check that your file has a company/name column.', variant: 'destructive' })
      }
    } catch (e) {
      toast({ title: 'Import failed', description: e instanceof Error ? e.message : '', variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Upload className="h-4 w-4" /> Import your database</DialogTitle>
          <DialogDescription>
            Upload or paste CSV. Recognised columns: company/name, contact, email, phone, city, industry, value. Rows with contacts are free (no reveal cost).
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <label className="block rounded-lg border-2 border-dashed p-6 text-center cursor-pointer hover:border-brand transition">
            <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && handleFile(e.target.files[0])} />
            <Upload className="h-6 w-6 mx-auto text-muted-foreground" />
            <p className="text-sm mt-2 font-medium">Choose a CSV file</p>
            <p className="text-xs text-muted-foreground">or paste below</p>
          </label>
          <Textarea
            value={csv}
            onChange={(e) => setCsv(e.target.value)}
            rows={5}
            placeholder={'Company,Contact,Email,Phone,City\nNkosi Brands,Sipho,sipho@nkosi.co.za,074 000 0000,Johannesburg'}
            className="font-mono text-xs"
          />
          <Button onClick={doImport} disabled={busy || !csv.trim()} className="w-full">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Import leads'}
          </Button>
          {result && (
            <p className="text-sm text-center">
              <span className="text-emerald-600 font-medium">{result.imported} imported</span>
              {result.skipped > 0 && <span className="text-muted-foreground"> · {result.skipped} skipped (no company column)</span>}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

// ---------------- the lead quality loop, card face ----------------
// Two taps max: a good fit files itself on the spot, a not-a-fit opens one
// tap reasons (+ an optional word in the seller's own voice) and hands the
// lead back to the shared pool on submit when the platform sourced it. The
// seller's own captures stay in their pipeline: their data stays theirs.
const BAD_REASONS = ['WRONG_INDUSTRY', 'TOO_FAR', 'TOO_BIG', 'TOO_SMALL', 'ALREADY_CLIENT', 'BAD_CONTACT', 'NOT_NOW']
const PLATFORM_SOURCES = ['POOL', 'TEAM', 'EXPLEE', 'WEB', 'OSM', 'ZAI', 'GEMINI']

function FeedbackBlock({ lead, onVerdict }: {
  lead: Lead
  onVerdict: (lead: Lead, payload: { feedback: string; reason?: string | null; note?: string | null }) => Promise<unknown>
}) {
  const [phase, setPhase] = useState<'idle' | 'reasons'>('idle')
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  // The dialog swaps leads in place: the flow must reset with the cursor.
  useEffect(() => { setPhase('idle'); setReason(''); setNote('') }, [lead.id])

  async function send(payload: { feedback: string; reason?: string | null; note?: string | null }) {
    if (payload.feedback === 'BAD_FIT' && !reason) return
    setBusy(true)
    try {
      await onVerdict(lead, payload)
      setPhase('idle')
      setReason('')
      setNote('')
    } finally {
      setBusy(false)
    }
  }

  const platformLead = PLATFORM_SOURCES.includes(String(lead.source || '').toUpperCase())
  const rated = lead.qualityFeedback === 'GOOD_FIT' || lead.qualityFeedback === 'BAD_FIT'

  if (rated) {
    const good = lead.qualityFeedback === 'GOOD_FIT'
    return (
      <div className="rounded-lg border bg-card p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Label className="text-xs text-muted-foreground">Your verdict</Label>
          <button
            className="text-[11px] text-muted-foreground hover:text-foreground inline-flex items-center gap-1 transition"
            onClick={() => send({ feedback: 'CLEAR' })}
            disabled={busy}
          >
            <RotateCcw className="h-3 w-3" /> Undo
          </button>
        </div>
        <div className={`flex items-center gap-2 text-sm font-medium ${good ? 'text-emerald-600' : 'text-amber-600'}`}>
          {good ? <ThumbsUp className="h-4 w-4" /> : <ThumbsDown className="h-4 w-4" />}
          {good ? 'Good fit' : (lead.feedbackReason && FEEDBACK_REASON_LABELS[lead.feedbackReason]) || 'Not a fit'}
        </div>
        {lead.feedbackNote && <p className="text-xs text-muted-foreground italic">“{lead.feedbackNote}”</p>}
        {!good && lead.releasedAt && (
          <p className="text-[11px] text-muted-foreground">
            Back in the pool since {new Date(lead.releasedAt).toLocaleDateString('en-ZA')} — it will meet sellers it suits better, and your scans skip it from here.
          </p>
        )}
        {!good && !lead.releasedAt && (
          <p className="text-[11px] text-muted-foreground">
            Logged. This one stays in your pipeline (your own capture, your data) — the finder still learned from it.
          </p>
        )}
      </div>
    )
  }

  return (
    <div className="rounded-lg border bg-card p-3 space-y-2">
      <Label className="text-xs text-muted-foreground">Rate this lead — it trains your finder</Label>
      {phase === 'idle' ? (
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => send({ feedback: 'GOOD_FIT', reason: 'GOOD' })}
            className="flex-1 border-emerald-500/40 text-emerald-600 hover:bg-emerald-500/10"
          >
            <ThumbsUp className="h-3.5 w-3.5 mr-1" /> Good fit
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => setPhase('reasons')}
            className="flex-1 border-amber-500/40 text-amber-600 hover:bg-amber-500/10"
          >
            <ThumbsDown className="h-3.5 w-3.5 mr-1" /> Not a fit
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {BAD_REASONS.map((r) => (
              <button
                key={r}
                onClick={() => setReason(r)}
                aria-pressed={reason === r}
                className={`rounded-full border px-2.5 py-1 text-[11px] transition ${reason === r ? 'border-brand bg-brand/10 text-brand font-medium' : 'border-muted-foreground/30 text-muted-foreground hover:border-brand/50'}`}
              >
                {FEEDBACK_REASON_LABELS[r]}
              </button>
            ))}
          </div>
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="One word for us (optional)" maxLength={300} />
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              disabled={busy || !reason}
              onClick={() => send({ feedback: 'BAD_FIT', reason, note })}
              className="flex-1 bg-sidebar hover:bg-sidebar/90 text-white"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : <ThumbsDown className="h-3.5 w-3.5 mr-1" />}
              {platformLead ? 'Report & send back to pool' : 'Report it'}
            </Button>
            <button className="text-[11px] text-muted-foreground hover:text-foreground transition" onClick={() => setPhase('idle')}>
              Cancel
            </button>
          </div>
          {platformLead && (
            <p className="text-[10px] text-muted-foreground">Reported leads go back to the shared pool for a better-fit seller. Yours never resurface.</p>
          )}
        </div>
      )}
    </div>
  )
}

function LeadDetailDialog({ lead, onOpenChange, onReveal, onMoved, onVerdict, onChanged, projects, stageLabels }: {
  lead: Lead | null
  onOpenChange: (o: boolean) => void
  onReveal: () => void | Promise<void>
  onMoved: (stage: string) => void
  onVerdict: (lead: Lead, payload: { feedback: string; reason?: string | null; note?: string | null }) => Promise<unknown>
  onChanged: () => void
  projects: { id: string; name: string; isDefault: boolean }[]
  stageLabels?: Record<string, string>
}) {
  const { toast } = useToast()
  const { session, bumpRefresh } = useHp()
  // One editable contact card: every field saves in a single tap.
  const [form, setForm] = useState({
    company: '', contactName: '', email: '', phone: '', website: '',
    address: '', city: '', industry: '', value: '', notes: '',
  })
  // Live extras fetched per open: read receipts + tasks tied to this contact.
  const [info, setInfo] = useState<{ emails: LeadEmailLog[]; tasks: Task[] } | null>(null)
  const [saving, setSaving] = useState(false)
  const [revealing, setRevealing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [moving, setMoving] = useState(false)
  // Quick task popup, pre-filled from this contact.
  const [taskOpen, setTaskOpen] = useState(false)
  const [task, setTask] = useState({ title: '', dueDate: '', dueTime: '', priority: 'MEDIUM', notes: '', dest: 'personal' })
  const [taskSaving, setTaskSaving] = useState(false)
  // Click an email in the activity list → the exact mail that went out,
  // replayed from the log. Quick reference while on the phone with them.
  const [previewEmail, setPreviewEmail] = useState<LeadEmailLog | null>(null)

  // Task 206: the member's saved average deal value (lead calculator) feeds
  // the reveal wall's payback line — the till speaks in outcome units.
  const [avgDealCents, setAvgDealCents] = useState<number | null>(null)
  const level = levelFor(session?.user?.xp ?? 0)
  const tillNote = tillAnchorLine(session?.user?.pricingTier, level.level)
  const revealsPerJob = avgDealCents ? Math.max(1, Math.floor(avgDealCents / revealPriceFor(session?.user?.pricingTier, level.level))) : null
  useEffect(() => {
    if (!lead) return
    api<{ settings: { key: string; value: string }[] }>('/api/settings')
      .then((res) => {
        const saved = res.settings.find((s) => s.key === 'AVG_DEAL_CENTS')
        if (saved && /^\d+$/.test(saved.value) && Number(saved.value) > 0) setAvgDealCents(Number(saved.value))
      })
      .catch(() => {})
  }, [lead])

  const leadId = lead?.id || ''

  // Fresh on every open: an email opened two minutes ago must show here now.
  useEffect(() => {
    setInfo(null)
    setTaskOpen(false)
    // Safety net: the reveal flag must never survive a lead swap. The reveal
    // handler below also clears it in a finally, but if any path ever leaves
    // it stuck, opening another lead must still give a live button, not a
    // dead one that forces a screen reset.
    setRevealing(false)
    if (!leadId) return
    setForm({
      company: lead?.company || '',
      contactName: lead?.contactName || '',
      email: lead?.email || '',
      phone: lead?.phone || '',
      website: lead?.website || '',
      address: lead?.address || '',
      city: lead?.city || '',
      industry: lead?.industry || '',
      value: String(lead?.value || ''),
      notes: lead?.notes || '',
    })
    api<{ lead: Lead; emails: LeadEmailLog[]; tasks: Task[] }>(`/api/leads/${leadId}`)
      .then((res) => {
        setInfo({ emails: res.emails, tasks: res.tasks })
        const l = res.lead
        setForm({
          company: l.company || '',
          contactName: l.contactName || '',
          email: l.email || '',
          phone: l.phone || '',
          website: l.website || '',
          address: l.address || '',
          city: l.city || '',
          industry: l.industry || '',
          value: String(l.value || ''),
          notes: l.notes || '',
        })
      })
      .catch(() => setInfo({ emails: [], tasks: [] }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadId])

  async function saveEdits() {
    if (!lead) return
    if (!form.company.trim()) {
      toast({ title: 'Business name is required', variant: 'destructive' })
      return
    }
    setSaving(true)
    try {
      const body: Record<string, unknown> = {
        company: form.company.trim(),
        contactName: form.contactName.trim() || null,
        website: form.website.trim() || null,
        address: form.address.trim() || null,
        city: form.city.trim() || null,
        industry: form.industry.trim() || null,
        value: parseFloat(form.value) || 0,
        notes: form.notes,
      }
      // locked leads keep their reveal wall: email and phone are not editable here
      if (lead.unlocked) {
        body.email = form.email.trim() || null
        body.phone = form.phone.trim() || null
      }
      await api(`/api/leads/${lead.id}`, { method: 'PATCH', body: JSON.stringify(body) })
      toast({ title: 'Contact saved', description: `${form.company.trim()} is up to date.` })
      onChanged()
      onOpenChange(false)
    } catch (e) {
      toast({ title: 'Save failed', description: e instanceof Error ? e.message : '', variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    setDeleting(true)
    try {
      await api(`/api/leads/${lead!.id}`, { method: 'DELETE' })
      toast({ title: 'Lead deleted' })
      onChanged()
      onOpenChange(false)
    } finally {
      setDeleting(false)
    }
  }

  // Add this contact to another pipeline. The stage and notes travel with it,
  // so a follow up started in one project continues in the next.
  async function moveProject(projectId: string) {
    if (!lead || !projectId || projectId === lead.projectId) return
    setMoving(true)
    try {
      await api(`/api/leads/${lead.id}`, { method: 'PATCH', body: JSON.stringify({ projectId }) })
      const target = projects.find((p) => p.id === projectId)
      toast({ title: `Added to ${target?.name || 'project'}`, description: 'This contact now lives in that pipeline.' })
      onChanged()
      onOpenChange(false)
    } catch (e) {
      toast({ title: 'Move failed', description: e instanceof Error ? e.message : '', variant: 'destructive' })
    } finally {
      setMoving(false)
    }
  }

  function openTaskPopup() {
    if (!lead) return
    setTask({
      title: `Follow up with ${lead.company}`,
      dueDate: '',
      dueTime: '',
      priority: 'MEDIUM',
      notes: lead.unlocked && (lead.email || lead.phone)
        ? `Contact: ${lead.contactName || lead.company}${lead.email ? ` · ${lead.email}` : ''}${lead.phone ? ` · ${lead.phone}` : ''}`
        : '',
      dest: 'personal',
    })
    setTaskOpen(true)
  }

  async function saveTask() {
    if (!lead || !task.title.trim()) return
    setTaskSaving(true)
    try {
      const isTeam = task.dest !== 'personal' && task.dest !== 'business'
      // Resolved in THIS browser's timezone, sent as a UTC instant, same rule as Tasks.
      const dueIso = task.dueDate
        ? new Date(task.dueTime ? `${task.dueDate}T${task.dueTime}` : `${task.dueDate}T00:00`).toISOString()
        : null
      await api('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: task.title.trim(),
          notes: task.notes.trim() || null,
          priority: task.priority,
          dueDate: dueIso,
          isPrivate: false,
          teamId: isTeam ? task.dest : null,
          assigneeId: session?.user.id,
          leadId: lead.id,
        }),
      })
      toast({ title: 'Task added', description: `Linked to ${lead.company}. It lives under Tasks too.` })
      setTaskOpen(false)
      bumpRefresh()
      // pull the fresh task list straight into this dialog
      const res = await api<{ lead: Lead; emails: LeadEmailLog[]; tasks: Task[] }>(`/api/leads/${lead.id}`)
      setInfo({ emails: res.emails, tasks: res.tasks })
    } catch (e) {
      toast({ title: 'Could not add task', description: e instanceof Error ? e.message : '', variant: 'destructive' })
    } finally {
      setTaskSaving(false)
    }
  }

  async function toggleTask(t: Task) {
    const status = t.status === 'DONE' ? 'TODO' : 'DONE'
    setInfo((prev) => (prev ? { ...prev, tasks: prev.tasks.map((x) => (x.id === t.id ? { ...x, status } : x)) } : prev))
    try {
      await api(`/api/tasks/${t.id}`, { method: 'PATCH', body: JSON.stringify({ status }) })
      bumpRefresh()
    } catch {
      /* leave the optimistic flip; the next open corrects it */
    }
  }

  function fmt(iso: string) {
    return new Date(iso).toLocaleString('en-ZA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  }

  if (!lead) return null
  const stageIdx = STAGES.findIndex((s) => s.key === lead.stage)
  const customLabel = (key: string) => {
    const c = stageLabels?.[key]
    return c && c.trim() ? c.trim() : STAGES.find((s) => s.key === key)?.label || key
  }

  return (
    <Dialog open={Boolean(lead)} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{lead.company}</DialogTitle>
          <DialogDescription>
            {lead.industry || 'Business'} · {lead.city || 'South Africa'} · {sourceLabel(lead.source)}
            {lead.score != null && ` · fit ${lead.score}/5`}
            {' '}&#183; added {new Date(lead.createdAt).toLocaleDateString('en-ZA')}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* the human: a named person and their public profile are free facts, never paid contact detail */}
          {(lead.contactName || lead.role || lead.profileUrl) && (
            <div className="rounded-lg border bg-card p-3 text-sm flex items-center gap-2">
              <User className="h-4 w-4 text-muted-foreground shrink-0" />
              <div className="min-w-0">
                <div className="truncate">{lead.contactName || 'Decision maker on file'}{lead.role ? ` · ${lead.role}` : ''}</div>
                {lead.profileUrl && <a className="text-xs text-brand underline" href={lead.profileUrl} target="_blank" rel="noopener noreferrer">Public profile</a>}
              </div>
            </div>
          )}
          {/* contact block (locked leads: reveal wall stays) */}
          {lead.unlocked ? (
            <div className="rounded-lg border bg-card p-3 space-y-2 text-sm">
              <div className="flex items-center gap-2"><User className="h-4 w-4 text-muted-foreground" /> {lead.contactName || '—'}</div>
              <div className="flex items-center gap-2"><Mail className="h-4 w-4 text-muted-foreground" /> <a className="text-brand hover:underline" href={`mailto:${lead.email}`}>{lead.email || '—'}</a></div>
              <div className="flex items-center gap-2"><Phone className="h-4 w-4 text-muted-foreground" /> <a className="text-brand hover:underline" href={`tel:${lead.phone}`}>{lead.phone || '—'}</a></div>
              {lead.website && <div className="flex items-center gap-2"><Globe className="h-4 w-4 text-muted-foreground" /> {lead.website}</div>}
            </div>
          ) : (
            <div className="rounded-lg border-2 border-dashed border-brand/40 bg-brand/5 p-4 text-center space-y-2">
              <Lock className="h-5 w-5 mx-auto text-brand" />
              <p className="text-sm font-medium">Contact details locked</p>
              <p className="text-xs text-muted-foreground">Reveal email &amp; phone using wallet credits. CSV/manual leads are always free.</p>
              {tillNote && (
                <p className="text-xs text-muted-foreground">
                  {tillNote}{revealsPerJob ? ` One average job pays for ${revealsPerJob} reveals.` : ''}
                </p>
              )}
              <Button
                onClick={async () => {
                  setRevealing(true)
                  try {
                    await onReveal()
                  } finally {
                    // THE FIX: this flag used to stick true forever after the
                    // first reveal, so every next locked lead opened with a
                    // permanently disabled button until a full screen reset.
                    setRevealing(false)
                  }
                }}
                disabled={revealing}
                size="sm"
                className="bg-sidebar hover:bg-sidebar/90 text-white"
              >
                {revealing ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <HandCoins className="h-4 w-4 mr-1" />}
                Reveal contact
              </Button>
            </div>
          )}

          {/* the quality verdict: one tap feeds the whole loop */}
          <FeedbackBlock lead={lead} onVerdict={onVerdict} />

          {/* email activity: read receipts straight from the tracking pixel */}
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Email activity</Label>
            {!info ? (
              <div className="rounded-lg border bg-card p-3 space-y-2">
                <Skeleton className="h-3 w-3/4" />
                <Skeleton className="h-3 w-1/2" />
              </div>
            ) : info.emails.length === 0 ? (
              <div className="rounded-lg border bg-card p-3 text-xs text-muted-foreground flex items-center gap-2">
                <Mail className="h-3.5 w-3.5 shrink-0" /> No emails sent to this contact yet.
              </div>
            ) : (
              <div className="rounded-lg border bg-card p-3 space-y-2.5">
                {info.emails.map((m) => (
                  <div
                    key={m.id}
                    onClick={() => setPreviewEmail(m)}
                    className="flex items-start gap-2 text-sm cursor-pointer hover:bg-muted/40 rounded-md p-1 -m-1 transition"
                    role="button"
                    aria-label={`Read: ${m.subject || '(no subject)'}`}
                  >
                    <MailCheck className={`h-4 w-4 mt-0.5 shrink-0 ${m.openedAt ? 'text-emerald-500' : 'text-muted-foreground'}`} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px]">{m.subject || '(no subject)'}</div>
                      <div className="text-[11px] text-muted-foreground">
                        {m.status === 'FAILED'
                          ? 'Send failed'
                          : m.openedAt
                            ? `Opened ${fmt(m.openedAt)}${m.openCount > 1 ? ` · ${m.openCount} times` : ''}`
                            : `Sent ${fmt(m.createdAt)} · not opened yet`}
                      </div>
                    </div>
                    {m.openedAt && <Badge className="bg-emerald-500/15 text-emerald-600 border-0 text-[10px] shrink-0">Read</Badge>}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* stage stepper */}
          <div>
            <Label className="text-xs text-muted-foreground">Pipeline stage</Label>
            <div className="mt-1.5 flex items-center gap-1">
              {STAGES.map((s, i) => (
                <button
                  key={s.key}
                  onClick={() => onMoved(s.key)}
                  title={customLabel(s.key)}
                  className={`h-2 flex-1 rounded-full transition ${i <= stageIdx ? s.color : 'bg-muted'} hover:opacity-80`}
                />
              ))}
            </div>
            <div className="flex justify-between text-[10px] text-muted-foreground mt-1">
              <span>{customLabel('NEW')}</span><span>{customLabel('WON')}</span>
            </div>
          </div>

          {/* add to project: move the contact across pipelines */}
          {projects.length > 1 && (
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Add to project</Label>
              <Select value={lead.projectId ?? undefined} onValueChange={moveProject} disabled={moving}>
                <SelectTrigger className="w-full" aria-label="Add to project">
                  <SelectValue placeholder={projects.find((p) => p.id === lead.projectId)?.name || 'Choose a pipeline'} />
                </SelectTrigger>
                <SelectContent>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>{p.id === lead.projectId ? `${p.name} (current)` : p.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">Moves this contact into that pipeline. Stage and notes travel with it.</p>
            </div>
          )}

          {/* tasks tied to this contact */}
          {info && info.tasks.length > 0 && (
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Tasks · {info.tasks.length}</Label>
              <div className="rounded-lg border bg-card p-2 space-y-0.5">
                {info.tasks.map((t) => (
                  <div key={t.id} className="flex items-center gap-2 px-1 py-1">
                    <button
                      onClick={() => toggleTask(t)}
                      aria-label={t.status === 'DONE' ? 'Mark as to do' : 'Mark as done'}
                      className={`h-4 w-4 rounded-full border flex items-center justify-center shrink-0 ${t.status === 'DONE' ? 'bg-brand border-brand text-black' : 'border-muted-foreground/40'}`}
                    >
                      {t.status === 'DONE' && <Check className="h-3 w-3" />}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className={`text-[13px] truncate ${t.status === 'DONE' ? 'line-through text-muted-foreground' : ''}`}>{t.title}</div>
                      {t.dueDate && (
                        <div className="text-[10px] text-muted-foreground">
                          Due {new Date(t.dueDate).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' })}{t.priority === 'HIGH' ? ' · high priority' : ''}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* editable contact card: everything in one save */}
          <div className="space-y-3 rounded-lg border bg-card p-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Business name</Label>
                <Input value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} placeholder="Bay Tech Supply" />
              </div>
              <div className="space-y-1.5">
                <Label>Contact person</Label>
                <Input value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} placeholder="Who answers the phone" />
              </div>
            </div>
            {lead.unlocked && (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Email</Label>
                  <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="name@business.co.za" />
                </div>
                <div className="space-y-1.5">
                  <Label>Phone</Label>
                  <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="072 000 0000" />
                </div>
              </div>
            )}
            <div className="space-y-1.5">
              <Label>Address</Label>
              <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Street, suburb, city" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Website</Label>
                <Input value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} placeholder="www.business.co.za" />
              </div>
              <div className="space-y-1.5">
                <Label>City</Label>
                <Input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} placeholder="Cape Town" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Industry</Label>
                <Input value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })} placeholder="e.g. Medispa" />
              </div>
              <div className="space-y-1.5">
                <Label>Deal value (R)</Label>
                <Input type="number" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Notes</Label>
              <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2} placeholder="What did you discuss? Next step?" />
            </div>
          </div>

          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={remove} disabled={deleting} className="text-red-600 hover:text-red-700">
              <Trash2 className="h-4 w-4" />
            </Button>
            <Button variant="outline" onClick={openTaskPopup}>
              <CalendarPlus className="h-4 w-4 mr-1.5 text-brand" /> Create task
            </Button>
            <Button onClick={saveEdits} disabled={saving} className="flex-1">
              {saving && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
              Save changes
            </Button>
          </div>
        </div>

        {/* quick task: pre-filled from this contact, saved straight to Tasks */}
        <Dialog open={taskOpen} onOpenChange={setTaskOpen}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>New task for {lead.company}</DialogTitle>
              <DialogDescription>Saved straight to Tasks and linked to this contact.</DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label>Task</Label>
                <Input value={task.title} onChange={(e) => setTask({ ...task, title: e.target.value })} placeholder="Follow up with…" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Due date</Label>
                  <Input type="date" value={task.dueDate} onChange={(e) => setTask({ ...task, dueDate: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label>Time</Label>
                  <Input type="time" value={task.dueTime} onChange={(e) => setTask({ ...task, dueTime: e.target.value })} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Priority</Label>
                  <Select value={task.priority} onValueChange={(v) => setTask({ ...task, priority: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="LOW">Low</SelectItem>
                      <SelectItem value="MEDIUM">Medium</SelectItem>
                      <SelectItem value="HIGH">High</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>List</Label>
                  <Select value={task.dest} onValueChange={(v) => setTask({ ...task, dest: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="personal">Personal</SelectItem>
                      <SelectItem value="business">Business</SelectItem>
                      {session?.team && <SelectItem value={session.team.id}>{session.team.name}</SelectItem>}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Notes</Label>
                <Textarea rows={2} value={task.notes} onChange={(e) => setTask({ ...task, notes: e.target.value })} placeholder="What is the next step?" />
              </div>
              <Button onClick={saveTask} disabled={taskSaving || !task.title.trim()} className="w-full">
                {taskSaving ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <CalendarPlus className="h-4 w-4 mr-1" />}
                Add task
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Click-to-read: the exact mail that went out, from any row here. */}
        <EmailPreviewDialog row={previewEmail} onOpenChange={(o) => { if (!o) setPreviewEmail(null) }} />
      </DialogContent>
    </Dialog>
  )
}
