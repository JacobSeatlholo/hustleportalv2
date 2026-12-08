#!/usr/bin/env python3
"""Two charts for the Founding 100 campaign plan (English labels).
GO-1 palette: accent D4875A on white body pages; grey B0B0B0 for non-emphasis."""
import matplotlib
matplotlib.use("Agg")
import matplotlib.font_manager as fm
fm.fontManager.addfont('/usr/share/fonts/truetype/chinese/NotoSansSC-Regular.ttf')
fm.fontManager.addfont('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf')
import matplotlib.pyplot as plt
plt.rcParams['font.sans-serif'] = ['Noto Sans SC', 'DejaVu Sans']
plt.rcParams['axes.unicode_minus'] = False

ACCENT, GREY, DARK = "#D4875A", "#B0B0B0", "#1A2330"
OUT = "/home/z/my-project/scripts/f100_assets"

# ── Chart 1: cost per paying member — referral vs paid-ad scenarios ──
fig, ax = plt.subplots(figsize=(10, 5.5), constrained_layout=True)
labels = ["Referral engine\n(pays only on conversion)", "Paid ads — low scenario\n(pays per click/impression)",
          "Paid ads — mid scenario", "Paid ads — high scenario"]
vals = [60, 250, 400, 800]
colors = [ACCENT, GREY, GREY, GREY]
bars = ax.barh(labels[::-1], vals[::-1], color=colors[::-1], height=0.62)
for b, v in zip(bars, vals[::-1]):
    ax.text(b.get_width() + 14, b.get_y() + b.get_height() / 2, f"R{v}",
            va="center", ha="left", fontsize=13, color=DARK, fontweight="bold")
ax.set_xlim(0, 920)
ax.set_xlabel("Platform cost per PAYING member (rand)", fontsize=12)
ax.set_title("What it costs to gain one paying member", fontsize=15, color=DARK, fontweight="bold", pad=14)
ax.grid(True, axis="x", alpha=0.3)
ax.spines[["top", "right"]].set_visible(False)
ax.tick_params(labelsize=11)
plt.savefig(f"{OUT}/cac_compare.png", dpi=200)
plt.close(fig)

# ── Chart 2: the three revenue lanes vs the R30,000 target ──
fig, ax = plt.subplots(figsize=(10, 5.5), constrained_layout=True)
lanes = ["Lane A\nFounding 100 monthly\n(70 Operator + 30 Boss)",
         "Lane B\nAnnual founding mix\n(3 Boss-yr + 7 Op-yr + 8 Op-mo)",
         "Lane C\nGrowth top-up packs\n(20 x R1,500)",
         "Blended target\n(lanes combined, staged)"]
vals = [28900, 30492, 30000, 29420]
colors2 = [GREY, GREY, GREY, ACCENT]
bars = ax.barh(lanes[::-1], vals[::-1], color=colors2[::-1], height=0.6)
for b, v in zip(bars, vals[::-1]):
    ax.text(b.get_width() + 250, b.get_y() + b.get_height() / 2, f"R{v:,.0f}",
            va="center", ha="left", fontsize=13, color=DARK, fontweight="bold")
ax.axvline(30000, color=DARK, linestyle="--", linewidth=1.4, alpha=0.75)
ax.text(30000, 3.42, " R30,000 target", fontsize=11, color=DARK, va="bottom")
ax.set_xlim(0, 36000)
ax.set_xlabel("Month-one cash collected (rand)", fontsize=12)
ax.set_title("Three lanes to the R30,000 — any one can carry the month", fontsize=15, color=DARK, fontweight="bold", pad=14)
ax.grid(True, axis="x", alpha=0.3)
ax.spines[["top", "right"]].set_visible(False)
ax.tick_params(labelsize=10.5)
plt.savefig(f"{OUT}/lanes.png", dpi=200)
plt.close(fig)

print("charts written")
