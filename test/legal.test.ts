import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { freshDb } from "./helpers.js";
import { renewalText } from "../src/billing/checkout.js";
import { renderDoc } from "../src/server/home.js";
import { disputeEvidence } from "../src/billing/disputes.js";
import { publishNicheVersion } from "../src/niches/registry.js";
import { roofing } from "../src/niches/roofing.js";

const brand = { name: "Roofline Websites", domain: "rooflinewebsites.com", colors: { primary: "#000", accent: "#f00" }, tagline: "t", postalAddress: "x" } as any;

describe("renewal disclosure", () => {
  it("states price, monthly renewal, how to cancel, and terms", () => {
    const t = renewalText("website", "https://rooflinewebsites.com");
    expect(t).toContain("$150/month");
    expect(t).toMatch(/renewing every month until you cancel/);
    expect(t).toContain("Cancel anytime from your dashboard");
    expect(t).toContain("https://rooflinewebsites.com/terms");
  });
  it("free month and pre-order say when charging starts", () => {
    expect(renewalText("website", "https://x", { trialDays: 30 })).toMatch(/^Free for 30 days .*before your first charge/);
    expect(renewalText("sms", "https://x", { preorder: true })).toMatch(/^Pre-order: nothing is charged until/);
  });
});

describe("terms and privacy", () => {
  it("terms cover identity, auto-renewal, cancellation, refunds, price changes and law", () => {
    const t = renderDoc(brand, "terms");
    for (const s of ["trade name of", "PO Box 2106, Woodinville, WA 98072", "hello@rooflinewebsites.com", "renews automatically every month",
      "Cancel anytime online", "Refunds", "30 days before any price change", "State of Washington"]) expect(t).toContain(s);
  });
  it("privacy has contact email and postal address", () => {
    const p = renderDoc(brand, "privacy");
    expect(p).toContain("hello@rooflinewebsites.com");
    expect(p).toContain("PO Box 2106");
  });
});

describe("dispute evidence", () => {
  let pool: pg.Pool;
  beforeAll(async () => { pool = await freshDb(); });
  afterAll(async () => { await pool?.end(); });
  it("uses only our records and never invents facts", async () => {
    expect((await disputeEvidence(pool, "cus_missing")).found).toBe(false);
    const v = await publishNicheVersion(pool, roofing);
    const p = (await pool.query(`INSERT INTO prospects(niche_version_id, business_name) VALUES ($1,'Acme Roofing') RETURNING id`, [v])).rows[0].id;
    await pool.query(`INSERT INTO customers(prospect_id, stripe_customer_id, livemode) VALUES ($1,'cus_1',true)`, [p]);
    const ev = await disputeEvidence(pool, "cus_1");
    expect(ev.found).toBe(true);
    expect(ev.lines.join("\n")).toContain("Acme Roofing");
    expect(ev.lines.join("\n")).not.toMatch(/went live|inquir|Logged in/);
  });
});
