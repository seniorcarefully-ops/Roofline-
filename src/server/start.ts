/** Readypin start flow pages: mobile-first, one decision per screen, no JavaScript required. */
import { accessSteps } from "../readypin/segments.js";
import type { Flow, Field } from "../readypin/start.js";
import { CARD_TERMS, CONSENT_TEXT, DAYS, ROUNDS_PER_DAY, serviceChips, surveyScreens, valueOf, missingRequired } from "../readypin/start.js";
import { verificationSteps } from "../readypin/gbp.js";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

const CSS = `*{box-sizing:border-box;margin:0;padding:0}
:root{--ink:#1d1d1f;--mute:#6e6e73;--soft:#f5f5f7;--line:#e5e5ea;--green:#1d8a3a;--red:#d70015;--blue:#0b57d0}
body{font:17px/1.47 -apple-system,BlinkMacSystemFont,"SF Pro Text","Inter",system-ui,sans-serif;color:var(--ink);background:#fff;-webkit-font-smoothing:antialiased}
.top{display:flex;align-items:center;justify-content:space-between;padding:14px 18px;border-bottom:1px solid var(--line);position:sticky;top:0;background:rgba(255,255,255,.92);backdrop-filter:blur(12px);z-index:5}
.logo{display:flex;align-items:center;gap:8px;font-weight:700;font-size:18px;letter-spacing:-.01em;color:var(--ink);text-decoration:none}
.steps{display:flex;gap:6px;font-size:12px;color:var(--mute)}.steps i{font-style:normal;width:24px;height:24px;border-radius:50%;display:grid;place-items:center;background:var(--soft);font-weight:600}
.steps i.on{background:var(--ink);color:#fff}.steps i.ok{background:#e7f6ec;color:var(--green)}
main{max-width:640px;margin:0 auto;padding:28px 18px 120px}
main.wide{max-width:1100px}
h1{font-size:clamp(30px,6vw,44px);line-height:1.08;letter-spacing:-.025em;font-weight:700}
.sub{color:var(--mute);margin-top:10px;font-size:18px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;background:var(--ink);color:#fff;border:0;border-radius:980px;padding:15px 26px;font:inherit;font-weight:600;cursor:pointer;text-decoration:none;min-height:52px}
.btn.full{width:100%}.btn.ghost{background:var(--soft);color:var(--ink)}.btn.link{background:none;color:var(--blue);padding:10px}
.bar{position:fixed;left:0;right:0;bottom:0;padding:12px 18px calc(12px + env(safe-area-inset-bottom));background:rgba(255,255,255,.95);backdrop-filter:blur(12px);border-top:1px solid var(--line);display:flex;gap:10px;justify-content:center;z-index:5}
.bar>*{flex:1;max-width:320px}
.designs{display:flex;gap:16px;overflow-x:auto;scroll-snap-type:x mandatory;padding:24px 18px 8px;margin:0 -18px}
.design{flex:0 0 min(86vw,340px);scroll-snap-align:center;border:1px solid var(--line);border-radius:22px;overflow:hidden;background:#fff;box-shadow:0 20px 40px -28px rgba(0,0,0,.35)}
.frame{position:relative;height:520px;overflow:hidden;background:var(--soft)}
.frame iframe{position:absolute;top:0;left:0;width:390px;height:860px;border:0;transform-origin:0 0;pointer-events:none}
.design .meta{padding:14px;display:flex;flex-direction:column;gap:8px}
.design .meta b{font-size:15px}.design .meta a{font-size:14px;color:var(--blue);text-decoration:none}
.design form .btn{width:100%}
.dots{text-align:center;color:var(--mute);font-size:14px;margin-top:6px}
.again{margin-top:26px;text-align:center}
.note{font-size:14px;color:var(--mute);margin-top:12px}
.err{background:#fff0f1;color:var(--red);border-radius:12px;padding:12px 14px;margin-top:16px;font-size:15px}
.prog{height:4px;background:var(--soft);border-radius:4px;margin-bottom:26px;overflow:hidden}.prog i{display:block;height:100%;background:var(--ink);border-radius:4px}
.q{font-size:clamp(26px,5.5vw,34px);line-height:1.15;letter-spacing:-.02em;font-weight:700}
.found{margin-top:22px;border:1px solid var(--line);border-radius:18px;padding:18px}
.found small{display:block;color:var(--mute);font-size:13px;text-transform:uppercase;letter-spacing:.04em}
.found div{font-size:20px;font-weight:600;margin-top:4px;overflow-wrap:anywhere}
.src{font-size:13px;color:var(--mute);margin-top:6px}
input[type=text],input[type=email],input[type=tel],input[type=time]{width:100%;font:inherit;font-size:19px;padding:16px;border:1px solid #d2d2d7;border-radius:14px;margin-top:20px;background:#fff;color:var(--ink)}
input:focus{outline:2px solid var(--blue);outline-offset:1px}
.choices{display:flex;flex-direction:column;gap:10px;margin-top:20px}
.choice{display:flex;align-items:center;gap:12px;border:1px solid #d2d2d7;border-radius:14px;padding:16px;font-size:18px;cursor:pointer}
.choice input{width:22px;height:22px;accent-color:var(--ink)}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:20px}
.chip input{position:absolute;opacity:0}.chip span{display:inline-block;border:1px solid #d2d2d7;border-radius:980px;padding:10px 16px;font-size:16px;cursor:pointer}
.chip input:checked+span{background:var(--ink);color:#fff;border-color:var(--ink)}
.chip input:focus-visible+span{outline:2px solid var(--blue)}
.hours{margin-top:18px;display:flex;flex-direction:column;gap:8px}
.hrow{display:grid;grid-template-columns:48px 1fr 1fr auto;gap:8px;align-items:center}
.hrow input[type=time]{margin:0;padding:10px;font-size:16px}
.hrow label{font-size:14px;color:var(--mute);display:flex;gap:4px;align-items:center}
.help{color:var(--mute);margin-top:10px;font-size:15px}
.review{margin-top:22px;border:1px solid var(--line);border-radius:18px;overflow:hidden}
.review a{display:flex;justify-content:space-between;gap:12px;padding:14px 16px;border-top:1px solid var(--line);color:var(--ink);text-decoration:none}
.review a:first-child{border-top:0}.review small{color:var(--mute);font-size:13px;display:block}.review em{font-style:normal;color:var(--blue);font-size:14px;flex:none}
.consent{display:flex;gap:12px;align-items:flex-start;margin-top:22px;font-size:15px;color:var(--ink);background:var(--soft);border-radius:14px;padding:16px}
.consent input{width:22px;height:22px;flex:none;margin-top:2px;accent-color:var(--ink)}
.card{margin-top:24px;border:1px solid var(--line);border-radius:22px;padding:22px}
.price{font-size:44px;font-weight:700;letter-spacing:-.03em}.price small{font-size:17px;color:var(--mute);font-weight:500}
ul.ticks{list-style:none;margin-top:14px;display:flex;flex-direction:column;gap:8px}ul.ticks li:before{content:"✓";color:var(--green);font-weight:700;margin-right:10px}
ol.how{margin:18px 0 0 22px;display:flex;flex-direction:column;gap:8px}
.status{display:flex;gap:12px;align-items:center;margin-top:22px;background:var(--soft);border-radius:16px;padding:16px}
.status i{width:12px;height:12px;border-radius:50%;background:#f5a524;flex:none}.status i.ok{background:var(--green)}
.big{font-size:64px;text-align:center;margin-top:20px}
@media(min-width:900px){.designs{overflow:visible;justify-content:center;margin:0}.design{flex:0 0 330px}}`;

