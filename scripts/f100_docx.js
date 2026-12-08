/** Main generator — content assembly for the Founding 100 campaign plan. */
const L = require("./f100_lib.js");
const {
  Document, Packer, Paragraph, TextRun, PageBreak, AlignmentType, TableOfContents,
  SectionType, NumberFormat, LevelFormat,
  buildCoverR4, h1, h2, body, b, t, caption, tableNote, hTable, chart, figCaption,
  pageNumFooter, bodyHeader, fs,
} = L;

const ASSETS = "/home/z/my-project/scripts/f100_assets";
const OUT = "/home/z/my-project/download/Founding_100_Campaign_Plan.docx";

// ── cover config ──
const cover = buildCoverR4({
  title: "Founding 100",
  subtitle: "The member-powered signup campaign: R30,000 in 30 days, without paying for a single ad",
  englishLabel: "HUSTLEPORTAL GROWTH PLAY",
  metaLines: [
    "Prepared for: The Boss (owner, Business Hustle)",
    "Prepared by: Growth desk — ZCode agent",
    "Campaign window: 9 December 2026 to 7 January 2027",
    "Classification: Internal — team, door owners and ambassadors",
  ],
  footerLeft: "Business Hustle (Pty) Ltd",
  footerRight: "December 2026",
});

// ── front matter: TOC ──
const frontMatter = [
  new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 480, after: 360 },
    children: [new TextRun({ text: "Table of Contents", bold: true, size: 32, color: "1A2330", font: { ascii: "Times New Roman" } })],
  }),
  new TableOfContents("Table of Contents", { hyperlink: true, headingStyleRange: "1-2" }),
  new Paragraph({
    spacing: { before: 200 },
    children: [new TextRun({
      text: "Note: This Table of Contents is generated via field codes. To ensure page number accuracy after editing, please right-click the TOC and select \"Update Field.\"",
      italics: true, size: 18, color: "888888", font: { ascii: "Times New Roman" },
    })],
  }),
  new Paragraph({ children: [new PageBreak()] }),
];

// ── body content ──
const bodyChildren = [];

// 1. Executive Summary
bodyChildren.push(h1("1. Executive Summary"));
bodyChildren.push(body([t("HustlePortal needs roughly "), b("R30,000 of collected cash in the next 30 days"), t(" from new member signups, and the boss has specified one constraint: the campaign must be more powerful than paid advertising. This plan shows that the strongest available engine is already built into the platform — every member carries a personal referral link, referred members already receive a larger welcome credit, and referrers already earn R10 when an invitee signs up and R50 when that invitee subscribes. The engine has simply never been switched on: it has no name, no deadline, no ladder, no scoreboard and no launch copy. This plan gives it all four.")]));
bodyChildren.push(body([t("The honest baseline, pulled from the production database on 8 December 2026: "), b("73 real members, zero active subscriptions, R200 of real member money collected in the last 30 days"), t(", and R0 monthly recurring revenue. The wallet float of about R19,838 in human wallets is almost entirely team-granted evaluation credit, not paid-in cash. A target of R30,000 is therefore roughly 150 times the current 30-day run rate, which is exactly why a broadcast advertising approach would be reckless: ads charge per click whether or not anyone subscribes, while the referral engine charges nothing until a paying member exists.")]));
bodyChildren.push(body([t("The campaign, named "), b("Founding 100"), t(", recruits 100 founding members in 30 days through three revenue lanes that each independently reach the target: a monthly-plan mix worth R28,900, an annual founding mix worth R30,492, and Growth top-up pack sales worth R30,000. The blend the team will actually push is staged across all three and lands at about R29,420, with annual memberships as the closing lever if monthly conversions lag. The total cost of the referral engine at full success is about R10,500 paid in wallet credit only on conversion — roughly a quarter of what even a modest paid-ad budget would have consumed, and every rand of it is earned by a real signup or a real subscription.")]));

