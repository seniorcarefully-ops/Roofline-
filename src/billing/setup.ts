import { SERVICES } from "./catalog.js";
import { stripe } from "./stripe.js";

/**
 * Idempotently ensure one product + monthly price per service, found by lookup_key.
 * If a price exists with a different amount it is NOT changed; an error is raised.
 */
export async function ensureCatalog(only?: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [service, s] of Object.entries(SERVICES)) {
    if (only && service !== only) continue;
    const found = await stripe("GET", "/v1/prices", { "lookup_keys[]": s.lookupKey, active: "true" });
    const existing = found.data[0];
    if (existing) {
      if (existing.unit_amount !== s.cents || existing.recurring?.interval !== "month")
        throw new Error(`price ${s.lookupKey} differs from approved catalog; resolve manually`);
      out[service] = existing.id;
      continue;
    }
    const product = await stripe("POST", "/v1/products", { name: s.name, metadata: { service } },
      `product:${s.lookupKey}`);
    const price = await stripe("POST", "/v1/prices", {
      product: product.id, currency: "usd", unit_amount: s.cents,
      recurring: { interval: "month" }, lookup_key: s.lookupKey, metadata: { service },
    }, `price:${s.lookupKey}`);
    out[service] = price.id;
  }
  return out;
}

/**
 * Owner-approved price change: create a new monthly price at the catalog amount on the same product,
 * move the lookup key to it, and archive the old price. Existing subscriptions keep their current price.
 */
export async function repriceService(service: keyof typeof SERVICES) {
  const s = SERVICES[service];
  const found = await stripe("GET", "/v1/prices", { "lookup_keys[]": s.lookupKey, active: "true" });
  const old = found.data[0];
  if (!old) throw new Error(`no active price for ${s.lookupKey}`);
  if (old.unit_amount === s.cents) return { unchanged: true, price: old.id };
  const price = await stripe("POST", "/v1/prices", {
    product: typeof old.product === "string" ? old.product : old.product.id, currency: "usd", unit_amount: s.cents,
    recurring: { interval: "month" }, lookup_key: s.lookupKey, transfer_lookup_key: "true", metadata: { service },
  }, `reprice:${s.lookupKey}:${s.cents}`);
  await stripe("POST", `/v1/prices/${old.id}`, { active: "false" });
  return { unchanged: false, from: old.unit_amount, to: s.cents, price: price.id, archived: old.id };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  ensureCatalog().then((c) => console.log(c));
}
