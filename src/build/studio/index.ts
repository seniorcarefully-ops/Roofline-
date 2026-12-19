/**
 * Readypin studio: modern one-page sites for local businesses.
 * 25 designs (each its own hero, navigation, color mode, decoration, cards, buttons and image treatment), tuned per niche
 * with niche palettes, stock photos and wording; a seed then varies palette, fonts, photos, section order and copy
 * within each design, so the variations are practically endless.
 *
 * Facts only from the business (Google listing or what they told us). Stock photos set the mood (hero, bands) and are
 * never shown as the business's own work: the "Our work" gallery uses only their own photos. Sample services are labeled.
 */
import { readFileSync } from "node:fs";
import { NICHES, nicheFor, type Niche } from "./niches.js";
import type { LocalSite } from "../local.js";

export { NICHES, nicheFor };

type Photo = { id: string; url: string; alt: string; color: string | null; author: string; authorUrl: string; download: string };
let LIB: Record<string, Photo[]> | null = null;
export function stockPhotos(key: string): Photo[] {
  if (!LIB) LIB = JSON.parse(readFileSync(new URL("./photos.json", import.meta.url), "utf8")).photos;
  return LIB![key] ?? LIB!.local ?? [];
}
const img = (p: Photo, w: number) => `${p.url}&auto=format&fit=crop&w=${w}&q=72`;

// ---------- design system ----------
type Hero = "overlay" | "split" | "splitL" | "center" | "card" | "mosaic" | "diagonal" | "frame" | "minimal" | "arch" | "band" | "stack";
type Mode = "light" | "paper" | "dark" | "tint" | "bold";
type Deco = "none" | "blobs" | "grid" | "dots" | "waves" | "lines" | "angles" | "glow";
type Card = "shadow" | "outline" | "filled" | "glass" | "flat";
type Btn = "pill" | "square" | "soft";
type Nav = "solid" | "float" | "center" | "transparent";
type Svc = "cards" | "list" | "numbered" | "tiles" | "chips";

export interface Design { id: number; name: string; hero: Hero; nav: Nav; modes: Mode[]; deco: Deco; card: Card; btn: Btn; radius: number[]; fonts: number[]; svc: Svc; band: boolean; upper?: boolean }

/** Head + body font pairs (Google Fonts). */
export const FONT_PAIRS: { head: string; body: string; q: string; weight: number }[] = [
  { head: "Fraunces", body: "Inter", q: "family=Fraunces:opsz,wght@9..144,500;9..144,700&family=Inter:wght@400;500;600", weight: 600 },
  { head: "Playfair Display", body: "Inter", q: "family=Playfair+Display:wght@600;800&family=Inter:wght@400;500;600", weight: 700 },
  { head: "DM Serif Display", body: "DM Sans", q: "family=DM+Serif+Display&family=DM+Sans:wght@400;500;700", weight: 400 },
  { head: "Space Grotesk", body: "Inter", q: "family=Space+Grotesk:wght@500;700&family=Inter:wght@400;500;600", weight: 700 },
  { head: "Sora", body: "Inter", q: "family=Sora:wght@600;800&family=Inter:wght@400;500;600", weight: 700 },
  { head: "Outfit", body: "Outfit", q: "family=Outfit:wght@400;500;700;800", weight: 800 },
  { head: "Manrope", body: "Manrope", q: "family=Manrope:wght@400;500;700;800", weight: 800 },
  { head: "Archivo Black", body: "Archivo", q: "family=Archivo+Black&family=Archivo:wght@400;500;600", weight: 400 },
  { head: "Bricolage Grotesque", body: "Inter", q: "family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,800&family=Inter:wght@400;500;600", weight: 800 },
  { head: "Syne", body: "Inter", q: "family=Syne:wght@600;800&family=Inter:wght@400;500;600", weight: 800 },
  { head: "Cormorant Garamond", body: "Montserrat", q: "family=Cormorant+Garamond:wght@500;700&family=Montserrat:wght@400;500;600", weight: 700 },
  { head: "Lexend", body: "Lexend", q: "family=Lexend:wght@400;500;700;800", weight: 700 },
  { head: "Unbounded", body: "Inter", q: "family=Unbounded:wght@500;800&family=Inter:wght@400;500;600", weight: 800 },
  { head: "Plus Jakarta Sans", body: "Plus Jakarta Sans", q: "family=Plus+Jakarta+Sans:wght@400;500;700;800", weight: 800 },
  { head: "Instrument Serif", body: "Inter", q: "family=Instrument+Serif&family=Inter:wght@400;500;600", weight: 400 },
  { head: "Oswald", body: "Inter", q: "family=Oswald:wght@500;700&family=Inter:wght@400;500;600", weight: 700 },
];
const SERIF = [0, 1, 2, 10, 14], GROT = [3, 4, 8, 9, 12], ROUND = [5, 6, 11, 13], HEAVY = [7, 15, 12, 9];

