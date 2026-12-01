import type pg from "pg";
import { pb } from "./registrar.js";

/**
 * Keep Porkbun credit funded so a customer's domain purchase or renewal never fails for lack of credit.
 * Approved by Micah (2026-12-01): charge the saved Porkbun card automatically. Porkbun's monthly spend
 * limit still caps everything; we alert well before reaching it.
 */
export const FLOOR_CENTS = Number(process.env.DOMAIN_FLOOR_CENTS ?? 3000);       // always keep at least $30 after any order
export const TOPUP_CENTS = Number(process.env.DOMAIN_TOPUP_CENTS ?? 5000);       // standard top-up: $50
const RENEW_EST_CENTS = 1300;                                                     // ~ .com renewal, with margin

/** How much to add so balance covers `need` (+ upcoming renewals) and stays above the floor. Pure, tested. */
export function topupNeeded(balance: number, need: number, floor = FLOOR_CENTS, step = TOPUP_CENTS) {
  const short = need + floor - balance;
  if (short <= 0) return 0;
  return Math.min(50000, Math.max(step, Math.ceil(short / 500) * 500));
}

async function alert(pool: pg.Pool, key: string, subject: string, text: string) {
  await pool.query(`INSERT INTO exceptions(subject_type, subject_id, reason) VALUES ('system','porkbun',$1)`, [`${subject}: ${text}`.slice(0, 300)]);
  await (await import("../leads/email.js")).notifyOwner(pool, key, subject, text).catch(() => {});
}

/** Make sure `needCents` can be spent now. Tops up from the saved card if required. */
export async function ensureFunds(pool: pg.Pool, needCents: number, why: string) {
  const balance = Number((await pb("/account/balance")).balance ?? 0);
  const amount = topupNeeded(balance, needCents);
  if (!amount) return { ok: true, balance };
  try {
    const r = await pb("/account/topup", { amount }, `topup-${why}-${new Date().toISOString().slice(0, 13)}`);
    await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('system','porkbun','topup','system',$1)`,
      [{ why, charged: r.charged, balance: r.balance, chargesThisMonth: r.chargesThisMonth }]);
    return { ok: true, balance: Number(r.balance ?? balance + amount), toppedUp: Number(r.charged ?? amount) };
  } catch (e) {
    await alert(pool, "porkbun_topup_failed", "URGENT: Porkbun top-up failed",
      `We tried to add $${(amount / 100).toFixed(2)} to Porkbun credit (for ${why}) and it failed:\n${String(e).slice(0, 300)}\n\nBalance is $${(balance / 100).toFixed(2)}. Fix: make sure a card is saved at porkbun.com/account/billing and the monthly API spend limit at porkbun.com/account/api is high enough.`);
    return { ok: false, balance, error: String(e) };
  }
}

/** Share of a monthly limit used, 0..1+. Pure, tested. */
export const usedShare = (spent: number, limit: number | null | undefined) => (limit && limit > 0 ? spent / limit : 0);

/** Email Micah once 75% of either Porkbun monthly cap (purchases or top-ups) is used, so he can raise it in time. */
export async function checkSpendLimits(pool: pg.Pool) {
  const r = await fetch("https://api.porkbun.com/api/json/v3/account/apiSettings", {
    headers: { "X-API-Key": process.env.PORKBUN_API_KEY ?? "", "X-Secret-API-Key": process.env.PORKBUN_SECRET ?? "" } });
  const d: any = await r.json().catch(() => ({}));
  if (d.status !== "SUCCESS") throw new Error(`Porkbun apiSettings: ${d.message ?? r.status}`);
  const caps = [
    { name: "purchases", spent: Number(d.spendLimit?.spent ?? d.monthlySpend ?? 0), limit: d.spendLimit?.limit },
    { name: "top-ups", spent: Number(d.topupLimit?.added ?? 0), limit: d.topupLimit?.limit },
  ];
  const month = new Date().toISOString().slice(0, 7);
  for (const c of caps) {
    const share = usedShare(c.spent, c.limit);
    if (share >= 0.75)
      await alert(pool, `porkbun_limit_${c.name}_${month}`, `Porkbun ${c.name} limit ${Math.round(share * 100)}% used`,
        `This month we've used $${(c.spent / 100).toFixed(2)} of the $${(Number(c.limit) / 100).toFixed(2)} Porkbun monthly ${c.name} limit.\n\nRaise it at https://porkbun.com/account/api so customer domains don't fail.`);
  }
  return caps;
}

/** Daily: keep Porkbun's own auto top-up on as a backstop, and pre-fund renewals due in the next 45 days. */
export async function dailyFunding(pool: pg.Pool) {
  const out: Record<string, unknown> = {};
  try {
    const cfg = await pb("/account/autoTopup", { enabled: true, threshold: FLOOR_CENTS, amount: TOPUP_CENTS });
    out.autoTopup = { enabled: cfg.enabled, threshold: cfg.threshold, cardOnFile: cfg.paymentMethodOnFile };
    if (cfg.paymentMethodOnFile === false)
      await alert(pool, "porkbun_no_card", "Porkbun has no card saved", "Automatic top-ups can't work until a card is saved at porkbun.com/account/billing. Until then, customer domains can fail when credit runs out.");
  } catch (e) {
    out.autoTopup = String(e).slice(0, 200);
    await alert(pool, "porkbun_autotopup_failed", "Porkbun auto top-up couldn't be set", `${String(e).slice(0, 200)}\n\nMost likely the API key is missing the "funding" permission. Edit it at porkbun.com/account/api.`);
  }

  const soon = Number((await pool.query(`SELECT count(*)::int n FROM customer_domains WHERE registered_by_us AND auto_renew
    AND registered_at IS NOT NULL
    AND registered_at + make_interval(years => extract(year from age(now(), registered_at))::int + 1) < now() + interval '45 days'`)).rows[0].n);
  out.renewalsDue = soon;
  out.funds = await ensureFunds(pool, soon * RENEW_EST_CENTS, "renewals");
  try { out.limits = await checkSpendLimits(pool); } catch (e) { out.limits = String(e).slice(0, 200); }
  return out;
}
