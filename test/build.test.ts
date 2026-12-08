import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { renderRidge, writePreview } from "../src/build/render.js";
import { reviewPreview } from "../src/build/review.js";
import { roofing } from "../src/niches/roofing.js";

const brief = { prospectId: 7, version: 1, businessName: "Acme Roofing", phone: "(509) 555-0100", phoneE164: "+15095550100",
  city: "Spokane, WA", serviceArea: [], services: [], hours: ["Monday: 8:00 AM – 4:00 PM"], rating: 4.9, reviewCount: 31,
  googleMapsUrl: "https://maps.google.com/?cid=1", sources: [], placeId: null, license: null, servicesSource: null };
const buy = "https://app.test/p/7/v1/buy";

describe("builder + reviewer", () => {
  it("approves a correct preview", async () => {
    const out = await writePreview(await mkdtemp(join(tmpdir(), "pv-")), renderRidge(brief, roofing.brand, { purchaseUrl: buy }));
    const r = await reviewPreview(out.path, brief, buy);
    expect(r.checks.filter((c) => !c.pass)).toEqual([]);
    expect(r.verdict).toBe("approved");
  }, 30000);

  it("catches an unsupported claim, wrong phone, and wrong purchase link", async () => {
    const html = renderRidge(brief, roofing.brand, { purchaseUrl: buy })
      .replace("we'll take it from there.", "we'll take it from there. Licensed and insured.")
      .replace('href="tel:+15095550100"', 'href="tel:+15095559999"')
      .replace(buy, "https://app.test/p/8/v1/buy");
    const dir = await mkdtemp(join(tmpdir(), "pv-")); const path = join(dir, "index.html"); await writeFile(path, html);
    const r = await reviewPreview(path, brief, buy);
    expect(r.verdict).toBe("edits");
    const failed = r.checks.filter((c) => !c.pass).map((c) => c.name);
    expect(failed).toEqual(expect.arrayContaining(["no unsupported claims", "tap-to-call matches verified phone", "purchase link tied to this prospect"]));
  }, 30000);

  it("allows license words only when verified, and keeps customer review text out of the claim check", async () => {
    const b3 = { ...brief, services: ["Roof repair"], license: { number: "ACMERL123AB", bonded: true, insured: true, since: 2016 } };
    const live = { rating: 4.9, count: 31, mapsUrl: null, reviews: [{ author: "Pat", authorUrl: null, photo: null, rating: 5,
      text: "Fast emergency replacement, certified crew, best in town!", when: "a month ago" }] };
    const out = await writePreview(await mkdtemp(join(tmpdir(), "pv-")), renderRidge(b3, roofing.brand, { purchaseUrl: buy, live }));
    const r = await reviewPreview(out.path, b3, buy);
    expect(r.checks.filter((c) => !c.pass)).toEqual([]);
  }, 30000);

  it("allows service words only when verified", async () => {
    const b2 = { ...brief, services: ["Roof repair", "Roof replacement"] };
    const out = await writePreview(await mkdtemp(join(tmpdir(), "pv-")), renderRidge(b2, roofing.brand, { purchaseUrl: buy }));
    expect((await reviewPreview(out.path, b2, buy)).verdict).toBe("approved");
  }, 30000);
});

