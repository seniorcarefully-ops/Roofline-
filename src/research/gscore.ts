/**
 * Google profile score ("how likely Google shows you"). Built only from public Google Places data:
 * nothing invented. Anything Places doesn't expose (owner review replies, posts, the owner-written
 * description) is reported as "unknown" and never scored.
 *
 * Rank = the business's position in a Google Places text search for a common local search
 * (e.g. "roof repair in Spokane, WA"). It's a real search result position, not a guarantee of
 * what every person sees (Google personalizes by location).
 */
import pg from "pg";

export interface PlaceDetail {
  id: string; name: string; primaryType: string | null; primaryTypeLabel: string | null; types: string[];
  address: string | null; phone: string | null; website: string | null;
  rating: number | null; reviews: number; hasHours: boolean; photoCount: number; // Places returns at most 10 photos
  newestReviewAt: string | null; status: string | null; mapsUrl: string | null;
  // For the research animation (optional: older stored reports don't have them).
  lat?: number | null; lng?: number | null; summary?: string | null; photos?: string[]; hoursText?: string[];
  reviewList?: { author: string; rating: number | null; text: string; when: string | null }[];
}
/** What we read on their homepage. null fields = not found or couldn't load. */
export interface SiteScan { ok: boolean; url: string; https: boolean; title: string | null; description: string | null; h1: string | null; phoneShown: boolean | null; mobileTag: boolean | null;
  // Added 2026-12-13 (older reports lack these: treated as unknown)
  telLink?: boolean; ogTitle?: boolean; ogDesc?: boolean; ogImage?: boolean; twitter?: boolean; favicon?: boolean; schema?: boolean;
  imgs?: number; imgsAlt?: number; fb?: boolean; ig?: boolean; words?: number; text?: string; social?: boolean; faq?: boolean; about?: boolean; reviews?: boolean; hours?: boolean; shot?: string | null }
export interface RankResult { query: string; position: number | null; checked: number; top: { id: string; name: string; reviews: number; rating: number | null; lat?: number | null; lng?: number | null }[] }
export interface GridRank { query: string; spacingMiles: number; points: { lat: number; lng: number; position: number | null }[] }
export interface Directory { name: string; status: "good" | "fix" | "unknown"; detail: string }
export interface Check { key: string; label: string; status: "good" | "fix" | "unknown"; points: number; max: number; detail: string; fix: string }
export interface Score { score: number | null; checks: Check[]; known: number; possible: number }

const DETAIL_FIELDS = "id,displayName,primaryType,primaryTypeDisplayName,types,formattedAddress,nationalPhoneNumber,websiteUri,rating,userRatingCount,regularOpeningHours,photos,reviews,businessStatus,googleMapsUri,location,editorialSummary";
const SEARCH_FIELDS = "places.id,places.displayName,places.rating,places.userRatingCount,places.location";

