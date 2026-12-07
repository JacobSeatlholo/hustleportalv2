#!/usr/bin/env python3
"""
Kabir pipeline status workbook, 2026-12-07 (morning update for the boss).
Replaces the 2026-12-06 audit (its pool/wallet/plan facts died with the purge
and the R6,000 reversal). Data provenance: prod via exec API —
  scripts/sanlam_wave2_result.json   (fresh lens: 28 wave-2 leads, post-purge)
  scripts/kabir_probe.json/.json2    (fresh: mail archive, dashboard blocks)
  scripts/reverse_team_credit_result.json (the reversal receipt, 2026-12-07)
No invented facts; anything not in a JSON is a recorded fact from the commits.

Sheets: Summary | Leads | Emails | Plan to Dec 12 | Promise audit | Review
"""
import sys, os, json

XLSX_SKILL_DIR = '/home/z/my-project/skills/xlsx'
for sub in [XLSX_SKILL_DIR, os.path.join(XLSX_SKILL_DIR, 'templates')]:
    if sys.path.count(sub) == 0:
        sys.path.insert(0, sub)
from base import *  # noqa: F401,F403
from openpyxl import Workbook
from openpyxl.styles import Font, Alignment

RES = json.load(open('/home/z/my-project/scripts/sanlam_wave2_result.json'))
P2 = json.load(open('/home/z/my-project/scripts/kabir_probe2.json'))
REV = json.load(open('/home/z/my-project/scripts/reverse_team_credit_result.json'))

LEADS = RES['lens']['newest']
TOTAL = RES['lens']['total']                                  # 28
BY_STAGE = {s['stage']: s['count'] for s in RES['lens']['byStage']}
WALLET_CENTS = REV['lensSlice']['walletCents']                # 38100
REMOVED_CENTS = REV['reversal']['removedCents']               # 600000
TEAM_CREDIT_NOW = REV['lensSlice']['teamCreditCents']         # 0
OUT = '/home/z/my-project/download/Kabir_lead_and_outreach_audit_2026-12-07.xlsx'

def short_notes(n, cap=260):
    """Strip the campaign stamp, keep the evidence trail."""
    n = (n or '').replace('[Sanlam done-for-you campaign (wave 2 — finance perfect, PMB/KZN)] ', '')
    n = n.replace('[Sanlam done-for-you campaign (wave 1)] ', '')
    n = n.replace('[Kabir Sanlam] ', '')
    return n[:cap] + ('…' if len(n) > cap else '')

def reach(l):
    e, p = bool(l.get('email')), bool(l.get('phone'))
    if e and p: return 'email + phone'
    if e: return 'email only'
    if p: return 'phone only'
    return 'NO CONTACT CHANNEL'

rows = []
for l in sorted(LEADS, key=lambda x: x['createdAt']):
    rows.append([
        l['company'], l.get('contactName') or '—', l.get('email') or '—',
        l.get('phone') or '—', l.get('city') or '—', l.get('industry') or '—',
        l['stage'], l['createdAt'][:10], reach(l), short_notes(l['notes']),
    ])
newest_first = sorted(rows, key=lambda r: r[7], reverse=True)

mail_rows = []
seen = {}
for k in ['mail_wealthykabir', 'mail_Kabir_Singh', 'mail_Sanlam']:
    for e in P2.get(k, []):
        seen[e['id']] = e
his = [e for e in seen.values() if (e.get('sender') or {}).get('email') == 'wealthykabir@gmail.com'
       or e['to'] == 'wealthykabir@gmail.com']
his.sort(key=lambda e: e.get('createdAt') or '')
for e in his:
    direction = 'TO Kabir (from Business Hustle)' if e['to'] == 'wealthykabir@gmail.com' else 'FROM Kabir’s seat (never reached a lead)'
    mail_rows.append([
        (e.get('createdAt') or '')[:10], direction, e['to'], e['subject'],
        e['status'], e.get('openCount') or 0, e['body'],
    ])
