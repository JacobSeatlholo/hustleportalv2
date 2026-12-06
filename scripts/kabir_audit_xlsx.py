#!/usr/bin/env python3
"""
Kabir lead & outreach audit workbook (boss order 2026-12-06).
Data provenance: prod via exec API on 2026-12-06 (scripts/kabir_probe.json,
scripts/kabir_probe2.json) — the member-leads lens, the platform mail archive,
and the exec dashboard DFU/roster/payments blocks. No invented facts.

Sheets: Summary | Leads | Emails | Plan to Dec 12 | Review
Style: xlsx skill design system (professional palette) via templates/base.py.
"""
import sys, os, json

XLSX_SKILL_DIR = '/home/z/my-project/skills/xlsx'
for sub in [XLSX_SKILL_DIR, os.path.join(XLSX_SKILL_DIR, 'templates')]:
    if sub not in sys.path:
        sys.path.insert(0, sub)
from base import *  # noqa: F401,F403 — design tokens + helpers
from openpyxl import Workbook
from openpyxl.styles import Font, Alignment, PatternFill

P1 = json.load(open('/home/z/my-project/scripts/kabir_probe.json'))
P2 = json.load(open('/home/z/my-project/scripts/kabir_probe2.json'))
LEADS = P1['memberLeads']['newest']          # 14 rows
TOTAL = P1['memberLeads']['total']           # 14
BY_STAGE = {s['stage']: s['count'] for s in P1['memberLeads']['byStage']}

OUT = '/home/z/my-project/download/Kabir_lead_and_outreach_audit_2026-12-06.xlsx'

# ---------------------------------------------------------------- data prep
def short_notes(n, cap=260):
    """Strip the campaign stamp, keep the evidence trail."""
    n = (n or '').replace('[Sanlam done-for-you campaign (wave 1)] ', '')
    n = n.replace('[Kabir Sanlam] ', '')
    return n[:cap] + ('…' if len(n) > cap else '')

def reach(l):
    e, p = bool(l.get('email')), bool(l.get('phone'))
    if e and p: return 'email + phone'
    if e: return 'email only'
    if p: return 'phone only'
    return 'NO CONTACT CHANNEL (public post only)'

rows = []
for l in sorted(LEADS, key=lambda x: (x['stage'] != 'CONTACTED', x['createdAt']), reverse=False):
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
# his = rows sent BY Kabir's seat or TO him. Verified from sender attribution:
# 1) 2026-11-04 project-live mail (from ceo@ to him)  2) 2026-11-10 intro draft (from him to ceo@)
his.sort(key=lambda e: e.get('createdAt') or '')
for e in his:
    direction = 'TO Kabir (from Business Hustle)' if e['to'] == 'wealthykabir@gmail.com' else 'FROM Kabir’s seat (never reached a lead)'
    mail_rows.append([
        (e.get('createdAt') or '')[:10], direction, e['to'], e['subject'],
        e['status'], e.get('openCount') or 0, e['body'],
    ])
to_a_lead = sum(1 for e in his if e['to'] not in ('ceo@businesshustle.co.za', 'wealthykabir@gmail.com'))

plan_rows = [
    ['2026-12-06 (Sat)', 'Polish and send the Cape Town Day Tours intro from Kabir’s seat — replace “[add name]” with the owner’s name, keep the 10-minute ask, link the booking door', 'Email — info@capetowndaytours.co.za (the only lead with an address)', 'HQ (draft ready in the lane)', 'Reply or call booked'],
    ['2026-12-06 (Sat)', 'WhatsApp all 3 phone-first TikTok leads with the one-liner + booking link. 077 number first verify on WhatsApp (077 can be Uganda code — the note warns to treat it carefully)', 'WhatsApp — Mobile-Mechanics 256 (0774575979), Mvelo shisanyama (0733601312), Plumber cmboya (0769009954)', 'HQ dialer or Kabir', '3 conversations opened'],
    ['2026-12-06 to 12-07', 'Draft the 10 forum replies in Kabir’s AI co-founder so he can post/DM as himself today — the lane’s design forbids automation here (public posts, POPIA-clean, personal voice)', 'Reddit r/askSouthAfrica, r/PersonalFinanceZA, r/south_africa, MyBroadband, one Facebook group', 'Kabir (posts), HQ (drafts)', '2–3 conversations opened'],
    ['2026-12-08 (Mon)', 'Follow up Cape Town Day Tours if silent — call the number on their website', 'Phone — Cape Town Day Tours', 'HQ', 'Call held'],
    ['2026-12-09 to 12-10', 'Every warm reply gets specific slots and the in-app booking link so the meeting confirms itself on the calendar', 'All live conversations', 'Kabir', 'Meeting proposed + confirmed'],
    ['2026-12-11 (Thu)', 'If still nothing: the boss phones Kabir personally with the honest story (promise vs delivered) and the fix — he last logged in 2026-11-26 and the plan is PAST_DUE', 'Phone — Kabir +27 (on file at HQ)', 'Boss', 'Member aligned or truthfully briefed'],
    ['2026-12-12 (Fri)', 'Check-in: meeting confirmed or not, Kabir hears the truth and the next wave (contactable leads only)', '—', 'Boss + Kabir', 'Decision recorded'],
]