export const DESIGNS: Design[] = [
  { id: 1, name: "Horizon", hero: "overlay", nav: "transparent", modes: ["light", "paper"], deco: "none", card: "shadow", btn: "pill", radius: [14, 20], fonts: SERIF, svc: "cards", band: true },
  { id: 2, name: "Slate", hero: "split", nav: "solid", modes: ["light", "tint"], deco: "grid", card: "outline", btn: "square", radius: [4, 8], fonts: GROT, svc: "numbered", band: false },
  { id: 3, name: "Bloom", hero: "arch", nav: "float", modes: ["paper", "tint"], deco: "blobs", card: "filled", btn: "pill", radius: [24, 32], fonts: [...SERIF, ...ROUND], svc: "tiles", band: true },
  { id: 4, name: "Bold Block", hero: "band", nav: "solid", modes: ["bold", "light"], deco: "angles", card: "flat", btn: "square", radius: [0, 2], fonts: HEAVY, svc: "numbered", band: true, upper: true },
  { id: 5, name: "Midnight", hero: "overlay", nav: "transparent", modes: ["dark"], deco: "glow", card: "glass", btn: "pill", radius: [16, 22], fonts: [...GROT, ...ROUND], svc: "cards", band: true },
  { id: 6, name: "Editorial", hero: "minimal", nav: "center", modes: ["paper", "light"], deco: "lines", card: "flat", btn: "soft", radius: [0, 6], fonts: SERIF, svc: "list", band: true },
  { id: 7, name: "Mosaic", hero: "mosaic", nav: "solid", modes: ["light", "paper"], deco: "dots", card: "shadow", btn: "pill", radius: [18, 26], fonts: [...ROUND, ...GROT], svc: "tiles", band: false },
  { id: 8, name: "Frame", hero: "frame", nav: "solid", modes: ["paper", "tint"], deco: "none", card: "outline", btn: "square", radius: [0, 4], fonts: [...SERIF, ...GROT], svc: "list", band: true },
  { id: 9, name: "Diagonal", hero: "diagonal", nav: "float", modes: ["light", "dark"], deco: "angles", card: "shadow", btn: "soft", radius: [10, 14], fonts: [...GROT, ...HEAVY], svc: "cards", band: true },
  { id: 10, name: "Card Stack", hero: "card", nav: "transparent", modes: ["light", "tint"], deco: "blobs", card: "glass", btn: "pill", radius: [22, 28], fonts: ROUND, svc: "chips", band: true },
  { id: 11, name: "Center Stage", hero: "center", nav: "center", modes: ["tint", "light"], deco: "waves", card: "filled", btn: "pill", radius: [18, 999], fonts: [...ROUND, ...SERIF], svc: "tiles", band: false },
  { id: 12, name: "Industrial", hero: "splitL", nav: "solid", modes: ["dark", "light"], deco: "grid", card: "outline", btn: "square", radius: [0, 0], fonts: HEAVY, svc: "numbered", band: true, upper: true },
  { id: 13, name: "Sunlit", hero: "split", nav: "float", modes: ["paper"], deco: "glow", card: "shadow", btn: "pill", radius: [20, 28], fonts: [...SERIF, ...ROUND], svc: "cards", band: true },
  { id: 14, name: "Stacked", hero: "stack", nav: "solid", modes: ["light", "paper"], deco: "dots", card: "filled", btn: "soft", radius: [12, 18], fonts: GROT, svc: "list", band: false },
  { id: 15, name: "Monochrome", hero: "minimal", nav: "solid", modes: ["light", "dark"], deco: "lines", card: "outline", btn: "square", radius: [0, 2], fonts: [...GROT, 14], svc: "numbered", band: true },
  { id: 16, name: "Gallery Wall", hero: "mosaic", nav: "center", modes: ["paper", "dark"], deco: "none", card: "flat", btn: "pill", radius: [6, 10], fonts: SERIF, svc: "chips", band: true },
  { id: 17, name: "Wave", hero: "overlay", nav: "float", modes: ["light", "tint"], deco: "waves", card: "shadow", btn: "pill", radius: [16, 24], fonts: [...ROUND, ...GROT], svc: "tiles", band: false },
  { id: 18, name: "Arch Studio", hero: "arch", nav: "center", modes: ["dark", "paper"], deco: "glow", card: "glass", btn: "soft", radius: [28, 40], fonts: [...SERIF, 9], svc: "cards", band: true },
  { id: 19, name: "Poster", hero: "band", nav: "transparent", modes: ["bold"], deco: "dots", card: "flat", btn: "square", radius: [0, 4], fonts: HEAVY, svc: "chips", band: true, upper: true },
  { id: 20, name: "Clean Split", hero: "splitL", nav: "solid", modes: ["light", "paper"], deco: "none", card: "shadow", btn: "pill", radius: [12, 16], fonts: [...ROUND, ...GROT], svc: "cards", band: false },
  { id: 21, name: "Framed Dark", hero: "frame", nav: "transparent", modes: ["dark"], deco: "lines", card: "outline", btn: "soft", radius: [4, 8], fonts: [...SERIF, ...GROT], svc: "list", band: true },
  { id: 22, name: "Spotlight", hero: "card", nav: "solid", modes: ["paper", "dark"], deco: "angles", card: "filled", btn: "pill", radius: [16, 20], fonts: [...GROT, ...SERIF], svc: "numbered", band: true },
  { id: 23, name: "Soft Focus", hero: "center", nav: "float", modes: ["tint", "paper"], deco: "blobs", card: "glass", btn: "pill", radius: [26, 999], fonts: [...SERIF, ...ROUND], svc: "tiles", band: true },
  { id: 24, name: "Grid Works", hero: "stack", nav: "center", modes: ["light", "bold"], deco: "grid", card: "outline", btn: "square", radius: [2, 6], fonts: [...GROT, ...HEAVY], svc: "numbered", band: false },
  { id: 25, name: "Panorama", hero: "diagonal", nav: "transparent", modes: ["paper", "tint", "dark"], deco: "glow", card: "shadow", btn: "pill", radius: [14, 22], fonts: [...SERIF, ...GROT, ...ROUND], svc: "cards", band: true },
];
export const DESIGN_COUNT = DESIGNS.length;

