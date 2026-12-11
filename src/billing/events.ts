import { createHmac, timingSafeEqual } from "node:crypto";
import type pg from "pg";
import { tx, type Db } from "../db.js";
import { transition } from "../state.js";
import { serviceForLookupKey } from "./catalog.js";
import { stripe } from "./stripe.js";
import { applyReferralCredit } from "./referrals.js";

/** Verify a Stripe webhook signature (v1 scheme, 5-minute tolerance). */
export function verifyWebhook(payload: string, header: string, secret: string, now = Date.now()): boolean {
  const parts = Object.fromEntries(header.split(",").map((kv) => kv.split("=") as [string, string]));
  const t = Number(parts.t);
  if (!t || Math.abs(now / 1000 - t) > 300) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${payload}`).digest();
  const sigs = header.split(",").filter((s) => s.startsWith("v1=")).map((s) => Buffer.from(s.slice(3), "hex"));
  return sigs.some((s) => s.length === expected.length && timingSafeEqual(s, expected));
}

async function upsertCustomer(db: Db, stripeCustomerId: string, livemode: boolean, prospectId: number | null,
  email: string | null): Promise<number> {
  const r = await db.query(
    `INSERT INTO customers(stripe_customer_id, livemode, prospect_id, email) VALUES ($1,$2,$3,$4)
     ON CONFLICT (stripe_customer_id) DO UPDATE SET
       prospect_id = COALESCE(customers.prospect_id, EXCLUDED.prospect_id),
       email = COALESCE(EXCLUDED.email, customers.email)
     RETURNING id`,
    [stripeCustomerId, livemode, prospectId, email],
  );
  return Number(r.rows[0].id);
}

/** If this Stripe customer was referred, bring the referrer's $20/referral discount up to date. */
async function recomputeReferrerOf(db: Db, stripeCustomerId: string) {
  const r = await db.query(`SELECT r.referrer_customer_id FROM referrals r JOIN customers c ON c.id = r.referred_customer_id
    WHERE c.stripe_customer_id = $1`, [stripeCustomerId]);
  if (!r.rowCount) return;
  const referrer = String(r.rows[0].referrer_customer_id);
  try { await applyReferralCredit(db, Number(referrer)); }
  catch (e) {
    await db.query(`INSERT INTO exceptions(subject_type, subject_id, reason) VALUES ('customer',$1,$2)`,
      [referrer, `referral credit update failed: ${(e as Error).message.slice(0, 200)}`]);
  }
}

async function upsertSubscription(db: Db, sub: any): Promise<void> {
  const item = sub.items?.data?.[0];
  const service = serviceForLookupKey(item?.price?.lookup_key) ?? sub.metadata?.service;
  if (!service) throw new Error(`subscription ${sub.id} has no recognizable service`);
  const pid = sub.metadata?.prospect_id ? Number(sub.metadata.prospect_id) : null;
  const customerId = await upsertCustomer(db, sub.customer, sub.livemode, pid, null);
  const periodEnd = item?.current_period_end ?? sub.current_period_end;
  await db.query(
    `INSERT INTO subscriptions(customer_id, stripe_subscription_id, service, status, cancel_at_period_end,
       current_period_end, livemode)
     VALUES ($1,$2,$3,$4,$5,to_timestamp($6),$7)
     ON CONFLICT (stripe_subscription_id) DO UPDATE SET status = EXCLUDED.status,
       cancel_at_period_end = EXCLUDED.cancel_at_period_end,
       current_period_end = EXCLUDED.current_period_end, updated_at = now()`,
    [customerId, sub.id, service, sub.status, !!sub.cancel_at_period_end, periodEnd ?? null, sub.livemode],
  );
}

/** Apply one Stripe event exactly once. Returns false if already processed. */
export async function handleEvent(pool: pg.Pool, event: any): Promise<boolean> {
  const done = await handleEventTx(pool, event);
  // No-repeat rule: freeze the purchased site's look and photos so nobody nearby gets the same site.
  const o = event?.data?.object;
  if (done && event.type === "checkout.session.completed" && o?.mode === "setup" && o?.metadata?.readypin_flow) {
    try { await (await import("../readypin/start.js")).onSetupCompleted(pool, o); }
    catch (e) { await pool.query(`INSERT INTO exceptions(subject_type, subject_id, reason) VALUES ('prospect',$1,$2)`, [String(o.client_reference_id ?? ""), `readypin card save failed: ${e instanceof Error ? e.message : e}`]).catch(() => {}); }
  }
  if (done && event.type === "checkout.session.completed" && o?.mode === "subscription" && o.client_reference_id) {
    try { await (await import("../build/looks.js")).lockLook(pool, Number(o.client_reference_id)); }
    catch (e) { await pool.query(`INSERT INTO exceptions(subject_type, subject_id, reason) VALUES ('prospect',$1,$2)`, [String(o.client_reference_id), `lock look failed: ${e instanceof Error ? e.message : e}`]).catch(() => {}); }
  }
  return done;
}

async function handleEventTx(pool: pg.Pool, event: any): Promise<boolean> {
  return tx(pool, async (c) => {
    const ins = await c.query(
      `INSERT INTO billing_events(stripe_event_id, type, created) VALUES ($1,$2,to_timestamp($3))
       ON CONFLICT DO NOTHING`,
      [event.id, event.type, event.created],
    );
    if (!ins.rowCount) return false;
    const o = event.data.object;
    switch (event.type) {
      case "checkout.session.completed": {
        if (o.mode !== "subscription") break;
        const pid = o.client_reference_id ? Number(o.client_reference_id) : null;
        const newCid = await upsertCustomer(c, o.customer, o.livemode, pid, o.customer_details?.email ?? null);
        const ref = o.metadata?.referral_code;
        if (ref) {
          const rc = await c.query(`SELECT id FROM customers WHERE referral_code = $1 AND id <> $2`, [ref, newCid]);
          if (rc.rowCount) {
            await c.query(`INSERT INTO referrals(referrer_customer_id, referred_customer_id) VALUES ($1,$2) ON CONFLICT (referred_customer_id) DO NOTHING`, [rc.rows[0].id, newCid]);
            // The referrer's $20/mo credit starts once this customer's first invoice is paid (invoice.paid below).
          }
        }
        if (pid) {
          const p = await c.query(`SELECT prospect_state FROM prospects WHERE id = $1`, [pid]);
          const st = p.rows[0]?.prospect_state;
          if (st === "contacted" || st === "interested")
            await transition(c, pid, "prospect_state", "purchased", "stripe", { session: o.id });
          // Onboarding starts now; until it is automated, it is an owner task.
          await c.query(`INSERT INTO exceptions(subject_type, subject_id, reason) VALUES ('prospect',$1,$2)`,
            [String(pid), `new customer: start onboarding (checkout ${o.id}, livemode=${o.livemode})`]);
          // Stop prospecting sequences: cancel queued outreach jobs for this prospect.
          await c.query(
            `UPDATE jobs SET status = 'done', last_error = 'canceled: purchased', updated_at = now()
             WHERE status = 'queued' AND kind LIKE 'outreach.%' AND payload->>'prospect_id' = $1`,
            [String(pid)],
          );
        }
        break;
      }
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
        await upsertSubscription(c, o);
        await recomputeReferrerOf(c, o.customer);
        break;
      case "invoice.paid": {
        if (!(o.amount_paid > 0)) break;
        const cu = await c.query(`SELECT id FROM customers WHERE stripe_customer_id = $1`, [o.customer]);
        if (!cu.rowCount) break;
        // Every real payment, for the sales-tax reserve and finance reports (owner decision 2026-12-05).
        await c.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('customer',$1,'payment','stripe',$2)`,
          [String(cu.rows[0].id), { invoice: o.id, cents: o.amount_paid, tax_cents: o.tax ?? 0, livemode: event.livemode !== false }]);
        await c.query(`UPDATE referrals SET status = 'credited' WHERE referred_customer_id = $1 AND status = 'signed_up'`, [cu.rows[0].id]);
        await recomputeReferrerOf(c, o.customer);
        break;
      }
      case "invoice.payment_failed":
        await c.query(`INSERT INTO exceptions(subject_type, subject_id, reason) VALUES ('stripe_invoice',$1,$2)`,
          [o.id, `payment failed for customer ${o.customer}`]);
        break;
    }
    await c.query(
      `INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('stripe_event',$1,'billing','stripe',$2)`,
      [event.id, { type: event.type }],
    );
    return true;
  });
}

/** Pull recent events from Stripe (works without a public webhook URL). */
export async function syncEvents(pool: pg.Pool, sinceUnix: number): Promise<number> {
  let n = 0;
  let starting_after: string | undefined;
  const all: any[] = [];
  for (;;) {
    const page = await stripe("GET", "/v1/events", { limit: 100, "created[gte]": sinceUnix, starting_after });
    all.push(...page.data);
    if (!page.has_more) break;
    starting_after = page.data.at(-1).id;
  }
  for (const e of all.sort((a, b) => a.created - b.created)) if (await handleEvent(pool, e)) n++;
  return n;
}
