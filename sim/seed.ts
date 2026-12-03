/**
 * Simulation test stand: fills a SEPARATE database (name must contain "roofline_sim") with synthetic data at goal scale.
 * Everything is fake (example.com addresses, 555 numbers, "Sim ..." names, test Stripe ids) and never leaves this database.
 *   SIM_DATABASE_URL=postgres://roofline:roofline@localhost:5432/roofline_sim npx tsx sim/seed.ts [scale]
 * scale 1 = about month 18 of the plan: 600k businesses found, 500k emailed, 1,000 customers.
 */
import pg from "pg";
import { migrate } from "../src/migrate.js";
import { roofing } from "../src/niches/roofing.js";
import { publishNicheVersion } from "../src/niches/registry.js";

export const SIM_URL = process.env.SIM_DATABASE_URL ?? "postgres://roofline:roofline@localhost:5432/roofline_sim";

export async function simPool() {
  if (!/roofline_sim/.test(SIM_URL)) throw new Error("refusing: simulation only runs on a database named roofline_sim");
  return new pg.Pool({ connectionString: SIM_URL });
}

export async function seed(scale = 1) {
  const pool = await simPool();
  await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await migrate(pool);
  const nv = await publishNicheVersion(pool, roofing as any);
  const N = Math.round(600_000 * scale), E = Math.round(500_000 * scale), C = Math.round(1_000 * scale);
  const t0 = Date.now();
  const q = async (label: string, sql: string, args: any[] = []) => { const t = Date.now(); await pool.query(sql, args); console.log(`  ${label} ${((Date.now() - t) / 1000).toFixed(1)}s`); };

  await q("prospects", `INSERT INTO prospects(niche_version_id, business_name, website_url, normalized_domain, place_id, phone, address, contact_first_name, contact_email, contact_verified,
      prospect_state, website_state, outreach_template, google_rating, google_review_count, fit_score, unsub_token, created_at)
    SELECT $1, 'Sim Roofing ' || g, CASE WHEN g % 5 = 0 THEN NULL ELSE 'https://sim' || g || '.example.com' END, CASE WHEN g % 5 = 0 THEN NULL ELSE 'sim' || g || '.example.com' END,
      'sim_place_' || g, '+1555' || lpad((g % 10000000)::text, 7, '0'), g || ' Sim St, Spokane, WA', 'Sam', 'owner' || g || '@example.com', g <= $3 OR g % 4 = 0,
      CASE WHEN g <= $3 * 0.02 THEN 'interested' WHEN g <= $3 THEN 'contacted' WHEN g % 3 = 0 THEN 'qualified' ELSE 'discovered' END,
      CASE WHEN g <= $3 * 0.03 THEN 'approved' ELSE 'none' END, CASE WHEN g % 5 = 0 THEN 'no_website' ELSE 'website_audit' END,
      3.5 + (g % 15) / 10.0, g % 120, 40 + g % 60, 'simunsub' || g, now() - ((g % 540) || ' days')::interval
    FROM generate_series(1, $2) g`, [nv, N, E]);

  await q("emails sent", `INSERT INTO messages(prospect_id, channel, direction, idempotency_key, status, body, meta, created_at)
    SELECT g, 'email', 'outbound', 'initial_email:' || g, 'sent', 'sim', '{}'::jsonb, now() - ((g % 500) || ' days')::interval FROM generate_series(1, $1) g`, [E]);
  await q("replies", `INSERT INTO messages(prospect_id, channel, direction, idempotency_key, status, body, meta, created_at)
    SELECT g * 50, 'email', 'inbound', 'email_in:sim' || g, 'received', 'Sim reply ' || g || ': how much is it?', '{}', now() - ((g % 500) || ' days')::interval FROM generate_series(1, $1 / 50) g`, [E]);

  await q("audit events", `INSERT INTO events(subject_type, subject_id, track, actor, detail, created_at)
    SELECT 'prospect', g::text, 'audit', 'auditor', jsonb_build_object('version', 16, 'ok', true, 'findings', '["no_https","slow_mobile"]'::jsonb), now() - ((g % 540) || ' days')::interval FROM generate_series(1, $1) g`, [N]);
  await q("send events", `INSERT INTO events(subject_type, subject_id, track, actor, detail, created_at)
    SELECT 'prospect', ((g - 1) % $1 + 1)::text, 'instantly', 'instantly', '{"type":"email_sent"}'::jsonb, now() - ((g % 500) || ' days')::interval FROM generate_series(1, $1 * 3) g`, [E]);
  await q("views/checkouts/decisions", `INSERT INTO events(subject_type, subject_id, track, actor, detail, created_at)
    SELECT 'prospect', (g * 25)::text, t, 'visitor', '{}'::jsonb, now() - ((g % 500) || ' days')::interval
    FROM generate_series(1, $1 / 25) g, unnest(ARRAY['optin_view','preview_view','reply_decision']) t
    UNION ALL SELECT 'prospect', (g * 100)::text, 'checkout_started', 'visitor', '{}'::jsonb, now() - ((g % 500) || ' days')::interval FROM generate_series(1, $1 / 100) g`, [E]);
  await q("email search/verify events", `INSERT INTO events(subject_type, subject_id, track, actor, detail, created_at)
    SELECT 'prospect', g::text, t, 'research', '{}'::jsonb, now() - ((g % 540) || ' days')::interval FROM generate_series(1, $1) g, unnest(ARRAY['email_search','email_verify']) t`, [N]);
  await q("daily runs", `INSERT INTO events(subject_type, subject_id, track, actor, detail, created_at)
    SELECT 'system', 'daily', 'daily_run', 'daily', '{"budget":{"google":true,"anthropic":true}}'::jsonb, now() - (g || ' days')::interval FROM generate_series(0, 540) g`);

  await q("previews + reviews", `WITH pv AS (INSERT INTO previews(prospect_id, version, content_hash, brief, token, created_at)
      SELECT g, 1, md5(g::text), jsonb_build_object('businessName', 'Sim Roofing ' || g, 'services', '["Roof repair","Roof replacement"]'::jsonb, 'serviceArea', '["Spokane"]'::jsonb), 'simtok' || g, now() - ((g % 500) || ' days')::interval
      FROM generate_series(1, ($1 * 0.03)::int) g RETURNING id)
    INSERT INTO reviews(preview_id, verdict, checks, reviewer) SELECT id, 'approved', '{}', 'sim' FROM pv`, [E]);

  await q("customers + subscriptions", `WITH c AS (INSERT INTO customers(prospect_id, stripe_customer_id, email, livemode, created_at, referral_code)
      SELECT g * 400, 'cus_sim' || g, 'owner' || (g * 400) || '@example.com', true, now() - ((g % 480) || ' days')::interval, 'SIM' || g FROM generate_series(1, $1) g RETURNING id, created_at)
    INSERT INTO subscriptions(customer_id, stripe_subscription_id, service, status, livemode, current_period_end)
    SELECT id, 'sub_sim' || id, 'website', CASE WHEN id % 20 = 0 THEN 'canceled' WHEN id % 50 = 1 THEN 'past_due' ELSE 'active' END, true, now() + interval '20 days' FROM c
    UNION ALL SELECT id, 'sub_simsms' || id, 'sms', 'active', true, now() + interval '20 days' FROM c WHERE id % 5 = 0`, [C]);
  await pool.query(`UPDATE prospects SET prospect_state = 'purchased', website_state = 'approved' WHERE id IN (SELECT prospect_id FROM customers)`);
  await pool.query(`INSERT INTO previews(prospect_id, version, content_hash, brief, token) SELECT prospect_id, 1, md5(prospect_id::text), '{"businessName":"Sim","services":["Roof repair"],"serviceArea":["Spokane"]}', 'simcust' || prospect_id FROM customers ON CONFLICT DO NOTHING`);

  await q("site stats (1 yr)", `INSERT INTO site_stats(prospect_id, day, visits, calls)
    SELECT c.prospect_id, current_date - d, (c.id + d) % 40, (c.id + d) % 4 FROM customers c, generate_series(0, 364) d`);
  await q("leads", `INSERT INTO leads(prospect_id, customer_id, service, name, phone, consent_text, source, created_at)
    SELECT c.prospect_id, c.id, 'Roof repair', 'Sim Homeowner', '+15550000000', 'sim', 'form', now() - (d || ' days')::interval FROM customers c, generate_series(1, 20) d`);
  await q("change requests", `INSERT INTO change_requests(customer_id, body, status, created_at)
    SELECT c.id, 'Sim: change my headline', 'done', now() - (d * 9 || ' days')::interval FROM customers c, generate_series(1, 10) d`);
  await q("cost ledger", `INSERT INTO cost_ledger(vendor, cents, what, created_at)
    SELECT (ARRAY['anthropic','google','twilio'])[1 + g % 3], 1 + g % 30, 'sim', now() - ((g % 540) || ' days')::interval FROM generate_series(1, $1 / 2) g`, [N]);
  await q("exceptions", `INSERT INTO exceptions(subject_type, subject_id, reason, created_at)
    SELECT 'prospect', g::text, 'site unreachable: sim', now() - ((g % 540) || ' days')::interval FROM generate_series(1, $1 / 12) g`, [N]);
  await q("analyze", `ANALYZE`);
  const size = (await pool.query(`SELECT pg_size_pretty(pg_database_size(current_database())) s`)).rows[0].s;
  console.log(`seeded scale ${scale} in ${((Date.now() - t0) / 1000).toFixed(0)}s · database ${size}`);
  await pool.end();
}

if (process.argv[1]?.endsWith("seed.ts")) await seed(Number(process.argv[2] ?? 1));
