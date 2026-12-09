import type pg from "pg";
import { activeNiche } from "../niches/registry.js";
import { cleanUrl, normalizeDomain, searchPlaces } from "./places.js";

/**
 * New-license feeds (owner 2026-12-09): newly licensed roofers, state by state, like Washington L&I.
 * Each feed returns recently licensed roofing businesses; we then find their Google listing and add them
 * as normal prospects (same audit, email and 2+ findings rules). Florida DBPR publishes a full licensee CSV.
 */
export interface NewLicensee { state: string; license: string; name: string; dba: string | null; city: string; issued: string }

const FL_URL = "https://www2.myfloridalicense.com/sto/file_download/extracts//CONSTRUCTIONLICENSE_1.csv";

/** Parse one CSV line (quoted fields). Pure, tested. */
export function csvLine(line: string): string[] {
  const out: string[] = []; let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === ",") { out.push(cur); cur = ""; } else cur += ch;
  }
  out.push(cur); return out;
}

/** Florida row -> new roofing licensee, or null. Roofing = class CCC/RC or "ROOF" in the business name; active only. Pure, tested. */
export function floridaRow(r: string[], since: Date): NewLicensee | null {
  if (r.length < 21 || r[14] !== "A") return null;
  const roof = r[1] === "CCC" || r[1] === "RC" || /ROOF/i.test(r[3] ?? "");
  if (!roof) return null;
  const m = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(r[15] ?? ""); if (!m) return null;
  const issued = new Date(`${m[3]}-${m[1]}-${m[2]}T00:00:00Z`);
  if (issued < since) return null;
  return { state: "FL", license: r[20] || `${r[1]}${r[12]}`, name: r[2] ?? "", dba: r[3] || null, city: r[8] ?? "", issued: issued.toISOString().slice(0, 10) };
}

export async function floridaNewRoofers(days = 60): Promise<NewLicensee[]> {
  const res = await fetch(FL_URL); if (!res.ok) throw new Error(`FL DBPR ${res.status}`);
  const since = new Date(Date.now() - days * 86400_000), out: NewLicensee[] = [];
  for (const line of (await res.text()).split(/\r?\n/)) { const x = line ? floridaRow(csvLine(line), since) : null; if (x) out.push(x); }
  return out;
}

/** Find each new licensee on Google and add them as prospects (deduped by place). Skips anyone already seen. */
export async function importNewLicensees(pool: pg.Pool, list: NewLicensee[], max = 150) {
  const niche = await activeNiche(pool); if (!niche) throw new Error("no active niche");
  const res = { candidates: list.length, looked: 0, inserted: 0, noListing: 0, duplicate: 0 };
  for (const l of list) {
    if (res.looked >= max) break;
    const key = `${l.state}:${l.license}`;
    if ((await pool.query(`SELECT 1 FROM events WHERE track = 'license_feed' AND detail->>'key' = $1`, [key])).rowCount) continue;
    res.looked++;
    const who = l.dba || l.name.split(",").reverse().join(" ").trim();
    const hits = await searchPlaces(`${who} roofing ${l.city}, ${l.state}`, 1).catch(() => []);
    const words = who.toLowerCase().replace(/\b(llc|inc|corp|co|company|roofing|roof)\b|[^a-z ]/g, " ").split(/\s+/).filter((w) => w.length > 2);
    const p = hits.find((h) => words.length && words.some((w) => h.name.toLowerCase().includes(w)));
    await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('system','license_feed','license_feed','feed',$1)`, [{ key, found: !!p, issued: l.issued }]);
    if (!p) { res.noListing++; continue; }
    const site = p.website ? cleanUrl(p.website) : null;
    const r = await pool.query(
      `INSERT INTO prospects(niche_version_id, business_name, website_url, normalized_domain, place_id, phone, address, service_area, outreach_template, google_rating, google_review_count)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING RETURNING id`,
      [niche.id, p.name, site, normalizeDomain(site), p.id, p.phone, p.address, `${l.city}, ${l.state}`, site ? "website_audit" : "no_website", p.rating, p.reviews]);
    if (r.rowCount) {
      res.inserted++;
      await pool.query(`INSERT INTO events(subject_type, subject_id, track, to_state, actor, detail) VALUES ('prospect',$1,'prospect_state','discovered','license_feed',$2)`,
        [String(r.rows[0].id), { place_id: p.id, license: key, issued: l.issued, new_license: true }]);
    } else res.duplicate++;
  }
  return res;
}

/** Washington L&I (data.wa.gov): roofing-specialty licenses that took effect recently. */
export async function washingtonNewRoofers(days = 60): Promise<NewLicensee[]> {
  const since = new Date(Date.now() - days * 86400_000).toISOString().slice(0, 10);
  const where = `licenseeffectivedate > '${since}' AND (upper(specialtycode1desc) like '%ROOF%' OR upper(specialtycode2desc) like '%ROOF%') AND statuscode = 'A'`;
  const r = await fetch(`https://data.wa.gov/resource/m8qx-ubtq.json?$limit=500&$where=${encodeURIComponent(where)}`);
  if (!r.ok) throw new Error(`data.wa.gov ${r.status}`);
  return ((await r.json()) as any[]).map((x) => ({ state: "WA", license: String(x.contractorlicensenumber), name: String(x.businessname ?? ""), dba: null,
    city: String(x.city ?? ""), issued: String(x.licenseeffectivedate ?? "").slice(0, 10) }));
}
