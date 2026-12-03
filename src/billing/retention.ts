import type pg from "pg";
import { stripe } from "./stripe.js";

/**
 * Cancel flow (owner decision 2026-12-03): one friendly question, one matching offer, then a one-click cancel
 * at the end of the paid month. Offers:
 *  - "3 months free" (billing paused, site stays up): once per customer, only after 2+ paid invoices.
 *  - otherwise "$100 off your next bills" (customer balance credit), also once.
 * Closing/selling: no offer. Every attempt is logged and emailed to the owner.
 */
export const REASONS = {
  price: "It costs too much",
  leads: "I'm not getting enough calls or leads",
  site: "The website isn't right for me",
  season: "It's my slow season",
  closing: "I'm closing or selling my business",
  switching: "I found another option",
  other: "Something else",
} as const;
export type Reason = keyof typeof REASONS;

export async function websiteSub(pool: pg.Pool, customerId: number) {
  return (await pool.query(`SELECT s.stripe_subscription_id AS id, s.status, s.cancel_at_period_end, s.current_period_end, c.stripe_customer_id AS customer
    FROM subscriptions s JOIN customers c ON c.id = s.customer_id
    WHERE s.customer_id = $1 AND s.service = 'website' AND s.status IN ('active','trialing','past_due') ORDER BY s.updated_at DESC LIMIT 1`, [customerId])).rows[0] ?? null;
}

/** Which save offer this customer gets right now. Pure decision on facts we look up. */
export function offerFor(reason: Reason, paidInvoices: number, usedSaveOffer: boolean): "free3" | "credit100" | "none" {
  if (reason === "closing" || usedSaveOffer) return "none";
  return paidInvoices >= 2 ? "free3" : "credit100";
}

export async function cancelContext(pool: pg.Pool, customerId: number) {
  const sub = await websiteSub(pool, customerId);
  if (!sub) return null;
  const used = ((await pool.query(`SELECT 1 FROM events WHERE subject_type = 'customer' AND subject_id = $1 AND track = 'save_offer_accepted'`, [String(customerId)])).rowCount ?? 0) > 0;
  let paid = 0;
  try { paid = ((await stripe("GET", "/v1/invoices", { customer: sub.customer, status: "paid", limit: "10" })).data ?? []).filter((i: any) => i.amount_paid > 0).length; } catch { /* treat as 0 */ }
  return { sub, used, paid };
}

async function log(pool: pg.Pool, customerId: number, track: string, detail: Record<string, unknown>) {
  await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('customer',$1,$2,'customer',$3)`, [String(customerId), track, detail]);
}

export async function acceptOffer(pool: pg.Pool, customerId: number, reason: Reason) {
  const ctx = await cancelContext(pool, customerId);
  if (!ctx) return { ok: false as const, error: "No active plan found." };
  const offer = offerFor(reason, ctx.paid, ctx.used);
  if (offer === "free3") {
    const resumes = Math.floor(Date.now() / 1000) + 92 * 86400;
    await stripe("POST", `/v1/subscriptions/${ctx.sub.id}`, { "pause_collection[behavior]": "void", "pause_collection[resumes_at]": String(resumes) });
  } else if (offer === "credit100") {
    await stripe("POST", `/v1/customers/${ctx.sub.customer}/balance_transactions`, { amount: "-10000", currency: "usd", description: "Thank-you credit for staying" });
  } else return { ok: false as const, error: "No offer available." };
  await log(pool, customerId, "save_offer_accepted", { reason, offer });
  // "Not enough leads": the promised free tune-up runs right away (AI wording pass + Google profile tips).
  if (reason === "leads") import("../edits/tuneup.js").then((T) => T.runTuneUp(pool, customerId)).catch((e) => console.error("tune-up failed:", e?.message));
  const { notifyOwner } = await import("../leads/email.js");
  await notifyOwner(pool, `save_${customerId}`, `Customer stayed (${offer === "free3" ? "3 months free" : "$100 credit"})`,
    `Customer #${customerId} started to cancel (${REASONS[reason]}) and accepted the ${offer === "free3" ? "3 months free" : "$100 credit"} offer.`).catch(() => {});
  return { ok: true as const, offer };
}

export async function cancelAtPeriodEnd(pool: pg.Pool, customerId: number, reason: Reason, note: string) {
  const ctx = await cancelContext(pool, customerId);
  if (!ctx) return { ok: false as const, error: "No active plan found." };
  await stripe("POST", `/v1/subscriptions/${ctx.sub.id}`, { cancel_at_period_end: "true" });
  await pool.query(`UPDATE subscriptions SET cancel_at_period_end = true, updated_at = now() WHERE stripe_subscription_id = $1`, [ctx.sub.id]);
  await log(pool, customerId, "cancel_requested", { reason, note: note.slice(0, 500) });
  const { notifyOwner } = await import("../leads/email.js");
  await notifyOwner(pool, `cancel_req_${customerId}`, `Cancellation requested: ${REASONS[reason]}`,
    `Customer #${customerId} chose to cancel at the end of their paid month.\nReason: ${REASONS[reason]}${note ? `\nTheir words: ${note.slice(0, 500)}` : ""}\n\nThey can undo it from their dashboard until then.`).catch(() => {});
  return { ok: true as const, endsAt: ctx.sub.current_period_end };
}

export async function undoCancel(pool: pg.Pool, customerId: number) {
  const sub = await websiteSub(pool, customerId);
  if (!sub?.cancel_at_period_end) return { ok: false as const };
  await stripe("POST", `/v1/subscriptions/${sub.id}`, { cancel_at_period_end: "false" });
  await pool.query(`UPDATE subscriptions SET cancel_at_period_end = false, updated_at = now() WHERE stripe_subscription_id = $1`, [sub.id]);
  await log(pool, customerId, "cancel_undone", {});
  return { ok: true as const };
}

/** Owner view: why people try to leave, and how many stayed. */
export async function retentionStats(pool: pg.Pool) {
  return (await pool.query(`SELECT detail->>'reason' AS reason,
      count(*) FILTER (WHERE track = 'cancel_requested')::int AS canceled,
      count(*) FILTER (WHERE track = 'save_offer_accepted')::int AS stayed
    FROM events WHERE track IN ('cancel_requested','save_offer_accepted') GROUP BY 1 ORDER BY 2 DESC`)).rows;
}