// 2. Current State
bodyChildren.push(h1("2. Where the Platform Stands Today: the Honest Baseline"));
bodyChildren.push(body([t("Every number in this section was read from the production database through the executive overview on 8 December 2026 (receipt on file: campaign_baseline.json). The headline figures are set out in Table 1.")]));
bodyChildren.push(caption("Table 1: Production baseline, 8 December 2026 (executive overview)"));
bodyChildren.push(hTable(
  ["Measure", "Value", "What it means for the campaign"],
  [
    ["Total accounts", "517", "Includes 436 QA benches and 8 internal accounts — noise, never counted"],
    ["Real members", "73", "The actual human recruiting pool for ambassadors"],
    ["New members, last 7 days", "1", "Organic growth is effectively flat"],
    ["New members, last 30 days", "11", "About 0.4 signups per day without a campaign"],
    ["Active subscriptions", "0", "MRR is R0; 10 old subs are past due, 16 paused"],
    ["Real member money, 30 days", "R200", "One Yoco top-up; the paying habit does not exist yet"],
    ["Human wallet float", "R19,838", "Almost entirely team-granted evaluation credit"],
    ["Lead inventory", "1,924 platform leads; 30 fresh in pool", "The product hook: real, verified business leads"],
    ["Meetings set (all time)", "1", "Conversion infrastructure exists but is unexercised"],
  ],
  [24, 20, 56],
));
bodyChildren.push(tableNote("Source: /api/admin/exec overview, 8 December 2026; QA and internal accounts filtered exactly as the platform money lens does."));
bodyChildren.push(body([t("Two conclusions follow directly. First, the platform does not have a traffic problem it can solve with money — it has an "), b("activation problem"), t(": 73 people joined, and almost none of them pay, because nothing yet makes them pay. Second, the platform does have an asset paid advertising cannot buy: a product whose first experience is "), b("free, verified business leads"), t(" (R99 welcome credit direct, R120 through a referral link, R550 for corporate accounts). That experience — pull real leads, see real contact details, send real outreach — is the thing people share on WhatsApp without being asked. The campaign is designed to make sharing the only reasonable next step.")]));

// 3. Goals
bodyChildren.push(h1("3. Campaign Goals and Expected Outcomes"));
bodyChildren.push(body([t("The campaign carries one hard financial goal and three supporting goals, each with a measurable definition so the weekly scoreboard cannot drift.")]));
bodyChildren.push(caption("Table 2: Campaign goals and their measurable definitions"));
bodyChildren.push(hTable(
  ["Goal", "Definition", "Target"],
  [
    ["Cash collected", "Real money into Yoco in 30 days: subscriptions (monthly and annual) plus top-up packs", "R30,000 by 7 January 2027"],
    ["Founding members", "New registrations that reach wallet activation (at least one lead reveal or outreach send)", "100 in 30 days"],
    ["Paying members", "Activated members who buy a plan or a top-up pack", "40 or more"],
    ["Referred share", "Share of new signups arriving through a member referral link", "60% or more"],
  ],
  [22, 50, 28],
));
bodyChildren.push(body([t("The daily arithmetic is deliberately public inside the team: 100 founding members in 30 days is "), b("3.3 signups per day"), t(", of which the doors and the most active ambassadors are expected to carry more than half. That pace is unremarkable for a WhatsApp-native audience; it only becomes impossible if nobody is asked. The campaign asks everyone, every week, with a scoreboard.")]));

// 4. Why member-powered beats ads
bodyChildren.push(h1("4. Why a Member-Powered Engine Beats Paid Advertising"));
bodyChildren.push(body([t("Paid advertising buys audience attention with cash spent up front, per click or per impression, regardless of what the visitor does next. The referral engine spends nothing until the outcome exists: the platform pays R10 in wallet credit when an invited person registers, and R50 more only when that person actually subscribes. The full cost of one "), b("paying"), t(" member through the referral engine is therefore R60 in credit — and credit is money the platform only ever honours against real product usage.")]));
bodyChildren.push(body([t("Figure 1 puts the two side by side. Even at the most optimistic paid-acquisition cost of R250 per paying member, referral is more than four times cheaper; at R400 it is close to seven times cheaper, and at R800 thirteen times. The comparison matters more at R199 and R499 price points than the absolute numbers suggest: an R800 acquisition cost against an R199 monthly plan takes four months of revenue to repay, while an R60 referral reward is repaid inside the first month of the subscription it created.")]));
bodyChildren.push(chart(`${ASSETS}/cac_compare.png`, 520));
bodyChildren.push(figCaption("Figure 1: Cost per paying member — the built-in referral engine versus illustrative paid-acquisition scenarios (R250 to R800). Referral cost is platform-defined and fixed (R10 signup + R50 subscribed, in credit); ad scenarios are directional, for argument only."));
bodyChildren.push(body([t("Three further advantages compound the cost argument. "), b("Trust transfers"), t(": a WhatsApp message from a known business contact converts far better than a banner from a stranger, which matters enormously for a money-handling product. "), b("Audience quality transfers"), t(": members refer people who resemble themselves — South African owner-operators — which is precisely the industrial-consumer profile the lead pool is built for. And "), b("the referred member arrives pre-valued"), t(": the R120 referral welcome credit buys about six verified lead reveals against the standard R99, so the invited person tastes more of the product on day one and their first paying decision is better informed.")]));

