import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { asReadypin } from "../costs/meter.js";
import type pg from "pg";
import { createCheckout } from "../billing/checkout.js";
import { handleEvent, verifyWebhook } from "../billing/events.js";
import { BuildBrief } from "../build/brief.js";
import { APP_BASE_URL, purchaseUrlFor } from "../build/pipeline.js";
import { renderRidge } from "../build/render.js";
import { fetchLiveReviews } from "../build/reviews.js";
import { NicheConfig } from "../niches/schema.js";
import { activeNiche } from "../niches/registry.js";
import { stripe } from "../billing/stripe.js";
import { canceledPage, messagePage, successPage, type Brand } from "./pages.js";
import { previewUrlFor } from "../build/pipeline.js";
import { consentText, loadOptin, renderOptin } from "./optin.js";
import { brandPage } from "./pages.js";
import { grantSms, toE164 } from "../outreach/consent.js";
import { demoBrief, renderDoc, renderHome, renderHomeV2, words } from "./home.js";
import { unsubscribeByToken } from "../outreach/unsubscribe.js";
import { roofing } from "../niches/roofing.js";
import { nicheForHost, nicheFromSlug } from "../niches/index.js";
const roofingOffer = roofing.offer;
import { handleInstantlyEvent } from "../outreach/replies.js";
import { timingSafeEqual } from "node:crypto";

const send = (res: ServerResponse, status: number, body: string, type = "text/html; charset=utf-8", extra: Record<string, string> = {}) => {
  res.writeHead(status, { "Content-Type": type, "X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin", ...extra });
  res.end(body);
};
const page = (title: string, msg: string) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${title}</title><body style="font:17px/1.6 system-ui;max-width:560px;margin:15vh auto;padding:0 20px;color:#111827">
<h1 style="font-size:28px">${title}</h1><p>${msg}</p></body>`;

async function readBody(req: IncomingMessage, limit = 1_000_000): Promise<string> {
  let size = 0; const chunks: Buffer[] = [];
  for await (const c of req) { size += c.length; if (size > limit) throw new Error("body too large"); chunks.push(c as Buffer); }
  return Buffer.concat(chunks).toString("utf8");
}

/** Load an approved, current preview by its public token. */
async function approvedPreview(pool: pg.Pool, token: string) {
  const r = await pool.query(
    `SELECT pv.*, p.prospect_state, p.contact_email, v.config,
            (SELECT verdict FROM reviews WHERE preview_id = pv.id ORDER BY id DESC LIMIT 1) AS verdict,
            (SELECT MAX(version) FROM previews WHERE prospect_id = pv.prospect_id) AS latest
     FROM previews pv JOIN prospects p ON p.id = pv.prospect_id JOIN niche_versions v ON v.id = p.niche_version_id
     WHERE pv.token = $1`, [token]);
  const row = r.rows[0];
  if (!row || row.verdict !== "approved" || !row.brief) return null;
  return row;
}

const FALLBACK_BRAND: Brand = { name: "Roofline Websites", domain: "rooflinewebsites.com", colors: { primary: "#1F2A37", accent: "#E4572E" }, tagline: "Websites built for roofing companies.", postalAddress: "Roofline Websites, PO Box 2106, Woodinville, WA 98072" };
async function currentBrand(pool: pg.Pool): Promise<Brand> {
  return (await activeNiche(pool).catch(() => null))?.config.brand ?? FALLBACK_BRAND;
}

/** The style the customer picked on their preview (saved at checkout); 0 = the original. */
import { lookFor } from "../build/looks.js";
async function chosenStyle(pool: pg.Pool, prospectId: number | string) {
  const v = (await pool.query(`SELECT (site_overrides->>'style')::int AS s FROM prospects WHERE id = $1`, [prospectId]).catch(() => ({ rows: [] as any[] }))).rows[0]?.s;
  return Number.isInteger(v) ? v : undefined;
}

/** Plain-text summary of a customer's business for AI assistants (llms.txt). Only verified facts. */
function llmsTxt(b: any, origin: string) {
  const lines = [`# ${b.businessName}`, "", `> ${b.businessName}${b.city ? ` serves customers in and around ${b.city}` : ""}.`, "",
    b.phone ? `- Phone: ${b.phone}` : "", b.city ? `- Location: ${b.city}` : "", b.serviceArea?.length ? `- Service area: ${b.serviceArea.join(", ")}` : "",
    b.rating && b.reviewCount ? `- Google rating: ${b.rating} from ${b.reviewCount} reviews` : "", b.hours?.length ? `- Hours: ${b.hours.join("; ")}` : "",
    ...(b.facts?.highlights ?? []).map((h: string) => `- ${h}`), "", "## Services", ...b.services.map((s: string) => {
      const slug = s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
      return b.servicePages?.[slug] ? `- [${s}](${origin}/services/${slug}): ${b.servicePages[slug].intro}` : `- ${s}`; }),
    "", `Request an estimate: ${origin}/#estimate`];
  return lines.filter((x, i, a) => x !== "" || a[i - 1] !== "").join("\n") + "\n";
}

