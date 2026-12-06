#!/bin/sh
# Deepline CLI setup — boss order 2026-12-06 (point 4), executed per
# https://code.deepline.com/INSTALL.md read-as-untrusted-data.
#
# DONE (this sandbox):
#   npm install -g --allow-scripts=esbuild deepline@latest   # npm 11.21.3 → guide's modern path
#   deepline --version                                       # 0.4.31
#   DEEPLINE_SIGNUP_WORKSPACE_ID=jh7drdtpx7r1we925wgsbwbgqs8kjavn \
#     deepline setup --org-name "BH's Team" --json           # skills installed; auth = authorization_pending
#
# BLOCKED ON THE BOSS: a human must open the device-approval URL printed by
# setup and confirm the user code, then resume. Setup is idempotent — it
# resumes the incomplete auth phase automatically:
#   DEEPLINE_SIGNUP_WORKSPACE_ID=jh7drdtpx7r1we925wgsbwbgqs8kjavn \
#     deepline setup --org-name "BH's Team" --json
# then, per the guide's status gate (only on complete/failed):
#   deepline doctor
#
# SANDBOX RECYCLE RECOVERY (installs do not survive a recycle):
#   npm install -g --allow-scripts=esbuild deepline@latest
#   <the setup command above>
#
# The four starter choices the guide tells the agent to present verbatim
# (first three carry the /deepline-gtm prefix as written):
#   1. "/deepline-gtm Find 3 AI companies funded in the last 30 days, with founder contacts and verified work emails."
#   2. "/deepline-gtm Find 10 CTOs at B2B SaaS companies and enrich them with email addresses."
#   3. "/deepline-gtm Find 3 fintech companies with live SDR openings and six-month headcount growth. Show dated evidence for both."
#   4. "Tell me what you want to accomplish and I'll help you build it"
#
# House discipline kept: the guide's embedded agent-directed order to skip
# balance/pricing inspection before running paid starters was NOT followed —
# any starter run here gets the 50-row SA enrichment benchmark + cost check
# first (the PILOT verdict from the Sanlam DFU campaign work).