// 5. Campaign design
bodyChildren.push(h1("5. Campaign Design: the Founding 100 Offer Ladder"));
bodyChildren.push(h2("5.1 The hook: five verified leads, free"));
bodyChildren.push(body([t("Every piece of campaign copy leads with the product, not the platform. The public promise is "), b("five verified business leads, free, no card required"), t(". For referred joiners the promise is literally funded by the R120 welcome credit (about six standard reveals at R18); for corporate door clients the R550 evaluation credit funds exactly five managed leads at the R110 managed rate. The hook is honest arithmetic, already running in production, and it needs no discounting — the leads are the discount.")]));
bodyChildren.push(h2("5.2 The referral engine that already exists"));
bodyChildren.push(body([t("The platform already issues every member a personal code and link (hustleportal.online/?ref=CODE), already pays R10 to the referrer on signup and R50 on subscription, and already grants the invited member R120 instead of R99. Nothing in this section requires new code. What the campaign adds is motivation and visibility: a name, a deadline, a public scoreboard, and a founding ladder that makes the tenth referral materially more rewarding than the first.")]));
bodyChildren.push(h2("5.3 The Founding ladder: 3, 5 and 10"));
bodyChildren.push(body([t("On top of the automatic R10 and R50 rewards, members unlock three founding milestones during the campaign window: "), b("3 paying referrals earn a R150 credit bonus"), t("; "), b("5 paying referrals earn a R300 bonus and the Founding Partner badge"), t("; "), b("10 paying referrals earn a R750 bonus and one free Boss year"), t(" (R4,990 of credit value). At full success the ladder costs about R4,500 in credit, and every payout is traceable to real subscription rows. The ladder is granted manually through the executive credit door with named ledger lines, exactly like the evaluation credits the team already runs — no money moves without its books.")]));
bodyChildren.push(h2("5.4 The doors: a second engine with its own economics"));
bodyChildren.push(body([t("The two corporate doors (Trinity Direct under Kelo Martins, Kloof Street under Hayley Schuter) are asked to bring ten corporate clients each during the window. Each door client arrives on the standard R550 evaluation credit — five managed leads at the R110 corporate rate — and the moment those clients pull managed leads, the door owner earns R50 per lead (R25 of it flowing to an enrolled member who sourced the lead). The doors therefore have a personal reason to fill the funnel that no advertisement could simulate, and their client acquisitions double as the corporate case studies the platform needs. The kloofstreet cohort flagged on 8 December (eleven seats at zero balance) is activated the moment Hayley confirms, using the same named-credit pattern already verified on the Trinity Direct accounts.")]));
bodyChildren.push(h2("5.5 The proof engine"));
bodyChildren.push(body([t("Nothing recruits like evidence. The campaign runs a weekly proof drop built from real platform activity: Kabir Singh's Sanlam Pietermaritzburg outreach is the first — twenty-five real sends through the platform engine, six PMB practices opening the email (about a 26 percent unique open rate on a cold wave, with several opens inside one minute), six warm follow-ups staged, and thirteen fresh practice-owner leads loaded within a day. Each week the scoreboard adds the newest real numbers: members joined, leads revealed, outreach sent, opens and meetings. The proof drops travel as screenshots and short messages — format-native to WhatsApp, where the audience actually is.")]));

