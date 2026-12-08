import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { freshDb } from "./helpers.js";
import { isBot } from "../src/owner/views.js";
import { launchChecklist, launchHtml } from "../src/owner/launch.js";

describe("view alerts", () => {
  it("ignores link scanners and chat previewers, not real phones", () => {
    for (const ua of ["", "Slackbot-LinkExpanding 1.0", "facebookexternalhit/1.1", "Mozilla/5.0 (compatible; Googlebot/2.1)", "python-requests/2.31", "HeadlessChrome/120"])
      expect(isBot(ua)).toBe(true);
    expect(isBot("Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6 Mobile/15E148 Safari/604.1")).toBe(true);
    expect(isBot("Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1")).toBe(false);
    expect(isBot("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1")).toBe(false);
  });
});

describe("launch checklist", () => {
  let pool: pg.Pool;
  beforeAll(async () => { pool = await freshDb(); });
  afterAll(async () => { await pool?.end(); });
  it("starts unticked from real records and ticks vendor items from the daily check", async () => {
    let items = await launchChecklist(pool);
    expect(items.find((i) => i.name.startsWith("Render"))!.done).toBe(false);
    expect(items.find((i) => i.name === "Turn outreach on")!.done).toBe(false);
    expect(items.find((i) => i.name === "First reply")!.done).toBe(false);
    await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('system','vendors','vendor_watch','system',$1)`,
      [{ checks: [{ vendor: "Render (hosting)", ok: true }, { vendor: "Porkbun (domains)", ok: false }] }]);
    items = await launchChecklist(pool);
    expect(items.find((i) => i.name.startsWith("Render"))!.done).toBe(true);
    expect(items.find((i) => i.name.startsWith("Card saved"))!.done).toBe(false);
    expect(await launchHtml(pool)).toContain("Next:");
  });
});

import { phoneMismatchDigest } from "../src/owner/phonereview.js";
import { publishNicheVersion } from "../src/niches/registry.js";
import { roofing } from "../src/niches/roofing.js";
describe("phone mismatch review", () => {
  let pool: pg.Pool;
  beforeAll(async () => { pool = await freshDb(); });
  afterAll(async () => { await pool?.end(); });
  it("lists a mismatch once for the owner without blocking anything", async () => {
    const v = await publishNicheVersion(pool, roofing);
    await pool.query(`INSERT INTO prospects(niche_version_id, business_name, phone, site_phones, prospect_state) VALUES
      ($1,'Mismatch Roofing','(425) 671-5303',ARRAY['4256777070'],'qualified'), ($1,'Match Roofing','(425) 677-7070',ARRAY['4256777070'],'qualified')`, [v]);
    expect(await phoneMismatchDigest(pool)).toEqual({ reported: 1 });
    expect(await phoneMismatchDigest(pool)).toEqual({ reported: 0 });
  });
});

import { checkInitialEmailGate } from "../src/outreach/gate.js";
import { decideMismatch } from "../src/owner/phonereview.js";
describe("phone mismatch waits for the owner", () => {
  let pool: pg.Pool;
  beforeAll(async () => { pool = await freshDb(); });
  afterAll(async () => { await pool?.end(); });
  it("sends normally unless the owner chooses Don't email", async () => {
    const v = await publishNicheVersion(pool, roofing);
    const id = (await pool.query(`INSERT INTO prospects(niche_version_id, business_name, phone, site_phones, website_url, prospect_state) VALUES
      ($1,'Mismatch Roofing','(425) 671-5303',ARRAY['4256777070'],'https://x.com','qualified') RETURNING id`, [v])).rows[0].id;
    expect((await checkInitialEmailGate(pool, Number(id))).reasons.join()).not.toMatch(/phone mismatch/);
    await decideMismatch(pool, Number(id), "skip");
    expect((await checkInitialEmailGate(pool, Number(id))).reasons).toContain("owner chose not to email (phone mismatch)");
    await decideMismatch(pool, Number(id), "send");
    expect((await checkInitialEmailGate(pool, Number(id))).reasons.join()).not.toMatch(/phone mismatch/);
  });
});

import { sentHtml, stopProspect } from "../src/owner/review.js";
describe("owner sent-email review", () => {
  let pool: pg.Pool;
  beforeAll(async () => { pool = await freshDb(); });
  afterAll(async () => { await pool?.end(); });
  it("shows the email as sent and Stop suppresses the address", async () => {
    const v = await publishNicheVersion(pool, roofing);
    const id = (await pool.query(`INSERT INTO prospects(niche_version_id, business_name, contact_email, website_url, prospect_state) VALUES ($1,'QA Roofing','qa@qaroof.test','https://qaroof.test','qualified') RETURNING id`, [v])).rows[0].id;
    await pool.query(`INSERT INTO messages(prospect_id, channel, direction, idempotency_key, status, body, meta) VALUES ($1,'email','outbound',$2,'queued','Hi Bob <b>',$3)`, [id, `initial_email:${id}`, { subject: "quick question" }]);
    const html = await sentHtml(pool, (s) => s.replace(/</g, "&lt;"));
    expect(html).toContain("QA Roofing"); expect(html).toContain("quick question"); expect(html).toContain("Hi Bob &lt;b>");
    await stopProspect(pool, Number(id));
    expect((await pool.query(`SELECT 1 FROM suppressions WHERE address = 'qa@qaroof.test'`)).rowCount).toBe(1);
    expect(await sentHtml(pool, (s) => s)).toContain("stopped");
  });
});

import { ownerUseCode } from "../src/server/owner.js";
import { createHash } from "node:crypto";
describe("owner app code login", () => {
  let pool: pg.Pool;
  beforeAll(async () => { pool = await freshDb(); });
  afterAll(async () => { await pool?.end(); });
  it("accepts the emailed code once, and voids codes after 5 wrong tries", async () => {
    const add = (c: string) => pool.query(`INSERT INTO owner_tokens(token_hash, expires_at) VALUES ($1, now() + interval '20 minutes')`, [createHash("sha256").update("code:" + c).digest("hex")]);
    await add("123456");
    expect(await ownerUseCode(pool, "123 456")).toBeTruthy();
    expect(await ownerUseCode(pool, "123456")).toBeNull();
    await add("654321");
    for (let i = 0; i < 4; i++) expect(await ownerUseCode(pool, "000000")).toBeNull();
    expect(await ownerUseCode(pool, "654321")).toBeNull(); // 5 failures already (1 reuse + 4 wrong): the right code is refused too
  });
});

describe("audit page phone frames", () => {
  it("the screen is exactly the thumbnail's shape, so it can never crop", async () => {
    const { readFileSync } = await import("node:fs");
    const css = readFileSync("src/server/optin.ts", "utf8");
    const { devices } = await import("playwright");
    const vp = devices["iPhone 13"].viewport;
    expect(css).toContain(`.phone .scr{position:relative;width:100%;aspect-ratio:${vp.width}/${vp.height}`);
    expect(css).not.toMatch(/\.phone\{[^}]*aspect-ratio/);
  });
});

import { ownerStats } from "../src/owner/stats.js";
describe("owner outreach numbers", () => {
  let pool: pg.Pool;
  beforeAll(async () => { pool = await freshDb(); });
  afterAll(async () => { await pool?.end(); });
  it("counts sends from Instantly and real opens only", async () => {
    const v = await publishNicheVersion(pool, roofing);
    const id = (await pool.query(`INSERT INTO prospects(niche_version_id, business_name, prospect_state) VALUES ($1,'Stat Roofing','qualified') RETURNING id`, [v])).rows[0].id;
    await pool.query(`INSERT INTO messages(prospect_id, channel, direction, idempotency_key, status, body, meta) VALUES ($1,'email','outbound',$2,'sent','x','{"campaign":"c1"}')`, [id, `initial_email:${id}`]);
    const ev = (track: string, ua: string) => pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('prospect',$1,$2,'visitor',$3)`, [String(id), track, { ua }]);
    const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1";
    await pool.query(`UPDATE messages SET created_at = now() - interval '1 hour' WHERE prospect_id = $1`, [id]);
    await ev("optin_view", iphone); await ev("optin_view", iphone); await ev("preview_view", "Slackbot-LinkExpanding");
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
    const ps = await ownerStats(pool, { daily: async () => [{ date: "2026-01-02", sent: 30, unique_replies: 1 }, { date: today, sent: 10, unique_replies: 2 }] });
    expect(ps[0]).toMatchObject({ label: "Today", sent: 10, replies: 2, audits: 1, sites: 0 });
    expect(ps[2]).toMatchObject({ label: "All time", sent: 40, replies: 3, audits: 1 });
  });
});