import { accentPalette, agencyCredit, contrastWithWhite, displayName, logoUsable, parseColor, pickBrandColor } from "../src/build/branding.js";
describe("branding", () => {
  it("cleans legal suffixes from names", () => {
    expect(displayName("M G Wagner Co Inc Roofing")).toBe("MG Wagner Roofing");
    expect(displayName("Farha Roofing, LLC")).toBe("Farha Roofing");
    expect(displayName("Elite roofing LLC")).toBe("Elite Roofing");
    expect(displayName("Valiant Roofing & construction")).toBe("Valiant Roofing & Construction");
    expect(displayName("WD construction solutions llc")).toBe("WD Construction Solutions");
    expect(displayName("Bob and the roof guys")).toBe("Bob and the Roof Guys");
  });
  it("picks a used, clearly colored brand color and ignores greys", () => {
    expect(pickBrandColor(["rgb(255,255,255)", "rgb(30,30,30)", "rgb(200,30,40)", "rgb(200,30,40)", "rgb(120,120,120)"])).toBe("#c81e28");
    expect(pickBrandColor(["rgb(255,255,255)", "rgb(0,0,0)", "rgb(200,30,40)"])).toBeNull();
  });
  it("uses the brand color exactly and picks readable text for it", () => {
    const y = accentPalette("#ffd400");
    expect(y.accent).toBe("#ffd400");
    expect(y.on).toBe("#111827");
    expect(contrastWithWhite(parseColor(y.text)!)).toBeGreaterThanOrEqual(4.5);
    const b = accentPalette("#1764a4");
    expect(b.accent).toBe("#1764a4");
    expect(b.on).toBe("#ffffff");
  });
  it("detects agency credits but not site builders", () => {
    expect(agencyCredit("© 2024 Acme Roofing. Website by Hook Agency", [])).toMatch(/Hook Agency/);
    expect(agencyCredit("© 2024 Acme Roofing. Powered by Wix", [])).toBeNull();
    expect(agencyCredit("© 2024", ["https://www.scorpion.co/"])).toMatch(/scorpion/);
  });
  it("rejects tiny or odd-shaped logos", () => {
    expect(logoUsable(300, 90, "image/png", 20000)).toBe(true);
    expect(logoUsable(60, 20, "image/png", 2000)).toBe(false);
    expect(logoUsable(1600, 100, "image/jpeg", 90000)).toBe(false);
  });
});
describe("branding fixes", () => {
  it("strips keyword stuffing and ignores default link blue", () => {
    expect(displayName("Go Excel Construction : Roof Replacement Specialist")).toBe("Go Excel Construction");
    expect(displayName("Acme Roofing | Best Roofer in Tacoma")).toBe("Acme Roofing");
    expect(pickBrandColor(["rgb(0,0,238)", "rgb(0,0,238)", "rgb(0,0,238)"])).toBeNull();
    // What a visitor sees first wins: 2 blue top buttons beat 5 green buttons further down plus green borders.
    expect(pickBrandColor(["5|rgb(23,100,164)", "5|rgb(23,100,164)", ...Array(5).fill("1|rgb(28,173,112)"), ...Array(6).fill("0.3|rgb(27,174,112)")])).toBe("#1764a4");
  });
});

