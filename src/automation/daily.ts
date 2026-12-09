import type pg from "pg";
import { discover } from "../research/discover.js";
import { enrichLicenses } from "../research/enrich.js";
import { auditProspects } from "../research/audit.js";
import { findEmails, guessEmails } from "../research/emails.js";
import { scoreAll } from "../research/score.js";
import { buildAndReview } from "../build/pipeline.js";
import { queueLeads } from "../outreach/instantly.js";
import { activeNiche } from "../niches/registry.js";

/** Washington areas first, then national metros; worked through a few per day per niche. */
export const AREAS = [
  "Spokane, WA", "Spokane Valley, WA", "Liberty Lake, WA", "Cheney, WA", "Deer Park, WA", "Airway Heights, WA",
  "Seattle, WA", "Bellevue, WA", "Redmond, WA", "Kirkland, WA", "Bothell, WA", "Woodinville, WA", "Everett, WA",
  "Lynnwood, WA", "Marysville, WA", "Monroe, WA", "Snohomish, WA", "Renton, WA", "Kent, WA", "Auburn, WA",
  "Federal Way, WA", "Tacoma, WA", "Puyallup, WA", "Lakewood, WA", "Gig Harbor, WA", "Olympia, WA", "Lacey, WA",
  "Bremerton, WA", "Port Orchard, WA", "Silverdale, WA", "Mount Vernon, WA", "Burlington, WA", "Bellingham, WA",
  "Ferndale, WA", "Wenatchee, WA", "Ellensburg, WA", "Yakima, WA", "Kennewick, WA", "Pasco, WA", "Richland, WA",
  "Walla Walla, WA", "Moses Lake, WA", "Vancouver, WA", "Camas, WA", "Battle Ground, WA", "Longview, WA",
  "Centralia, WA", "Aberdeen, WA", "Port Angeles, WA", "Sequim, WA", "Pullman, WA", "Oak Harbor, WA",
  // National, after Washington.
  "Boise, ID", "Meridian, ID", "Nampa, ID", "Coeur d'Alene, ID", "Post Falls, ID", "Idaho Falls, ID", "Portland, OR", "Beaverton, OR", "Hillsboro, OR", "Gresham, OR", "Salem, OR", "Eugene, OR", "Bend, OR", "Medford, OR", "Sacramento, CA", "Fresno, CA", "Bakersfield, CA", "San Diego, CA", "Riverside, CA", "San Bernardino, CA", "Los Angeles, CA", "Long Beach, CA", "Anaheim, CA", "San Jose, CA", "Oakland, CA", "Stockton, CA", "Modesto, CA", "Santa Rosa, CA", "Reno, NV", "Las Vegas, NV", "Henderson, NV", "Phoenix, AZ", "Mesa, AZ", "Scottsdale, AZ", "Chandler, AZ", "Gilbert, AZ", "Tucson, AZ", "Salt Lake City, UT", "Provo, UT", "Ogden, UT", "St. George, UT", "Denver, CO", "Aurora, CO", "Colorado Springs, CO", "Fort Collins, CO", "Pueblo, CO", "Albuquerque, NM", "Las Cruces, NM", "Billings, MT", "Missoula, MT", "Bozeman, MT", "Cheyenne, WY", "Dallas, TX", "Fort Worth, TX", "Arlington, TX", "Plano, TX", "Frisco, TX", "McKinney, TX", "Denton, TX", "Houston, TX", "Katy, TX", "Sugar Land, TX", "The Woodlands, TX", "Austin, TX", "Round Rock, TX", "San Antonio, TX", "New Braunfels, TX", "Waco, TX", "Lubbock, TX", "Amarillo, TX", "Midland, TX", "El Paso, TX", "Corpus Christi, TX", "Tyler, TX", "Oklahoma City, OK", "Tulsa, OK", "Norman, OK", "Wichita, KS", "Overland Park, KS", "Kansas City, MO", "St. Louis, MO", "Springfield, MO", "Omaha, NE", "Lincoln, NE", "Des Moines, IA", "Cedar Rapids, IA", "Minneapolis, MN", "St. Paul, MN", "Rochester, MN", "Milwaukee, WI", "Madison, WI", "Green Bay, WI", "Chicago, IL", "Naperville, IL", "Joliet, IL", "Rockford, IL", "Peoria, IL", "Indianapolis, IN", "Fort Wayne, IN", "Evansville, IN", "Columbus, OH", "Cleveland, OH", "Cincinnati, OH", "Dayton, OH", "Toledo, OH", "Akron, OH", "Detroit, MI", "Grand Rapids, MI", "Lansing, MI", "Ann Arbor, MI", "Louisville, KY", "Lexington, KY", "Nashville, TN", "Memphis, TN", "Knoxville, TN", "Chattanooga, TN", "Murfreesboro, TN", "Birmingham, AL", "Huntsville, AL", "Mobile, AL", "Montgomery, AL", "Jackson, MS", "New Orleans, LA", "Baton Rouge, LA", "Shreveport, LA", "Lafayette, LA", "Little Rock, AR", "Fayetteville, AR", "Atlanta, GA", "Marietta, GA", "Savannah, GA", "Augusta, GA", "Macon, GA", "Jacksonville, FL", "Orlando, FL", "Tampa, FL", "St. Petersburg, FL", "Miami, FL", "Fort Lauderdale, FL", "West Palm Beach, FL", "Fort Myers, FL", "Sarasota, FL", "Tallahassee, FL", "Pensacola, FL", "Ocala, FL", "Lakeland, FL", "Charlotte, NC", "Raleigh, NC", "Durham, NC", "Greensboro, NC", "Winston-Salem, NC", "Wilmington, NC", "Asheville, NC", "Columbia, SC", "Charleston, SC", "Greenville, SC", "Myrtle Beach, SC", "Richmond, VA", "Virginia Beach, VA", "Norfolk, VA", "Roanoke, VA", "Baltimore, MD", "Frederick, MD", "Washington, DC", "Philadelphia, PA", "Pittsburgh, PA", "Allentown, PA", "Harrisburg, PA", "Lancaster, PA", "Newark, NJ", "Toms River, NJ", "Trenton, NJ", "Buffalo, NY", "Rochester, NY", "Syracuse, NY", "Albany, NY", "Long Island, NY", "Hartford, CT", "New Haven, CT", "Providence, RI", "Boston, MA", "Worcester, MA", "Springfield, MA", "Manchester, NH", "Portland, ME", "Burlington, VT", "Anchorage, AK", "Honolulu, HI",
];

