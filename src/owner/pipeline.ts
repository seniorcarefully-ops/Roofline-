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
      FROM prospects p JOIN niche_versions v ON v.id = p.niche_version_id
      WHERE p.id::text NOT IN (SELECT t.subject_id FROM events t WHERE t.track = 'e2e_test' AND t.subject_type = 'prospect'))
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
    SELECT p.id, p.business_name, p.contact_first_name, p.phone, p.address, p.fit_score, p.website_url, p.website_state, v.config->>'niche' AS niche,
      (SELECT pv.token FROM previews pv WHERE pv.prospect_id = p.id ORDER BY pv.version DESC LIMIT 1) AS token,
      lc.detail->>'outcome' AS last_outcome, lc.detail->>'callbackAt' AS callback_at, lc.created_at AS last_call_at, lc.detail->>'note' AS last_note,
      (SELECT array_agg(f.detail ORDER BY f.id) FROM (SELECT id, detail FROM audit_findings f WHERE f.prospect_id = p.id AND f.verified AND f.code <> 'slow_mobile' ORDER BY id LIMIT 2) f) AS findings
    FROM prospects p JOIN niche_versions v ON v.id = p.niche_version_id
    LEFT JOIN LATERAL (SELECT detail, created_at FROM events e WHERE e.subject_type = 'prospect' AND e.subject_id = p.id::text AND e.track = 'call'
      ORDER BY e.id DESC LIMIT 1) lc ON true
    WHERE p.phone IS NOT NULL AND NOT (p.contact_verified AND p.contact_email IS NOT NULL)
      -- Owner call outcomes: final ones leave the list; a call-back hides the row until its time.
      AND COALESCE(lc.detail->>'outcome', '') NOT IN ('not_interested','wrong_number','do_not_call','texted','emailed')
      AND NOT COALESCE(lc.detail->>'outcome' = 'call_back' AND (lc.detail->>'callbackAt')::timestamptz > now(), false)
      AND ((p.prospect_state = 'qualified' AND p.website_state IN ('approved','ready_to_send','build_queued','building','reviewing','changes_requested'))
        -- Owner 2026-12-09: no-website roofers have no findable email (0 of 435 verified), so they go to the call list.
        OR (p.outreach_template = 'no_website' AND p.website_url IS NULL AND p.prospect_state IN ('discovered','qualified')
            AND (p.license_status IS NULL OR p.license_status = 'ACTIVE')))
      AND ($1::text IS NULL OR v.config->>'niche' = $1)
      AND NOT EXISTS (SELECT 1 FROM suppressions s WHERE s.address = '+1' || right(regexp_replace(p.phone, '\\D', '', 'g'), 10))
    ORDER BY COALESCE(lc.detail->>'outcome' IN ('call_back','wants_site'), false) DESC, (p.website_state IN ('approved','ready_to_send')) DESC, p.fit_score DESC NULLS LAST, p.id LIMIT $2`, [niche, limit])).rows;
}

/** Email-first plan (owner decision 2026-12-03): businesses newly emailed per month. Worst case 0.2% close -> ~1,000 by May 2028. */
export const EMAIL_TARGETS: [string, number][] = [["2026-12", 1200], ["2027-01", 2500], ["2027-02", 6000], ["2027-03", 12000], ["2027-04", 20000], ["2027-05", 30000]];
export const emailTargetFor = (month: string) => EMAIL_TARGETS.find(([m]) => m === month)?.[1] ?? (month > "2027-05" ? 45000 : 0);
/** Mailboxes needed for a monthly target: 3 emails per business, ~30 sends/mailbox/day. Pure, tested. */
export const mailboxesFor = (perMonth: number) => Math.ceil(perMonth * 3 / (30 * 30));

export async function emailedThisMonth(pool: pg.Pool) {
  return Number((await pool.query(`SELECT count(DISTINCT prospect_id)::int n FROM messages
    WHERE channel = 'email' AND direction = 'outbound' AND created_at >= date_trunc('month', now()) AND COALESCE(meta->>'test','false') <> 'true'`).catch(() => ({ rows: [{ n: 0 }] }))).rows[0].n);
}

/** Warm calls: prospects who looked at their audit or site in the last 7 days and haven't bought. Most engaged first. */
export async function warmList(pool: pg.Pool, limit = 30) {
  return (await pool.query(`
    SELECT p.id, p.business_name, p.contact_first_name, p.phone, p.contact_email,
      (SELECT token FROM previews WHERE prospect_id = p.id ORDER BY version DESC LIMIT 1) AS token,
      max(e.created_at) AS last_seen,
      count(*) FILTER (WHERE e.track = 'checkout_started')::int AS clicked_buy,
      count(*) FILTER (WHERE e.track = 'preview_view')::int AS site_views,
      count(*) FILTER (WHERE e.track = 'optin_view')::int AS audit_views
    FROM events e JOIN prospects p ON p.id = e.subject_id::bigint
    WHERE e.subject_type = 'prospect' AND e.track IN ('optin_view','preview_view','checkout_started') AND e.created_at > now() - interval '7 days'
      AND p.phone IS NOT NULL AND p.prospect_state NOT IN ('purchased','closed')
      AND NOT EXISTS (SELECT 1 FROM customers c WHERE c.prospect_id = p.id)
      AND NOT EXISTS (SELECT 1 FROM suppressions s WHERE s.address = '+1' || right(regexp_replace(p.phone, '\\D', '', 'g'), 10))
    GROUP BY p.id ORDER BY clicked_buy DESC, site_views DESC, max(e.created_at) DESC LIMIT $1`, [limit])).rows;
}
