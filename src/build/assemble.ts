import { words } from "../niches/words.js";
import type { Db } from "../db.js";
import type { BuildBrief } from "./brief.js";

/** Fetch verified listing details for a place (hours, maps link, city, phone). */
export async function placeDetails(placeId: string): Promise<any> {
  const headers: Record<string, string> = {
    "X-Goog-FieldMask": "displayName,nationalPhoneNumber,internationalPhoneNumber,addressComponents,regularOpeningHours.weekdayDescriptions,googleMapsUri,rating,userRatingCount,websiteUri,location",
  };
  if (process.env.GOOGLE_PLACES_KEY) headers["X-Goog-Api-Key"] = process.env.GOOGLE_PLACES_KEY;
  await (await import("../costs/meter.js")).spendGuard("google");
  (await import("../costs/meter.js")).meter("google", (await import("../costs/meter.js")).RATES.placesDetails, "places details");
  const r = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`, { headers });
  const body: any = await r.json();
  if (!r.ok) throw new Error(`Places details ${r.status}: ${body?.error?.message}`);
  return body;
}

/** Build a brief from the prospect record plus a fresh Google listing lookup. Nothing invented. */
export async function assembleBrief(db: Db, prospectId: number, version: number): Promise<BuildBrief> {
  const p = (await db.query(`SELECT p.*, v.niche_id FROM prospects p JOIN niche_versions v ON v.id = p.niche_version_id WHERE p.id = $1`, [prospectId])).rows[0];
  if (!p) throw new Error("prospect not found");
  if (!p.place_id) throw new Error("prospect has no Google place id; cannot verify facts");
  const niche: string = p.niche_id;
  let sf = p.site_facts as import("../research/sitefacts.js").SiteFacts | null;
  // Build on reply: read their current site for facts now (once), from the text saved at audit.
  if (!sf && Array.isArray(p.page_texts) && p.page_texts.length) {
    try {
      const { extractSiteFacts } = await import("../research/sitefacts.js");
      sf = await extractSiteFacts(p.business_name, p.page_texts);
      if (sf) await db.query(`UPDATE prospects SET site_facts = $2 WHERE id = $1`, [prospectId, JSON.stringify(sf)]);
    } catch (e) { console.error("site facts failed:", e instanceof Error ? e.message : e); }
  }
  const d = await placeDetails(p.place_id);
  if (typeof d.location?.latitude === "number")
    await db.query(`UPDATE prospects SET lat = $2, lng = $3 WHERE id = $1`, [prospectId, d.location.latitude, d.location.longitude]);
  const comp = (t: string) => d.addressComponents?.find((c: any) => c.types?.includes(t));
  const city = comp("locality")?.longText ?? null;
  const state = comp("administrative_area_level_1")?.shortText ?? null;
  // Their own website's number wins when it differs from Google's (owner rule 2026-12-07).
  const { phoneCheck, formatUs } = await import("../research/phones.js");
  const pc = phoneCheck(d.nationalPhoneNumber ?? p.phone, p.site_phones);
  const usePhone = pc.status === "mismatch" ? formatUs(pc.site!) : d.nationalPhoneNumber ?? null;
  const e164 = pc.status === "mismatch" ? `+1${pc.site}` : d.internationalPhoneNumber ? "+" + d.internationalPhoneNumber.replace(/\D/g, "") : null;
  const { applyOverrides } = await import("../edits/overrides.js");
  const brief = applyOverrides({
    prospectId,
    version,
    businessName: d.displayName?.text ?? p.business_name,
    phone: usePhone,
    phoneE164: e164,
    city: city && state ? `${city}, ${state}` : city,
    serviceArea: sf ? sf.serviceAreas.map((x: any) => x.name).slice(0, 10) : [],
    // Without a verified service list, use only what the Google category implies.
    services: sf && sf.services.length >= 2 ? sf.services.map((x: any) => x.name).slice(0, 6) : words(niche).site.defaultServices,
    servicesSource: sf && sf.services.length >= 2 ? "website" : "category",
    placeId: p.place_id,
    license: p.license_status === "ACTIVE"
      ? { number: p.license_number, bonded: p.license_bonded, insured: p.license_insured,
          since: p.license_since ? new Date(p.license_since).getUTCFullYear() : null } : null,
    hours: d.regularOpeningHours?.weekdayDescriptions ?? null,
    rating: d.rating ?? null,
    reviewCount: d.userRatingCount ?? null,
    googleMapsUrl: d.googleMapsUri ?? null,
    facts: sf ? { years: sf.yearsInBusiness?.years ?? null, founded: sf.foundedYear?.year ?? null, highlights: sf.highlights.map((x: any) => x.text) } : null,
    branding: p.brand_color ? {
      accent: p.brand_color ?? null,
      logoDataUri: null, // owner decision 2026-11-28: use their name, not their logo
    } : null,
    sources: [...new Set([d.googleMapsUri ?? `place:${p.place_id}`, ...(p.license_number ? [`wa-lni:${p.license_number}`] : []),
      ...(sf ? [sf.yearsInBusiness, sf.foundedYear, ...sf.services, ...sf.serviceAreas, ...sf.highlights].filter(Boolean).map((x: any) => x.url) : [])])],
    headline: null, customPhotos: [], heroPhoto: null, style: 0, servicePages: {}, text: {}, hidden: [], order: [], faqExtra: [], logoUrl: null, sections: null,
  }, p.site_overrides ?? {});
  // SEO/AEO: service pages. Reuse last version's pages if the service list is unchanged (no AI cost); otherwise write new ones.
  const prev = (await db.query(`SELECT brief FROM previews WHERE prospect_id = $1 ORDER BY version DESC LIMIT 1`, [prospectId])).rows[0]?.brief;
  const same = prev?.servicePages && JSON.stringify((prev.services ?? []).slice().sort()) === JSON.stringify(brief.services.slice().sort());
  if (same && Object.keys(prev.servicePages).length) (brief as any).servicePages = prev.servicePages;
  else {
    try {
      const { generateServicePages } = await import("./servicepages.js");
      const verified = [brief.services.join(" "), brief.serviceArea.join(" "), ...(brief.facts?.highlights ?? []), brief.license ? "licensed" : "",
        brief.license?.bonded ? "bonded" : "", brief.license?.insured ? "insured" : "", brief.facts?.years ? "years of experience" : ""].join(" ");
      (brief as any).servicePages = await generateServicePages(brief, words(niche).trade ?? niche, verified);
    } catch (e) { console.error("service pages skipped:", e instanceof Error ? e.message : e); }
  }
  return brief;
}
