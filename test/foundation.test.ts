import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { freshDb } from "./helpers.js";
import { roofing } from "../src/niches/roofing.js";
import { activateNicheVersion, activeNiche, publishNicheVersion } from "../src/niches/registry.js";
import { transition, TransitionError } from "../src/state.js";
import { claim, enqueue, fail, runOnce } from "../src/jobs.js";
import { renderInitialEmail, LOCKED_BODY } from "../src/outreach/template.js";
import { checkInitialEmailGate } from "../src/outreach/gate.js";
import { grantSms, withdrawSms, isStopMessage, toE164 } from "../src/outreach/consent.js";

let pool: pg.Pool;
beforeEach(async () => {
  if (pool) await pool.end();
  pool = await freshDb();
});
afterAll(() => pool?.end());

async function prospect(versionId: number, extra: Record<string, unknown> = {}) {
  const r = await pool.query(
    `INSERT INTO prospects(niche_version_id, business_name, contact_email, contact_verified, contact_first_name)
     VALUES ($1, 'Acme Roofing', 'owner@acmeroof.test', true, 'Dana') RETURNING id`,
    [versionId],
  );
  const id = Number(r.rows[0].id);
  for (const [k, v] of Object.entries(extra)) await pool.query(`UPDATE prospects SET ${k} = $2 WHERE id = $1`, [id, v]);
  return id;
}

async function makeSendable(id: number) {
  await pool.query(`UPDATE settings SET outreach_paused = false, daily_email_cap = 10`);
  await pool.query(`UPDATE prospects SET place_id = 'place_' || id WHERE id = $1`, [id]);
  await transition(pool, id, "prospect_state", "qualified", "test");
  for (const s of ["build_queued", "building", "reviewing", "approved", "ready_to_send"])
    await transition(pool, id, "website_state", s, "test");
  const pv = await pool.query(
    `INSERT INTO previews(prospect_id, version, content_hash, token) VALUES ($1::bigint, 1, 'h', 'tok' || $1::text) RETURNING id`, [id]);
  await pool.query(`INSERT INTO reviews(preview_id, verdict, checks, reviewer) VALUES ($1,'approved','{}','reviewer')`,
    [pv.rows[0].id]);
  await pool.query(`INSERT INTO evidence_images(prospect_id, key, png) VALUES ($1,'mobile-top.png','\\x00')`, [id]);
  for (const code of ["broken_links", "no_tap_to_call", "no_estimate_cta"])
    await pool.query(
      `INSERT INTO audit_findings(prospect_id, code, summary, detail, source_url, evidence_path, captured_at, verified)
       VALUES ($1,$2,'s','d','https://acmeroof.test','e.png',now(),true)`, [id, code]);
}

describe("niche switching", () => {
  it("preserves existing prospects' original brand version", async () => {
    const v1 = await publishNicheVersion(pool, roofing);
    await activateNicheVersion(pool, v1, "owner");
    const id = await prospect(v1);
    const v2 = await publishNicheVersion(pool, { ...roofing, niche: "mechanics",
      brand: { ...roofing.brand, name: "OtherBrand" } });
    await activateNicheVersion(pool, v2, "owner");
    expect((await activeNiche(pool))!.config.brand.name).toBe("OtherBrand");
    const r = await pool.query(`SELECT niche_version_id FROM prospects WHERE id=$1`, [id]);
    expect(Number(r.rows[0].niche_version_id)).toBe(v1);
  });
});

describe("state transitions", () => {
  it("rejects illegal moves and logs legal ones", async () => {
    const id = await prospect(await publishNicheVersion(pool, roofing));
    await expect(transition(pool, id, "website_state", "ready_to_send", "t")).rejects.toThrow(TransitionError);
    await transition(pool, id, "website_state", "build_queued", "t");
    const ev = await pool.query(`SELECT * FROM events WHERE subject_id=$1`, [String(id)]);
    expect(ev.rows).toHaveLength(1);
  });

  it("events are append-only", async () => {
    const id = await prospect(await publishNicheVersion(pool, roofing));
    await transition(pool, id, "website_state", "build_queued", "t");
    await pool.query(`DELETE FROM events`);
    await pool.query(`UPDATE events SET actor='x'`);
    const ev = await pool.query(`SELECT actor FROM events`);
    expect(ev.rows).toEqual([{ actor: "t" }]);
  });
});

