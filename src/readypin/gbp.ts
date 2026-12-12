/**
 * Google Business Profile adapter (Readypin). Turned on with GBP_API_ENABLED=1 once Google approves access.
 * Credentials come from the environment (never source): GBP_CLIENT_ID, GBP_CLIENT_SECRET, GBP_REFRESH_TOKEN
 * for the Readypin Google account, and GBP_ACCOUNT ("accounts/123..."). Off, every call reports
 * "waiting_api_access" / "unknown": it never pretends a profile exists or is verified.
 */
import type { Flow } from "./start.js";

export type ProfileResult =
  | { status: "waiting_api_access" }
  | { status: "existing_needs_access"; error?: string }
  | { status: "verification_pending"; locationId: string; method: string; verificationName?: string | null }
  | { status: "failed"; error: string };

export const gbpEnabled = () => process.env.GBP_API_ENABLED === "1";
const INFO = "https://mybusinessbusinessinformation.googleapis.com/v1";
const VERIFY = "https://mybusinessverifications.googleapis.com/v1";
const NOTIFY = "https://mybusinessnotifications.googleapis.com/v1";
const ACCOUNTS = "https://mybusinessaccountmanagement.googleapis.com/v1";

let cached: { token: string; until: number } | null = null;
async function token(): Promise<string> {
  if (cached && cached.until > Date.now() + 60_000) return cached.token;
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.GBP_CLIENT_ID ?? "", client_secret: process.env.GBP_CLIENT_SECRET ?? "", refresh_token: process.env.GBP_REFRESH_TOKEN ?? "", grant_type: "refresh_token" }) });
  const b: any = await r.json();
  if (!r.ok || !b.access_token) throw new Error(`Google sign-in failed: ${b.error_description ?? b.error ?? r.status}`);
  cached = { token: b.access_token, until: Date.now() + Number(b.expires_in ?? 3000) * 1000 };
  return cached.token;
}
async function g<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, { method, headers: { Authorization: `Bearer ${await token()}`, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const b: any = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`Google ${r.status}: ${b?.error?.message ?? "error"}`), { status: r.status, body: b });
  return b as T;
}

/** "12 Main St, Hartford, CT 06103" -> Google PostalAddress. Null when it can't be read reliably. Pure. */
export function parseUsAddress(raw: string): { regionCode: "US"; addressLines: string[]; locality: string; administrativeArea: string; postalCode: string } | null {
  const m = raw.trim().match(/^(.+?),\s*([^,]+?),\s*([A-Z]{2})\s+(\d{5}(?:-\d{4})?)(?:,\s*(?:USA|US|United States))?$/i);
  if (!m) return null;
  return { regionCode: "US", addressLines: [m[1]!.trim()], locality: m[2]!.trim(), administrativeArea: m[3]!.toUpperCase(), postalCode: m[4]! };
}
const e164 = (p: string) => { const d = p.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, ""); return d.length === 10 ? `+1${d}` : null; };
/** Our hours text "Mon 09:00-17:00; Tue closed" -> Google regularHours periods. Pure. */
export function hoursToPeriods(hours: string) {
  const day: Record<string, string> = { Mon: "MONDAY", Tue: "TUESDAY", Wed: "WEDNESDAY", Thu: "THURSDAY", Fri: "FRIDAY", Sat: "SATURDAY", Sun: "SUNDAY" };
  const t = (s: string) => { const [h, m] = s.split(":").map(Number); return { hours: h, minutes: m || 0 }; };
  return hours.split(";").map((x) => x.trim().match(/^(\w{3}) (\d{1,2}:\d{2})-(\d{1,2}:\d{2})$/)).filter(Boolean)
    .map((m) => ({ openDay: day[m![1]!]!, openTime: t(m![2]!), closeDay: day[m![1]!]!, closeTime: t(m![3]!) }));
}
/** Preferred verification method among what Google offers: code methods first (finish on our page). Pure. */
export const METHOD_ORDER = ["SMS", "PHONE_CALL", "EMAIL", "VETTED_PARTNER", "AUTO", "ADDRESS", "VIDEO", "LIVE_VIDEO"];
export function pickMethod(options: { verificationMethod: string }[]): string | null {
  const have = options.map((o) => o.verificationMethod);
  return METHOD_ORDER.find((m) => have.includes(m)) ?? have[0] ?? null;
}
export const CODE_METHODS = ["SMS", "PHONE_CALL", "EMAIL"];

