import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type pg from "pg";
import { freshDb } from "./helpers.js";
import { roofing } from "../src/niches/roofing.js";
import { activateNicheVersion, publishNicheVersion } from "../src/niches/registry.js";
import { createApp } from "../src/server/app.js";
import * as G from "../src/research/gscore.js";
import { loadOptin, renderOptin } from "../src/server/optin.js";
import { botFields } from "../src/server/score.js";
// A real visitor's form: signed time token from a page served 5s ago, trap field empty.
const human = () => Object.fromEntries([...botFields(Date.now() - 5000).matchAll(/name="(\w+)" value="([^"]*)"/g)].map((m) => [m[1]!, m[2]!]));

const detail: G.PlaceDetail = { id: "me", name: "Acme Roofing", primaryType: "roofing_contractor", primaryTypeLabel: "Roofing contractor", types: ["roofing_contractor"],
  address: "1 Main St, Spokane, WA 99201, USA", phone: "(509) 555-0100", website: null, rating: 4.2, reviews: 12, hasHours: true, photoCount: 3,
  newestReviewAt: "2026-10-01T00:00:00Z", status: "OPERATIONAL", mapsUrl: null };

describe("Google score (pure)", () => {
  it("scores only known facts and labels the rest unknown", () => {
    const ranks: G.RankResult[] = [{ query: "roofer in Spokane, WA", position: 7, checked: 20, top: [
      { id: "a", name: "Top Roof", reviews: 200, rating: 4.9 }, { id: "b", name: "Peak", reviews: 100, rating: 4.8 }, { id: "c", name: "Ridge", reviews: 60, rating: 4.7 }] }];
    const s = G.scoreProfile(detail, ranks, new Date("2026-12-12T00:00:00Z"));
    const by = Object.fromEntries(s.checks.map((c) => [c.key, c]));
    expect(by.rank!.points).toBe(12); expect(by.rank!.status).toBe("fix");
    expect(by.reviews!.detail).toContain("top competitors average 120");
    expect(by.website!.status).toBe("fix");
    expect(by.replies!.status).toBe("unknown"); expect(by.posts!.status).toBe("unknown");
    expect(s.possible).toBe(100);
    expect(s.score).toBeGreaterThan(0); expect(s.score).toBeLessThan(70);
  });
  it("no rank data means rank is unknown, not zero", () => {
    const s = G.scoreProfile(detail, []);
    expect(s.checks.find((c) => c.key === "rank")!.status).toBe("unknown");
    expect(s.possible).toBe(75);
  });
  it("finds the town and trade keywords", () => {
    expect(G.cityOf(detail.address)).toBe("Spokane, WA");
    expect(G.keywordsFor(detail)).toContain("roof repair");
    expect(G.keywordsFor({ primaryType: "nail_salon", types: [] })).toContain("manicure");
  });
});

let pool: pg.Pool, base: string, server: any, pid: number;
const realFetch = globalThis.fetch;
beforeAll(async () => {
  pool = await freshDb();
  const v = await publishNicheVersion(pool, roofing); await activateNicheVersion(pool, v, "owner");
  pid = Number((await pool.query(`INSERT INTO prospects(niche_version_id, business_name, phone, contact_email, prospect_state, place_id, address, contact_first_name) VALUES ($1,'Acme Roofing','(509) 555-0100','dana@acme.test','contacted','me','1 Main St, Spokane, WA 99201, USA','Dana') RETURNING id`, [v])).rows[0].id);
  const pv = await pool.query(`INSERT INTO previews(prospect_id, version, content_hash, token, brief) VALUES ($1,1,'h','tok_gs_aaaaaaaaaaaaaa','{}') RETURNING id`, [pid]);
  await pool.query(`INSERT INTO reviews(preview_id, verdict, checks, reviewer) VALUES ($1,'approved','{}','t')`, [pv.rows[0].id]);
  server = createApp(pool).listen(0); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  vi.stubGlobal("fetch", async (u: any, init: any) => {
    const url = String(u);
    const j = (b: any) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
    if (url.endsWith("/places/me")) return j({ id: "me", displayName: { text: "Acme Roofing" }, primaryType: "roofing_contractor", primaryTypeDisplayName: { text: "Roofing contractor" },
      types: ["roofing_contractor"], formattedAddress: detail.address, nationalPhoneNumber: detail.phone, rating: 4.2, userRatingCount: 12, regularOpeningHours: { periods: [{}] }, photos: [{}, {}], reviews: [{ publishTime: "2026-12-01T00:00:00Z" }] });
    if (url.endsWith("places:searchText")) {
      const q = JSON.parse(init.body).textQuery as string;
      if (q.includes(" in ")) return j({ places: [{ id: "a", displayName: { text: "Top Roof" }, userRatingCount: 200, rating: 4.9 }, { id: "b", displayName: { text: "Peak" }, userRatingCount: 90 }, { id: "me", displayName: { text: "Acme Roofing" }, userRatingCount: 12 }] });
      if (q.includes("Nobody")) return j({ places: [] });
      return j({ places: [{ id: "me", displayName: { text: "Acme Roofing" }, formattedAddress: detail.address }] });
    }
    return realFetch(u, init);
  });
});
afterAll(async () => { vi.unstubAllGlobals(); server.close(); await pool.end(); });

const post = (path: string, body: Record<string, string>) => realFetch(base + path, { method: "POST", body: new URLSearchParams({ ...human(), ...body }), redirect: "manual" });

describe("Google score pages", () => {
  it("free check: search, pick, report, and claim notifies the owner once", async () => {
    expect(await (await realFetch(`${base}/score`)).text()).toContain("How likely is Google");
    expect(await (await post("/score", { name: "Acme", city: "Spokane" })).text()).toContain("Which one is you?");
    expect(await (await post("/score", { name: "Acme", city: "Spokane", place: "someone_else" })).text()).toContain("pick your business");
    const r = await post("/score", { name: "Acme", city: "Spokane", place: "me" });
    expect(r.status).toBe(303);
    const loc = r.headers.get("location")!;
    const html = await (await realFetch(base + loc)).text();
    expect(html).toContain("Acme Roofing"); expect(html).toContain("#3"); expect(html).toContain("Unknown (Google doesn");
    expect(html).toContain("not affiliated with Google");
    expect(await (await post(loc, { name: "Dana", email: "bad" })).text()).toContain("tick the box");
    expect((await post(loc, { name: "Dana", email: "dana@acme.test", consent: "yes" })).status).toBe(303);
    expect(await (await realFetch(base + loc)).text()).toContain("Continue your setup");
    expect((await pool.query(`SELECT claim_email FROM gscores WHERE token = $1`, [loc.split("?")[0]!.split("/").pop()])).rows[0].claim_email).toBe("dana@acme.test");
    expect((await realFetch(base + loc, { method: "POST", body: "x=1", headers: { origin: "https://evil.test" } })).status).toBe(403);
  });
  it("nightly scoring puts a Google score on the prospect's audit and a personal existing-business audit", async () => {
    await pool.query(`DELETE FROM gscores`);
    expect(await G.scoreProspects(pool, 10)).toMatchObject({ checked: 1, ok: 1 });
    const d = (await loadOptin(pool, "tok_gs_aaaaaaaaaaaaaa"))!;
    expect(d.gscore?.token).toBeTruthy();
    expect(renderOptin(d)).toContain("Your Google profile score");
    expect(await (await realFetch(`${base}/score/${d.gscore!.token}`)).text()).toContain("Hi Dana");
  });
});

describe("score search misses", () => {
  it("offers to create a listing and alerts the owner", async () => {
    const r = await post("/score", { name: "Nobody Here Co", city: "Nowhere" });
    const html = await r.text();
    expect(html).toContain("Not on Google yet?");
    expect(await (await post("/score", { action: "nolisting", name: "Nobody Here Co", city: "Nowhere", who: "Sam", email: "sam@x.test", consent: "yes" })).text()).toContain("on it");
    expect((await pool.query(`SELECT count(*)::int n FROM events WHERE track = 'readypin_nolisting'`)).rows[0].n).toBe(1);
  });
});

describe("spending guard", () => {
  it("the freeze blocks Roofline spending but not Readypin; Readypin stops at its own allowance", async () => {
    const M = await import("../src/costs/meter.js");
    M.setMeterPool(pool);
    await pool.query(`UPDATE settings SET spend_frozen = true`); M._resetSpendGuard();
    try {
      await expect(M.spendGuard("google")).rejects.toThrow(/owner froze spending/);
      await expect(M.asReadypin(() => M.spendGuard("google"))).resolves.toBeUndefined();
      await pool.query(`INSERT INTO cost_ledger(vendor, cents, what) VALUES ('google', $1, 'readypin: test')`, [M.READYPIN_GOOGLE_CENTS]); M._resetSpendGuard();
      await expect(M.asReadypin(() => M.spendGuard("google"))).rejects.toThrow(/budget used up/);
      expect(await (await post("/score", { name: "Acme", city: "Spokane" })).text()).toContain("paused right now");
    } finally { await pool.query(`UPDATE settings SET spend_frozen = false`); await pool.query(`DELETE FROM cost_ledger WHERE what = 'readypin: test'`); M._resetSpendGuard(); }
  });
});
