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
};

export function clientIp(req: IncomingMessage): string {
  return String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "").split(",")[0]!.trim() || "unknown";
}

/** Returns true when the request should be refused. */
export function limited(bucket: keyof typeof LIMITS, ip: string, now = Date.now()): boolean {
  const { max, windowMs } = LIMITS[bucket]!;
  const key = `${bucket}:${ip}`;
  const h = hits.get(key);
  if (!h || now >= h.reset) { hits.set(key, { n: 1, reset: now + windowMs }); return false; }
  h.n++;
  return h.n > max;
}

// Keep memory bounded.
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (now >= v.reset) hits.delete(k); }, 60_000).unref();
