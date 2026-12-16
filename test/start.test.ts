import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as G from "../src/readypin/gbp.js";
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
    expect(html).not.toContain("Roofline");
    expect(html).toContain("See every number");
    const SUP = await import("../src/readypin/support.js");
    const id = await SUP.addSupport(pool, { kind: "email", from: "a@b.test", subject: "Hours wrong", body: "Please fix our Sunday hours" });
    expect(await readypinOwnerPage(pool)).toContain("Please fix our Sunday hours");
    expect(await SUP.markDone(pool, id, "fixed")).toBe(true);
    expect(await SUP.markDone(pool, id)).toBe(false);
    expect(await readypinOwnerPage(pool)).not.toContain("Please fix our Sunday hours");
    expect(html).toContain("Business Profile API access");
  });
  it("rejects cross-site posts and unknown links", async () => {
    const f = await S.ensureFlow(pool, pid);
    const r = await fetch(`${base}/start/${f.token}`, { method: "POST", body: "action=done", headers: { origin: "https://evil.test", "content-type": "application/x-www-form-urlencoded" }, redirect: "manual" });
    expect(r.status).toBe(403);
    expect((await fetch(`${base}/start/AAAAAAAAAAAAAAAAAAAAAAAAAA`)).status).toBe(404);
  });
});

describe("Google pieces (pure)", () => {
  it("reads US addresses, hours and picks a code method first", () => {
    expect(G.parseUsAddress("12 Main St, Hartford, CT 06103")).toMatchObject({ locality: "Hartford", administrativeArea: "CT", postalCode: "06103" });
    expect(G.parseUsAddress("somewhere in town")).toBeNull();
    expect(G.hoursToPeriods("Mon 09:00-17:00; Tue closed")).toEqual([{ openDay: "MONDAY", openTime: { hours: 9, minutes: 0 }, closeDay: "MONDAY", closeTime: { hours: 17, minutes: 0 } }]);
    expect(G.pickMethod([{ verificationMethod: "ADDRESS" }, { verificationMethod: "SMS" }])).toBe("SMS");
    const push = { message: { data: Buffer.from(JSON.stringify({ locationName: "accounts/1/locations/987", notificationType: "VOICE_OF_MERCHANT_UPDATED" })).toString("base64") } };
    expect(G.locationFromPush(push)).toBe("locations/987");
  });
});