async function places(path: string, init: RequestInit & { fields: string; rate?: "placesSearch" | "placesDetails" | "placesPhoto" | "placesIdsOnly" }) {
  const headers: Record<string, string> = { "Content-Type": "application/json", "X-Goog-FieldMask": init.fields };
  if (process.env.GOOGLE_PLACES_KEY) headers["X-Goog-Api-Key"] = process.env.GOOGLE_PLACES_KEY;
  const m = await import("../costs/meter.js"); await m.spendGuard("google"); m.meter("google", m.RATES[init.rate ?? "placesSearch"], "google score");
  const res = await fetch(`https://places.googleapis.com/v1/${path}`, { ...init, headers });
  const body: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Places ${res.status}: ${body?.error?.message ?? "error"}`);
  return body;
}

/** Search candidates for "name, city" so the visitor can pick their business. */
export async function findBusiness(name: string, city: string) {
  // Try the most specific search first, then looser ones (listing names often differ from what people type).
  const short = name.replace(/\b(llc|inc|co|corp|company|ltd)\.?$/i, "").trim();
  const town = city.split(",")[0]!.trim();
  const tries = [...new Set([`${name} ${city}`, `${short} ${town}`, `${short} near ${city}`, short])].filter((q) => q.trim());
  const seen = new Map<string, { id: string; name: string; address: string | null }>();
  for (const q of tries) {
    const b = await places("places:searchText", { method: "POST", fields: "places.id,places.displayName,places.formattedAddress", body: JSON.stringify({ textQuery: q.trim(), pageSize: 5 }) });
    for (const p of b.places ?? []) if (!seen.has(p.id)) seen.set(String(p.id), { id: String(p.id), name: String(p.displayName?.text ?? ""), address: p.formattedAddress ?? null });
    if (seen.size >= 3) break;
  }
  return [...seen.values()].slice(0, 6);
}

export async function placeDetail(id: string): Promise<PlaceDetail> {
  const p = await places(`places/${encodeURIComponent(id)}`, { method: "GET", fields: DETAIL_FIELDS, rate: "placesDetails" });
  const times = (p.reviews ?? []).map((r: any) => r.publishTime).filter(Boolean).sort();
  return {
    id: p.id, name: p.displayName?.text ?? "", primaryType: p.primaryType ?? null, primaryTypeLabel: p.primaryTypeDisplayName?.text ?? null, types: p.types ?? [],
    address: p.formattedAddress ?? null, phone: p.nationalPhoneNumber ?? null, website: p.websiteUri ?? null,
    rating: p.rating ?? null, reviews: p.userRatingCount ?? 0, hasHours: !!p.regularOpeningHours?.periods?.length,
    photoCount: (p.photos ?? []).length, newestReviewAt: times.length ? times[times.length - 1] : null, status: p.businessStatus ?? null, mapsUrl: p.googleMapsUri ?? null,
    hoursText: (p.regularOpeningHours?.weekdayDescriptions ?? []).map((x: any) => String(x)).slice(0, 7),
    lat: p.location?.latitude ?? null, lng: p.location?.longitude ?? null, summary: p.editorialSummary?.text ?? null,
    photos: (p.photos ?? []).map((x: any) => String(x.name ?? "")).filter((n: string) => /^places\/[^/]+\/photos\/[\w-]+$/.test(n)).slice(0, 10),
    reviewList: (p.reviews ?? []).slice(0, 5).map((r: any) => ({ author: String(r.authorAttribution?.displayName ?? "A Google user").slice(0, 60), rating: r.rating ?? null,
      text: String(r.text?.text ?? r.originalText?.text ?? "").replace(/\s+/g, " ").trim().slice(0, 240), when: r.relativePublishTimeDescription ?? null })).filter((r: any) => r.text),
  };
}

export async function rankFor(placeId: string, query: string): Promise<RankResult> {
  const b = await places("places:searchText", { method: "POST", fields: SEARCH_FIELDS, body: JSON.stringify({ textQuery: query, pageSize: 20 }) });
  const list = (b.places ?? []).map((p: any) => ({ id: String(p.id), name: String(p.displayName?.text ?? ""), reviews: Number(p.userRatingCount ?? 0), rating: p.rating ?? null, lat: p.location?.latitude ?? null, lng: p.location?.longitude ?? null }));
  const i = list.findIndex((p: any) => p.id === placeId);
  return { query, position: i < 0 ? null : i + 1, checked: list.length, top: list.slice(0, 3) };
}

/**
 * Rank across the area: the same search run from a 3x3 grid of points around the business
 * (Places text search biased to each point). Shows where nearby customers do and don't see you.
 */
export async function gridRank(placeId: string, query: string, lat: number, lng: number, spacingMiles = 1.5): Promise<GridRank> {
  const dLat = spacingMiles / 69, dLng = spacingMiles / (69 * Math.cos((lat * Math.PI) / 180));
  const pts = [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((x) => ({ lat: lat + y * dLat, lng: lng + x * dLng })));
  const points = await Promise.all(pts.map(async (p) => {
    const b = await places("places:searchText", { method: "POST", fields: "places.id", rate: "placesIdsOnly", body: JSON.stringify({ textQuery: query, pageSize: 20,
      locationBias: { circle: { center: { latitude: p.lat, longitude: p.lng }, radius: 2500 } } }) }).catch(() => null);
    if (!b) return { ...p, position: null as number | null, failed: true };
    const i = (b.places ?? []).findIndex((x: any) => x.id === placeId);
    return { ...p, position: i < 0 ? null : i + 1 };
  }));
  return { query, spacingMiles, points: points.filter((p: any) => !p.failed).map(({ lat, lng, position }) => ({ lat, lng, position })) };
}

/** Yelp listing check (only with YELP_API_KEY; otherwise not checked and not shown). */
export async function yelpCheck(d: PlaceDetail): Promise<Directory | null> {
  if (!process.env.YELP_API_KEY || !d.address) return null;
  const m = d.address.match(/^(.*?),\s*([^,]+),\s*([A-Z]{2})\s*(\d{5})?/);
  if (!m) return null;
  const q = new URLSearchParams({ name: d.name.slice(0, 64), address1: m[1]!.slice(0, 64), city: m[2]!, state: m[3]!, country: "US", match_threshold: "default" });
  const r = await fetch(`https://api.yelp.com/v3/businesses/matches?${q}`, { headers: { Authorization: `Bearer ${process.env.YELP_API_KEY}` }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return null;
  const b: any = await r.json();
  const hit = b.businesses?.[0];
  if (!hit) return { name: "Yelp", status: "fix", detail: "No Yelp listing found" };
  const digits = (x: string | null | undefined) => (x ?? "").replace(/\D/g, "").slice(-10);
  const phoneOk = !d.phone || !hit.phone || digits(hit.phone) === digits(d.phone);
  return { name: "Yelp", status: phoneOk ? "good" : "fix", detail: phoneOk ? "Listed, details match Google" : "Listed, but the phone number doesn't match Google" };
}