import { auditVariantFor, guidedSections, missingList, SOURCES } from "../src/server/guided.js";
describe("guided audit variant", () => {
  it("splits prospects about 50/50, stable per prospect", () => {
    const g = Array.from({ length: 1000 }, (_, i) => auditVariantFor(i)).filter((v) => v === "guided").length;
    expect(g).toBeGreaterThan(400); expect(g).toBeLessThan(600);
    expect(auditVariantFor(42)).toBe(auditVariantFor(42));
  });
  it("tells the four-part story from real findings, every stat sourced, add-on labelled pre-order", () => {
    const d: any = { token: "t", company: "Acme", template: "website_audit", reviews: 12, rating: 4.9, city: "Olympia",
      competitors: [{ name: "Big", reviews: 300 }], speed: { theirs: { score: 40 } },
      findings: [{ code: "no_tap_to_call" }, { code: "stale_copyright" }, { code: "broken_links" }] };
    expect(missingList(d)).toEqual(["a site that loads fast on phones", "a tap-to-call button", "a site that looks up to date"]);
    const html = guidedSections(d, "Acme", "");
    for (const id of ["g1", "g2", "g3", "g4"]) expect(html).toContain(`id="${id}"`);
    for (const stat of ["76%", "97%", "83%", "7×", "60×"]) expect(html).toMatch(new RegExp(`<b>${stat}</b><p>[^<]*(<i>[^<]*</i>[^<]*)?<sup>`));
    expect(html).toContain("starts January 2027");
    expect(html).toContain("Example of how it works");
    expect(Object.keys(SOURCES).length).toBe(5);
  });
});

