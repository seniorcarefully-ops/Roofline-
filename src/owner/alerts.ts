import type pg from "pg";
import { notifyOwner } from "../leads/email.js";
import { SERVICES } from "../billing/catalog.js";

/**
 * Owner notifications. Instant: sales, hot leads, replies that need a person, cancellations,
 * failed payments, texting pre-orders. Daily: one morning summary. Test-mode events are labeled.
 */
const BASE = () => process.env.APP_BASE_URL ?? "https://rooflinewebsites.com";

async function businessFor(pool: pg.Pool, prospectId: number | null, stripeCustomer: string | null) {
  const r = (await pool.query(`SELECT p.business_name, p.address FROM prospects p
    WHERE p.id = COALESCE($1, (SELECT prospect_id FROM customers WHERE stripe_customer_id = $2))`, [prospectId, stripeCustomer])).rows[0];
  return r ? `${r.business_name}${r.address ? ` (${String(r.address).split(",").slice(-2, -1)[0]?.trim() ?? ""})` : ""}` : "A customer";
}

export async function alertForStripeEvent(pool: pg.Pool, ev: any) {
  const o = ev?.data?.object ?? {};
  const test = ev?.livemode === false ? "[TEST] " : "";
  const svc = (k: string | undefined) => (k && (SERVICES as any)[k]?.name) || "a plan";
  if (ev.type === "checkout.session.completed" && o.mode === "subscription") {
    const pid = o.client_reference_id ? Number(o.client_reference_id) || null : null;
    const who = await businessFor(pool, pid, o.customer);
    const service = o.metadata?.service;
    const amount = o.amount_total != null ? `$${(o.amount_total / 100).toFixed(0)}` : "";
    const preorder = o.metadata?.preorder === "true" || (service === "sms" && o.amount_total === 0);
    const freeMonth = service === "website" && o.amount_total === 0;
    await notifyOwner(pool, `sale_${o.id}`, `${test}${preorder ? "Texting pre-order" : freeMonth ? "Free month started" : "New sale"}: ${who}`,
      `${who} ${preorder ? "pre-ordered" : "bought"} ${svc(service)}${amount && !preorder ? ` (${amount} today)` : ""}.${o.metadata?.referral_code ? ` Referred by code ${o.metadata.referral_code}.` : ""}\n\nOwner dashboard: ${BASE()}/owner`);
  } else if (ev.type === "customer.subscription.deleted") {
    const who = await businessFor(pool, null, o.customer);
    await notifyOwner(pool, `cancel_${o.id}`, `${test}Cancellation: ${who}`, `${who} canceled ${svc(o.metadata?.service)}.\n\nOwner dashboard: ${BASE()}/owner`);
  } else if (ev.type === "invoice.payment_failed") {
    const who = await businessFor(pool, null, o.customer);
    await notifyOwner(pool, `payfail_${o.id}`, `${test}Payment failed: ${who}`,
      `A payment of $${((o.amount_due ?? 0) / 100).toFixed(2)} from ${who} failed. Stripe retries automatically and emails them to update their card.`);
  } else if (ev.type === "customer.subscription.trial_will_end" && o.metadata?.service === "website" && o.metadata?.preorder !== "true") {
    if (process.env.TRIAL_REMINDER === "1") await (await import("../billing/reminders.js")).trialEndingReminder(pool, o).catch((e) => console.error("trial reminder failed:", e?.message));
  } else if (ev.type === "charge.dispute.created") {
    await (await import("../billing/disputes.js")).handleDispute(pool, o, ev.livemode !== false).catch((e) => console.error("dispute helper failed:", e?.message));
  }
}