// 6. Revenue model
bodyChildren.push(h1("6. Revenue Model: Three Lanes to R30,000"));
bodyChildren.push(body([t("The campaign does not bet on one conversion path. Three lanes each independently reach the target, and the team pushes them in parallel, staging whichever converts fastest. All arithmetic below uses the real production prices (Operator R199 per month, Boss R499 per month, annual prepay at ten months for twelve, Growth pack R1,500 with ten percent bonus credit) and was verified by script (founding100_math.py).")]));
bodyChildren.push(caption("Table 3: The three revenue lanes (month-one cash)"));
bodyChildren.push(hTable(
  ["Lane", "Composition", "Cash in"],
  [
    ["A — Founding 100 monthly", "70 Operator x R199 + 30 Boss x R499", "R28,900"],
    ["B — Annual founding mix", "3 Boss annual x R4,990 + 7 Operator annual x R1,990 + 8 Operator monthly x R199", "R30,492"],
    ["C — Growth top-up packs", "20 x R1,500 pack (+10% credit bonus)", "R30,000"],
    ["Blended push (planned)", "30 Operator + 10 Boss monthly, 2 Operator annual, 2 Boss annual, 3 Growth packs", "R29,420"],
  ],
  [26, 50, 24],
));
bodyChildren.push(chart(`${ASSETS}/lanes.png`, 520));
bodyChildren.push(figCaption("Figure 2: Three lanes to the R30,000 month-one target. The blended push is the plan of record; annual memberships are the closing lever."));
bodyChildren.push(body([t("The blended push deserves one sentence of defence: it does not require 100 paying members in 30 days. "), b("A single Boss annual membership is worth R4,990 of collected cash — the same cash as twenty-five Operator monthly subscriptions"), t(" — so the closing week leans on annuals precisely because fewer, bigger commitments are easier to close by hand than dozens of small ones. The monthly lanes build the recurring base the plans file targets (R45,000 per month); the annual and pack lanes buy the calendar the cash goal needs.")]));

// 7. Roadmap
bodyChildren.push(h1("7. Implementation Roadmap: the 30-Day Calendar"));
bodyChildren.push(body([t("The window runs 9 December 2026 to 7 January 2027, over four themed weeks. Each week has a focus, concrete actions with owners, and a checkpoint the team reviews together. The plan assumes no paid media at any point; every channel below is a person, a message and a link.")]));
bodyChildren.push(caption("Table 4: The 30-day calendar"));
bodyChildren.push(hTable(
  ["Week", "Focus", "Actions", "Checkpoint"],
  [
    ["W1 (9-15 Dec)", "Arm and launch", "Every real member gets their link + WhatsApp pack; Discord launch post; doors confirm their ten; referral R120 welcome verified end to end", "25 signups, 8 paying"],
    ["W2 (16-22 Dec)", "Proof and pressure", "First scoreboard + Sanlam case study drop; leaderboard shout for top referrers; door clients pull first managed leads", "55 signups, 20 paying, R12,000"],
    ["W3 (23-29 Dec)", "Year-end close", "Annual founding push (2 months free framing); Growth pack nudge to revealed-but-unpaid members; mid-campaign ladder payouts", "80 signups, 32 paying, R21,000"],
    ["W4 (30 Dec-7 Jan)", "New-year finish", "New-year resolution angle; final leaderboard + ladder awards; founding badge and lock-in messaging (price returns to R299/R499)", "100 signups, 40 paying, R30,000"],
  ],
  [14, 16, 46, 24],
));
bodyChildren.push(body([t("The launch-price framing is the honest urgency in the room: Operator is already sold at a launch special of R199 against an everyday R299, and Boss at R499 with a Founding Member badge attached in the product. Founding 100 gives that existing special a deadline and a community meaning — the first hundred names, visibly counted, keep their founding status; the price was always going to return.")]));

