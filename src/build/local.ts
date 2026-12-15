/**
 * Readypin site template for non-trade local businesses (restaurants, shops, care homes).
 * Light, photo-led, one page. Every fact comes from the business's Google listing:
 * name, category, address, phone, hours, rating, reviews and their own photos. Nothing invented;
 * anything missing is simply left out.
 */
export type LocalKind = "food" | "care" | "shop" | "local";

export interface LocalSite {
  kind: LocalKind;
  name: string;
  category: string | null;      // Google's category label, e.g. "Chicken Restaurant"
  town: string | null;
  address: string | null;
  phone: string | null;
  mapsUrl: string | null;
  hours: string[];              // Google's weekday descriptions, e.g. "Monday: 10:30 AM – 9:00 PM"
  rating: number | null;
  reviewCount: number | null;
  reviews: { author: string; rating: number; text: string; when: string }[];
  photos: string[];             // the business's own photos (absolute or root-relative URLs)
  summary: string | null;       // Google's own short description of the place, when it has one
  formNote: string;             // e.g. "Preview: this form becomes active when the site goes live."
  /** One of the designs the customer picks from: layout, type style and accent color. Omit for the niche default. */
  style?: LocalStyle;
}

export interface LocalStyle { layout: "full" | "split"; font: keyof typeof FONTS; accent: string }
/** Type pairings for the design choices. */
export const FONTS = {
  classic: { head: "'Fraunces', Georgia, serif", fonts: "family=Fraunces:opsz,wght@9..144,500;9..144,600&family=Inter:wght@400;500;600" },
  modern: { head: "'Inter Tight', 'Inter', sans-serif", fonts: "family=Inter+Tight:wght@600;700&family=Inter:wght@400;500;600" },
  friendly: { head: "'DM Sans', 'Inter', sans-serif", fonts: "family=DM+Sans:wght@600;700&family=Inter:wght@400;500;600" },
  elegant: { head: "'Lora', Georgia, serif", fonts: "family=Lora:wght@500;600&family=Inter:wght@400;500;600" },
};
/** Accent colors that read well on the light backgrounds, per niche. */
export const ACCENTS: Record<LocalKind, string[]> = {
  food: ["#c2410c", "#9f1239", "#166534", "#1e3a8a"],
  care: ["#3f6f5a", "#5b5f97", "#8a5a44", "#2f6f8f"],
  shop: ["#18181b", "#9d174d", "#0f766e", "#b45309"],
  local: ["#1e40af", "#0f766e", "#b45309", "#15803d", "#7c2d12", "#334155"],
};
/** Every possible design, in a fixed order, so rounds can avoid repeats. */
export function localStyles(kind: LocalKind): LocalStyle[] {
  const out: LocalStyle[] = [];
  for (const accent of ACCENTS[kind]) for (const layout of ["full", "split"] as const) for (const font of Object.keys(FONTS) as (keyof typeof FONTS)[]) out.push({ layout, font, accent });
  return out;
}

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

