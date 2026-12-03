# Automated Website Business — Living Plan & Claude Handoff

**Document version:** 1.1  
**Updated:** November 18, 2026 (America/Los_Angeles)  
**Stage:** Planning. Implementation is not authorized by this document.  
**First niche:** Roofing. Architecture must support selecting other niches.  
**Purpose:** One editable source of truth for the business, offers, acquisition workflow, agent responsibilities, requirements, decisions, and implementation roadmap.

## Owner direction (Micah edits this; role agents read it every run)
- Prospecting is turned down to about a quarter while outreach is paused (saves ~$50-100/month); turn it back up (25/200/150/40) the day sending starts.
- Current focus: launch the WA roofing pilot; reply rate and first customers. Nothing new gets built for other trades until roofing proves out.
- Role agents: COO (daily operations report) and CMO (weekly growth report). They report and propose; Micah approves. See `docs/agents/RUNBOOK.md`.

## 1. Instructions for Claude — read first

We are outlining an automated business before building it. Read this entire document and preserve the confirmed decisions. Do not create a website, scaffold an application, deploy, buy services, send outreach, or activate agents until Micah explicitly authorizes implementation.

Your first assignment is to:

1. Restate the business and customer journey briefly.
2. Map the agents, shared records, queues, and integrations needed for one complete workflow.
3. Propose the simplest practical architecture and staged implementation plan. Separate one-time setup, recurring software costs, usage costs, and human handoffs. Use verified current pricing before estimating vendor costs.
4. Identify unresolved decisions and dependencies; distinguish them from decisions already confirmed here.
5. Describe concrete acceptance checks for each build phase.
6. Return the plan for review. Do not begin coding as part of this planning assignment.

Keep explanations straightforward. Prefer a small dependable system over unnecessary frameworks or a large collection of independently improvising agents. An agent role is a responsibility; it does not necessarily require its own application, model, or computer.

## 2. Business objective

Create a business that agents operate from prospect discovery through sales, customer onboarding, fulfillment, updates, marketing, billing, reporting, and follow-up. Micah sets direction, budgets, permissions, and policies and handles unresolved exceptions.

Start with roofers. Prove one repeatable acquisition workflow, then scale it and reuse the system for another selected niche. Automation reliability and commercial success must be measured; neither profitability nor sales are guaranteed.

## 3. Confirmed decisions

| Topic | Confirmed direction |
|---|---|
| Initial market | Roofing companies; initial geographic area still to be selected |
| Expandability | Select another niche without rebuilding the underlying business system |
| Public presentation | Main website presents one niche-specific brand at a time |
| Website offer | Flat $150/month; no tiers, setup fee, or long-term commitment; cancel anytime; routine updates included |
| SMS offer | Independent $200/month AI missed-call response service; does not include the website |
| Marketing offer | Independent $500/month automated marketing system combining content and paid ads management |
| Advertising spend | Customer pays separately from the $500 management subscription |
| Value promise | AI SMS and marketing: if customers are not getting value, they do not pay; each service must show its value through insights |
| Acquisition channel | Start with researched cold email and move interested prospects to opted-in SMS |
| Initial email | Exact approved wording is locked in section 6 |
| Audit | Short, prospect-specific audit attached to the initial email |
| Preview delivery | Hosted, mobile-friendly preview link delivered through SMS after appropriate opt-in; email fallback |
| Quality review | Separate builder and reviewer responsibilities; approved sites enter Ready to send |
| Purchase | Customer can purchase directly from the preview; ask questions through SMS |
| Domain | Connect their existing domain to the new site; generally no registrar transfer; customer retains ownership |
| Website updates | Requests by email or customer dashboard |
| Continuous improvement | An agent tests hooks, targeting, and strategy through a measured feedback loop |
| Present stage | Planning and handoff only; no further implementation until explicitly requested |

Earlier $120 website pricing, $300 SMS pricing, and treating content/ads as two separately priced $500 services are superseded.

## 4. Offers and service boundaries

### 4.1 Managed website — $150/month

A professionally presented, initially one-page scrolling business website, including hosting, HTTPS, maintenance, mobile layout, clear contact actions, and routine updates to text, photos, services, hours, and business information.

Customer-facing promise: no setup fee, no long-term commitment, cancel anytime, and updates requested anytime through email or a dashboard. Final terms must define turnaround, included changes, larger feature requests, domain renewal responsibility, site ownership/export, cancellation, and hosting handoff.

### 4.2 AI missed-call response — $200/month

An independent service that can work with the customer's existing website. Through a compatible phone integration, detect eligible missed calls and initiate permitted SMS follow-up. Answer business questions, capture job details, qualify inquiries, and notify the business. Handle inbound customer texts as supported by the agreed scope.

Use approved customer-specific knowledge. Do not invent availability, prices, quotes, or appointments. Escalate uncertainty and requests requiring a person. Define usage allowance, number setup, supported phone systems, escalation rules, and messaging consent before activation.

Included in the same $200/month bundle (owner decision, December 2, 2026): **automated Google review requests**. Past clients: the business uploads a contact list once and each person gets one review-request email and one reminder. New clients: one step per finished job (an "Ask for a review" button in the dashboard, or forwarding the invoice email). Rules: email by default (texts only with recorded consent), ask every customer (no review gating), no incentives, honour opt-outs, never ask the same person twice. Delivered counts only (requests sent, new Google reviews); nothing the business has to report back.

Not offered (owner decision, December 2, 2026): automated follow-up messages to the business's homeowner leads who don't reply. We deliver leads to the business and do not contact those homeowners on its behalf beyond the missed-call conversation itself.

Setup facts (December 2, 2026): each texting customer gets a dedicated local number (about $1.15/month plus usage) and its own carrier (A2P) registration under their business; their existing business number is unchanged and forwards unanswered calls to it. Texting from an existing landline/VoIP number (hosted SMS) may be offered later. The monthly value report uses delivered counts only (missed callers texted, conversations, job details captured, review requests sent); no business-confirmed bookings.

### 4.3 "Get More Calls" marketing — SHELVED November 20, 2026 (not offered; kept for reference)

One coordinated service focused on where homeowners look when they need a pro (Google), not on social posting:

- Google Business Profile management: services, service areas, photos, hours, regular updates, Q&A, tuned for local map ranking.
- Automated review requests to the business's own customers after jobs (text/email from contacts the business provides), following Google policy: no incentives, no review gating.
- Google Local Services Ads (pay-per-lead, "Google Guaranteed") managed in the business's own account, including lead disputes.
- Google Search ads on high-intent local searches, in the business's own account, with negative keywords and a hard budget cap set by the customer.
- Retargeting of site visitors (Google/Meta) within the same budget.
- Social posting as a small supporting extra.
- Monthly report: calls, leads, cost per lead, new reviews, map ranking for key searches; unknown shown as unknown.

Ad spend is separate and billed by the ad platform to the customer. No ranking or lead guarantees; results depend on market, competition, budget and reviews. Requires Google API approvals (Business Profile API access, Google Ads manager account/developer token) — apply early; launch after website and AI SMS are working.