const PIN = `<svg width="22" height="28" viewBox="0 0 28 36" aria-hidden="true"><path d="M14 35C14 35 27 21 27 13A13 13 0 0 0 1 13C1 21 14 35 14 35Z" fill="#1d1d1f"/><path d="M8 13l4 4 8-8" stroke="#34a853" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ORDER = ["site", "details", "card", "verify"] as const;

function shell(f: Flow, title: string, body: string, o: { wide?: boolean } = {}) {
  const at = ORDER.indexOf(f.step as any);
  const steps = ORDER.map((s, i) => `<i class="${f.step === "live" || i < at ? "ok" : i === at ? "on" : ""}" aria-label="Step ${i + 1}${i < at ? " done" : ""}">${f.step === "live" || i < at ? "✓" : i + 1}</i>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)} · Readypin</title><meta name="robots" content="noindex,nofollow"><style>${CSS}</style></head><body>
<header class="top"><a class="logo" href="/start/${esc(f.token)}">${PIN}Readypin</a><div class="steps">${steps}</div></header>
<main${o.wide ? ' class="wide"' : ""}>${body}<p style="margin:32px 0 8px;text-align:center;color:#6e6e73;font-size:13px">Readypin is not affiliated with Google. <a href="/readypin/privacy" style="color:inherit">Privacy</a> · <a href="/readypin/terms" style="color:inherit">Terms</a></p></main></body></html>`;
}

// ---------- step 1 ----------
export function sitePage(f: Flow, o: { round?: number; error?: string | null }) {
  const name = valueOf(f.prefill, f.answers, "business_name");
  const r = Math.min(Math.max(o.round ?? f.rounds.length - 1, 0), f.rounds.length - 1);
  const looks = f.rounds[r] ?? [];
  const cards = looks.map((_, s) => `<div class="design">
    <div class="frame"><iframe src="/start/${esc(f.token)}/site/${r}/${s}" title="Design ${s + 1}" loading="${s ? "lazy" : "eager"}" tabindex="-1" style="transform:scale(${(340 / 390).toFixed(4)})"></iframe></div>
    <div class="meta"><b>Design ${s + 1} of ${looks.length}</b><a href="/start/${esc(f.token)}/site/${r}/${s}" target="_blank" rel="noopener">Open full size ↗</a>
    <form method="post"><input type="hidden" name="action" value="approve"><input type="hidden" name="round" value="${r}"><input type="hidden" name="style" value="${s}">
    <button class="btn">Choose this one</button></form></div></div>`).join("");
  const prev = r > 0 ? `<a class="btn link" href="/start/${esc(f.token)}?round=${r - 1}">← Earlier designs</a>` : "";
  const err = o.error === "limit" ? `You've tried ${ROUNDS_PER_DAY} new sets today. Want help? Reply to our email and we'll adjust it for you.`
    : o.error === "exhausted" ? "That's every design we have for now. Reply to our email and we'll tailor one for you." : o.error ? "Something went wrong building new designs. Please try again." : "";
  return shell(f, "Approve your website", `
    <h1>Pick your new website.</h1>
    <p class="sub">We built ${esc(name || "your business")} ${looks.length} designs. Swipe to compare, then choose one.</p>
    ${err ? `<div class="err">${esc(err)}</div>` : ""}
    <div class="designs">${cards}</div>
    <p class="dots">Set ${r + 1}${f.rounds.length > 1 ? ` of ${f.rounds.length}` : ""}</p>
    <div class="again"><form method="post"><input type="hidden" name="action" value="round"><button class="btn ghost">Try again: 3 new designs</button></form>
    <p class="note">Brand new layouts, fonts, colors and photos. Takes a few seconds.</p>${prev}</div>
    <details class="again"><summary>Already have a website you like? Keep it.</summary>
    <form method="post"><input type="hidden" name="action" value="keep"><input type="url" name="url" placeholder="https://yourbusiness.com" value="${esc(f.prefill.website ?? "")}" required>
    <div class="bar"><button class="btn ghost">Keep my website</button></div></form><p class="note">We'll link it on your Google profile. Same $99/month.</p></details>`, { wide: true });
}

