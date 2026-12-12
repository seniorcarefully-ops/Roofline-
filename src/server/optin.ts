import { scoreSection } from "./score.js";
import { speedBand, type SpeedResult } from "../research/pagespeed.js";
import { displayName } from "../build/branding.js";
import type pg from "pg";
import { guidedSections, sourcesFooter, GUIDED_CSS } from "./guided.js";
import type { NicheConfig } from "../niches/schema.js";

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export const SENDER_NAME = process.env.SENDER_NAME ?? "Cole";

/** Exact consent wording shown next to the checkbox; stored verbatim with each opt-in. */
export const consentText = (brand: string) =>
  `I agree to receive text messages from ${brand} about my website preview, including follow-up questions and offers. ` +
  `Message frequency varies. Msg & data rates may apply. Reply STOP to opt out, HELP for help. Consent is not a condition of purchase.`;

export interface OptinData {
  token: string;
  brand: NicheConfig["brand"];
  niche: string;
  company: string;
  firstName: string | null;
  template: "website_audit" | "no_website";
  findings: { code: string; title: string; detail: string; image: string | null; captured: string }[];
  rating: number | null;
  reviews: number | null;
  hasThumb: boolean;
  pagesChecked?: number;
  thumbV?: string;
  pageShots?: { url: string; key: string }[];
  speed?: { theirs: SpeedResult | null; ours: SpeedResult | null };
  offer?: "standard" | "trial";
  newShots?: Record<string, string>;     // close-ups of the new site by section
  competitors?: { name: string; reviews: number; rating: number | null }[];
  gscore?: { token: string; report: import("../research/gscore.js").ScoreReport } | null;
  city?: string | null;
  variant?: "classic" | "guided";
}

/** Why each finding costs them work, and which part of the new site fixes it. */
const WHY: Record<string, { why: string; fix?: string; solve?: string }> = {
  listing_link_broken: { why: "People who tap your website on Google hit a dead end and call someone else.", fix: "hero" },
  no_tap_to_call: { why: "Most homeowners look you up on a phone. If they can't tap to call, many won't bother.", solve: 'A big "Call now" button stays on screen on every phone, so one tap rings you.', fix: "hero" },
  slow_mobile: { why: "Slow sites lose visitors before they load, and Google ranks them lower.", solve: "Built light and fast: no heavy plugins or page builders, images sized for phones." },
  no_estimate_cta: { why: "Visitors who are ready to hire you need an obvious next step, or they leave.", solve: "An estimate form sits right at the top. Every request goes straight to your email and your leads dashboard.", fix: "estimate" },
  mobile_overflow: { why: "When a page doesn't fit the screen, it looks broken and people leave.", solve: "Designed phone-first, so every page fits the screen with no sideways scrolling.", fix: "hero" },
  broken_form: { why: "A form that doesn't work means lost jobs you never even hear about.", solve: "A working estimate form, tested, that sends every request to your email and your dashboard.", fix: "estimate" },
  unclear_services: { why: "If people can't quickly see you do their job, they assume you don't.", solve: "Your services are listed up front, in plain words homeowners search for.", fix: "services" },
  phone_mismatch: { why: "Most people call straight from Google. If that number isn't the one on your site, some calls may go to an old line or another business, and Google trusts listings less when the details don't match.", solve: "Your new site shows the number from your current website. Updating your Google listing to match takes a few minutes in Google Business Profile." },
  unclear_service_area: { why: "Homeowners want to know you work in their town before they call, and Google uses it to decide who shows up for local searches.", solve: "Your new site names your town right in the headline and lists the areas you serve.", fix: "area" },
  no_https: { why: "Browsers show \"Not secure\" on sites without HTTPS, which scares visitors off.", solve: 'Secure (HTTPS) is included and renews automatically. No "Not secure" warning.', fix: "hero" },
  broken_links: { why: "Broken links make a business look closed or careless.", solve: "Every link and button on the new site is checked before it goes live.", fix: "hero" },
  small_text: { why: "If people have to zoom to read, they leave.", solve: "Large, easy-to-read text on phones. Nobody has to zoom.", fix: "services" },
  no_reviews_shown: { why: "Reviews are the #1 thing homeowners check before calling a contractor. You have them on Google; your site should show them.", solve: "Your best Google reviews and star rating are shown front and center.", fix: "reviews" },
  stale_copyright: { why: "An old date makes visitors wonder if you're still in business.", solve: "Kept current for you, so the site always looks active.", fix: "footer" },
  no_license_shown: { why: "Careful homeowners check a contractor's license before they call. Showing it up front builds trust and answers the question before it's asked.", solve: "Your Washington license number, checked against the state's records, is shown on the site.", fix: "hero" },
  no_work_photos: { why: "Homeowners want to see real roofs you've done before they trust you with theirs.", solve: "Your new site has a project gallery ready. Send job photos from your dashboard and we add them for you." },
  heavy_page: { why: "Heavy pages eat phone data and load slowly, so people give up.", solve: "Lightweight pages that load quickly, even on a weak signal." },
};

