/**
 * Readypin Google score pages.
 *   /score               free check: business name + town -> pick your listing -> report
 *   /score/<token>       report. Same page is the "existing business" audit we link in outreach,
 *                        with a personal greeting when it belongs to a prospect.
 * Plus scoreSection() for the Roofline website audit.
 * Every number comes from the stored report (public Google data); unknowns are labeled unknown.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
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
<p class="fine">Readypin is not affiliated with Google. Scores use public Google listing data; search positions are from one search and can differ by where you search from. <a href="/readypin/privacy">Privacy</a> · <a href="/readypin/terms">Terms</a></p></main></body></html>`;
}

/**
 * Bot guard for the free score forms: a hidden trap field people never see, plus a signed time token.
 * A post must come 2s to 3h after the page was served, with the trap left empty. Deterministic code.
 */
const FORM_KEY = process.env.SCORE_FORM_SECRET || randomBytes(32).toString("hex");
const sign = (t: string) => createHmac("sha256", FORM_KEY).update(`score:${t}`).digest("hex").slice(0, 32);
export function botFields(now = Date.now()) {
  const t = String(now);
  return `<input type="hidden" name="t" value="${t}.${sign(t)}"><input type="text" name="website" value="" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px;width:1px;height:1px;opacity:0">`;
}
export function botCheck(b: URLSearchParams, now = Date.now()): "ok" | "bot" | "stale" {
  if ((b.get("website") ?? "") !== "") return "bot";
  const [t, sig] = (b.get("t") ?? "").split(".");
  if (!t || !sig || !/^\d{12,14}$/.test(t)) return "bot";
  const a = Buffer.from(sign(t)), g = Buffer.from(sig.padEnd(a.length, "0").slice(0, a.length));
  if (!timingSafeEqual(a, g) || sig.length !== a.length) return "stale"; // e.g. page served before a restart
  const age = now - Number(t);
  if (age < 2000) return "bot";
  if (age > 3 * 3_600_000) return "stale";
  return "ok";
}

