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

/** Owner decision 2026-11-30: tell the referrer when their credit changes (heads-up when it drops). Pure text, tested. */
export function creditChangeEmail(before: number, after: number) {
  const bill = 150 - after;
  if (after < before) return {
    subject: "Heads up: your website bill is changing",
    text: `One of the businesses you referred canceled their website, so your referral credit is now $${after}/month.\n\nYour next bill will be $${bill}/month (it was $${150 - before}).\n\nRefer someone new and you get the $25 back. Your referral link is in your dashboard: https://rooflinewebsites.com/dashboard`,
  };
  return {
    subject: `You just saved $25/month`,
    text: `A business you referred signed up. Your referral credit is now $${after}/month, so your website bill is $${bill}/month.${after >= 150 ? "\n\nYour website is now free." : ""}\n\nThanks for spreading the word. Your referral link is in your dashboard: https://rooflinewebsites.com/dashboard`,
  };
}

async function notifyCreditChange(db: Db, customerId: number, before: number, after: number) {
  if (before === after) return;
  const c = (await db.query(`SELECT COALESCE(email, lead_email) AS to FROM customers WHERE id = $1`, [customerId])).rows[0];
  if (!c?.to) return;
  const { sendEmail } = await import("../leads/email.js");
  const m = creditChangeEmail(before, after);
  await sendEmail({ to: c.to, subject: m.subject, text: m.text, html: `<div style="font:16px/1.5 system-ui,sans-serif;color:#111827;white-space:pre-line">${m.text}</div>`,
    from: "Roofline Websites <hello@mail.rooflinewebsites.com>" });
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
  const before = currentId ? Number(String(currentId).replace("roofline_referral_", "")) || 0 : 0;
  await notifyCreditChange(db, referrerId, before, amount).catch(() => { /* email is best-effort; the bill is already correct */ });
  return { amount, applied: true };
}
