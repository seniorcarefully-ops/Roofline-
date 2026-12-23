/**
 * Readypin customer dashboard: one magazine-style page (no sidebar) plus a Settings page.
 * Top: what customers see (their Google listing and their website). Then the numbers, where they
 * show up on Google Maps, and reviews. Every value comes from stored data (their Google checks,
 * their sign-up, Stripe). Anything that needs Google's Business Profile API is not shown or faked.
 */
import type pg from "pg";
import type { ScoreReport, GridRank } from "../research/gscore.js";
import { RP_LEGAL_LINKS } from "./readypin_legal.js";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

/** A customer is a Readypin customer when their business has a Readypin sign-up. */
export async function isReadypinCustomer(pool: pg.Pool, customerId: number): Promise<boolean> {
  return !!(await pool.query(`SELECT 1 FROM customers c JOIN start_flows f ON f.prospect_id = c.prospect_id WHERE c.id = $1`, [customerId])).rowCount;
}
export async function isReadypinEmail(pool: pg.Pool, email: string): Promise<boolean> {
  return !!(await pool.query(`SELECT 1 FROM customers c JOIN start_flows f ON f.prospect_id = c.prospect_id WHERE lower(c.email) = lower($1) OR lower(c.lead_email) = lower($1)`, [email])).rowCount;
}

const PIN = `<svg width="18" height="23" viewBox="0 0 28 36" aria-hidden="true"><path d="M14 35C14 35 27 21 27 13A13 13 0 0 0 1 13C1 21 14 35 14 35Z" fill="#1d1d1f"/><path d="M8 13l4 4 8-8" stroke="#34a853" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const I: Record<string, string> = {
  map: `<path d="M12 21s7-6.3 7-12a7 7 0 0 0-14 0c0 5.7 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/>`,
  clock: `<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>`,
  phone: `<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>`,
  ask: `<path d="M4 5h16v11H8l-4 4z"/>`,
  globe: `<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>`,
  dir: `<path d="m12 3 8 8-8 8-8-8z"/><path d="M10 14v-3h4l-1.5-1.5M14 11l-1.5 1.5"/>`,
};
const svg = (k: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[k] ?? ""}</svg>`;
const starRow = (n: number) => `<span class="stars" aria-label="${n.toFixed(1)} stars">${"★".repeat(Math.round(n))}<i>${"★".repeat(5 - Math.round(n))}</i></span>`;
const ago = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** Google's own "write a review" link for a place. */
export const reviewLink = (placeId: string) => `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId)}`;

/** Where the sign-up is, in plain words. Pure. */
export function setupStatus(f: { step: string; gbp_status: string; charge_state: string } | null): { idx: number; title: string; text: string } {
  if (!f) return { idx: 0, title: "Setting up", text: "We're getting your account ready." };
  if (f.step === "live") return { idx: 5, title: "You're live on Google", text: "Your profile is verified and we're managing it for you." };
  if (f.step === "verify") return f.gbp_status === "verification_pending"
    ? { idx: 3, title: "Waiting on Google's verification", text: "Google is checking your business. Enter the code they send you and you're live." }
    : { idx: 3, title: "We're creating your Google profile", text: "Nothing to do right now. We'll tell you the moment Google sends a code." };
  if (f.step === "card") return { idx: 2, title: "Add your card ($0 today)", text: "Your plan starts only when Google verifies your profile." };
  if (f.step === "details") return { idx: 1, title: "Confirm your details", text: "A few quick questions so your Google profile is right." };
  return { idx: 0, title: "Pick your website", text: "Choose one of your three designs to get started." };
}

/** The 9 rank points as a north-up 3x3 (gridRank stores south row first), with plain-language place names. Pure. */
export const COMPASS = ["Northwest", "North", "Northeast", "West", "Your location", "East", "Southwest", "South", "Southeast"];
export function northUp(grid: GridRank): ({ lat: number; lng: number; position: number | null; where: string } | null)[] {
  if (grid.points.length !== 9) return [];
  return [6, 7, 8, 3, 4, 5, 0, 1, 2].map((i, k) => ({ ...grid.points[i]!, where: COMPASS[k]! }));
}
/** One sentence anyone understands. Pure. */
export function rankHeadline(name: string, grid: GridRank): string {
  const pts = grid.points, here = pts.length === 9 ? pts[4]!.position : null;
  const top3 = pts.filter((p) => p.position !== null && p.position <= 3).length;
  const top20 = pts.filter((p) => p.position !== null && p.position <= 20).length;
  const at = here === null ? `you don't show up in the first 20 results right at your location` : here === 1 ? `you're the first result right at your location` : `you're #${here} right at your location`;
  return `When people search "${grid.query}" on Google Maps, ${at}${top3 ? `, and in the top 3 in ${top3} of ${pts.length} spots around town` : top20 ? `, and in the top 20 in ${top20} of ${pts.length} spots around town` : ""}.`;
}