/** Common local searches per trade. These are typical phrasings, not measured search volumes. */
const KEYWORDS: [RegExp, string[]][] = [
  [/roof/, ["roofer", "roof repair", "roof replacement", "roofing contractor", "metal roofing", "roof leak repair", "storm damage roof repair"]],
  [/plumb/, ["plumber", "emergency plumber", "drain cleaning", "water heater repair", "leak repair"]],
  [/electric/, ["electrician", "electrical repair", "panel upgrade", "lighting installation", "ev charger installation"]],
  [/hvac|heating|air_condition/, ["hvac repair", "ac repair", "furnace repair", "heating and cooling", "hvac installation"]],
  [/landscap|lawn|garden/, ["landscaping", "lawn care", "landscaper", "yard cleanup", "lawn mowing"]],
  [/clean|maid|janitor/, ["house cleaning", "cleaning service", "deep cleaning", "move out cleaning", "maid service"]],
  [/nail/, ["nail salon", "manicure", "pedicure", "gel nails", "acrylic nails"]],
  [/hair|salon|barber|beauty/, ["hair salon", "haircut", "hair color", "balayage", "barber"]],
  [/car_repair|mechanic|auto/, ["auto repair", "mechanic", "brake repair", "oil change", "check engine light"]],
  [/paint/, ["painter", "house painting", "interior painting", "exterior painting", "cabinet painting"]],
  [/mov/, ["movers", "moving company", "local movers", "packing services"]],
  [/tow/, ["towing", "tow truck", "roadside assistance"]],
  [/bak/, ["bakery", "custom cakes", "cupcakes", "bread"]],
  [/adult_family|afh\b|assisted_living|senior|nursing|retirement|elder|memory_care/, ["adult family home", "assisted living", "senior care", "memory care", "elder care"]],
  [/restaurant|food|cafe/, ["restaurant", "takeout", "lunch"]],
];
const VAGUE = /^(health|store|establishment|point of interest|service|business|company|corporate office|local business)$/i;
export function keywordsFor(d: { primaryType: string | null; types: string[]; primaryTypeLabel?: string | null; name?: string }): string[] {
  // The business name counts too: Google files many niches (e.g. adult family homes) under vague types like "Health".
  const hay = [d.primaryType ?? "", ...d.types, (d.name ?? "").toLowerCase().replace(/\s+/g, "_")].join(" ").toLowerCase();
  // Same niche first: Google's own category for this business (e.g. "chicken restaurant", "adult family home"),
  // then the broader trade searches (e.g. "restaurant"), so competitors are the same kind of business.
  const label = (d.primaryTypeLabel ?? "").trim();
  const own = VAGUE.test(label) ? "" : label.toLowerCase();
  const trade = KEYWORDS.find(([re]) => re.test(hay))?.[1] ?? [];
  return [...new Set([own, ...trade].filter(Boolean))].concat(!own && !trade.length && label ? [label.toLowerCase()] : []);
}
export const cityOf = (address: string | null) => {
  const parts = String(address ?? "").split(",").map((s) => s.trim());
  // "123 Main St, Spokane, WA 99201, USA" -> "Spokane, WA"
  return parts.length >= 3 ? `${parts[parts.length - 3]}, ${parts[parts.length - 2]!.replace(/\s*\d{5}(-\d{4})?$/, "")}` : null;
};

