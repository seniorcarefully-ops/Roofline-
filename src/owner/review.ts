import type pg from "pg";

/**
 * Owner QA (request 2026-12-07): see every first email exactly as sent, the audit page and the site
 * behind it, and why the prospect was picked. "Stop" removes them from the campaign (no follow-ups)
 * and suppresses the address. Owner visits to audits/sites are not counted as prospect opens.
 */
export async function sentRows(pool: pg.Pool, limit = 60) {
  return (await pool.query(`SELECT m.prospect_id id, m.status, m.body, m.created_at, m.meta->>'subject' subject, p.business_name, p.website_url, p.contact_email,
      p.website_state, (SELECT token FROM previews WHERE prospect_id = p.id ORDER BY version DESC LIMIT 1) token,
      (SELECT detail->>'reason' FROM events WHERE subject_type = 'prospect' AND subject_id = p.id::text AND track = 'fit_check' ORDER BY id DESC LIMIT 1) fit,
      EXISTS (SELECT 1 FROM events WHERE subject_type = 'prospect' AND subject_id = p.id::text AND track = 'owner_stopped') stopped
    FROM messages m JOIN prospects p ON p.id = m.prospect_id
    WHERE m.idempotency_key LIKE 'initial_email:%' AND NOT coalesce((m.meta->>'test')::bool, false)
    ORDER BY m.created_at DESC LIMIT $1`, [limit])).rows;
}

export async function sentHtml(pool: pg.Pool, esc: (s: string) => string) {
  const rows = await sentRows(pool).catch(() => []);
  if (!rows.length) return `<p class="muted f">No first emails yet.</p>`;
  return `<p class="muted f">Newest first. Opening the audit or site from here doesn't count as their open. "Stop" cancels their follow-ups and never emails them again.</p>
${rows.map((r: any) => `<details style="border-top:1px solid var(--line);padding:10px 0"><summary><b>${esc(r.business_name)}</b> <span class="muted f">· ${new Date(r.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })} · ${r.stopped ? "stopped" : esc(r.status)}</span></summary>
<div class="f" style="margin:8px 0">${r.website_url ? `<a href="${esc(r.website_url)}" target="_blank" rel="noopener">Their current site</a> · ` : ""}${r.token ? `<a href="/s/${esc(r.token)}" target="_blank">Our audit</a> · ${["approved", "ready_to_send"].includes(r.website_state) ? `<a href="/p/${esc(r.token)}" target="_blank">Our new site</a>` : `<span class="muted">New site: built when they reply</span>`}` : ""}</div>
${r.fit ? `<div class="muted f" style="margin-bottom:8px">Why picked: ${esc(r.fit)}</div>` : ""}
<div class="f"><b>To:</b> ${esc(r.contact_email ?? "")}<br><b>Subject:</b> ${esc(r.subject ?? "")}</div>
<pre style="white-space:pre-wrap;font:inherit;font-size:14px;background:var(--tile);padding:10px;border-radius:8px">${esc(r.body ?? "")}</pre>
${r.stopped ? "" : `<form method="post" action="/owner/stop/${r.id}" onsubmit="return confirm('Stop all emails to ${esc(String(r.business_name).replace(/'/g, ""))}?')"><button>Stop follow-ups</button></form>`}</details>`).join("")}`;
}

export async function stopProspect(pool: pg.Pool, id: number) {
  const p = (await pool.query(`SELECT contact_email FROM prospects WHERE id = $1`, [id])).rows[0];
  if (!p) return;
  if (p.contact_email) {
    await (await import("../outreach/instantly.js")).removeLeadEverywhere(p.contact_email);
    await pool.query(`INSERT INTO suppressions(channel, address, reason) VALUES ('email', lower($1), 'owner_stopped') ON CONFLICT DO NOTHING`, [p.contact_email]);
  }
  await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('prospect',$1,'owner_stopped','owner','{}')`, [String(id)]);
}