import { verifyFacts } from "../src/research/sitefacts.js";
describe("site facts", () => {
  const pages = [{ url: "https://a.test/", text: "Acme Roofing. Over 20 years of experience. Family-owned and operated. We install metal roofing and gutters in Tacoma and Puyallup." },
    { url: "https://a.test/about", text: "Founded in 2004 by Joe. GAF Certified contractor." }];
  it("keeps only quotes found on the cited page", () => {
    const f = verifyFacts({ yearsInBusiness: { years: 20, quote: "Over 20 years of experience", page: 0 }, foundedYear: { year: 2004, quote: "Founded in 2004", page: 1 },
      services: [{ name: "Metal roofing", quote: "metal roofing", page: 0 }, { name: "Solar", quote: "solar panels", page: 0 }],
      serviceAreas: [{ name: "Tacoma", quote: "Tacoma", page: 0 }], highlights: [{ text: "Family-owned", quote: "Family-owned and operated", page: 0 }, { text: "GAF Certified", quote: "GAF Certified", page: 0 }] }, pages, 2026);
    expect(f.yearsInBusiness?.years).toBe(20);
    expect(f.foundedYear?.year).toBe(2004);
    expect(f.services.map((s) => s.name)).toEqual(["Metal roofing"]);       // "solar panels" not on the page
    expect(f.highlights.map((h) => h.text)).toEqual(["Family-owned"]);     // GAF quote cited on the wrong page
  });
  it("drops contradictory year claims", () => {
    const f = verifyFacts({ yearsInBusiness: { years: 20, quote: "Over 20 years of experience", page: 0 }, foundedYear: null,
      services: [{ name: "Free Estimates", quote: "free estimate", page: 0 }], serviceAreas: [], highlights: [{ text: "Over 20 years of experience", quote: "Over 20 years of experience", page: 0 }] },
      [{ url: "u", text: "Over 20 years of experience. 15 years of business. Get a free estimate." }], 2026);
    expect(f.yearsInBusiness).toBeNull();
    expect(f.highlights).toEqual([]);
    expect(f.services).toEqual([]);
  });
});
describe("photos never run out", () => {
  it("gives every service card a photo even with many services", async () => {
    const { renderRidge } = await import("../src/build/render.js");
    const { roofing } = await import("../src/niches/roofing.js");
    const html = renderRidge({ prospectId: 1, version: 1, businessName: "Acme Roofing", phone: null, phoneE164: null, city: null, serviceArea: [],
      services: ["Shingle Roofing", "Roof Maintenance", "Roof Coatings", "Skylights", "Chimney Work", "Siding"], hours: null, rating: null, reviewCount: null,
      googleMapsUrl: null, placeId: "x", license: null, servicesSource: "website", sources: [], branding: null, facts: null }, roofing.brand, { purchaseUrl: "https://x.test/buy" });
    const cards = html.match(/<article class="card">[\s\S]*?<\/article>/g) ?? [];
    expect(cards.length).toBe(6);
    for (const c of cards) expect(c).toMatch(/<img /);
  });
});

describe("customer story and hero photo", () => {
  const own = "https://app.test/a/photo1";
  it("never puts an uploaded photo in the hero unless asked, and shows the story", async () => {
    const b = { ...brief, customPhotos: [own], sections: { team: [], gallery: [], warranty: null, financing: null, certifications: [],
      story: { title: "How we got started", text: "We started with one truck in 1998.\n\nStill family-run.", photo: "https://app.test/a/story1" } } } as any;
    const html = renderRidge(b, roofing.brand, { purchaseUrl: buy });
    const heroHtml = html.slice(html.indexOf('class="hero'), html.indexOf("</section>", html.indexOf('class="hero')));
    expect(heroHtml).not.toContain(own);
    expect(html).toContain('id="story"'); expect(html).toContain("We started with one truck in 1998.");
    expect(html).toContain("https://app.test/a/story1");
    const asHero = renderRidge({ ...b, heroPhoto: "https://app.test/a/hero1" }, roofing.brand, { purchaseUrl: buy });
    expect(asHero.slice(asHero.indexOf('class="hero'), asHero.indexOf("</section>", asHero.indexOf('class="hero')))).toContain("https://app.test/a/hero1");
    const out = await writePreview(await mkdtemp(join(tmpdir(), "pv-")), html);
    const r = await reviewPreview(out.path, b, buy);
    // fake test URLs: images and buy link cannot load here; every content check must pass
    expect(r.checks.filter((c: any) => !c.pass && !/broken images/.test(c.name)).map((c: any) => c.name)).toEqual([]);
  });
});

