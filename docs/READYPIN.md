# Readypin handoff (start here in a Readypin chat)

Readypin is a DBA of the same company as Roofline Websites. Offer: $99/month for Google Business Profile setup + management + a website, aimed at brand-new local businesses. Same repo, same server, same database; Readypin code lives in `src/readypin/` and `src/server/start.ts`.

## Owner decisions (2026-12-11)
- Name: Readypin. Domain readypin.co (owner buying). No "Google" in the brand. Footer: not affiliated with Google.
- Logo: our own dark map pin with a green check (#34a853), never Google's pin.
- Wait for Google Business Profile API approval before selling: manual setup doesn't match the "convenience" offer.
- Email-first outreach; calls optional. Start with free state new-business data (CT, CO, NY, OR, FMCSA), reinvest as it proves out. No postcards.
- "Start free" = $0 today, card saved, $99/mo starts the day Google verifies the profile. Owner keeps their profile.
- Audit email goes only after a reply, so the site is already built when the audit/start link is sent.

## Built (deployed 2026-12-11, not reachable by customers yet)
Private link `/start/<token>`: 1) pick 1 of 3 designs, "Try again" = 3 new (5 rounds/day) 2) mobile survey: confirm/fix pulled data, ask only missing, consent 3) Stripe setup-mode card save, $0 4) Google verification steps, reminders day 1/3/7, owner "Mark verified" on /owner -> first $99 charge. Details in STATUS.md "Readypin start flow". Tests: test/start.test.ts.

## Open / next
- readypin.co host routing (server treats unknown hosts as customer domains).
- Site designs for non-roofing businesses (current builder is roofing-only).
- Stripe price `readypin_monthly` (needs owner OK; run billing setup).
- `READYPIN_FROM` sender address (customer emails skipped until set).
- Google Business Profile API application (draft once domain + Google account exist), then build `src/readypin/gbp.ts`.
- Home page and audit page drafts (artifacts): home (current) https://claude.ai/artifact/D1SkZN8VuDgaX6HEpZT4g5 (older draft: LCbjV9Cm1skJ37gJdXDuAS, matches docs/readypin-drafts/home.html), audit https://claude.ai/artifact/SAJKvRcSdAVei2XHp9Pb84. Open issues: Google colors on "Google Maps" may hurt API approval; audit claims must come from real checks.
- Page drafts are also saved in docs/readypin-drafts/ (home.html, audit.html).
- Plan math and the 50-state data report: /home/user/reports/New business data 50 states.md (not in repo).

## Instant verification (build the day API access is approved)
- Code methods (SMS, phone call, email): the customer enters Google's code on our verify page; we submit it with the Verifications API (complete with PIN). Verified on the spot -> markVerified -> charge + "You're live" email in seconds.
- Other methods (video, Google-side approval): subscribe to Business Profile notifications (Cloud Pub/Sub, verification / voice-of-merchant updates) and call markVerified when the notice arrives.
- Keep the existing automatic checks (page visit, "I've done it", daily run) as the backup. Remove the owner "Confirm verified" fallback once this is on.

## Next: Readypin client dashboard (not built)
- Reuse the new shared layout (`src/server/shell.ts`) with Readypin branding (pin logo, green check) instead of Roofline.
- Cards: Google profile status (creating / verify now / live), Your website (visitors, taps to call, view link), Waiting on you (finish Google verification, new leads, payment problem). Later: Google search views and calls once the Business Profile API is approved; ads upsell card after they're live.
- Today a Readypin customer who logs in would see the Roofline-branded roofing dashboard, and login emails say Roofline. Fix both before the first Readypin customer.
- Owner side: Readypin sign-ups already appear in /owner (sidebar "Readypin sign-ups" with Mark verified). Later: Readypin revenue split from Roofline revenue in the owner cards.

## Later: ads add-on in the dashboard (idea, 2026-12-11, not built)
- Customers use the existing customer dashboard (magic-link login, installable app). It needs Readypin branding and a Readypin view (profile status, site, reviews) instead of the roofing features.
- Upsell card shown only after they're live on Google Maps: "Get more calls with Google Ads".
- Flow: pick a monthly ad budget (hard cap, deterministic) -> approve terms (they pay Google directly; we charge a management fee, price TBD by owner) -> they add their card on Google's billing page -> we create and run the campaign via the Google Ads API under a Readypin manager account.
- Ongoing automation: daily rule-based tuning (pause waste, negative keywords, shift budget), AI-drafted ads checked against policy, monthly report (calls, clicks, cost per call) in the dashboard. Never exceed the approved budget; never simulate results.
- Needs: Google Ads API developer token, manager account, owner-approved fee. Google Guaranteed (Local Services) needs the owner's own background check and documents.

## Shared rules
Same as CLAUDE.md: never simulate sends/charges/consent/verification, never invent facts or reviews, secrets only via the credential store, purchases and price changes need owner approval, run npm test + npm run check before committing.

## Reply with the code (built 2026-12-12, mocked only)
Customers can reply to our text or email with Google's code instead of opening the page. See STATUS.md for routes and env. To go live: buy a Readypin Twilio number (owner approval), register A2P, point its inbound webhook at `/hooks/readypin-sms?token=...`; set up a Readypin inbound address in Resend pointing at `/hooks/readypin-inbox`.

## Google profile score (built in the Roofline chat 2026-12-12, deployed)
Free check at `/score`, report `/score/<token>` (also the audit for businesses that already have a Google profile), Google score section on Roofline audits, nightly `googleScores` step. Code: `src/research/gscore.ts`, `src/server/score.ts`, `migrations/040_gscores.sql`, `test/gscore.test.ts`. Details in STATUS.md. Next: existing-profile onboarding (manager access, needs API approval), keyword data vendor (needs owner OK), automatic tune-ups.

## Prospect sources: free only for now (owner 2026-12-14, measured 2026-12-14)
- National context: ~535k US business applications/month (Census BFS, Sept 2026); ~30% in local-service sectors (construction 23, admin/support 56, other services 81, health/social 62) = ~160k/month. Not a list: no names or contacts. Trucking (FMCSA) dropped: not a local service business.
- Connecticut Business Registry (data.ct.gov `n7gp-d28j`, free, daily): ~4,500 new registrations/month, nearly all with `business_email_address` (mostly the owner's own Gmail/Yahoo) and a NAICS code. Service NAICS (23, 5617, 81, 621, 623, 6241, 6244), active, with email: ~1,170/month; ~910 with a CT address and not a registered-agent email. Sample of 40: 37 not found on Google (92%). So ~840 emailable prospects/month, free.
- Washington L&I contractor licenses (data.wa.gov `m8qx-ubtq`, free): ~480 new contractor licenses/month with a phone number (no email). Phone only: cold calls, not texts (no consent).
- Oregon and Colorado new-business datasets: name + address only, no phone/email.
- Checking "not on Google" costs ~0.3¢ per business (Places autocomplete).