describe("instant verification (Google API on, mocked)", () => {
  it("creates the profile, takes Google's code on our page, and charges only after Google says verified", async () => {
    const realFetch = globalThis.fetch;
    let verified = false;
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (u: any, init: any) => {
      const url = String(u); calls.push(`${init?.method ?? "GET"} ${url.split("?")[0]}`);
      const j = (b: any, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
      if (url.startsWith("https://oauth2.googleapis.com")) return j({ access_token: "t", expires_in: 3600 });
      if (url.includes("/categories")) return j({ categories: [{ name: "categories/gcid:roofing_contractor" }] });
      if (url.includes("places:searchText")) return j({ places: [{ id: "place_spokane", displayName: { text: "Spokane" } }] });
      if (url.includes("/locations?requestId")) return j({ name: "locations/555" });
      if (url.endsWith(":fetchVerificationOptions")) return j({ options: [{ verificationMethod: "SMS", phoneNumber: "+15095550100" }] });
      if (url.endsWith(":verify")) return j({ verification: { name: "locations/555/verifications/v1" } });
      if (url.endsWith(":complete")) { const ok = JSON.parse(init.body).pin === "123456"; verified = ok; return ok ? j({ verification: { state: "COMPLETED" } }) : j({ error: { message: "bad pin" } }, 400); }
      if (url.endsWith("/VoiceOfMerchantState")) return j({ hasVoiceOfMerchant: verified });
      if (url.includes("api.stripe.com/v1/prices")) return j({ data: [{ id: "price_rp" }] });
      if (url.includes("api.stripe.com/v1/subscriptions")) return j({ id: "sub_rp" });
      if (url.endsWith("/admins")) return j({ name: "admin" });
      return realFetch(u, init);
    });
    process.env.GBP_API_ENABLED = "1"; process.env.GBP_ACCOUNT = "accounts/1"; process.env.GBP_PUSH_TOKEN = "push_secret_123";
    try {
      const f0 = (await S.flowByToken(pool, (await S.ensureFlow(pool, pid)).token))!;
      await pool.query(`UPDATE start_flows SET gbp_status = 'not_started', verification_name = NULL, gbp_location_id = NULL, charge_state = 'none', step = 'verify' WHERE id = $1`, [f0.id]);
      await S.startProfile(pool, (await S.flowByToken(pool, f0.token))!);
      let f = (await S.flowByToken(pool, f0.token))!;
      expect(f.gbp_status).toBe("verification_pending");
      expect(f.verification_method).toBe("SMS");
      expect(await (await fetch(`${base}/start/${f.token}`)).text()).toContain("Code from Google");
      // Wrong code: no charge.
      expect(await (await post(`/start/${f.token}`, { action: "code", pin: "000000" })).text()).toContain("didn");
      expect((await S.flowByToken(pool, f.token))!.charge_state).toBe("none");
      // Right code: live and charged in the same request.
      expect((await post(`/start/${f.token}`, { action: "code", pin: "123456" })).status).toBe(303);
      f = (await S.flowByToken(pool, f.token))!;
      expect(f.step).toBe("live"); expect(f.charge_state).toBe("charged");
      expect(calls.some((c) => c.endsWith("/admins"))).toBe(true);
      // Google push with a bad token is refused.
      expect((await realFetch(`${base}/hooks/gbp?token=nope_nope_nope_1`, { method: "POST", body: "{}" })).status).toBe(401);
      expect((await realFetch(`${base}/hooks/gbp?token=push_secret_123`, { method: "POST", body: "{}" })).status).toBe(204);
    } finally {
      vi.unstubAllGlobals(); delete process.env.GBP_API_ENABLED;
    }
  });
});

