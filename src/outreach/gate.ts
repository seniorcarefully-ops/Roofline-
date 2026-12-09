import type { Db } from "../db.js";
import { NicheConfig } from "../niches/schema.js";

export interface GateResult {
  ok: boolean;
  reasons: string[];
  findings?: string[];
  codes?: string[];
  template?: "website_audit" | "no_website";
}

/**
 * Deterministic prerequisites for sending the locked initial email.
 * The email claims a site is already built, so an approved, reviewed preview
 * must exist. Any failed check blocks the send.
 */
export async function checkInitialEmailGate(db: Db, prospectId: number): Promise<GateResult> {
  const reasons: string[] = [];
  const p = (
    await db.query(
      `SELECT p.*, v.config FROM prospects p JOIN niche_versions v ON v.id = p.niche_version_id WHERE p.id = $1`,
      [prospectId],
    )
  ).rows[0];
  if (!p) return { ok: false, reasons: ["prospect not found"] };

  const s = (await db.query(`SELECT outreach_paused FROM settings`)).rows[0];
  if (s.outreach_paused) reasons.push("outreach is paused");
  if (!NicheConfig.parse(p.config).brand.postalAddress) reasons.push("no postal address for email footer");
  if (p.prospect_state !== "qualified") reasons.push(`prospect is ${p.prospect_state}, not qualified`);
  // Owner decision 2026-12-03: sites are built when someone replies (email A has no link). The no-website email
  // carries a link, so it still needs a built, approved site first.
  const buildOnReply = p.outreach_template !== "no_website";
  if (buildOnReply ? !["none", "approved", "ready_to_send"].includes(p.website_state) : p.website_state !== "ready_to_send")
    reasons.push(`website is ${p.website_state}`);
  if (buildOnReply && !p.place_id) reasons.push("no Google listing: can't build their site reliably");
  if (p.email_state !== "eligible") reasons.push("email suppressed for prospect");
  // Owner decision 2026-12-07: a Google-vs-website phone mismatch is shown on the audit page, and the first email
  // waits until the owner reviews it on the dashboard (Send anyway / Don't email).
  const { phoneCheck } = await import("../research/phones.js");
  if (phoneCheck(p.phone, p.site_phones).status === "mismatch") {
    const dec = (await db.query(`SELECT detail->>'decision' AS d FROM events WHERE subject_type = 'prospect' AND subject_id = $1 AND track = 'phone_mismatch_decision' ORDER BY id DESC LIMIT 1`, [String(prospectId)])).rows[0]?.d;
    // Owner 2026-12-07: mismatches no longer wait for review; only an explicit "Don't email" holds one back.
    if (dec === "skip") reasons.push("owner chose not to email (phone mismatch)");
  }
  if (p.website_url && p.outreach_template !== "no_website" && p.site_phones == null) reasons.push("website not re-checked since the phone check was added (re-audit first)");
  if (!p.contact_email || !p.contact_verified) reasons.push("no verified contact email");

  if (p.contact_email) {
    const sup = await db.query(
      `SELECT 1 FROM suppressions WHERE address = lower($1) AND channel IN ('email','all')`,
      [p.contact_email],
    );
    if (sup.rowCount) reasons.push("address is on suppression list");
  }

  // Latest preview must have an approving review by a non-builder reviewer.
  const rev = await db.query(
    `SELECT r.verdict FROM previews pv JOIN reviews r ON r.preview_id = pv.id
     WHERE pv.prospect_id = $1 AND pv.version = (SELECT MAX(version) FROM previews WHERE prospect_id = $1)
     ORDER BY r.id DESC LIMIT 1`,
    [prospectId],
  );
  if (!buildOnReply && rev.rows[0]?.verdict !== "approved") reasons.push("latest preview not approved by reviewer");
  if (!buildOnReply) {
    const { PRICES_SINCE } = await import("../billing/catalog.js");
    const fresh = await db.query(`SELECT 1 FROM previews WHERE prospect_id = $1 AND created_at >= $2`, [prospectId, PRICES_SINCE]);
    if (!fresh.rowCount) reasons.push("preview built before the price change: rebuild first");
  }
  if (buildOnReply && rev.rows[0] && rev.rows[0].verdict !== "approved") reasons.push("last build attempt was not approved");

  if (p.outreach_template === "no_website") {
    // No audit: the email instead states verified Google listing facts.
    if (p.website_url) reasons.push("prospect has a website; no_website template does not apply");
    if (!(p.google_review_count >= 5) || p.google_rating == null) reasons.push("verified Google rating/reviews missing");
    const already = await db.query(`SELECT 1 FROM messages WHERE idempotency_key = $1`, [`initial_email:${prospectId}`]);
    if (already.rowCount) reasons.push("initial email already sent");
    return { ok: reasons.length === 0, reasons, template: "no_website" };
  }

  // The audit is the hosted page behind the opt-in link: it must have screenshot evidence.
  const ev = await db.query(`SELECT 1 FROM evidence_images WHERE prospect_id = $1 LIMIT 1`, [prospectId]);
  if (!ev.rowCount) reasons.push("no audit evidence images");

  // Exactly the top three verified findings, in niche priority order.
  // Owner rule (2 findings) lives in the current niche version; prospects found under older versions must follow it too.
  const cur = (await db.query(`SELECT config FROM niche_versions WHERE niche_id = (SELECT niche_id FROM niche_versions WHERE id = $1) ORDER BY id DESC LIMIT 1`, [p.niche_version_id])).rows[0];
  const cfg = NicheConfig.parse(cur?.config ?? p.config);
  const order = new Map(cfg.audit.priorities.map((x, i) => [x.code, i]));
  const phrase = new Map(cfg.audit.priorities.map((x) => [x.code, x.phrase]));
  const f = (await db.query(`SELECT code FROM audit_findings WHERE prospect_id = $1 AND verified`, [prospectId])).rows
    .map((r) => r.code as string)
    .filter((c) => order.has(c))
    .sort((a, b) => order.get(a)! - order.get(b)!);
  const need = cfg.audit.requiredFindings;
  if (f.length < need) reasons.push(`only ${f.length} verified findings; ${need} required`);
  // Owner rules 2026-12-07: at least one serious problem, mainly a roofer, and a site that clearly needs us.
  const { SERIOUS, latestFit } = await import("../research/fitcheck.js");
  if (!f.some((c) => SERIOUS.has(c))) reasons.push("only minor site problems");
  const fit = await latestFit(db as any, prospectId);
  if (!fit) reasons.push("fit check not run");
  else { if (!fit.roofer) reasons.push("not mainly a roofer"); if (!fit.siteNeedsUs) reasons.push("site already looks good"); }

  const already = await db.query(
    `SELECT 1 FROM messages WHERE idempotency_key = $1`,
    [`initial_email:${prospectId}`],
  );
  if (already.rowCount) reasons.push("initial email already sent");

  const findings = f.slice(0, 3).map((c) => phrase.get(c)!), codes = f.slice(0, 3);
  return reasons.length ? { ok: false, reasons, findings, codes } : { ok: true, reasons, template: "website_audit", findings, codes };
}
