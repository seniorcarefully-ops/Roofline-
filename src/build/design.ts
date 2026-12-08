import { createHash } from "node:crypto";

/**
 * Per-business design choices so no two previews look alike. Deterministic:
 * the same business always gets the same design (stable across rebuilds).
 */
export type Layout = "bold" | "light" | "split" | "classic" | "craftsman" | "steel" | "neighbor" | "reviewwall" | "onecall";
/** Original 4 plus the 5 templates Micah picked from the design canvas (2026-12-08); all are in the mix. */
export const LAYOUTS: Layout[] = ["bold", "light", "split", "classic", "craftsman", "steel", "neighbor", "reviewwall", "onecall"];

export const FONT_PAIRS = [
  { head: "Inter Tight", body: "Inter", url: "family=Inter:wght@400;500;600;700&family=Inter+Tight:wght@600;700;800" },
  { head: "Fraunces", body: "Inter", url: "family=Inter:wght@400;500;600;700&family=Fraunces:opsz,wght@9..144,600;9..144,700" },
  { head: "Archivo", body: "Archivo", url: "family=Archivo:wght@400;500;600;700;800" },
  { head: "Manrope", body: "Manrope", url: "family=Manrope:wght@400;500;600;700;800" },
];

/** Fonts that belong to a template (the template always uses them). */
export const SKIN_FONTS: Partial<Record<Layout, { head: string; body: string; url: string }>> = {
  craftsman: FONT_PAIRS[1]!,
  steel: { head: "Space Grotesk", body: "Inter", url: "family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700" },
  neighbor: FONT_PAIRS[3]!,
  reviewwall: { head: "DM Sans", body: "DM Sans", url: "family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,700;9..40,800" },
  onecall: FONT_PAIRS[0]!,
};
export const ALL_FONTS = [...FONT_PAIRS, SKIN_FONTS.steel!, SKIN_FONTS.reviewwall!];
/** The font pair a layout actually renders with. */
export const fontsFor = <F extends { head: string }>(layout: Layout, f: F): F => (SKIN_FONTS[layout] as F | undefined) ?? f;

/** Curated accents used only when the business has no usable brand color of its own. */
export const FALLBACK_ACCENTS = ["#e2561b", "#1f4e79", "#2f6b3a", "#9a3b26", "#3d5a73", "#7a4b16", "#0f766e"];

const h = (seed: string, salt: string) => parseInt(createHash("sha1").update(`${seed}:${salt}`).digest("hex").slice(0, 8), 16);

export interface DesignFacts { rating: number | null; count: number | null; city: string | null; licensedSince: number | null; state: string | null; years?: number | null; founded?: number | null; trade?: string; cityFull?: string | null }

/** Headlines built only from verified facts; empty when facts are thin. */
export function factHeadlines(f: DesignFacts, one: string): string[] {
  const out: string[] = [];
  // Service + city, like most top roofing sites (also what people search for).
  if (f.cityFull && f.trade) out.push(`${f.trade[0]!.toUpperCase() + f.trade.slice(1)} in ${f.cityFull}.`);
  if (f.rating && f.count && f.rating >= 4.7 && f.count >= 10) out.push(`Rated ${f.rating.toFixed(1)} stars by ${f.count} customers.`);
  if (f.rating && f.count && f.rating >= 4.5 && f.count >= 25 && f.city) out.push(`${f.count} reviews. One ${f.city} ${one}.`);
  if (f.years && f.years >= 5) out.push(`${f.years}+ years of ${f.trade ?? "experience"}${f.city ? ` in ${f.city}` : ""}.`);
  if (f.founded && f.founded <= new Date().getFullYear() - 5) out.push(`${f.trade ? f.trade[0]!.toUpperCase() + f.trade.slice(1) : "Serving"}${f.city ? ` in ${f.city}` : ""} since ${f.founded}.`);
  if (f.licensedSince && f.licensedSince <= new Date().getFullYear() - 5) out.push(`Licensed in ${f.state ?? "Washington"} since ${f.licensedSince}.`);
  return out;
}

export function chooseDesign(seed: string, bank: string[], facts: string[]) {
  const layout = LAYOUTS[h(seed, "layout") % LAYOUTS.length]!;
  const fonts = FONT_PAIRS[h(seed, "fonts") % FONT_PAIRS.length]!;
  // Prefer a fact headline when one exists (more personal), otherwise a general one.
  const pool = facts.length && h(seed, "fact") % 3 !== 0 ? facts : bank;
  const headline = pool[h(seed, "headline") % pool.length]!;
  const accent = FALLBACK_ACCENTS[h(seed, "accent") % FALLBACK_ACCENTS.length]!;
  const heroTag = layout === "light" || layout === "split" ? (h(seed, "herotag") % 2 ? "home" : "hero") : "hero";
  return { layout, fonts, headline, accent, heroTag };
}

/** Number of styles a prospect can flip through on their preview. */
export const STYLE_COUNT = 3;
/** Style k of a base design: a different layout and font pairing, same words, photos and colors. Pure, tested. */
export function styleVariant<T extends { layout: Layout; fonts: (typeof FONT_PAIRS)[number]; heroTag: string }>(D: T, k: number): T {
  const step = ((Math.trunc(k) % STYLE_COUNT) + STYLE_COUNT) % STYLE_COUNT;
  if (!step) return D;
  const layout = LAYOUTS[(LAYOUTS.indexOf(D.layout) + step) % LAYOUTS.length]!;
  const fonts = FONT_PAIRS[(FONT_PAIRS.indexOf(D.fonts) + step) % FONT_PAIRS.length]!;
  return { ...D, layout, fonts, heroTag: layout === "light" || layout === "split" ? D.heroTag : "hero" };
}
