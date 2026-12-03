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

/** Business overview numbers. Live-mode only for money (test purchases never count). */
export async function businessOverview(pool: pg.Pool) {
  const one = async (sql: string, fallback: any) => { try { return (await pool.query(sql)).rows[0] ?? fallback; } catch { return fallback; } };
  const subs = await one(`SELECT
      count(*) FILTER (WHERE service='website' AND status IN ('active','past_due'))::int AS web,
      count(*) FILTER (WHERE service='sms' AND status IN ('active','past_due'))::int AS sms,
      count(*) FILTER (WHERE status = 'past_due')::int AS past_due,
      count(*) FILTER (WHERE service='website' AND status = 'trialing')::int AS trials,
      count(*) FILTER (WHERE service='website' AND status = 'canceled' AND updated_at >= date_trunc('month', now()))::int AS canceled_month
    FROM subscriptions WHERE livemode`, { web: 0, sms: 0, past_due: 0, trials: 0, canceled_month: 0 });
  const fresh = await one(`SELECT count(*)::int AS n FROM customers c WHERE c.livemode AND c.created_at >= date_trunc('month', now())
      AND EXISTS (SELECT 1 FROM subscriptions s WHERE s.customer_id = c.id AND s.service = 'website')`, { n: 0 });
  const M = await import("../costs/meter.js");
  const mrr = await M.monthlyRevenueCents(pool);
  const spent = await M.spendThisMonth(pool);
  const budgets = (["anthropic", "google", "twilio"] as const).map((v) => ({ v, spent: Math.round(spent[v] ?? 0), allow: M.allowance(v, mrr) }));
  const daily = await one(`SELECT created_at, detail FROM events WHERE track = 'daily_run' ORDER BY id DESC LIMIT 1`, null);
  const alerts = (await pool.query(`SELECT subject_type, subject_id, reason, created_at FROM exceptions WHERE created_at > now() - interval '7 days' ORDER BY id DESC LIMIT 25`)).rows;
  return { subs: { ...subs, new_month: fresh.n }, mrr, budgets, daily, alerts };
}

