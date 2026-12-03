import { MOVABLE_SECTIONS } from "../build/render.js";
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
  style?: number;            // preview style chosen at purchase
  text?: Record<string, string>;      // wording by key (see render E())
  hidden?: string[];                  // hidden section ids
  order?: string[];                   // section order
  faqExtra?: { q: string; a: string }[];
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
  | { field: "accent"; value: string }
  | { field: "text"; key: string; value: string }
  | { field: "hideSection" | "showSection"; value: string }
  | { field: "orderSections"; value: string[] }
  | { field: "addFaq"; key: string; value: string }       // key = question, value = answer
  | { field: "removeFaq"; key: string };

const clean = (s: string, max: number) => String(s ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
const DAY = /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday): .{2,40}$/;

export function toE164(us: string): string | null {
  const d = us.replace(/\D/g, "");
  if (d.length === 10) return `+1${d}`;
  if (d.length === 11 && d.startsWith("1")) return `+${d}`;
  return null;
}

/** Validate and apply ops to the current overrides. Returns new overrides or the first error. Pure, tested. */
export function applyOps(cur: Overrides, ops: Op[], base: Pick<BuildBrief, "services" | "serviceArea"> & { textKeys?: string[] }, requestId: number):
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
      case "text": {
        if (base.textKeys && !base.textKeys.includes(op.key)) return { ok: false, error: `unknown text spot: ${op.key}` };
        const v = String(op.value ?? "").replace(/[<>]/g, "").replace(/[ \t]+/g, " ").trim().slice(0, /\.(intro|text|a)$/.test(op.key) ? 600 : 120);
        o.text = { ...(o.text ?? {}), [op.key]: v };   // "" removes that line (e.g. a FAQ answer) or empties an intro
        break;
      }
      case "hideSection": case "showSection": {
        if (!(MOVABLE_SECTIONS as readonly string[]).includes(op.value)) return { ok: false, error: `that section can't be hidden: ${op.value}` };
        const h = new Set(o.hidden ?? []); op.field === "hideSection" ? h.add(op.value) : h.delete(op.value); o.hidden = [...h];
        break;
      }
      case "orderSections": {
        const ids = op.value.filter((x, i, a) => (MOVABLE_SECTIONS as readonly string[]).includes(x) && a.indexOf(x) === i);
        if (ids.length < 2) return { ok: false, error: "section order needs at least two known sections" };
        o.order = ids;
        break;
      }
      case "addFaq": {
        const q = clean(op.key, 140), a = clean(op.value, 600);
        if (q.length < 5 || a.length < 2) return { ok: false, error: "FAQ needs a question and an answer" };
        o.faqExtra = [...(o.faqExtra ?? []).filter((f) => f.q.toLowerCase() !== q.toLowerCase()), { q, a }].slice(-10);
        break;
      }
      case "removeFaq": o.faqExtra = (o.faqExtra ?? []).filter((f) => f.q.toLowerCase() !== clean(op.key, 140).toLowerCase()); break;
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
    style: o.style ?? (b as any).style ?? 0,
    text: { ...((b as any).text ?? {}), ...(o.text ?? {}) },
    hidden: o.hidden ?? (b as any).hidden ?? [],
    order: o.order ?? (b as any).order ?? [],
    faqExtra: o.faqExtra ?? (b as any).faqExtra ?? [],
    logoUrl: o.logo ?? (b as any).logoUrl ?? null,
    sections: o.sections ? { team: o.sections.team ?? [], gallery: o.sections.gallery ?? [], warranty: o.sections.warranty ?? null,
      financing: o.sections.financing ?? null, certifications: o.sections.certifications ?? [], story: o.sections.story ?? null } : (b as any).sections ?? null,
    sources: [...new Set([...b.sources, ...(o.sources ?? [])])],
  };
}
