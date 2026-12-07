import type pg from "pg";
import { formatUs, phoneCheck } from "../research/phones.js";

/**
 * Owner decisions 2026-12-07: a Google-vs-website phone mismatch is raised on the audit page (it may be a way in), builds use
 * the website number, and the first email waits until the owner decides on the dashboard. One daily list of new ones.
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
    `These roofers' Google listing shows a different phone number than their own website. They will NOT be emailed until you decide: open ${base}/owner#phones and choose \"Send anyway\" or \"Don't email\". Their audit page points the mismatch out, and any site we build uses the number from their website.\n\nWorth a look: a different number can mean an old line, call tracking, or a listing that belongs to another business.\n\n${lines.join("\n")}${rows.length > 40 ? `\n...and ${rows.length - 40} more` : ""}`);
  for (const r of rows) await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('prospect',$1,'phone_mismatch_reported','system',$2)`,
    [String(r.id), { google: r.pc.google, site: r.pc.site }]);
  return { reported: rows.length };
}

/** Owner dashboard: mismatches waiting for a decision. */
export async function pendingMismatches(pool: pg.Pool) {
  const rows = (await pool.query(`SELECT p.id, p.business_name, p.phone, p.site_phones, p.website_url,
      (SELECT pv.token FROM previews pv WHERE pv.prospect_id = p.id ORDER BY version DESC LIMIT 1) AS token
    FROM prospects p WHERE p.prospect_state = 'qualified' AND p.site_phones IS NOT NULL AND array_length(p.site_phones, 1) > 0
      AND NOT EXISTS (SELECT 1 FROM events e WHERE e.subject_type = 'prospect' AND e.subject_id = p.id::text AND e.track = 'phone_mismatch_decision')
    ORDER BY p.fit_score DESC NULLS LAST LIMIT 300`)).rows;
  return rows.map((r) => ({ ...r, pc: phoneCheck(r.phone, r.site_phones) })).filter((r) => r.pc.status === "mismatch" && r.pc.google);
}

export async function decideMismatch(pool: pg.Pool, prospectId: number, decision: "send" | "skip") {
  await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('prospect',$1,'phone_mismatch_decision','owner',$2)`, [String(prospectId), { decision }]);
}

export async function mismatchHtml(pool: pg.Pool, esc: (s: string) => string) {
  const rows = await pendingMismatches(pool).catch(() => []);
  if (!rows.length) return `<p class="muted f">None waiting. Prospects whose Google number differs from their website show up here before they're emailed.</p>`;
  return `<table><tr><th>Business</th><th>Google</th><th>Their website</th><th></th></tr>${rows.slice(0, 50).map((r) => `<tr><td>${esc(r.business_name)}${r.website_url ? `<div class="muted f">${esc(r.website_url)}</div>` : ""}${r.token ? `<div class="f"><a href="/s/${esc(r.token)}" target="_blank">Audit</a></div>` : ""}</td>
<td class="n">${formatUs(r.pc.google!)}</td><td class="n">${formatUs(r.pc.site!)}</td>
<td><form method="post" action="/owner/phone/${r.id}" style="display:flex;gap:6px"><button name="decision" value="send">Send anyway</button><button name="decision" value="skip">Don't email</button></form></td></tr>`).join("")}</table>
<p class="muted f">"Send anyway" lets the first email go out (their site uses the website number). "Don't email" removes them from outreach.</p>`;
}
