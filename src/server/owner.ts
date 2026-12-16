import { SHELL_CSS, sidebar, head, bars, listCard, guidance, pct } from "./shell.js";
import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type pg from "pg";
import { cookie } from "./dashboard.js";
import { pipeline, callList } from "../owner/pipeline.js";
import * as CALLS from "../owner/calls.js";

/** Owner-only pages (Micah). Login is an emailed one-time link, sent only to OWNER_EMAIL. */
export const OWNER_COOKIE = "rl_o";
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export async function ownerRequestLogin(pool: pg.Pool, email: string, baseUrl: string, o: { readypin?: boolean } = {}) {
  const owner = (process.env.OWNER_EMAIL ?? "").trim().toLowerCase();
  if (!owner || email.trim().toLowerCase() !== owner) return;            // same response either way
  const t = randomBytes(24).toString("base64url");
  await pool.query(`INSERT INTO owner_tokens(token_hash, expires_at) VALUES ($1, now() + interval '20 minutes')`, [sha(t)]);
  // 6-digit code for the installed app (an emailed link opens in the browser, not the app).
  const code = String(randomBytes(4).readUInt32BE() % 1_000_000).padStart(6, "0");
  await pool.query(`INSERT INTO owner_tokens(token_hash, expires_at) VALUES ($1, now() + interval '20 minutes')`, [sha("code:" + code)]);
  const { sendEmail } = await import("../leads/email.js");
  const rp = !!o.readypin;
  if (rp) baseUrl = process.env.READYPIN_BASE_URL ?? "https://readypin.co";
  await sendEmail({ to: owner, from: rp ? (process.env.READYPIN_FROM ?? "Readypin <hello@mail.readypin.co>") : "Roofline Alerts <hello@mail.rooflinewebsites.com>", subject: rp ? "Your Readypin HQ login" : "Your Roofline owner login",
    text: `Your code: ${code}\n\nOr open the ${rp ? "Readypin HQ" : "owner dashboard"} (link works once, 20 minutes):\n${baseUrl}/owner/login/${t}`,
    html: `<p style="font-size:15px">Your code</p><p style="font-size:32px;font-weight:700;letter-spacing:6px;margin:0 0 16px">${code}</p><p><a href="${baseUrl}/owner/login/${t}">Or open the owner dashboard</a></p><p style="color:#6b7280;font-size:13px">Works once, expires in 20 minutes.</p>` });
}

export async function ownerUseToken(pool: pg.Pool, t: string): Promise<string | null> {
  const r = await pool.query(`UPDATE owner_tokens SET used_at = now() WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING 1`, [sha(t)]);
  if (!r.rowCount) return null;
  const sid = randomBytes(32).toString("base64url");
  await pool.query(`INSERT INTO owner_sessions(id_hash, expires_at) VALUES ($1, now() + interval '90 days')`, [sha(sid)]);
  return sid;
}