export function scoreLanding(o: { error?: string; name?: string; city?: string; notFound?: boolean; thanks?: boolean; notAFit?: string } = {}) {
  if (o.thanks) return page("Thanks", `<h1>Thanks! We're on it.</h1><p class="sub">We'll email you shortly with your next step to get ${esc(o.name || "your business")} on Google.</p>`);
  return page("Free Google profile score", `<h1>How likely is Google to show your business?</h1>
<p class="sub">Free in 30 seconds. We check your Google listing against the businesses Google shows above you, and tell you exactly what to fix.</p>
${o.error ? `<p class="err">${esc(o.error)}</p>` : ""}
${o.notAFit ? `<div class="cta" style="margin-top:16px"><b>This check isn't a fit for ${esc(o.notAFit)}.</b><p class="sub" style="margin-top:6px">It's built for independent local service businesses and care homes, so we don't run it for restaurants, chains or large businesses. Checking a different business? Search below.</p></div>` : ""}
${o.notFound ? `<div class="cta" style="margin-top:16px"><b>Not on Google yet?</b><p class="sub" style="margin-top:6px">That's what we fix. Readypin creates your Google listing and builds your website. Nothing is charged until Google verifies you.</p>
<form method="post" action="/score"><input type="hidden" name="action" value="nolisting"><input type="hidden" name="name" value="${esc(o.name)}"><input type="hidden" name="city" value="${esc(o.city)}">
<input type="text" name="who" placeholder="Your name" required maxlength="80" autocomplete="name"><input type="email" name="email" placeholder="Email" required maxlength="120" autocomplete="email"><input type="tel" name="phone" placeholder="Mobile (optional)" maxlength="30" autocomplete="tel">
<label class="consent"><input type="checkbox" name="consent" value="yes" required> ${esc(CLAIM_CONSENT)}</label><button class="btn">Get me on Google</button></form></div>` : ""}
<form class="find" method="post" action="/score">${botFields()}<label for="n">Business name</label><input id="n" type="text" name="name" required maxlength="120" value="${esc(o.name)}" autocomplete="organization">
<label for="c">Town or city <span style="font-weight:400;color:var(--mute)">(only if your business isn&#39;t in the list)</span></label><input id="c" type="text" name="city" required maxlength="80" value="${esc(o.city)}" placeholder="Spokane, WA">
<button class="btn">Check my score</button></form>
<div class="cta" id="nofit" hidden style="margin-top:16px"><b></b><p class="sub" style="margin-top:6px">It's built for independent local service businesses and care homes, so we don't run it for restaurants, chains or large businesses. Checking a different business? Search again.</p></div>
<form id="pickf" method="post" action="/score" hidden>${botFields()}<input type="hidden" name="action" value="pick"><input type="hidden" name="place" id="pickp"></form>
<style>.ac{position:relative}.ac ul{position:absolute;left:0;right:0;top:calc(100% + 6px);z-index:20;list-style:none;background:#fff;border:1px solid var(--line);border-radius:16px;padding:6px;box-shadow:0 18px 50px rgba(0,0,0,.12)}
.ac li{padding:10px 12px;border-radius:10px;cursor:pointer}.ac li b{display:block;font-weight:600}.ac li small{color:var(--mute);font-size:14px}.ac li.on,.ac li:hover{background:var(--soft)}</style>
<script>(function(){var n=document.getElementById("n");if(!n)return;var w=document.createElement("div");w.className="ac";n.parentNode.insertBefore(w,n);w.appendChild(n);
var ul=document.createElement("ul");ul.hidden=true;ul.setAttribute("role","listbox");w.appendChild(ul);n.setAttribute("autocomplete","off");n.setAttribute("aria-autocomplete","list");
var sess=(crypto.randomUUID?crypto.randomUUID():String(Math.random()).slice(2)),items=[],cur=-1,timer,seq=0;
function E(s){return String(s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
function draw(){ul.innerHTML=items.map(function(x,i){return '<li role="option" data-i="'+i+'" class="'+(i===cur?"on":"")+'"><b>'+E(x.name)+'</b><small>'+E(x.address)+(x.skip?' · <em>Not a fit for this check</em>':'')+'</small></li>'}).join("");ul.hidden=!items.length}
function pick(i){var x=items[i];if(!x)return;if(x.skip){ul.hidden=true;var m=document.getElementById("nofit");m.querySelector("b").textContent="This check isn\u2019t a fit for "+x.name+".";m.hidden=false;return}n.value=x.name;ul.hidden=true;document.getElementById("pickp").value=x.id;document.getElementById("pickf").submit()}
n.addEventListener("input",function(){clearTimeout(timer);var q=n.value.trim();if(q.length<2){items=[];draw();return}
 timer=setTimeout(function(){var my=++seq;fetch("/score/suggest?q="+encodeURIComponent(q)+"&s="+sess).then(function(r){return r.json()}).then(function(l){if(my!==seq)return;items=l||[];cur=-1;draw()}).catch(function(){})},220)});
n.addEventListener("keydown",function(e){if(ul.hidden)return;if(e.key==="ArrowDown"){cur=Math.min(cur+1,items.length-1);draw();e.preventDefault()}else if(e.key==="ArrowUp"){cur=Math.max(cur-1,0);draw();e.preventDefault()}else if(e.key==="Enter"&&cur>=0){e.preventDefault();pick(cur)}else if(e.key==="Escape"){ul.hidden=true}});
ul.addEventListener("mousedown",function(e){var li=e.target.closest("li");if(li){e.preventDefault();pick(+li.dataset.i)}});
n.addEventListener("blur",function(){setTimeout(function(){ul.hidden=true},150)});})();</script>`);
}

export function pickPage(cands: { id: string; name: string; address: string | null }[], q: { name: string; city: string }) {
  return page("Pick your business", `<h1>Which one is you?</h1>
<form class="pick" method="post" action="/score">${botFields()}<input type="hidden" name="name" value="${esc(q.name)}"><input type="hidden" name="city" value="${esc(q.city)}">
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

const INCLUDED: [string, string][] = [
  ["Best Google categories", "Picked for the searches you want to win."],
  ["Every service listed", "Written around how people search in your town."],
  ["Weekly Google posts", "A fresh post every week keeps your profile active."],
  ["Review replies", "Every review answered in your voice. You choose: approve each one, or let them post."],
  ["Review requests", "Simple asks to your happy customers. Never fake or paid reviews."],
  ["Text-a-photo", "Text us job photos and we add them to your profile."],
  ["Monthly report", "Where you rank and what changed."],
];

/* ---------- Full report (2026-12-13 redesign). Every line comes from the stored report; unknown stays unknown. ---------- */
type Row = { label: string; status: "good" | "fix" | "unknown"; detail?: string; why?: string };
interface Group { title: string; rows: Row[] }

const B = (v: boolean | undefined | null): Row["status"] => (v == null ? "unknown" : v ? "good" : "fix");
const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };
const BUILDER = /(wixsite\.com|squarespace\.com|godaddysites\.com|weebly\.com|wordpress\.com|business\.site|square\.site|facebook\.com|carrd\.co|webflow\.io|myshopify\.com)$/i;

export function websiteGroups(r: ScoreReport): { search: Group[]; guest: Group[] } | null {
  const st = r.site;
  if (!r.detail.website || !st) return null;
  const town = (r.city ?? "").split(",")[0]!.trim().toLowerCase();
  const terms = [...new Set([...(r.keywords ?? []), r.detail.primaryTypeLabel ?? ""].map((k) => k.toLowerCase()).filter(Boolean))];
  const hasTown = (x: string | null | undefined) => (x == null ? null : town ? x.toLowerCase().includes(town) : null);
  const hasKw = (x: string | null | undefined) => (x == null ? null : terms.some((k) => x.toLowerCase().includes(k) || k.split(" ").filter((w) => w.length > 3).some((w) => x.toLowerCase().includes(w))));
  if (!st.ok) return { search: [{ title: "Website", rows: [{ label: "Site loads", status: "fix", detail: hostOf(r.detail.website), why: "We couldn't load your site. If customers can't either, you lose them." }] }], guest: [] };
  const known = st.text != null;
  const street = (r.detail.address ?? "").match(/^\d+[^,]*/)?.[0]?.toLowerCase() ?? null;
  const num = street?.match(/^\d+/)?.[0] ?? null;
  const n = (v: boolean | null | undefined) => (known ? B(v) : "unknown");
  return {
    search: [
      { title: "Domain", rows: [
        { label: "Your own domain", status: B(!BUILDER.test(hostOf(st.url))), detail: hostOf(st.url), why: "A domain of your own looks established and is easier to remember." },
        { label: "Secure (https)", status: B(st.https), why: "Browsers warn visitors away from sites without https." }] },
      { title: "Headline", rows: [
        { label: "Main headline exists", status: B(!!st.h1), detail: st.h1 ?? undefined, why: "Your main headline tells Google what the page is about." },
        { label: "Headline mentions your town", status: st.h1 ? B(hasTown(st.h1)) : "fix", why: "Put your town in the headline so Google knows who you serve." },
        { label: "Headline includes what you do", status: st.h1 ? B(hasKw(st.h1)) : "fix", why: "Words people search for, in your headline, help you rank for them." }] },
      { title: "Metadata", rows: [
        { label: "Page title", status: B(!!st.title), detail: st.title ?? undefined, why: "The title is the blue link people click in Google." },
        { label: "Title mentions your town", status: st.title ? B(hasTown(st.title)) : "fix", why: "A town in the title helps you show up in local searches." },
        { label: "Description", status: B(!!st.description), detail: st.description ?? undefined, why: "The description is the gray text under your link in Google." },
        { label: "Description length", status: st.description ? B(st.description.length >= 70) : "fix", why: "A fuller description (70+ characters) gives Google more to show." },
        { label: "Description mentions your town", status: st.description ? B(hasTown(st.description)) : "fix", why: "Drop your town into the description for a local boost." },
        { label: "Images have alt text", status: known && st.imgs ? B((st.imgsAlt ?? 0) / st.imgs >= 0.8) : "unknown", detail: known && st.imgs ? `${st.imgsAlt} of ${st.imgs} images` : undefined, why: "Alt text describes your photos to Google and screen readers." },
        { label: "Social share title & image", status: known ? B(!!st.ogTitle && !!st.ogImage) : "unknown", why: "Controls how your link looks when shared on Facebook or in texts." },
        { label: "Business info for Google (schema)", status: n(st.schema), why: "Structured business info helps Google show your hours, phone and reviews." }] },
    ],
    guest: [
      { title: "Content", rows: [
        { label: "Phone number", status: B(st.phoneShown), why: "Many customers want to call. Don't make them hunt for the number." },
        { label: "Tap-to-call button", status: n(st.telLink), why: "On a phone, one tap should start the call." },
        { label: "Address on site", status: known && num ? B(st.text!.includes(num) && (street ? st.text!.includes(street.split(" ").slice(1, 2).join(" ")) : true)) : "unknown", why: "Customers need to know where to find you." },
        { label: "Opening hours", status: n(st.hours), why: "Show your hours so customers know when you're open." },
        { label: "Enough text", status: known ? B((st.words ?? 0) >= 300) : "unknown", detail: known ? `About ${st.words} words` : undefined, why: "Google needs words on the page to understand what you offer." }] },
      { title: "Trust", rows: [
        { label: "Customer reviews shown", status: n(st.reviews), why: "Reviews build trust before someone ever contacts you." },
        { label: "About section", status: n(st.about), why: "People like to know who they're hiring or buying from." },
        { label: "FAQ section", status: n(st.faq), why: "An FAQ answers questions and gives Google more to index." },
        { label: "Social media links", status: n(st.social), why: "More ways for customers to see your work." }] },
      { title: "Usability", rows: [
        { label: "Mobile-ready", status: B(st.mobileTag), why: "Most local searches happen on phones." },
        { label: "Browser icon (favicon)", status: n(st.favicon), why: "A small detail that makes your site look finished." }] },
    ],
  };
}

const RCSS = `
.rp{--ink:#1d1d1f;--mute:#6e6e73;--line:#ececf0;--soft:#f7f7f5;--g:#1e8e3e;--red:#c5221f;--amber:#b7791f;--dk:#14532d}
.rp *{box-sizing:border-box}.rp{font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:var(--ink);background:#fff}
.rp-nav{position:sticky;top:0;z-index:50;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 20px;background:rgba(255,255,255,.88);backdrop-filter:blur(12px)}
.rp-logo{display:flex;gap:8px;align-items:center;font-weight:700;font-size:20px;color:var(--ink);text-decoration:none}
.rp-tabs{display:flex;gap:4px;background:#fff;border-radius:999px;padding:5px;box-shadow:0 2px 14px rgba(0,0,0,.08)}.rp-tabs a{padding:8px 16px;border-radius:999px;color:var(--ink);text-decoration:none;font-size:15px;font-weight:500}.rp-tabs a.on{background:var(--ink);color:#fff}
.rp-cta{background:var(--dk);color:#fff;text-decoration:none;border-radius:10px;padding:11px 16px;font-weight:600;font-size:15px;white-space:nowrap}
.rp-w{max-width:1080px;margin:0 auto;padding:0 20px}
.rp-hero{display:flex;gap:44px;align-items:center;justify-content:center;padding:44px 20px 40px;background:#fcfcfb}
.rp-ring{width:190px;height:190px;flex:none}.rp-hero h1{font-size:clamp(26px,3.6vw,40px);line-height:1.15;letter-spacing:-.02em;max-width:640px}.rp-hero p{color:var(--mute);margin-top:10px}
.rp-stats{display:grid;grid-template-columns:repeat(5,1fr);border-top:1px solid var(--line);border-bottom:1px solid var(--line);background:#fcfcfb}
.rp-stats div{text-align:center;padding:22px 8px;border-left:1px solid var(--line)}.rp-stats div:first-child{border-left:0}.rp-stats b{display:block;font-size:19px}.rp-stats span{font-size:14px}
.c-g{color:var(--g)}.c-a{color:var(--amber)}.c-r{color:var(--red)}
.rp-two{display:grid;grid-template-columns:1fr 1fr;border-bottom:1px solid var(--line)}.rp-two>div{padding:40px 36px}.rp-two>div+div{border-left:1px solid var(--line)}
.rp-k{font-size:14px;color:var(--mute)}.rp-h{font-size:22px;letter-spacing:-.01em;margin:6px 0 18px;line-height:1.25}
.rp-medal{display:flex;gap:14px;align-items:center;padding:7px 0;font-size:17px}.rp-medal i{width:30px;height:34px;border-radius:7px 7px 50% 50%;display:grid;place-items:center;font-size:13px;font-weight:700;font-style:normal;color:#fff;flex:none}
.m1{background:linear-gradient(#f6d365,#d4a017)}.m2{background:linear-gradient(#e2e2e2,#9e9e9e)}.m3{background:linear-gradient(#e7b98a,#a86b3c)}.m4{background:#f0f0f0;color:#999!important}.rp-medal.you{font-weight:700}.rp-medal.you i{background:var(--dk)}
.rp-crit{display:flex;gap:10px;align-items:center;background:#fdf1f0;color:var(--red);border-radius:999px;padding:11px 16px;margin-bottom:8px;font-weight:500}.rp-crit:before{content:"✕";width:20px;height:20px;border-radius:50%;background:var(--red);color:#fff;font-size:11px;display:grid;place-items:center;flex:none}
.rp-sec{padding:56px 0;border-bottom:1px solid var(--line)}
.rp-tbl{width:100%;border-collapse:collapse;margin-top:8px}.rp-tbl th{font-weight:400;color:var(--mute);font-size:14px;text-align:left;padding:10px 12px}.rp-tbl td{padding:16px 12px;border-top:1px dashed var(--line)}
.rp-q{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:15px}.rp-pill{display:inline-block;border:1px solid var(--line);border-radius:999px;padding:3px 10px;font-size:14px;color:var(--mute)}.rp-pill.top{color:var(--g);border-color:#cfe8d6}
.rp-tbl details summary{cursor:pointer;color:var(--mute);font-size:14px;list-style:none}.rp-tbl details[open] summary{margin-bottom:6px}.rp-tbl details li{font-size:14px;margin-left:18px}
.rp-split{display:grid;grid-template-columns:400px 1fr;gap:64px;align-items:start}.rp-split .l{position:sticky;top:90px}
.rp-shot{margin-top:22px;border-radius:12px;overflow:hidden;box-shadow:0 18px 50px rgba(0,0,0,.12);border:1px solid var(--line);background:#fff}.rp-shot .bar{height:22px;background:#f5f5f7;display:flex;gap:5px;align-items:center;padding:0 8px}.rp-shot .bar i{width:7px;height:7px;border-radius:50%;background:#d2d2d7}.rp-shot img{display:block;width:100%}
.rp-g h4{font-size:17px;margin:26px 0 8px}.rp-g h4:first-child{margin-top:0}
.rp-r{display:grid;grid-template-columns:22px 1fr;gap:12px;padding:9px 0}.rp-r i{width:20px;height:20px;border-radius:50%;display:grid;place-items:center;font-style:normal;font-size:11px;margin-top:3px}
.rp-r i.good{background:#f1f1f1;color:#444}.rp-r i.fix{background:#fdecea;color:var(--red)}.rp-r i.unknown{background:#f1f1f1;color:#aaa}
.rp-r b{font-weight:500;font-size:17px}.rp-r.fix b{color:var(--red)}.rp-r small{display:block;color:var(--mute);font-size:14px}.rp-r .u{color:#999;font-size:13px}
.rp-gbp{margin-top:22px;border-radius:16px;overflow:hidden;box-shadow:0 18px 50px rgba(0,0,0,.12);background:#fff}.rp-gbp .ph{display:grid;grid-template-columns:1fr 1fr;gap:3px;height:150px;background:#f2f2f2}.rp-gbp .ph img{width:100%;height:150px;object-fit:cover;display:block}
.rp-gbp .t{padding:16px 18px}.rp-gbp b{font-size:19px}.rp-gbp small{display:block;color:var(--mute)}.rp-st{color:#f4b400;letter-spacing:1px}
.rp-dark{background:#151515;color:#fff;padding:70px 0;text-align:center}.rp-dark h2{font-size:clamp(28px,4vw,44px);line-height:1.15;letter-spacing:-.02em}
.rp-site{max-width:980px;margin:36px auto 0;border-radius:16px;overflow:hidden;background:#fff;color:var(--ink);text-align:left;box-shadow:0 0 120px rgba(255,255,255,.08)}
.rp-site .bar{background:#2a2a2a;padding:9px 12px;display:flex;align-items:center;gap:7px}.rp-site .bar i{width:10px;height:10px;border-radius:50%;background:#555}.rp-site .bar span{flex:1;text-align:center;font-size:13px;color:#ddd;background:#1d1d1d;border-radius:8px;padding:4px}
.rp-site iframe{display:block;width:100%;height:min(720px,75vh);border:0;background:#fff}.rp-site nav{display:flex;justify-content:space-between;align-items:center;padding:16px 26px}.rp-site nav b{font-size:20px}.rp-site nav a{background:var(--dk);color:#fff;border-radius:999px;padding:9px 16px;font-size:14px;text-decoration:none}
.rp-site .hero{position:relative;height:420px;background:#333 center/cover}.rp-site .hero:after{content:"";position:absolute;inset:0;background:linear-gradient(transparent 30%,rgba(0,0,0,.72))}
.rp-site .hero div{position:absolute;left:28px;right:28px;bottom:26px;z-index:1;color:#fff}.rp-site .hero small{font-size:17px;font-weight:600}.rp-site .hero h3{font-size:clamp(28px,4vw,46px);line-height:1.05;letter-spacing:-.02em;margin-top:6px}
.rp-site .row{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;padding:22px 26px}.rp-site .row div{background:var(--soft);border-radius:12px;padding:16px;font-size:14px}.rp-site .row b{display:block;font-size:16px;margin-bottom:4px}
.rp-note{color:#9a9a9a;font-size:13px;margin-top:14px}
.rp-price{background:#f6f2ec;text-align:center;padding:64px 20px}.rp-price h2{font-size:clamp(28px,4vw,44px);letter-spacing:-.02em}.rp-price p{color:var(--mute);margin-top:8px}
.rp-big{display:inline-block;margin-top:22px;background:var(--dk);color:#fff;border-radius:999px;padding:16px 70px;font-weight:600;text-decoration:none}
.rp-inc{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-top:30px}.rp-inc div{border:1px solid var(--line);border-radius:16px;padding:24px}.rp-inc b{display:block;margin:14px 0 6px;font-size:17px}.rp-inc span{color:#3a3a3c;font-size:15px}.rp-inc em{font-style:normal;width:40px;height:40px;border-radius:10px;background:#f6f2ec;display:grid;place-items:center;font-size:19px}
.rp-list{margin-top:20px;border-top:1px solid var(--line)}.rp-list div{display:grid;grid-template-columns:300px 1fr;padding:18px 4px;border-bottom:1px solid var(--line)}.rp-list b{font-weight:600}.rp-list b:before{content:"✓";color:#777;margin-right:12px;font-size:13px}
.rp-steps{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:24px}.rp-steps>div{background:var(--soft);border-radius:18px;padding:22px 24px 26px;min-height:170px;display:flex;flex-direction:column;justify-content:space-between}
.rp-steps .n{display:flex;justify-content:space-between;color:var(--mute);font-size:14px}.rp-steps .n i{width:24px;height:24px;border-radius:50%;background:var(--ink);color:#fff;display:grid;place-items:center;font-size:12px;font-weight:600;font-style:normal}.rp-steps b{font-size:22px;font-weight:500;color:#555;line-height:1.2}.rp-steps b span{color:var(--ink)}
.rp-faq details{border-bottom:1px solid var(--line);padding:20px 4px}.rp-faq summary{cursor:pointer;font-size:19px;font-weight:500;list-style:none;display:flex;justify-content:space-between}.rp-faq summary:after{content:"+";font-size:24px;font-weight:300}.rp-faq details[open] summary:after{content:"–"}.rp-faq p{margin-top:12px;color:#3a3a3c;max-width:760px}
.rp-claim{max-width:560px;margin:0 auto;background:var(--soft);border-radius:20px;padding:26px}.rp-claim form{display:grid;gap:10px;margin-top:14px}.rp-claim input[type=text],.rp-claim input[type=email],.rp-claim input[type=tel]{font:inherit;padding:14px;border:1px solid #c7c7cc;border-radius:12px;width:100%}
.rp-claim button{background:var(--dk);color:#fff;border:0;border-radius:999px;padding:15px;font-size:16px;font-weight:600;font-family:inherit;cursor:pointer}.rp-claim .consent{font-size:13px;color:var(--mute);display:flex;gap:8px}
.rp-ok{background:#e6f4ea;color:var(--g);padding:12px 14px;border-radius:12px;margin-top:12px}.rp-err{background:#fde8e7;color:var(--red);padding:12px 14px;border-radius:12px;margin-top:12px}
.rp-foot{text-align:center;color:var(--mute);font-size:13px;padding:30px 20px 50px}
@media(max-width:860px){.rp-hero{flex-direction:column;gap:18px;text-align:center}.rp-stats{grid-template-columns:repeat(2,1fr)}.rp-stats div{border-left:0;border-top:1px solid var(--line)}
.rp-two,.rp-split,.rp-inc,.rp-steps{grid-template-columns:1fr}.rp-two>div+div{border-left:0;border-top:1px solid var(--line)}.rp-two>div{padding:30px 20px}.rp-split{gap:24px}.rp-split .l{position:static}
.rp-tabs{display:none}.rp-list div{grid-template-columns:1fr;gap:4px}.rp-site .hero{height:280px}.rp-site .row{grid-template-columns:1fr}.rp-tbl .hide{display:none}}`;

function ring(score: number | null) {
  const s = score ?? 0, r = 80, c = 2 * Math.PI * r, col = s >= 75 ? "#1e8e3e" : s >= 50 ? "#d4a017" : "#c5221f";
  return `<svg class="rp-ring" viewBox="0 0 190 190" role="img" aria-label="Score ${score ?? "unknown"} of 100"><circle cx="95" cy="95" r="${r}" fill="none" stroke="#eee" stroke-width="16"/>
<circle cx="95" cy="95" r="${r}" fill="none" stroke="${col}" stroke-width="16" stroke-linecap="round" stroke-dasharray="${((c * s) / 100).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 95 95)"/>
<text x="95" y="108" text-anchor="middle" font-size="54" font-weight="700" fill="#1d1d1f">${score ?? "?"}</text><text x="95" y="132" text-anchor="middle" font-size="14" fill="#6e6e73">of 100</text></svg>`;
}
const ico = (s: Row["status"]) => `<i class="${s}">${s === "good" ? "✓" : s === "fix" ? "✕" : "?"}</i>`;
const rows = (gs: Group[]) => `<div class="rp-g">${gs.map((g) => `<h4>${esc(g.title)}</h4>${g.rows.map((r) => `<div class="rp-r ${r.status}">${ico(r.status)}<div><b>${esc(r.label)}</b>${r.status === "fix" && r.why ? `<small>${esc(r.why)}</small>` : r.detail ? `<small>${esc(r.detail)}</small>` : ""}${r.status === "unknown" ? `<span class="u">Couldn't check</span>` : ""}</div></div>`).join("")}`).join("")}</div>`;
const tally = (gs: Group[]) => { const all = gs.flatMap((g) => g.rows).filter((r) => r.status !== "unknown"); return { ok: all.filter((r) => r.status === "good").length, n: all.length }; };
const tone = (ok: number, n: number) => (!n ? "" : ok / n >= 0.75 ? "c-g" : ok / n >= 0.5 ? "c-a" : "c-r");

export function reportPage(token: string, r: ScoreReport, o: { firstName?: string | null; claimed?: boolean; error?: string; intro?: boolean; startUrl?: string | null } = {}) {
  const d = r.detail, town = (r.city ?? "").split(",")[0]!.trim();
  const web = websiteGroups(r);
  const gbp: Group[] = [{ title: "Google profile", rows: r.score.checks.filter((c) => c.key !== "rank").map((c) => ({ label: c.label, status: c.status, detail: c.detail, why: `${c.detail}. ${c.fix}` })) }];
  const tS = web ? tally(web.search) : { ok: 0, n: 0 }, tG = web ? tally(web.guest) : { ok: 0, n: 0 }, tL = tally(gbp);
  const parts = [r.score.score != null ? r.score.score : null, tS.n ? Math.round((100 * tS.ok) / tS.n) : null, tG.n ? Math.round((100 * tG.ok) / tG.n) : null].filter((x): x is number => x != null);
  // Overall: Google profile counts double (it's what decides the map pack); website halves fill the rest.
  const overall = !parts.length ? null : !web ? (r.score.score != null ? Math.round(r.score.score * 0.8) : null) : Math.round((2 * (parts[0] ?? 0) + parts.slice(1).reduce((a, b) => a + b, 0)) / (parts.length + 1));
  const primary = r.ranks[0];
  const best = r.ranks.map((k) => k.position).filter((p): p is number => p != null).sort((a, b) => a - b)[0];
  const ahead = primary ? (primary.position ? primary.position - 1 : primary.checked) : null;
  const fixes: string[] = [];
  if (!d.website) fixes.push("No website on your Google listing");
  if (primary && (!primary.position || primary.position > 3)) fixes.push(`Not in Google's top 3 for "${primary.query}"`);
  for (const c of r.score.checks) if (c.status === "fix" && c.key !== "rank" && c.key !== "website") fixes.push(c.label === "Number of reviews" ? "Fewer reviews than the businesses above you" : `${c.label}: ${c.detail}`);
  if (web) for (const g of web.search.concat(web.guest)) for (const x of g.rows) if (x.status === "fix" && /town|Main headline|Description$|Phone|Mobile|Site loads|Secure/.test(x.label)) fixes.push(({ "Phone number": "Phone number not on your website", "Description": "No description for Google", "Main headline exists": "No main headline on your website", "Mobile-ready": "Website isn't set up for phones", "Secure (https)": "Website isn't secure (no https)", "Site loads": "Website didn't load" } as Record<string, string>)[x.label] ?? x.label);
  const nIssues = (web ? web.search.concat(web.guest).flatMap((g) => g.rows).filter((x) => x.status === "fix").length : 0) + gbp[0]!.rows.filter((x) => x.status === "fix").length + (d.website ? 0 : 1);
  const photo = (i: number) => (d.photos?.[i] ? `/score/${esc(token)}/photo/${i}` : null);
  const rev = (d.reviewList ?? []).find((x) => (x.rating ?? 0) >= 4 && x.text.length > 30);
  const label = d.primaryTypeLabel ?? "Local business";
  // Fit: when their current site already passes most checks, don't pitch a replacement.
  // Restaurants with a working site: their own designed site usually beats our template, so never pitch a swap.
  const siteGood = !!web && tS.n + tG.n > 0 && ((tS.ok + tG.ok) / (tS.n + tG.n) >= 0.7 || (nicheOf(r) === "food" && !!r.site?.ok));
  const tabIds = siteGood ? ["score", "pricing"] : ["score", "website", "pricing"];
  const tabs = `<nav class="rp-tabs">${tabIds.map((i, n) => `<a${n ? "" : ' class="on"'} href="#${i}">${({ score: "Score", website: "New website", pricing: "Pricing" } as Record<string, string>)[i]}</a>`).join("")}</nav>`;
  const g = r.grid && r.grid.points.length >= 5 ? r.grid : null;
  const gFound = g ? g.points.filter((p) => p.position != null) : [];
  const gAvg = gFound.length ? (gFound.reduce((a, p) => a + p.position!, 0) / gFound.length).toFixed(1) : null;
  const dirs: Group[] = [];
  const drows: Row[] = (r.directories ?? []).map((x) => ({ label: x.name, status: x.status, detail: x.detail }));
  if (r.site?.ok) {
    drows.push({ label: "Facebook", status: r.site.fb ? "good" : "fix", detail: r.site.fb ? "Linked from your website" : "Not linked from your website", why: "No Facebook page linked from your website. A linked page helps Google connect your listings." });
    drows.push({ label: "Instagram", status: r.site.ig ? "good" : "fix", detail: r.site.ig ? "Linked from your website" : "Not linked from your website", why: "No Instagram linked from your website. Photos there help customers choose you." });
  }
  if (drows.length) dirs.push({ title: "Directories & social", rows: drows });
  const body = `<div class="rp">
<header class="rp-nav"><a class="rp-logo" href="/score">${PIN}Readypin</a>${tabs}<a class="rp-cta" href="#claim">Fix it for me</a></header>
<section class="rp-hero" id="score">${ring(overall)}<div>${o.firstName ? `<p style="margin:0 0 6px">Hi ${esc(o.firstName)}, we checked your Google listing.</p>` : ""}
<h1>${esc(d.name)} has ${nIssues} issue${nIssues === 1 ? "" : "s"} holding it back on Google.</h1>
<p>${primary ? (primary.position ? `You're #${primary.position} when people search "${esc(primary.query)}".` : `You're not in the top ${primary.checked} when people search "${esc(primary.query)}".`) : "We couldn't run a local search check this time."} We fix all of it for you, automatically.</p></div></section>
<div class="rp-stats"><div><b>${best ? `#${best}` : primary ? "Not top 20" : "Unknown"}</b><span>Best local ranking</span></div><div><b class="c-r">${Math.min(fixes.length, 4)}</b><span>Critical issues</span></div>
<div><b class="${tone(tS.ok, tS.n)}">${web && tS.n ? `${tS.ok}/${tS.n}` : d.website ? "Unknown" : "No site"}</b><span>Search listings</span></div><div><b class="${tone(tG.ok, tG.n)}">${web && tG.n ? `${tG.ok}/${tG.n}` : d.website ? "Unknown" : "No site"}</b><span>Customer experience</span></div>
<div><b class="${tone(tL.ok, tL.n)}">${tL.ok}/${tL.n}</b><span>Google profile</span></div></div>
<div class="rp-two"><div><div class="rp-k">Local rankings</div><h2 class="rp-h">${primary ? (ahead ? `${ahead} ${ahead === 1 ? "business is" : "businesses are"} ahead of you on Google` : "You're first on Google for this search") : "Local rankings"}</h2>
${primary ? primary.top.map((t, i) => `<div class="rp-medal${t.id === d.id ? " you" : ""}"><i class="m${i + 1}">${i + 1}</i>${esc(t.name)}</div>`).join("") + (primary.position && primary.position <= 3 ? "" : `<div class="rp-medal you"><i>${primary.position ?? "–"}</i>${esc(d.name)} (you)</div>`) : `<p class="rp-k">Unknown</p>`}</div>
<div><div class="rp-k">Critical issues</div><h2 class="rp-h">${fixes.length ? `${Math.min(fixes.length, 4)} critical issue${Math.min(fixes.length, 4) === 1 ? "" : "s"} costing you customers` : "No critical issues found"}</h2>${fixes.slice(0, 4).map((f) => `<div class="rp-crit">${esc(f)}</div>`).join("")}</div></div>
${r.ranks.length ? `<section class="rp-sec"><div class="rp-w"><div class="rp-k">Where you show up</div><h2 class="rp-h">${best && best <= 3 ? "Where you rank in the searches that bring in customers" : "You're missing from the searches that bring in customers"}</h2>
<table class="rp-tbl"><tr><th>Search</th><th>Google local results</th><th class="hide">Who's on top</th></tr>${r.ranks.map((k) => `<tr><td class="rp-q">“${esc(k.query.replace(/^./, (c) => c.toUpperCase()))}”</td><td><span class="rp-pill${k.position && k.position <= 3 ? " top" : ""}">${k.position ? `${k.position} of ${k.checked}` : `Outside top ${k.checked}`}</span></td>
<td class="hide"><details><summary>Top 3 ▾</summary><ol>${k.top.map((t) => `<li>${esc(t.name)} · ${t.reviews.toLocaleString("en-US")} reviews</li>`).join("")}</ol></details></td></tr>`).join("")}</table>
${g ? `<div class="rp-grid"><div class="rp-k" style="margin-top:28px">Around town</div><h3 class="rp-h" style="font-size:22px">“${esc(g.query.replace(/^./, (c) => c.toUpperCase()))}” searched from ${g.points.length} spots around you: ${gFound.length ? `in the top 20 at ${gFound.length} of ${g.points.length}, average #${gAvg} there` : "not in the top 20 at any of them"}</h3>
<div id="rp-map" style="height:360px;border-radius:16px;overflow:hidden"></div><p class="rp-k" style="margin-top:8px">Each pin is the same Google search from a point ${g.spacingMiles} miles apart. <span class="c-g">Green</span>: top 3 (shows on the map). <span class="c-a">Amber</span>: 4 to 10. <span class="c-r">Red</span>: lower or not in the top 20.</p></div>
<script>(function(){function go(){if(!window.L)return setTimeout(go,200);var p=${JSON.stringify(g.points).replace(/</g, "\\u003c")},m=L.map("rp-map",{scrollWheelZoom:false,attributionControl:true});L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{attribution:"© OpenStreetMap"}).addTo(m);var b=[];p.forEach(function(x){var n=x.position,c=n==null?"#d93025":n<=3?"#1e8e3e":n<=10?"#e8a200":"#d93025";L.marker([x.lat,x.lng],{icon:L.divIcon({className:"",html:'<div style="width:38px;height:38px;border-radius:50%;background:'+c+';color:#fff;font:700 14px/38px system-ui;text-align:center;box-shadow:0 2px 8px rgba(0,0,0,.3)">'+(n==null?"20+":n)+"</div>",iconSize:[38,38],iconAnchor:[19,19]})}).addTo(m);b.push([x.lat,x.lng])});m.fitBounds(b,{padding:[30,30]})}go()})();</script>` : ""}
<p class="rp-k" style="margin-top:12px">From a Google search we ran on ${esc(new Date(r.at).toLocaleDateString("en-US", { month: "long", day: "numeric" }))}. Results vary a little by where the searcher is.</p></div></section>` : ""}
${web ? `<section class="rp-sec"><div class="rp-w rp-split"><div class="l"><div class="rp-k">Search results</div><h2 class="rp-h">${(() => { const m = web.search.flatMap((g) => g.rows).filter((x) => x.status === "fix").length; return m ? `Your website is missing ${m} signal${m === 1 ? "" : "s"} Google looks for.` : "Your website has the signals Google looks for."; })()}</h2>
${r.site?.shot ? `<div class="rp-shot"><div class="bar"><i></i><i></i><i></i></div><img src="${r.site.shot}" alt="Your current homepage"></div>` : ""}</div>${rows(web.search)}</div></section>
${web.guest.length ? `<section class="rp-sec"><div class="rp-w rp-split"><div class="l"><div class="rp-k">Customer experience</div><h2 class="rp-h">${(() => { const m = web.guest.flatMap((g) => g.rows).filter((x) => x.status === "fix").length; return m ? `Your website is missing ${m} thing${m === 1 ? "" : "s"} customers look for.` : "Your website has what customers look for."; })()}</h2>
${photo(0) ? `<div class="rp-shot"><img src="${photo(0)}" alt="" style="height:240px;object-fit:cover" onerror="this.parentNode.remove()"></div>` : ""}</div>${rows(web.guest)}</div></section>` : ""}` : `<section class="rp-sec"><div class="rp-w"><div class="rp-k">Website</div><h2 class="rp-h">No website is linked on your Google listing.</h2><p>Businesses with a website linked get more calls and rank higher. Readypin builds you one (included).</p></div></section>`}
<section class="rp-sec"><div class="rp-w rp-split"><div class="l"><div class="rp-k">Google profile</div><h2 class="rp-h">${(() => { const m = gbp[0]!.rows.filter((x) => x.status === "fix").length; return m ? `Your Google profile has ${m} thing${m === 1 ? "" : "s"} to fix before customers choose you.` : "Your Google profile has everything customers look for."; })()}</h2>
<div class="rp-gbp">${photo(0) || photo(1) ? `<div class="ph">${[0, 1].map((i) => (photo(i) ? `<img src="${photo(i)}" alt="" onerror="this.hidden=true">` : "<span></span>")).join("")}</div>` : ""}<div class="t"><b>${esc(d.name)}</b><small>${esc(d.address ?? "")}</small>
<small>${d.rating != null ? `<span class="rp-st">${"★".repeat(Math.round(d.rating))}</span> ${d.rating.toFixed(1)} · ` : ""}${d.reviews.toLocaleString("en-US")} reviews · ${esc(label)}</small></div></div></div>${rows(gbp.concat(dirs))}</div></section>
${siteGood ? `<section class="rp-sec"><div class="rp-w"><div class="rp-k">Your website</div><h2 class="rp-h">Keep your website. We'll focus on Google.</h2><p>Your current site passes ${tS.ok + tG.ok} of ${tS.n + tG.n} checks. You keep it, and Readypin works on your Google profile, reviews and rankings. The website items marked above are quick changes you can hand to whoever runs your site.</p></div></section>` : `<section class="rp-dark" id="website"><div class="rp-w"><h2>This could be your new website.<br>Built to win on Google.<br>Live in minutes.</h2>
<div class="rp-site"><div class="bar"><i></i><i></i><i></i><span>${esc(d.name)}</span></div><iframe src="/score/${esc(token)}/site" title="Your new website preview" loading="lazy"></iframe></div>
<p class="rp-note">Built by Readypin from your Google listing, with your own photos. Scroll inside it, or <a href="/score/${esc(token)}/site" target="_blank" rel="noopener" style="color:#fff">open it full screen</a>. You pick from 3 designs when you start.</p></div></section>`}
<section class="rp-price" id="pricing"><h2>$99/month. Nothing charged until Google verifies you.</h2><p>${siteGood ? "A new website is included if you ever want one." : "Website included."} You keep ownership of your Google profile.</p><a class="rp-big" href="#claim">Start for free</a></section>
<section class="rp-sec"><div class="rp-w"><h2 class="rp-h" style="text-align:center">Here's everything we do for you:</h2>
<div class="rp-inc"><div><em>⌂</em><b>A website built for Google</b><span>Mobile-ready, with your town and services in all the places Google reads.</span></div><div><em>◎</em><b>Google profile, fully optimized</b><span>Categories, services, photos and a new post every week.</span></div><div><em>★</em><b>More reviews, every reply written</b><span>Simple review requests to happy customers, and a reply to every review.</span></div></div>
<div class="rp-list">${INCLUDED.map(([h, t]) => `<div><b>${esc(h)}</b><span>${esc(t)}</span></div>`).join("")}</div></div></section>
<section class="rp-sec"><div class="rp-w"><h2 class="rp-h" style="text-align:center">You can be set up in about 10 minutes.</h2>
<div class="rp-steps"><div><div class="n"><i>1</i>~2 min</div><b>Website<br><span>picked</span></b></div><div><div class="n"><i>2</i>~5 min</div><b>A few questions<br><span>answered</span></b></div><div><div class="n"><i>3</i>~3 min</div><b>Google<br><span>verified</span></b></div></div>
<div class="rp-faq" style="margin-top:44px"><h2 class="rp-h" style="text-align:center">Frequently asked questions</h2>
<details open><summary>What is included?</summary><p>A website built around the searches people use in ${esc(town || "your town")}, plus ongoing work on your Google profile: categories, services, weekly posts, review requests and replies, and a monthly report of where you rank. It's a service: it runs on its own, you don't have to manage anything.</p></details>
<details><summary>When am I charged?</summary><p>Nothing today. We save your card and the $99/month starts the day Google verifies your profile.</p></details>
<details><summary>Do I keep my Google profile?</summary><p>Yes. You stay the owner. We're added as a manager so we can do the work.</p></details>
<details><summary>Can you guarantee a #1 spot?</summary><p>No, and nobody honest can. Google decides. We do everything that gives you the best chance, and show you the results every month.</p></details>
<details><summary>Is Readypin part of Google?</summary><p>No. Readypin is an independent service and is not affiliated with Google.</p></details></div></div></section>
<section class="rp-sec" id="claim"><div class="rp-w"><div class="rp-claim"><h2 class="rp-h" style="margin-top:0">Fix ${esc(d.name)} on Google</h2><p class="rp-k">Pick your new website, confirm your details, and we set up Google. $0 today. Takes about 10 minutes.</p>
${o.claimed ? `<p class="rp-ok">${o.startUrl ? `You've started. <a href="${esc(o.startUrl)}">Continue your setup</a>` : "Thanks! We'll be in touch shortly with your next step."}</p>` : `${o.error ? `<p class="rp-err">${esc(o.error)}</p>` : ""}<form method="post" action="/score/${esc(token)}#claim"><input type="text" name="name" placeholder="Your name" required maxlength="80" autocomplete="name">
<input type="email" name="email" placeholder="Email" required maxlength="120" autocomplete="email"><input type="tel" name="phone" placeholder="Mobile (optional)" maxlength="30" autocomplete="tel">
<label class="consent"><input type="checkbox" name="consent" value="yes" required> ${esc(CLAIM_CONSENT)}</label><button>Start for free</button></form>`}</div></div></section>
<p class="rp-foot">Checked ${esc(new Date(r.at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }))} from public Google and website data. Items marked "Couldn't check" aren't scored. Readypin is not affiliated with Google. <a href="/readypin/privacy">Privacy</a> · <a href="/readypin/terms">Terms</a></p></div>
<script>(function(){var t=document.querySelectorAll(".rp-tabs a"),s=${JSON.stringify(tabIds)}.map(function(i){return document.getElementById(i)});addEventListener("scroll",function(){var k=0;s.forEach(function(e,i){if(e&&e.getBoundingClientRect().top<160)k=i});t.forEach(function(a,i){a.classList.toggle("on",i===k)})},{passive:true})})();</script>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(d.name)} Google score · Readypin</title><meta name="robots" content="noindex,nofollow"><style>html{scroll-behavior:smooth}body{margin:0}${RCSS}</style>${o.intro ? INTRO_HEAD : g ? `<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" crossorigin=""><script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" crossorigin=""></script>` : ""}</head><body>${o.intro ? introOverlay(token, r) : ""}${body}</body></html>`;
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

/* ---------- "Your new website": a real site from our builder, made from the score's Google data. ---------- */
export const READYPIN_BRAND = { name: "Readypin", domain: "readypin.co", colors: { primary: "#1d1d1f", accent: "#1e8e3e" },
  tagline: "Your Google profile and website, done for you.", postalAddress: "Readypin, PO Box 2106, Woodinville, WA 98072" };

/** Facts only from the stored Google data; photos are the listing's own (served through our photo route). */
export function briefFromScore(r: ScoreReport, token: string, origin: string) {
  const d = r.detail;
  const digits = (d.phone ?? "").replace(/\D/g, "");
  return {
    prospectId: 0, version: 1, businessName: d.name, phone: d.phone, phoneE164: digits.length === 10 ? `+1${digits}` : null,
    city: r.city, serviceArea: [], services: [], hours: null, rating: d.rating, reviewCount: d.reviews, googleMapsUrl: d.mapsUrl, placeId: d.id,
    license: null, servicesSource: null, sources: [d.mapsUrl ?? "google"],
    customPhotos: (d.photos ?? []).slice(1).map((_, i) => `${origin}/score/${token}/photo/${i + 1}`),
    heroPhoto: d.photos?.length ? `${origin}/score/${token}/photo/0` : null,
    // No verified services and no trade-style steps for non-trade businesses: hide those sections rather than invent.
    hidden: nicheOf(r) === "roofing" ? [] : ["services", "steps"],
    // Headline and intro from facts only: their Google category and town.
    ...(nicheOf(r) === "roofing" ? {} : (() => {
      const town = (r.city ?? "").split(",")[0]!.trim(), label = d.primaryTypeLabel && !/^(health|store|establishment|point of interest)$/i.test(d.primaryTypeLabel) ? d.primaryTypeLabel : null;
      const kind = nicheOf(r);
      return {
        headline: label && town ? `${label} in ${town}`.slice(0, 80) : null,
        text: { "hero.kicker": [label, town].filter(Boolean).join(" · "),
          "hero.intro": kind === "care" ? `${d.name}${town ? `, ${town}` : ""}. Call to ask questions or set up a visit.` : kind === "food" ? `${d.name}${town ? `, ${town}` : ""}. Call ahead or stop by.` : `${d.name}${town ? ` in ${town}` : ""}. Call or send a message and we'll get back to you.` },
      };
    })()),
  };
}
/** Which site wording to use: trades get estimates, restaurants/shops get visits, care homes get tours. */
export function nicheOf(r: ScoreReport): string {
  const hay = [r.detail.primaryType ?? "", ...r.detail.types, r.detail.name.toLowerCase().replace(/\s+/g, "_")].join(" ").toLowerCase();
  if (/roof/.test(hay)) return "roofing";
  if (/adult_family|afh\b|assisted_living|senior|nursing|retirement|elder|memory_care|hospice/.test(hay)) return "care";
  if (/restaurant|food|cafe|coffee|bakery|bar\b|meal_|pizza|diner|deli|ice_cream/.test(hay)) return "food";
  if (/store|shop|boutique|salon|spa|barber|beauty|nail|gym|florist|pet_/.test(hay)) return "shop";
  return "local";
}
/** The light local site's facts, all from the stored Google data. */
export function localSiteFromReport(r: ScoreReport, token: string, origin: string): import("../build/local.js").LocalSite {
  const d = r.detail, k = nicheOf(r), kind = (k === "roofing" ? "local" : k) as "food" | "care" | "shop" | "local";
  const label = d.primaryTypeLabel && !/^(health|store|establishment|point of interest|service)$/i.test(d.primaryTypeLabel) ? d.primaryTypeLabel : null;
  return { kind, name: d.name, category: label ?? (kind === "care" ? "Adult family home" : null),
    town: (r.city ?? "").split(",")[0]!.trim() || null, address: d.address, phone: d.phone, mapsUrl: d.mapsUrl, hours: d.hoursText ?? [],
    rating: d.rating, reviewCount: d.reviews, summary: d.summary ?? null, formNote: "Preview: this form becomes active when the site goes live.",
    reviews: (d.reviewList ?? []).map((x) => ({ author: x.author, rating: x.rating ?? 0, text: x.text, when: x.when ?? "" })),
    photos: (d.photos ?? []).map((_, i) => `${origin}/score/${token}/photo/${i}`) };
}
export async function scoreSite(r: ScoreReport, token: string, origin: string): Promise<string> {
  const kind = nicheOf(r);
  if (kind !== "roofing") { const S = await import("../build/studio/index.js"); const h = [...token].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7); return S.renderStudio(localSiteFromReport(r, token, origin), { design: 1 + (h % S.DESIGN_COUNT), seed: h }); }
  const { renderRidge } = await import("../build/render.js");

  const live = { rating: r.detail.rating, count: r.detail.reviews, mapsUrl: r.detail.mapsUrl,
    reviews: (r.detail.reviewList ?? []).filter((x) => (x.rating ?? 0) >= 4).map((x) => ({ author: x.author, authorUrl: null, photo: null, rating: x.rating ?? 5, text: x.text, when: x.when ?? "" })) };
  return renderRidge(briefFromScore(r, token, origin), READYPIN_BRAND, { purchaseUrl: `/score/${token}#claim`, niche: nicheOf(r), bare: true, live });
}
