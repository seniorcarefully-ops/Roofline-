import { createHash, randomBytes, randomInt } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type pg from "pg";
import { sendEmail } from "../leads/email.js";

const esc = (s: string) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const SESSION_COOKIE = "rl_s";

/** Email a one-time login link if the address belongs to a customer. Same response either way (no account probing). */
export async function requestLogin(pool: pg.Pool, email: string, baseUrl: string) {
  const e = email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return;
  const c = (await pool.query(`SELECT id FROM customers WHERE lower(email) = $1 OR lower(lead_email) = $1 ORDER BY id LIMIT 1`, [e])).rows[0];
  if (!c) return;
  const recent = await pool.query(`SELECT count(*)::int n FROM login_tokens WHERE customer_id = $1 AND expires_at > now() + interval '10 minutes'`, [c.id]);
  if (recent.rows[0].n >= 5) return;
  const token = randomBytes(24).toString("base64url");
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");   // for the home-screen app, which can't use email links
  await pool.query(`INSERT INTO login_tokens(token_hash, customer_id, expires_at, code_hash) VALUES ($1,$2, now() + interval '20 minutes', $3)`, [sha(token), c.id, sha(`${c.id}:${code}`)]);
  const link = `${baseUrl}/login/${token}`;
  const pretty = `${code.slice(0, 3)} ${code.slice(3)}`;
  await sendEmail({ to: e, subject: `Your Roofline login code: ${pretty}`, from: "Roofline Websites <hello@mail.rooflinewebsites.com>",
    text: `Your login code is ${pretty}\n\nOr tap to log in:\n${link}\n\nThe code and link work once and expire in 20 minutes. If you didn't ask for this, ignore this email.`,
    html: `<div style="font:16px/1.5 system-ui,sans-serif;color:#111827"><p>Your login code:</p><p style="font:800 34px/1 system-ui,sans-serif;letter-spacing:.12em;margin:6px 0 18px">${pretty}</p><p>Or tap to log in:</p><p><a href="${link}" style="display:inline-block;background:#e4572e;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:600">Log in</a></p><p style="color:#6b7280;font-size:13px">The code and link work once and expire in 20 minutes. If you didn't ask for this, ignore this email.</p></div>` });
}

/** Exchange an emailed 6-digit code for a session (max 5 tries per code). */
export async function useLoginCode(pool: pg.Pool, email: string, code: string): Promise<string | null> {
  const e = email.trim().toLowerCase(); const digits = code.replace(/\D/g, "");
  if (digits.length !== 6) return null;
  const c = (await pool.query(`SELECT id FROM customers WHERE lower(email) = $1 OR lower(lead_email) = $1 ORDER BY id LIMIT 1`, [e])).rows[0];
  if (!c) return null;
  const t = (await pool.query(`UPDATE login_tokens SET attempts = attempts + 1 WHERE token_hash = (SELECT token_hash FROM login_tokens WHERE customer_id = $1
      AND used_at IS NULL AND expires_at > now() AND code_hash IS NOT NULL ORDER BY expires_at DESC LIMIT 1) RETURNING token_hash, code_hash, attempts`, [c.id])).rows[0];
  if (!t || t.attempts > 5 || t.code_hash !== sha(`${c.id}:${digits}`)) return null;
  await pool.query(`UPDATE login_tokens SET used_at = now() WHERE token_hash = $1`, [t.token_hash]);
  return newSession(pool, c.id);
}

export async function newSession(pool: pg.Pool, customerId: number) {
  const sid = randomBytes(32).toString("base64url");
  await pool.query(`INSERT INTO sessions(id_hash, customer_id, expires_at) VALUES ($1,$2, now() + interval '90 days')`, [sha(sid), customerId]);
  return sid;
}

/** Exchange a login token for a session id (returned raw for the cookie). */
/** One-click login link for emails we send ourselves (welcome email): single use, longer expiry. */
export async function loginLinkFor(pool: pg.Pool, customerId: number, baseUrl: string, days = 7) {
  const token = randomBytes(24).toString("base64url");
  await pool.query(`INSERT INTO login_tokens(token_hash, customer_id, expires_at) VALUES ($1,$2, now() + make_interval(days => $3))`, [sha(token), customerId, days]);
  return `${baseUrl}/login/${token}`;
}

