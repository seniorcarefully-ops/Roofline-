import { randomUUID } from "node:crypto";
import type pg from "pg";
import { normalizeDomain, RENDER_APEX_IP, RENDER_TARGET, connectDomain } from "./domains.js";

/**
 * "Free domain, included": one .com per paying customer, registered at Porkbun from prepaid credit.
 * Needs PORKBUN_API_KEY + PORKBUN_SECRET (key with purchase + dns permission). Nothing is ever simulated:
 * without keys every call throws and the dashboard says the option isn't available yet.
 */
const API = "https://api.porkbun.com/api/json/v3";
export const MAX_PRICE_CENTS = Number(process.env.DOMAIN_MAX_CENTS ?? 1500);

export const registrarReady = () => !!(process.env.PORKBUN_API_KEY && process.env.PORKBUN_SECRET);

export async function pb(path: string, body: Record<string, unknown> = {}, idem?: string) {
  if (!registrarReady()) throw new Error("registrar not configured");
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (idem) headers["Idempotency-Key"] = idem;
  const r = await fetch(`${API}${path}`, { method: "POST", headers,
    body: JSON.stringify({ apikey: process.env.PORKBUN_API_KEY, secretapikey: process.env.PORKBUN_SECRET, ...body }) });
  const d: any = await r.json().catch(() => ({}));
  if (!r.ok || d.status !== "SUCCESS") throw new Error(`Porkbun ${r.status}: ${d.code ?? ""} ${d.message ?? ""}`.trim());
  return d;
}

/** Candidate .com names from the business name and city. Pure, tested. */
export function suggestDomains(name: string, city?: string | null, max = 20): string[] {
  const words = String(name ?? "").toLowerCase().replace(/&/g, " and ")
    .replace(/\b(llc|inc|co|corp|company|ltd|l\.l\.c)\b\.?/g, " ").replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const core = words.filter((w) => !["the", "and"].includes(w));
  const base = core.join("");
  const noTrade = core.filter((w) => !/^roof(ing|ers?|s)?$/.test(w)).join("");
  const c = String(city ?? "").toLowerCase().split(",")[0]!.replace(/[^a-z]/g, "");
  const out = [base, words.join(""), core.join("-"), `${base}${c}`, `${c}${base}`,
    `${noTrade}roofing`, `${noTrade}roofingco`, `${base}co`, `${base}llc`, `${base}pros`, `get${base}`,
    `${noTrade}roofing${c}`, `${c}${noTrade}roofing`, `${base}nw`, `${base}usa`];
  return [...new Set(out.filter((s) => s && s.length >= 3 && s.length <= 40 && !/^-|-$/.test(s)))].map((s) => `${s}.com`)
    .filter((d) => normalizeDomain(d) === d).slice(0, max);
}

/** "123 Main St, Spokane, WA 99201" -> "Spokane". */
export const cityOf = (addr?: string | null) => { const parts = String(addr ?? "").split(",").map((x) => x.trim()); return parts.length >= 3 ? parts[parts.length - 2]! : ""; };

export interface Offer { domain: string; cents: number }

/** Bulk availability check (one call, ≤25 names). Only normal-priced, non-premium names under the cap. */
export async function availableDomains(names: string[]): Promise<Offer[]> {
  const d = await pb("/domain/checkDomain", { domains: names.slice(0, 25) });
  const out: Offer[] = [];
  for (const n of names) {
    const v = d.domains?.[n]; if (!v) continue;
    const avail = v.avail === true || v.avail === "yes";
    const premium = v.premium === true || v.premium === "yes";
    const cents = Math.round(Number(v.price) * 100);
    if (avail && !premium && cents > 0 && cents <= MAX_PRICE_CENTS) out.push({ domain: n, cents });
  }
  return out;
}

export async function domainOptions(pool: pg.Pool, customerId: number) {
  const p = (await pool.query(`SELECT p.business_name, p.address FROM customers c JOIN prospects p ON p.id = c.prospect_id WHERE c.id = $1`, [customerId])).rows[0];
  if (!p) return [];
  return availableDomains(suggestDomains(p.business_name, cityOf(p.address)));
}

/** Has this customer used their one included domain? */
export async function includedDomainUsed(pool: pg.Pool, customerId: number) {
  return ((await pool.query(`SELECT 1 FROM customer_domains WHERE customer_id = $1 AND registered_by_us`, [customerId])).rowCount ?? 0) > 0;
}

/**
 * Register the picked name for a paying customer: re-check price, dry run, buy (idempotent),
 * point DNS at our server, add it to Render. Each step leaves an honest status.
 */
