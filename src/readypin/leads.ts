/** Readypin prospect lists from free public new-business data (owner plan 2026-12-14, docs/READYPIN.md):
 *  - Washington L&I new contractor licenses (data.wa.gov m8qx-ubtq): phone, no email -> call list. Cold calls only, never texts (no consent).
 *  - Connecticut Business Registry new registrations (data.ct.gov n7gp-d28j): email, no phone -> email list.
 * Only real fields from the source are stored; anything missing stays null ("unknown"). Nothing here contacts anyone. */
import type pg from "pg";

export type Lead = { source: "wa_lni" | "ct_registry" | "or_ccb" | "nyc_dcwp" | "orlando_btr" | "seattle_bl" | "nola_bl"; source_id: string; list: "call" | "email"; business_name: string; owner_name: string | null; first_name: string | null;
  phone: string | null; email: string | null; address: string | null; city: string | null; state: string; zip: string | null; kind: string | null; formed_on: string | null };

const title = (s: string | null | undefined) => s ? s.toLowerCase().replace(/(^|[\s\-\/(&.])([a-z])/g, (m) => m.toUpperCase()).replace(/\bLlc\b/g, "LLC").replace(/\bInc\b/g, "Inc") : null;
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
  if (WA_SKIP.test(String(r.specialtycode1desc ?? "")) || NOT_A_SERVICE_NAME.test(String(r.businessname))) return null;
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

const phone10 = (x: unknown) => { const d = String(x ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, ""); return d.length === 10 ? d : null; };
/** City license types that are local service businesses (the kind that needs a Google profile to be found). */
export const SERVICE_KIND = /contract|construct|remodel|home improvement|handyman|clean|janitor|maid|landscap|lawn|garden|tree|plumb|electric|hvac|heating|air cond|roof|paint|floor|carpet|tile|concrete|mason|fenc|pest|exterminat|mov(er|ing)|haul|junk|pressure|window|gutter|pool|locksmith|repair|auto|detail|tow|salon|barber|beauty|cosmet|nail|spa\b|massage|esthetic|groom|pet|dog|photograph|tutor|fitness|personal train|yoga|catering|cater|child care|day care|daycare|home care|caregiv|interior|appliance|upholster|tailor|alteration|courier|mobile (wash|detail|mechanic)|hair|braid|loc(s|ticians)?\b|tattoo|lash|brow|wax/i;
const NOT_SERVICE_KIND = /tobacco|liquor|alcohol|electronics|secondhand|pawn|vending|stand|peddl|ticket|sightseeing|pedicab|storage|rental|lessor|lodging|accommodation|short.?term|bed and breakfast|parking|garage|wholesale|manufactur|software|lobby|bingo|amusement|consult|administration|restaurant|coffee|food|bar\b|retail|store|scientific|technical|insurance|financ|real estate|mental health|physician|dentist|artist|on streets|hookah/i;
const okKind = (k: string) => SERVICE_KIND.test(k) && !NOT_SERVICE_KIND.test(k);
const today = () => new Date().toISOString().slice(0, 10);
const mk = (o: Partial<Lead> & Pick<Lead, "source" | "source_id" | "business_name">): Lead | null => (!o.business_name || o.business_name.length < 3 || /^n\/?a$/i.test(o.business_name) || (o.formed_on ?? "") > today()) ? null : ({ list: "call", owner_name: null, first_name: null, phone: null, email: null, address: null, city: null, state: null, zip: null, kind: null, formed_on: null, ...o } as Lead);

/** Oregon Construction Contractors Board. Every licensee is a contractor. */
export function orLead(r: any): Lead | null {
  const phone = phone10(r.phone_number); if (!phone || !r.full_name || NOT_A_SERVICE_NAME.test(r.full_name)) return null;
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(r.orig_regis_date ?? "")); const p = personName(r.rmi_name);
  return mk({ source: "or_ccb", source_id: String(r.license_number), business_name: title(r.full_name)!, owner_name: p.owner, first_name: p.first, phone,
    address: title(r.address), city: title(r.city), state: String(r.state || "OR"), zip: r.zip_code ? String(r.zip_code).slice(0, 5) : null, kind: title(r.endorsement_text), formed_on: m ? `${m[3]}-${m[1]}-${m[2]}` : null });
}
/** NYC Department of Consumer and Worker Protection licenses: home improvement contractors and other service licenses. */
export function nycLead(r: any): Lead | null {
  const phone = phone10(r.contact_phone), kind = String(r.business_category ?? "");
  if (!phone || !r.business_name || r.license_status !== "Active" || !okKind(kind)) return null;
  const name = r.dba_trade_name || r.business_name; if (NOT_A_SERVICE_NAME.test(name)) return null;
  return mk({ source: "nyc_dcwp", source_id: String(r.license_nbr), business_name: title(name)!, phone, address: title([r.address_building, r.address_street_name].filter(Boolean).join(" ").replace(/\s+/g, " ")),
    city: title(r.address_city), state: String(r.address_state || "NY"), zip: r.address_zip ? String(r.address_zip).slice(0, 5) : null, kind: title(kind), formed_on: day(r.license_creation_date) });
}
/** City of Orlando business tax receipts. */
export function orlandoLead(r: any): Lead | null {
  const phone = phone10(r.phone), kind = String(r.license_type ?? "");
  if (!phone || !r.business_name || !okKind(kind) || NOT_A_SERVICE_NAME.test(r.business_name)) return null;
  const p = personName(r.business_owner_name), email = String(r.business_email ?? "").trim().toLowerCase();
  const addr = String(r.business_address ?? "").split(",");
  return mk({ source: "orlando_btr", source_id: String(r.case_number), business_name: title(r.business_name)!, owner_name: p.owner ? title(r.business_owner_name) : null, first_name: p.first, phone,
    email: /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email) ? email : null, address: title(addr[0]), city: "Orlando", state: "FL", kind: title(kind), formed_on: day(r.business_open_date) });
}
/** Seattle business licenses (NAICS-coded). */
export function seattleLead(r: any): Lead | null {
  const phone = phone10(r.business_phone), naics = String(r.naics_code ?? "");
  if (!phone || !SERVICE_NAICS.some((c) => naics.startsWith(c)) || CT_SKIP.some((c) => naics.startsWith(c)) || NOT_SERVICE_KIND.test(String(r.naics_description ?? "")) || naics.startsWith("81293")) return null;
  const name = r.trade_name && r.trade_name.replace(/\s+/g, " ") !== r.business_legal_name ? r.trade_name : r.business_legal_name;
  if (!name || NOT_A_SERVICE_NAME.test(name)) return null;
  const d = /^(\d{4})(\d{2})(\d{2})$/.exec(String(r.license_start_date ?? ""));
  return mk({ source: "seattle_bl", source_id: String(r.city_account_number), business_name: title(String(name).replace(/\s+/g, " "))!, phone, address: title(r.street_address), city: title(r.city), state: String(r.state || "WA"),
    zip: r.zip ? String(r.zip).slice(0, 5) : null, kind: title(r.naics_description), formed_on: d ? `${d[1]}-${d[2]}-${d[3]}` : null });
}
/** New Orleans occupational licenses. */
export function nolaLead(r: any): Lead | null {
  const phone = phone10(r.businessphone), kind = String(r.businesstype ?? "");
  if (!phone || !r.businessname || !okKind(kind) || /special events|vendor/i.test(kind) || NOT_A_SERVICE_NAME.test(r.businessname)) return null;
  const p = personName(r.ownername);
  return mk({ source: "nola_bl", source_id: String(r.businesslicensenumber), business_name: title(r.businessname)!, first_name: p.first, phone, address: title(r.businessaddress), city: "New Orleans", state: "LA",
    zip: r.zip ? String(r.zip).slice(0, 5) : null, kind: title(kind), formed_on: day(r.businessstartdate) });
}
const monthsSince = (since: string) => { const out: string[] = []; const d = new Date(`${since.slice(0, 7)}-01T00:00:00Z`); while (d <= new Date()) { out.push(`${String(d.getUTCMonth() + 1).padStart(2, "0")}/%/${d.getUTCFullYear()}`); d.setUTCMonth(d.getUTCMonth() + 1); } return out; };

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
  const bad = rows.filter((r: any) => NOT_A_SERVICE_NAME.test(r.business_name) || (r.source === "wa_lni" && WA_SKIP.test(r.kind ?? "")) || (r.source === "ct_registry" && ctSkipKinds.test(r.kind ?? ""))).map((r: any) => r.id);
  if (bad.length) await pool.query(`DELETE FROM rp_leads WHERE id = ANY($1::bigint[])`, [bad]);
  return bad.length;
}

