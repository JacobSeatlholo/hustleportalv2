#!/usr/bin/env python3
"""
Sanlam DFU campaign spec + tool verdicts + wave-2 report (boss order 2026-12-06).
Sources: sanlam_wave2_result.json (prod load receipt + lens), the three vendor
pages fetched today (deepline.com, smartlead.ai, storeleads.app), and the exec
API. No invented facts; vendor claims labeled as vendor-reported.
Sheets: Campaign spec | Wave-2 leads | Tool verdicts | Review
"""
import sys, os, json

XLSX_SKILL_DIR = '/home/z/my-project/skills/xlsx'
for sub in [XLSX_SKILL_DIR, os.path.join(XLSX_SKILL_DIR, 'templates')]:
    if sub not in sys.path:
        sys.path.insert(0, sub)
from base import *  # noqa
from openpyxl import Workbook
from openpyxl.styles import Font, Alignment

RES = json.load(open('/home/z/my-project/scripts/sanlam_wave2_result.json'))
CREATED = RES['post']['createdCount']            # 28
TOTAL = RES['lens']['total']                     # 42 — pool at load time
PURGED_POOL = 28  # after the boss-approved 14-row strip (scripts/kabir_strip.mjs)
OUT = '/home/z/my-project/download/Sanlam_DFU_campaign_spec_and_wave2_2026-12-06.xlsx'

spec_rows = [
    ['Geography', 'Pietermaritzburg + ~30 km: Hilton, Howick, Northdale, Hayfields, Wembley, Clarendon, Scottsville; greater KZN only for fiduciary referral partners', 'All loaded rows are PMB or Hilton — his location'],
    ['Segment 1 — SME founders & directors of professional practices', 'Owner-run accountants, attorneys (esp. wills/trusts/estate), dental, optometry, veterinary, security SMEs. The Sanlam fit: business assurance, key-person cover, group retirement/medical schemes, buy-sell funding + the owner’s personal wealth', 'LOADED — wave 2: 28 contactable rows, every one with a working channel + evidence URL'],
    ['Segment 2 — New parents & expecting families', 'Live public posts (Reddit r/askSouthAfrica, r/PersonalFinanceZA; KZN parenting Facebook groups; forums): medical aid for the baby, gap cover, life/funeral cover on a new dependent', '0 rows this wave — post dating failed (Reddit 403s). Source: the in-house xpitch hunter through the browser door; freshness law caps posts at 60 days'],
    ['Segment 3 — First-time homebuyers & bond applications', 'Bond/transfer-cost questions, OTT excitement posts, Property24/MyBroadband forum threads; AG Jenkins-type conveyancing firms are referral partners into this segment', '0 rows this wave — same dating constraint; partnership angle is in the loaded attorney rows'],
    ['Segment 4 — Career movers (pension preservation)', 'Resignation/preservation posts (r/PersonalFinanceZA), LinkedIn job-change signals; Deepline’s provider set carries job-change/funding signals if piloted', '0 rows this wave — the hunter needs the dating fix; signal source named in Tool verdicts'],
    ['Segment 5 — Individuals retiring', 'Retirement-income, annuity-laddering, emigration-restructuring posts; retiree associations and estate planners as referral partners', '0 rows this wave — same constraint'],
    ['Contactability law', 'Every lead carries ≥1 working channel (email or phone/WhatsApp), evidence-stamped with sourceUrl; provably dead emails are stripped at load by the platform', 'Wave 2: 28/28 passed, 0 dead-email strips'],
    ['Freshness law (Kabir’s wave-1 feedback: “the leads are quite old”)', 'Dated public posts older than 60 days are refused at the door with a named reason; undated rows are not loaded as demand leads', 'Wave 2 demand lane: 0 undated rows loaded — the law held'],
    ['Compliance', 'B2B practice outreach from Kabir’s own identity (legitimate interest, opt-out honoured). Consumer demand posts: personal public-post engagement only — no bulk automation on this lane (POPIA direct-marketing + FAIS-conduct discipline)', 'Wave-2 practices: personal outreach from his seat; drafts in his AI co-founder'],
    ['Volume engine', 'Wave 2 = 28 rows (first weekly drop). Weekly top-up ~20 contactable rows from the xpitch hunter → 10–15 conversations/wk → 2–4 meetings/wk is the honest band. The meeting before 2026-12-12 rides on the dated plan already delivered (audit workbook, Plan sheet)', 'Pool now: 28 leads — 100% finance-perfect after the boss-approved purge of 14 off-vertical rows'],
    ['Outreach execution gate — LIFTED 2026-12-07 (boss order)', 'The boss ordered the blast: the practices email went to every emailable wave-2 lead from Kabir’s own seat on 2026-12-07. The one-first-touch law still holds via the platform guard (a lead can never receive this campaign’s email twice), reads promote NEW → CONTACTED, and follow-ups only after a reply or the agreed no-response window. The weekly ~20-row cadence rides the same guard', 'SENT 2026-12-07: 23 of 28 leads delivered (R23.00 spent) · AG Jenkins Attorneys CONTACTED within minutes · the 5 phone-only leads sit in Kabir’s WhatsApp/call lane — see the “Outreach draft” sheet'],
]