// ---------- helpers ----------
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
function rng(seed: number) { let a = seed >>> 0 || 1; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const pickOf = <T>(r: () => number, a: T[]) => a[Math.floor(r() * a.length)]!;
function shuffle<T>(r: () => number, a: T[]) { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [b[i], b[j]] = [b[j]!, b[i]!]; } return b; }
function lum(hex: string) { const c = hex.replace("#", ""); const [r, g, b] = [0, 2, 4].map((i) => { const v = parseInt(c.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!; }
const onColor = (hex: string) => lum(hex) > 0.45 ? "#111111" : "#ffffff";
const mix = (hex: string, a: number) => `color-mix(in srgb, ${hex} ${Math.round(a * 100)}%, transparent)`;

const ICONS: Record<string, string> = {
  hammer: '<path d="M14 6l4 4M3 21l9-9M12 4l6 6-3 3-6-6z"/>', home: '<path d="M3 11l9-7 9 7M5 10v10h14V10"/>', ruler: '<path d="M3 17L17 3l4 4L7 21zM7 13l2 2M10 10l2 2M13 7l2 2"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6"/>', brush: '<path d="M18 3l3 3-9 9-3-3zM9 12c-3 0-4 2-4 4s-1 3-2 3c4 1 8 0 8-4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', leaf: '<path d="M5 19c0-9 6-14 15-14 0 9-5 15-14 15M5 19l7-7"/>', sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>', drop: '<path d="M12 3s7 7.5 7 12a7 7 0 0 1-14 0c0-4.5 7-12 7-12z"/>', wrench: '<path d="M14.7 6.3a4 4 0 0 0 5 5L21 13l-8 8-3-3 8-8-1.3-1.3a4 4 0 0 0-5-5L14 2z"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>', check: '<path d="M4 12l5 5L20 6"/>', truck: '<path d="M3 6h11v9H3zM14 9h4l3 3v3h-7M7 18a2 2 0 1 0 0 .1M17 18a2 2 0 1 0 0 .1"/>',
  scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.5 8.5L20 20M8.5 15.5L20 4"/>', heart: '<path d="M12 20s-7-4.5-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-2 4.5-9 9-9 9z"/>',
  chat: '<path d="M4 5h16v11H8l-4 4z"/>', paw: '<circle cx="7" cy="9" r="2"/><circle cx="17" cy="9" r="2"/><circle cx="10" cy="5" r="2"/><circle cx="14" cy="5" r="2"/><path d="M7 17c0-3 2.5-5 5-5s5 2 5 5-2.5 3-5 3-5 0-5-3z"/>',
  camera: '<path d="M4 7h4l2-3h4l2 3h4v12H4z"/><circle cx="12" cy="13" r="4"/>', bag: '<path d="M5 8h14l-1 13H6zM9 8V6a3 3 0 0 1 6 0v2"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>', pin: '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>', arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
};
const ico = (k: string, cls = "i") => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[k] ?? ICONS.check}</svg>`;

export interface StudioOpts { design: number; seed: number; accent?: string; niche?: string; services?: string[] | null }
export interface StudioPick { design: number; seed: number; accent: string; photos: string[]; niche: string }

/** Resolve every random choice for one design + seed. Pure, tested: the same inputs always give the same site. */
export function resolve(site: Pick<LocalSite, "name" | "category" | "kind" | "photos">, o: StudioOpts) {
  const d = DESIGNS.find((x) => x.id === o.design) ?? DESIGNS[0]!;
  const niche = o.niche ? NICHES.find((x) => x.key === o.niche) ?? nicheFor(site.category, site.name, site.kind) : nicheFor(site.category, site.name, site.kind);
  const r = rng(o.seed * 7919 + d.id * 104729);
  const drawn = pickOf(r, niche.palettes);  // always drawn, so a given accent doesn't shift the other choices
  const pal = o.accent ? niche.palettes.find(([a]) => a === o.accent) ?? [o.accent, drawn[1]] as [string, string] : drawn;
  const mode = pickOf(r, d.modes), font = FONT_PAIRS[pickOf(r, d.fonts)]!, radius = d.radius[0]! + Math.round(r() * (d.radius[1]! - d.radius[0]!));
  const stock = shuffle(r, stockPhotos(niche.photos)).slice(0, 4);
  const headline = pickOf(r, niche.headlines), sub = pickOf(r, niche.subs);
  const order = shuffle(r, ["services", "process", "reviews", "gallery"]).sort((a, b) => (a === "services" ? -1 : b === "services" ? 1 : 0));
  return { d, niche, pal, mode, font, radius, stock, headline, sub, order, angle: Math.round(r() * 60) - 30, flip: r() > 0.5, ownFirst: site.photos.length > 0 && r() > 0.35 };
}

export function renderStudio(s: LocalSite, o: StudioOpts): string {
  const R = resolve(s, o);
  const { d, niche, pal, mode, font, radius, stock } = R;
  const [accent, accent2] = pal;
  const dark = mode === "dark", bold = mode === "bold";
  const bg = dark ? "#0d1014" : mode === "paper" ? "#faf7f2" : mode === "tint" ? `color-mix(in srgb, ${accent} 6%, #ffffff)` : "#ffffff";
  const ink = dark ? "#f4f4f5" : "#15171a", soft = dark ? "#a1a1aa" : "#5b6068", line = dark ? "rgba(255,255,255,.12)" : "rgba(17,17,17,.1)";
  const panel = dark ? "#161a20" : mode === "paper" ? "#ffffff" : mode === "tint" ? "#ffffff" : "#f6f7f9";
  const fill = (t: string) => t.replace(/\{town\}/g, s.town ?? "your area").replace(/\{name\}/g, s.name);
  const town = s.town;
  const tel = s.phone ? `tel:${s.phone.replace(/[^\d+]/g, "")}` : null;
  const dir = s.mapsUrl ?? (s.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${s.name}, ${s.address}`)}` : null);
  const ownPhotos = s.photos.slice(0, 8);
  const heroSrc = R.ownFirst && ownPhotos[0] ? ownPhotos[0] : stock[0] ? img(stock[0], 2000) : ownPhotos[0] ?? null;
  const heroAlt = R.ownFirst && ownPhotos[0] ? s.name : stock[0]?.alt ?? s.name;
  const usedStock = new Set<string>(); if (!(R.ownFirst && ownPhotos[0]) && stock[0]) usedStock.add(stock[0].id);
  const st = (i: number, w = 1400) => { const p = stock[i]; if (!p) return null; usedStock.add(p.id); return img(p, w); };
  const services = (o.services?.length ? o.services : null) ?? niche.services;
  const sample = !o.services?.length;
  const reviews = s.reviews.filter((r) => r.rating >= 4 && r.text.length > 20).slice(0, 3);
  const today = new Date().toLocaleDateString("en-US", { weekday: "long", timeZone: "America/Los_Angeles" });
  const todayHours = s.hours.find((h) => h.startsWith(today))?.split(": ").slice(1).join(": ") ?? null;
  const cta = tel ? `<a class="btn" href="${tel}">${ico("phone")}${esc(niche.cta)}</a>` : `<a class="btn" href="#contact">${esc(niche.cta)}${ico("arrow")}</a>`;
  const cta2 = tel ? `<a class="btn ghost" href="#contact">Send a message</a>` : dir ? `<a class="btn ghost" href="${esc(dir)}" target="_blank" rel="noopener">${ico("pin")}Directions</a>` : "";
  const eyebrow = [s.category ?? niche.label, town].filter(Boolean).join(" · ");
  const h1 = fill(R.headline);
  const facts = [
    s.rating != null && s.reviewCount ? `<div class="fact">${ico("star")}<b>${s.rating.toFixed(1)}</b><span>${s.reviewCount.toLocaleString("en-US")} Google reviews</span></div>` : "",
    todayHours ? `<div class="fact">${ico("clock")}<b>Today</b><span>${esc(todayHours)}</span></div>` : "",
    town ? `<div class="fact">${ico("pin")}<b>${esc(town)}</b><span>${s.address ? esc(s.address.replace(/, USA$/, "")) : "and nearby"}</span></div>` : "",
    s.phone ? `<div class="fact">${ico("phone")}<b>Call</b><span>${esc(s.phone)}</span></div>` : "",
  ].filter(Boolean);
  const heroText = `<div class="hero-text"><p class="eyebrow">${esc(eyebrow)}</p><h1>${esc(h1)}</h1><p class="lede">${esc(fill(R.sub))}</p><div class="btns">${cta}${cta2}</div></div>`;
  const heroImg = (cls = "hero-img") => heroSrc ? `<div class="${cls}"><img src="${esc(heroSrc)}" alt="${esc(heroAlt)}" loading="eager"></div>` : "";
  const heroes: Record<Hero, () => string> = {
    overlay: () => `<section class="hero h-overlay"${heroSrc ? ` style="--hero:url('${esc(heroSrc)}')"` : ""}><div class="wrap">${heroText}</div></section>`,
    split: () => `<section class="hero h-split"><div class="wrap grid2">${heroText}${heroImg()}</div></section>`,
    splitL: () => `<section class="hero h-split rev"><div class="wrap grid2">${heroImg()}${heroText}</div></section>`,
    center: () => `<section class="hero h-center"><div class="wrap narrow">${heroText}</div>${heroSrc ? `<div class="wrap">${heroImg("hero-img wide")}</div>` : ""}</section>`,
    card: () => `<section class="hero h-card"${heroSrc ? ` style="--hero:url('${esc(heroSrc)}')"` : ""}><div class="wrap"><div class="hero-card">${heroText}</div></div></section>`,
    mosaic: () => { const a = [heroSrc, st(1, 900), st(2, 900)].filter(Boolean) as string[]; return `<section class="hero h-mosaic"><div class="wrap grid2">${heroText}<div class="mosaic">${a.map((u, i) => `<img class="m${i}" src="${esc(u)}" alt="" loading="eager">`).join("")}</div></div></section>`; },
    diagonal: () => `<section class="hero h-diag"><div class="diag-img"${heroSrc ? ` style="--hero:url('${esc(heroSrc)}')"` : ""}></div><div class="wrap">${heroText}</div></section>`,
    frame: () => `<section class="hero h-frame"><div class="wrap grid2">${heroText}${heroSrc ? `<div class="framed"><img src="${esc(heroSrc)}" alt="${esc(heroAlt)}"></div>` : ""}</div></section>`,
    minimal: () => `<section class="hero h-min"><div class="wrap">${heroText}${heroSrc ? heroImg("hero-img strip") : ""}</div></section>`,
    arch: () => `<section class="hero h-split h-arch"><div class="wrap grid2">${heroText}${heroImg("hero-img arch")}</div></section>`,
    band: () => `<section class="hero h-band"><div class="wrap grid2">${heroText}${heroImg()}</div></section>`,
    stack: () => `<section class="hero h-stack"><div class="wrap">${heroText}</div>${heroSrc ? `<div class="stack-img"><img src="${esc(heroSrc)}" alt="${esc(heroAlt)}"></div>` : ""}</section>`,
  };
  const head = (t: string, sub?: string, k?: string) => `<div class="sec-head reveal">${k ? `<p class="eyebrow">${esc(k)}</p>` : ""}<h2>${esc(t)}</h2>${sub ? `<p>${esc(sub)}</p>` : ""}</div>`;
  const svcItems = services.slice(0, 6).map((x, i) => ({ x, i, icon: niche.icons[i % niche.icons.length]! }));
  const svcHtml: Record<Svc, string> = {
    cards: `<div class="svc cards">${svcItems.map((v) => `<div class="card reveal">${ico(v.icon, "i big")}<h3>${esc(v.x)}</h3></div>`).join("")}</div>`,
    list: `<ul class="svc list">${svcItems.map((v) => `<li class="reveal"><span>${esc(v.x)}</span>${ico("arrow")}</li>`).join("")}</ul>`,
    numbered: `<div class="svc numbered">${svcItems.map((v) => `<div class="card reveal"><span class="num">${String(v.i + 1).padStart(2, "0")}</span><h3>${esc(v.x)}</h3></div>`).join("")}</div>`,
    tiles: `<div class="svc tiles">${svcItems.map((v) => `<div class="tile reveal">${ico(v.icon, "i big")}<h3>${esc(v.x)}</h3></div>`).join("")}</div>`,
    chips: `<div class="svc chips">${svcItems.map((v) => `<span class="chip reveal">${ico("check")}${esc(v.x)}</span>`).join("")}</div>`,
  };
  const sections: Record<string, () => string> = {
    services: () => `<section class="sec" id="services"><div class="wrap">${head(sample ? "What we do" : "Services", sample ? "Sample services. You'll confirm your own in the next step." : undefined, niche.label)}${svcHtml[d.svc]}</div></section>`,
    process: () => `<section class="sec alt"><div class="wrap">${head("How it works", undefined, "Simple")}<div class="steps">${[["Get in touch", tel ? "Call or send a message." : "Send a message."], ["Talk it through", "Tell us what you need."], ["Get it done", "We'll take it from there."]].map(([a, b], i) => `<div class="step reveal"><span class="num">${i + 1}</span><h3>${a}</h3><p>${b}</p></div>`).join("")}</div></div></section>`,
    reviews: () => reviews.length ? `<section class="sec" id="reviews"><div class="wrap">${head("What customers say", s.rating != null && s.reviewCount ? `${s.rating.toFixed(1)} stars from ${s.reviewCount.toLocaleString("en-US")} Google reviews` : undefined, "Reviews")}<div class="quotes">${reviews.map((q) => `<figure class="card quote reveal"><div class="stars">${"★".repeat(Math.round(q.rating))}</div><blockquote>${esc(q.text.length > 260 ? q.text.slice(0, 257) + "…" : q.text)}</blockquote><figcaption>${esc(q.author)}${q.when ? ` · ${esc(q.when)}` : ""}</figcaption></figure>`).join("")}</div></div></section>` : "",
    gallery: () => ownPhotos.length >= 3 ? `<section class="sec" id="work"><div class="wrap">${head("Our work", undefined, "Photos")}<div class="gallery">${ownPhotos.slice(R.ownFirst ? 1 : 0, 7).map((u) => `<img class="reveal" src="${esc(u)}" alt="${esc(s.name)}" loading="lazy">`).join("")}</div></div></section>` : "",
  };
  const bandImg = d.band ? st(3, 2000) ?? st(2, 2000) : null;
  const band = bandImg ? `<section class="band" style="--band:url('${esc(bandImg)}')"><div class="wrap"><h2 class="reveal">${esc(town ? `Serving ${town} and nearby` : `Ready when you are`)}</h2>${cta}</div></section>` : "";
  const hours = s.hours.length ? `<div class="card hours"><h3>Hours</h3><ul>${s.hours.map((h) => { const [day, ...t] = h.split(": "); return `<li${h.startsWith(today) ? ' class="today"' : ""}><span>${esc(day)}</span><b>${esc(t.join(": "))}</b></li>`; }).join("")}</ul></div>` : "";
  const contact = `<section class="sec contact" id="contact"><div class="wrap grid2"><div>${head(town ? `Get in touch` : "Contact us", tel ? `Call ${s.phone} or send a message and we'll get back to you.` : "Send a message and we'll get back to you.", "Contact")}
<div class="btns">${tel ? `<a class="btn" href="${tel}">${ico("phone")}${esc(s.phone)}</a>` : ""}${dir ? `<a class="btn ghost" href="${esc(dir)}" target="_blank" rel="noopener">${ico("pin")}Directions</a>` : ""}</div>${s.address ? `<p class="addr">${ico("pin")}${esc(s.address.replace(/, USA$/, ""))}</p>` : ""}${hours}</div>
<form class="card form" onsubmit="event.preventDefault()"><label>Name<input placeholder="Your name"></label><label>Phone or email<input placeholder="How should we reach you?"></label><label>How can we help?<textarea rows="4" placeholder="A few words about what you need"></textarea></label><button class="btn" type="submit">Send message</button><p class="note">${esc(s.formNote)}</p></form></div></section>`;
  const credits = [...usedStock].map((id) => stock.find((p) => p.id === id)).filter(Boolean) as Photo[];
  const credit = credits.length ? `<p class="credit">Photos: ${credits.map((p) => `<a href="${esc(p.authorUrl)}?utm_source=readypin&utm_medium=referral" target="_blank" rel="noopener">${esc(p.author)}</a>`).join(", ")} on <a href="https://unsplash.com/?utm_source=readypin&utm_medium=referral" target="_blank" rel="noopener">Unsplash</a></p>` : "";
  const navLinks = [`<a href="#services">Services</a>`, reviews.length ? `<a href="#reviews">Reviews</a>` : "", `<a href="#contact">Contact</a>`].join("");
  const nav = `<header class="nav n-${d.nav}"><div class="wrap navin"><a class="brand" href="#">${esc(s.name)}</a><nav>${navLinks}</nav>${tel ? `<a class="btn sm" href="${tel}">${ico("phone")}<span>${esc(s.phone)}</span></a>` : `<a class="btn sm" href="#contact">Contact</a>`}</div></header>`;
  const on = onColor(accent), on2 = onColor(accent2);
  const rad = `${radius}px`, radL = `${Math.min(radius * 1.6, 48)}px`;
  const heroDark = ["overlay", "card", "diagonal"].includes(d.hero) && !!heroSrc;
  const deco: Record<Deco, string> = {
    none: "", blobs: `.hero::before{content:"";position:absolute;width:520px;height:520px;border-radius:50%;background:${mix(accent2, .55)};filter:blur(70px);top:-160px;${R.flip ? "left" : "right"}:-140px;z-index:0}`,
    grid: `.hero{background-image:linear-gradient(${line} 1px,transparent 1px),linear-gradient(90deg,${line} 1px,transparent 1px);background-size:56px 56px}`,
    dots: `.hero{background-image:radial-gradient(${mix(accent, .25)} 1.5px,transparent 1.5px);background-size:22px 22px}`,
    waves: `.hero::after{content:"";position:absolute;left:0;right:0;bottom:-1px;height:90px;background:${bg};clip-path:path('M0 60 C 240 0, 480 120, 720 60 S 1200 0, 1440 60 L 1440 90 L 0 90 Z');z-index:1}`,
    lines: `.sec-head h2{border-bottom:2px solid ${ink};padding-bottom:14px}.hero{border-bottom:1px solid ${line}}`,
    angles: `.alt{clip-path:polygon(0 4%,100% 0,100% 96%,0 100%);padding:120px 0}`,
    glow: `.hero::before{content:"";position:absolute;inset:auto;width:700px;height:700px;left:50%;top:-300px;transform:translateX(-50%);background:radial-gradient(circle,${mix(accent, .35)},transparent 65%);z-index:0}`,
  };
  const cardCss: Record<Card, string> = {
    shadow: `background:${panel};box-shadow:0 1px 2px rgba(0,0,0,.05),0 18px 50px rgba(0,0,0,${dark ? ".4" : ".08"})`,
    outline: `background:transparent;border:1.5px solid ${line}`, filled: `background:${mix(accent, dark ? .16 : .08)}`,
    glass: `background:${dark ? "rgba(255,255,255,.06)" : "rgba(255,255,255,.7)"};backdrop-filter:blur(14px);border:1px solid ${dark ? "rgba(255,255,255,.12)" : "rgba(255,255,255,.9)"};box-shadow:0 20px 60px rgba(0,0,0,.08)`,
    flat: `background:${panel}`,
  };
  const btnR = d.btn === "pill" ? "999px" : d.btn === "square" ? `${Math.min(radius, 4)}px` : "12px";
  const css = `:root{--a:${accent};--a2:${accent2};--on:${on};--on2:${on2};--bg:${bg};--ink:${ink};--soft:${soft};--line:${line};--panel:${panel};--r:${rad};--rl:${radL}}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--bg);color:var(--ink);font:400 17px/1.6 '${font.body}',system-ui,sans-serif;-webkit-font-smoothing:antialiased}
img{max-width:100%;display:block}a{color:inherit}.wrap{width:min(1180px,92vw);margin:0 auto;position:relative;z-index:2}.narrow{max-width:820px;text-align:center}
h1,h2,h3{font-family:'${font.head}',Georgia,serif;font-weight:${font.weight};letter-spacing:-.02em;line-height:1.05;margin:0}${d.upper ? "h1,h2{text-transform:uppercase;letter-spacing:-.01em}" : ""}
h1{font-size:clamp(42px,6.4vw,88px)}h2{font-size:clamp(30px,4vw,52px)}h3{font-size:21px;line-height:1.25}
.eyebrow{font:700 12.5px/1 '${font.body}',sans-serif;letter-spacing:.16em;text-transform:uppercase;color:var(--a);margin:0 0 18px}
.lede{font-size:clamp(18px,1.6vw,21px);color:var(--soft);max-width:560px;margin:22px 0 32px}.narrow .lede{margin-inline:auto}
.btns{display:flex;gap:12px;flex-wrap:wrap}.narrow .btns{justify-content:center}
.btn{display:inline-flex;align-items:center;gap:10px;background:var(--a);color:var(--on);border:0;border-radius:${btnR};padding:16px 26px;font:600 16px '${font.body}',sans-serif;text-decoration:none;cursor:pointer;transition:transform .2s,box-shadow .2s;box-shadow:0 10px 30px ${mix(accent, .3)}}
.btn:hover{transform:translateY(-2px);box-shadow:0 16px 40px ${mix(accent, .4)}}.btn.ghost{background:transparent;color:var(--ink);box-shadow:inset 0 0 0 1.5px var(--line)}.btn.sm{padding:10px 18px;font-size:14.5px;box-shadow:none}
.i{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}.i.big{width:34px;height:34px;color:var(--a)}
.nav{position:sticky;top:0;z-index:20;background:${dark ? "rgba(13,16,20,.85)" : "rgba(255,255,255,.85)"};backdrop-filter:blur(14px);border-bottom:1px solid var(--line)}
.n-transparent{position:absolute;left:0;right:0;background:transparent;border:0}${heroDark ? ".n-transparent,.n-transparent .btn.ghost{color:#fff}" : ""}
.n-float{position:fixed;left:0;right:0;top:14px;background:transparent;border:0}.n-float .navin{background:${dark ? "rgba(22,26,32,.8)" : "rgba(255,255,255,.88)"};backdrop-filter:blur(14px);border-radius:999px;padding:10px 12px 10px 24px;box-shadow:0 10px 40px rgba(0,0,0,.12);color:var(--ink)}
.navin{display:flex;align-items:center;gap:24px;min-height:72px}.brand{font:${font.weight} 21px '${font.head}',serif;text-decoration:none;letter-spacing:-.01em;margin-right:auto}
.n-center .navin{justify-content:space-between}.n-center nav{order:-1}.n-center .brand{margin:0 auto;position:absolute;left:50%;transform:translateX(-50%)}
nav{display:flex;gap:26px}nav a{text-decoration:none;font-size:15px;font-weight:500;opacity:.85}nav a:hover{opacity:1;color:var(--a)}
.hero{position:relative;overflow:hidden;padding:${d.nav === "transparent" || d.nav === "float" ? "150px" : "90px"} 0 100px}
.grid2{display:grid;grid-template-columns:1.05fr .95fr;gap:64px;align-items:center}
.hero-img img{width:100%;height:100%;object-fit:cover;border-radius:var(--rl);aspect-ratio:4/5;box-shadow:0 30px 80px rgba(0,0,0,.18)}
.hero-img.wide img{aspect-ratio:21/9;margin-top:56px}.hero-img.strip img{aspect-ratio:3/1;margin-top:64px;border-radius:var(--r)}.hero-img.arch img{border-radius:999px 999px var(--r) var(--r);aspect-ratio:3/4}
.h-overlay,.h-card{background:#111 var(--hero) center/cover;color:#fff;min-height:88vh;display:flex;align-items:center}
.h-overlay::after{content:"";position:absolute;inset:0;background:linear-gradient(${90 + R.angle}deg,rgba(0,0,0,.78),rgba(0,0,0,.25));z-index:1}.h-overlay .lede,.h-card .lede{color:rgba(255,255,255,.86)}.h-overlay .btn.ghost{color:#fff;box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.5)}
.h-overlay .eyebrow{color:var(--a2)}.h-card{align-items:flex-end}.hero-card{max-width:640px;padding:44px;border-radius:var(--rl);${cardCss[d.card === "glass" ? "glass" : "shadow"]};color:var(--ink)}.hero-card .lede{color:var(--soft)!important}
.h-band{background:var(--a);color:var(--on)}.h-band .eyebrow{color:var(--a2)}.h-band .lede{color:inherit;opacity:.85}.h-band .btn{background:var(--a2);color:var(--on2)}.h-band .btn.ghost{background:transparent;color:inherit;box-shadow:inset 0 0 0 1.5px currentColor}
.mosaic{display:grid;grid-template-columns:1fr 1fr;grid-template-rows:220px 220px;gap:14px}.mosaic img{width:100%;height:100%;object-fit:cover;border-radius:var(--r)}.mosaic .m0{grid-row:span 2}
.h-diag{color:#fff;min-height:86vh;display:flex;align-items:center;background:#111}.diag-img{position:absolute;inset:0;background:var(--hero) center/cover;clip-path:polygon(${R.flip ? "0 0,100% 0,100% 100%,0 86%" : "0 0,100% 0,100% 86%,0 100%"})}.diag-img::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,rgba(0,0,0,.8),rgba(0,0,0,.2))}.h-diag .lede{color:rgba(255,255,255,.85)}.h-diag .btn.ghost{color:#fff;box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.5)}
.framed{position:relative}.framed::before{content:"";position:absolute;inset:22px -22px -22px 22px;border:2px solid var(--a);border-radius:var(--r)}.framed img{position:relative;border-radius:var(--r);aspect-ratio:4/5;object-fit:cover}
.h-min h1{font-size:clamp(52px,8.4vw,124px);max-width:14ch}.h-stack{padding-bottom:0}.stack-img{margin-top:60px}.stack-img img{width:100%;height:62vh;object-fit:cover}
.sec{padding:110px 0}.alt{background:${dark ? "#12161c" : mode === "paper" ? "#f3efe7" : mix(accent, .05)}}
.sec-head{max-width:720px;margin-bottom:52px}.sec-head p{color:var(--soft);font-size:18px;margin:16px 0 0}
.card{border-radius:var(--r);padding:30px;${cardCss[d.card]};transition:transform .25s}.card:hover{transform:translateY(-4px)}
.svc.cards,.svc.numbered{display:grid;grid-template-columns:repeat(3,1fr);gap:20px}.svc.cards .card h3{margin-top:22px}
.num{font:${font.weight} 15px '${font.head}',serif;color:var(--a);display:block;margin-bottom:26px;letter-spacing:.08em}
.svc.list{list-style:none;margin:0;padding:0;border-top:1px solid var(--line)}.svc.list li{display:flex;justify-content:space-between;align-items:center;padding:26px 4px;border-bottom:1px solid var(--line);font:${font.weight} clamp(22px,2.6vw,34px) '${font.head}',serif}.svc.list li .i{color:var(--a);width:28px;height:28px}
.svc.tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}.tile{aspect-ratio:1.4;border-radius:var(--rl);padding:28px;display:flex;flex-direction:column;justify-content:space-between;background:${mix(accent, dark ? .18 : .09)};transition:background .3s,transform .3s}.tile:hover{background:var(--a);color:var(--on);transform:translateY(-4px)}.tile:hover .i{color:inherit}
.svc.chips{display:flex;flex-wrap:wrap;gap:12px}.chip{display:inline-flex;align-items:center;gap:10px;padding:16px 24px;border-radius:999px;background:var(--panel);border:1px solid var(--line);font-weight:600;font-size:17px}.chip .i{color:var(--a)}
.steps{display:grid;grid-template-columns:repeat(3,1fr);gap:28px}.step .num{font-size:52px;margin-bottom:12px}.step p{color:var(--soft);margin:8px 0 0}
.quotes{display:grid;grid-template-columns:repeat(3,1fr);gap:20px}.quote{margin:0}.quote blockquote{margin:14px 0 18px;font-size:17.5px}.quote figcaption{color:var(--soft);font-size:14.5px;font-weight:600}.stars{color:#f5a623;letter-spacing:2px}
.gallery{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}.gallery img{width:100%;aspect-ratio:1;object-fit:cover;border-radius:var(--r)}
.band{position:relative;background:#111 var(--band) center/cover;color:#fff;padding:140px 0;text-align:center}.band::before{content:"";position:absolute;inset:0;background:${mix(accent, .72)};mix-blend-mode:multiply}.band::after{content:"";position:absolute;inset:0;background:rgba(0,0,0,.35)}.band h2{margin-bottom:30px}.band .btn{background:#fff;color:#111}
.facts{display:flex;flex-wrap:wrap;gap:14px 40px;padding:30px 0;border-bottom:1px solid var(--line)}.fact{display:grid;grid-template-columns:auto 1fr;column-gap:12px;align-items:center}.fact .i{grid-row:span 2;color:var(--a);width:26px;height:26px}.fact b{font-size:15.5px}.fact span{color:var(--soft);font-size:14px}
.contact .addr{display:flex;gap:10px;align-items:center;color:var(--soft);margin:22px 0}.hours{margin-top:24px}.hours ul{list-style:none;margin:14px 0 0;padding:0}.hours li{display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid var(--line);font-size:15px}.hours li.today{color:var(--a);font-weight:700}
.form{display:flex;flex-direction:column;gap:16px}.form label{display:flex;flex-direction:column;gap:8px;font-weight:600;font-size:14px}.form input,.form textarea{font:inherit;padding:14px 16px;border-radius:12px;border:1.5px solid var(--line);background:${dark ? "#0d1014" : "#fff"};color:var(--ink)}.form .btn{justify-content:center}.note{color:var(--soft);font-size:13px;margin:0}
footer{padding:44px 0;border-top:1px solid var(--line);color:var(--soft);font-size:14px}footer .wrap{display:flex;justify-content:space-between;gap:20px;flex-wrap:wrap}.credit a{color:inherit}
.reveal{opacity:0;transform:translateY(24px);transition:opacity .7s ease,transform .7s ease}.reveal.in{opacity:1;transform:none}
${deco[d.deco]}
@media(max-width:900px){.grid2,.svc.cards,.svc.numbered,.svc.tiles,.steps,.quotes,.gallery{grid-template-columns:1fr}nav{display:none}.btn.sm span{display:none}.hero{padding:120px 0 70px}.h-min h1{font-size:52px}.mosaic{grid-template-rows:160px 160px}.band{background-attachment:scroll}.n-center .brand{position:static;transform:none}}
@media(prefers-reduced-motion:reduce){.reveal{opacity:1;transform:none;transition:none}*{scroll-behavior:auto}}`;
  const body = `${nav}${heroes[d.hero]()}${facts.length ? `<div class="wrap facts">${facts.join("")}</div>` : ""}
${R.order.map((k) => sections[k]!()).join("")}${band}${contact}
<footer><div class="wrap"><span>© ${new Date().getFullYear()} ${esc(s.name)}</span>${credit}</div></footer>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(s.name)}${s.category ? ` · ${esc(s.category)}` : ""}${town ? ` in ${esc(town)}` : ""}</title>
<meta name="description" content="${esc(fill(R.sub))}"><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?${font.q}&display=swap" rel="stylesheet">
<style>${css}</style></head><body>${body}
<script>(function(){var o=new IntersectionObserver(function(e){e.forEach(function(x){if(x.isIntersecting){x.target.classList.add("in");o.unobserve(x.target)}})},{threshold:.12});document.querySelectorAll(".reveal").forEach(function(el){o.observe(el)})})();</script></body></html>`;
}

/** Next distinct design for a business: designs not yet shown come first, then new seeds of the same designs. Pure, tested. */
export function nextPick(site: Pick<LocalSite, "name" | "category" | "kind" | "photos">, shown: { design: number; seed: number }[], salt: number): StudioPick {
  const used = new Set(shown.map((s) => s.design));
  const r = rng(salt + shown.length * 31337);
  const fresh = DESIGNS.filter((d) => !used.has(d.id));
  const design = (fresh.length ? pickOf(r, fresh) : pickOf(r, DESIGNS)).id;
  const seed = 1 + Math.floor(r() * 1e6);
  const R = resolve(site, { design, seed });
  return { design, seed, accent: R.pal[0], photos: R.stock.map((p) => p.id), niche: R.niche.key };
}