export async function registerIncludedDomain(pool: pg.Pool, customerId: number, input: string) {
  const domain = normalizeDomain(input);
  if (!domain || !domain.endsWith(".com")) return { ok: false as const, error: "Pick one of the .com names from the list." };
  const c = (await pool.query(`SELECT c.livemode, (SELECT status FROM subscriptions s WHERE s.customer_id = c.id AND s.service = 'website' ORDER BY updated_at DESC LIMIT 1) AS st
    FROM customers c WHERE c.id = $1`, [customerId])).rows[0];
  // Test-mode (sandbox) customers never trigger a real purchase.
  if (c && !c.livemode) return { ok: false as const, error: "Test accounts can't register real domains." };
  if (c?.st === "trialing") return { ok: false as const, error: "Your free .com unlocks after your first payment. You can connect a domain you already own anytime." };
  if (!c || c.st !== "active") return { ok: false as const, error: "The free domain comes with an active plan." };
  if (await includedDomainUsed(pool, customerId)) return { ok: false as const, error: "Your included domain is already set up. Ask us if you need a change." };

  return buyAndConnect(pool, customerId, domain);
}

/** Buy + DNS + connect, after eligibility was checked by the caller. */
export async function buyAndConnect(pool: pg.Pool, customerId: number, domain: string) {
  const [offer] = await availableDomains([domain]);
  if (!offer) return { ok: false as const, error: "That name was just taken or isn't available at the normal price. Pick another." };
  const idem = randomUUID();
  // Claim first, so a double-click can't buy two.
  const claim = await pool.query(`INSERT INTO customer_domains(customer_id, domain, status, registered_by_us, cost_cents, last_error)
    VALUES ($1,$2,'pending',true,$3,'registering') ON CONFLICT DO NOTHING RETURNING id`, [customerId, domain, offer.cents]);
  if (!claim.rowCount) return { ok: false as const, error: "That name is already in use here. Pick another." };
  const id = Number(claim.rows[0].id);
  const fail = async (msg: string, userMsg: string) => {
    await pool.query(`DELETE FROM customer_domains WHERE id = $1 AND registered_at IS NULL`, [id]);
    await pool.query(`INSERT INTO exceptions(subject_type, subject_id, reason) VALUES ('customer',$1,$2)`, [String(customerId), `domain ${domain}: ${msg}`.slice(0, 300)]);
    await (await import("../leads/email.js")).notifyOwner(pool, `domain_fail_${customerId}`, `couldn't register ${domain}`,
      `A paying customer (#${customerId}) picked ${domain} but registration failed:\n${msg.slice(0, 300)}\n\nThey were told we'll finish it. Most likely cause: low Porkbun credit or the monthly API spend limit.`).catch(() => {});
    return { ok: false as const, error: userMsg };
  };
  try {
    const f = await (await import("./funding.js")).ensureFunds(pool, offer.cents, `register-${domain}`);
    if (!f.ok) return fail(`funding: ${(f as any).error}`, "We couldn't register it right now. We've been notified and will finish it for you.");
    const dry = await pb(`/domain/create/${domain}`, { cost: offer.cents, agreeToTerms: "yes", dryRun: true });
    if (dry.wouldSucceed === false || dry.sufficientFunds === false) return fail(`dry run refused ${JSON.stringify(dry).slice(0, 200)}`, "We couldn't register it right now. We've been notified and will finish it for you.");
    await pb(`/domain/create/${domain}`, { cost: offer.cents, agreeToTerms: "yes" }, idem);
  } catch (e) {
    return fail(String(e), "We couldn't register it right now. We've been notified and will finish it for you.");
  }
  await pool.query(`UPDATE customer_domains SET registered_at = now(), last_error = 'setting up DNS' WHERE id = $1`, [id]);
  await (await import("./funding.js")).checkSpendLimits(pool).catch(() => {});
  try { await pb(`/domain/updateAutoRenew/${domain}`, { status: "on" }); await pool.query(`UPDATE customer_domains SET auto_renew = true WHERE id = $1`, [id]); } catch { /* daily sync retries */ }
  try {
    await pb(`/dns/create/${domain}`, { name: "", type: "A", content: RENDER_APEX_IP, ttl: 600 }, `${idem}-a`);
    await pb(`/dns/create/${domain}`, { name: "www", type: "CNAME", content: RENDER_TARGET, ttl: 600 }, `${idem}-www`);
  } catch (e) {
    await pool.query(`UPDATE customer_domains SET last_error = $2 WHERE id = $1`, [id, `DNS: ${String(e).slice(0, 180)}`]);
  }
  const r = await connectDomain(pool, customerId, domain);      // adds to Render; checkPendingDomains marks it live
  return r.ok ? { ok: true as const, domain } : { ok: true as const, domain, note: r.error };
}

