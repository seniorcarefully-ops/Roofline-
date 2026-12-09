import type pg from "pg";
import { NicheConfig } from "../niches/schema.js";
import { checkInitialEmailGate } from "./gate.js";
import { abArm, confirmedFirstName, emailFooter, emailFooterA, LOCKED_A_SUBJECT_B, renderEmailA, renderEmailQ, renderFollowUps, renderNoWebsiteEmail } from "./template.js";
import { displayName } from "../build/branding.js";
import { APP_BASE_URL } from "../build/pipeline.js";
import { words, PERSONA } from "../server/home.js";

/** Instantly API v2 client. Key from INSTANTLY_API_KEY (Render) or the session proxy. */
async function api<T = any>(method: "GET" | "POST" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<T> {
  // No Content-Type without a body: Instantly rejects a DELETE that declares JSON but sends none (this silently broke lead removal).
  const headers: Record<string, string> = body === undefined ? {} : { "Content-Type": "application/json" };
  if (process.env.INSTANTLY_API_KEY) headers.Authorization = `Bearer ${process.env.INSTANTLY_API_KEY}`;
  const r = await fetch(`https://api.instantly.ai${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const d: any = r.status === 204 ? {} : await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Instantly ${r.status} ${path}: ${d?.message ?? JSON.stringify(d).slice(0, 200)}`);
  return d as T;
}

export const CAMPAIGN_NAME = (niche: string) => `Roofline Websites · ${niche} · main (B)`;
/** Only the persona mailboxes send. The old micah@ boxes are excluded on purpose. */
export const SENDERS = ["cole@tryrooflinesites.com", "cole.b@tryrooflinesites.com", "cole@gorooflinesites.com", "cole.b@gorooflinesites.com"];

/**
 * Find or create the campaign. New campaigns are created in DRAFT (not sending);
 * it only sends after the owner activates it. Each lead carries its fully
 * rendered subject/body, so Instantly only delivers what our gate approved.
 */
/** First email + 2 approved follow-ups (business days 3 and 8). Empty subject = same thread. Stops on reply. */
export const SEQUENCE = [{ steps: [
  // Owner 2026-12-09: our code assigns the test arm (Q / A1 / A2) and renders subject + body; one variant here.
  { type: "email", delay: 3, variants: [{ subject: "{{subject}}", body: "{{body}}" }] },
  { type: "email", delay: 5, variants: [{ subject: "", body: "{{fu1}}" }] },
  { type: "email", delay: 0, variants: [{ subject: "", body: "{{fu2}}" }] },
] }];

/** Campaign-wide daily send cap across all inboxes (owner set 70 on 2026-12-07). */
const SEND_LIMIT = () => Number(process.env.DAILY_QUEUE) > 0 ? Number(process.env.DAILY_QUEUE) : 40;

export async function ensureCampaign(niche: string): Promise<string> {
  const name = CAMPAIGN_NAME(niche);
  const found = await api("GET", `/api/v2/campaigns?search=${encodeURIComponent(name)}&limit=10`);
  const hit = (found.items ?? []).find((c: any) => c.name === name);
  if (hit) {
    // Keep the sequence in sync with the approved emails (only while the campaign has not started sending).
    if (hit.status === 0) await api("PATCH", `/api/v2/campaigns/${hit.id}`, { sequences: SEQUENCE });
    if (hit.daily_limit !== SEND_LIMIT()) await api("PATCH", `/api/v2/campaigns/${hit.id}`, { daily_limit: SEND_LIMIT() });
    return hit.id;
  }
  const c = await api("POST", "/api/v2/campaigns", {
    name,
    campaign_schedule: { schedules: [{ name: "Weekdays 8-7 Pacific", timing: { from: "09:00", to: "20:00" },
      days: { "1": true, "2": true, "3": true, "4": true, "5": true }, timezone: "America/Boise" }] },
    sequences: SEQUENCE,
    email_list: SENDERS,
    daily_limit: SEND_LIMIT(),
    stop_on_reply: true, stop_on_auto_reply: true,
    link_tracking: false, open_tracking: false, text_only: true, first_email_text_only: true,
    insert_unsubscribe_header: false, // plain person-to-person email; opt-out is by reply
    allow_risky_contacts: false,
  });
  return c.id;
}

/**
 * Push send-ready prospects into the campaign. Every lead must pass the
 * deterministic send gate; the rendered email includes the legal footer.
 */
export async function queueLeads(pool: pg.Pool, opts: { minScore?: number; limit?: number; niche?: string } = {}) {
  const minScore = opts.minScore ?? 60, limit = opts.limit ?? 50;
  const rows = (await pool.query(
    `SELECT p.*, v.config,
       (SELECT token FROM previews WHERE prospect_id = p.id ORDER BY version DESC LIMIT 1) AS token
     FROM prospects p JOIN niche_versions v ON v.id = p.niche_version_id
     WHERE (p.website_state = 'ready_to_send' OR (p.website_state = 'none' AND p.outreach_template IS DISTINCT FROM 'no_website' AND p.prospect_state = 'qualified'))
       AND p.contact_verified AND p.fit_score >= $1
       AND ($3::text IS NULL OR v.niche_id = $3)
       -- Skip anyone already emailed or already judged not a fit, so new candidates get a turn every day.
       AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.idempotency_key = 'initial_email:' || p.id)
       AND NOT EXISTS (SELECT 1 FROM events e WHERE e.subject_type = 'prospect' AND e.subject_id = p.id::text AND e.track = 'fit_check'
         AND ((e.detail->>'siteNeedsUs')::boolean IS FALSE OR (e.detail->>'roofer')::boolean IS FALSE))
     ORDER BY p.fit_score DESC, p.id LIMIT $2`, [minScore, limit * 6, opts.niche ?? null])).rows;
  const out = { considered: rows.length, queued: 0, blocked: [] as { id: number; reasons: string[] }[] };
  const campaigns = new Map<string, string>();
  const catchAllCap = Math.floor(limit * 0.2); let catchAllQueued = 0;
  for (const p of rows) {
    if (p.contact_catch_all && catchAllQueued >= catchAllCap) { out.blocked.push({ id: p.id, reasons: ["catch-all daily cap reached"] }); continue; }
    let g = await checkInitialEmailGate(pool, p.id);
    // Run the AI fit check only when it is the last thing missing (keeps model cost to real candidates).
    if (!g.ok && g.reasons.every((r) => r === "fit check not run")) {
      await (await import("../research/fitcheck.js")).judgeFit(pool, p.id).catch((e) => console.error("fit check failed:", e instanceof Error ? e.message : e));
      g = await checkInitialEmailGate(pool, p.id);
    }
    if (!g.ok) { out.blocked.push({ id: p.id, reasons: g.reasons }); continue; }
    const cfg = NicheConfig.parse(p.config);
    const optInUrl = `${APP_BASE_URL}/s/${p.token}`;
    const unsubUrl = `${APP_BASE_URL}/u/${p.unsub_token}`;
    const arm = g.template === "no_website" ? null : abArm(Number(p.id));
    const email = g.template === "no_website"
      ? renderNoWebsiteEmail({ company: p.business_name, firstName: p.contact_first_name, reviewCount: p.google_review_count,
          rating: Number(p.google_rating), senderName: PERSONA.first, optInUrl })
      : renderEmailA({ firstName: confirmedFirstName(p.contact_first_name, p.contact_email), company: displayName(p.business_name), senderName: PERSONA.first, findings: g.findings!, codes: g.codes!,
          reviewCount: p.google_review_count, rating: p.google_rating == null ? null : Number(p.google_rating) });
    if (arm === "Q") Object.assign(email, renderEmailQ({ firstName: confirmedFirstName(p.contact_first_name, p.contact_email), company: displayName(p.business_name), senderName: PERSONA.first }));
    else if (arm === "A2") email.subject = LOCKED_A_SUBJECT_B;
    const body = email.body + (g.template === "no_website" ? emailFooter(cfg.brand.postalAddress, unsubUrl) : emailFooterA(cfg.brand.postalAddress));
    const fu = renderFollowUps({ firstName: confirmedFirstName(p.contact_first_name, p.contact_email), senderName: PERSONA.first, company: displayName(p.business_name) });
    const footA = emailFooterA(cfg.brand.postalAddress);
    if (!campaigns.has(cfg.niche)) campaigns.set(cfg.niche, await ensureCampaign(cfg.niche));
    const lead = await api("POST", "/api/v2/leads", {
      campaign: campaigns.get(cfg.niche), email: p.contact_email, first_name: confirmedFirstName(p.contact_first_name, p.contact_email) ?? undefined,
      company_name: p.business_name, website: p.website_url ?? undefined, skip_if_in_workspace: true,
      custom_variables: { subject: email.subject, body, fu1: fu.fu1 + footA, fu2: fu.fu2 + footA, prospect_id: String(p.id) },
    });
    // Idempotent record of the queued email; the send itself is reported back by Instantly.
    await pool.query(
      `INSERT INTO messages(prospect_id, channel, direction, idempotency_key, provider_id, status, body, meta)
       VALUES ($1,'email','outbound',$2,$3,'queued',$4,$5) ON CONFLICT (idempotency_key) DO NOTHING`,
      [p.id, `initial_email:${p.id}`, lead.id ?? null, body, JSON.stringify({ subject: email.subject, template: g.template, campaign: campaigns.get(cfg.niche), variant: arm, findings: g.findings ?? null })]);
    // State moves to sent/contacted only when Instantly reports the email actually went out.
    out.queued++;
    if (out.queued >= limit) break;
    if (p.contact_catch_all) catchAllQueued++;
  }
  return out;
}

/** Remove a contact from all Instantly campaigns (used by unsubscribe). */
export async function removeLeadEverywhere(email: string) {
  const found = await api("POST", "/api/v2/leads/list", { search: email, limit: 20 }).catch(() => ({ items: [] }));
  let removed = 0;
  for (const l of found.items ?? []) if (l.email?.toLowerCase() === email.toLowerCase()) { await api("DELETE", `/api/v2/leads/${l.id}`); removed++; }
  return removed;
}

export const activateCampaign = (id: string) => api("POST", `/api/v2/campaigns/${id}/activate`, {});
export const campaignStatus = (id: string) => api("GET", `/api/v2/campaigns/${id}`);

/**
 * Owner-approved end-to-end test: send the real initial email for one prospect to the
 * OWNER's address, through a separate TEST campaign. The prospect's real address is
 * saved in an event and swapped back by `test-restore`; the real business is never emailed.
 * All gate checks still apply except the global outreach pause (owner approved this one send).
 */
export async function testSend(pool: pg.Pool, prospectId: number, testEmail: string) {
  const g = await checkInitialEmailGate(pool, prospectId);
  const other = g.reasons.filter((r) => r !== "outreach is paused" && r !== "no verified contact email");
  if (other.length) throw new Error(`gate blocked: ${other.join("; ")}`);
  const p = (await pool.query(`SELECT p.*, v.config, (SELECT token FROM previews WHERE prospect_id = p.id ORDER BY version DESC LIMIT 1) AS token
    FROM prospects p JOIN niche_versions v ON v.id = p.niche_version_id WHERE p.id = $1`, [prospectId])).rows[0];
  await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('prospect',$1,'e2e_test','owner_test',$2)`,
    [String(p.id), { original_email: p.contact_email, original_verified: p.contact_verified, test_email: testEmail }]);
  await pool.query(`UPDATE prospects SET contact_email = $2, contact_verified = true WHERE id = $1`, [p.id, testEmail.toLowerCase()]);
  const cfg = NicheConfig.parse(p.config);
  const optInUrl = `${APP_BASE_URL}/s/${p.token}`, unsubUrl = `${APP_BASE_URL}/u/${p.unsub_token}`;
  const g2 = await checkInitialEmailGate(pool, prospectId);
  const email = renderEmailA({ firstName: p.contact_first_name, senderName: PERSONA.first, findings: g2.findings ?? g.findings!, codes: g2.codes ?? g.codes!,
    reviewCount: p.google_review_count, rating: p.google_rating == null ? null : Number(p.google_rating) });
  const body = email.body + emailFooterA(cfg.brand.postalAddress);
  const name = `Roofline Websites · TEST (owner e2e) ${new Date().toISOString().slice(0, 16)}`;
  const found = await api("GET", `/api/v2/campaigns?search=${encodeURIComponent(name)}&limit=10`);
  let id = (found.items ?? []).find((c: any) => c.name === name)?.id;
  if (!id) id = (await api("POST", "/api/v2/campaigns", {
    name, campaign_schedule: { schedules: [{ name: "Any time", timing: { from: "00:00", to: "23:59" },
      days: { "0": true, "1": true, "2": true, "3": true, "4": true, "5": true, "6": true }, timezone: "America/Boise" }] },
    sequences: [{ steps: [{ type: "email", delay: 0, variants: [{ subject: "{{subject}}", body: "{{body}}" }] }] }],
    email_list: [SENDERS[0]], daily_limit: 5, stop_on_reply: true, link_tracking: false, open_tracking: false, text_only: true,
    first_email_text_only: true, insert_unsubscribe_header: false,
  })).id;
  const lead = await api("POST", "/api/v2/leads", { campaign: id, email: testEmail, first_name: p.contact_first_name ?? undefined,
    company_name: p.business_name, custom_variables: { subject: email.subject, body, prospect_id: String(p.id) } });
  await pool.query(`INSERT INTO messages(prospect_id, channel, direction, idempotency_key, provider_id, status, body, meta)
    VALUES ($1,'email','outbound',$2,$3,'queued',$4,$5) ON CONFLICT (idempotency_key) DO NOTHING`,
    [p.id, `initial_email:${p.id}`, lead.id ?? null, body, JSON.stringify({ subject: email.subject, template: "website_audit", campaign: id, test: true })]);
  await api("POST", `/api/v2/campaigns/${id}/activate`, {});
  return { campaign: id, subject: email.subject, to: testEmail, business: p.business_name };
}

/** Undo testSend: restore the prospect's real address and clear test send records. */
export async function testRestore(pool: pg.Pool, prospectId: number) {
  const e = (await pool.query(`SELECT detail FROM events WHERE subject_type='prospect' AND subject_id=$1 AND track='e2e_test' ORDER BY id DESC LIMIT 1`, [String(prospectId)])).rows[0];
  if (!e) throw new Error("no test record");
  // testSend only runs on a qualified, ready_to_send prospect, so those are the states to return to.
  await pool.query(`UPDATE prospects SET contact_email = $2, contact_verified = $3, prospect_state = 'qualified', website_state = 'ready_to_send', updated_at = now() WHERE id = $1`,
    [prospectId, e.detail.original_email, e.detail.original_verified]);
  await pool.query(`INSERT INTO events(subject_type, subject_id, track, to_state, actor, detail) VALUES ('prospect',$1,'prospect_state','qualified','owner_test',$2)`,
    [String(prospectId), { reason: "e2e test reset" }]);
  await pool.query(`DELETE FROM messages WHERE prospect_id = $1 AND meta->>'test' = 'true'`, [prospectId]);
  return { restored: e.detail.original_email };
}

/** Email-first plan tracking: mailboxes (warm-up health) and campaign totals, excluding owner test campaigns. */
export async function emailHealth() {
  const accounts: any = await api("GET", "/api/v2/accounts?limit=100").catch(() => ({ items: [] }));
  const items = accounts.items ?? [];
  const camps: any[] = await api("GET", "/api/v2/campaigns/analytics").catch(() => []);
  const real = (Array.isArray(camps) ? camps : []).filter((c) => !/TEST/i.test(c.campaign_name ?? ""));
  const sum = (k: string) => real.reduce((a, c) => a + Number(c[k] ?? 0), 0);
  return {
    mailboxes: items.length,
    warmingOk: items.filter((a: any) => Number(a.stat_warmup_score ?? 0) >= 90).length,
    dailyCapacity: items.reduce((a: number, x: any) => a + Number(x.daily_limit ?? 0), 0),
    contacted: sum("contacted_count"), sent: sum("emails_sent_count"), replies: sum("reply_count"),
    bounced: sum("bounced_count"), unsubscribed: sum("unsubscribed_count"),
  };
}
export const instantlyApi = (m: "GET" | "POST" | "PATCH" | "DELETE", path: string, body?: unknown) => api(m, path, body);

/** Days of first emails the campaign has left before it runs dry. Pure, tested. */
export const supplyDays = (unsent: number, dailyLimit: number) => dailyLimit > 0 ? unsent / dailyLimit : Infinity;

/**
 * Owner rule (2026-12-09): emails must keep going out. Counts leads in the live campaign that haven't had a
 * first email yet. Under 1 full day of sending (owner rule: always a day ahead): alert the owner (once a day) and log an exception.
 */
export async function checkLeadSupply(pool: pg.Pool, niche: string) {
  const found = await api("GET", `/api/v2/campaigns?search=${encodeURIComponent(CAMPAIGN_NAME(niche))}&limit=10`);
  const c = (found.items ?? []).find((x: any) => x.name === CAMPAIGN_NAME(niche));
  if (!c) return { skipped: "no campaign" };
  let unsent = 0, starting_after: string | undefined;
  for (let page = 0; page < 20; page++) {
    const r = await api("POST", "/api/v2/leads/list", { campaign: c.id, limit: 100, ...(starting_after ? { starting_after } : {}) });
    for (const l of r.items ?? []) if (!l.timestamp_last_contact && Number(l.status) === 1) unsent++;
    starting_after = r.next_starting_after; if (!starting_after || !(r.items ?? []).length) break;
  }
  const limit = Number(c.daily_limit ?? 0), days = supplyDays(unsent, limit);
  if (c.status === 1 && days < 1) {
    const why = `Campaign has ${unsent} roofers waiting for a first email, about ${days.toFixed(1)} days at ${limit}/day.`;
    await pool.query(`INSERT INTO exceptions(subject_type, subject_id, reason) VALUES ('daily_run','lead_supply',$1)`, [why]);
    const { notifyOwner } = await import("../leads/email.js");
    await notifyOwner(pool, "lead_supply_low", "Tomorrow's emails are not fully loaded", `${why}\n\nThe daily job adds new roofers each run; check the daily summary for what it found and dropped.`).catch(() => {});
  }
  return { unsent, dailyLimit: limit, days: Number.isFinite(days) ? Number(days.toFixed(1)) : null };
}
