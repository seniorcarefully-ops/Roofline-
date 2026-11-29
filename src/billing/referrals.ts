import type { Db } from "../db.js";
import { stripe } from "./stripe.js";

/**
 * Referral credit (owner decision 2026-11-29): $25 off the referrer's monthly website bill for each
 * referred customer who has paid and is still subscribed. Capped at 6 ($150 = the site is free).
 * Applied as a Stripe coupon on the referrer's website subscription and recomputed on every change.
 */
export const CREDIT_PER_REFERRAL = 25;
export const MAX_REFERRALS_CREDITED = 6;
export const creditFor = (activeReferrals: number) =>
  Math.min(Math.max(activeReferrals, 0), MAX_REFERRALS_CREDITED) * CREDIT_PER_REFERRAL;

export async function activeReferralCount(db: Db, referrerId: number): Promise<number> {
  const r = await db.query(
    `SELECT count(*)::int n FROM referrals r WHERE r.referrer_customer_id = $1 AND r.status = 'credited'
       AND EXISTS (SELECT 1 FROM subscriptions s WHERE s.customer_id = r.referred_customer_id
                   AND s.service = 'website' AND s.status IN ('active','past_due'))`, [referrerId]);
  return r.rows[0].n;
}

const isReferralCoupon = (d: any) => String(d?.coupon?.id ?? d?.source?.coupon ?? "").startsWith("roofline_referral_");

async function ensureCoupon(amount: number): Promise<string> {
  const id = `roofline_referral_${amount}`;
  try {
    await stripe("GET", `/v1/coupons/${id}`);
  } catch {
    await stripe("POST", "/v1/coupons", { id, amount_off: String(amount * 100), currency: "usd", duration: "forever",
      name: `Referral credit: $${amount}/mo off` });
  }
  return id;
}

/** Set the referrer's website-subscription discount to match their active referrals. Keeps any other discounts. */
export async function applyReferralCredit(db: Db, referrerId: number) {
  const s = (await db.query(
    `SELECT stripe_subscription_id FROM subscriptions WHERE customer_id = $1 AND service = 'website'
       AND status IN ('active','past_due','trialing') ORDER BY updated_at DESC LIMIT 1`, [referrerId])).rows[0];
  if (!s) return { amount: 0, applied: false };
  const amount = creditFor(await activeReferralCount(db, referrerId));
  const sub = await stripe("GET", `/v1/subscriptions/${s.stripe_subscription_id}`, { "expand[]": "discounts" });
  const discounts: any[] = sub.discounts ?? [];
  const current = discounts.find(isReferralCoupon);
  const currentId = current ? (current.coupon?.id ?? current.source?.coupon) : null;
  const want = amount ? await ensureCoupon(amount) : null;
  if (currentId === want) return { amount, applied: false };
  const list: Record<string, string>[] = [
    ...discounts.filter((d) => !isReferralCoupon(d)).map((d) => ({ discount: d.id })),
    ...(want ? [{ coupon: want }] : []),
  ];
  const body: Record<string, string> = {};
  if (!list.length) body.discounts = "";
  list.forEach((d, i) => { for (const [k, v] of Object.entries(d)) body[`discounts[${i}][${k}]`] = v; });
  await stripe("POST", `/v1/subscriptions/${s.stripe_subscription_id}`, body);
  await db.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('customer',$1,'referral_credit','billing',$2)`,
    [String(referrerId), { amount }]);
  return { amount, applied: true };
}