export interface DailyLimits { areas: number; audits: number; emailSearches: number; guesses: number; builds: number; queue: number; minScore: number }
const envN = (k: string, d: number) => { const n = Number(process.env[k]); return Number.isFinite(n) && n > 0 ? n : d; };
/** Daily volume. Raise with env (DAILY_AREAS, DAILY_AUDITS, DAILY_BUILDS, DAILY_QUEUE...) as budgets allow; the cost budgets still pause spend when over. */
export const DEFAULT_LIMITS: DailyLimits = { areas: envN("DAILY_AREAS", 6), audits: envN("DAILY_AUDITS", 250), emailSearches: envN("DAILY_EMAIL_SEARCHES", 200),
  guesses: envN("DAILY_GUESSES", 100), builds: envN("DAILY_BUILDS", 40), queue: envN("DAILY_QUEUE", 40), minScore: envN("DAILY_MIN_SCORE", 60) };

/** One daily run for the live niche. Each step is isolated so one failure doesn't stop the rest. */
export async function runDaily(pool: pg.Pool, limits: DailyLimits = DEFAULT_LIMITS) {
  const niche = await activeNiche(pool);
  if (!niche) throw new Error("no active niche");
  const report: Record<string, unknown> = { niche: niche.config.niche, startedAt: new Date().toISOString() };
  const step = async (name: string, fn: () => Promise<unknown>) => {
    const t = Date.now();
    try { report[name] = await fn(); }
    catch (e) {
      report[name] = { error: e instanceof Error ? e.message : String(e) };
      await pool.query(`INSERT INTO exceptions(subject_type, subject_id, reason) VALUES ('daily_run',$1,$2)`, [name, String((report[name] as any).error)]);
    }
    (report as any)[`${name}_ms`] = Date.now() - t;
  };

  // Next areas not yet searched for this niche.
  const done = new Set((await pool.query(`SELECT detail->>'area' AS a FROM events WHERE track='area_done' AND detail->>'niche' = $1`, [niche.config.niche])).rows.map((r) => r.a));
  const areas = AREAS.filter((a) => !done.has(a)).slice(0, limits.areas);
  // Growth-scaled budgets: prospecting (discretionary spend) pauses when a vendor is over this month's allowance.
  const M = await import("../costs/meter.js");
  const okGoogle = await M.withinBudget(pool, "google"), okClaude = await M.withinBudget(pool, "anthropic");
  report.budget = { google: okGoogle, anthropic: okClaude };
  const gated = (ok: boolean, name: string, fn: () => Promise<unknown>) => step(name, ok ? fn : async () => ({ skipped: "over this month's budget" }));
  await gated(okGoogle, "discover", async () => {
    const out: Record<string, unknown> = {};
    for (const a of areas) {
      out[a] = await discover(pool, a);
      await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('system','daily','area_done','daily',$1)`, [{ area: a, niche: niche.config.niche }]);
    }
    return out;
  });
  await step("licenses", () => enrichLicenses(pool, 400));
  // Owner decision 2026-12-04: re-check already-qualified prospects under the current audit version first
  // (pre-v18 audits could carry a false "no estimate button" finding), then audit new ones with what's left.
  await gated(okClaude && okGoogle, "audit", async () => {
    const re = await auditProspects(pool, limits.audits, ["qualified"]);
    const left = limits.audits - re.audited;
    // Owner rule 2026-12-09: always a day ahead. Big audit batches run as parallel Render jobs (one browser each).
    const fresh = left > 150 && process.env.RENDER_API_KEY && process.env.RENDER_SERVICE_ID
      ? await auditInParallel(Math.ceil(left / 150), 150) : left > 0 ? await auditProspects(pool, left) : null;
    return { reaudit: re, fresh };
  });
  await step("findEmails", () => findEmails(pool, limits.emailSearches, { niche: niche.config.niche }));
  await step("score1", () => scoreAll(pool));
  await step("guessEmails", () => guessEmails(pool, limits.guesses, niche.config.niche));
  await step("score2", () => scoreAll(pool));
  await gated(okClaude && okGoogle, "build", async () => {
    // Only build for prospects that could actually be emailed: qualified/no-site, verified, good score.
    const ps = (await pool.query(`SELECT id FROM prospects WHERE (website_state = 'none' OR (website_state IN ('approved','ready_to_send') AND prospect_state = 'qualified'
        AND NOT EXISTS (SELECT 1 FROM previews pv WHERE pv.prospect_id = prospects.id AND pv.created_at >= '2026-12-06T00:00:00Z'))) AND contact_verified AND fit_score >= $1
      AND outreach_template = 'no_website' AND prospect_state IN ('discovered','qualified')
      AND (license_status IS NULL OR license_status = 'ACTIVE')
      AND niche_version_id IN (SELECT id FROM niche_versions WHERE niche_id = $3) ORDER BY fit_score DESC LIMIT $2`, [limits.minScore, limits.builds, niche.config.niche])).rows;
    const out = { attempted: ps.length, approved: 0, edits: 0, failed: 0, errors: [] as string[] };
    for (const p of ps) {
      try {
        // No-website prospects never get an audit; qualify them on fit before building.
        await pool.query(`UPDATE prospects SET prospect_state = 'qualified' WHERE id = $1 AND prospect_state = 'discovered' AND outreach_template = 'no_website'`, [p.id]);
        const r: any = await buildAndReview(pool, Number(p.id));
        if (r.verdict === "approved") out.approved++; else out.edits++;
      } catch (e) {
        out.failed++;
        const msg = e instanceof Error ? e.message : String(e);
        out.errors.push(`#${p.id}: ${msg.slice(0, 200)}`);
        await pool.query(`INSERT INTO exceptions(subject_type, subject_id, reason) VALUES ('prospect',$1,$2)`, [String(p.id), `build failed: ${msg.slice(0, 300)}`]);
      }
    }
    return out;
  });
  await step("queue", () => queueLeads(pool, { minScore: limits.minScore, limit: limits.queue, niche: niche.config.niche }));
  await step("leadSupply", async () => (await import("../outreach/instantly.js")).checkLeadSupply(pool, niche.config.niche));
  await step("prospectPool", async () => {
    // Owner rule: if roofers run out, alert (that is when we'd consider the next niche).
    const n = Number((await pool.query(`SELECT count(*)::int n FROM prospects WHERE prospect_state = 'discovered' AND website_url IS NOT NULL`)).rows[0].n);
    const areasLeft = AREAS.filter((a) => !done.has(a)).length - areas.length;
    const days = poolDays(n, limits.audits);
    if (days < 3 && areasLeft <= 0) {
      const { notifyOwner } = await import("../leads/email.js");
      await notifyOwner(pool, "prospect_pool_low", "Running out of roofers to check",
        `Only ${n} roofers are left to check (about ${days.toFixed(1)} days) and every area on the list has been searched. Time to decide on the next niche or more areas.`).catch(() => {});
    }
    return { unaudited: n, days: Number.isFinite(days) ? Number(days.toFixed(1)) : null, areasLeft };
  });
  await step("domains", async () => (await import("../domains/domains.js")).checkPendingDomains(pool));
  await step("budgets", () => M.checkBudgets(pool));
  await step("domainFunding", async () => (await import("../domains/funding.js")).dailyFunding(pool));
  await step("domainRenewals", async () => (await import("../domains/registrar.js")).syncAutoRenew(pool));
  await step("googleListings", async () => (await import("../reviews/gbp.js")).findMissingListings(pool));
  // Owner 2026-12-07: daily mismatch email paused; the Phone check tab still lists them.
  if (process.env.PHONE_DIGEST === "1") await step("phoneMismatches", async () => (await import("../owner/phonereview.js")).phoneMismatchDigest(pool));
  await step("reviewRequests", async () => (await import("../reviews/requests.js")).sendDueReviewRequests(pool, process.env.APP_BASE_URL ?? "https://rooflinewebsites.com"));
  await step("edits", async () => (await import("../edits/editor.js")).processOpenRequests(pool));
  await step("vendors", async () => (await import("../ops/vendors.js")).dailyVendorWatch(pool));
  await step("checkpoints", async () => (await import("../owner/checkpoints.js")).checkCheckpoints(pool));
  await step("ownerSummary", async () => (await import("../owner/alerts.js")).dailySummary(pool));
  report.finishedAt = new Date().toISOString();
  await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('system','daily','daily_run','daily',$1)`, [report]);
  return report;
}

/** Runs `audit <per> discovered k/n` as n parallel Render jobs on this cron service and waits for them. */
export async function auditInParallel(n: number, per: number) {
  const H = { Authorization: `Bearer ${process.env.RENDER_API_KEY}`, "Content-Type": "application/json" };
  const base = `https://api.render.com/v1/services/${process.env.RENDER_SERVICE_ID}/jobs`;
  const ids: string[] = [];
  for (let k = 0; k < n; k++) {
    const r = await fetch(base, { method: "POST", headers: H, body: JSON.stringify({ startCommand: `npx tsx src/cli.ts audit ${per} discovered ${k}/${n}` }) });
    if (r.ok) ids.push(((await r.json()) as any).id);
  }
  const status: Record<string, string> = {};
  const until = Date.now() + 4 * 3600_000;
  while (Date.now() < until && ids.some((id) => !/succeeded|failed|canceled/.test(status[id] ?? ""))) {
    await new Promise((res) => setTimeout(res, 30_000));
    for (const id of ids) if (!/succeeded|failed|canceled/.test(status[id] ?? ""))
      status[id] = String(((await (await fetch(`${base}/${id}`, { headers: H })).json()) as any).status ?? "");
  }
  return { jobs: ids.length, status };
}

/** Days of fresh roofers left to audit at today's pace. Pure, tested. */
export const poolDays = (unaudited: number, perDay: number) => perDay > 0 ? unaudited / perDay : Infinity;