// ---------- step 2 ----------
function fieldInput(f: Field, value: string, category: string) {
  const v = esc(value);
  switch (f.kind) {
    case "choice": return `<div class="choices">${f.choices!.map((c) => `<label class="choice"><input type="radio" name="value" value="${esc(c)}"${c === value ? " checked" : ""} required> ${esc(c)}</label>`).join("")}</div>`;
    case "yesno": return `<div class="choices">${[["yes", "Yes, text me"], ["no", "No, email only"]].map(([k, l]) => `<label class="choice"><input type="radio" name="value" value="${k}"${k === value ? " checked" : ""} required> ${l}</label>`).join("")}</div>`;
    case "chips": {
      const have = value ? value.split(/\s*,\s*/).filter(Boolean) : [];
      const opts = [...new Set([...serviceChips(category), ...have])];
      return `<div class="chips">${opts.map((c) => `<label class="chip"><input type="checkbox" name="pick" value="${esc(c)}"${have.includes(c) ? " checked" : ""}><span>${esc(c)}</span></label>`).join("")}</div>
        <input type="text" name="other" placeholder="Add others, separated by commas" autocomplete="off">`;
    }
    case "hours": {
      const parsed: Record<string, [string, string] | null> = {};
      for (const part of value.split(";")) { const m = part.trim().match(/^(\w{3}) (\d{1,2}:\d{2})-(\d{1,2}:\d{2})$/); if (m) parsed[m[1]!] = [m[2]!, m[3]!]; else if (/closed/.test(part)) parsed[part.trim().slice(0, 3)] = null; }
      return `<div class="hours">${DAYS.map((d) => { const h = parsed[d]; const closed = value ? h === null || h === undefined : d === "Sun";
        return `<div class="hrow"><b>${d}</b><input type="time" name="${d}_open" value="${h?.[0] ?? "09:00"}" aria-label="${d} open"><input type="time" name="${d}_close" value="${h?.[1] ?? "17:00"}" aria-label="${d} close"><label><input type="checkbox" name="${d}_closed"${closed ? " checked" : ""}> Closed</label></div>`; }).join("")}</div>`;
    }
    default: return `<input type="${f.kind}" name="value" value="${v}" required autocomplete="${f.kind === "email" ? "email" : f.kind === "tel" ? "tel" : f.key === "address" ? "street-address" : f.key === "business_name" ? "organization" : "off"}" ${f.kind === "tel" ? 'inputmode="tel"' : ""}>`;
  }
}

