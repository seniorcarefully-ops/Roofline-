import type pg from "pg";
import { AsyncLocalStorage } from "node:async_hooks";

/** Readypin work (owner 2026-12-14: Roofline stays frozen, Readypin may keep spending within budget). */
const brandCtx = new AsyncLocalStorage<"readypin">();
export const asReadypin = <T>(fn: () => T): T => brandCtx.run("readypin", fn);

/**
 * Cost meter + growth-scaled budgets ("always profitable").
 * Every paid API call records an estimated cost. Each vendor gets a monthly allowance
 * = max(starting floor, share of monthly revenue). At 75% Micah is emailed; at 100% the
 * daily prospecting run (the discretionary spend) pauses until the month rolls over or revenue grows.
 * Customer-facing work (lead emails, AI replies to customers, site edits) is never paused.
 * Estimates, not invoices: rates are list prices and can be adjusted by env.
 */
let pool: pg.Pool | null = null;
export const setMeterPool = (p: pg.Pool) => { pool ??= p; };

/** List prices in cents. Anthropic per token; Google per call. */
export const RATES = {
  opusIn: 4 / 1e6 * 100, opusOut: 20 / 1e6 * 100, opusCacheRead: 0.2 / 1e6 * 100, opusCacheWrite: 5 / 1e6 * 100,
  placesSearch: Number(process.env.RATE_PLACES_SEARCH_CENTS ?? 3.2),
  placesAutocomplete: Number(process.env.RATE_PLACES_AUTOCOMPLETE_CENTS ?? 0.3),
  placesDetails: Number(process.env.RATE_PLACES_DETAILS_CENTS ?? 2.5),
  placesPhoto: Number(process.env.RATE_PLACES_PHOTO_CENTS ?? 0.7),
  /** Text Search asking for place IDs only: Google's free "Essentials (IDs Only)" tier. */
  placesIdsOnly: 0,
  sms: Number(process.env.RATE_SMS_CENTS ?? 1.2),
};

export type Vendor = "anthropic" | "google" | "twilio";
export const PRICE_CENTS = Number(process.env.PLAN_PRICE_CENTS ?? 12000);

/** Allowances: floor (startup money) and share of monthly revenue. Pure, tested. */
export const BUDGETS: Record<Vendor, { floor: number; share: number }> = {
  anthropic: { floor: Number(process.env.BUDGET_ANTHROPIC_FLOOR ?? 5000), share: 0.10 },
  google: { floor: Number(process.env.BUDGET_GOOGLE_FLOOR ?? 2500), share: 0.05 },
  twilio: { floor: Number(process.env.BUDGET_TWILIO_FLOOR ?? 2000), share: 0.05 },
};
export const allowance = (v: Vendor, mrrCents: number) => Math.round(Math.max(BUDGETS[v].floor, BUDGETS[v].share * mrrCents));

export function anthropicCents(u: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null } | undefined) {
  if (!u) return 0;
  return (u.input_tokens ?? 0) * RATES.opusIn + (u.output_tokens ?? 0) * RATES.opusOut
    + (u.cache_read_input_tokens ?? 0) * RATES.opusCacheRead + (u.cache_creation_input_tokens ?? 0) * RATES.opusCacheWrite;
}

/** Record a cost. Never throws: metering must not break the work it measures. */
export function meter(vendor: Vendor, cents: number, what: string) {
  if (!pool || !(cents > 0)) return;
  pool.query(`INSERT INTO cost_ledger(vendor, cents, what) VALUES ($1,$2,$3)`, [vendor, cents, brandCtx.getStore() === "readypin" ? `readypin: ${what}` : what]).catch(() => {});
}

export async function monthlyRevenueCents(p: pg.Pool) {
  const active = Number((await p.query(`SELECT count(DISTINCT customer_id)::int n FROM subscriptions WHERE service = 'website' AND livemode AND status IN ('active','past_due')`)).rows[0].n);
  const credits = Number((await p.query(`SELECT count(*)::int n FROM referrals r WHERE r.status = 'credited'
    AND EXISTS (SELECT 1 FROM subscriptions s WHERE s.customer_id = r.referred_customer_id AND s.service = 'website' AND s.status IN ('active','past_due'))`)).rows[0].n);
  return Math.max(0, active * PRICE_CENTS - credits * 2500);
}