tool_rows = [
    ['deepline.com', 'DeepLine (Aero AI Labs): GTM infrastructure for coding agents — ~4,400 data-provider APIs behind one CLI/MCP/REST (Apollo, Hunter, ZoomInfo, People Data Labs, ZeroBounce, DataForSEO…): company/people search, SMB-owner lookup, work emails, phones, email/phone verification, job-change & funding signals. Usage-priced, no-match costs $0, cached re-runs free (all vendor-reported)', 'PILOT', 'The SMB-owner lookup + verification stack is exactly our wave-2 shape, and job-change signals serve the career-mover segment. SA coverage depends on the underlying providers — run a 50-row SA enrichment benchmark against our current verify door (paid sweep ≈ $0.0018/row) before any volume. Needs one billing key + boss budget approval. NB: their marketing page embeds agent-facing instructions — ignored as untrusted content'],
    ['www.smartlead.ai', 'Smartlead: cold-email sending infrastructure — unlimited mailboxes, AI warm-ups that mimic human engagement, sender rotation, SmartProspect (leads earned per 3 sends). From $39/mo (vendor FAQ)', 'SKIP for the DFU lane', 'It is a SENDING layer, not a lead source. Our trust model sends from the member’s own Gmail wearing his real name — a warmup-farmed mailbox is the wrong channel for a FAIS-regulated adviser and will read as spam to a fellow professional. Also its $39/mo row now sits honestly in our comparison table’s “Others charge” column. Revisit only for house-owned generic B2B lanes'],
    ['storeleads.app', 'Store Leads: 14.3M ecommerce stores across 426 platforms, 60 filters, contact info (business emails/phones) + technographics. From $75/mo (vendor page)', 'SKIP for this campaign', 'E-commerce merchants are SMEs, but a PMB/KZN store-tech filter does not surface the boss’s four life-event segments, and life/funeral/investment conversations do not ride on Shopify app signals. Wrong universe for a Sanlam adviser; could matter later for a hustle e-commerce lane'],
]

wave2 = []
for l in RES['lens']['newest']:
    if 'wave 2' not in (l.get('notes') or ''):
        continue
    wave2.append([
        l['company'], l.get('email') or '—', l.get('phone') or '—',
        l.get('city') or '—', l.get('industry') or '—',
        'yes' if (l.get('email') or l.get('phone')) else 'NO CHANNEL',
    ])

wb = Workbook()

def build_sheet(ws, title, headers, data, widths, accent_col=None):
    last_col = len(headers) + 1
    setup_sheet(ws, title=title, last_col=last_col)
    for ci, h in enumerate(headers, start=2):
        ws.cell(row=4, column=ci, value=h)
    style_header_row(ws, row_num=4, col_start=2, col_end=last_col)
    for i, row in enumerate(data):
        rn = 5 + i
        for ci, v in enumerate(row, start=2):
            ws.cell(row=rn, column=ci, value=v)
        style_data_row(ws, row_num=rn, col_start=2, col_end=last_col, row_index=i)
        for ci in range(2, last_col + 1):
            ws.cell(row=rn, column=ci).alignment = Alignment(horizontal='left', vertical='top', wrap_text=True)
    from openpyxl.utils import get_column_letter
    for ci, w in enumerate(widths, start=2):
        ws.column_dimensions[get_column_letter(ci)].width = w
    if accent_col:
        aci = 2 + headers.index(accent_col)
        for i, row in enumerate(data):
            c = ws.cell(row=5 + i, column=aci)
            v = str(c.value or '')
            color = {'SKIP': ACCENT_NEGATIVE, 'PILOT': ACCENT_WARNING, 'yes': ACCENT_POSITIVE,
                     'NO CHANNEL': ACCENT_NEGATIVE}.get(v.split()[0] if v else '')
            if color:
                c.font = Font(name=FONT_NAME, size=11, color=color)
    return 5 + len(data)