/** Pure scoring. Only known facts earn or lose points; unknowns are listed but excluded from the total. */
export function scoreProfile(d: PlaceDetail, ranks: RankResult[], now = new Date()): Score {
  const comp = ranks.flatMap((r) => r.top).filter((t) => t.id !== d.id);
  const compAvg = comp.length ? Math.round(comp.reduce((a, c) => a + c.reviews, 0) / comp.length) : null;
  const days = d.newestReviewAt ? Math.floor((now.getTime() - new Date(d.newestReviewAt).getTime()) / 86_400_000) : null;
  const best = ranks.map((r) => r.position).filter((p): p is number => p != null).sort((a, b) => a - b)[0] ?? null;
  const c: Check[] = [
    { key: "rank", label: "Shows up in local searches", max: 25, status: ranks.length ? (best != null && best <= 3 ? "good" : "fix") : "unknown",
      points: !ranks.length ? 0 : best == null ? 0 : best <= 3 ? 25 : best <= 10 ? 12 : 5,
      detail: ranks.length ? ranks.map((r) => `"${r.query}": ${r.position ? `#${r.position}` : `not in the top ${r.checked}`}`).join(" · ") : "Couldn't check",
      fix: "Strong categories, services and steady reviews are what move you into Google's top 3." },
    { key: "reviews", label: "Number of reviews", max: 20, status: compAvg == null ? (d.reviews >= 25 ? "good" : "fix") : d.reviews >= compAvg ? "good" : "fix",
      points: compAvg ? Math.min(20, Math.round((20 * d.reviews) / Math.max(compAvg, 1))) : Math.min(20, Math.round(d.reviews / 2.5)),
      detail: `${d.reviews} review${d.reviews === 1 ? "" : "s"}${compAvg != null ? ` · top competitors average ${compAvg}` : ""}`,
      fix: "Ask every happy customer for a review with a simple text link." },
    { key: "rating", label: "Star rating", max: 10, status: d.rating == null ? "fix" : d.rating >= 4.5 ? "good" : "fix",
      points: d.rating == null ? 0 : d.rating >= 4.7 ? 10 : d.rating >= 4.5 ? 8 : d.rating >= 4.0 ? 5 : 2,
      detail: d.rating == null ? "No rating yet" : `${d.rating.toFixed(1)} stars`, fix: "More recent reviews lift your average; reply to every one." },
    { key: "fresh", label: "Recent reviews", max: 10, status: days == null ? "fix" : days <= 30 ? "good" : "fix",
      points: days == null ? 0 : days <= 30 ? 10 : days <= 90 ? 6 : 2,
      detail: days == null ? "No reviews yet" : `Newest review ${days === 0 ? "today" : `${days} day${days === 1 ? "" : "s"} ago`}`, fix: "Google favors businesses with a steady stream of new reviews." },
    { key: "website", label: "Website linked", max: 10, status: d.website ? "good" : "fix", points: d.website ? 10 : 0,
      detail: d.website ? "Linked" : "No website on your listing", fix: "Link a fast, mobile site that lists your services and towns." },
    { key: "hours", label: "Hours listed", max: 5, status: d.hasHours ? "good" : "fix", points: d.hasHours ? 5 : 0,
      detail: d.hasHours ? "Listed" : "Missing", fix: "Add hours so Google can show you as open." },
    { key: "phone", label: "Phone number", max: 5, status: d.phone ? "good" : "fix", points: d.phone ? 5 : 0,
      detail: d.phone ?? "Missing", fix: "Add a local number customers can tap to call." },
    { key: "photos", label: "Photos", max: 10, status: d.photoCount >= 10 ? "good" : "fix", points: Math.min(10, d.photoCount),
      detail: d.photoCount >= 10 ? "10+ photos" : `${d.photoCount} photo${d.photoCount === 1 ? "" : "s"}`, fix: "Add fresh photos of your work every month." },
    { key: "category", label: "Business category", max: 5, status: d.primaryType ? "good" : "fix", points: d.primaryType ? 5 : 0,
      detail: d.primaryTypeLabel ?? d.primaryType ?? "Not set", fix: "Pick the most specific primary category, plus the right secondary ones." },
    { key: "replies", label: "Replies to reviews", max: 0, status: "unknown", points: 0, detail: "Unknown (Google doesn't share this publicly)", fix: "Reply to every review within a day." },
    { key: "posts", label: "Google posts", max: 0, status: "unknown", points: 0, detail: "Unknown (Google doesn't share this publicly)", fix: "Post an update or offer every week." },
  ];
  const possible = c.reduce((a, x) => a + (x.status === "unknown" ? 0 : x.max), 0);
  const known = c.reduce((a, x) => a + (x.status === "unknown" ? 0 : x.points), 0);
  return { score: possible ? Math.round((100 * known) / possible) : null, checks: c, known, possible };
}

export interface ScoreReport { detail: PlaceDetail; ranks: RankResult[]; keywords: string[]; city: string | null; score: Score; at: string; site?: SiteScan | null; v?: number; grid?: GridRank | null; directories?: Directory[] }

/** Read their homepage (one plain fetch, 8 seconds max). Facts only; anything we can't read stays null. */
export async function scanSite(url: string): Promise<SiteScan> {
  const out: SiteScan = { ok: false, url, https: /^https:/i.test(url), title: null, description: null, h1: null, phoneShown: null, mobileTag: null };
  try {
    const r = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(8000), headers: { "User-Agent": "Mozilla/5.0 (compatible; ReadypinScore/1.0)" } });
    if (!r.ok || !/html/i.test(r.headers.get("content-type") ?? "")) return out;
    const html = (await r.text()).slice(0, 600_000);
    const clean = (x: string | undefined) => (x ? x.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim().slice(0, 160) || null : null);
    out.ok = true; out.url = r.url || url; out.https = /^https:/i.test(out.url);
    out.title = clean(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]);
    out.description = clean(html.match(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)/i)?.[1] ?? html.match(/<meta[^>]+content=["']([^"']*)["'][^>]*name=["']description["']/i)?.[1]);
    out.h1 = clean(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1]);
    out.mobileTag = /<meta[^>]+name=["']viewport["']/i.test(html);
    out.phoneShown = /tel:|\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/.test(html);
    const body = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>/gi, " ");
    const text = body.replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim();
    const imgs = body.match(/<img\b[^>]*>/gi) ?? [];
    Object.assign(out, {
      telLink: /href=["']tel:/i.test(html), ogTitle: /property=["']og:title["']/i.test(html), ogDesc: /property=["']og:description["']/i.test(html), ogImage: /property=["']og:image["']/i.test(html),
      twitter: /name=["']twitter:card["']/i.test(html), favicon: /rel=["'][^"']*icon[^"']*["']/i.test(html), schema: /application\/ld\+json/i.test(html) && /LocalBusiness|Restaurant|Store|Service|Organization/i.test(html),
      imgs: imgs.length, imgsAlt: imgs.filter((i) => /\balt=["'][^"']+["']/i.test(i)).length, words: text.split(" ").length, text: text.slice(0, 20000).toLowerCase(),
      fb: /facebook\.com\/(?!sharer|share|dialog|tr\b|plugins)[\w.-]+/i.test(html), ig: /instagram\.com\/[\w.-]+/i.test(html),
      social: /facebook\.com|instagram\.com|tiktok\.com|twitter\.com|x\.com\/|yelp\.com|linkedin\.com/i.test(html),
      faq: /\bfaq|frequently asked/i.test(text), about: /\babout( us)?\b|our story/i.test(text), reviews: /testimonial|review|stars?\b|★/i.test(text),
      hours: /\b(mon|monday|tue|tuesday|wed|wednesday|thu|thursday|fri|friday|sat|saturday|sun|sunday)\b[^.]{0,40}\d{1,2}(:\d{2})?\s*(am|pm)/i.test(text) || /\bhours\b/i.test(text),
    });
  } catch { /* couldn't load: everything stays unknown */ }
  return out;
}

