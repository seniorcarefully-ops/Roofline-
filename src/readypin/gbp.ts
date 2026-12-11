/**
 * Google Business Profile adapter. Access to the Business Profile APIs needs Google's approval
 * (application pending, owner decision 2026-12-11). Until GBP_API_ENABLED=1 and the API client exists,
 * every call reports "waiting_api_access". It never pretends a profile exists or is verified.
 */
import type { Flow } from "./start.js";

export type ProfileResult =
  | { status: "waiting_api_access" }
  | { status: "existing_needs_access" }
  | { status: "verification_pending"; locationId: string; method: string }
  | { status: "failed"; error: string };

export const gbpEnabled = () => process.env.GBP_API_ENABLED === "1";

export async function createProfile(_f: Flow): Promise<ProfileResult> {
  if (!gbpEnabled()) return { status: "waiting_api_access" };
  // Built once Google approves access: search for an existing listing (-> existing_needs_access),
  // otherwise accounts.locations.create, then fetchVerificationOptions for the method Google offers.
  return { status: "failed", error: "Business Profile API client not built yet" };
}

/** Plain steps for each verification method Google may offer. Pure. */
export function verificationSteps(method: string | null): string[] {
  switch ((method ?? "").toUpperCase()) {
    case "PHONE_CALL": return ["Google will call your business phone.", "Write down the code they read out.", "Enter it on Google when asked."];
    case "SMS": return ["Google will text a code to your business phone.", "Enter the code on Google when asked."];
    case "EMAIL": return ["Google will email a code to you.", "Open the email and enter the code on Google."];
    case "VETTED_PARTNER": return ["No action needed. Google is confirming through our partner account."];
    case "ADDRESS": return ["Google will mail a postcard to your business address (usually 5 to 14 days).", "Enter the code from the postcard on Google."];
    case "VIDEO": case "LIVE_VIDEO": return ["Google will ask for a short video of your business.", "Show your sign or storefront, tools or equipment, and something that proves you manage the business."];
    default: return ["We'll email you as soon as Google tells us how they want to confirm your business."];
  }
}
