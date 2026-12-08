#!/usr/bin/env python3
"""Founding 100 campaign math — every number that goes in the plan doc, checked here."""
M = 100  # cents to rands helper
def r(c): return c / 100

# Product economics (from src/lib/plans.ts, levels.ts, config.ts, corporate.ts — real constants)
OP_M, BOSS_M = 19900, 49900          # monthly launch prices
OP_A, BOSS_A = 199000, 499000        # annual (10 months, 2 free)
GROWTH_PACK = 150000                 # R1,500 topup pack (+10% credit)
REF_SIGNUP, REF_PAID = 1000, 5000    # referrer rewards
WELCOME_DIRECT, WELCOME_REF = 9900, 12000
CORP_WELCOME = 55000                 # corporate door R550 = 5 managed leads
MANAGED_LEAD, STRATEGIST_SHARE = 11000, 5000

print("=== CAC: referral vs paid ads ===")
ref_cac = REF_SIGNUP + REF_PAID
print(f"Referral cost per PAYING member: R{r(ref_cac)} (R10 signup + R50 subscribed, paid in credit, only on conversion)")
for cac in (250, 400, 800):
    conv_needed = cac / r(OP_M)
    print(f"Paid ads at R{cac} CAC vs R199 Operator: payback {conv_needed:.1f} months; referral pays back month 1 and costs {cac / r(ref_cac):.0f}x less")

print("\n=== Lane A: Founding 100 monthly mix (month-1 cash) ===")
op70, boss30 = 70 * OP_M, 30 * BOSS_M
print(f"70 Operator x R199  = R{r(op70):,.0f}")
print(f"30 Boss    x R499   = R{r(boss30):,.0f}")
print(f"Total month-1 cash  = R{r(op70 + boss30):,.0f}  (MRR baseline R{r(op70 + boss30):,.0f})")

print("\n=== Lane B: annual founding memberships (cash lumps) ===")
for n, price, name in ((6, BOSS_A, 'Boss annual x6'), (15, OP_A, 'Operator annual x15'),
                       (3, BOSS_A, 'Boss annual x3'), (7, OP_A, 'Operator annual x7')):
    print(f"{name:20s} = R{r(n * price):,.0f}")
mix = 3 * BOSS_A + 7 * OP_A + 8 * OP_M
print(f"Mix: 3 Boss-yr + 7 Op-yr + 8 Op-mo = R{r(mix):,.0f}")

print("\n=== Lane C: topup packs ===")
print(f"20 x Growth R1,500 (+10% credit) = R{r(20 * GROWTH_PACK):,.0f}")

print("\n=== Blended realistic target ===")
# 40 monthly subs + 6 annuals + 6 packs
blend = 30 * OP_M + 10 * BOSS_M + 2 * OP_A + 4 * OP_A + 2 * BOSS_A + 6 * GROWTH_PACK
print(f"30 Op-mo + 10 Boss-mo + 2 Op-yr + 4 Op-yr? recalc:")
blend2 = 30 * OP_M + 10 * BOSS_M + 2 * OP_A + 2 * BOSS_A + 3 * GROWTH_PACK
print(f"30 Op-mo(R{r(30*OP_M):,.0f}) + 10 Boss-mo(R{r(10*BOSS_M):,.0f}) + 2 Op-yr(R{r(2*OP_A):,.0f}) + 2 Boss-yr(R{r(2*BOSS_A):,.0f}) + 3 packs(R{r(3*GROWTH_PACK):,.0f}) = R{r(blend2):,.0f}")

print("\n=== What the ambassadors earn (cost, in credit) ===")
sub100 = 100 * (REF_SIGNUP + REF_PAID)
print(f"100 founding members via referrals: R{r(sub100):,.0f} reward credit paid out (only on conversion)")
print(f"Founding ladder bonuses (est): 3x R150 + 5x R300 + 2x R750 = R{r(3*150000 + 5*300000 + 2*750000):,.0f}")
print(f"Total referral cost at full success: ~R{r(sub100 + 3*150000 + 5*300000 + 2*750000):,.0f} vs paid-ads equivalent R{100*400:,.0f}")

print("\n=== Signup required per day ===")
print(f"100 members / 30 days = {100/30:.1f}/day; each real member sharing to ~400 WhatsApp contacts at 2% join = {100/ (73*0.02*400/100):.0f} members from {73} sharers")

print("\n=== Door lane (second engine) ===")
print(f"2 doors x 10 corporate clients = 20 corporate accounts, R{r(20*CORP_WELCOME):,.0f} welcome credit granted")
print(f"When they pull managed leads: R{r(MANAGED_LEAD)}/lead revenue, R{r(STRATEGIST_SHARE)} to the door owner per lead")