interface Data { c: any; f: any; g: any; r: ScoreReport | null; first: ScoreReport | null; hist: number; name: string; firstName: string | null; placeId: string | null; mapsUrl: string | null; siteUrl: string | null }
async function load(pool: pg.Pool, customerId: number, baseUrl: string): Promise<Data> {
  const c = (await pool.query(`SELECT c.id, c.email, c.livemode, p.id AS pid, p.business_name, p.place_id, p.contact_first_name FROM customers c LEFT JOIN prospects p ON p.id = c.prospect_id WHERE c.id = $1`, [customerId])).rows[0];
  const f = c?.pid ? (await pool.query(`SELECT * FROM start_flows WHERE prospect_id = $1`, [c.pid])).rows[0] ?? null : null;
  const g0 = f?.gscore_token ? (await pool.query(`SELECT token, place_id FROM gscores WHERE token = $1`, [f.gscore_token])).rows[0]
    : c?.pid ? (await pool.query(`SELECT token, place_id FROM gscores WHERE prospect_id = $1 ORDER BY id DESC LIMIT 1`, [c.pid])).rows[0] : null;
  const pid = g0?.place_id ?? c?.place_id ?? null;
  // Latest check of their listing (weekly re-check) and the very first one, for "since you joined".
  const hist = pid ? (await pool.query(`SELECT token, report FROM gscores WHERE place_id = $1 ORDER BY created_at`, [pid])).rows : [];
  const g = hist[hist.length - 1] ?? null;
  const r: ScoreReport | null = g?.report ?? null;
  const val = (k: string) => String(f?.answers?.[k] ?? f?.prefill?.[k] ?? "").trim();
  const placeId = r?.detail.id ?? pid;
  return { c, f, g, r, first: hist[0]?.report ?? null, hist: hist.length, name: val("business_name") || r?.detail.name || c?.business_name || "Your business", firstName: c?.contact_first_name || null,
    placeId, mapsUrl: r?.detail.mapsUrl ?? (placeId ? `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(placeId)}` : null),
    siteUrl: f?.keep_site ? f.keep_site : f?.approved_look ? `${baseUrl}/start/${f.token}/live` : null };
}