audit_rows = [
    ['What the 2026-11-04 mail promised Kabir', '“10 hand-picked leads… Names like Cape Town Day Tours, Wanderer Tours & Travel, Event Affairs are already waiting in stage New”', 'FAIL', 'The pool holds 14 leads today; only Cape Town Day Tours is from that wave. Wanderer Tours & Travel and Event Affairs are not in his pool.'],
    ['Same mail: “Every lead carries at least one working channel”', 'Email, phone, website or active social page per lead', 'FAIL', '11 of 14 leads have no email; 10 of 14 have neither email nor phone (anonymous forum posts). Only 1 lead is emailable.'],
    ['Done-for-you campaign promise (wave 1 loaded 2026-11-30)', 'HQ feeds the pipeline, outreach happens, meetings follow', 'FAIL', 'Zero emails have ever been sent to any of his leads. The only outreach artefact is an unsent intro draft addressed to the boss, still carrying “[add name]” placeholders.'],
    ['Leads contacted', '1 of 14 (Cape Town Day Tours, stage CONTACTED)', 'PART', 'Stage was set without a logged send: no EmailLog row, no email address used. Likely manual/phone. The other 13 are untouched.'],
    ['Meetings', 'Boss order: a meeting from the leads before 2026-12-12', 'FAIL', '0 proposed, 0 confirmed. The two meetings on the board for his name are DECLINED QA test probes (2026-12-03/04), not prospects.'],
    ['The member’s own money and time', 'Plan Operator R199/mo; R200 Yoco top-up on 2026-11-26', 'AT RISK', 'Subscription PAST_DUE since 2026-11-23. Wallet holds R6,381 credit (R6,000 team credit) with 1 lead reveal ever (R18 spent since joining 2026-10-19).'],
]

summary_rows = [
    ['Member', 'Kabir Singh — wealthykabir@gmail.com — “Sanlam”, Pietermaritzburg (financial adviser)'],
    ['Joined / plan', '2026-10-19 — Operator (HUSTLER) R199/mo — PAST_DUE since 2026-11-23 renewal'],
    ['Money in', 'R200 Yoco top-up on 2026-11-26; wallet now R6,381 credit (R6,000 = team/DFU credit), R18 ever spent (1 lead reveal)'],
    ['Leads on his desk', '14 total — 13 NEW, 1 CONTACTED (2026-11-30 wave: 10 forum posts; 2026-12-06 wave: 3 phone-first TikTok leads; 2026-11-04: 1 email lead)'],
    ['Q: Have they been contacted?', '1 of 14 (Cape Town Day Tours, no logged send). Zero automated outreach has ever run in his lane.'],
    ['Q: What was the content of the emails?', 'No email exists to any lead. His lane holds 2 mails: the house “Your Avenzara project is live: 10 hand-picked outdoor leads” (to him, opened 4×) and an unsent intro draft to the boss with “[add name]” placeholders. Full texts on the Emails sheet.'],
    ['Q: Meeting before 2026-12-12?', '0 proposed / 0 confirmed today. Reachable inventory: 1 emailable lead + 3 WhatsApp/call leads. A meeting is still possible — only through the Plan sheet, starting today.'],
    ['Verdict', 'The boss’s instinct is right: the written promise (10 leads, every one reachable) cannot be kept as is. 11 of 14 leads are public posts with no contact channel — the engine cannot touch them, by design. Fix the wave: load contactable leads (the TikTok wave is the right shape), then the DFU promise holds.'],
]