describe("customer edits: wording, sections, FAQ", () => {
  it("replaces keyed text, hides and reorders sections, adds FAQs", async () => {
    const { arrangeSections } = await import("../src/build/render.js");
    const text: Record<string, string> = {};
    renderRidge(brief as any, roofing.brand, { purchaseUrl: buy, collectText: text } as any);
    expect(text["services.title"]).toBe("What we do"); expect(text["hero.intro"]).toContain("Acme");
    const b = { ...brief, text: { "services.title": "Roofing done right", "faq.1.q": "" }, hidden: ["steps"], order: ["faq", "services"],
      faqExtra: [{ q: "Do you do gutters?", a: "Yes, we install seamless gutters." }] } as any;
    const html = renderRidge(b, roofing.brand, { purchaseUrl: buy });
    expect(html).toContain("Roofing done right"); expect(html).not.toContain("What we do");
    expect(html).not.toContain('id="steps"'); expect(html).toContain("Do you do gutters?");
    expect(html.indexOf('id="faq"')).toBeLessThan(html.indexOf('id="services"'));
    expect(arrangeSections('<section id="about">A</section>\n<section id="faq">F</section>\n', [], ["faq", "about"])).toBe('<section id="faq">F</section>\n<section id="about">A</section>\n');
  });
  it("validates edit ops", async () => {
    const { applyOps } = await import("../src/edits/overrides.js");
    const base = { services: ["Roof Repair"], serviceArea: [], textKeys: ["services.title"] };
    expect(applyOps({}, [{ field: "text", key: "nope", value: "x" }], base, 1).ok).toBe(false);
    expect(applyOps({}, [{ field: "hideSection", value: "estimate" }], base, 1).ok).toBe(false);
    const r = applyOps({}, [{ field: "text", key: "services.title", value: "<b>Hi</b>" }, { field: "hideSection", value: "faq" }, { field: "addFaq", key: "Do you do gutters?", value: "Yes." }], base, 1);
    expect(r.ok && r.overrides.text!["services.title"]).toBe("bHi/b");
    expect(r.ok && r.overrides.hidden).toEqual(["faq"]); expect(r.ok && r.overrides.faqExtra!.length).toBe(1);
  });
});

describe("style switcher", () => {
  it("offers 3 styles with different layouts and keeps the content", async () => {
    const { styleVariant, chooseDesign } = await import("../src/build/design.js");
    const D = chooseDesign("seed-x", ["Headline"], []);
    const layouts = [0, 1, 2].map((k) => styleVariant(D, k).layout);
    expect(new Set(layouts).size).toBe(3); expect(styleVariant(D, 3)).toEqual(D);
    const html = renderRidge(brief as any, roofing.brand, { purchaseUrl: buy, style: 1, styleUrl: (k: number) => `/p/x?s=${k}` } as any);
    expect(html).toContain("Style 2 of 3"); expect(html).toContain("/p/x?s=2"); expect(html).toContain("Acme");
    const live = renderRidge(brief as any, roofing.brand, { purchaseUrl: "#", leadUrl: "/l/x", style: 1 } as any);
    expect(live).not.toContain("Style 2 of 3");
  });
});

describe("SEO + AEO", () => {
  it("drops unverified claims from AI-written service pages", async () => {
    const { keepVerified } = await import("../src/build/servicepages.js");
    expect(keepVerified("We fix leaks fast. We're licensed and insured. Call today.", "roof repair")).toBe("We fix leaks fast. Call today.");
    expect(keepVerified("We're licensed in Washington.", "licensed")).toBe("We're licensed in Washington.");
  });
  it("live sites carry structured data, canonical, OG, FAQ schema and service pages", async () => {
    const b = { ...brief, services: ["Roof Repair", "Roof Replacement"], serviceArea: ["Spokane"],
      servicePages: { "roof-repair": { name: "Roof Repair", intro: "Leaks and storm damage fixed the right way in Spokane homes.", points: ["We find the source of the leak first."], faq: [{ q: "How do I know I need a repair?", a: "Water stains or missing shingles are common signs." }] } } } as any;
    const home = renderRidge(b, roofing.brand, { purchaseUrl: "#", leadUrl: "/l/x", siteUrl: "https://acme.test" } as any);
    expect(home).toContain('application/ld+json'); expect(home).toContain('"RoofingContractor"'); expect(home).toContain('"FAQPage"');
    expect(home).toContain('rel="canonical" href="https://acme.test/"'); expect(home).toContain('href="/services/roof-repair"'); expect(home).toContain("og:title");
    const page = renderRidge(b, roofing.brand, { purchaseUrl: "#", leadUrl: "/l/x", siteUrl: "https://acme.test", servicePage: "roof-repair" } as any);
    expect(page).toContain("<title>Roof Repair in Spokane"); expect(page).toContain("What to know"); expect(page).toContain('href="https://acme.test/services/roof-repair"');
    const preview = renderRidge(b, roofing.brand, { purchaseUrl: buy });
    expect(preview).not.toContain("application/ld+json");
  });
});