/** Per-niche look: palette, fonts and wording. Warm and appetizing for food, soft and calm for care. */
const THEME: Record<LocalKind, { bg: string; ink: string; soft: string; accent: string; onAccent: string; head: string; body: string; fonts: string; radius: string;
  cta: string; ctaAlt: string; galleryTitle: string; reviewsTitle: string; visitTitle: string; formTitle: string; formAsk: string[]; formButton: string; tagline: (n: LocalSite) => string }> = {
  food: { bg: "#fbf7f1", ink: "#241c15", soft: "#f2ebe1", accent: "#c2410c", onAccent: "#fff", head: "'Fraunces', Georgia, serif", body: "'Inter', system-ui, sans-serif",
    fonts: "family=Fraunces:opsz,wght@9..144,500;9..144,600&family=Inter:wght@400;500;600", radius: "18px",
    cta: "Call to order", ctaAlt: "Get directions", galleryTitle: "From our kitchen", reviewsTitle: "What our guests say", visitTitle: "Come see us",
    formTitle: "Send us a message", formAsk: ["Catering or a large order", "A question", "Something else"], formButton: "Send message",
    tagline: (n) => n.town ? `${n.category ?? "Local favorite"} in ${n.town}` : n.category ?? "Local favorite" },
  care: { bg: "#f7f8f5", ink: "#1f2a24", soft: "#eaf0ea", accent: "#3f6f5a", onAccent: "#fff", head: "'Lora', Georgia, serif", body: "'Inter', system-ui, sans-serif",
    fonts: "family=Lora:wght@500;600&family=Inter:wght@400;500;600", radius: "22px",
    cta: "Schedule a visit", ctaAlt: "Get directions", galleryTitle: "Inside our home", reviewsTitle: "What families say", visitTitle: "Visit us",
    formTitle: "Schedule a visit", formAsk: ["Schedule a visit", "Ask about availability", "A question"], formButton: "Request a visit",
    tagline: (n) => n.town ? `${n.category ?? "Care home"} in ${n.town}` : n.category ?? "Care home" },
  shop: { bg: "#fafafa", ink: "#18181b", soft: "#f1f1f3", accent: "#18181b", onAccent: "#fff", head: "'Inter Tight', 'Inter', sans-serif", body: "'Inter', system-ui, sans-serif",
    fonts: "family=Inter+Tight:wght@600;700&family=Inter:wght@400;500;600", radius: "16px",
    cta: "Call us", ctaAlt: "Get directions", galleryTitle: "Take a look", reviewsTitle: "What customers say", visitTitle: "Visit us",
    formTitle: "Send us a message", formAsk: ["A question", "Book a visit", "Something else"], formButton: "Send message",
    tagline: (n) => n.town ? `${n.category ?? "Local shop"} in ${n.town}` : n.category ?? "Local shop" },
  local: { bg: "#f8fafc", ink: "#0f172a", soft: "#eef2f7", accent: "#1e40af", onAccent: "#fff", head: "'Inter Tight', 'Inter', sans-serif", body: "'Inter', system-ui, sans-serif",
    fonts: "family=Inter+Tight:wght@600;700&family=Inter:wght@400;500;600", radius: "16px",
    cta: "Call us", ctaAlt: "Get directions", galleryTitle: "Our work", reviewsTitle: "What customers say", visitTitle: "Find us",
    formTitle: "Send us a message", formAsk: ["A question", "A quote", "Something else"], formButton: "Send message",
    tagline: (n) => n.town ? `${n.category ?? "Local business"} in ${n.town}` : n.category ?? "Local business" },
};

