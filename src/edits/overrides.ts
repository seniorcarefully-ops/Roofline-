import type { BuildBrief } from "../build/brief.js";

/**
 * Customer-requested changes, stored on the prospect and applied on top of gathered facts.
 * Everything here was stated by the customer about their own business (provenance kept in `sources`).
 */
export interface Overrides {
  phone?: { display: string; e164: string };
  hours?: string[];
  services?: string[];
  serviceArea?: string[];
  headline?: string;
  addHighlights?: string[];
  removeHighlights?: string[];
  accent?: string;
  photos?: string[];       // customer-uploaded photo URLs (dashboard)
  heroPhoto?: string | null; // customer asked for this one as the top background
  logo?: string | null;    // customer-uploaded logo URL (dashboard)
  sections?: { team?: { name: string; role: string; photo: string }[]; gallery?: { photo: string; caption: string }[];
    warranty?: string | null; financing?: string | null; certifications?: string[];
    story?: { title: string; text: string; photo: string | null } | null };
  sources?: string[];
}

/** One edit the AI proposes. Code decides whether it is allowed. */
export type Op =
  | { field: "phone"; value: string }
  | { field: "hours"; value: string[] }
  | { field: "services"; action: "set" | "add" | "remove"; value: string[] }
  | { field: "serviceArea"; action: "set" | "add" | "remove"; value: string[] }
  | { field: "headline"; value: string }
  | { field: "highlight"; action: "add" | "remove"; value: string }
  | { field: "accent"; value: string };

const clean = (s: string, max: number) => String(s ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
const DAY = /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday): .{2,40}$/;

export function toE164(us: string): string | null {
  const d = us.replace(/\D/g, "");
  if (d.length === 10) return `+1${d}`;
  if (d.length === 11 && d.startsWith("1")) return `+${d}`;
  return null;
}

/** Validate and apply ops to the current overrides. Returns new overrides or the first error. Pure, tested. */
export function applyOps(cur: Overrides, ops: Op[], base: Pick<BuildBrief, "services" | "serviceArea">, requestId: number):
  { ok: true; overrides: Overrides } | { ok: false; error: string } {
  const o: Overrides = JSON.parse(JSON.stringify(cur ?? {}));
  const list = (curList: string[] | undefined, fallback: string[], action: "set" | "add" | "remove", vals: string[], max: number) => {
    const v = vals.map((x) => clean(x, 50)).filter((x) => x.length >= 2);
    let next = action === "set" ? v : action === "add" ? [...(curList ?? fallback), ...v] : (curList ?? fallback).filter((x) => !v.some((r) => r.toLowerCase() === x.toLowerCase()));
    next = next.filter((x, i, a) => a.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);
    return next.slice(0, max);
  };
  for (const op of ops) {
    switch (op.field) {
      case "phone": {
        const e164 = toE164(op.value);
        if (!e164) return { ok: false, error: `not a valid US phone number: ${op.value}` };
        const d = e164.slice(2);
        o.phone = { display: `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`, e164 };
        break;
      }
      case "hours": {
        const h = op.value.map((x) => clean(x, 60));
        if (h.length !== 7 || !h.every((x) => DAY.test(x))) return { ok: false, error: "hours must list all 7 days like 'Monday: 8:00 AM – 5:00 PM'" };
        o.hours = h;
        break;
      }
      case "services": {
        const s = list(o.services, base.services, op.action, op.value, 8);
        if (!s.length) return { ok: false, error: "a site needs at least one service" };
        o.services = s;
        break;
      }
      case "serviceArea": o.serviceArea = list(o.serviceArea, base.serviceArea, op.action, op.value, 15); break;
      case "headline": {
        const h = clean(op.value, 80);
        if (h.length < 4) return { ok: false, error: "headline too short" };
        o.headline = h;
        break;
      }
      case "highlight": {
        const h = clean(op.value, 70);
        if (h.length < 3) return { ok: false, error: "highlight too short" };
        if (op.action === "add") o.addHighlights = [...(o.addHighlights ?? []).filter((x) => x !== h), h].slice(-6);
        else { o.removeHighlights = [...(o.removeHighlights ?? []), h]; o.addHighlights = (o.addHighlights ?? []).filter((x) => x.toLowerCase() !== h.toLowerCase()); }
        break;
      }
      case "accent":
        if (!/^#[0-9a-f]{6}$/i.test(op.value)) return { ok: false, error: "color must be a hex code like #1f4e79" };
        o.accent = op.value.toLowerCase();
        break;
      default: return { ok: false, error: "unsupported change" };
    }
  }
  o.sources = [...new Set([...(o.sources ?? []), `customer-request:${requestId}`])];
  return { ok: true, overrides: o };
}

/** Merge overrides into a freshly assembled brief. */
export function applyOverrides<T extends BuildBrief>(b: T, o: Overrides): T {
  if (!o || !Object.keys(o).length) return b;
  const removed = (o.removeHighlights ?? []).map((x) => x.toLowerCase());
  const highlights = [...(b.facts?.highlights ?? []), ...(o.addHighlights ?? [])].filter((h) => !removed.includes(h.toLowerCase()));
  return {
    ...b,
    phone: o.phone?.display ?? b.phone,
    phoneE164: o.phone?.e164 ?? b.phoneE164,
    hours: o.hours ?? b.hours,
    services: o.services ?? b.services,
    servicesSource: o.services ? "website" : b.servicesSource,
    serviceArea: o.serviceArea ?? b.serviceArea,
    headline: o.headline ?? b.headline ?? null,
    facts: { years: b.facts?.years ?? null, founded: b.facts?.founded ?? null, highlights },
    branding: o.accent ? { accent: o.accent, logoDataUri: null } : b.branding,
    customPhotos: o.photos ?? (b as any).customPhotos ?? [],
    heroPhoto: o.heroPhoto !== undefined ? o.heroPhoto : (b as any).heroPhoto ?? null,
    logoUrl: o.logo ?? (b as any).logoUrl ?? null,
    sections: o.sections ? { team: o.sections.team ?? [], gallery: o.sections.gallery ?? [], warranty: o.sections.warranty ?? null,
      financing: o.sections.financing ?? null, certifications: o.sections.certifications ?? [], story: o.sections.story ?? null } : (b as any).sections ?? null,
    sources: [...new Set([...b.sources, ...(o.sources ?? [])])],
  };
}