export function detailsPage(f: Flow, o: { q?: number | null; fix?: boolean; error?: string | null; review?: boolean }) {
  const screens = surveyScreens(f.prefill, f.answers);
  const firstOpen = screens.findIndex((s) => !s.done);
  const showReview = o.review || (o.q == null && firstOpen === -1);
  const pct = Math.round((screens.filter((s) => s.done).length / Math.max(screens.length, 1)) * 100);
  const back = `<a class="btn link" href="/start/${esc(f.token)}?back=designs">← Change my design</a>`;
  if (showReview) {
    const missing = missingRequired(f.prefill, f.answers);
    const rows = screens.map((s, i) => `<a href="/start/${esc(f.token)}?q=${i}&fix=1"><span><small>${esc(s.field.label)}</small>${esc(s.field.kind === "yesno" ? (s.value === "yes" ? "Yes" : s.value === "no" ? "No" : "Not set") : s.value || "Not set")}</span><em>Edit</em></a>`).join("");
    return shell(f, "Check your details", `<div class="prog"><i style="width:100%"></i></div>
      <h1>Does this look right?</h1><p class="sub">This is what goes on your Google profile. Tap anything to change it.</p>
      ${o.error ? `<div class="err">${esc(o.error)}</div>` : ""}
      <div class="review">${rows}</div>
      <form method="post"><input type="hidden" name="action" value="confirm">
      <label class="consent"><input type="checkbox" name="consent" value="1" required> <span>${esc(CONSENT_TEXT)}</span></label>
      <div class="bar"><button class="btn"${missing.length ? " disabled" : ""}>Looks good, continue</button></div></form>${back}`);
  }
  const i = Math.min(Math.max(o.q ?? firstOpen, 0), screens.length - 1);
  const s = screens[i]!;
  const category = valueOf(f.prefill, f.answers, "category");
  const confirm = s.mode === "confirm" && !o.fix;
  const body = confirm
    ? `<p class="q">Is this right?</p><div class="found"><small>${esc(s.field.label)}</small><div>${esc(s.value)}</div></div>
       <p class="src">We found this when we built your site. Fix it if anything is wrong or has changed.</p>
       <form method="post"><input type="hidden" name="action" value="answer"><input type="hidden" name="key" value="${s.field.key}"><input type="hidden" name="q" value="${i}"><input type="hidden" name="value" value="${esc(s.value)}">
       <div class="bar"><a class="btn ghost" href="/start/${esc(f.token)}?q=${i}&fix=1">Fix it</a><button class="btn">Looks right ✓</button></div></form>`
    : `<p class="q">${esc(s.field.ask)}</p>${s.field.help ? `<p class="help">${esc(s.field.help)}</p>` : ""}
       ${o.error ? `<div class="err">${esc(o.error)}</div>` : ""}
       <form method="post"><input type="hidden" name="action" value="answer"><input type="hidden" name="key" value="${s.field.key}"><input type="hidden" name="q" value="${i}">
       ${fieldInput(s.field, s.value, category)}
       <div class="bar">${i > 0 ? `<a class="btn ghost" href="/start/${esc(f.token)}?q=${i - 1}&fix=1">Back</a>` : ""}<button class="btn">Next</button></div></form>`;
  return shell(f, "Your details", `<div class="prog"><i style="width:${pct}%"></i></div>
    <p class="note" style="margin:0 0 10px">Question ${i + 1} of ${screens.length} · about a minute</p>${body}`);
}