/** Straight from Stripe checkout into the dashboard: verified paid session, recent, usable once. */
export async function sessionFromCheckout(pool: pg.Pool, cs: any): Promise<{ sid?: string; pending?: boolean }> {
  if (!cs || cs.status !== "complete" || typeof cs.customer !== "string") return {};
  if (Date.now() / 1000 - Number(cs.created ?? 0) > 2 * 3600) return {};          // old success links don't log anyone in
  const c = (await pool.query(`SELECT id FROM customers WHERE stripe_customer_id = $1`, [cs.customer])).rows[0];
  if (!c) return { pending: true };                                                  // webhook hasn't created the account yet
  const first = await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail)
    SELECT 'customer', $1, 'checkout_login', 'system', $2 WHERE NOT EXISTS (SELECT 1 FROM events WHERE track = 'checkout_login' AND detail->>'cs' = $3)`,
    [String(c.id), { cs: cs.id }, cs.id]);
  if (!first.rowCount) return {};
  return { sid: await newSession(pool, c.id) };
}

export async function useLoginToken(pool: pg.Pool, token: string): Promise<string | null> {
  const r = await pool.query(`UPDATE login_tokens SET used_at = now() WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING customer_id`, [sha(token)]);
  if (!r.rowCount) return null;
  return newSession(pool, r.rows[0].customer_id);
}

export function cookie(req: IncomingMessage, name: string): string | null {
  for (const part of String(req.headers.cookie ?? "").split(";")) { const [k, ...v] = part.trim().split("="); if (k === name) return decodeURIComponent(v.join("=")); }
  return null;
}

export async function sessionCustomer(pool: pg.Pool, req: IncomingMessage): Promise<number | null> {
  const sid = cookie(req, SESSION_COOKIE); if (!sid) return null;
  const r = await pool.query(`SELECT customer_id FROM sessions WHERE id_hash = $1 AND expires_at > now()`, [sha(sid)]);
  return r.rows[0]?.customer_id ?? null;
}

export async function logout(pool: pg.Pool, req: IncomingMessage) {
  const sid = cookie(req, SESSION_COOKIE); if (sid) await pool.query(`DELETE FROM sessions WHERE id_hash = $1`, [sha(sid)]);
}

export async function ensureReferralCode(pool: pg.Pool, customerId: number): Promise<string> {
  const c = (await pool.query(`SELECT referral_code FROM customers WHERE id = $1`, [customerId])).rows[0];
  if (c?.referral_code) return c.referral_code;
  const code = randomBytes(5).toString("base64url").replace(/[-_]/g, "x").toLowerCase();
  await pool.query(`UPDATE customers SET referral_code = $2 WHERE id = $1 AND referral_code IS NULL`, [customerId, code]);
  return (await pool.query(`SELECT referral_code FROM customers WHERE id = $1`, [customerId])).rows[0].referral_code;
}

export const LAYOUT = (title: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)} · Roofline</title>
<link rel="manifest" href="/app.webmanifest"><link rel="apple-touch-icon" href="/app/apple-touch-icon.png"><meta name="theme-color" content="#1f2a37">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Roofline">
<script>if("serviceWorker" in navigator)addEventListener("load",function(){navigator.serviceWorker.register("/sw.js").catch(function(){})});</script>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Inter+Tight:wght@700;800&display=swap" rel="stylesheet">
<style>:root{--ink:#111827;--ink2:#4b5563;--muted:#6b7280;--line:#e5e7eb;--soft:#f5f6f8;--accent:#e4572e;--night:#1f2a37}
*{box-sizing:border-box}body{margin:0;font:16px/1.55 Inter,system-ui,sans-serif;color:var(--ink);background:var(--soft)}
h1,h2,h3{font-family:"Inter Tight",Inter,sans-serif;letter-spacing:-.02em;margin:0}
.top{background:var(--night);color:#fff}.top .w{display:flex;align-items:center;justify-content:space-between;min-height:60px}
.w{max-width:980px;margin:0 auto;padding:0 18px}.top b{font:700 18px "Inter Tight",sans-serif}
.top form button{background:none;border:1px solid rgba(255,255,255,.3);color:#fff;border-radius:999px;padding:6px 14px;font:inherit;font-size:14px;cursor:pointer}
main{padding:28px 0 60px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:18px}
.card{background:#fff;border:1px solid var(--line);border-radius:18px;padding:22px}.card h2{font-size:20px;margin-bottom:10px}.wide{grid-column:1/-1}
.btn{display:inline-flex;align-items:center;justify-content:center;background:var(--accent);color:#fff;border:0;border-radius:999px;padding:12px 20px;font:600 15px Inter,sans-serif;text-decoration:none;cursor:pointer}
.btn.ghost{background:#fff;color:var(--ink);border:1px solid var(--line)}
input,textarea{width:100%;font:inherit;padding:12px 14px;border:1px solid var(--line);border-radius:12px;background:var(--soft);margin:6px 0 10px}
.muted{color:var(--muted);font-size:14px}table{width:100%;border-collapse:collapse;font-size:14.5px}td,th{text-align:left;padding:9px 8px;border-bottom:1px solid var(--line);vertical-align:top}
.dom{margin-top:16px;border-top:1px solid var(--line);padding-top:14px}.dom b{display:block}.dns{margin:8px 0}.dns code{font-size:13px;background:var(--soft);padding:2px 6px;border-radius:6px}
.install{display:flex;align-items:center;gap:14px;background:#fff;border:1px solid var(--line);border-radius:18px;padding:14px 16px;margin-bottom:18px}
.install[hidden]{display:none}.install img{width:48px;height:48px;border-radius:12px}.install div{flex:1;display:grid}.install span{color:var(--ink2);font-size:14px}
.install .x2{background:none;border:0;font-size:24px;color:var(--muted);cursor:pointer}
.tabs{display:flex;gap:6px;flex-wrap:wrap;margin:4px 0 14px}.tabs button{font:600 14px Inter,sans-serif;border:1px solid var(--line);background:#fff;border-radius:999px;padding:8px 14px;cursor:pointer;color:var(--ink2)}
.tabs button.on{background:var(--night);color:#fff;border-color:var(--night)}.tab{display:none}.tab.on{display:block}
.secs{display:grid;grid-template-columns:1fr 1fr;gap:18px}.sec,.tsec{border:1px solid var(--line);border-radius:14px;padding:16px}.sec b,.tsec b{display:block;margin-bottom:8px}
.row{display:flex;gap:8px}.row input{margin:0 0 8px}.thumb .cap{position:absolute;left:0;right:0;bottom:0;background:rgba(17,24,39,.7);color:#fff;font-size:12px;padding:4px 8px}
@media (max-width:760px){.secs{grid-template-columns:1fr}}
.media{display:grid;grid-template-columns:220px 1fr;gap:24px;margin-top:8px}.media b{display:block;margin-bottom:8px}
.thumb{position:relative;border-radius:12px;overflow:hidden;background:var(--soft);aspect-ratio:4/3;border:1px solid var(--line)}
.thumb img{width:100%;height:100%;object-fit:cover;display:block}.thumb.logo img{object-fit:contain;padding:10px;background:#fff}
.thumb.empty{display:grid;place-content:center;text-align:center;font-size:14px;padding:10px}
.thumb .x{position:absolute;top:6px;right:6px;width:28px;height:28px;border-radius:50%;border:0;background:rgba(17,24,39,.75);color:#fff;font-size:18px;line-height:1;cursor:pointer}
.grid6{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:10px;margin-bottom:12px}
.up{margin-top:10px;cursor:pointer}
@media (max-width:760px){.media{grid-template-columns:1fr}}
.slots{display:grid;grid-template-columns:repeat(6,1fr);gap:8px;margin:14px 0 10px}
.slot{display:grid;justify-items:center;gap:4px;border:1.5px dashed var(--line);border-radius:14px;padding:12px 4px;color:var(--muted)}
.slot i{font:800 20px/1 "Inter Tight",sans-serif;font-style:normal}.slot span{font-size:11.5px;font-weight:600}
.slot.on{border:1.5px solid #16a34a;background:#dcfce7;color:#166534}.bill{margin:0 0 12px}
.pill{display:inline-block;font-size:12px;font-weight:700;padding:2px 9px;border-radius:999px;background:var(--soft)}.pill.done{background:#dcfce7}.pill.open{background:#fef3c7}
.ok{background:#dcfce7;border-radius:12px;padding:10px 14px;margin-bottom:16px}
@media (max-width:760px){.grid{grid-template-columns:1fr}}</style></head><body>${body}</body></html>`;