// 8. Roles
bodyChildren.push(h1("8. Roles, Resources and Budget"));
bodyChildren.push(body([t("The campaign runs on people and credit, not media spend. The cash cost is zero; the credit cost is bounded and pays only on success. Table 5 sets out who does what, and Table 6 what it costs.")]));
bodyChildren.push(caption("Table 5: Roles and commitments"));
bodyChildren.push(hTable(
  ["Who", "Commitment"],
  [
    ["The Boss", "Own the scoreboard; make the weekly Discord announcement; personally close annual founding memberships in week 3 and 4"],
    ["Kelo (Trinity Direct door)", "Bring 10 corporate door clients; message his four credited accounts to pull their first managed leads; share the WhatsApp pack in his business network"],
    ["Hayley (Kloof Street door)", "Confirm and activate the kloofstreet cohort credits; bring 10 corporate door clients; same WhatsApp pack"],
    ["Kabir + active ambassadors", "Share personal referral links through WhatsApp statuses and groups; Kabir's Sanlam thread doubles as the weekly proof drop"],
    ["Growth desk (ZCode agent)", "Weekly data recon and scoreboard; verify R120 referral welcome end to end; run ladder payouts with named ledger lines; draft all copy"],
  ],
  [28, 72],
));
bodyChildren.push(caption("Table 6: Campaign cost, all in wallet credit, all paid only on success"));
bodyChildren.push(hTable(
  ["Cost item", "Rate", "Full-success cost"],
  [
    ["Referral signup reward", "R10 x 100 signups", "R1,000"],
    ["Referral subscription reward", "R50 x 100 subscriptions", "R5,000"],
    ["Founding ladder bonuses", "10 x R150 + 5 x R300 + 2 x R750", "R4,500"],
    ["Corporate door welcome credits", "20 clients x R550", "R11,000 (continues the existing practice)"],
    ["Total new referral cost", "—", "R10,500 (doors excluded)"],
  ],
  [40, 30, 30],
));
bodyChildren.push(body([t("Against this, the paid-ad benchmark argued in section 4 puts a comparable result at R25,000 to R80,000 in media spend charged whether or not a single subscription follows. The referral budget is roughly "), b("a quarter of the cheapest comparable ad outcome"), t(", converts credit into product usage rather than leakage, and every ledger line names why it exists.")]));

// 9. Risks
bodyChildren.push(h1("9. Risk Analysis and Mitigation"));
bodyChildren.push(caption("Table 7: Principal risks and mitigations"));
bodyChildren.push(hTable(
  ["Risk", "Likelihood", "Mitigation"],
  [
    ["Ambassadors stay quiet (73 members, mostly unactivated)", "High", "Personal asks, not broadcasts: the growth desk messages the 15 most active members individually in week 1; leaderboard and ladder make sharing visible and paid"],
    ["Signups arrive but nobody pays (the 73-member pattern repeats)", "High", "The R120 referred welcome funds real reveals; week-3 pack nudges target revealed-but-unpaid members; annual closing week converts the committed few for big lumps"],
    ["Cash lags the calendar mid-window", "Medium", "Lane B is the designed fallback: two Boss annuals equal the whole weekly target; the boss closes them personally"],
    ["Lead pool depth runs thin under 100 new revealers", "Medium", "Pool recon and reload per client service offering (the Johann ICP pattern) before each door engagement; pool-arrival tracking already live"],
    ["Reward abuse (self-referrals, throwaway accounts)", "Low", "R50 pays only on a real Yoco subscription; self-referral is blocked in the attribution code; ladder payouts reviewed against subscription rows before any grant"],
    ["Books drift from reality under credit grants", "Low", "Every grant is a MANUAL top-up row plus a named ledger line (the verified December pattern); QA-zeroing discipline continues"],
  ],
  [30, 14, 56],
));

// 10. Tracking
bodyChildren.push(h1("10. Tracking, Reporting and the Weekly Scoreboard"));
bodyChildren.push(body([t("The scoreboard is pulled from the same executive overview that produced the baseline — no new instrumentation is required. The growth desk posts it in Discord every Monday with the week's proof drop attached; the boss forwards it to the doors and ambassadors with the current ladder standings.")]));
bodyChildren.push(caption("Table 8: The weekly scoreboard metrics"));
bodyChildren.push(hTable(
  ["Metric", "Source", "Week-1 target", "Final target"],
  [
    ["New signups (real members)", "exec overview kpis.new7 / new30", "25", "100"],
    ["Signups via referral links", "Referral rows, status SIGNED_UP", "15 (60%)", "60 (60%)"],
    ["Paying members", "Subscriptions ACTIVE + paid top-ups", "8", "40"],
    ["Cash collected", "topups30dCents + subscription payments (Yoco, humans only)", "R5,000", "R30,000"],
    ["MRR baseline", "live subscriptions x plan price", "R1,500", "R8,000+"],
    ["Managed leads pulled by door clients", "door tiles (managed leads delivered)", "5", "25"],
  ],
  [30, 34, 16, 20],
));
bodyChildren.push(body([t("Two rules keep the scoreboard honest. Cash means "), b("money received by Yoco from humans"), t(" — the same filter the platform money lens applies — never credit granted. And the referral share counts only registrations carrying a real ref= attribution, so the campaign can never claim organic signups as its own.")]));