describe("jobs", () => {
  it("dedupes by key and never double-claims", async () => {
    const a = await enqueue(pool, "build", {}, { key: "build:1" });
    const b = await enqueue(pool, "build", {}, { key: "build:1" });
    expect(a).toBe(b);
    const [x, y] = await Promise.all([claim(pool), claim(pool)]);
    expect([x, y].filter(Boolean)).toHaveLength(1);
  });

  it("retries then opens an exception", async () => {
    await enqueue(pool, "build", {}, { maxAttempts: 2 });
    let j = (await claim(pool))!;
    expect(await fail(pool, j, "boom")).toBe("retry");
    await pool.query(`UPDATE jobs SET run_after = now()`);
    j = (await claim(pool))!;
    expect(await fail(pool, j, "boom")).toBe("failed");
    expect((await pool.query(`SELECT * FROM exceptions`)).rowCount).toBe(1);
  });

  it("runOnce completes a handled job", async () => {
    await enqueue(pool, "noop", {});
    expect(await runOnce(pool, { noop: async () => {} })).toBe(true);
    expect((await pool.query(`SELECT status FROM jobs`)).rows[0].status).toBe("done");
  });
});

describe("locked email", () => {
  it("renders the exact approved wording", () => {
    const e = renderInitialEmail({ company: "Acme Roofing", firstName: "Dana",
      findings: ["a", "b", "c"], senderName: "Micah", optInUrl: "https://rooflinewebsites.com/t/abc" });
    expect(e.subject).toBe("A new website for Acme Roofing");
    expect(e.body).toBe(LOCKED_BODY.replace("[First Name]", "Dana").replace("[X]", "a").replace("[Y]", "b")
      .replace("[Z]", "c").replaceAll("[Company]", "Acme Roofing").replace("[Name]", "Micah").replace("[Link]", "https://rooflinewebsites.com/t/abc"));
    expect(e.body).toContain("or enter it here: https://rooflinewebsites.com/t/abc. No obligation.");
    expect(e.body).not.toMatch(/Want to see it/);
  });
  it("refuses to pad findings", () => {
    expect(() => renderInitialEmail({ company: "A", firstName: null,
      findings: ["a", "b", ""] as [string, string, string], senderName: "M", optInUrl: "https://x.test/t" })).toThrow();
  });
});

