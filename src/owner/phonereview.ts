import type pg from "pg";
import { formatUs, phoneCheck } from "../research/phones.js";

/**
 * Owner decision 2026-12-07: a Google-vs-website phone mismatch is not a blocker. It's raised on the audit page
 * (it may be a way in) and the owner gets one daily list of new ones to review. Builds use the website number.
 */
export async function phoneMismatchDigest(pool: pg.Pool) {
  const rows = (await pool.query(`SELECT p.id, p.business_name, p.phone, p.site_phones, p.website_url,
      (SELECT pv.token FROM previews pv WHERE pv.prospect_id = p.id ORDER BY version DESC LIMIT 1) AS token
    FROM prospects p WHERE p.prospect_state IN ('qualified','contacted','interested') AND p.site_phones IS NOT NULL AND array_length(p.site_phones, 1) > 0
      AND NOT EXISTS (SELECT 1 FROM events e WHERE e.subject_type = 'prospect' AND e.subject_id = p.id::text AND e.track = 'phone_mismatch_reported')
    ORDER BY p.fit_score DESC NULLS LAST LIMIT 200`)).rows
    .map((r) => ({ ...r, pc: phoneCheck(r.phone, r.site_phones) })).filter((r) => r.pc.status === "mismatch" && r.pc.google);
  if (!rows.length) return { reported: 0 };
  const base = process.env.APP_BASE_URL ?? "https://rooflinewebsites.com";
  const lines = rows.slice(0, 40).map((r) => `- ${r.business_name}: Google ${formatUs(r.pc.google!)} vs website ${formatUs(r.pc.site!)} (${r.website_url ?? ""})${r.token ? ` · audit ${base}/s/${r.token}` : ""}`);
  const { notifyOwner } = await import("../leads/email.js");
  await notifyOwner(pool, `phone_mismatch_${new Date().toISOString().slice(0, 10)}`, `${rows.length} prospect${rows.length === 1 ? "" : "s"} with a phone mismatch to review`,
    `These roofers' Google listing shows a different phone number than their own website. Outreach is NOT blocked: their audit page points it out, and any site we build uses the number from their website.\n\nWorth a look: a different number can mean an old line, call tracking, or a listing that belongs to another business.\n\n${lines.join("\n")}${rows.length > 40 ? `\n...and ${rows.length - 40} more` : ""}`);
  for (const r of rows) await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('prospect',$1,'phone_mismatch_reported','system',$2)`,
    [String(r.id), { google: r.pc.google, site: r.pc.site }]);
  return { reported: rows.length };
}