export async function importLeads(pool: pg.Pool, days = 30, fetchRows: typeof soda = soda) {
  const since = new Date(Date.now() - days * 86400_000).toISOString().slice(0, 10);
  const wa = (await fetchRows("data.wa.gov", "m8qx-ubtq", `licenseeffectivedate >= '${since}' AND statuscode = 'A'`, "licenseeffectivedate DESC")).map(waLead).filter(Boolean) as Lead[];
  const ct = (await fetchRows("data.ct.gov", "n7gp-d28j", `date_registration >= '${since}' AND status = 'Active'`, "date_registration DESC")).map(ctLead).filter(Boolean) as Lead[];
  const safe = async (f: () => Promise<Lead[]>) => f().catch((e) => { console.error("lead source failed:", e instanceof Error ? e.message : e); return [] as Lead[]; });
  const nycSince = new Date(Date.now() - Math.max(days, 45) * 86400_000).toISOString().slice(0, 10); // NYC publishes about a month late
  const or = await safe(async () => (await fetchRows("data.oregon.gov", "g77e-6bhs", monthsSince(since).map((m) => `orig_regis_date like '${m}'`).join(" OR "), "license_number DESC")).map(orLead).filter((l): l is Lead => !!l && (l.formed_on ?? "") >= since));
  const nyc = await safe(async () => (await fetchRows("data.cityofnewyork.us", "w7w3-xahh", `license_creation_date >= '${nycSince}'`, "license_creation_date DESC")).map(nycLead).filter(Boolean) as Lead[]);
  const orl = await safe(async () => (await fetchRows("data.cityoforlando.net", "7388-4re5", `business_open_date >= '${since}'`, "business_open_date DESC")).map(orlandoLead).filter(Boolean) as Lead[]);
  const sea = await safe(async () => (await fetchRows("data.seattle.gov", "wnbq-64tb", `license_start_date >= '${since.replace(/-/g, "")}'`, "license_start_date DESC")).map(seattleLead).filter(Boolean) as Lead[]);
  const nola = await safe(async () => (await fetchRows("data.nola.gov", "iqay-p646", `businessstartdate >= '${since}'`, "businessstartdate DESC")).map(nolaLead).filter(Boolean) as Lead[]);
  let added = 0;
  for (const l of [...wa, ...ct, ...or, ...nyc, ...orl, ...sea, ...nola]) {
    const r = await pool.query(`INSERT INTO rp_leads(source, source_id, list, business_name, owner_name, first_name, phone, email, address, city, state, zip, kind, formed_on)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT (source, source_id) DO NOTHING`,
      [l.source, l.source_id, l.list, l.business_name, l.owner_name, l.first_name, l.phone, l.email, l.address, l.city, l.state, l.zip, l.kind, l.formed_on]);
    added += r.rowCount ?? 0;
  }
  return { wa: wa.length, ct: ct.length, or: or.length, nyc: nyc.length, orlando: orl.length, seattle: sea.length, nola: nola.length, added };
}

