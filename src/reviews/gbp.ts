import type pg from "pg";

/**
 * Google Business Profile: review requests need the business's Google listing.
 * If a customer has none, the dashboard shows a setup guide; we look for the listing daily
 * (and on "Check now") by phone number first, then by exact name in their city.
 */
const digits = (s: unknown) => String(s ?? "").replace(/\D/g, "").slice(-10);
const norm = (s: unknown) => String(s ?? "").toLowerCase().replace(/\b(llc|inc|co|corp|company)\b\.?/g, "").replace(/[^a-z0-9]/g, "");

/** Pick the listing that is clearly this business. Pure, tested. */
export function matchListing(biz: { name: string; phone: string | null }, places: { id: string; name: string; phone: string | null }[]) {
  const ph = digits(biz.phone);
  const byPhone = ph.length === 10 ? places.filter((p) => digits(p.phone) === ph) : [];
  if (byPhone.length === 1) return byPhone[0]!.id;
  const byName = places.filter((p) => norm(p.name) && norm(p.name) === norm(biz.name));
  return byName.length === 1 ? byName[0]!.id : null;
}

export async function findListing(pool: pg.Pool, customerId: number) {
  const p = (await pool.query(`SELECT p.id, p.business_name, p.phone, p.address, p.place_id FROM customers c JOIN prospects p ON p.id = c.prospect_id WHERE c.id = $1`, [customerId])).rows[0];
  if (!p) return { status: "no_site" as const };
  if (p.place_id) return { status: "found" as const };
  const city = String(p.address ?? "").split(",").slice(-2, -1)[0]?.trim() ?? "";
  const { searchPlaces } = await import("../research/places.js");
  const places = await searchPlaces(`${p.business_name}${city ? ` ${city}` : ""}`, 1);
  const id = matchListing({ name: p.business_name, phone: p.phone }, places);
  if (!id) return { status: "not_found" as const };
  const taken = await pool.query(`SELECT 1 FROM prospects WHERE place_id = $1 AND id <> $2`, [id, p.id]);
  if (taken.rowCount) return { status: "not_found" as const };
  await pool.query(`UPDATE prospects SET place_id = $2 WHERE id = $1`, [p.id, id]);
  return { status: "found" as const };
}

/** Daily: try again for texting customers still missing a listing (at most once a day each). */
export async function findMissingListings(pool: pg.Pool) {
  const ids = (await pool.query(`SELECT DISTINCT c.id FROM customers c JOIN prospects p ON p.id = c.prospect_id JOIN subscriptions s ON s.customer_id = c.id
    WHERE p.place_id IS NULL AND s.service = 'sms' AND s.status IN ('active','trialing','past_due') LIMIT 50`)).rows;
  const out: Record<string, number> = {};
  for (const r of ids) { const s = (await findListing(pool, Number(r.id)).catch(() => ({ status: "error" }))).status; out[s] = (out[s] ?? 0) + 1; }
  return out;
}

export const GBP_GUIDE = `<div class="gbp"><b>No Google Business Profile yet? Set one up (free, about 10 minutes)</b>
<p class="muted small">It's how you show up on Google Maps, and it's where your reviews live. Review requests start automatically once it's live.</p>
<ol>
<li>Go to <a href="https://www.google.com/business/" target="_blank" rel="noopener">google.com/business</a> and sign in with the Google account you use for work.</li>
<li>Enter your business name exactly as it appears on your website, and choose your category (for example "Roofing contractor").</li>
<li>If customers don't visit you, choose <b>"I deliver goods and services to my customers"</b>, add the towns you serve, and hide your home address.</li>
<li>Add your business phone number and your website address.</li>
<li>Verify it. Google picks the method (a short video, a call or text, or a postcard). It can take a few days.</li>
</ol>
<p class="muted small">We check for your new listing every day. Already set up?</p>
<form method="post" action="/dashboard/gbp/check"><button class="btn ghost sm" type="submit">Check now</button></form></div>`;
