import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { freshDb } from "./helpers.js";
import { isBot } from "../src/owner/views.js";
import { launchChecklist, launchHtml } from "../src/owner/launch.js";

describe("view alerts", () => {
  it("ignores link scanners and chat previewers, not real phones", () => {
    for (const ua of ["", "Slackbot-LinkExpanding 1.0", "facebookexternalhit/1.1", "Mozilla/5.0 (compatible; Googlebot/2.1)", "python-requests/2.31", "HeadlessChrome/120"])
      expect(isBot(ua)).toBe(true);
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
  it("blocks the first email until the owner chooses Send anyway", async () => {
    const v = await publishNicheVersion(pool, roofing);
    const id = (await pool.query(`INSERT INTO prospects(niche_version_id, business_name, phone, site_phones, website_url, prospect_state) VALUES
      ($1,'Mismatch Roofing','(425) 671-5303',ARRAY['4256777070'],'https://x.com','qualified') RETURNING id`, [v])).rows[0].id;
    expect((await checkInitialEmailGate(pool, Number(id))).reasons).toContain("phone mismatch: waiting for owner review");
    await decideMismatch(pool, Number(id), "skip");
    expect((await checkInitialEmailGate(pool, Number(id))).reasons).toContain("owner chose not to email (phone mismatch)");
    await decideMismatch(pool, Number(id), "send");
    expect((await checkInitialEmailGate(pool, Number(id))).reasons.join()).not.toMatch(/phone mismatch/);
  });
});