/** No-purchase health check: balance, availability for a sample name, dry-run registration, Render key. */
export async function probeRegistrar(name = "Acme Roofing", city = "Spokane") {
  const out: Record<string, unknown> = { ready: registrarReady() };
  try { const b = await pb("/account/balance"); out.balance = b.balance ?? b.display ?? b; } catch (e) { out.balance = String(e); }
  try { out.scopes = (await pb("/ping")).scopes; } catch (e) { out.scopes = String(e); }
  try { const t = await pb("/account/autoTopup", { enabled: true, threshold: 3000, amount: 5000, dryRun: true }); out.autoTopupDry = { cardOnFile: t.paymentMethodOnFile, cards: (t.cards ?? []).length, wouldSucceed: t.wouldSucceed }; } catch (e) { out.autoTopupDry = String(e); }
  try { const t = await pb("/account/topup", { amount: 500, dryRun: true }); out.topupDry = { wouldSucceed: t.wouldSucceed, chargesThisMonth: t.chargesThisMonth, message: t.message }; } catch (e) { out.topupDry = String(e); }
  try {
    const offers = await availableDomains(suggestDomains(name, city));
    out.offers = offers.slice(0, 5);
    if (offers[0]) {
      const d = await pb(`/domain/create/${offers[0].domain}`, { cost: offers[0].cents, agreeToTerms: "yes", dryRun: true });
      out.dryRun = { domain: offers[0].domain, wouldSucceed: d.wouldSucceed, cost: d.cost, balance: d.balance, sufficientFunds: d.sufficientFunds, monthlySpendLimit: d.monthlySpendLimit };
    }
  } catch (e) { out.check = String(e); }
  try {
    const r = await fetch(`https://api.render.com/v1/services/${process.env.RENDER_SERVICE_ID ?? "srv-dbuui156e07s73enuvk0"}/custom-domains?limit=5`, { headers: { Authorization: `Bearer ${process.env.RENDER_API_KEY}`, Accept: "application/json" } });
    out.renderApi = r.status;
  } catch (e) { out.renderApi = String(e); }
  return out;
}

/** Auto-renew follows the subscription: on while active (or within the 30-day hold after cancel), off after. */
export function wantAutoRenew(subStatus: string | null, endedAt: Date | null, now = new Date()) {
  if (["active", "trialing", "past_due"].includes(subStatus ?? "")) return true;
  if (!endedAt) return false;
  return now.getTime() - endedAt.getTime() < 30 * 86400_000;
}

export async function syncAutoRenew(pool: pg.Pool) {
  if (!registrarReady()) return { skipped: "not configured" };
  const rows = (await pool.query(`SELECT cd.id, cd.domain, cd.auto_renew, s.status AS st, s.updated_at AS ended
    FROM customer_domains cd LEFT JOIN LATERAL (SELECT status, updated_at FROM subscriptions WHERE customer_id = cd.customer_id AND service = 'website' ORDER BY updated_at DESC LIMIT 1) s ON true
    WHERE cd.registered_by_us AND cd.registered_at IS NOT NULL AND cd.status <> 'removed'`)).rows;
  const out: Record<string, number> = { on: 0, off: 0, unchanged: 0, errors: 0 };
  for (const r of rows) {
    const want = wantAutoRenew(r.st, r.ended ? new Date(r.ended) : null);
    if (r.auto_renew === want) { out.unchanged!++; continue; }
    try {
      await pb(`/domain/updateAutoRenew/${r.domain}`, { status: want ? "on" : "off" });
      await pool.query(`UPDATE customer_domains SET auto_renew = $2 WHERE id = $1`, [r.id, want]);
      out[want ? "on" : "off"]!++;
    } catch (e) {
      out.errors!++;
      await pool.query(`INSERT INTO exceptions(subject_type, subject_id, reason) VALUES ('domain',$1,$2)`, [String(r.id), `auto-renew ${r.domain}: ${String(e).slice(0, 200)}`]);
    }
  }
  if (out.errors) await (await import("../leads/email.js")).notifyOwner(pool, "autorenew_errors", "domain auto-renew problem",
    `${out.errors} customer domain(s) couldn't have auto-renew updated at Porkbun. Details are in the exceptions log.`).catch(() => {});
  return out;
}