const PHONE = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>`;
const PIN = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>`;
const CLOCK = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`;
const stars = (n: number) => `<span class="stars" aria-label="${n.toFixed(1)} stars">${"★".repeat(Math.round(n))}<i>${"★".repeat(5 - Math.round(n))}</i></span>`;

export function renderLocal(s: LocalSite): string {
  const base = THEME[s.kind];
  const t = s.style ? { ...base, accent: s.style.accent, head: FONTS[s.style.font].head, fonts: FONTS[s.style.font].fonts } : base;
  const split = s.style?.layout === "split";
  const tel = s.phone ? `tel:${s.phone.replace(/[^\d+]/g, "")}` : null;
  const dir = s.mapsUrl ?? (s.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${s.name}, ${s.address}`)}` : null);
  const [hero, ...rest] = s.photos;
  const gallery = rest.slice(0, 7);
  const reviews = s.reviews.filter((r) => r.rating >= 4 && r.text.length > 20).slice(0, 3);
  const today = new Date().toLocaleDateString("en-US", { weekday: "long", timeZone: "America/Los_Angeles" });
  const todayHours = s.hours.find((h) => h.startsWith(today))?.split(": ").slice(1).join(": ") ?? null;
  const callBtn = tel ? `<a class="btn" href="${tel}">${PHONE}${esc(s.kind === "care" ? "Call to schedule a visit" : t.cta)}</a>` : `<a class="btn" href="#contact">${esc(t.cta)}</a>`;
  const dirBtn = dir ? `<a class="btn ghost" href="${esc(dir)}" target="_blank" rel="noopener">${PIN}${esc(t.ctaAlt)}</a>` : "";
  const facts = [
    s.rating != null && s.reviewCount ? `<div>${stars(s.rating)}<b>${s.rating.toFixed(1)}</b><span>${s.reviewCount.toLocaleString("en-US")} Google reviews</span></div>` : "",
    todayHours ? `<div>${CLOCK}<b>Today</b><span>${esc(todayHours)}</span></div>` : "",
    s.address ? `<div>${PIN}<b>${esc(s.town ?? "Address")}</b><span>${esc(s.address.replace(/, USA$/, ""))}</span></div>` : "",
  ].filter(Boolean);

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(s.name)}${s.town ? ` · ${esc(s.town)}` : ""}</title><meta name="description" content="${esc(t.tagline(s))}.${s.phone ? ` Call ${esc(s.phone)}.` : ""}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?${t.fonts}&display=swap" rel="stylesheet">
<style>
:root{--bg:${t.bg};--ink:${t.ink};--soft:${t.soft};--accent:${t.accent};--on:${t.onAccent};--r:${t.radius};--mute:color-mix(in srgb,var(--ink) 62%,transparent);--line:color-mix(in srgb,var(--ink) 12%,transparent)}
*{box-sizing:border-box;margin:0;padding:0}html{scroll-behavior:smooth}
body{font:17px/1.6 ${t.body};color:var(--ink);background:var(--bg);-webkit-font-smoothing:antialiased}
h1,h2,h3{font-family:${t.head};font-weight:600;letter-spacing:-.015em;line-height:1.08}
a{color:inherit}.wrap{max-width:1160px;margin:0 auto;padding:0 24px}
svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex:none}
.btn{display:inline-flex;align-items:center;gap:10px;background:var(--accent);color:var(--on);text-decoration:none;font-weight:600;font-size:16px;padding:15px 24px;border-radius:999px;border:0;cursor:pointer;transition:transform .15s,opacity .15s}
.btn:hover{transform:translateY(-1px);opacity:.94}.btn.ghost{background:rgba(255,255,255,.16);color:#fff;border:1px solid rgba(255,255,255,.5);backdrop-filter:blur(8px)}
header{position:absolute;inset:0 0 auto;z-index:5;color:#fff}header .wrap{display:flex;align-items:center;justify-content:space-between;min-height:84px;gap:16px}
.brand{font-family:${t.head};font-size:22px;font-weight:600;text-decoration:none;text-shadow:0 1px 12px rgba(0,0,0,.25)}
header nav{display:flex;gap:28px;font-weight:500;font-size:15px}header nav a{text-decoration:none;opacity:.92}header .btn{padding:11px 18px;font-size:15px}
.hero{position:relative;min-height:min(780px,92svh);display:flex;align-items:flex-end;color:#fff;background:#2b2b2b center/cover no-repeat}
.hero:after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.38) 0%,rgba(0,0,0,.05) 35%,rgba(0,0,0,.62) 100%)}
.hero .wrap{position:relative;z-index:2;padding-bottom:72px;width:100%}.hero .k{font-size:15px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;opacity:.92}
.hero h1{font-size:clamp(44px,7vw,88px);margin:14px 0 26px;max-width:880px;text-wrap:balance}.hero .row{display:flex;gap:12px;flex-wrap:wrap}
.facts{position:relative;z-index:3;margin-top:-44px}.facts .wrap{display:grid;grid-template-columns:repeat(${Math.max(facts.length, 1)},1fr);gap:0;background:#fff;border-radius:var(--r);box-shadow:0 20px 60px rgba(0,0,0,.08);padding:0}
.facts div{display:grid;grid-template-columns:auto 1fr;column-gap:12px;align-items:center;padding:24px 28px;border-left:1px solid var(--line)}.facts div:first-child{border-left:0}
.facts b{font-size:17px}.facts span{grid-column:2;color:var(--mute);font-size:14.5px}.facts svg{color:var(--accent);grid-row:span 2;width:22px;height:22px}.facts .stars{grid-row:span 2}
.stars{color:#f5a623;letter-spacing:1px;font-size:15px}.stars i{font-style:normal;color:#ddd}
section{padding:110px 0}.kick{color:var(--accent);font-weight:600;font-size:14px;letter-spacing:.1em;text-transform:uppercase}
.intro{display:grid;grid-template-columns:1.05fr 1fr;gap:72px;align-items:center}.intro h2{font-size:clamp(34px,4.4vw,54px);margin:12px 0 18px}.intro p{color:var(--mute);font-size:18.5px;max-width:520px}
.intro img{width:100%;aspect-ratio:4/5;object-fit:cover;border-radius:var(--r);display:block}
.gal h2,.rev h2,.visit h2{font-size:clamp(32px,4vw,48px);margin-top:10px}
.grid{display:grid;grid-template-columns:repeat(4,1fr);grid-auto-rows:240px;gap:14px;margin-top:40px}.grid img{width:100%;height:100%;object-fit:cover;border-radius:calc(var(--r) - 4px);display:block}
.grid:not(.even) img:nth-child(1){grid-column:span 2;grid-row:span 2}.grid:not(.even) img:nth-child(4){grid-row:span 2}.grid.even{grid-template-columns:repeat(var(--n),1fr);grid-auto-rows:320px}
.rev{background:var(--soft)}.rev .head{display:flex;justify-content:space-between;align-items:end;gap:24px;flex-wrap:wrap}.rev .score{text-align:right}.rev .score b{font-family:${t.head};font-size:56px;line-height:1}.rev .score span{display:block;color:var(--mute);font-size:14.5px}
.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;margin-top:40px}.cards figure{background:#fff;border-radius:var(--r);padding:30px;display:flex;flex-direction:column;gap:16px}
.cards blockquote{font-family:${t.head};font-size:19px;line-height:1.45;flex:1}.cards figcaption{display:flex;align-items:center;gap:12px;font-weight:600;font-size:15px}.cards figcaption i{width:38px;height:38px;border-radius:50%;background:var(--soft);color:var(--accent);display:grid;place-items:center;font-style:normal}
.cards small{display:block;font-weight:400;color:var(--mute);font-size:13px}.more{margin-top:22px;font-size:14px;color:var(--mute)}
.visit .grid2{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-top:40px}.panel{background:#fff;border-radius:var(--r);padding:34px}
.panel h3{font-size:22px;margin-bottom:16px}.hours{list-style:none}.hours li{display:flex;justify-content:space-between;gap:16px;padding:10px 0;border-top:1px solid var(--line);font-size:16px}.hours li:first-child{border-top:0}.hours li.now{font-weight:600;color:var(--accent)}
.addr{display:flex;gap:12px;align-items:flex-start;font-size:17px;margin-bottom:22px}.addr svg{color:var(--accent);margin-top:4px}.panel .btn{margin-top:6px}.panel .line{display:flex;gap:10px;flex-wrap:wrap}
form{display:grid;gap:12px}.opts{display:flex;flex-wrap:wrap;gap:8px}.opts label{cursor:pointer}.opts input{position:absolute;opacity:0}.opts span{display:inline-block;padding:8px 14px;border-radius:999px;border:1.5px solid var(--line);font-size:14px;font-weight:500}
.opts input:checked+span{border-color:var(--accent);color:var(--accent)}form input[type=text],form input[type=tel],form textarea{font:inherit;font-size:16px;padding:14px 16px;border:1px solid var(--line);border-radius:12px;background:var(--bg);width:100%}
form .btn{justify-content:center}.note{font-size:13.5px;color:var(--mute)}
footer{padding:44px 0 90px;border-top:1px solid var(--line);font-size:14px;color:var(--mute)}footer .wrap{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}
.bar{display:none}
.hero.split{min-height:auto;color:var(--ink);background:var(--bg)!important;padding:130px 0 90px}.hero.split:after{display:none}.hero.split .wrap{display:grid;grid-template-columns:1.1fr 1fr;gap:56px;align-items:center;padding-bottom:0}
.hero.split .k{color:var(--accent)}.hero.split .ph{aspect-ratio:4/5;border-radius:var(--r);background:var(--soft) center/cover no-repeat;box-shadow:0 30px 80px rgba(0,0,0,.12)}.hero.split .btn.ghost{background:var(--soft);color:var(--ink);border-color:var(--line)}
body.split header{color:var(--ink)}body.split .brand{text-shadow:none}body.split .facts{margin-top:0}
@media(max-width:860px){.hero.split{padding:110px 0 48px}.hero.split .wrap{grid-template-columns:1fr;gap:28px}header nav{display:none}header .hp{display:none}header .btn{padding:11px}.brand{font-size:19px}.facts .wrap{grid-template-columns:1fr}.facts div{border-left:0;border-top:1px solid var(--line)}.facts div:first-child{border-top:0}
.intro,.visit .grid2,.cards{grid-template-columns:1fr}.intro{gap:32px}.grid{grid-template-columns:1fr 1fr;grid-auto-rows:160px}.grid img:nth-child(4){grid-row:auto}.grid.even{grid-template-columns:1fr 1fr;grid-auto-rows:200px}
section{padding:72px 0}.rev .score{text-align:left}.hero .wrap{padding-bottom:64px}
.bar{display:flex;position:fixed;left:12px;right:12px;bottom:12px;z-index:9;gap:8px}.bar .btn{flex:1;justify-content:center;box-shadow:0 10px 30px rgba(0,0,0,.25)}.bar .ghost{background:#fff;color:var(--ink);border-color:var(--line)}}
</style></head><body${split ? ` class="split"` : ""}>
<header><div class="wrap"><a class="brand" href="#">${esc(s.name)}</a><nav>${gallery.length ? `<a href="#photos">Photos</a>` : ""}${reviews.length ? `<a href="#reviews">Reviews</a>` : ""}<a href="#visit">${esc(t.visitTitle)}</a><a href="#contact">Contact</a></nav>${tel ? `<a class="btn" href="${tel}" aria-label="Call ${esc(s.phone!)}">${PHONE}<span class="hp">${esc(s.phone!)}</span></a>` : ""}</div></header>
${split ? `<div class="hero split"><div class="wrap"><div><div class="k">${esc(t.tagline(s))}</div><h1>${esc(s.name)}</h1><div class="row">${callBtn}${dirBtn}</div></div>
<div class="ph" style="${hero ? `background-image:url('${esc(hero)}')` : `background:linear-gradient(135deg,var(--accent),var(--soft))`}"></div></div></div>` : `<div class="hero" style="${hero ? `background-image:url('${esc(hero)}')` : `background:linear-gradient(135deg,var(--accent),#1b1b1b)`}"><div class="wrap">
<div class="k">${esc(t.tagline(s))}</div><h1>${esc(s.name)}</h1><div class="row">${callBtn}${dirBtn}</div></div></div>`}
${facts.length ? `<div class="facts"><div class="wrap">${facts.join("")}</div></div>` : ""}
${s.summary || gallery[0] ? `<section><div class="wrap intro"><div><span class="kick">${esc(s.kind === "care" ? "Welcome" : "About us")}</span><h2>${esc(s.kind === "care" ? `A home for your loved one${s.town ? ` in ${s.town}` : ""}.` : s.kind === "food" ? `Made fresh${s.town ? ` in ${s.town}` : ""}.` : `Welcome to ${s.name}.`)}</h2>
<p>${esc(s.summary ?? (s.kind === "care" ? `Come see ${s.name} for yourself. Call to ask questions or set up a time to visit.` : `Stop by and see us${s.town ? ` in ${s.town}` : ""}, or call ahead.`))}</p></div>${gallery[0] ? `<img src="${esc(gallery[0])}" alt="" loading="lazy">` : ""}</div></section>` : ""}
${gallery.length > 1 ? `<section class="gal" id="photos" style="padding-top:0"><div class="wrap"><span class="kick">Photos</span><h2>${esc(t.galleryTitle)}</h2>
<div class="grid${gallery.length - 1 >= 6 ? "" : " even"}" style="--n:${Math.min(gallery.length - 1, 3)}">${gallery.slice(1, 7).map((u) => `<img src="${esc(u)}" alt="" loading="lazy">`).join("")}</div></div></section>` : ""}
${reviews.length ? `<section class="rev" id="reviews"><div class="wrap"><div class="head"><div><span class="kick">Reviews</span><h2>${esc(t.reviewsTitle)}</h2></div>
${s.rating != null && s.reviewCount ? `<div class="score"><b>${s.rating.toFixed(1)}</b>${stars(s.rating)}<span>${s.reviewCount.toLocaleString("en-US")} reviews on Google</span></div>` : ""}</div>
<div class="cards">${reviews.map((r) => `<figure>${stars(r.rating)}<blockquote>“${esc(r.text.length > 220 ? r.text.slice(0, 217).trimEnd() + "…" : r.text)}”</blockquote><figcaption><i>${esc(r.author.slice(0, 1).toUpperCase())}</i><span>${esc(r.author)}<small>${esc(r.when)} · Google</small></span></figcaption></figure>`).join("")}</div>
${s.mapsUrl ? `<p class="more">Real reviews from Google, shown as written. <a href="${esc(s.mapsUrl)}" target="_blank" rel="noopener">Read them all on Google</a></p>` : ""}</div></section>` : ""}
<section class="visit" id="visit"><div class="wrap"><span class="kick">${esc(t.visitTitle)}</span><h2>${s.town ? `Find us in ${esc(s.town)}` : "Find us"}</h2>
<div class="grid2"><div class="panel">${s.address ? `<div class="addr">${PIN}<span>${esc(s.address.replace(/, USA$/, ""))}</span></div>` : ""}
${s.hours.length ? `<h3>Hours</h3><ul class="hours">${s.hours.map((h) => { const [d, ...x] = h.split(": "); return `<li${d === today ? ` class="now"` : ""}><span>${esc(d)}</span><span>${esc(x.join(": "))}</span></li>`; }).join("")}</ul>` : ""}
<div class="line" style="margin-top:22px">${tel ? `<a class="btn" href="${tel}">${PHONE}${esc(s.phone!)}</a>` : ""}${dir ? `<a class="btn" style="background:var(--soft);color:var(--ink)" href="${esc(dir)}" target="_blank" rel="noopener">${PIN}Directions</a>` : ""}</div></div>
<div class="panel" id="contact"><h3>${esc(t.formTitle)}</h3><form onsubmit="event.preventDefault();this.querySelector('.note').textContent=${esc(JSON.stringify(s.formNote))}">
<div class="opts">${t.formAsk.map((a, i) => `<label><input type="radio" name="about" value="${esc(a)}"${i ? "" : " checked"}><span>${esc(a)}</span></label>`).join("")}</div>
<input type="text" name="name" placeholder="Your name" autocomplete="name" aria-label="Your name"><input type="tel" name="phone" placeholder="Phone" autocomplete="tel" aria-label="Phone">
<textarea name="msg" rows="3" placeholder="Message (optional)" aria-label="Message"></textarea><button class="btn" type="submit">${esc(t.formButton)}</button><p class="note">${esc(s.formNote)}</p></form></div></div></div></section>
<footer><div class="wrap"><span>© ${new Date().getFullYear()} ${esc(s.name)}${s.address ? ` · ${esc(s.address.replace(/, USA$/, ""))}` : ""}</span><span>${s.phone ? esc(s.phone) : ""}</span></div></footer>
<div class="bar">${tel ? `<a class="btn" href="${tel}">${PHONE}Call</a>` : ""}${dir ? `<a class="btn ghost" href="${esc(dir)}" target="_blank" rel="noopener">${PIN}Directions</a>` : ""}</div>
</body></html>`;
}
