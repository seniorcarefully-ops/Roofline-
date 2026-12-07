import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { freshDb } from "./helpers.js";
import { handleReceived, skipReason, verifySvix } from "../src/inbox/hello.js";

describe("hello@ inbox guards", () => {
  it("verifies Svix signatures and rejects tampering or stale ones", () => {
    const secret = "whsec_" + Buffer.from("0123456789abcdef0123456789abcdef").toString("base64");
    const body = '{"type":"email.received"}', id = "msg_1", ts = String(Math.floor(Date.now() / 1000));
    const sig = createHmac("sha256", Buffer.from("0123456789abcdef0123456789abcdef")).update(`${id}.${ts}.${body}`).digest("base64");
    expect(verifySvix(body, { id, timestamp: ts, signature: `v1,${sig}` }, secret)).toBe(true);
    expect(verifySvix(body + " ", { id, timestamp: ts, signature: `v1,${sig}` }, secret)).toBe(false);
    expect(verifySvix(body, { id, timestamp: String(Number(ts) - 600), signature: `v1,${sig}` }, secret)).toBe(false);
  });
  it("never answers automated senders, vendors, lists or our own address", () => {
    expect(skipReason("noreply@example.com", {}, "Hi")).toMatch(/automated/);
    expect(skipReason("someone@stripe.com", {}, "Hi")).toMatch(/vendor/);
    expect(skipReason("hello@rooflinewebsites.com", {}, "Hi")).toMatch(/loop/);
    expect(skipReason("bob@acmeroofing.com", { "auto-submitted": "auto-replied" }, "Hi")).toMatch(/auto/);
    expect(skipReason("bob@acmeroofing.com", { "list-unsubscribe": "<x>" }, "Hi")).toMatch(/list/);
    expect(skipReason("bob@acmeroofing.com", {}, "Out of office: back Monday")).toMatch(/auto reply/);
    expect(skipReason("bob@acmeroofing.com", {}, "Question about the site")).toBeNull();
  });
});

describe("hello@ inbox handling", () => {
  let pool: pg.Pool;
  beforeAll(async () => { pool = await freshDb(); });
  afterAll(async () => { await pool?.end(); });
  it("is idempotent and never calls the AI for automated mail", async () => {
    let calls = 0;
    const deps = { aiAnswer: async () => { calls++; return { category: "question", reply: null, escalate: false, reason: "" }; },
      fetchEmail: async () => ({ from: "Stripe <notifications@stripe.com>", subject: "Your receipt", text: "x", headers: {} }) };
    const r = await handleReceived(pool, "em_1", deps as any);
    expect(r).toMatchObject({ category: "skipped", replied: false });
    expect(await handleReceived(pool, "em_1", deps as any)).toEqual({ duplicate: true });
    expect(calls).toBe(0);
  });
  it("money and cancellation questions never get an automatic reply", async () => {
    const deps = { aiAnswer: async () => ({ category: "billing", reply: null, escalate: true, reason: "refund" }),
      fetchEmail: async () => ({ from: "Bob <bob@acmeroofing.com>", subject: "refund", text: "I want my money back", headers: {} }) };
    expect(await handleReceived(pool, "em_2", deps as any)).toMatchObject({ category: "billing", replied: false, escalate: true });
  });
});

import { buildWithRetry } from "../src/edits/editor.js";
describe("edit rebuild retries", () => {
  let pool: pg.Pool;
  beforeAll(async () => { pool = await freshDb(); });
  afterAll(async () => { await pool?.end(); });
  it("retries a failed rebuild and stops at the first approval", async () => {
    let n = 0;
    const out = await buildWithRetry(pool, 1, 3, async () => (++n < 2 ? { verdict: "error", error: "overloaded" } : { verdict: "approved" }));
    expect(out).toMatchObject({ verdict: "approved", attempts: 2 });
    let m = 0;
    const bad = await buildWithRetry(pool, 1, 3, async () => { m++; return { verdict: "needs_edits" }; });
    expect(bad).toMatchObject({ verdict: "needs_edits", attempts: 3 });
    expect(m).toBe(3);
  });
});