/** Run the full check for one Google place (about 3 Places calls). */
/**
 * Who the free score is for (owner 2026-12-14): independent local service businesses and care homes.
 * Skipped, before any search runs: restaurants and food places, chains (same name at 3+ places),
 * very large businesses (1,000+ Google reviews), and places that aren't small businesses.
 * Deterministic rules; a skipped business gets no report.
 */
const NOT_SMALL_BUSINESS = new Set(["hospital", "school", "primary_school", "secondary_school", "university", "local_government_office", "city_hall", "courthouse", "police", "fire_station", "post_office", "embassy", "bank", "atm", "supermarket", "grocery_store", "department_store", "shopping_mall", "warehouse_store", "gas_station", "park", "national_park", "church", "place_of_worship", "mosque", "synagogue", "hindu_temple", "airport", "train_station", "bus_station", "transit_station", "library", "museum", "tourist_attraction", "hotel", "lodging"]);
/** Too broad to judge on alone in the type-ahead (e.g. "school" also tags tutors); the full check still uses the primary type. */
const LOOSE_TYPES = new Set(["school", "park", "lodging", "tourist_attraction"]);
const FOOD = /(^|_)restaurant$|^(food|cafe|coffee_shop|bakery|bar|pub|meal_takeaway|meal_delivery|ice_cream_shop|food_court|deli|sandwich_shop|dessert_shop|juice_shop|tea_house|bagel_shop|donut_shop|confectionery|brewery|winery)$/;
export const MAX_FIT_REVIEWS = 1000;
export class NotAFit extends Error {
  constructor(public why: "food" | "big" | "chain" | "type", public bizName: string) { super(`not a fit: ${why}`); this.name = "NotAFit"; }
}
/** Checks that need no extra Google call (from the listing details). */
export function fitFromDetail(d: Pick<PlaceDetail, "name" | "primaryType" | "types" | "reviews">): NotAFit | null {
  const primary = d.primaryType ?? "";
  if (FOOD.test(primary) || d.types.some((t) => /(^|_)restaurant$/.test(t))) return new NotAFit("food", d.name);
  if (NOT_SMALL_BUSINESS.has(primary)) return new NotAFit("type", d.name);
  if (d.reviews >= MAX_FIT_REVIEWS) return new NotAFit("big", d.name);
  return null;
}
// Franchise locations are often "Brand of Town" or "Brand - Town": compare the brand part.
const norm = (x: string) => x.toLowerCase().split(/\s+(?:of|-|–|\|)\s+|,/)[0]!.replace(/&/g, "and").replace(/[^a-z0-9]+/g, " ").replace(/\b(the|llc|inc|co)\b/g, "").replace(/\s+/g, " ").trim();
/** Chain check: a search for the brand name within ~30 miles; 3+ listings with the same name = chain. */
export async function isChain(name: string, lat?: number | null, lng?: number | null): Promise<boolean> {
  const n0 = name.split(/\s+(?:of|-|–|\|)\s+/i)[0]!;
  const b = await places("places:searchText", { method: "POST", fields: "places.displayName", body: JSON.stringify({ textQuery: n0, pageSize: 20,
    ...(lat != null && lng != null ? { locationBias: { circle: { center: { latitude: lat, longitude: lng }, radius: 50000 } } } : {}) }) });
  const n = norm(name);
  return n.length > 0 && (b.places ?? []).filter((p: any) => norm(p.displayName?.text ?? "") === n).length >= 3;
}