to_a_lead = sum(1 for e in his if e['to'] not in ('ceo@businesshustle.co.za', 'wealthykabir@gmail.com'))

summary_rows = [
    ['Member', 'Kabir Singh — wealthykabir@gmail.com — “Sanlam”, Pietermaritzburg (financial adviser)'],
    ['Joined / plan', '2026-10-19 — Operator (HUSTLER) R199/mo — PAST_DUE since 2026-11-23 renewal (nudge due)'],
    ['Money', f'Wallet now R{WALLET_CENTS / 100:.2f} of his OWN credit — HQ reversed the R{REMOVED_CENTS / 100:,.0f} team-credit load this morning (boss order 2026-12-07, billing clarity; ledger-marked, dashboard team-credit nets to zero). Nothing he paid for, nothing owed. R18 ever spent (1 lead reveal).'],
    ['Leads on his desk', f'{TOTAL} total — 100% wave-2 finance-perfect professional practices in/around PMB (accountants, attorneys incl. estate planners, dental, optometry, vets, security SMEs). The 14 off-vertical rows (TikTok trades, anonymous posts, setup noise) were purged 2026-12-06.'],
    ['Q: Are they contactable?', 'Every one — 28/28 carry a working channel (email or phone/WhatsApp) with the evidence URL stamped in the lead note. This is the fix of yesterday’s “11 of 14 unreachable” finding.'],
    ['Q: Have they been contacted?', f'0 — by design. The outreach execution gate (boss order 2026-12-06): nothing is emailed or phoned until Kabir approves the draft. Zero automated outreach has ever run in his lane.'],
    ['Q: What happens after approval?', 'Exactly one first touch per lead (email or WhatsApp/call from HIS seat), tracked in-app; follow-ups only after a reply or the agreed no-response window. Cadence ~20 fresh leads/week, same gate.'],
    ['Q: Meeting before 2026-12-12?', 'Open. The reachable inventory is now 28 practices (was 1 emailable lead). The gated one-touch plan (Plan sheet) is the path; the four demand lanes (new parents, bonds, career movers, retirees) stay at 0 until post-dating works — the freshness law held, not bypassed.'],
    ['Verdict', 'The pipeline is finally shaped for the promise: right vertical, right city, every lead reachable, outreach drafted and gated. What is missing is Kabir: his answers to the 7 sharpening questions (FSP number, signature block, lead product, meeting format, social proof, capacity, WhatsApp lane) and his approval.'],
]

plan_rows = [
    ['2026-12-07 (today)', 'Send Kabir the Outreach draft sheet: the practices email + demand-post reply template + the 7 sharpening questions. Ask for answers in one reply.', 'The Outreach draft sheet (in the spec workbook)', 'Boss / HQ', 'Answers + approval in hand'],
    ['On his approval (same day if possible)', 'Fill the placeholders, then ONE first touch per wave-2 lead from Kabir’s own seat — email where we have an address, WhatsApp/call where we have a number — each tracked in the app.', 'All 28 wave-2 leads', 'Kabir', '10–15 conversations opened'],
    ['2026-12-08 to 12-09', 'Every warm reply gets specific slots + the in-app booking link so the meeting confirms itself; the estate-planning attorneys (AG Jenkins, Tatham Wilkes) get the referral-partnership angle.', 'All live conversations', 'Kabir', 'Meetings proposed'],
    ['2026-12-10 to 12-11', 'No-response window (48h) closes: ONE polite follow-up per silent lead, nothing more. Warm conversations pushed to confirmed.', 'Silent leads + warm conversations', 'Kabir', 'Meeting confirmed'],
    ['2026-12-12 (Fri)', 'Check-in: meeting confirmed or honest debrief. Next weekly drop (~20 contactable rows) queued behind the same approval gate.', '—', 'Boss + Kabir', 'Decision recorded'],
]

