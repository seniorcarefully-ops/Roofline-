# Roofline build status

Updated 2026-11-18.

## Phase 1: Foundation (in progress)
Done and tested (`npm test`, 12 tests, local Postgres):
- Schema: prospects with separate lifecycle tracks, audits, previews, reviews, consents, suppressions, messages, jobs, exceptions, append-only events.
- Immutable niche config versions; switching the active niche preserves existing prospects' brand version.
- State machine with allowed transitions; every transition logged.
- Postgres job queue: idempotent enqueue, SKIP LOCKED claim, backoff retry, exception after max attempts.
- Locked email renderer (exact wording; refuses missing/padded findings).
- Initial-email send gate (paused, state, suppression, approved review, audit attachment, 3 verified findings, no duplicate).
- SMS consent capture with verbatim evidence; STOP suppression.

Billing (Stripe sandbox, verified with real API calls via `npm run test:stripe`):
- Three independent monthly products/prices created idempotently by lookup key ($150 / $200 / $500).
- Hosted Checkout session per service (promotion codes allowed), Customer Portal session.
- Event processing exactly once: checkout completion marks prospect purchased and cancels queued outreach jobs; subscription create/update/delete mirrored; failed payment opens an exception.
- Webhook signature verification; event polling sync works without a public URL.

## Phase 2: Research (in progress)
- Discovery (`npm run cli -- discover "<area>"`): Google Places search with niche terms, fit rules (operational, has website, roofing type, rating >= 3.5, reviews >= 5), dedupe by place id and domain. Live run, Spokane WA: 56 found, 38 stored.
- Mobile inspector (`npm run cli -- audit`): iPhone viewport, read-only. Deterministic checks with screenshot evidence: tap-to-call, estimate/quote CTA, mobile overflow/no viewport, HTTPS, broken internal links, broken Google-listing link (only when Google public DNS confirms).
- Audit v1/v2 produced false positives caused by sandbox DNS/proxy; discarded and logged. v3 results on 38 Spokane prospects: 0 reach 3 findings; Barton Roofing has 2 (verified by screenshot); 6 sites could not be checked (exceptions).
- No-website email variant approved and locked (`renderNoWebsiteEmail`); send gate uses verified Google rating/reviews instead of an audit and still requires an approved preview. Discovery now stores no-website businesses (5+ reviews) as `no_website` prospects.
- Finding: with only objective checks, few established roofers have 3 problems. Targeting/checks need a decision (see owner questions).

- Audit v4 added: stale copyright, no reviews/testimonials shown, small text, heavy page (>6 MB). Region run (Spokane + 8 nearby towns): 105 prospects (96 with sites, 9 without); 8 reached 3+ verified findings; 15 unreachable. v5 tightens the reviews check to also accept a reviews/testimonials page link (re-audit pending).

## Phase 2b: Builder and reviewer (in progress)
- Brief from a fresh Google listing lookup (name, phone, city, hours, rating, maps link). Services/service area are empty unless verified.
- One-page "ridge" template: noindex, preview-only disabled form, separate Roofline purchase bar ($150/mo) tied to prospect+version.
- Independent automated reviewer (mobile + desktop): overflow, script errors, purchase bar, name, noindex, images, tap-to-call equals verified phone, form disabled, purchase link, unsupported claims (service words allowed only if verified), rating matches listing.
- Pipeline with logged state transitions and revision cap (2) then exception.
- First real preview: Stay Dry Solutions LLC approved. Visual design is functional but too plain; design upgrade is next.

- WA L&I license enrichment (data.wa.gov, phone or exact-name match only): 50 active, 6 inactive (closed, not targeted), 16 not matched (no license claims), 33 Idaho (not yet checked). Owner first names stored for greetings.
- Redesigned "ridge" template with complete sections: hero, trust bar, services, why-us (verified facts only), live Google reviews (only if rating >= 3.5; fetched at render, not stored; attributed), how it works, service area + map + hours, FAQ, estimate form (preview-disabled), purchase bar showing $150/month.
- Preview server (`npm run serve`): unguessable token links; serves only reviewer-approved versions; noindex/no-store; /buy creates Stripe Checkout (verified 303 to checkout.stripe.com in sandbox); Stripe webhook endpoint with signature verification. Not yet hosted publicly.
- Premium template v2 (Dribbble-informed patterns, original layout): full-bleed photo hero, glass rating badge, verified stats strip (rating, reviews, WA licensed since), photo service cards, why-us split, dark reviews section, steps, area/map/hours, FAQ, photo-backed estimate CTA, floating purchase bar.
- Photo library: 31 curated Unsplash photos (hotlinked + photographer credit per Unsplash API guidelines; download endpoint triggered). Never captioned as the roofer's work. Owner/crew photos from the roofer's own site: not yet implemented.
- License "since" year stored from L&I effective date (may be a re-licensing date; can only understate).
- Reviewer now scrolls the page and waits for every image before judging.
- Open: map embed shows blank in this sandbox; verify once publicly hosted.