/** Plain, specific headlines for the audit page (the niche "phrases" stay as they are: cold emails use them). */
const HEADLINE: Record<string, (d: string) => string> = {
  listing_link_broken: () => "The website link on your Google listing doesn't work",
  no_tap_to_call: () => "Phone visitors can't tap to call you",
  no_estimate_cta: () => "There's no easy way to request an estimate",
  mobile_overflow: () => "Your site doesn't fit on a phone screen",
  broken_form: () => "Your contact form doesn't work",
  unclear_services: () => "It's not clear which services you offer",
  phone_mismatch: () => "Your Google listing and website show different phone numbers",
  unclear_service_area: (d) => { const c = d.match(/^(.+?) isn't mentioned/); return c ? `${c[1]} isn't mentioned on your site` : "It's not clear which towns you serve"; },
  no_https: () => "Browsers mark your site \"Not secure\"",
  broken_links: () => "Some links on your site are broken",
  small_text: () => "Text is too small to read on a phone",
  no_reviews_shown: () => "Your reviews don't appear on your site",
  stale_copyright: (d) => { const y = d.match(/says (\d{4})/); return y ? `Your site still says © ${y[1]}` : "Your site looks out of date"; },
  heavy_page: (d) => { const mb = d.match(/([\d.]+) MB/); return mb ? `Your homepage is ${mb[1]} MB, too heavy for phones` : "Your homepage is too heavy for phones"; },
  no_license_shown: () => "Your license number isn't on your site",
  no_work_photos: () => "No photos of your past jobs",
};
export const headline = (code: string, detail: string, fallback?: string) => HEADLINE[code]?.(detail) ?? (fallback ? `Missing ${fallback}` : code);

/** Lighthouse-style circular score meter (the same colors and bands Google uses). */
export function speedGauge(score: number, label: string, big = false) {
  const band = speedBand(score), C = 2 * Math.PI * 52, on = (score / 100) * C;
  return `<figure class="gauge ${band}${big ? " big" : ""}"><svg viewBox="0 0 120 120" role="img" aria-label="${esc(label)}: ${score} out of 100">
<circle cx="60" cy="60" r="52" class="bg"/><circle cx="60" cy="60" r="52" class="fg" stroke-dasharray="${on.toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 60 60)"/>
<text x="60" y="61" text-anchor="middle" dominant-baseline="middle">${score}</text></svg><figcaption>${esc(label)}</figcaption></figure>`;
}

function speedSection(d: OptinData, c: string) {
  const t = d.speed?.theirs, o = d.speed?.ours;
  if (!t) return "";
  const verdict = t.score >= 90 ? "Your site is fast on phones. Nice work." : t.score >= 50
    ? "Your site loads slower than it should on phones. Google uses mobile speed when it ranks local businesses."
    : "Your site is slow on phones. Many visitors leave before it finishes loading, and Google uses mobile speed when it ranks local businesses.";
  const rows = t.metrics.map((m) => `<tr><td>${esc(m.label)}</td><td class="${m.score == null ? "" : speedBand(m.score)}"><i></i>${esc(m.value)}</td></tr>`).join("");
  return `<section class="speed"><div class="wrap">
<span class="kicker">Google's speed test</span><h2>How fast ${c} loads on a phone</h2>
<p class="sub">${verdict} This is Google's own PageSpeed test (mobile), not ours.</p>${o && o.score > t.score ? `<p class="solve-box"><b>How your new site fixes it:</b> it's built light and phone-first, and scores <b>${o.score}</b> on the same Google test.</p>` : ""}
<div class="meters">${speedGauge(t.score, "Your site today", true)}${o ? `<div class="arrow" aria-hidden="true">→</div>${speedGauge(o.score, "Your new site", true)}` : ""}</div>
<div class="legend"><span class="poor"><i></i>0–49 slow</span><span class="ok"><i></i>50–89 needs work</span><span class="good"><i></i>90–100 fast</span></div>
${rows ? `<table class="metrics"><caption>Your site today, measured ${esc(new Date(t.at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }))}</caption>${rows}</table>` : ""}
${(() => { // Only show the other checks that need work (under 90, or no HTTPS); good scores aren't a reason to switch.
  const bad = t.categories ? ([["seo", "Search basics (SEO)"], ["accessibility", "Easy to use"], ["bestPractices", "Best practices"]] as const)
    .map(([k, l]) => [(t.categories as any)[k], l] as const).filter(([v]) => v != null && v < 90).map(([v, l]) => speedGauge(v, l)) : [];
  if (t.https === false) bad.push(`<figure class="gauge poor"><div class="shield">!</div><figcaption>Not secure (no HTTPS)</figcaption></figure>`);
  return bad.length ? `<h3 class="sub3">Google's other checks that need work</h3><div class="meters small">${bad.join("")}</div>` : ""; })()}
<p class="src">Run it yourself: <a href="https://pagespeed.web.dev/analysis?url=${encodeURIComponent(t.url)}&form_factor=mobile" target="_blank" rel="noopener">pagespeed.web.dev</a></p>
</div></section>`;
}

/** Load everything the opt-in page shows, only for an approved preview. */
export async function loadOptin(pool: pg.Pool, token: string): Promise<OptinData | null> {
  const r = await pool.query(
    `SELECT pv.id, pv.prospect_id, pv.thumb IS NOT NULL AS has_thumb, md5(pv.thumb) AS thumb_v, p.business_name, p.contact_first_name, p.outreach_template,
            p.google_rating, p.google_review_count, p.prospect_state, v.config,
            nullif(trim(split_part(p.address, ',', greatest(array_length(string_to_array(p.address, ','), 1) - 2, 1))), '') AS city, p.page_speed AS speed_theirs, pv.page_speed AS speed_ours,
            (SELECT verdict FROM reviews WHERE preview_id = pv.id ORDER BY id DESC LIMIT 1) AS verdict,
            (SELECT e.detail->'pageShots' FROM events e WHERE e.subject_type='prospect' AND e.subject_id = p.id::text AND e.track='audit' ORDER BY e.id DESC LIMIT 1) AS shots,
            (SELECT jsonb_array_length(COALESCE(e.detail->'pages','[]'::jsonb)) FROM events e WHERE e.subject_type='prospect' AND e.subject_id = p.id::text AND e.track='audit' ORDER BY e.id DESC LIMIT 1) AS pages
     FROM previews pv JOIN prospects p ON p.id = pv.prospect_id JOIN niche_versions v ON v.id = p.niche_version_id
     WHERE pv.token = $1`, [token]);
  const row = r.rows[0];
  if (!row || row.verdict !== "approved" || row.prospect_state === "closed") return null;
  const cfg = row.config as NicheConfig;
  const order = new Map(cfg.audit.priorities.map((x, i) => [x.code, i]));
  const phrase = new Map(cfg.audit.priorities.map((x) => [x.code, x.phrase]));
  const f = (await pool.query(
    `SELECT f.code, f.detail, f.evidence_path, f.captured_at, EXISTS(SELECT 1 FROM evidence_images e WHERE e.prospect_id = f.prospect_id AND e.key = f.evidence_path) AS has_img
     FROM audit_findings f WHERE f.prospect_id = $1 AND f.verified`, [row.prospect_id])).rows
    .filter((x) => (order.has(x.code) || x.code in HEADLINE) && x.code !== "slow_mobile")
    .sort((a, b) => (order.get(a.code) ?? 100) - (order.get(b.code) ?? 100)).slice(0, 6);
  return {
    token, brand: cfg.brand, niche: cfg.niche, company: row.business_name, firstName: row.contact_first_name,
    template: row.outreach_template,
    findings: f.map((x) => ({ code: x.code, title: headline(x.code, x.detail, phrase.get(x.code)), detail: x.detail,
      image: x.has_img ? `/s/${token}/img/${encodeURIComponent(x.evidence_path)}` : null,
      captured: new Date(x.captured_at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) })),
    rating: row.google_rating != null ? Number(row.google_rating) : null,
    reviews: row.google_review_count,
    hasThumb: row.has_thumb,
    pagesChecked: row.pages ?? undefined,
    pageShots: Array.isArray(row.shots) ? row.shots : undefined,
    speed: { theirs: row.speed_theirs ?? null, ours: row.speed_ours ?? null },
    offer: (await import("../billing/catalog.js")).offerFor(Number(row.prospect_id)),
    newShots: Object.fromEntries((await pool.query(`SELECT key FROM evidence_images WHERE prospect_id = $1 AND key LIKE 'new-%'`, [row.prospect_id])).rows
      .map((x: any) => [String(x.key).replace(/^new-|\.jpg$/g, ""), `/s/${token}/img/${encodeURIComponent(x.key)}`])),
    city: row.city ?? null,
    variant: (await import("./guided.js")).auditVariantFor(Number(row.prospect_id)),
    competitors: (await pool.query(`SELECT p.business_name AS name, p.google_review_count AS reviews, p.google_rating AS rating FROM prospects p
      WHERE p.id <> $1 AND p.niche_version_id IN (SELECT id FROM niche_versions WHERE config->>'niche' = $3) AND $2::text IS NOT NULL
        AND split_part(p.address, ',', greatest(array_length(string_to_array(p.address, ','), 1) - 2, 1)) ILIKE '%' || $2 || '%'
        AND p.google_review_count IS NOT NULL ORDER BY p.google_review_count DESC LIMIT 3`, [row.prospect_id, row.city, cfg.niche])).rows
      .map((x: any) => ({ name: x.name, reviews: Number(x.reviews), rating: x.rating == null ? null : Number(x.rating) })),
    gscore: (await pool.query(`SELECT token, report FROM gscores WHERE prospect_id = $1 ORDER BY id DESC LIMIT 1`, [row.prospect_id])).rows[0] ?? null,
    thumbV: row.thumb_v ? String(row.thumb_v).slice(0, 10) : undefined,
  };
}

const nichePlural: Record<string, string> = { roofing: "roofers" };

export function renderOptin(d: OptinData, state: { error?: string; phone?: string } = {}): string {
  const c = esc(displayName(d.company));
  const hi = d.firstName ? `Hi ${esc(d.firstName)},` : `Hi there,`;
  const smsLive = !!process.env.TWILIO_FROM_NUMBER;
  const previewHref = `/p/${d.token}`;
  // Their homepage as it looks today (the audit stores it with the pages it checked).
  const nowImg = d.findings.find((f) => f.image && !/hl-/.test(f.image))?.image ?? (d.findings.length ? `/s/${d.token}/img/mobile-top.png` : null);
  const compare = d.hasThumb && nowImg ? `<section class="vs"><div class="wrap">
<span class="kicker">Side by side</span><h2>Your site today vs. the new one</h2>
<div class="pair"><figure><div class="phone sm"><div class="scr"><img src="${nowImg}" alt="The current ${c} website on a phone"></div></div><figcaption>Your site today</figcaption></figure>
<div class="arrow" aria-hidden="true">→</div>
<figure><a href="${previewHref}" class="phone sm new"><div class="scr"><img src="/s/${d.token}/thumb.jpg?v=${d.thumbV ?? ""}" alt="The new ${c} website on a phone"></div></a><figcaption><b>Your new site</b> · <a href="${previewHref}">open it</a></figcaption></figure></div>
</div></section>` : "";
  const who = nichePlural[d.niche] ?? "local businesses";
  const audit = d.template === "website_audit" && d.findings.length
    ? `<section class="audit"><div class="wrap">
<span class="kicker">The audit</span><h2>${d.findings.length === 1 ? "1 thing" : `${d.findings.length} things`} your website is missing</h2>
<p class="sub">I checked ${d.pagesChecked && d.pagesChecked > 1 ? `${d.pagesChecked} pages of ${c}'s website` : `${c}'s website`} on an iPhone, the way most homeowners find you. Here's what came up.</p>
<div class="finds">${d.findings.map((f, i) => { const w = WHY[f.code];
  // Owner decision 2026-12-04: this section shows THEIR site with the specific problem outlined; nothing generic, nothing of ours.
  const today = f.image && /hl-/.test(f.image) ? `<figure class="shot now"><img src="${f.image}" alt="The problem, outlined on the current ${c} website" loading="lazy"><figcaption>Your site today</figcaption></figure>` : "";
  const fixed = "";
  return `<article class="find${today || fixed ? "" : " nofix"}">
${today || fixed ? `<div class="pair${today && fixed ? " two" : ""}">${today}${fixed}</div>` : ""}
<div class="txt"><span class="num">0${i + 1}</span><h3>${esc(f.title)}</h3><p><b>What I found:</b> ${esc(f.detail)}</p>${w ? `<p><b>Why it matters:</b> ${esc(w.why)}</p>` : ""}${w?.solve ? `<p class="solve"><b>How your new site fixes it:</b> ${esc(w.solve)}</p>` : ""}<small>Checked ${esc(f.captured)}</small></div>
</article>`; }).join("")}</div></div></section>`
    : d.template === "no_website"
      ? `<section class="audit"><div class="wrap"><span class="kicker">What I noticed</span>
<h2>Homeowners love you on Google, but there's nowhere to go.</h2>
<p class="sub">${d.reviews && d.rating ? `${c} has <b>${d.reviews} reviews averaging ${d.rating.toFixed(1)} stars</b>, but no website linked to your listing.` : `${c} has no website linked to your Google listing.`} People who find you can't see your services or request an estimate online.</p></div></section>`
      : "";
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><meta name="theme-color" content="#0f1621">
<title>${c}: your website audit · ${esc(d.brand.name)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Inter+Tight:wght@700;800&display=swap" rel="stylesheet">
<style>
:root{--ink:#0f1621;--ink2:#3b4452;--muted:#6b7380;--line:#e7e9ee;--soft:#f5f6f8;--accent:${esc(d.brand.colors.accent)};--night:${esc(d.brand.colors.primary)};--bad:#dc2626}
*{box-sizing:border-box}body{margin:0;font:16.5px/1.65 Inter,system-ui,sans-serif;color:var(--ink);background:#fff;-webkit-font-smoothing:antialiased}
h1,h2,h3{font-family:"Inter Tight",Inter,sans-serif;letter-spacing:-.025em;line-height:1.08;margin:0}
.wrap{max-width:1040px;margin:0 auto;padding:0 22px}
.top{background:var(--night);color:#fff}.top .wrap{display:flex;align-items:center;gap:12px;min-height:64px;font:700 18px "Inter Tight",sans-serif}
.logo{width:34px;height:34px;border-radius:10px;background:var(--accent);display:grid;place-items:center}
.logo svg{width:20px;height:20px;fill:none;stroke:#fff;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
.hero{background:var(--night);color:#fff;padding:36px 0 64px}
.hero .wrap{display:grid;grid-template-columns:1.1fr .9fr;gap:48px;align-items:center}
.hi{color:#ffb38a;font-weight:600;margin:0 0 10px}
.hero h1{font-size:clamp(34px,5.6vw,56px);margin:0 0 16px}.hero p{color:rgba(255,255,255,.78);font-size:18px;margin:0 0 26px}
.kicker{display:inline-flex;align-items:center;gap:10px;font-size:13px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--accent)}
.kicker::before{content:"";width:24px;height:2px;background:currentColor}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:16px 24px;border-radius:999px;border:0;background:var(--accent);color:#fff;font:600 17px Inter,sans-serif;text-decoration:none;cursor:pointer}
.phone{position:relative;justify-self:center;width:min(300px,78vw);border-radius:42px;background:#0b0f17;padding:12px;box-shadow:0 30px 70px rgba(0,0,0,.45),inset 0 0 0 2px #2a3240}
/* The screen is exactly the screenshot's shape (iPhone 13 viewport 390x664), so nothing is ever cropped; a small radius keeps corner text visible. */
.phone .scr{position:relative;width:100%;aspect-ratio:390/664;border-radius:22px;overflow:hidden;background:#1b2533}
.phone{display:block}.phone img{width:100%;height:100%;object-fit:cover;object-position:top center}
.vs h2{font-size:clamp(30px,4.4vw,46px);margin:14px 0 30px}.pair{display:flex;align-items:center;justify-content:center;gap:28px;flex-wrap:wrap}
.pair figure{margin:0;text-align:center}.pair figcaption{margin-top:14px;font-weight:600;color:var(--ink2)}
.phone.sm{width:min(250px,40vw)}.phone.new{box-shadow:0 30px 70px rgba(0,0,0,.35),0 0 18px 4px rgba(245,190,60,.55);animation:glow 2.6s ease-in-out infinite}
@keyframes glow{0%,100%{box-shadow:0 30px 70px rgba(0,0,0,.35),0 0 14px 3px rgba(245,190,60,.45)}50%{box-shadow:0 30px 70px rgba(0,0,0,.35),0 0 36px 10px rgba(255,205,80,.85)}}
@media (prefers-reduced-motion:reduce){.phone.new{animation:none}}
.arrow{font:800 40px "Inter Tight",sans-serif;color:var(--accent)}.alt{background:var(--soft);border-radius:22px;padding:30px}.alt p{margin:14px 0 0;color:var(--ink2);text-align:center}
@media (max-width:600px){.phone.sm{width:42vw;border-radius:26px;padding:7px}.phone.sm .scr{border-radius:16px}.pair{gap:10px;flex-wrap:nowrap}.arrow{font-size:26px}}
.lock{position:absolute;inset:0;display:grid;place-content:center;gap:10px;text-align:center;color:#fff;background:linear-gradient(180deg,rgba(15,22,33,.15),rgba(15,22,33,.65));padding:20px}
.lock b{font:800 22px/1.15 "Inter Tight",sans-serif}.lock span{font-size:14px;color:rgba(255,255,255,.85)}
.lock i{width:48px;height:48px;border-radius:50%;background:var(--accent);display:grid;place-items:center;margin:0 auto}
.lock i svg{width:22px;height:22px;fill:none;stroke:#fff;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
section{padding:72px 0}.audit{background:var(--soft)}
.audit h2{font-size:clamp(30px,4.4vw,46px);margin:14px 0 10px}.sub{color:var(--ink2);font-size:18px;max-width:40em;margin:0 0 36px}
.finds{display:grid;gap:22px}
.ph-h{font-size:20px;margin:0 0 14px}.pages{display:flex;gap:14px;overflow-x:auto;padding:4px 2px 18px;margin:0 0 26px;scroll-snap-type:x mandatory}
.pages figure{margin:0;flex:none;width:150px;scroll-snap-align:start;text-align:center}.pages figcaption{font-size:13px;color:var(--ink2);margin-top:8px;text-transform:capitalize}
.pg{border-radius:16px;overflow:hidden;border:6px solid #0b0f17;aspect-ratio:390/664;background:var(--soft)}.pg img{width:100%;height:100%;object-fit:cover;object-position:top;display:block}
.find{display:grid;grid-template-columns:260px 1fr;gap:28px;align-items:center;background:#fff;border:1px solid var(--line);border-radius:20px;padding:22px}
.shot{border-radius:14px;overflow:hidden;border:1px solid var(--line);aspect-ratio:9/12;background:var(--soft);position:relative}
.shot.fixed{margin:0;aspect-ratio:auto;max-height:420px;border:3px solid #16a34a}.shot.fixed img{height:auto;max-height:380px;object-position:top}
.shot.fixed figcaption{position:absolute;left:8px;bottom:8px;background:#16a34a;color:#fff;font:700 13px Inter,sans-serif;padding:5px 10px;border-radius:999px}
.find.nofix{grid-template-columns:1fr}.find:has(.pair.two){grid-template-columns:400px 1fr}
.find .pair{display:grid;gap:10px}.find .pair.two{grid-template-columns:1fr 1fr}.find .pair .shot{margin:0;aspect-ratio:9/14;max-height:none}.find .pair .shot img{height:100%;max-height:none}
.shot.now{border:3px solid #dc2626}.shot.now figcaption{position:absolute;left:8px;bottom:8px;background:#dc2626;color:#fff;font:700 13px Inter,sans-serif;padding:5px 10px;border-radius:999px}
@media (max-width:860px){.find:has(.pair.two){grid-template-columns:1fr}.pair .shot{aspect-ratio:9/13}}
.shot img{width:100%;height:100%;object-fit:cover;object-position:top;display:block}
.num{font:800 15px "Inter Tight",sans-serif;color:var(--bad);letter-spacing:.06em}
.find h3{font-size:24px;margin:6px 0 8px}.find p{margin:0 0 8px;color:var(--ink2)}.find small{color:var(--muted)}
.speed h2{font-size:clamp(30px,4.4vw,46px);margin:14px 0 10px}
.meters{display:flex;align-items:center;justify-content:center;gap:34px;flex-wrap:nowrap;margin:8px 0 18px}
@media (max-width:600px){.meters{gap:8px}.gauge.big svg{width:130px;height:130px}.meters .arrow{font-size:24px}.gauge figcaption{font-size:14px}}
.gauge{margin:0;text-align:center}.gauge svg{width:150px;height:150px;display:block;margin:0 auto}.gauge.big svg{width:170px;height:170px}
.gauge .bg{fill:var(--gfill);stroke:var(--gtrack);stroke-width:9}.gauge .fg{fill:none;stroke:var(--gc);stroke-width:9;stroke-linecap:round}
.gauge text{font:800 40px "Inter Tight",Inter,sans-serif;fill:var(--gc)}.gauge figcaption{margin-top:10px;font-weight:600;color:var(--ink2)}
.poor{--gc:#e5322d;--gfill:#fff1f0;--gtrack:#fcd9d7}.ok{--gc:#d97706;--gfill:#fff7e6;--gtrack:#fde7bf}.good{--gc:#0c8a4a;--gfill:#e9f9ef;--gtrack:#c6efd5}
.legend{display:flex;justify-content:center;gap:18px;flex-wrap:wrap;font-size:14px;color:var(--ink2);margin:0 0 26px}
.legend i,.metrics i{display:inline-block;width:10px;height:10px;border-radius:50%;background:var(--gc);margin-right:7px;vertical-align:1px}
.metrics{width:100%;max-width:560px;margin:0 auto;border-collapse:collapse;background:#fff;border:1px solid var(--line);border-radius:16px;overflow:hidden}
.metrics caption{caption-side:top;text-align:left;font-size:14px;color:var(--muted);padding:0 0 8px}
.metrics td{padding:12px 16px;border-top:1px solid var(--line)}.metrics tr:first-child td{border-top:0}.metrics td+td{text-align:right;font-weight:700;color:var(--gc,var(--ink));white-space:nowrap}
.sub3{font-size:18px;text-align:center;margin:30px 0 6px}.meters.small .gauge svg{width:110px;height:110px}.meters.small{gap:22px;flex-wrap:wrap}
.shield{width:110px;height:110px;border-radius:50%;display:grid;place-items:center;font:800 44px Inter,sans-serif;color:var(--gc);background:var(--gfill);border:9px solid var(--gtrack);margin:0 auto;box-sizing:border-box}
.revs{max-width:620px;margin:0 auto}.rv{display:grid;grid-template-columns:minmax(120px,38%) 1fr 70px;gap:10px;align-items:center;padding:7px 0;font-size:15px}
.rv .bar{height:14px;border-radius:9px;background:#cbd5e1}.rv.you .bar{background:var(--bad)}.rv.you{font-weight:700}.rv .n{text-align:right;font-variant-numeric:tabular-nums}
.src{text-align:center;font-size:14px;color:var(--muted);margin-top:16px}.src a{color:var(--ink2)}
.faq{background:#fff}.faq h2{font-size:clamp(30px,4.4vw,46px);margin:14px 0 22px}.qa{max-width:760px}
.qa details{border-bottom:1px solid var(--line);padding:16px 0}.qa summary{font:700 18px "Inter Tight",Inter,sans-serif;cursor:pointer;list-style:none;display:flex;justify-content:space-between;gap:12px}
.qa summary::after{content:"+";color:var(--accent);font-size:24px;line-height:1}.qa details[open] summary::after{content:"–"}.qa p{color:var(--ink2);margin:10px 0 0}
.cta-ph{display:none}@media (min-width:861px){.cta .wrap{grid-template-columns:auto 1fr 1fr!important}.cta-ph{display:block;width:230px}}
.cta .wrap{display:grid;grid-template-columns:1fr 1fr;gap:48px;align-items:center}
.cta h2{font-size:clamp(30px,4.4vw,46px);margin:14px 0 14px}.cta p{color:var(--ink2);font-size:18px}
form{background:var(--night);color:#fff;border-radius:22px;padding:30px;display:grid;gap:14px}
form label.f{font-weight:600}form input[type=tel]{font:500 20px Inter,sans-serif;padding:16px 18px;border-radius:14px;border:1.5px solid #334155;background:#0b1220;color:#fff;width:100%}
form input[type=tel]:focus{outline:2px solid var(--accent);border-color:transparent}
.consent{display:grid;grid-template-columns:22px 1fr;gap:10px;font-size:13px;line-height:1.5;color:rgba(255,255,255,.75)}
.consent input{width:20px;height:20px;margin:2px 0 0;accent-color:var(--accent)}
.err{background:#fee2e2;color:#991b1b;border-radius:10px;padding:10px 14px;font-weight:600;font-size:15px}
.me{display:flex;gap:14px;align-items:center;margin-top:24px;color:var(--ink2)}
.trial{margin:12px 0 0;font-size:15px;color:#ffd9c7;font-weight:600}
.me .av{flex:none;width:56px;height:56px;border-radius:50%;object-fit:cover;box-shadow:0 0 0 3px #fff,0 4px 14px rgba(0,0,0,.15)}
.me i{flex:none;width:46px;height:46px;border-radius:50%;background:var(--night);color:#fff;display:grid;place-items:center;font:700 18px "Inter Tight",sans-serif;font-style:normal}
footer{padding:30px 0 100px;text-align:center;color:var(--muted);font-size:13.5px;border-top:1px solid var(--line)}
.sticky{position:fixed;left:12px;right:12px;bottom:12px;z-index:9;display:none;opacity:0;transform:translateY(130%);pointer-events:none;transition:opacity .25s,transform .25s}.sticky.on{opacity:1;transform:none;pointer-events:auto}
.sticky .btn{width:100%;box-shadow:0 10px 30px rgba(0,0,0,.3)}
.verdict{padding:0;margin-top:-34px;position:relative;z-index:2}.vcard{display:grid;grid-template-columns:1fr auto 1fr;gap:18px;align-items:stretch;background:#fff;border-radius:22px;padding:22px;box-shadow:0 20px 50px rgba(15,22,33,.12)}
.vside{border-radius:16px;padding:16px 18px}.vside.today{background:#fef2f2}.vside.new{background:#f0fdf4}.vlabel{font:600 12px Inter,sans-serif;text-transform:uppercase;letter-spacing:.06em;color:#6b7280}
.vside b{display:block;font:800 24px "Inter Tight",Inter,sans-serif;margin:4px 0 8px}.today b{color:#b91c1c}.new b{color:#15803d}.vside ul{margin:0;padding-left:18px;color:#374151;font-size:15px}.vside li{margin:3px 0}
.varrow{align-self:center;font-size:26px;color:#9ca3af}@media (max-width:760px){.vcard{grid-template-columns:1fr}.varrow{transform:rotate(90deg);justify-self:center}.verdict{margin-top:-20px}}
.solve{color:#166534;background:#f0fdf4;border-left:3px solid #16a34a;padding:8px 12px;border-radius:0 8px 8px 0}
.solve-box{max-width:720px;margin:0 auto 18px;color:#166534;background:#f0fdf4;border-radius:12px;padding:12px 16px;text-align:left}
.gap{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px;max-width:820px;margin:0 auto;text-align:left}
.gap>div,.vals>div{background:#fff;border:1px solid #e5e7eb;border-radius:16px;padding:18px 20px}.gap b,.vals b{display:block;font-size:17px;margin:8px 0 4px}.gap p,.vals p{margin:0;color:#4b5563;font-size:15px}
.tag{display:inline-block;font:600 12px Inter,sans-serif;padding:3px 10px;border-radius:999px}.tag.inc{background:#dcfce7;color:#166534}.tag.soon{background:#fef3c7;color:#92400e}
.value{background:#f8fafc}.value h2{font-size:clamp(30px,4.4vw,46px);margin:14px 0 10px}.vals{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px;margin:22px 0}
.addon{background:#fff;border:1px dashed #d1d5db;border-radius:16px;padding:16px 20px}.addon p{margin:8px 0 0;color:#4b5563}
@media (max-width:860px){.hero .wrap,.cta .wrap{grid-template-columns:1fr}.find{grid-template-columns:1fr}.shot{aspect-ratio:4/3}.sticky{display:block}section{padding:56px 0}}
${d.variant === "guided" ? GUIDED_CSS : ""}</style></head><body>
<div class="top"><div class="wrap"><span class="logo"><svg viewBox="0 0 24 24"><path d="M3 12l9-8 9 8"/><path d="M6 10.5V20h12v-9.5"/></svg></span>${esc(d.brand.name)}</div></div>
<div class="hero"><div class="wrap"><div>
<p class="hi">${hi}</p>
<h1>I built ${c} a new website.</h1>
<p>${d.template === "website_audit" ? "Below is a short audit of your current site, and the new one I built to fix it." : "It's built from your public business info and ready to see."}</p>
<a class="btn" href="${previewHref}">See your new website</a>${d.offer === "trial" ? `<p class="trial">First month free · then $120/month · cancel anytime</p>` : ""}</div>
<a class="phone" href="${previewHref}"><div class="scr">${d.hasThumb ? `<img class="clear" src="/s/${d.token}/thumb.jpg?v=${d.thumbV ?? ""}" alt="Your new website">` : ""}</div></a>
</div></div>
${d.variant === "guided"
  ? `${guidedSections(d, c, compare)}${audit || d.speed?.theirs ? `<details class="full"><summary>See the full audit of your current site</summary>${audit}${speedSection(d, c)}</details>` : ""}`
  : `${verdictCard(d, c)}
${compare}
${audit}
${speedSection(d, c)}
${reviewsSection(d, c)}`}
${d.gscore ? scoreSection(d.gscore.token, d.gscore.report, displayName(d.company)) : ""}
${valueSection(d)}
${faqSection(d)}
<section class="cta" id="get"><div class="wrap">${d.hasThumb ? `<a class="phone cta-ph" href="${previewHref}"><div class="scr"><img src="/s/${d.token}/thumb.jpg?v=${d.thumbV ?? ""}" alt="Your new website" loading="lazy"></div></a>` : ""}<div>
<span class="kicker">See your new site</span><h2>${smsLive ? "Get the preview on your phone." : "Your new site is ready."}</h2>
<p>${smsLive ? "I'll text you the link in a few seconds. You can ask me anything about it by text. No obligation." : "Take a look. If you like it, it can go live on your domain. No obligation."}</p>
<div class="me"><img class="av" src="/assets/persona/cole-avatar.jpg" alt="${esc(SENDER_NAME)}" width="56" height="56"><span><b>${esc(SENDER_NAME)}, ${esc(d.brand.name)}</b><br>I build websites just for ${who}.</span></div></div>
${smsLive ? "" : `<div class="alt"><a class="btn" href="${previewHref}" style="width:100%">See your new website</a><p>Questions? Just reply to my email.</p></div>`}
${smsLive ? `<form method="post" action="/s/${d.token}/optin">
${state.error ? `<div class="err">${esc(state.error)}</div>` : ""}
<label class="f" for="ph">Your cell number</label>
<input id="ph" name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="(509) 555-0123" required value="${esc(state.phone ?? "")}">
<label class="consent"><input type="checkbox" name="consent" value="yes" required><span>${esc(consentText(d.brand.name))}</span></label>
<button class="btn" type="submit">Text me the preview</button>
</form>` : ""}</div></section>
${d.variant === "guided" ? sourcesFooter() : ""}<footer>${esc(d.brand.name)} · ${esc(d.brand.tagline)}<br>You're seeing this because we built a website preview for ${c}. Not interested? Just ignore it.</footer>
<div class="sticky"><a class="btn" href="${smsLive ? "#get" : previewHref}">${smsLive ? "Text me the preview" : "See your new website"}</a></div>
<script>(function(){var b=document.querySelector(".sticky"),h=document.querySelector(".hero");if(!b||!h||!("IntersectionObserver" in window))return;
var vis={};var io=new IntersectionObserver(function(es){es.forEach(function(x){vis[x.target===h?"h":"c"]=x.isIntersecting;});b.classList.toggle("on",!vis.h&&!vis.c);});
io.observe(h);var c=document.getElementById("get");if(c)io.observe(c);})();</script>
</body></html>`;
}

/** The 5-second version at the top: what's wrong today, and that the new site fixes it. Real findings and Google's test only. */
function verdictCard(d: OptinData, c: string) {
  if (d.template !== "website_audit" || !d.findings.length) return "";
  const t = d.speed?.theirs, o = d.speed?.ours;
  const items = d.findings.slice(0, 3).map((f) => f.title);
  if (t && t.score < 50) items.unshift(`Slow on phones: ${t.score}/100 on Google's speed test`);
  const n = d.findings.length + (t && t.score < 50 ? 1 : 0);
  return `<section class="verdict"><div class="wrap"><div class="vcard">
<div class="vside today"><span class="vlabel">${c} today</span><b>${n} problem${n === 1 ? "" : "s"} found</b><ul>${items.slice(0, 3).map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>
<div class="varrow" aria-hidden="true">→</div>
<div class="vside new"><span class="vlabel">Your new site</span><b>Fixes ${n === 1 ? "it" : n === 2 ? "both" : `all ${n}`}</b><ul>${o ? `<li>${o.score}/100 on the same Google speed test</li>` : ""}<li>Tap-to-call and an estimate form on every page</li><li>Already built. See it below.</li></ul></div>
</div></div></section>`;
}

/** "How you compare on Google": review counts of the busiest businesses in the same trade and town. Real Google numbers only. */
function reviewsSection(d: OptinData, c: string) {
  const top = (d.competitors ?? []).filter((x) => x.reviews > (d.reviews ?? 0));
  if (top.length < 2 || !d.city) return "";
  const rows = [...top, { name: displayName(d.company), reviews: d.reviews ?? 0, rating: d.rating, you: true } as any];
  const max = Math.max(...rows.map((r) => r.reviews), 1);
  const avg = Math.round(top.reduce((a, r) => a + r.reviews, 0) / top.length);
  return `<section class="speed"><div class="wrap"><span class="kicker">On Google</span><h2>How ${c} compares in ${esc(d.city)}</h2>
<p class="sub">The busiest ${esc(d.niche === "roofing" ? "roofers" : "businesses")} near you average <b>${avg.toLocaleString("en-US")} Google reviews</b>. You have ${(d.reviews ?? 0).toLocaleString("en-US")}. Reviews are the first thing homeowners compare, and your new site shows yours front and center.</p>
<div class="revs">${rows.map((r: any) => `<div class="rv${r.you ? " you" : ""}"><span>${esc(r.you ? `${r.name} (you)` : r.name)}</span><span class="bar" style="width:${Math.max(4, Math.round(r.reviews / max * 100))}%"></span><span class="n">${r.reviews.toLocaleString("en-US")}</span></div>`).join("")}</div>
<p class="src">Counts from Google Maps when we checked.</p>
<h3 class="sub3">How we help you close the gap</h3>
<div class="gap"><div><span class="tag inc">Included</span><b>Your reviews, front and center</b><p>Your new site shows your star rating and best Google reviews, so visitors trust you before they call.</p></div>
<div><span class="tag soon">Add-on · starts January 2027</span><b>Automatic review requests</b><p>Upload your past customers once and each gets a friendly request with a direct link to your Google review page, plus one reminder. After each new job, one tap asks again. Part of the $100/month add-on with missed-call texting. Pre-order now.</p></div></div>
</div></section>`;
}

/** What $120/month buys, each item tied to the problem it solves. Only things the product does today; the add-on is labelled as a pre-order. */
function valueSection(d: OptinData) {
  const items: [string, string][] = [
    ["A site built to get calls", "Tap-to-call button and an estimate form on every page, designed for phones first."],
    ["Every lead, in one place", "Estimate requests go straight to your email and your leads dashboard. Nothing gets lost."],
    ["Fast, secure hosting", "Hosting, HTTPS and updates are handled. No plugins to patch, no surprise bills."],
    ["Unlimited small edits", "Ask in plain words (\"add metal roofing\", \"new hours\") and it's done."],
    ["A free .com domain", "Or connect the one you already own. Either way it's yours."],
    ["Yours to keep", "No contract. Cancel anytime and download your whole site."],
  ];
  return `<section class="value"><div class="wrap"><span class="kicker">What you get</span><h2>Everything for $120/month.</h2>
<p class="sub">$0 upfront${d.offer === "trial" ? ", first month free" : ""}, cancel anytime. ${d.niche === "roofing" ? "One extra roofing job a year more than covers it." : "One extra job a year more than covers it."}</p>
<div class="vals">${items.map(([h, t]) => `<div><b>${esc(h)}</b><p>${esc(t)}</p></div>`).join("")}</div>
<div class="addon"><span class="tag soon">Optional add-on · $100/month · starts January 2027</span><p><b>Missed-call texting + automatic review requests.</b> When you miss a call, the caller gets a text right away so the job doesn't go to someone else. And your past and new customers get asked for a Google review automatically. Pre-order now; nothing is charged until it starts.</p></div>
</div></section>`;
}

/** Straight answers to what careful owners ask before paying (owner decision 2026-12-03). Only true statements. */
function faqSection(d: OptinData) {
  const trial = d.offer === "trial";
  const qa: [string, string][] = [
    ["How long have you been in business?", `Our team has been building websites for decades. Roofline is our service built just for ${nichePlural[d.niche] ?? "local businesses"}, which is why there's no setup fee and you can cancel anytime: you can judge us by the site we already built for you.`],
    ["Can you show me other sites you've built, or references?", `We'd rather show you yours: it's already built and ready to look through. As customers agree to share their sites, we'll list them here.`],
    ["Will I own my website and domain?", `Yes. Your domain is yours, and so is your website: your words, photos, logo and the site itself. You can download your complete site anytime from your dashboard.`],
    ["What does it cost, upfront and monthly?", `$0 upfront. ${trial ? "Your first month is free, then $120/month." : "$120/month."} Cancel anytime. Included: hosting, security (HTTPS), unlimited small edits, your leads dashboard, and a free .com domain.`],
    ["If I leave, can I take my website to another host?", `Yes. Download your full site as one file that works with any web host, and we'll transfer your domain to you. No fees, no hoops.`],
    ["How do I make changes?", `Ask in your dashboard in plain words ("add metal roofing", "update our hours") or just reply to my email. Unlimited small edits are included. Bigger projects, like new pages, are quoted first.`],
  ];
  return `<section class="faq"><div class="wrap"><span class="kicker">Questions</span><h2>Straight answers</h2>
<div class="qa">${qa.map(([q, a], i) => `<details${i === 0 ? " open" : ""}><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("")}</div></div></section>`;
}