export const MAG_CSS = `
*{box-sizing:border-box}html{scroll-behavior:smooth}
body{margin:0;background:#fbfaf7;color:#1d1d1f;font:16px/1.55 -apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
a{color:inherit}.serif{font-family:"Fraunces","Iowan Old Style","Apple Garamond",Georgia,serif}
.bar{position:sticky;top:0;z-index:30;background:rgba(251,250,247,.86);backdrop-filter:saturate(1.4) blur(14px);border-bottom:1px solid #e8e6e1}
.bar .w{display:flex;align-items:center;gap:22px;height:62px}
.logo .tag{font:700 10.5px/1 -apple-system,sans-serif;letter-spacing:.08em;background:#1d1d1f;color:#fff;border-radius:6px;padding:4px 6px;margin-left:2px}
.logo{display:flex;gap:8px;align-items:center;font-weight:700;font-size:18px;text-decoration:none;letter-spacing:-.01em}
.bar nav{margin-left:auto;display:flex;gap:6px;align-items:center}
.bar nav a,.bar nav button{font-family:inherit;font-size:14.5px;font-weight:500;color:#1d1d1f;text-decoration:none;padding:8px 14px;border-radius:999px;background:none;border:0;cursor:pointer}
.bar nav a:hover,.bar nav button:hover{background:#efede8}.bar nav a.on{background:#1d1d1f;color:#fff}
.w{max-width:1180px;margin:0 auto;padding:0 28px}
.mast{padding:56px 0 10px}
.kick{font:700 11.5px/1 -apple-system,sans-serif;letter-spacing:.16em;text-transform:uppercase;color:#6e6e73}
.mast h1{font:500 clamp(44px,7vw,92px)/.96 "Fraunces","Iowan Old Style",Georgia,serif;letter-spacing:-.035em;margin:14px 0 18px}
.dek{display:flex;align-items:center;gap:10px;font-size:19px;color:#3a3a3c;margin:0}.live{width:10px;height:10px;border-radius:50%;background:#34a853;box-shadow:0 0 0 5px rgba(52,168,83,.16)}
.flash{background:#e6f4ea;color:#0d652d;border-radius:14px;padding:12px 16px;margin:22px 0 0;font-weight:600}
.setup{display:flex;gap:18px;align-items:center;flex-wrap:wrap;background:#1d1d1f;color:#fff;border-radius:22px;padding:22px 26px;margin-top:26px}
.setup b{display:block;font-size:19px}.setup span{color:rgba(255,255,255,.7)}.setup div{flex:1;min-width:220px}
.sec{padding:52px 0 8px}.sec-h{display:flex;align-items:baseline;justify-content:space-between;gap:20px;border-top:1px solid #1d1d1f;padding-top:14px;margin-bottom:26px}
.sec-h h2{font:500 clamp(28px,3.6vw,42px)/1.05 "Fraunces","Iowan Old Style",Georgia,serif;letter-spacing:-.02em;margin:0}
.sec-h p{margin:0;color:#6e6e73;max-width:460px;text-align:right;font-size:15px}
.pv2{display:grid;grid-template-columns:1fr 1.3fr;gap:24px}
.card{background:#fff;border-radius:26px;padding:22px;box-shadow:0 1px 2px rgba(0,0,0,.04),0 14px 40px rgba(31,27,20,.06);display:flex;flex-direction:column;gap:16px}
.ch{display:flex;justify-content:space-between;align-items:center;gap:10px}.ch b{font-size:17px;letter-spacing:-.01em}
.pill{font-size:12px;font-weight:700;border-radius:999px;padding:4px 10px;white-space:nowrap;background:#f1f1ee;color:#6e6e73}.pill.ok{background:#e6f4ea;color:#0d652d}
.btns{display:flex;gap:8px;flex-wrap:wrap}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;background:#1d1d1f;color:#fff;border:0;border-radius:999px;padding:12px 20px;font-family:inherit;font-size:15px;font-weight:600;text-decoration:none;cursor:pointer;white-space:nowrap}
.btn.ghost{background:#fff;color:#1d1d1f;box-shadow:inset 0 0 0 1px #dedcd6}.btn.g{background:#1e8e3e}
.gp{border:1px solid #dadce0;border-radius:18px;overflow:hidden;font-family:Roboto,Arial,sans-serif;background:#fff;flex:1}
.gp-ph{display:grid;gap:2px;height:160px;background:#f1f3f4}.gp-ph img{width:100%;height:100%;object-fit:cover;display:block}
.gp-ph.n2{grid-template-columns:2fr 1fr}.gp-ph.n3,.gp-ph.n4{grid-template-columns:2fr 1fr;grid-template-rows:1fr 1fr}.gp-ph.n3 img:first-child,.gp-ph.n4 img:first-child{grid-row:1/3}.gp-ph.n4 img:nth-child(4){display:none}
.gp-ph.none{display:grid;place-items:center;color:#5f6368;font-size:13.5px;padding:0 20px;text-align:center}
.gp-b{padding:14px 16px 6px}.gp-b h3{font:400 22px/1.25 "Google Sans",Roboto,Arial,sans-serif;margin:0;color:#202124}
.gp-r{display:flex;align-items:center;gap:6px;font-size:14px;color:#70757a;margin-top:2px}.gp-r b{color:#202124;font-weight:400}.gp-c{font-size:14px;color:#70757a;margin-top:2px}
.stars{color:#fbbc04;letter-spacing:1px}.stars i{color:#dadce0;font-style:normal}
.gp-a{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;margin:14px 0 6px;border-bottom:1px solid #ebebeb;padding-bottom:12px}
.gp-a span{display:flex;flex-direction:column;align-items:center;gap:6px;font-size:12px;color:#1a73e8;font-weight:500}
.gp-a i{width:36px;height:36px;border-radius:50%;border:1px solid #dadce0;display:grid;place-items:center}
.gp svg{width:17px;height:17px;stroke:#1a73e8;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex:none}
.gp-l{list-style:none;margin:0;padding:4px 0 8px}.gp-l li{display:flex;gap:14px;align-items:flex-start;padding:7px 0;font-size:14px;color:#3c4043}
.empty{flex:1;min-height:280px;border:1.5px dashed #dedcd6;border-radius:18px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;text-align:center;padding:20px;color:#6e6e73}.empty b{color:#1d1d1f}
.br{border:1px solid #e8e6e1;border-radius:16px;overflow:hidden;flex:1;display:flex;flex-direction:column;min-height:380px}
.br-bar{display:flex;align-items:center;gap:6px;padding:10px 12px;background:#f5f4f0;border-bottom:1px solid #e8e6e1}.br-bar i{width:10px;height:10px;border-radius:50%;background:#d6d3cc}
.br-bar span{margin-left:10px;flex:1;background:#fff;border-radius:8px;padding:4px 10px;font-size:12.5px;color:#6e6e73;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.br-v{position:relative;flex:1;overflow:hidden;background:#fff}.br-v iframe{position:absolute;top:0;left:0;width:200%;height:200%;border:0;transform:scale(.5);transform-origin:0 0;pointer-events:none}
.note{font-size:13px;color:#8e8e93;margin:0}
dialog{border:0;border-radius:26px;padding:0;width:min(560px,calc(100vw - 32px));box-shadow:0 30px 80px rgba(0,0,0,.25)}dialog::backdrop{background:rgba(20,18,14,.45)}
dialog form{padding:26px}dialog h3{font:500 28px/1.1 "Fraunces",Georgia,serif;margin:0 0 6px;letter-spacing:-.02em}dialog p{color:#6e6e73;margin:0 0 14px}
textarea{width:100%;font:inherit;padding:14px;border:1px solid #e3e1db;border-radius:16px;background:#faf9f6;min-height:130px;resize:vertical;margin:0 0 14px}
.reqs{list-style:none;padding:0;margin:4px 0 0;font-size:14px;color:#3a3a3c}.reqs li{padding:6px 0;border-top:1px solid #f0eee9}.reqs small{color:#8e8e93;margin-left:6px}
.stats{display:grid;grid-template-columns:repeat(4,1fr);border-top:1px solid #e8e6e1;border-bottom:1px solid #e8e6e1}
.stat{padding:26px 26px 28px;border-left:1px solid #e8e6e1}.stat:first-child{border-left:0;padding-left:0}
.stat .k{font:700 11px/1 -apple-system,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:#6e6e73}
.stat .n{font:500 clamp(56px,6.4vw,84px)/1 "Fraunces","Iowan Old Style",Georgia,serif;letter-spacing:-.045em;margin:18px 0 6px;font-variant-numeric:lining-nums}
.stat .n small{font:500 22px "Fraunces",Georgia,serif;color:#a1a1a6;letter-spacing:-.01em;margin-left:4px}
.stat .s{color:#3a3a3c;font-size:14.5px;min-height:44px}
.cmp{margin-top:14px;display:grid;gap:5px}.cmp div{display:grid;grid-template-columns:52px 1fr 36px;align-items:center;gap:8px;font-size:12px;color:#8e8e93}
.cmp i{display:block;height:6px;border-radius:999px;background:#d6d3cc}.cmp .now i{background:#1e8e3e}.cmp .now{color:#1d1d1f;font-weight:600}.cmp em{font-style:normal;text-align:right}
.up{display:inline-block;margin-top:12px;font-size:13px;font-weight:700;color:#0d652d;background:#e6f4ea;border-radius:999px;padding:3px 10px}.flat{display:inline-block;margin-top:12px;font-size:13px;color:#6e6e73}
.rank{display:grid;grid-template-columns:1.25fr 1fr;gap:28px;align-items:start}
.rank .lede{font:400 clamp(24px,2.6vw,32px)/1.25 "Fraunces","Iowan Old Style",Georgia,serif;letter-spacing:-.015em;margin:0 0 18px}
.rank .lede b{font-weight:600;background:linear-gradient(transparent 62%,#c8ecd2 62%)}
#rkmap .leaflet-tile-pane{filter:grayscale(1) contrast(.92) brightness(1.04)}#rkmap{height:520px;border-radius:24px;overflow:hidden;background:#eef0ea}
.cg{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;background:#fff;border-radius:24px;padding:18px;box-shadow:0 1px 2px rgba(0,0,0,.04),0 14px 40px rgba(31,27,20,.06)}
.cg div{border-radius:16px;padding:14px 10px;text-align:center;color:#fff;min-height:96px;display:flex;flex-direction:column;justify-content:center}
.cg b{font:500 34px/1 "Fraunces",Georgia,serif}.cg small{display:block;font-size:11.5px;opacity:.9;margin-top:6px;font-weight:600}
.t3{background:#1e8e3e}.t10{background:#5aa64a}.t20{background:#e09b0b}.tout{background:#c9473b}.cg .me{box-shadow:0 0 0 3px #fff,0 0 0 6px #1d1d1f}
.key{list-style:none;padding:0;margin:0;display:grid;gap:12px}.key li{display:grid;grid-template-columns:16px 1fr;gap:12px;align-items:start;font-size:15px;color:#3a3a3c}
.key i{width:14px;height:14px;border-radius:4px;margin-top:4px}.key b{color:#1d1d1f}
.how{margin-top:22px;padding-top:18px;border-top:1px solid #e8e6e1;font-size:14px;color:#6e6e73}
.rpin{width:40px;height:40px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);display:grid;place-items:center;color:#fff;font:700 15px -apple-system,sans-serif;box-shadow:0 4px 12px rgba(0,0,0,.25);border:2px solid #fff}
.rpin span{transform:rotate(45deg)}.rpin.me{width:48px;height:48px;border:3px solid #1d1d1f}
.rv2{display:grid;grid-template-columns:1.3fr 1fr;gap:24px}
.quote{border-top:1px solid #e8e6e1;padding:18px 0}.quote:first-child{border-top:0;padding-top:0}
.quote p{font:400 21px/1.4 "Fraunces","Iowan Old Style",Georgia,serif;margin:8px 0 6px;letter-spacing:-.01em}.quote small{color:#8e8e93}
.ask input{flex:1;min-width:0;font:inherit;font-size:14px;padding:12px 14px;border:1px solid #e3e1db;border-radius:12px;background:#faf9f6}
.foot{margin:70px 0 40px;padding-top:18px;border-top:1px solid #e8e6e1;color:#8e8e93;font-size:13px;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
.set{display:grid;grid-template-columns:1fr 1fr;gap:24px}.kv{display:grid;grid-template-columns:auto 1fr;gap:10px 22px;font-size:15px}.kv span{color:#6e6e73}
.price{font:500 72px/1 "Fraunces",Georgia,serif;letter-spacing:-.04em}.price small{font:500 20px -apple-system,sans-serif;color:#6e6e73;letter-spacing:0}
@media(max-width:980px){.pv2,.rank,.rv2,.set{grid-template-columns:1fr}.stats{grid-template-columns:1fr 1fr}.stat:nth-child(3){border-left:0;padding-left:0}.stat:nth-child(n+3){border-top:1px solid #e8e6e1}.sec-h{flex-direction:column;align-items:flex-start}.sec-h p{text-align:left}}
@media(max-width:560px){.w{padding:0 18px}.mast{padding:34px 0 24px}.stat{padding:20px 14px 22px}.stat .n{font-size:52px}.bar nav a,.bar nav button{padding:8px 10px}#rkmap{height:340px}.cg b{font-size:26px}.cg div{min-height:80px}}
`;

