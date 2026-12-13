# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
_(none yet)_

## Never do
_(none yet)_

## Product decisions
- 2026-12-13 · Sales are on: Stripe test products/prices exist for all 5 tiers (plus $9/mo, plus-annual $90/yr, pro $19/mo, pro-annual $200/yr, pack-20 $6 one-time, tagged with this site's shipsite_project_id prj_9182ff01-f5a), checkou — why: Supersedes the 2026-12-12 free-first decision: the owner connected the payment platform, Google sign-in and the domain; run_build_check passed with checkout links (data-shipsite-checkout) on every tier and data-shipsite-google-login in the header. (from run_e9d1820c-a8f)
- 2026-12-12 · Free-first build: owner payment keys are absent and the pricing contract has publicSalesAllowed=false, so there are no checkout controls, no pay products and no webhook; pricing/contact copy says buying opens soon. — why: QA holds "no checkout control when keys do not exist"; /api/pay/status reports keysBound:false and the site never shows a buy button until the owner adds live keys. (from run_685fdc38-444)

## Open issues
- 2026-12-13 · Production PAYMENT_SECRET_KEY live value is in pending Worker version 36d4e0c7-1a0a (versions secret put, 2026-12-13); serving checkout answers mode:test until the next release deploys it. Live webhook we_1Um98gR6sy70qZN — why: wrangler secret put is refused while undeployed versions exist; the task forbids deploying. The next production release carries the live key and turns /api/pay/status to mode:live. (from run_149f4ca3-f22)
- 2026-12-13 · QA keeps finding: site-outcome:checkout-manage-missing: the site sells a subscription and its pricing page offers no way to manage or cancel it, on the page or in its menus (a control marked data-shipsite-billing-portal  — why: it blocked 2 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 2×] (from run_4acd012a-268-infra-qa)
- 2026-12-12 · Every verify_live run reports "platform sample correction needed: no verified positive upload for Garment photo (keeps the prints)" — expected note, not a failure; the run still passes. — why: QA's own sample file for the Garment photo slot is not verifiable as a positive upload by its script; it keeps the tool prints and marks the step not measured. (from run_685fdc38-444)

## Lessons
- 2026-12-13 · Production already fetched all five live Stripe products despite reporting test: the old status regex missed restricted live keys. Release the corrected status handler before rechecking; don't rotate secrets for this sym — why: Corrected handler returned live with identical products and preview returned test with distinct products. (from run_95862741-8f6)
- 2026-12-13 · On production Worker ai-clothes-swap (versions-API), `wrangler secret put` reports success but changes no serving version — use `wrangler versions secret put --name …` piped; it creates a pending version that goes live w — why: 2026-12-13 live-payments run: two plain secret puts printed Success but /api/pay/status stayed mode:test (versions list unchanged); versions secret put created b01bde9f/d32c4e46 and is the sanctioned fix. (from run_979e2bac-d36)
- 2026-12-12 · The contact form rate-limits 3 messages per email per 10 minutes (backend/api.mjs); test scripts must post from a unique address like verify-<timestamp>@example.com and check the stored row, not just the 200. — why: A second run from the same test address fails with "too many messages" and reads as a broken form. (from run_685fdc38-444)
- 2026-12-12 · Playwright ≥1.42 refuses to click buttons with aria-disabled="true"; checks/verify-live.mjs must force-click them — the tool's not-ready start button correctly uses aria-disabled (never the disabled attribute) so a press — why: verify-live spent a round failing on "element is not visible/clickable" for button.tryon-start before the force-click fix. (from run_685fdc38-444)