import { phoneCheck } from "../src/research/phones.js";
describe("phone check", () => {
  it("matches, flags a different number, and stays unknown without site data", () => {
    expect(phoneCheck("(425) 677-7070", ["4256777070", "8005551234"]).status).toBe("match");
    expect(phoneCheck("+1 425-671-5303", ["4256777070"])).toMatchObject({ status: "mismatch", site: "4256777070" });
    expect(phoneCheck("(425) 671-5303", []).status).toBe("unknown");
  });
});

import { liveHeadline } from "../src/build/render.js";
describe("live review numbers in headlines", () => {
  it("swaps in the live count and rating, leaves other headlines alone", () => {
    expect(liveHeadline("Rated 4.9 stars by 110 customers.", 4.9, 113)).toBe("Rated 4.9 stars by 113 customers.");
    expect(liveHeadline("77 reviews. One Auburn roofer.", 5, 80)).toBe("80 reviews. One Auburn roofer.");
    expect(liveHeadline("Roofing in Olympia, WA.", 5, 80)).toBe("Roofing in Olympia, WA.");
    expect(liveHeadline("Rated 4.9 stars by 110 customers.", null, null)).toBe("Rated 4.9 stars by 110 customers.");
  });
});

import { milesBetween } from "../src/build/looks.js";
describe("no-repeat rule near purchased sites", () => {
  const b = { ...brief, businessName: "Test Ridge Roofing", placeId: "pid-norepeat", city: "Tacoma, WA", services: ["Roof replacement", "Roof repair", "Gutters"] } as any;
  it("locks a purchased look and steers a nearby preview off its layout, color and photos", () => {
    let sold: any = null;
    renderRidge(b, roofing.brand, { purchaseUrl: "#", collectLook: (l) => { sold = l; } });
    expect(sold.photos.filter(Boolean).length).toBeGreaterThan(3);
    // The same business, rendered as a locked purchased site, keeps exactly that look.
    let again: any = null;
    renderRidge({ ...b, placeId: "someone-else" }, roofing.brand, { purchaseUrl: "#", look: { locked: sold }, collectLook: (l) => { again = l; } });
    expect(again).toEqual(sold);
    // A neighbour that would naturally get the same design is moved off it.
    let near: any = null;
    renderRidge(b, roofing.brand, { purchaseUrl: "#", look: { avoid: { combos: [`${sold.layout}|${sold.font}`], accents: [sold.accent], photos: sold.photos } }, collectLook: (l) => { near = l; } });
    expect(`${near.layout}|${near.font}`).not.toBe(`${sold.layout}|${sold.font}`);
    expect(near.accent).not.toBe(sold.accent);
    expect(near.photos.filter((p: string) => p && sold.photos.includes(p))).toEqual([]);
  });
  it("measures distance in miles", () => {
    expect(Math.round(milesBetween({ lat: 47.2529, lng: -122.4443 }, { lat: 47.6062, lng: -122.3321 }))).toBe(25); // Tacoma–Seattle
  });
});

describe("canvas templates in the mix", () => {
  it("each new layout renders with its own class and fonts", async () => {
    const { LAYOUTS, SKIN_FONTS } = await import("../src/build/design.js");
    expect(LAYOUTS.length).toBe(9);
    for (const l of ["craftsman", "steel", "neighbor", "reviewwall", "onecall"] as const) {
      const html = renderRidge(brief as any, roofing.brand, { purchaseUrl: buy, look: { locked: { layout: l, font: "", accent: "#1f4e79", photos: [] } } } as any);
      expect(html).toContain(`<body class="L-${l}">`);
      expect(html).toContain(`"${SKIN_FONTS[l]!.head}"`);
    }
  });
});
