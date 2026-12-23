import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type pg from "pg";
import { freshDb } from "./helpers.js";
import { roofing } from "../src/niches/roofing.js";
import { activateNicheVersion, publishNicheVersion } from "../src/niches/registry.js";
import { createApp } from "../src/server/app.js";
import * as S from "../src/readypin/start.js";
import { flowFromCall } from "../src/readypin/intake.js";

const report = {
  v: 5, at: new Date().toISOString(), city: "Bothell, WA", keywords: ["dog groomer"], ranks: [], grid: null, directories: [], site: null,
  score: { score: 41, checks: [], known: 1, possible: 1 },
  detail: { id: "place_paws", name: "Paws & Suds Grooming", primaryType: "pet_care", primaryTypeLabel: "Pet groomer", types: ["pet_care"],
    address: "123 Main St, Bothell, WA 98011", phone: "(425) 555-0142", website: null, rating: 4.8, reviews: 37, hasHours: true, photoCount: 0,
    newestReviewAt: null, status: "OPERATIONAL", mapsUrl: "https://maps.google.com/?cid=1", lat: 47.76, lng: -122.2, summary: null, photos: [],
    hoursText: ["Monday: 9:00 AM – 5:00 PM"], reviewList: [{ author: "Kim", rating: 5, text: "Great with my nervous pup.", when: "a month ago" }] },
};

