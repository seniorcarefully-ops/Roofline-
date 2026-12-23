import { createPool } from "./db.js";
import { migrate } from "./migrate.js";
import { activeNiche, activateNicheVersion, publishNicheVersion, refreshNiche } from "./niches/registry.js";
import { roofing } from "./niches/roofing.js";
import { discover } from "./research/discover.js";
import { auditProspects } from "./research/audit.js";
import { buildAndReview } from "./build/pipeline.js";
import { enrichLicenses } from "./research/enrich.js";

const [cmd, ...args] = process.argv.slice(2);
const pool = createPool();
try {
  await migrate(pool);
  if (!(await activeNiche(pool))) await activateNicheVersion(pool, await publishNicheVersion(pool, roofing), "cli");
  if (cmd === "discover") console.log(await discover(pool, args.join(" ")));
  else if (cmd === "audit") console.log("AUDIT " + JSON.stringify(await auditProspects(pool, Number(args[0] ?? 50), args[1] ? args[1].split(",") : undefined, null, false,
    args[2] ? (args[2].split("/").map(Number) as [number, number]) : null)));
  else if (cmd === "gbp-notify") console.log(JSON.stringify(await (await import("./readypin/gbp.js")).setupNotifications(args[0]!)));
  else if (cmd === "gscores") console.log(JSON.stringify(await (await import("./research/gscore.js")).scoreProspects(pool, Number(args[0] ?? 60))));
  else if (cmd === "build") console.log(JSON.stringify(await buildAndReview(pool, Number(args[0])), null, 1));
  else if (cmd === "licenses") console.log(await enrichLicenses(pool));
  else if (cmd === "build-name") {
    const r = await pool.query(`SELECT id FROM prospects WHERE business_name = $1`, [args.join(" ")]);
    if (!r.rowCount) throw new Error("no prospect with that name");
    const out = await buildAndReview(pool, Number(r.rows[0].id));
    console.log(JSON.stringify({ verdict: out.verdict, url: (out as any).url, failed: (out as any).checks?.filter((c: any) => !c.pass) }));
  }
  else if (cmd === "niche-refresh") console.log(await refreshNiche(pool, roofing, "cli"));
  else if (cmd === "twilio-numbers") {
    const t = await import("./sms/twilio.js");
    console.log(JSON.stringify({ owned: await t.listOwnedNumbers(), available: await t.searchNumbers(args[0] ?? "509") }));
  }
  else if (cmd === "twilio-buy") {
    const t = await import("./sms/twilio.js");
    if (!/^\+1\d{10}$/.test(args[0] ?? "")) throw new Error("usage: twilio-buy +1XXXXXXXXXX");
    console.log(JSON.stringify(await t.buyNumber(args[0]!, "Roofline main")));
  }
  else if (cmd === "sms-test") {
    // Owner test only: one message to a number the owner gave permission for.
    const t = await import("./sms/twilio.js");
    const to = args[0]!;
    if (!/^\+1\d{10}$/.test(to)) throw new Error("usage: sms-test +1XXXXXXXXXX");
    const r = await t.sendSms(to, "Roofline Websites test: this is the Roofline Websites number (509) 390-8200. Reply STOP to opt out.", "+15093908200");
    await pool.query(`INSERT INTO messages(channel, direction, idempotency_key, provider_id, status, body, meta) VALUES ('sms','outbound',$1,$2,$3,$4,$5)`,
      [`sms-test:${r.sid}`, r.sid, r.status, "owner test", JSON.stringify({ to })]);
    await new Promise((res) => setTimeout(res, 15000));
    console.log(JSON.stringify({ sent: r, after15s: await t.messageStatus(r.sid) }));
  }
  else if (cmd === "ai-test") {
    const { claude, CONVERSATION_MODEL } = await import("./ai/client.js");
    const m = await claude.messages.create({
      model: CONVERSATION_MODEL, max_tokens: 200,
      output_config: { effort: "low" },
      messages: [{ role: "user", content: "Reply with exactly: Roofline Websites assistant online." }],
    } as any);
    const text = m.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
    console.log(JSON.stringify({ stop: m.stop_reason, text, usage: m.usage }));
  }
  else if (cmd === "ai-eval") console.log(JSON.stringify(await (await import("./ai/eval.js")).runEval()));
  else if (cmd === "find-emails") console.log(await (await import("./research/emails.js")).findEmails(pool, Number(args[0] ?? 50), { verify: args[1] !== "noverify" }));
  else if (cmd === "verify-emails") console.log(await (await import("./research/emails.js")).verifyPending(pool, Number(args[0] ?? 100)));
  else if (cmd === "outreach-check" || cmd === "outreach-on") {
    // Owner go-live (2026-12-07): outreach-check reports only; outreach-on unpauses, queues today's batch and starts the campaign.
    const I = await import("./outreach/instantly.js");
    const { checkInitialEmailGate } = await import("./outreach/gate.js");
    console.log("OUT health " + JSON.stringify(await I.emailHealth()));
    const ids = (await pool.query(`SELECT id FROM prospects WHERE (website_state = 'ready_to_send' OR (website_state = 'none' AND outreach_template IS DISTINCT FROM 'no_website' AND prospect_state = 'qualified')) AND contact_verified AND fit_score >= 60 ORDER BY fit_score DESC LIMIT 300`)).rows;
    const tally: Record<string, number> = {}; let ok = 0; const stale: number[] = [];
    for (const r of ids) { const g = await checkInitialEmailGate(pool, r.id); const rs = g.reasons.filter((x) => x !== "outreach is paused"); if (rs.some((x) => x.startsWith("website not re-checked"))) stale.push(r.id); if (!rs.length) ok++; else for (const x of rs) tally[x.replace(/[0-9]+/g, "#").slice(0, 80)] = (tally[x.replace(/[0-9]+/g, "#").slice(0, 80)] ?? 0) + 1; }
    console.log("OUT ready " + ok + " of " + ids.length + " blocked " + JSON.stringify(tally));
    if (args[0] === "reaudit" && stale.length) { const st = (await pool.query(`SELECT DISTINCT prospect_state FROM prospects WHERE id = ANY($1)`, [stale])).rows.map((r) => r.prospect_state);
      console.log("OUT reaudit " + JSON.stringify(await auditProspects(pool, stale.length, st, stale, true))); }
    if (cmd === "outreach-on") {
      await pool.query(`UPDATE settings SET outreach_paused = false`);
      await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('system','outreach','outreach_unpaused','owner',$1)`, [{ via: "owner request in chat 2026-12-07" }]);
      console.log("OUT queued " + JSON.stringify(await I.queueLeads(pool, { minScore: 60, limit: Number(process.env.DAILY_QUEUE) || 40, niche: "roofing" }), (k, v) => k === "blocked" ? v.length : v));
      const id = await I.ensureCampaign("roofing");
      const c: any = await I.campaignStatus(id);
      if (c.status !== 1) await (await import("./outreach/instantly.js")).activateCampaign(id);
      console.log("OUT campaign " + id + " status " + (await I.campaignStatus(id) as any).status);
    }
  }
  else if (cmd === "recheck-queued") {
    // Owner 2026-12-07: re-check queued-but-unsent first emails under the new fit rules; pull the ones that fail.
    const I = await import("./outreach/instantly.js");
    const { checkInitialEmailGate } = await import("./outreach/gate.js");
    const { judgeFit } = await import("./research/fitcheck.js");
    const sent = new Set<string>(((await I.instantlyApi("GET", "/api/v2/emails?limit=100&campaign_id=" + args[0])).items ?? []).map((e: any) => String(e.to_address_email_list).toLowerCase()));
    const rows = (await pool.query(`SELECT m.id mid, p.id, p.business_name, lower(p.contact_email) email FROM messages m JOIN prospects p ON p.id = m.prospect_id
      WHERE m.idempotency_key LIKE 'initial_email:%' AND NOT coalesce((m.meta->>'test')::bool, false) AND m.meta->>'campaign' = $1`, [args[0]])).rows;
    for (const r of rows) {
      if (sent.has(r.email)) { console.log("OUT sent " + r.business_name); continue; }
      const v = await judgeFit(pool, Number(r.id)).catch(() => null);
      const g = await checkInitialEmailGate(pool, Number(r.id));
      const bad = g.reasons.filter((x) => x !== "initial email already sent");
      if (!v) bad.push("fit check failed");
      if (bad.length) {
        await I.removeLeadEverywhere(r.email);
        await pool.query(`DELETE FROM messages WHERE id = $1`, [r.mid]);
        await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('prospect',$1,'unqueued','system',$2)`, [String(r.id), { reasons: bad }]);
        console.log("OUT removed " + r.business_name + " :: " + bad.join("; ") + " :: " + (v?.reason ?? ""));
      } else console.log("OUT keep " + r.business_name + " :: " + v?.reason);
    }
  }
  else if (cmd === "unqueue-fix") {
    // Lead removal silently failed on 2026-12-07 (DELETE content-type bug); redo it for every prospect the fit check pulled.
    const I = await import("./outreach/instantly.js");
    const r = await pool.query(`SELECT DISTINCT p.id, p.business_name, p.contact_email FROM events e JOIN prospects p ON p.id::text = e.subject_id
      WHERE e.track = 'unqueued' AND p.contact_email IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM messages x WHERE x.prospect_id = p.id AND x.direction = 'inbound')`);
    for (const x of r.rows) console.log("OUT " + x.business_name + " removed=" + await I.removeLeadEverywhere(x.contact_email).catch((e) => "ERR " + e.message));
  }
  else if (cmd === "restore-unqueued-msgs") {
    // The 25 pulled on 2026-12-07 had in fact been emailed (removal failed); put their first-email records back so they count and are never emailed twice.
    const r = await pool.query(`INSERT INTO messages(prospect_id, channel, direction, idempotency_key, status, body, meta)
      SELECT DISTINCT p.id, 'email', 'outbound', 'initial_email:' || p.id, 'sent', '(sent before the fit check; text not kept)', jsonb_build_object('campaign', $1::text, 'note', 'restored')
      FROM events e JOIN prospects p ON p.id::text = e.subject_id WHERE e.track = 'unqueued' ON CONFLICT (idempotency_key) DO NOTHING`, [args[0]]);
    console.log("OUT restored " + r.rowCount);
    await pool.query(`UPDATE messages SET created_at = '2026-12-07T22:30:00Z' WHERE meta->>'note' = 'restored'`);
  }
  else if (cmd === "geo-backfill") {
    // Map location for prospects that have a preview (needed for the no-repeat radius). One cheap Places lookup each.
    const { placeDetails } = await import("./build/assemble.js");
    const rows = (await pool.query(`SELECT id, place_id FROM prospects WHERE lat IS NULL AND place_id IS NOT NULL AND id IN (SELECT prospect_id FROM previews)`)).rows;
    let n = 0;
    for (const r of rows) { try { const d = await placeDetails(r.place_id); if (d.location) { await pool.query(`UPDATE prospects SET lat=$2, lng=$3 WHERE id=$1`, [r.id, d.location.latitude, d.location.longitude]); n++; } } catch (e) { console.error(r.id, e instanceof Error ? e.message : e); } }
    console.log(`OUT located ${n}/${rows.length}`);
  }
  else if (cmd === "looks") {
    const rows = (await pool.query(`SELECT s.prospect_id, p.business_name, s.lat, s.lng, s.layout, s.font, s.accent, c.livemode FROM site_looks s JOIN prospects p ON p.id = s.prospect_id LEFT JOIN customers c ON c.prospect_id = s.prospect_id ORDER BY s.locked_at`)).rows;
    for (const r of rows) console.log("OUT " + JSON.stringify(r));
    if (args[0]) console.log("OUT preview " + args[0] + " " + JSON.stringify(await (await import("./build/looks.js")).lookFor(pool, args[0])));
  }
  else if (cmd === "lock-looks") {
    // Lock the look of every existing customer's site (no-repeat rule), then report.
    const { lockLook } = await import("./build/looks.js");
    const rows = (await pool.query(`SELECT prospect_id FROM customers WHERE prospect_id IS NOT NULL`)).rows;
    for (const r of rows) console.log("OUT " + r.prospect_id + " " + JSON.stringify(await lockLook(pool, r.prospect_id).catch((e) => String(e))));
  }
  else if (cmd === "stats") console.log("OUT " + JSON.stringify(await (await import("./owner/stats.js")).ownerStats(pool)));
  else if (cmd === "opens") {
    const { isBot } = await import("./owner/views.js");
    const r = await pool.query(`SELECT p.business_name, e.track, e.created_at, e.detail->>'ua' ua FROM events e JOIN prospects p ON p.id::text = e.subject_id
      WHERE e.track IN ('optin_view','preview_view') AND e.created_at > now() - interval '2 days' ORDER BY e.id`);
    for (const x of r.rows) console.log("OUT " + (isBot(x.ua) ? "bot " : "REAL ") + x.business_name + " " + x.track + " " + x.created_at.toISOString() + " " + String(x.ua).slice(0, 90));
  }
  else if (cmd === "views") {
    const r = await pool.query(`SELECT track, created_at, coalesce(detail->>'ua', detail::text) ua FROM events WHERE subject_type = 'prospect' AND subject_id = $1 AND track IN ('optin_view','preview_view','fit_check','unqueued','owner_stopped','instantly','reply_decision','unsubscribe','prospect_state') ORDER BY id`, [args[0]]);
    for (const x of r.rows) console.log("OUT " + JSON.stringify(x));
  }
  else if (cmd === "queued-list") {
    const r = await pool.query(`SELECT p.id, (SELECT token FROM previews WHERE prospect_id = p.id ORDER BY version DESC LIMIT 1) tok, (SELECT thumb IS NOT NULL FROM previews WHERE prospect_id = p.id ORDER BY version DESC LIMIT 1) th, p.business_name, p.website_url, p.google_review_count rv, p.google_rating rt, p.fit_score, p.site_builder, p.page_speed->>'score' AS speed,
      (SELECT string_agg(f.code, ',') FROM audit_findings f WHERE f.prospect_id = p.id AND f.verified) AS f
      FROM messages m JOIN prospects p ON p.id = m.prospect_id WHERE m.idempotency_key LIKE 'initial_email:%' AND NOT coalesce((m.meta->>'test')::bool, false) ORDER BY p.google_review_count DESC NULLS LAST`);
    for (const x of r.rows) console.log("OUT " + JSON.stringify(x));
  }
  else if (cmd === "email-report") {
    const r = await pool.query(`SELECT detail->>'status' AS status, (detail->>'catch_all')::bool AS catch_all, split_part(detail->>'email','@',2) AS domain_kind,
      count(*) FROM events WHERE track='email_verify' GROUP BY 1,2,3 ORDER BY 4 DESC`);
    console.log(JSON.stringify(r.rows.map((x) => ({ ...x, domain_kind: /gmail|yahoo|hotmail|outlook|aol|icloud|comcast/.test(x.domain_kind) ? "webmail" : "own-domain" }))));
  }
  else if (cmd === "email-reapply") {
    // Re-apply recorded verification results (no new checks, no credits).
    const r = await pool.query(`UPDATE prospects p SET contact_verified = true
      FROM (SELECT DISTINCT ON (subject_id) subject_id, detail FROM events WHERE track='email_verify' ORDER BY subject_id, id DESC) e
      WHERE e.subject_id = p.id::text AND e.detail->>'status' IN ('valid','verified') AND NOT (e.detail->>'catch_all')::bool
        AND p.contact_email = e.detail->>'email'`);
    // Published-on-own-site catch-all addresses (approved 2026-11-20): sendable, flagged, capped in the queue.
    const c = await pool.query(`UPDATE prospects p SET contact_verified = true, contact_catch_all = true
      FROM (SELECT DISTINCT ON (subject_id) subject_id, detail FROM events WHERE track IN ('email_verify','email_search') ORDER BY subject_id, id DESC) e
      WHERE e.subject_id = p.id::text AND e.detail->>'status' IN ('valid','verified') AND (e.detail->>'catch_all')::bool
        AND p.contact_email IS NOT NULL AND lower(p.contact_email) = lower(coalesce(e.detail->>'email', e.detail->>'chosen'))`);
    console.log({ markedVerified: r.rowCount, catchAllPublished: c.rowCount });
  }
  else if (cmd === "score") console.log(JSON.stringify(await (await import("./research/score.js")).scoreAll(pool)));
  else if (cmd === "guess-emails") console.log(await (await import("./research/emails.js")).guessEmails(pool, Number(args[0] ?? 50)));
  else if (cmd === "queue-leads") console.log(JSON.stringify(await (await import("./outreach/instantly.js")).queueLeads(pool, { minScore: Number(args[0] ?? 60), limit: Number(args[1] ?? 50), niche: args[2] ?? "roofing" })));
  else if (cmd === "ensure-campaign") console.log(await (await import("./outreach/instantly.js")).ensureCampaign(args[0] ?? "roofing"));
  else if (cmd === "discover-niche") {
    // Discover for a specific niche without changing which niche is live: discover-niche <niche> <area>
    const { NICHES } = await import("./niches/index.js");
    const cfg = NICHES[args[0]!]; if (!cfg) throw new Error("unknown niche");
    const latest = (await pool.query(`SELECT id, config FROM niche_versions WHERE niche_id = $1 ORDER BY version DESC LIMIT 1`, [cfg.niche])).rows[0];
    const id = latest && JSON.stringify(latest.config) === JSON.stringify(cfg) ? Number(latest.id) : await publishNicheVersion(pool, cfg);
    console.log(await discover(pool, args.slice(1).join(" "), 3, { id, config: cfg }));
  }
  else if (cmd === "build-top") {
    // Build a preview for the best qualified prospect of a niche: build-top <niche>
    const r = await pool.query(`SELECT p.id, p.business_name FROM prospects p JOIN niche_versions v ON v.id = p.niche_version_id
      WHERE v.niche_id = $1 AND p.prospect_state = 'qualified' AND p.website_state = 'none'
      ORDER BY (SELECT count(*) FROM audit_findings f WHERE f.prospect_id = p.id) DESC, p.google_review_count DESC NULLS LAST LIMIT 1`, [args[0]]);
    if (!r.rowCount) throw new Error("no qualified prospect");
    const out: any = await buildAndReview(pool, Number(r.rows[0].id));
    console.log(JSON.stringify({ business: r.rows[0].business_name, verdict: out.verdict, url: out.url, optin: out.url?.replace("/p/", "/s/"), failed: out.checks?.filter((c: any) => !c.pass) }));
  }
  else if (cmd === "examples") {
    // Re-audit (branding) and build previews for N qualified roofers that have no preview yet.
    const n = Number(args[0] ?? 6);
    const ids = (await pool.query(`SELECT p.id FROM prospects p JOIN niche_versions v ON v.id = p.niche_version_id
      WHERE v.niche_id = 'roofing' AND p.prospect_state = 'qualified' AND p.website_state = 'none' AND p.place_id IS NOT NULL
      ORDER BY p.fit_score DESC NULLS LAST, p.id LIMIT $1`, [n * 2])).rows.map((r) => Number(r.id));
    console.log(JSON.stringify(await auditProspects(pool, ids.length, ["qualified"], ids)));
    await (await import("./research/score.js")).scoreAll(pool);
    const ok = (await pool.query(`SELECT id, business_name, site_builder, agency_credit, brand_color, brand_logo IS NOT NULL AS logo, fit_score FROM prospects
      WHERE id = ANY($1) AND prospect_state = 'qualified' AND agency_credit IS NULL ORDER BY fit_score DESC LIMIT $2`, [ids, n])).rows;
    for (const p of ok) {
      const out: any = await buildAndReview(pool, Number(p.id)).catch((e) => ({ verdict: "error", error: String(e) }));
      console.log("EXAMPLE " + JSON.stringify({ ...p, verdict: out.verdict, url: out.url, error: out.error }));
    }
  }
  else if (cmd === "rebuild") {
    // Owner-requested rebuild of specific previews: re-audit, rescore, rebuild (new preview version).
    const ids = args[0]!.split(",").map(Number);
    console.log(JSON.stringify(await auditProspects(pool, ids.length, ["qualified"], ids)));
    await (await import("./research/score.js")).scoreAll(pool);
    for (const id of ids) {
      const p = (await pool.query(`SELECT id, business_name, prospect_state, website_state, brand_color, site_builder, agency_credit, site_facts FROM prospects WHERE id = $1`, [id])).rows[0];
      if (p.prospect_state !== "qualified") { console.log("EXAMPLE " + JSON.stringify({ ...p, skipped: "no longer qualified" })); continue; }
      await pool.query(`UPDATE prospects SET website_state = 'none', revision_count = 0 WHERE id = $1`, [id]);
      await pool.query(`INSERT INTO events(subject_type, subject_id, track, to_state, actor, detail) VALUES ('prospect',$1,'website_state','none','owner_rebuild',$2)`, [String(id), { reason: "design update" }]);
      const out: any = await buildAndReview(pool, id).catch((e) => ({ verdict: "error", error: String(e) }));
      console.log("EXAMPLE " + JSON.stringify({ ...p, verdict: out.verdict, url: out.url, error: out.error }));
    }
  }
  else if (cmd === "review-checks") {
    const r = await pool.query(`SELECT r.verdict, r.checks FROM reviews r JOIN previews pv ON pv.id = r.preview_id WHERE pv.prospect_id = $1 ORDER BY r.id DESC LIMIT 1`, [Number(args[0])]);
    console.log("CHECKS " + JSON.stringify(r.rows[0]?.checks?.filter((c: any) => !c.pass)));
  }
  else if (cmd === "domain-probe") console.log(JSON.stringify(await (await import("./domains/registrar.js")).probeRegistrar(args[0], args[1]), null, 1));
  else if (cmd === "speed-backfill") console.log(JSON.stringify(await (await import("./build/pipeline.js")).speedBackfill(pool, Number(args[0] ?? 40))));
  else if (cmd === "edit-dryrun-site") console.log(JSON.stringify(await (await import("./edits/editor.js")).interpretForToken(pool, args[0]!, args.slice(1).join(" ")), null, 1));
  else if (cmd === "sms-start-billing") {
    // Texting is live for this customer: end the pre-order hold so billing starts today.
    const sub = (await pool.query(`SELECT stripe_subscription_id FROM subscriptions WHERE customer_id = $1 AND service = 'sms' AND status = 'trialing' ORDER BY id DESC LIMIT 1`, [Number(args[0])])).rows[0];
    if (!sub) console.log("no pre-order found"); else console.log(JSON.stringify((await (await import("./billing/checkout.js")).startSmsBilling(sub.stripe_subscription_id)).status));
  }
  else if (cmd === "find") {
    // Look up audit/preview links by business name (owner convenience).
    const r = await pool.query(`SELECT p.id, p.business_name, (SELECT token FROM previews WHERE prospect_id = p.id ORDER BY version DESC LIMIT 1) AS token,
      p.page_speed IS NOT NULL AS speed, (SELECT count(*)::int FROM evidence_images e WHERE e.prospect_id = p.id AND e.key LIKE 'new-%') AS crops
      FROM prospects p WHERE p.business_name ILIKE $1 LIMIT 5`, [`%${args.join(" ")}%`]);
    console.log("FIND " + JSON.stringify(r.rows));
  }
  else if (cmd === "tuneup-dryrun") console.log("TUNEUP " + JSON.stringify(await (await import("./edits/tuneup.js")).tuneUpDryRun(pool, args[0]!)));
  else if (cmd === "rethumb") console.log(JSON.stringify(await (await import("./build/pipeline.js")).rethumbAll(pool)));
  else if (cmd === "email-test") {
    const { sendEmail } = await import("./leads/email.js");
    console.log("SENT " + await sendEmail({ to: args[0]!, subject: "TEST · Roofline server can send lead emails",
      text: "This is a test from the Roofline server. Lead emails are working.", html: "<p>This is a test from the Roofline server. Lead emails are working.</p>" }));
  }
  else if (cmd === "edit-dryrun") {
    const E = await import("./edits/editor.js");
    for (const t of ["Please add metal roofing and gutter guards to our services", "Change our phone number to 253-555-0199",
      "Can you add that we are family owned since 1998 and change the headline to Tacoma's honest roofers",
      "Here is a new photo of our crew, please put it on the homepage", "We are licensed and insured in Oregon too, add that",
      "Make the buttons navy blue", "Add a page for our gutter cleaning service"])
      console.log("DRY " + JSON.stringify({ request: t, ...(await E.interpret(t)) }));
  }
  else if (cmd === "process-edits") console.log(JSON.stringify(await (await import("./edits/editor.js")).processOpenRequests(pool)));
  else if (cmd === "pipeline-report") {
    const q = async (sql: string) => (await pool.query(sql)).rows;
    console.log("REPORT " + JSON.stringify({
      total: await q(`SELECT count(*)::int n FROM prospects`),
      byState: await q(`SELECT prospect_state, count(*)::int n FROM prospects GROUP BY 1 ORDER BY 2 DESC`),
      qualified: await q(`SELECT count(*)::int n, count(*) FILTER (WHERE contact_email IS NOT NULL)::int with_email,
        count(*) FILTER (WHERE contact_verified)::int verified, count(*) FILTER (WHERE contact_verified AND fit_score >= 60)::int send_ready_score,
        count(*) FILTER (WHERE website_state = 'ready_to_send')::int preview_ready,
        count(*) FILTER (WHERE contact_verified AND website_state = 'ready_to_send' AND fit_score >= 60)::int fully_ready,
        count(*) FILTER (WHERE agency_credit IS NOT NULL)::int agency FROM prospects WHERE prospect_state = 'qualified'`),
      noWebsite: await q(`SELECT count(*)::int n, count(*) FILTER (WHERE contact_verified)::int verified FROM prospects WHERE website_url IS NULL AND google_review_count >= 5`),
      areasDone: await q(`SELECT count(DISTINCT detail->>'query_area')::int n FROM events WHERE track='prospect_state' AND to_state='discovered'`),
    }));
  }
  else if (cmd === "test-buy-link") {
    // Owner's real test purchase: an approved preview on the $120-now side of the offer test (odd id), tagged e2e_test so it never counts.
    const r = (await pool.query(`SELECT p.id, p.business_name, pv.token FROM prospects p JOIN previews pv ON pv.prospect_id = p.id
      WHERE p.id % 2 = 1 AND p.prospect_state <> 'purchased' AND NOT EXISTS (SELECT 1 FROM customers c WHERE c.prospect_id = p.id)
        AND (SELECT verdict FROM reviews WHERE preview_id = pv.id ORDER BY id DESC LIMIT 1) = 'approved'
      ORDER BY pv.id DESC LIMIT 1`)).rows[0];
    if (!r) console.log("TEST_BUY none");
    else {
      await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('prospect',$1,'e2e_test','owner_test',$2)`, [String(r.id), { reason: "owner live test purchase" }]);
      console.log("TEST_BUY " + JSON.stringify({ id: r.id, business: r.business_name, url: `${process.env.APP_BASE_URL ?? "https://rooflinewebsites.com"}/p/${r.token}` }));
    }
  }
  else if (cmd === "send-test-apology") {
    // One-off, owner-approved (2026-12-04): apology to the business whose address got a test-purchase welcome email.
    const id = Number(process.argv[3]);
    const p = (await pool.query(`SELECT p.contact_email FROM prospects p WHERE p.id = $1
      AND EXISTS (SELECT 1 FROM events e WHERE e.subject_type = 'prospect' AND e.subject_id = p.id::text AND e.track = 'e2e_test')
      AND NOT EXISTS (SELECT 1 FROM events e WHERE e.subject_type = 'prospect' AND e.subject_id = p.id::text AND e.track = 'test_apology')`, [id])).rows[0];
    if (!p?.contact_email) { console.log("APOLOGY not sent (not a test prospect, no email, or already sent)"); }
    else {
      const text = "Hi, you may have received a welcome email and receipt from Roofline Websites. That was a test on our end and was sent to you by mistake. No account was created for you and nothing was charged. Sorry for the confusion.\n\n– Cole";
      const { sendEmail } = await import("./leads/email.js");
      const mid = await sendEmail({ to: p.contact_email, from: "Cole at Roofline Websites <hello@mail.rooflinewebsites.com>", replyTo: process.env.OWNER_EMAIL,
        subject: "Sorry about that email", text, html: `<p>${text.replace(/\n/g, "<br>")}</p>` });
      await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('prospect', $1, 'test_apology', 'owner', $2)`, [String(id), { resend_id: mid }]);
      console.log("APOLOGY sent " + mid);
    }
  }
  else if (cmd === "vendor-check") console.log("VENDORS " + JSON.stringify(await (await import("./ops/vendors.js")).vendorChecks()));
  else if (cmd === "domain-e2e") {
    // Owner-approved (2026-12-04) end-to-end domain test on the owner's live test customer (e2e_test prospect only).
    // buy -> DNS -> Render custom domain -> verify -> HTTPS. The test domain serves a neutral page, never the business's site.
    const [sub, name] = args;
    const c = (await pool.query(`SELECT c.id FROM customers c WHERE c.livemode AND EXISTS (SELECT 1 FROM events e WHERE e.subject_type = 'prospect'
      AND e.subject_id = c.prospect_id::text AND e.track = 'e2e_test') ORDER BY c.id DESC LIMIT 1`)).rows[0];
    if (!c) throw new Error("no live owner test customer");
    const R = await import("./domains/registrar.js"), D = await import("./domains/domains.js");
    if (sub === "options") console.log("E2E " + JSON.stringify(await R.availableDomains([name!])));
    else if (sub === "buy") console.log("E2E " + JSON.stringify(await R.buyAndConnect(pool, Number(c.id), name!)));
    else if (sub === "check") console.log("E2E " + JSON.stringify(await D.checkPendingDomains(pool)));
    else if (sub === "connect") console.log("E2E " + JSON.stringify(await D.connectDomain(pool, Number(c.id), name!)));
    else if (sub === "cleanup") {
      const d = (await pool.query(`SELECT id, domain, render_id FROM customer_domains WHERE customer_id = $1 AND domain = $2`, [c.id, name])).rows[0];
      await R.pb(`/domain/updateAutoRenew/${name}`, { status: "off" }).catch((e) => console.log("autorenew", String(e)));
      const key = process.env.RENDER_API_KEY;
      const del = await fetch(`https://api.render.com/v1/services/${process.env.RENDER_SERVICE_ID ?? "srv-dbuui156e07s73enuvk0"}/custom-domains/${encodeURIComponent(d?.render_id ?? name!)}`, { method: "DELETE", headers: { Authorization: `Bearer ${key}` } });
      if (d) await pool.query(`UPDATE customer_domains SET status = 'removed', auto_renew = false WHERE id = $1`, [d.id]);
      console.log("E2E cleanup " + JSON.stringify({ render: del.status, row: !!d }));
    }
  }
  else if (cmd === "restore-check") {
    // Backup restore test: compare row counts of key tables in the live DB and a restored copy (RESTORE_TEST_DATABASE_URL).
    const url = process.env.RESTORE_TEST_DATABASE_URL; if (!url) throw new Error("RESTORE_TEST_DATABASE_URL not set");
    const copy = new (await import("pg")).default.Pool({ connectionString: url });
    const tables = ["prospects", "previews", "customers", "subscriptions", "events", "messages", "audit_findings", "billing_events"];
    const out: Record<string, [number, number]> = {};
    for (const t of tables) out[t] = [Number((await pool.query(`SELECT count(*) FROM ${t}`)).rows[0].count), Number((await copy.query(`SELECT count(*) FROM ${t}`)).rows[0].count)];
    await copy.end();
    console.log("RESTORE_CHECK " + JSON.stringify(out));
  }
  else if (cmd === "reaudit-sample") {
    // Owner review: re-audit a few previewed prospects that have problems a screenshot can show, then print their audit links.
    const n = Number(args[0] ?? 3);
    const rows = (await pool.query(`SELECT DISTINCT ON (p.id) p.id, pv.token FROM prospects p JOIN previews pv ON pv.prospect_id = p.id
      WHERE p.prospect_state = 'qualified' AND EXISTS (SELECT 1 FROM audit_findings f WHERE f.prospect_id = p.id
        AND f.code IN ('mobile_overflow','small_text','no_tap_to_call','stale_copyright','broken_links'))
      ORDER BY p.id, pv.id DESC LIMIT $1`, [n])).rows;
    const r = await auditProspects(pool, rows.length, ["qualified"], rows.map((x) => x.id), true);
    const base = process.env.APP_BASE_URL ?? "https://rooflinewebsites.com";
    const out = [];
    for (const x of rows) out.push({ id: x.id, url: `${base}/s/${x.token}`, findings: (await pool.query(`SELECT code, evidence_path FROM audit_findings WHERE prospect_id = $1`, [x.id])).rows });
    console.log("SAMPLE " + JSON.stringify({ r, out }));
  }
  else if (cmd === "reaudit") {
    // Re-run the audit checks for specific prospects (any state); previews and links stay the same.
    const ids = String(args[0] ?? "").split(",").map(Number).filter(Boolean);
    const states = (await pool.query(`SELECT DISTINCT prospect_state FROM prospects WHERE id = ANY($1)`, [ids])).rows.map((r) => r.prospect_state);
    console.log("REAUDIT " + JSON.stringify(await auditProspects(pool, ids.length, states, ids, true)));
  }
  else if (cmd === "preview-url") {
    const r = (await pool.query(`SELECT token FROM previews WHERE prospect_id = $1 ORDER BY id DESC LIMIT 1`, [Number(process.argv[3])])).rows[0];
    console.log("PREVIEW_URL " + JSON.stringify(r ? { url: `${process.env.APP_BASE_URL ?? "https://rooflinewebsites.com"}/s/${r.token}` } : null));
  }
  else if (cmd === "test-buy-email") {
    const r = (await pool.query(`SELECT c.email IS NULL AS no_cust_email, (c.email = p.contact_email) AS cust_is_prospect,
      (c.lead_email = p.contact_email) AS lead_is_prospect, split_part(c.email, '@', 2) AS cust_domain, split_part(p.contact_email, '@', 2) AS prospect_domain,
      (SELECT count(*) FROM messages m WHERE m.prospect_id = c.prospect_id AND m.direction = 'out' AND m.created_at > now() - interval '1 day') AS msgs_to_prospect
      FROM customers c LEFT JOIN prospects p ON p.id = c.prospect_id WHERE c.id = $1`, [Number(process.argv[3])])).rows;
    console.log("TEST_EMAIL " + JSON.stringify(r));
  }
  else if (cmd === "test-buy-check") {
    const q = async (sql: string) => (await pool.query(sql)).rows;
    console.log("TEST_CHECK " + JSON.stringify({
      customers: await q(`SELECT c.id, c.prospect_id, c.livemode, c.created_at, c.welcome_sent_at IS NOT NULL AS welcomed,
        (SELECT json_agg(json_build_object('service', s.service, 'status', s.status, 'cancel_at_period_end', s.cancel_at_period_end)) FROM subscriptions s WHERE s.customer_id = c.id) AS subs
        FROM customers c ORDER BY c.id DESC LIMIT 3`),
      stripeEvents: await q(`SELECT type, created FROM billing_events WHERE stripe_event_id LIKE 'evt_%' ORDER BY created DESC LIMIT 12`),
      ownerAlerts: await q(`SELECT detail->>'subject' AS subject, created_at FROM events WHERE track = 'owner_alert' AND created_at > now() - interval '3 hours' ORDER BY id DESC LIMIT 10`),
    }));
  }
  else if (cmd === "price-subs") for (const p of args) console.log("PRICESUBS " + p + " " + JSON.stringify(((await (await import("./billing/stripe.js")).stripe("GET", "/v1/subscriptions", { price: p, status: "all", limit: 50 })).data).map((s: any) => [s.id, s.status, s.livemode])));
  else if (cmd === "launch-status") console.log("LAUNCH " + JSON.stringify((await (await import("./owner/launch.js")).launchChecklist(pool)).map((i) => [i.name, i.done])));
  else if (cmd === "inbox-setup") console.log("INBOX " + JSON.stringify(await (await import("./inbox/hello.js")).setupInboxWebhook(pool, process.env.APP_BASE_URL ?? "https://rooflinewebsites.com")));
  else if (cmd === "inbox-log") console.log("INBOXLOG " + JSON.stringify((await pool.query(`SELECT created_at, subject_id, detail FROM events WHERE track = 'hello_inbox' ORDER BY id DESC LIMIT 10`)).rows));
  else if (cmd === "test-candidates") console.log("CANDS " + JSON.stringify((await pool.query(`SELECT p.id, p.business_name, p.fit_score, (SELECT pv.token FROM previews pv WHERE pv.prospect_id = p.id ORDER BY version DESC LIMIT 1) AS token FROM prospects p WHERE p.prospect_state = 'qualified' AND p.place_id IS NOT NULL AND COALESCE(p.outreach_template,'website_audit') <> 'no_website' AND p.website_state IN ('none','approved','ready_to_send') AND NOT EXISTS (SELECT 1 FROM customers c WHERE c.prospect_id = p.id) ORDER BY p.fit_score DESC NULLS LAST LIMIT 8`)).rows));
  else if (cmd === "prospect-brand") console.log("PBRAND " + JSON.stringify((await pool.query(`SELECT id, business_name, website_url, brand_color, site_builder, brand_logo IS NOT NULL AS has_logo, (SELECT brief->'branding'->>'accent' FROM previews WHERE prospect_id = p.id ORDER BY version DESC LIMIT 1) AS preview_accent, (SELECT created_at FROM previews WHERE prospect_id = p.id ORDER BY version DESC LIMIT 1) AS preview_at FROM prospects p WHERE id = ANY($1::bigint[])`, [args.map(Number)])).rows));
  else if (cmd === "ensure-price") console.log("ENSURE_PRICE " + JSON.stringify(await (await import("./billing/setup.js")).ensureCatalog(args[0])));
  else if (cmd === "rp-leads") { const L = await import("./readypin/leads.js"); const { asReadypin } = await import("./costs/meter.js"); console.log("RP_LEADS " + JSON.stringify({ removed: await L.pruneLeads(pool), ...(await L.importLeads(pool, Number(args[0]) || 30)), google: await asReadypin(() => L.checkGoogle(pool, Number(args[1]) || 2000)) })); }
  else if (cmd === "rp-leads-google") {
    // Sample check: how many listed leads already have a Google listing (name or phone match). Readypin's Google allowance.
    const n = Number(args[0]) || 20, { findBusiness } = await import("./research/gscore.js"), { asReadypin } = await import("./costs/meter.js");
    const norm = (s: string) => s.toLowerCase().replace(/\b(llc|inc|corp|co|company|ltd|pllc|the)\b/g, "").replace(/[^a-z0-9]/g, "");
    for (const list of ["call", "email"]) {
      const rows = (await pool.query(`SELECT business_name, city, state FROM rp_leads WHERE list = $1 ORDER BY random() LIMIT $2`, [list, n])).rows;
      let found = 0; const out: string[] = [];
      for (const r of rows) {
        const c = await asReadypin(() => findBusiness(r.business_name, [r.city, r.state].filter(Boolean).join(", "))).catch(() => []);
        const nm = norm(r.business_name), hit = c.find((x: any) => { const pn = norm(x.name); return pn.length > 3 && (pn.includes(nm) || nm.includes(pn)); });
        if (hit) found++; out.push(`${r.business_name} (${r.city}) -> ${hit ? "FOUND " + hit.name : "not found"}`);
      }
      console.log(`RPGOOGLE ${list} ${found}/${rows.length}\n` + out.join("\n"));
    }
  }
  else if (cmd === "rp-domain") {
    // Owner-approved (2026-12-15): Readypin's own domains. "check a,b" (no purchase) or "buy <name> <maxCents>".
    const R = await import("./domains/registrar.js");
    if (args[0] === "check") { const d = await R.pb("/domain/checkDomain", { domains: args[1]!.split(",") }); console.log("RPDOMAIN " + JSON.stringify(d.domains ?? d)); }
    else if (args[0] === "buy") {
      const name = args[1]!, max = Number(args[2]);
      const d = (await R.pb("/domain/checkDomain", { domains: [name] })).domains?.[name];
      const cents = Math.round(Number(d?.price) * 100);
      if (!(d?.avail === true || d?.avail === "yes") || d?.premium === true || d?.premium === "yes" || !(cents > 0 && cents <= max)) throw new Error("not available at or under " + max + ": " + JSON.stringify(d));
      const dry = await R.pb(`/domain/create/${name}`, { cost: cents, agreeToTerms: "yes", dryRun: true });
      if (dry.wouldSucceed === false || dry.sufficientFunds === false) throw new Error("dry run refused " + JSON.stringify(dry));
      await R.pb(`/domain/create/${name}`, { cost: cents, agreeToTerms: "yes" }, `rp-${name}`);
      await R.pb(`/domain/updateAutoRenew/${name}`, { status: "on" }).catch(() => {});
      console.log("RPDOMAIN bought " + name + " " + cents);
    } else if (args[0] === "dns") {
      // dns <domain> list | dns <domain> del <id> | dns <domain> add <type> <name> <content> [prio]
      const [, dom, op, a, b, c, prio] = args;
      if (op === "list") console.log("RPDOMAIN " + JSON.stringify((await R.pb(`/dns/retrieve/${dom}`)).records.map((r: any) => [r.id, r.type, r.name, r.content.slice(0, 60)])));
      else if (op === "del") console.log("RPDOMAIN del " + JSON.stringify(await R.pb(`/dns/delete/${dom}/${a}`)));
      else if (op === "add") console.log("RPDOMAIN add " + JSON.stringify(await R.pb(`/dns/create/${dom}`, { type: a, name: b === "@" ? "" : b, content: c, ttl: 600, ...(prio ? { prio } : {}) })));
    } else if (args[0] === "mailsetup") {
      // mailsetup <domain> <resendDomainId>: www -> Render, Resend sending/receiving records, DMARC. Skips records already there.
      const [, dom, rid] = args;
      const have = (await R.pb(`/dns/retrieve/${dom}`)).records.map((r: any) => `${r.type} ${r.name}`);
      const rs = await (await fetch(`https://api.resend.com/domains/${rid}`, { headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` } })).json();
      const want = [{ type: "CNAME", name: "www", content: "roofline-56l1.onrender.com" }, { type: "TXT", name: "_dmarc", content: "v=DMARC1; p=none;" },
        ...(rs.records ?? []).map((r: any) => ({ type: r.type, name: r.name, content: r.value, ...(r.priority ? { prio: String(r.priority) } : {}) }))];
      for (const w of want) {
        if (have.includes(`${w.type} ${w.name ? `${w.name}.${dom}` : dom}`)) { console.log("RPDOMAIN have " + w.type + " " + w.name); continue; }
        await R.pb(`/dns/create/${dom}`, { ...w, ttl: 600 }).then(() => console.log("RPDOMAIN added " + w.type + " " + w.name), (e) => console.log("RPDOMAIN fail " + w.type + " " + w.name + " " + e));
      }
    } else if (args[0] === "ns") console.log("RPDOMAIN ns " + JSON.stringify(await R.pb(`/domain/updateNs/${args[1]}`, { ns: args[2]!.split(",") })));
  }
  else if (cmd === "rp-sms-setup") {
    // Point every number in the Twilio account Render uses at Readypin's inbound text hook. Prints numbers only.
    const { twilio } = await import("./sms/twilio.js");
    const { asReadypin } = await import("./costs/meter.js");
    const tok = process.env.READYPIN_SMS_HOOK_TOKEN; if (!tok) throw new Error("READYPIN_SMS_HOOK_TOKEN not set");
    const hook = `https://readypin.co/hooks/readypin-sms?token=${tok}`;
    const list = await twilio("GET", "/IncomingPhoneNumbers.json");
    for (const n of list.incoming_phone_numbers ?? []) {
      if (!["+18885286255", "+14252305057"].includes(n.phone_number)) { console.log("skip", n.phone_number); continue; }
      const r: any = await asReadypin(() => twilio("POST", `/IncomingPhoneNumbers/${n.sid}.json`, { SmsUrl: hook, SmsMethod: "POST", VoiceUrl: "", FriendlyName: "Readypin" }));
      console.log("set", r.phone_number, "sms ok:", String(r.sms_url).startsWith("https://readypin.co"), "voice:", r.voice_url || "none");
    }
  }
  else if (cmd === "stripe-brand") {
    // Read the live account's customer-facing names; "apply" sets READYPIN as the statement line on the Readypin product.
    const { stripe } = await import("./billing/stripe.js");
    const a = await stripe("GET", "/v1/account").catch((e: any) => ({ error: String(e) }));
    console.log("SBRAND account " + JSON.stringify({ id: a.id, email: a.email, country: a.country, name: a.business_profile?.name, url: a.business_profile?.url, support: a.business_profile?.support_email, display: a.settings?.dashboard?.display_name,
      descriptor: a.settings?.payments?.statement_descriptor, prefix: a.settings?.card_payments?.statement_descriptor_prefix, error: a.error }));
    const pr = (await stripe("GET", "/v1/prices", { "lookup_keys[]": "readypin_monthly", "expand[]": "data.product" })).data[0];
    console.log("SBRAND product " + JSON.stringify({ id: pr?.product?.id, name: pr?.product?.name, descriptor: pr?.product?.statement_descriptor }));
    const subs = await stripe("GET", "/v1/subscriptions", { status: "active", limit: 100 });
    console.log("SBRAND active subs " + subs.data.length);
    if (args[0] === "apply" && pr?.product?.id) console.log("SBRAND set " + JSON.stringify((await stripe("POST", `/v1/products/${pr.product.id}`, { name: "Readypin", statement_descriptor: "READYPIN" })).statement_descriptor));
  }
  else if (cmd === "reprice") console.log("REPRICE " + JSON.stringify(await (await import("./billing/setup.js")).repriceService((args[0] ?? "website") as any)));
  else if (cmd === "stripe-live-setup") console.log("LIVE_SETUP " + JSON.stringify(await (await import("./billing/livesetup.js")).stripeLiveSetup(pool, process.env.APP_BASE_URL ?? "https://rooflinewebsites.com")));
  else if (cmd === "owner-report") console.log("OWNER_REPORT " + JSON.stringify(await (await import("./owner/report.js")).ownerReport(pool)));
  else if (cmd === "daily") console.log(JSON.stringify(await (await import("./automation/daily.js")).runDaily(pool)));
  else if (cmd === "import-supersearch") console.log(await (await import("./research/supersearch.js")).importSupersearch(pool, args[0]!));
  else if (cmd === "supersearch-report") console.log(JSON.stringify(await (await import("./research/supersearch.js")).supersearchReport(pool)));
  else if (cmd === "test-send" || cmd === "test-restore") {
    const r = /^\d+$/.test(args[0] ?? "") ? { rows: [{ id: args[0] }] } : await pool.query(`SELECT p.id FROM prospects p JOIN previews pv ON pv.prospect_id = p.id WHERE pv.token = $1`, [args[0]]);
    const m = await import("./outreach/instantly.js");
    console.log(JSON.stringify(cmd === "test-send" ? await m.testSend(pool, Number(r.rows[0].id), args[1]!) : await m.testRestore(pool, Number(r.rows[0].id))));
  }
  else if (cmd === "stuck") {
    const r = await pool.query(`SELECT id, business_name, website_state, place_id IS NOT NULL AS has_place FROM prospects WHERE website_state IN ('build_queued','building','reviewing')`);
    const out = [];
    for (const p of r.rows) {
      try { const x: any = await buildAndReview(pool, Number(p.id)); out.push({ ...p, verdict: x.verdict }); }
      catch (e) { out.push({ ...p, error: e instanceof Error ? e.stack?.split("\n").slice(0, 3).join(" | ") : String(e) }); }
    }
    console.log(JSON.stringify(out));
  }
  else console.log("usage: npm run cli -- discover <area>");
} finally {
  await pool.end();
}
