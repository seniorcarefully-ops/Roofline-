import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium, devices, type Browser } from "playwright";

export interface Finding { code: string; detail: string; sourceUrl: string; evidencePath: string }
export interface Branding { builder: string | null; footer: string; footerLinks: string[]; colors: string[]; phones?: string[]; logo: { src: string; w: number; h: number } | null }
export interface Inspection { ok: boolean; finalUrl: string | null; error?: string; findings: Finding[]; screenshot?: string; branding?: Branding; pages?: string[]; pageShots?: { url: string; path: string }[]; pageTexts?: { url: string; text: string }[] }

/** Launch Chromium through the environment proxy when one is set, so DNS matches the public internet. */
export function launchBrowser(): Promise<Browser> {
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  // The proxy only carries HTTPS; plain-HTTP pages are loaded directly.
  const p = proxy?.replace(/^https?:\/\//, "");
  return chromium.launch(p ? { args: [`--proxy-server=https=${p}`] } : {});
}

/** Ask Google public DNS whether a hostname exists. true = NXDOMAIN confirmed. */
export async function confirmedNoDns(hostname: string): Promise<boolean> {
  for (const type of ["A", "CNAME"]) {
    const r = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(hostname)}&type=${type}`);
    const d: any = await r.json();
    if (d.Status !== 3) return false; // anything but NXDOMAIN: not confirmed broken
  }
  return true;
}

const ESTIMATE = /(free\s+)?(estimate|quote|inspection|bid)/i;

interface PageMetrics { telCount: number; ctaCount: number; overflow: number; viewportMeta: boolean; links: string[];
  copyrightYear: number | null; reviewsShown: boolean; smallTextRatio: number; textNodes: number; pageText: string; branding: Branding; lang: string; formCount: number }

export interface Expect { name: string; phone: string | null; domain: string | null; city?: string | null; license?: string | null }
/** Page-only findings: shown on the audit page, never counted for qualifying or used in cold emails. */
export const SOFT_FINDINGS = new Set(["no_license_shown", "no_work_photos", "unclear_service_area", "phone_mismatch"]);

const GENERIC = new Set(["roof","roofs","roofing","roofers","roofer","repair","repairs","llc","inc","co","company","the","and","of","services","service","construction","contractors","contractor","exteriors","exterior","home","homes","pros","pro","group","solutions","gutters","gutter","siding","windows","corp","&"]);

/** Share of common English function words; US business sites are well above 4%. */
export function looksEnglish(text: string): boolean {
  const w = text.toLowerCase().match(/[a-z\u00c0-\u024f']+/g) ?? [];
  if (w.length < 40) return true; // too little text to judge
  const common = new Set(["the", "and", "to", "of", "a", "in", "for", "your", "we", "our", "you", "with", "is", "are", "on", "or", "us", "that", "it", "be"]);
  return w.filter((x) => common.has(x)).length / w.length >= 0.04;
}

/** True only if the loaded page plausibly belongs to this business (name word, phone, or domain text). */
export function pageMatchesBusiness(text: string, e: Expect): boolean {
  const t = text.toLowerCase();
  const digits = t.replace(/\D/g, "");
  const ph = (e.phone ?? "").replace(/\D/g, "").slice(-10);
  if (ph.length === 10 && (digits.includes(ph) || digits.includes(ph.slice(3)))) return true;
  const words = e.name.toLowerCase().split(/[^a-z0-9']+/).filter((w) => w.length >= 3 && !GENERIC.has(w));
  if (words.length && words.some((w) => new RegExp(`\\b${w}\\b`).test(t))) return true;
  if (!words.length && t.includes(e.name.toLowerCase())) return true;
  return false;
}

// Runs inside the page. Plain JS string so bundlers cannot inject helpers.
const PAGE_METRICS = `function (estimateSrc) {
  var est = new RegExp(estimateSrc, "i");
  function visible(el) {
    var r = el.getBoundingClientRect(), s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
  }
  var tel = Array.from(document.querySelectorAll('a[href^="tel:"]')).filter(visible);
  // Site builders (Duda, Wix...) often make buttons from divs, so look past a/button tags. Short text only, so big containers don't count.
  var ctas = Array.from(document.querySelectorAll("a, button, input[type=submit], [role=button], [onclick], [class*=button], [class*=btn], [class*=cta], [class*=quote]")).filter(visible)
    .filter(function (e) { var t = (e.innerText || e.value || "").trim(); return t.length > 0 && t.length <= 60 && est.test(t); });
  var host = location.hostname, seen = {};
  var links = Array.from(document.querySelectorAll("a[href]")).map(function (a) { try { return new URL(a.getAttribute("href"), location.href).href.split("#")[0]; } catch (e) { return ""; } })
    .filter(function (h) {
      try { var u = new URL(h); if (u.hostname !== host || !/^https?:$/.test(u.protocol) || seen[h]) return false; seen[h] = 1; return true; }
      catch (e) { return false; }
    }).slice(0, 25);
  var text = document.body ? document.body.innerText : "";
  var years = [], re = /(?:\\u00a9|&copy;|copyright)\\s*(?:\\d{4}\\s*[-\\u2013]\\s*)?(\\d{4})/gi, mm;
  while ((mm = re.exec(text))) years.push(parseInt(mm[1], 10));
  var revRe = /(testimonial|reviews?\\b|what (our )?(customers|clients) say|\\u2605)/i;
  var reviewsShown = revRe.test(text) || Array.from(document.querySelectorAll("a[href]")).some(function (a) {
    return /(review|testimonial)/i.test((a.getAttribute("href") || "") + " " + (a.textContent || ""));
  });
  var small = 0, total = 0, walker = document.createTreeWalker(document.body || document, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    var n = walker.currentNode, el = n.parentElement;
    if (!el || n.textContent.trim().length < 20 || !visible(el)) continue;
    total++; if (parseFloat(getComputedStyle(el).fontSize) < 12) small++;
  }
  return { telCount: tel.length, ctaCount: ctas.length,
    copyrightYear: years.length ? Math.max.apply(null, years) : null, reviewsShown: reviewsShown,
    smallTextRatio: total ? small / total : 0, textNodes: total,
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    viewportMeta: !!document.querySelector('meta[name="viewport"]'), links: links,
    lang: document.documentElement.lang || "", formCount: Array.from(document.querySelectorAll("form")).filter(function (f) { return visible(f) && f.querySelectorAll("input:not([type=hidden]),textarea").length >= 2; }).length, pageText: (document.title + "\\n" + text).slice(0, 50000), branding: branding() };
  function branding() {
    var html = document.documentElement.outerHTML.slice(0, 400000).toLowerCase();
    var gen = ((document.querySelector('meta[name="generator"]') || {}).content || "").toLowerCase();
    var builder = /wix/.test(gen) || html.indexOf("static.wixstatic.com") >= 0 ? "wix"
      : /squarespace/.test(gen) || html.indexOf("squarespace") >= 0 ? "squarespace"
      : html.indexOf("img1.wsimg.com") >= 0 || /godaddy|website builder/.test(gen) ? "godaddy"
      : html.indexOf("weebly") >= 0 ? "weebly" : html.indexOf("site123") >= 0 ? "site123"
      : /duda/.test(gen) || html.indexOf("multiscreensite") >= 0 || html.indexOf("dudaone") >= 0 ? "duda"
      : /wordpress/.test(gen) || html.indexOf("wp-content") >= 0 ? "wordpress" : null;
    var f = document.querySelector("footer") || document.body;
    var footer = (f.innerText || "").slice(-1500);
    var footerLinks = Array.from(f.querySelectorAll("a[href]")).map(function (a) { return a.href; }).filter(function (h) {
      try { return new URL(h).hostname !== location.hostname && /^https?:/.test(h); } catch (e) { return false; } }).slice(0, 30);
    var colors = [];
    // Weighted samples "w|color": what a visitor sees first (header, top buttons, theme color) counts most;
    // buttons further down, borders and text count little. Elements off-screen sideways or transparent are ignored.
    var vh = window.innerHeight || 900, vw = window.innerWidth || 1280;
    var seen = function (el) { var r = el.getBoundingClientRect(), cs = getComputedStyle(el); return visible(el) && Number(cs.opacity) > 0.1 && r.right > 0 && r.left < vw; };
    var top = function (el) { return el.getBoundingClientRect().top + (window.scrollY || 0) < vh; };
    var tc = document.querySelector('meta[name="theme-color"]'); if (tc && tc.content) colors.push("4|" + tc.content);
    Array.from(document.querySelectorAll("header, nav, [class*=header]")).slice(0, 20).forEach(function (el) {
      if (seen(el) && top(el)) colors.push("3|" + getComputedStyle(el).backgroundColor); });
    Array.from(document.querySelectorAll("button, .btn, .button, a[class*=btn], a[class*=button], input[type=submit], [class*=cta]")).slice(0, 80).forEach(function (el) {
      if (!seen(el)) return; var cs = getComputedStyle(el); colors.push((top(el) ? "5|" : "1|") + cs.backgroundColor); colors.push("0.3|" + cs.borderTopColor); });
    Array.from(document.querySelectorAll("a, h1, h2, h3")).slice(0, 120).forEach(function (el) { if (seen(el)) colors.push((top(el) ? "1|" : "0.5|") + getComputedStyle(el).color); });
    var logo = null, best = 0;
    Array.from(document.images).forEach(function (im) {
      var r = im.getBoundingClientRect(); if (!im.currentSrc && !im.src) return;
      var key = ((im.currentSrc || im.src) + " " + im.alt + " " + im.className + " " + im.id + " " + ((im.parentElement && im.parentElement.className) || "")).toLowerCase();
      var inHeader = !!im.closest("header, nav, [class*=header], [id*=header]");
      var score = (key.indexOf("logo") >= 0 ? 3 : 0) + (inHeader ? 2 : 0) + (r.top < 250 ? 1 : 0);
      if (score >= 3 && score > best && im.naturalWidth > 0) { best = score; logo = { src: im.currentSrc || im.src, w: im.naturalWidth, h: im.naturalHeight }; }
    });
    // Phone numbers the business publishes on its own site (tel: links count double), most used first. 10-digit US.
    var pc = {};
    var addP = function (s, w) { var d = String(s).replace(/\\D/g, ""); if (d.length === 11 && d[0] === "1") d = d.slice(1); if (d.length === 10 && /^[2-9]/.test(d)) pc[d] = (pc[d] || 0) + w; };
    Array.from(document.querySelectorAll('a[href^="tel:"]')).forEach(function (a) { addP(a.getAttribute("href").slice(4), 2); });
    ((document.body && document.body.innerText) || "").replace(/\\(?\\b[2-9]\\d{2}\\)?[\\s.-]?\\d{3}[\\s.-]\\d{4}\\b/g, function (m) { addP(m, 1); return m; });
    var phones = Object.keys(pc).sort(function (a, b) { return pc[b] - pc[a]; }).slice(0, 5);
    return { builder: builder, footer: footer, footerLinks: footerLinks, colors: colors, logo: logo, phones: phones };
  }
}`;


/** In-page: outline the element behind a finding in red, with a short label, and scroll it into view. Returns false if nothing specific to point at. */
const HIGHLIGHT = String.raw`function (code, arg) {
  var old = document.getElementById("__rl_hl"); if (old) old.remove();
  function vis(el) { var r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; }
  // Cookie banners, chat bubbles and sticky bars would cover the spot: hide fixed/sticky layers that don't contain it.
  function clearOverlays(el) {
    Array.from(document.body.querySelectorAll("*")).forEach(function (x) { var p = getComputedStyle(x).position;
      if ((p === "fixed" || p === "sticky") && !x.contains(el) && x.id !== "__rl_hl") x.style.setProperty("display", "none", "important"); });
  }
  // Desktop-only pages are drawn wider and shrunk onto the phone; scale the outline and label so they stay readable.
  var k = Math.max(1, window.innerWidth / (screen.width || window.innerWidth));
  function mark(el, label, clampRight) {
    clearOverlays(el);
    var r0 = el.getBoundingClientRect(); window.scrollTo(0, Math.max(0, r0.top + window.scrollY - 160 * k));
    // Anything still covering the spot (e.g. a cookie banner inside a shadow root): hide the top-level layer it belongs to.
    for (var tries = 0; tries < 6; tries++) {
      var rc = el.getBoundingClientRect(), hit = document.elementFromPoint(Math.min(Math.max(rc.left + rc.width / 2, 1), window.innerWidth - 1), Math.min(Math.max(rc.top + Math.min(rc.height, 40) / 2, 1), window.innerHeight - 1));
      if (!hit || hit === el || el.contains(hit) || hit.contains(el)) break;
      var top = hit; while (top.parentElement && top.parentElement !== document.body && top.parentElement !== document.documentElement) top = top.parentElement;
      if (top === document.body || top.contains(el)) break;
      top.style.setProperty("display", "none", "important");
    }
    var r = el.getBoundingClientRect(), W = window.innerWidth;
    var left = Math.max(4, r.left - 6), top = Math.max(4, r.top - 6), width = Math.min(r.width + 12, (clampRight ? W + 40 : W - 8) - left), height = Math.min(r.height + 12, window.innerHeight - top - 4);
    var d = document.createElement("div"); d.id = "__rl_hl";
    d.style.cssText = "position:fixed;left:" + left + "px;top:" + top + "px;width:" + width + "px;height:" + Math.max(height, 24 * k) + "px;border:" + (4 * k) + "px solid #ef4444;border-radius:" + (10 * k) + "px;z-index:2147483647;pointer-events:none;box-shadow:0 0 0 9999px rgba(0,0,0,.28)";
    var t = document.createElement("div"); t.textContent = label;
    t.style.cssText = "position:absolute;left:-4px;" + (top > 44 * k ? "top:" + (-38 * k) + "px" : "top:calc(100% + " + (6 * k) + "px)") + ";background:#ef4444;color:#fff;font:700 " + (15 * k) + "px -apple-system,system-ui,sans-serif;padding:" + (6 * k) + "px " + (11 * k) + "px;border-radius:" + (8 * k) + "px;white-space:nowrap";
    d.appendChild(t); document.body.appendChild(d); return true;
  }
  function textEls(test) {
    var out = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) { var n = w.currentNode, el = n.parentElement; if (el && vis(el) && test(n.textContent, el)) out.push(el); }
    return out;
  }
  if (code === "mobile_overflow") {
    var best = null, right = window.innerWidth + 8;
    Array.from(document.body.querySelectorAll("*")).forEach(function (el) { var r = el.getBoundingClientRect(); if (r.width > 0 && r.height > 20 && r.right > right && r.width < window.innerWidth * 4) { right = r.right; best = el; } });
    if (best) return mark(best, "Wider than the phone screen", true);
    // No mobile viewport: the phone shows a shrunken desktop page. Outline the first screen.
    var first = document.body.firstElementChild;
    return !document.querySelector('meta[name="viewport"]') && first && vis(first) ? mark(first, "Desktop page shrunk onto a phone") : false;
  }
  if (code === "small_text") {
    var el = textEls(function (t, e) { return t.trim().length >= 20 && parseFloat(getComputedStyle(e).fontSize) < 12; })[0];
    return el ? mark(el, "Text too small to read (" + Math.round(parseFloat(getComputedStyle(el).fontSize)) + "px)") : false;
  }
  if (code === "no_tap_to_call") {
    var digits = String(arg || "").replace(/\D/g, "").slice(-7);
    var ph = digits.length === 7 ? textEls(function (t, e) { return t.replace(/\D/g, "").indexOf(digits) >= 0 && !e.closest("a[href^='tel:']") && t.length < 80; })[0] : null;
    if (ph) return mark(ph, "Phone number can't be tapped to call");
    var hd = document.querySelector("header, nav, [class*=header]");
    return hd && vis(hd) ? mark(hd, "No tap-to-call button") : false;
  }
  if (code === "no_estimate_cta") {
    var top = document.querySelector("header, [class*=hero], [class*=banner], main section, section") ;
    return top && vis(top) ? mark(top, "No way to request an estimate") : false;
  }
  if (code === "stale_copyright") {
    var y = String(arg);
    var c = textEls(function (t) { return /©|copyright/i.test(t) && t.indexOf(y) >= 0; })[0];
    return c ? mark(c, "Still says © " + y) : false;
  }
  if (code === "broken_links") {
    var a = Array.from(document.querySelectorAll("a[href]")).filter(vis).find(function (x) { return (arg || []).indexOf(x.href.split("#")[0]) >= 0; });
    return a ? mark(a, "This link is broken") : false;
  }
  return false;
}`;

/**
 * Load a site as an iPhone and run deterministic checks. Read-only: never
 * submits forms or clicks anything that could contact the business.
 */
async function inspectOne(url: string, outDir: string, browser?: Browser, expect?: Expect): Promise<Inspection> {
  const own = !browser;
  const b = browser ?? (await launchBrowser());
  await mkdir(outDir, { recursive: true });
  const ctx = await b.newContext({ ...devices["iPhone 13"], deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const findings: Finding[] = [];
  let bytes = 0;
  page.on("response", (r) => { const l = Number(r.headers()["content-length"]); if (l > 0) bytes += l; });
  try {
    let res;
    try {
      res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
    } catch (e) {
      return { ok: false, finalUrl: null, error: e instanceof Error ? e.message.split("\n")[0] : String(e), findings };
    }
    await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
    const finalUrl = page.url();
    if (!res || res.status() >= 400) return { ok: false, finalUrl, error: `HTTP ${res?.status()}`, findings };

    const shot = join(outDir, "mobile-top.png");
    await page.screenshot({ path: shot });
    const full = join(outDir, "mobile-full.png");
    // Very long pages made full-page screenshots huge and crashed the daily job (out of memory). Cap the height.
    const fullH = Math.min(await page.evaluate("document.documentElement.scrollHeight").catch(() => 4000) as number, 6000);
    await page.screenshot({ path: full, fullPage: true, clip: { x: 0, y: 0, width: page.viewportSize()?.width ?? 390, height: Math.max(fullH, 1) } }).catch(() => {});
    const add = (code: string, detail: string, evidencePath = shot) =>
      findings.push({ code, detail, sourceUrl: finalUrl, evidencePath });

    if (new URL(finalUrl).protocol !== "https:")
      add("no_https", `Site loads over plain HTTP (${finalUrl}); browsers mark it "Not secure".`);

    const m: PageMetrics = await page.evaluate(`(${PAGE_METRICS})(${JSON.stringify(ESTIMATE.source)})`);
    // Never audit a page that isn't this business (parked domain, placeholder, other company).
    // A US roofer's site in another language is almost always hijacked or not theirs.
    if (expect && !looksEnglish(m.pageText))
      return { ok: false, finalUrl, error: `site_mismatch: page is not in English${m.lang ? ` (${m.lang})` : ""}`, findings: [] };
    if (expect && !pageMatchesBusiness(m.pageText, expect))
      return { ok: false, finalUrl, error: "site_mismatch: page does not show this business's name or phone", findings: [] };

    // Check the whole site, not just the homepage: a thing is "missing" only if no page has it.
    const KEY = /(contact|estimate|quote|about|service|roof|review|testimonial|gallery|project|area|repair|replace)/i;
    const sub = [...new Set(m.links.map((l) => l.split("#")[0]!))].filter((l) => l && l !== finalUrl && !/\.(pdf|jpe?g|png|gif|webp|zip)$/i.test(l)
      && !/\/(cart|checkout|login|log-in|sign-?in|account|my-account|privacy|privacy-policy|terms|terms-of-service|cookie|search|wp-admin|feed|tag|category|author)(\/|$|\?)/i.test(l))
      .sort((a, b) => Number(KEY.test(b)) - Number(KEY.test(a))).slice(0, 7);
    const pages: { url: string; m: PageMetrics; shot: string }[] = [{ url: finalUrl, m, shot }];
    for (const url of sub) {
      try {
        const r = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20000 });
        if (!r || r.status() >= 400) continue;
        await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
        if (new URL(page.url()).hostname.replace(/^www\./, "") !== new URL(finalUrl).hostname.replace(/^www\./, "")) continue;
        const pm = await page.evaluate(`(${PAGE_METRICS})(${JSON.stringify(ESTIMATE.source)})`) as PageMetrics;
        const ps = join(outDir, `page-${pages.length}.png`);
        await page.screenshot({ path: ps }).catch(() => {});
        pages.push({ url: page.url(), m: pm, shot: ps });
      } catch { /* skip pages that fail to load */ }
    }
    const n = pages.length, onN = n > 1 ? `any of the ${n} pages we checked` : "the homepage";
    if (pages.every((p) => p.m.telCount === 0)) add("no_tap_to_call", `No tap-to-call (tel:) link on ${onN} on a phone.`);
    if (pages.every((p) => p.m.ctaCount === 0 && p.m.formCount === 0))
      add("no_estimate_cta", `No button, link or form to request an estimate, quote, or inspection on ${onN}.`, full);
    const wide = pages.filter((p) => p.m.overflow > 8 || !p.m.viewportMeta);
    if (wide.some((p) => p.url === finalUrl))
      add("mobile_overflow", m.viewportMeta
        ? `Homepage is ${m.overflow}px wider than an iPhone screen, causing sideways scrolling${wide.length > 1 ? ` (${wide.length} of ${n} pages checked have this problem)` : ""}.`
        : "Homepage has no mobile viewport setting, so phones show a shrunken desktop layout.");

    const year = new Date().getFullYear();
    const newest = Math.max(0, ...pages.map((p) => p.m.copyrightYear ?? 0));
    if (newest && newest <= year - 3)
      add("stale_copyright", `Footer copyright says ${newest}, suggesting the site has not been updated in years.`, full);
    if (pages.every((p) => !p.m.reviewsShown))
      add("no_reviews_shown", `No customer reviews or testimonials on ${onN}.`, full);
    if (m.textNodes >= 5 && m.smallTextRatio >= 0.4)
      add("small_text", `${Math.round(m.smallTextRatio * 100)}% of text blocks on the homepage are smaller than 12px on a phone, hard to read without zooming.`);
    if (bytes > 6_000_000)
      add("heavy_page", `Homepage downloads ${(bytes / 1e6).toFixed(1)} MB, slow on mobile data.`);

    const allText = pages.map((p) => p.m.pageText).join("\n");
    const lic = expect?.license?.replace(/[^A-Za-z0-9]/g, "");
    if (lic && !allText.replace(/[^A-Za-z0-9]/g, "").toUpperCase().includes(lic.toUpperCase()) && !/licen[sc]e\s*(#|no\.?|number)|lic\.?\s*#|reg(istration)?\.?\s*(#|no\.?|number)/i.test(allText))
      add("no_license_shown", `No contractor license number on ${onN}. Your Washington license (${expect!.license}) is active, but visitors can't see it.`, full);
    if (!pages.some((p) => /gallery|portfolio|project/i.test(p.url)) && !/\b(gallery|portfolio|our work|our projects|recent (projects|work|jobs)|before\s*(&|and)\s*after)\b/i.test(allText))
      add("no_work_photos", `No project gallery or photos of past jobs on ${onN}.`, full);
    const city = expect?.city?.trim();
    if (city && city.length > 2 && !allText.toLowerCase().includes(city.toLowerCase()))
      add("unclear_service_area", `${city} isn't mentioned on ${onN}, so homeowners there can't tell you work in their town.`, full);
    // Owner request 2026-12-07: a Google number that isn't on their site is worth raising (calls may go to the wrong place).
    const { phoneCheck, formatUs } = await import("./phones.js");
    const pcheck = phoneCheck(expect?.phone ?? null, m.branding?.phones ?? null);
    if (pcheck.status === "mismatch" && pcheck.google)
      add("phone_mismatch", `Your Google listing shows ${formatUs(pcheck.google)}, but your website shows ${formatUs(pcheck.site!)}. Homeowners who find you on Google may be calling a different number.`, full);

    const broken: string[] = [];
    const allLinks = [...new Set(pages.flatMap((p) => p.m.links))].slice(0, 60);
    for (const l of allLinks) {
      try {
        const r = await ctx.request.get(l, { timeout: 10000, maxRedirects: 5 });
        if (r.status() === 404 || r.status() === 410 || r.status() >= 500) broken.push(`${l} (${r.status()})`);
      } catch { /* network flake: not evidence of a broken link */ }
    }
    if (broken.length) add("broken_links", `Broken links: ${broken.slice(0, 5).join(", ")}`);

    // Point at the exact problem on their homepage: one red-outlined screenshot per visible finding (file hl-<code>.png).
    // Problems a screenshot can't show (page weight, missing license...) stay text-only on the audit page.
    const visual = findings.filter((f) => ["mobile_overflow", "small_text", "no_tap_to_call", "no_estimate_cta", "stale_copyright", "broken_links"].includes(f.code));
    if (visual.length) {
      try {
        await page.goto(finalUrl, { waitUntil: "domcontentloaded", timeout: 20000 });
        await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
        for (const f of visual) {
          const arg = f.code === "no_tap_to_call" ? expect?.phone ?? null : f.code === "stale_copyright" ? newest
            : f.code === "broken_links" ? broken.map((x) => x.replace(/ \(\d+\)$/, "")) : null;
          const ok = await page.evaluate(`(${HIGHLIGHT})(${JSON.stringify(f.code)}, ${JSON.stringify(arg)})`).catch(() => false);
          if (!ok) continue;
          await page.waitForTimeout(250);
          const p = join(outDir, `hl-${f.code}.png`);
          if (await page.screenshot({ path: p }).then(() => true).catch(() => false)) f.evidencePath = p;
        }
      } catch { /* highlight shots are best effort; the finding itself stands */ }
    }

    return { ok: true, finalUrl, findings, screenshot: shot, branding: m.branding, pages: pages.map((p) => p.url), pageShots: pages.map((p) => ({ url: p.url, path: p.shot })), pageTexts: pages.map((p) => ({ url: p.url, text: p.m.pageText.slice(0, 20000) })) };
  } finally {
    await ctx.close();
    if (own) await b.close();
  }
}