import { variantStats } from "../src/owner/stats.js";
describe("audit split test numbers", () => {
  let pool: pg.Pool;
  beforeAll(async () => { pool = await freshDb(); });
  afterAll(async () => { await pool?.end(); });
  it("buckets each emailed business by its version and counts what happened after the audit", async () => {
    const v = await publishNicheVersion(pool, roofing);
    const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1";
    const ids: number[] = [];
    for (let i = 0; i < 6; i++) {
      const id = Number((await pool.query(`INSERT INTO prospects(niche_version_id, business_name, prospect_state) VALUES ($1,$2,'qualified') RETURNING id`, [v, `R${i}`])).rows[0].id); ids.push(id);
      await pool.query(`INSERT INTO messages(prospect_id, channel, direction, idempotency_key, status, body, meta, created_at) VALUES ($1,'email','outbound',$2,'sent','x','{}', now() - interval '1 hour')`, [id, `initial_email:${id}`]);
      await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('prospect',$1,'optin_view','visitor',$2)`, [String(id), { ua: iphone }]);
    }
    await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('prospect',$1,'preview_view','visitor',$2)`, [String(ids[0]), { ua: iphone }]);
    const s = await variantStats(pool);
    expect(s.classic.emailed + s.guided.emailed).toBe(6);
    expect(s.classic.audits + s.guided.audits).toBe(6);
    expect(s.classic.sites + s.guided.sites).toBe(1);
  });
});