async function categoryFor(name: string): Promise<string | null> {
  const r = await g("GET", `${INFO}/categories?regionCode=US&languageCode=en&view=BASIC&pageSize=5&filter=${encodeURIComponent(`displayName=${name}`)}`);
  return r.categories?.[0]?.name ?? null;
}
async function placeIdsFor(towns: string): Promise<{ placeName: string; placeId: string }[]> {
  const out: { placeName: string; placeId: string }[] = [];
  for (const town of towns.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 20)) {
    const r = await fetch("https://places.googleapis.com/v1/places:searchText", { method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-FieldMask": "places.id,places.displayName", ...(process.env.GOOGLE_PLACES_KEY ? { "X-Goog-Api-Key": process.env.GOOGLE_PLACES_KEY } : {}) },
      body: JSON.stringify({ textQuery: town, includedType: "locality", pageSize: 1 }) });
    const b: any = await r.json().catch(() => ({}));
    const p = b.places?.[0];
    if (p?.id) out.push({ placeName: p.displayName?.text ?? town, placeId: p.id });
  }
  return out;
}

/** Create the location under the Readypin account and start Google's verification. */
export async function createProfile(f: Flow): Promise<ProfileResult> {
  if (!gbpEnabled()) return { status: "waiting_api_access" };
  const { valueOf } = await import("./start.js");
  const v = (k: string) => valueOf(f.prefill, f.answers, k);
  const lt = v("location_type");
  const storefront = lt !== "I go to my customers";
  const address = storefront ? parseUsAddress(v("address")) : null;
  if (storefront && !address) return { status: "failed", error: `couldn't read the address "${v("address")}"` };
  const category = await categoryFor(v("category"));
  if (!category) return { status: "failed", error: `no Google category matches "${v("category")}"` };
  const phone = e164(v("phone"));
  const places = lt === "I go to my customers" || lt === "Both" ? await placeIdsFor(v("service_towns")) : [];
  if (!storefront && !places.length) return { status: "failed", error: "couldn't match the service towns to places" };
  const body: any = {
    title: v("business_name"), languageCode: "en",
    categories: { primaryCategory: { name: category } },
    ...(phone ? { phoneNumbers: { primaryPhone: phone } } : {}),
    ...(address ? { storefrontAddress: address } : {}),
    ...(places.length ? { serviceArea: { businessType: storefront ? "CUSTOMER_AND_BUSINESS_LOCATION" : "CUSTOMER_LOCATION_ONLY", places: { placeInfos: places } } } : {}),
    regularHours: { periods: hoursToPeriods(v("hours")) },
    ...(f.site_url ? { websiteUri: f.site_url } : {}),
  };
  let loc: any;
  try {
    loc = await g("POST", `${INFO}/${process.env.GBP_ACCOUNT}/locations?requestId=readypin-${f.id}&validateOnly=false`, body);
  } catch (e: any) {
    // Google refuses a duplicate of an existing listing: the owner needs an access request, never a second profile.
    if (e.status === 409 || /duplicate|already exists/i.test(String(e.message))) return { status: "existing_needs_access", error: e.message };
    throw e;
  }
  const opts = await g("POST", `${VERIFY}/${loc.name}:fetchVerificationOptions`, { languageCode: "en" });
  const method = pickMethod(opts.options ?? []);
  if (!method) return { status: "verification_pending", locationId: loc.name, method: "UNKNOWN" };
  const start = await startVerification(loc.name, method, opts.options, v("email"));
  return { status: "verification_pending", locationId: loc.name, method, verificationName: start };
}