/** Verdicts from the type-ahead, so a pick of a skipped business is refused without any Google call. */
const skipSeen = new Map<string, { why: NotAFit["why"]; name: string; at: number }>();
function rememberSkip(id: string, why: NotAFit["why"], name: string) { if (skipSeen.size > 20000) skipSeen.clear(); skipSeen.set(id, { why, name, at: Date.now() }); }
export function knownSkip(id: string): NotAFit | null {
  const h = skipSeen.get(id);
  return h && Date.now() - h.at < 86_400_000 ? new NotAFit(h.why, h.name) : null;
}

export async function runScore(placeId: string, o: { fit?: boolean } = {}): Promise<ScoreReport> {
  const detail = await placeDetail(placeId);
  if (o.fit) {
    const nf = fitFromDetail(detail);
    if (nf) throw nf;
    if (await isChain(detail.name, detail.lat, detail.lng).catch(() => false)) throw new NotAFit("chain", detail.name);
  }
  const city = cityOf(detail.address);
  const keywords = keywordsFor(detail);
  const ranks: RankResult[] = [];
  if (city) for (const k of keywords.slice(0, 3)) ranks.push(await rankFor(placeId, `${k} in ${city}`).catch(() => ({ query: `${k} in ${city}`, position: null, checked: 0, top: [] })));
  const site = detail.website ? await scanSite(detail.website).catch(() => null) : null;
  if (site?.ok) site.shot = await siteShot(site.url).catch(() => null);
  // Same niche search (no town: each grid point supplies the location).
  const grid = detail.lat != null && detail.lng != null && keywords[0] ? await gridRank(placeId, keywords[0], detail.lat, detail.lng).catch(() => null) : null;
  const yelp = await yelpCheck(detail).catch(() => null);
  return { detail, ranks: ranks.filter((r) => r.checked > 0), keywords, city, score: scoreProfile(detail, ranks.filter((r) => r.checked > 0)), at: new Date().toISOString(), site, grid, directories: yelp ? [yelp] : [], v: 5 };
}

