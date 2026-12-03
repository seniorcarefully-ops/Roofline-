/**
 * Load test on the simulation database: times the pages and daily-job queries at goal scale.
 * Network is blocked (fetch throws) so nothing can reach a real service. Run after sim/seed.ts.
 *   npx tsx sim/load.ts
 */
import { simPool } from "./seed.js";

globalThis.fetch = (async () => { throw new Error("network blocked in simulation"); }) as any;
delete process.env.OWNER_EMAIL; delete process.env.RESEND_API_KEY; delete process.env.STRIPE_SECRET_KEY;

const pool = await simPool();
const results: { name: string; ms: number; ok: boolean; note?: string }[] = [];
async function time(name: string, fn: () => Promise<unknown>) {
  const t = performance.now();
  try { await fn(); results.push({ name, ms: performance.now() - t, ok: true }); }
  catch (e) { results.push({ name, ms: performance.now() - t, ok: false, note: String(e instanceof Error ? e.message : e).slice(0, 120) }); }
}

const cust = Number((await pool.query(`SELECT id FROM customers ORDER BY id DESC LIMIT 1`)).rows[0].id);
const owner = await import("../src/server/owner.js");
const P = await import("../src/owner/pipeline.js");
const CP = await import("../src/owner/checkpoints.js");
const A = await import("../src/owner/alerts.js");

await time("owner page (/owner)", () => owner.ownerPage(pool, "https://sim.example.com", null));
await time("business overview", () => owner.businessOverview(pool));
await time("pipeline by trade", () => P.pipeline(pool));
await time("warm call list", () => P.warmList(pool));
await time("call list", () => P.callList(pool, null, 50));
await time("emailed this month", () => P.emailedThisMonth(pool));
await time("launch checkpoints", async () => { const f = await CP.funnel(pool); CP.evaluate(f.f, f.days); });
await time("hot-lead check (every 15 min)", () => A.checkHotLeads(pool));
await time("daily summary", () => A.dailySummary(pool));
await time("customer dashboard", async () => (await import("../src/server/dashboard.js")).dashboardPage(pool, cust, "https://sim.example.com"));
await time("retention stats", async () => (await import("../src/billing/retention.js")).retentionStats(pool));
await time("budgets check", async () => (await import("../src/costs/meter.js")).checkBudgets(pool));
await time("daily: pick sites to audit", () => pool.query(`SELECT id FROM prospects WHERE prospect_state = ANY('{discovered}') AND website_url IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM events e WHERE e.subject_type='prospect' AND e.subject_id = prospects.id::text AND e.track='audit' AND (e.detail->>'version')::int = 16)
  ORDER BY id LIMIT 200`));
await time("daily: pick emails to find", () => pool.query(`SELECT id FROM prospects WHERE contact_email IS NULL AND prospect_state = 'qualified'
  AND NOT EXISTS (SELECT 1 FROM events e WHERE e.subject_type='prospect' AND e.subject_id=prospects.id::text AND e.track='email_search') LIMIT 150`));
await time("daily: no-website builds", () => pool.query(`SELECT id FROM prospects WHERE website_state = 'none' AND contact_verified AND fit_score >= 60
  AND outreach_template = 'no_website' AND prospect_state IN ('discovered','qualified') ORDER BY fit_score DESC LIMIT 40`));
await time("unsubscribe by token", () => pool.query(`SELECT id FROM prospects WHERE unsub_token = 'simunsub424242'`));
await time("find prospect by email (webhook)", () => pool.query(`SELECT * FROM prospects WHERE lower(contact_email) = 'owner424242@example.com' ORDER BY id DESC LIMIT 1`));
await time("preview page lookup", () => pool.query(`SELECT * FROM previews WHERE token = 'simtok4242'`));

console.log("\nLOAD TEST (goal scale)\n");
for (const r of results) console.log(`${r.ok ? (r.ms > 1000 ? "SLOW " : "ok   ") : "FAIL "} ${r.ms.toFixed(0).padStart(7)} ms  ${r.name}${r.note ? `  — ${r.note}` : ""}`);
await pool.end();
