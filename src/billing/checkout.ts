import { SERVICES, type Service } from "./catalog.js";
import { stripe } from "./stripe.js";

/** Create a hosted Checkout session for one independent subscription. */
export async function createCheckout(opts: {
  service: Service;
  prospectId: number;
  previewVersion?: number;
  email?: string | null;
  baseUrl: string;
  previewToken?: string;
  referralCode?: string | null; // valid code from /r/<code>: links the new customer to their referrer
  stripeCustomerId?: string;     // existing customer adding a service (dashboard add-on)
  successUrl?: string; cancelUrl?: string;
  trialEnd?: number;
  trialDays?: number;            // website "first month free" test             // unix seconds: no charge until then (texting pre-orders; ended early when texting turns on)
}): Promise<{ id: string; url: string }> {
  const prices = await stripe("GET", "/v1/prices", { "lookup_keys[]": SERVICES[opts.service].lookupKey, active: "true" });
  const price = prices.data[0];
  if (!price) throw new Error(`no active price for ${opts.service}; run billing setup`);
  const meta = { prospect_id: String(opts.prospectId), service: opts.service,
    preview_version: opts.previewVersion?.toString(), preview_token: opts.previewToken, referral_code: opts.referralCode ?? undefined };
  const s = await stripe("POST", "/v1/checkout/sessions", {
    mode: "subscription",
    line_items: { 0: { price: price.id, quantity: 1 } },
    client_reference_id: String(opts.prospectId),
    ...(opts.stripeCustomerId ? { customer: opts.stripeCustomerId } : { customer_email: opts.email ?? undefined }),
    allow_promotion_codes: "true",
    metadata: meta,
    subscription_data: { metadata: { ...meta, preorder: opts.trialEnd ? "true" : undefined }, ...(opts.trialEnd ? { trial_end: String(opts.trialEnd) } : {}), ...(opts.trialDays ? { trial_period_days: String(opts.trialDays) } : {}) },
    success_url: opts.successUrl ?? `${opts.baseUrl}/purchase/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: opts.cancelUrl ?? `${opts.baseUrl}/purchase/canceled${opts.previewToken ? `?t=${opts.previewToken}` : ""}`,
  });
  return { id: s.id, url: s.url };
}

/** Self-service billing (cancel, update card, invoices). */
export async function createPortalSession(stripeCustomerId: string, returnUrl: string, configuration?: string | null): Promise<string> {
  const s = await stripe("POST", "/v1/billing_portal/sessions", { customer: stripeCustomerId, return_url: returnUrl, ...(configuration ? { configuration } : {}) });
  return s.url;
}

/** Texting goes live for a pre-order customer: end the free hold so billing starts today. */
export async function startSmsBilling(subscriptionId: string) {
  return stripe("POST", `/v1/subscriptions/${subscriptionId}`, { trial_end: "now" });
}