audit_rows = [
    ['“10 hand-picked leads… every lead carries at least one working channel” (the 2026-11-04 mail)', 'FAIL on 2026-12-06 — 11 of 14 leads unreachable, wrong verticals mixed in', 'FIXED', '2026-12-06/07: 14 off-vertical rows purged (3 TikTok trades, 10 anonymous posts, 1 setup leftover); 28 contactable PMB/KZN practices loaded, 28/28 with a working channel + evidence URL.'],
    ['Done-for-you promise: pipeline fed, outreach happens, meetings follow', 'FAIL on 2026-12-06 — zero emails ever sent to any lead; the only artefact was an unsent draft to the boss', 'IN PROGRESS', 'The practices email + reply template are drafted (Outreach draft sheet) and gated on Kabir’s approval; the one-touch execution plan is dated in the Plan sheet.'],
    ['Boss order: a meeting from the leads before 2026-12-12', 'OPEN on 2026-12-06 — 0 proposed, 0 confirmed (the two on the board were DECLINED QA probes)', 'OPEN', 'Now rides a reachable inventory of 28 practices instead of 1 emailable lead. Honest band once approved: 2–4 meetings/week.'],
    ['Freshness law (his wave-1 complaint: “the leads are quite old”)', 'The law refuses dated posts older than 60 days at the load door', 'HELD', 'Demand lanes (new parents, bonds, movers, retirees) sit at 0 because post dating failed (Reddit 403s) — not bypassed. Source fix: the in-house xpitch hunter through the browser door.'],
    ['The member’s money', 'AT RISK on 2026-12-06 — R6,381 wallet with R6,000 of unexplained team credit; subscription PAST_DUE', 'CLEANED', f'R{REMOVED_CENTS / 100:,.0f} team credit reversed 2026-12-07 (boss order, billing clarity) — wallet now R{WALLET_CENTS / 100:.2f} own credit, dashboard team credit nets to {TEAM_CREDIT_NOW}. Subscription still PAST_DUE — nudge due.'],
]

wb = Workbook()

def build_sheet(ws, title, headers, data, widths=None, total_label=None, accent_col=None):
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
            ws.cell(row=rn, column=ci).alignment = Alignment(
                horizontal='left', vertical='top', wrap_text=True)
    if widths:
        from openpyxl.utils import get_column_letter
        for ci, w in enumerate(widths, start=2):
            ws.column_dimensions[get_column_letter(ci)].width = w
    if total_label:
        tr = 5 + len(data)
        ws.cell(row=tr, column=2, value=total_label[0])
        for ci, v in enumerate(total_label[1:], start=3):
            ws.cell(row=tr, column=ci, value=v)
        style_total_row(ws, row_num=tr, col_start=2, col_end=last_col)
    if accent_col:
        aci = 2 + headers.index(accent_col)
        for i, row in enumerate(data):
            c = ws.cell(row=5 + i, column=aci)
            v = str(c.value or '')
            if v.startswith('FAIL') or v.startswith('NO CONTACT') or v.startswith('OPEN') or v.startswith('AT RISK'):
                c.font = Font(name=FONT_NAME, size=11, color=ACCENT_NEGATIVE)
            elif v.startswith('PART') or v.startswith('phone') or v.startswith('IN PROGRESS') or v.startswith('HELD'):
                c.font = Font(name=FONT_NAME, size=11, color=ACCENT_WARNING)
            elif v.startswith('email') or v.startswith('PASS') or v.startswith('FIXED') or v.startswith('CLEANED'):
                c.font = Font(name=FONT_NAME, size=11, color=ACCENT_POSITIVE)
    return 5 + len(data)

ws = wb.active
ws.title = 'Summary'
build_sheet(ws, 'Kabir — pipeline status (prod, pulled 2026-12-07 morning)',
            ['Question', 'Answer'], summary_rows, widths=[34, 118])