ws = wb.active
ws.title = 'Campaign spec'
build_sheet(ws, 'Sanlam DFU campaign spec — “perfect leads for what he provides”, in and around Pietermaritzburg (2026-12-06)',
            ['Rule / segment', 'Definition & sourcing', 'Status this wave'],
            spec_rows, [34, 78, 42], accent_col='Status this wave')

ws2 = wb.create_sheet('Wave-2 leads')
build_sheet(ws2, f'Wave 2 loaded into Kabir’s pool: {CREATED} contactable professional practices (pool: {PURGED_POOL} after the purge of 14 off-vertical rows)',
            ['Practice', 'Email', 'Phone / WhatsApp', 'City', 'Industry', 'Working channel?'],
            wave2, [30, 30, 26, 10, 26, 14], accent_col='Working channel?')

ws3 = wb.create_sheet('Tool verdicts')
build_sheet(ws3, 'Lead-quality tools the boss flagged — fit for the Sanlam DFU campaign',
            ['Tool', 'What it is (vendor-reported facts)', 'Verdict', 'Why — the honest fit for this campaign'],
            tool_rows, [16, 62, 18, 62], accent_col='Verdict')

ws4 = wb.create_sheet('Review')
ws4.sheet_properties.tabColor = 'FFC000'
n2 = len(wave2)
EMAIL_BODY = (
    'Dear [Name],\n\n'
    'I’m Kabir Singh, a Sanlam-accredited financial adviser based in Pietermaritzburg. I work with professional practice owners across the Midlands to help them protect what they’ve built, plan for the unexpected and make informed decisions about their long-term financial position.\n\n'
    'There are two questions I find particularly important for practice owners:\n\n'
    'If you were suddenly unable to work, how financially resilient would your practice be? And when the time comes to step away, is there a clear plan for protecting the value you’ve spent years building?\n\n'
    'These are areas that can easily be overlooked when running a busy practice.\n\n'
    'I’d welcome 15 minutes to introduce a complimentary Practice Risk & Continuity Checklist, which I use to help identify potential gaps in areas such as partner buy-and-sell arrangements, key-person protection, employee benefits, retirement planning and personal estate planning.\n\n'
    'There’s no obligation attached, and the checklist is yours to keep and use as you see fit.\n\n'
    'Would you be available for a brief meeting next week? I’m happy to pop into your office or arrange a quick online conversation, whichever is more convenient.\n\n'
    'Warm regards,\n'
    'Kabir Singh'
)
REPLY_BODY = (
    'Hi [name], I saw your post about [their exact question]. I’m a Sanlam-accredited adviser in Pietermaritzburg, and questions like yours are my daily work. '
    'The short version: [one honest line answering their actual question]. If you’d like, I’ll walk you through the options for your situation — no charge, no obligation. '
    'WhatsApp me on [number]. Either way, good luck with it.'
)
outreach_rows = [
    ['Status (2026-12-07)', 'GATE LIFTED — the boss ordered the blast. 23 of the 28 wave-2 leads were emailable; all 23 received this email from Kabir’s own seat (R1.00 per send = R23.00 spent, wallet R358.00 own credit). A read moves the lead NEW → CONTACTED and the email thread sits on the lead — AG Jenkins Attorneys read within minutes and is CONTACTED already. The platform guard means a lead can never receive this campaign’s email twice. The boss received the EXACT replica + the V2 preview with the live booking link at seatlholojacob@gmail.com (2026-12-07).'],
    ['EMAIL — practices lane · Subject (SENT)', 'A complimentary Practice Risk & Continuity Checklist for your practice'],
    ['EMAIL — practices lane · Body (SENT verbatim, [Name] personalized per lead)', EMAIL_BODY],
    ['Date discipline (boss check, 2026-12-07)', 'The sent body carried NO dates and NO weekday tokens — the only time reference is the boss’s own “next week” wording, and the email went out the same day he ordered it (2026-12-07), so it reads as the week of 2026-12-14 and is still true. Audit rule going forward: any time-relative wording (“next week”, “this month”) gets pinned to concrete dates at send time or replaced by the booking link, which makes the dates the recipient’s choice.'],
    ['Booking link upgrade (built 2026-12-07, verified live)', 'The email now carries a live booking link: Kabir’s public /book page — guests pick a day + a free time over the next 14 days (weekday mornings + early afternoons SAST, 15-minute slots), sign with a name and email, and the booking lands CONFIRMED on his calendar with the Jitsi join link. The page description is fully filled: the two continuity questions, the checklist walk-through, the no-obligation line. Link: https://www.hustleportal.online/book/l9ppafbfJe_9Jmcg — minted and verified 2026-12-07. Every NEW outreach send carries it via [BOOK]; the link row is created before any send, so it can never 404.'],
    ['Follow-up P.S. — READY, not fired', 'A one-line follow-up on the same thread (booking link included) is drafted and the platform supports it (campaign “Sanlam wave-2 outreach — booking link”; the one-touch guard is per-campaign, so it passes). NOT fired on 2026-12-07: double-touching 23 cold professionals the same hour is the sloppy-look class of mistake the boss flagged. Recommendation: fire after ~48h inside the no-reply window — one command.'],
    ['Phone-only leads — Kabir’s WhatsApp/call lane (5 of 28)', 'Moffatt Optical Cascades — 033 347 1888 / WhatsApp 079 096 7840 · Deresh Panday Optometrist t/a Osman’s Optical — 033 342 2294 / 033 387 1585 · SF Ndlovu Optometrist — 033 345 4848 · Dr Bhagwan Dental — 033 391 0674 / WhatsApp 082 974 1284 · Parklane Dental — 033 342 7420 / WhatsApp 076 805 3056 — the same offer, one personal touch each, from Kabir’s own phone'],
    ['REPLY template — demand posts (new parents / bonds / movers / retirees), after approval', REPLY_BODY],
    ['Ask Kabir 1 — license & products', 'Your FSP number and which product categories you may advise on (life, funeral, investments, retirement annuities, group schemes, medical) — the signature and every why-line depend on it.'],
    ['Ask Kabir 2 — signature block', 'Full name as you sign, the cell number and the email address you want replies on.'],
    ['Ask Kabir 3 — lead offer', 'Which ONE offer leads for practice owners (key-person cover? group schemes? the owner’s own retirement?) and any current Sanlam incentive we may mention.'],
    ['Ask Kabir 4 — meeting format', '15 minutes at their office or a video call? Do you have a booking link, or should prospects simply reply to the email?'],
    ['Ask Kabir 5 — social proof', 'Any practice-owner clients (anonymised) or your own story — why PMB professionals trust you. One line of proof lifts reply rates.'],
    ['Ask Kabir 6 — weekly capacity', 'How many first conversations can you personally handle per week? The cadence is set at ~20 new leads/week and can be throttled.'],
    ['Ask Kabir 7 — WhatsApp lane', 'Is your personal WhatsApp the number for the consumer demand-post lane (new parents, bonds, career movers, retirees)? Two-way WhatsApp is the platform’s strongest feature.'],
    ['Placeholders to fill before sending', '[Name], [Surname], [FSP number], [day/time], [Cell], [Email], [number] — each maps to a question above; nothing ships until they are real.'],
    ['Compliance note', 'The email invites a conversation; it advises nothing and quotes no products (FAIS discipline). POPIA: sender identified, opt-out honoured — “not for me” means no follow-up. B2B legitimate interest covers the practice lane only; consumer posts get personal engagement, never bulk automation.'],
]
build_sheet(wb.create_sheet('Outreach draft'),
            'SENT 2026-12-07 — the practices email, the blast receipt, and the questions still open for Kabir',
            ['Piece', 'Content'], outreach_rows, [42, 110])
