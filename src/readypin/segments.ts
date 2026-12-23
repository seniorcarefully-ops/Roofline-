/** Readypin prospect types. Pure and deterministic: what we know decides the type; unknown stays unknown. */
export type Segment = "none_none" | "none_google" | "site_none" | "site_google" | "unknown";

/** website: their URL if we know one ("" = we checked, none). onGoogle: true/false, or null when unchecked. */
export function segmentOf(website: string | null | undefined, onGoogle: boolean | null | undefined): Segment {
  if (website === undefined || onGoogle === null || onGoogle === undefined) return "unknown";
  const site = !!(website && website.trim());
  return site ? (onGoogle ? "site_google" : "site_none") : (onGoogle ? "none_google" : "none_none");
}

export const SEGMENT_LABEL: Record<Segment, string> = {
  none_none: "No website · not on Google", none_google: "No website · on Google",
  site_none: "Has website · not on Google", site_google: "Has website · on Google", unknown: "Type unknown",
};

/** The opening line of the site email / call, per type. Never claims anything we haven't checked. */
export function opening(s: Segment, name: string): string {
  switch (s) {
    case "none_none": return `We noticed ${name} doesn't show up on Google Maps yet and doesn't have a website, so we made you one.`;
    case "none_google": return `${name} is on Google, but there's no website linked to it, so we made you one.`;
    case "site_none": return `${name} has a website but doesn't show up on Google Maps yet. We can get you on Maps, and you can keep your site or try the new one we made.`;
    case "site_google": return `We looked at ${name}'s Google profile and made you a fresh website option. Keep yours if you prefer.`;
    default: return `We made a new website for ${name}.`;
  }
}

/** Google's manager-access steps for a business whose listing already exists. */
export function accessSteps(manager: string | null): string[] {
  return [
    "Open business.google.com and sign in with the Google account that manages your listing.",
    "Choose your business, then open Menu → Business Profile settings → People and access.",
    `Tap Add, enter ${manager ?? "the Readypin address we email you"}, choose the Manager role, and tap Invite.`,
    "We accept the invite and take it from there. You stay the owner.",
  ];
}