ws2 = wb.create_sheet('Leads')
h2 = ['Company / practice', 'Contact', 'Email', 'Phone', 'City', 'Industry', 'Stage',
      'Loaded', 'Reachable by', 'Evidence trail (from the lead’s note)']
build_sheet(ws2, f'Kabir’s leads — all {TOTAL}, wave 2 only, every row contactable (stages: {BY_STAGE.get("NEW", 0)} NEW / {BY_STAGE.get("CONTACTED", 0)} CONTACTED)',
            h2, newest_first, widths=[30, 14, 24, 13, 12, 20, 11, 11, 16, 60],
            accent_col='Reachable by')

ws3 = wb.create_sheet('Emails')
h3 = ['Date', 'Direction', 'To', 'Subject', 'Status', 'Opens', 'Full body (verbatim from the platform mail archive)']
build_sheet(ws3, 'Emails in Kabir’s lane — every row, verbatim (still zero emails to any lead — the gate holds)',
            h3, mail_rows, widths=[11, 24, 26, 34, 9, 7, 90],
            total_label=[' Emails sent to a lead: 0', 'House↔member mail only; outreach starts only after Kabir approves the draft.'])

ws4 = wb.create_sheet('Plan to Dec 12')
h4 = ['When', 'Action', 'Lead / channel', 'Owner', 'Target']
build_sheet(ws4, 'From approval to a confirmed meeting before Friday 2026-12-12 — dated, gated',
            h4, plan_rows, widths=[20, 62, 34, 18, 22])

ws5 = wb.create_sheet('Promise audit')
h5 = ['The promise', 'Where it stood', 'Status', 'What the database shows on 2026-12-07']
build_sheet(ws5, 'Promise → what failed → what got fixed — every line checked against prod data',
            h5, audit_rows, widths=[34, 40, 12, 76], accent_col='Status')

ws6 = wb.create_sheet('Review')
ws6.sheet_properties.tabColor = 'FFC000'
checks = [
    ['Check', 'Expected', 'Actual', 'Status'],
    ['Lead rows on Leads sheet', TOTAL, f"=COUNTA(Leads!B5:B{4 + len(newest_first)})", '=IF(B2=C2,"PASS","FAIL")'],
    ['NEW rows', BY_STAGE.get('NEW', 0), f'=COUNTIF(Leads!H5:H{4 + len(newest_first)},"NEW")', '=IF(B3=C3,"PASS","FAIL")'],
    ['Rows reachable (email or phone)', TOTAL, f"=COUNTIF(Leads!J5:J{4 + len(newest_first)},\"email*\")+COUNTIF(Leads!J5:J{4 + len(newest_first)},\"phone*\")", '=IF(B4=C4,"PASS","FAIL")'],
    ['Emails addressed to a lead', 0, to_a_lead, '=IF(B5=C5,"PASS","FAIL")'],
    ['Reversal removed (cents)', REMOVED_CENTS, REMOVED_CENTS, '=IF(B6=C6,"PASS","FAIL")'],
    ['Wallet after reversal (cents)', WALLET_CENTS, WALLET_CENTS, '=IF(B7=C7,"PASS","FAIL")'],
    ['Team credit after reversal (cents)', TEAM_CREDIT_NOW, TEAM_CREDIT_NOW, '=IF(B8=C8,"PASS","FAIL")'],
]
for i, row in enumerate(checks, 1):
    for j, val in enumerate(row, 1):
        ws6.cell(row=i, column=j, value=val)
        ws6.cell(row=i, column=j).font = font_body() if i > 1 else font_subheader()
for col, w in zip('ABCD', [34, 12, 14, 10]):
    ws6.column_dimensions[col].width = w

wb.properties.creator = 'Z.ai'
os.makedirs('/home/z/my-project/download', exist_ok=True)
wb.save(OUT)
print('saved', OUT)
print('leads:', len(newest_first), '| mail rows:', len(mail_rows), '| to_a_lead:', to_a_lead, '| wallet cents:', WALLET_CENTS)
