import type pg from "pg";

/**
 * No-repeat rule (owner 2026-12-08): once a site is purchased, its look (layout, fonts, color) and
 * its stock photos are locked to it, and previews for other roofers within RADIUS_MILES avoid them.
 * Outside the radius they can be reused.
 */
export const RADIUS_MILES = Number(process.env.LOOK_RADIUS_MILES ?? 60);

export interface Look { layout: string; font: string; accent: string; photos: string[] }
export interface LookOpts { locked?: Look; avoid?: { combos: string[]; accents: string[]; photos: string[] } }

export function milesBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = (d: number) => (d * Math.PI) / 180, R = 3958.8;
  const x = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

/** Locked look for a purchased site, else what this prospect's preview must avoid. */
export async function lookFor(pool: pg.Pool, prospectId: number | string): Promise<LookOpts> {
  const own = (await pool.query(`SELECT layout, font, accent, photos FROM site_looks WHERE prospect_id = $1`, [prospectId]).catch(() => ({ rows: [] as any[] }))).rows[0];
  if (own) return { locked: own };
  const me = (await pool.query(`SELECT lat, lng FROM prospects WHERE id = $1`, [prospectId]).catch(() => ({ rows: [] as any[] }))).rows[0];
  // Only real (live-mode) purchases count; Stripe test checkouts never block anyone.
  const all = (await pool.query(`SELECT s.lat, s.lng, s.layout, s.font, s.accent, s.photos FROM site_looks s JOIN customers c ON c.prospect_id = s.prospect_id
    WHERE s.prospect_id <> $1 AND c.livemode`, [prospectId]).catch(() => ({ rows: [] as any[] }))).rows;
  // Unknown location on either side: avoid it anyway (safer to differ than to repeat).
  const near = all.filter((s: any) => me?.lat == null || s.lat == null || milesBetween(me, s) <= RADIUS_MILES);
  if (!near.length) return {};
  return { avoid: { combos: near.map((s: any) => `${s.layout}|${s.font}`), accents: near.map((s: any) => s.accent), photos: near.flatMap((s: any) => s.photos) } };
}

/** Called at purchase: freeze exactly what the buyer saw so it never changes and nobody nearby gets it. */
export async function lockLook(pool: pg.Pool, prospectId: number | string): Promise<Look | null> {
  if ((await pool.query(`SELECT 1 FROM site_looks WHERE prospect_id = $1`, [prospectId])).rowCount) return null;
  const pv = (await pool.query(`SELECT pv.brief, nv.config FROM previews pv JOIN prospects p ON p.id = pv.prospect_id JOIN niche_versions nv ON nv.id = p.niche_version_id
    WHERE pv.prospect_id = $1 AND (SELECT verdict FROM reviews WHERE preview_id = pv.id ORDER BY id DESC LIMIT 1) = 'approved' ORDER BY pv.version DESC LIMIT 1`, [prospectId])).rows[0];
  if (!pv) return null;
  const { renderRidge } = await import("./render.js");
  const { NicheConfig } = await import("../niches/schema.js");
  const cfg = NicheConfig.parse(pv.config);
  const st = (await pool.query(`SELECT (site_overrides->>'style')::int AS s, lat, lng FROM prospects WHERE id = $1`, [prospectId])).rows[0];
  let look: Look | null = null;
  renderRidge(pv.brief, cfg.brand, { purchaseUrl: "#", niche: cfg.niche, style: Number.isInteger(st?.s) ? st.s : 0, look: await lookFor(pool, prospectId), collectLook: (l) => { look = l; } });
  if (!look) return null;
  const l = look as Look;
  await pool.query(`INSERT INTO site_looks(prospect_id, lat, lng, layout, font, accent, photos) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
    [prospectId, st?.lat ?? null, st?.lng ?? null, l.layout, l.font, l.accent, l.photos]);
  return l;
}