let pool: pg.Pool, base: string, server: any;
beforeAll(async () => {
  pool = await freshDb();
  const v = await publishNicheVersion(pool, roofing); await activateNicheVersion(pool, v, "owner");
  await pool.query(`INSERT INTO gscores(token, place_id, score, report) VALUES ('score_paws_tok_1234', 'place_paws', 41, $1)`, [report]);
  server = createApp(pool).listen(0); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { server.close(); await pool.end(); });

const post = (path: string, body: Record<string, string | string[]>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(body)) for (const x of [v].flat()) p.append(k, x);
  return fetch(base + path, { method: "POST", body: p, redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded" } });
};

describe("Readypin sign-up from a score report", () => {
  let token = "";
  it("'Start' on the report creates the sign-up and opens it", async () => {
    const r = await post(`/score/score_paws_tok_1234`, { name: "Sam Lee", email: "sam@paws.test", phone: "425 555 0142", consent: "yes" });
    expect(r.status).toBe(303);
    const loc = r.headers.get("location")!;
    expect(loc).toMatch(/^\/start\/[A-Za-z0-9_-]{20,}$/);
    token = loc.split("/")[2]!;
    const f = (await S.flowByToken(pool, token))!;
    expect((f as any).source).toBe("score");
    expect(f.prefill).toMatchObject({ business_name: "Paws & Suds Grooming", category: "Pet groomer", phone: "(425) 555-0142", email: "sam@paws.test" });
    const p = (await pool.query(`SELECT p.email_state, v.niche_id FROM prospects p JOIN niche_versions v ON v.id = p.niche_version_id WHERE p.id = $1`, [f.prospect_id])).rows[0];
    expect(p).toEqual({ email_state: "suppressed", niche_id: "readypin" }); // Roofline cold email never touches it
    expect((await pool.query(`SELECT prospect_id FROM gscores WHERE token = 'score_paws_tok_1234'`)).rows[0].prospect_id).toBe(f.prospect_id);
    // Owner is told about the claim (once), and a second Start reuses the same sign-up.
    const again = await post(`/score/score_paws_tok_1234`, { name: "Sam Lee", email: "sam@paws.test", consent: "yes" });
    expect(again.headers.get("location")).toBe(loc);
    expect(await (await fetch(`${base}/score/score_paws_tok_1234`)).text()).toContain(`href="${loc}"`);
  });
  it("shows 3 designs built from their own listing; try again gives 3 new ones", async () => {
    let f = (await S.flowByToken(pool, token))!;
    expect(f.rounds[0]).toHaveLength(3);
    const site = await (await fetch(`${base}/start/${token}/site/0/1`)).text();
    expect(site).toContain("Paws &amp; Suds Grooming");
    expect(site).toContain("Great with my nervous pup.");
    expect(site).not.toMatch(/roof/i);
    await post(`/start/${token}`, { action: "round" });
    f = (await S.flowByToken(pool, token))!;
    expect(new Set(f.rounds.flat().map((l) => `${l.layout}|${l.font}|${l.accent}`)).size).toBe(6);
    expect((await fetch(`${base}/start/${token}/live`)).status).toBe(404); // nothing live before they pick
  });
  it("pick -> details -> consent -> card -> Google -> charged only once verified (Stripe and Google mocked)", async () => {
    await post(`/start/${token}`, { action: "approve", round: "1", style: "2" });
    let f = (await S.flowByToken(pool, token))!;
    expect(f.step).toBe("details");
    const live = await fetch(`${base}/start/${token}/live`);
    expect(live.status).toBe(200);
    const answers: Record<string, Record<string, string | string[]>> = {
      business_name: { value: "Paws & Suds Grooming" }, category: { value: "Pet groomer" }, phone: { value: "4255550142" }, email: { value: "sam@paws.test" },
      location_type: { value: "Customers come to my location" }, address: { value: "123 Main St, Bothell, WA 98011" },
      hours: { Mon_open: "09:00", Mon_close: "17:00" }, services: { pick: [], other: "Baths, Nail trims" }, texts_ok: { value: "yes" },
    };
    for (const [key, v] of Object.entries(answers)) expect((await post(`/start/${token}`, { action: "answer", key, ...v })).status).toBe(303);
    await post(`/start/${token}`, { action: "confirm", consent: "1" });
    f = (await S.flowByToken(pool, token))!;
    expect(f.step).toBe("card");

    const realFetch = globalThis.fetch;
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (u: any, init: any) => {
      const url = String(u);
      const j = (b: any) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
      if (url.includes("api.stripe.com")) {
        calls.push(`${init?.method ?? "GET"} ${url.replace(/\?.*/, "").replace("https://api.stripe.com", "")}`);
        if (url.includes("/v1/checkout/sessions")) return j({ id: "cs_test_1", url: "https://checkout.stripe.com/c/pay/cs_test_1" });
        if (url.includes("/v1/setup_intents/")) return j({ id: "seti_1", payment_method: "pm_1", customer: "cus_1" });
        if (url.includes("/v1/customers/")) return j({ id: "cus_1" });
        if (url.includes("/v1/prices")) return j({ data: [{ id: "price_rp" }] });
        if (url.includes("/v1/subscriptions")) return j({ id: "sub_1", status: "active" });
      }
      return realFetch(u, init);
    });
    try {
      const card = await post(`/start/${token}`, { action: "card" });
      expect(card.headers.get("location")).toBe("https://checkout.stripe.com/c/pay/cs_test_1");
      expect(calls).toContain("POST /v1/checkout/sessions");
      expect(calls.some((c) => c.includes("subscriptions"))).toBe(false); // $0 today
      await S.onSetupCompleted(pool, { mode: "setup", metadata: { readypin_flow: token }, setup_intent: "seti_1", customer: "cus_1", livemode: false });
      f = (await S.flowByToken(pool, token))!;
      expect(f.step).toBe("verify");
      expect(f.gbp_status).toBe("waiting_api_access"); // honest: Google API access isn't approved
      expect(f.charge_state).toBe("none");
      const r = await S.markVerified(pool, f.id, "owner");
      expect(r.charged).toBe(true);
      f = (await S.flowByToken(pool, token))!;
      expect(f.step).toBe("live"); expect(f.charge_state).toBe("charged");
      expect(calls).toContain("POST /v1/subscriptions");
      expect((await S.markVerified(pool, f.id, "owner")).charged).toBe(false); // never charged twice
    } finally { vi.unstubAllGlobals(); }
  });
});

describe("Readypin customer dashboard", () => {
  it("logged-in Readypin customer sees the Readypin dashboard built from their real data", async () => {
    const D = await import("../src/server/dashboard.js");
    const cid = Number((await pool.query(`SELECT id FROM customers WHERE stripe_customer_id = 'cus_1'`)).rows[0].id);
    const sid = await D.newSession(pool, cid);
    const h = await (await fetch(`${base}/dashboard`, { headers: { cookie: `${D.SESSION_COOKIE}=${sid}` } })).text();
    expect(h).toContain("Paws &amp; Suds Grooming");
    expect(h).toContain("Your Google profile"); expect(h).toContain("The numbers"); expect(h).toContain("What customers see"); expect(h).toContain("Manage on Google");
    expect(h).toContain("writereview?placeid=place_paws");
    expect(h).toContain("4.8");
    expect(h).toContain("Live on Google, managed by Readypin.");
    expect(h).not.toContain("$99");
    const st = await (await fetch(`${base}/dashboard/settings`, { headers: { cookie: `${D.SESSION_COOKIE}=${sid}` } })).text();
    expect(st).toContain("$99"); expect(st).toContain("sam@paws.test"); expect(st).not.toMatch(/roofline/i);
    expect(h).not.toMatch(/roofline|seniorcarefully/i);
    const req = await fetch(`${base}/dashboard/rp/request`, { method: "POST", redirect: "manual", body: "text=We+are+closed+Dec+25", headers: { cookie: `${D.SESSION_COOKIE}=${sid}`, "content-type": "application/x-www-form-urlencoded" } });
    expect(req.status).toBe(302);
    expect(await (await fetch(`${base}/dashboard`, { headers: { cookie: `${D.SESSION_COOKIE}=${sid}` } })).text()).toContain("We are closed Dec 25");
    const realFetch = globalThis.fetch; let sent = "";
    vi.stubGlobal("fetch", async (u: any, init: any) => {
      if (String(u).includes("api.stripe.com/v1/subscriptions/sub_1")) { sent = String(init?.body ?? ""); return new Response(JSON.stringify({ id: "sub_1", status: "active", cancel_at_period_end: true, current_period_end: 1800000000 }), { headers: { "content-type": "application/json" } }); }
      return realFetch(u, init);
    });
    try {
      const r = await realFetch(`${base}/dashboard/rp/cancel`, { method: "POST", redirect: "manual", headers: { cookie: `${D.SESSION_COOKIE}=${sid}` } });
      expect(decodeURIComponent(r.headers.get("location")!)).toContain("Your plan is canceled");
      expect(sent).toContain("cancel_at_period_end=true");
    } finally { vi.unstubAllGlobals(); }
  });
  it("a login started on readypin.co always sends a Readypin email, even for a Roofline customer", async () => {
    await pool.query(`INSERT INTO customers(stripe_customer_id, livemode, email) VALUES ('cus_roof', false, 'owner@roof.test')`);
    const D = await import("../src/server/dashboard.js");
    const realFetch = globalThis.fetch; const subjects: string[] = [];
    vi.stubGlobal("fetch", async (u: any, init: any) => {
      if (String(u).includes("api.resend.com")) { const b = JSON.parse(init.body); subjects.push(`${b.from} | ${b.subject} | ${b.text}`); return new Response(JSON.stringify({ id: "e1" }), { headers: { "content-type": "application/json" } }); }
      return realFetch(u, init);
    });
    process.env.READYPIN_FROM = "Readypin <hello@mail.readypin.co>";
    try {
      await D.requestLogin(pool, "owner@roof.test", "https://rooflinewebsites.com", { readypin: true });
      expect(subjects[0]).toMatch(/^Readypin <hello@mail\.readypin\.co> \| Your Readypin login code/);
      expect(subjects[0]).toContain("https://readypin.co/login/");
      expect(subjects[0]).not.toMatch(/roofline/i);
    } finally { vi.unstubAllGlobals(); delete process.env.READYPIN_FROM; }
  });
  it("login page on readypin.co is Readypin's", async () => {
    const R = await import("../src/server/readypin_dash.js");
    expect(R.readypinLogin()).toContain("Readypin"); expect(R.readypinLogin()).not.toMatch(/roofline/i);
    const grid = { query: "dog groomer", spacingMiles: 1.5, points: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({ lat: n, lng: n, position: n === 5 ? 1 : n === 9 ? null : n })) };
    expect(R.northUp(grid).map((x) => x!.lat)).toEqual([7, 8, 9, 4, 5, 6, 1, 2, 3]); // north row first
    expect(R.rankHeadline("Paws", grid)).toBe('When people search "dog groomer" on Google Maps, you\'re the first result right at your location, and in the top 3 in 4 of 9 spots around town.');
    expect(R.setupStatus({ step: "card", gbp_status: "not_started", charge_state: "none" }).idx).toBe(2);
  });
});