describe("send gate", () => {
  it("blocks sending when the site couldn't be built on reply (no Google listing, not qualified)", async () => {
    const id = await prospect(await publishNicheVersion(pool, roofing));
    const g = await checkInitialEmailGate(pool, id);
    expect(g.ok).toBe(false);
    expect(g.reasons.join()).toMatch(/no Google listing/);
    expect(g.reasons.join()).toMatch(/not qualified/);
  });

  it("passes when every prerequisite is met, findings in priority order", async () => {
    const id = await prospect(await publishNicheVersion(pool, roofing));
    await makeSendable(id);
    expect((await checkInitialEmailGate(pool, id)).reasons).toEqual(["fit check not run"]);
    const fit = (v: object) => pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('prospect',$1,'fit_check','claude',$2)`, [String(id), v]);
    await fit({ roofer: false, siteNeedsUs: true, reason: "siding company" });
    expect((await checkInitialEmailGate(pool, id)).reasons).toEqual(["not mainly a roofer"]);
    await fit({ roofer: true, siteNeedsUs: false, reason: "modern site" });
    expect((await checkInitialEmailGate(pool, id)).reasons).toEqual(["site already looks good"]);
    await fit({ roofer: true, siteNeedsUs: true, reason: "dated site" });
    const g = await checkInitialEmailGate(pool, id);
    expect(g.reasons).toEqual([]);
    expect(g.findings![0]).toBe("a tap-to-call button on mobile");
  });

  it("blocks when paused or suppressed", async () => {
    const id = await prospect(await publishNicheVersion(pool, roofing));
    await makeSendable(id);
    await pool.query(`INSERT INTO suppressions(channel,address,reason) VALUES ('email','owner@acmeroof.test','unsub')`);
    await pool.query(`UPDATE settings SET outreach_paused = true`);
    const g = await checkInitialEmailGate(pool, id);
    expect(g.reasons).toEqual(expect.arrayContaining(["outreach is paused", "address is on suppression list"]));
  });
});

describe("sms consent", () => {
  it("records evidence and STOP suppresses", async () => {
    const id = await prospect(await publishNicheVersion(pool, roofing));
    const phone = await grantSms(pool, id, "(206) 555-0142", "Sure, text me at 206-555-0142", "email_reply:1");
    expect(phone).toBe("+12065550142");
    expect(isStopMessage(" STOP ")).toBe(true);
    await withdrawSms(pool, phone, "STOP", "sms:1");
    expect((await pool.query(`SELECT sms_state FROM prospects`)).rows[0].sms_state).toBe("withdrawn");
    await expect(grantSms(pool, id, phone, "ok", "email_reply:2")).rejects.toThrow(/suppressed/);
    expect(toE164("123")).toBeNull();
  });
});

import { renderNoWebsiteEmail, LOCKED_NO_SITE_BODY } from "../src/outreach/template.js";
describe("no-website email", () => {
  it("renders approved wording with verified listing facts", () => {
    const e = renderNoWebsiteEmail({ company: "Acme Roofing", firstName: null, reviewCount: 12, rating: 4.6, senderName: "Micah", optInUrl: "https://rooflinewebsites.com/t/x" });
    expect(e.subject).toBe("A website for Acme Roofing");
    expect(e.body).toContain("Hi Acme Roofing team,");
    expect(e.body).toContain("You have 12 reviews averaging 4.6 stars, but no website linked to your listing");
    expect(e.body.split("\n").length).toBe(LOCKED_NO_SITE_BODY.split("\n").length);
  });
  it("refuses unverified or thin data", () => {
    expect(() => renderNoWebsiteEmail({ company: "A", firstName: null, reviewCount: 3, rating: 5, senderName: "M", optInUrl: "https://x.test/t" })).toThrow();
  });
  it("gate uses listing facts instead of audit, still needs approved preview", async () => {
    const v = await publishNicheVersion(pool, roofing);
    const id = Number((await pool.query(`INSERT INTO prospects(niche_version_id, business_name, outreach_template,
      google_rating, google_review_count, contact_email, contact_verified) VALUES ($1,'NoSite Roofing','no_website',4.7,20,'a@b.test',true)
      RETURNING id`, [v])).rows[0].id);
    let g = await checkInitialEmailGate(pool, id);
    expect(g.ok).toBe(false);
    expect(g.reasons.join()).toMatch(/website is none|not approved/);
    await pool.query(`UPDATE settings SET outreach_paused=false`);
    await transition(pool, id, "prospect_state", "qualified", "t");
    for (const s of ["build_queued", "building", "reviewing", "approved", "ready_to_send"]) await transition(pool, id, "website_state", s, "t");
    const pv = await pool.query(`INSERT INTO previews(prospect_id, version, content_hash, token) VALUES ($1::bigint,1,'h','tok' || $1::text) RETURNING id`, [id]);
    await pool.query(`INSERT INTO reviews(preview_id, verdict, checks, reviewer) VALUES ($1,'approved','{}','r')`, [pv.rows[0].id]);
    g = await checkInitialEmailGate(pool, id);
    expect(g).toMatchObject({ ok: true, template: "no_website" });
  });
});

import { refreshNiche } from "../src/niches/registry.js";
describe("niche refresh", () => {
  it("moves only uncontacted prospects to the new config", async () => {
    const v1 = await publishNicheVersion(pool, roofing);
    await activateNicheVersion(pool, v1, "t");
    const fresh = await prospect(v1);
    const contacted = await prospect(v1, { normalized_domain: "b.test" });
    await pool.query(`INSERT INTO messages(prospect_id, channel, direction, body) VALUES ($1,'email','outbound','x')`, [contacted]);
    const r = await refreshNiche(pool, { ...roofing, brand: { ...roofing.brand, tagline: "changed" } }, "t");
    expect(r.moved).toBe(1);
    const v = async (id: number) => Number((await pool.query(`SELECT niche_version_id FROM prospects WHERE id=$1`, [id])).rows[0].niche_version_id);
    expect(await v(fresh)).toBe(r.version);
    expect(await v(contacted)).toBe(v1);
  });
});

import { emailFooter } from "../src/outreach/template.js";
describe("email footer", () => {
  it("requires a postal address and https unsubscribe link", () => {
    const f = emailFooter("Roofline Websites, PO Box 2106, Woodinville, WA 98072", "https://rooflinewebsites.com/u/abc");
    expect(f).toContain("PO Box 2106, Woodinville, WA 98072");
    expect(f).toContain("unsubscribe");
    expect(() => emailFooter(null, "https://x.test/u")).toThrow(/postal address/);
    expect(() => emailFooter("addr", "http://x.test/u")).toThrow(/https/);
  });
});

import { renderMainEmail } from "../src/outreach/template.js";
describe("main email (B)", () => {
  it("renders the approved wording with link, sender and niche", () => {
    const e = renderMainEmail({ company: "Acme Roofing", firstName: "Dana", findings: ["a", "b", "c"], senderName: "Cole",
      optInUrl: "https://rooflinewebsites.com/s/tok", nichePlural: "roofers" });
    expect(e.subject).toBe("A new website for Acme Roofing");
    expect(e.body).toContain("I noticed your website is missing a, b, and c. I put together a short audit");
    expect(e.body).toContain("You can see both here: https://rooflinewebsites.com/s/tok. Or just reply with your cell number");
    expect(e.body.endsWith("—Cole\nI build websites just for roofers.")).toBe(true);
  });
});

import { handleInstantlyEvent } from "../src/outreach/replies.js";
describe("instantly events", () => {
  it("bounce suppresses; duplicate events are ignored; sent advances state", async () => {
    const id = await prospect(await publishNicheVersion(pool, roofing));
    await makeSendable(id);
    expect(await handleInstantlyEvent(pool, { event_type: "email_sent", lead_email: "owner@acmeroof.test", email_id: "e1" })).toEqual({ handled: "email_sent" });
    expect((await pool.query(`SELECT prospect_state, website_state FROM prospects WHERE id=$1`, [id])).rows[0]).toEqual({ prospect_state: "contacted", website_state: "sent" });
    expect(await handleInstantlyEvent(pool, { event_type: "email_sent", lead_email: "owner@acmeroof.test", email_id: "e1" })).toEqual({ duplicate: true });
    await handleInstantlyEvent(pool, { event_type: "email_bounced", lead_email: "owner@acmeroof.test", email_id: "e2" });
    expect((await pool.query(`SELECT email_state FROM prospects WHERE id=$1`, [id])).rows[0].email_state).toBe("suppressed");
    expect((await pool.query(`SELECT 1 FROM suppressions WHERE address='owner@acmeroof.test'`)).rowCount).toBe(1);
  });
});

import { renderMainEmailAny } from "../src/outreach/template.js";
describe("2-finding email", () => {
  it("only the finding line changes", () => {
    const base = { company: "Acme Roofing", firstName: "Dana", senderName: "Cole", optInUrl: "https://rooflinewebsites.com/s/t", nichePlural: "roofers" };
    const two = renderMainEmailAny({ ...base, findings: ["a", "b"] });
    const three = renderMainEmailAny({ ...base, findings: ["a", "b", "c"] });
    expect(two.body).toContain("I noticed your website is missing a and b. I put together a short audit");
    expect(two.body.replace("missing a and b.", "")).toBe(three.body.replace("missing a, b, and c.", ""));
    expect(() => renderMainEmailAny({ ...base, findings: ["a"] })).toThrow();
  });
});

import { pageMatchesBusiness } from "../src/research/inspect.js";
describe("site identity", () => {
  it("rejects a placeholder page and accepts the real business", () => {
    const e = { name: "Edmonds Roof Repair", phone: "(425) 555-0199", domain: "edmondsroofrepair.com" };
    expect(pageMatchesBusiness("Public Email Service\nWelcome to our public email service!", e)).toBe(false);
    expect(pageMatchesBusiness("Roofing in Edmonds, WA. Call today", e)).toBe(true);
    expect(pageMatchesBusiness("Call 425-555-0199 for a free roof estimate", e)).toBe(true);
    expect(pageMatchesBusiness("Best Roofing Company - quality roof repair", e)).toBe(false);
  });
});

import { renderEmailA, emailFooterA } from "../src/outreach/template.js";
describe("email version A", () => {
  const base = { firstName: "ben", senderName: "Cole", reviewCount: 87, rating: 4.9 };
  it("uses the reviews hook only when the audit proved reviews are missing", () => {
    const e = renderEmailA({ ...base, findings: ["customer reviews on the site", "a tap-to-call button"], codes: ["no_reviews_shown", "no_tap_to_call"] });
    expect(e.subject).toBe("Question about your website");
    expect(e.body).toContain("Hi Ben,");
    expect(e.body).toContain("You've got 87 great Google reviews, but none of them show up on the site, and it's missing a tap-to-call button.");
    const g = renderEmailA({ ...base, firstName: null, findings: ["a tap-to-call button", "a way to request an estimate"], codes: ["no_tap_to_call", "no_estimate_cta"] });
    expect(g.body).toContain("Hi there,");
    expect(g.body).toContain("It's missing a tap-to-call button and a way to request an estimate.");
  });
  it("never contains links and needs 2 findings", () => {
    const e = renderEmailA({ ...base, findings: ["a", "b"], codes: ["x", "y"] });
    expect(e.body + emailFooterA("Roofline Websites, PO Box 2106, Woodinville, WA 98072")).not.toMatch(/https?:/);
    expect(() => renderEmailA({ ...base, findings: ["a"], codes: ["x"] })).toThrow();
    expect(() => emailFooterA(null)).toThrow(/postal/);
  });
});
import { looksEnglish } from "../src/research/inspect.js";
describe("language check", () => {
  it("flags a non-English roofing page", () => {
    const id = "Atap rumah lebih kokoh, aman, dan siap hadapi cuaca ekstrem. WeatherPro Roof menghadirkan layanan penggantian dan perbaikan atap rumah dengan pengerjaan rapi dan material berkualitas untuk rumah anda di seluruh kota dengan harga terjangkau dan garansi resmi dari kami untuk setiap proyek atap yang kami kerjakan bersama tim profesional.";
    const en = "We are a family owned roofing company and we serve the whole area. Call us for a free estimate on your roof repair or replacement. Our team is licensed and insured, and we stand behind our work with a warranty that is easy to understand for you and your home or business in the city.";
    expect(looksEnglish(id)).toBe(false);
    expect(looksEnglish(en)).toBe(true);
  });
});

import { checkLead } from "../src/leads/leads.js";
describe("lead checks", () => {
  const ok = { name: "Dana Smith", phone: "(253) 555-0142", zip: "98402", service: "Roof Repair", ts: String(Date.now() - 10_000) };
  it("accepts a real lead and rejects spam and junk", () => {
    expect(checkLead(ok)).toBeNull();
    expect(checkLead({ ...ok, company: "Acme SEO" })).toBe("spam");            // honeypot
    expect(checkLead({ ...ok, ts: String(Date.now()) })).toBe("spam");          // too fast
    expect(checkLead({ ...ok, message: "visit https://spam.test" })).toBe("spam");
    expect(checkLead({ ...ok, phone: "12345" })).toMatch(/phone/);
    expect(checkLead({ ...ok, zip: "ABC" })).toMatch(/ZIP/);
  });
});

import { creditFor } from "../src/billing/referrals.js";
describe("referral credit", () => {
  it("is $20 per active referral, capped at $120 (site free)", () => {
    expect([0, 1, 3, 6, 9].map(creditFor)).toEqual([0, 20, 60, 120, 120]);
  });
  it("emails a heads-up with the new bill when credit drops", async () => {
    const { creditChangeEmail } = await import("../src/billing/referrals.js");
    const down = creditChangeEmail(120, 100);
    expect(down.subject).toMatch(/Heads up/);
    expect(down.text).toContain("Your next bill will be $20/month (it was $0)");
    expect(creditChangeEmail(100, 120).text).toContain("Your website is now free");
  });
});

import { limited } from "../src/server/ratelimit.js";
describe("rate limits", () => {
  it("refuses after the limit and resets after the window", () => {
    const t = 1_000_000; const ip = "203.0.113.9";
    for (let i = 0; i < 8; i++) expect(limited("login", ip, t)).toBe(false);
    expect(limited("login", ip, t)).toBe(true);
    expect(limited("login", ip, t + 3_600_001)).toBe(false);
    expect(limited("login", "198.51.100.1", t)).toBe(false);
  });
});

import { applyOps, applyOverrides } from "../src/edits/overrides.js";
import { toOps } from "../src/edits/editor.js";
describe("site editor", () => {
  const base = { services: ["Roof Repair", "Roof Replacement"], serviceArea: ["Tacoma"] };
  it("applies allowed edits and keeps provenance", () => {
    const r = applyOps({}, toOps([
      { field: "services", action: "add", value: "", values: ["Metal Roofing"] },
      { field: "phone", action: "set", value: "253-555-0142", values: [] },
      { field: "highlight", action: "add", value: "Family-owned since 1998", values: [] },
    ]), base, 7);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.overrides.services).toEqual(["Roof Repair", "Roof Replacement", "Metal Roofing"]);
    expect(r.overrides.phone).toEqual({ display: "(253) 555-0142", e164: "+12535550142" });
    expect(r.overrides.sources).toEqual(["customer-request:7"]);
  });
  it("rejects bad input instead of guessing", () => {
    expect(applyOps({}, [{ field: "phone", value: "12" }], base, 1).ok).toBe(false);
    expect(applyOps({}, [{ field: "hours", value: ["Monday: 9-5"] }], base, 1).ok).toBe(false);
    expect(applyOps({}, [{ field: "services", action: "set", value: [] }], base, 1).ok).toBe(false);
    expect(applyOps({}, [{ field: "accent", value: "navy" }], base, 1).ok).toBe(false);
  });
  it("merges overrides into the brief", () => {
    const b: any = { services: ["A"], serviceArea: [], phone: "x", phoneE164: "+1", hours: null, facts: { years: 5, founded: null, highlights: ["Old"] }, branding: null, sources: ["g"], headline: null, servicesSource: "category" };
    const m = applyOverrides(b, { headline: "Hi", addHighlights: ["New"], removeHighlights: ["Old"], sources: ["customer-request:1"] });
    expect(m.headline).toBe("Hi"); expect(m.facts!.highlights).toEqual(["New"]); expect(m.sources).toEqual(["g", "customer-request:1"]);
  });
});

import { renderFollowUps } from "../src/outreach/template.js";
describe("approved follow-ups", () => {
  it("fills name/company, never links, falls back to 'there'", () => {
    const f = renderFollowUps({ firstName: "mike", senderName: "Cole", company: "Summit Ridge Roofing" });
    expect(f.fu1).toContain("Hi Mike,"); expect(f.fu1).toContain("Want me to send it over?");
    expect(f.fu2).toContain("the site I built for Summit Ridge Roofing"); expect(f.fu2).toContain('Just reply "send it" anytime.');
    expect(f.fu1 + f.fu2).not.toMatch(/https?:/);
    expect(renderFollowUps({ firstName: null, senderName: "Cole", company: "A Roofing" }).fu1).toContain("Hi there,");
  });
});

import { confirmedFirstName, LOCKED_A_SUBJECT_B } from "../src/outreach/template.js";
describe("email A subject test and confirmed names", () => {
  it("subject A names the company; B is the neutral question; body asks 'Can I send it over?'", () => {
    const e = renderEmailA({ firstName: "Erik", company: "Mears Roofing", senderName: "Cole", findings: ["a tap-to-call button", "a way to request an estimate"], codes: ["no_tap_to_call", "no_estimate_cta"], reviewCount: null, rating: null });
    expect(e.subject).toBe("Built a new site for Mears Roofing");
    expect(e.body).toContain("Can I send it over?");
    expect(LOCKED_A_SUBJECT_B).toBe("Question about your website");
  });
  it("only uses a first name their own email address confirms", () => {
    expect(confirmedFirstName("Erik", "erik@nwemerald.com")).toBe("Erik");
    expect(confirmedFirstName("Jesse", "jesse.q@x.com")).toBe("Jesse");
    expect(confirmedFirstName("Jesus", "info@exteriorsdoctor.com")).toBeNull();
    expect(confirmedFirstName("Bruce", "bruce@tacomaroofco.com")).toBe("Bruce");
    expect(confirmedFirstName("Al", "alpharoofing@gmail.com")).toBeNull();
    expect(confirmedFirstName(null, "erik@x.com")).toBeNull();
  });
});

describe("lead supply alert", () => {
  it("measures days of first emails left", async () => {
    const { supplyDays } = await import("../src/outreach/instantly.js");
    expect(supplyDays(0, 70)).toBe(0); expect(supplyDays(140, 70)).toBe(2); expect(supplyDays(5, 0)).toBe(Infinity);
  });
});

describe("prospect pool alert", () => {
  it("measures days of roofers left to check", async () => {
    const { poolDays } = await import("../src/automation/daily.js");
    expect(poolDays(3000, 1000)).toBe(3); expect(poolDays(10, 0)).toBe(Infinity);
  });
});

describe("prospect runway", () => {
  it("counts unsearched areas toward the runway and covers the US", async () => {
    const { runwayDays, AREAS } = await import("../src/automation/daily.js");
    expect(runwayDays(1000, 100, 40, 1000)).toBe(5);
    expect(AREAS.length).toBeGreaterThan(1500); expect(AREAS[0]).toContain("WA"); expect(new Set(AREAS).size).toBe(AREAS.length);
  });
});

describe("new-license feeds", () => {
  it("parses Florida roofing licensees issued recently", async () => {
    const { csvLine, floridaRow } = await import("../src/research/licensefeeds.js");
    const row = csvLine(`"06","CCC","DOE, JANE","SUNSHINE ROOFING LLC","","1 MAIN ST","","","TAMPA","FL","33601","29","1234567","C","A","11/20/2026","11/20/2026","08/31/2028","","","CCC1234567",""`);
    expect(floridaRow(row, new Date("2026-10-01"))).toMatchObject({ state: "FL", license: "CCC1234567", dba: "SUNSHINE ROOFING LLC", city: "TAMPA", issued: "2026-11-20" });
    expect(floridaRow(row, new Date("2026-12-01"))).toBeNull();
    const gc = [...row]; gc[1] = "CGC"; gc[3] = "SMITH BUILDERS"; expect(floridaRow(gc, new Date("2026-10-01"))).toBeNull();
  });
});

describe("two-step test (version Q)", () => {
  it("renders the locked first email and reply, and splits arms stably", async () => {
    const T = await import("../src/outreach/template.js");
    const e = T.renderEmailQ({ firstName: "dave", company: "Acme Roofing", senderName: "Cole" });
    expect(e).toEqual({ subject: "Quick question", body: "Hi Dave,\n\nIs this the right email for Acme Roofing? I had a quick question.\n\nCole" });
    expect(T.renderEmailQ({ firstName: null, company: "Acme Roofing", senderName: "Cole" }).body.startsWith("Hi,\n")).toBe(true);
    expect(T.renderQReply({ findings: ["a tap-to-call button", "an estimate form"], senderName: "Cole" }))
      .toBe("Thanks! I noticed a couple of issues with your current site (it's missing a tap-to-call button and an estimate form), so I built you a new one. It's ready now. Can I send it to you?\n\nCole");
    expect([0, 1, 2, 3, 4].map(T.abArm)).toEqual(["Q", "Q", "A1", "A2", "Q"]);
    expect(() => T.renderQReply({ findings: ["x"], senderName: "Cole" })).toThrow();
  });
});
