/**
 * Readypin Google score pages.
 *   /score               free check: business name + town -> pick your listing -> report
 *   /score/<token>       report. Same page is the "existing business" audit we link in outreach,
 *                        with a personal greeting when it belongs to a prospect.
 * Plus scoreSection() for the Roofline website audit.
 * Every number comes from the stored report (public Google data); unknowns are labeled unknown.
 */
import type { ScoreReport, Check } from "../research/gscore.js";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
export const CLAIM_CONSENT = "I agree that Readypin may email or text me about optimizing my Google profile. Reply STOP to opt out. Not affiliated with Google.";
const PIN = `<svg width="22" height="28" viewBox="0 0 28 36" aria-hidden="true"><path d="M14 35C14 35 27 21 27 13A13 13 0 0 0 1 13C1 21 14 35 14 35Z" fill="#1d1d1f"/><path d="M8 13l4 4 8-8" stroke="#34a853" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const CSS = `*{box-sizing:border-box;margin:0;padding:0}
:root{--ink:#1d1d1f;--mute:#6e6e73;--line:#e5e5ea;--soft:#f5f5f7;--green:#1e8e3e;--amber:#b06000;--red:#c5221f;--blue:#1a73e8}
body{font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:var(--ink);background:#fff}
.top{display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid var(--line)}
.logo{display:flex;gap:8px;align-items:center;font-weight:700;font-size:19px;color:var(--ink);text-decoration:none}
main{max-width:760px;margin:0 auto;padding:28px 16px 64px}
h1{font-size:clamp(28px,6vw,40px);line-height:1.12;letter-spacing:-.02em}h2{font-size:22px;margin:36px 0 12px;letter-spacing:-.01em}
.sub{color:var(--mute);margin-top:10px;font-size:17px}
form.find{display:grid;gap:10px;margin-top:22px}label{font-weight:600;font-size:14px}
input[type=text],input[type=email],input[type=tel]{width:100%;font:inherit;padding:14px;border:1px solid #c7c7cc;border-radius:12px}
.btn{display:inline-block;background:var(--ink);color:#fff;border:0;border-radius:999px;padding:14px 22px;font:600 16px/1 inherit;cursor:pointer;text-decoration:none;text-align:center}
.err{background:#fde8e7;color:var(--red);padding:12px 14px;border-radius:12px;margin-top:16px}
.pick{display:grid;gap:10px;margin-top:20px}.pick button{all:unset;cursor:pointer;display:block;border:1px solid var(--line);border-radius:14px;padding:14px 16px}.pick button:hover{border-color:var(--ink)}
.pick small{display:block;color:var(--mute)}
.hero{display:flex;gap:22px;align-items:center;flex-wrap:wrap;margin-top:8px}
.gauge{width:132px;height:132px;flex:none}.gauge text{font-weight:700}
.checks{border:1px solid var(--line);border-radius:16px;overflow:hidden}
.ck{display:grid;grid-template-columns:22px 1fr auto;gap:12px;padding:14px 16px;border-top:1px solid var(--line);align-items:start}.ck:first-child{border-top:0}
.ck i{width:22px;height:22px;border-radius:50%;display:grid;place-items:center;font-style:normal;font-size:13px;color:#fff;margin-top:2px}
.ck i.good{background:var(--green)}.ck i.fix{background:var(--amber)}.ck i.unknown{background:#aeaeb2}
.ck b{display:block}.ck small{color:var(--mute);display:block}.ck .fx{font-size:14px;margin-top:4px}.ck .pts{font-size:13px;color:var(--mute);white-space:nowrap}
table{width:100%;border-collapse:collapse;font-size:15px}td,th{text-align:left;padding:10px 8px;border-bottom:1px solid var(--line)}tr.you td{font-weight:700;background:#e6f4ea}
.chips{display:flex;flex-wrap:wrap;gap:8px}.chips span{background:var(--soft);border-radius:999px;padding:6px 12px;font-size:14px}
ul.ticks{list-style:none;display:grid;gap:8px}ul.ticks li:before{content:"✓";color:var(--green);font-weight:700;margin-right:10px}
.cta{background:var(--soft);border-radius:20px;padding:22px;margin-top:36px}.cta form{display:grid;gap:10px;margin-top:14px}
.consent{font-size:13px;color:var(--mute);display:flex;gap:8px;align-items:flex-start}
.fine{font-size:13px;color:var(--mute);margin-top:28px}`;

function page(title: string, body: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Readypin</title><meta name="robots" content="noindex,nofollow"><style>${CSS}</style></head><body>
<header class="top"><a class="logo" href="/score">${PIN}Readypin</a></header><main>${body}
<p class="fine">Readypin is not affiliated with Google. Scores use public Google listing data; search positions are from one search and can differ by where you search from.</p></main></body></html>`;
}

export function scoreLanding(o: { error?: string; name?: string; city?: string; notFound?: boolean; thanks?: boolean } = {}) {
  if (o.thanks) return page("Thanks", `<h1>Thanks! We're on it.</h1><p class="sub">We'll email you shortly with your next step to get ${esc(o.name || "your business")} on Google.</p>`);
  return page("Free Google profile score", `<h1>How likely is Google to show your business?</h1>
<p class="sub">Free in 30 seconds. We check your Google listing against the businesses Google shows above you, and tell you exactly what to fix.</p>
${o.error ? `<p class="err">${esc(o.error)}</p>` : ""}
${o.notFound ? `<div class="cta" style="margin-top:16px"><b>Not on Google yet?</b><p class="sub" style="margin-top:6px">That's what we fix. Readypin creates your Google listing and builds your website. Nothing is charged until Google verifies you.</p>
<form method="post" action="/score"><input type="hidden" name="action" value="nolisting"><input type="hidden" name="name" value="${esc(o.name)}"><input type="hidden" name="city" value="${esc(o.city)}">
<input type="text" name="who" placeholder="Your name" required maxlength="80" autocomplete="name"><input type="email" name="email" placeholder="Email" required maxlength="120" autocomplete="email"><input type="tel" name="phone" placeholder="Mobile (optional)" maxlength="30" autocomplete="tel">
<label class="consent"><input type="checkbox" name="consent" value="yes" required> ${esc(CLAIM_CONSENT)}</label><button class="btn">Get me on Google</button></form></div>` : ""}
<form class="find" method="post" action="/score"><label for="n">Business name</label><input id="n" type="text" name="name" required maxlength="120" value="${esc(o.name)}" autocomplete="organization">
<label for="c">Town or city</label><input id="c" type="text" name="city" required maxlength="80" value="${esc(o.city)}" placeholder="Spokane, WA">
<button class="btn">Check my score</button></form>`);
}

export function pickPage(cands: { id: string; name: string; address: string | null }[], q: { name: string; city: string }) {
  return page("Pick your business", `<h1>Which one is you?</h1>
<form class="pick" method="post" action="/score"><input type="hidden" name="name" value="${esc(q.name)}"><input type="hidden" name="city" value="${esc(q.city)}">
${cands.map((c) => `<button name="place" value="${esc(c.id)}"><b>${esc(c.name)}</b><small>${esc(c.address ?? "")}</small></button>`).join("")}</form>
<p class="sub"><a href="/score">Not listed? Search again</a>. No Google listing yet? Readypin can create one for you.</p>`);
}

function gauge(score: number | null) {
  const s = score ?? 0, r = 54, c = 2 * Math.PI * r, col = s >= 75 ? "#1e8e3e" : s >= 50 ? "#b06000" : "#c5221f";
  return `<svg class="gauge" viewBox="0 0 132 132" role="img" aria-label="Score ${score ?? "unknown"} out of 100"><circle cx="66" cy="66" r="${r}" fill="none" stroke="#eee" stroke-width="12"/>
<circle cx="66" cy="66" r="${r}" fill="none" stroke="${col}" stroke-width="12" stroke-linecap="round" stroke-dasharray="${((c * s) / 100).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 66 66)"/>
<text x="66" y="74" text-anchor="middle" font-size="34" fill="#1d1d1f">${score ?? "?"}</text><text x="66" y="94" text-anchor="middle" font-size="11" fill="#6e6e73">out of 100</text></svg>`;
}
const icon = (c: Check) => `<i class="${c.status}">${c.status === "good" ? "✓" : c.status === "fix" ? "!" : "?"}</i>`;
const checkRows = (checks: Check[]) => `<div class="checks">${checks.map((c) => `<div class="ck">${icon(c)}<div><b>${esc(c.label)}</b><small>${esc(c.detail)}</small>${c.status !== "good" ? `<div class="fx">${esc(c.fix)}</div>` : ""}</div><span class="pts">${c.status === "unknown" ? "not scored" : `${c.points}/${c.max}`}</span></div>`).join("")}</div>`;

function rankTable(r: ScoreReport) {
  return r.ranks.map((k) => {
    const rows = k.top.map((t, i) => `<tr${t.id === r.detail.id ? ' class="you"' : ""}><td>#${i + 1}</td><td>${esc(t.name)}</td><td>${t.reviews.toLocaleString("en-US")}</td><td>${t.rating != null ? t.rating.toFixed(1) : "–"}</td></tr>`).join("");
    const you = k.position && k.position <= 3 ? "" : `<tr class="you"><td>${k.position ? `#${k.position}` : `not in top ${k.checked}`}</td><td>${esc(r.detail.name)} (you)</td><td>${r.detail.reviews.toLocaleString("en-US")}</td><td>${r.detail.rating != null ? r.detail.rating.toFixed(1) : "–"}</td></tr>`;
    return `<p style="margin:16px 0 6px"><b>Search: "${esc(k.query)}"</b></p><table><tr><th>Spot</th><th>Business</th><th>Reviews</th><th>Stars</th></tr>${rows}${you}</table>`;
  }).join("");
}

export const AUTOMATIC = [
  "Pick the best primary and secondary categories for the searches you want",
  "Fill in every service, written around the searches people use in your town",
  "A new Google post every week",
  "Reply to every review in your voice",
  "Text-a-photo: send us job photos and they're added to your profile",
  "Simple review requests to your happy customers (never fake or paid reviews)",
  "Monthly report: where you rank and what changed",
];

export function reportPage(token: string, r: ScoreReport, o: { firstName?: string | null; claimed?: boolean; error?: string } = {}) {
  const fixes = r.score.checks.filter((c) => c.status === "fix");
  const best = r.ranks.map((k) => k.position).filter((p): p is number => p != null).sort((a, b) => a - b)[0];
  return page(`${r.detail.name} Google score`, `${o.firstName ? `<p class="sub" style="margin:0 0 6px">Hi ${esc(o.firstName)}, we checked your Google listing.</p>` : ""}
<div class="hero">${gauge(r.score.score)}<div><h1>${esc(r.detail.name)}</h1>
<p class="sub">${r.ranks.length ? (best ? `Best spot we found: <b>#${best}</b> in Google's local results.` : `You didn't show up in the top results for ${r.ranks.length === 1 ? "this search" : "these searches"}.`) : "We couldn't run a local search check."} ${fixes.length} thing${fixes.length === 1 ? "" : "s"} to fix.</p></div></div>
${r.ranks.length ? `<h2>Who Google shows first</h2>${rankTable(r)}` : ""}
<h2>Your checklist</h2>${checkRows(r.score.checks)}
${r.keywords.length ? `<h2>Searches to win${r.city ? ` in ${esc(r.city)}` : ""}</h2><p class="sub" style="margin:0 0 10px">Common ways people search for a business like yours. Your profile and site should cover each one.</p><div class="chips">${r.keywords.map((k) => `<span>${esc(k)}</span>`).join("")}</div>` : ""}
<div class="cta"><h2 style="margin-top:0">We fix this automatically</h2><ul class="ticks">${AUTOMATIC.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>
<p class="sub">$99/month, including a website if you need one. You keep ownership of your Google profile. No guarantees of a spot (nobody honest can promise that), just everything that gives you the best chance.</p>
${o.claimed ? `<p class="err" style="background:#e6f4ea;color:#1e8e3e">Thanks! We'll be in touch shortly with your next step.</p>` : `${o.error ? `<p class="err">${esc(o.error)}</p>` : ""}
<form method="post" action="/score/${esc(token)}"><input type="text" name="name" placeholder="Your name" required maxlength="80" autocomplete="name">
<input type="email" name="email" placeholder="Email" required maxlength="120" autocomplete="email"><input type="tel" name="phone" placeholder="Mobile (optional)" maxlength="30" autocomplete="tel">
<label class="consent"><input type="checkbox" name="consent" value="yes" required> ${esc(CLAIM_CONSENT)}</label><button class="btn">Optimize my Google profile</button></form>`}</div>
<p class="fine">Checked ${esc(new Date(r.at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }))}.</p>`);
}

/** Compact section for the Roofline website audit. */
export function scoreSection(token: string, r: ScoreReport, company: string) {
  const fixes = r.score.checks.filter((c) => c.status === "fix").slice(0, 4);
  return `<style>.gsc table{width:100%;border-collapse:collapse;font-size:15px}.gsc td,.gsc th{text-align:left;padding:8px;border-bottom:1px solid #e5e5ea}.gsc tr.you td{font-weight:700;background:#e6f4ea}</style><section class="gsc" style="max-width:760px;margin:40px auto;padding:0 16px"><h2 style="font-size:26px;margin-bottom:6px">Your Google profile score: ${r.score.score ?? "?"}/100</h2>
<p style="color:#6e6e73">How likely Google is to show ${esc(company)} in local searches, from your public Google listing.</p>
${r.ranks.length ? rankTable(r) : ""}
${fixes.length ? `<p style="margin:16px 0 6px"><b>Top fixes</b></p><ul style="margin-left:20px">${fixes.map((c) => `<li><b>${esc(c.label)}:</b> ${esc(c.detail)}. ${esc(c.fix)}</li>`).join("")}</ul>` : ""}
<p style="margin-top:12px"><a href="/score/${esc(token)}">See the full Google report →</a></p></section>`;
}