function altUrl(url: string): string {
  const u = new URL(url);
  u.hostname = u.hostname.startsWith("www.") ? u.hostname.slice(4) : `www.${u.hostname}`;
  u.protocol = "https:";
  return u.toString();
}

/** Inspect a listed site; if the listed URL fails, try the www/bare variant and record that. */
export async function inspectSite(url: string, outDir: string, browser?: Browser, expect?: Expect): Promise<Inspection> {
  const first = await inspectOne(url, outDir, browser, expect);
  if (first.error?.startsWith("site_mismatch")) return first;
  if (first.ok || first.finalUrl) return first;
  const alt = altUrl(url);
  const second = await inspectOne(alt, outDir, browser, expect);
  if (!second.ok) return first;
  // Only claim the listing link is broken if public DNS confirms it, or the site itself errors.
  const dnsFail = /ERR_NAME_NOT_RESOLVED/.test(first.error ?? "");
  if (dnsFail && !(await confirmedNoDns(new URL(url).hostname).catch(() => false))) return second;
  second.findings.unshift({
    code: "listing_link_broken",
    detail: `The website link on the Google Business listing (${url}) does not load (${first.error}); the site only works at ${second.finalUrl}.`,
    sourceUrl: url,
    evidencePath: second.screenshot!,
  });
  return second;
}