export async function ownerPage(pool: pg.Pool, baseUrl: string, niche: string | null) {
  const rows = await pipeline(pool);
  const ov = await businessOverview(pool);
  const tot = rows.reduce((a: any, r: any) => { for (const k of Object.keys(r)) if (k !== "niche") a[k] = (a[k] ?? 0) + r[k]; return a; }, {});
  const daily = (await pool.query(`SELECT created_at, detail FROM events WHERE track = 'daily_run' ORDER BY id DESC LIMIT 1`)).rows[0];
  const calls = await callList(pool, niche, 50);
  const cols: [string, string][] = [["found", "Found"], ["qualified", "Qualified"], ["site_built", "Site built"], ["email_ready", "Email-ready"], ["call_ready", "Call-only (ready)"], ["emailed", "Emailed"], ["interested", "Replied yes"], ["purchased", "Bought"]];
  const money = (c: number) => `$${Math.round(c / 100).toLocaleString("en-US")}`;
  const goalPace = 74;   // ~1,000 in 18 months at 3% monthly churn
  const dd = ov.daily?.detail ?? {};
  const label: Record<string, string> = { anthropic: "AI (Claude)", google: "Google", twilio: "Texting (Twilio)" };
  const overview = `<h1>Business</h1><p class="muted">Live customers only (test purchases don't count).</p>
<div class="goal"><div><b>${ov.subs.web.toLocaleString()}</b>website customers</div><div><b>${ov.subs.sms.toLocaleString()}</b>texting + reviews</div>
<div><b>${money(ov.mrr)}</b>monthly revenue</div><div><b>${ov.subs.new_month}</b>new this month <span class="muted">(goal pace ~${goalPace})</span></div>
<div><b>${ov.subs.trials ?? 0}</b>in free month</div><div><b>${ov.subs.canceled_month}</b>canceled this month</div>${ov.subs.past_due ? `<div><b>${ov.subs.past_due}</b>payment problems</div>` : ""}</div>
<h2>Launch checkpoints (weeks 2, 4, 8)</h2><div class="card">${await (await import("../owner/checkpoints.js")).checkpointsHtml(pool)}</div>
<h2>Email plan (email carries the goal; calls are upside)</h2><div class="card">${await emailPlanHtml(pool)}</div>
<h2>Offer test: $150 now vs. first month free</h2><div class="card">${await offerTestHtml(pool)}</div>
<h2>Spending this month</h2><div class="card"><table><tr><th>Service</th><th>Spent (est.)</th><th>Allowance</th><th>Used</th></tr>
${ov.budgets.map((b) => `<tr><td>${label[b.v]}</td><td class="n">${money(b.spent)}</td><td class="n">${money(b.allow)}</td><td class="n">${b.allow ? Math.round(b.spent / b.allow * 100) : 0}%</td></tr>`).join("")}</table>
<p class="muted f">Estimates from list prices. Allowance = the larger of the starting amount or a share of revenue; prospecting pauses at 100%.</p></div>
<h2>Health</h2><div class="card"><p><b>Daily run:</b> ${ov.daily ? `${esc(new Date(ov.daily.created_at).toLocaleString("en-US"))}${dd.budget ? ` · Google allowed: ${dd.budget.google ? "yes" : "no"}, AI allowed: ${dd.budget.anthropic ? "yes" : "no"}` : ""}` : "no run recorded yet"}</p>
<p><b>Needs attention (7 days):</b> ${ov.alerts.length ? `${ov.alerts.length}` : "nothing"}</p>${ov.alerts.length ? `<table>${ov.alerts.map((x: any) => `<tr><td class="f">${esc(new Date(x.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric" }))}</td><td class="f">${esc(x.subject_type)} ${esc(x.subject_id)}</td><td class="f">${esc(String(x.reason).slice(0, 180))}</td></tr>`).join("")}</table>` : ""}</div>`;
  return PAGE("Business", overview + `<h1 style="margin-top:30px">Pipeline</h1><p class="muted">Goal: 1,000 subscribers · needs about 27,000 qualified businesses a month for 3–5 sales a day.${daily ? ` Last daily run ${esc(new Date(daily.created_at).toLocaleString("en-US"))}.` : ""}</p>
<div class="goal"><div><b>${(tot.purchased ?? 0).toLocaleString()}</b>subscribers</div><div><b>${(tot.email_ready ?? 0).toLocaleString()}</b>ready to email</div><div><b>${(tot.call_ready ?? 0).toLocaleString()}</b>ready to call</div><div><b>${(tot.found ?? 0).toLocaleString()}</b>businesses found</div></div>
<h2>By trade</h2><div class="card"><table><tr><th>Trade</th>${cols.map(([, l]) => `<th>${l}</th>`).join("")}</tr>
${rows.map((r: any) => `<tr><td><a href="/owner?niche=${encodeURIComponent(r.niche)}">${esc(r.niche)}</a></td>${cols.map(([k]) => `<td class="n">${Number(r[k]).toLocaleString()}</td>`).join("")}</tr>`).join("")}
<tr><th>Total</th>${cols.map(([k]) => `<th class="n">${Number(tot[k] ?? 0).toLocaleString()}</th>`).join("")}</tr></table></div>
<h2>Warm calls <span class="muted">(looked at their audit or site this week · call these first)</span></h2>
<p class="muted f">Opening: "Hi, it's Roofline. You checked out the site we built for you; any questions?"</p>
<div class="card"><table><tr><th>Business</th><th>Phone</th><th>What they did</th><th>Their site</th></tr>
${(await (await import("../owner/pipeline.js")).warmList(pool)).map((w: any) => `<tr><td><b>${esc(w.business_name)}</b>${w.contact_first_name ? `<div class="f">Owner: ${esc(w.contact_first_name)}</div>` : ""}</td>
<td><a href="tel:${esc(String(w.phone).replace(/[^\d+]/g, ""))}">${esc(w.phone)}</a></td><td class="f">${w.clicked_buy ? "<b>Clicked Get this site</b> · " : ""}${w.site_views} site view${w.site_views === 1 ? "" : "s"} · ${w.audit_views} audit view${w.audit_views === 1 ? "" : "s"} · last ${esc(new Date(w.last_seen).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }))}</td>
<td>${w.token ? `<a href="${baseUrl}/s/${esc(w.token)}" target="_blank" rel="noopener">audit + site</a>` : ""}</td></tr>`).join("") || `<tr><td colspan="4" class="muted">Nobody yet.</td></tr>`}</table></div>
<h2>Call list${niche ? ` · ${esc(niche)}` : ""} <span class="muted">(phone only, site built, best first)</span></h2>
<p class="muted f">Calls need a person (federal rules on automated calls). Check do-not-call status and calling hours before dialing.</p>
<div class="card"><table><tr><th>Business</th><th>Phone</th><th>What I found</th><th>Their new site</th><th>Score</th></tr>
${calls.map((c: any) => `<tr><td><b>${esc(c.business_name)}</b>${c.contact_first_name ? `<div class="f">Owner: ${esc(c.contact_first_name)}</div>` : ""}<div class="f muted">${esc(c.address ?? "")}</div></td>
<td><a href="tel:${esc(String(c.phone).replace(/[^\d+]/g, ""))}">${esc(c.phone)}</a></td><td class="f">${(c.findings ?? []).map((x: string) => `• ${esc(x)}`).join("<br>") || (c.website_url ? "" : "No website")}</td>
<td>${c.token ? `<a href="${baseUrl}/s/${esc(c.token)}" target="_blank" rel="noopener">audit + site</a>` : ""}</td><td class="n">${esc(c.fit_score ?? "")}</td></tr>`).join("") || `<tr><td colspan="5" class="muted">Nobody on the call list yet.</td></tr>`}</table></div>`);
}

