/**
 * Owner rule 2026-12-07: the phone on a site we build must be the one the business actually uses.
 * Compare the Google listing's number with the numbers on their own website. Pure, tested.
 */
export const digits10 = (s: string | null | undefined) => { const d = String(s ?? "").replace(/\D/g, ""); return d.length === 11 && d[0] === "1" ? d.slice(1) : d; };

export function phoneCheck(googlePhone: string | null | undefined, sitePhones: string[] | null | undefined) {
  const g = digits10(googlePhone), site = (sitePhones ?? []).map(digits10).filter((x) => x.length === 10);
  if (!site.length) return { status: "unknown" as const, google: g || null, site: null as string | null };
  if (g && site.includes(g)) return { status: "match" as const, google: g, site: g };
  return { status: "mismatch" as const, google: g || null, site: site[0]! };
}

export const formatUs = (d: string) => `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