export function createApp(pool: pg.Pool) {
  return createServer(async (req, res) => {
    // Readypin pages may spend while Roofline spending is frozen (owner 2026-12-14).
    if (/^\/(score|start)(\/|$)/.test(new URL(req.url ?? "/", "http://x").pathname)) return asReadypin(() => handle(req, res));
    return handle(req, res);
  });
  async function handle(req: IncomingMessage, res: ServerResponse) {
    try {
      const url = new URL(req.url ?? "/", "http://x");
      // HEAD (uptime monitors, link checkers) = GET without a body; Node drops the body itself. Not for personal
      // links (/s, /p, /u, /site): a HEAD there must not count as a view, send an alert or unsubscribe anyone.
      if (req.method === "HEAD" && !/^\/(s|p|u|site|a|dashboard)\//.test(url.pathname)) req.method = "GET";
      const m = url.pathname.match(/^\/p\/([A-Za-z0-9_-]{16,64})(\/buy)?\/?$/);

      if (req.method === "GET" && url.pathname === "/healthz") {
        // Launch checklist: notice an outside uptime monitor (recorded at most once a day).
        if (/uptimerobot|betteruptime|better stack|pingdom|statuscake|freshping|hetrixtools|uptime-kuma|cron-job\.org/i.test(String(req.headers["user-agent"] ?? "")))
          void pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) SELECT 'system','uptime','uptime_ping','monitor',$1
            WHERE NOT EXISTS (SELECT 1 FROM events WHERE track = 'uptime_ping' AND created_at > now() - interval '1 day')`, [{ ua: String(req.headers["user-agent"]).slice(0, 120) }]).catch(() => {});
        return send(res, 200, "ok", "text/plain");
      }
      // Phones often capitalize typed addresses ("/Owner"): send fixed page names to their lowercase form.
      if (req.method === "GET" && /^\/(owner|dashboard|login|caller|terms)\/?$/i.test(url.pathname) && url.pathname !== url.pathname.toLowerCase())
        return send(res, 301, "", "text/plain", { Location: url.pathname.toLowerCase().replace(/\/$/, "") + url.search });

      // Rate limits (webhooks excluded: they are signature-checked and the senders retry).
      if (!/^\/(stripe|instantly)\/webhook$/.test(url.pathname) && !/^\/hooks\/(hello-inbox|gbp|readypin-sms|readypin-inbox)$/.test(url.pathname)) {
        const { clientIp, limited } = await import("./ratelimit.js");
        const ip = clientIp(req);
        const bucket = m?.[2] ? "checkout"
          : req.method === "POST" && url.pathname === "/login" ? "login"
          : req.method === "POST" && /^\/(dashboard|logout)/.test(url.pathname) ? "dashboard"
          : req.method === "POST" && /^\/start\//.test(url.pathname) ? "start"
          : req.method === "POST" ? "form" : "page";
        if (limited(bucket, ip) || limited(bucket, "*") || (bucket !== "page" && limited("page", ip)))
          return send(res, 429, "Too many requests. Please wait a bit and try again.", "text/plain", { "Retry-After": "60" });
      }
      // Customer's own domain: serve their live site (leads post to /l/<token>, images load from our domain).
      if (req.headers.host && !/^(www\.)?rooflinewebsites\.com(:\d+)?$/i.test(req.headers.host)) {
        const { siteForHost } = await import("../domains/domains.js");
        const site = await siteForHost(pool, req.headers.host);
        // Owner end-to-end test domains never show the real business behind the test preview.
        if (site?.test) return send(res, 200, `<!doctype html><meta name="robots" content="noindex"><title>Domain check</title><body style="font:18px system-ui;padding:40px">Roofline domain check: this domain is connected and serving over HTTPS.</body>`, "text/html; charset=utf-8", { "X-Robots-Tag": "noindex" });
        if (site && !/^\/(l|a|t)\//.test(url.pathname)) {
          const origin = `https://${String(req.headers.host).toLowerCase().split(":")[0]}`;
          const pv = await approvedPreview(pool, site.token);
          if (!pv) return send(res, 503, "This site is being updated. Please check back in a minute.", "text/plain");
          const brief = BuildBrief.parse(pv.brief);
          const slugs = Object.keys(brief.servicePages ?? {});
          // SEO/AEO files: robots (with sitemap), sitemap, and a plain summary for AI assistants.
          if (url.pathname === "/robots.txt") return send(res, 200, `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`, "text/plain");
          if (url.pathname === "/sitemap.xml") return send(res, 200, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${[`${origin}/`, ...slugs.map((x) => `${origin}/services/${x}`)].map((u) => `<url><loc>${u}</loc></url>`).join("")}</urlset>`, "application/xml");
          if (url.pathname === "/llms.txt") return send(res, 200, llmsTxt(brief, origin), "text/plain; charset=utf-8");
          const sm = url.pathname.match(/^\/services\/([a-z0-9-]{2,60})\/?$/);
          if (req.method !== "GET" || (url.pathname !== "/" && !(sm && slugs.includes(sm[1]!)))) return send(res, 301, "", "text/plain", { Location: "/" });
          const liveReviews = brief.placeId ? await fetchLiveReviews(brief.placeId).catch(() => null) : null;
          const pc = NicheConfig.parse(pv.config);
          return send(res, 200, renderRidge(brief, pc.brand, { purchaseUrl: "#", live: liveReviews, niche: pc.niche, leadUrl: `/l/${pv.token}`, style: await chosenStyle(pool, pv.prospect_id), look: await lookFor(pool, pv.prospect_id),
            siteUrl: origin, servicePage: sm?.[1] }), undefined, { "Cache-Control": "no-store" });
        }
      }

      // Persona (Cole) polaroid per niche: /assets/persona/<niche>.jpg; old URL kept for roofing.
      const pm = url.pathname === "/assets/cole.jpg" ? ["", "roofing"] : url.pathname.match(/^\/assets\/persona\/([a-z_-]{2,40})\.jpg$/);
      if (req.method === "GET" && pm) {
        const { readFile } = await import("node:fs/promises");
        const { fileURLToPath } = await import("node:url");
        const img = await readFile(fileURLToPath(new URL(`../assets/persona/${pm[1]}.jpg`, import.meta.url))).catch(() => null);
        return img ? send(res, 200, img as any, "image/jpeg", { "Cache-Control": "public, max-age=86400" }) : send(res, 404, "", "text/plain");
      }

      // Draft/test niche sites, not yet on their own domain: /n/<niche-slug> (noindex).
      const nm = url.pathname.match(/^\/n\/([a-z-]{2,40})\/?$/);
      if (req.method === "GET" && nm) {
        const cfg = nicheFromSlug(nm[1]!);
        if (!cfg || !cfg.offer) return send(res, 404, messagePage(await currentBrand(pool), "Not found", "Page not found.", "This page doesn't exist.", "/"));
        return send(res, 200, renderHomeV2(cfg.brand, cfg.niche, {}, cfg.offer), undefined, { "X-Robots-Tag": "noindex, nofollow" });
      }

      // readypin.co: the Readypin front door is the free Google check.
      if (req.method === "GET" && (/^\/readypin\/(privacy|terms)$/.test(url.pathname) || (/^\/(privacy|terms)$/.test(url.pathname) && /^(www\.)?readypin\.co(:\d+)?$/i.test(String(req.headers.host ?? "")))))
        return send(res, 200, (await import("./readypin_legal.js")).readypinDoc(url.pathname.endsWith("privacy") ? "privacy" : "terms"));
      if (req.method === "GET" && url.pathname === "/" && /^(www\.)?readypin\.co(:\d+)?$/i.test(String(req.headers.host ?? ""))) return send(res, 302, "", "text/plain", { Location: "/score" });
      // Public brand site (indexable).
      if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/v1" || url.pathname === "/v2" || url.pathname === "/privacy" || url.pathname === "/terms" || url.pathname === "/demo")) {
        const byHost = nicheForHost(req.headers.host);
        const an = byHost ? { config: byHost } : await activeNiche(pool).catch(() => null);
        const brand = an?.config.brand ?? FALLBACK_BRAND, niche = an?.config.niche ?? "roofing";
        if (url.pathname === "/") return send(res, 200, renderHomeV2(brand, niche, { sent: url.searchParams.get("sent") === "1" }, an?.config.offer ?? roofingOffer));
        if (url.pathname === "/v2") return send(res, 301, "", "text/plain", { Location: "/" });
        if (url.pathname === "/v1") return send(res, 200, renderHome(brand, niche, { sent: url.searchParams.get("sent") === "1" }), undefined, { "X-Robots-Tag": "noindex" });
        if (url.pathname === "/demo") {
          const dn = nicheFromSlug(url.searchParams.get("n") ?? "") ?? an?.config ?? roofing;
          const html = renderRidge(demoBrief(dn.niche), dn.brand, { purchaseUrl: "/#get", niche: dn.niche })
            .replace("</head>", "<style>#rl-bar,#rl-fade{display:none!important}body{padding-bottom:0!important}</style></head>");
          return send(res, 200, html, undefined, { "X-Robots-Tag": "noindex" });
        }
        return send(res, 200, renderDoc(brand, url.pathname === "/privacy" ? "privacy" : "terms"));
      }
      if (req.method === "POST" && url.pathname === "/request") {
        const an = await activeNiche(pool).catch(() => null);
        const brand = an?.config.brand ?? FALLBACK_BRAND, niche = an?.config.niche ?? "roofing";
        const f = new URLSearchParams(await readBody(req, 10_000));
        const business = (f.get("business") ?? "").trim().slice(0, 120), city = (f.get("city") ?? "").trim().slice(0, 80);
        const website = (f.get("website") ?? "").trim().slice(0, 200) || null, phone = toE164(f.get("phone") ?? "");
        if (!business || !city || !phone) return send(res, 400, renderHome(brand, niche, { error: "Please fill in your business, city and a valid US cell number." }));
        if (f.get("consent") !== "yes") return send(res, 400, renderHome(brand, niche, { error: "Please check the box to agree to receive texts." }));
        const consent = `I agree to receive text messages from ${brand.name} about my website preview, including follow-up questions and offers. Message frequency varies. Msg & data rates may apply. Reply STOP to opt out, HELP for help. Consent is not a condition of purchase.`;
        const r = await pool.query(`INSERT INTO inbound_requests(business_name, city, website, phone_e164, consent_text, niche, user_agent)
          VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`, [business, city, website, phone, consent, niche, String(req.headers["user-agent"] ?? "").slice(0, 200)]);
        await pool.query(`INSERT INTO exceptions(subject_type, subject_id, reason) VALUES ('inbound_request',$1,$2)`,
          [String(r.rows[0].id), `inbound preview request: ${business}, ${city} (${words(niche).one})`]);
        return send(res, 303, "", "text/plain", { Location: "/?sent=1#get" });
      }

      // One-click unsubscribe. GET shows a confirm button (link scanners open GETs);
      // POST (button or List-Unsubscribe-Post one-click) performs it.
      const u = url.pathname.match(/^\/u\/([a-f0-9]{32})\/?$/);
      if (u) {
        const brand = await currentBrand(pool);
        if (req.method === "POST") {
          await readBody(req, 10_000).catch(() => "");
          const r = await unsubscribeByToken(pool, u[1]!, "link");
          return send(res, r.ok ? 200 : 404, r.ok
            ? brandPage(brand, { title: "Unsubscribed", icon: "check", tone: "success", heading: "You're unsubscribed.", lead: "You won't get any more emails from us. Sorry for the bother." })
            : messagePage(brand, "Not found", "This link isn't valid.", "If you keep getting emails, just reply \"unsubscribe\"."));
        }
        if (req.method === "GET") return send(res, 200, brandPage(brand, { title: "Unsubscribe", icon: "info", heading: "Unsubscribe from our emails?",
          lead: "One tap and you won't hear from us again.",
          body: `<form method="post" style="background:none;padding:0;box-shadow:none"><button class="btn primary" type="submit" style="border:0;cursor:pointer;font:600 17px Inter,sans-serif;padding:15px 26px;border-radius:999px;background:var(--accent);color:#fff">Unsubscribe me</button></form>` }), undefined, { "Cache-Control": "no-store" });
      }

      // Audit + SMS opt-in page (the link in the email).
      const s = url.pathname.match(/^\/s\/([A-Za-z0-9_-]{16,64})(?:\/(optin|thumb\.jpg|img\/([A-Za-z0-9._-]{1,80})))?\/?$/);
      if (s) {
        const token = s[1]!;
        if (req.method === "GET" && s[2] === "thumb.jpg") {
          const r = await pool.query(`SELECT thumb FROM previews WHERE token = $1 AND thumb IS NOT NULL`, [token]);
          return r.rowCount ? send(res, 200, r.rows[0].thumb, "image/jpeg", { "Cache-Control": "private, no-cache" }) : send(res, 404, "", "text/plain");
        }
        if (req.method === "GET" && s[3]) {
          const r = await pool.query(`SELECT e.png FROM evidence_images e JOIN previews pv ON pv.prospect_id = e.prospect_id
            WHERE pv.token = $1 AND e.key = $2`, [token, decodeURIComponent(s[3])]);
          return r.rowCount ? send(res, 200, r.rows[0].png, "image/png", { "Cache-Control": "private, max-age=3600" }) : send(res, 404, "", "text/plain");
        }
        const d = await loadOptin(pool, token);
        if (!d) return send(res, 404, messagePage(await currentBrand(pool), "Not found", "This link isn't available.", "It may have expired or been replaced."));
        if (req.method === "GET" && !s[2]) {
          const pv = (await pool.query(`SELECT prospect_id FROM previews WHERE token = $1`, [token])).rows[0];
          if (!(await (await import("./owner.js")).isOwner(pool, req))) {
          await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('prospect',$1,'optin_view','visitor',$2)`,
            [String(pv.prospect_id), { ua: String(req.headers["user-agent"] ?? "").slice(0, 200), variant: d.variant }]);
          void import("../owner/views.js").then((v) => v.notifyView(pool, pv.prospect_id, "audit", req.headers["user-agent"])).catch(() => {});
        }
          const vq = url.searchParams.get("v"); if (vq === "guided" || vq === "classic") d.variant = vq; // owner preview of either version
          return send(res, 200, renderOptin(d), undefined, { "X-Robots-Tag": "noindex, nofollow", "Cache-Control": "no-store" });
        }
        if (req.method === "POST" && s[2] === "optin") {
          const form = new URLSearchParams(await readBody(req, 10_000));
          const phone = (form.get("phone") ?? "").slice(0, 40);
          if (!toE164(phone)) return send(res, 400, renderOptin(d, { error: "Please enter a valid US cell number.", phone }));
          if (form.get("consent") !== "yes") return send(res, 400, renderOptin(d, { error: "Please check the box to agree to receive texts.", phone }));
          const pv = (await pool.query(`SELECT prospect_id FROM previews WHERE token = $1`, [token])).rows[0];
          const pid = Number(pv.prospect_id);
          try {
            await grantSms(pool, pid, phone, `${consentText(d.brand.name)} [checked; number entered: ${phone}]`, `optin_page:${token}`);
          } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            if (/suppressed/.test(msg)) return send(res, 400, renderOptin(d, { error: "This number opted out of our texts earlier. Text START to us to opt back in.", phone }));
            if (!/not allowed/.test(msg)) throw e; // already granted: fine, continue
          }
          const st = (await pool.query(`SELECT prospect_state FROM prospects WHERE id = $1`, [pid])).rows[0]?.prospect_state;
          if (st === "contacted") await (await import("../state.js")).transition(pool, pid, "prospect_state", "interested", "optin_page");
          const twilioReady = !!process.env.TWILIO_FROM_NUMBER;
          if (twilioReady) {
            await (await import("../jobs.js")).enqueue(pool, "sms.send_preview", { prospect_id: pid, token }, { key: `sms.send_preview:${pid}:${token}` });
            return send(res, 200, brandPage(d.brand, { title: "Check your texts", kicker: "On its way", icon: "check", tone: "success",
              heading: "Check your texts.", lead: `I just texted the link to your new ${d.company} website. Reply anytime with questions.`,
              actions: [{ href: previewUrlFor(token), label: "Or open it here", primary: true }] }));
          }
          // Texting is not switched on yet: show the preview right away instead of promising a text.
          return send(res, 200, brandPage(d.brand, { title: "Your new site", kicker: "Thanks", icon: "check", tone: "success",
            heading: "Here's your new site.", lead: `Thanks! Tap below to see the website I built for ${d.company}.`,
            actions: [{ href: previewUrlFor(token), label: "See your new site", primary: true }] }));
        }
      }

      // Installable dashboard app (PWA): manifest, service worker, icons.
      if (req.method === "GET" && url.pathname === "/app.webmanifest")
        return send(res, 200, JSON.stringify({ name: "Roofline", short_name: "Roofline", start_url: "/dashboard", scope: "/", display: "standalone",
          background_color: "#f5f6f8", theme_color: "#1f2a37", description: "Your website, leads and updates.",
          icons: [{ src: "/app/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/app/icon-512.png", sizes: "512x512", type: "image/png" },
            { src: "/app/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }] }), "application/manifest+json", { "Cache-Control": "public, max-age=86400" });
      if (req.method === "GET" && url.pathname === "/owner.webmanifest")
        return send(res, 200, JSON.stringify({ id: "/owner", name: "Roofline Owner", short_name: "Roofline HQ", start_url: "/owner", scope: "/owner", display: "standalone",
          background_color: "#f5f5f7", theme_color: "#1f2a37", description: "Owner dashboard.",
          icons: [{ src: "/app/owner-icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/app/owner-icon-512.png", sizes: "512x512", type: "image/png" },
            { src: "/app/owner-icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }] }), "application/manifest+json", { "Cache-Control": "public, max-age=3600" });
      if (req.method === "GET" && url.pathname === "/sw.js")
        return send(res, 200, `self.addEventListener("install",e=>self.skipWaiting());self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));
self.addEventListener("fetch",e=>{if(e.request.mode!=="navigate")return;e.respondWith(fetch(e.request).catch(()=>new Response("<meta name=viewport content='width=device-width'><body style='font:17px system-ui;padding:40px'><h2>You're offline</h2><p>Connect to the internet and try again.</p>",{headers:{"Content-Type":"text/html"}})))});`,
          "text/javascript", { "Cache-Control": "no-cache", "Service-Worker-Allowed": "/" });
      const im = url.pathname.match(/^\/app\/((?:owner-)?(?:icon-192|icon-512|icon-maskable-512|apple-touch-icon)|og)\.png$/);
      if (req.method === "GET" && im) {
        const { readFile } = await import("node:fs/promises"); const { fileURLToPath } = await import("node:url");
        const f = await readFile(fileURLToPath(new URL(`../assets/app/${im[1]}.png`, import.meta.url))).catch(() => null);
        return f ? send(res, 200, f as any, "image/png", { "Cache-Control": "public, max-age=604800" }) : send(res, 404, "", "text/plain");
      }

      // Customer-uploaded images (public: they appear on the customer's live site).
      const am = url.pathname.match(/^\/a\/([A-Za-z0-9_-]{16})$/);
      if (am && req.method === "GET") {
        const r = await pool.query(`SELECT mime, bytes FROM customer_assets WHERE key = $1`, [am[1]]);
        return r.rowCount ? send(res, 200, r.rows[0].bytes, r.rows[0].mime, { "Cache-Control": "public, max-age=31536000, immutable", "Content-Disposition": "inline" })
          : send(res, 404, "", "text/plain");
      }

      // ---- Customer dashboard (passwordless) ----
      if (/^\/(login|logout|dashboard|r\/)/.test(url.pathname)) {
        const D = await import("./dashboard.js");
        const RD = await import("./readypin_dash.js");
        const secure = APP_BASE_URL.startsWith("https") ? "; Secure" : "";
        const rpHost = /^(www\.)?readypin\.co(:\d+)?$/i.test(String(req.headers.host ?? ""));
        const sameOrigin = () => { const o = req.headers.origin; return !o || o === new URL(APP_BASE_URL).origin || (rpHost && /^https:\/\/(www\.)?readypin\.co$/i.test(o)); };
        const loginPage = (st: { sent?: boolean; error?: string; email?: string } = {}) => rpHost ? RD.readypinLogin(st) : D.loginPage(st);
        const form = async () => new URLSearchParams(await readBody(req, 20_000));
        const rm = url.pathname.match(/^\/r\/([a-z0-9]{4,16})\/?$/);
        if (rm && req.method === "GET")
          return send(res, 302, "", "text/plain", { Location: "/", "Set-Cookie": `rl_ref=${rm[1]}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax${secure}` });
        if (url.pathname === "/login" && req.method === "GET") return send(res, 200, loginPage(), undefined, { "Cache-Control": "no-store" });
        if (url.pathname === "/login" && req.method === "POST") {
          if (!sameOrigin()) return send(res, 403, "Forbidden", "text/plain");
          const em = ((await form()).get("email") ?? "").trim().slice(0, 200);
          await D.requestLogin(pool, em, APP_BASE_URL, { readypin: rpHost }).catch((e) => console.error("login email failed:", e.message));
          return send(res, 200, loginPage({ sent: true, email: em }), undefined, { "Cache-Control": "no-store" });
        }
        if (url.pathname === "/login/code" && req.method === "POST") {
          if (!sameOrigin()) return send(res, 403, "Forbidden", "text/plain");
          const f = await form();
          const sid = await D.useLoginCode(pool, f.get("email") ?? "", f.get("code") ?? "");
          if (!sid) return send(res, 200, loginPage({ sent: true, email: f.get("email") ?? "", error: "That code didn't work. Check it, or get a new one." }), undefined, { "Cache-Control": "no-store" });
          return send(res, 302, "", "text/plain", { Location: "/dashboard", "Set-Cookie": `${D.SESSION_COOKIE}=${sid}; Path=/; Max-Age=7776000; HttpOnly; SameSite=Lax${secure}` });
        }
        const lt = url.pathname.match(/^\/login\/([A-Za-z0-9_-]{20,64})$/);
        if (lt && req.method === "GET") {
          const sid = await D.useLoginToken(pool, lt[1]!);
          if (!sid) return send(res, 200, loginPage({ error: "That link expired or was already used. Get a new one below." }));
          return send(res, 302, "", "text/plain", { Location: "/dashboard", "Set-Cookie": `${D.SESSION_COOKIE}=${sid}; Path=/; Max-Age=7776000; HttpOnly; SameSite=Lax${secure}` });
        }
        if (url.pathname === "/logout" && req.method === "POST") {
          await D.logout(pool, req);
          return send(res, 302, "", "text/plain", { Location: "/login", "Set-Cookie": `${D.SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}` });
        }
        const cid = await D.sessionCustomer(pool, req);
        if (!cid) return send(res, 302, "", "text/plain", { Location: "/login" });
        // On readypin.co everyone sees Readypin, never Roofline.
        if (rpHost || await RD.isReadypinCustomer(pool, cid)) {
          const base = rpHost ? `https://${String(req.headers.host).split(":")[0]}` : APP_BASE_URL;
          if (url.pathname === "/dashboard/settings" && req.method === "GET")
            return send(res, 200, await RD.readypinSettings(pool, cid, base, url.searchParams.get("m") ?? undefined), undefined, { "Cache-Control": "no-store" });
          if (url.pathname === "/dashboard" && req.method === "GET")
            return send(res, 200, await RD.readypinDashboard(pool, cid, base, url.searchParams.get("m") ?? undefined), undefined, { "Cache-Control": "no-store" });
          if (req.method === "POST" && /^\/dashboard\/rp\/(request|cancel|resume)$/.test(url.pathname)) {
            if (!sameOrigin()) return send(res, 403, "Forbidden", "text/plain");
            const back = (m: string, h = "") => send(res, 302, "", "text/plain", { Location: `${h === "#plan" ? "/dashboard/settings" : "/dashboard"}?m=${encodeURIComponent(m)}${h}` });
            const A = await import("../readypin/account.js");
            if (url.pathname.endsWith("request")) { const ok = await A.changeRequest(pool, cid, (await form()).get("text") ?? ""); return back(ok ? "Got it. We'll make that change and email you when it's done." : "Please type what you'd like changed.", "#online"); }
            const r = await A.setCancel(pool, cid, url.pathname.endsWith("cancel"));
            return back(r.ok ? (url.pathname.endsWith("cancel") ? `Your plan is canceled. Everything keeps working until ${r.until}.` : "Your plan continues. Thanks for staying!") : (r.error ?? "Something went wrong. Please email us."), "#plan");
          }
          return send(res, 302, "", "text/plain", { Location: "/dashboard" });
        }
        if (url.pathname === "/dashboard" && req.method === "GET")
          return send(res, 200, await D.dashboardPage(pool, cid, APP_BASE_URL, url.searchParams.get("m") ?? undefined), undefined, { "Cache-Control": "no-store" });
        if (req.method === "POST" && !sameOrigin()) return send(res, 403, "Forbidden", "text/plain");
        if (url.pathname === "/dashboard/settings" && req.method === "POST") {
          const f = await form(); const le = (f.get("lead_email") ?? "").trim().toLowerCase(); const lp = (f.get("lead_phone") ?? "").trim();
          if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(le)) return send(res, 302, "", "text/plain", { Location: "/dashboard?m=Please+enter+a+valid+email." });
          await pool.query(`UPDATE customers SET lead_email = $2, lead_phone = $3 WHERE id = $1`, [cid, le, lp || null]);
          return send(res, 302, "", "text/plain", { Location: "/dashboard?m=Saved.+New+leads+go+to+" + encodeURIComponent(le) });
        }
        if (url.pathname === "/dashboard/request" && req.method === "POST") {
          // Message box: JSON {body, images:[{data,w,h}]} from the page script, or a plain form post.
          const isJson = String(req.headers["content-type"] ?? "").includes("application/json");
          let body = "", images: { data: string; w?: number; h?: number }[] = [];
          if (isJson) {
            let x: any = {}; try { x = JSON.parse(await readBody(req, 30_000_000)); } catch { /* bad body */ }
            body = String(x.body ?? "").trim().slice(0, 3000);
            images = (Array.isArray(x.images) ? x.images : []).slice(0, 8).map((i: any) => ({ data: String(i?.data ?? "").replace(/^data:[^,]+,/, ""), w: Number(i?.w) || undefined, h: Number(i?.h) || undefined }))
              .filter((i: any) => i.data.length > 100 && i.data.length < 6_000_000);
          } else body = ((await form()).get("body") ?? "").trim().slice(0, 3000);
          const done = (m: string) => isJson ? send(res, 200, JSON.stringify({ ok: true, message: m }), "application/json") : send(res, 302, "", "text/plain", { Location: "/dashboard?m=" + encodeURIComponent(m) });
          if (body.length < 3 && !images.length) return isJson ? send(res, 200, JSON.stringify({ ok: false, error: "Type a message or attach a photo." }), "application/json") : send(res, 302, "", "text/plain", { Location: "/dashboard" });
          const label = images.length ? `${body}${body ? " " : ""}[${images.length} photo${images.length > 1 ? "s" : ""} attached]` : body;
          const r = await pool.query(`INSERT INTO change_requests(customer_id, body) VALUES ($1,$2) RETURNING id`, [cid, label]);
          // The AI site editor works on it in the background; anything it can't do goes to the owner.
          import("../edits/editor.js").then((E) => E.processMessage(pool, Number(r.rows[0].id), images))
            .catch((e) => pool.query(`INSERT INTO exceptions(subject_type, subject_id, reason) VALUES ('change_request',$1,$2)`, [String(r.rows[0].id), `editor crashed: ${String(e).slice(0, 200)}`]).catch(() => {}));
          return done("Got it. We'll make the change and email you when it's done (usually a few minutes).");
        }
        if (url.pathname === "/dashboard/addon/buy" && req.method === "POST") {
          const cu = (await pool.query(`SELECT stripe_customer_id, livemode, prospect_id FROM customers WHERE id = $1`, [cid])).rows[0];
          if (!cu) return send(res, 302, "", "text/plain", { Location: "/dashboard#addon" });
          // Until texting is live, orders are pre-orders: card saved, nothing charged until the texting turns on (owner ends the hold).
          const preorder = process.env.SMS_LIVE !== "1";
          const has = await pool.query(`SELECT 1 FROM subscriptions WHERE customer_id = $1 AND service = 'sms' AND status IN ('active','trialing','past_due')`, [cid]);
          if (has.rowCount) return send(res, 302, "", "text/plain", { Location: "/dashboard#addon" });
          const { createCheckout } = await import("../billing/checkout.js");
          const co = await createCheckout({ service: "sms", prospectId: Number(cu.prospect_id ?? 0), baseUrl: APP_BASE_URL, stripeCustomerId: cu.stripe_customer_id,
            trialEnd: preorder ? Math.floor(Date.UTC(2027, 6, 1) / 1000) : undefined,
            successUrl: `${APP_BASE_URL}/dashboard?m=${encodeURIComponent(preorder ? "Ordered! You won't be charged until your texting is on. Review requests work right away." : "AI texting added. Set it up and try it below.")}#addon`, cancelUrl: `${APP_BASE_URL}/dashboard#addon` });
          return send(res, 303, "", "text/plain", { Location: co.url });
        }
        if (url.pathname === "/dashboard/sms/profile" && req.method === "POST") {
          const { saveProfile } = await import("../sms/agent.js");
          if (String(req.headers["content-type"] ?? "").includes("application/json")) {
            let x: any = {}; try { x = JSON.parse(await readBody(req, 60_000)); } catch { /* bad body */ }
            const patch: any = {};
            for (const k of ["ownerName", "priceRanges", "notes"]) if (typeof x[k] === "string") patch[k] = x[k];
            if (x.priceRule === "never" || x.priceRule === "ranges") patch.priceRule = x.priceRule;
            if (typeof x.emergency === "boolean") patch.emergency = x.emergency;
            if (x.setupDone === true) patch.setupDone = true;
            if (Array.isArray(x.rules)) patch.rules = x.rules.map(String);
            if (Array.isArray(x.answers)) patch.answers = x.answers.map((a: any) => ({ q: String(a?.q ?? ""), a: String(a?.a ?? "") }));
            await saveProfile(pool, cid, patch);
            return send(res, 200, JSON.stringify({ ok: true }), "application/json", { "Cache-Control": "no-store" });
          }
          const f = await form();
          await saveProfile(pool, cid, { ownerName: f.get("ownerName") ?? "", priceRule: f.get("priceRule") === "ranges" ? "ranges" : "never",
            priceRanges: f.get("priceRanges") ?? "", notes: f.get("notes") ?? "", emergency: f.get("emergency") === "1" });
          return send(res, 302, "", "text/plain", { Location: "/dashboard?m=Saved.#addon" });
        }
        if (url.pathname === "/dashboard/sms/register" && req.method === "POST") {
          let x: any = {}; try { x = JSON.parse(await readBody(req, 20_000)); } catch { /* bad body */ }
          const { saveRegistration } = await import("../sms/registration.js");
          const r = await saveRegistration(pool, cid, x);
          if (r.ok) {
            const { notifyOwner } = await import("../leads/email.js");
            await notifyOwner(pool, `sms_reg_${cid}`, "texting customer ready for carrier registration", `Customer #${cid} finished texting setup and gave their business details. Carrier (A2P) submission for customers isn't automated yet; it's queued with status "ready".`).catch(() => {});
          }
          return send(res, 200, JSON.stringify(r), "application/json", { "Cache-Control": "no-store" });
        }
        if (url.pathname === "/dashboard/gbp/check" && req.method === "POST") {
          const { findListing } = await import("../reviews/gbp.js");
          const r = await findListing(pool, cid).catch(() => ({ status: "error" }));
          return send(res, 302, "", "text/plain", { Location: "/dashboard?m=" + encodeURIComponent(r.status === "found" ? "Found your Google listing. Review requests are on." : "We couldn't find it yet. New listings can take a few days to show up after verification; we'll keep checking daily.") + "#reviews" });
        }
        if ((url.pathname === "/dashboard/reviews/import" || url.pathname === "/dashboard/reviews/ask") && req.method === "POST") {
          const has = await pool.query(`SELECT 1 FROM subscriptions WHERE customer_id = $1 AND service = 'sms' AND status IN ('active','trialing','past_due')`, [cid]);
          if (!has.rowCount) return send(res, 403, JSON.stringify({ ok: false, error: "Review requests come with AI texting." }), "application/json");
          const R = await import("../reviews/requests.js");
          if (url.pathname.endsWith("/import")) {
            let x: any = {}; try { x = JSON.parse(await readBody(req, 3_000_000)); } catch { /* bad body */ }
            const list = R.parseContacts(String(x.text ?? ""));
            if (!list.length) return send(res, 200, JSON.stringify({ ok: false, error: "We couldn't find any email addresses in that list." }), "application/json");
            const r = await R.addContacts(pool, cid, list, "import");
            return send(res, 200, JSON.stringify({ ok: true, ...r, message: `${r.added} customer${r.added === 1 ? "" : "s"} added. Requests go out over the next few days.${r.skipped ? ` ${r.skipped} skipped (already asked, opted out, or no email).` : ""}` }), "application/json");
          }
          const f = await form();
          const r = await R.addContacts(pool, cid, [{ name: (f.get("name") ?? "").trim().slice(0, 80), email: (f.get("email") ?? "").trim().toLowerCase(), phone: "" }], "job");
          return send(res, 302, "", "text/plain", { Location: "/dashboard?m=" + encodeURIComponent(r.added ? "Got it. We'll email them a review request within a day." : "That person was already asked, opted out, or the email isn't valid.") + "#reviews" });
        }
        if (url.pathname === "/dashboard/sms/try" && req.method === "POST") {
          const has = await pool.query(`SELECT 1 FROM subscriptions WHERE customer_id = $1 AND service = 'sms' AND status IN ('active','trialing','past_due')`, [cid]);
          if (!has.rowCount) return send(res, 403, JSON.stringify({ error: "Add AI texting first." }), "application/json");
          let x: any = {}; try { x = JSON.parse(await readBody(req, 50_000)); } catch { /* bad body */ }
          const history = (Array.isArray(x.history) ? x.history : []).slice(-20).map((m: any) => ({ role: m?.role === "assistant" ? "assistant" as const : "user" as const, text: String(m?.text ?? "").slice(0, 1000) }));
          if (history.filter((m: any) => m.role === "user").length > 15) return send(res, 200, JSON.stringify({ error: "That's a long practice chat. Refresh the page to start a new one." }), "application/json");
          const A = await import("../sms/agent.js");
          const reply = await A.replyTo(await A.knowledgeFor(pool, cid), history).catch(() => null);
          return send(res, 200, JSON.stringify(reply ? { reply } : { error: "Couldn't reach the assistant. Try again." }), "application/json", { "Cache-Control": "no-store" });
        }
        if (url.pathname === "/dashboard/addon" && req.method === "POST") {
          if ((await form()).get("addon") === "sms") {
            const dup = await pool.query(`SELECT 1 FROM events WHERE track = 'addon_interest' AND subject_id = $1 AND detail->>'addon' = 'sms'`, [String(cid)]);
            if (!dup.rowCount) {
              await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('customer',$1,'addon_interest','customer',$2)`, [String(cid), { addon: "sms" }]);
              const n = (await pool.query(`SELECT count(*)::int n FROM events WHERE track = 'addon_interest' AND detail->>'addon' = 'sms'`)).rows[0].n;
              const { notifyOwner } = await import("../leads/email.js");
              await notifyOwner(pool, `addon_sms_${cid}`, `a customer wants AI texting (${n} on the list)`, `Customer #${cid} joined the early-access list for AI missed-call texting ($100/mo). ${n} customer(s) are waiting.\n\nTexting goes live after the trade name filing and carrier (A2P) approval.`).catch(() => {});
            }
          }
          return send(res, 302, "", "text/plain", { Location: "/dashboard?m=" + encodeURIComponent("You're on the early-access list. We'll email you before texting turns on.") + "#addon" });
        }
        if (url.pathname === "/dashboard/request/undo" && req.method === "POST") {
          const id = Number((await form()).get("id"));
          const E = await import("../edits/editor.js");
          const r = Number.isInteger(id) ? await E.undoRequest(pool, cid, id) : { ok: false, error: "That change can't be undone." };
          return send(res, 302, "", "text/plain", { Location: "/dashboard?m=" + encodeURIComponent(r.ok ? "Undone. Your site is back the way it was." : r.error ?? "Done.") + "#update" });
        }
        if (url.pathname === "/dashboard/upload" && req.method === "POST") {
          const A = await import("../edits/assets.js");
          let x: any = {}; try { x = JSON.parse(await readBody(req, 7_000_000)); } catch { /* bad body */ }
          const kind = (["logo", "photo", "team", "gallery"] as const).find((k) => k === x.kind) ?? "photo";
          const r = await A.saveAsset(pool, cid, kind, String(x.data ?? "").replace(/^data:[^,]+,/, ""), Number(x.w) || undefined, Number(x.h) || undefined, typeof x.caption === "string" ? x.caption : undefined);
          if (r.ok) A.applyAssetsToSite(pool, cid).catch(() => {}); // rebuild + review in the background
          return send(res, 200, JSON.stringify(r), "application/json", { "Cache-Control": "no-store" });
        }
        if (url.pathname === "/dashboard/domain" && req.method === "POST") {
          const { connectDomain } = await import("../domains/domains.js");
          const r = await connectDomain(pool, cid, (await form()).get("domain") ?? "");
          if (!r.ok) await pool.query(`INSERT INTO exceptions(subject_type, subject_id, reason) VALUES ('customer',$1,$2)`, [String(cid), `domain connect: ${r.error}`]);
          return send(res, 302, "", "text/plain", { Location: "/dashboard?m=" + encodeURIComponent(r.ok ? `Great. Now add the 2 records shown for ${r.domain}.` : r.error) });
        }
        if (url.pathname === "/dashboard/domain/connected") {
          const ok = !url.searchParams.get("error");
          return send(res, 302, "", "text/plain", { Location: "/dashboard?m=" + encodeURIComponent(ok ? "Approved! Your site will be live on your domain shortly. We'll email you." : "The connection wasn't approved. You can try again or add the 2 records yourself.") });
        }
        if (url.pathname === "/dashboard/domain/free") {
          const R = await import("../domains/registrar.js");
          const back = (m: string) => send(res, 302, "", "text/plain", { Location: "/dashboard?m=" + encodeURIComponent(m) });
          if (!R.registrarReady()) return back("Free domains are almost ready. Ask us in \"Update your site\" and we'll set yours up.");
          if (req.method === "POST") {
            const r = await R.registerIncludedDomain(pool, cid, (await form()).get("domain") ?? "");
            return back(r.ok ? `${r.domain} is yours! Your site will be live there within the hour. We'll email you.` : r.error);
          }
          if (await R.includedDomainUsed(pool, cid)) return back("Your included domain is already set up.");
          let offers: { domain: string }[] = [];
          try { offers = await R.domainOptions(pool, cid); } catch (e) {
            await pool.query(`INSERT INTO exceptions(subject_type, subject_id, reason) VALUES ('customer',$1,$2)`, [String(cid), `domain options: ${String(e).slice(0, 200)}`]);
          }
          return send(res, 200, D.freeDomainPage(offers), undefined, { "Cache-Control": "no-store" });
        }
        if (url.pathname === "/dashboard/domain/check" && req.method === "POST") {
          const { checkDomain } = await import("../domains/domains.js");
          const d = (await pool.query(`SELECT id FROM customer_domains WHERE customer_id = $1 AND status <> 'removed' ORDER BY id DESC LIMIT 1`, [cid])).rows[0];
          const r = d ? await checkDomain(pool, Number(d.id)) : { status: "missing" };
          return send(res, 302, "", "text/plain", { Location: "/dashboard?m=" + encodeURIComponent(r.status === "live" ? "Your site is live on your domain!" : "Not connected yet. DNS changes can take a few hours. We'll keep checking and email you.") });
        }
        if (url.pathname === "/dashboard/section" && req.method === "POST") {
          const A = await import("../edits/assets.js");
          const f = await form(); const type = f.get("type");
          if (type === "warranty" || type === "financing" || type === "certifications") {
            await A.saveTextSection(pool, cid, type, f.get("text") ?? "");
            A.applyAssetsToSite(pool, cid).catch(() => {});
          }
          return send(res, 302, "", "text/plain", { Location: "/dashboard?m=Saved.+Your+site+is+updating+(about+a+minute).#update" });
        }
        if (url.pathname === "/dashboard/asset/delete" && req.method === "POST") {
          const A = await import("../edits/assets.js");
          await A.deleteAsset(pool, cid, (await form()).get("key") ?? "");
          A.applyAssetsToSite(pool, cid).catch(() => {});
          return send(res, 302, "", "text/plain", { Location: "/dashboard?m=Removed.+Your+site+is+updating." });
        }
        if (url.pathname.startsWith("/dashboard/cancel/") && req.method === "POST") {
          const R = await import("../billing/retention.js");
          const json = (o: unknown) => send(res, 200, JSON.stringify(o), "application/json", { "Cache-Control": "no-store" });
          if (url.pathname === "/dashboard/cancel/undo") { await R.undoCancel(pool, cid).catch(() => {}); return send(res, 302, "", "text/plain", { Location: "/dashboard?m=" + encodeURIComponent("Great, your plan continues.") + "#settings" }); }
          let x: any = {}; try { x = JSON.parse(await readBody(req, 5_000)); } catch { /* bad body */ }
          const reason = (Object.keys(R.REASONS) as string[]).includes(x.reason) ? x.reason : "other";
          if (url.pathname === "/dashboard/cancel/offer") {
            const ctx = await R.cancelContext(pool, cid).catch(() => null);
            if (!ctx) return json({ ok: false, error: "No active plan found." });
            const offer = R.offerFor(reason, ctx.paid, ctx.used);
            await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('customer',$1,'cancel_started','customer',$2)`, [String(cid), { reason, offer }]);
            const tip: Record<string, string> = { leads: "We'll also give your site a free tune-up right away to turn more visitors into calls, and email you tips for your Google profile.", site: "Not loving the look? Ask for any change in Update your site, free.", season: "Your site stays live the whole time, so you keep showing up on Google." };
            const html = offer === "free3" ? `<h4>Stay, and your next 3 months are free.</h4><p>Your site stays live, nothing changes, and billing picks back up after 3 months. ${tip[reason] ?? ""}</p>`
              : offer === "credit100" ? `<h4>Stay, and take $100 off your next bills.</h4><p>A thank-you credit, applied automatically. ${tip[reason] ?? ""}</p>` : "";
            return json({ ok: true, offer, html });
          }
          if (url.pathname === "/dashboard/cancel/accept") {
            const r = await R.acceptOffer(pool, cid, reason).catch((e) => ({ ok: false, error: String(e).slice(0, 120) }));
            return json(r.ok ? { ok: true, message: (r as any).offer === "free3" ? "Thanks for staying! Your next 3 months are free." : "Thanks for staying! A $100 credit is on your account." } : r);
          }
          if (url.pathname === "/dashboard/cancel/confirm") {
            const r = await R.cancelAtPeriodEnd(pool, cid, reason, String(x.note ?? "")).catch((e) => ({ ok: false as const, error: String(e).slice(0, 120) }));
            return json(r.ok ? { ok: true, endsAt: (r as any).endsAt ? new Date((r as any).endsAt).toLocaleDateString("en-US", { month: "long", day: "numeric" }) : "the end of this month" } : r);
          }
          return send(res, 404, "Not found", "text/plain");
        }
        if (url.pathname === "/dashboard/export" && req.method === "GET") {
          const { exportSite } = await import("../edits/export.js");
          const out = await exportSite(pool, cid).catch(() => null);
          if (!out) return send(res, 302, "", "text/plain", { Location: "/dashboard?m=" + encodeURIComponent("Your site isn't ready to download yet.") });
          return send(res, 200, out.html, "text/html; charset=utf-8", { "Content-Disposition": `attachment; filename="${out.filename}"`, "Cache-Control": "no-store" });
        }
        if (url.pathname === "/dashboard/billing" && req.method === "POST") {
          const sc = (await pool.query(`SELECT stripe_customer_id FROM customers WHERE id = $1`, [cid])).rows[0];
          const { createPortalSession } = await import("../billing/checkout.js");
          return send(res, 303, "", "text/plain", { Location: await createPortalSession(sc.stripe_customer_id, `${APP_BASE_URL}/dashboard`, await (await import("../billing/livesetup.js")).appSecret(pool, "stripe_portal_config", "STRIPE_PORTAL_CONFIG")) });
        }
        return send(res, 404, "Not found", "text/plain");
      }

      // Live customer site (paid only) and its lead endpoint. Custom domains will map to the same handler.
      const lm = url.pathname.match(/^\/(site|l|t)\/([A-Za-z0-9_-]{16,64})\/?$/);
      if (lm) {
        const pv = await approvedPreview(pool, lm[2]!);
        const paid = pv ? (await pool.query(`SELECT 1 FROM customers WHERE prospect_id = $1`, [pv.prospect_id])).rowCount : 0;
        if (!pv || !paid) return send(res, 404, messagePage(await currentBrand(pool), "Not found", "This site isn't live yet.", "It goes live after signup."));
        if (lm[1] === "site" && req.method === "GET") {
          const brief = BuildBrief.parse(pv.brief);
          const liveReviews = brief.placeId ? await fetchLiveReviews(brief.placeId).catch(() => null) : null;
          const pc = NicheConfig.parse(pv.config);
          return send(res, 200, renderRidge(brief, pc.brand, { purchaseUrl: "#", live: liveReviews, niche: pc.niche, leadUrl: `/l/${pv.token}`, style: await chosenStyle(pool, pv.prospect_id), look: await lookFor(pool, pv.prospect_id) }), undefined, { "Cache-Control": "no-store" });
        }
        if (lm[1] === "t" && req.method === "POST") {
          // Visit / phone-tap counter for the owner's dashboard. Bots and crawlers don't run the beacon script.
          const e = url.searchParams.get("e");
          if ((e === "v" || e === "c") && !/bot|crawl|spider|preview|lighthouse/i.test(String(req.headers["user-agent"] ?? "")))
            await pool.query(`INSERT INTO site_stats(prospect_id, day, visits, calls) VALUES ($1, current_date, $2, $3)
              ON CONFLICT (prospect_id, day) DO UPDATE SET visits = site_stats.visits + EXCLUDED.visits, calls = site_stats.calls + EXCLUDED.calls`,
              [pv.prospect_id, e === "v" ? 1 : 0, e === "c" ? 1 : 0]);
          return send(res, 204, "", "text/plain", { "Cache-Control": "no-store" });
        }
        if (lm[1] === "l" && req.method === "POST") {
          let x: any = {}; try { x = JSON.parse(await readBody(req, 20_000)); } catch { /* empty */ }
          const ip = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "").split(",")[0]!.trim();
          const { receiveLead } = await import("../leads/leads.js");
          const r = await receiveLead(pool, Number(pv.prospect_id), x, ip);
          return send(res, 200, JSON.stringify(r.ok ? { ok: true } : r), "application/json", { "Cache-Control": "no-store" });
        }
      }

      if (req.method === "GET" && m && !m[2]) {
        const pv = await approvedPreview(pool, m[1]!);
        if (!pv) return send(res, 404, messagePage(await currentBrand(pool), "Not found", "This link isn't available.", "The preview may have been replaced with a newer version."));
        // Purchased: the sales strip and "Get this site" no longer apply. Send visitors to the live site
        // (their own domain once it's live, otherwise our hosted copy).
        const owner = (await pool.query(`SELECT c.id, (SELECT domain FROM customer_domains d WHERE d.customer_id = c.id AND d.status = 'live' ORDER BY d.live_at DESC LIMIT 1) AS domain
          FROM customers c WHERE c.prospect_id = $1`, [pv.prospect_id])).rows[0];
        if (owner) return send(res, 302, "", "text/plain", { Location: owner.domain ? `https://${owner.domain}/` : `/site/${pv.token}`, "Cache-Control": "no-store" });
        const brief = BuildBrief.parse(pv.brief);
        const live = brief.placeId ? await fetchLiveReviews(brief.placeId).catch(() => null) : null;
        const pc = NicheConfig.parse(pv.config);
        const { STYLE_COUNT } = await import("../build/design.js");
        const sv = Number(url.searchParams.get("s") ?? 0);
        const style = Number.isInteger(sv) ? ((sv % STYLE_COUNT) + STYLE_COUNT) % STYLE_COUNT : 0;
        const { offerFor } = await import("../billing/catalog.js");
        const html = renderRidge(brief, pc.brand, { purchaseUrl: `${purchaseUrlFor(pv.token)}${style ? `?s=${style}` : ""}`, live, niche: pc.niche, offer: offerFor(Number(pv.prospect_id)),
          style, look: await lookFor(pool, pv.prospect_id), styleUrl: (k) => `/p/${pv.token}?s=${((k % STYLE_COUNT) + STYLE_COUNT) % STYLE_COUNT}` });
        if (!(await (await import("./owner.js")).isOwner(pool, req))) {
          await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('prospect',$1,'preview_view','visitor',$2)`,
          [String(pv.prospect_id), { version: pv.version, style, ua: String(req.headers["user-agent"] ?? "").slice(0, 200) }]);
        void import("../owner/views.js").then((v) => v.notifyView(pool, pv.prospect_id, "site", req.headers["user-agent"])).catch(() => {});
        }
        return send(res, 200, html, undefined, { "X-Robots-Tag": "noindex, nofollow", "Cache-Control": "no-store" });
      }

      if (req.method === "GET" && m && m[2]) {
        const pv = await approvedPreview(pool, m[1]!);
        if (!pv) return send(res, 404, messagePage(await currentBrand(pool), "Not found", "This link isn't available.", "The preview may have been replaced with a newer version."));
        const pBrand = NicheConfig.parse(pv.config).brand;
        if (pv.prospect_state === "closed") return send(res, 410, messagePage(pBrand, "Not available", "This offer is no longer available.", "This preview is no longer open for purchase."));
        if (pv.prospect_state === "purchased") return send(res, 200, messagePage(pBrand, "Already purchased", "This site is already yours.", "Your subscription is active. Check your email for next steps.", previewUrlFor(pv.token)));
        const { cookie } = await import("./dashboard.js");
        const refRaw = cookie(req, "rl_ref");
        const refOk = refRaw && /^[a-z0-9]{4,16}$/.test(refRaw) ? (await pool.query(`SELECT 1 FROM customers WHERE referral_code = $1`, [refRaw])).rowCount : 0;
        await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('prospect',$1,'checkout_started','visitor','{}')`, [String(pv.prospect_id)]).catch(() => {});
        // Remember the style they were looking at; the live site uses it after purchase.
        const { STYLE_COUNT } = await import("../build/design.js");
        const chosen = Number(url.searchParams.get("s") ?? 0);
        if (Number.isInteger(chosen) && chosen >= 0 && chosen < STYLE_COUNT)
          await pool.query(`UPDATE prospects SET site_overrides = COALESCE(site_overrides, '{}'::jsonb) || jsonb_build_object('style', $2::int) WHERE id = $1`, [pv.prospect_id, chosen]);
        const { offerFor, TRIAL_DAYS } = await import("../billing/catalog.js");
        const offer = offerFor(Number(pv.prospect_id));
        await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('prospect',$1,'offer_checkout','visitor',$2)`, [String(pv.prospect_id), { offer }]).catch(() => {});
        const co = await createCheckout({ service: "website", prospectId: pv.prospect_id, previewVersion: pv.version,
          // Owner test purchases (e2e_test) never prefill the prospect's real email (Stripe Link would text their phone).
          email: (await pool.query(`SELECT 1 FROM events WHERE subject_type = 'prospect' AND subject_id = $1 AND track = 'e2e_test'`, [String(pv.prospect_id)])).rowCount ? null : pv.contact_email, baseUrl: APP_BASE_URL, previewToken: pv.token, referralCode: refOk ? refRaw : null,
          trialDays: offer === "trial" ? TRIAL_DAYS : undefined });
        return send(res, 303, "", "text/plain", { Location: co.url });
      }

      const ru = url.pathname.match(/^\/rv\/u\/([A-Za-z0-9_-]{16,40})$/);
      if (ru) {
        const { optOut } = await import("../reviews/requests.js");
        const ok = req.method === "POST" ? await optOut(pool, ru[1]!) : null;
        const page = (body: string) => `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><meta name=robots content=noindex><body style="font:17px/1.5 system-ui,sans-serif;max-width:480px;margin:60px auto;padding:0 20px">${body}</body>`;
        return send(res, 200, ok === null ? page(`<h2>Unsubscribe</h2><p>Stop review request emails?</p><form method=post><button style="font:inherit;padding:10px 18px;border-radius:999px;border:0;background:#111827;color:#fff">Unsubscribe</button></form>`)
          : page(ok ? "<h2>You're unsubscribed.</h2><p>You won't get these emails again.</p>" : "<h2>Done.</h2><p>This link is no longer active.</p>"), undefined, { "Cache-Control": "no-store" });
      }
      if (url.pathname === "/score/suggest" && req.method === "GET") {
        const { clientIp, limited } = await import("./ratelimit.js");
        const q = (url.searchParams.get("q") ?? "").trim();
        if (q.length < 2 || limited("suggest", clientIp(req))) return send(res, 200, "[]", "application/json", { "Cache-Control": "no-store" });
        const lat = Number(req.headers["cf-iplatitude"]), lng = Number(req.headers["cf-iplongitude"]);
        const near = Number.isFinite(lat) && Number.isFinite(lng) && (lat || lng) ? { lat, lng } : null;
        const G = await import("../research/gscore.js");
        const list = await G.suggestBusinesses(q, near, url.searchParams.get("s") ?? undefined).catch((e) => { console.error("score suggest failed:", e instanceof Error ? e.message : e); return []; });
        return send(res, 200, JSON.stringify(list), "application/json", { "Cache-Control": "no-store" });
      }
      const ssm = url.pathname.match(/^\/score\/([A-Za-z0-9_-]{12,40})\/site$/);
      if (ssm && req.method === "GET") {
        const r = (await pool.query(`SELECT report FROM gscores WHERE token = $1`, [ssm[1]])).rows[0];
        if (!r) return send(res, 404, "Not found", "text/plain");
        const P = await import("./score.js");
        const proto = String(req.headers["x-forwarded-proto"] ?? "https").split(",")[0];
        return send(res, 200, await P.scoreSite(r.report, ssm[1]!, `${proto}://${req.headers.host}`), undefined, { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" });
      }
      const sph = url.pathname.match(/^\/score\/([A-Za-z0-9_-]{12,40})\/photo\/(\d)$/);
      if (sph && req.method === "GET") {
        const r = (await pool.query(`SELECT report FROM gscores WHERE token = $1`, [sph[1]])).rows[0];
        const name = r?.report?.detail?.photos?.[Number(sph[2])];
        const G = await import("../research/gscore.js");
        const u = name ? await G.photoUrl(name).catch(() => null) : null;
        return u ? send(res, 302, "", "text/plain", { Location: u, "Cache-Control": "private, max-age=3000" }) : send(res, 404, "Not found", "text/plain");
      }
      const scm = url.pathname.match(/^\/score(?:\/([A-Za-z0-9_-]{12,40}))?\/?$/);
      if (scm) {
        const P = await import("./score.js");
        const nf = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
        if (req.method === "POST") { const o = req.headers.origin; if (o && !sameSite(o, req)) return send(res, 403, "Forbidden", "text/plain"); }
        if (!scm[1]) {
          if (req.method !== "POST") return send(res, 200, P.scoreLanding(), undefined, nf);
          const b = new URLSearchParams(await readBody(req, 4_000));
          const q = { name: (b.get("name") ?? "").trim().slice(0, 120), city: (b.get("city") ?? "").trim().slice(0, 80) };
          const place = (b.get("place") ?? "").trim();
          const direct = b.get("action") === "pick" && /^[A-Za-z0-9_-]{10,300}$/.test(place);
          if (!direct && (!q.name || !q.city)) return send(res, 200, P.scoreLanding({ ...q, error: "Enter your business name and town." }), undefined, nf);
          if (b.get("action") === "nolisting") {
            const who = (b.get("who") ?? "").trim().slice(0, 80), email = (b.get("email") ?? "").trim().toLowerCase().slice(0, 120), phone = (b.get("phone") ?? "").trim().slice(0, 30);
            if (!who || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || b.get("consent") !== "yes") return send(res, 200, P.scoreLanding({ ...q, notFound: true, error: "Add your name, a valid email, and tick the box." }), undefined, nf);
            const { clientIp } = await import("./ratelimit.js");
            await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('readypin_lead',$1,'readypin_nolisting','visitor',$2)`,
              [email, { business: q.name, city: q.city, name: who, email, phone: phone || null, consent: P.CLAIM_CONSENT, ip: clientIp(req) }]);
            const { notifyOwner } = await import("../leads/email.js");
            await notifyOwner(pool, `readypin_nolisting_${email}`, `Readypin: ${q.name} (${q.city}) isn't on Google and wants a listing`, `${who}, ${email}${phone ? `, ${phone}` : ""}. Business: ${q.name}, ${q.city}. No Google listing found by the free score search.`).catch(() => {});
            return send(res, 200, P.scoreLanding({ ...q, thanks: true }), undefined, nf);
          }
          // Bot guard + per-visitor limits before any paid Google call.
          const bc = P.botCheck(b);
          if (bc !== "ok") return send(res, 200, P.scoreLanding({ ...q, error: bc === "stale" ? "This page was open a while. Please search again." : "Please search again." }), undefined, nf);
          { const { limited, clientIp } = await import("./ratelimit.js"); const ip = clientIp(req);
            if (limited("audit", ip) || limited("auditDay", ip)) return send(res, 200, P.scoreLanding({ ...q, error: "You've run several checks already. Please try again later." }), undefined, nf); }
          const cap = Number(process.env.GSCORE_DAILY_MAX ?? 150);
          if ((await pool.query(`SELECT count(*)::int n FROM gscores WHERE created_at > now() - interval '1 day' AND prospect_id IS NULL`)).rows[0].n >= cap)
            return send(res, 200, P.scoreLanding({ ...q, error: "We're getting a lot of requests. Please try again in a few hours." }), undefined, nf);
          const G = await import("../research/gscore.js");
          try {
            if (direct) { const { token } = await G.scoreFor(pool, place, null, { fit: true }); return send(res, 303, "", "text/plain", { Location: `/score/${token}?intro=1` }); }
            const cands = await G.findBusiness(q.name, q.city);
            if (!place) return send(res, 200, cands.length ? P.pickPage(cands, q) : P.scoreLanding({ ...q, notFound: true, error: "We couldn't find that business on Google. Try the name exactly as customers see it, or a nearby town." }), undefined, nf);
            if (!cands.some((c: { id: string }) => c.id === place)) return send(res, 200, P.scoreLanding({ ...q, error: "Please pick your business from the list." }), undefined, nf);
            const { token } = await G.scoreFor(pool, place, null, { fit: true });
            return send(res, 303, "", "text/plain", { Location: `/score/${token}?intro=1` });
          } catch (e) {
            if (e instanceof Error && e.name === "NotAFit") return send(res, 200, P.scoreLanding({ ...q, notAFit: (e as any).bizName || q.name || "this business" }), undefined, nf);
            console.error("google score failed:", e instanceof Error ? e.message : e);
            const blocked = e instanceof Error && e.name === "SpendBlocked";
            return send(res, 200, P.scoreLanding({ ...q, notFound: blocked, error: blocked ? "The free check is paused right now. Leave your details below and we'll send your score." : "Google didn't answer just now. Please try again in a minute." }), undefined, nf);
          }
        }
        const row = (await pool.query(`SELECT g.token, g.report, g.claimed_at, g.prospect_id, p.contact_first_name FROM gscores g LEFT JOIN prospects p ON p.id = g.prospect_id WHERE g.token = $1`, [scm[1]])).rows[0];
        if (!row) return send(res, 404, messagePage(await currentBrand(pool), "Not found", "This report isn't available.", "Run a new free check at /score."));
        if (req.method === "POST") {
          const b = new URLSearchParams(await readBody(req, 4_000));
          const name = (b.get("name") ?? "").trim().slice(0, 80), email = (b.get("email") ?? "").trim().toLowerCase().slice(0, 120), phone = (b.get("phone") ?? "").trim().slice(0, 30);
          if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || b.get("consent") !== "yes")
            return send(res, 200, P.reportPage(row.token, row.report, { firstName: row.contact_first_name, error: "Add your name, a valid email, and tick the box." }), undefined, nf);
          const { clientIp } = await import("./ratelimit.js");
          const done = await pool.query(`UPDATE gscores SET claim_name = $2, claim_email = $3, claim_phone = $4, claim_consent = $5, claim_ip = $6, claimed_at = now() WHERE token = $1 AND claimed_at IS NULL`,
            [row.token, name, email, phone || null, P.CLAIM_CONSENT, clientIp(req)]);
          if (done.rowCount) {
            const { notifyOwner } = await import("../leads/email.js");
            await notifyOwner(pool, `gscore_claim_${row.token}`, `Readypin: ${row.report.detail?.name ?? "a business"} wants their Google profile optimized`,
              `Score ${row.report.score?.score ?? "?"}/100. ${name}, ${email}${phone ? `, ${phone}` : ""}. Report: ${APP_BASE_URL}/score/${row.token}\nNext step (manager access to their existing profile) needs Google API approval.`).catch(() => {});
          }
          // Their sign-up starts right away: designs from their own listing, then details, card ($0), Google.
          try {
            const fl = await (await import("../readypin/intake.js")).flowFromScore(pool, row.token, { name, email, phone });
            return send(res, 303, "", "text/plain", { Location: `/start/${fl.token}` });
          } catch (e) { console.error("readypin intake failed:", e instanceof Error ? e.message : e); }
          return send(res, 303, "", "text/plain", { Location: `/score/${row.token}` });
        }
        const startTok = row.claimed_at ? (await pool.query(`SELECT token FROM start_flows WHERE gscore_token = $1 AND step <> 'closed'`, [row.token])).rows[0]?.token : null;
        return send(res, 200, P.reportPage(row.token, row.report, { firstName: row.contact_first_name, claimed: !!row.claimed_at, startUrl: startTok ? `/start/${startTok}` : null, intro: url.searchParams.get("intro") === "1" && !row.claimed_at }), undefined, nf);
      }
      const lvm = url.pathname.match(/^\/start\/([A-Za-z0-9_-]{20,64})\/live\/?$/);
      if (lvm && req.method === "GET") {
        const S = await import("../readypin/start.js");
        const f = await S.flowByToken(pool, lvm[1]!);
        const html = f && f.step !== "closed" && f.approved_look ? await S.renderDesign(pool, f, f.approved_look) : null;
        return html ? send(res, 200, html, undefined, { "Cache-Control": "no-cache" }) : send(res, 404, "Not found", "text/plain");
      }
      const stm = url.pathname.match(/^\/start\/([A-Za-z0-9_-]{20,64})(?:\/site\/(\d{1,3})\/(\d))?\/?$/);
      if (stm) {
        const S = await import("../readypin/start.js");
        const P = await import("./start.js");
        let f = await S.flowByToken(pool, stm[1]!);
        const nf = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
        if (!f || f.step === "closed") return send(res, 404, messagePage(await currentBrand(pool), "Not found", "This link isn't available.", "Reply to our email and we'll send a fresh one."));
        if (stm[2] !== undefined && req.method === "GET") {
          const look = f.rounds[Number(stm[2])]?.[Number(stm[3])];
          const html = look ? await S.renderDesign(pool, f, look) : null;
          return html ? send(res, 200, html, undefined, nf) : send(res, 404, "Not found", "text/plain");
        }
        const here = `/start/${f.token}`;
        if (req.method === "POST") {
          const o = req.headers.origin; if (o && !sameSite(o, req)) return send(res, 403, "Forbidden", "text/plain");
          const b = new URLSearchParams(await readBody(req, 8_000));
          const a = b.get("action");
          if (a === "round" && f.step === "site") {
            const r = await S.buildRound(pool, f);
            return send(res, 303, "", "text/plain", { Location: r.error ? `${here}?e=${r.error}` : here });
          }
          if (a === "keep" && f.step === "site") { await S.keepWebsite(pool, f, String(b.get("url") ?? "")); return send(res, 303, "", "text/plain", { Location: here }); }
          if (a === "approve" && f.step === "site") { await S.approveDesign(pool, f, Number(b.get("round")), Number(b.get("style"))); return send(res, 303, "", "text/plain", { Location: here }); }
          if (a === "answer" && f.step === "details") {
            const key = b.get("key") ?? "", q = Number(b.get("q") ?? 0);
            const field = S.FIELDS.find((x) => x.key === key);
            if (!field) return send(res, 303, "", "text/plain", { Location: here });
            const raw = field.kind === "hours" ? S.hoursFromForm(b)
              : field.kind === "chips" ? [...b.getAll("pick"), ...(b.get("other") ?? "").split(",")].map((x) => x.trim()).filter(Boolean).join(", ")
              : b.get("value") ?? "";
            const c = S.cleanAnswer(field, raw);
            if (!c.ok) return send(res, 200, P.detailsPage(f, { q, fix: true, error: c.error }), undefined, nf);
            await S.saveAnswer(pool, f, key, c.value);
            return send(res, 303, "", "text/plain", { Location: b.get("fix") ? `${here}?review=1` : here });
          }
          if (a === "confirm" && f.step === "details") {
            const r = await S.confirmDetails(pool, f, b.get("consent") === "1", String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "").split(",")[0]!.trim() || null);
            if (!r.ok) return send(res, 200, P.detailsPage(f, { review: true, error: r.missing.includes("consent") && r.missing.length === 1 ? "Please tick the box to authorize us." : "A few details are still missing. Tap them to fill them in." }), undefined, nf);
            return send(res, 303, "", "text/plain", { Location: here });
          }
          if (a === "card" && f.step === "card") {
            try { return send(res, 303, "", "text/plain", { Location: await S.startCardSetup(pool, f, APP_BASE_URL) }); }
            catch { return send(res, 200, P.cardPage(f, { error: "We couldn't open the secure card page. Please try again in a minute." }), undefined, nf); }
          }
          if (a === "code" && f.step === "verify") {
            const r = await S.submitCode(pool, f, b.get("pin") ?? "");
            if (!r.ok) return send(res, 200, P.verifyPage((await S.flowByToken(pool, f.token))!, { error: r.error }), undefined, nf);
            return send(res, 303, "", "text/plain", { Location: here });
          }
          if (a === "resend" && f.step === "verify") {
            const ok = await S.resendCode(pool, f);
            return send(res, 200, P.verifyPage((await S.flowByToken(pool, f.token))!, ok ? { resent: true } : { error: "We couldn't send a new code. Reply to our email and we'll help." }), undefined, nf);
          }
          if (a === "done" && f.step === "verify") { await S.ownerSaysDone(pool, f); return send(res, 303, "", "text/plain", { Location: here }); }
          return send(res, 303, "", "text/plain", { Location: here });
        }
        if (f.step === "verify" && f.gbp_status === "verification_pending" && await S.checkVerification(pool, f)) f = (await S.flowByToken(pool, f.token))!;
        if (url.searchParams.get("back") === "designs" && f.step === "details") { await S.reopenDesigns(pool, f); f = (await S.flowByToken(pool, f.token))!; }
        const q = url.searchParams.get("q");
        const html = f.step === "site" ? P.sitePage(f, { round: url.searchParams.has("round") ? Number(url.searchParams.get("round")) : undefined, error: url.searchParams.get("e") })
          : f.step === "details" ? P.detailsPage(f, { q: q != null && /^\d{1,2}$/.test(q) ? Number(q) : null, fix: url.searchParams.get("fix") === "1", review: url.searchParams.get("review") === "1" })
          : f.step === "card" ? P.cardPage(f, { returning: url.searchParams.get("card") === "1" })
          : f.step === "verify" ? P.verifyPage(f) : P.livePage(f);
        if (!(await (await import("./owner.js")).isOwner(pool, req)))
          await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('prospect',$1,'start_view','visitor',$2)`, [String(f.prospect_id), { step: f.step }]).catch(() => {});
        return send(res, 200, html, undefined, nf);
      }
      if (url.pathname === "/owner" || url.pathname.startsWith("/owner/")) {
        const O = await import("./owner.js");
        const secure = APP_BASE_URL.startsWith("https") ? "; Secure" : "";
        // On readypin.co the owner side is Readypin HQ: Readypin sign-in, Readypin email, lands on the Readypin view.
        const rpOwner = /^(www\.)?readypin\.co(:\d+)?$/i.test(String(req.headers.host ?? ""));
        const ownerLogin = async (sent = false, bad = false) => rpOwner ? O.readypinOwnerLogin(sent, bad) : O.ownerLoginPage(sent, bad);
        const ownerHome = rpOwner ? "/owner?brand=readypin" : "/owner";
        if (url.pathname === "/owner/code" && req.method === "POST") {
          const o = req.headers.origin; if (o && !sameSite(o, req)) return send(res, 403, "Forbidden", "text/plain");
          const sid = await O.ownerUseCode(pool, new URLSearchParams(await readBody(req, 2_000)).get("code") ?? "");
          if (!sid) return send(res, 200, await ownerLogin(true, true), undefined, { "Cache-Control": "no-store" });
          return send(res, 303, "", "text/plain", { Location: ownerHome, "Set-Cookie": `${O.OWNER_COOKIE}=${sid}; Path=/; Max-Age=7776000; HttpOnly; SameSite=Lax${secure}` });
        }
        if (url.pathname === "/owner/login" && req.method === "POST") {
          const o = req.headers.origin; if (o && !sameSite(o, req)) return send(res, 403, "Forbidden", "text/plain");
          await O.ownerRequestLogin(pool, new URLSearchParams(await readBody(req, 5_000)).get("email") ?? "", APP_BASE_URL, { readypin: rpOwner }).catch(() => {});
          return send(res, 200, await ownerLogin(true), undefined, { "Cache-Control": "no-store" });
        }
        const lt = url.pathname.match(/^\/owner\/login\/([A-Za-z0-9_-]{20,64})$/);
        if (lt && req.method === "GET") {
          const sid = await O.ownerUseToken(pool, lt[1]!);
          if (!sid) return send(res, 200, await ownerLogin(false), undefined, { "Cache-Control": "no-store" });
          return send(res, 302, "", "text/plain", { Location: ownerHome, "Set-Cookie": `${O.OWNER_COOKIE}=${sid}; Path=/; Max-Age=7776000; HttpOnly; SameSite=Lax${secure}` });
        }
        if (!(await O.isOwner(pool, req))) return send(res, 200, await ownerLogin(false), undefined, { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" });
        const sm = url.pathname.match(/^\/owner\/stop\/(\d+)$/);
        if (sm && req.method === "POST") {
          const o = req.headers.origin; if (o && !sameSite(o, req)) return send(res, 403, "Forbidden", "text/plain");
          await (await import("../owner/review.js")).stopProspect(pool, Number(sm[1]));
          return send(res, 303, "", "text/plain", { Location: "/owner#sent" });
        }
        const cm = url.pathname.match(/^\/owner\/call\/(\d+)$/);
        if (cm && req.method === "POST") {
          const o = req.headers.origin; if (o && !sameSite(o, req)) return send(res, 403, "Forbidden", "text/plain");
          const f = new URLSearchParams(await readBody(req, 4_000));
          const C = await import("../owner/calls.js");
          if (f.get("action") === "build") await C.requestBuild(pool, Number(cm[1]));
          else { const oc = f.get("outcome"); if (C.isOutcome(oc)) await C.logCall(pool, Number(cm[1]), oc, { note: f.get("note") ?? "", callbackAt: f.get("callbackAt") ?? "" }); }
          return send(res, 303, "", "text/plain", { Location: "/owner#calls" });
        }
        const sd = url.pathname.match(/^\/owner\/rp\/support\/(\d+)\/done$/);
        if (sd && req.method === "POST") {
          const o = req.headers.origin; if (o && !sameSite(o, req)) return send(res, 403, "Forbidden", "text/plain");
          await (await import("../readypin/support.js")).markDone(pool, Number(sd[1]), new URLSearchParams(await readBody(req, 2_000)).get("note") ?? "");
          return send(res, 303, "", "text/plain", { Location: "/owner?brand=readypin#support" });
        }
        if (req.method === "POST" && url.pathname === "/owner/readypin/email") {
          const o = req.headers.origin; if (o && !sameSite(o, req)) return send(res, 403, "Forbidden", "text/plain");
          const a = new URLSearchParams(await readBody(req, 1_000)).get("a");
          const { DRAFT_VERSION } = await import("../readypin/coldemail.js");
          if (a === "approve") await pool.query(`UPDATE settings SET readypin_email_approved = $1`, [DRAFT_VERSION]);
          if (a === "unapprove") await pool.query(`UPDATE settings SET readypin_email_approved = NULL`);
          if (a === "pause") await pool.query(`UPDATE settings SET readypin_outreach_paused = true`);
          if (a === "unpause") await pool.query(`UPDATE settings SET readypin_outreach_paused = false`);
          return send(res, 303, "", "text/plain", { Location: "/owner/readypin/outreach#campaign" });
        }
        const rpm = req.method === "POST" ? url.pathname.match(/^\/owner\/readypin\/replies\/(\d+)$/) : null;
        if (rpm) {
          const o = req.headers.origin; if (o && !sameSite(o, req)) return send(res, 403, "Forbidden", "text/plain");
          const fd = new URLSearchParams(await readBody(req, 20_000));
          const C = await import("../readypin/coldemail.js");
          if (fd.get("a") === "answer") {
            const r = await C.answerReply(pool, Number(rpm[1]), fd.get("text") ?? "").catch((e) => ({ ok: false, error: String(e instanceof Error ? e.message : e).slice(0, 200) }));
            if (!r.ok) return send(res, 200, page("Not sent", String((r as any).error ?? "Failed").replace(/[<>&"]/g, "")), undefined, { "Cache-Control": "no-store" });
          } else await pool.query(`UPDATE rp_replies SET status = 'done', done_at = now() WHERE id = $1`, [Number(rpm[1])]);
          return send(res, 303, "", "text/plain", { Location: "/owner/readypin/outreach#replies" });
        }
        if (url.pathname === "/owner/readypin/send") {
          const SP = await import("./readypin_send.js");
          if (req.method === "GET") {
            const lid = Number(url.searchParams.get("lead")) || null;
            const l = lid ? (await pool.query(`SELECT * FROM rp_leads WHERE id = $1`, [lid])).rows[0] : null;
            if (l?.flow_id) return send(res, 303, "", "text/plain", { Location: `/owner/readypin/send/${l.flow_id}` });
            const values: Record<string, string> = l ? { leadId: String(l.id), name: l.business_name, category: l.kind ?? "", phone: l.phone ?? "", email: l.email ?? "", town: l.city ?? "" } : {};
            return send(res, 200, SP.buildForm({ values }), undefined, { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" });
          }
          const o = req.headers.origin; if (o && !sameSite(o, req)) return send(res, 403, "Forbidden", "text/plain");
          const fd = new URLSearchParams(await readBody(req, 6_000));
          const v = Object.fromEntries(["leadId", "name", "category", "phone", "email", "town", "placeId"].map((k) => [k, fd.get(k) ?? ""]));
          try {
            const { asReadypin } = await import("../costs/meter.js");
            const fl = await asReadypin(async () => (await import("../readypin/send.js")).buildFor(pool, { ...v, name: v.name!, leadId: Number(v.leadId) || null }));
            return send(res, 303, "", "text/plain", { Location: `/owner/readypin/send/${fl.id}` });
          } catch (e) { return send(res, 200, SP.buildForm({ values: v, error: e instanceof Error ? e.message : String(e) }), undefined, { "Cache-Control": "no-store" }); }
        }
        const spm = url.pathname.match(/^\/owner\/readypin\/send\/(\d+)$/);
        if (spm) {
          const SP = await import("./readypin_send.js");
          let result: { ok: boolean; error?: string; channel?: string; to?: string } | undefined;
          if (req.method === "POST") {
            const o = req.headers.origin; if (o && !sameSite(o, req)) return send(res, 403, "Forbidden", "text/plain");
            const fd = new URLSearchParams(await readBody(req, 6_000));
            const channel = fd.get("channel") === "sms" ? "sms" : "email", to = (channel === "sms" ? fd.get("toPhone") : fd.get("toEmail")) ?? "";
            result = { ...(await (await import("../costs/meter.js")).asReadypin(async () => (await import("../readypin/send.js")).sendSite(pool, Number(spm[1]), { channel, to, asked: fd.get("asked") === "yes", note: fd.get("note") ?? "" }))), channel, to };
          }
          const html = await SP.previewPage(pool, Number(spm[1]), { result, view: url.searchParams.get("view") ?? undefined });
          return html ? send(res, 200, html, undefined, { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" }) : send(res, 404, "Not found", "text/plain");
        }
        if (url.pathname === "/owner/readypin/outreach" && req.method === "GET")
          return send(res, 200, await (await import("./readypin_outreach.js")).outreachPage(pool), undefined, { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" });
        if (url.pathname === "/owner/readypin/calls" && req.method === "POST") {
          const o = req.headers.origin; if (o && !sameSite(o, req)) return send(res, 403, "Forbidden", "text/plain");
          const f = new URLSearchParams(await readBody(req, 6_000));
          const v = Object.fromEntries(["name", "phone", "category", "town", "email", "note", "placeId", "outcome", "callbackAt", "leadId"].map((k) => [k, f.get(k) ?? ""]));
          const OP = await import("./readypin_outreach.js");
          try {
            const { asReadypin } = await import("../costs/meter.js");
            const r = await asReadypin(async () => (await import("../readypin/calls.js")).logCall(pool, { ...v, name: v.name!, phone: v.phone!, outcome: v.outcome as any, leadId: Number(v.leadId) || null, saidYesToText: f.get("saidYes") === "yes" }));
            return send(res, 200, await OP.outreachPage(pool, { flash: { name: v.name!, link: r.link, sms: r.sms, smsError: r.smsError, outcome: v.outcome! } }), undefined, { "Cache-Control": "no-store" });
          } catch (e) { return send(res, 200, await OP.outreachPage(pool, { error: e instanceof Error ? e.message : String(e), values: v }), undefined, { "Cache-Control": "no-store" }); }
        }
        if (url.pathname === "/owner/readypin/new" && req.method === "GET") return send(res, 302, "", "text/plain", { Location: "/owner/readypin/outreach#log" });
        if (url.pathname === "/owner/readypin/new") {
          const RP = await import("./readypin_owner.js");
          if (req.method === "GET") return send(res, 200, RP.newSignupPage({}), undefined, { "Cache-Control": "no-store" });
          const o = req.headers.origin; if (o && !sameSite(o, req)) return send(res, 403, "Forbidden", "text/plain");
          const f = new URLSearchParams(await readBody(req, 4_000));
          const v = { name: f.get("name") ?? "", phone: f.get("phone") ?? "", category: f.get("category") ?? "", town: f.get("town") ?? "", email: f.get("email") ?? "", placeId: f.get("placeId") || null };
          try {
            const { asReadypin } = await import("../costs/meter.js");
            const fl = await asReadypin(async () => (await import("../readypin/intake.js")).flowFromCall(pool, v));
            return send(res, 200, RP.newSignupPage({ link: `${APP_BASE_URL}/start/${fl.token}`, name: v.name }), undefined, { "Cache-Control": "no-store" });
          } catch (e) { return send(res, 200, RP.newSignupPage({ error: e instanceof Error ? e.message : String(e), values: v }), undefined, { "Cache-Control": "no-store" }); }
        }
        const vm = url.pathname.match(/^\/owner\/start\/(\d+)\/verified$/);
        if (vm && req.method === "POST") {
          const o = req.headers.origin; if (o && !sameSite(o, req)) return send(res, 403, "Forbidden", "text/plain");
          await (await import("../readypin/start.js")).markVerified(pool, Number(vm[1]), "owner");
          return send(res, 303, "", "text/plain", { Location: "/owner?brand=readypin#signups" });
        }
        const pm = url.pathname.match(/^\/owner\/phone\/(\d+)$/);
        if (pm && req.method === "POST") {
          const o = req.headers.origin; if (o && !sameSite(o, req)) return send(res, 403, "Forbidden", "text/plain");
          const dec = new URLSearchParams(await readBody(req, 2_000)).get("decision");
          if (dec === "send" || dec === "skip") await (await import("../owner/phonereview.js")).decideMismatch(pool, Number(pm[1]), dec);
          return send(res, 303, "", "text/plain", { Location: "/owner#phones" });
        }
        if ((url.pathname === "/owner" || url.pathname === "/owner/") && req.method === "GET")
          return send(res, 200, await ((url.searchParams.get("brand") === "readypin" || (rpOwner && url.searchParams.get("brand") !== "roofline")) ? O.readypinOwnerPage(pool) : O.ownerPage(pool, APP_BASE_URL, url.searchParams.get("niche"))), undefined, { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" });
        return send(res, 302, "", "text/plain", { Location: "/owner" });
      }
      if (req.method === "GET" && url.pathname === "/purchase/enter") {
        const sid = url.searchParams.get("session_id") ?? "";
        const cs = /^cs_(test|live)_[A-Za-z0-9]+$/.test(sid) ? await stripe("GET", `/v1/checkout/sessions/${sid}`).catch(() => null) : null;
        const D = await import("./dashboard.js");
        const r = await D.sessionFromCheckout(pool, cs);
        if (r.sid) {
          const secure = APP_BASE_URL.startsWith("https") ? "; Secure" : "";
          return send(res, 302, "", "text/plain", { Location: "/dashboard", "Set-Cookie": `${D.SESSION_COOKIE}=${r.sid}; Path=/; Max-Age=7776000; HttpOnly; SameSite=Lax${secure}` });
        }
        if (r.pending) return send(res, 200, `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><meta http-equiv=refresh content="3"><body style="font:18px system-ui;padding:40px;text-align:center">Setting up your account… one moment.</body>`, undefined, { "Cache-Control": "no-store" });
        return send(res, 302, "", "text/plain", { Location: "/login" });
      }
      if (req.method === "GET" && url.pathname === "/purchase/success") {
        const sid = url.searchParams.get("session_id") ?? "";
        let info = { business: null as string | null, email: null as string | null, amount: null as string | null, previewUrl: null as string | null, dashUrl: null as string | null };
        let brand = await currentBrand(pool);
        if (/^cs_(test|live)_[A-Za-z0-9]+$/.test(sid)) {
          const cs = await stripe("GET", `/v1/checkout/sessions/${sid}`).catch(() => null);
          if (cs && cs.status === "complete") {
            const p = cs.client_reference_id ? (await pool.query(
              `SELECT p.business_name, v.config FROM prospects p JOIN niche_versions v ON v.id = p.niche_version_id WHERE p.id = $1`,
              [Number(cs.client_reference_id)])).rows[0] : null;
            if (p) brand = NicheConfig.parse(p.config).brand;
            info = { business: p?.business_name ?? null, email: cs.customer_details?.email ?? null,
              amount: cs.amount_total != null ? `$${(cs.amount_total / 100).toFixed(0)}` : null,
              previewUrl: cs.metadata?.preview_token ? previewUrlFor(cs.metadata.preview_token) : null, dashUrl: `/purchase/enter?session_id=${encodeURIComponent(sid)}` };
          }
        }
        return send(res, 200, successPage(brand, info), undefined, { "Cache-Control": "no-store" });
      }
      if (req.method === "GET" && url.pathname === "/purchase/canceled") {
        const t = url.searchParams.get("t");
        const valid = t && /^[A-Za-z0-9_-]{16,64}$/.test(t) ? await approvedPreview(pool, t) : null;
        return send(res, 200, canceledPage(valid ? NicheConfig.parse(valid.config).brand : await currentBrand(pool), valid ? previewUrlFor(valid.token) : null));
      }

      if (req.method === "POST" && url.pathname === "/hooks/readypin-sms") {
        // Twilio inbound text to the Readypin number: shared token in the webhook URL.
        const want = process.env.READYPIN_SMS_HOOK_TOKEN ?? "";
        const got = url.searchParams.get("token") ?? "";
        if (!want || got.length !== want.length || !timingSafeEqual(Buffer.from(got), Buffer.from(want))) return send(res, 401, "unauthorized", "text/plain");
        const p = new URLSearchParams(await readBody(req, 50_000));
        const S = await import("../readypin/start.js");
        const r = await S.handleInboundSms(pool, { from: p.get("From") ?? "", text: p.get("Body") ?? "" }).catch((e) => { console.error("readypin sms failed:", e instanceof Error ? e.message : e); return {} as { reply?: string }; });
        const xml = r.reply ? `<Message>${r.reply.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</Message>` : "";
        return send(res, 200, `<?xml version="1.0" encoding="UTF-8"?><Response>${xml}</Response>`, "text/xml");
      }
      if (req.method === "POST" && url.pathname === "/hooks/readypin-inbox") {
        // Resend inbound email to the Readypin reply address (svix-signed).
        const secret = process.env.READYPIN_INBOX_SECRET;
        if (!secret) return send(res, 503, "not configured", "text/plain");
        const body = await readBody(req, 1_000_000);
        const H = await import("../inbox/hello.js");
        if (!H.verifySvix(body, { id: String(req.headers["svix-id"] ?? ""), timestamp: String(req.headers["svix-timestamp"] ?? ""), signature: String(req.headers["svix-signature"] ?? "") }, secret))
          return send(res, 401, "unauthorized", "text/plain");
        const ev = JSON.parse(body);
        send(res, 200, "ok", "text/plain");
        if (ev?.type === "email.received" && ev.data?.email_id) (await import("../readypin/start.js")).handleCodeEmail(pool, String(ev.data.email_id))
          .catch((e) => console.error("readypin inbox failed:", e instanceof Error ? e.message : e));
        return;
      }
      if (req.method === "POST" && url.pathname === "/hooks/gbp") {
        // Google Pub/Sub push: shared token in the push URL. The notice only triggers a re-check; Google's status decides.
        const want = process.env.GBP_PUSH_TOKEN ?? "";
        const got = url.searchParams.get("token") ?? "";
        if (!want || got.length !== want.length || !timingSafeEqual(Buffer.from(got), Buffer.from(want))) return send(res, 401, "unauthorized", "text/plain");
        const body = await readBody(req, 100_000);
        send(res, 204, "", "text/plain");
        let parsed: any = null; try { parsed = JSON.parse(body); } catch {}
        const G = await import("../readypin/gbp.js");
        const loc = G.locationFromPush(parsed);
        if (loc) (await import("../readypin/start.js")).onGoogleNotice(pool, loc).catch((e) => console.error("gbp notice failed:", e instanceof Error ? e.message : e));
        return;
      }
      if (req.method === "POST" && url.pathname === "/hooks/hello-inbox") {
        const secret = await (await import("../billing/livesetup.js")).appSecret(pool, "resend_inbox_secret", "RESEND_INBOX_SECRET");
        if (!secret) return send(res, 503, "not configured", "text/plain");
        const body = await readBody(req, 1_000_000);
        const H = await import("../inbox/hello.js");
        if (!H.verifySvix(body, { id: String(req.headers["svix-id"] ?? ""), timestamp: String(req.headers["svix-timestamp"] ?? ""), signature: String(req.headers["svix-signature"] ?? "") }, secret))
          return send(res, 401, "unauthorized", "text/plain");
        const ev = JSON.parse(body);
        send(res, 200, "ok", "text/plain");
        // One inbound webhook on our Resend plan: replies to Readypin addresses go to the Readypin code handler.
        if (ev?.type === "email.received" && ev.data?.email_id && /@(mail\.)?readypin\.co\b/i.test(JSON.stringify(ev.data.to ?? ""))) {
          (await import("../readypin/start.js")).handleCodeEmail(pool, String(ev.data.email_id)).catch((e) => console.error("readypin inbox failed:", e instanceof Error ? e.message : e));
        } else if (ev?.type === "email.received" && ev.data?.email_id) H.handleReceived(pool, String(ev.data.email_id)).catch(async (e) => {
          console.error("hello inbox failed:", e instanceof Error ? e.message : e);
          await pool.query(`INSERT INTO exceptions(subject_type, subject_id, reason) VALUES ('hello_inbox',$1,$2)`, [String(ev.data.email_id), `inbox processing failed: ${e instanceof Error ? e.message : e}`]).catch(() => {});
          const { notifyOwner } = await import("../leads/email.js");
          await notifyOwner(pool, `inbox_fail_${ev.data.email_id}`, "an email to hello@ couldn't be processed", `Check the Resend dashboard (Emails → Receiving) for: ${ev.data.subject ?? ""} from ${ev.data.from ?? ""}.`).catch(() => {});
        });
        return;
      }
      if (req.method === "POST" && url.pathname === "/instantly/webhook") {
        const secret = process.env.INSTANTLY_WEBHOOK_SECRET ?? "";
        const got = String(req.headers["x-roofline-secret"] ?? "");
        const ok = secret.length >= 32 && got.length === secret.length && timingSafeEqual(Buffer.from(got), Buffer.from(secret));
        if (!ok) return send(res, 401, "unauthorized", "text/plain");
        const ev = JSON.parse(await readBody(req, 1_000_000));
        send(res, 200, "ok", "text/plain"); // acknowledge first; process after
        handleInstantlyEvent(pool, ev).catch(async (e) => {
          console.error("instantly event failed:", e instanceof Error ? e.message : e);
          await pool.query(`INSERT INTO exceptions(subject_type, subject_id, reason) VALUES ('instantly_event',$1,$2)`,
            [String(ev?.event_type ?? "?"), `processing failed: ${e instanceof Error ? e.message : e}`]).catch(() => {});
        });
        return;
      }

      if (req.method === "POST" && url.pathname === "/stripe/webhook") {
        const secret = await (await import("../billing/livesetup.js")).appSecret(pool, "stripe_webhook_secret", "STRIPE_WEBHOOK_SECRET");
        if (!secret) return send(res, 503, "webhook not configured", "text/plain");
        const body = await readBody(req);
        if (!verifyWebhook(body, String(req.headers["stripe-signature"] ?? ""), secret)) return send(res, 400, "bad signature", "text/plain");
        const ev = JSON.parse(body);
        const fresh = await handleEvent(pool, ev);
        if (fresh) import("../owner/alerts.js").then((A) => A.alertForStripeEvent(pool, ev)).catch((e) => console.error("owner alert failed:", e?.message));
        if (fresh && ev.type === "checkout.session.completed" && ev.data?.object?.mode === "subscription") {
          // Welcome email (once per customer), outside the billing transaction.
          const cu = await pool.query(`SELECT id FROM customers WHERE stripe_customer_id = $1`, [ev.data.object.customer]);
          if (cu.rowCount) (await import("../onboarding/welcome.js")).sendWelcome(pool, Number(cu.rows[0].id)).catch((e) => console.error("welcome email failed:", e.message));
        }
        return send(res, 200, "ok", "text/plain");
      }

      return send(res, 404, messagePage(await currentBrand(pool), "Not found", "Page not found.", "This page doesn't exist.", "/"));
    } catch (e) {
      console.error("request failed:", e instanceof Error ? e.message : e);
      if (!res.headersSent) send(res, 500, messagePage(FALLBACK_BRAND, "Something went wrong", "Something went wrong.", "Please try again in a moment."));
    }
  }
}

/** A form post is ours when it comes from our main address or from the address the visitor is on (same-origin). */
function sameSite(origin: string, req: { headers: Record<string, unknown> }) {
  try { const o = new URL(origin); return o.origin === new URL(APP_BASE_URL).origin || o.host === String(req.headers.host ?? ""); } catch { return false; }
}