export function loginPage(state: { sent?: boolean; error?: string; email?: string } = {}) {
  return LAYOUT("Log in", `<div class="top"><div class="w"><b>Roofline</b></div></div><main><div class="w" style="max-width:440px"><div class="card">
<h1 style="font-size:26px;margin-bottom:8px">Log in to your dashboard</h1>
${state.error ? `<p class="muted" style="color:#b91c1c">${esc(state.error)}</p>` : ""}
${state.sent ? `<p class="ok">If that email belongs to a Roofline customer, we just sent a 6-digit code and a login link. They expire in 20 minutes.</p>
<form method="post" action="/login/code"><input type="hidden" name="email" value="${esc(state.email ?? "")}"><label class="muted" for="c">Enter your 6-digit code</label>
<input id="c" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" placeholder="123 456" required style="font-size:24px;letter-spacing:.15em;text-align:center">
<button class="btn" type="submit" style="width:100%">Log in</button></form><p class="muted"><a href="/login">Use a different email</a></p>`
: `<form method="post" action="/login"><label class="muted" for="e">Your email</label><input id="e" name="email" type="email" autocomplete="email" required value="${esc(state.email ?? "")}">
<button class="btn" type="submit" style="width:100%">Email me a login code</button></form>
<p class="muted">No password needed. We email you a code (and a one-tap link).</p>`}</div></div></main>`);
}

