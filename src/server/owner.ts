import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type pg from "pg";
import { cookie } from "./dashboard.js";
import { pipeline, callList } from "../owner/pipeline.js";

/** Owner-only pages (Micah). Login is an emailed one-time link, sent only to OWNER_EMAIL. */
export const OWNER_COOKIE = "rl_o";
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export async function ownerRequestLogin(pool: pg.Pool, email: string, baseUrl: string) {
  const owner = (process.env.OWNER_EMAIL ?? "").trim().toLowerCase();
  if (!owner || email.trim().toLowerCase() !== owner) return;            // same response either way
  const t = randomBytes(24).toString("base64url");
  await pool.query(`INSERT INTO owner_tokens(token_hash, expires_at) VALUES ($1, now() + interval '20 minutes')`, [sha(t)]);
  const { sendEmail } = await import("../leads/email.js");
  await sendEmail({ to: owner, from: "Roofline Alerts <hello@mail.rooflinewebsites.com>", subject: "Your Roofline owner login",
    text: `Open the owner pipeline (link works once, 20 minutes):\n${baseUrl}/owner/login/${t}`,
    html: `<p><a href="${baseUrl}/owner/login/${t}">Open the owner pipeline</a></p><p style="color:#6b7280;font-size:13px">Works once, expires in 20 minutes.</p>` });
}

export async function ownerUseToken(pool: pg.Pool, t: string): Promise<string | null> {
  const r = await pool.query(`UPDATE owner_tokens SET used_at = now() WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING 1`, [sha(t)]);
  if (!r.rowCount) return null;
  const sid = randomBytes(32).toString("base64url");
  await pool.query(`INSERT INTO owner_sessions(id_hash, expires_at) VALUES ($1, now() + interval '30 days')`, [sha(sid)]);
  return sid;
}

export async function isOwner(pool: pg.Pool, req: IncomingMessage) {
  const sid = cookie(req, OWNER_COOKIE); if (!sid) return false;
  return ((await pool.query(`SELECT 1 FROM owner_sessions WHERE id_hash = $1 AND expires_at > now()`, [sha(sid)])).rowCount ?? 0) > 0;
}

const PAGE = (title: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(title)}</title><style>body{margin:0;font:15px/1.5 system-ui,sans-serif;color:#111827;background:#f5f6f8}main{max-width:1100px;margin:0 auto;padding:22px 16px}
h1{font-size:24px;margin:0 0 4px}h2{font-size:18px;margin:26px 0 8px}.card{background:#fff;border:1px solid #e7e9ee;border-radius:16px;padding:16px;overflow-x:auto}
table{border-collapse:collapse;width:100%;font-size:14px}th,td{padding:8px 10px;border-bottom:1px solid #eef0f3;text-align:left;vertical-align:top}th{color:#6b7380;font-weight:600;white-space:nowrap}
td.n{text-align:right;font-variant-numeric:tabular-nums}.muted{color:#6b7380}input,button{font:inherit;padding:10px 12px;border-radius:10px;border:1px solid #d1d5db}button{background:#e4572e;color:#fff;border:0;cursor:pointer}
a{color:#1d4ed8}.f{font-size:13px;color:#374151}.goal{display:flex;gap:10px;flex-wrap:wrap}.goal div{background:#fff;border:1px solid #e7e9ee;border-radius:14px;padding:12px 14px;min-width:150px}.goal b{display:block;font-size:24px}</style></head><body><main>${body}</main></body></html>`;

export const ownerLoginPage = (sent = false) => PAGE("Owner login", `<h1>Owner login</h1>${sent
  ? `<p>If that's the owner email, a login link is on its way.</p>`
  : `<form method="post" action="/owner/login"><p><input name="email" type="email" placeholder="Owner email" required autocomplete="email"> <button>Email me a link</button></p></form>`}`);

export async function ownerPage(pool: pg.Pool, baseUrl: string, niche: string | null) {
  const rows = await pipeline(pool);
  const tot = rows.reduce((a: any, r: any) => { for (const k of Object.keys(r)) if (k !== "niche") a[k] = (a[k] ?? 0) + r[k]; return a; }, {});
  const daily = (await pool.query(`SELECT created_at, detail FROM events WHERE track = 'daily_run' ORDER BY id DESC LIMIT 1`)).rows[0];
  const calls = await callList(pool, niche, 50);
  const cols: [string, string][] = [["found", "Found"], ["qualified", "Qualified"], ["site_built", "Site built"], ["email_ready", "Email-ready"], ["call_ready", "Call-only (ready)"], ["emailed", "Emailed"], ["interested", "Replied yes"], ["purchased", "Bought"]];
  return PAGE("Pipeline", `<h1>Pipeline</h1><p class="muted">Goal: 1,000 subscribers · needs about 27,000 qualified businesses a month for 3–5 sales a day.${daily ? ` Last daily run ${esc(new Date(daily.created_at).toLocaleString("en-US"))}.` : ""}</p>
<div class="goal"><div><b>${(tot.purchased ?? 0).toLocaleString()}</b>subscribers</div><div><b>${(tot.email_ready ?? 0).toLocaleString()}</b>ready to email</div><div><b>${(tot.call_ready ?? 0).toLocaleString()}</b>ready to call</div><div><b>${(tot.found ?? 0).toLocaleString()}</b>businesses found</div></div>
<h2>By trade</h2><div class="card"><table><tr><th>Trade</th>${cols.map(([, l]) => `<th>${l}</th>`).join("")}</tr>
${rows.map((r: any) => `<tr><td><a href="/owner?niche=${encodeURIComponent(r.niche)}">${esc(r.niche)}</a></td>${cols.map(([k]) => `<td class="n">${Number(r[k]).toLocaleString()}</td>`).join("")}</tr>`).join("")}
<tr><th>Total</th>${cols.map(([k]) => `<th class="n">${Number(tot[k] ?? 0).toLocaleString()}</th>`).join("")}</tr></table></div>
<h2>Call list${niche ? ` · ${esc(niche)}` : ""} <span class="muted">(phone only, site built, best first)</span></h2>
<p class="muted f">Calls need a person (federal rules on automated calls). Check do-not-call status and calling hours before dialing.</p>
<div class="card"><table><tr><th>Business</th><th>Phone</th><th>What I found</th><th>Their new site</th><th>Score</th></tr>
${calls.map((c: any) => `<tr><td><b>${esc(c.business_name)}</b>${c.contact_first_name ? `<div class="f">Owner: ${esc(c.contact_first_name)}</div>` : ""}<div class="f muted">${esc(c.address ?? "")}</div></td>
<td><a href="tel:${esc(String(c.phone).replace(/[^\d+]/g, ""))}">${esc(c.phone)}</a></td><td class="f">${(c.findings ?? []).map((x: string) => `• ${esc(x)}`).join("<br>") || (c.website_url ? "" : "No website")}</td>
<td>${c.token ? `<a href="${baseUrl}/s/${esc(c.token)}" target="_blank" rel="noopener">audit + site</a>` : ""}</td><td class="n">${esc(c.fit_score ?? "")}</td></tr>`).join("") || `<tr><td colspan="5" class="muted">Nobody on the call list yet.</td></tr>`}</table></div>`);
}
