/**
 * Google PageSpeed Insights (mobile performance). Objective, Google-measured evidence.
 * Uses GOOGLE_PLACES_KEY (the server's Google key has the PageSpeed Insights API enabled). Free.
 */
export interface SpeedMetric { id: string; label: string; value: string; score: number | null }
export interface SpeedResult { score: number; lcp: string | null; metrics: SpeedMetric[]; url: string; at: string;
  categories?: { seo: number | null; accessibility: number | null; bestPractices: number | null }; https?: boolean }

const METRICS: [string, string][] = [
  ["first-contentful-paint", "First content appears"],
  ["largest-contentful-paint", "Main content appears"],
  ["total-blocking-time", "Time frozen (can't tap)"],
  ["cumulative-layout-shift", "Page jumping around"],
  ["speed-index", "Speed Index"],
];

export async function mobileSpeedScore(url: string): Promise<SpeedResult | null> {
  const q = new URLSearchParams({ url, strategy: "mobile" });
  for (const c of ["performance", "seo", "accessibility", "best-practices"]) q.append("category", c);
  const headers: Record<string, string> = {};
  if (process.env.GOOGLE_PLACES_KEY) headers["X-Goog-Api-Key"] = process.env.GOOGLE_PLACES_KEY;
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 90000);
  try {
    const r = await fetch(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${q}`, { headers, signal: ctrl.signal });
    if (!r.ok) return null;
    const d: any = await r.json();
    const s = d?.lighthouseResult?.categories?.performance?.score;
    if (typeof s !== "number") return null;
    const a = d.lighthouseResult.audits ?? {};
    return {
      score: Math.round(s * 100),
      lcp: a["largest-contentful-paint"]?.displayValue ?? null,
      metrics: METRICS.filter(([id]) => a[id]?.displayValue).map(([id, label]) => ({
        id, label, value: String(a[id].displayValue).replace(/ /g, " "), score: typeof a[id].score === "number" ? Math.round(a[id].score * 100) : null })),
      url, at: new Date().toISOString(),
      categories: (() => { const c = d.lighthouseResult.categories ?? {}; const n = (x: any) => (typeof x?.score === "number" ? Math.round(x.score * 100) : null);
        return { seo: n(c.seo), accessibility: n(c.accessibility), bestPractices: n(c["best-practices"]) }; })(),
      https: String(d.lighthouseResult.finalDisplayedUrl ?? d.lighthouseResult.finalUrl ?? url).startsWith("https:"),
    };
  } catch { return null; } finally { clearTimeout(t); }
}

/** Lighthouse colors: 0-49 red, 50-89 orange, 90-100 green. Pure, tested. */
export const speedBand = (score: number) => (score >= 90 ? "good" : score >= 50 ? "ok" : "poor");