/** Code login. After 5 wrong codes in 20 minutes every pending code is voided (brute-force guard). */
export async function ownerUseCode(pool: pg.Pool, raw: string): Promise<string | null> {
  const code = raw.replace(/\D/g, "");
  const fails = (await pool.query(`SELECT count(*)::int n FROM events WHERE track = 'owner_code_fail' AND created_at > now() - interval '20 minutes'`)).rows[0].n;
  if (fails >= 5) { await pool.query(`UPDATE owner_tokens SET used_at = now() WHERE used_at IS NULL`); return null; }
  if (code.length === 6) {
    const sid = await ownerUseToken(pool, "code:" + code);
    if (sid) return sid;
  }
  await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('system','owner','owner_code_fail','visitor','{}')`);
  return null;
}

export async function isOwner(pool: pg.Pool, req: IncomingMessage) {
  const sid = cookie(req, OWNER_COOKIE); if (!sid) return false;
  return ((await pool.query(`SELECT 1 FROM owner_sessions WHERE id_hash = $1 AND expires_at > now()`, [sha(sid)])).rowCount ?? 0) > 0;
}

const CSS = `
:root{--bg:#f5f5f7;--card:#fff;--ink:#1d1d1f;--ink2:#6e6e73;--ink3:#86868b;--line:rgba(0,0,0,.08);--accent:#0071e3;--accent-ink:#0066cc;--ok:#1d8a3a;--warn:#c93400;--tile:#fbfbfd;--shadow:0 1px 1px rgba(0,0,0,.02),0 4px 20px rgba(0,0,0,.04);--hdr:rgba(245,245,247,.72)}
@media (prefers-color-scheme:dark){:root{--bg:#000;--card:#1c1c1e;--ink:#f5f5f7;--ink2:#a1a1a6;--ink3:#8e8e93;--line:rgba(255,255,255,.1);--accent:#0a84ff;--accent-ink:#2997ff;--ok:#30d158;--warn:#ff9f0a;--tile:#2c2c2e;--shadow:none;--hdr:rgba(0,0,0,.7)}}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%;scroll-behavior:smooth;scroll-padding-top:72px}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.47 -apple-system,BlinkMacSystemFont,"SF Pro Text","Inter","Helvetica Neue",Arial,sans-serif;-webkit-font-smoothing:antialiased;letter-spacing:-.01em}
header.top{position:sticky;top:0;z-index:10;background:var(--hdr);backdrop-filter:saturate(180%) blur(20px);-webkit-backdrop-filter:saturate(180%) blur(20px);border-bottom:1px solid var(--line)}
header.top .in{max-width:1080px;margin:0 auto;padding:0 24px;height:52px;display:flex;align-items:center;gap:28px}
header.top .brand{font-weight:600;font-size:17px;letter-spacing:-.02em;white-space:nowrap}
header.top nav{display:flex;gap:22px;overflow-x:auto;scrollbar-width:none;-webkit-mask-image:linear-gradient(90deg,#000 90%,transparent)}header.top nav::-webkit-scrollbar{display:none}
header.top nav a{color:var(--ink2);text-decoration:none;font-size:13px;white-space:nowrap}header.top nav a:hover{color:var(--ink)}
main{max-width:1080px;margin:0 auto;padding:56px 24px 96px}
.hero{margin-bottom:28px}.eyebrow{font-size:13px;font-weight:600;color:var(--ink3);text-transform:uppercase;letter-spacing:.06em;margin:0 0 6px}
h1{font-size:44px;line-height:1.08;font-weight:700;letter-spacing:-.035em;margin:0 0 10px}
h2{font-size:24px;line-height:1.2;font-weight:600;letter-spacing:-.025em;margin:0 0 4px}
section{margin-top:64px}section.first{margin-top:0}.sub{color:var(--ink2);font-size:15px;margin:0 0 18px;max-width:680px}
.callf{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}.callf select,.callf input{font:inherit;font-size:13px;padding:6px 8px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--ink);min-width:0}.callf input[name=note]{flex:1 1 140px}td button,td .copy{font:inherit;font-size:13px;padding:6px 12px;border:0;border-radius:980px;background:var(--accent);color:#fff;cursor:pointer;margin-top:4px}.muted{color:var(--ink2)}.f{font-size:13px;color:var(--ink2)}.f b{color:var(--ink)}
.card{background:var(--card);border-radius:18px;padding:24px;box-shadow:var(--shadow);overflow-x:auto}.card>p:first-child{margin-top:0}.card>p:last-child{margin-bottom:0}.card>table+p{margin-top:16px}
.goal{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:0 0 4px}
.card .goal{margin-bottom:18px}.card .goal div{background:var(--tile);box-shadow:none}
.goal div{background:var(--card);border-radius:16px;padding:18px 20px;box-shadow:var(--shadow);font-size:13px;color:var(--ink2);line-height:1.35}
.goal b{display:block;font-size:30px;line-height:1.1;font-weight:600;letter-spacing:-.03em;color:var(--ink);margin-bottom:6px;font-variant-numeric:tabular-nums}
.goal .muted{display:block;font-size:12px;color:var(--ink3)}
table{border-collapse:collapse;width:100%;font-size:14px}
th,td{padding:12px 14px;text-align:left;vertical-align:top;border-bottom:1px solid var(--line)}tr:last-child>td,tr:last-child>th{border-bottom:0}
th{font-size:12px;font-weight:500;color:var(--ink3);white-space:nowrap}tr:first-child th{border-bottom:1px solid var(--line)}
tbody tr:hover td,table tr:hover td{background:rgba(127,127,127,.04)}th:first-child,td:first-child{padding-left:0}th:last-child,td:last-child{padding-right:0}
td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}
a{color:var(--accent-ink);text-decoration:none}a:hover{text-decoration:underline}
.pill{display:inline-block;padding:3px 10px;border-radius:980px;font-size:12px;font-weight:500;white-space:nowrap}
.pill.ok{background:rgba(48,209,88,.14);color:var(--ok)}.pill.behind{background:rgba(255,159,10,.16);color:var(--warn)}.pill.waiting{background:rgba(127,127,127,.12);color:var(--ink2)}
input{font:inherit;padding:12px 16px;border-radius:12px;border:1px solid var(--line);background:var(--card);color:var(--ink);min-width:260px}
button{font:inherit;font-weight:500;padding:12px 22px;border-radius:980px;border:0;background:var(--accent);color:#fff;cursor:pointer}button:hover{filter:brightness(1.08)}
.bar{height:6px;border-radius:6px;background:var(--line);overflow:hidden;margin-top:6px;min-width:80px}.bar i{display:block;height:100%;background:var(--accent);border-radius:6px}
@media (max-width:640px){main{padding:36px 16px 72px}h1{font-size:34px}h2{font-size:21px}section{margin-top:48px}.card{padding:18px;border-radius:16px}header.top .in{padding:0 16px;gap:18px}.goal{grid-template-columns:repeat(2,1fr)}.goal b{font-size:24px}.card table{min-width:600px}}
`;

const PAGE = (title: string, body: string, side = "") => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<meta name="color-scheme" content="light dark"><link rel="manifest" href="/owner.webmanifest"><link rel="apple-touch-icon" href="/app/owner-apple-touch-icon.png"><meta name="apple-mobile-web-app-title" content="Roofline HQ"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="theme-color" content="#1f2a37"><title>${esc(title)}</title><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Inter+Tight:wght@700;800&display=swap" rel="stylesheet"><style>${CSS}${side ? SHELL_CSS : ""}</style></head><body${side ? ' class="sh"' : ""}>
${side ? side : `<header class="top"><div class="in"><span class="brand">Roofline</span></div></header>`}
<main${side ? ' class="sh-main"' : ""}>${body}</main><script>document.addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("button.copy");if(!b)return;navigator.clipboard.writeText(b.dataset.text).then(function(){b.textContent="Copied";setTimeout(function(){b.textContent="Copy text"},1500)})});
document.addEventListener("submit",function(e){var f=e.target;if(!f.classList||!f.classList.contains("callf"))return;var l=f.cbLocal.value;f.callbackAt.value=l?new Date(l).toISOString():"";if(f.outcome.value==="call_back"&&!l){e.preventDefault();alert("Pick a call-back time")}});</script><script>if("serviceWorker" in navigator)addEventListener("load",function(){navigator.serviceWorker.register("/sw.js").catch(function(){})});</script></body></html>`;

export const ownerLoginPage = (sent = false, bad = false) => PAGE("Owner login", `<div class="hero"><h1>Sign in</h1><p class="sub">We'll email the owner a 6-digit code.</p></div>${sent
  ? `<p>${bad ? "That code didn't work. Check the newest email, or request a new one." : "If that's the owner email, a code is on its way."}</p><form method="post" action="/owner/code"><p><input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="6-digit code" required style="font-size:22px;letter-spacing:4px;width:10em"> <button>Sign in</button></p></form><p class="f"><a href="/owner">Send a new code</a></p>`
  : `<form method="post" action="/owner/login"><p><input name="email" type="email" placeholder="Owner email" required autocomplete="email"> <button>Email me a code</button></p></form>`}`);

/** Readypin HQ sign-in, in the customer dashboard's magazine style. */
export async function readypinOwnerLogin(sent = false, bad = false) {
  const { magPage } = await import("./readypin_dash.js");
  const form = sent
    ? `<p class="dek" style="margin-bottom:22px">${bad ? "That code didn't work. Check the newest email, or request a new one." : "If that's the owner email, a code is on its way."}</p>
<form method="post" action="/owner/code" style="display:flex;gap:10px;flex-wrap:wrap"><input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="6-digit code" required style="font-size:24px;font-weight:600;font-family:inherit;letter-spacing:6px;padding:12px 18px;border:1px solid #dedcd6;border-radius:999px;width:11em"><button class="btn">Sign in</button></form>
<p style="margin-top:18px"><a href="/owner" style="color:#6e6e73">Send a new code</a></p>`
    : `<p class="dek" style="margin-bottom:22px">We'll email the owner a 6-digit code.</p>
<form method="post" action="/owner/login" style="display:flex;gap:10px;flex-wrap:wrap"><input name="email" type="email" placeholder="Owner email" required autocomplete="email" style="font-size:17px;font-family:inherit;padding:13px 18px;border:1px solid #dedcd6;border-radius:999px;min-width:280px"><button class="btn">Email me a code</button></form>`;
  return magPage("Readypin HQ", "", `<section class="mast"><div class="kick">Readypin HQ</div><h1>Sign in</h1>${form}</section>`, "", "/owner", "HQ");
}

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
  const calls = await callList(pool, niche, 200);
  const flows = (await pool.query(`SELECT f.id, f.step, f.gbp_status, f.charge_state, f.charge_error, f.owner_says_done_at, f.card_saved_at, f.livemode, p.business_name
    FROM start_flows f JOIN prospects p ON p.id = f.prospect_id WHERE f.step IN ('details','card','verify') OR f.charge_state = 'failed' ORDER BY f.updated_at DESC LIMIT 50`).catch(() => ({ rows: [] as any[] }))).rows;
  const readypin = flows.length ? `<section id="readypin"><h2>Readypin sign-ups</h2><p class="sub">Mark verified only after you've confirmed on Google that the profile is verified. That starts the $99 charge on their saved card.</p>
<table><tr><th>Business</th><th>Step</th><th>Google</th><th>Charge</th><th></th></tr>${flows.map((f: any) => `<tr><td>${esc(f.business_name)}${f.livemode === false ? ' <span class="muted">(test)</span>' : ""}</td><td>${esc(f.step)}</td><td>${esc(f.gbp_status)}${f.owner_says_done_at ? " · customer says done" : ""}</td><td>${esc(f.charge_state)}${f.charge_error ? ` <span class="muted">${esc(f.charge_error)}</span>` : ""}</td>
<td>${f.step === "verify" && f.card_saved_at ? `<form method="post" action="/owner/start/${f.id}/verified" onsubmit="return confirm('Confirmed verified on Google? This charges $99.')"><button>Mark verified</button></form>` : ""}</td></tr>`).join("")}</table></section>` : "";
  const cols: [string, string][] = [["found", "Found"], ["qualified", "Qualified"], ["site_built", "Site built"], ["email_ready", "Email-ready"], ["call_ready", "Call-only (ready)"], ["emailed", "Emailed"], ["interested", "Replied yes"], ["purchased", "Bought"]];
  const money = (c: number) => `$${Math.round(c / 100).toLocaleString("en-US")}`;
  const goalPace = 74;   // ~1,000 in 18 months at 3% monthly churn
  const dd = ov.daily?.detail ?? {};
  const label: Record<string, string> = { anthropic: "AI (Claude)", google: "Google", twilio: "Texting (Twilio)" };
  const P = await import("../owner/pipeline.js");
  const warm = await P.warmList(pool);
  const mism = await (await import("../owner/phonereview.js")).pendingMismatches(pool).catch(() => [] as any[]);
  const dueBacks = calls.filter((c: any) => c.last_outcome === "call_back");
  const months = (await pool.query(`SELECT to_char(m, 'Mon') AS label,
      (SELECT count(*)::int FROM customers c WHERE c.livemode AND c.created_at < m + interval '1 month'
        AND EXISTS (SELECT 1 FROM subscriptions s WHERE s.customer_id = c.id AND s.service = 'website')) AS value
    FROM generate_series(date_trunc('month', now()) - interval '5 months', date_trunc('month', now()), interval '1 month') m ORDER BY m`).catch(() => ({ rows: [] as any[] }))).rows;
  const lastMonthCustomers = months.length > 1 ? months[months.length - 2].value : 0;
  const change = pct(ov.subs.web, lastMonthCustomers);
  const when = (d: any) => { const ms = Date.now() - new Date(d).getTime(); return ms < 3_600_000 ? "Now" : ms < 86_400_000 ? "Today" : new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" }); };
  const waiting = [
    ...warm.slice(0, 6).map((w: any) => ({ title: w.business_name, sub: w.clicked_buy ? "Clicked Get this site. Call now." : `Looked at their site (${w.site_views + w.audit_views} views). Call while it's fresh.`, href: "#warm", when: when(w.last_seen) })),
    ...dueBacks.slice(0, 4).map((c: any) => ({ title: c.business_name, sub: "Call-back is due", href: "#calls", when: "Now" })),
    ...(mism.length ? [{ title: `${mism.length} phone number${mism.length === 1 ? "" : "s"} to check`, sub: "Google and website numbers differ. Not emailed until you choose.", href: "#phones" }] : []),
  ];
  const stale = !ov.daily || Date.now() - new Date(ov.daily.created_at).getTime() > 26 * 3_600_000;
  const hot = ov.budgets.filter((b) => b.allow && b.spent / b.allow >= 0.8);
  const guide = [
    ...(stale ? [{ tag: "System · Fix this", title: "The nightly run hasn't finished in over a day", text: "No new businesses are being checked or emailed. Look at Health below." }] : []),
    ...(warm.length ? [{ tag: "Sales · Do this", title: `${warm.length} business${warm.length === 1 ? "" : "es"} looked at their site this week`, text: `${warm.slice(0, 3).map((w: any) => `${w.business_name}${w.phone ? ` (${w.phone})` : ""}`).join("; ")}. A call while it's fresh is the best close you have.` }] : []),
    ...(dueBacks.length ? [{ tag: "Sales · Today", title: `${dueBacks.length} call-back${dueBacks.length === 1 ? "" : "s"} due`, text: "They asked you to call back. They're at the top of the call list." }] : []),
    ...hot.map((b) => ({ tag: "Spending · Heads up", title: `${label[b.v]} is at ${Math.round(b.spent / b.allow * 100)}% of this month's allowance`, text: "Prospecting pauses automatically at 100%." })),
    ...(ov.subs.past_due ? [{ tag: "Billing · Check", title: `${ov.subs.past_due} customer${ov.subs.past_due === 1 ? "" : "s"} with a payment problem`, text: "Stripe retries automatically; reach out if it doesn't clear." }] : []),
  ];
  if (!guide.length) guide.push({ tag: "All clear", title: "Nothing needs you right now", text: "The system is running. New items show up here as they happen.", ok: true } as any);
  const overview = `${head(process.env.OWNER_NAME ?? "Micah")}
<div class="sh-cards" id="overview">
<div class="sh-card"><h3>Monthly revenue</h3><div class="sh-big o">${money(ov.mrr)}<small>/month</small></div>
<div class="sh-meta">${change !== null ? `<span class="sh-tag${change <= 0 ? " flat" : ""}">${change > 0 ? "↑" : change < 0 ? "↓" : ""} ${Math.abs(change)}% vs last month</span>` : ""}${ov.subs.web} website customer${ov.subs.web === 1 ? "" : "s"}${ov.subs.trials ? ` · ${ov.subs.trials} in free month` : ""}${ov.subs.sms ? ` · ${ov.subs.sms} texting` : ""}</div>
${months.length ? bars(months) : ""}<div class="sh-legend"><span><i style="background:var(--navy)"></i>Paying customers</span><span><i style="background:var(--orange)"></i>This month</span></div>
<p class="sh-meta">${ov.subs.new_month} new this month (goal pace ~${goalPace}) · ${ov.subs.canceled_month} canceled</p></div>
${listCard("Waiting on you", waiting.length, waiting.slice(0, 7), "Nothing is waiting on you.", waiting.length > 7 ? `And ${waiting.length - 7} more below.` : undefined)}
<div class="sh-card"><h3>System</h3><div class="sh-big">${ov.alerts.length}</div><p class="sh-note">${ov.alerts.length ? `issue${ov.alerts.length === 1 ? "" : "s"} logged in the last 7 days. See Health.` : "No issues in the last 7 days."}</p>
<ul class="sh-list"><li><div><b>Nightly run</b><span>${ov.daily ? esc(new Date(ov.daily.created_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" })) : "Not run yet"}</span></div><em>${stale ? "Late" : "OK"}</em></li>
${ov.budgets.map((b) => `<li><div><b>${label[b.v]}</b><span>${money(b.spent)} of ${money(b.allow)}</span></div><em>${b.allow ? Math.round(b.spent / b.allow * 100) : 0}%</em></li>`).join("")}</ul></div>
</div>${guidance(guide)}<section id="customers" style="margin-top:0"><h2>Customers</h2><p class="sub">Live customers only. Test purchases don't count.</p>
<div class="goal"><div><b>${ov.subs.web.toLocaleString()}</b>website customers</div><div><b>${ov.subs.sms.toLocaleString()}</b>texting + reviews</div>
<div><b>${money(ov.mrr)}</b>monthly revenue</div><div><b>${ov.subs.new_month}</b>new this month <span class="muted">(goal pace ~${goalPace})</span></div>
<div><b>${ov.subs.trials ?? 0}</b>in free month</div><div><b>${ov.subs.canceled_month}</b>canceled this month</div>${ov.subs.past_due ? `<div><b>${ov.subs.past_due}</b>payment problems</div>` : ""}</div>
</section><section id="stats"><h2>Outreach numbers</h2><p class="sub">How the emails are doing.</p><div class="card">${await (await import("../owner/stats.js")).statsHtml(pool)}</div>
</section><section id="launch"><h2>First 30 days</h2><p class="sub">Your launch checklist. Ticks itself as things happen.</p><div class="card">${await (await import("../owner/launch.js")).launchHtml(pool)}</div>
</section><section id="sent"><h2>Sent emails</h2><p class="sub">Every first email as sent, with the audit and site behind it.</p><div class="card">${await (await import("../owner/review.js")).sentHtml(pool, esc)}</div>
</section><section id="phones"><h2>Phone numbers to review</h2><p class="sub">Their Google number differs from their website. Not emailed until you choose.</p><div class="card">${await (await import("../owner/phonereview.js")).mismatchHtml(pool, esc)}</div>
</section><section id="checkpoints"><h2>Launch checkpoints</h2><p class="sub">Weeks 2, 4 and 8. You get an email if one falls behind.</p><div class="card">${await (await import("../owner/checkpoints.js")).checkpointsHtml(pool)}</div>
</section><section id="email"><h2>Email plan</h2><p class="sub">Email carries the goal. Calls are upside.</p><div class="card">${await emailPlanHtml(pool)}</div>
</section><section id="offer"><h2>Offer test</h2><p class="sub">$120 now vs. first month free.</p><div class="card">${await offerTestHtml(pool)}</div>
</section><section id="spending"><h2>Spending this month</h2><div style="height:16px"></div><div class="card"><table><tr><th>Service</th><th class="n">Spent (est.)</th><th class="n">Allowance</th><th class="n">Used</th></tr>
${ov.budgets.map((b) => `<tr><td>${label[b.v]}</td><td class="n">${money(b.spent)}</td><td class="n">${money(b.allow)}</td><td class="n">${b.allow ? Math.round(b.spent / b.allow * 100) : 0}%<div class="bar"><i style="width:${b.allow ? Math.min(100, Math.round(b.spent / b.allow * 100)) : 0}%"></i></div></td></tr>`).join("")}</table>
<p class="muted f">Estimates from list prices. Allowance = the larger of the starting amount or a share of revenue; prospecting pauses at 100%.</p></div>
</section><section id="tax"><h2>Sales tax set aside</h2><p class="sub">Not charged to customers yet. Until Washington confirms whether our subscription is taxable, keep this much aside.</p><div class="card">${await taxReserveHtml(pool)}</div>
</section><section id="health"><h2>Health</h2><div style="height:16px"></div><div class="card"><p><b>Daily run:</b> ${ov.daily ? `${esc(new Date(ov.daily.created_at).toLocaleString("en-US"))}${dd.budget ? ` · Google allowed: ${dd.budget.google ? "yes" : "no"}, AI allowed: ${dd.budget.anthropic ? "yes" : "no"}` : ""}` : "no run recorded yet"}</p>
<p><b>Needs attention (7 days):</b> ${ov.alerts.length ? `${ov.alerts.length}` : "nothing"}</p>${ov.alerts.length ? `<table>${ov.alerts.map((x: any) => `<tr><td class="f">${esc(new Date(x.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric" }))}</td><td class="f">${esc(x.subject_type)} ${esc(x.subject_id)}</td><td class="f">${esc(String(x.reason).slice(0, 180))}</td></tr>`).join("")}</table>` : ""}</div></section>`;
  const side = sidebar({ brand: "Roofline", tag: "HQ", home: "/owner", who: "Roofline Websites", signOut: "", switcher: SWITCH("roofline"), groups: [
    { items: [{ id: "home", label: "Dashboard", icon: "home", badge: waiting.length }] },
    { title: "Sales", items: [{ id: "warm", label: "Warm calls", icon: "fire", badge: warm.length }, { id: "calls", label: "Call list", icon: "phone", badge: calls.length },
      { id: "sent", label: "Sent emails", icon: "mail" }] },
    { title: "Outreach", items: [{ id: "stats", label: "Numbers", icon: "chart" }, { id: "email", label: "Email plan", icon: "mail" }, { id: "offer", label: "Offer test", icon: "star" }, { id: "phones", label: "Phone check", icon: "phone", badge: mism.length }] },
    { title: "Business", items: [{ id: "customers", label: "Customers", icon: "users" }, { id: "pipeline", label: "Pipeline", icon: "chart" }, { id: "spending", label: "Spending", icon: "dollar" }, { id: "tax", label: "Tax", icon: "dollar" }] },
    { title: "Setup", items: [{ id: "launch", label: "Launch", icon: "check" }, { id: "checkpoints", label: "Checkpoints", icon: "check" }, { id: "health", label: "Health", icon: "pulse", badge: ov.alerts.length }] },
  ] });
  return PAGE("Business", overview + `<section id="pipeline"><h2>Pipeline</h2><p class="sub">Goal: 1,000 subscribers · needs about 27,000 qualified businesses a month for 3–5 sales a day.${daily ? ` Last daily run ${esc(new Date(daily.created_at).toLocaleString("en-US"))}.` : ""}</p>
<div class="goal" style="margin-bottom:12px"><div><b>${(tot.purchased ?? 0).toLocaleString()}</b>subscribers</div><div><b>${(tot.email_ready ?? 0).toLocaleString()}</b>ready to email</div><div><b>${(tot.call_ready ?? 0).toLocaleString()}</b>ready to call</div><div><b>${(tot.found ?? 0).toLocaleString()}</b>businesses found</div></div>
<div class="card"><table><tr><th>Trade</th>${cols.map(([, l]) => `<th>${l}</th>`).join("")}</tr>
${rows.map((r: any) => `<tr><td><a href="/owner?niche=${encodeURIComponent(r.niche)}">${esc(r.niche)}</a></td>${cols.map(([k]) => `<td class="n">${Number(r[k]).toLocaleString()}</td>`).join("")}</tr>`).join("")}
<tr><th>Total</th>${cols.map(([k]) => `<th class="n">${Number(tot[k] ?? 0).toLocaleString()}</th>`).join("")}</tr></table></div>
</section><section id="warm"><h2>Warm calls</h2><p class="sub">Looked at their audit or site this week. Call these first. Opening: "Hi, it's Roofline. You checked out the site we built for you; any questions?"</p>
<div class="card"><table><tr><th>Business</th><th>Phone</th><th>What they did</th><th>Their site</th></tr>
${(await (await import("../owner/pipeline.js")).warmList(pool)).map((w: any) => `<tr><td><b>${esc(w.business_name)}</b>${w.contact_first_name ? `<div class="f">Owner: ${esc(w.contact_first_name)}</div>` : ""}</td>
<td><a href="tel:${esc(String(w.phone).replace(/[^\d+]/g, ""))}">${esc(w.phone)}</a></td><td class="f">${w.clicked_buy ? "<b>Clicked Get this site</b> · " : ""}${w.site_views} site view${w.site_views === 1 ? "" : "s"} · ${w.audit_views} audit view${w.audit_views === 1 ? "" : "s"} · last ${esc(new Date(w.last_seen).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }))}</td>
<td>${w.token ? `<a href="${baseUrl}/s/${esc(w.token)}" target="_blank" rel="noopener">audit + site</a>` : ""}</td></tr>`).join("") || `<tr><td colspan="4" class="muted">Nobody yet.</td></tr>`}</table></div>
</section><section id="calls"><h2>Call list${niche ? ` · ${esc(niche)}` : ""}</h2><p class="sub">Phone only: roofers with no findable email (built sites first, then roofers with no website at all; offer to build one). Calls need a person (federal rules on automated calls). Check do-not-call status and calling hours before dialing.</p>
<div class="card"><table><tr><th>Business</th><th>Phone</th><th>What I found</th><th>Their new site</th><th>Call result</th></tr>
${calls.map((c: any) => callRow(c, baseUrl)).join("") || `<tr><td colspan="5" class="muted">Nobody on the call list yet.</td></tr>`}</table></div></section>`, side);
}

const READY = ["approved", "ready_to_send"], BUILDING = ["build_queued", "building", "reviewing"];
function callRow(c: any, baseUrl: string) {
  const C = CALLS;
  const ready = c.token && READY.includes(c.website_state);
  const site = ready ? `<a href="${baseUrl}/s/${esc(c.token)}" target="_blank" rel="noopener">audit + site</a>
<button type="button" class="copy" data-text="${esc(C.callText(c.contact_first_name, c.business_name, `${baseUrl}/s/${c.token}`))}">Copy text</button>`
    : BUILDING.includes(c.website_state) ? `<span class="muted">Building… refresh in a few minutes</span>`
    : `<form method="post" action="/owner/call/${c.id}"><input type="hidden" name="action" value="build"><button>Build site</button></form>${c.website_state === "changes_requested" ? `<div class="f muted">Last build didn't pass review</div>` : ""}`;
  const last = c.last_outcome ? `<div class="f">Last: <b>${esc((C.CALL_OUTCOMES as any)[c.last_outcome] ?? c.last_outcome)}</b> · ${esc(new Date(c.last_call_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" }))}${c.last_note ? `<br>${esc(c.last_note)}` : ""}</div>` : "";
  const opts = Object.entries(C.CALL_OUTCOMES).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("");
  return `<tr><td><b>${esc(c.business_name)}</b>${c.contact_first_name ? `<div class="f">Owner: ${esc(c.contact_first_name)}</div>` : ""}<div class="f muted">${esc(c.address ?? "")}</div></td>
<td><a href="tel:${esc(String(c.phone).replace(/[^\d+]/g, ""))}">${esc(c.phone)}</a></td><td class="f">${(c.findings ?? []).map((x: string) => `• ${esc(x)}`).join("<br>") || (c.website_url ? "" : "No website")}</td>
<td>${site}</td><td>${last}<form method="post" action="/owner/call/${c.id}" class="callf"><input type="hidden" name="action" value="outcome">
<select name="outcome" required><option value="">How did it go?</option>${opts}</select><input name="note" placeholder="Note (optional)" maxlength="500">
<input type="datetime-local" name="cbLocal" title="Call back at (for Call back later)"><input type="hidden" name="callbackAt"><button>Save</button></form></td></tr>`;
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

/** Owner decision 2026-12-05: don't charge sales tax yet; reserve ~10% of Washington customers' real payments. */
export const WA_TAX_RESERVE = 0.10;
export async function taxReserve(pool: pg.Pool) {
  const r = (await pool.query(`SELECT
      COALESCE(sum((e.detail->>'cents')::int) FILTER (WHERE e.created_at >= date_trunc('month', now())), 0)::int AS month,
      COALESCE(sum((e.detail->>'cents')::int), 0)::int AS total
    FROM events e JOIN customers c ON c.id = e.subject_id::bigint LEFT JOIN prospects p ON p.id = c.prospect_id
    WHERE e.track = 'payment' AND (e.detail->>'livemode')::boolean AND COALESCE(p.address, '') ~ ',\\s*WA\\s+\\d{5}'
      AND NOT EXISTS (SELECT 1 FROM events t WHERE t.track = 'e2e_test' AND t.subject_type = 'prospect' AND t.subject_id = c.prospect_id::text)`)).rows[0];
  return { waPaidMonth: r.month, waPaidTotal: r.total, reserveMonth: Math.round(r.month * WA_TAX_RESERVE), reserveTotal: Math.round(r.total * WA_TAX_RESERVE) };
}
async function taxReserveHtml(pool: pg.Pool) {
  const t = await taxReserve(pool).catch(() => null);
  if (!t) return `<p class="muted f">Unavailable right now.</p>`;
  const m = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `<div class="goal"><div><b>${m(t.reserveMonth)}</b>set aside this month</div><div><b>${m(t.reserveTotal)}</b>set aside in total</div><div><b>${m(t.waPaidTotal)}</b>paid by Washington customers</div></div>
<p class="muted f">${Math.round(WA_TAX_RESERVE * 100)}% of real payments from Washington businesses (rates vary by city, about 9–10.5%). Out-of-state customers aren't included. Owner tests excluded.</p>`;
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
${rows.map((r: any) => `<tr><td>${r.offer === "trial" ? "First month free" : "$120 now"}</td><td class="n">${r.emailed}</td><td class="n">${r.audit_views}</td><td class="n">${r.checkouts}</td><td class="n">${r.signed_up}</td><td class="n">${r.paying}</td><td class="n">${pct(r.paying, r.emailed)}</td></tr>`).join("") || `<tr><td colspan="7" class="muted">No emails sent yet.</td></tr>`}</table>
<p class="muted f">"Paying" counts free-month customers only after their first real payment, so the fair comparison is ~30 days after sending.</p>`;
}

const SWITCH = (on: "roofline" | "readypin") => [{ label: "Roofline", href: "/owner", on: on === "roofline" }, { label: "Readypin", href: "/owner?brand=readypin", on: on === "readypin" }];

/** Readypin view of HQ, in the same magazine style as the customer dashboard. Only problems the system can't fix itself ask for you. */
export async function readypinOwnerPage(pool: pg.Pool, now = new Date()) {
  const q = async (sql: string, fb: any[] = []) => (await pool.query(sql).catch(() => ({ rows: fb }))).rows;
  const { magPage } = await import("./readypin_dash.js");
  const steps: Record<string, number> = {};
  for (const r of await q(`SELECT step, count(*)::int n FROM start_flows GROUP BY step`)) steps[r.step] = r.n;
  // Paying customers: live sign-ups whose first charge went through in live mode (Readypin charges aren't in the Roofline subscriptions table).
  const live = Number((await q(`SELECT count(*)::int n FROM start_flows WHERE step = 'live' AND charge_state = 'charged' AND livemode`, [{ n: 0 }]))[0]?.n ?? 0);
  const checks30 = Number((await q(`SELECT count(*)::int n FROM gscores WHERE created_at > now() - interval '30 days'`, [{ n: 0 }]))[0]?.n ?? 0);
  const claims30 = Number((await q(`SELECT count(*)::int n FROM gscores WHERE claimed_at > now() - interval '30 days'`, [{ n: 0 }]))[0]?.n ?? 0);
  const spent = Number((await q(`SELECT coalesce(sum(cents),0)::float8 c FROM cost_ledger WHERE vendor = 'google' AND what LIKE 'readypin:%' AND created_at >= date_trunc('month', now())`, [{ c: 0 }]))[0]?.c ?? 0);
  const { READYPIN_GOOGLE_CENTS } = await import("../costs/meter.js");
  const flows = await q(`SELECT f.*, p.business_name FROM start_flows f JOIN prospects p ON p.id = f.prospect_id ORDER BY f.updated_at DESC LIMIT 100`);
  const { gbpEnabled } = await import("../readypin/gbp.js");
  const api = gbpEnabled();
  const SUP = await import("../readypin/support.js");
  const support = await SUP.openSupport(pool);
  const done = await SUP.recentDone(pool, 5);
  const one = async (sql: string) => Number(Object.values((await q(sql, [{ n: 0 }]))[0] ?? { n: 0 })[0] ?? 0);
  const D = {
    chargedMonth: await one(`SELECT count(*)::int FROM start_flows WHERE livemode AND charged_at >= date_trunc('month', now())`),
    failed: await one(`SELECT count(*)::int FROM start_flows WHERE charge_state = 'failed'`),
    cancels30: await one(`SELECT count(*)::int FROM events WHERE track = 'rp_cancel' AND created_at > now() - interval '30 days'`),
    testFlows: await one(`SELECT count(*)::int FROM start_flows WHERE livemode = false`),
    checksToday: await one(`SELECT count(*)::int FROM gscores WHERE created_at >= date_trunc('day', now())`),
    checks7: await one(`SELECT count(*)::int FROM gscores WHERE created_at > now() - interval '7 days'`),
    checksAll: await one(`SELECT count(*)::int FROM gscores`),
    claimsAll: await one(`SELECT count(*)::int FROM gscores WHERE claimed_at IS NOT NULL`),
    spentLast: await one(`SELECT coalesce(sum(cents),0)::float8 FROM cost_ledger WHERE vendor = 'google' AND what LIKE 'readypin:%' AND created_at >= date_trunc('month', now()) - interval '1 month' AND created_at < date_trunc('month', now())`),
    supDone30: await one(`SELECT count(*)::int FROM rp_support WHERE done_at > now() - interval '30 days'`),
    supHours: await one(`SELECT coalesce(round(avg(extract(epoch FROM done_at - created_at)) / 3600), 0)::int FROM rp_support WHERE done_at > now() - interval '30 days'`),
  };
  const sources = await q(`SELECT source, count(*)::int n FROM start_flows GROUP BY source ORDER BY n DESC`);
  const gstat = await q(`SELECT coalesce(gbp_status, 'not started') s, count(*)::int n FROM start_flows GROUP BY 1 ORDER BY n DESC`);
  const spendBy = await q(`SELECT split_part(what, ':', 2) w, sum(cents)::float8 c, count(*)::int n FROM cost_ledger WHERE vendor = 'google' AND what LIKE 'readypin:%' AND created_at >= date_trunc('month', now()) GROUP BY 1 ORDER BY c DESC`);
  const pct = (a: number, b: number) => b ? `${Math.round((a / b) * 100)}%` : "—";
  const dl = (title: string, rows: [string, string | number][]) => `<div class="dt"><h3>${title}</h3><dl>${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(String(v))}</dd></div>`).join("")}</dl></div>`;
  const ago = (d: any) => { const h = Math.round((Date.now() - new Date(d).getTime()) / 3600000); return h < 1 ? "just now" : h < 48 ? `${h}h ago` : `${Math.round(h / 24)} days ago`; };
  const problems = flows.filter((f: any) => f.charge_state === "failed" || f.gbp_status === "failed" || f.gbp_status === "existing_needs_access" || f.stuck_alerted_at);
  const apiWaiting = flows.filter((f: any) => f.gbp_status === "waiting_api_access").length;
  const needs: { title: string; text: string }[] = [
    ...(support.length ? [{ title: `${support.length} support item${support.length === 1 ? "" : "s"} open`, text: "Customers are waiting on a reply or a change. See Support below." }] : []),
    ...(!api ? [{ title: "Google Business Profile API access isn't approved yet", text: `Profiles can't be created or verified automatically until it is.${apiWaiting ? ` ${apiWaiting} sign-up${apiWaiting === 1 ? " is" : "s are"} waiting.` : ""} Nothing is charged meanwhile; confirm verifications by hand below.` }] : []),
    ...problems.map((f: any) => ({ title: f.business_name, text: f.charge_state === "failed" ? `First charge failed: ${f.charge_error ?? "unknown error"}` : f.gbp_status === "existing_needs_access" ? "Already has a Google profile. Needs an access request." : f.gbp_status === "failed" ? "Google profile creation failed." : "Hasn't finished Google verification in 7+ days." })),
  ];
  const funnel: [string, string][] = [["site", "Picking a design"], ["details", "Filling in details"], ["card", "Adding a card"], ["verify", "Verifying with Google"], ["live", "Live"]];
  const inProgress = funnel.slice(0, 4).reduce((a, [k]) => a + (steps[k] ?? 0), 0);
  const maxStep = Math.max(1, ...funnel.map(([k]) => steps[k] ?? 0));
  const statusText = (f: any) => f.step === "verify"
    ? (f.gbp_status === "waiting_api_access" ? "Waiting on Google API access" : f.gbp_status === "verification_pending" ? `Verifying with Google${f.owner_says_done_at ? " (says done)" : ""}` : f.gbp_status)
    : (funnel.find(([k]) => k === f.step)?.[1] ?? f.step);
  const h = Number(now.toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone: "America/Los_Angeles" })) % 24;
  const hello = `${h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"}, ${process.env.OWNER_NAME ?? "Micah"}`;
  const money = (c: number) => `$${Math.round(c / 100).toLocaleString("en-US")}`;
  const stat = (k: string, n: string, unit: string, sub: string) => `<div class="stat"><div class="k">${k}</div><div class="n">${n}${unit ? `<small>${unit}</small>` : ""}</div><div class="s">${sub}</div></div>`;
  const rows = flows.map((f: any) => `<tr><td><b>${esc(f.business_name)}</b>${f.livemode === false ? ' <span class="pill">test</span>' : ""}<small>${esc(f.source ?? "preview")} · updated ${esc(new Date(f.updated_at).toLocaleDateString("en-US", { month: "short", day: "numeric" }))}</small></td>
<td>${esc(statusText(f))}</td><td>${f.charge_state === "charged" ? `<span class="pill ok">$99/mo</span>` : f.charge_state === "failed" ? `<span class="pill bad">Failed</span>` : `<span class="pill">Not charged</span>`}</td>
<td style="text-align:right">${!api && f.step === "verify" && f.card_saved_at ? `<form method="post" action="/owner/start/${f.id}/verified" onsubmit="return confirm('Only if you checked Google and the profile is verified. This charges $99.')" style="margin:0"><button class="btn ghost">Confirm verified</button></form>` : `<a class="lnk" href="/start/${esc(f.token)}" target="_blank" rel="noopener">Their link ↗</a>`}</td></tr>`).join("");
  const body = `<style>
.needs{display:grid;gap:12px}.need{display:flex;gap:16px;align-items:flex-start;background:#fff;border-radius:20px;padding:18px 22px;box-shadow:0 1px 2px rgba(0,0,0,.04),0 14px 40px rgba(31,27,20,.06);border-left:4px solid #e09b0b}
.need b{display:block;font-size:16px}.need span{color:#6e6e73;font-size:14.5px}.allclear{border-left-color:#1e8e3e}
.fun{display:grid;gap:12px}.fun div{display:grid;grid-template-columns:180px 1fr 40px;gap:14px;align-items:center;font-size:15px}.fun i{display:block;height:12px;border-radius:999px;background:#1d1d1f;min-width:4px}.fun div:last-child i{background:#1e8e3e}.fun em{font-style:normal;text-align:right;font-weight:700}
table.sg{width:100%;border-collapse:collapse;font-size:15px}.sg th{text-align:left;font:700 11px/1 -apple-system,sans-serif;letter-spacing:.12em;text-transform:uppercase;color:#6e6e73;padding:0 10px 12px}
.sg td{padding:14px 10px;border-top:1px solid #e8e6e1;vertical-align:middle}.sg td small{display:block;color:#8e8e93;font-size:12.5px;margin-top:2px}.pill.bad{background:#fce8e6;color:#c5221f}.lnk{font-size:14px;color:#6e6e73}
details.more{margin-top:18px}details.more summary{cursor:pointer;list-style:none;display:inline-flex;align-items:center;gap:8px;font-weight:600;font-size:15px;padding:10px 18px;border-radius:999px;box-shadow:inset 0 0 0 1px #dedcd6;background:#fff}
details.more summary::-webkit-details-marker{display:none}details.more summary::after{content:"▾";transition:transform .2s}details.more[open] summary::after{transform:rotate(180deg)}
.dts{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;margin-top:20px}.dt{background:#fff;border-radius:20px;padding:20px 22px;box-shadow:0 1px 2px rgba(0,0,0,.04),0 14px 40px rgba(31,27,20,.06)}
.dt h3{font:500 22px/1.1 "Fraunces",Georgia,serif;margin:0 0 12px}.dt dl{margin:0}.dt dl div{display:flex;justify-content:space-between;gap:12px;padding:8px 0;border-top:1px solid #f0eee9;font-size:14.5px}.dt dt{color:#6e6e73}.dt dd{margin:0;font-weight:700;font-variant-numeric:tabular-nums;text-align:right}
.sup{display:grid;gap:14px}.st p{margin:0;font-size:15.5px;white-space:normal}.st-h{display:flex;gap:10px;align-items:center}.st-h small{margin-left:auto;color:#8e8e93}.st-s{font-weight:600}.note{font:inherit;font-size:14px;padding:10px 16px;border:1px solid #dedcd6;border-radius:999px;min-width:220px}.donel{color:#6e6e73;font-size:14px;margin-top:14px}
@media(max-width:980px){.dts{grid-template-columns:1fr}}
.budget{height:8px;border-radius:999px;background:#ece9e3;margin-top:12px;overflow:hidden}.budget i{display:block;height:100%;background:#1e8e3e}
@media(max-width:700px){.fun div{grid-template-columns:120px 1fr 30px}.sg td:nth-child(3){display:none}}
</style>
<section class="mast"><div class="kick">${esc(now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" }))} · Readypin HQ</div><h1>${esc(hello)}</h1>
<p class="dek">${needs.length ? `${needs.length} thing${needs.length === 1 ? " needs" : "s need"} you. Everything else runs on its own.` : `<span class="live"></span>Everything is running on its own.`}</p></section>
<section class="sec"><div class="sec-h"><h2>Needs you</h2><p>Only what the system can't finish by itself.</p></div><div class="needs">${needs.length ? needs.map((n) => `<div class="need"><div><b>${esc(n.title)}</b><span>${esc(n.text)}</span></div></div>`).join("") : `<div class="need allclear"><div><b>All clear</b><span>Sign-ups, verification checks and first charges are happening automatically.</span></div></div>`}</div></section>
<section class="sec"><div class="sec-h"><h2>The numbers</h2><p>Revenue counts live-mode customers only. Google spend is Readypin's own allowance.</p></div><div class="stats">
${stat("Monthly revenue", money(live * 9900), "/mo", `${live} paying customer${live === 1 ? "" : "s"} at $99.`)}
${stat("Sign-ups in progress", String(inProgress), "", `${steps.live ?? 0} live so far.`)}
${stat("Free checks, 30 days", String(checks30), "", `${claims30} tapped "Start for free".`)}
<div class="stat"><div class="k">Google spend this month</div><div class="n">${money(spent)}<small>/${money(READYPIN_GOOGLE_CENTS)}</small></div><div class="s">Free checks, sign-ups and weekly re-checks.</div><div class="budget"><i style="width:${Math.min(100, Math.round((spent / Math.max(1, READYPIN_GOOGLE_CENTS)) * 100))}%"></i></div></div>
</div></section>
<details class="more"><summary>See every number</summary><div class="dts">
${dl("Money", [["Paying customers (live)", live], ["Monthly revenue", money(live * 9900)], ["Yearly run rate", money(live * 9900 * 12)], ["First charges this month", D.chargedMonth], ["Failed charges", D.failed], ["Cancellations, 30 days", D.cancels30], ["Test-mode sign-ups (not counted)", D.testFlows]])}
${dl("Free checks", [["Today", D.checksToday], ["Last 7 days", D.checks7], ["Last 30 days", checks30], ["All time", D.checksAll], ["Start for free, 30 days", claims30], ["Start for free, all time", D.claimsAll], ["Check to start rate, 30 days", pct(claims30, checks30)], ["Check to start rate, all time", pct(D.claimsAll, D.checksAll)]])}
${dl("Sign-ups", [...funnel.map(([k, l]) => [l, steps[k] ?? 0] as [string, number]), ["Start to live rate", pct(steps.live ?? 0, flows.length)], ...sources.map((r: any) => [`From ${r.source === "score" ? "a free check" : r.source === "call" ? "a call" : "a website preview"}`, r.n] as [string, number])])}
${dl("Google", [...gstat.map((r: any) => [String(r.s).replace(/_/g, " "), r.n] as [string, number]), ["API access", api ? "Approved" : "Not approved yet"]])}
${dl("Google spend", [["This month", money(spent)], ["Monthly allowance", money(READYPIN_GOOGLE_CENTS)], ["Left this month", money(Math.max(0, READYPIN_GOOGLE_CENTS - spent))], ["Last month", money(D.spentLast)], ...spendBy.map((r: any) => [`${r.w || "other"} (${r.n} calls)`, `$${(r.c / 100).toFixed(2)}`] as [string, string])])}
${dl("Support", [["Open now", support.length], ["Closed, 30 days", D.supDone30], ["Average time to close", D.supDone30 ? `${D.supHours} hours` : "—"]])}
</div></details>
<section class="sec" id="support"><div class="sec-h"><h2>Support</h2><p>Every customer email, change request and cancellation. Each stays here until you mark it done; anything open over a day is emailed to you again daily.</p></div>
<details class="more"${support.length ? " open" : ""}><summary>${support.length ? `${support.length} open` : "Nothing open"}${done.length ? ` · ${done.length} recently done` : ""}</summary><div class="sup" style="margin-top:20px">${support.length ? support.map((t: any) => `<div class="card st"><div class="st-h"><span class="pill ${t.kind === "cancel" ? "bad" : ""}">${t.kind === "email" ? "Email" : t.kind === "change" ? "Change request" : "Canceled"}</span><b>${esc(t.business_name ?? t.from_addr ?? "Unknown sender")}</b><small>${ago(t.created_at)}</small></div>
${t.subject ? `<div class="st-s">${esc(t.subject)}</div>` : ""}<p>${esc(t.body).replace(/\n/g, "<br>")}</p>
<div class="btns">${t.from_addr ? `<a class="btn ghost" href="mailto:${esc(t.from_addr)}?subject=${encodeURIComponent("Re: " + (t.subject || "your Readypin request"))}">Reply by email</a>` : ""}<form method="post" action="/owner/rp/support/${t.id}/done" style="display:flex;gap:8px;margin:0"><input name="note" placeholder="What you did (optional)" class="note"><button class="btn">Mark done</button></form></div></div>`).join("")
  : `<div class="need allclear"><div><b>Nothing waiting</b><span>No open emails, change requests or cancellations.</span></div></div>`}</div>
${done.length ? `<p class="donel">Recently done: ${done.map((t: any) => `${esc(t.business_name ?? t.from_addr ?? "unknown")} (${t.kind}${t.done_note ? `: ${esc(t.done_note)}` : ""})`).join(" · ")}</p>` : ""}</details></section>
<section class="sec"><div class="sec-h"><h2>Where sign-ups are</h2><p>Every business with a sign-up link, by step.</p></div><div class="card fun">${funnel.map(([k, l]) => `<div><span>${l}</span><i style="width:${Math.round(((steps[k] ?? 0) / maxStep) * 100)}%"></i><em>${steps[k] ?? 0}</em></div>`).join("")}</div></section>
<section class="sec" id="signups"><div class="sec-h"><h2>Sign-ups</h2><p><a class="btn" href="/owner/readypin/new">+ New sign-up from a call</a></p></div>
<div class="card" style="overflow-x:auto"><table class="sg"><tr><th>Business</th><th>Where they are</th><th>Billing</th><th></th></tr>${rows || `<tr><td colspan="4" style="color:#8e8e93">No sign-ups yet. Create one from a call, or wait for a "Start for free" on a score report.</td></tr>`}</table></div></section>`;
  const nav = `<a class="on" href="/owner?brand=readypin">Overview</a><a href="#support">Support${support.length ? ` (${support.length})` : ""}</a><a href="/owner/readypin/new">New sign-up</a><a href="/score" target="_blank" rel="noopener">Free check ↗</a>`;
  return magPage("Readypin HQ", nav, body, "", "/owner?brand=readypin", "HQ");
}
