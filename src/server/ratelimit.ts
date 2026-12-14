import type { IncomingMessage } from "node:http";

/**
 * Simple fixed-window rate limiter (in memory, per server instance).
 * Keys are "<bucket>:<client ip>". Good enough for one Render instance; move to
 * Postgres or Cloudflare rules if we ever run several instances.
 */
const hits = new Map<string, { n: number; reset: number }>();

export const LIMITS: Record<string, { max: number; windowMs: number }> = {
  page: { max: 120, windowMs: 60_000 },          // any GET page per IP per minute
  form: { max: 10, windowMs: 3_600_000 },        // public forms per IP per hour
  login: { max: 8, windowMs: 3_600_000 },        // login-link requests per IP per hour
  checkout: { max: 10, windowMs: 3_600_000 },    // Stripe checkout sessions per IP per hour
  dashboard: { max: 60, windowMs: 3_600_000 },   // dashboard writes per IP per hour
  suggest: { max: 120, windowMs: 3_600_000 },   // Readypin score type-ahead lookups per IP per hour
  audit: { max: 5, windowMs: 3_600_000 },        // Readypin free score runs per IP per hour
  auditDay: { max: 15, windowMs: 86_400_000 },    // ...and per IP per day
  start: { max: 150, windowMs: 3_600_000 },      // Readypin sign-up steps (survey answers, design rounds) per IP per hour
};

export function clientIp(req: IncomingMessage): string {
  // Behind Cloudflare (since 2026-11-30): the real visitor IP is in CF-Connecting-IP.
  return String(req.headers["cf-connecting-ip"] ?? req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "").split(",")[0]!.trim() || "unknown";
}

/**
 * Site-wide caps across ALL visitors (key "*"), so attackers rotating IP addresses still hit a ceiling.
 * Generous enough for real traffic during the pilot; raise as customers grow.
 */
export const GLOBAL_LIMITS: Record<string, { max: number; windowMs: number }> = {
  page: { max: 3000, windowMs: 60_000 },
  form: { max: 300, windowMs: 3_600_000 },
  login: { max: 100, windowMs: 3_600_000 },
  checkout: { max: 150, windowMs: 3_600_000 },
  dashboard: { max: 600, windowMs: 3_600_000 },
  start: { max: 3000, windowMs: 3_600_000 },
};

/** Returns true when the request should be refused. ip "*" checks the site-wide cap. */
export function limited(bucket: keyof typeof LIMITS, ip: string, now = Date.now()): boolean {
  const { max, windowMs } = (ip === "*" ? GLOBAL_LIMITS : LIMITS)[bucket]!;
  const key = `${bucket}:${ip}`;
  const h = hits.get(key);
  if (!h || now >= h.reset) { hits.set(key, { n: 1, reset: now + windowMs }); return false; }
  h.n++;
  return h.n > max;
}

// Keep memory bounded.
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (now >= v.reset) hits.delete(k); }, 60_000).unref();