/** Shared magazine page frame (customer dashboard, settings, owner HQ). `nav` is the top bar's right side. */
export function magPage(title: string, nav: string, body: string, extraHead = "", home = "/dashboard", brandTag = "") {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(title)} · Readypin</title><meta name="theme-color" content="#fbfaf7">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600&display=swap" rel="stylesheet">${extraHead}<style>${MAG_CSS}</style></head>
<body><header class="bar"><div class="w"><a class="logo" href="${home}">${PIN}Readypin${brandTag ? `<span class="tag">${esc(brandTag)}</span>` : ""}</a><nav>${nav}</nav></div></header>
<main class="w">${body}<footer class="foot"><span>${RP_LEGAL_LINKS} · Readypin is not affiliated with Google.</span><span>Questions? <a href="mailto:hello@mail.readypin.co">hello@mail.readypin.co</a></span></footer></main></body></html>`;
}
function page(title: string, active: "home" | "settings", body: string, extraHead = "") {
  return magPage(title, `<a href="/dashboard"${active === "home" ? ' class="on"' : ""}>Overview</a><a href="/dashboard/settings"${active === "settings" ? ' class="on"' : ""}>Settings</a><form method="post" action="/logout" style="margin:0"><button type="submit">Sign out</button></form>`, body, extraHead);
}

export async function readypinDashboard(pool: pg.Pool, customerId: number, baseUrl: string, flash?: string, now = new Date()): Promise<string> {
  const D = await load(pool, customerId, baseUrl);
  const { f, g, r, first, name, placeId, mapsUrl, siteUrl } = D;
  const d = r?.detail;
  const st = setupStatus(f);
  const live = f?.step === "live";
  const dateLine = now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" });

  // ---- masthead ----
  const mast = `<section class="mast"><div class="kick">${esc(dateLine)}${D.firstName ? ` · For ${esc(D.firstName)}` : ""}</div><h1>${esc(name)}</h1>
