/**
 * Readypin sign-ups that don't come from a Roofline preview:
 *   - "score": the owner of a business tapped "Start" on their free score report;
 *   - "call":  the owner (Micah) entered a business he just called, to text them the link.
 * Each gets a prospect under the 'readypin' niche (email_state 'suppressed', so Roofline's cold
 * outreach never touches it) and a start flow whose designs come from the business's own Google
 * listing (or only what the caller told us). Nothing here sends, charges or verifies anything.
 */
import { randomBytes } from "node:crypto";
import type pg from "pg";
import type { ScoreReport } from "../research/gscore.js";
import type { Flow } from "./start.js";

export const READYPIN_NICHE = {
  niche: "readypin",
  brand: { name: "Readypin", domain: "readypin.co", colors: { primary: "#1d1d1f", accent: "#1e8e3e" },
    tagline: "Your Google profile and website, done for you.", postalAddress: "Readypin, PO Box 2106, Woodinville, WA 98072" },
  prospecting: { placeTypes: ["establishment"], searchTerms: ["local business"], minRating: 0, minReviews: 0 },
  audit: { priorities: [{ code: "no_gbp", phrase: "no Google profile" }, { code: "no_site", phrase: "no website" }, { code: "few_reviews", phrase: "few reviews" }], requiredFindings: 2 as const },
  builder: { requiredSections: ["hero"], templates: ["local"] },
  offer: null,
  sales: { terminology: {}, faqs: [] },
};

/** The current 'readypin' niche version, created once. */
export async function readypinNicheVersion(pool: pg.Pool): Promise<number> {
  const have = (await pool.query(`SELECT id FROM niche_versions WHERE niche_id = 'readypin' ORDER BY version DESC LIMIT 1`)).rows[0];
  if (have) return Number(have.id);
  const { publishNicheVersion } = await import("../niches/registry.js");
  return publishNicheVersion(pool, READYPIN_NICHE as any);
}

const digits10 = (p: string | null | undefined) => { const d = String(p ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, ""); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : null; };

/** Google's category label, unless it's a generic one. */
export function categoryOf(r: ScoreReport): string | null {
  const l = r.detail.primaryTypeLabel;
  return l && !/^(health|store|establishment|point of interest|service)$/i.test(l) ? l : null;
}