## Roofline stopped (owner decision 2026-12-14, over budget)
- Owner: "Stop roofline. I don't want to spend anymore." Only Readypin tools are used from now on.
- Render cron `roofline-daily` (crn-dbvrq8mi0phs73aval20) SUSPENDED 2026-12-14. No discovery, audits, AI site builds, Places/Google calls, Instantly queueing or nightly Google scores. Do not resume without owner approval. Note: the Readypin steps (readypinVerify, reminders, googleScores) lived in the same job and are paused too; give Readypin its own small job before it has customers.
- Hard spending guard (2026-12-14): every paid call (Claude, Google Places, Twilio texts and number purchases) now checks `spendGuard` first and refuses when `settings.spend_frozen` is true or that vendor's monthly allowance is used up. Migration 041 ships with spending FROZEN. This also blocks the free /score check (it shows a leave-your-details form) and AI replies, including for any existing customer. Only the owner unfreezes: `UPDATE settings SET spend_frozen = false`. Owner 2026-12-14: Readypin may keep spending. Requests to `/score` and `/start` run as Readypin and skip the freeze (the vendor's monthly allowance still applies); everything else (Roofline) stays frozen. Readypin has its own Google allowance, $50/month (`READYPIN_GOOGLE_BUDGET`, cents; owner 2026-12-14), counted only on its own searches (ledger rows tagged `readypin:`), Cost meter now uses each call's real Google price (2026-12-14): around-town grid searches ask for IDs only (Google's free tier, metered 0¢), details 2.5¢, photos 0.7¢, rank searches 3.2¢; photo links are reused for 6 hours. A new report is about 13¢ plus photos (was over-counted as ~43¢), so $50 is roughly 300+ reports. Earlier months' ledger over-counts Google spend; Google's billing page has the real figure.
- Free score bot guard (2026-12-14): hidden trap field + signed time token on the score forms (posts under 2s or with the trap filled are refused), 5 new checks per visitor per hour and 15 per day, site-wide 150 per day (`GSCORE_DAILY_MAX`). Cloudflare Turnstile not used: the connected Cloudflare token lacks Turnstile permission.
- Free score fit rule (owner 2026-12-14): only independent local service businesses and care homes get a report. Skipped before any search runs, with a polite "not a fit" message and no Google spend beyond the listing lookup: restaurants and food places, places that aren't small businesses (hospitals, schools, government, banks, supermarkets, big stores, gas stations, parks, churches, hotels, etc.), 1,000+ Google reviews, and chains (3+ listings with the same brand name within ~30 miles, one extra search). Checked live: Ezell's (food), Evergreen Hospital (type), Molly Maid and Great Clips (chain) skipped; an adult family home passes. Applies to the public /score only.
- Outreach stays paused. Web service stays up (it serves Readypin pages: /start, /score, hooks).
- Still billing until the owner cancels (owner-only): Instantly plan and the Cole/micah mailboxes, Render cron plan (suspended services may still bill on Render's plan rules), Twilio number, domains.

## Google profile score (built 2026-12-12, not deployed)
- `/score`: free public check (business name + town -> pick listing -> report). Readypin brand, "not affiliated with Google".
- Report `/score/<token>`: 0-100 score from public Google Places data only (rank position in 2 local searches, reviews vs top 3 competitors, rating, review recency, website, hours, phone, photos, category). Review replies and posts are shown as "unknown" and not scored. Searches-to-win keyword chips (typical phrasings, no search volumes). Claim form (name, email, optional mobile, consent) alerts the owner; the hands-off next step (manager access to their existing profile) needs Google API approval.
- Same report is the existing-business audit: prospects with a Google listing get one nightly (`googleScores` step, `GSCORE_NIGHTLY_MAX`, default 60; CLI `gscores`), with a "Hi <name>" greeting.
- Research animation (added 2026-12-13, not deployed, not tested against live Google): after a visitor picks their listing, `/score/<token>?intro=1` plays ~25s before the report (skip button). It replays the data just pulled: bird's-eye map zooming to their location (OpenStreetMap tiles + Leaflet from unpkg), competitor pins from the rank searches, profile card cycling their listing photos (`/score/<token>/photo/<n>`, Places photo media, key stays server-side), stacked review cards (up to 5 Google reviews), and a homepage scan (one fetch: https, title, headline, description, phone, mobile tag; unknown if it can't load). Reports saved before this change have no coordinates/photos/reviews, so those steps fall back to text.
- Type-ahead on `/score` (2026-12-13, not deployed): typing the business name lists matching Google businesses (Places Autocomplete, `/score/suggest`, 120 lookups per IP per hour). Results favor the visitor's area using Cloudflare's visitor-location headers when that Cloudflare setting is on; otherwise unbiased. Picking one goes straight to the animation and report. Name + town form stays as the fallback. Checked once against live Google (Ezell's, Woodinville): suggestions, photos, reviews and website scan all returned real data.
- Same-niche comparisons (2026-12-13): the score's searches start with the business's own Google category (e.g. "chicken restaurant"), then the broader trade ("restaurant", "takeout"). Vague categories ("Health", "Store") are skipped and the business name is used to find the niche (e.g. adult family homes: "adult family home", "assisted living", "senior care"). Checked live for Ezell's (Woodinville) and an adult family home in Bothell.
- Report "new website" (2026-12-13): an iframe of `/score/<token>/site`, rendered by our real site builder (`renderRidge`, Readypin brand) from the score's Google data only: name, phone, town, rating, reviews, and the listing's own photos (hero = first photo). Builder now has business kinds: `estimate` (trades, unchanged; roofing output identical), `visit` (food, shop: "Send us a message", Location, no ZIP/address), `tour` (care homes: "Schedule a visit"). New wording niches food/care/shop/local with no stock photo library (never roofing photos). Services and How-it-works sections hidden for non-trades (no verified services). Headline = Google category + town.
- Readypin local-business template (2026-12-14, `src/build/local.ts`): non-trade businesses in the score report (food, care, shop, other) now get a light, photo-led one-page site instead of the contractor template: full-bleed hero with their own photo, rating / today's hours / address strip, about (Google's own description), photo gallery, reviews, hours + directions + contact form. Per-niche palette and fonts (food warm cream + serif, care soft sage, shop/local neutral). Facts from the Google listing only (hours now stored: `hoursText`). Roofing still uses the Roofline builder.
- Score report v5 (2026-12-14): (1) Around-town grid: the first niche search is run from a 3x3 grid of points 1.5 miles apart around the business (9 extra Places searches, ~29¢ per new report) and shown as colored rank pins on a map. (2) Fit: the "new website" pitch and tab are hidden when the current site passes 70%+ of website checks, or the business is a restaurant with a working site; the report says to keep their site instead. (3) Directories & social: Facebook / Instagram linked from their website; Yelp listing + phone match only when `YELP_API_KEY` is set (not set yet, so Yelp is not checked or shown). No dollar estimate: needs a search-volume source (not purchased). Reports older than v5 are re-run.
- Roofline audit pages show a Google score section linking to the full report when one exists.
- Cost: about 3-4 Places calls per new report (cached 7 days per place); public reports capped by `GSCORE_DAILY_MAX` (default 300/day) plus the form rate limit. Tested with mocked Google responses only.

## Readypin start flow (built 2026-12-11, not deployed, not live)
Same company, DBA "Readypin" ($99/mo Google profile + management + website). Private link `/start/<token>` (one per prospect, needs an approved built site).
- Step 1: 3 designs of their built site (swipe on mobile); "Try again" builds 3 entirely new ones (no layout+font repeats), capped at 5 rounds/day. Approving saves the exact look (site_looks).
- Step 2: one-question-per-screen survey. Pulled values are shown to confirm or fix; only missing ones are asked (location type, address or service towns, hours, services chips, text OK). Review screen + authorization checkbox (consent text, time, IP stored).
- Step 3: Stripe Checkout in setup mode saves a card, $0 today (webhook `checkout.session.completed` mode=setup).
- Step 4: Google profile via `src/readypin/gbp.ts` (built 2026-12-12, assuming API approval; tested against mocked Google responses only, never against the live API). Creates the location (category lookup, address or service-area towns via Places, hours, phone, site link), picks a verification method (code methods first), and sends the code. The customer enters Google's code on our page -> Google checks it -> charge in the same request (only after Google's VoiceOfMerchant status says verified). Other methods: Google Pub/Sub push to `/hooks/gbp?token=` triggers an immediate re-check. After the charge the customer is invited as an owner of their profile. Off until `GBP_API_ENABLED=1` + `GBP_CLIENT_ID`, `GBP_CLIENT_SECRET`, `GBP_REFRESH_TOKEN`, `GBP_ACCOUNT`, `GBP_PUSH_TOKEN` are set and `npx tsx src/cli.ts gbp-notify <pubsub topic>` is run once.
- Charge: only when Google confirms verification. Checked automatically (customer page visit, "I've done it", daily run) through the API adapter; no owner step. Until API access is approved the check returns "unknown", so a hand "Confirm verified" fallback sits on the Readypin side of /owner (toggle Roofline | Readypin). Starts the $99 subscription on the saved card; idempotent; failures alert the owner.
- Reply with the code (built 2026-12-12, mocked only): when Google sends a code we text the customer (only if they said texts are OK) from `READYPIN_SMS_FROM` and email them (reply-to `READYPIN_REPLY_TO`). A reply by text (Twilio -> `/hooks/readypin-sms?token=READYPIN_SMS_HOOK_TOKEN`) or email (Resend inbound -> `/hooks/readypin-inbox`, svix secret `READYPIN_INBOX_SECRET`) is matched to the waiting customer by phone or email, the single 4-8 digit code is checked with Google, and they get "You're live" or "That didn't work". STOP turns texts off. Not live: needs a Readypin Twilio number with A2P registration, a Readypin inbound address, and those env values.
- Day 1/3/7 verification reminders in the daily run; owner alert after 7 days. Customer emails are skipped (logged) until `READYPIN_FROM` is set.
- Blocked / not done: readypin.co domain + host routing (the server treats unknown hosts as customer domains, so readypin.co needs its own host rule), Stripe price `readypin_monthly` not created (run billing setup after approval), Google API access, Readypin prospects/niche configs for non-roofing businesses, the audit page buttons linking to `/start/<token>`. Tests: test/start.test.ts.