async function emailPlanHtml(pool: pg.Pool) {
  const P = await import("../owner/pipeline.js");
  const month = new Date().toISOString().slice(0, 7);
  const target = P.emailTargetFor(month), done = await P.emailedThisMonth(pool);
  const next = new Date(); next.setUTCMonth(next.getUTCMonth() + 1);
  const nextTarget = P.emailTargetFor(next.toISOString().slice(0, 7));
  const h = await (await import("../outreach/instantly.js")).emailHealth().catch(() => null);
  const pct = (a: number, b: number) => (b ? `${(a / b * 100).toFixed(1)}%` : "–");
  const needNow = P.mailboxesFor(target), needNext = P.mailboxesFor(nextTarget);
  return `<div class="goal"><div><b>${done.toLocaleString()}</b>businesses queued / emailed this month</div><div><b>${target.toLocaleString()}</b>target this month</div>
<div><b>${h ? h.mailboxes : "?"}</b>mailboxes (${h ? h.warmingOk : "?"} healthy)</div><div><b>${needNext}</b>mailboxes needed next month</div></div>
${h ? `<p class="f">All real campaigns: ${h.contacted.toLocaleString()} businesses contacted · ${h.sent.toLocaleString()} emails · replies ${pct(h.replies, h.contacted)} · <b>bounces ${pct(h.bounced, h.sent)}</b> (keep under 2%) · unsubscribes ${pct(h.unsubscribed, h.contacted)}</p>` : `<p class="f muted">Instantly numbers unavailable right now.</p>`}
${h && h.mailboxes < needNext ? `<p class="f"><b>Buy ${needNext - h.mailboxes} more mailboxes this month</b> so they finish warming up (about 3 weeks) before next month's target.</p>` : ""}
<p class="muted f">Targets: ${P.EMAIL_TARGETS.map(([m, n]) => `${m.slice(5)}/${m.slice(2, 4)} ${(n / 1000).toFixed(1)}k`).join(" · ")} · then 45k/month. Worst case 0.2% close reaches ~1,000 customers by May 2028.</p>`;
}

/** Pilot A/B: even prospect ids see "first month free", odd see the standard offer (see offerFor). */
async function offerTestHtml(pool: pg.Pool) {
  const rows = (await pool.query(`
    WITH p AS (SELECT p.id, CASE WHEN p.id % 2 = 0 THEN 'trial' ELSE 'standard' END AS offer FROM prospects p
      WHERE EXISTS (SELECT 1 FROM messages m WHERE m.prospect_id = p.id AND m.channel = 'email' AND m.direction = 'outbound' AND COALESCE(m.meta->>'test','false') <> 'true'))
    SELECT offer, count(*)::int AS emailed,
      count(*) FILTER (WHERE EXISTS (SELECT 1 FROM events e WHERE e.subject_id = p.id::text AND e.track = 'optin_view'))::int AS audit_views,
      count(*) FILTER (WHERE EXISTS (SELECT 1 FROM events e WHERE e.subject_id = p.id::text AND e.track = 'checkout_started'))::int AS checkouts,
      count(*) FILTER (WHERE EXISTS (SELECT 1 FROM customers c WHERE c.prospect_id = p.id AND c.livemode))::int AS signed_up,
      count(*) FILTER (WHERE EXISTS (SELECT 1 FROM customers c JOIN subscriptions s ON s.customer_id = c.id WHERE c.prospect_id = p.id AND c.livemode AND s.service = 'website' AND s.status = 'active'))::int AS paying
    FROM p GROUP BY offer ORDER BY offer`)).rows;
  const pct = (a: number, b: number) => (b ? `${(a / b * 100).toFixed(2)}%` : "–");
  return `<table><tr><th>Offer</th><th>Emailed</th><th>Viewed audit</th><th>Clicked buy</th><th>Signed up</th><th>Paying</th><th>Paying rate</th></tr>
${rows.map((r: any) => `<tr><td>${r.offer === "trial" ? "First month free" : "$150 now"}</td><td class="n">${r.emailed}</td><td class="n">${r.audit_views}</td><td class="n">${r.checkouts}</td><td class="n">${r.signed_up}</td><td class="n">${r.paying}</td><td class="n">${pct(r.paying, r.emailed)}</td></tr>`).join("") || `<tr><td colspan="7" class="muted">No emails sent yet.</td></tr>`}</table>
<p class="muted f">"Paying" counts free-month customers only after their first real payment, so the fair comparison is ~30 days after sending.</p>`;
}