/** Cached per place for 7 days. */
export async function scoreFor(pool: pg.Pool, placeId: string, prospectId: number | null = null, o: { fit?: boolean } = {}): Promise<{ token: string; report: ScoreReport }> {
  const hit = (await pool.query(`SELECT token, report FROM gscores WHERE place_id = $1 AND created_at > now() - interval '7 days' AND (report->>'v')::int >= 5 ORDER BY id DESC LIMIT 1`, [placeId])).rows[0];
  if (o.fit) { const ks = knownSkip(placeId); if (ks) throw ks; }
  if (hit && o.fit) { const nf = fitFromDetail(hit.report.detail); if (nf) throw nf; }
  if (hit) { if (prospectId) await pool.query(`UPDATE gscores SET prospect_id = COALESCE(prospect_id, $2) WHERE token = $1`, [hit.token, prospectId]); return { token: hit.token, report: hit.report }; }
  const report = await runScore(placeId, o);
  const token = (await import("node:crypto")).randomBytes(12).toString("base64url");
  await pool.query(`INSERT INTO gscores(token, place_id, prospect_id, score, report) VALUES ($1,$2,$3,$4,$5)`, [token, placeId, prospectId, report.score.score, JSON.stringify(report)]);
  return { token, report };
}

/**
 * Nightly: score prospects that have a Google listing and an approved preview (their audit page),
 * plus contacted prospects, so each audit and each existing-business audit has a fresh Google score.
 */
export async function scoreProspects(pool: pg.Pool, limit = 60) {
  const rows = (await pool.query(`SELECT p.id, p.place_id FROM prospects p
    WHERE p.place_id IS NOT NULL AND p.prospect_state NOT IN ('closed','purchased')
      AND EXISTS (SELECT 1 FROM previews pv WHERE pv.prospect_id = p.id)
      AND NOT EXISTS (SELECT 1 FROM gscores g WHERE g.prospect_id = p.id AND g.created_at > now() - interval '30 days')
    ORDER BY p.id DESC LIMIT $1`, [limit])).rows;
  let ok = 0, failed = 0;
  for (const r of rows) { try { await scoreFor(pool, r.place_id, Number(r.id)); ok++; } catch { failed++; } }
  return { checked: rows.length, ok, failed };
}