<p class="dek">${live ? `<span class="live"></span>Live on Google, managed by Readypin.` : esc(st.title)}</p>
${flash ? `<div class="flash">${esc(flash)}</div>` : ""}
${!live && f ? `<div class="setup"><div><b>${esc(st.title)}</b><span>${esc(st.text)}</span></div>${st.idx < 3 ? `<a class="btn ghost" href="/start/${esc(f.token)}">Continue setup</a>` : ""}</div>` : ""}</section>`;

  // ---- what customers see ----
  const today = now.toLocaleDateString("en-US", { weekday: "long", timeZone: "America/Los_Angeles" });
  const todayHours = (d?.hoursText ?? []).find((h) => h.startsWith(today))?.replace(/^\w+:\s*/, "") ?? null;
  const photoN = Math.min(d?.photos?.length ?? 0, 4);
  const photos = g && photoN ? Array.from({ length: photoN }, (_, i) => `<img src="/score/${esc(g.token)}/photo/${i}" alt="" loading="lazy">`).join("") : "";
  const phone = d?.phone ?? (String(f?.answers?.phone ?? f?.prefill?.phone ?? "") || null);
  const webShown = d?.website ?? siteUrl;
  const gp = d ? `<div class="gp">${photos ? `<div class="gp-ph n${photoN}">${photos}</div>` : `<div class="gp-ph none"><span>No photos on Google yet. We're adding them.</span></div>`}
<div class="gp-b"><h3>${esc(d.name)}</h3>${d.rating ? `<div class="gp-r"><b>${d.rating.toFixed(1)}</b> ${starRow(d.rating)} <span>(${d.reviews})</span></div>` : `<div class="gp-r"><span>No reviews yet</span></div>`}
<div class="gp-c">${esc([d.primaryTypeLabel, (r?.city ?? "").split(",")[0]].filter(Boolean).join(" · "))}</div>
<div class="gp-a"><span><i>${svg("dir")}</i>Directions</span><span><i>${svg("globe")}</i>Website</span><span><i>${svg("phone")}</i>Call</span><span><i>${svg("ask")}</i>Reviews</span></div>
<ul class="gp-l">${d.address ? `<li>${svg("map")}<span>${esc(d.address)}</span></li>` : ""}${todayHours ? `<li>${svg("clock")}<span><b>${esc(today)}</b> · ${esc(todayHours)}</span></li>` : ""}${phone ? `<li>${svg("phone")}<span>${esc(phone)}</span></li>` : ""}${webShown ? `<li>${svg("globe")}<span>${esc(webShown.replace(/^https?:\/\//, "").replace(/\/$/, "").slice(0, 42))}</span></li>` : ""}</ul></div></div>`
    : `<div class="empty"><b>Your Google profile is being set up</b><span>It shows here as soon as Google lists it.</span></div>`;
  const reqs = D.c?.pid ? (await pool.query(`SELECT detail->>'text' AS text, created_at FROM events WHERE subject_type = 'prospect' AND subject_id = $1 AND track = 'rp_change_request' ORDER BY id DESC LIMIT 3`, [String(D.c.pid)])).rows : [];
  const online = `<section class="sec" id="online"><div class="sec-h"><h2>What customers see</h2><p>Your Google profile and your website, exactly as they look right now.</p></div><div class="pv2">
<div class="card"><div class="ch"><b>Google profile</b>${live ? `<span class="pill ok">Verified</span>` : `<span class="pill">${d ? "Not verified yet" : "Being created"}</span>`}</div>${gp}
<div class="btns">${mapsUrl ? `<a class="btn" href="${esc(mapsUrl)}" target="_blank" rel="noopener">Open on Google ↗</a>` : ""}<a class="btn ghost" href="https://business.google.com/locations" target="_blank" rel="noopener">Manage on Google ↗</a></div>
<p class="note">"Manage on Google" opens Google's owner page. Sign in with the Google account you verified with.</p></div>
<div class="card"><div class="ch"><b>Website</b>${siteUrl ? `<span class="pill ok">Live</span>` : `<span class="pill">Not picked yet</span>`}</div>
${siteUrl ? `<div class="br"><div class="br-bar"><i></i><i></i><i></i><span>${esc(siteUrl.replace(/^https?:\/\//, ""))}</span></div><div class="br-v"><iframe src="${esc(siteUrl)}" title="Your website" loading="lazy" tabindex="-1"></iframe></div></div>`
    : `<div class="empty"><b>Pick your website design</b><span>Three designs are waiting for you.</span>${f ? `<a class="btn" href="/start/${esc(f.token)}">Pick a design</a>` : ""}</div>`}