describe("Readypin sign-up from a call", () => {
  it("uses only what the caller typed and makes designs without a listing", async () => {
    await expect(flowFromCall(pool, { name: "Bo's Mobile Detail", phone: "12" })).rejects.toThrow(/10-digit/);
    const f = await flowFromCall(pool, { name: "Bo's Mobile Detail", phone: "206-555-0199", category: "Car detailing", town: "Kent" });
    expect((f as any).source).toBe("call");
    expect(f.prefill).toEqual({ business_name: "Bo's Mobile Detail", phone: "(206) 555-0199", category: "Car detailing" });
    expect(f.rounds[0]).toHaveLength(3);
    const site = await (await fetch(`${base}/start/${f.token}/site/0/0`)).text();
    expect(site).toContain("Bo&#39;s Mobile Detail");
    expect(site).not.toMatch(/★/); // no invented reviews or rating
    const again = await flowFromCall(pool, { name: "bo's mobile detail", phone: "(206) 555-0199" });
    expect(again.token).toBe(f.token);
    const { keepWebsite } = await import("../src/readypin/start.js");
    expect(await keepWebsite(pool, f, "not a url")).toBeNull();
    const kept = await keepWebsite(pool, f, "bosdetail.com");
    expect(kept?.step).toBe("details"); expect(kept?.keep_site).toBe("https://bosdetail.com/");
  });
  it("Readypin has its own legal pages and email footer, with no Roofline or SeniorCarefully", async () => {
    for (const k of ["privacy", "terms"]) {
      const h = await (await fetch(`${base}/readypin/${k}`)).text();
      expect(h).toContain("Readypin"); expect(h).toContain("not affiliated with Google"); expect(h).not.toMatch(/roofline|seniorcarefully/i);
    }
    const http = await import("node:http");
    const viaHost = await new Promise<string>((ok) => http.get(`${base}/privacy`, { headers: { host: "readypin.co" } }, (r) => { let b = ""; r.on("data", (c) => (b += c)); r.on("end", () => ok(b)); }));
    expect(viaHost).toContain("Privacy Policy · Readypin");
    const e = S.rpEmail("Hi");
    expect(e.text).toContain("PO Box 2106"); expect(e.html).toContain("not affiliated with Google");
  });
  it("owner page needs the owner", async () => {
    const r = await fetch(`${base}/owner/readypin/new`);
    expect(await r.text()).not.toContain("Create their link");
  });
  it("cold calls: logs outcomes, texts only with a yes and a Readypin number, tracks the funnel", async () => {
    const C = await import("../src/readypin/calls.js");
    delete process.env.READYPIN_SMS_FROM;
    const a = await C.logCall(pool, { name: "Ace Locksmith", phone: "425-555-0101", outcome: "interested", saidYesToText: true });
    expect(a.sms).toBe("not_set_up"); expect(a.link).toMatch(/^https:\/\/readypin\.co\/start\//);
    process.env.READYPIN_SMS_FROM = "+14255550000";
    const sent: string[] = [];
    const b = await C.logCall(pool, { name: "Bee Movers", phone: "4255550102", outcome: "interested", saidYesToText: true }, async (to, body) => { sent.push(to + " " + body); });
    expect(b.sms).toBe("sent"); expect(sent[0]).toContain("+14255550102"); expect(sent[0]).toContain("Reply STOP");
    expect((await pool.query(`SELECT wording FROM consents WHERE phone_e164 = '+14255550102'`)).rows[0].wording).toBe(C.CALL_CONSENT);
    const c = await C.logCall(pool, { name: "Cat Cleaners", phone: "4255550103", outcome: "interested", saidYesToText: false }, async () => { throw new Error("must not send"); });
    expect(c.sms).toBe("no_consent");
    delete process.env.READYPIN_SMS_FROM;
    await C.logCall(pool, { name: "Dot Dental", phone: "4255550104", outcome: "call_back", note: "after 3" });
    await C.logCall(pool, { name: "Eve Electric", phone: "4255550105", outcome: "no_answer" });
    await expect(C.logCall(pool, { name: "X", phone: "12", outcome: "no_answer" })).rejects.toThrow();
    expect((await C.callbacks(pool)).map((r: any) => r.business_name)).toEqual(["Dot Dental"]);
    const st = await C.callStats(pool, 30);
    expect(st.funnel.calls).toBe(5); expect(st.funnel.interested).toBe(3); expect(st.funnel.texted).toBe(1);
    const { outreachPage } = await import("../src/server/readypin_outreach.js");
    const html = await outreachPage(pool);
    expect(html).toContain("Log a call"); expect(html).toContain("Dot Dental"); expect(html).not.toContain("Roofline");
  });
  it("email A/B verdict waits for enough sends", async () => {
    const { verdict } = await import("../src/readypin/emailab.js");
    const v = (variant: number, sent: number, replies: number) => ({ step: 0, variant, label: "AB"[variant]!, subject: "", sent, opened: 0, replies, clicks: 0, replyRate: replies / sent });
    expect(verdict([v(0, 50, 5), v(1, 50, 0)])).toMatch(/Too early/);
    expect(verdict([v(0, 300, 12), v(1, 300, 4)])).toMatch(/Version A is leading/);
    expect(verdict([v(0, 300, 6), v(1, 300, 5)])).toMatch(/Too close/);
  });
  it("Readypin lists: WA contractors to the call list, CT registrations to the email list", async () => {
    const L = await import("../src/readypin/leads.js");
    expect(L.personName("HAMMOND, JASON A")).toEqual({ owner: "Jason A Hammond", first: "Jason" });
    expect(L.personName("ACME HOLDINGS LLC").owner).toBeNull();
    const wa = { statuscode: "A", phonenumber: "4253123191", businessname: "YOUMUSHROOM LLC", contractorlicensenumber: "YOUMUL*744RN", primaryprincipalname: "HAMMOND, JASON", city: "EVERETT", state: "WA", zip: "98203", specialtycode1desc: "GENERAL", licenseeffectivedate: "2026-12-15T00:00:00.000" };
    const ctOk = { status: "Active", naics_code: "Residential Remodelers (236118)", business_email_address: "Jo@gmail.com", billingstate: "CT", name: "J&G Modern Construction LLC", accountnumber: "1", billingcity: "Stamford", date_registration: "2026-12-14T00:00:00.000" };
    expect(L.ctLead({ ...ctOk, naics_code: "Food Health Supplement Retailers (456191)" })).toBeNull();
    expect(L.ctLead({ ...ctOk, business_email_address: "filings@registeredagents.com" })).toBeNull();
    expect(L.waLead({ ...wa, phonenumber: "" })).toBeNull();
    expect(L.waLead({ ...wa, state: "ID" })?.state).toBe("ID");
    expect(L.waLead({ ...wa, specialtycode1desc: "JOURNEY LEVEL" })).toBeNull();
    expect(L.waLead({ ...wa, businessname: "SMITH PROPERTIES LLC" })).toBeNull();
    expect(L.ctLead({ ...ctOk, name: "45 Herrick Rd LLC" })).toBeNull();
    expect(L.ctLead({ ...ctOk, naics_code: "Religious Organizations (813110)" })).toBeNull();
    const r = await L.importLeads(pool, 30, async (host: string) => host === "data.wa.gov" ? [wa] : [ctOk]);
    expect(r).toMatchObject({ wa: 1, ct: 1, added: 2 });
    expect((await L.importLeads(pool, 30, async (host: string) => host === "data.wa.gov" ? [wa] : [ctOk])).added).toBe(0);
    expect(await L.callList(pool)).toEqual([]);   // not checked against Google yet: hidden
    expect(L.sameBusiness("Maximum Qlty Const/Rmdlng LLC", "Maximum Quality Construction & Remodeling")).toBe(true);
    expect(L.sameBusiness("Alder Group LLC", "Alder Group - Leadership Advisory")).toBe(true);
    expect(L.sameBusiness("Jm Landscaping", "Green Landscaping")).toBe(false);
    expect(await L.checkGoogle(pool, 10, async (q) => q.startsWith("J&G") ? ["J&G Modern Construction"] : ["Somebody Else Plumbing"])).toEqual({ checked: 2, found: 1 });
    expect(await L.emailList(pool)).toEqual([]);  // on Google: hidden
    const list = await L.callList(pool);
    expect(list.map((l: any) => [l.owner_name, l.business_name, l.phone, l.city, l.kind])).toEqual([["Jason Hammond", "Youmushroom LLC", "4253123191", "Everett", "General"]]);
    const C = await import("../src/readypin/calls.js");
    await C.logCall(pool, { name: "Youmushroom LLC", phone: "4253123191", outcome: "not_interested", leadId: list[0].id });
    expect(await L.callList(pool)).toEqual([]);
  });
  it("build and send: owner previews, then sends by email or text with the right checks", async () => {
    const SND = await import("../src/readypin/send.js");
    const m = SND.messages({ name: "Ace Painting", first: "Jo", site: "https://readypin.co/start/x", report: null });
    expect(m.email).toContain("Hi Jo,"); expect(m.email).toContain("https://readypin.co/start/x"); expect(m.sms).toContain("Reply STOP");
    const f = await SND.buildFor(pool, { name: "Email Only Cleaning LLC", email: "Owner@Clean.test", category: "Cleaning" });   // email only, no phone
    expect(f.token).toBeTruthy();
    process.env.READYPIN_FROM = "Readypin <hello@mail.readypin.co>";
    const sent: any[] = [];
    const r1 = await SND.sendSite(pool, f.id, { channel: "email", to: "owner@clean.test" }, { email: async (x) => { sent.push(x); } });
    expect(r1.ok).toBe(true); expect(sent[0].subject).toContain("Email Only Cleaning LLC"); expect(sent[0].text).toContain(`/start/${f.token}`); expect(sent[0].text).toContain("not affiliated with Google");
    await pool.query(`INSERT INTO suppressions(channel, address, reason) VALUES ('email','stop@clean.test','unsubscribe')`);
    expect((await SND.sendSite(pool, f.id, { channel: "email", to: "stop@clean.test" }, { email: async () => { throw new Error("must not send"); } })).ok).toBe(false);
    expect((await SND.sendSite(pool, f.id, { channel: "sms", to: "4255550199" }, { sms: async () => { throw new Error("must not send"); } })).error).toMatch(/asked us to text/);
    delete process.env.READYPIN_SMS_FROM;
    expect((await SND.sendSite(pool, f.id, { channel: "sms", to: "4255550199", asked: true })).error).toMatch(/isn't set up/);
    process.env.READYPIN_SMS_FROM = "+14255550000";
    const texts: string[] = [];
    expect((await SND.sendSite(pool, f.id, { channel: "sms", to: "(425) 555-0199", asked: true }, { sms: async (to, b) => { texts.push(to + b); } })).ok).toBe(true);
    expect(texts[0]).toContain("+14255550199");
    expect((await pool.query(`SELECT wording FROM consents WHERE phone_e164 = '+14255550199'`)).rows[0].wording).toBe(SND.SMS_ASKED);
    delete process.env.READYPIN_SMS_FROM;
    const st = (await pool.query(`SELECT status FROM rp_sends WHERE flow_id = $1 ORDER BY id`, [f.id])).rows.map((r: any) => r.status);
    expect(st).toEqual(["sent", "blocked", "failed", "sent"]);
    const { previewPage } = await import("../src/server/readypin_send.js");
    const html = await previewPage(pool, f.id);
    expect(html).toContain("Approve and send"); expect(html).toContain(`/start/${f.token}`); expect(html).not.toContain("Roofline");
  });
});

import { segmentOf, opening, accessSteps } from "../src/readypin/segments.js";
import { messages as rpMessages } from "../src/readypin/send.js";
describe("readypin prospect types", () => {
  it("sorts by what we know, unknown stays unknown", () => {
    expect(segmentOf(null, false)).toBe("none_none");
    expect(segmentOf("", true)).toBe("none_google");
    expect(segmentOf("https://a.com", false)).toBe("site_none");
    expect(segmentOf("https://a.com", true)).toBe("site_google");
    expect(segmentOf(undefined, false)).toBe("unknown");
    expect(segmentOf("x.com", null)).toBe("unknown");
  });
  it("tailors the opening and never claims unknown facts", () => {
    expect(opening("site_none", "Acme")).toMatch(/keep your site/);
    const m = rpMessages({ name: "Acme", first: null, site: "S", report: null, segment: "unknown" });
    expect(m.email).toMatch(/As promised/);
    expect(rpMessages({ name: "Acme", first: null, site: "S", report: null, segment: "none_google" }).email).toMatch(/no website linked/);
    expect(accessSteps("m@x.co").join(" ")).toMatch(/m@x\.co/);
  });
});

describe("readypin cold email", () => {
  it("drafts carry the footer, no link, and the version changes with wording", async () => {
    const C = await import("../src/readypin/coldemail.js");
    for (const v of ["A", "B"] as const) { const d = C.draft(v, { first: null, business: "Acme" }); expect(d.body).toMatch(/Hi there/); expect(d.body).toMatch(/reply "no thanks"/); expect(d.body).toMatch(/PO Box/); expect(d.body).not.toMatch(/https?:/); }
    expect(C.draft("A", { first: "D", business: "Acme", recent: true }).body).toMatch(/Congrats/);
    expect(C.draft("A", { first: "D", business: "Acme" }).body).not.toMatch(/Congrats/);
    expect(C.followUp({ first: null, business: "Acme" })).toMatch(/no thanks[\s\S]*PO Box/);
    expect(C.DRAFT_VERSION).toMatch(/^[0-9a-f]{12}$/);
  });
  it("queues only when approved and unpaused, only eligible leads, once", async () => {
    const C = await import("../src/readypin/coldemail.js");
    const ins = async (sid: string, email: string, onG: boolean | null) => (await pool.query(`INSERT INTO rp_leads(source, source_id, list, business_name, email, on_google, google_checked_at, formed_on)
      VALUES ('ct_registry',$1,'email','Biz '||$1,$2,$3,${onG === null ? "NULL" : "now()"}, current_date) RETURNING id`, [sid, email, onG])).rows[0].id;
    await pool.query(`DELETE FROM rp_leads WHERE source_id LIKE 'q%'`);
    await ins("q1", "ok@biz.co", false); await ins("q2", "ong@biz.co", true); await ins("q3", "unk@biz.co", null); await ins("q4", "sup@biz.co", false);
    await pool.query(`INSERT INTO suppressions(channel, address, reason) VALUES ('email','sup@biz.co','test') ON CONFLICT DO NOTHING`);
    await pool.query(`UPDATE rp_leads SET queued_at = now() WHERE list = 'email' AND source_id NOT LIKE 'q%'`);
    const pushed: any[] = []; const push = async (_c: string, l: any) => { pushed.push(l); };
    await pool.query(`UPDATE settings SET readypin_outreach_paused = true, readypin_email_approved = NULL`);
    expect((await C.queueRpLeads(pool, 10, push)).reason).toMatch(/paused/);
    await pool.query(`UPDATE settings SET readypin_outreach_paused = false`);
    expect((await C.queueRpLeads(pool, 10, push)).reason).toMatch(/approved/);
    await pool.query(`UPDATE settings SET readypin_email_approved = 'old'`);
    expect((await C.queueRpLeads(pool, 10, push)).reason).toMatch(/approved/);
    expect((await C.eligible(pool, 10)).map((l: any) => l.email)).toEqual(["ok@biz.co"]);
    await pool.query(`UPDATE settings SET readypin_outreach_paused = true, readypin_email_approved = NULL`);
  });
  it("replies land in the inbox; stop words and bounces suppress", async () => {
    const C = await import("../src/readypin/coldemail.js");
    await pool.query(`UPDATE rp_leads SET queued_at = now() WHERE email = 'ok@biz.co'`);
    const r1 = await C.rpInstantlyEvent(pool, { event_type: "reply_received", lead_email: "ok@biz.co", email_id: "e1" }, async () => ({ id: "m1", eaccount: "micah@tryreadypin.com", subject: "Biz q1 on Google Maps", body: { text: "Yes please, how does it work?\n\nOn Mon wrote:\n> old" } }));
    expect(r1).toMatchObject({ reply: true, stop: false });
    expect((await pool.query(`SELECT flow_id FROM rp_leads WHERE email = 'ok@biz.co'`)).rows[0].flow_id).not.toBeNull(); // built on reply
    const open = await C.openReplies(pool);
    expect(open[0].body).toBe("Yes please, how does it work?");
    const sent: any[] = [];
    expect((await C.answerReply(pool, open[0].id, "Happy to. Here's how...", async (b) => { sent.push(b); })).ok).toBe(true);
    expect(sent[0].reply_to_uuid).toBe("m1"); expect(sent[0].body.text).toMatch(/PO Box 2106/); expect(sent[0].subject).toBe("Re: Biz q1 on Google Maps");
    expect(await C.rpInstantlyEvent(pool, { event_type: "reply_received", lead_email: "ok@biz.co", email_id: "e1" })).toEqual({ duplicate: true });
    await C.rpInstantlyEvent(pool, { event_type: "reply_received", lead_email: "ok@biz.co", email_id: "e2" }, async () => ({ id: "m2", eaccount: "x", body: { text: "STOP" } }));
    expect((await pool.query(`SELECT 1 FROM suppressions WHERE address = 'ok@biz.co'`)).rowCount).toBe(1);
    expect((await C.answerReply(pool, (await pool.query(`SELECT id FROM rp_replies WHERE provider_id='m2'`)).rows[0].id, "hi", async () => {})).ok).toBe(false);
  });
});

describe("readypin inbound texts", () => {
  it("STOP opts the number out; other texts become support items", async () => {
    const S = await import("../src/readypin/start.js");
    await pool.query(`DELETE FROM suppressions WHERE address = '+12065550123'`);
    expect(await S.handleInboundSms(pool, { from: "+12065550123", text: "STOP" })).toEqual({});
    expect((await pool.query(`SELECT 1 FROM suppressions WHERE address = '+12065550123' AND channel = 'sms'`)).rowCount).toBe(1);
    await S.handleInboundSms(pool, { from: "+12065550123", text: "START" });
    expect((await pool.query(`SELECT 1 FROM suppressions WHERE address = '+12065550123'`)).rowCount).toBe(0);
    expect((await S.handleInboundSms(pool, { from: "+12065550123", text: "HELP" })).reply).toMatch(/Readypin.*STOP/);
    await S.handleInboundSms(pool, { from: "+12065550123", text: "Is this legit?" });
    expect((await pool.query(`SELECT 1 FROM rp_support WHERE kind = 'sms' AND body = 'Is this legit?'`)).rowCount).toBe(1);
  });
});

describe("readypin text consent proof", () => {
  it("keeps their email reply with the consent when we text the number they gave", async () => {
    const l = (await pool.query(`SELECT id, flow_id FROM rp_leads WHERE email = 'ok@biz.co'`)).rows[0];
    await pool.query(`INSERT INTO rp_replies(lead_id, email, kind, body, status) VALUES ($1,'ok@biz.co','reply','Text me at (425) 555-0177 thanks','done')`, [l.id]);
    const SND = await import("../src/readypin/send.js");
    process.env.READYPIN_SMS_FROM = "+18885550100";
    const sent: string[] = [];
    const r = await SND.sendSite(pool, l.flow_id, { channel: "sms", to: "425-555-0177", asked: true }, { sms: async (t) => { sent.push(t); } });
    delete process.env.READYPIN_SMS_FROM;
    expect(r.ok).toBe(true); expect(sent).toEqual(["+14255550177"]);
    const c = (await pool.query(`SELECT wording, source FROM consents WHERE phone_e164 = '+14255550177' ORDER BY id DESC LIMIT 1`)).rows[0];
    expect(c.source).toBe("readypin_email_reply"); expect(c.wording).toMatch(/Text me at \(425\) 555-0177/);
  });
});

describe("readypin call-list sources", () => {
  it("maps each city/state row and skips non-service kinds", async () => {
    const L = await import("../src/readypin/leads.js");
    expect(L.orLead({ license_number: "1", full_name: "ACME ROOFING LLC", phone_number: "5035550100", orig_regis_date: "12/05/2026", rmi_name: "JANE DOE", city: "SALEM", endorsement_text: "Residential General Contractor" })).toMatchObject({ source: "or_ccb", formed_on: "2026-12-05", first_name: "Jane", business_name: "Acme Roofing LLC" });
    expect(L.nycLead({ license_nbr: "x", business_name: "A", dba_trade_name: "FORTE RENOVATION", license_status: "Active", business_category: "Home Improvement Contractor", contact_phone: "7185550100", license_creation_date: "2026-11-20T00:00:00.000" })?.business_name).toBe("Forte Renovation");
    expect(L.nycLead({ license_nbr: "y", business_name: "GADGETS", license_status: "Active", business_category: "Electronics", contact_phone: "7185550100" })).toBeNull();
    expect(L.orlandoLead({ case_number: "B1", business_name: "GREEN LAWN LLC", license_type: "LAWN MAINT SERVICE", phone: "(407)555-0100", business_open_date: "2026-12-01T00:00:00.000", business_email: "Bo@Green.co" })?.email).toBe("bo@green.co");
    expect(L.seattleLead({ city_account_number: "s1", business_legal_name: "X", trade_name: "WET PAW", naics_code: "812910", naics_description: "Pet Care", business_phone: "2065550100", license_start_date: "20261201" })?.formed_on).toBe("2026-12-01");
    expect(L.seattleLead({ city_account_number: "s2", business_legal_name: "TOWER", naics_code: "812930", naics_description: "Parking Lots And Garages", business_phone: "2065550100", license_start_date: "20261201" })).toBeNull();
    expect(L.nolaLead({ businesslicensenumber: "n1", businessname: "CITI CUSTOMS", businesstype: "Carpentry Contractors", businessphone: "(504) 555-0100", businessstartdate: "2099-01-01" })).toBeNull(); // future date = bad data
  });
});