/** Ask Google to send the code (or start the method). Returns the verification resource name. */
export async function startVerification(locationName: string, method: string, options?: any[], email?: string): Promise<string | null> {
  const opt = (options ?? []).find((o) => o.verificationMethod === method) ?? {};
  const body: any = { method, languageCode: "en" };
  if (method === "SMS" || method === "PHONE_CALL") body.phoneNumber = opt.phoneNumber;
  if (method === "EMAIL") body.emailAddress = opt.emailData?.user ? `${opt.emailData.user}@${opt.emailData.domain}` : email;
  if (method === "ADDRESS") body.mailerContact = opt.addressData?.business ?? undefined;
  const r = await g("POST", `${VERIFY}/${locationName}:verify`, body);
  return r.verification?.name ?? null;
}

/** Customer typed Google's code on our page. Returns true when Google accepts it. */
export async function completeVerification(verificationName: string, pin: string): Promise<{ ok: boolean; error?: string }> {
  if (!gbpEnabled()) return { ok: false, error: "not available yet" };
  try {
    const r = await g("POST", `${VERIFY}/${verificationName}:complete`, { pin: pin.replace(/\s/g, "") });
    return r.verification?.state === "COMPLETED" ? { ok: true } : { ok: false, error: "Google didn't accept that code." };
  } catch (e: any) {
    return { ok: false, error: e.status === 400 ? "That code didn't work. Check it and try again." : "Google couldn't check the code right now. Try again in a minute." };
  }
}

/** Has Google verified this location? Source of truth for every charge. "unknown" when off or unreachable. */
export async function verificationStatus(locationId: string | null): Promise<"verified" | "pending" | "unknown"> {
  if (!gbpEnabled() || !locationId) return "unknown";
  const r = await g("GET", `${VERIFY}/${locationId}/VoiceOfMerchantState`).catch(() => null);
  if (!r) return "unknown";
  return r.hasVoiceOfMerchant ? "verified" : "pending";
}

/** After verification: invite the customer as an owner of their profile (we stay manager). */
export async function inviteOwner(locationId: string, email: string) {
  if (!gbpEnabled() || !email) return;
  await g("POST", `${ACCOUNTS}/${locationId}/admins`, { admin: email, role: "OWNER" });
}

/** One-time setup: Google pushes verification updates to our Pub/Sub topic (-> /hooks/gbp). */
export async function setupNotifications(topic: string) {
  const account = process.env.GBP_ACCOUNT;
  return g("PATCH", `${NOTIFY}/${account}/notificationSetting?updateMask=notificationTypes,pubsubTopic`,
    { name: `${account}/notificationSetting`, pubsubTopic: topic, notificationTypes: ["VOICE_OF_MERCHANT_UPDATED", "GOOGLE_UPDATE"] });
}

/** Pub/Sub push body -> the location it is about. Pure. */
export function locationFromPush(body: any): string | null {
  try {
    const d = JSON.parse(Buffer.from(String(body?.message?.data ?? ""), "base64").toString("utf8"));
    const name = String(d.locationName ?? d.location ?? "");
    const m = name.match(/locations\/\d+/);
    return m ? m[0] : null;
  } catch { return null; }
}

/** Plain steps for each verification method Google may offer. Pure. */
export function verificationSteps(method: string | null): string[] {
  switch ((method ?? "").toUpperCase()) {
    case "PHONE_CALL": return ["Google is calling your business phone now.", "Write down the code they read out.", "Enter it below."];
    case "SMS": return ["Google just texted a code to your business phone.", "Enter it below."];
    case "EMAIL": return ["Google just emailed you a code.", "Enter it below."];
    case "VETTED_PARTNER": case "AUTO": return ["No action needed. Google is confirming your business. We'll email you the moment you're live."];
    case "ADDRESS": return ["Google is mailing a postcard to your business address (usually 5 to 14 days).", "When it arrives, enter the code below."];
    case "VIDEO": case "LIVE_VIDEO": return ["Google needs a short video of your business.", "Show your sign or storefront, your tools or equipment, and something that proves you run the business.", "We'll know the moment Google approves it."];
    default: return ["We'll email you as soon as Google tells us how they want to confirm your business."];
  }
}
