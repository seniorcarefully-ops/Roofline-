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
    expect(page).toContain("Leads from your website"); expect(page).toContain("save $25/month"); expect(page).toContain("6 more to $0");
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
