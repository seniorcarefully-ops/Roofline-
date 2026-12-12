import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { freshDb } from "./helpers.js";
import { roofing } from "../src/niches/roofing.js";
import { activateNicheVersion, publishNicheVersion } from "../src/niches/registry.js";
import { createApp } from "../src/server/app.js";
import * as S from "../src/readypin/start.js";

const brief = { prospectId: 1, version: 1, businessName: "Acme Roofing", phone: "(509) 555-0100", phoneE164: "+15095550100",
  city: "Spokane, WA", serviceArea: [], services: [], hours: ["Monday: 8:00 AM – 4:00 PM"], rating: null, reviewCount: null,
  googleMapsUrl: null, sources: [], placeId: null, license: null, servicesSource: null };

let pool: pg.Pool, base: string, server: any, pid: number;
beforeAll(async () => {
  pool = await freshDb();
  const v = await publishNicheVersion(pool, roofing); await activateNicheVersion(pool, v, "owner");
  pid = Number((await pool.query(`INSERT INTO prospects(niche_version_id, business_name, phone, contact_email, prospect_state) VALUES ($1,'Acme Roofing','(509) 555-0100','dana@acme.test','interested') RETURNING id`, [v])).rows[0].id);
  const pv = await pool.query(`INSERT INTO previews(prospect_id, version, content_hash, token, brief) VALUES ($1,1,'h','tok_acme_aaaaaaaaaaaa',$2) RETURNING id`, [pid, { ...brief, prospectId: pid }]);
  await pool.query(`INSERT INTO reviews(preview_id, verdict, checks, reviewer) VALUES ($1,'approved','{}','t')`, [pv.rows[0].id]);
  server = createApp(pool).listen(0); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { server.close(); await pool.end(); });

const post = (path: string, body: Record<string, string | string[]>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(body)) for (const x of [v].flat()) p.append(k, x);
  return fetch(base + path, { method: "POST", body: p, redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded" } });
};

describe("survey logic", () => {
  it("confirms pulled values, asks only for missing ones, and branches on location", () => {
    const sc = S.surveyScreens({ business_name: "Acme", phone: "(509) 555-0100" }, {});
    expect(sc.find((x) => x.field.key === "business_name")!.mode).toBe("confirm");
    expect(sc.find((x) => x.field.key === "hours")!.mode).toBe("ask");
    expect(sc.some((x) => x.field.key === "service_towns")).toBe(false);
    const mobile = S.surveyScreens({}, { location_type: "I go to my customers" });
    expect(mobile.some((x) => x.field.key === "address")).toBe(false);
    expect(mobile.some((x) => x.field.key === "service_towns")).toBe(true);
  });
  it("validates answers", () => {
    const f = (k: string) => S.FIELDS.find((x) => x.key === k)!;
    expect(S.cleanAnswer(f("phone"), "509.555.0100")).toEqual({ ok: true, value: "(509) 555-0100" });
    expect(S.cleanAnswer(f("phone"), "555").ok).toBe(false);
    expect(S.cleanAnswer(f("email"), "nope").ok).toBe(false);
    expect(S.cleanAnswer(f("address"), "Main St").ok).toBe(false);
  });
  it("reminders go out on day 1, 3 and 7 only", () => {
    const t0 = new Date("2026-12-01T00:00:00Z"), d = (n: number) => new Date(t0.getTime() + n * 86_400_000);
    expect(S.reminderDue(t0, 0, d(0.5))).toBe(false);
    expect(S.reminderDue(t0, 0, d(1))).toBe(true);
    expect(S.reminderDue(t0, 1, d(2))).toBe(false);
    expect(S.reminderDue(t0, 2, d(7))).toBe(true);
    expect(S.reminderDue(t0, 3, d(30))).toBe(false);
  });
});

describe("start flow", () => {
  it("shows 3 designs; try again gives 3 entirely new ones", async () => {
    const f = await S.ensureFlow(pool, pid);
    expect(f.rounds[0]).toHaveLength(3);
    const r = await post(`/start/${f.token}`, { action: "round" });
    expect(r.status).toBe(303);
    const f2 = (await S.flowByToken(pool, f.token))!;
    expect(f2.rounds).toHaveLength(2);
    const combos = f2.rounds.flat().map((l) => `${l.layout}|${l.font}`);
    expect(new Set(combos).size).toBe(6);
    const page = await (await fetch(`${base}/start/${f.token}`)).text();
    expect(page).toContain("Pick your new website.");
    expect((page.match(/Choose this one/g) ?? []).length).toBe(3);
    const site = await fetch(`${base}/start/${f.token}/site/1/2`);
    expect(site.status).toBe(200);
  });
  it("approve -> survey -> consent -> card step, and never charges before verification", async () => {
    const f = (await S.flowByToken(pool, (await S.ensureFlow(pool, pid)).token))!;
    await post(`/start/${f.token}`, { action: "approve", round: "1", style: "0" });
    let g = (await S.flowByToken(pool, f.token))!;
    expect(g.step).toBe("details");
    expect((await pool.query(`SELECT layout FROM site_looks WHERE prospect_id = $1`, [pid])).rows[0].layout).toBe(g.rounds[1]![0]!.layout);
    // Pulled business name is shown for confirmation.
    expect(await (await fetch(`${base}/start/${f.token}`)).text()).toContain("Is this right?");
    // Bad phone is rejected with a message.
    const bad = await (await post(`/start/${f.token}`, { action: "answer", key: "phone", q: "2", value: "12" })).text();
    expect(bad).toContain("10-digit");
    const answers: Record<string, Record<string, string | string[]>> = {
      business_name: { value: "Acme Roofing" }, category: { value: "Roofing" }, phone: { value: "5095550100" }, email: { value: "dana@acme.test" },
      location_type: { value: "I go to my customers" }, service_towns: { value: "Spokane, Cheney" },
      hours: { Mon_open: "08:00", Mon_close: "17:00", Sun_closed: "on" }, services: { pick: ["Roof repair"], other: "Gutters" }, texts_ok: { value: "no" },
    };
    for (const [key, v] of Object.entries(answers)) expect((await post(`/start/${f.token}`, { action: "answer", key, ...v })).status).toBe(303);
    g = (await S.flowByToken(pool, f.token))!;
    expect(g.answers.hours).toMatch(/^Mon 08:00-17:00; Tue closed/);
    expect(g.answers.services).toBe("Roof repair, Gutters");
    expect(await (await fetch(`${base}/start/${f.token}`)).text()).toContain("Does this look right?");
    // Consent is required.
    expect(await (await post(`/start/${f.token}`, { action: "confirm" })).text()).toContain("tick the box");
    await post(`/start/${f.token}`, { action: "confirm", consent: "1" });
    g = (await S.flowByToken(pool, f.token))!;
    expect(g.step).toBe("card");
    expect(await (await fetch(`${base}/start/${f.token}`)).text()).toContain("$0");
    // Verification can't be marked (and nothing charged) without a saved card.
    expect((await S.markVerified(pool, g.id, "owner")).charged).toBe(false);
    expect((await S.flowByToken(pool, f.token))!.charge_state).toBe("none");
  });
  it("without Google API access the profile step waits instead of pretending", async () => {
    const f = (await S.flowByToken(pool, (await S.ensureFlow(pool, pid)).token))!;
    await pool.query(`UPDATE start_flows SET step = 'verify', card_saved_at = now(), stripe_customer_id = 'cus_x', payment_method_id = 'pm_x' WHERE id = $1`, [f.id]);
    await S.startProfile(pool, (await S.flowByToken(pool, f.token))!);
    const g = (await S.flowByToken(pool, f.token))!;
    expect(g.gbp_status).toBe("waiting_api_access");
    expect(await (await fetch(`${base}/start/${f.token}`)).text()).toContain("creating your Google profile");
  });
  it("verification is checked automatically; nothing is charged while Google can't confirm", async () => {
    const f = (await S.flowByToken(pool, (await S.ensureFlow(pool, pid)).token))!;
    await pool.query(`UPDATE start_flows SET gbp_status = 'verification_pending', gbp_location_id = 'locations/1' WHERE id = $1`, [f.id]);
    expect(await S.checkVerification(pool, (await S.flowByToken(pool, f.token))!)).toBe(false);
    expect((await S.checkAllVerifications(pool)).live).toBe(0);
    expect((await S.flowByToken(pool, f.token))!.charge_state).toBe("none");
  });
  it("owner HQ toggles between Roofline and Readypin", async () => {
    const { readypinOwnerPage } = await import("../src/server/owner.js");
    const html = await readypinOwnerPage(pool);
    expect(html).toContain("Sign-ups in progress");
    expect(html).toContain('href="/owner"');
    expect(html).toContain("Business Profile API access");
  });
  it("rejects cross-site posts and unknown links", async () => {
    const f = await S.ensureFlow(pool, pid);
    const r = await fetch(`${base}/start/${f.token}`, { method: "POST", body: "action=done", headers: { origin: "https://evil.test", "content-type": "application/x-www-form-urlencoded" }, redirect: "manual" });
    expect(r.status).toBe(403);
    expect((await fetch(`${base}/start/AAAAAAAAAAAAAAAAAAAAAAAAAA`)).status).toBe(404);
  });
});
