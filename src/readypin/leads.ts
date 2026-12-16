/** Readypin prospect lists from free public new-business data (owner plan 2026-12-14, docs/READYPIN.md):
 *  - Washington L&I new contractor licenses (data.wa.gov m8qx-ubtq): phone, no email -> call list. Cold calls only, never texts (no consent).
 *  - Connecticut Business Registry new registrations (data.ct.gov n7gp-d28j): email, no phone -> email list.
 * Only real fields from the source are stored; anything missing stays null ("unknown"). Nothing here contacts anyone. */
import type pg from "pg";

export type Lead = { source: "wa_lni" | "ct_registry"; source_id: string; list: "call" | "email"; business_name: string; owner_name: string | null; first_name: string | null;
  phone: string | null; email: string | null; address: string | null; city: string | null; state: string; zip: string | null; kind: string | null; formed_on: string | null };

const title = (s: string | null | undefined) => s ? s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\bLlc\b/g, "LLC").replace(/\bInc\b/g, "Inc") : null;
const day = (s: string | null | undefined) => s ? String(s).slice(0, 10) : null;

/** "HAMMOND, JASON A" -> { owner: "Jason A Hammond", first: "Jason" }. Pure, tested. */
export function personName(raw: string | null | undefined): { owner: string | null; first: string | null } {
  const s = String(raw ?? "").trim();
  if (!s || /\b(llc|inc|corp|company|co\.|trust|ltd)\b/i.test(s)) return { owner: null, first: null };
  const [last, rest] = s.includes(",") ? [s.split(",")[0]!.trim(), s.split(",").slice(1).join(" ").trim()] : ["", s];
  const first = rest.split(/\s+/)[0] ?? "";
  if (!/^[a-z][a-z'-]+$/i.test(first)) return { owner: title(s), first: null };
  return { owner: title(`${rest} ${last}`.trim()), first: title(first) };
}

/** Names that are usually a holding or property company, not a business serving customers. */
export const NOT_A_SERVICE_NAME = /\b(holdings?|propert(y|ies)|realty|real estate|investments?|investors?|capital|equity|assets?|land co|development|developers?)\b|^\d+\s+\S+.*\b(st|rd|ave|road|street|lane|ln|dr|drive|way|blvd|ct|court|pl|place)\b/i;
/** WA license kinds that aren't a local business owner's trade: individual worker certificates and industrial work. */
const WA_SKIP = /^(journey level|industrial equipment)/i;
/** CT NAICS codes that aren't local services to the public: religious/civic orgs, households, for-sale and commercial/industrial builders, commercial machinery repair. */
const CT_SKIP = ["813", "814", "236117", "2362", "811310"];

/** WA L&I row -> call-list lead, or null. Active, has a 10-digit phone. Pure, tested. */
export function waLead(r: any): Lead | null {
  const phone = String(r.phonenumber ?? "").replace(/\D/g, "").slice(-10);
  if (r.statuscode !== "A" || phone.length !== 10 || !r.businessname) return null;
  if ((r.state && r.state !== "WA") || WA_SKIP.test(String(r.specialtycode1desc ?? "")) || NOT_A_SERVICE_NAME.test(String(r.businessname))) return null;
  const p = personName(r.primaryprincipalname);
  const kind = [r.specialtycode1desc, r.specialtycode2desc].filter(Boolean).map((k: string) => title(k)).join(", ") || title(r.contractorlicensetypecodedesc);
  return { source: "wa_lni", source_id: String(r.contractorlicensenumber), list: "call", business_name: title(r.businessname)!, owner_name: p.owner, first_name: p.first,
    phone, email: null, address: title(r.address1), city: title(r.city), state: String(r.state || "WA"), zip: r.zip ? String(r.zip).slice(0, 5) : null, kind, formed_on: day(r.licenseeffectivedate) };
}

/** Local-service NAICS prefixes (construction, cleaning/landscaping, repair/personal services, health care, social assistance). */
export const SERVICE_NAICS = ["23", "5617", "81", "621", "623", "6241", "6244"];
const AGENT_EMAIL = /(registered|agent|legalzoom|incfile|zenbusiness|northwest|bizfilings|corporat|filing|harbor|lawfirm|law\.|cpa|tax|accounting)/i;

/** CT registry row -> email-list lead, or null. Active, service NAICS, CT address, real email that isn't a filing agent's. Pure, tested. */
export function ctLead(r: any): Lead | null {
  const naics = /\((\d{2,6})\)\s*$/.exec(String(r.naics_code ?? ""))?.[1] ?? "";
  const email = String(r.business_email_address ?? "").trim().toLowerCase();
  if (r.status !== "Active" || !SERVICE_NAICS.some((p) => naics.startsWith(p)) || r.billingstate !== "CT") return null;
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(email) || AGENT_EMAIL.test(email)) return null;
  if (CT_SKIP.some((p) => naics.startsWith(p)) || NOT_A_SERVICE_NAME.test(String(r.name ?? ""))) return null;
  return { source: "ct_registry", source_id: String(r.accountnumber ?? r.id), list: "email", business_name: String(r.name).trim(), owner_name: null, first_name: null,
    phone: null, email, address: r.billingstreet ?? null, city: r.billingcity ?? null, state: "CT", zip: r.billingpostalcode ? String(r.billingpostalcode).slice(0, 5) : null,
    kind: String(r.naics_code ?? "").replace(/\s*\(\d+\)\s*$/, "") || null, formed_on: day(r.date_registration) };
}

async function soda(host: string, id: string, where: string, order: string) {
  const out: any[] = [];
  for (let off = 0; off < 20000; off += 1000) {
    const r = await fetch(`https://${host}/resource/${id}.json?$limit=1000&$offset=${off}&$order=${encodeURIComponent(order)}&$where=${encodeURIComponent(where)}`);
    if (!r.ok) throw new Error(`${host} ${r.status}`);
    const rows = await r.json() as any[];
    out.push(...rows); if (rows.length < 1000) break;
  }
  return out;
}

/** Remove stored leads the current rules reject (never ones already called). Returns how many were removed. */
export async function pruneLeads(pool: pg.Pool) {
  const rows = (await pool.query(`SELECT id, source, business_name, state, kind FROM rp_leads l WHERE NOT EXISTS (SELECT 1 FROM rp_calls c WHERE c.lead_id = l.id)`)).rows;
  const ctSkipKinds = /^(religious|civic|social advocacy|grantmaking|private households|new housing for-sale|commercial and institutional building|industrial building|commercial and industrial machinery|business associations|professional organizations|labor unions|political organizations|other similar organizations)/i;
  const bad = rows.filter((r: any) => NOT_A_SERVICE_NAME.test(r.business_name) || (r.source === "wa_lni" && (r.state !== "WA" || WA_SKIP.test(r.kind ?? ""))) || (r.source === "ct_registry" && ctSkipKinds.test(r.kind ?? ""))).map((r: any) => r.id);
  if (bad.length) await pool.query(`DELETE FROM rp_leads WHERE id = ANY($1::bigint[])`, [bad]);
  return bad.length;
}

export async function importLeads(pool: pg.Pool, days = 30, fetchRows: typeof soda = soda) {
  const since = new Date(Date.now() - days * 86400_000).toISOString().slice(0, 10);
  const wa = (await fetchRows("data.wa.gov", "m8qx-ubtq", `licenseeffectivedate >= '${since}' AND statuscode = 'A'`, "licenseeffectivedate DESC")).map(waLead).filter(Boolean) as Lead[];
  const ct = (await fetchRows("data.ct.gov", "n7gp-d28j", `date_registration >= '${since}' AND status = 'Active'`, "date_registration DESC")).map(ctLead).filter(Boolean) as Lead[];
  let added = 0;
  for (const l of [...wa, ...ct]) {
    const r = await pool.query(`INSERT INTO rp_leads(source, source_id, list, business_name, owner_name, first_name, phone, email, address, city, state, zip, kind, formed_on)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT (source, source_id) DO NOTHING`,
      [l.source, l.source_id, l.list, l.business_name, l.owner_name, l.first_name, l.phone, l.email, l.address, l.city, l.state, l.zip, l.kind, l.formed_on]);
    added += r.rowCount ?? 0;
  }
  return { wa: wa.length, ct: ct.length, added };
}

/** Call list: phone leads not yet closed out by a call. Final outcomes leave the list; a future call-back hides the row until then.
 * Numbers on the suppression list never show. */
export async function callList(pool: pg.Pool, limit = 100) {
  return (await pool.query(`SELECT l.*, lc.outcome AS last_outcome, lc.created_at AS last_call_at, lc.note AS last_note, lc.callback_at
    FROM rp_leads l LEFT JOIN LATERAL (SELECT * FROM rp_calls c WHERE c.lead_id = l.id ORDER BY c.id DESC LIMIT 1) lc ON true
    WHERE l.list = 'call' AND coalesce(lc.outcome, '') NOT IN ('not_interested','interested')
      AND NOT coalesce(lc.outcome = 'call_back' AND lc.callback_at > now(), false)
      AND NOT EXISTS (SELECT 1 FROM suppressions s WHERE s.address = '+1' || l.phone)
    ORDER BY (lc.outcome = 'call_back') DESC NULLS LAST, (lc.outcome IS NULL) DESC, l.formed_on DESC NULLS LAST, l.id DESC LIMIT $1`, [limit]).catch(() => ({ rows: [] }))).rows;
}

export async function leadCounts(pool: pg.Pool): Promise<Record<string, { n: number; week: number }>> {
  return (await pool.query(`SELECT list, count(*)::int n, count(*) FILTER (WHERE created_at > now() - interval '7 days')::int week FROM rp_leads GROUP BY list`).catch(() => ({ rows: [] }))).rows
    .reduce((a: Record<string, { n: number; week: number }>, r: any) => ({ ...a, [r.list]: { n: r.n, week: r.week } }), {});
}

export async function emailList(pool: pg.Pool, limit = 100) {
  return (await pool.query(`SELECT * FROM rp_leads WHERE list = 'email' ORDER BY formed_on DESC NULLS LAST, id DESC LIMIT $1`, [limit]).catch(() => ({ rows: [] }))).rows;
}