# ---------------------------------------------------------------- build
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
        # wrap long text cells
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
    # accent the verdict/reachability column (semantic colors only)
    if accent_col:
        aci = 2 + headers.index(accent_col)
        for i, row in enumerate(data):
            c = ws.cell(row=5 + i, column=aci)
            v = str(c.value or '')
            if v.startswith('FAIL') or v.startswith('NO CONTACT'):
                c.font = Font(name=FONT_NAME, size=11, color=ACCENT_NEGATIVE)
            elif v.startswith('PART') or v.startswith('phone') or v.startswith('AT RISK'):
                c.font = Font(name=FONT_NAME, size=11, color=ACCENT_WARNING)
            elif v.startswith('email') or v.startswith('PASS'):
                c.font = Font(name=FONT_NAME, size=11, color=ACCENT_POSITIVE)
    return 5 + len(data)

# -- Summary
ws = wb.active
ws.title = 'Summary'
end = build_sheet(ws, 'Kabir — lead & outreach audit (prod, pulled 2026-12-06)',
                  ['Question', 'Answer'], summary_rows, widths=[34, 118])

# -- Leads
ws2 = wb.create_sheet('Leads')
h2 = ['Company / lead', 'Contact', 'Email', 'Phone', 'City', 'Industry', 'Stage',
      'Loaded', 'Reachable by', 'Evidence trail (from the lead’s note)']
build_sheet(ws2, f'Kabir’s leads — all {TOTAL}, newest first (stage counts: 13 NEW / 1 CONTACTED)',
            h2, newest_first, widths=[30, 14, 24, 13, 12, 20, 11, 11, 16, 60],
            accent_col='Reachable by')

# -- Emails
ws3 = wb.create_sheet('Emails')
h3 = ['Date', 'Direction', 'To', 'Subject', 'Status', 'Opens', 'Full body (verbatim from the platform mail archive)']
build_sheet(ws3, 'Emails in Kabir’s lane — every row, verbatim (zero emails to any lead)',
            h3, mail_rows, widths=[11, 24, 26, 34, 9, 7, 90],
            total_label=[' Emails sent to a lead: 0', 'Both rows are house↔member mail; no lead ever received an email.'])

# -- Plan to Dec 12
ws4 = wb.create_sheet('Plan to Dec 12')
h4 = ['When', 'Action', 'Lead / channel', 'Owner', 'Target']
build_sheet(ws4, 'Getting Kabir a meeting before Friday 2026-12-12 — dated actions',
            h4, plan_rows, widths=[16, 62, 40, 22, 22])

# -- Audit (promise vs reality)
ws5 = wb.create_sheet('Promise audit')
h5 = ['The promise', 'As written / ordered', 'Verdict', 'What the database shows on 2026-12-06']
build_sheet(ws5, 'Promise vs delivered — every line checked against prod data',
            h5, audit_rows, widths=[30, 44, 10, 78], accent_col='Verdict')

# -- Review (cross-checks, live formulas)
ws6 = wb.create_sheet('Review')
ws6.sheet_properties.tabColor = 'FFC000'
checks = [
    ['Check', 'Expected', 'Actual', 'Status'],
    ['Lead rows on Leads sheet', TOTAL, f"=COUNTA(Leads!B5:B{4 + len(newest_first)})", '=IF(B2=C2,"PASS","FAIL")'],
    ['CONTACTED count', BY_STAGE.get('CONTACTED', 0), f'=COUNTIF(Leads!H5:H{4 + len(newest_first)},"CONTACTED")', '=IF(B3=C3,"PASS","FAIL")'],
    ['NEW count', BY_STAGE.get('NEW', 0), f'=COUNTIF(Leads!H5:H{4 + len(newest_first)},"NEW")', '=IF(B4=C4,"PASS","FAIL")'],
    ['Email rows in his lane', len(mail_rows), f"=COUNTA(Emails!E5:E{4 + len(mail_rows)})", '=IF(B5=C5,"PASS","FAIL")'],
    ['Emails addressed to a lead', 0, to_a_lead, '=IF(B6=C6,"PASS","FAIL")'],
    ['Plan actions dated on/before 2026-12-12', len(plan_rows), f"=COUNTA('Plan to Dec 12'!B5:B{4 + len(plan_rows)})", '=IF(B7=C7,"PASS","FAIL")'],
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
print('leads:', len(newest_first), '| mail rows:', len(mail_rows), '| to_a_lead:', to_a_lead, '| plan:', len(plan_rows))
