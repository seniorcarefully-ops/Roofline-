import { SHELL_CSS, sidebar, head, bars, listCard, pct } from "./shell.js";
import { createHash, randomBytes, randomInt } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type pg from "pg";
import { sendEmail } from "../leads/email.js";
import { SMS_CARD_CSS } from "./smscard.js";

const esc = (s: string) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const SESSION_COOKIE = "rl_s";

/** Email a one-time login link if the address belongs to a customer. Same response either way (no account probing). */
export async function requestLogin(pool: pg.Pool, email: string, baseUrl: string, o: { readypin?: boolean } = {}) {
  const e = email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return;
  const c = (await pool.query(`SELECT id FROM customers WHERE lower(email) = $1 OR lower(lead_email) = $1 ORDER BY id LIMIT 1`, [e])).rows[0];
  if (!c) return;
  const recent = await pool.query(`SELECT count(*)::int n FROM login_tokens WHERE customer_id = $1 AND expires_at > now() + interval '10 minutes'`, [c.id]);
  if (recent.rows[0].n >= 5) return;
  const token = randomBytes(24).toString("base64url");
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");   // for the home-screen app, which can't use email links
  await pool.query(`INSERT INTO login_tokens(token_hash, customer_id, expires_at, code_hash) VALUES ($1,$2, now() + interval '20 minutes', $3)`, [sha(token), c.id, sha(`${c.id}:${code}`)]);
  const pretty = `${code.slice(0, 3)} ${code.slice(3)}`;
  if (o.readypin || await (await import("./readypin_dash.js")).isReadypinCustomer(pool, c.id)) {
    // Readypin customers get a Readypin email and a readypin.co link.
    const from = process.env.READYPIN_FROM;
    if (!from) return;
    const link = `${process.env.READYPIN_BASE_URL ?? "https://readypin.co"}/login/${token}`;
    const { rpEmail } = await import("../readypin/start.js");
    const m = rpEmail(`Your Readypin login code is ${pretty}\n\nOr tap to log in:\n${link}\n\nThe code and link work once and expire in 20 minutes. If you didn't ask for this, ignore this email.`);
    await sendEmail({ to: e, subject: `Your Readypin login code: ${pretty}`, from, ...m });
    return;
  }
  const link = `${baseUrl}/login/${token}`;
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
<link rel="manifest" href="/app.webmanifest"><link rel="apple-touch-icon" href="/app/apple-touch-icon.png"><meta name="theme-color" content="#f5f5f7">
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
.composer{border:1.5px solid var(--line);border-radius:18px;padding:10px 12px;background:#fff;margin:10px 0 12px}.composer:focus-within{border-color:var(--ink2)}
.composer textarea{border:0;outline:0;width:100%;resize:vertical;font:16px/1.5 Inter,system-ui,sans-serif;padding:6px 4px;margin:0;min-height:72px;background:transparent}
.composer .bar{display:flex;align-items:center;gap:10px}.composer .hint{flex:1;font-size:13px}.composer .btn{padding:10px 20px}
.clip{display:inline-flex;align-items:center;gap:6px;cursor:pointer;border:1px solid var(--line);border-radius:999px;padding:8px 12px;font:600 14px Inter,sans-serif;color:var(--ink2)}
.clip svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.att{display:flex;gap:8px;flex-wrap:wrap;padding:4px 2px 8px}.chip{position:relative;width:72px;height:72px;border-radius:12px;overflow:hidden;border:1px solid var(--line)}
.chip img{width:100%;height:100%;object-fit:cover}.chip button{position:absolute;top:3px;right:3px;width:22px;height:22px;border-radius:50%;border:0;background:rgba(17,24,39,.75);color:#fff;cursor:pointer;line-height:1}
.ideas{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 18px}.idea{border:1px dashed var(--line);background:var(--soft);border-radius:999px;padding:6px 12px;font:500 13px Inter,sans-serif;color:var(--ink2);cursor:pointer}
.h3{font-size:16px;margin:18px 0 10px}.reqs{list-style:none;padding:0;margin:0;display:grid;gap:10px}.reqs li{display:flex;justify-content:space-between;gap:12px;align-items:flex-start;border:1px solid var(--line);border-radius:14px;padding:12px 14px}
.more{margin-top:10px}.more summary{cursor:pointer;font-weight:600;color:var(--ink2);padding:8px 0}.more .reqs{margin-top:6px}
.sms-top{display:flex;justify-content:space-between;gap:16px;align-items:flex-start;flex-wrap:wrap}.sms-top h2{margin:0 0 4px}
.state{border-radius:999px;padding:6px 12px;font:600 13.5px Inter,sans-serif;white-space:nowrap}.state.wait{background:#fff7e6;color:#9a5b00}.state.on{background:#e9f9ef;color:#0c8a4a}
.track{display:flex;list-style:none;padding:0;margin:16px 0 6px;gap:6px;counter-reset:t;flex-wrap:wrap}.track li{flex:1 1 110px;font:600 13px Inter,sans-serif;color:var(--muted);border-top:4px solid var(--line);padding-top:8px}
.track li small{display:block;font-weight:400}.track li.done{color:#0c8a4a;border-color:#0c8a4a}.track li.now{color:#9a5b00;border-color:#f6b13b}
.sms .sms-grid{grid-template-columns:minmax(280px,380px) 1fr;gap:34px;margin-top:18px}
.phone2{border:10px solid #0b0f17;border-radius:34px;overflow:hidden;background:#fff;box-shadow:0 20px 50px rgba(15,22,33,.18)}
.ph-head{background:var(--soft);text-align:center;padding:12px 10px 10px;border-bottom:1px solid var(--line)}.ph-head b{display:block;font-size:15px}.ph-head small{color:var(--muted);font-size:12px}
.sms .chat{height:340px;border-radius:0;background:#fff}.chat .b{position:relative}.chat .typing{color:var(--muted)}
.chat .fix{position:absolute;right:-6px;bottom:-14px;border:1px solid var(--line);background:#fff;border-radius:999px;font:600 11.5px Inter,sans-serif;padding:2px 9px;cursor:pointer;color:var(--ink2)}
.chat .them{margin-bottom:6px}.tries{display:flex;gap:6px;overflow-x:auto;padding:8px 10px;border-top:1px solid var(--line)}
.tries button{flex:none;border:1px solid var(--line);background:var(--soft);border-radius:999px;padding:6px 11px;font:500 13px Inter,sans-serif;cursor:pointer}
.sms .chatf{display:flex;gap:6px;padding:8px 10px 12px;margin:0}.sms .chatf input{border-radius:999px;margin:0;background:var(--soft)}
.sms .chatf button{flex:none;width:40px;height:40px;border-radius:50%;border:0;background:#2563eb;color:#fff;font:700 18px Inter,sans-serif;cursor:pointer}
.tip{font-size:13.5px;margin-top:10px}.set{padding:16px 0;border-bottom:1px solid var(--line)}.set:first-child{padding-top:0}
.set label,.set .lbl{display:block;font-weight:600;margin-bottom:6px}.set .lbl small{display:block;font-weight:400;color:var(--muted);font-size:13px}
.set input,.set textarea{margin:0}.small{font-size:13.5px;margin:8px 0 0}
.seg{display:inline-flex;border:1px solid var(--line);border-radius:999px;padding:3px;background:var(--soft);flex-wrap:wrap}.seg button{border:0;background:none;border-radius:999px;padding:8px 14px;font:600 14px Inter,sans-serif;cursor:pointer;color:var(--ink2)}
.seg button.on{background:#fff;color:var(--ink);box-shadow:0 1px 3px rgba(0,0,0,.12)}.seg+textarea{margin-top:10px}
.row2{display:flex;justify-content:space-between;align-items:center;gap:16px}.row2 .lbl{margin:0}
.sw{flex:none;width:50px;height:30px;border-radius:999px;border:0;background:#d1d5db;position:relative;cursor:pointer;transition:background .2s}.sw i{position:absolute;top:3px;left:3px;width:24px;height:24px;border-radius:50%;background:#fff;transition:left .2s;box-shadow:0 1px 3px rgba(0,0,0,.2)}
.sw.on{background:#0c8a4a}.sw.on i{left:23px}
.rules{list-style:none;padding:0;margin:0 0 8px;display:grid;gap:6px}.rules li{display:flex;justify-content:space-between;gap:10px;background:var(--soft);border-radius:10px;padding:8px 10px;font-size:14px}
.rules li.ans{background:#eef4ff}.rules li button{border:0;background:none;font-size:18px;line-height:1;cursor:pointer;color:var(--muted)}
.addrule{display:flex;gap:6px}.addrule button{flex:none;border:1px solid var(--line);background:#fff;border-radius:12px;padding:0 16px;font:600 14px Inter,sans-serif;cursor:pointer}
.knows{padding:14px 0}.knows summary{cursor:pointer;font-weight:600;color:var(--ink2)}.saved{min-height:20px;font-size:13.5px;color:#0c8a4a;margin:6px 0 0}
@media (max-width:760px){.sms .sms-grid{grid-template-columns:1fr}.phone-col{order:0}}
.soon{background:#eef4ff;border:1px solid #c7d7fe;border-radius:12px;padding:10px 14px;font-size:14.5px;color:#1e3a8a;margin:0 0 12px}
.payoff{background:#e9f9ef;border:1px solid #c6efd5;border-radius:12px;padding:10px 14px;font-size:14.5px;color:#14532d;margin:0 0 14px}
.site-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}.site-head h2{margin:0 0 4px}
.site-grid{display:grid;grid-template-columns:300px 1fr;gap:30px;margin-top:14px;align-items:start}
.pv-phone{position:relative;width:300px;height:560px;border:10px solid #0b0f17;border-radius:34px;overflow:hidden;background:#fff;box-shadow:0 20px 50px rgba(15,22,33,.16)}
.pv-phone iframe{width:390px;height:728px;border:0;transform:scale(.719);transform-origin:0 0;pointer-events:auto}
.pv-busy{position:absolute;left:50%;bottom:14px;transform:translateX(-50%);background:rgba(17,24,39,.85);color:#fff;font:600 13px Inter,sans-serif;padding:6px 12px;border-radius:999px}
.upd-line{display:flex;justify-content:space-between;align-items:center;gap:10px;border:1px solid var(--line);border-radius:12px;padding:10px 14px;font-size:14.5px;color:var(--ink2);margin-top:6px}
.linkbtn{border:0;background:none;color:var(--ink);font:600 14px Inter,sans-serif;text-decoration:underline;cursor:pointer;white-space:nowrap}
.dlg{border:0;border-radius:20px;padding:0;width:min(680px,calc(100% - 24px));max-height:calc(100vh - 40px);box-shadow:0 30px 80px rgba(0,0,0,.35)}
.dlg::backdrop{background:rgba(11,15,23,.55)}.dlg-h{display:flex;justify-content:space-between;align-items:center;padding:16px 22px;border-bottom:1px solid var(--line);position:sticky;top:0;background:#fff;z-index:1}.dlg-h h3{margin:0;font-size:20px}
.dlg-b{padding:16px 22px 22px}.setup-cta.first{margin:0 0 18px}.stack{display:grid;gap:18px}
.srow{display:grid;grid-template-columns:140px 1fr auto;gap:12px;align-items:center;padding:12px 0;border-top:1px solid var(--line)}.srow:first-of-type{border-top:0}
.sk{font-weight:600;color:var(--ink2)}.sv{font-size:15px;overflow-wrap:anywhere}.okb{color:#0c8a4a;font-weight:600}.btn.sm{padding:8px 14px;font-size:14px}
@media (max-width:760px){.site-grid{grid-template-columns:1fr}.preview{display:flex;justify-content:center}.srow{grid-template-columns:1fr auto}.srow .sk{grid-column:1/-1;margin-bottom:-6px;font-size:13px}.dlg{width:100%;max-height:92vh}}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px;margin:10px 0 6px}.tile{background:var(--soft);border-radius:14px;padding:12px 14px}
.tile b{display:block;font:800 30px Inter,sans-serif;line-height:1.1}.tile span{display:block;font-weight:600;color:var(--ink2);font-size:14px;margin-top:4px}.tile small{color:var(--muted);font-size:12.5px}
.leads{list-style:none;padding:0;margin:0;display:grid;gap:10px}.lead{border:1px solid var(--line);border-radius:14px;padding:12px 14px}
.lh{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.lh .when{margin-left:auto;color:var(--muted);font-size:13px}
.src{font:600 12px Inter,sans-serif;border-radius:999px;padding:3px 9px;background:#eef4ff;color:#1e40af}.src.texting{background:#e9f9ef;color:#0c8a4a}
.lb{display:flex;gap:10px;flex-wrap:wrap;color:var(--ink2);font-size:14px;margin-top:4px}.lead p{margin:6px 0 8px;color:var(--ink2);font-size:14.5px}
.gbp{background:#fff7e6;border:1px solid #fde7bf;border-radius:14px;padding:14px 16px;margin:0 0 16px}.gbp ol{padding-left:20px;margin:8px 0}.gbp li{margin:4px 0}
.rv-grid{display:grid;grid-template-columns:1fr 1fr;gap:26px}.rv-ask{display:grid;gap:8px}.rv-ask input{margin:0}#reviews .status{background:#fff7e6;border:1px solid #fde7bf;border-radius:12px;padding:10px 14px}@media (max-width:760px){.rv-grid{grid-template-columns:1fr}}
.cx-offer{background:#e9f9ef;border:1px solid #c6efd5;border-radius:14px;padding:16px;margin:0 0 14px}.cx-offer h4{margin:0 0 6px;font-size:19px}.cx-btns{display:flex;gap:16px;align-items:center;flex-wrap:wrap}
#dlg-cancel .choices button{padding:12px 14px;font-weight:600}#dlg-cancel textarea{width:100%;margin-top:10px}
.addon .status{background:#fff7e6;border:1px solid #fde7bf;border-radius:12px;padding:10px 14px;font-size:15px}
.sms-grid{display:grid;grid-template-columns:1fr 1fr;gap:28px;margin-top:10px}.addon h4{font-size:16px;margin:18px 0 8px}
.smsf{display:grid;gap:10px}.smsf label{display:block;font-size:14.5px}.smsf input[type=text],.smsf input:not([type]),.smsf textarea{width:100%;margin-top:4px}
.known{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;font-size:14px;margin:0}.known dt{font-weight:600;color:var(--ink2)}.known dd{margin:0}
.chat{background:var(--soft);border-radius:16px;padding:12px;height:300px;overflow-y:auto;display:flex;flex-direction:column;gap:8px}
.chat .b{max-width:85%;padding:8px 12px;border-radius:16px;font-size:15px;line-height:1.4}.chat .them{background:#fff;border:1px solid var(--line);align-self:flex-start}
.chat .me{background:#2563eb;color:#fff;align-self:flex-end}.chatf{display:flex;gap:8px;margin-top:8px}.chatf input{flex:1;margin:0}
@media (max-width:760px){.sms-grid{grid-template-columns:1fr}}
.addon .ptag{display:inline-block;background:#fff4e5;color:#9a5b00;border-radius:999px;padding:4px 10px;font:700 12px Inter,sans-serif;letter-spacing:.06em;text-transform:uppercase}
.addon h3{font-size:22px;margin:10px 0 4px}.addon .amt{font:800 30px Inter,sans-serif;margin:6px 0}.addon .amt small{font-size:15px;color:var(--muted);font-weight:500}
.addon .perks{padding:0;list-style:none;display:grid;gap:8px;margin:12px 0 16px}.addon .perks li{display:flex;gap:10px}.addon .perks li::before{content:"✓";color:var(--accent,#e4572e);font-weight:800}
.reqs .st{display:grid;gap:6px;justify-items:end}.undo{border:0;background:none;color:var(--ink2);text-decoration:underline;font:500 13px Inter,sans-serif;cursor:pointer;padding:0}
.reqs .when{color:var(--muted);font-size:13px;margin-right:8px}.reqs .reply{margin-top:6px;background:var(--soft);border-radius:10px;padding:8px 10px;font-size:14px;color:var(--ink2)}
@media (max-width:600px){.composer .hint{display:none}.composer .bar{justify-content:space-between}}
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
@media (max-width:760px){.grid{grid-template-columns:1fr}}${SMS_CARD_CSS}
/* Light, Apple-style theme (2026-12-04) */
:root{--ink:#1d1d1f;--ink2:#424245;--muted:#86868b;--line:rgba(0,0,0,.08);--soft:#f5f5f7;--accent:#e4572e;--night:#1d1d1f}
body{background:var(--soft);font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text",Inter,system-ui,sans-serif;-webkit-font-smoothing:antialiased;letter-spacing:-.01em;color:var(--ink)}
h1,h2,h3{font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","Inter Tight",Inter,sans-serif;letter-spacing:-.025em;font-weight:600}
.top{position:sticky;top:0;z-index:20;background:rgba(255,255,255,.72);backdrop-filter:saturate(180%) blur(20px);-webkit-backdrop-filter:saturate(180%) blur(20px);color:var(--ink);border-bottom:1px solid var(--line)}
.top .w{min-height:56px}.top b{font:600 17px -apple-system,BlinkMacSystemFont,Inter,sans-serif;letter-spacing:-.02em}
.top form button{border:0;color:var(--accent);background:none;padding:6px 0;font-weight:500}
.w{max-width:1000px;padding:0 24px}main{padding:40px 0 96px}
.hello{margin:0 0 28px}.hello p{margin:0 0 4px;font-size:13px;font-weight:600;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}.hello h1{font-size:40px;line-height:1.1;letter-spacing:-.035em;font-weight:700}
.stack{gap:24px}
.card{border:0;border-radius:22px;padding:28px;box-shadow:0 1px 2px rgba(0,0,0,.03),0 8px 28px rgba(0,0,0,.05)}
.card h2{font-size:24px;margin-bottom:6px}.muted{color:var(--muted)}
.btn{border-radius:980px;padding:12px 22px;font-weight:500;font-family:inherit;transition:filter .15s,transform .15s}.btn:hover{filter:brightness(1.06)}.btn:active{transform:scale(.98)}
.btn.ghost{background:var(--soft);border:0;color:var(--ink)}
input,textarea{border:1px solid transparent;background:var(--soft);border-radius:12px;transition:border-color .15s,background .15s}input:focus,textarea:focus{outline:0;background:#fff;border-color:rgba(0,113,227,.5);box-shadow:0 0 0 4px rgba(0,113,227,.12)}
.composer{border:1px solid var(--line);border-radius:20px;box-shadow:0 1px 2px rgba(0,0,0,.03)}.composer:focus-within{border-color:rgba(0,113,227,.5);box-shadow:0 0 0 4px rgba(0,113,227,.1)}
.clip,.idea{border:0;background:var(--soft);color:var(--ink2)}.idea{border:0}
.tile{background:var(--soft);border-radius:18px;padding:18px 20px}.tile b{font:600 34px -apple-system,BlinkMacSystemFont,Inter,sans-serif;letter-spacing:-.03em}.tile span{font-weight:500}
.lead,.reqs li,.upd-line{border:0;background:var(--soft);border-radius:16px}
.install{border:0;border-radius:20px;box-shadow:0 1px 2px rgba(0,0,0,.03),0 8px 28px rgba(0,0,0,.05)}
.setup-cta{border-radius:20px}.srow{padding:16px 0}
td,th{border-bottom:1px solid var(--line)}th{font-size:12px;font-weight:500;color:var(--muted)}
.dlg{border-radius:24px}.dlg-h{border-bottom:1px solid var(--line);background:rgba(255,255,255,.9);backdrop-filter:blur(20px)}
.pv-phone,.phone2{border-color:#1d1d1f;border-radius:40px;box-shadow:0 30px 60px rgba(0,0,0,.12)}
.payoff{background:#f0fdf4;border:0}.soon{background:#f0f6ff;border:0}
@media (max-width:640px){.w{padding:0 16px}main{padding:28px 0 72px}.hello h1{font-size:32px}.card{padding:20px;border-radius:20px}}
${body.includes('class="sh-side"') ? SHELL_CSS + ".sh-main .w{max-width:none;padding:0}.sh-main main{padding:0}" : ""}</style></head><body${body.includes('class="sh-side"') ? ' class="sh"' : ""}>${body}</body></html>`;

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
  const c = (await pool.query(`SELECT c.*, p.business_name, p.id AS pid, p.contact_first_name,
      (SELECT pv.token FROM previews pv WHERE pv.prospect_id = p.id AND (SELECT verdict FROM reviews WHERE preview_id = pv.id ORDER BY id DESC LIMIT 1) = 'approved' ORDER BY pv.version DESC LIMIT 1) AS token,
      (SELECT status FROM subscriptions s WHERE s.customer_id = c.id AND s.service = 'website' ORDER BY updated_at DESC LIMIT 1) AS sub_status
    FROM customers c LEFT JOIN prospects p ON p.id = c.prospect_id WHERE c.id = $1`, [customerId])).rows[0];
  const leads = (await pool.query(`SELECT name, phone, service, zip, message, created_at, email_status, source FROM leads WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 200`, [customerId])).rows;
  const reqs = (await pool.query(`SELECT id, body, status, note, created_at, before_overrides IS NOT NULL AS undoable FROM change_requests WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 20`, [customerId])).rows;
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
  const kindLabel: Record<string, string> = { logo: "Logo", hero: "Top banner", story: "Our story", photo: "Site photo", team: "Team", gallery: "Project" };
  const onSite = [...(logo ? [logo] : []), ...assets.filter((a) => a.kind === "hero" || a.kind === "story"), ...photos, ...team, ...gallery];
  const siteUrlEarly = c.token ? `${baseUrl}/site/${c.token}` : null;
  const busy = reqs.some((r: any) => r.status === "open" || r.status === "in_progress");
  const updateCard = `<section class="card wide" id="update"><div class="site-head"><div><h2>Your website</h2>
<p class="muted">Status: <b>${esc(c.sub_status ?? "setting up")}</b>${dom?.status === "live" ? ` · <a href="https://${esc(dom.domain)}" target="_blank" rel="noopener">${esc(dom.domain)}</a>` : ""}</p></div>
${siteUrlEarly ? `<a class="btn ghost" href="${esc(siteUrlEarly)}" target="_blank" rel="noopener">View your site ↗</a>` : ""}</div>
<div class="site-grid"><div class="preview">${siteUrlEarly ? `<div class="pv-phone"><iframe src="${esc(siteUrlEarly)}" title="Your website" loading="lazy" tabindex="-1"></iframe>${busy ? `<span class="pv-busy">Updating…</span>` : ""}</div>` : `<p class="muted">Your site appears here once it's set up.</p>`}</div>
<div class="edit"><h3 class="h3" style="margin-top:0">Update your site</h3>
<p class="muted">Tell us what to change, like you'd ask an assistant. Attach your logo or photos and say what they're for. Unlimited small edits are included; bigger projects (new pages, a redesign) are quoted first.</p>
<form id="composer" class="composer" onsubmit="return false">
<div id="att" class="att" hidden></div>
<textarea id="msg" rows="3" maxlength="3000" placeholder="e.g. Here's our logo. Add these 3 job photos to a project gallery, and add metal roofing to our services."></textarea>
<div class="bar"><label class="clip" title="Attach photos"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.5l-8.6 8.6a5.5 5.5 0 01-7.8-7.8l9.2-9.2a3.7 3.7 0 015.2 5.2l-9.2 9.2a1.8 1.8 0 01-2.6-2.6l8.5-8.5"/></svg><span>Photos</span><input id="files" type="file" accept="image/png,image/jpeg,image/webp" multiple hidden></label>
<span class="muted hint">Logo, job photos, team photos. Up to 8.</span><button class="btn" id="send" type="button">Send</button></div>
<p class="muted" id="upmsg"></p></form>
<div class="ideas">${["Add a 10-year workmanship warranty", "Add metal roofing to services", "We're open Saturdays 9–1", "Add GAF Certified Contractor", "Change our phone number"].map((x) => `<button type="button" class="idea">${esc(x)}</button>`).join("")}</div>
${reqs.length ? `<div class="upd-line"><span>${busy ? "⏳ Working on your latest update" : `Latest: ${esc(String(reqs[0].body).slice(0, 70))}${String(reqs[0].body).length > 70 ? "…" : ""}`}</span><button type="button" class="linkbtn" data-dlg="dlg-updates">${reqs.length} update${reqs.length > 1 ? "s" : ""} · See all</button></div>
<dialog class="dlg" id="dlg-updates"><div class="dlg-h"><h3>Your updates</h3><button type="button" class="wz-x" data-close>×</button></div><div class="dlg-b"><ul class="reqs">${reqs.map((r: any) => `<li><div><span class="when">${d(r.created_at)}</span>${esc(r.body)}${r.note ? `<div class="reply">${esc(r.note)}</div>` : ""}</div><div class="st"><span class="pill ${r.status === "done" ? "done" : "open"}">${r.status === "done" ? "Done" : r.status === "open" ? "Working on it" : r.status === "undone" ? "Undone" : "In progress"}</span>${r.status === "done" && r.undoable && r.id === reqs.find((x) => x.status === "done" && x.undoable)?.id ? `<form method="post" action="/dashboard/request/undo" onsubmit="return confirm('Undo this change? Your site goes back to how it was before it.')"><input type="hidden" name="id" value="${r.id}"><button class="undo" type="submit">Undo</button></form>` : ""}</div></li>`).join("")}</ul></div></dialog>` : ""}
</div></div>
${onSite.length ? `<h3 class="h3">Your photos on the site</h3><div class="grid6">${onSite.map((a) => { const [n] = String(a.caption ?? "").split("|"); return `<div class="thumb${a.kind === "logo" ? " logo" : ""}"><img src="/a/${esc(a.key)}" alt="">${del(a.key)}<span class="cap">${esc(kindLabel[a.kind] ?? "")}${a.kind === "team" && n ? ` · ${esc(n)}` : a.kind === "gallery" && a.caption ? ` · ${esc(a.caption)}` : ""}</span></div>`; }).join("")}</div>` : ""}
</section>
<script>(function(){
var files=[],att=document.getElementById("att"),msg=document.getElementById("upmsg"),ta=document.getElementById("msg"),btn=document.getElementById("send");
function draw(){att.hidden=!files.length;att.innerHTML="";files.forEach(function(f,i){var d=document.createElement("div");d.className="chip";var im=document.createElement("img");im.src=f.url;var x=document.createElement("button");x.type="button";x.textContent="×";x.title="Remove";x.onclick=function(){files.splice(i,1);draw()};d.appendChild(im);d.appendChild(x);att.appendChild(d)})}
async function shrink(file){var bmp=await createImageBitmap(file);var s=Math.min(1,1800/Math.max(bmp.width,bmp.height));var c=document.createElement("canvas");c.width=Math.round(bmp.width*s);c.height=Math.round(bmp.height*s);c.getContext("2d").drawImage(bmp,0,0,c.width,c.height);
  var png=file.type==="image/png"&&Math.max(bmp.width,bmp.height)<=1200;return {data:png?c.toDataURL("image/png"):c.toDataURL("image/jpeg",0.84),w:c.width,h:c.height,url:URL.createObjectURL(file)}}
async function add(list){for(var i=0;i<list.length&&files.length<8;i++){if(String(list[i].type).indexOf("image/")!==0)continue;try{files.push(await shrink(list[i]))}catch(e){msg.textContent="That file couldn't be read. Try a JPEG or PNG."}}draw()}
document.getElementById("files").addEventListener("change",function(e){add(e.target.files);e.target.value=""});
ta.addEventListener("paste",function(e){var it=[].slice.call((e.clipboardData||{}).files||[]);if(it.length){e.preventDefault();add(it)}});
var cp=document.getElementById("composer");["dragover","drop"].forEach(function(t){cp.addEventListener(t,function(e){e.preventDefault();if(t==="drop")add(e.dataTransfer.files)})});
document.querySelectorAll(".idea").forEach(function(b){b.onclick=function(){ta.value=(ta.value?ta.value+" ":"")+b.textContent+".";ta.focus()}});
btn.onclick=async function(){var body=ta.value.trim();if(!body&&!files.length){msg.textContent="Type a message or attach a photo.";return}
  btn.disabled=true;btn.textContent="Sending…";msg.textContent="";
  try{var r=await fetch("/dashboard/request",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({body:body,images:files.map(function(f){return{data:f.data,w:f.w,h:f.h}})})}).then(function(x){return x.json()});
    if(!r.ok){msg.textContent=r.error||"Something went wrong.";btn.disabled=false;btn.textContent="Send";return}
    location.href="/dashboard?m="+encodeURIComponent(r.message)+"#update"}catch(e){msg.textContent="Couldn't send. Check your connection and try again.";btn.disabled=false;btn.textContent="Send"}};
})();</script>`;
  // Add-on: AI missed-call texting. Sales open only in test mode (or once SMS_SALES_OPEN=1 after carrier approval).
  const smsSub = (await pool.query(`SELECT status FROM subscriptions WHERE customer_id = $1 AND service = 'sms' ORDER BY updated_at DESC LIMIT 1`, [customerId])).rows[0]?.status;
  const hasSms = ["active", "trialing", "past_due"].includes(smsSub ?? "");
  const salesOpen = true;   // pre-orders open (owner decision 2026-12-03); billing starts when texting is on
  const smsLive = process.env.SMS_LIVE === "1";
  const wantsSms = ((await pool.query(`SELECT 1 FROM events WHERE track = 'addon_interest' AND subject_id = $1 AND detail->>'addon' = 'sms'`, [String(customerId)])).rowCount ?? 0) > 0;
  const pitch = `<h3>Never lose a job to voicemail, and turn finished jobs into 5-star reviews.</h3>
<p class="muted">You're on a roof and the phone rings. Most callers won't leave a message; they call the next roofer. This keeps that customer talking to you.</p>
<div class="amt">$100<small> / month</small></div>
<ul class="perks"><li><span><b>Instant text-back</b> to callers you miss, while you're on the job</span></li>
<li><span><b>Answers common questions</b> using your approved info</span></li>
<li><span><b>Collects the job details</b> (address, problem, timing) and sends them to you</span></li>
<li><span><b>Automatic Google review requests</b> to past and new customers, with one tap to your review page</span></li>
<li><span><b>See the value:</b> a clear report of callers reached, job details captured and review requests sent</span></li></ul>
<p class="payoff"><b>One saved job pays for it.</b> A single repair or replacement is usually worth far more than $100, so catching just one caller a month who would have called the next roofer covers the cost, and the rest is profit.</p>`;
  let addonCard: string;
  if (hasSms) {
    const { knowledgeFor } = await import("../sms/agent.js");
    const { getRegistration } = await import("../sms/registration.js");
    const { smsCard } = await import("./smscard.js");
    const k = await knowledgeFor(pool, customerId);
    addonCard = smsCard(k, await getRegistration(pool, customerId), { live: smsLive, setupDone: !!(k.profile as any).setupDone, email: c.email ?? c.lead_email ?? "" });
  } else if (salesOpen) {
    addonCard = `<section class="card wide addon" id="addon"><span class="ptag">Add-on</span>${pitch}
${smsLive ? "" : `<p class="soon"><b>Available starting January 2027.</b> Order now: you won't be charged until your texting is on, and review requests start working right away.</p>`}
<form method="post" action="/dashboard/addon/buy"><button class="btn" type="submit">${smsLive ? "Add to my plan · $100/month" : "Order now · $100/month when it's on"}</button></form>
<p class="muted" style="font-size:13px;margin-top:8px">Separate monthly subscription, cancel anytime.</p></section>`;
  } else {
    addonCard = `<section class="card wide addon" id="addon"><span class="ptag">Add-on · coming soon</span>${pitch}
${wantsSms ? `<p><b>✓ You're on the early-access list.</b> We'll email you before it turns on. You won't be charged until you confirm.</p>`
  : `<form method="post" action="/dashboard/addon"><input type="hidden" name="addon" value="sms"><button class="btn" type="submit">Get early access</button></form>
<p class="muted" style="font-size:13px;margin-top:8px">Texting is finishing carrier approval. Join the list and we'll email you before it turns on. Nothing is charged now.</p>`}</section>`;
  }
  // Results strip: only things we see ourselves (no reporting back by the business).
  const stat = c.pid ? (await pool.query(`SELECT
      COALESCE(SUM(visits) FILTER (WHERE day >= date_trunc('month', current_date)),0)::int AS v1, COALESCE(SUM(calls) FILTER (WHERE day >= date_trunc('month', current_date)),0)::int AS c1,
      COALESCE(SUM(visits) FILTER (WHERE day >= date_trunc('month', current_date) - interval '1 month' AND day < date_trunc('month', current_date)),0)::int AS v0,
      COALESCE(SUM(calls) FILTER (WHERE day >= date_trunc('month', current_date) - interval '1 month' AND day < date_trunc('month', current_date)),0)::int AS c0
    FROM site_stats WHERE prospect_id = $1`, [c.pid])).rows[0] : { v1: 0, c1: 0, v0: 0, c0: 0 };
  const lc = (await pool.query(`SELECT count(*) FILTER (WHERE created_at >= date_trunc('month', now()))::int AS l1,
      count(*) FILTER (WHERE created_at >= date_trunc('month', now()) - interval '1 month' AND created_at < date_trunc('month', now()))::int AS l0,
      count(*) FILTER (WHERE source = 'texting' AND created_at >= date_trunc('month', now()))::int AS t1,
      count(*) FILTER (WHERE source = 'texting' AND created_at >= date_trunc('month', now()) - interval '1 month' AND created_at < date_trunc('month', now()))::int AS t0
    FROM leads WHERE customer_id = $1`, [customerId])).rows[0];
  const month = new Date().toLocaleDateString("en-US", { month: "long" });
  const tile = (label: string, now: number, prev: number, tip: string) => `<div class="tile" title="${esc(tip)}"><b>${now.toLocaleString("en-US")}</b><span>${esc(label)}</span><small>${prev ? `${prev.toLocaleString("en-US")} last month` : "&nbsp;"}</small></div>`;
  const tiles = [tile("Website visitors", stat.v1, stat.v0, "People who opened your site"), tile("Taps to call you", stat.c1, stat.c0, "Taps on your phone number on your site"),
    tile("Estimate requests", lc.l1 - lc.t1, lc.l0 - lc.t0, "Requests sent from your website form"),
    ...(hasSms ? [tile("Missed callers texted", lc.t1, lc.t0, "Callers your texting assistant followed up with")] : [])];
  const srcLabel: Record<string, string> = { website: "Website form", texting: "Texting" };
  const leadRow = (l: any) => `<li class="lead"><div class="lh"><b>${esc(l.name)}</b><span class="src ${esc(l.source)}">${esc(srcLabel[l.source] ?? l.source)}</span><span class="when">${d(l.created_at)}</span></div>
<div class="lb">${l.service ? `<span>${esc(l.service)}</span>` : ""}${l.zip ? `<span>ZIP ${esc(l.zip)}</span>` : ""}</div>${l.message ? `<p>${esc(l.message)}</p>` : ""}
<a class="btn sm" href="tel:${esc(String(l.phone).replace(/[^\d+]/g, ""))}">Call ${esc(l.phone)}</a></li>`;
  const leadsCard = `<section class="card wide" id="leads"><h2>Results &amp; leads</h2><p class="muted">${esc(month)} so far</p>
<div class="tiles">${tiles.join("")}</div>
<h3 class="h3">Your leads</h3>${leads.length ? `<ul class="leads">${leads.slice(0, 5).map(leadRow).join("")}</ul>
${leads.length > 5 ? `<button type="button" class="linkbtn" data-dlg="dlg-leadsall">See all ${leads.length} leads</button>
<dialog class="dlg" id="dlg-leadsall"><div class="dlg-h"><h3>All leads</h3><button type="button" class="wz-x" data-close>×</button></div><div class="dlg-b"><ul class="leads">${leads.map(leadRow).join("")}</ul></div></dialog>` : ""}`
  : `<p class="muted">No leads yet. Every estimate request goes straight to your email and shows up here.</p>`}</section>`;
  let reviewsCard = "";
  if (hasSms) {
    const R = await import("../reviews/requests.js");
    const st = await R.reviewStats(pool, customerId);
    const pl = (await pool.query(`SELECT p.place_id, p.google_review_count, p.google_rating FROM prospects p WHERE p.id = $1`, [c.pid])).rows[0];
    reviewsCard = `<section class="card wide" id="reviews"><h2>Google reviews</h2>
<p class="muted">More 5-star reviews means more calls. We email your customers a friendly request with a one-tap link to your Google review page, plus one reminder a week later. Every customer is asked the same way; anyone can unsubscribe.</p>
${pl?.place_id ? "" : (await import("../reviews/gbp.js")).GBP_GUIDE}
<div class="tiles">${[["Requests sent", st.sent], ["Waiting to send", st.queued], ["Reminders sent", st.reminded], ["Unsubscribed", st.opted_out]].map(([l, n]) => `<div class="tile"><b>${Number(n).toLocaleString("en-US")}</b><span>${l}</span></div>`).join("")}
${pl?.google_review_count ? `<div class="tile"><b>${Number(pl.google_review_count).toLocaleString("en-US")}</b><span>Google reviews${pl.google_rating ? ` · ${Number(pl.google_rating).toFixed(1)}★` : ""}</span></div>` : ""}</div>
${st.test_skipped ? `<p class="muted small">Test account: ${st.test_skipped} request${st.test_skipped > 1 ? "s were" : " was"} not sent. Only your own email gets real requests in test mode.</p>` : ""}
<div class="rv-grid"><div><h3 class="h3">Finished a job? Ask for a review</h3>
<form method="post" action="/dashboard/reviews/ask" class="rv-ask"><input name="name" placeholder="Customer name" maxlength="80"><input name="email" type="email" placeholder="Customer email" required maxlength="160"><button class="btn" type="submit">Send request</button></form></div>
<div><h3 class="h3">Ask past customers (one time)</h3><p class="muted small">Upload a CSV from your invoicing app, or paste emails (one per line). Each person is asked once, ever.</p>
<label class="btn ghost up">Upload CSV<input type="file" id="rv-file" accept=".csv,text/csv,text/plain" hidden></label>
<textarea id="rv-paste" rows="3" placeholder="jane@example.com&#10;Tom Reyes, tom@example.com"></textarea><button class="btn ghost" type="button" id="rv-go">Add these customers</button><p class="muted" id="rv-msg"></p></div></div>
<script>(function(){var m=document.getElementById("rv-msg");function go(text){if(!text.trim()){m.textContent="Paste some emails or upload a file first.";return}m.textContent="Adding…";
fetch("/dashboard/reviews/import",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({text:text})}).then(function(r){return r.json()}).then(function(r){m.textContent=r.ok?r.message:r.error;if(r.ok)setTimeout(function(){location.href="/dashboard#reviews";location.reload()},2500)}).catch(function(){m.textContent="Couldn't upload. Try again."})}
document.getElementById("rv-go").onclick=function(){go(document.getElementById("rv-paste").value)};
document.getElementById("rv-file").addEventListener("change",function(e){var f=e.target.files[0];if(!f)return;if(f.size>3000000){m.textContent="That file is too big (max 3 MB).";return}f.text().then(go)})})();</script></section>`;
  }
  const wsub = (await pool.query(`SELECT cancel_at_period_end, current_period_end FROM subscriptions WHERE customer_id = $1 AND service = 'website' AND status IN ('active','trialing','past_due') ORDER BY updated_at DESC LIMIT 1`, [customerId])).rows[0];
  const endsAt = wsub?.cancel_at_period_end ? (wsub.current_period_end ? new Date(wsub.current_period_end).toLocaleDateString("en-US", { month: "long", day: "numeric" }) : "at the end of this month") : null;
  const code = await ensureReferralCode(pool, customerId);
  const refs = (await pool.query(`SELECT r.status, r.created_at, p.business_name FROM referrals r JOIN customers c2 ON c2.id = r.referred_customer_id
    LEFT JOIN prospects p ON p.id = c2.prospect_id WHERE r.referrer_customer_id = $1 ORDER BY r.created_at DESC`, [customerId])).rows;
  const { activeReferralCount } = await import("../billing/referrals.js");
  const activeRefs = await activeReferralCount(pool, customerId);
  const siteUrl = c.token ? `${baseUrl}/site/${c.token}` : null;
  const weeks = (await pool.query(`SELECT to_char(w, 'FMMM/FMDD') AS label, (SELECT count(*)::int FROM leads l WHERE l.customer_id = $1 AND l.created_at >= w AND l.created_at < w + interval '7 days') AS value
    FROM generate_series(date_trunc('week', now()) - interval '7 weeks', date_trunc('week', now()), interval '1 week') w ORDER BY w`, [customerId])).rows;
  const fresh = leads.filter((l: any) => Date.now() - new Date(l.created_at).getTime() < 3 * 86_400_000);
  const openReqs = reqs.filter((r: any) => r.status === "open" || r.status === "in_progress");
  const ago = (x: any) => { const ms = Date.now() - new Date(x).getTime(); return ms < 3_600_000 ? "Now" : ms < 86_400_000 ? "Today" : d(x); };
  const todo = [
    ...fresh.slice(0, 5).map((l: any) => ({ title: l.name, sub: `New lead${l.service ? `: ${l.service}` : ""}. Call ${l.phone}`, href: `tel:${String(l.phone).replace(/[^\d+]/g, "")}`, when: ago(l.created_at) })),
    ...(dom?.status === "live" ? [] : [{ title: "Put your site on your own domain", sub: dom ? `Connecting ${dom.domain}. Tap to see what's left.` : "Connect a domain you own, or pick a free .com (included).", href: "#settings" }]),
    ...(c.sub_status === "past_due" ? [{ title: "Update your card", sub: "Your last payment didn't go through.", href: "#settings" }] : []),
  ];
  const lchg = pct(lc.l1, lc.l0);
  const cards = `<div class="sh-cards">
<div class="sh-card"><h3>Leads this month</h3><div class="sh-big o">${lc.l1}<small>${lc.l1 === 1 ? "lead" : "leads"}</small></div>
<div class="sh-meta">${lchg !== null ? `<span class="sh-tag${lchg <= 0 ? " flat" : ""}">${lchg > 0 ? "↑" : lchg < 0 ? "↓" : ""} ${Math.abs(lchg)}% vs last month</span>` : ""}${lc.l0} last month</div>
${bars(weeks)}<div class="sh-legend"><span><i style="background:var(--navy)"></i>Leads per week</span><span><i style="background:var(--orange)"></i>This week</span></div></div>
${listCard("Waiting on you", todo.length, todo, "You're all set. New leads show up here.")}
<div class="sh-card"><h3>Your website</h3><div class="sh-big">${stat.v1}</div><p class="sh-note">visitors this month${stat.v0 ? ` · ${stat.v0} last month` : ""}</p>
<ul class="sh-list"><li><div><b>Taps to call you</b><span>This month</span></div><em>${stat.c1}</em></li>
<li><div><b>Status</b><span>${dom?.status === "live" ? esc(dom.domain) : "Live on our hosting"}</span></div><em>${siteUrl ? `<a href="${esc(siteUrl)}" target="_blank" rel="noopener">View ↗</a>` : ""}</em></li>
<li><div><b>Changes in progress</b><span>${openReqs.length ? "We're working on them" : "None right now"}</span></div><em>${openReqs.length}</em></li></ul></div></div>`;
  const side = sidebar({ brand: "Roofline", home: "/dashboard", who: c.business_name ?? "Your business", signOut: `<form method="post" action="/logout"><button>Sign out</button></form>`, groups: [
    { items: [{ id: "home", label: "Dashboard", icon: "home", badge: todo.length }, { id: "leads", label: "Leads", icon: "fire", badge: fresh.length }] },
    { title: "Your business", items: [{ id: "update", label: "Website", icon: "globe" }, ...(reviewsCard ? [{ id: "reviews", label: "Reviews", icon: "star" }] : []), ...(addonCard ? [{ id: "addon", label: "Add-ons", icon: "plus" }] : [])] },
    { title: "Account", items: [{ id: "settings", label: "Settings", icon: "gear" }] },
  ] });
  return LAYOUT("Dashboard", `${side}<div class="sh-main"><main><div class="w">${head(c.contact_first_name || null)}${cards}${flash ? `<p class="ok">${esc(flash)}</p>` : ""}
<div class="install" id="install" hidden><img src="/app/icon-192.png" alt=""><div><b>Get the Roofline app</b><span id="inst-txt">Put your dashboard on your home screen. New leads and updates, one tap away.</span></div>
<button class="btn" id="inst-btn" hidden>Install</button><button class="x2" id="inst-x" aria-label="Dismiss">×</button></div>
<script>(function(){var b=document.getElementById("install"),t=document.getElementById("inst-txt"),btn=document.getElementById("inst-btn"),ev=null;
var standalone=matchMedia("(display-mode: standalone)").matches||navigator.standalone;var off=false;try{off=localStorage.getItem("rl_inst_off")==="1"}catch(e){}
if(standalone||off)return;var ios=/iphone|ipad|ipod/i.test(navigator.userAgent);
if(ios){t.innerHTML="On iPhone: tap the <b>Share</b> button, then <b>Add to Home Screen</b>.";b.hidden=false}
addEventListener("beforeinstallprompt",function(e){e.preventDefault();ev=e;btn.hidden=false;b.hidden=false});
btn.onclick=function(){if(ev){ev.prompt();ev.userChoice.then(function(){b.hidden=true})}};
document.getElementById("inst-x").onclick=function(){b.hidden=true;try{localStorage.setItem("rl_inst_off","1")}catch(e){}};})();</script>
<div class="stack">
${updateCard}
${leadsCard}
${addonCard}
${reviewsCard}
<section class="card wide" id="settings"><h2>Settings</h2>
<div class="srow"><span class="sk">Domain</span><span class="sv">${dom ? (dom.status === "live" ? `${esc(dom.domain)} <b class="okb">✓ Live</b>` : `${esc(dom.domain)} · connecting`) : "Not set up"}</span><button type="button" class="btn ghost sm" data-dlg="dlg-domain">${dom ? "Manage" : "Set up"}</button></div>
<div class="srow"><span class="sk">Leads go to</span><span class="sv">${esc(c.lead_email ?? c.email ?? "")}${c.lead_phone ? ` · ${esc(c.lead_phone)}` : ""}</span><button type="button" class="btn ghost sm" data-dlg="dlg-leads">Edit</button></div>
<div class="srow"><span class="sk">Referrals</span><span class="sv">${Math.min(activeRefs, 6)} of 6 · bill $${120 - Math.min(activeRefs, 6) * 20}/month</span><button type="button" class="btn ghost sm" data-dlg="dlg-refer">Open</button></div>
<div class="srow"><span class="sk">Billing</span><span class="sv">Card and invoices</span><form method="post" action="/dashboard/billing"><button class="btn ghost sm" type="submit">Manage</button></form></div>
<div class="srow"><span class="sk">Your website files</span><span class="sv">Yours to keep: one file that works on any web host</span><a class="btn ghost sm" href="/dashboard/export">Download</a></div>
<div class="srow"><span class="sk">Plan</span><span class="sv">${endsAt ? `Ends ${esc(endsAt)}` : "Active · cancel anytime"}</span>${endsAt ? `<form method="post" action="/dashboard/cancel/undo"><button class="btn sm" type="submit">Keep my plan</button></form>` : `<button type="button" class="btn ghost sm" data-dlg="dlg-cancel">Cancel plan</button>`}</div>
</section>
</div>
<dialog class="dlg" id="dlg-cancel"><div class="dlg-h"><h3 id="cx-title">Sorry to see you go</h3><button type="button" class="wz-x" data-close>×</button></div><div class="dlg-b">
<div id="cx-1"><p>Mind telling us why? It helps us get better.</p><div class="choices" id="cx-reasons">${Object.entries((await import("../billing/retention.js")).REASONS).map(([k, v]) => `<button type="button" data-r="${k}">${esc(v)}</button>`).join("")}</div>
<textarea id="cx-note" rows="2" maxlength="500" placeholder="Anything you'd like to add? (optional)"></textarea></div>
<div id="cx-2" hidden><div class="cx-offer" id="cx-offer"></div><div class="cx-btns"><button class="btn" type="button" id="cx-stay">Yes, keep my plan</button><button class="linkbtn" type="button" id="cx-go">No thanks, cancel</button></div></div>
<div id="cx-3" hidden><p id="cx-done"></p><p class="muted small">Want your website files? <a href="/dashboard/export">Download them anytime</a>. Your domain stays yours, and we'll transfer it on request.</p></div>
<p class="err" id="cx-err" hidden></p></div></dialog>
<script>(function(){var reason=null,err=document.getElementById("cx-err");
function post(u,b){return fetch(u,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(b)}).then(function(r){return r.json()})}
function show(n){[1,2,3].forEach(function(i){document.getElementById("cx-"+i).hidden=i!==n})}
function fail(m){err.textContent=m||"Something went wrong. Try again.";err.hidden=false}
function cancel(){post("/dashboard/cancel/confirm",{reason:reason,note:document.getElementById("cx-note").value}).then(function(r){if(!r.ok)return fail(r.error);document.getElementById("cx-title").textContent="Your plan is canceled";document.getElementById("cx-done").textContent="Your site stays live until "+r.endsAt+". Changed your mind? Tap Keep my plan in Settings before then.";show(3)}).catch(function(){fail()})}
document.querySelectorAll("#cx-reasons [data-r]").forEach(function(b){b.onclick=function(){reason=b.dataset.r;err.hidden=true;post("/dashboard/cancel/offer",{reason:reason}).then(function(r){
  if(!r.ok)return fail(r.error);if(r.offer==="none"){document.getElementById("cx-title").textContent="Thanks for trusting us";cancel();return}
  document.getElementById("cx-offer").innerHTML=r.html;show(2)}).catch(function(){fail()})}});
document.getElementById("cx-stay").onclick=function(){post("/dashboard/cancel/accept",{reason:reason}).then(function(r){if(!r.ok)return fail(r.error);location.href="/dashboard?m="+encodeURIComponent(r.message)}).catch(function(){fail()})};
document.getElementById("cx-go").onclick=cancel;})();</script>
<dialog class="dlg" id="dlg-domain"><div class="dlg-h"><h3>Your domain</h3><button type="button" class="wz-x" data-close>×</button></div><div class="dlg-b dom">${dom ? (dom.status === "live"
  ? `<p>✅ Live at <a href="https://${esc(dom.domain)}" target="_blank" rel="noopener">${esc(dom.domain)}</a></p>`
  : `${det.connectUrl ? `<p><b>One click:</b> log in to ${esc(det.provider?.name ?? "your domain provider")} and approve. We never see your password.</p><a class="btn" href="${esc(det.connectUrl)}">Connect automatically</a><p class="muted">Or add the records yourself:</p>` : ""}<p class="muted">Connecting <b>${esc(dom.domain)}</b>. ${det.provider ? `Your domain is managed at <b>${esc(det.provider.name)}</b>${det.provider.url ? ` (<a href="${esc(det.provider.url)}" target="_blank" rel="noopener">open ${esc(det.provider.name)}</a>)` : ""}. Find its DNS settings and add` : "Add"} these 2 records${det.provider ? "" : " where you bought your domain (GoDaddy, Namecheap, etc.)"}. If a record with the same Type and Host already exists, edit it instead:</p>
<table class="dns"><tr><th>Type</th><th>Host / Name</th><th>Value / Points to</th></tr>${dnsInstructions(dom.domain).map((r) => `<tr><td>${r.type}</td><td>${r.host}</td><td><code>${r.value}</code></td></tr>`).join("")}</table>
<p class="muted">Delete any other A or CNAME records for @ and www first. Changes can take from a few minutes to a few hours. We check automatically and email you when it's live.</p>
<form method="post" action="/dashboard/domain/check"><button class="btn ghost" type="submit">Check now</button></form>${dom.last_error && dom.last_error !== "waiting for DNS" ? `<p class="muted">Note: ${esc(dom.last_error)}</p>` : ""}`)
  : `<p class="muted">Already own a domain? Connect it and your new site goes live there.</p>
<form method="post" action="/dashboard/domain"><input name="domain" placeholder="yourcompany.com" required autocapitalize="none" autocomplete="off"><button class="btn" type="submit">Connect domain</button></form>
<p class="muted">Don't have one? <b>A .com is included free.</b> <a class="btn ghost" href="/dashboard/domain/free">Pick your free domain</a></p>`}</div></dialog>
<dialog class="dlg" id="dlg-leads"><div class="dlg-h"><h3>Where leads go</h3><button type="button" class="wz-x" data-close>×</button></div><div class="dlg-b"><form method="post" action="/dashboard/settings">
<label class="muted">Email for new leads</label><input name="lead_email" type="email" value="${esc(c.lead_email ?? c.email ?? "")}" required>
<label class="muted">Cell for text alerts (coming soon)</label><input name="lead_phone" type="tel" value="${esc(c.lead_phone ?? "")}" placeholder="(555) 555-0123">
<button class="btn" type="submit">Save</button></form></div></dialog>
<dialog class="dlg" id="dlg-refer"><div class="dlg-h"><h3>Refer a business, save $20/month</h3><button type="button" class="wz-x" data-close>×</button></div><div class="dlg-b"><p class="muted">Know someone who needs a website? Send them your link. For every referral who signs up and stays, you get <b>$20 off your monthly bill</b>. Reach 6 active referrals and your site is <b>$0/month</b>. <a href="/terms#referrals">Terms and conditions apply.</a></p>
<div class="slots">${[1, 2, 3, 4, 5, 6].map((n) => `<div class="slot${n <= activeRefs ? " on" : ""}"><i>${n <= activeRefs ? "✓" : n}</i><span>${n <= activeRefs ? "Active" : "Open"}</span></div>`).join("")}</div>
<p class="bill">Your bill: <b>$${120 - Math.min(activeRefs, 6) * 20}/month</b>${activeRefs >= 6 ? " · Your website is free." : ` · ${6 - Math.min(activeRefs, 6)} more to $0`}</p>
<input readonly value="${esc(`${baseUrl}/r/${code}`)}" onclick="this.select()">
${refs.length ? `<table>${refs.map((r) => `<tr><td>${d(r.created_at)}</td><td>${esc(r.business_name ?? "A roofer")}</td><td><span class="pill ${r.status === "credited" ? "done" : "open"}">${r.status === "credited" ? "$20/mo off" : r.status === "canceled" ? "canceled" : "signed up · credit starts after their first payment"}</span></td></tr>`).join("")}</table>` : `<p class="muted">No referrals yet.</p>`}</div></dialog>
<script>(function(){document.querySelectorAll("[data-dlg]").forEach(function(b){b.addEventListener("click",function(){var d=document.getElementById(b.dataset.dlg);if(d.showModal)d.showModal();else d.setAttribute("open","")})});
document.querySelectorAll("dialog.dlg").forEach(function(d){d.addEventListener("click",function(e){if(e.target===d||e.target.hasAttribute("data-close"))d.close()})});
if(location.hash==="#domain"){var x=document.getElementById("dlg-domain");if(x&&x.showModal)x.showModal()}})();</script>
</div></div></main></div>`);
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