### 4.4 Independent purchasing

No tier ladder or required bundles. Each subscription can be bought or canceled independently. Buying SMS or marketing does not require buying the website.

| Selection | Monthly service fees |
|---|---:|
| Website only | $150 |
| SMS only | $200 |
| Marketing only | $500 |
| Website + SMS | $350 |
| Website + marketing | $650 |
| SMS + marketing | $700 |
| All three | $850 |

Advertising spend is additional where applicable. Do not add unapproved discounts, setup fees, or bundles.

## 5. Dynamic niche branding

The owner chooses the active niche internally. The main public website changes its brand name/logo, colors, imagery, copy, examples, FAQs, terminology, and niche-specific offer presentation.

For roofing, the site should feel like a dedicated roofing website service. If switched to mechanics, it should present a dedicated mechanic website service. Do not show a public niche picker or general multi-industry agency presentation.

Each niche configuration should also supply prospecting criteria, outreach variables, audit priorities, builder requirements, and approved sales knowledge. Scope the actual configurable fields during planning.

Preserve existing customer sites, subscriptions, previews, old campaign links, consent records, sender identity, and conversations when switching niches. Existing conversations must continue under the brand and permissions originally used. Do not silently apply the new niche to existing customers.

Brand names, domains, and visual identities have not been selected. Names used in an earlier exploratory draft are not approved business names. Niche focus does not authorize invented specialization history, testimonials, or exclusivity claims.

### 5.1 Niche-hopping growth model (confirmed November 18, 2026)

The engine runs one niche at a time through the same repeatable playbook: configure niche → discover → audit → build → review → outreach → measure. When a niche is proven and its addressable market is being exhausted, the engine moves to the next small-business niche and repeats. Volume goal: 100,000+ cold emails/month across niches.

Planning assumptions (to be replaced with measured Stage 1 data): roofing supports roughly 10,000–20,000 emails/month for its first year (about 30,000–50,000 reachable prospects, one sequence each). Planning conversion: 0.2% of emails to paid customers; 0.5% stretch.

Proposal, not yet decided: run proven niches in parallel rather than strictly in sequence, each under its own niche brand, domain and sending domains, so earlier niches keep producing while new ones ramp.

### 5.2 Decisions and proposals from November 18, 2026

Confirmed direction (Micah):
- Audit is a conversion piece: attention, evidence of the issue, and one call to action — opt in by SMS to see the site we built.
- Voice: a real person who only builds websites for this niche. Never claim to be local to a prospect unless true.
- AI SMS is both our sales assistant and the $200/month product; build one engine on Twilio + Claude, reused for both.
- Post-purchase domain connection is one step via Entri Connect (assisted fallback for unsupported providers).
- Customer portal: simple, clean; self-serve site updates with visible results; manage subscriptions and add/remove upsells (Stripe Customer Portal).
- Brand phone number per niche: calls go to voicemail, then the AI SMS assistant follows up, demonstrating the upsell. Each niche brand gets its own number, greeting, and AI knowledge from its niche configuration; existing conversations keep the brand they started under.
- Growth is self-funding: after the jumpstart, acquisition spend is capped at a share of collected revenue.

PROPOSED, awaiting approval:
- Locked email change to add an SMS opt-in link (see section 6.2).
- Growth governor numbers (see section 20.1).

### 5.3 Owner decisions, November 19, 2026