export async function dashboardPage(pool: pg.Pool, customerId: number, baseUrl: string, flash?: string) {
  const c = (await pool.query(`SELECT c.*, p.business_name, p.id AS pid,
      (SELECT pv.token FROM previews pv WHERE pv.prospect_id = p.id AND (SELECT verdict FROM reviews WHERE preview_id = pv.id ORDER BY id DESC LIMIT 1) = 'approved' ORDER BY pv.version DESC LIMIT 1) AS token,
      (SELECT status FROM subscriptions s WHERE s.customer_id = c.id AND s.service = 'website' ORDER BY updated_at DESC LIMIT 1) AS sub_status
    FROM customers c LEFT JOIN prospects p ON p.id = c.prospect_id WHERE c.id = $1`, [customerId])).rows[0];
  const leads = (await pool.query(`SELECT name, phone, service, zip, message, created_at, email_status FROM leads WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 50`, [customerId])).rows;
  const reqs = (await pool.query(`SELECT body, status, note, created_at FROM change_requests WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 20`, [customerId])).rows;
  const dom = (await pool.query(`SELECT domain, status, last_error FROM customer_domains WHERE customer_id = $1 AND status <> 'removed' ORDER BY id DESC LIMIT 1`, [customerId])).rows[0];
  const { dnsInstructions } = await import("../domains/domains.js");
  let det: { provider: { name: string; url: string } | null; connectUrl: string | null } = { provider: null, connectUrl: null };
  if (dom && dom.status !== "live") det = await (await import("../domains/domainconnect.js")).detectDomain(dom.domain, `d${customerId}`).catch(() => det);
  const d = (x: any) => new Date(x).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const assets = (await pool.query(`SELECT kind, key, caption FROM customer_assets WHERE customer_id = $1 ORDER BY created_at`, [customerId])).rows;
  const logo = assets.find((a) => a.kind === "logo"); const photos = assets.filter((a) => a.kind === "photo");
  const team = assets.filter((a) => a.kind === "team"); const gallery = assets.filter((a) => a.kind === "gallery");
  const secText = (await pool.query(`SELECT p.site_overrides->'sections' AS s FROM customers c JOIN prospects p ON p.id = c.prospect_id WHERE c.id = $1`, [customerId])).rows[0]?.s ?? {};
  const del = (key: string) => `<form method="post" action="/dashboard/asset/delete" onsubmit="return confirm('Remove this from your site?')"><input type="hidden" name="key" value="${esc(key)}"><button class="x" title="Remove">×</button></form>`;
  const up = (kind: string, label: string, multiple = false, ghost = false) => `<label class="btn ${ghost ? "ghost " : ""}up">${label}<input type="file" accept="image/png,image/jpeg,image/webp" data-kind="${kind}"${multiple ? " multiple" : ""} hidden></label>`;
  const textSec = (type: string, title: string, hint: string, val: string) => `<form method="post" action="/dashboard/section" class="tsec"><input type="hidden" name="type" value="${type}"><b>${title}</b>
<textarea name="text" rows="3" maxlength="400" placeholder="${esc(hint)}">${esc(val)}</textarea><button class="btn ghost" type="submit">Save</button></form>`;
  const updateCard = `<section class="card wide" id="update"><h2>Update your site</h2>
<div class="tabs" role="tablist"><button type="button" data-tab="t-change" class="on">Request a change</button><button type="button" data-tab="t-media">Photos &amp; logo</button><button type="button" data-tab="t-sections">Add a section</button></div>
<div class="tab on" id="t-change"><p class="muted">Unlimited small edits, included: services, hours, wording, phone, service areas. Bigger projects (new pages, a full redesign) are quoted first.</p>
<form method="post" action="/dashboard/request"><textarea name="body" rows="4" required maxlength="3000" placeholder="e.g. Add metal roofing to services and update our Saturday hours to 9-1."></textarea><button class="btn" type="submit">Send request</button></form>
${reqs.length ? `<table>${reqs.map((r) => `<tr><td>${d(r.created_at)}</td><td>${esc(r.body)}${r.note ? `<div class="muted">${esc(r.note)}</div>` : ""}</td><td><span class="pill ${r.status === "done" ? "done" : "open"}">${esc(r.status.replace("_", " "))}</span></td></tr>`).join("")}</table>` : ""}</div>
<div class="tab" id="t-media"><p class="muted">Your own logo and job photos replace our stock photos (your first photo becomes the big one at the top). Up to 12 photos.</p>
<div class="media"><div><b>Logo</b>${logo ? `<div class="thumb logo"><img src="/a/${esc(logo.key)}" alt="Your logo">${del(logo.key)}</div>` : `<div class="thumb empty">No logo yet<br><span class="muted">Your name is shown in clean type</span></div>`}
${up("logo", logo ? "Replace logo" : "Upload logo", false, true)}</div>
<div><b>Photos (${photos.length}/12)</b><div class="grid6">${photos.map((p) => `<div class="thumb"><img src="/a/${esc(p.key)}" alt="">${del(p.key)}</div>`).join("")}</div>${photos.length < 12 ? up("photo", "Upload photos", true) : ""}</div></div></div>
<div class="tab" id="t-sections"><p class="muted">Add ready-made sections to your site, free. Fill one in and it goes live after a quick check.</p>
<div class="secs">
<div class="sec"><b>Meet the team (${team.length}/8)</b><div class="grid6">${team.map((t) => { const [n, r] = String(t.caption ?? "").split("|"); return `<div class="thumb"><img src="/a/${esc(t.key)}" alt="">${del(t.key)}<span class="cap">${esc(n ?? "")}${r ? ` · ${esc(r)}` : ""}</span></div>`; }).join("")}</div>
${team.length < 8 ? `<div class="row"><input id="tm-name" placeholder="Name (e.g. Mike Smith)"><input id="tm-role" placeholder="Role (e.g. Owner)"></div>${up("team", "Add photo + person")}` : ""}</div>
<div class="sec"><b>Project gallery (${gallery.length}/12)</b><div class="grid6">${gallery.map((g) => `<div class="thumb"><img src="/a/${esc(g.key)}" alt="">${del(g.key)}${g.caption ? `<span class="cap">${esc(g.caption)}</span>` : ""}</div>`).join("")}</div>
${gallery.length < 12 ? `<input id="gl-cap" placeholder="Caption (optional, e.g. Full replacement in Tacoma)">${up("gallery", "Add project photos", true)}` : ""}</div>
${textSec("warranty", "Warranty", "e.g. 10-year workmanship warranty on every full replacement.", secText.warranty ?? "")}
${textSec("financing", "Financing", "e.g. Financing available through GreenSky. Ask us about monthly payments.", secText.financing ?? "")}
${textSec("certifications", "Certifications (one per line)", "e.g. GAF Certified Contractor", (secText.certifications ?? []).join("\n"))}
</div></div>
<p class="muted" id="upmsg"></p></section>
<script>
document.querySelectorAll(".tabs button").forEach(function(b){b.addEventListener("click",function(){document.querySelectorAll(".tabs button,.tab").forEach(function(x){x.classList.remove("on")});b.classList.add("on");document.getElementById(b.dataset.tab).classList.add("on");try{localStorage.setItem("rl_tab",b.dataset.tab)}catch(e){}})});
try{var t=localStorage.getItem("rl_tab");if(t&&document.querySelector('[data-tab="'+t+'"]'))document.querySelector('[data-tab="'+t+'"]').click()}catch(e){}
document.querySelectorAll("input[type=file][data-kind]").forEach(function(inp){inp.addEventListener("change",async function(){
  var msg=document.getElementById("upmsg"),kind=inp.dataset.kind,files=[].slice.call(inp.files).slice(0,12),caption="";
  if(kind==="team"){var n=document.getElementById("tm-name").value.trim(),r=document.getElementById("tm-role").value.trim();if(n.length<2){msg.textContent="Add the person's name first.";inp.value="";return}caption=n+"|"+r;files=files.slice(0,1)}
  if(kind==="gallery")caption=document.getElementById("gl-cap").value.trim();
  for(var i=0;i<files.length;i++){msg.textContent="Uploading "+(i+1)+" of "+files.length+"...";
    try{var bmp=await createImageBitmap(files[i]);var max=kind==="logo"?800:1800,s=Math.min(1,max/Math.max(bmp.width,bmp.height));
      var c=document.createElement("canvas");c.width=Math.round(bmp.width*s);c.height=Math.round(bmp.height*s);c.getContext("2d").drawImage(bmp,0,0,c.width,c.height);
      var data=kind==="logo"?c.toDataURL("image/png"):c.toDataURL("image/jpeg",0.84);
      var r2=await fetch("/dashboard/upload",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({kind:kind,data:data,w:c.width,h:c.height,caption:caption})}).then(function(x){return x.json()});
      if(!r2.ok){msg.textContent=r2.error||"Upload failed.";return}}catch(e){msg.textContent="That file couldn't be read. Try a JPEG or PNG.";return}}
  location.href="/dashboard?m="+encodeURIComponent("Uploaded. Your site is updating (about a minute).")+"#update";
})});
</script>`;
  const code = await ensureReferralCode(pool, customerId);
  const refs = (await pool.query(`SELECT r.status, r.created_at, p.business_name FROM referrals r JOIN customers c2 ON c2.id = r.referred_customer_id
    LEFT JOIN prospects p ON p.id = c2.prospect_id WHERE r.referrer_customer_id = $1 ORDER BY r.created_at DESC`, [customerId])).rows;
  const { activeReferralCount } = await import("../billing/referrals.js");
  const activeRefs = await activeReferralCount(pool, customerId);
  const siteUrl = c.token ? `${baseUrl}/site/${c.token}` : null;
  return LAYOUT("Dashboard", `<div class="top"><div class="w"><b>${esc(c.business_name ?? "Your business")}</b><form method="post" action="/logout"><button>Log out</button></form></div></div>
<main><div class="w">${flash ? `<p class="ok">${esc(flash)}</p>` : ""}
<div class="install" id="install" hidden><img src="/app/icon-192.png" alt=""><div><b>Get the Roofline app</b><span id="inst-txt">Put your dashboard on your home screen. New leads and updates, one tap away.</span></div>
<button class="btn" id="inst-btn" hidden>Install</button><button class="x2" id="inst-x" aria-label="Dismiss">×</button></div>
<script>(function(){var b=document.getElementById("install"),t=document.getElementById("inst-txt"),btn=document.getElementById("inst-btn"),ev=null;
var standalone=matchMedia("(display-mode: standalone)").matches||navigator.standalone;var off=false;try{off=localStorage.getItem("rl_inst_off")==="1"}catch(e){}
if(standalone||off)return;var ios=/iphone|ipad|ipod/i.test(navigator.userAgent);
if(ios){t.innerHTML="On iPhone: tap the <b>Share</b> button, then <b>Add to Home Screen</b>.";b.hidden=false}
addEventListener("beforeinstallprompt",function(e){e.preventDefault();ev=e;btn.hidden=false;b.hidden=false});
btn.onclick=function(){if(ev){ev.prompt();ev.userChoice.then(function(){b.hidden=true})}};
document.getElementById("inst-x").onclick=function(){b.hidden=true;try{localStorage.setItem("rl_inst_off","1")}catch(e){}};})();</script>
<div class="grid">
<section class="card"><h2>Your website</h2><p class="muted">Status: <b>${esc(c.sub_status ?? "setting up")}</b></p>
${siteUrl ? `<a class="btn ghost" href="${esc(siteUrl)}" target="_blank" rel="noopener">View your site</a>` : `<p class="muted">Your site link appears here once it's set up.</p>`}
<div class="dom"><b>Your domain</b>${dom ? (dom.status === "live"
  ? `<p>✅ Live at <a href="https://${esc(dom.domain)}" target="_blank" rel="noopener">${esc(dom.domain)}</a></p>`
  : `${det.connectUrl ? `<p><b>One click:</b> log in to ${esc(det.provider?.name ?? "your domain provider")} and approve. We never see your password.</p><a class="btn" href="${esc(det.connectUrl)}">Connect automatically</a><p class="muted">Or add the records yourself:</p>` : ""}<p class="muted">Connecting <b>${esc(dom.domain)}</b>. ${det.provider ? `Your domain is managed at <b>${esc(det.provider.name)}</b>${det.provider.url ? ` (<a href="${esc(det.provider.url)}" target="_blank" rel="noopener">open ${esc(det.provider.name)}</a>)` : ""}. Find its DNS settings and add` : "Add"} these 2 records${det.provider ? "" : " where you bought your domain (GoDaddy, Namecheap, etc.)"}. If a record with the same Type and Host already exists, edit it instead:</p>
<table class="dns"><tr><th>Type</th><th>Host / Name</th><th>Value / Points to</th></tr>${dnsInstructions(dom.domain).map((r) => `<tr><td>${r.type}</td><td>${r.host}</td><td><code>${r.value}</code></td></tr>`).join("")}</table>
<p class="muted">Delete any other A or CNAME records for @ and www first. Changes can take from a few minutes to a few hours. We check automatically and email you when it's live.</p>
<form method="post" action="/dashboard/domain/check"><button class="btn ghost" type="submit">Check now</button></form>${dom.last_error && dom.last_error !== "waiting for DNS" ? `<p class="muted">Note: ${esc(dom.last_error)}</p>` : ""}`)
  : `<p class="muted">Already own a domain? Connect it and your new site goes live there.</p>
<form method="post" action="/dashboard/domain"><input name="domain" placeholder="yourcompany.com" required autocapitalize="none" autocomplete="off"><button class="btn" type="submit">Connect domain</button></form>
<p class="muted">Don't have one? <b>A .com is included free.</b> <a class="btn ghost" href="/dashboard/domain/free">Pick your free domain</a></p>`}</div></section>
<section class="card"><h2>Where leads go</h2><form method="post" action="/dashboard/settings">
<label class="muted">Email for new leads</label><input name="lead_email" type="email" value="${esc(c.lead_email ?? c.email ?? "")}" required>
<label class="muted">Cell for text alerts (coming soon)</label><input name="lead_phone" type="tel" value="${esc(c.lead_phone ?? "")}" placeholder="(555) 555-0123">
<button class="btn" type="submit">Save</button></form></section>
<section class="card wide"><h2>Leads from your website</h2>${leads.length ? `<table><tr><th>When</th><th>Name</th><th>Phone</th><th>Service</th><th>ZIP</th></tr>${leads.map((l) => `<tr><td>${d(l.created_at)}</td><td>${esc(l.name)}${l.message ? `<div class="muted">${esc(l.message)}</div>` : ""}</td><td><a href="tel:${esc(String(l.phone).replace(/[^\d+]/g, ""))}">${esc(l.phone)}</a></td><td>${esc(l.service ?? "")}</td><td>${esc(l.zip ?? "")}</td></tr>`).join("")}</table>` : `<p class="muted">No leads yet. New ones show up here and in your email.</p>`}</section>
${updateCard}
<section class="card"><h2>Refer a business, save $25/month</h2><p class="muted">Know someone who needs a website? Send them your link. For every referral who signs up and stays, you get <b>$25 off your monthly bill</b>. Reach 6 active referrals and your site is <b>$0/month</b>. <a href="/terms#referrals">Terms and conditions apply.</a></p>
<div class="slots">${[1, 2, 3, 4, 5, 6].map((n) => `<div class="slot${n <= activeRefs ? " on" : ""}"><i>${n <= activeRefs ? "✓" : n}</i><span>${n <= activeRefs ? "Active" : "Open"}</span></div>`).join("")}</div>
<p class="bill">Your bill: <b>$${150 - Math.min(activeRefs, 6) * 25}/month</b>${activeRefs >= 6 ? " · Your website is free." : ` · ${6 - Math.min(activeRefs, 6)} more to $0`}</p>
<input readonly value="${esc(`${baseUrl}/r/${code}`)}" onclick="this.select()">
${refs.length ? `<table>${refs.map((r) => `<tr><td>${d(r.created_at)}</td><td>${esc(r.business_name ?? "A roofer")}</td><td><span class="pill ${r.status === "credited" ? "done" : "open"}">${r.status === "credited" ? "$25/mo off" : r.status === "canceled" ? "canceled" : "signed up · credit starts after their first payment"}</span></td></tr>`).join("")}</table>` : `<p class="muted">No referrals yet.</p>`}</section>
<section class="card"><h2>Billing</h2><p class="muted">Update your card, see invoices, or cancel anytime.</p><form method="post" action="/dashboard/billing"><button class="btn ghost" type="submit">Manage billing</button></form></section>
</div></div></main>`);
}

/** Pick-a-name page for the included domain. Prices are never shown to the customer; it's included. */
export function freeDomainPage(offers: { domain: string }[], note?: string) {
  const list = offers.length
    ? `<form method="post" action="/dashboard/domain/free">${offers.map((o, i) => `<label style="display:block;padding:10px 0;border-bottom:1px solid #eee"><input type="radio" name="domain" value="${esc(o.domain)}" ${i === 0 ? "checked" : ""}> <b>${esc(o.domain)}</b></label>`).join("")}
<p class="muted">The domain is registered in our account for you and stays yours: ask anytime and we'll transfer it to you. Included while your plan is active (one per account). <a href="/terms#domains">Terms</a></p>
<button class="btn" type="submit" onclick="this.disabled=true;this.textContent='Setting it up…';this.form.submit()">Get this domain</button></form>`
    : `<p class="muted">We couldn't find an available name right now. Ask us in "Update your site" and we'll find one with you.</p>`;
  return LAYOUT("Your free domain", `<div class="card" style="max-width:560px;margin:24px auto"><h2>Pick your free domain</h2>${note ? `<p class="muted">${esc(note)}</p>` : ""}${list}<p><a href="/dashboard">Back to dashboard</a></p></div>`);
}
