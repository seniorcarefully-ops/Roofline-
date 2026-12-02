import type pg from "pg";

/**
 * Prospect pipeline for the owner, per niche, split by channel:
 *  - email: verified contact email (goes to the cold email sequence)
 *  - call:  phone but no verified email (call list; needs a human caller, see PLAN call desk)
 */
export async function pipeline(pool: pg.Pool) {
  return (await pool.query(`
    WITH p AS (
      SELECT p.*, v.config->>'niche' AS niche,
        (p.contact_verified AND p.contact_email IS NOT NULL) AS has_email,
        (p.phone IS NOT NULL AND NOT (p.contact_verified AND p.contact_email IS NOT NULL)) AS call_only
      FROM prospects p JOIN niche_versions v ON v.id = p.niche_version_id)
    SELECT niche,
      count(*)::int AS found,
      count(*) FILTER (WHERE prospect_state <> 'discovered')::int AS qualified,
      count(*) FILTER (WHERE website_state IN ('approved','ready_to_send','sent'))::int AS site_built,
      count(*) FILTER (WHERE has_email AND prospect_state = 'qualified' AND website_state IN ('approved','ready_to_send'))::int AS email_ready,
      count(*) FILTER (WHERE call_only AND prospect_state = 'qualified' AND website_state IN ('approved','ready_to_send'))::int AS call_ready,
      count(*) FILTER (WHERE has_email AND prospect_state IN ('contacted','interested','purchased'))::int AS emailed,
      count(*) FILTER (WHERE prospect_state IN ('interested','purchased'))::int AS interested,
      count(*) FILTER (WHERE prospect_state = 'purchased')::int AS purchased
    FROM p GROUP BY niche ORDER BY found DESC`)).rows;
}

/** Best call-only prospects with a built site: who to call, what to say, and the site to point them to. */
export async function callList(pool: pg.Pool, niche: string | null, limit = 50) {
  return (await pool.query(`
    SELECT p.id, p.business_name, p.contact_first_name, p.phone, p.address, p.fit_score, p.website_url, v.config->>'niche' AS niche,
      (SELECT pv.token FROM previews pv WHERE pv.prospect_id = p.id ORDER BY pv.version DESC LIMIT 1) AS token,
      (SELECT array_agg(f.detail ORDER BY f.id) FROM (SELECT id, detail FROM audit_findings f WHERE f.prospect_id = p.id AND f.verified AND f.code <> 'slow_mobile' ORDER BY id LIMIT 2) f) AS findings
    FROM prospects p JOIN niche_versions v ON v.id = p.niche_version_id
    WHERE p.phone IS NOT NULL AND NOT (p.contact_verified AND p.contact_email IS NOT NULL)
      AND p.prospect_state = 'qualified' AND p.website_state IN ('approved','ready_to_send')
      AND ($1::text IS NULL OR v.config->>'niche' = $1)
      AND NOT EXISTS (SELECT 1 FROM suppressions s WHERE s.address = '+1' || right(regexp_replace(p.phone, '\\D', '', 'g'), 10))
    ORDER BY p.fit_score DESC NULLS LAST, p.id LIMIT $2`, [niche, limit])).rows;
}