## Dashboards redesign (2026-12-12, committed, not yet deployed)
Owner HQ (/owner) and customer dashboard (/dashboard) share a new layout (`src/server/shell.ts`): left sidebar with section links and counts, big greeting, three summary cards and a "What to do next" list, Roofline navy + orange, light theme, mobile menu. Owner cards: monthly revenue + paying customers by month, Waiting on you (warm calls, due call-backs, Readypin verifications, phone checks), System (nightly run, spend). Customer cards: leads this month + leads per week, Waiting on you (new leads to call, domain setup, payment problem), Your website (visitors, taps to call, changes in progress). All numbers come from real data; existing sections below are unchanged. Migration 038 lets `readypin` subscriptions be stored.

## Daily automation (live)
- Render cron job roofline-daily (crn-dbvrq8mi0phs73aval20, Docker, Standard plan, 13:13 UTC daily): discover 6 new areas (240-area list: Washington first, then national), licenses, audit (v6 adds Google PageSpeed mobile score < 50 as a finding; 2 findings now qualify with the approved 2-finding email), find/guess/verify emails (published catch-all accepted, max 20% of queue), score, build+review previews, queue to the paused Instantly campaign. Live niche only.
- Cron and web service do not auto-deploy on push: redeploy both via the Render API after code changes.
- PageSpeed currently returns no score (shared quota exhausted): the server's Google key needs the PageSpeed Insights API enabled.
- First runs (Nov 19-20): Seattle-area run added 137+ roofers; 39 verified emails + 13 published catch-all; 3 prospects fully send-ready (blocked only by outreach paused).

## Multi-niche test: leak detection (draft, 2026-11-19)
- Niche config src/niches/leak_detection.ts (placeholder brand "Leak Detection Websites", no domain, approved prices), own wording (src/niches/words.ts) and photo library (27 Unsplash photos). Test site at /n/leak-detection (noindex). Roofing site unaffected; host-based routing ready for per-niche domains.
- Live run on Render: Spokane discovery 45 found / 36 stored; licenses 19 active, 5 inactive, 12 unmatched; audit 31 checked, 5 qualified. First preview built + approved: Tactical Plumbing & Piping (leak-detection wording, photos, opt-in page with 3 findings). No emails or campaign for this niche.
- Known gaps before a niche goes live: real brand name + domain, own sending domains/campaign, niche-specific Cole photo, preview-site accent color should follow brand color.

## Email finding (live)
- Own-site extraction (home/contact/about), ranking, Instantly verification (INSTANTLY_API_KEY on Render). Spokane run: 38 sites searched, 24 emails found; verification: 11 verified sendable (5 own-domain, 6 webmail), 8 catch-all (not sendable), 5 invalid (removed). Bug fixed: Instantly returns 'verified' (not 'valid') for good addresses.

## Outreach (live, paused)
- Main cold email = locked variant B (approved 2026-11-19; Instantly cannot attach per-lead files). Footer with PO box + one-click unsubscribe (/u/<token>, confirm-then-POST).
- Instantly campaign "Roofline Websites · roofing · main (B)" (id c1b1e8bf…), DRAFT: Cole mailboxes only, weekdays 8-5 Pacific (America/Boise 9-18), text-only, open+link tracking off, stop on reply/auto-reply, 40/day.
- queue-leads: only verified, fit>=60, gate-passing prospects; each lead carries its fully rendered email. Prospect marked contacted only on Instantly's email_sent event.
- Webhooks (reply_received, email_sent, email_bounced, lead_unsubscribed) -> /instantly/webhook with secret header (INSTANTLY_WEBHOOK_SECRET on Render); verified 401 without secret, 200 on Instantly test. Replies: fetch email, Cole's assistant decides, deterministic side effects (consent, unsubscribe, state, exceptions), reply sent via Instantly in-thread. Until texting is live, a prospect who gives their number gets the preview link by email.

