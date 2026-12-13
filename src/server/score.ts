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

function page(title: string, body: string, head = "", pre = "") {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Readypin</title><meta name="robots" content="noindex,nofollow"><style>${CSS}</style>${head}</head><body>${pre}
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
<label for="c">Town or city <span style="font-weight:400;color:var(--mute)">(only if your business isn&#39;t in the list)</span></label><input id="c" type="text" name="city" required maxlength="80" value="${esc(o.city)}" placeholder="Spokane, WA">
<button class="btn">Check my score</button></form>
<form id="pickf" method="post" action="/score" hidden><input type="hidden" name="action" value="pick"><input type="hidden" name="place" id="pickp"></form>
<style>.ac{position:relative}.ac ul{position:absolute;left:0;right:0;top:calc(100% + 6px);z-index:20;list-style:none;background:#fff;border:1px solid var(--line);border-radius:16px;padding:6px;box-shadow:0 18px 50px rgba(0,0,0,.12)}
.ac li{padding:10px 12px;border-radius:10px;cursor:pointer}.ac li b{display:block;font-weight:600}.ac li small{color:var(--mute);font-size:14px}.ac li.on,.ac li:hover{background:var(--soft)}</style>
<script>(function(){var n=document.getElementById("n");if(!n)return;var w=document.createElement("div");w.className="ac";n.parentNode.insertBefore(w,n);w.appendChild(n);
var ul=document.createElement("ul");ul.hidden=true;ul.setAttribute("role","listbox");w.appendChild(ul);n.setAttribute("autocomplete","off");n.setAttribute("aria-autocomplete","list");
var sess=(crypto.randomUUID?crypto.randomUUID():String(Math.random()).slice(2)),items=[],cur=-1,timer,seq=0;
function E(s){return String(s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
function draw(){ul.innerHTML=items.map(function(x,i){return '<li role="option" data-i="'+i+'" class="'+(i===cur?"on":"")+'"><b>'+E(x.name)+'</b><small>'+E(x.address)+'</small></li>'}).join("");ul.hidden=!items.length}
function pick(i){var x=items[i];if(!x)return;n.value=x.name;ul.hidden=true;document.getElementById("pickp").value=x.id;document.getElementById("pickf").submit()}
n.addEventListener("input",function(){clearTimeout(timer);var q=n.value.trim();if(q.length<2){items=[];draw();return}
 timer=setTimeout(function(){var my=++seq;fetch("/score/suggest?q="+encodeURIComponent(q)+"&s="+sess).then(function(r){return r.json()}).then(function(l){if(my!==seq)return;items=l||[];cur=-1;draw()}).catch(function(){})},220)});
n.addEventListener("keydown",function(e){if(ul.hidden)return;if(e.key==="ArrowDown"){cur=Math.min(cur+1,items.length-1);draw();e.preventDefault()}else if(e.key==="ArrowUp"){cur=Math.max(cur-1,0);draw();e.preventDefault()}else if(e.key==="Enter"&&cur>=0){e.preventDefault();pick(cur)}else if(e.key==="Escape"){ul.hidden=true}});
ul.addEventListener("mousedown",function(e){var li=e.target.closest("li");if(li){e.preventDefault();pick(+li.dataset.i)}});
n.addEventListener("blur",function(){setTimeout(function(){ul.hidden=true},150)});})();</script>`);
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

export function reportPage(token: string, r: ScoreReport, o: { firstName?: string | null; claimed?: boolean; error?: string; intro?: boolean } = {}) {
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
<p class="fine">Checked ${esc(new Date(r.at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }))}.</p>`, o.intro ? INTRO_HEAD : "", o.intro ? introOverlay(token, r) : "");
}

/* ---------- Research animation: a replay of the real data we just pulled, then the report. ---------- */
const INTRO_HEAD = `<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" crossorigin="">
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" crossorigin=""></script>
<style>
#rx{position:fixed;inset:0;z-index:1000;background:#fff;overflow:hidden;transition:opacity .7s}#rx.out{opacity:0;pointer-events:none}
#rxmap{position:absolute;inset:0;filter:grayscale(1) contrast(.75) brightness(1.12);transition:opacity .8s}#rxmap.dim{opacity:.35}
.rx-top{position:absolute;top:0;left:0;right:0;z-index:5;text-align:center;padding:18px 16px 30px;background:linear-gradient(#fff 55%,rgba(255,255,255,0))}
.rx-dots{display:flex;gap:10px;justify-content:center;align-items:center;height:16px}.rx-dots i{width:7px;height:7px;border-radius:50%;background:#d2d2d7}
.rx-dots i.done{background:#1d1d1f}.rx-dots i.now{width:15px;height:15px;background:none;border:2px solid #c7c7cc;border-top-color:#1d1d1f;animation:rxspin .8s linear infinite}
@keyframes rxspin{to{transform:rotate(360deg)}}
.rx-step{margin-top:12px;font-size:clamp(18px,3vw,23px);font-weight:600;letter-spacing:-.01em;background:linear-gradient(90deg,#1d1d1f 40%,#34a853 50%,#1d1d1f 60%) 0 0/300% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:rxshine 2.2s linear infinite}
@keyframes rxshine{from{background-position:100% 0}to{background-position:0 0}}
.rx-time{position:absolute;top:18px;right:20px;z-index:6;font-size:14px;color:#1d1d1f}
.rx-skip{position:absolute;bottom:18px;right:20px;z-index:6;font:600 14px/1 inherit;background:#fff;border:1px solid #d2d2d7;border-radius:999px;padding:10px 16px;cursor:pointer;color:#1d1d1f}
.rx-stage{position:absolute;inset:0;z-index:4;display:grid;place-items:center;padding:90px 16px 70px;pointer-events:none}
.rx-pane{opacity:0;transform:translateY(18px) scale(.98);transition:opacity .6s,transform .6s;position:absolute}.rx-pane.on{opacity:1;transform:none;position:relative}
.rx-pin{display:flex;flex-direction:column;align-items:center;gap:6px;font:600 14px/1.2 -apple-system,sans-serif;color:#1d1d1f;white-space:nowrap;text-shadow:0 0 4px #fff,0 0 4px #fff}
.rx-pin b{width:34px;height:34px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:#1d1d1f;display:grid;place-items:center;box-shadow:0 6px 16px rgba(0,0,0,.25);animation:rxdrop .6s cubic-bezier(.2,1.4,.4,1)}
.rx-pin b:after{content:"";width:12px;height:12px;border-radius:50%;background:#34a853}
@keyframes rxdrop{from{transform:translateY(-40px) rotate(-45deg);opacity:0}}
.rx-comp{width:16px;height:16px;border-radius:50%;background:#fff;border:4px solid #c5221f;box-shadow:0 0 0 6px rgba(197,34,31,.15);animation:rxpop .5s ease-out both}
.rx-comp-l{font:600 12px/1.2 -apple-system,sans-serif;color:#c5221f;white-space:nowrap;text-shadow:0 0 3px #fff,0 0 3px #fff;margin:4px 0 0 -40%}
@keyframes rxpop{from{transform:scale(0)}}
.rx-card{display:grid;grid-template-columns:1fr 1fr;width:min(780px,92vw);background:#fff;border-radius:22px;overflow:hidden;box-shadow:0 30px 80px rgba(0,0,0,.18)}
.rx-card .t{padding:28px}.rx-card h3{font-size:clamp(22px,3.4vw,32px);line-height:1.1;letter-spacing:-.02em}.rx-card .a{color:#6e6e73;font-size:14px;margin-top:8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rx-card .m{display:flex;gap:12px;align-items:center;margin-top:14px;font-size:15px}.rx-st{color:#f4b400;letter-spacing:1px}.rx-card p{margin-top:16px;font-size:15px;color:#3a3a3c}
.rx-ph{position:relative;min-height:240px;background:#f5f5f7}.rx-ph img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity .7s}.rx-ph img.on{opacity:1}
.rx-ph em{position:absolute;inset:0;display:grid;place-items:center;color:#8e8e93;font-style:normal;font-size:14px}
.rx-ph small{position:absolute;bottom:10px;right:12px;background:rgba(0,0,0,.55);color:#fff;border-radius:999px;padding:3px 9px;font-size:12px}
.rx-revs{position:relative;width:min(430px,90vw);height:300px}
.rx-rev{position:absolute;inset:0 0 auto;background:#fff;border-radius:18px;padding:26px 26px 22px;text-align:center;box-shadow:0 18px 50px rgba(0,0,0,.14);transition:transform .8s cubic-bezier(.2,.8,.2,1),opacity .8s}
.rx-rev q{display:block;font-size:16px;line-height:1.45;margin-top:10px;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}
.rx-rev .av{width:42px;height:42px;border-radius:50%;background:#1a73e8;color:#fff;display:grid;place-items:center;font-weight:700;margin:16px auto 6px}.rx-rev small{color:#8e8e93;display:block}
.rx-web{width:min(720px,92vw);background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 30px 80px rgba(0,0,0,.18);border:1px solid #e5e5ea}
.rx-bar{display:flex;align-items:center;gap:8px;padding:10px 12px;background:#f5f5f7}.rx-bar i{width:10px;height:10px;border-radius:50%;background:#d2d2d7}.rx-bar span{flex:1;text-align:center;background:#fff;border-radius:8px;padding:4px 10px;font-size:13px;color:#3a3a3c;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rx-body{position:relative;padding:22px 24px;display:grid;gap:10px;min-height:250px}
.rx-row{display:grid;grid-template-columns:22px 110px 1fr;gap:10px;align-items:start;font-size:14px;opacity:.15;transition:opacity .4s}.rx-row.on{opacity:1}.rx-row span{color:#6e6e73}
.rx-row i{width:20px;height:20px;border-radius:50%;display:grid;place-items:center;color:#fff;font-style:normal;font-size:12px}.rx-row i.good{background:#1e8e3e}.rx-row i.fix{background:#b06000}.rx-row i.unknown{background:#aeaeb2}
.rx-scan{position:absolute;left:0;right:0;top:0;height:3px;background:#34a853;box-shadow:0 0 18px 6px rgba(52,168,83,.35);animation:rxscan 2.4s ease-in-out infinite alternate}
@keyframes rxscan{to{top:calc(100% - 3px)}}
.rx-big{font-size:clamp(20px,3vw,26px);font-weight:600;text-align:center;max-width:520px}
@media(max-width:640px){.rx-card{grid-template-columns:1fr}.rx-ph{min-height:180px;order:-1}.rx-row{grid-template-columns:22px 86px 1fr}}
@media(prefers-reduced-motion:reduce){#rx{display:none}}
</style>`;

function introOverlay(token: string, r: ScoreReport) {
  const d = r.detail;
  const seen = new Set([d.id]);
  const comps = r.ranks.flatMap((k) => k.top).filter((t) => !seen.has(t.id) && (seen.add(t.id), t.lat != null && t.lng != null)).slice(0, 6)
    .map((t) => ({ n: t.name, lat: t.lat, lng: t.lng }));
  const st = r.site;
  const mark = (v: boolean | null | undefined) => (v == null ? "unknown" : v ? "good" : "fix");
  const data = {
    name: d.name, address: d.address, lat: d.lat ?? null, lng: d.lng ?? null, rating: d.rating, reviews: d.reviews, type: d.primaryTypeLabel,
    summary: d.summary ?? null, photos: (d.photos ?? []).map((_, i) => `/score/${token}/photo/${i}`), photoCount: d.photoCount,
    revs: (d.reviewList ?? []).slice(0, 5), comps,
    web: d.website ? { url: (st?.url ?? d.website).replace(/^https?:\/\//, "").replace(/\/$/, ""), ok: st?.ok ?? null, rows: st?.ok ? [
      ["Secure (https)", mark(st.https), st.https ? "Yes" : "No"], ["Page title", mark(!!st.title), st.title ?? "Missing"],
      ["Headline", mark(!!st.h1), st.h1 ?? "No main headline found"], ["Description", mark(!!st.description), st.description ?? "Missing"],
      ["Phone number", mark(st.phoneShown), st.phoneShown ? "Shown" : "Not found on the homepage"], ["Mobile-ready", mark(st.mobileTag), st.mobileTag ? "Yes" : "Not set up for phones"],
    ] : [] } : null,
  };
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return `<div id="rx" role="dialog" aria-label="Checking your Google listing"><div id="rxmap"></div>
<div class="rx-top"><div class="rx-dots" id="rxd"></div><div class="rx-step" id="rxs">Finding your location</div></div>
<div class="rx-time" id="rxt"></div><button class="rx-skip" id="rxk">Skip to report</button>
<div class="rx-stage" id="rxg"></div></div>
<script>(function(){var D=${json};
var $=function(i){return document.getElementById(i)},E=function(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})};
var rx=$("rx"),stage=$("rxg"),done=false,timers=[];document.body.style.overflow="hidden";
function at(ms,f){timers.push(setTimeout(f,ms))}
function finish(){if(done)return;done=true;timers.forEach(clearTimeout);rx.classList.add("out");document.body.style.overflow="";setTimeout(function(){rx.remove()},800);history.replaceState(null,"",location.pathname)}
$("rxk").onclick=finish;
var revT=D.revs.length?Math.max(4500,D.revs.length*2200):2500;
var steps=[["Finding your location",6000],["Scanning nearby competitors",D.comps.length?4500:2500],["Reviewing your Google Business Profile",Math.max(5000,Math.min(D.photos.length,6)*1500)],["Reading Google reviews",revT],["Scanning your website",D.web&&D.web.rows.length?6000:3000],["Building your report",2200]];
var total=steps.reduce(function(a,s){return a+s[1]},0),t0=Date.now();
function dots(k){$("rxd").innerHTML=steps.map(function(_,i){return '<i class="'+(i<k?"done":i===k?"now":"")+'"></i>'}).join("");$("rxs").textContent=steps[k][0]}
(function tick(){if(done)return;var left=Math.max(1,Math.round((total-(Date.now()-t0))/1000));$("rxt").textContent="About "+left+" second"+(left===1?"":"s");setTimeout(tick,500)})();
function show(html){stage.innerHTML='<div class="rx-pane">'+html+'</div>';var p=stage.firstChild;requestAnimationFrame(function(){requestAnimationFrame(function(){p.classList.add("on")})});return p}
var map=null,hasGeo=D.lat!=null&&D.lng!=null&&window.L;
if(hasGeo){map=L.map("rxmap",{zoomControl:false,attributionControl:true,dragging:false,scrollWheelZoom:false,doubleClickZoom:false,boxZoom:false,keyboard:false,touchZoom:false}).setView([39.5,-98.35],4);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{attribution:'&copy; OpenStreetMap contributors',maxZoom:19}).addTo(map)}
var t=0;
/* 1 location: bird's-eye view, zoom in, drop pin */
dots(0);
if(map){at(700,function(){map.flyTo([D.lat,D.lng],16,{duration:4.2})});at(4900,function(){L.marker([D.lat,D.lng],{icon:L.divIcon({className:"",html:'<div class="rx-pin"><b></b>'+E(D.name)+'</div>',iconSize:[0,0],iconAnchor:[0,46]})}).addTo(map)})}
else at(300,function(){show('<div class="rx-big">'+E(D.name)+'<br><small style="color:#6e6e73;font-size:15px;font-weight:400">'+E(D.address||"")+'</small></div>')});
t+=steps[0][1];
/* 2 competitors */
at(t,function(){dots(1);stage.innerHTML="";
 if(map&&D.comps.length){var b=L.latLngBounds([[D.lat,D.lng]]);D.comps.forEach(function(c){b.extend([c.lat,c.lng])});map.flyToBounds(b.pad(.25),{duration:1.6,maxZoom:15});
  D.comps.forEach(function(c,i){at(1500+i*350,function(){L.marker([c.lat,c.lng],{icon:L.divIcon({className:"",html:'<div class="rx-comp"></div><div class="rx-comp-l">'+E(c.n)+'</div>',iconSize:[16,16],iconAnchor:[8,8]})}).addTo(map)})})}
 else show('<div class="rx-big">'+(D.comps.length?D.comps.length+" nearby competitors found":"Checking who Google shows for your searches")+'</div>')});
t+=steps[1][1];
/* 3 profile card with cycling photos */
at(t,function(){dots(2);$("rxmap").classList.add("dim");
 var ph=D.photos.length?D.photos.map(function(u,i){return '<img src="'+u+'" alt="" onerror="this.hidden=true" class="'+(i?"":"on")+'">'}).join("")+'<small>'+D.photoCount+(D.photoCount>=10?"+":"")+' photo'+(D.photoCount===1?"":"s")+'</small>':'<em>No photos on your listing</em>';
 var stars=D.rating!=null?'<span class="rx-st">'+"★★★★★".slice(0,Math.round(D.rating))+'<span style="color:#d2d2d7">'+"★★★★★".slice(Math.round(D.rating))+'</span></span> '+D.rating.toFixed(1)+' <span style="color:#6e6e73">('+D.reviews.toLocaleString()+')</span>':'<span style="color:#6e6e73">No rating yet</span>';
 var p=show('<div class="rx-card"><div class="t"><h3>'+E(D.name)+'</h3><div class="a">'+E(D.address||"")+'</div><div class="m">'+stars+(D.type?' <span>'+E(D.type)+'</span>':'')+'</div>'+(D.summary?'<p>'+E(D.summary)+'</p>':'')+'</div><div class="rx-ph">'+ph+'</div></div>');
 var imgs=p.querySelectorAll(".rx-ph img"),k=0;for(var i=1;i<imgs.length;i++)at(i*1500,function(){imgs[k].classList.remove("on");k++;imgs[k].classList.add("on")})});
t+=steps[2][1];
/* 4 reviews, stacked, one at a time */
at(t,function(){dots(3);
 if(!D.revs.length){show('<div class="rx-big">No Google reviews to read yet</div>');return}
 var p=show('<div class="rx-revs">'+D.revs.map(function(r,i){var n=r.rating||0;return '<div class="rx-rev"><span class="rx-st">'+"★★★★★".slice(0,n)+'</span><q>'+E(r.text)+'</q><div class="av">'+E((r.author||"?").charAt(0).toUpperCase())+'</div><b>'+E(r.author)+'</b><small>'+E(r.when||"")+'</small></div>'}).join("")+'</div>');
 var cards=[].slice.call(p.querySelectorAll(".rx-rev")),n=cards.length,per=revT/n;
 function lay(front){cards.forEach(function(c,i){var d=(i-front+n)%n;c.style.zIndex=10-d;c.style.opacity=d>2?0:1;c.style.transform=d===0?"rotate(-1.5deg)":"translateY("+(d*26)+"px) scale("+(1-d*.05)+") rotate("+(d%2?1.2:-.6)+"deg)"})}
 lay(0);for(var j=1;j<n;j++)(function(j){at(j*per,function(){cards[j-1].style.transform="translateX(-120%) rotate(-8deg)";cards[j-1].style.opacity=0;at(450,function(){lay(j)})})})(j)});
t+=steps[3][1];
/* 5 website scan */
at(t,function(){dots(4);
 if(!D.web){show('<div class="rx-big">No website linked on your Google listing</div>');return}
 if(!D.web.rows.length){show('<div class="rx-web"><div class="rx-bar"><i></i><i></i><i></i><span>'+E(D.web.url)+'</span></div><div class="rx-body"><div class="rx-scan"></div><div class="rx-big" style="margin:auto">We couldn&#39;t load this site to check it</div></div></div>');return}
 var p=show('<div class="rx-web"><div class="rx-bar"><i></i><i></i><i></i><span>'+E(D.web.url)+'</span></div><div class="rx-body"><div class="rx-scan"></div>'+D.web.rows.map(function(r){return '<div class="rx-row"><i class="'+r[1]+'">'+(r[1]==="good"?"✓":r[1]==="fix"?"!":"?")+'</i><b>'+E(r[0])+'</b><span>'+E(r[2])+'</span></div>'}).join("")+'</div></div>');
 [].slice.call(p.querySelectorAll(".rx-row")).forEach(function(row,i){at(500+i*800,function(){row.classList.add("on")})})});
t+=steps[4][1];
at(t,function(){dots(5);show('<div class="rx-big">Building your report…</div>')});
at(t+steps[5][1],finish);
})();</script>`;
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