// ---------- step 3 ----------
export function cardPage(f: Flow, o: { returning?: boolean; error?: string | null }) {
  if (o.returning) return shell(f, "Saving your card", `<meta http-equiv="refresh" content="3"><h1>Saving your card…</h1><p class="sub">One moment. This page updates by itself.</p>`);
  return shell(f, "Start free", `<h1>Free until you're live.</h1>
    <p class="sub">Add a card to start. You pay nothing until Google verifies your profile.</p>
    ${o.error ? `<div class="err">${esc(o.error)}</div>` : ""}
    <div class="card"><div class="price">$0 <small>today</small></div>
    <p class="note" style="margin-top:4px">Then $99/month from the day you're live on Google Maps.</p>
    <ul class="ticks"><li>Google Business Profile set up for you</li><li>Your new website, hosted and updated</li><li>Monthly profile updates and posts</li><li>You own your profile</li><li>Cancel anytime</li></ul></div>
    <form method="post"><input type="hidden" name="action" value="card"><div class="bar"><button class="btn">Add card, $0 today</button></div></form>
    <p class="note">${esc(CARD_TERMS)} Card details are handled by Stripe; Readypin never sees your full card number.</p>`);
}

// ---------- step 4 ----------
export function verifyPage(f: Flow, o: { error?: string | null; resent?: boolean } = {}) {
  const steps = verificationSteps(f.verification_method);
  const waiting = f.gbp_status !== "verification_pending";
  const code = !waiting && !!f.verification_name && ["SMS", "PHONE_CALL", "EMAIL", "ADDRESS"].includes(String(f.verification_method));
  if (f.gbp_status === "existing_needs_access") {
    const mgr = process.env.READYPIN_GOOGLE_MANAGER_EMAIL || null;
    return shell(f, "Give us access", `<h1>You're already on Google.</h1>
    <p class="sub">Your business already has a Google listing, so we won't make a second one. Add us as a manager instead. It takes two minutes.</p>
    <ol class="how">${accessSteps(mgr).map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
    ${f.owner_says_done_at ? `<p class="note">Thanks. We'll confirm by email once we're in.</p>` : `<form method="post"><input type="hidden" name="action" value="done"><div class="bar"><button class="btn">I've sent the invite</button></div></form>`}
    <p class="note">Nothing is charged until we're managing your verified profile.</p>`);
  }
  return shell(f, "Verify with Google", `<h1>Last step: confirm with Google.</h1>
    <p class="sub">Google checks every new business before it shows on Maps. Only you can do this part.</p>
    <div class="status"><i></i><span>${waiting ? "We're creating your Google profile now. We'll email you the moment Google is ready for you." : code ? "Google sent you a code." : "Google is checking your business."}</span></div>
    ${waiting ? "" : `<ol class="how">${steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>`}
    ${o.resent ? `<p class="note">New code sent.</p>` : ""}${o.error ? `<div class="err">${esc(o.error)}</div>` : ""}
    ${code ? `<form method="post"><input type="hidden" name="action" value="code">
      <input type="text" name="pin" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="Code from Google" required style="font-size:26px;letter-spacing:6px;text-align:center">
      <div class="bar"><button class="btn">Confirm code</button></div></form>
      <form method="post"><input type="hidden" name="action" value="resend"><button class="btn link">Send a new code</button></form>`
      : waiting || f.owner_says_done_at ? "" : `<form method="post"><input type="hidden" name="action" value="done"><div class="bar"><button class="btn">I've done it</button></div></form>`}
    <p class="note">Nothing is charged until Google verifies your profile.</p>`);
}

export function livePage(f: Flow) {
  return shell(f, "You're live", `<div class="big">${PIN.replace('width="22" height="28"', 'width="64" height="82"')}</div>
    <h1 style="text-align:center">You're live on Google Maps.</h1>
    <p class="sub" style="text-align:center">Customers can now find ${esc(valueOf(f.prefill, f.answers, "business_name") || "you")}. We'll keep your profile and website up to date.</p>`);
}