<div class="btns">${siteUrl ? `<a class="btn" href="${esc(siteUrl)}" target="_blank" rel="noopener">Open website ↗</a>` : ""}<button class="btn ghost" type="button" onclick="document.getElementById('chg').showModal()">Request a change</button></div>
${reqs.length ? `<ul class="reqs">${reqs.map((x: any) => `<li>${esc(String(x.text).slice(0, 90))}<small>${esc(ago(new Date(x.created_at)))}</small></li>`).join("")}</ul>` : ""}</div>
</div>
<dialog id="chg"><form method="post" action="/dashboard/rp/request"><h3>Request a change</h3><p>Your website or your Google profile: hours, services, phone, photos. Tell us like you'd tell an assistant. Small changes are included.</p>
<textarea name="text" maxlength="2000" required placeholder="e.g. We're closed Dec 24–26. Add mobile grooming to our services."></textarea>
<div class="btns"><button class="btn" type="submit">Send request</button><button class="btn ghost" type="button" onclick="this.closest('dialog').close()">Cancel</button></div></form></dialog></section>`;

  // ---- the numbers ----
  const spots = (x: ScoreReport | null) => x?.grid?.points?.length ? x.grid.points.filter((p) => p.position !== null && p.position <= 20).length : null;
  const two = D.hist >= 2 && first && r;
  const stat = (k: string, n: string, unit: string, s: string, a: number | null | undefined, b: number | null | undefined, max: number) => {
    const bars = two && a != null && b != null ? `<div class="cmp"><div><span>Joined</span><i style="width:${Math.max(4, Math.round((a / max) * 100))}%"></i><em>${a}</em></div><div class="now"><span>Now</span><i style="width:${Math.max(4, Math.round((b / max) * 100))}%"></i><em>${b}</em></div></div>${b > a ? `<span class="up">▲ ${+(b - a).toFixed(1)} since you joined</span>` : `<span class="flat">No change yet</span>`}` : "";
    return `<div class="stat"><div class="k">${k}</div><div class="n">${n}${unit ? `<small>${unit}</small>` : ""}</div><div class="s">${s}</div>${bars}</div>`;
  };
  const sc = r?.score.score ?? null, rv = d?.reviews ?? null, sp = spots(r);
  const fixed = r ? r.score.checks.filter((x) => x.status === "good").length : null;
  const nextCheck = r ? new Date(new Date(r.at).getTime() + 7 * 86_400_000) : null;
  const numbers = `<section class="sec" id="numbers"><div class="sec-h"><h2>The numbers</h2><p>${two ? `Your first Google check against your latest one (${esc(ago(new Date(r!.at)))}).` : r ? `Your starting point. We re-check every week${nextCheck ? `, next on ${esc(ago(nextCheck))}` : ""}, and show the change here.` : "Your first check runs once you're on Google."}</p></div>
<div class="stats">
${stat("Profile score", sc == null ? "–" : String(sc), sc == null ? "" : "/100", "How complete and active your Google profile is.", first?.score.score, sc, 100)}
${stat("Google reviews", rv == null ? "–" : String(rv), "", d?.rating ? `${d.rating.toFixed(1)} ★ average rating.` : "No rating yet.", first?.detail.reviews, rv, Math.max(rv ?? 1, first?.detail.reviews ?? 1, 1))}
${stat("Top-20 spots", sp == null ? "–" : String(sp), sp == null ? "" : "/9", "Places around town where you show in Google Maps' top 20.", spots(first), sp, 9)}
${stat("Profile fixes done", fixed == null ? "–" : String(fixed), r ? `/${r.score.checks.length}` : "", r && fixed! < r.score.checks.length ? "We're working on the rest." : "Everything on our list is done.", first ? first.score.checks.filter((x) => x.status === "good").length : null, fixed, Math.max(r?.score.checks.length ?? 1, 1))}
</div></section>`;

  // ---- where you show up on Google Maps ----
  const grid = r?.grid && r.grid.points.length === 9 ? r.grid : null;
  const cells = grid ? northUp(grid) : [];
  const tone = (p: number | null) => p === null || p > 20 ? "tout" : p <= 3 ? "t3" : p <= 10 ? "t10" : "t20";
  const label = (p: number | null) => p === null || p > 20 ? "Not in top 20" : p <= 3 ? "Seen first" : p <= 10 ? "On page 1" : "Further down";
  const realCoords = grid && grid.points.every((p) => Math.abs(p.lat) > 0.01);
  const rank = grid ? `<section class="sec" id="rank"><div class="sec-h"><h2>Where you show up on Google Maps</h2><p>Your Google profile's ranking. Your website, reviews and photos all help push it up.</p></div>
