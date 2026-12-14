import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { NicheConfig } from "../niches/schema.js";
import { BuildBrief } from "./brief.js";
import { photoById, photoUrl, pickAny, pickPhoto, serviceTag, type Photo } from "./photos.js";
import { MIN_RATING_FOR_REVIEWS, type LiveReviews } from "./reviews.js";
import { words } from "../niches/words.js";
import { accentPalette, displayName } from "./branding.js";
import { chooseDesign, factHeadlines, styleVariant, STYLE_COUNT, LAYOUTS, FONT_PAIRS, FALLBACK_ACCENTS, ALL_FONTS, fontsFor } from "./design.js";
import type { Look, LookOpts } from "./looks.js";

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const STAR = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 1.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L10 14.9l-5.2 2.7 1-5.8L1.6 7.7l5.8-.8z"/></svg>`;
const stars = (n: number) => `<span class="stars" aria-label="${n} out of 5 stars">${STAR.repeat(Math.round(n))}</span>`;
const CHECK = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;
const PHONE = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>`;

export interface RenderOptions {
  purchaseUrl: string;
  live?: LiveReviews | null; // live Google reviews, never stored
  niche?: string;            // selects wording + photo library (default roofing)
  leadUrl?: string;
  collectText?: Record<string, string>; // filled with every editable text key -> current text
  offer?: "standard" | "trial"; // preview only: pilot offer test ("first month free")
  siteUrl?: string;          // live: public address of the site (canonical, sitemap, structured data)
  servicePage?: string;      // live: render the page for this service slug
  style?: number;            // preview style being viewed (0..STYLE_COUNT-1); live sites use the purchased style
  look?: LookOpts;           // no-repeat rule: locked look of a purchased site, or what nearby sold sites use
  collectLook?: (l: Look) => void; // filled with the look actually rendered (used to lock it at purchase)
  bare?: boolean;            // preview without the Roofline sales strip (Readypin design picker)
  styleUrl?: (k: number) => string; // preview only: link for style k          // LIVE site only: forms post here; omitted for previews (forms disabled)
}

/**
 * "Ridge" premium one-page roofing site. Complete sections; every statement is
 * either a verified fact from the brief or a general statement that makes no claim.
 * Photos come from the licensed Roofline library and are never captioned as the
 * roofer's own work. Preview safeguards: noindex, preview-only form, purchase bar.
 */
export function renderRidge(input: import("./brief.js").BuildBriefInput, brand: NicheConfig["brand"], opts: RenderOptions): string {
  const b = BuildBrief.parse(input);
  const niche = opts.niche ?? "roofing";
  const W = words(niche), T = W.trade[0]!.toUpperCase() + W.trade.slice(1);
  const shown = displayName(b.businessName);
  const name = esc(shown);
  const seedD = b.placeId ?? b.businessName;
  const D0 = chooseDesign(seedD, W.site.heroHeadlines ?? [W.site.heroHeadline],
    factHeadlines({ rating: input.rating ?? null, count: input.reviewCount ?? null, city: b.city ? b.city.split(",")[0]! : null,
      licensedSince: b.license?.since ?? null, state: b.license ? "Washington" : null,
      years: b.facts?.years ?? null, founded: b.facts?.founded ?? null, trade: W.trade, cityFull: b.city ?? null }, W.one));
  const styleNow = opts.style ?? (b as any).style ?? 0;
  let D = styleVariant(D0, styleNow);
  const LK = opts.look?.locked, AV = opts.look?.avoid;
  if (LK) {
    const lay = LAYOUTS.find((x) => x === LK.layout), f = ALL_FONTS.find((x) => x.head === LK.font);
    D = { ...D, layout: lay ?? D.layout, fonts: f ?? D.fonts, accent: LK.accent,
      heroTag: (lay ?? D.layout) === "light" || (lay ?? D.layout) === "split" ? D.heroTag : "hero" };
  } else if (AV) {
    // First layout + font pairing (starting from this style) that no purchased site nearby uses.
    const li = LAYOUTS.indexOf(D.layout), fi = FONT_PAIRS.indexOf(D.fonts);
    outer: for (let i = 0; i < LAYOUTS.length; i++) for (let j = 0; j < FONT_PAIRS.length; j++) {
      const layout = LAYOUTS[(li + i) % LAYOUTS.length]!, fonts = FONT_PAIRS[(fi + j) % FONT_PAIRS.length]!;
      if (!AV.combos.includes(`${layout}|${fontsFor(layout, fonts).head}`)) {
        D = { ...D, layout, fonts, heroTag: layout === "light" || layout === "split" ? D.heroTag : "hero" }; break outer;
      }
    }
    if (AV.accents.includes(D.accent)) {
      const k = FALLBACK_ACCENTS.indexOf(D.accent);
      const alt = FALLBACK_ACCENTS.map((_, i) => FALLBACK_ACCENTS[(k + 1 + i) % FALLBACK_ACCENTS.length]!).find((a) => !AV.accents.includes(a));
      if (alt) D = { ...D, accent: alt };
    }
  }
  D = { ...D, fonts: fontsFor(D.layout, D.fonts) };
  const pal = accentPalette(LK ? LK.accent : b.branding?.accent ?? D.accent);
  const GENERIC = /^(roofing|roofers?|roof|construction|exteriors?|contracting|contractors?|company|services?|and|&|the|of|llc|inc|co)$/i;
  const initials = (shown.split(/\s+/).filter((w) => !GENERIC.test(w))[0] ?? shown).replace(/[^A-Za-z0-9]/g, "").slice(0, 3).toUpperCase() || "R";
  void initials;
  // Customer-uploaded logo when they gave us one; otherwise their name in clean type.
  const logoHtml = b.logoUrl
    ? `<a class="logo has-img" href="#top"><img src="${esc(b.logoUrl)}" alt="${name}"></a>`
    : `<a class="logo wm" href="#top"><span>${name}</span></a>`;
  const tel = b.phoneE164 ? `tel:${b.phoneE164}` : null;
  const phone = esc(b.phone ?? "");
  const city = b.city ? esc(b.city) : null;
  const cityShort = b.city ? esc(b.city.split(",")[0]!) : null;
  const rating = opts.live?.rating ?? b.rating;
  const count = opts.live?.count ?? b.reviewCount;
  const showReviews = !!rating && rating >= MIN_RATING_FOR_REVIEWS && !!count;
  const mapsUrl = opts.live?.mapsUrl ?? b.googleMapsUrl;
  const lic = b.license;
  const licWords = lic ? ["Licensed", lic.bonded ? "bonded" : null, lic.insured ? "insured" : null].filter(Boolean).join(", ").replace(/, ([^,]*)$/, " & $1") : null;

  const seed = b.placeId ?? b.businessName;
  const used = new Set<string>(AV?.photos ?? []);
  // A purchased site keeps its exact photos, slot by slot.
  let slot = 0;
  const lockedAt = () => { const id = LK?.photos[slot++]; return id ? photoById(id, niche) : null; };
  // The customer's own photos come first, in the order they uploaded them; then the stock library.
  const own: Photo[] = (b.customPhotos ?? []).map((u, i) => ({ id: `own:${i}`, tag: "own", alt: null, raw: `${u}?v=1`, author: "", authorUrl: "", page: "" }));
  const take = (tag: string) => {
    const mine = own.find((p) => !used.has(p.id));
    const fixed = lockedAt();
    const p = mine ?? fixed ?? pickPhoto(tag, seed, used, niche) ?? pickPhoto("shingles", seed, used, niche) ?? pickAny(seed, used, niche);
    if (p) used.add(p.id); return p;
  };
  // The top background changes only when the customer asked for a specific photo there.
  const heroOwn: Photo | null = b.heroPhoto ? { id: "own:hero", tag: "own", alt: null, raw: `${b.heroPhoto}?v=1`, author: "", authorUrl: "", page: "" } : null;
  const hero = heroOwn ? (lockedAt(), heroOwn) : (() => { const p = lockedAt() ?? pickPhoto(D.heroTag, seed, used, niche) ?? pickAny(seed, used, niche); if (p) used.add(p.id); return p; })();
  const about = take("home");
  const ctaBg = take("shingles");
  const svc = b.services.slice(0, 6).map((s) => ({ s, p: take(serviceTag(s)) }));
  const credits = [hero, about, ctaBg, ...svc.map((x) => x.p)].filter((p): p is Photo => !!p);
  opts.collectLook?.({ layout: D.layout, font: D.fonts.head, accent: b.branding?.accent ?? D.accent,
    photos: [hero, about, ctaBg, ...svc.map((x) => x.p)].map((p) => (p && !p.id.startsWith("own:") ? p.id : "")) });
  const img = (p: Photo | null, w: number, h: number, cls = "", lazy = true) => p
    ? `<img class="${cls}" src="${esc(photoUrl(p, w, h))}" srcset="${esc(photoUrl(p, Math.round(w / 2), Math.round(h / 2)))} ${Math.round(w / 2)}w, ${esc(photoUrl(p, w, h))} ${w}w" sizes="(max-width: 700px) 100vw, ${w}px" alt=""${lazy ? ` loading="lazy"` : ` fetchpriority="high"`} decoding="async">`
    : "";

  const stats: [string, string][] = [];
  if (showReviews) stats.push([rating!.toFixed(1), `Google rating`], [String(count), `Google reviews`]);
  if (lic?.since) stats.push([String(lic.since), "WA licensed since"]);
  if (lic && !lic.since) stats.push(["WA", "Licensed contractor"]);
  if (cityShort) stats.push([cityShort, W.site.statLabel]);

  const secs = b.sections;
  // Customer-editable wording: every keyed string can be replaced from the dashboard (plain text only).
  const tx: Record<string, string> = (b as any).text ?? {};
  const E = (key: string, defHtml: string, plain?: string) => {
    if (opts.collectText) opts.collectText[key] = tx[key] ?? (plain ?? defHtml.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"'));
    return key in tx ? esc(tx[key]!) : defHtml;
  };
  const HL = b.facts?.highlights ?? [];
  const has247 = HL.some((h) => /24\s*\/\s*7|24 hours|emergency/i.test(h));
  const hasFinancing = HL.some((h) => /financ/i.test(h));
  const certs = HL.filter((h) => /certif|warrant|family|veteran|locally owned|accredited|a\+/i.test(h) && !/licen[sc]/i.test(h)).slice(0, 2);
  const chips: string[] = [];
  if (showReviews) chips.push(`<span class="chip g"><b>${rating!.toFixed(1)}</b> ${stars(rating!)} <span>${count} Google reviews</span></span>`);
  if (lic) chips.push(`<span class="chip">${CHECK}${esc(licWords ?? "Licensed")}</span>`);
  if (b.facts?.years) chips.push(`<span class="chip">${CHECK}${b.facts.years}+ years</span>`);
  else if (b.facts?.founded) chips.push(`<span class="chip">${CHECK}Since ${b.facts.founded}</span>`);
  for (const c of certs) chips.push(`<span class="chip">${CHECK}${esc(c)}</span>`);
  const K = W.site.kind ?? "estimate";
  const quoteSvcs = K === "estimate" ? [...b.services.slice(0, 5), "Something else"] : K === "tour" ? ["Schedule a visit", "A question"] : ["A question", "Something else"];
  // "Free" only when the business itself says so on its own site.
  const freeEst = HL.some((h) => /free (estimate|quote|inspection)/i.test(h)) || (b.services ?? []).some((x) => /free/i.test(x));
  const live = !!opts.leadUrl;
  const formAttrs = (noteSel: string) => live ? `data-lead="${esc(opts.leadUrl!)}"`
    : `data-preview="true" onsubmit="event.preventDefault();this.querySelector('${noteSel}').textContent='Preview: this form becomes active when the site goes live. Please call for now.'"`;
  const trap = live ? `<input name="company" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px"><input type="hidden" name="ts" value="">` : "";
  // Same wording as leadConsent() (stored with each lead as proof of what the person agreed to).
  const consent = live ? `<p class="qnote">By sending this, you agree that ${name} may call or text you about your request and your job, including one request to review ${name} after the work is done. Reply STOP to opt out of texts. We don't share your information.</p>` : "";
  const quoteCard = `<form id="quote" class="quote" ${formAttrs(".qnote")}>${trap}
<h3>${K === "tour" ? "Schedule a visit" : K === "visit" ? "Send us a message" : freeEst ? "Get a free estimate" : "Request an estimate"}</h3><p class="qs">${K === "estimate" ? "What do you need?" : "What's this about?"}</p>
<div class="opts">${quoteSvcs.map((x, i) => `<label><input type="radio" name="service" value="${esc(x)}"${i === 0 ? " checked" : ""}><span>${esc(x)}</span></label>`).join("")}</div>
<input name="name" placeholder="Your name" autocomplete="name" aria-label="Your name">
<input name="phone" placeholder="Phone" autocomplete="tel" inputmode="tel" aria-label="Phone">
${K === "estimate" ? `<input name="zip" placeholder="ZIP code" autocomplete="postal-code" inputmode="numeric" aria-label="ZIP code">` : ""}
<button class="btn" type="submit">${K === "tour" ? "Request a visit" : K === "visit" ? "Send message" : freeEst ? "Get my free estimate" : "Request my estimate"}</button>
${live ? consent : `<p class="qnote">Preview: this form becomes active when the site goes live.</p>`}</form>`;
  const why: string[] = [];
  if (showReviews) why.push(`Rated ${rating!.toFixed(1)} stars by ${count} customers on Google`);
  if (lic) why.push(`${licWords} · Washington license #${esc(lic.number)}`);
  if (lic?.since) why.push(`Licensed in Washington since ${lic.since}`);
  if (b.facts?.years) why.push(`${b.facts.years}+ years of experience`);
  else if (b.facts?.founded) why.push(`In business since ${b.facts.founded}`);
  // Their own license claims repeat the verified license line above; skip them when we have L&I data.
  for (const h of b.facts?.highlights ?? []) if (!(lic && /licen[sc]/i.test(h))) why.push(esc(h));
  if (city) why.push(`Based in ${city}`);
  why.push(K === "tour" ? "Visits welcome. Call to set up a time." : K === "visit" ? "Easy to find, easy to reach" : "Straight answers and a clear estimate before work starts");
  why.splice(7);

  const reviewCards = showReviews && opts.live?.reviews.length
    ? opts.live.reviews.slice(0, 3).map((r) => `<figure class="rev">${stars(r.rating)}<blockquote>“${esc(r.text.length > 300 ? r.text.slice(0, 297).trimEnd() + "…" : r.text)}”</blockquote>
<figcaption>${r.photo ? `<img src="${esc(r.photo)}" alt="" width="36" height="36" loading="lazy" referrerpolicy="no-referrer">` : `<span class="av">${esc(r.author.slice(0, 1))}</span>`}<span>${r.authorUrl ? `<a href="${esc(r.authorUrl)}" rel="noopener nofollow">${esc(r.author)}</a>` : esc(r.author)}<small>${esc(r.when)} · Google</small></span></figcaption></figure>`).join("")
    : "";

  const area = K !== "estimate" ? (b.serviceArea.length ? `Serving ${esc(b.serviceArea.join(", "))}.` : city ? `Find us in ${city}.` : "Call us for directions.") : b.serviceArea.length ? `Serving ${esc(b.serviceArea.join(", "))}.` : city ? `Based in ${city}. Call to confirm we cover your address.` : "Call to confirm we cover your address.";
  const mapQ = encodeURIComponent(`${b.businessName}${b.city ? ", " + b.city : ""}`);
  const hours = b.hours?.length ? `<ul class="hours">${b.hours.map((h) => {
    const [d, ...t] = h.split(": "); return `<li><span>${esc(d ?? "")}</span><span>${esc(t.join(": ").replace(/ | /g, " "))}</span></li>`; }).join("")}</ul>` : "";

  const faqs: [string, string][] = [
    ...(K === "estimate" ? [["How do I get an estimate?", tel ? `Call ${phone} or send a request with the form on this page.` : "Send a request with the form on this page."], ["Do you work in my area?", area]] as [string, string][]
      : K === "tour" ? [["Can I visit?", tel ? `Yes. Call ${phone} or send a message with the form on this page to set up a time.` : "Yes. Send a message with the form on this page to set up a time."], ["Where are you?", area]] as [string, string][]
      : [["How do I reach you?", tel ? `Call ${phone} or send a message with the form on this page.` : "Send a message with the form on this page."], ["Where are you?", area]] as [string, string][]),
    ...(lic ? [["Are you licensed?", `Yes. Washington contractor license #${esc(lic.number)}${lic.bonded && lic.insured ? ", bonded and insured" : ""}. You can verify it with Washington L&amp;I.`] as [string, string]] : []),
    ...(b.hours?.length ? [["When can I reach you?", "Our hours are listed on this page. Leave a message after hours and we'll get back to you."] as [string, string]] : []),
    ...(K === "estimate" ? [["What happens after I reach out?", "We'll talk through what you're seeing, take a look, and give you a clear estimate before any work starts."] as [string, string]] : []),
  ];

  // SEO/AEO: structured data search engines and AI assistants read (business card + FAQ answers).
  const sp = opts.servicePage ? (b as any).servicePages?.[opts.servicePage] as { name: string; intro: string; points: string[]; faq: { q: string; a: string }[] } | undefined : undefined;
  const plain = (s: string) => s.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"');
  const ld: any[] = [{
    "@context": "https://schema.org", "@type": niche === "roofing" ? "RoofingContractor" : "HomeAndConstructionBusiness",
    name: shown, ...(opts.siteUrl ? { url: opts.siteUrl } : {}), ...(b.phone ? { telephone: b.phone } : {}),
    ...(b.city ? { address: { "@type": "PostalAddress", addressLocality: b.city.split(",")[0]!.trim(), addressRegion: b.city.split(",")[1]?.trim(), addressCountry: "US" } } : {}),
    ...(b.serviceArea.length ? { areaServed: b.serviceArea.map((n) => ({ "@type": "City", name: n })) } : {}),
    ...(b.rating && b.reviewCount ? { aggregateRating: { "@type": "AggregateRating", ratingValue: b.rating, reviewCount: b.reviewCount } } : {}),
    ...(b.googleMapsUrl ? { sameAs: [b.googleMapsUrl] } : {}),
    hasOfferCatalog: { "@type": "OfferCatalog", name: "Services", itemListElement: b.services.map((s) => ({ "@type": "Offer", itemOffered: { "@type": "Service", name: s } })) },
  }];
  const faqLd = sp ? sp.faq.map((f) => [f.q, f.a] as [string, string]) : [...faqs.map(([q, a]) => [plain(q), plain(a)] as [string, string]), ...(((b as any).faqExtra ?? []) as any[]).map((f) => [f.q, f.a] as [string, string])];
  if (faqLd.length) ld.push({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faqLd.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) });
  const jsonLd = JSON.stringify(ld.length === 1 ? ld[0] : ld).replace(/</g, "\\u003c");
  return arrangeSections(`<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
${live ? "" : `<meta name="robots" content="noindex, nofollow">`}
${sp ? `<title>${esc(sp.name)}${city ? ` in ${city}` : ""} | ${name}</title>
<meta name="description" content="${esc(sp.intro.slice(0, 155))}">` : `<title>${name}${city ? ` | ${esc(T)} in ${city}` : ` | ${esc(T)}`}</title>
<meta name="description" content="${name}: ${esc(W.trade)}${city ? ` in ${city}` : ""}.${phone ? ` Call ${phone}${K === "estimate" ? " for an estimate" : ""}.` : ""}">`}
${live && opts.siteUrl ? `<link rel="canonical" href="${esc(opts.siteUrl + (sp ? `/services/${opts.servicePage}` : "/"))}">` : ""}
<meta property="og:type" content="website"><meta property="og:title" content="${sp ? `${esc(sp.name)} | ${name}` : name}">
<meta property="og:description" content="${esc(sp ? sp.intro.slice(0, 155) : `${shown}: ${W.trade}${city ? ` in ${city}` : ""}.`)}">${hero ? `<meta property="og:image" content="${esc(photoUrl(hero, 1200, 630))}">` : ""}
${live ? `<script type="application/ld+json">${jsonLd}</script>` : ""}
<meta name="theme-color" content="#0f1621">
${hero ? `<link rel="preload" as="image" href="${esc(photoUrl(hero, 1800, 1100))}">` : ""}
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?${D.fonts.url}&display=swap" rel="stylesheet">
<style>
:root{--fh:"${D.fonts.head}",system-ui,sans-serif;--fb:"${D.fonts.body}",system-ui,-apple-system,Segoe UI,Roboto,sans-serif;--ink:#0f1621;--ink2:#3b4452;--muted:#6b7380;--line:#e7e9ee;--soft:#f5f6f8;--night:#0f1621;--accent:#e2561b;--tint:#fdebe2;--accent2:#c74813;--gold:#f6b13b;--r:20px}
*{box-sizing:border-box}html{scroll-behavior:smooth}
body{margin:0;font:16.5px/1.65 var(--fb);color:var(--ink);background:#fff;padding-bottom:72px;-webkit-font-smoothing:antialiased}
a{color:var(--accentt)}img{max-width:100%;display:block}
h1,h2,h3{font-family:var(--fh);letter-spacing:-.025em;line-height:1.05;margin:0}
.wrap{max-width:1200px;margin:0 auto;padding:0 24px}
.kicker{display:inline-flex;align-items:center;gap:10px;font-size:13px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--accentt)}
.kicker::before{content:"";width:28px;height:2px;background:currentColor}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:10px;background:var(--accent);color:var(--on-accent);text-decoration:none;font-weight:600;padding:16px 26px;border-radius:999px;border:0;font-size:16px;cursor:pointer;transition:background .2s,transform .2s}
.btn:hover{background:var(--accent2);transform:translateY(-1px)}.btn svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2;stroke-linejoin:round}
.btn.light{background:#fff;color:var(--ink)}.btn.line{background:transparent;color:#fff;box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.55)}
.btn.line:hover{background:rgba(255,255,255,.1)}
header{position:absolute;top:36px;left:0;right:0;z-index:20;color:#fff}
@media (max-width:900px){header{top:0}}
header .wrap{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:84px}
.logo{display:flex;align-items:center;gap:12px;font:700 19px var(--fh);letter-spacing:-.01em;color:inherit;text-decoration:none;min-width:0}
.logo i{flex:none;width:38px;height:38px;border-radius:11px;background:var(--accent);display:grid;place-items:center}
.logo i svg{width:22px;height:22px;fill:none;stroke:var(--on-accent);stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
.logo span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.logo i.ini{font:800 14px/1 var(--fh);color:var(--on-accent);letter-spacing:.02em}
.logo.has-img img{height:44px;width:auto;max-width:210px;object-fit:contain;background:#fff;padding:6px 10px;border-radius:10px}
nav{display:flex;gap:30px;font-size:15px;font-weight:500}nav a{color:rgba(255,255,255,.85);text-decoration:none}nav a:hover{color:#fff}
header .btn{padding:12px 20px;font-size:15px}
.hero{position:relative;min-height:min(860px,100svh);display:flex;align-items:flex-end;color:#fff;background:var(--night);overflow:hidden}
.hero>img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;transform:scale(1.03)}
.hero::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(15,22,33,.55) 0%,rgba(15,22,33,.15) 35%,rgba(15,22,33,.85) 100%),linear-gradient(90deg,rgba(15,22,33,.7),rgba(15,22,33,0) 70%)}
.hero .wrap{position:relative;z-index:1;width:100%;padding-top:160px;padding-bottom:72px;display:grid;grid-template-columns:1.4fr 1fr;gap:40px;align-items:end}
.hero .kicker{color:var(--accentl)}
.hero h1{font-size:clamp(44px,7.4vw,96px);margin:18px 0 22px;max-width:11ch}
.hero p{font-size:clamp(17px,1.6vw,20px);color:rgba(255,255,255,.82);max-width:32em;margin:0 0 32px}
.cta{display:flex;flex-wrap:wrap;gap:12px}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:22px}
.chip{display:inline-flex;align-items:center;gap:7px;font-size:13.5px;font-weight:600;padding:7px 12px;border-radius:999px;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.2);backdrop-filter:blur(8px)}
.chip svg{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:2.6}.chip .stars svg{width:13px;height:13px;fill:var(--gold);stroke:none}.chip.g span{font-weight:500;opacity:.85}
.quote{position:relative;z-index:2;align-self:center;background:#fff;color:var(--ink);border-radius:var(--r);padding:26px;display:grid;gap:10px;box-shadow:0 30px 70px rgba(0,0,0,.3);max-width:400px;justify-self:end;width:100%}
.quote h3{font-size:24px}.quote .qs{margin:0;font-weight:600;color:var(--ink2);font-size:14.5px}
.opts{display:flex;flex-wrap:wrap;gap:6px}.opts label{cursor:pointer}.opts input{position:absolute;opacity:0}
.opts span{display:inline-block;padding:7px 11px;border-radius:999px;border:1.5px solid var(--line);font-size:13.5px;font-weight:600;color:var(--ink2)}
.opts input:checked+span{border-color:var(--accent);background:var(--tint);color:var(--ink)}.opts input:focus-visible+span{outline:2px solid var(--accent)}
.quote input[name=name],.quote input[name=phone],.quote input[name=zip]{font:inherit;padding:13px 14px;border:1px solid var(--line);border-radius:12px;background:var(--soft)}
.qnote{font-size:12.5px;color:var(--muted);margin:0}
.storm{background:var(--accent);color:var(--on-accent)}.storm .wrap{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding-top:12px;padding-bottom:12px;font-size:15.5px}
.storm svg{width:20px;height:20px;fill:none;stroke:#fff;stroke-width:2}.storm a{margin-left:auto;color:#fff;font-weight:700}
.badge{justify-self:end;background:rgba(255,255,255,.1);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border:1px solid rgba(255,255,255,.18);border-radius:var(--r);padding:22px 24px;max-width:320px}
.badge .big{font:800 44px/1 var(--fh);display:flex;align-items:center;gap:12px}
.badge p{font-size:14.5px;margin:10px 0 0;color:rgba(255,255,255,.8)}
.stars{display:inline-flex;gap:3px}.stars svg{width:18px;height:18px;fill:var(--gold)}
.stats{background:var(--night);color:#fff}
.stats .wrap{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));border-top:1px solid rgba(255,255,255,.1)}
.stats div{padding:34px 24px 34px 0}.stats b{display:block;font:800 clamp(30px,3.6vw,44px)/1 var(--fh);letter-spacing:-.03em}
.stats span{display:block;margin-top:8px;font-size:14px;color:rgba(255,255,255,.62);text-transform:uppercase;letter-spacing:.08em}
section{padding:112px 0}.soft{background:var(--soft)}
.head{display:grid;grid-template-columns:1fr 1fr;gap:40px;align-items:end;margin-bottom:52px}
.head h2{font-size:clamp(34px,4.6vw,58px);margin-top:16px}.head p{margin:0;color:var(--ink2);font-size:18px;max-width:30em;justify-self:end}
.svc{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:24px}
.card{position:relative;border-radius:var(--r);overflow:hidden;min-height:420px;display:flex;align-items:flex-end;color:#fff;background:#222}
.card img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;transition:transform .6s}
.card:hover img{transform:scale(1.05)}
.card::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(15,22,33,0) 35%,rgba(15,22,33,.88))}
.card div{position:relative;z-index:1;padding:28px}.card h3{font-size:30px}.card p{margin:8px 0 0;color:rgba(255,255,255,.8)}
.split{display:grid;grid-template-columns:1fr 1fr;gap:72px;align-items:center}
.split .ph{border-radius:var(--r);overflow:hidden;aspect-ratio:4/5}.split .ph img{width:100%;height:100%;object-fit:cover}
.split h2{font-size:clamp(34px,4.4vw,54px);margin:16px 0 22px}
.ticks{list-style:none;padding:0;margin:28px 0 36px;display:grid;gap:16px}
.ticks li{display:flex;gap:14px;align-items:flex-start;font-size:17px;font-weight:500}
.ticks svg{flex:none;width:26px;height:26px;padding:4px;border-radius:50%;background:var(--tint);fill:none;stroke:var(--accent);stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round}
.dark{background:var(--night);color:#fff}.dark .head p{color:rgba(255,255,255,.7)}
.revs{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:20px}
.rev{margin:0;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);border-radius:var(--r);padding:30px;display:flex;flex-direction:column;gap:18px}
.rev blockquote{margin:0;font-size:17px;line-height:1.6;color:rgba(255,255,255,.9);flex:1}
.rev figcaption{display:flex;align-items:center;gap:12px;font-weight:600}.rev figcaption img,.av{width:36px;height:36px;border-radius:50%;background:var(--accent);display:grid;place-items:center;font-weight:700}
.rev figcaption a{color:#fff;text-decoration:none}.rev small{display:block;font-weight:400;font-size:13px;color:rgba(255,255,255,.55)}
.attr{margin-top:28px;font-size:14px;color:rgba(255,255,255,.6)}.attr a{color:#fff}
.steps{display:grid;grid-template-columns:repeat(3,1fr);gap:24px;counter-reset:s;list-style:none;padding:0;margin:0}
.steps li{counter-increment:s;padding-top:28px;border-top:2px solid var(--ink)}
.steps li::before{content:"0" counter(s);font:800 15px var(--fh);color:var(--accentt);letter-spacing:.06em}
.steps h3{font-size:26px;margin:14px 0 10px}.steps p{margin:0;color:var(--ink2)}
.area{display:grid;grid-template-columns:1.5fr 1fr;gap:24px}
.map{width:100%;height:100%;min-height:420px;border:0;border-radius:var(--r);background:#e8eaee}
.panel{background:#fff;border:1px solid var(--line);border-radius:var(--r);padding:30px}
.panel h3{font-size:22px;margin-bottom:14px}
.hours{list-style:none;margin:0 0 24px;padding:0}.hours li{display:flex;justify-content:space-between;gap:12px;padding:9px 0;border-bottom:1px solid var(--line);font-size:15px}
.hours li span:first-child{font-weight:600}
.faq{max-width:860px}
.team{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:22px}
.team figure{margin:0}.team img{width:100%;aspect-ratio:4/5;object-fit:cover;border-radius:var(--r)}
.team figcaption{margin-top:12px}.team b{display:block;font:700 19px var(--fh)}.team span{color:var(--ink2);font-size:15px}
.gallery{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:16px}
.gallery figure{margin:0;position:relative}.gallery img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:var(--r)}
.gallery figcaption{font-size:14.5px;color:var(--ink2);margin-top:8px}
.promise{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:18px}
.promise article{background:#fff;border:1px solid var(--line);border-radius:var(--r);padding:26px}.promise h3{font-size:22px;margin-bottom:10px}
.promise p{margin:0;color:var(--ink2)}.promise ul{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.promise li{display:flex;gap:10px;align-items:flex-start}.promise li svg{flex:none;width:20px;height:20px;fill:none;stroke:var(--accent);stroke-width:2.6;margin-top:2px}
details{border-bottom:1px solid var(--line);padding:24px 0}
summary{font:600 20px var(--fh);letter-spacing:-.01em;cursor:pointer;list-style:none;display:flex;justify-content:space-between;gap:16px}
summary::-webkit-details-marker{display:none}
summary::after{content:"";flex:none;width:28px;height:28px;border-radius:50%;background:var(--soft) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23e2561b' stroke-width='2.4' stroke-linecap='round'%3E%3Cpath d='M12 6v12M6 12h12'/%3E%3C/svg%3E") center/16px no-repeat;transition:transform .2s}
details[open] summary::after{transform:rotate(45deg)}details p{margin:14px 0 0;color:var(--ink2);font-size:17px}
.final{position:relative;color:#fff;overflow:hidden;background:var(--night)}
.final>img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.35}
.final .wrap{position:relative;display:grid;grid-template-columns:1fr 1fr;gap:64px;align-items:center}
.final h2{font-size:clamp(36px,5vw,64px);margin:16px 0 18px}.final p{color:rgba(255,255,255,.78);font-size:18px}
form{display:grid;gap:12px;background:#fff;border-radius:var(--r);padding:30px;color:var(--ink)}
form h3{font-size:22px;margin-bottom:4px}
input,textarea{font:inherit;padding:15px 16px;border:1px solid var(--line);border-radius:12px;background:var(--soft);color:var(--ink)}
input:focus,textarea:focus{outline:2px solid var(--accent);border-color:transparent}
.note{font-size:13.5px;color:var(--muted);margin:0}
#story .story{display:grid;grid-template-columns:1fr 1.1fr;gap:44px;align-items:center}#story .story.solo{grid-template-columns:1fr;max-width:760px}#story .story-img img{width:100%;border-radius:18px;aspect-ratio:4/3;object-fit:cover;display:block}#story p{color:var(--ink2);font-size:17px}#story h2{margin:10px 0 14px}@media (max-width:760px){#story .story{grid-template-columns:1fr;gap:22px}}
footer{padding:44px 0;color:var(--muted);font-size:14px;border-top:1px solid var(--line)}
footer .wrap{display:flex;flex-wrap:wrap;justify-content:space-between;gap:12px 24px}footer a{color:var(--ink2)}
footer .cr{flex-basis:100%;font-size:12.5px}footer .cr a{color:var(--muted)}
footer .owner{font-size:12.5px;color:var(--muted)}
#rl-bar{position:fixed;left:16px;right:16px;bottom:16px;z-index:50;background:rgba(11,15,23,.42);-webkit-backdrop-filter:blur(18px) saturate(1.4);backdrop-filter:blur(18px) saturate(1.4);color:#e5e7eb;border-radius:22px;box-shadow:0 18px 50px rgba(0,0,0,.28),inset 0 0 0 1px rgba(255,255,255,.16);overflow:hidden}
#rl-fade{position:fixed;left:0;right:0;bottom:0;height:170px;z-index:49;pointer-events:none;background:linear-gradient(180deg,rgba(11,15,23,0),rgba(11,15,23,.35))}
#rl-bar .t,#rl-bar .p{text-shadow:0 1px 2px rgba(0,0,0,.35)}
#rl-bar::before{content:"";position:absolute;inset:0 0 auto 0;height:3px;background:linear-gradient(90deg,var(--accent),#f6b13b)}
#rl-bar .wrap{position:relative;display:flex;align-items:center;justify-content:space-between;gap:20px;min-height:68px;padding:10px 12px 10px 22px}
#rl-bar .sty{display:flex;align-items:center;gap:8px;margin-left:auto}#rl-bar .sty span{text-align:center;line-height:1.2}#rl-bar .sty b{display:block;color:#fff;font-size:14px}#rl-bar .sty small{font-size:12px;color:#cbd5e1}
#rl-bar .sa{display:grid;place-items:center;width:40px;height:40px;border-radius:12px;background:rgba(255,255,255,.12);color:#fff;font-size:24px;text-decoration:none;line-height:1}#rl-bar .sa:hover{background:rgba(255,255,255,.22)}
@media (max-width:700px){#rl-bar .sty span{display:none}#rl-bar .sa{width:34px;height:34px;font-size:20px}}
#rl-bar .tag{display:inline-block;font-size:11.5px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#0b0f17;background:#f6b13b;border-radius:999px;padding:3px 10px;margin-bottom:6px}
#rl-bar .t{display:block;font:700 17px/1.25 var(--fh);color:#fff;letter-spacing:-.01em}
#rl-bar .p{display:block;font-size:14.5px;color:rgba(255,255,255,.85);margin-top:2px}#rl-bar .p b{font:800 18px var(--fh);color:#fff}
#rl-bar .btn{background:#f6b13b;color:#0b0f17;padding:14px 24px;white-space:nowrap;font-size:16px;font-weight:800;box-shadow:0 8px 24px rgba(246,177,59,.35);animation:rlpulse 2.4s ease-in-out infinite}
#rl-bar .btn svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round}
@keyframes rlpulse{0%,100%{box-shadow:0 8px 24px rgba(246,177,59,.35)}50%{box-shadow:0 8px 34px rgba(246,177,59,.7)}}
@media (prefers-reduced-motion:reduce){#rl-bar .btn{animation:none}}
body{padding-bottom:100px}
@media (max-width:900px){nav{display:none}.hero .wrap,.head,.split,.area,.final .wrap{grid-template-columns:1fr}.badge{justify-self:start}.head p{justify-self:start}
.steps{grid-template-columns:1fr}section{padding:80px 0}.split{gap:36px}.split .ph{aspect-ratio:4/3}.final .wrap{gap:36px}}
@media (max-width:520px){.stats div{padding-left:4px}.stats .wrap{padding-left:22px}.wrap{padding:0 18px}.hero .wrap{padding-top:120px;padding-bottom:40px}.cta .btn{width:100%}header .btn{padding:10px 16px}
.badge{display:none}.card{min-height:340px}}
#call-now{display:none}
#rl-bar .inc{background:none;border:0;padding:0 0 0 6px;font:600 13.5px var(--fb);color:#f6b13b;text-decoration:underline;cursor:pointer}
#rl-inc{max-width:520px;width:calc(100% - 24px);border:0;border-radius:22px;padding:28px;color:var(--ink);box-shadow:0 30px 80px rgba(0,0,0,.4)}
#rl-inc::backdrop{background:rgba(11,15,23,.6)}#rl-inc h3{font-size:26px;margin:0 0 6px}
#rl-inc details{padding:14px 0}#rl-inc summary{font-size:17px}#rl-inc p{font-size:15.5px}
#rl-inc .x{position:absolute;right:14px;top:10px;background:none;border:0;font-size:30px;line-height:1;cursor:pointer;color:var(--muted)}
@media (max-width:700px){#rl-bar .inc{font-size:12.5px}#rl-fade{display:none}
#rl-bar{left:0;right:0;top:0;bottom:auto;border-radius:0;background:rgba(11,15,23,.92)}#rl-bar::before{inset:auto 0 0 0}
#rl-bar .wrap{flex-direction:row;min-height:52px;gap:10px;padding:6px 8px 6px 14px}#rl-bar .tag,#rl-bar .t,#rl-bar .hide-sm{display:none}
#rl-bar .p{font-size:13px;margin:0}#rl-bar .p b{font-size:15px}#rl-bar .btn{padding:10px 14px;font-size:14px}
header{top:52px}.L-classic header{top:52px!important}.trust{margin-top:52px}
body{padding-bottom:84px}
#call-now{display:flex;gap:8px;position:fixed;left:12px;right:12px;bottom:12px;z-index:45;opacity:0;transform:translateY(130%);pointer-events:none;transition:opacity .25s,transform .25s}
#call-now.on{opacity:1;transform:none;pointer-events:auto}#call-now .btn{flex:1;padding:15px 10px;font-size:16px;box-shadow:0 10px 30px rgba(0,0,0,.3)}#call-now .alt{background:#fff;color:var(--ink)}
#rl-bar .nsm{display:none}.L-classic .trust .lic{display:none}.L-classic .trust{font-size:13px}
.L-split header,.L-bold header{text-shadow:0 1px 8px rgba(0,0,0,.45)}}
/* Layout: light */
.L-light header{color:var(--ink)}.L-light nav a{color:var(--ink2)}.L-light nav a:hover{color:var(--ink)}
.L-light .hero{background:var(--tint);color:var(--ink);min-height:auto;align-items:center}
.L-light .hero::after{display:none}
.L-light .hero>img{left:auto;right:3vw;top:110px;bottom:56px;width:44vw;height:auto;border-radius:28px;transform:none;box-shadow:0 30px 60px rgba(15,22,33,.18)}
.L-light .hero .wrap{grid-template-columns:1fr;padding-top:170px;padding-bottom:110px}.L-light .hero .wrap>div:first-child{max-width:50%}
.L-light .hero p{color:var(--ink2)}.L-light .hero .kicker{color:var(--accentt)}.L-light .btn.line{color:var(--ink);box-shadow:inset 0 0 0 1.5px rgba(15,22,33,.25)}
.L-light .quote{position:absolute;right:calc(3vw + 22vw - 200px);bottom:40px;max-width:380px}
.L-light .badge{position:absolute;right:6vw;bottom:80px;background:#fff;color:var(--ink);border:0;box-shadow:0 14px 40px rgba(15,22,33,.16)}.L-light .badge p{color:var(--ink2)}
/* Layout: split */
.L-split .hero{background:var(--accent2);align-items:center}.L-split .hero::after{display:none}
.L-split .hero>img{left:52%;width:48%;transform:none}
.L-split .hero .wrap{grid-template-columns:1fr;padding-top:150px}.L-split .hero .wrap>div:first-child{max-width:46%}
.L-split .hero .kicker{color:#fff;opacity:.85}.L-split .badge{position:absolute;left:calc(52% + 32px);bottom:48px}
.L-split .hero h1{max-width:9ch}.L-split .quote{position:absolute;right:4vw;top:50%;transform:translateY(-38%)}
.L-light .chip,.L-light .chips{color:var(--ink)}.L-light .chip{background:#fff;border-color:var(--line)}.L-split header{text-shadow:0 1px 8px rgba(0,0,0,.55)}
/* Layout: classic (trust bar + centered hero) */
.trust{display:block;background:var(--night);color:#e5e7eb;font-size:13.5px;position:relative;z-index:21}.trust .wrap{display:flex;flex-wrap:wrap;gap:6px 22px;justify-content:center;padding:8px 24px}.trust b{color:#fff}
@media (max-width:900px){.trust{display:none}.L-classic .trust{display:block}}
.L-classic .trust{display:block;background:var(--night);color:#e5e7eb;font-size:14px}.L-classic .trust .wrap{display:flex;flex-wrap:wrap;gap:6px 22px;justify-content:center;padding:9px 24px}
.L-classic .trust b{color:#fff}
.L-classic header{position:sticky;top:0;background:#fff;color:var(--ink);box-shadow:0 1px 0 var(--line)}.L-classic nav a{color:var(--ink2)}
.L-classic .hero{min-height:640px;align-items:center;text-align:center}.L-classic .hero::after{background:rgba(15,22,33,.62)}
.L-classic .hero .wrap{grid-template-columns:1.2fr 1fr;padding-top:70px;padding-bottom:70px;align-items:center;text-align:left}.L-classic .hero{text-align:left}.L-classic .cta{justify-content:flex-start}.L-classic .hero h1{max-width:15ch}
.L-classic .hero p{margin-left:0}.L-classic .badge{display:none}
@media (max-width:900px){.quote,.L-light .quote,.L-split .quote{position:relative;inset:auto;transform:none;max-width:none;justify-self:stretch;margin-top:8px}
.L-classic .hero .wrap{grid-template-columns:1fr}
.L-light .hero{flex-direction:column;align-items:stretch}.L-light .hero>img{position:relative;inset:auto;width:auto;height:280px;margin:150px 18px 0;object-fit:cover}
.L-light .hero .wrap{padding-top:28px;padding-bottom:48px}.L-light .hero .wrap>div:first-child,.L-split .hero .wrap>div:first-child{max-width:100%}
.L-split .hero{flex-direction:column;align-items:stretch}.L-split .hero>img{position:relative;left:0;width:100%;height:300px;object-fit:cover;margin-top:0}
.L-split .hero .wrap{padding-top:36px}.L-split .badge{display:none}.L-split header{color:#fff}}
/* Rule (owner 2026-12-08): never stretch a wide photo behind text on a phone. A full-bleed landscape photo on a tall
   screen gets zoomed ~3x into a blurry, unrecognizable patch. On phones the photo becomes a clear band on top and the
   text sits on a solid color below (same pattern as the split layout). */
@media (max-width:700px){.L-bold .hero,.L-classic .hero{flex-direction:column;align-items:stretch;min-height:auto;background:var(--night)}
.L-bold .hero>img,.L-classic .hero>img{position:relative;inset:auto;width:100%;height:min(62vw,300px);object-fit:cover;transform:none}
.L-bold .hero::after,.L-classic .hero::after{display:none}
.L-bold .hero .wrap,.L-classic .hero .wrap{padding-top:30px;padding-bottom:44px}
.L-bold header::before{content:"";position:absolute;inset:0 0 auto;height:110px;background:linear-gradient(180deg,rgba(15,22,33,.55),rgba(15,22,33,0));z-index:-1;pointer-events:none}}
/* Templates from the design canvas (owner picked 2026-12-08), mixed in with the 4 above. */
.L-craftsman{--soft:#efe5d6;--night:#2b2118;--line:#e2d6c3;background:#f7f1e8}
.L-craftsman header{color:#2b2118}.L-craftsman nav a{color:#5a4a3a}.L-craftsman .trust{display:none}
.L-craftsman .hero{background:#f7f1e8;color:#2b2118;flex-direction:column;align-items:stretch;min-height:auto;text-align:center}
.L-craftsman .hero::after{display:none}
.L-craftsman .hero>img{position:relative;order:2;inset:auto;width:calc(100% - 48px);max-width:1200px;margin:0 auto 64px;height:min(46vw,520px);border-radius:6px;transform:none}
.L-craftsman .hero .wrap{grid-template-columns:1fr;justify-items:center;padding-top:170px;padding-bottom:48px}
.L-craftsman .hero h1{max-width:16ch;margin-left:auto;margin-right:auto;font-weight:600}.L-craftsman .hero p{color:#5a4a3a;margin-left:auto;margin-right:auto}
.L-craftsman .cta,.L-craftsman .chips{justify-content:center}.L-craftsman .hero .kicker{color:#9a3b26}.L-craftsman .btn.line{color:#2b2118;box-shadow:inset 0 0 0 1.5px rgba(43,33,24,.3)}
.L-craftsman .chip{background:#fff;border-color:#e2d6c3}.L-craftsman .badge{display:none}.L-craftsman .quote{justify-self:center;box-shadow:0 20px 50px rgba(43,33,24,.12)}
.L-craftsman .btn{border-radius:4px}.L-craftsman .card,.L-craftsman .split .ph,.L-craftsman .map,.L-craftsman .panel{border-radius:6px}
.L-steel{--ink:#f2f3f5;--ink2:#b4b9c2;--muted:#8a909a;--line:#2c3036;--soft:#1e2125;--night:#0f1113;background:#16181b;color:#f2f3f5}
.L-steel header{background:#16181b}.L-steel .trust{display:none}
.L-steel .hero{background:#16181b;flex-direction:column;align-items:stretch;min-height:auto}.L-steel .hero::after{display:none}
.L-steel .hero>img{position:relative;order:2;inset:auto;width:100%;height:min(44vw,560px);transform:none;filter:saturate(.85)}
.L-steel .hero .wrap{padding-top:170px;padding-bottom:56px}.L-steel .hero h1{font-size:clamp(52px,9vw,128px);max-width:12ch;text-transform:uppercase;letter-spacing:-.04em}
.L-steel .badge{display:none}.L-steel .btn{border-radius:2px}.L-steel .card,.L-steel .split .ph,.L-steel .map,.L-steel .panel,.L-steel .rev{border-radius:2px}
.L-steel .panel,.L-steel .quote{background:#1e2125;border-color:#2c3036;color:#f2f3f5}.L-steel .quote input{background:#16181b!important;color:#f2f3f5}
.L-steel .opts span{color:#b4b9c2;border-color:#2c3036}.L-steel .opts input:checked+span{background:var(--accent);color:var(--on-accent)}.L-steel .steps li{border-top-color:var(--accent)}.L-steel .btn.light{background:#f2f3f5;color:#16181b}
.L-neighbor{--soft:#f0f3ea;--r:28px;background:#fbfcf8}
.L-neighbor header{top:48px;color:var(--ink)}.L-neighbor header .wrap{background:#fff;border-radius:999px;box-shadow:0 8px 30px rgba(15,22,33,.08);min-height:70px;max-width:1152px;padding:0 10px 0 24px}
.L-neighbor nav a{color:var(--ink2)}.L-neighbor .trust{display:none}
.L-neighbor .hero{background:#fbfcf8;color:var(--ink);min-height:auto;align-items:center}.L-neighbor .hero::after{display:none}
.L-neighbor .hero>img{left:auto;right:4vw;top:150px;bottom:60px;width:40vw;height:auto;border-radius:32px;transform:none}
.L-neighbor .hero .wrap{grid-template-columns:1fr;padding-top:190px;padding-bottom:110px}.L-neighbor .hero .wrap>div:first-child{max-width:50%}
.L-neighbor .hero p{color:var(--ink2)}.L-neighbor .btn.line{color:var(--ink);box-shadow:inset 0 0 0 1.5px rgba(15,22,33,.2)}
.L-neighbor .chip{background:#fff;border-color:var(--line)}.L-neighbor .badge{display:none}.L-neighbor .quote{position:absolute;right:calc(4vw + 20vw - 190px);bottom:30px;max-width:380px}
.L-reviewwall{--soft:#eeecf7;background:#f6f5fb}.L-reviewwall main{display:flex;flex-direction:column}.L-reviewwall main>*{order:5}
.L-reviewwall main>.hero{order:1}.L-reviewwall main>#reviews{order:2}
.L-reviewwall header{color:var(--ink)}.L-reviewwall nav a{color:var(--ink2)}.L-reviewwall .trust{display:none}
.L-reviewwall .hero{background:#f6f5fb;color:var(--ink);min-height:auto;text-align:center;justify-content:center}.L-reviewwall .hero::after,.L-reviewwall .hero>img{display:none}
.L-reviewwall .hero .wrap{grid-template-columns:1fr;justify-items:center;padding-top:180px;padding-bottom:40px}
.L-reviewwall .hero h1{max-width:15ch;margin-left:auto;margin-right:auto}.L-reviewwall .hero p{color:var(--ink2);margin-left:auto;margin-right:auto}
.L-reviewwall .cta,.L-reviewwall .chips{justify-content:center}.L-reviewwall .chip{background:#fff;border-color:var(--line)}.L-reviewwall .btn.line{color:var(--ink);box-shadow:inset 0 0 0 1.5px rgba(15,22,33,.2)}
.L-reviewwall .badge{order:-1;justify-self:center;background:#fff;color:var(--ink);border:0;box-shadow:0 10px 30px rgba(40,30,90,.1)}.L-reviewwall .badge p{color:var(--ink2)}
.L-reviewwall .quote{justify-self:center}
.L-reviewwall #reviews{background:#f6f5fb;color:var(--ink);padding-top:24px}.L-reviewwall #reviews .head p,.L-reviewwall .attr{color:var(--ink2)}.L-reviewwall .attr a{color:var(--ink)}
.L-reviewwall .revs{display:block;columns:3 300px;column-gap:20px}.L-reviewwall .rev{break-inside:avoid;margin-bottom:20px;background:#fff;border:0;box-shadow:0 8px 28px rgba(40,30,90,.08)}
.L-reviewwall .rev blockquote{color:var(--ink)}.L-reviewwall .rev figcaption a{color:var(--ink)}.L-reviewwall .rev small{color:var(--muted)}
@media (max-width:900px){.L-craftsman .hero>img{height:260px;margin-bottom:40px}.L-steel .hero>img{height:260px}
.L-neighbor header{top:0}.L-neighbor header .wrap{border-radius:0;box-shadow:none}
.L-neighbor .hero{flex-direction:column;align-items:stretch}.L-neighbor .hero>img{position:relative;inset:auto;width:auto;height:260px;margin:130px 18px 0;border-radius:24px;object-fit:cover}
.L-neighbor .hero .wrap{padding-top:28px;padding-bottom:48px}.L-neighbor .hero .wrap>div:first-child{max-width:100%}
.L-neighbor .quote{position:relative;inset:auto;max-width:none}.L-reviewwall .hero .wrap,.L-craftsman .hero .wrap,.L-steel .hero .wrap{padding-top:150px}}
@media (max-width:700px){.L-craftsman header,.L-steel header,.L-neighbor header,.L-reviewwall header{color:var(--ink);text-shadow:none}
.L-neighbor header{top:52px}.L-steel .hero h1{font-size:46px}}
</style>${live ? `<style>@media (max-width:700px){header,.L-classic header{top:0!important}.trust{margin-top:0}}</style>` : ""}<style>:root{--accent:${pal.accent};--accent2:${pal.accent2};--tint:${pal.tint};--accentl:${pal.light};--on-accent:${pal.on};--accentt:${pal.text}}${pal.on !== "#ffffff" ? ".L-split .hero{background:#111827}.av{color:#111827}" : ""}</style></head>
<body class="L-${D.layout}">
<div class="trust"><div class="wrap">${cityShort ? `<span class="lic">Serving ${cityShort} & nearby</span>` : ""}${has247 ? `<span><b>24/7</b> emergency service</span>` : ""}${hasFinancing ? `<span class="lic">Financing available</span>` : ""}${lic ? `<span class="lic">WA license #${esc(lic.number)}</span>` : ""}${showReviews ? `<span><b>${rating!.toFixed(1)}★</b> ${count} Google reviews</span>` : ""}${tel ? `<span>Call <b>${phone}</b></span>` : ""}</div></div>
<header><div class="wrap">
${logoHtml}
<nav>${(b as any).hidden?.includes("services") ? "" : `<a href="#services">Services</a>`}<a href="#about">About</a>${showReviews ? `<a href="#reviews">Reviews</a>` : ""}<a href="#area">${K === "estimate" ? "Service area" : "Location"}</a><a href="#faq">FAQ</a></nav>
${tel ? `<a class="btn" href="${tel}">${PHONE}<span>Call</span></a>` : `<a class="btn" href="#estimate">${K === "estimate" ? "Get an estimate" : "Contact us"}</a>`}
</div></header>
<main id="top">
<div class="hero">${img(hero, 1800, 1100, "", false)}<div class="wrap">
<div><span class="kicker">${E("hero.kicker", `${esc(T)}${cityShort ? ` · ${cityShort}` : ""}`)}</span>
<h1>${sp ? `${esc(sp.name)}${city ? ` in ${city}` : ""}` : E("hero.headline", esc(liveHeadline(b.headline ?? D.headline, rating, count)))}</h1>
<p>${sp ? esc(sp.intro) : ""}${sp ? "" : E("hero.intro", `${name}${city ? ` serves customers in and around ${city}` : " serves customers in your area"}. Tell us what's going on and we'll take it from there.`)}</p>
<div class="cta">${tel ? `<a class="btn" href="${tel}">${PHONE}Call ${phone}</a>` : ""}</div>
${chips.length ? `<div class="chips">${chips.join("")}</div>` : ""}</div>
${quoteCard}
</div></div>
${has247 && tel ? `<div class="storm"><div class="wrap">${PHONE}<span>Storm damage or a leak? <b>24/7 emergency service.</b></span><a href="${tel}">Call ${phone}</a></div></div>` : ""}
${stats.length ? `<div class="stats"><div class="wrap">${stats.map(([v, l]) => `<div><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join("")}</div></div>` : ""}
${sp ? `<section id="svc-detail"><div class="wrap"><div class="head"><div><span class="kicker">${esc(sp.name)}</span><h2>What to know</h2></div></div>
<ul class="ticks">${sp.points.map((x) => `<li>${CHECK}<span>${esc(x)}</span></li>`).join("")}</ul>
${sp.faq.length ? `<div class="faq">${sp.faq.map((f) => `<details open><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join("")}</div>` : ""}
<p><a href="/">← All services from ${name}</a></p></div></section>` : ""}
<section id="services"><div class="wrap">
<div class="head"><div><span class="kicker">${E("services.kicker", "Services")}</span><h2>${E("services.title", "What we do")}</h2></div><p>${E("services.intro", "Something else on your mind? Call and ask. We'll tell you straight.")}</p></div>
<div class="svc">${svc.map(({ s, p }) => { const slug = s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  const link = live && opts.siteUrl && (b as any).servicePages?.[slug];
  return `<article class="card">${img(p, 900, 1100)}<div><h3>${link ? `<a href="/services/${slug}" style="color:inherit">${esc(s)}</a>` : esc(s)}</h3></div></article>`; }).join("")}</div>
