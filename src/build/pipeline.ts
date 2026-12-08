import { randomBytes } from "node:crypto";
import { join } from "node:path";
import type pg from "pg";
import { NicheConfig } from "../niches/schema.js";
import { transition } from "../state.js";
import { assembleBrief } from "./assemble.js";
import { renderRidge, writePreview } from "./render.js";
import { fetchLiveReviews } from "./reviews.js";
import { reviewPreview } from "./review.js";

export const PREVIEW_DIR = process.env.PREVIEW_DIR ?? join(process.cwd(), "data", "previews");
export const APP_BASE_URL = process.env.APP_BASE_URL ?? "http://localhost:3000";
export const MAX_REVISIONS = 2;

export const previewUrlFor = (token: string) => `${APP_BASE_URL}/p/${token}`;
export const purchaseUrlFor = (token: string) => `${APP_BASE_URL}/p/${token}/buy`;

/** Build one preview version, review it independently, and move it to ready_to_send or changes_requested. */
export async function buildAndReview(pool: pg.Pool, prospectIdIn: number | string) {
  const prospectId = Number(prospectIdIn);
  const p = (await pool.query(
    `SELECT p.*, v.config FROM prospects p JOIN niche_versions v ON v.id = p.niche_version_id WHERE p.id = $1`, [prospectId])).rows[0];
  if (!p) throw new Error("prospect not found");
  if (p.revision_count >= MAX_REVISIONS) {
    await pool.query(`INSERT INTO exceptions(subject_type, subject_id, reason) VALUES ('prospect',$1,'revision cap reached')`, [String(prospectId)]);
    return { verdict: "escalated" as const };
  }
  const brand = NicheConfig.parse(p.config).brand;
  if (p.website_state === "none") await transition(pool, prospectId, "website_state", "build_queued", "builder");
  // A build that failed midway leaves the state at "building": resume instead of getting stuck.
  if (p.website_state !== "building") await transition(pool, prospectId, "website_state", "building", "builder");

  const version = Number((await pool.query(`SELECT COALESCE(MAX(version),0)+1 v FROM previews WHERE prospect_id=$1`, [prospectId])).rows[0].v);
  const brief = await assembleBrief(pool, prospectId, version);
  const token = randomBytes(16).toString("base64url");
  const buy = purchaseUrlFor(token);
  const live = brief.placeId ? await fetchLiveReviews(brief.placeId).catch(() => null) : null;
  // The static file is the reviewed snapshot; the server re-renders with fresh live reviews.
  const out = await writePreview(join(PREVIEW_DIR, String(prospectId), `v${version}`), renderRidge(brief, brand, { purchaseUrl: buy, live, niche: NicheConfig.parse(p.config).niche, look: await (await import("./looks.js")).lookFor(pool, prospectId) }));
  const pv = await pool.query(
    `INSERT INTO previews(prospect_id, version, url, content_hash, brief, token) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [prospectId, version, previewUrlFor(token), out.hash, JSON.stringify(brief), token]);
  await transition(pool, prospectId, "website_state", "reviewing", "builder", { version, sources: brief.sources });

  const r = await reviewPreview(out.path, brief, buy);
  await pool.query(`INSERT INTO reviews(preview_id, verdict, checks, reviewer) VALUES ($1,$2,$3,'auto-reviewer')`,
    [pv.rows[0].id, r.verdict, JSON.stringify(r.checks)]);
  if (r.verdict === "approved") {
    await makeThumb(pool, pv.rows[0].id, out.path);
    await speedForPreview(pool, pv.rows[0].id).catch(() => {});
    await transition(pool, prospectId, "website_state", "approved", "auto-reviewer");
    await transition(pool, prospectId, "website_state", "ready_to_send", "auto-reviewer");
  } else {
    await pool.query(`UPDATE prospects SET revision_count = revision_count + 1 WHERE id = $1`, [prospectId]);
    await transition(pool, prospectId, "website_state", "changes_requested", "auto-reviewer",
      { failed: r.checks.filter((c) => !c.pass) });
  }
  return { verdict: r.verdict, version, url: previewUrlFor(token), file: out.path, checks: r.checks };
}

/** Phone-size screenshot of an approved preview for the audit page (no preview strip, no sticky button). */
export async function makeThumb(pool: pg.Pool, previewId: number, fileOrUrl: string) {
  try {
    const { launchBrowser } = await import("../research/inspect.js");
    const { devices } = await import("playwright");
    const { pathToFileURL } = await import("node:url");
    const b = await launchBrowser();
    try {
      const pg2 = await (await b.newContext({ ...devices["iPhone 13"], deviceScaleFactor: 1 })).newPage();
      await pg2.goto(/^https?:/.test(fileOrUrl) ? fileOrUrl : pathToFileURL(fileOrUrl).href, { waitUntil: "networkidle", timeout: 30000 }).catch(() => {});
      await pg2.addStyleTag({ content: "#rl-bar,#rl-fade,#call-now{display:none!important}header{top:0!important}.trust{margin-top:0!important}" });
      const png = await pg2.screenshot({ type: "jpeg", quality: 70 });
      await pool.query(`UPDATE previews SET thumb = $2 WHERE id = $1`, [previewId, png]);
      // Close-ups of the new site for the audit page: each finding shows the part of the new site that fixes it.
      const pid = (await pool.query(`SELECT prospect_id FROM previews WHERE id = $1`, [previewId])).rows[0]?.prospect_id;
      if (pid) for (const [key, sel] of Object.entries(FIX_SECTIONS)) {
        const el = pg2.locator(sel).first();
        if (!(await el.count().catch(() => 0))) continue;
        await el.scrollIntoViewIfNeeded().catch(() => {});
        await pg2.waitForTimeout(600);                       // let lazy images in that section load
        const box = await el.boundingBox().catch(() => null);
        if (!box || box.height < 40) continue;
        // Element screenshot (Playwright handles scrolling/coordinates); tall sections are shown top-first on the audit page.
        const shot = await el.screenshot({ type: "jpeg", quality: 72 }).catch(() => null);
        if (shot) await pool.query(`INSERT INTO evidence_images(prospect_id, key, png) VALUES ($1,$2,$3) ON CONFLICT (prospect_id, key) DO UPDATE SET png = EXCLUDED.png, created_at = now()`, [pid, `new-${key}.jpg`, shot]);
      }
    } finally { await b.close(); }
  } catch (e) { console.error("thumbnail failed:", e instanceof Error ? e.message : e); }
}

/** Re-shoot thumbnails for the latest approved preview of every prospect (after design changes). */
export async function rethumbAll(pool: pg.Pool) {
  const rows = (await pool.query(`SELECT DISTINCT ON (pv.prospect_id) pv.id, pv.token FROM previews pv
    JOIN reviews r ON r.preview_id = pv.id AND r.verdict = 'approved' ORDER BY pv.prospect_id, pv.version DESC`)).rows;
  for (const r of rows) await makeThumb(pool, r.id, previewUrlFor(r.token));
  return { rethumbed: rows.length };
}

/** Google's mobile speed test on our new site, shown next to theirs on the audit page. Needs the public URL. */
export async function speedForPreview(pool: pg.Pool, previewId: number) {
  const t = (await pool.query(`SELECT token FROM previews WHERE id = $1`, [previewId])).rows[0]?.token;
  if (!t || !/^https:/.test(APP_BASE_URL)) return null;
  const { mobileSpeedScore } = await import("../research/pagespeed.js");
  const ps = await mobileSpeedScore(previewUrlFor(t));
  if (ps) await pool.query(`UPDATE previews SET page_speed = $2 WHERE id = $1`, [previewId, JSON.stringify(ps)]);
  return ps;
}

/** Fill in speed scores for approved previews (theirs + ours) that don't have them yet. */
export async function speedBackfill(pool: pg.Pool, limit = 40) {
  const rows = (await pool.query(`SELECT DISTINCT ON (pv.prospect_id) pv.id, pv.prospect_id, p.website_url, (p.page_speed IS NULL OR p.page_speed->'categories' IS NULL) AS need_theirs, pv.page_speed IS NULL AS need_ours
    FROM previews pv JOIN prospects p ON p.id = pv.prospect_id JOIN reviews r ON r.preview_id = pv.id AND r.verdict = 'approved'
    ORDER BY pv.prospect_id, pv.version DESC`)).rows.filter((r) => (r.need_theirs && r.website_url) || r.need_ours).slice(0, limit);
  const { mobileSpeedScore } = await import("../research/pagespeed.js");
  let theirs = 0, ours = 0;
  for (const r of rows) {
    if (r.need_theirs && r.website_url) { const ps = await mobileSpeedScore(r.website_url); if (ps) { theirs++; await pool.query(`UPDATE prospects SET page_speed = $2 WHERE id = $1`, [r.prospect_id, JSON.stringify(ps)]); } }
    if (r.need_ours && await speedForPreview(pool, r.id)) ours++;
  }
  return { checked: rows.length, theirs, ours };
}

/** Which part of the new site answers each kind of finding (screenshot selectors on the phone-size preview). */
export const FIX_SECTIONS: Record<string, string> = {
  hero: ".hero", reviews: "#reviews", estimate: ".quote, #estimate form", services: "#services", area: "#area", footer: "footer",
};
