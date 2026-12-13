import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export interface Photo { id: string; tag: string; alt: string | null; raw: string; author: string; authorUrl: string; page: string }

const DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "assets");
const LIBS = new Map<string, Photo[]>();
/** Niches with no stock library: never fall back to roofing photos (only the business's own photos). */
const NO_STOCK = new Set(["food", "care", "shop", "local"]);
function lib(niche: string): Photo[] {
  if (!LIBS.has(niche)) {
    let l: Photo[];
    try { l = JSON.parse(readFileSync(join(DIR, `photo-library.${niche}.json`), "utf8")); }
    catch { l = NO_STOCK.has(niche) ? [] : JSON.parse(readFileSync(join(DIR, "photo-library.json"), "utf8")); } // roofing / default
    LIBS.set(niche, l);
  }
  return LIBS.get(niche)!;
}

/** Unsplash requires hotlinking; size/crop via its image CDN parameters. */
export const photoUrl = (p: Photo, w: number, h?: number) =>
  `${p.raw}&w=${w}${h ? `&h=${h}&fit=crop` : ""}&q=72&auto=format`;

/** Deterministic pick per business so each site differs but stays stable across rebuilds. */
export function pickPhoto(tag: string, seed: string, skip: Set<string> = new Set(), niche = "roofing"): Photo | null {
  const pool = lib(niche).filter((p) => p.tag === tag && !skip.has(p.id));
  if (!pool.length) return null;
  const n = parseInt(createHash("sha1").update(`${seed}:${tag}`).digest("hex").slice(0, 8), 16);
  return pool[n % pool.length]!;
}

export function serviceTag(service: string): string {
  const s = service.toLowerCase();
  if (/leak|detect|moisture|thermal/.test(s)) return "inspection";
  if (/slab|pipe|water line|sewer/.test(s)) return "repair";
  if (s.includes("repair")) return "repair";
  if (s.includes("replace") || s.includes("new roof") || s.includes("install")) return "replacement";
  if (s.includes("inspect")) return "inspection";
  if (s.includes("gutter")) return "gutters";
  if (s.includes("metal")) return "metal";
  if (/tile|clay|slate/.test(s)) return "tile";
  if (/commercial|flat|tpo|epdm|membrane|coating/.test(s)) return "commercial";
  if (/storm|hail|wind|insurance|emergency/.test(s)) return "storm";
  return "shingles";
}

/** Any unused photo from the niche library (deterministic per business); reuses only if all are taken. */
export function pickAny(seed: string, skip: Set<string> = new Set(), niche = "roofing"): Photo | null {
  const all = lib(niche);
  const pool = all.filter((p) => !skip.has(p.id) && p.tag !== "hero");
  const from = pool.length ? pool : all;
  if (!from.length) return null;
  const n = parseInt(createHash("sha1").update(`${seed}:any:${skip.size}`).digest("hex").slice(0, 8), 16);
  return from[n % from.length]!;
}

/** A library photo by id (used to keep a purchased site's exact photos). */
export function photoById(id: string, niche = "roofing"): Photo | null {
  return lib(niche).find((p) => p.id === id) ?? null;
}