</div></section>
<section id="about" class="soft"><div class="wrap split">
<div class="ph">${img(about, 1000, 1250)}</div>
<div><span class="kicker">${E("about.kicker", `Why ${name}`)}</span><h2>${E("about.title", "Local, accountable, easy to reach.")}</h2>${tx["about.text"] ? `<p>${esc(tx["about.text"])}</p>` : (E("about.text", ""), "")}
<ul class="ticks">${why.map((w) => `<li>${CHECK}<span>${w}</span></li>`).join("")}</ul>
${tel ? `<a class="btn" href="${tel}">${PHONE}Call ${phone}</a>` : `<a class="btn" href="#estimate">${K === "tour" ? "Schedule a visit" : K === "visit" ? "Send us a message" : "Request an estimate"}</a>`}</div>
</div></section>
${secs?.story?.text ? `<section id="story"><div class="wrap story${secs.story.photo ? "" : " solo"}">${secs.story.photo ? `<div class="story-img"><img src="${esc(secs.story.photo)}?v=1" alt="" loading="lazy" decoding="async"></div>` : ""}
<div><span class="kicker">${E("story.kicker", "Our story")}</span><h2>${esc(secs.story.title || "How we got started")}</h2>${secs.story.text.split(/\n{2,}|\n/).filter((x) => x.trim()).map((x) => `<p>${esc(x.trim())}</p>`).join("")}</div></div></section>` : ""}
${secs?.team.length ? `<section id="team"><div class="wrap"><div class="head"><div><span class="kicker">${E("team.kicker", "Our team")}</span><h2>${E("team.title", "Meet the team")}</h2></div><p>${E("team.intro", "The people who'll be on your roof.")}</p></div>
<div class="team">${secs.team.map((m) => `<figure><img src="${esc(m.photo)}" alt="${esc(m.name)}" loading="lazy"><figcaption><b>${esc(m.name)}</b>${m.role ? `<span>${esc(m.role)}</span>` : ""}</figcaption></figure>`).join("")}</div></div></section>` : ""}
${secs?.gallery.length ? `<section id="work" class="soft"><div class="wrap"><div class="head"><div><span class="kicker">${E("work.kicker", "Our work")}</span><h2>${E("work.title", "Recent projects")}</h2></div></div>
<div class="gallery">${secs.gallery.map((g) => `<figure><img src="${esc(g.photo)}" alt="${esc(g.caption || "Project photo")}" loading="lazy">${g.caption ? `<figcaption>${esc(g.caption)}</figcaption>` : ""}</figure>`).join("")}</div></div></section>` : ""}
${secs && (secs.warranty || secs.financing || secs.certifications.length) ? `<section id="promise"><div class="wrap"><div class="head"><div><span class="kicker">${E("promise.kicker", "Peace of mind")}</span><h2>${E("promise.title", "What you can count on")}</h2></div></div>
<div class="promise">${secs.warranty ? `<article><h3>Warranty</h3><p>${esc(secs.warranty)}</p></article>` : ""}${secs.financing ? `<article><h3>Financing</h3><p>${esc(secs.financing)}</p></article>` : ""}${secs.certifications.length ? `<article><h3>Certifications</h3><ul>${secs.certifications.map((c) => `<li>${CHECK}<span>${esc(c)}</span></li>`).join("")}</ul></article>` : ""}</div></div></section>` : ""}
${showReviews ? `<section id="reviews" class="dark"><div class="wrap">
<div class="head"><div><span class="kicker">Reviews</span><h2>${rating!.toFixed(1)} stars from ${count} customers</h2></div><p>${stars(rating!)}<br>Real reviews from Google, shown as written.</p></div>
${reviewCards ? `<div class="revs">${reviewCards}</div>` : ""}
<p class="attr">Reviews from Google${mapsUrl ? ` · <a href="${esc(mapsUrl)}" rel="noopener">Read all ${count} reviews on Google</a>` : ""}</p>
</div></section>` : ""}
<section id="steps"><div class="wrap">
<div class="head"><div><span class="kicker">${E("steps.kicker", "How it works")}</span><h2>${E("steps.title", "Three simple steps")}</h2></div></div>
<ol class="steps">
<li><h3>${E("steps.1.title", "Reach out")}</h3><p>${E("steps.1.text", `Call${tel ? ` ${phone}` : ""} or ${esc(W.site.reachOut)}`)}</p></li>
<li><h3>${E("steps.2.title", "We take a look")}</h3><p>${E("steps.2.text", esc(W.site.takeLook))}</p></li>
<li><h3>${E("steps.3.title", "Clear estimate")}</h3><p>${E("steps.3.text", "You get a clear estimate before any work starts. No pressure.")}</p></li>
</ol></div></section>
<section id="area" class="soft"><div class="wrap">
<div class="head"><div><span class="kicker">${E("area.kicker", K === "estimate" ? "Service area" : "Location")}</span><h2>${E("area.title", K !== "estimate" ? (cityShort ? `Find us in ${cityShort}` : "Find us") : cityShort ? `Serving ${cityShort} & nearby` : "Where we work")}</h2></div><p>${area}</p></div>
<div class="area"><iframe class="map" title="Map of ${name}" loading="lazy" referrerpolicy="no-referrer-when-downgrade" src="https://maps.google.com/maps?q=${mapQ}&amp;z=11&amp;output=embed"></iframe>
<div class="panel">${hours ? `<h3>Hours</h3>${hours}` : ""}<h3>Talk to us</h3>${tel ? `<a class="btn" href="${tel}" style="width:100%">${PHONE}${phone}</a>` : `<a class="btn" href="#estimate" style="width:100%">${K === "estimate" ? "Request an estimate" : "Contact us"}</a>`}</div></div>
</div></section>
<section id="faq"><div class="wrap">
<div class="head"><div><span class="kicker">${E("faq.kicker", "FAQ")}</span><h2>${E("faq.title", "Good questions")}</h2></div></div>
<div class="faq">${[...faqs.map(([q, a], i) => [E(`faq.${i + 1}.q`, q), E(`faq.${i + 1}.a`, a)]),
  ...((b as any).faqExtra ?? []).map((f: any) => [esc(f.q), esc(f.a)])].filter(([q, a]) => q && a).map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join("")}</div>