/** Call list: phone leads not yet closed out by a call. Final outcomes leave the list; a future call-back hides the row until then.
 * Numbers on the suppression list never show. */
export async function callList(pool: pg.Pool, limit = 100) {
  return (await pool.query(`SELECT l.*, lc.outcome AS last_outcome, lc.created_at AS last_call_at, lc.note AS last_note, lc.callback_at
    FROM rp_leads l LEFT JOIN LATERAL (SELECT * FROM rp_calls c WHERE c.lead_id = l.id ORDER BY c.id DESC LIMIT 1) lc ON true
    WHERE l.list = 'call' AND l.on_google = false AND coalesce(lc.outcome, '') NOT IN ('not_interested','interested')
      AND NOT coalesce(lc.outcome = 'call_back' AND lc.callback_at > now(), false)
      AND NOT EXISTS (SELECT 1 FROM suppressions s WHERE s.address = '+1' || l.phone)
    ORDER BY (lc.outcome = 'call_back') DESC NULLS LAST, (lc.outcome IS NULL) DESC, l.formed_on DESC NULLS LAST, l.id DESC LIMIT $1`, [limit]).catch(() => ({ rows: [] }))).rows;
}

export async function leadCounts(pool: pg.Pool): Promise<Record<string, { n: number; week: number; google: number; unchecked: number }>> {
  return (await pool.query(`SELECT list, count(*) FILTER (WHERE on_google = false)::int n, count(*) FILTER (WHERE on_google = false AND created_at > now() - interval '7 days')::int week, count(*) FILTER (WHERE on_google)::int google, count(*) FILTER (WHERE on_google IS NULL)::int unchecked FROM rp_leads GROUP BY list`).catch(() => ({ rows: [] }))).rows
    .reduce((a: Record<string, { n: number; week: number }>, r: any) => ({ ...a, [r.list]: { n: r.n, week: r.week, google: r.google, unchecked: r.unchecked } }), {});
}