/** Someone clicked "Get this site" but hasn't finished paying an hour later: worth a personal nudge. */
export async function checkHotLeads(pool: pg.Pool) {
  const rows = (await pool.query(`SELECT DISTINCT ON (e.subject_id) e.subject_id, p.business_name, p.contact_first_name, p.contact_email, p.phone,
      (SELECT token FROM previews WHERE prospect_id = p.id ORDER BY version DESC LIMIT 1) AS token
    FROM events e JOIN prospects p ON p.id = e.subject_id::bigint
    WHERE e.track = 'checkout_started' AND e.created_at < now() - interval '1 hour' AND e.created_at > now() - interval '2 days'
      AND NOT EXISTS (SELECT 1 FROM customers c WHERE c.prospect_id = p.id)
      AND NOT EXISTS (SELECT 1 FROM events a WHERE a.track = 'hot_lead_alert' AND a.subject_id = e.subject_id)
    ORDER BY e.subject_id, e.created_at DESC LIMIT 20`)).rows;
  for (const r of rows) {
    await notifyOwner(pool, `hot_${r.subject_id}`, `Hot lead: ${r.business_name}`,
      `${r.business_name} clicked "Get this site" but didn't finish paying.\n\nOwner: ${r.contact_first_name ?? "unknown"} · ${r.phone ?? "no phone"} · ${r.contact_email ?? "no email"}\nTheir audit + site: ${BASE()}/s/${r.token ?? ""}\n\nA short personal note or call now could close it.`);
    await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('prospect',$1,'hot_lead_alert','system','{}')`, [r.subject_id]);
  }
  return { alerted: rows.length };
}

/** One morning email: what happened in the last 24 hours. */
export async function dailySummary(pool: pg.Pool) {
  const n = async (sql: string) => Number((await pool.query(sql).catch(() => ({ rows: [{ n: 0 }] }))).rows[0]?.n ?? 0);
  const day = `created_at > now() - interval '1 day'`;
  const audits = await n(`SELECT count(DISTINCT subject_id)::int n FROM events WHERE track IN ('optin_view','audit_view') AND ${day}`);
  const previews = await n(`SELECT count(DISTINCT subject_id)::int n FROM events WHERE track = 'preview_view' AND ${day}`);
  const replies = await n(`SELECT count(*)::int n FROM messages WHERE channel = 'email' AND direction = 'inbound' AND ${day}`);
  const sales = await n(`SELECT count(*)::int n FROM customers WHERE livemode AND ${day}`);
  const queued = await n(`SELECT count(DISTINCT prospect_id)::int n FROM messages WHERE channel = 'email' AND direction = 'outbound' AND ${day} AND COALESCE(meta->>'test','false') <> 'true'`);
  const alerts = await n(`SELECT count(*)::int n FROM exceptions WHERE ${day}`);
  const run = (await pool.query(`SELECT created_at FROM events WHERE track = 'daily_run' ORDER BY id DESC LIMIT 1`)).rows[0];
  const M = await import("../costs/meter.js");
  const spent = await M.spendThisMonth(pool);
  const total = Object.values(spent).reduce((a, b) => a + (b ?? 0), 0);
  // Owner 2026-12-09: daily monitoring against the 30-day plan.
  const P = await import("./pipeline.js");
  const month = new Date().toISOString().slice(0, 7), mtd = await P.emailedThisMonth(pool), target = P.emailTargetFor(month);
  const dom = new Date().getUTCDate(), dim = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 0)).getUTCDate();
  const pace = Math.round(target * dom / dim);
  const last = (await pool.query(`SELECT detail FROM events WHERE track = 'daily_run' ORDER BY id DESC LIMIT 1`)).rows[0]?.detail ?? {};
  const loaded = last.leadSupply?.unsent, unaudited = last.prospectPool?.unaudited;
  const qa = last.audit?.fresh;
  const text = `Plan check (${month})
• Emailed this month: ${mtd} of ${target} target (on-pace number today: ${pace})${mtd < pace ? " · BEHIND" : " · on track"}
• Loaded for the next sending day: ${loaded ?? "unknown"} (goal: a full day)
• Roofers still to check: ${unaudited ?? "unknown"}
• Last run's website checks: ${qa?.audited ?? qa?.jobs ?? "unknown"}${qa?.qualified != null ? ` (${qa.qualified} qualified)` : ""}

Last 24 hours
• Businesses emailed or queued: ${queued}
• Audits viewed: ${audits} · Sites opened: ${previews}
• Replies: ${replies}
• New customers: ${sales}
• Alerts logged: ${alerts}

Spending this month so far (estimate): $${(total / 100).toFixed(2)}
Daily run: ${run ? new Date(run.created_at).toUTCString() : "not recorded"}

Details: ${BASE()}/owner`;
  const today = new Date().toISOString().slice(0, 10);
  return notifyOwner(pool, `daily_summary_${today}`, `Daily summary · ${sales} sale${sales === 1 ? "" : "s"} · ${replies} repl${replies === 1 ? "y" : "ies"}`, text);
}
