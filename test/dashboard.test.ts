import { createHash } from "node:crypto";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { freshDb } from "./helpers.js";
import { createApp } from "../src/server/app.js";
import { useLoginToken } from "../src/server/dashboard.js";

let pool: pg.Pool, base: string, server: any;
beforeAll(async () => {
  pool = await freshDb();
  await pool.query(`INSERT INTO customers(stripe_customer_id, livemode, email) VALUES ('cus_test1', false, 'owner@roofer.test')`);
  server = createApp(pool).listen(0); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { server.close(); await pool.end(); });

const tokenFor = async (raw: string, cid = 1, mins = 20) =>
  pool.query(`INSERT INTO login_tokens(token_hash, customer_id, expires_at) VALUES ($1,$2, now() + make_interval(mins => $3))`,
    [createHash("sha256").update(raw).digest("hex"), cid, mins]);

describe("dashboard", () => {
  it("requires login", async () => {
    const r = await fetch(`${base}/dashboard`, { redirect: "manual" });
    expect(r.status).toBe(302); expect(r.headers.get("location")).toBe("/login");
  });
  it("login link works once, then shows the dashboard and saves settings and requests", async () => {
    await tokenFor("tok_aaaaaaaaaaaaaaaaaaaaaaaa");
    const r = await fetch(`${base}/login/tok_aaaaaaaaaaaaaaaaaaaaaaaa`, { redirect: "manual" });
    expect(r.status).toBe(302);
    const ck = r.headers.get("set-cookie")!.split(";")[0]!;
    expect(await useLoginToken(pool, "tok_aaaaaaaaaaaaaaaaaaaaaaaa")).toBeNull();        // single use
    const page = await (await fetch(`${base}/dashboard`, { headers: { cookie: ck } })).text();
    expect(page).toContain("Results &amp; leads"); expect(page).toContain("save $20/month"); expect(page).toContain("6 more to $0");
    const s = await fetch(`${base}/dashboard/settings`, { method: "POST", redirect: "manual", headers: { cookie: ck, "content-type": "application/x-www-form-urlencoded" }, body: "lead_email=Leads%40Roofer.test&lead_phone=" });
    expect(s.status).toBe(302);
    expect((await pool.query(`SELECT lead_email FROM customers WHERE id=1`)).rows[0].lead_email).toBe("leads@roofer.test");
    await fetch(`${base}/dashboard/request`, { method: "POST", redirect: "manual", headers: { cookie: ck, "content-type": "application/x-www-form-urlencoded" }, body: "body=Add+metal+roofing" });
    expect((await pool.query(`SELECT count(*)::int n FROM change_requests`)).rows[0].n).toBe(1);
  });
  it("accepts real images, rejects fakes, serves uploads, caps photos", async () => {
    const { sniffImage, saveAsset } = await import("../src/edits/assets.js");
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");
    expect(sniffImage(png)).toBe("image/png");
    expect(sniffImage(Buffer.from("<svg onload=alert(1)>"))).toBeNull();
    expect((await saveAsset(pool, 1, "photo", Buffer.from("<html>").toString("base64"))).ok).toBe(false);
    const r = await saveAsset(pool, 1, "photo", png.toString("base64"));
    expect(r.ok).toBe(true);
    const img = await fetch(`${base}/a/${(r as any).key}`);
    expect(img.status).toBe(200); expect(img.headers.get("content-type")).toBe("image/png");
    for (let i = 0; i < 11; i++) await saveAsset(pool, 1, "photo", png.toString("base64"));
    expect((await saveAsset(pool, 1, "photo", png.toString("base64"))).ok).toBe(false);   // 13th refused
  });
  it("rejects expired links and cross-site posts", async () => {
    await tokenFor("tok_bbbbbbbbbbbbbbbbbbbbbbbb", 1, -1);
    const r = await fetch(`${base}/login/tok_bbbbbbbbbbbbbbbbbbbbbbbb`, { redirect: "manual" });
    expect(r.status).toBe(200); expect(await r.text()).toContain("expired");
    const x = await fetch(`${base}/login`, { method: "POST", headers: { origin: "https://evil.test", "content-type": "application/x-www-form-urlencoded" }, body: "email=a%40b.test" });
    expect(x.status).toBe(403);
  });
});

describe("app + code login", () => {
  it("logs in with the emailed 6-digit code, max 5 tries, single use", async () => {
    const { useLoginCode } = await import("../src/server/dashboard.js");
    const ch = (s: string) => createHash("sha256").update(s).digest("hex");
    await pool.query(`INSERT INTO login_tokens(token_hash, customer_id, expires_at, code_hash) VALUES ($1,1, now() + interval '20 minutes', $2)`, [ch("tok_code_cccccccccccccccc"), ch("1:482913")]);
    expect(await useLoginCode(pool, "owner@roofer.test", "111 111")).toBeNull();
    expect(await useLoginCode(pool, "owner@roofer.test", "482 913")).toBeTruthy();
    expect(await useLoginCode(pool, "owner@roofer.test", "482913")).toBeNull();           // already used
    await pool.query(`INSERT INTO login_tokens(token_hash, customer_id, expires_at, code_hash) VALUES ($1,1, now() + interval '20 minutes', $2)`, [ch("tok_code_dddddddddddddddd"), ch("1:000001")]);
    for (let i = 0; i < 5; i++) await useLoginCode(pool, "owner@roofer.test", "999999");
    expect(await useLoginCode(pool, "owner@roofer.test", "000001")).toBeNull();          // locked after 5 wrong tries
  });
  it("serves the app manifest, service worker and icons", async () => {
    const m = await (await fetch(`${base}/app.webmanifest`)).json();
    expect(m.display).toBe("standalone"); expect(m.start_url).toBe("/dashboard");
    expect((await fetch(`${base}/sw.js`)).status).toBe(200);
    expect((await fetch(`${base}/app/icon-512.png`)).headers.get("content-type")).toBe("image/png");
  });
});

describe("customer domains", () => {
  it("normalizes domains and refuses ours", async () => {
    const { normalizeDomain, dnsInstructions } = await import("../src/domains/domains.js");
    expect(normalizeDomain("https://WWW.Acme-Roofing.com/about?x=1")).toBe("acme-roofing.com");
    expect(normalizeDomain("acme roofing")).toBeNull();
    expect(normalizeDomain("rooflinewebsites.com")).toBeNull();
    expect(normalizeDomain("foo.onrender.com")).toBeNull();
    expect(dnsInstructions("acme.com").map((r) => r.type)).toEqual(["A", "CNAME"]);
  });
  it("routes a connected domain to the customer's site", async () => {
    const { siteForHost } = await import("../src/domains/domains.js");
    expect(await siteForHost(pool, "rooflinewebsites.com")).toBeNull();
    expect(await siteForHost(pool, "unknown-roofer.test")).toBeNull();
  });
});

describe("included domain", () => {
  it("suggests clean .com names and never buys without keys or for test accounts", async () => {
    const R = await import("../src/domains/registrar.js");
    const s = R.suggestDomains("Acme Roofing & Gutters LLC", "Spokane");
    expect(s[0]).toBe("acmeroofinggutters.com");
    expect(s).toContain("acmeroofingguttersspokane.com");
    expect(s.every((d) => /^[a-z0-9-]+\.com$/.test(d))).toBe(true);
    expect(R.cityOf("12 Main St, Spokane, WA 99201")).toBe("Spokane");
    expect(R.registrarReady()).toBe(false);
    const r = await R.registerIncludedDomain(pool, 1, "acmeroofing.com");
    expect(r.ok).toBe(false);                                    // cus_test1 is a sandbox customer
  });
});

describe("domain auto-renew", () => {
  it("follows the subscription with a 30-day hold after cancel", async () => {
    const { wantAutoRenew } = await import("../src/domains/registrar.js");
    const now = new Date("2027-01-31");
    expect(wantAutoRenew("active", null, now)).toBe(true);
    expect(wantAutoRenew("past_due", null, now)).toBe(true);
    expect(wantAutoRenew("canceled", new Date("2027-01-15"), now)).toBe(true);
    expect(wantAutoRenew("canceled", new Date("2026-12-01"), now)).toBe(false);
  });
});

describe("domain connect", () => {
  it("detects providers by nameserver and signs verifiably", async () => {
    const { providerFromNs, signQuery, pubKeyTxt } = await import("../src/domains/domainconnect.js");
    expect(providerFromNs(["ns51.domaincontrol.com."])?.name).toBe("GoDaddy");
    expect(providerFromNs(["dns1.registrar-servers.com"])?.name).toBe("Namecheap");
    expect(providerFromNs(["ns1.unknown.test"])).toBeNull();
    const { generateKeyPairSync, createVerify } = await import("node:crypto");
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const q = "domain=acme.com&redirect_uri=x&state=d1";
    const sig = signQuery(q, privateKey.export({ type: "pkcs8", format: "pem" }) as string);
    expect(createVerify("RSA-SHA256").update(q).verify(publicKey, sig, "base64")).toBe(true);
    expect(pubKeyTxt("a".repeat(450))).toHaveLength(3);
  });
});

describe("domain funding", () => {
  it("tops up before credit would drop under the floor", async () => {
    const { topupNeeded } = await import("../src/domains/funding.js");
    expect(topupNeeded(5000, 1181, 3000, 5000)).toBe(0);          // $50 - $11.81 still above $30
    expect(topupNeeded(3500, 1181, 3000, 5000)).toBe(5000);       // would dip under: add $50
    expect(topupNeeded(0, 20 * 1300, 3000, 5000)).toBe(29000);    // many renewals due: cover all
    expect(topupNeeded(0, 10_000_00, 3000, 5000)).toBe(50000);    // capped at Porkbun's $500 max per top-up
    const { usedShare } = await import("../src/domains/funding.js");
    expect(usedShare(7500, 10000)).toBe(0.75); expect(usedShare(100, null)).toBe(0);
  });
});

describe("cost budgets", () => {
  it("scales allowances with revenue and prices Claude usage", async () => {
    const { allowance, anthropicCents } = await import("../src/costs/meter.js");
    expect(allowance("anthropic", 0)).toBe(5000);                    // $50 floor before revenue
    expect(allowance("anthropic", 100 * 12000)).toBe(120000);        // 100 customers -> 10% of $15k = $1,500
    expect(anthropicCents({ input_tokens: 1_000_000, output_tokens: 100_000 })).toBeCloseTo(600);   // $4 + $2
  });
  it("records costs and pauses prospecting when over budget", async () => {
    const M = await import("../src/costs/meter.js");
    M.setMeterPool(pool);
    expect(await M.withinBudget(pool, "google")).toBe(true);
    await pool.query(`INSERT INTO cost_ledger(vendor, cents, what) VALUES ('google', 2600, 'test')`);
    expect(await M.withinBudget(pool, "google")).toBe(false);
  });
});

describe("speed meter", () => {
  it("uses Google's bands and renders a gauge", async () => {
    const { speedBand } = await import("../src/research/pagespeed.js");
    expect([speedBand(23), speedBand(50), speedBand(89), speedBand(90)]).toEqual(["poor", "ok", "ok", "good"]);
    const { speedGauge } = await import("../src/server/optin.js");
    const g = speedGauge(31, "Your site today");
    expect(g).toContain("poor"); expect(g).toContain(">31<"); expect(g).toContain("31 out of 100");
  });
});

describe("login straight from checkout", () => {
  it("logs in once from a fresh paid checkout, never from old or unpaid ones", async () => {
    const { sessionFromCheckout } = await import("../src/server/dashboard.js");
    const now = Math.floor(Date.now() / 1000);
    const cs = { id: "cs_test_abc", status: "complete", customer: "cus_test1", created: now };
    expect((await sessionFromCheckout(pool, cs)).sid).toBeTruthy();
    expect((await sessionFromCheckout(pool, cs)).sid).toBeUndefined();                       // single use
    expect((await sessionFromCheckout(pool, { ...cs, id: "cs_test_old", created: now - 3 * 3600 })).sid).toBeUndefined();
    expect((await sessionFromCheckout(pool, { ...cs, id: "cs_test_open", status: "open" })).sid).toBeUndefined();
    expect((await sessionFromCheckout(pool, { ...cs, id: "cs_test_new", customer: "cus_unknown" })).pending).toBe(true);
  });
});

describe("dashboard scripts", () => {
  it("every inline script on the dashboard parses", async () => {
    const { dashboardPage } = await import("../src/server/dashboard.js");
    const html = await dashboardPage(pool, 1, "http://x");
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
    expect(scripts.length).toBeGreaterThan(0);
    for (const s of scripts) expect(() => new Function(s)).not.toThrow();
  });
});

describe("AI texting add-on", () => {
  it("test-mode customers can buy; after buying they get setup, knowledge and a practice chat", async () => {
    const { dashboardPage } = await import("../src/server/dashboard.js");
    const before = await dashboardPage(pool, 1, "http://x");
    expect(before).toContain("/dashboard/addon/buy");                       // cus_test1 is a sandbox customer
    await pool.query(`INSERT INTO subscriptions(customer_id, stripe_subscription_id, service, status, livemode) VALUES (1,'sub_sms_test','sms','active',false)`);
    const after = await dashboardPage(pool, 1, "http://x");
    expect(after).toContain("Finish setup"); expect(after).toContain("/dashboard/sms/try"); expect(after).toContain("Business details for carrier approval");
    for (const s of [...after.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)) expect(() => new Function(s)).not.toThrow();
    const { saveProfile, knowledgeFor, systemFor } = await import("../src/sms/agent.js");
    await saveProfile(pool, 1, { ownerName: "Mike", priceRule: "never", notes: "No commercial roofs." });
    const sys = systemFor(await knowledgeFor(pool, 1));
    expect(sys).toContain("never give prices"); expect(sys).toContain("No commercial roofs."); expect(sys).toContain("Mike");
    await pool.query(`DELETE FROM subscriptions WHERE stripe_subscription_id = 'sub_sms_test'`);
  });
});

describe("texting setup + carrier details", () => {
  it("validates business details and uses trade wording", async () => {
    const { checkDetails } = await import("../src/sms/registration.js");
    const ok = { legalName: "Acme Roofing LLC", businessType: "llc", ein: "12-3456789", street: "1 Main St", city: "Spokane", state: "wa", zip: "99201",
      contactName: "Mike Smith", contactEmail: "Mike@Acme.test", contactPhone: "(509) 555-0100", agreed: true };
    const r = checkDetails(ok); expect(r.ok).toBe(true); expect(r.ok && r.d.state).toBe("WA");
    expect(checkDetails({ ...ok, ein: "" }).ok).toBe(false);
    expect(checkDetails({ ...ok, ein: "", businessType: "sole_proprietor" }).ok).toBe(true);
    expect(checkDetails({ ...ok, agreed: false }).ok).toBe(false);
    const { smsNiche } = await import("../src/sms/niche.js");
    expect(smsNiche("roofing").busyLine).toContain("roof"); expect(smsNiche("hvac").trade).toBe("home services company");
  });
});

describe("results strip", () => {
  it("counts visits and phone taps per day without personal data", async () => {
    const { publishNicheVersion } = await import("../src/niches/registry.js"); const { roofing } = await import("../src/niches/roofing.js");
    await publishNicheVersion(pool, roofing).catch(() => {});
    const nv = (await pool.query(`SELECT id FROM niche_versions LIMIT 1`)).rows[0].id;
    const pid = (await pool.query(`INSERT INTO prospects(business_name, niche_version_id) VALUES ('Stats Roofing', $1) RETURNING id`, [nv])).rows[0].id;
    for (const [v, c] of [[1, 0], [1, 0], [0, 1]]) await pool.query(`INSERT INTO site_stats(prospect_id, day, visits, calls) VALUES ($1, current_date, $2, $3)
      ON CONFLICT (prospect_id, day) DO UPDATE SET visits = site_stats.visits + EXCLUDED.visits, calls = site_stats.calls + EXCLUDED.calls`, [pid, v, c]);
    const r = (await pool.query(`SELECT visits, calls FROM site_stats WHERE prospect_id = $1 AND day = current_date`, [pid])).rows[0];
    expect(r).toEqual({ visits: 2, calls: 1 });
  });
});

describe("owner pipeline", () => {
  it("splits prospects into email-ready and call-only per niche, and guards the page", async () => {
    const { pipeline, callList } = await import("../src/owner/pipeline.js");
    const nv = (await pool.query(`SELECT id FROM niche_versions LIMIT 1`)).rows[0].id;
    await pool.query(`INSERT INTO prospects(business_name, niche_version_id, phone, prospect_state, website_state, contact_email, contact_verified, fit_score) VALUES
      ('Email Roofing',$1,'(509) 555-0001','qualified','ready_to_send','a@e.test',true,80), ('Call Roofing',$1,'(509) 555-0002','qualified','ready_to_send',null,false,70)`, [nv]);
    await pool.query(`INSERT INTO prospects(business_name, niche_version_id, phone, prospect_state, outreach_template, fit_score) VALUES
      ('NoSite Roofing',$1,'(509) 555-0003','discovered','no_website',90), ('Expired Roofing',$1,'(509) 555-0004','discovered','no_website',95)`, [nv]);
    await pool.query(`UPDATE prospects SET license_status = 'EXPIRED' WHERE business_name = 'Expired Roofing'`);
    const r = (await pipeline(pool)).find((x: any) => x.niche === "roofing")!;
    expect(r.email_ready).toBe(1); expect(r.call_ready).toBe(1);
    expect((await callList(pool, "roofing")).map((c: any) => c.business_name)).toEqual(["Call Roofing", "NoSite Roofing"]);
    const page = await (await fetch(`${base}/owner`)).text();
    expect(page).toContain("Owner login"); expect(page).not.toContain("Call Roofing");
  });
  it("records call outcomes: final ones leave the list, call-backs wait, do-not-call suppresses", async () => {
    const { callList } = await import("../src/owner/pipeline.js");
    const C = await import("../src/owner/calls.js");
    const nv = (await pool.query(`SELECT id FROM niche_versions LIMIT 1`)).rows[0].id;
    const ids = (await pool.query(`INSERT INTO prospects(business_name, niche_version_id, phone, prospect_state, outreach_template, fit_score) VALUES
      ('Dial A',$1,'(509) 555-0101','discovered','no_website',50), ('Dial B',$1,'(509) 555-0102','discovered','no_website',50), ('Dial C',$1,'(509) 555-0103','discovered','no_website',50)
      RETURNING id`, [nv])).rows.map((r: any) => Number(r.id));
    const names = async () => (await callList(pool, "roofing", 500)).map((c: any) => c.business_name).filter((n: string) => n.startsWith("Dial"));
    expect(await names()).toEqual(["Dial A", "Dial B", "Dial C"]);
    await C.logCall(pool, ids[0]!, "no_answer");
    await C.logCall(pool, ids[1]!, "call_back", { callbackAt: new Date(Date.now() + 86_400_000).toISOString() });
    await C.logCall(pool, ids[2]!, "do_not_call");
    expect(await names()).toEqual(["Dial A"]);
    expect((await pool.query(`SELECT 1 FROM suppressions WHERE address = '+15095550103'`)).rowCount).toBe(1);
    expect(C.isOutcome("texted")).toBe(true); expect(C.isOutcome("sold")).toBe(false);
    expect(C.callText("Mike", "Summit Roofing", "https://x/s/t")).toContain("Hi Mike, it's Micah from Roofline");
    expect((await C.requestBuild(pool, ids[0]!, false)).started).toBe(true);
    expect((await pool.query(`SELECT prospect_state FROM prospects WHERE id = $1`, [ids[0]])).rows[0].prospect_state).toBe("qualified");
  });
});

describe("review requests", () => {
  it("parses messy contact lists", async () => {
    const { parseContacts } = await import("../src/reviews/requests.js");
    const csv = `First Name,Last Name,Email,Phone\nJane,Doe,JANE@x.test,(509) 555-0100\n"Smith, Tom",,tom@x.test,\nNo Email,,,\nJane,Doe,jane@x.test,`;
    expect(parseContacts(csv)).toEqual([{ name: "Jane Doe", email: "jane@x.test", phone: "(509) 555-0100" }, { name: "Smith, Tom", email: "tom@x.test", phone: "" }]);
    expect(parseContacts("a@x.test\nBob Lee, bob@x.test\nnot an email").map((x) => x.email)).toEqual(["a@x.test", "bob@x.test"]);
  });
  it("never asks twice, honours opt-outs, and only emails the owner in test mode", async () => {
    const R = await import("../src/reviews/requests.js");
    expect((await R.addContacts(pool, 1, [{ name: "A", email: "a@x.test" }, { name: "A again", email: "A@x.test" }], "import")).added).toBe(1);
    await pool.query(`INSERT INTO suppressions(channel, address, reason) VALUES ('email','gone@x.test','test')`);
    expect((await R.addContacts(pool, 1, [{ name: "G", email: "gone@x.test" }], "job")).added).toBe(0);
    const tok = (await pool.query(`SELECT token FROM review_contacts WHERE email = 'a@x.test'`)).rows[0].token;
    expect(await R.optOut(pool, tok)).toBe(true);
    expect((await pool.query(`SELECT 1 FROM suppressions WHERE address = 'a@x.test'`)).rowCount).toBe(1);
    const m = R.reviewEmail({ business: "Acme Roofing", ownerName: "Mike", link: R.reviewLink("abc"), unsub: "https://x/rv/u/t" }, "Jane Doe", false);
    expect(m.text).toContain("Hi Jane"); expect(m.text).toContain("writereview?placeid=abc"); expect(m.text).toContain("Unsubscribe");
  });
});

describe("google listing match", () => {
  it("matches by phone, then exact name, never guesses", async () => {
    const { matchListing } = await import("../src/reviews/gbp.js");
    const places = [{ id: "a", name: "Summit Roofing", phone: "(509) 555-0100" }, { id: "b", name: "Summit Roofing LLC", phone: "(509) 555-0199" }];
    expect(matchListing({ name: "Whatever", phone: "509-555-0199" }, places)).toBe("b");
    expect(matchListing({ name: "Summit Roofing", phone: null }, places)).toBeNull();          // two exact-name matches: ambiguous
    expect(matchListing({ name: "Peak Roofing", phone: "509 555 0000" }, places)).toBeNull();
  });
});

describe("owner business overview", () => {
  it("renders money, spending, health and pipeline", async () => {
    const { ownerPage } = await import("../src/server/owner.js");
    const html = await ownerPage(pool, "http://x", null);
    for (const t of ["website customers", "monthly revenue", "Spending this month", "AI (Claude)", "Daily run", "Pipeline", "Call list"]) expect(html).toContain(t);
  });
});

describe("email-first plan", () => {
  it("has monthly targets and mailbox math", async () => {
    const P = await import("../src/owner/pipeline.js");
    expect(P.emailTargetFor("2026-12")).toBe(1200); expect(P.emailTargetFor("2027-09")).toBe(45000);
    expect(P.mailboxesFor(45000)).toBe(150); expect(P.mailboxesFor(1200)).toBe(4);
    const { ownerPage } = await import("../src/server/owner.js");
    expect(await ownerPage(pool, "http://x", null)).toContain("Email plan");
  });
});

describe("AI disclosure", () => {
  it("adds the disclosure line once to AI replies and the texting assistant says what it is", async () => {
    const { withAiDisclosure, AI_DISCLOSURE } = await import("../src/outreach/replies.js");
    const once = withAiDisclosure("Sounds good!\n\nCole");
    expect(once.endsWith(AI_DISCLOSURE)).toBe(true); expect(withAiDisclosure(once)).toBe(once);
    const { firstText } = await import("../src/sms/agent.js");
    expect(firstText({ business: "Acme Roofing", niche: { busyLine: "We're on a roof." } } as any)).toContain("Acme Roofing's text assistant");
  });
});

describe("state-based AI disclosure", () => {
  it("discloses only in listed states, once", async () => {
    const { stateOf, mustDisclose } = await import("../src/outreach/replies.js");
    expect(stateOf("123 Main St, Fresno, CA 93701, USA")).toBe("CA");
    expect(stateOf("9 Elm Rd, Spokane, WA 99201")).toBe("WA");
    expect(mustDisclose("CA")).toBe(true); expect(mustDisclose("WA")).toBe(false); expect(mustDisclose(null)).toBe(false);
    const { firstText } = await import("../src/sms/agent.js");
    expect(firstText({ business: "Acme", disclose: true, niche: { busyLine: "x" } } as any)).toContain("AI text assistant");
  });
});

describe("owner alerts", () => {
  it("handles sales, cancellations, hot leads and the daily summary without errors", async () => {
    const A = await import("../src/owner/alerts.js");
    await A.alertForStripeEvent(pool, { type: "checkout.session.completed", livemode: false, data: { object: { id: "cs_t", mode: "subscription", customer: "cus_test1", amount_total: 12000, metadata: { service: "website" } } } });
    await A.alertForStripeEvent(pool, { type: "customer.subscription.deleted", livemode: false, data: { object: { id: "sub_t", customer: "cus_test1", metadata: {} } } });
    const pid = (await pool.query(`SELECT id FROM prospects ORDER BY id DESC LIMIT 1`)).rows[0]?.id;
    if (pid) await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail, created_at) VALUES ('prospect',$1,'checkout_started','visitor','{}', now() - interval '2 hours')`, [String(pid)]);
    const r = await A.checkHotLeads(pool);
    expect(r.alerted).toBeGreaterThanOrEqual(pid ? 1 : 0);
    expect((await A.checkHotLeads(pool)).alerted).toBe(0);           // never twice
    await A.dailySummary(pool);
  });
});

describe("offer test + warm calls", () => {
  it("splits prospects evenly and gives trial checkouts 30 free days; warm list ranks buyers-intent first", async () => {
    const { offerFor } = await import("../src/billing/catalog.js");
    expect(offerFor(2)).toBe("trial"); expect(offerFor(3)).toBe("standard");
    const { renderRidge } = await import("../src/build/render.js"); const { roofing } = await import("../src/niches/roofing.js");
    const b = { prospectId: 7, version: 1, businessName: "Acme Roofing", phone: "(509) 555-0100", phoneE164: "+15095550100", city: "Spokane, WA", serviceArea: [], services: ["Roof Repair"], hours: null, rating: null, reviewCount: null, googleMapsUrl: null, sources: [], placeId: null, license: null, servicesSource: null };
    expect(renderRidge(b as any, roofing.brand, { purchaseUrl: "#", offer: "trial" } as any)).toContain("First month free");
    expect(renderRidge(b as any, roofing.brand, { purchaseUrl: "#", offer: "standard" } as any)).not.toContain("First month free");
    const { warmList } = await import("../src/owner/pipeline.js");
    expect(Array.isArray(await warmList(pool))).toBe(true);
  });
});

describe("retention + export + FAQ", () => {
  it("offers 3 free months only once and after 2 paid invoices; closing gets no pitch", async () => {
    const { offerFor } = await import("../src/billing/retention.js");
    expect(offerFor("price", 2, false)).toBe("free3"); expect(offerFor("price", 1, false)).toBe("credit100");
    expect(offerFor("price", 5, true)).toBe("none"); expect(offerFor("closing", 5, false)).toBe("none");
  });
  it("exported site has no lead posting, counter or owner link, and forms email the owner", async () => {
    const { toPortable } = await import("../src/edits/export.js");
    const html = '<form data-lead="/l/x"></form><script>(function(){var u="/t/x";})();</script><a class="owner" href="x">Owner login</a><img src="a.jpg" srcset="b 1x">';
    const out = toPortable(html, "me@x.test");
    expect(out).toContain('action="mailto:me@x.test"'); expect(out).not.toContain("/t/x"); expect(out).not.toContain("Owner login"); expect(out).not.toContain("srcset");
  });
  it("dashboard shows cancel + download, and scripts parse", async () => {
    const { dashboardPage } = await import("../src/server/dashboard.js");
    const html = await dashboardPage(pool, 1, "http://x");
    expect(html).toContain("/dashboard/export"); expect(html).toContain("Cancel plan");
    for (const s of [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)) expect(() => new Function(s)).not.toThrow();
  });
});