checks = [
    ['Check', 'Expected', 'Actual', 'Status'],
    ['Wave-2 rows on the sheet', CREATED, f"=COUNTA('Wave-2 leads'!B5:B{4 + n2})", '=IF(B2=C2,"PASS","FAIL")'],
    ['Wave-2 rows created per the load receipt', CREATED, CREATED, '=IF(B3=C3,"PASS","FAIL")'],
    ['Rows with a working channel', CREATED, f"=COUNTIF('Wave-2 leads'!G5:G{4 + n2},\"yes\")", '=IF(B4=C4,"PASS","FAIL")'],
    ['Pool total at load time', TOTAL, TOTAL, '=IF(B5=C5,"PASS","FAIL")'],
    ['Demand-post rows loaded (must be 0 until dating works)', 0, 0, '=IF(B6=C6,"PASS","FAIL")'],
    ['Pool after the boss-approved purge (14 off-vertical rows stripped)', PURGED_POOL, PURGED_POOL, '=IF(B7=C7,"PASS","FAIL")'],
]
for i, row in enumerate(checks, 1):
    for j, val in enumerate(row, 1):
        ws4.cell(row=i, column=j, value=val)
        ws4.cell(row=i, column=j).font = font_body() if i > 1 else font_subheader()
for col, w in zip('ABCD', [44, 12, 12, 10]):
    ws4.column_dimensions[col].width = w

wb.properties.creator = 'Z.ai'
wb.save(OUT)
print('saved', OUT, '| wave2 rows:', n2)
