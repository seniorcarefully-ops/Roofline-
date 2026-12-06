import type pg from "pg";

/**
 * Daily vendor watch: a dead or under-permissioned key quietly stops the business, so check each one with a
 * harmless call and email the owner (once a day per problem). Read-only: nothing is bought, sent or changed.
 */
export type Check = { vendor: string; ok: boolean; detail: string };

async function get(url: string, headers: Record<string, string>, init: RequestInit = {}) {
  const r = await fetch(url, { ...init, headers: { Accept: "application/json", ...headers }, signal: AbortSignal.timeout(15000) });
  return { status: r.status, body: await r.json().catch(() => ({})) as any };
}

export async function vendorChecks(): Promise<Check[]> {
  const out: Check[] = [];
  const run = async (vendor: string, f: () => Promise<[boolean, string]>) => {
    try { const [ok, detail] = await f(); out.push({ vendor, ok, detail }); }
    catch (e) { out.push({ vendor, ok: false, detail: `check failed: ${String(e).slice(0, 120)}` }); }
  };
  await run("Anthropic (AI)", async () => {
    const r = await get("https://api.anthropic.com/v1/models?limit=1", { "x-api-key": process.env.ANTHROPIC_API_KEY ?? "", "anthropic-version": "2023-06-01" });
    return [r.status === 200, r.status === 200 ? "key works" : `HTTP ${r.status}: ${r.body?.error?.message ?? ""}`.slice(0, 160)];
  });
  await run("Resend (email)", async () => {
    const r = await get("https://api.resend.com/domains", { Authorization: `Bearer ${process.env.RESEND_API_KEY ?? ""}` });
    const bad = (r.body?.data ?? []).filter((d: any) => d.status !== "verified").map((d: any) => `${d.name}: ${d.status}`);
    return [r.status === 200 && !bad.length, r.status !== 200 ? `HTTP ${r.status}` : bad.length ? `sending domain not verified (${bad.join(", ")})` : "key works, domains verified"];
  });
  await run("Instantly (cold email)", async () => {
    const r = await get("https://api.instantly.ai/api/v2/accounts?limit=1", { Authorization: `Bearer ${process.env.INSTANTLY_API_KEY ?? ""}` });
    return [r.status === 200, r.status === 200 ? "key works" : `HTTP ${r.status}`];
  });
  await run("Stripe (payments)", async () => {
    const r = await get("https://api.stripe.com/v1/balance", { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY ?? ""}` });
    return [r.status === 200, r.status === 200 ? "key works" : `HTTP ${r.status}: ${r.body?.error?.message ?? ""}`.slice(0, 160)];
  });
  await run("Render (hosting)", async () => {
    // Adding customer domains needs write access. An invalid name gets 400 with write access, 403 without. Nothing is created.
    const h = { Authorization: `Bearer ${process.env.RENDER_API_KEY ?? ""}`, "Content-Type": "application/json" };
    const r = await get(`https://api.render.com/v1/services/${process.env.RENDER_SERVICE_ID ?? "srv-dbuui156e07s73enuvk0"}/custom-domains`, h, { method: "POST", body: JSON.stringify({ name: "invalid..name" }) });
    return [r.status !== 401 && r.status !== 403, r.status === 403 ? "key is read-only: customer domains can't be added" : r.status === 401 ? "key rejected" : "key can add customer domains"];
  });
  await run("Porkbun (domains)", async () => {
    const { pb } = await import("../domains/registrar.js");
    const b: any = await pb("/account/balance").catch((e) => ({ error: String(e) }));
    if (b.error) return [false, b.error.slice(0, 160)];
    // Automatic credit top-ups need a card saved on Porkbun (can't be added over the API). Dry run only.
    const t: any = await pb("/account/topup", { amount: 500, dryRun: true }).catch((e) => ({ error: String(e) }));
    const bal = `balance $${(Number(b.balance ?? 0) / 100).toFixed(2)}`;
    if (t.error) return [false, /NO_PAYMENT_METHOD/.test(t.error) ? `${bal}; no card saved at porkbun.com/account, so credit can't top up automatically` : `${bal}; top-up check: ${t.error.slice(0, 120)}`];
    return [true, `${bal}; automatic top-up ready`];
  });
  await run("Google (search)", async () => {
    const r = await get(`https://places.googleapis.com/v1/places/ChIJN1t_tDeuEmsRUsoyG83frY4?fields=id`, { "X-Goog-Api-Key": process.env.GOOGLE_PLACES_KEY ?? "" });
    return [r.status === 200, r.status === 200 ? "key works" : `HTTP ${r.status}: ${r.body?.error?.message ?? ""}`.slice(0, 160)];
  });
  return out;
}

/** Daily step: email the owner about each failing vendor (once a day each). */
export async function dailyVendorWatch(pool: pg.Pool) {
  const checks = await vendorChecks();
  await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('system','vendors','vendor_watch','system',$1)`,
    [{ checks: checks.map((c) => ({ vendor: c.vendor, ok: c.ok })) }]).catch(() => {});
  const { notifyOwner } = await import("../leads/email.js");
  for (const c of checks.filter((x) => !x.ok))
    await notifyOwner(pool, `vendor_${c.vendor}`, `URGENT: ${c.vendor} isn't working`, `The daily check of ${c.vendor} failed: ${c.detail}\n\nUntil this is fixed, the parts of Roofline that use it may stop.`).catch(() => {});
  return { ok: checks.filter((x) => x.ok).map((x) => x.vendor), failing: checks.filter((x) => !x.ok) };
}
