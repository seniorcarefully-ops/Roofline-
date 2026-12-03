import { describe, expect, it } from "vitest";
import { evaluate } from "../src/owner/checkpoints.js";
const f = { emailed: 2000, sent: 4000, bounced: 20, replied: 40, viewed: 20, checkouts: 3, customers: 4 };
const st = (c: ReturnType<typeof evaluate>, id: string) => c.find((x) => x.id === id)!.status;
describe("launch checkpoints", () => {
  it("everything waits before week 2", () => expect(evaluate(f, 10).every((c) => c.status === "waiting")).toBe(true));
  it("healthy funnel is on track at week 8", () => expect(evaluate(f, 60).every((c) => c.status === "ok")).toBe(true));
  it("high bounces and low replies flag at week 2", () => {
    const c = evaluate({ ...f, bounced: 200, replied: 5 }, 15);
    expect(st(c, "w2_delivery")).toBe("behind"); expect(st(c, "w2_replies")).toBe("behind"); expect(st(c, "w4_checkout")).toBe("waiting");
  });
  it("viewers but no buy clicks flags at week 4", () => expect(st(evaluate({ ...f, checkouts: 0 }, 29), "w4_checkout")).toBe("behind"));
  it("zero customers flags at week 8", () => expect(st(evaluate({ ...f, customers: 0 }, 56), "w8_sales")).toBe("behind"));
  it("too little volume stays waiting", () => expect(st(evaluate({ ...f, emailed: 100, replied: 0 }, 20), "w2_replies")).toBe("waiting"));
});