## Compliance
- Email footer postal address: Roofline Websites, PO Box 2106, Woodinville, WA 98072 (owner's family business PO box, owner-approved 2026-11-19). Owner to confirm "Roofline Websites" is listed on the box's PS Form 1093. Send gate blocks email when no postal address is configured.

## Hosting (Render, workspace "Roofline", region Oregon)
- Audit + SMS opt-in page /s/<preview token> (the email link): personal hero, blurred phone mockup of the approved preview, up to 3 findings with evidence screenshots (stored in DB), cell + explicit consent checkbox; consent stored verbatim with source. Until Twilio is configured, the page shows the preview link immediately instead of promising a text. Verified locally end to end (Barton Roofing).
- Heavy jobs (audit, build) run as Render one-off jobs on plan-srv-008 (larger, billed per second); Starter (512 MB) runs out of memory with Chromium. Live run 2026-11-18: 36 audited, 4 qualified, 6 unreachable; Barton Roofing preview + opt-in page live with 3 evidenced findings.
- `niche-refresh` moves not-yet-contacted prospects onto the latest niche config (fixes new audit checks being ignored for older records).
- Brand site homepage (2026-11-19, owner-approved): outcome-first "Get more roofing clients" with three numbered steps (website $150, AI texting $200, Get More Calls $500), each with visual + how-it-works + price; illustrations labeled. Previous homepage archived at /v1 (noindex); /v2 redirects to /.
- Previous public brand site (now /v1): (light cloudy-grey theme; hero with live demo in browser+phone frames, offer + add-ons, Cole brand-legend story with photo slot /assets/cole.jpg, how it works, demo examples, free-preview request form with SMS consent), plus /privacy and /terms (SMS program terms for carrier registration) and /demo (fictional, labeled). Inbound requests stored in inbound_requests and raised as owner exceptions until automated.
- Branded system pages (checkout success with business summary + next steps, canceled with link back to preview, already purchased, not found, error) live 2026-11-18. Purchases open an onboarding exception for the owner until onboarding is automated.
- Render auto-deploy on push is not firing (autoDeploy=yes); deploys are triggered via the Render API after pushes.
- Main domain rooflinewebsites.com (Cloudflare registrar; DNS via API token scoped to this zone). Root and www CNAME (DNS-only) to Render; both verified; HTTPS live. APP_BASE_URL and Stripe webhook URL switched to https://rooflinewebsites.com (2026-11-18).
- Postgres `roofline-db` (basic_256mb, 15 GB disk). Web service `roofline` (Docker, Playwright image, Starter $7/mo) at https://roofline-56l1.onrender.com, auto-deploys from branch claude/nice-newton-8sjsb5. Health check passing; migrations run on start.
- One-off jobs via Render Jobs API work (pipeline commands run on Render, not in a chat session).
- Stripe sandbox webhook endpoint created to /stripe/webhook; signing secret stored only as a Render env var.
- GOOGLE_PLACES_KEY and STRIPE_SECRET_KEY (sandbox) set on Render by owner.
- Verified live 2026-11-18: Render jobs ran discover (Spokane: 42 stored), licenses, and build for First Rate Roofing (approved). Public preview serves with noindex, live Google reviews, license number, working map. /buy redirects to Stripe Checkout (sandbox). Stripe sandbox webhook delivered to production and accepted (pending_webhooks=0); test subscription/customer deleted afterwards.
- Not verified: completing Checkout through the browser UI (Stripe blocks automated form fill); a human test-card purchase is still needed.
- This sandbox cannot reach Render Postgres directly (HTTPS-only egress); all production data work runs as Render jobs.

Not yet: owner dashboard/auth, hosting, deployment, public webhook endpoint, live-mode Stripe.

## Connections
| Vendor | Status |
|---|---|
| GitHub repo | Connected |
| Cloud environment `roofline` | Created; allows Anthropic, Stripe, Twilio, Instantly, Google Places |
| Google Places | Live: test search returned real results 2026-11-18 (key stored as network secret, header X-Goog-Api-Key) |
| Stripe | Sandbox promo code ROOFLINETEST (100% off forever, max 10 uses, sandbox only) for owner testing. Sandbox connected and tested 2026-11-18. Live: waiting on WA trade name + Stripe activation; final check = single-use 100%-off code, then delete it |
| Twilio | Roofline subaccount created via API under owner's existing account (2026-11-18); subaccount-scoped API key stored only in Render env (TWILIO_ACCOUNT_SID/API_KEY/API_SECRET). Number (509) 390-8200 purchased with owner approval (2026-11-19). TWILIO_FROM_NUMBER intentionally NOT set until the SMS send/receive handlers exist. A2P 10DLC registration pending DBA. Owner's main-account admin key (roofline-admin) is still in the session environment; can be deleted by owner. |
| Instantly + sending domains | Instantly Outreach Growth ($47/mo) by owner; API key in env (proxy). DFY order placed via API 2026-11-18 (owner-approved $50): tryrooflinesites.com + gorooflinesites.com, 4 Google mailboxes (micah@, micah.u@), sender Micah Ulland; $20/mo + $30/yr. Original 4 micah@ mailboxes provisioned and warming 2026-11-19. Persona switch (owner-approved): 4 Cole Bennett mailboxes (cole@, cole.b@ on both domains) ordered 2026-11-19 ($20, $5/mo each). Cole mailboxes provisioned and warm-up enabled 2026-11-19 05:29 UTC (daily limit 30). Retry 2026-11-22: micah@gorooflinesites.com cancelled (timestamp_cancelled set); micah.u@tryrooflinesites.com accepted but no cancel timestamp yet (unconfirmed); micah@tryrooflinesites.com and micah.u@gorooflinesites.com still refused (no_delete_block). Owner may ask Instantly support. Cole mailboxes confirmed warm-up on 2026-11-22. Retry 2026-11-28 via API: micah@tryrooflinesites.com and micah.u@gorooflinesites.com still no_delete_block (cancel may only be possible in the dashboard); micah.u@tryrooflinesites.com confirmed cancelled 2026-11-22. Warm-up disable requested for all micah@ boxes. micah@ mailboxes must not be used for sending. |
| Anthropic (production key) | Needed once hosting is chosen |

No integration has been live-tested. Nothing has been sent or charged.

## SuperSearch test (2026-11-23)
100 roofing owners imported from Instantly SuperSearch (100 credits; filter title "Owner", company name contains "roofing"; 12,369 match nationally). All 100 came back with verified owner emails. 71 matched a Google listing on the same domain and passed fit rules (24 no matching listing, 4 duplicates, 1 wrong type). Audit: 22 of 71 qualified (2+ evidenced findings), 49 below threshold. Yield: 22 send-ready-to-build leads per 100 credits. Command: `import-supersearch <listId>`, `supersearch-report`. Owner first name from SuperSearch now counts in the fit score.

## Email version A (2026-11-25)
Test send landed in Gmail Promotions. Owner approved version A ("I like version A"): subject "There's an issue with your website", short plain body, NO links, one verified detail line (Google reviews hook only when the audit proved reviews are missing), opt-out by replying "no" (handled deterministically), postal address footer, List-Unsubscribe header off. Links (preview + audit) are sent by the assistant only after a positive reply. Replaces variant B for website prospects; the no-website email still has links and needs a version A rewrite (pending approval). Inbox placement re-test pending.

## Lead delivery (2026-11-28)
Built: live site mode at /site/<token> (only for prospects with a customer row), working estimate forms posting to /l/<token>, spam checks (honeypot, min fill time, rate limit, link filter), consent line stored verbatim, `leads` table, lead email to customers.lead_email (fallback: Stripe email) via Resend from leads@mail.rooflinewebsites.com. Resend domain mail.rooflinewebsites.com verified (DKIM/SPF/MX/DMARC added in Cloudflare). Sample lead email sent to the owner 2026-11-28. RESEND_API_KEY added to Render by the owner 2026-11-29; server test email sent and accepted by Resend. Not yet tested end to end with a real paid customer. Texting leads to the roofer waits on A2P (trade name).

## Cloudflare proxy (2026-11-30)
rooflinewebsites.com and www are proxied through Cloudflare (orange cloud), owner-approved. Verified pages, audit, preview, login and healthz return 200 through Cloudflare; no redirect loop. The Cloudflare API token can edit DNS only (cannot read/change SSL mode or WAF rules). Rate limits read CF-Connecting-IP. Rollback: set proxied=false on the two CNAME records.

## Follow-ups (owner approved 2026-12-01)
Two follow-ups to email version A, same thread, business days 3 and 8, stop on reply/no/unsubscribe/bounce. Locked text in src/outreach/template.ts (LOCKED_FU1_BODY, LOCKED_FU2_BODY). Roofing campaign c1b1e8bf (still draft) now has 3 steps.

## Domain connection + welcome email (2026-12-01)
Built: dashboard "Your domain" (enter domain -> added as a Render custom domain -> DNS records shown -> auto-check every 10 min + Check now -> "live" email), host routing so a customer domain serves their live site with working lead forms, welcome email after checkout (once). Verified infra with demo-site.rooflinewebsites.com: Render verified + HTTPS issued within minutes. NOT yet: RENDER_API_KEY must be added to the Render web service env (owner) for the dashboard to add domains; apex A-record IP 216.24.57.1 is from memory (Render docs unreachable from here) and must be confirmed on the first real customer domain; full test with a real (sandbox) purchase pending.

## Included free domain (built, not live)
- `src/domains/registrar.ts`: name suggestions from business name + city, Porkbun bulk availability check (.com, non-premium, <= $15), one per paying live-mode customer, claim row first, dry run, then purchase with Idempotency-Key, DNS A/CNAME at Porkbun, Render custom domain. Failures delete the claim and log an exception.
- Dashboard: "Pick your free domain" page. Terms: /terms#domains (customer owns it, transfer on request).
- Keys on Render (2026-12-01). Server probe (no purchase): Porkbun balance $50.00, .com $11.81, dry-run wouldSucceed=true, monthly API limit $100, Render API 200. No real domain bought yet; first real purchase happens with the first paying customer.

## Domain Connect (one-click connect for existing domains)
- Template `docs/domain-connect/rooflinewebsites.com.website.json`: 2 fixed records, signed, no variables. Passes the official JSON schema; logo URL serves 200.
- Official dc-template-linter: fast-track (-merge-or-fail), full check and logo check all pass (exit 0).
- Signing key: private key stored only as Render env DC_PRIVATE_KEY; public key TXT published at `_dck1.dc.rooflinewebsites.com`.
- Dashboard: detects the DNS provider from nameservers (guide + link), and shows "Connect automatically" only when the provider supports Domain Connect AND has onboarded our template. Today no provider has, so everyone sees the guide.
- Submitted: https://github.com/Domain-Connect/Templates/pull/3587 (open, 2026-12-01). After merge, each DNS provider onboards it on its own schedule.
- Auto-renew: turned on at registration; daily step domainRenewals keeps it on while the subscription is active/past_due and for 30 days after cancel, then off. Low Porkbun credit (<$25) logs an exception; top-ups are manual (Micah or Claude on request).
- Owner alerts: notifyOwner emails OWNER_EMAIL (Render env, not yet set) at most once/day per alert: Porkbun credit low, domain registration failed, auto-renew errors.
- Funding (approved by Micah 2026-12-01): ensureFunds tops up from the saved Porkbun card before any registration if credit would drop under $30; daily step domainFunding keeps Porkbun auto top-up on (threshold $30, amount $50) and pre-funds renewals due in 45 days. Alerts on failed top-up, no card, missing funding permission.
- Spend-limit alert: emails Micah once a month per cap when Porkbun purchases or top-ups reach 75% of the monthly limit (checked daily and after each registration). Pending for Micah: save a card on Porkbun (top-ups fail with NO_PAYMENT_METHOD until then); raise the $100 limit when alerted.
- Instantly mailbox photo: working (Micah, 2026-12-01).
- Cost budgets (src/costs/meter.ts): every Claude, Google Places and Twilio SMS call records an estimated cost (list prices). Monthly allowance per vendor = max(floor, share of revenue): Claude $50 / 10%, Google $25 / 5%, Twilio $20 / 5%. Email at 75% and 100%; at 100% daily prospecting (discover/audit/build) pauses; customer-facing work never pauses. Estimates, not invoices; vendor hard caps still needed as the backstop.
- Audit page speed meter: Google PageSpeed (mobile) score shown as a Lighthouse-style gauge, their site vs our new site, with metric rows and a pagespeed.web.dev link. Replaces the slow_mobile text finding on the page. Stored in prospects.page_speed / previews.page_speed; CLI speed-backfill.
- No-typing login: success page 'Open my dashboard' logs the buyer in directly (verified paid Stripe session, <2h old, single use); welcome email has a one-tap login link (single use, 7 days). Success-page next steps updated to the real flow.
- Dashboard 'Update your site' is now one chat-style message box: type a request, attach images (button, paste or drag), quick-idea chips. Claude sorts each image (logo / site photo / team / project) and pulls out warranty/financing/certifications text; code saves, rebuilds, reviewer approves. Remaining text goes to the normal editor. Photos on the site listed below with remove buttons. Tabs removed.
- Live customer sites have an 'Owner login' footer link to rooflinewebsites.com/login (live mode only, not previews).
- Dashboard intelligence: new 'Our story' section (title, text, optional photo) written only from the customer's facts; asks back when facts are missing. Uploaded photos never replace the top banner unless the customer asks (hero kind). Story/hero asset kinds (migration 025).
- Full site editing from the dashboard message box: every heading/intro/step/FAQ text spot is keyed (render E()) and editable; sections can be hidden, shown and reordered (hero + estimate form fixed); custom FAQs added/removed. The AI gets the live text map and section list; code validates keys, strips markup, blocks license/insurance claims; reviewer approves before live. Undo button restores the site before the newest change (and removes images it added). CLI: edit-dryrun-site <token> <request>.
- Dashboard: updates list shows newest 3, rest collapsed ('Show N earlier updates'). AI texting add-on card (value copy from homepage, 'coming soon'): 'Get early access' records interest + emails Micah; no charge, no simulated service. Texting itself is NOT live (trade name + A2P pending).
- AI texting add-on, post-purchase flow (test mode only until SMS_SALES_OPEN=1): 'Add to my plan' -> Stripe checkout (existing customer) -> dashboard setup card: settings (owner name, price policy, emergency, notes), 'what it already knows' from the live site, practice chat using the real assistant (nothing sent), going-live steps. Status honestly says not texting until carrier approval (SMS_LIVE=1 flips it). src/sms/agent.ts holds the knowledge + rules.
- Texting setup card redesigned: progress track, phone-style practice chat with tap-to-ask questions, 'Fix' under every reply teaches it the owner's answer, auto-saving plain-language settings (who calls back, price policy toggle, emergency switch, 'things it should know' list), website knowledge collapsed. Business name cleaned (displayName).
- Texting setup pop-up (one question per screen: who calls back, prices, emergencies, things to know, carrier business details, done -> practice chat). Opens by itself until finished. Card shows status, practice chat, summary + Edit answers.
- Carrier registration details collected and validated (sms_registrations, status 'ready'); submission to Twilio for customers NOT built yet (waits on Roofline's own A2P approval). Micah emailed when a customer is ready.
- Texting wording per trade in src/sms/niche.ts (roofing + generic fallback).
- 'One saved job pays for it' line on the dashboard add-on pitch and homepage plan card.
- Dashboard re-laid out by use: 'Finish setup' domain banner until live; Your website card (live phone preview of the site + update box, 'N updates · See all' pop-up, Updating… badge); Leads; AI texting; compact Settings (domain, leads go to, referrals, billing) with edit pop-ups.
- Estimate form consent now covers job texts and one review request (approved by Micah 2026-12-02); exact wording stored with each lead (leadConsent).
- Dashboard 'Results & leads': visitors, taps to call, estimate requests (+ missed callers texted with the add-on), this month vs last; counted by a cookieless beacon on live sites (site_stats; skipped in iframes/bots). Leads list newest first with source badge and tap-to-call; 'See all' pop-up after 5.
- Owner pipeline page /owner (login link emailed only to OWNER_EMAIL): per-trade counts found -> qualified -> site built -> email-ready / call-only -> emailed -> replied -> bought; call list of phone-only prospects with built sites (findings + audit link, suppression-checked). Calls need a person; no caller yet.
- Daily volume configurable by env (DAILY_AREAS etc.); area order still Washington first, then national.
- Review requests ($200 bundle): Google reviews card for texting customers: ask one customer after a job, or import past customers (CSV/paste, parsed + deduped). Daily step emails one request + one reminder after 7 days (60/customer/day), from '<Business> <reviews@mail…>' with reply-to the owner; unsubscribe page adds a suppression; never the same person twice. Test-mode customers: only the owner's own email is sent. Needs the customer's Google place_id. Pitch/terms updated to 'AI texting + reviews'.
- Google Business Profile guide on the reviews card when a customer has no listing; daily step + 'Check now' find the listing (phone match, else unique exact name in their city) and switch review requests on.
- /owner now opens with a Business overview: live website + texting customers, monthly revenue, new vs goal pace (~74/mo), canceled, payment problems; spending vs allowances (AI, Google, Twilio); health (last daily run, budget gates, 7-day alerts); then pipeline + call list.
- Caller program rules recorded in PLAN (50% first payment, 15% recurring while active at 1,200+ calls/month). Caller dashboard not built yet.
- Email-first plan official (PLAN). /owner 'Email plan' card: businesses queued/emailed this month vs target (1.2k Dec -> 45k/month from Jun 2027), mailboxes + healthy count from Instantly, mailboxes needed next month (buy-ahead nudge), reply/bounce/unsubscribe rates across real campaigns.
- AI disclosure: every AI email reply ends with 'I use AI to reply quickly. A real person on our team steps in whenever you need one.'; texting assistant first text says '<Business>'s text assistant'. Cole persona + image kept (owner decision).
- AI disclosure now state-based: once, first AI reply, only in AI_DISCLOSE_STATES (CA,CO,ME,UT); elsewhere sign 'Cole · Roofline assistant'; always truthful if asked. Texting: 'AI text assistant' in those states.
- $200 bundle pre-orders: 'Available starting January 2027 · Order now' (dashboard + homepage). Checkout saves the card with a trial until 2027-07-01; billing starts when texting is on (npx tsx src/cli.ts sms-start-billing <customerId>). Review requests work during the pre-order. SMS_LIVE=1 switches to normal checkout. Mailing address confirmed by Micah.
- Owner alerts (email to OWNER_EMAIL): instant for new sales / texting pre-orders (test-mode labeled [TEST]), cancellations, failed payments, replies the AI hands off, hot leads (clicked Get this site, not paid after 1h; checked every 15 min, once per prospect). Daily summary email at the end of the daily run.
- Style switcher on previews: 3 styles (different layout + fonts, same words/photos/colors), ‹ › in the preview bar ('Style 2 of 3 · See other styles'). The style being viewed is saved at 'Get this site' (site_overrides.style) and used on the live site. Variants render on the fly; each layout is the same reviewed template.
- Offer test live: offerFor(prospectId) even=trial (30 free days, card required) / odd=standard; shown on audit hero, preview bar and checkout; owner page compares emailed -> audit views -> clicked buy -> signed up -> paying per offer; trials shown as 'in free month'; alert 'Free month started'. OFFER_TEST=off|trial overrides.
- Free .com unlocks only after first payment (trialing customers can still connect their own domain).
- Warm calls list on /owner (viewed audit/site in 7 days, not bought, ranked by clicked-buy then site views).
- Audit page: Cole's headshot next to his name.
- Audit page: each finding shows 'What I found' + 'Why it matters' + a close-up of the NEW site section that fixes it ('✓ Fixed in your new site'; crops made with the thumbnail: hero, reviews, estimate, services, area, footer). Pages-checked gallery removed. Desktop CTA shows the new site in a phone frame.
- Speed section adds Google's SEO / accessibility / best-practices gauges and HTTPS (same free PageSpeed call). New 'How <business> compares in <city>' Google review bars vs the top same-trade businesses in our data (shown only when 2+ have more reviews).
- Cancel flow + retention offers (src/billing/retention.ts), 'Keep my plan' undo, owner emails for every attempt and save. Stripe portal cancel disabled (sandbox config; repeat for live).
- Website download (src/edits/export.ts): single self-contained HTML, images embedded, forms become mailto to the lead email. Terms #ownership added.
- Audit FAQ: 6 straight answers (new company; your site instead of references; ownership; costs incl. free month when shown; take it with you; edits).
- SEO + AEO standard on every live site: schema.org RoofingContractor/HomeAndConstructionBusiness (name, phone, city, area served, rating, services, Maps link) + FAQPage JSON-LD; canonical; Open Graph; on custom domains robots.txt with sitemap, /sitemap.xml, /llms.txt; one page per service (/services/<slug>) written at build by Claude from verified facts (unverified claim sentences dropped), reused when services don't change. Needs Anthropic credit for new service pages; builds continue without them if AI fails.
- Anthropic console (Micah, 2026-12-03): monthly hard limit $200; auto-reload $25 when balance < $15. Our internal AI allowance stays $150 (prospecting pauses there), leaving $50 headroom for customer-facing AI (replies, edits, texting). When revenue pushes our allowance (10% of MRR) above ~$180, raise the Anthropic limit.
- Build on reply: daily run no longer pre-builds sites for email-A prospects (only no-website-email prospects); gate requires a buildable prospect (qualified, audited, Google listing) instead of an approved preview; when a reply wants the site, replies.ts builds it (buildAndReview), then answers with the link; a failed build emails the owner (URGENT) and sends nothing. CLAUDE.md rule updated per owner.
- AI fact-reading moved from audit to build: audit stores page text (prospects.page_texts); assembleBrief extracts site facts once at build (on reply) and caches them. Audits use no Claude calls now.
- 2026-12-03: Launch checkpoints on /owner (week 2 delivery + replies, week 4 site views + buy clicks, week 8 first customers). Counted from the first real cold email; the daily run emails the owner once when a check turns behind. Not yet exercised with live sends.
- 2026-12-03: Role agents: COO (daily) and CMO (weekly) run as scheduled cloud tasks; role files in `.claude/agents/`, shared rules in `docs/agents/RUNBOOK.md`; read-only `owner-report` CLI. They report and propose only (no sends, deploys, money or offer changes).
- 2026-12-03: Daily job was killed for out-of-memory during the audit (found by the COO's first run). Fix: fresh browser every 10 sites, full-page screenshot height capped at 6,000px, and a crash guard that skips a site whose earlier audit never finished. Owner e2e tests excluded from pipeline and checkpoint counts. Runbook corrected from the COO test run. Not yet verified on a full daily run.
- 2026-12-03: Simulation test stand (`sim/`): separate `roofline_sim` database with synthetic goal-scale data (600k businesses, 500k emailed, 1,000 customers; network blocked). Load test: everything under 0.6s except /owner (~2.7s, was 7.3s) and pipeline (~1.4s); fixed with migration 033 indexes and a one-pass checkpoint query.
- 2026-12-03: Role-agent simulation: 8 scenarios, 5 roles (COO, CMO, customer success, finance; developer and sales manager drafted). Round 2: 8/8 problems caught, 0 limit breaches, 0 false alarms (`docs/agents/SIMULATION.md`). Parked roles: customer success, developer, sales manager, finance (role files in `.claude/agents/`, no schedule). Real fixes from it: declined site edits now email the owner (URGENT for phone/address/email/down); report adds email target and cancel save-offer/tune-up status.
- 2026-12-03: Owner approved lower prospecting while outreach is paused: DAILY_AREAS 25→6, DAILY_AUDITS 200→50, DAILY_EMAIL_SEARCHES 150→40, DAILY_BUILDS 40→10 on both Render services. Restore the old values when outreach starts.
- 2026-12-03: Business license + trade name filed with WA DOR: SENIORCAREFULLY LLC (active WA LLC) dba ROOFLINE WEBSITES. Processing up to 10 business days (longer if a city endorsement applies). Needed for Twilio A2P registration. Stripe switched to live by owner; live prices/webhook/portal setup pending.
- 2026-12-04: Stripe live: owner put a restricted live key (no payouts/transfers) on both services. `cli stripe-live-setup` (Render job) creates live prices by lookup key, the live webhook (secret stored server-side in app_secrets, never logged) and a portal config with self-cancel off (cancel goes through the dashboard save flow).

## 2026-12-04 audit page + checks
- Audit page: verdict card at top, plain headlines per finding, "how your new site fixes it" per finding, up to 6 findings (was 3), "What you get" section, review-gap plan (review requests labelled as the Jan 2027 add-on), Google's other checks shown only when under 90.
- New page-only checks (v17): license number not shown (only when WA L&I license is known), no work photos/gallery, home city not mentioned. They never count toward qualifying and never appear in cold emails.
- Bug found and fixed (v18): buttons built from divs by site builders (e.g. Duda "Instant Roof Quote") were missed, producing a false "no way to request an estimate" finding. Prospects audited before v18 may carry this false finding; the daily job now re-audits qualified prospects first (owner approved 2026-12-04), up to DAILY_AUDITS a day.
- A failed re-audit no longer wipes the last good findings. Browser re-audits must run as jobs on the cron service (the web service runs out of memory).
- Customer dashboard: light theme refresh. Owner dashboard: redesign.

## 2026-12-06 price change
- Owner decision: website plan $120/month (was $150). Stripe price for lookup key roofline_website_monthly moved to $120 (old $150 price archived). Referral credit now $20 per active referral, 6 = free. Add-on stays $200. Cold email unchanged (no price in it). Previews built before this date show old prices; they are never sent: replies rebuild them first, no-website link emails are blocked by the gate until rebuilt, and the daily build step rebuilds stale no-website previews.
- Same day: texting add-on $100/month (was $200), Stripe price moved the same way.
- 2026-12-06: free-month reminder email turned off (owner decision); checkout and Terms now say the first charge date is shown at checkout. TRIAL_REMINDER=1 re-enables it.
- 2026-12-06: owner gets an email when a prospect opens their audit or site (bots ignored, 1/day/page, tests and customers skipped). Owner dashboard has a self-ticking "First 30 days" checklist (src/owner/launch.ts; FEATURES flags flip when hello@ AI and edit retry ship).
- 2026-12-07: hello@ AI inbox built: Resend receiving on mail.rooflinewebsites.com (MX added), webhook /hooks/hello-inbox (Svix-verified, secret in app_secrets), AI answers only from approved facts, money/cancel/complaints escalate with no reply, every message copied to owner. Live once Cloudflare routes hello@ to hello@mail.rooflinewebsites.com (owner step). Failed edit/photo rebuilds now retry 3x (reply builds 2x); on final failure the customer is emailed that it is with the team and the owner is alerted.
- 2026-12-07: brand colors are used exactly on buttons/fills (text on them switches white/dark; only brand-colored text on white is darkened for legibility). Brand color picking weights top-of-page buttons/header/theme color (Anderson Roofing showed green instead of blue). Audit v21 reads phone numbers on the business site; phone mismatch (Google vs their site) is NOT a blocker (owner decision): it is a page-only audit finding, the owner gets a daily review list, and builds use their website number. Outreach still requires a re-check with the phone check (audit v22). Logos stay off by owner decision 2026-11-28.

## Outreach live (2026-12-07)
- Owner unpaused outreach. Campaign c1b1e8bf… active, 70/day cap (DAILY_QUEUE), weekdays 8-5 Pacific. Prospecting raised: 12 areas, 150 audits, 150 email searches, 80 guesses per day.
- New fit rules (owner): any state, any size, commercial OK; roofing only. Gate requires a serious verified problem (fitcheck.SERIOUS) and an AI fit check (event 'fit_check': roofer + siteNeedsUs, from screenshot + page text), run in queueLeads only when it is the last missing item. 12 first emails went out before the rules; 25 queued ones failed and were removed (event 'unqueued'); 12 kept.
- Guided audit variant (2026-12-08): src/server/guided.ts. 50/50 per prospect (sha1 of id; AUDIT_TEST=classic|guided forces one), independent of the price test. Story: the truth (76% Google 2016) + their real missing items, side-by-side, how Google ranks (Google help: relevance/distance/prominence; reviews factor in), reviews (BrightLocal 97% 2026, 83% Google 2025), missed calls (HBR 2011: 7x within an hour, 60x vs a day), SMS example labelled "Example" and add-on labelled pre-order Jan 2027. Full classic audit in a collapsible. Sources listed on the page. ?v=guided|classic previews either. optin_view events record the variant.
- Inbox round 2 (owner-approved 2026-12-08, $50 today = $30/yr domains + $20/mo): Instantly DFY order placed for getrooflinesites.com + meetrooflinesites.com, 4 Cole Bennett mailboxes (cole@, cole.b@). Roofing only. Not in SENDERS until warm-up is done (~2-3 weeks); then add to the roofing campaign.

## First email update (2026-12-08, owner approved)
- Subject A/B on step 1: A "Built a new site for {Company}", B "Question about your website" (Instantly splits evenly). Judge by reply rate after ~300 sends per subject.
- Body ends "I went ahead and built you a new version that fixes that. Can I send it over?"
- Greeting uses a first name only when the contact's email address confirms it (confirmedFirstName); otherwise "Hi there".
- Leads queued before this change keep their old rendered subject/body.

## Photo library + no-repeat radius (2026-12-08)
- Roofing photo library grew from 31 to 148 Unsplash photos (Unsplash License, hotlinked, photographers credited in each site footer; no API used). New tags: tile, commercial, storm; services map to them.
- No-repeat rule (owner): at purchase the site's layout, fonts, color and stock photos are locked (`site_looks`). Previews within 60 miles (`LOOK_RADIUS_MILES`) of a purchased site avoid that layout+font pairing, that color and those photos; farther away they can repeat. A preview with no known location avoids every purchased look.
- Prospect map location (lat/lng) is saved on every build; `geo-backfill` fills prospects that already have previews; `lock-looks` locks existing customers.

## Site templates: 4 canvas designs added (2026-12-08)
Micah kept Craftsman, Steel, Neighbor and Review Wall from the design canvas and dropped One Call. The mix is now 8 layouts: bold, light, split, classic, craftsman, steel, neighbor and reviewwall. Each new layout has its own fonts (`SKIN_FONTS`). Photos, brand colors, fact-only headlines and the no-repeat radius are unchanged and cover all 8. Previews that are not locked may change layout on their next render. Checked on desktop and phone; tests pass. Deploy pending.

## Prospect supply (2026-12-08)
The campaign ran dry. It sent only 15 on Dec 8 because all 33 loaded leads had already been contacted, against a send limit of 70 a day. The bottleneck is not finding roofers. Production has 5,013 prospects across 150 areas, and 4,787 of them are still `discovered`, never audited or given an email. Only 101 are qualified: 42 verified, 13 fully ready. The 435 roofers without a website have 0 verified emails. Changes:
- Daily defaults raised: audits 80→250, email searches 80→200, guesses 40→100, builds 40.
- Monthly cost budgets still pause spend.
Deployed 2026-12-09 (web + cron at 1948596; this includes the 8-layout mix).
New-license check: L&I (data.wa.gov m8qx-ubtq) shows only 3 new ROOFING-specialty licenses in the last 30 days, 14 in 90 days and 101 in 12 months. That is too few for a separate pipeline, so not built.
- No-website roofers go to the call list (2026-12-09). Without a website domain there's nothing to guess an email from, and 0 of 435 have a verified email. So the owner Call list now includes them: phone on file, active or unknown license, not suppressed. Built-site prospects show first. The page shows up to 200. They are not emailed. Deploy pending.
- Lead-supply alert (owner rule 2026-12-09: emails must keep going out). Each daily run counts the live campaign's leads still waiting for a first email. Under 2 days of sending, it emails the owner ("Emails about to run dry", at most once a day) and logs an exception. Call list deployed at 78efc74.
- Send window widened to 8 AM–7 PM Pacific on weekdays (owner, 2026-12-09). Stored as 09:00–20:00 America/Boise, both in code and on the live campaign (patched and verified). A manual daily run was started on the evening of 12-08 Pacific to refill the empty campaign.
- Day-ahead prep (owner rule 2026-12-09):
  - Schedule: the daily cron now runs at 03:30 UTC (7:30 PM PST), after the send window, so tomorrow's leads are loaded the night before.
  - Parallel audits: big audit batches run as parallel Render jobs (`audit 150 discovered k/n`), started by the daily run with the service's RENDER_API_KEY. `auditInParallel` was added.
  - Render env values: DAILY_AUDITS 1050, DAILY_EMAIL_SEARCHES 600, DAILY_GUESSES 300, DAILY_QUEUE 70. Earlier env values (150/150/80) were overriding the code defaults.
  - Supply alert: fires when fewer than 1 day of first emails is loaded.
  - Prospect-pool alert: fires when fewer than 3 days of unchecked roofers remain and every area has been searched (the point to consider a new niche).
  - The 2+ findings rule is unchanged (owner). No-website roofers are exempt, but they have no emails, so they go on the call list.
- National area list + runway alert (2026-12-09):
  - AREAS is now the hand-picked list followed by every US city or town of 20k+ people (Census 2023 estimates, src/assets/us-areas.json), largest first. About 1,960 areas.
  - New `prospectPool` step in the daily run. It estimates the runway: (unchecked + unsearched areas × average roofers per area) ÷ daily checks. It emails the owner when that falls below 42 days, so new inboxes can warm up before an expansion or a new niche.
  - DAILY_AREAS raised 12→40 so discovery keeps up with ~1,050 checks a day. The Google budget cap ($150/mo) still pauses discovery.
- New-license feeds (owner 2026-12-09, national goal): new `newLicenses` step in the daily run (src/research/licensefeeds.ts).
  - Florida DBPR CONSTRUCTIONLICENSE_1.csv: CCC/RC classes or "ROOF" in the business name, active, issued in the last 60 days (~90 a month).
  - Washington L&I: roofing specialty, effective in the last 60 days.
  - Each licensee is looked up on Google once (tracked by `license_feed` events) and added as a normal prospect. Review-count minimums are skipped for new businesses. The audit, email and 2+ findings rules still apply.
  - Other states are being researched.
- Gate fix (2026-12-09): the initial-email gate now reads requiredFindings and priorities from the current niche version. Prospects found under older roofing versions were being held to 3 findings, though the owner rule is 2.
- Queue fix (2026-12-09): queueLeads skips prospects already emailed or already judged by the fit check as not a roofer or not needing us. It scans up to 6× the limit and stops at the limit queued. Before this, the same 70 blocked prospects took every daily slot.
- Two-step email test (owner-approved 2026-12-09):
  - Version Q: subject "Quick question"; body "Hi {first}, Is this the right email for {company}? I had a quick question." signed Cole.
  - After their first reply (anything but no, unsubscribe or wrong person), the site is built and approved first. Then the locked reply goes out: "Thanks! I noticed a couple of issues with your current site (it's missing X and Y), so I built you a new one. It's ready now. Can I send it to you?" If the build fails, nothing is sent and the owner gets an alert.
  - Split by prospect id (`abArm`): half Q, a quarter A with the company subject, a quarter A with "Question about your website". Both arms keep the same follow-ups.
  - The arm is stored in messages.meta.variant. The Instantly step 1 now has one variant, and our code renders the subject.
  - Judge after 2 weeks on interested replies and sales.

## 2026-12-10 — Nightly volume raised (owner approved)
- Render cron env: DAILY_AUDITS 1050 → 3000, DAILY_AREAS 40 → 90 (keeps the unchecked pool from draining).
- Why: last 30h funnel was 2,078 checked → 504 with 2+ issues → 86 of 203 passed the AI fit check; sends 49/10/62/26 vs the 70/day minimum.
- Estimated roofing runway at 3,000/night: about 3 weeks of first-time sends (~64k roofers nationwide incl. unsearched cities), plus new-license feeds.

## 2026-12-10 — Call list actions (owner request)
- Owner call list (/owner#calls) now has per-row: "Build site" (builds + auto-review in the background; a failed build emails the owner, nothing is sent), "Copy text" once a site is approved (owner pastes it into their own phone; business-number texting stays off until A2P registration), and a call-result form (no answer, voicemail, call back + time, wants it, texted, emailed, not interested, wrong number, do not call) with a note.
- Effects are deterministic: texted/emailed/not interested/wrong number/do not call leave the list; texted/emailed mark the prospect interested; call-back hides the row until its time, then it sorts first; do-not-call adds a suppression for the phone (all channels).
- Not built yet: a one-tap "email the link" from the call list, nightly pre-builds for top no-website roofers, callback reminder alerts.