describe("reply with Google's code by text or email (mocked)", () => {
  it("finds the code in a reply", () => {
    expect(S.codeFromText("123456")).toBe("123456");
    expect(S.codeFromText("here it is: 123 456 thanks")).toBe("123456");
    expect(S.codeFromText("call me 509-555-0100")).toBe(null);
    expect(S.codeFromText("no code here")).toBe(null);
    expect(S.codeFromText("1234 or 5678?")).toBe(null);
  });
  it("asks by text and email, then a texted or emailed reply makes them live and charged", async () => {
    const realFetch = globalThis.fetch;
    let verified = false;
    const sent: string[] = [];
    vi.stubGlobal("fetch", async (u: any, init: any) => {
      const url = String(u);
      const j = (b: any, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
      if (url.startsWith("https://oauth2.googleapis.com")) return j({ access_token: "t", expires_in: 3600 });
      if (url.includes("/categories")) return j({ categories: [{ name: "categories/gcid:roofing_contractor" }] });
      if (url.includes("places:searchText")) return j({ places: [{ id: "p1", displayName: { text: "Spokane" } }] });
      if (url.includes("/locations?requestId")) return j({ name: "locations/777" });
      if (url.endsWith(":fetchVerificationOptions")) return j({ options: [{ verificationMethod: "SMS", phoneNumber: "+15095550100" }] });
      if (url.endsWith(":verify")) return j({ verification: { name: "locations/777/verifications/v1" } });
      if (url.endsWith(":complete")) { const ok = JSON.parse(init.body).pin === "654321"; verified = ok; return ok ? j({ verification: { state: "COMPLETED" } }) : j({ error: { message: "bad pin" } }, 400); }
      if (url.endsWith("/VoiceOfMerchantState")) return j({ hasVoiceOfMerchant: verified });
      if (url.includes("api.twilio.com")) { sent.push("sms"); return j({ sid: "SM1", status: "queued" }); }
      if (url.includes("api.resend.com/emails")) { sent.push("email:" + JSON.parse(init.body).subject); return j({ id: "e1" }); }
      if (url.includes("api.stripe.com/v1/prices")) return j({ data: [{ id: "price_rp" }] });
      if (url.includes("api.stripe.com/v1/subscriptions")) return j({ id: "sub_rp2" });
      if (url.endsWith("/admins")) return j({ name: "admin" });
      return realFetch(u, init);
    });
    Object.assign(process.env, { GBP_API_ENABLED: "1", GBP_ACCOUNT: "accounts/1", READYPIN_SMS_FROM: "+15095550000", READYPIN_FROM: "Readypin <hi@readypin.test>",
      READYPIN_REPLY_TO: "code@readypin.test", READYPIN_SMS_HOOK_TOKEN: "sms_hook_token_1", TWILIO_ACCOUNT_SID: "AC1", TWILIO_API_KEY: "k", TWILIO_API_SECRET: "s" });
    const reset = async (id: number) => pool.query(`UPDATE start_flows SET gbp_status = 'not_started', verification_name = NULL, gbp_location_id = NULL, charge_state = 'none', step = 'verify', code_tries = 0,
      answers = answers || '{"phone":"(509) 555-0100","email":"Owner@Example.com","texts_ok":"yes"}'::jsonb WHERE id = $1`, [id]);
    try {
      const f0 = (await S.flowByToken(pool, (await S.ensureFlow(pool, pid)).token))!;
      await reset(f0.id);
      await S.startProfile(pool, (await S.flowByToken(pool, f0.token))!);
      expect(sent).toContain("sms"); expect(sent).toContain("email:Reply with Google's code to go live");
      // Unknown number: no match, empty reply.
      const hook = (from: string, body: string, token = "sms_hook_token_1") => realFetch(`${base}/hooks/readypin-sms?token=${token}`, { method: "POST", body: new URLSearchParams({ From: from, Body: body }) });
      expect((await hook("+15095550100", "1", "wrong_token_000")).status).toBe(401);
      expect(await (await hook("+12065550199", "654321")).text()).not.toContain("<Message>");
      expect(await (await hook("+15095550100", "000000")).text()).toContain("didn");
      expect((await S.flowByToken(pool, f0.token))!.charge_state).toBe("none");
      expect(await (await hook("+15095550100", "654321")).text()).toContain("live on Google Maps");
      let f = (await S.flowByToken(pool, f0.token))!;
      expect(f.step).toBe("live"); expect(f.charge_state).toBe("charged");

      // Email reply works the same way (and only once per email).
      await pool.query(`UPDATE start_flows SET charge_state = 'none', subscription_id = NULL WHERE id = $1`, [f0.id]);
      await reset(f0.id); verified = false;
      await S.startProfile(pool, (await S.flowByToken(pool, f0.token))!);
      const mail = async () => ({ from: "Owner <owner@example.com>", subject: "Re: Reply with Google's code to go live", text: "654321\n\nOn Tue, Readypin wrote:\n> old 111111" });
      const r = await S.handleCodeEmail(pool, "em_1", mail);
      expect(r).toMatchObject({ matched: true, ok: true });
      expect((await S.flowByToken(pool, f0.token))!.step).toBe("live");
      expect(await S.handleCodeEmail(pool, "em_1", mail)).toEqual({ duplicate: true });
    } finally {
      vi.unstubAllGlobals();
      for (const k of ["GBP_API_ENABLED", "READYPIN_SMS_FROM", "READYPIN_FROM", "READYPIN_REPLY_TO", "READYPIN_SMS_HOOK_TOKEN", "TWILIO_ACCOUNT_SID", "TWILIO_API_KEY", "TWILIO_API_SECRET"]) delete process.env[k];
    }
  });
});