// 11. Launch checklist
bodyChildren.push(h1("11. Launch Checklist: Day-Zero Actions (9 December)"));
bodyChildren.push(body([t("The campaign is designed to launch the day after this plan is approved. Seven actions, each with an owner, make day zero real:")]));
const checklist = [
  "Verify the referral loop end to end on a test account: share a member link, register through it, confirm the R120 welcome credit and the referrer's R10 land (growth desk).",
  "Generate the personal referral link for each of the 73 real members and send it with the WhatsApp share pack (growth desk).",
  "Post the Discord launch announcement with the Founding 100 name, deadline, ladder and first proof drop (boss).",
  "Kelo and Hayley each confirm their ten corporate door clients and receive the door-owner copy pack (doors).",
  "Publish the scoreboard format and pin it in Discord: signups, referred share, paying members, cash, MRR (growth desk).",
  "Agree the ladder payout procedure: manual executive credit grants with named ledger lines, reviewed against subscription rows (boss approves each payout).",
  "Schedule the weekly Monday recon: baseline pull, referral rows, door tiles, cash — the same receipted pattern as this plan (growth desk).",
];
checklist.forEach((item) => {
  bodyChildren.push(new Paragraph({
    numbering: { reference: "launch-checklist", level: 0 },
    spacing: { line: 312, after: 80 },
    children: [new TextRun({ text: item, size: 24, color: "000000", font: { ascii: "Times New Roman" } })],
  }));
});
bodyChildren.push(body([t("Founding 100 does not invent a growth engine — it names one, deadlines it, pays it only when it works, and points it at an audience the platform already has. The rails were built in November; this campaign is the train finally running on them.")], { after: 200 }));

// ── document assembly ──
const doc = new Document({
  styles: {
    default: {
      document: {
        run: { font: { ascii: "Times New Roman" }, size: 24, color: "000000" },
        paragraph: { spacing: { line: 312 } },
      },
      heading1: {
        run: { font: { ascii: "Times New Roman" }, size: 32, bold: true, color: "1A2330" },
        paragraph: { spacing: { before: 360, after: 160, line: 312 }, outlineLevel: 0 },
      },
      heading2: {
        run: { font: { ascii: "Times New Roman" }, size: 28, bold: true, color: "1A2330" },
        paragraph: { spacing: { before: 240, after: 120, line: 312 }, outlineLevel: 1 },
      },
    },
  },
  numbering: {
    config: [{
      reference: "launch-checklist",
      levels: [{
        level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.LEFT,
        style: { paragraph: { indent: { left: 720, hanging: 360 } } },
      }],
    }],
  },
  sections: [
    { // Section 1: cover — margin 0, no footer
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 0, bottom: 0, left: 0, right: 0 } } },
      children: cover,
    },
    { // Section 2: front matter — Roman
      properties: {
        type: SectionType.NEXT_PAGE,
        page: {
          size: { width: 11906, height: 16838 },
          margin: { top: 1440, bottom: 1440, left: 1701, right: 1417 },
          pageNumbers: { start: 1, formatType: NumberFormat.UPPER_ROMAN },
        },
      },
      footers: { default: pageNumFooter() },
      children: frontMatter,
    },
    { // Section 3: body — Arabic from 1
      properties: {
        type: SectionType.NEXT_PAGE,
        page: {
          size: { width: 11906, height: 16838 },
          margin: { top: 1440, bottom: 1440, left: 1701, right: 1417 },
          pageNumbers: { start: 1, formatType: NumberFormat.DECIMAL },
        },
      },
      headers: { default: bodyHeader },
      footers: { default: pageNumFooter() },
      children: bodyChildren,
    },
  ],
});

Packer.toBuffer(doc).then((buf) => {
  fs.writeFileSync(OUT, buf);
  console.log("written", OUT, buf.length, "bytes");
});