export async function spendThisMonth(p: pg.Pool) {
  const rows = (await p.query(`SELECT vendor, sum(cents)::float8 c FROM cost_ledger WHERE created_at >= date_trunc('month', now()) GROUP BY vendor`)).rows;
  return Object.fromEntries(rows.map((r) => [r.vendor, Number(r.c)])) as Partial<Record<Vendor, number>>;
}

/** Readypin's own Google allowance (owner 2026-12-14: $50/month), counted on Readypin's searches only. */
export const READYPIN_GOOGLE_CENTS = Number(process.env.READYPIN_GOOGLE_BUDGET ?? 5000);
async function readypinGoogleOk(p: pg.Pool) {
  const c = Number((await p.query(`SELECT coalesce(sum(cents),0)::float8 c FROM cost_ledger WHERE vendor = 'google' AND what LIKE 'readypin:%' AND created_at >= date_trunc('month', now())`)).rows[0].c);
  return c < READYPIN_GOOGLE_CENTS;
}

/** Is discretionary (prospecting) spend allowed right now for this vendor? */
export async function withinBudget(p: pg.Pool, v: Vendor) {
  const [mrr, spent] = await Promise.all([monthlyRevenueCents(p), spendThisMonth(p)]);
  return (spent[v] ?? 0) < allowance(v, mrr);
}

/** Daily: compare spend with allowances, email at 75% / 100% (once per vendor per month per level). */
export async function checkBudgets(p: pg.Pool) {
  const [mrr, spent] = await Promise.all([monthlyRevenueCents(p), spendThisMonth(p)]);
  const month = new Date().toISOString().slice(0, 7);
  const { notifyOwner } = await import("../leads/email.js");
  const report: Record<string, unknown> = { mrrCents: mrr };
  for (const v of Object.keys(BUDGETS) as Vendor[]) {
    const s = spent[v] ?? 0, a = allowance(v, mrr), share = s / a;
    report[v] = { spentCents: Math.round(s), allowanceCents: a, pct: Math.round(share * 100) };
    const level = share >= 1 ? 100 : share >= 0.75 ? 75 : 0;
    if (level) await notifyOwner(p, `budget_${v}_${level}_${month}`, `${v} spend at ${Math.round(share * 100)}% of this month's allowance`,
      `${v}: about $${(s / 100).toFixed(2)} spent this month of a $${(a / 100).toFixed(2)} allowance.\nAllowance = the larger of $${(BUDGETS[v].floor / 100).toFixed(0)} or ${BUDGETS[v].share * 100}% of monthly revenue ($${(mrr / 100).toFixed(0)}).\n\n`
      + (level === 100 ? "Prospecting that uses this service is paused until next month or until revenue grows. Customer-facing work keeps running.\nTo allow more now, raise the BUDGET_" + v.toUpperCase() + "_FLOOR setting (cents) in Render."
        : "Nothing is paused yet. At 100% prospecting pauses automatically.")
      + "\n\nAlso check the vendor's own hard cap matches (Anthropic console limit, Google budget, Twilio auto-recharge off).").catch(() => {});
  }
  return report;
}

/**
 * Hard spending guard, checked BEFORE every paid call (Claude, Google Places, Twilio texts).
 * Refuses when the owner has frozen spending (settings.spend_frozen) or the vendor's monthly
 * allowance is used up. Unlike withinBudget (daily job only), this covers the web app too.
 * Cached for 60s so it adds no real latency. With no database (unit tests) it allows.
 */
export class SpendBlocked extends Error { constructor(v: Vendor, why: string) { super(`spending blocked for ${v}: ${why}`); this.name = "SpendBlocked"; } }
const guardCache = new Map<string, { at: number; ok: boolean; why: string }>();
export async function spendGuard(v: Vendor) {
  if (!pool) return;
  const rp = brandCtx.getStore() === "readypin";
  const key = `${v}:${rp ? "rp" : "all"}`;
  const hit = guardCache.get(key);
  let st = hit && Date.now() - hit.at < 60_000 ? hit : null;
  if (!st) {
    const frozen = await pool.query(`SELECT spend_frozen FROM settings`).then((r) => !!r.rows[0]?.spend_frozen && !rp).catch(() => true);
    const ok = !frozen && await (rp && v === "google" ? readypinGoogleOk(pool) : withinBudget(pool, v)).catch(() => false);
    st = { at: Date.now(), ok, why: frozen ? "owner froze spending" : "monthly budget used up" };
    guardCache.set(key, st);
  }
  if (!st.ok) throw new SpendBlocked(v, st.why);
}
export const _resetSpendGuard = () => guardCache.clear();