</div></section>
<section id="estimate" class="final">${img(ctaBg, 1800, 1000)}<div class="wrap">
<div><span class="kicker" style="color:var(--accentl)">${E("estimate.kicker", K === "estimate" ? "Free to ask" : "Get in touch")}</span><h2>${E("estimate.title", esc(W.site.ctaHeadline))}</h2><p>${E("estimate.intro", "Send a few details and the best way to reach you.")}${tel ? ` Or call <a href="${tel}" style="color:#fff">${phone}</a>.` : ""}</p></div>
<form ${live ? `data-lead="${esc(opts.leadUrl!)}"` : `data-preview="true" onsubmit="event.preventDefault();this.querySelector('.note').textContent='This is a preview, so the form is not active yet. Please call instead.'"`}>${trap}
<h3>${K === "tour" ? "Schedule a visit" : K === "visit" ? "Send us a message" : "Request an estimate"}</h3>
<input name="name" placeholder="Your name" autocomplete="name" aria-label="Your name">
<input name="phone" placeholder="Phone" autocomplete="tel" aria-label="Phone">
${K === "estimate" ? `<input name="address" placeholder="Property address" autocomplete="street-address" aria-label="Property address">` : ""}
<textarea name="msg" rows="3" placeholder="${esc(W.site.msgPlaceholder)}" aria-label="${esc(W.site.msgPlaceholder)}"></textarea>
<button class="btn" type="submit">Send request</button>
${live ? consent.replace('class="qnote"', 'class="note"') : `<p class="note">Preview: this form becomes active when the site goes live.</p>`}
</form></div></section>
</main>
<footer><div class="wrap"><span>© ${new Date().getFullYear()} ${name}${lic ? ` · WA contractor license #${esc(lic.number)}` : ""}</span>${tel ? `<a href="${tel}">${phone}</a>` : ""}
${credits.some((p) => p.author) ? `<span class="cr">Photos: ${credits.filter((p) => p.author).filter((p, i, a) => a.findIndex((q) => q.author === p.author) === i).map((p) => `<a href="${esc(p.authorUrl)}?utm_source=roofline&amp;utm_medium=referral" rel="noopener">${esc(p.author)}</a>`).join(", ")} on <a href="https://unsplash.com/?utm_source=roofline&amp;utm_medium=referral" rel="noopener">Unsplash</a></span>` : ""}${live ? `<a class="owner" href="https://rooflinewebsites.com/login" rel="nofollow">Owner login</a>` : ""}</div></footer>
${tel ? `<div id="call-now" aria-hidden="true"><a class="btn" href="${tel}" tabindex="-1">${PHONE}Call now</a><a class="btn alt" href="#quote" tabindex="-1">${K === "tour" ? "Visit" : K === "visit" ? "Message" : freeEst ? "Free estimate" : "Get estimate"}</a></div>
<script>(function(){var b=document.getElementById("call-now"),c=document.querySelector(".hero");if(!b||!c||!("IntersectionObserver" in window))return;
new IntersectionObserver(function(e){var on=!e[0].isIntersecting;b.classList.toggle("on",on);b.setAttribute("aria-hidden",on?"false":"true");b.querySelectorAll("a").forEach(function(a){a.tabIndex=on?0:-1;});}).observe(c);})();</script>` : ""}
${live ? `<script>(function(){var u=${JSON.stringify(opts.leadUrl!.replace("/l/", "/t/"))};if(window.self!==window.top||!navigator.sendBeacon)return;
try{if(!sessionStorage.getItem("rl_v")){sessionStorage.setItem("rl_v","1");navigator.sendBeacon(u+"?e=v")}}catch(e){navigator.sendBeacon(u+"?e=v")}
document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest('a[href^="tel:"]');if(a)navigator.sendBeacon(u+"?e=c")})})();</script>` : ""}
${live ? `<script>(function(){var t=Date.now();document.querySelectorAll("form[data-lead]").forEach(function(f){var ts=f.querySelector("[name=ts]");if(ts)ts.value=t;
f.addEventListener("submit",function(e){e.preventDefault();var b=f.querySelector("button[type=submit]"),n=f.querySelector(".qnote,.note");var d={};new FormData(f).forEach(function(v,k){d[k]=v});d.page=location.href;b.disabled=true;
fetch(f.getAttribute("data-lead"),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(d)}).then(function(r){return r.json()}).then(function(r){
if(r.ok){f.innerHTML='<h3>Thanks! We got your request.</h3><p>We\'ll call you back soon.${tel ? ` Need us now? Call <a href="${tel}">${phone}</a>.` : ""}</p>'}else{b.disabled=false;n.textContent=r.error||"Something went wrong. Please call instead."}})
.catch(function(){b.disabled=false;n.textContent="Something went wrong. Please call instead."})})})})();</script>` : ""}
${live || opts.bare ? "" : `<div id="rl-fade" aria-hidden="true"></div>`}
${live || opts.bare ? "" : `<aside id="rl-bar" aria-label="${esc(brand.name)} preview"><div class="wrap">
<div><span class="tag">Preview · built for you</span><span class="t">This website is ready for ${name}.</span>
<span class="p">${opts.offer === "trial" ? `<b>First month free</b><span class="nsm"> · then $120/month · cancel anytime</span>` : `<b>$120/month</b><span class="nsm"> · no setup fee · cancel anytime</span>`}<span class="hide-sm"> · free edits</span> <button type="button" class="inc" onclick="document.getElementById('rl-inc').showModal()">What's included?</button></span></div>
${opts.styleUrl ? `<div class="sty"><a class="sa" href="${esc(opts.styleUrl(styleNow - 1))}" aria-label="Previous style">‹</a><span><b>Style ${((styleNow % STYLE_COUNT) + STYLE_COUNT) % STYLE_COUNT + 1} of ${STYLE_COUNT}</b><small>See other styles</small></span><a class="sa" href="${esc(opts.styleUrl(styleNow + 1))}" aria-label="Next style">›</a></div>` : ""}
<a class="btn" href="${esc(opts.purchaseUrl)}">Get this site <svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg></a>
</div></aside>
<dialog id="rl-inc" aria-label="What's included"><button type="button" class="x" aria-label="Close" onclick="this.closest('dialog').close()">×</button>
<h3>What's included</h3>
<details open><summary>What do I get for $120/month?</summary><p>This website, live on your own domain, plus hosting, security (HTTPS), updates and edits. No setup fee, no contract, cancel anytime.${opts.offer === "trial" ? " Your first month is free: you won't be charged for 30 days, and you can cancel before then from your dashboard." : ""}</p></details>
<details><summary>How do I make changes?</summary><p>Request changes anytime from your dashboard (or just reply to my email): new photos, services, wording, hours. Unlimited small edits are included at no extra cost. Bigger projects, like new pages or a full redesign, are quoted first.</p></details>
<details><summary>Where do my leads go?</summary><p>Estimate requests from your site go straight to your email, and you can see all of them in your dashboard. You choose the email in your dashboard settings.</p></details>
<details><summary>Can I keep my domain?</summary><p>Yes. You keep your own domain. Connecting it is one step in most cases, and we walk you through it.</p></details>
<details><summary>Is there a contract?</summary><p>No. It's month to month. Cancel anytime.</p></details>
<details><summary>What happens after I sign up?</summary><p>We connect your domain, make any changes you want, and switch the site live. You don't need to do anything technical.</p></details>
<details><summary>Anything else available?</summary><p>Optional: AI missed-call texting for $100/month. When you miss a call, it texts the customer back for you. Completely separate; add it any time or never.</p></details>
<a class="btn" href="${esc(opts.purchaseUrl)}" style="width:100%;margin-top:18px">Get this site</a>
</dialog>`}
</body></html>`, (b as any).hidden ?? [], (b as any).order ?? []);
}

export async function writePreview(dir: string, html: string): Promise<{ path: string; hash: string }> {
  await mkdir(dir, { recursive: true });
  const path = join(dir, "index.html");
  await writeFile(path, html);
  return { path, hash: createHash("sha256").update(html).digest("hex") };
}

/** Sections a customer can hide or reorder (the hero and the estimate form always stay). */
export const MOVABLE_SECTIONS = ["services", "about", "story", "team", "work", "promise", "reviews", "steps", "area", "faq"] as const;

/** Hide and reorder top-level sections by id. Pure, tested. */
export function arrangeSections(html: string, hidden: string[], order: string[]) {
  if (!hidden.length && !order.length) return html;
  const re = (id: string) => new RegExp(`<section id="${id}"[\\s\\S]*?</section>\\n?`);
  for (const id of hidden) if ((MOVABLE_SECTIONS as readonly string[]).includes(id)) html = html.replace(re(id), "");
  const wanted = order.filter((id) => (MOVABLE_SECTIONS as readonly string[]).includes(id) && !hidden.includes(id) && re(id).test(html));
  if (wanted.length < 2) return html;
  // Slots: where the wanted sections sit now, in page order; refill them in the customer's order.
  const found = wanted.map((id) => ({ id, m: html.match(re(id))! })).sort((a, b) => a.m.index! - b.m.index!);
  const blocks = new Map(found.map((f) => [f.id, f.m[0]]));
  let out = "", pos = 0;
  found.forEach((f, k) => { out += html.slice(pos, f.m.index!) + blocks.get(wanted[k]!)!; pos = f.m.index! + f.m[0].length; });
  return out + html.slice(pos);
}

/** Headlines quoting Google numbers use the live count and rating, so they always match the reviews bar (owner 2026-12-08). */
export function liveHeadline(h: string, rating: number | null | undefined, count: number | null | undefined): string {
  if (!count) return h;
  return h
    .replace(/^Rated \d(?:\.\d)? stars by [\d,]+ customers\.$/, (m) => rating ? `Rated ${rating.toFixed(1)} stars by ${count.toLocaleString("en-US")} customers.` : m)
    .replace(/^[\d,]+ reviews\. One /, `${count.toLocaleString("en-US")} reviews. One `);
}
