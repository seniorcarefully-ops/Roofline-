import { describe, expect, it } from "vitest";
import * as S from "../src/build/studio/index.js";

const site = (o: Partial<Parameters<typeof S.renderStudio>[0]> = {}) => ({ kind: "local" as const, name: "Ace Painting Co", category: "Painting", town: "Bothell", address: "1 Main St, Bothell, WA", phone: "(425) 555-0142",
  mapsUrl: null, hours: [], rating: null, reviewCount: null, reviews: [], photos: [], summary: null, formNote: "Preview", ...o });

describe("Readypin studio", () => {
  it("has 25 designs and a niche for each kind of business", () => {
    expect(S.DESIGN_COUNT).toBe(25);
    expect(new Set(S.DESIGNS.map((d) => d.id)).size).toBe(25);
    expect(S.nicheFor("Janitorial Services").key).toBe("cleaning");
    expect(S.nicheFor("General", "Hammond Builders LLC").key).toBe("contractor");
    expect(S.nicheFor("Thai Kitchen Restaurant").key).toBe("food");
    expect(S.nicheFor("Offices of Mental Health Practitioners").key).toBe("therapy");
    expect(S.nicheFor(null, "Zzz LLC").key).toBe("local");
    for (const n of S.NICHES) expect(S.stockPhotos(n.photos).length).toBeGreaterThan(5);
  });
  it("renders every design for every niche with only real facts", () => {
    for (const n of S.NICHES) for (const d of S.DESIGNS) {
      const html = S.renderStudio(site({ category: n.label }), { design: d.id, seed: d.id * 3 });
      expect(html).toContain("Ace Painting Co");
      expect(html).not.toMatch(/undefined|NaN|\[object/);
      expect(html.replace(/<style>[\s\S]*?<\/style>/, "")).not.toMatch(/licensed|insured|guarantee|years of experience|#1 |best in/i);
      expect(html).toContain("Sample services");      // no services given: labeled as samples
      expect(html).not.toContain('id="work"');         // no own photos: no "Our work" gallery (stock never poses as their work)
      expect(html).not.toContain("Google reviews");    // no rating: none shown
    }
  });
  it("same design and seed give the same site; seeds vary it", () => {
    const a = S.renderStudio(site(), { design: 7, seed: 11 }), b = S.renderStudio(site(), { design: 7, seed: 11 });
    expect(a.replace(/© \d+/, "")).toBe(b.replace(/© \d+/, ""));
    const looks = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((seed) => { const r = S.resolve(site(), { design: 7, seed }); return `${r.pal[0]}|${r.font.head}|${r.stock[0]?.id}|${r.headline}`; }));
    expect(looks.size).toBeGreaterThan(5);
  });
  it("uses the owner's services and own photos when we have them", () => {
    const html = S.renderStudio(site({ photos: ["/p/1", "/p/2", "/p/3", "/p/4"], rating: 4.8, reviewCount: 12 }), { design: 2, seed: 5, services: ["Cabinet refinishing", "Exterior painting"] });
    expect(html).toContain("Cabinet refinishing"); expect(html).not.toContain("Sample services");
    expect(html).toContain('id="work"'); expect(html).toContain("12 Google reviews");
  });
  it("picks unseen designs first", () => {
    const shown: { design: number; seed: number }[] = [];
    for (let i = 0; i < 25; i++) { const p = S.nextPick(site(), shown, 99); expect(shown.some((s) => s.design === p.design)).toBe(false); shown.push(p); }
    expect(new Set(shown.map((s) => s.design)).size).toBe(25);
    expect(S.nextPick(site(), shown, 99).design).toBeGreaterThan(0);
  });
});
