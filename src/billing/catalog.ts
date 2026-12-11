/** Approved prices (plan section 4). Changing these requires Micah's approval. */
export const SERVICES = {
  website: { name: "Roofline Managed Website", cents: 12000, lookupKey: "roofline_website_monthly" },
  sms: { name: "Roofline AI Missed-Call Response", cents: 10000, lookupKey: "roofline_sms_monthly" },
  marketing: { name: "Roofline Automated Marketing", cents: 50000, lookupKey: "roofline_marketing_monthly" },
  // Readypin DBA (owner decision 2026-12-11): Google profile setup + management + website, $99/mo, first charge on Google verification.
  readypin: { name: "Readypin Google Profile + Website", cents: 9900, lookupKey: "readypin_monthly" },
} as const;
export type Service = keyof typeof SERVICES;
/** Prices last changed (owner decision 2026-12-06). Previews built before this show old prices and are rebuilt before any link goes out. */
export const PRICES_SINCE = "2026-12-06T00:00:00Z";

export function serviceForLookupKey(key: string | null | undefined): Service | null {
  for (const [s, v] of Object.entries(SERVICES)) if (v.lookupKey === key) return s as Service;
  return null;
}

/** Pilot test (owner decision 2026-12-03): half of prospects get "first month free" (card required). Pure, tested. */
export type Offer = "standard" | "trial";
export const TRIAL_DAYS = 30;
export function offerFor(prospectId: number): Offer {
  if (process.env.OFFER_TEST === "off") return "standard";
  if (process.env.OFFER_TEST === "trial") return "trial";
  return prospectId % 2 === 0 ? "trial" : "standard";
}