- Goal: 1,000 paying subscribers. Start small; scale to thousands, then potentially hundreds of thousands, of emails per month under the growth governor.
- Fully agent-operated: no human-delivered sales, support, or service is offered. Emails, replies, SMS and support are handled by agents. The owner builds and directs the system; exceptions route to the owner only when the system cannot resolve them.
- Brand persona: Roofline uses a brand character (photoreal human image, fictional "family of roofers" brand legend) as its public face and as the sender identity on outreach. Owner considers this acceptable brand storytelling.
- Guardrails kept: the persona makes no checkable professional claims (licenses, years, specific jobs, reviews, awards); case studies and results stay real; legally required sender identity (business name, postal address) stays real; agents disclose being AI where required (SMS first message; when asked; AI-bot disclosure laws such as California's); a discreet footer line notes the brand character.

### 5.4 Channel and product plans (November 19, 2026)

Acquisition channel (owner decision): cold email only. Prospects without a verified email, or that fail any criterion, are skipped; no cold SMS, AI cold calls, or direct mail.

Voicemail → SMS (Roofline's own number, and the $200 product):
1. Call arrives at the Twilio number (or is forwarded from the customer's cell on no-answer/busy via carrier conditional forwarding).
2. Short branded greeting + voicemail recording; transcription.
3. Within seconds, an SMS to the caller from the same number: identifies the business and that it's an automated assistant, acknowledges the missed call, asks how it can help. Texting a person who just called is a response to their inquiry; registered under our A2P campaign as such. STOP/HELP honored.
4. AI conversation from approved knowledge only; collects name, address, issue, timing, photos (MMS); never invents prices, availability or appointments.
5. Summary to the business owner (SMS/email) with transcript; logged for value reporting.
Product specifics: per customer, a dedicated local number, its own A2P registration under the customer's business (ISV model), approved knowledge base edited in the customer dashboard, escalation rules, monthly value report (missed calls answered, conversations, jobs captured, business-confirmed bookings).

Marketing ($500, "Get More Calls") delivery (supersedes the earlier social-first outline):
1. Onboarding connects what the customer authorizes: Google Business Profile, Google Local Services Ads and Google Ads accounts owned by the customer; Meta optional (retargeting/social).
2. Monthly plan generated from niche playbook + local season (e.g., storm season) + the business's services and reviews.
3. Content production: posts, captions, before/after style posts only from the customer's real photos; stock only as clearly generic imagery; review highlights only from real reviews.
4. Approval mode for the first month (customer approves in dashboard), then auto-publish within approved rules; customer can pause anytime.
5. Ads: campaigns inside the customer's own ad accounts, hard budget caps the customer sets; ad spend billed by the platform to the customer.
6. Reporting: posts published, reach, site visits, calls/forms attributed, ad spend, cost per lead; unknown shown as unknown.

### 5.5 Customer referral program (approved November 19, 2026)

- Offer: "Give a month, get 3 months free." The referred business gets its first month of the website plan free; the referrer earns 3 free months of the website plan once the referred customer has paid past its first month. Rewards stack (2 referrals = 6 months, and so on).
- Delivery: a prominent, ad-style card in the customer dashboard (Cole's photo, big Share button, personal link, prewritten message the customer sends from their own phone/email, progress tracker), plus well-timed reminders (after a strong monthly report or a new review).
- Mechanics: referral link opens a personalized landing page ("[Company] sent you; first month free"); referred visitors request a preview with recorded consent; rewards applied automatically as Stripe customer credits shown on the next bill.
- Guardrails: only real paying customers earn rewards; no tie to reviews; program terms published on the Terms page; referral spend counts toward the growth governor.

### 5.6 Lead qualification and upstream sources (November 19, 2026)

- Every prospect gets a fit score (active license; 5-150 Google reviews at 3.5+; proven website problems or no website; verified email + owner name; not a franchise/chain; in target area). Only high scores are emailed; the strategy agent re-weights the score against actual purchases.
- Email recovery for sites without a listed address: guess common patterns (info@, office@, contact@, estimates@, owner first name from license data) and keep only verification-"valid", non-catch-all results; capped guesses per prospect.
- Upstream sources, in order: (1) daily WA L&I new-license feed (~846 new contractor licenses in the 30 days before Nov 19, 2026, all trades); (2) weekly re-scans for new Google listings; (3) partner referral program (insurance/bond agents, trade bookkeepers, licensing schools, supply houses) recruited by cold email, commissions paid via Stripe; (4) inbound SEO for the brand site.

### 5.7 Per-niche offer and landing page (November 19, 2026)

- Every niche has its own landing page in the inventory, generated from that niche's configuration under its own brand/domain.
- The numbered-steps layout (currently 1-2-3: website, AI texting, Google marketing) is the default, not a requirement. A niche's offer config sets the headline, the number of steps, each step's outcome, how-it-works points, price, notes, CTA and visual type (website mockup, SMS conversation, search result, photo).
- Multiple niches run at the same time: one site per niche, selected by the request's domain (each niche brand gets its own domain); until a niche has a domain, its site is served at a private, noindex path (/n/<niche>). Prospects, previews, campaigns and sending domains stay separate per niche.
- New niche offers (copy, steps, any price differences) are drafted by the strategy agent from niche research and require owner approval before going live, like locked copy and prices.

## 6. LOCKED: initial cold email

Preserve this exact subject and body unless Micah explicitly approves a revision. Populate placeholders only with verified information. Do not reintroduce “Want to see it?”

**Subject: A new website for [Company]**

Hi [First Name],

I noticed your website is missing [X], [Y], and [Z]. I’ve attached a short audit showing what I found.

I went ahead and built a new website for [Company] that addresses these issues.

Just reply with your cell number and permission to text you the preview, or enter it here: [Link]. No obligation.

—[Name]

(Opt-in link approved November 18, 2026.)

Operational requirements:

- Include the promised audit attachment. Its findings must be accurate, relevant, and evidenced; do not invent three failures to fill placeholders.
- Use an appropriate supported greeting if a first name cannot be verified; agree the fallback during setup.
- Sender identification, business postal address, commercial disclosure, and unsubscribe mechanism belong in the required footer/setup. They are not a license to rewrite the approved hook.
- Since this email says the site has already been built, an actual built and reviewed preview is a send prerequisite. No email may assert a nonexistent preview exists.

**Timing resolution:** Earlier brainstorming proposed building only after a phone opt-in. The newly locked email requires building before the initial email. The working flow therefore builds and reviews before outreach. If Micah chooses build-after-opt-in instead, explicitly resolve the conflict and obtain approval for corresponding truthful email wording; do not silently change either decision.

### 6.1 LOCKED: no-website variant (approved November 18, 2026)

Used only for businesses whose Google listing has no website and at least 5 reviews. [N] and [Rating] come only from the Google listing. No audit attachment. The prebuilt, reviewed preview requirement still applies.

**Subject: A website for [Company]**

Hi [First Name],

I came across [Company] on Google. You have [N] reviews averaging [Rating] stars, but no website linked to your listing, so homeowners who find you there can’t see your services or request an estimate online.

I went ahead and built a website for [Company] using your public business information.

Just reply with your cell number and permission to text you the preview, or enter it here: [Link]. No obligation.

—[Name]

### 6.2 Opt-in link revision (APPROVED November 18, 2026; now part of the locked email)

Current locked line: "Just reply with your cell number and permission to text you the preview. No obligation."
Proposed: "Just reply with your cell number and permission to text you the preview, or enter it here: [link]. No obligation."
A/B test APPROVED November 18, 2026 (Micah: "Approve test"): variant A = current locked email with audit attachment + opt-in link; variant B = no attachment, audit hosted on the link page (wording below), judged on purchases.

Variant B wording (approved for the test only):

Subject: A new website for [Company]

Hi [First Name],

I noticed your website is missing [X], [Y], and [Z]. I put together a short audit showing what I found, and I went ahead and built a new website for [Company] that fixes these issues.

You can see both here: [Link]. Or just reply with your cell number and I'll text you the preview. No obligation.

—[Name]
I build websites just for [niche plural].

Deliverability note: links and attachments in a first cold email lower inbox placement. Recommended rollout is a controlled A/B test against the current locked control.

### 6.3 LOCKED 2-finding version (approved November 20, 2026)

Identical to the main email except the finding line: "I noticed your website is missing [X] and [Y]." Used only when exactly two verified, evidenced findings exist.

## 7. Main acquisition journey

1. Select niche, geography, criteria, campaign limits, and sending identity.
2. Agent 001 discovers and qualifies prospects, verifies business/contact details, and prepares evidence for a short audit.
3. Build an actual personalized website preview for each selected outreach prospect.
4. Reviewer checks the preview against the build criteria; fix or replace failures. Place approved previews in Ready to send.
5. Agent 002 populates the locked email, attaches the audit, verifies send prerequisites, and sends through the configured email system.
6. Classify replies. If a prospect replies with their own cell number and relevant permission, record the permission and start the SMS handoff. If ambiguous, clarify before sending.
7. The SMS assistant introduces the sender and itself as AI, acknowledges the request, answers questions, and delivers the approved preview promptly. A prebuilt approved site should not be delayed to create a waiting period.
8. If genuine final edits are needed, the assistant reports the real status while the builder/reviewer finish them. Never claim edits are happening when they are not.
9. The preview includes a clear $150/month purchase action. SMS remains available for questions.
10. On purchase, stop prospect sequences, create the customer/subscription record, confirm site details, connect the domain, verify launch, and send confirmation.
11. Offer the independent SMS and marketing services when relevant and permitted; the helpful SMS experience itself demonstrates the SMS product.
12. Route eligible non-buyers to bounded follow-up or nurture; suppress rejections/opt-outs appropriately.

Initial email is the acquisition channel. Human cold calling was discussed as a possible later channel, not a launch dependency. Automated AI voice outreach needs a separately approved plan.

## 8. Agent responsibilities

The identifiers below describe responsibilities, not mandatory separate infrastructure. Agent 001 and 002 match Micah's named roles; later identifiers organize the remaining work.

| ID | Role | Responsibilities | Output / next step |
|---|---|---|---|
| 001 | Prospect researcher and auditor | Search approved sources; check fit, mobile usability and contact friction; verify details; deduplicate; retain audit evidence | Qualified prospect + audit + verified build brief |
| 002 | Email outreach and reply handling | Populate the locked template; verify approved preview/audit; send within limits; classify replies; capture SMS permission | SMS handoff, follow-up, closed prospect, or suppression |
| 003 | Strategy and experimentation | Evaluate targeting, hooks, conversion, objections, timing, and economics; propose controlled tests | Evidence-backed recommendations; approved experiments |
| 004 | Website builder | Populate approved niche designs using verified facts; make revisions or replacements | Preview awaiting quality review |
| 005 | Independent quality reviewer | Check factual accuracy and functional/visual criteria; approve, request edits, or request replacement | Ready to send, change list, or escalation |
| 006 | SMS sales assistant | Prompt permitted response; transparent AI identity; status-aware conversation; preview delivery; questions; checkout and relevant upsells | Purchase, qualified follow-up, escalation, or opt-out |
| 007 | Email follow-up and nurture | Send limited approved sequences and genuine case studies to eligible recipients | Re-engagement or closed record |
| 008 | Customer onboarding and launch | Confirm details, approvals, authorized domain/phone/channel connections, launch verification | Activated subscribed service |
| 009 | Website maintenance and support | Turn email/dashboard requests into revisions; check, publish within permissions, notify, retain rollback | Completed request or exception |
| 010 | Marketing fulfillment | Research, create, publish, manage authorized ads, collect analytics | Customer marketing activity and performance |
| 011 | Insights and value reporting | Aggregate verified operational, conversion, cost, and customer outcomes | Owner reports and customer value summaries |

Billing, scheduling, state changes, consent gates, retries, and suppression should use deterministic software where possible. Models assist with reasoning and communication; they should not improvise billing amounts, permissions, or delivery guarantees.

## 9. Queues and shared prospect record

Maintain separate lifecycle fields so a prospect's outreach status cannot be confused with their website-production or permission status.

| Track | Suggested states |
|---|---|
| Prospect | Discovered → Qualified → Contacted → Interested → Purchased / Closed |
| Website | Build queued → Building → Reviewing → Changes requested / Replacement requested → Approved → Ready to send → Sent → Customer approved → Live |
| Messaging | Email eligible / Suppressed; SMS permission missing / Granted / Withdrawn |
| Update request | Received → Needs clarification / Preparing → Reviewing → Published → Customer notified |
| Exceptions | Open → Assigned → Resolved / Paused |

At minimum, store: prospect/business identity, niche and brand snapshot, source URLs, audit findings and attachment, verified contact details, preview/version, review results, outreach and message history, permission evidence, opt-outs, assigned experiment variant, timestamps, purchase/subscription IDs, customer approvals, and next action.

Every transition should be logged. Apply duplicate prevention and safe retries to messages, charges, jobs, and publishing. Put a cap on revision/replacement loops and escalate rather than run indefinitely.

## 10. Prospecting and audit criteria

Focus on active, credible businesses with specific fixable website weaknesses rather than simply declaring a design unattractive.

Possible criteria:

- Mobile overflow, unreadable text, or difficult navigation.
- Missing or buried tap-to-call and quote/estimate actions.
- Broken or unusable forms/links.
- Unclear services or service areas.
- Inaccurate/outdated business information supported by verifiable evidence.
- Directions/location problems when a customer-facing location matters.

Use Google and approved search/business-data sources in accordance with provider access rules. Verify findings with page inspection and mobile checks. Capture evidence, source, and timestamp. Never invent lost revenue, conversion rates, rankings, or sales impact.

Final qualification thresholds, geography, data vendors, research limits, and initial campaign volume remain to be selected.

## 11. Website generation, review, and preview

Build a repeatable production system from polished niche designs and structured business information. Avoid generating unrelated bespoke code for every prospect unless a specific requirement justifies it.

Minimum review requirements:

- Correct business name, services, phone, and service area.
- Authorized logos/photos and approved assets; no fabricated reviews, projects, insurance, licenses, credentials, or customer claims.
- Clean mobile/desktop presentation, readable copy, and accessibility basics.
- Clear call/contact/estimate actions with expected behavior.
- No broken images, links, or confusing business identities.
- Appropriate page metadata and clear purchase action tied to the right prospect/version.
- Unapproved concept pages excluded from indexing and prevented from collecting real homeowner inquiries.

The reviewer returns Approved, Specific edits, or Replacement requested. Test functionality as well as model-based review. Keep versions and rollback.

Preview experience: hosted one-page scroll; works on mobile; clearly distinguish the prospect's illustrative website from our purchase controls; show $150/month, included service, and purchase button. Do not expose our SMS opt-in number as the roofer's public business number unless separately verified.

The preview is opened from SMS/email; do not depend on an interactive website scrolling inside an email. Screenshots/GIFs or an AI-narrated walkthrough are optional later experiments, not first-release dependencies.

Cost-per-preview and delivery speed are measured targets. “Pennies per site” is an aspiration for efficient generation, not an established all-in cost. Track research, assets, generation, hosting, failed builds, review, and support.

## 12. SMS handoff, conversation, and upsell

Start the permitted conversation promptly after opt-in. Record the actual consent scope, wording, timestamp, source, and recipient number. Configure provider registration, sender identification, opt-outs, and permission handling before launch. A scraped number or third party supplying another person's number is not equivalent to that person's permission.

Suggested initial message for later approval:

> Hi [First Name], this is [Brand]'s AI assistant. Thanks for requesting your website preview for [Company]. I'll send it here, and you can ask me questions about it. Reply STOP to unsubscribe.

Deliver the approved link immediately when available. If there is a real production issue, explain honestly; do not promise an untested completion time or manufacture a delay.

The AI should sound natural and helpful while being transparent about its identity. Keep answers grounded in approved pricing, scope, and business facts. Provide human escalation and stop conditions.

A suggested upsell explanation for later approval:

> The assistant you're texting is also available for your business. It can follow up with eligible missed callers, answer questions, and collect job details while you're working. That service is $200/month, separately.

Keep upselling relevant and within messaging permissions; do not overload the conversation or hold the preview hostage. Never repeat unsupported claims that everyone leaves after 60 seconds or that results will increase by a guaranteed amount.

## 13. Follow-up and case studies

| Response | Treatment |
|---|---|
| No reply | Limited approved email sequence; stop after the defined sequence rather than message indefinitely |
| Interested but not ready | Relevant permitted follow-up; record a requested future contact date where given |
| Not right now | Clarify whether and when follow-up would be welcome |
| Clear rejection | Close the sales sequence; do not automatically enroll in nurture |
| Stop / unsubscribe / consent withdrawal | Suppress the relevant marketing channel and honor broader stop requests |
| Purchase | Stop prospecting sequences and transition to customer service |

Case studies must be authentic, permissioned, and supported. Clearly attribute published third-party examples; do not imply their results are ours. Until our own results exist, use clearly labeled demonstrations and evidence-backed explanations of improvements.

## 14. Continuous strategy feedback loop

Track the full journey: qualified prospects → delivered email → positive reply → valid SMS opt-in → preview delivered → engaged conversation → checkout → purchase → retained customer.

Also measure: bounce/complaint/opt-out rates, cost per prospect, preview costs, build/review time, defects, recurring support time, service gross contribution, acquisition payback, refunds, cancellations, and retention.

Agent 003 should:

1. Identify a bottleneck and a testable hypothesis.
2. Propose a controlled targeting, hook, CTA, timing, or follow-up change.
3. Obtain approval for changes to locked copy, prices, promises, budgets, or channel permissions.
4. Run approved variants with recorded assignments and bounded spend.
5. Compare purchases and retention alongside opt-ins, not just opens or phone numbers.
6. Report uncertainty and avoid declaring a winner from tiny samples.
7. Feed supported improvements back into the approved workflow.

The locked email is the initial control. Do not silently rewrite it in the name of optimization.

## 15. Customer onboarding and domain connection

After purchase: create the correct customer and independent subscription, confirm content/contact information and inquiry destinations, collect launch approval, and connect the domain.

Use an authorized automated domain-connection integration where supported. The customer signs in and approves access; our system changes necessary website records. Keep the domain in the customer's account. Preserve email/unrelated DNS, retain old settings, handle root/www and HTTPS, and provide rollback.

Provide assisted setup for unsupported providers, missing login access, or prior designers controlling the domain. A registrar transfer is not a prerequisite. Never request passwords by email.

Review useful existing URLs and redirects before replacing a site. Verify the live site, phone links, forms, DNS, and HTTPS before confirming launch. Phone and marketing channel connections are separate onboarding steps for customers who buy those services.

## 16. Updates, support, billing, and cancellation

- Email and dashboard requests become tickets tied to the correct customer/site.
- Prepare changes, clarify ambiguity, check, publish within approved rules, and notify.
- Keep versions, audit history, and rollback.
- Monitor uptime, forms, certificates, jobs, and integration failures.
- Automate independent recurring billing, receipts, failed-payment handling, and cancellations under agreed policy.
- Respect customer-approved budgets and service permissions; require explicit purchase for a new subscription.
- Define what happens to hosting, content, data, phone numbers, and domain configuration when a service ends.

## 17. AI value promise and insights

**Confirmed principle for SMS and marketing:** “If you're not getting the value from it, you don't pay.” Both services need visible insights that show the value delivered.

| SMS value insights | Marketing value insights |
|---|---|
| Eligible missed callers contacted | Content created and published |
| Conversations started | Reach and engagement |
| Qualified inquiries captured | Website visits attributed to content/ads |
| Estimate requests | Attributable inquiries and conversions |
| Business-confirmed bookings | Ad spend and cost per tracked lead |
| Confirmed attributable outcomes | Business-confirmed bookings/revenue where available |

Distinguish activity from outcomes, and estimates from verified results. Missing data should appear as unknown, not invented zeroes or fabricated revenue.

Guarantee mechanics remain unresolved: introductory vs ongoing; request window; waived charge vs refund; scope of refund; cancellation handling; usage costs; and how “value” will be presented. Earlier 60-day language was discussed, not finalized. Do not publish a settled guarantee policy until approved.

## 18. Owner and customer interfaces

Owner workspace: niche/brand configuration; prospects and audits; outreach/replies; SMS conversations; build/review/ready queues; customers/subscriptions; updates; marketing activity; costs/revenue; experiments; exceptions; and pause/spend controls.

Customer workspace: their website/preview; approval; domain/service connections; update requests; conversations as appropriate; independent billing/cancellation; and purchased-service insights.

Show only functionality that actually works. Do not present demo data as real business performance or claim disconnected agents are operating. Tenant isolation and server-side authorization are required before customer use.

## 19. Integration categories — selection pending

| Need | Discussed option / requirement |
|---|---|
| Search/business discovery | Google-related discovery and permitted search/data sources; choose actual access method |
| Email outreach | Instantly discussed; select sending accounts, identity, authentication, and reply events |
| SMS/telephony | Choose provider, missed-call integration, consent flow, business registration, and messaging allowance |
| AI | Choose models/providers by task, quality, cost, and data requirements |
| Payments | Subscription provider with independent services and reliable billing events |
| Domain connection | Entri Connect or compatible Domain Connect integration considered; validate support and costs |
| Hosting/storage/queue | Choose an economical production platform with durable state, jobs, logs, and backups |
| Organic marketing | Authorized supported publishing and analytics connections |
| Paid ads | Authorized ad-account access and customer-set budgets |

No vendor subscriptions, accounts, or spend are authorized by this plan. Customer authorization, identity verification, and unsupported-provider exceptions remain real handoffs. A chat session alone is not continuous business infrastructure.

## 20. Roadmap and acceptance gates

All phases below are pending authorization and implementation; they are not claims of completion.

| Phase | Deliverable | Acceptance gate |
|---|---|---|
| 0 — Plan | Confirm requirements, unresolved terms, architecture, integrations, budget, and work boundaries | Micah approves implementation scope |
| 1 — Foundation | Shared records, niche configuration, owner permissions, queue/event model, logs | Switching niche preserves existing records; access and task safety verified |
| 2 — Research and production | Prospect discovery, evidence-based audit, repeatable builder, independent reviewer, approved previews | Prospect audit is accurate; preview fixes verified problems; review catches real defects |
| 3 — Outreach and SMS | Locked-template sending, attached audit, reply handling, permission capture, SMS delivery, questions, suppression | Full test prospect journey works; no email claims an unbuilt site; opt-outs stop sending |
| 4 — Purchase and launch | Checkout, independent subscription, customer approval, domain connection, launch checks | Authorized customer can purchase and launch; email settings preserved |
| 5 — Service operations | Update intake, revisions, approvals, publishing, billing, monitoring, cancellation | A real update and service cancellation complete reliably with history |
| 6 — AI SMS fulfillment | Customer phone connection, permitted missed-call response, approved knowledge, handoff, insights | Missed-call event produces correct eligible response and verified reporting |
| 7 — Marketing fulfillment | Research/content/publishing/ads workflows, budgets, integrations, analytics | Authorized activity runs within scope/budget and reports real outcomes |
| 8 — Optimization and scale | Controlled experiments, payback/retention reporting, increasing volume, additional niches | Measured economics and service capacity justify expansion |

Target a complete small pilot before thousands of emails per month. The pilot size, thresholds, timeline, and budget are not yet committed. Do not promise guaranteed sales or unattended resolution of every exception.

### 20.1 Growth governor (jumpstart approved; remaining numbers proposed)

- Jumpstart (APPROVED Nov 18, 2026): $150/month for email acquisition until 10 paying subscribers or 90 days. Operating costs (hosting, Instantly plan, Twilio, APIs) are tracked separately and count against total spend.
- After jumpstart: monthly acquisition spend <= 30% of trailing-30-day collected revenue.
- Acquisition spend covers cold email infrastructure and data, plus retargeting. Proposed split once retargeting is live: up to 70% cold email/data, up to 30% retargeting; the strategy agent may shift within the cap based on measured cost per customer.
- Retargeting channels: paid ads (Meta, Google) to roofers who opened a preview or the audit page (pixel on preview/opt-in pages, disclosed); free email follow-up within the approved sequence; SMS only to people with recorded consent. Each retargeting campaign has its own budget, frequency cap, and stop rules (purchase, opt-out, rejection).
- Scale-up gates (all required): cost to acquire a customer <= 3 months of its revenue; monthly cancellations < 8%; email bounce < 2% and spam complaints < 0.1%.
- If a gate fails, spend freezes at the current level and the owner is notified. Every automated purchase is logged.

## 21. Decisions still needed

- [ ] Brand name, domain strategy, first geography, and sender identity.
- [ ] Initial prospect criteria, data sources, volume, and research limits.
- [ ] Confirm build-before-email as the production gate for the locked email; resolve explicitly if a different timing is requested.
- [ ] Audit format, evidence standard, personalization fallback, and approved footer.
- [ ] Email provider/accounts and permitted sending ramp/limits.
- [ ] Provider-reviewed SMS opt-in, registration, permissions, number/phone compatibility, usage allowance, and stop rules.
- [ ] Website designs, launch scope, update turnaround, larger-work boundary, ownership/export, cancellation/handoff, and domain renewal policy.
- [ ] Marketing channels, publishing quantity, campaign scope, approval rules, and ad budget controls.
- [ ] Exact AI value-promise terms and supporting measurement.
- [ ] Owner/customer access, operational approvals, spend caps, escalation rules, backup/retention, and retry limits.
- [ ] Integration choices, actual costs, pilot budget, acceptance thresholds, and implementation authorization.

## 22. Document maintenance

This is the living master document. Update this same file rather than create competing plans. Retain its history. For each revision:

1. Read the current version.
2. Incorporate the latest explicit decisions into the relevant sections.
3. Preserve locked copy unless Micah explicitly approves a change.
4. Mark proposals and open questions clearly; do not turn assumptions into approved requirements.
5. Update the date/version and append a short change-log entry.
6. Keep implementation status accurate and separate from planned behavior.

External edits made in Claude do not automatically synchronize here. Bring the revised file or decisions back so the master can be updated.

## 23. Change log

| Date | Change |
|---|---|
| November 16, 2026 | Original roofing checklist created around the earlier $120 website offer. |
| November 20, 2026 | Owner decision: offer only the managed website ($150) and AI missed-call texting ($200). The $500 marketing / managed-ads service is shelved (not offered, not sold, not mentioned by agents); may be revisited later. |
| November 20, 2026 | Lead-volume changes approved: national area list (Washington first), Google PageSpeed mobile score as an evidenced finding (score < 50), 2-finding email version (6.3), and catch-all addresses accepted only when published on the business's own site (flagged, max 20% of each day's queue). |
| December 2, 2026 | $200 add-on becomes a bundle: AI missed-call texting + automated Google review requests. No automated follow-ups to the business's unresponsive homeowner leads. Value report = delivered counts only. |
| December 2, 2026 | Scale model + worst-case plan added (email 0.2% / calls 1%; going broad across category families; cost model; 60-day pilot). |
| December 2, 2026 | Callers: offshore VAs, browser calling (Twilio, US caller ID), 50% first payment + 15% recurring while active (1,200+ calls/month); 2 inactive months or deactivation ends recurring. |
| December 3, 2026 | Email-first plan made official: email carries the goal at 0.2% (targets 1.2k -> 45k businesses/month by June 2027), calls are upside. |
| December 3, 2026 | $200 bundle (texting + reviews) open for pre-order: "Available starting January 2027 · Order now". Card saved via Stripe with a free hold (trial) until the customer's texting is live; review requests work immediately; owner starts billing per customer (CLI sms-start-billing) when texting turns on. |
| December 3, 2026 | Pilot offer test: half of prospects (even ids) see "First month free, then $150/month" (card required, 30-day Stripe trial); half see $150 now. Free .com only after the first real payment (no domain cost during free months). Warm calls: anyone who viewed their audit/site in 7 days goes to the top of the owner call list. Cole's headshot on the audit page. Locked email unchanged. |
| December 3, 2026 | Retention: Cancel plan in dashboard -> one reason question -> one matching offer (3 months free once, after 2+ paid invoices; else $100 credit once; closing = no pitch) -> one-click cancel at period end, undo anytime before. Cancel disabled in the Stripe portal so all cancels use this flow. Ownership: customers own their site + domain; full-site download anytime (single HTML file); domain transferred free on request. Audit FAQ added (honest: new company, no references yet). |
| December 3, 2026 | Build on reply: sites are built only when a prospect replies wanting to see it (2-5 min), then the link is sent. The first email keeps "I built you a new version" (owner decision). Saves ~95% of build cost at scale. No-website email (has a link) still pre-builds. |
| December 3, 2026 | Trade list drafted (tiers 1-3, skip list); a separate brand per trade; mobile mechanics added (#9). Nothing built ahead; next trade starts after roofing proves out. |
| November 19, 2026 | Per-niche offer/landing page config approved (5.7); roofing homepage set to the outcome-first 1-2-3 page. |
| November 19, 2026 | Approved customer referral program (5.5) and lead-qualification / upstream-source plan (5.6). |
| November 19, 2026 | Legal entity: SeniorCarefully LLC (WA, active), doing business as "Roofline Websites". WA business license + trade name to be filed about a week before the pilot (needed for SMS carrier registration and live Stripe; not needed for building or email warm-up). |
| November 19, 2026 | Brand name set to "Roofline Websites" (WA trade name to be filed under the owner's existing company) because "Roofline" is used by other WA roofing-related businesses. |
| November 19, 2026 | Marketing service refocused as "Get More Calls": Google Business Profile, review requests, Local Services Ads, Search ads, retargeting; social secondary. Acquisition is cold email only. |
| November 18, 2026 | Approved $150/month email jumpstart budget; main brand domain rooflinewebsites.com approved. |
| November 18, 2026 | Confirmed niche-hopping growth model and 100k+/month email goal (5.1). |
| November 18, 2026 | Approved and locked the no-website email variant (6.1). Confirmed continuous outreach improvement through approved, controlled experiments measured on purchases and retention. Implementation authorized and under way; see STATUS.md. |
| November 17, 2026 | Consolidated subsequent decisions into this living plan: $150 website, $200 SMS, unified $500 marketing; niche-specific main-site switching; agent roles, audit/email/SMS/preview journey, review queues, value reporting, domain connection, customer operations, roadmap, and planning-only Claude handoff. Locked exact approved email and removed “Want to see it?”; made its prebuilt-preview requirement explicit. |

## Implementation references

References are starting points, not a substitute for checking current provider requirements during setup:

- Email requirements: https://www.ftc.gov/business-guidance/resources/can-spam-act-compliance-guide-business
- Gmail sender guidelines: https://support.google.com/mail/answer/81126
- Messaging policy example: https://www.twilio.com/en-us/legal/messaging-policy
- Domain connection: https://www.entri.com/products/connect
- Domain Connect: https://www.domainconnect.org/

## Goal update (2026-11-25, owner)
Target: 500 paying clients by end of April 2027 (about $115k MRR at ~$230 average). Rule: prove it first; spend scales only after the December pilot shows the real close rate.
Ramp (assumes ~1 sale per 500 emails, to be replaced by pilot data):
- Dec: pilot, ~2.5k emails, 5-10 clients. No new spend.
- Jan: ~30 mailboxes, 4-5 niches, ~20k emails, ~40 clients. ~$400-600/mo.
- Feb: ~60 mailboxes, ~10 niches, ~40k emails, ~80 clients.
- Mar-Apr: ~100 mailboxes, 15+ niches, ~60-70k emails/mo, ~120-140 clients/mo. ~$1.5-2.5k/mo.
Free work now: niche templates, preview variety + client logo/colors, follow-ups (drafts need approval), inbox placement checks, customer onboarding (domain connect, change requests, dashboard).

## Scale model and worst-case plan (2026-12-02, owner)
Goal: 1,000 subscribers in 18 months. Plan for the worst case; anything better is upside.

**Needed:** ~70-80 new customers/month (2-5% monthly churn).

**Measured rates (roofing, 89 cities, 2,195 found):** 7% weak site worth contacting; 63% of those have a verified email. No-website businesses with 5+ reviews: 10% (phone only). Per 1,000 businesses found: ~45 email-ready, ~125 call-only. New WA contractor licenses: ~650/month, all with phone, none with email; ~42% sortable by trade from name/specialty, the rest go to a general home-services category.

**Why email alone can't carry it:** at 0.2% close, 74/month needs 37,000 emailed/month (~666k over 18 months), i.e. ~15M businesses found. Not enough email-ready businesses exist. Calls are the main engine in the worst case.

**Worst case (email 0.2%, calls 1%), going broad:** ~150 categories x ~20k findable = ~3M businesses over 18 months -> ~7,500 email-ready/month (~15 customers) + ~20,000 call-only/month (~200 possible; ~7,400 calls/month needed = ~6 callers). Pool is no longer the limit; caller capacity is.

**Category families (order):** 1) Home services (~40, with sub-niche search terms to beat Google's ~60 results/search); 2) Auto; 3) Pets; 4) Personal care; 5) Events/creative; 6) Fitness/lessons. Avoid health, legal, finance (HIPAA, advertising rules). One template per family (e.g. "Book an appointment" vs "Get an estimate"); each category = a settings file drafted by AI and approved by Micah with a one-tap email. Non-roofing families likely need a neutral parent brand.

**Cost model at full scale (worst case, estimates from list prices):** Google search ~$500-600/mo; Google details ~$750; Claude ~$800-1,200; audit compute ~$200-500; email finding ~$100-400; cold email (~25 mailboxes, ~8 domains, Instantly) ~$250; Resend ~$20-90; Render ~$100-300; calling software ~$300-900; Stripe ~3.2% of revenue. Tools ~$3-4k/mo. Callers: commission ~$100-150/sale (~$7.4-11k/mo at goal pace) or hourly ~$17k/mo. Acquisition cost ~$150-200 per customer (about one month's fee). Spend scales only after pilot data; budgets grow with revenue (Claude 10%, Google 5%).

**Pilot (60 days):** weeks 1-2 roofing email at current volume + add HVAC, plumbing, general home services + all US cities over ~10k people; weeks 3-8 measure close rates per trade, optionally 1 caller; then re-run this model with real rates.

**Persona (owner decision 2026-12-03):** "Cole" is Roofline's brand persona and avatar (image kept); the founder is not shown on the websites. AI replies sign "Cole · Roofline assistant". Only where a state law requires it (settings list AI_DISCLOSE_STATES, default CA, CO, ME, UT), the first AI reply in a conversation adds once: "I'm Roofline's AI assistant, here to help quickly. A real person on our team steps in whenever you need one." In every state, if asked directly whether it's a person or AI, it answers truthfully. The customer texting assistant says "<Business>'s AI text assistant" in those states, "text assistant" elsewhere. Locked cold email unchanged; check the state list with a lawyer before volume in those states.

## Callers and commission (2026-12-02, owner)
Offshore virtual assistants call the call-only list from a browser dashboard (/caller) using Twilio with a US local caller ID; no recording; AI only assists (prep, logging, follow-ups), never places the calls (FCC 2024: AI voices are "artificial voice" under the TCPA).
- Target: 60-100 calls/day. **Active month = 1,200+ logged calls** in that calendar month (setting, adjustable).
- Commission: **50% of the first payment** on a sale credited to the caller (prospect they marked "Yes" buys through their preview link within 60 days), owed once Stripe confirms payment; reversed if refunded/charged back within 30 days.
- **15% of every later payment** for each month the caller is active. A missed month pays no recurring for that month; 2 missed months in a row, or deactivation by Micah (quit / let go), ends recurring permanently. First-payment commissions already earned stay owed.
- Payouts: monthly statement per caller; Micah pays via Wise/Payoneer/Deel (no automatic money movement). Written contractor agreement with these rules.
- Compliance enforced in the dashboard: federal DNC + our suppressions, 8am-9pm in the prospect's time zone, identify Roofline Websites, max 3 attempts.

## Email-first plan (2026-12-03, owner) — official
Email carries the 1,000-customer goal at the worst-case 0.2% close; cold calling is pure upside on top.
- **Targets (businesses newly emailed per month):** Dec 1.2k, Jan 2.5k, Feb 6k, Mar 12k, Apr 20k, May 30k, then ~45k/month. Worst case -> ~1,000 customers by May 2028 (~600k businesses emailed). Calls (up to ~9-11 VAs) add ~70/month -> ~1,000 around month 11-12 and ~1,900 by month 18 if both hit worst case.
- **Making enough businesses email-ready (~20% of found instead of ~4.5%):** (1) find emails for phone-only and no-website businesses with email-finding providers (test 2-3 in the pilot for match rate and cost); (2) contact "OK but dated" sites, not only weak ones (A/B in the pilot); (3) go broad across category families (~3M businesses); (4) second pass to non-responders after 6 months with a fresh audit and site.
- **Sending capacity:** ~3 emails per business, ~30 sends/mailbox/day -> ~150 mailboxes on ~50 domains at full speed. Buy mailboxes a month ahead (3 weeks warm-up); add in batches; keep bounces under 2% and complaints near zero. First ~20 extra mailboxes in January (needs Micah's purchase approval).
- **Expansion path:** Dec-Jan pilot in Washington (roofing, then HVAC, plumbing, general home services); Feb-Mar West + Mountain states; Apr-May national (major metros, then all US cities 10k+); Jun-Sep Auto, Pets, Personal care + second passes; then steady national volume.
- **Cost at full email speed (estimate):** mailboxes/domains/Instantly ~$0.9-1.2k; email-finding credits ~$1-2.5k (biggest unknown); Google ~$1.5-2.5k; AI ~$1.5-2.5k; server ~$0.3-0.7k -> ~$5-9k/month, reached around month 6.
- **Tracking:** /owner shows emailed this month vs target, mailboxes (healthy), mailboxes needed next month, reply/bounce/unsubscribe rates.

## Long-term growth: 1,000 US -> 5,000 total (2026-12-03, owner)
Growth comes only from more leads, then from new countries where it makes sense. Order: hit 1,000 in the US (email-first plan), then international phase 2: Canada (CASL rules), Australia/NZ (inferred-consent rules, GST), UK/Ireland (companies only; sole traders need prior consent; VAT). EU skipped (GDPR, Germany bans cold B2B email, languages). Start no earlier than ~month 6, one country at a time, each with a per-country rule check (who we may email, footer text), local wording, currency and tax review. Texting add-on per country later (own carrier rules).
5,000 customers needs ~5x the US worst-case volume at a 0.2% close, or roughly today's planned volume at ~1%. The pilot's real close rate decides which.

## Trade list and launch order (2026-12-03, owner) — draft, refine with Micah
A separate brand per trade (like Roofline for roofing): its own name, domain, site, wording, photos, texting wording and, later, sending mailboxes. Brand sites are built 4-6 weeks before each trade launches and emailed to Micah for one-tap approval. Ranking criteria: job value vs $150/month, market size, weak websites common, emails findable, phone-driven, no regulatory burden.
- **Tier 1:** 1 roofing (pilot) · 2 HVAC · 3 plumbing · 4 electrical · 5 general contractor/remodeling (catch-all for new licenses) · 6 landscaping/lawn care · 7 tree service · 8 concrete/paving
- **Tier 2:** 9 mobile mechanics · 10 fencing · 11 painting · 12 garage doors · 13 pest control · 14 gutters/windows/siding · 15 pressure washing · 16 flooring/tile · 17 foundation/waterproofing · 18 septic
- **Tier 3 (different site style or lower job value):** junk removal · house/carpet cleaning · pool service · moving · auto repair/detailing · pet grooming · salons/barbers
- **Skip:** solar, locksmiths, medical, legal, financial.
- **Next trades:** nothing is built until roofing proves out (replies and sales). Start the next trade (likely HVAC, plumbing or general contractor) 4-6 weeks after roofing is getting sales.

## Considering (not in the plan)
Ideas under consideration only. Nothing here is scheduled, built, priced or promised to customers until the owner moves it into the plan.

### Done-for-you short videos (parked 2026-12-03)
- What: 4 short videos a month per customer, posted to their Google profile and Facebook (later Instagram/YouTube Shorts). Mostly automated: script, voiceover, captions, editing, posting.
- Honesty rule: videos are made from the customer's **own** job photos and clips, or are clearly general tips videos. Never AI footage presented as their work.
- Sequence: nothing built now. At about 50-100 website customers, pilot it as an add-on (~$99-149/month) with 10 customers and measure views and calls. Only if the pilot works, consider selling it to new businesses as its own branch with its own leads.
- Hard parts: posting needs access to their accounts; proving it brings calls.

### Branded texts (RCS) for the texting add-on (parked 2026-12-03)
- What: texts show the business's logo, name and a verified badge (RCS business messaging, available through Twilio). Falls back to a normal text on older phones.
- Sequence: after the normal texting approval (needs the DBA). Each customer would need their own verified sender, so it's extra paperwork per customer; decide then whether it's worth it.

### AI sales agent for small roofers (2026-11-28)
- What it would do: answer every inbound lead instantly (text, web form, missed call), qualify and book inspections; follow up on estimates that didn't close (day 2/7/21); win back past customers (post-storm check-ins, inspection reminders, review requests).
- What it would not do: cold call or cold text homeowners. TCPA requires prior consent for automated/AI-voice calls and texts (FCC 2024: AI voices count). Only people who contacted the roofer or are existing customers.
- Pricing idea: pay per booked inspection (about $75-150, verifiable on the calendar) plus a small base. A % of closed jobs is hard to verify, invites disputes, pays late, and may be regulated in some states (check before any % pricing).
- Prerequisites: texting live (A2P approved), calendar booking, access to the roofer's estimates, real customers to test with.
- Possible path: free trial with a few happy customers after the site is proven, measure inspections booked and jobs won, then decide.

### Instant roof estimates on customer sites (2026-11-28)
- Homeowner enters an address and gets a roof size and price range; contact details required for the exact quote. Roof data from Google Solar API (cents per lookup; check pricing); roofer sets their price per square; always shown as a range, labeled as an estimate.
- Caveats: about 5-10% accuracy on simple roofs, worse on complex or tree-covered ones; some rural addresses have no data.
- Possible add-on around $100/month. First step if pursued: a 50-address coverage and accuracy test.

## Referral program (owner decision 2026-11-29)
Customers refer other businesses that need a website. For each referred customer who has paid and is still subscribed, the referrer gets $25 off their monthly website bill, up to 6 referrals ($150 = site free). No reward for the referred customer. Applied automatically as a Stripe coupon (roofline_referral_<amount>) on invoice.paid and recalculated when a referred customer cancels. The earlier "3 free months / first month free" idea is replaced. A roofer-run referral program for their own homeowner customers was considered and not adopted.

### Lead supply + two-channel outreach (discussed 2026-12-01, saved for later)
- Goal math: 1,000 subscribers in ~12 months = 3-5 new sites per business day. 18 months at 0.2% close = ~27k send-ready businesses/month; at 0.5% = ~11k/month. Each business gets 3 emails.
- Monthly lead feed idea: (A) first-time contacts across 20+ local-service trades nationwide, (B) re-contact non-responders after ~6 months with a new angle, (C) new businesses (license boards, permits) tracked until reachable. Assumptions to test: ~2M businesses in the pool, ~10% send-ready, re-contacts convert at ~half. Est. full-scale cost $3-6k/month.
- Email coverage findings: state license boards (TX TDLR, WA L&I, CA CSLB) have no email field. Sources WITH contractor emails: WA public-works intent filings (~39.7k companies with email, ~17.3k active licensed; 45% webmail), NYC DOB licenses (~42k with business email), city building-permit datasets (e.g. Mesa AZ 27k permits with contractor email). Waterfall lookup services (Apollo, Hunter, etc.) and owner-name pattern guessing are further options.
- New WA contractors: ~440 brand-new licenses/month; only ~8% on Google, few have a findable email. Postcards (~$0.50-1.20 each) were considered and parked (owner wants to stay with email for now).
- Two channels in parallel: email when we have an email; human cold calls when we only have a phone (no AI voice, no autodialer, no cold SMS: TCPA + WA CEMA + carrier rules). A call "yes" = consent to text or an email address, then the same pipeline (preview, audit page, AI assistant, checkout, dashboard); no cold emails after a yes; one record per business; any "no" stops all channels.
- Call desk design: next-business card (owner, phone, top 2 findings, preview), script with consent sentence, outcome buttons (Yes text / Yes email / Call back / Not now / No-DNC / Wrong number / No answer, max 3 tries), auto-logging + consent proof + per-caller scoreboard, DNC + calling-hours checks, no recording at first (two-party consent states). Callers: commission or part-time. Needs texting live (trade name + A2P).