/** A short-lived public image URL for one listing photo (Places photo media; no key reaches the browser). */
const photoCache = new Map<string, { uri: string; at: number }>();
const PHOTO_TTL = 6 * 3_600_000;
export async function photoUrl(name: string, width = 900): Promise<string | null> {
  if (!/^places\/[^/]+\/photos\/[\w-]+$/.test(name)) return null;
  // Repeat views of a report reuse the photo link for a few hours instead of paying Google again.
  const key = `${name}@${width}`, hit = photoCache.get(key);
  if (hit && Date.now() - hit.at < PHOTO_TTL) return hit.uri;
  const b = await places(`${name}/media?maxWidthPx=${width}&skipHttpRedirect=true`, { method: "GET", fields: "photoUri", rate: "placesPhoto" });
  const uri = typeof b.photoUri === "string" && /^https:\/\//.test(b.photoUri) ? b.photoUri : null;
  if (uri) { if (photoCache.size > 5000) photoCache.clear(); photoCache.set(key, { uri, at: Date.now() }); }
  return uri;
}

/**
 * Type-ahead for the free score: Places Autocomplete, businesses only, US, biased to the visitor's
 * approximate location when we know it (Cloudflare visitor-location headers; never asks the browser).
 */
export async function suggestBusinesses(input: string, near: { lat: number; lng: number } | null, session?: string) {
  const body: any = { input: input.slice(0, 120), includedRegionCodes: ["us"], includedPrimaryTypes: ["establishment"] };
  if (near) body.locationBias = { circle: { center: { latitude: near.lat, longitude: near.lng }, radius: 50000 } };
  if (session && /^[\w-]{8,64}$/.test(session)) body.sessionToken = session;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (process.env.GOOGLE_PLACES_KEY) headers["X-Goog-Api-Key"] = process.env.GOOGLE_PLACES_KEY;
  const m = await import("../costs/meter.js"); m.meter("google", m.RATES.placesAutocomplete, "google score suggest");
  const res = await fetch("https://places.googleapis.com/v1/places:autocomplete", { method: "POST", headers, body: JSON.stringify(body) });
  const b: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Places ${res.status}: ${b?.error?.message ?? "error"}`);
  const list = (b.suggestions ?? []).map((x: any) => x.placePrediction).filter(Boolean)
    .map((p: any) => ({ id: String(p.placeId), name: String(p.structuredFormat?.mainText?.text ?? p.text?.text ?? ""), address: String(p.structuredFormat?.secondaryText?.text ?? ""), types: (p.types ?? []) as string[] }));
  // Fit, from what the suggestions already tell us (no extra Google call): type, and the same brand 2+ times in one short list = chain.
  const brands = new Map<string, number>();
  for (const x of list) { const k = norm(x.name); if (k) brands.set(k, (brands.get(k) ?? 0) + 1); }
  return list.slice(0, 5).map((x: { id: string; name: string; address: string; types: string[] }) => {
    const skip: NotAFit["why"] | null = x.types.some((t) => FOOD.test(t)) ? "food" : x.types.some((t) => NOT_SMALL_BUSINESS.has(t) && !LOOSE_TYPES.has(t)) ? "type" : (brands.get(norm(x.name)) ?? 0) >= 2 ? "chain" : null;
    if (skip) rememberSkip(x.id, skip, x.name);
    return { id: x.id, name: x.name, address: x.address, ...(skip ? { skip } : {}) };
  });
}

/** Small above-the-fold screenshot of their homepage (JPEG data URI), or null. 20 seconds max. */
export async function siteShot(url: string): Promise<string | null> {
  const { launchBrowser } = await import("./inspect.js");
  const b = await launchBrowser();
  try {
    const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
    await p.goto(url, { waitUntil: "load", timeout: 15000 }).catch(() => {});
    await p.waitForTimeout(1200);
    const buf = await p.screenshot({ type: "jpeg", quality: 55, scale: "css", clip: { x: 0, y: 0, width: 1280, height: 800 } });
    return buf.length < 400_000 ? `data:image/jpeg;base64,${buf.toString("base64")}` : null;
  } finally { await b.close().catch(() => {}); }
}