async function newFlow(pool: pg.Pool, prospectId: number, source: "score" | "call", gscoreToken: string | null, prefill: Record<string, string>): Promise<Flow> {
  const have: Flow | undefined = (await pool.query(`SELECT * FROM start_flows WHERE prospect_id = $1`, [prospectId])).rows[0];
  if (have) {
    if (have.step === "closed") throw new Error("this sign-up was closed");
    if (gscoreToken && !(have as any).gscore_token) await pool.query(`UPDATE start_flows SET gscore_token = $2 WHERE id = $1`, [have.id, gscoreToken]);
    return (await pool.query(`SELECT * FROM start_flows WHERE id = $1`, [have.id])).rows[0];
  }
  const r = await pool.query(`INSERT INTO start_flows(prospect_id, token, prefill, source, gscore_token) VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT (prospect_id) DO UPDATE SET updated_at = now() RETURNING *`, [prospectId, randomBytes(18).toString("base64url"), prefill, source, gscoreToken]);
  await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('prospect',$1,'start_flow_created','readypin',$2)`, [String(prospectId), JSON.stringify({ source })]);
  const S = await import("./start.js");
  return (await S.buildRound(pool, r.rows[0], { force: true })).flow;
}

/** "Start" on a score report: the claim's contact details plus the Google listing. */
export async function flowFromScore(pool: pg.Pool, token: string, contact: { name?: string; email?: string; phone?: string } = {}): Promise<Flow> {
  const g = (await pool.query(`SELECT token, place_id, prospect_id, report FROM gscores WHERE token = $1`, [token])).rows[0];
  if (!g) throw new Error("score not found");
  const r: ScoreReport = g.report, d = r.detail;
  let pid: number | null = g.prospect_id ? Number(g.prospect_id) : null;
  if (!pid) pid = (await pool.query(`SELECT id FROM prospects WHERE place_id = $1`, [g.place_id])).rows[0]?.id ?? null;
  if (!pid) {
    const nv = await readypinNicheVersion(pool);
    pid = Number((await pool.query(`INSERT INTO prospects(niche_version_id, business_name, website_url, place_id, phone, address, contact_first_name, contact_email, prospect_state, email_state, lat, lng)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'interested','suppressed',$9,$10) ON CONFLICT (place_id) WHERE place_id IS NOT NULL DO UPDATE SET updated_at = now() RETURNING id`,
      [nv, d.name, d.website, g.place_id, d.phone, d.address, contact.name?.split(" ")[0] || null, contact.email || null, d.lat ?? null, d.lng ?? null])).rows[0].id);
  }
  await pool.query(`UPDATE gscores SET prospect_id = COALESCE(prospect_id, $2) WHERE token = $1`, [token, pid]);
  const prefill: Record<string, string> = {};
  prefill.business_name = d.name;
  const cat = categoryOf(r); if (cat) prefill.category = cat;
  const ph = digits10(contact.phone) ?? digits10(d.phone); if (ph) prefill.phone = ph;
  if (contact.email) prefill.email = contact.email;
  if (d.address && /\d/.test(d.address)) prefill.address = d.address;
  return newFlow(pool, pid, "score", token, prefill);
}

/** The owner just called a business: what the caller told us, nothing more. */
export async function flowFromCall(pool: pg.Pool, c: { name: string; phone: string; category?: string; town?: string; email?: string; placeId?: string | null }): Promise<Flow> {
  const name = c.name.trim().slice(0, 120), phone = digits10(c.phone) ?? null, email = c.email?.trim().toLowerCase() || null;
  if (!name) throw new Error("Add the business name.");
  if (!phone && !email) throw new Error("Add a 10-digit phone number or an email.");
  if (c.phone?.trim() && !phone) throw new Error("Add a 10-digit phone number.");
  if (c.placeId) {
    const { scoreFor } = await import("../research/gscore.js");
    const { token } = await scoreFor(pool, c.placeId);
    return flowFromScore(pool, token, { phone: phone ?? undefined, email: email ?? undefined });
  }
  const nv = await readypinNicheVersion(pool);
  const existing = (await pool.query(`SELECT p.id FROM prospects p JOIN niche_versions v ON v.id = p.niche_version_id WHERE v.niche_id = 'readypin' AND p.place_id IS NULL
    AND lower(p.business_name) = lower($2) AND (p.phone = $1 OR lower(p.contact_email) = $3) LIMIT 1`, [phone, name, email])).rows[0];
  const pid = existing ? Number(existing.id) : Number((await pool.query(`INSERT INTO prospects(niche_version_id, business_name, phone, service_area, contact_email, prospect_state, email_state)
    VALUES ($1,$2,$3,$4,$5,'interested','suppressed') RETURNING id`, [nv, name, phone, c.town?.trim() || null, c.email?.trim() || null])).rows[0].id);
  const prefill: Record<string, string> = { business_name: name };
  if (phone) prefill.phone = phone;
  if (c.category?.trim()) prefill.category = c.category.trim().slice(0, 80);
  if (c.email?.trim()) prefill.email = c.email.trim().toLowerCase();
  return newFlow(pool, pid, "call", null, prefill);
}

/**
 * Weekly re-check of each signed-up Readypin business's Google listing, so the dashboard can show
 * real before/after results. Runs inside asReadypin (Readypin's own Google allowance); ~13¢ each.
 */
export async function rescoreCustomers(pool: pg.Pool, limit = 20) {
  const rows = (await pool.query(`SELECT p.id, p.place_id FROM start_flows f JOIN prospects p ON p.id = f.prospect_id
    WHERE f.step IN ('verify','live') AND p.place_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM gscores g WHERE g.place_id = p.place_id AND g.created_at > now() - interval '7 days')
    ORDER BY f.id LIMIT $1`, [limit])).rows;
  const { scoreFor } = await import("../research/gscore.js");
  let ok = 0;
  for (const r of rows) { try { await scoreFor(pool, r.place_id, Number(r.id)); ok++; } catch (e) { console.error("readypin rescore failed:", e instanceof Error ? e.message : e); } }
  return { checked: rows.length, ok };
}
