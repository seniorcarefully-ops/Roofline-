/**
 * Live Google reviews for a place. Fetched at page-render time and not stored,
 * per Google Maps Platform terms; shown with Google and author attribution.
 */
export interface LiveReview { author: string; authorUrl: string | null; photo: string | null; rating: number; text: string; when: string }
export interface LiveReviews { rating: number | null; count: number | null; mapsUrl: string | null; reviews: LiveReview[] }

export const MIN_RATING_FOR_REVIEWS = 3.5;

/**
 * Short in-memory cache (30 min) so repeated page views (or a bot refreshing) don't each cost a
 * paid Google lookup. Memory only, never written to the database.
 */
const cache = new Map<string, { at: number; v: Promise<LiveReviews> }>();
export function fetchLiveReviews(placeId: string): Promise<LiveReviews> {
  const hit = cache.get(placeId);
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit.v;
  const v = fetchLiveReviewsUncached(placeId);
  cache.set(placeId, { at: Date.now(), v });
  v.catch(() => cache.delete(placeId));
  if (cache.size > 5000) cache.delete(cache.keys().next().value!);
  return v;
}

async function fetchLiveReviewsUncached(placeId: string): Promise<LiveReviews> {
  const headers: Record<string, string> = { "X-Goog-FieldMask": "rating,userRatingCount,googleMapsUri,reviews" };
  if (process.env.GOOGLE_PLACES_KEY) headers["X-Goog-Api-Key"] = process.env.GOOGLE_PLACES_KEY;
  await (await import("../costs/meter.js")).spendGuard("google");
  (await import("../costs/meter.js")).meter("google", (await import("../costs/meter.js")).RATES.placesDetails, "places details");
  const r = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`, { headers });
  const d: any = await r.json();
  if (!r.ok) throw new Error(`Places reviews ${r.status}`);
  const reviews: LiveReview[] = (d.reviews ?? [])
    .filter((x: any) => (x.rating ?? 0) >= 4 && (x.text?.text ?? x.originalText?.text))
    .map((x: any) => ({
      author: x.authorAttribution?.displayName ?? "Google user",
      authorUrl: x.authorAttribution?.uri ?? null,
      photo: x.authorAttribution?.photoUri ?? null,
      rating: x.rating,
      text: x.text?.text ?? x.originalText?.text,
      when: x.relativePublishTimeDescription ?? "",
    }));
  return { rating: d.rating ?? null, count: d.userRatingCount ?? null, mapsUrl: d.googleMapsUri ?? null, reviews };
}