export async function emailList(pool: pg.Pool, limit = 100) {
  return (await pool.query(`SELECT * FROM rp_leads WHERE list = 'email' AND on_google = false ORDER BY formed_on DESC NULLS LAST, id DESC LIMIT $1`, [limit]).catch(() => ({ rows: [] }))).rows;
}

/** Business-name core for matching: lowercase, no legal suffixes or punctuation, WA license abbreviations expanded. Pure, tested. */
export function nameCore(s: string) {
  const ab: Record<string, string> = { const: "construction", constr: "construction", contrs: "contractors", contr: "contractor", rmdlng: "remodeling", qlty: "quality", srvcs: "services", svcs: "services", svc: "service", crpntry: "carpentry", cstm: "custom", bldr: "builder", bldrs: "builders", dsgn: "design", mech: "mechanical", elec: "electric", co: "" };
  return s.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9 ]/g, " ").split(/\s+/)
    .map((w) => ab[w] ?? w).filter((w) => w && !["llc", "inc", "corp", "corporation", "company", "ltd", "pllc", "pc", "the", "limited", "liability"].includes(w)).join(" ");
}
/** Does a Google suggestion name the same business? Same core name, or one contains the other, or 2+ shared distinctive words. Pure, tested. */
export function sameBusiness(ours: string, google: string) {
  const a = nameCore(ours), b = nameCore(google);
  if (!a || !b) return false;
  const A = a.replace(/ /g, ""), B = b.replace(/ /g, "");
  if (A.length >= 4 && B.length >= 4 && (A.includes(B) || B.includes(A))) return true;
  const generic = new Set(["and", "services", "service", "construction", "contractor", "contractors", "home", "homes", "repair", "cleaning", "landscaping", "painting", "general", "design", "group", "solutions", "improvement", "remodeling", "builders", "builder", "llc", "of"]);
  const wa = new Set(a.split(" ").filter((w) => w.length > 2 && !generic.has(w)));
  return b.split(" ").filter((w) => wa.has(w)).length >= 2;
}

/** Check leads that haven't been checked: one Places Autocomplete call each (~0.3 cents, Readypin allowance). Stops at the allowance. */
export async function checkGoogle(pool: pg.Pool, limit = 200, suggest: (input: string) => Promise<string[]> = autocompleteNames) {
  const rows = (await pool.query(`SELECT id, business_name, city, state FROM rp_leads WHERE google_checked_at IS NULL ORDER BY formed_on DESC NULLS LAST, id DESC LIMIT $1`, [limit])).rows;
  let found = 0, checked = 0;
  for (const r of rows) {
    let names: string[];
    try { names = await suggest(`${r.business_name} ${[r.city, r.state].filter(Boolean).join(" ")}`); } catch (e) { if (/allowance|budget|frozen|spend/i.test(String(e))) break; continue; }
    const hit = names.find((n) => sameBusiness(r.business_name, n)) ?? null;
    await pool.query(`UPDATE rp_leads SET on_google = $2, google_match = $3, google_checked_at = now() WHERE id = $1`, [r.id, !!hit, hit]);
    checked++; if (hit) found++;
  }
  return { checked, found };
}

async function autocompleteNames(input: string): Promise<string[]> {
  const m = await import("../costs/meter.js");
  await m.spendGuard("google");
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (process.env.GOOGLE_PLACES_KEY) headers["X-Goog-Api-Key"] = process.env.GOOGLE_PLACES_KEY;
  m.meter("google", m.RATES.placesAutocomplete, "readypin lead check");
  const res = await fetch("https://places.googleapis.com/v1/places:autocomplete", { method: "POST", headers, body: JSON.stringify({ input: input.slice(0, 140), includedRegionCodes: ["us"] }) });
  const b: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Places ${res.status}`);
  return (b.suggestions ?? []).map((x: any) => x.placePrediction?.structuredFormat?.mainText?.text ?? x.placePrediction?.text?.text).filter(Boolean);
}