<div class="rank"><div>${realCoords ? `<div id="rkmap" role="img" aria-label="Map of your Google Maps rank around town"></div>` : ""}
<div class="cg"${realCoords ? ' style="display:none"' : ""}>${cells.map((x) => `<div class="${tone(x!.position)}${x!.where === "Your location" ? " me" : ""}"><b>${x!.position && x!.position <= 20 ? `#${x!.position}` : "20+"}</b><small>${esc(x!.where)}</small></div>`).join("")}</div></div>
<div><p class="lede">${rankHeadline(name, grid).split(/(#\d+|first result|top 3 in \d+ of \d+|top 20 in \d+ of \d+)/).map((x, i) => i % 2 ? `<b>${esc(x)}</b>` : esc(x)).join("")}</p>
<ul class="key"><li><i class="t3"></i><span><b>#1–3: seen first.</b> You're in the box Google shows before anything else. Most calls go here.</span></li>
<li><i class="t10"></i><span><b>#4–10: on page 1.</b> Customers see you if they scroll a little.</span></li>
<li><i class="t20"></i><span><b>#11–20: further down.</b> Only people who keep scrolling find you.</span></li>
<li><i class="tout"></i><span><b>20+: not seen.</b> Customers there almost never find you.</span></li></ul>
<p class="how">How we check: we search "${esc(grid.query)}" on Google Maps the way a customer would, from your location and 8 spots about ${grid.spacingMiles} mile${grid.spacingMiles === 1 ? "" : "s"} away in every direction. Checked ${esc(ago(new Date(r!.at)))}; re-checked weekly.</p></div></div></section>` : "";
  const mapScript = realCoords ? `<script>addEventListener("load",function(){if(!window.L)return;var pts=${JSON.stringify(cells.map((x) => [x!.lat, x!.lng, x!.position, x!.where]))};
var m=L.map("rkmap",{zoomControl:false,scrollWheelZoom:false,attributionControl:true});L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"© OpenStreetMap"}).addTo(m);
var col=function(p){return p===null||p>20?"#c9473b":p<=3?"#1e8e3e":p<=10?"#5aa64a":"#e09b0b"};
pts.forEach(function(p){var me=p[3]==="Your location";L.marker([p[0],p[1]],{icon:L.divIcon({className:"",iconSize:me?[48,48]:[40,40],iconAnchor:me?[24,48]:[20,40],html:'<div class="rpin'+(me?' me':'')+'" style="background:'+col(p[2])+'"><span>'+(p[2]&&p[2]<=20?p[2]:"20+")+'</span></div>'})}).addTo(m).bindTooltip(p[3]+": "+(p[2]&&p[2]<=20?"#"+p[2]:"not in top 20"))});
m.fitBounds(pts.map(function(p){return[p[0],p[1]]}),{padding:[50,50]})})</script>` : "";

  // ---- reviews ----
  const rvList = (d?.reviewList ?? []).filter((x) => x.text).slice(0, 3);
  const link = placeId ? reviewLink(placeId) : null;
  const smsBody = link ? `Thanks for choosing ${name}! Would you leave us a quick Google review? ${link}` : "";
  const reviews = `<section class="sec" id="reviews"><div class="sec-h"><h2>Reviews</h2><p>More reviews is the fastest way up Google Maps.</p></div><div class="rv2">
<div>${rvList.length ? rvList.map((x) => `<div class="quote">${x.rating ? starRow(x.rating) : ""}<p>“${esc(x.text.slice(0, 240))}${x.text.length > 240 ? "…" : ""}”</p><small>${esc(x.author)}${x.when ? ` · ${esc(x.when)}` : ""}</small></div>`).join("") : `<p class="note">No reviews yet. Your first five make the biggest difference.</p>`}</div>
<div class="card ask"><b style="font-size:17px">Get more reviews</b>${link ? `<p class="note" style="font-size:14.5px;color:#6e6e73">Send this link to happy customers. It opens Google's review box for ${esc(name)}.</p>
<div class="btns" style="flex-wrap:nowrap"><input id="rvlink" readonly value="${esc(link)}" onclick="this.select()"><button class="btn ghost" type="button" onclick="navigator.clipboard.writeText(document.getElementById('rvlink').value).then(()=>{this.textContent='Copied'})">Copy</button></div>
<div class="btns"><a class="btn g" href="sms:?&body=${encodeURIComponent(smsBody)}">Text it</a><a class="btn ghost" href="mailto:?subject=${encodeURIComponent(`A quick favor from ${name}`)}&body=${encodeURIComponent(smsBody)}">Email it</a></div>
<p class="note">Ask right after a job goes well, while it's fresh.</p>` : `<p class="note">Your review link appears once your business is on Google Maps.</p>`}</div></div></section>`;

  const leaflet = realCoords ? `<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" crossorigin=""><script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" crossorigin=""></script>` : "";
  return page(name, "home", mast + online + numbers + rank + reviews + mapScript, leaflet);
}

/** Settings: plan and price, billing status from Stripe, account, help. */
export async function readypinSettings(pool: pg.Pool, customerId: number, baseUrl: string, flash?: string): Promise<string> {
  const D = await load(pool, customerId, baseUrl);
  const { f, name } = D;
  let sub: { status: string; periodEnd: Date | null; cancelAtEnd: boolean } | null = null, subErr = false;
  if (f?.subscription_id) {
    try {
      const { stripe } = await import("../billing/stripe.js");
      const s = await stripe("GET", `/v1/subscriptions/${f.subscription_id}`);
      const end = s.current_period_end ?? s.items?.data?.[0]?.current_period_end;
      sub = { status: s.status, periodEnd: end ? new Date(end * 1000) : null, cancelAtEnd: !!s.cancel_at_period_end };
    } catch { subErr = true; }
  }
  const live = f?.step === "live";
  const status = sub ? (sub.cancelAtEnd ? `Canceled, ends ${sub.periodEnd ? ago(sub.periodEnd) : "at the end of this month"}` : sub.status === "active" ? "Active" : sub.status) : live ? (subErr ? "Active (billing details unavailable right now)" : "Active") : "Starts when Google verifies your profile";
  const body = `<section class="mast"><div class="kick">Settings</div><h1>Your account</h1><p class="dek">${esc(name)}</p>${flash ? `<div class="flash">${esc(flash)}</div>` : ""}</section>
<section class="sec"><div class="set">
<div class="card" id="plan"><div class="ch"><b>Plan</b>${sub && !sub.cancelAtEnd ? `<span class="pill ok">Active</span>` : ""}</div>
<div class="price">$99<small> /month</small></div><p class="note" style="font-size:14.5px;color:#3a3a3c">Google Business Profile setup and management, plus your website.</p>
<div class="kv"><span>Status</span><b>${esc(status)}</b>${sub?.periodEnd && !sub.cancelAtEnd ? `<span>Next charge</span><b>${esc(sub.periodEnd.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }))}</b>` : ""}${!live ? `<span>Today</span><b>$0. Nothing is charged until Google verifies you.</b>` : ""}</div>
<div class="btns">${sub && !sub.cancelAtEnd ? `<form method="post" action="/dashboard/rp/cancel" onsubmit="return confirm('Cancel your plan? Everything keeps working until the end of the month you paid for.')"><button class="btn ghost" type="submit">Cancel plan</button></form>`
    : sub?.cancelAtEnd ? `<form method="post" action="/dashboard/rp/resume"><button class="btn g" type="submit">Keep my plan</button></form>` : ""}</div>
<p class="note">Cancel anytime. Service continues through the month you've paid for.</p></div>
<div class="card"><div class="ch"><b>Account</b></div><div class="kv"><span>Business</span><b>${esc(name)}</b><span>Email</span><b>${esc(D.c?.email ?? "")}</b>${D.siteUrl ? `<span>Website</span><b><a href="${esc(D.siteUrl)}" target="_blank" rel="noopener">Open ↗</a></b>` : ""}</div>
<p class="note">To change your login email, email us at <a href="mailto:hello@mail.readypin.co">hello@mail.readypin.co</a>.</p>
<div class="ch" style="margin-top:10px"><b>Help</b></div><p class="note" style="font-size:14.5px;color:#3a3a3c">Email <a href="mailto:hello@mail.readypin.co">hello@mail.readypin.co</a> and a real person will answer. ${RP_LEGAL_LINKS}</p>
<form method="post" action="/logout"><button class="btn ghost" type="submit">Sign out</button></form></div>
</div></section>`;
  return page("Settings", "settings", body);
}

export function readypinLogin(state: { sent?: boolean; error?: string; email?: string } = {}) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Log in · Readypin</title>
<style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f5f5f7;font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#1d1d1f;padding:20px}
.c{background:#fff;border-radius:28px;padding:36px 32px;width:100%;max-width:420px;box-shadow:0 1px 2px rgba(0,0,0,.04),0 18px 50px rgba(0,0,0,.08)}
.l{display:flex;gap:8px;align-items:center;font-weight:700;font-size:20px;margin-bottom:26px}h1{font-size:28px;letter-spacing:-.02em;margin:0 0 6px}p{color:#6e6e73;margin:0 0 18px}
label{font-weight:600;font-size:14px}input{width:100%;font:inherit;padding:14px;border:1px solid #d2d2d7;border-radius:14px;margin:6px 0 14px}
button{width:100%;background:#1d1d1f;color:#fff;border:0;border-radius:999px;padding:15px;font:600 16px inherit;cursor:pointer}.e{color:#c5221f}.s{font-size:13px;margin-top:18px;text-align:center}a{color:#1e8e3e}</style></head>
<body><div class="c"><div class="l"><svg width="20" height="26" viewBox="0 0 28 36" aria-hidden="true"><path d="M14 35C14 35 27 21 27 13A13 13 0 0 0 1 13C1 21 14 35 14 35Z" fill="#1d1d1f"/><path d="M8 13l4 4 8-8" stroke="#34a853" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>Readypin</div>
${state.error ? `<p class="e">${esc(state.error)}</p>` : ""}
${state.sent ? `<h1>Check your email</h1><p>If that email has a Readypin account, we sent a 6-digit code and a one-tap link. They expire in 20 minutes.</p>
<form method="post" action="/login/code"><input type="hidden" name="email" value="${esc(state.email ?? "")}"><label for="c">6-digit code</label>
<input id="c" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123 456" required style="font-size:26px;letter-spacing:.15em;text-align:center"><button type="submit">Log in</button></form><p class="s"><a href="/login">Use a different email</a></p>`
    : `<h1>Log in</h1><p>No password. We'll email you a code.</p><form method="post" action="/login"><label for="e">Email</label><input id="e" name="email" type="email" autocomplete="email" required value="${esc(state.email ?? "")}"><button type="submit">Email me a code</button></form>`}
<p class="s">${RP_LEGAL_LINKS}</p></div></body></html>`;
}
