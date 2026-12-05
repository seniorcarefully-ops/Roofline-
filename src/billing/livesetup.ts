import type pg from "pg";
import { stripe } from "./stripe.js";
import { ensureCatalog } from "./setup.js";

/** Read a server-held value: environment variable first, then app_secrets. */
export async function appSecret(pool: pg.Pool, name: string, envName?: string): Promise<string | null> {
  if (envName && process.env[envName]) return process.env[envName]!;
  const r = await pool.query(`SELECT value FROM app_secrets WHERE name = $1`, [name]).catch(() => ({ rows: [] as any[] }));
  return r.rows[0]?.value ?? null;
}
async function saveSecret(pool: pg.Pool, name: string, value: string) {
  await pool.query(`INSERT INTO app_secrets(name, value) VALUES ($1,$2) ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [name, value]);
}

export const WEBHOOK_EVENTS = ["checkout.session.completed", "customer.subscription.created", "customer.subscription.updated",
  "customer.subscription.deleted", "invoice.payment_failed", "invoice.paid",
  "customer.subscription.trial_will_end", "charge.dispute.created"];

/**
 * One-time live setup, run as a Render job (the server holds the live key; it is never printed).
 * Idempotent: prices by lookup key, webhook by URL, portal config by stored id. Secrets go to app_secrets, not logs.
 */
export async function stripeLiveSetup(pool: pg.Pool, baseUrl: string) {
  const probe: any = await stripe("GET", "/v1/prices", { limit: 1 });
  if (probe.livemode === false || (probe.data?.[0] && probe.data[0].livemode === false)) throw new Error("STRIPE_SECRET_KEY is a test key; refusing live setup");
  const prices = await ensureCatalog();

  const url = `${baseUrl}/stripe/webhook`;
  const hooks: any = await stripe("GET", "/v1/webhook_endpoints", { limit: 100 });
  let hook = (hooks.data ?? []).find((h: any) => h.url === url && h.status === "enabled");
  const haveSecret = !!(await appSecret(pool, "stripe_webhook_secret"));
  let webhook = "kept";
  if (!hook || !haveSecret) {
    if (hook) await stripe("DELETE", `/v1/webhook_endpoints/${hook.id}`);
    hook = await stripe("POST", "/v1/webhook_endpoints", { url, enabled_events: WEBHOOK_EVENTS, description: "Roofline server" });
    await saveSecret(pool, "stripe_webhook_secret", hook.secret);
    webhook = "created";
  } else if (WEBHOOK_EVENTS.some((e) => !(hook.enabled_events ?? []).includes(e))) {
    // Keep the existing endpoint (and its secret); just subscribe it to events added since.
    await stripe("POST", `/v1/webhook_endpoints/${hook.id}`, { enabled_events: WEBHOOK_EVENTS });
    webhook = "events updated";
  }

  // Customers can update cards and see invoices, but cancel only through our dashboard (save offers).
  let portal = await appSecret(pool, "stripe_portal_config", "STRIPE_PORTAL_CONFIG");
  if (!portal) {
    const cfg: any = await stripe("POST", "/v1/billing_portal/configurations", {
      business_profile: { headline: "Roofline Websites billing" },
      default_return_url: `${baseUrl}/dashboard`,
      features: { payment_method_update: { enabled: true }, invoice_history: { enabled: true },
        customer_update: { enabled: true, allowed_updates: { 0: "email", 1: "address" } },
        subscription_cancel: { enabled: false }, subscription_update: { enabled: false } },
    });
    await saveSecret(pool, "stripe_portal_config", cfg.id);
    portal = cfg.id;
  }
  return { livemode: true, prices, webhook: { id: hook.id, url, events: WEBHOOK_EVENTS.length, status: webhook }, portalConfig: portal };
}
