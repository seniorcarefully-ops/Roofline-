/**
 * Readypin customer dashboard. Same layout as the shared dashboard shell (sidebar, big greeting,
 * summary cards) in Readypin's own look (ink + Google-green, system type, soft greys).
 * Every number comes from stored data: their Google score report, their sign-up, Stripe.
 * Anything that needs Google's Business Profile API says so instead of showing a made-up value.
 */
import type pg from "pg";
import { SHELL_CSS, sidebar, greeting } from "./shell.js";
import type { ScoreReport } from "../research/gscore.js";
import { RP_LEGAL_LINKS } from "./readypin_legal.js";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

/** A customer is a Readypin customer when their business has a Readypin sign-up. */
export async function isReadypinCustomer(pool: pg.Pool, customerId: number): Promise<boolean> {
  return !!(await pool.query(`SELECT 1 FROM customers c JOIN start_flows f ON f.prospect_id = c.prospect_id WHERE c.id = $1`, [customerId])).rowCount;
}
export async function isReadypinEmail(pool: pg.Pool, email: string): Promise<boolean> {
  return !!(await pool.query(`SELECT 1 FROM customers c JOIN start_flows f ON f.prospect_id = c.prospect_id WHERE lower(c.email) = lower($1) OR lower(c.lead_email) = lower($1)`, [email])).rowCount;
}

const RP_CSS = `
:root{--paper:#f5f5f7;--bg:#f5f5f7;--card:#fff;--navy:#1d1d1f;--orange:#1e8e3e;--orange-soft:#e6f4ea;--accent:#1e8e3e;--ink:#1d1d1f;--ink2:#6e6e73;--ink3:#8e8e93;--line:#e5e5ea;--green:#1e8e3e;--green-soft:#e6f4ea;--amber:#b06000;--amber-soft:#fef3e0;--red:#c5221f}
body.sh{font:16px/1.5 -apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
.sh-side{border-right:0;box-shadow:1px 0 0 var(--line)}
.sh-logo{text-transform:none;font:700 21px/1 -apple-system,BlinkMacSystemFont,"SF Pro Display",sans-serif;letter-spacing:-.02em;color:var(--ink)}
.sh-side a.it.on{background:var(--ink);color:#fff}.sh-side a.it.on .bd{color:var(--ink)}
.sh-burger b{text-transform:none;font:700 18px -apple-system,sans-serif;color:var(--ink)}
.sh-head h1{text-transform:none;font:700 clamp(30px,4vw,46px)/1.05 -apple-system,BlinkMacSystemFont,"SF Pro Display",sans-serif;letter-spacing:-.03em}
.sh-head .dt{text-transform:none;letter-spacing:0;font-weight:500;font-size:15px}
.sh-card{border-radius:24px;box-shadow:0 1px 2px rgba(0,0,0,.04),0 8px 24px rgba(0,0,0,.04)}
.sh-big{font:700 52px/1.05 -apple-system,BlinkMacSystemFont,"SF Pro Display",sans-serif;letter-spacing:-.03em}
.sh-foot button,.sh-foot a{text-transform:none;letter-spacing:0;font-size:14px}
.rp-sec{margin:0 0 28px;scroll-margin-top:24px}.rp-sec>h2{font:700 24px/1.2 -apple-system,BlinkMacSystemFont,"SF Pro Display",sans-serif;letter-spacing:-.02em;margin:0 0 4px}
.rp-sec>.lead{color:var(--ink2);margin:0 0 16px}
.panel{background:#fff;border-radius:24px;padding:26px 28px;box-shadow:0 1px 2px rgba(0,0,0,.04),0 8px 24px rgba(0,0,0,.04)}
.flash{background:var(--green-soft);color:#0d652d;border-radius:14px;padding:12px 16px;margin-bottom:20px;font-weight:600}
.status{display:flex;gap:18px;align-items:center;flex-wrap:wrap;background:var(--ink);color:#fff;border-radius:24px;padding:24px 28px;margin-bottom:20px}
.status .dot{width:46px;height:46px;border-radius:50%;display:grid;place-items:center;background:rgba(255,255,255,.12);flex:none}
.status .dot svg{width:24px;height:24px;stroke:#5bd07a;fill:none;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}
.status b{display:block;font-size:19px;letter-spacing:-.01em}.status span{color:rgba(255,255,255,.72);font-size:15px}.status .gx{flex:1;min-width:220px}
.status a.btn,.status button.btn{background:#fff;color:var(--ink)}
.steps{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;list-style:none;margin:0 0 28px;padding:0}
.steps li{font-size:13px;font-weight:600;color:var(--ink3);border-top:4px solid var(--line);padding-top:8px}
.steps li.done{color:var(--green);border-color:var(--green)}.steps li.now{color:var(--ink);border-color:var(--ink)}
.ring{display:flex;align-items:center;gap:18px}.ring svg{width:92px;height:92px;flex:none}
.stars{color:#fbbc04;letter-spacing:1px}.stars i{color:#dadce0;font-style:normal}
.gpanel{background:#fff;border-radius:24px;padding:26px 28px;box-shadow:0 1px 2px rgba(0,0,0,.04),0 8px 24px rgba(0,0,0,.04)}
.ghead{display:flex;align-items:center;gap:16px;flex-wrap:wrap;margin-bottom:22px}
.gavatar{width:58px;height:58px;border-radius:50%;background:var(--ink);color:#fff;display:grid;place-items:center;font:700 22px -apple-system,sans-serif;position:relative;flex:none;overflow:hidden}
.gavatar img{width:100%;height:100%;object-fit:cover}
.gavatar .v{position:absolute;right:-2px;bottom:-2px;width:20px;height:20px;border-radius:50%;background:#1a73e8;border:2px solid #fff;display:grid;place-items:center}
.gavatar .v svg{width:10px;height:10px;stroke:#fff;stroke-width:3;fill:none}
.ghead h3{font:700 22px/1.2 -apple-system,sans-serif;letter-spacing:-.02em;margin:0}.ghead small{color:var(--ink2);font-size:14px}
.ghead .str{margin-left:auto;text-align:right;font-size:14px;color:var(--ink2)}.ghead .str b{display:block;color:var(--ink);font-size:16px}
.tiles{display:grid;grid-template-columns:repeat(5,1fr);gap:10px}
.tile{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;text-align:center;min-height:104px;border-radius:18px;background:var(--paper);color:var(--ink);text-decoration:none;font-weight:600;font-size:14.5px;padding:14px 10px;position:relative;border:0;cursor:pointer;font-family:inherit;transition:transform .12s,background .12s}
.tile:hover{background:#ececf0;transform:translateY(-1px);text-decoration:none}
.tile svg{width:26px;height:26px;stroke:var(--ink);fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.tile.soon{color:var(--ink3);cursor:default}.tile.soon svg{stroke:var(--ink3)}.tile.soon:hover{transform:none;background:var(--paper)}
.tile em{position:absolute;top:8px;right:8px;font-style:normal;font-size:10.5px;font-weight:700;letter-spacing:.03em;background:#fff;color:var(--ink2);border-radius:999px;padding:2px 7px}
.tile.go{background:var(--green-soft)}.tile.go svg{stroke:var(--green)}
.gnote{margin-top:16px;font-size:13.5px;color:var(--ink2)}
.fx{list-style:none;margin:0;padding:0}.fx li{display:grid;grid-template-columns:28px 1fr auto;gap:12px;padding:14px 0;border-top:1px solid var(--line);align-items:start}.fx li:first-child{border-top:0}
.fx i{width:24px;height:24px;border-radius:50%;display:grid;place-items:center;font-style:normal;font-size:13px;color:#fff;margin-top:1px}
.fx i.good{background:var(--green)}.fx i.fix{background:var(--amber)}.fx i.unknown{background:#c7c7cc}
.fx b{display:block}.fx small{color:var(--ink2);display:block;font-size:14px}
.pill{font-size:12.5px;font-weight:700;border-radius:999px;padding:4px 10px;white-space:nowrap}
.pill.good{background:var(--green-soft);color:#0d652d}.pill.fix{background:var(--amber-soft);color:var(--amber)}.pill.unknown{background:var(--paper);color:var(--ink2)}
.two{display:grid;grid-template-columns:1.2fr 1fr;gap:20px}
.rv{border-top:1px solid var(--line);padding:14px 0}.rv:first-of-type{border-top:0;padding-top:4px}.rv b{font-size:15px}.rv p{margin:4px 0 0;color:var(--ink);font-size:15px}.rv small{color:var(--ink3)}
.ask .link{display:flex;gap:8px;margin:12px 0}.ask input{flex:1;min-width:0;font:inherit;font-size:14px;padding:12px 14px;border:1px solid var(--line);border-radius:12px;background:var(--paper)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;background:var(--ink);color:#fff;border:0;border-radius:999px;padding:12px 20px;font:600 15px -apple-system,sans-serif;text-decoration:none;cursor:pointer;white-space:nowrap}
.btn.g{background:var(--green)}.btn.ghost{background:#fff;color:var(--ink);box-shadow:inset 0 0 0 1px var(--line)}
.btns{display:flex;gap:8px;flex-wrap:wrap}
.grid3{display:grid;grid-template-columns:repeat(3,64px);gap:8px;margin:6px 0 14px}
.grid3 div{height:64px;border-radius:14px;display:grid;place-items:center;font:700 17px -apple-system,sans-serif;color:#fff}
.grid3 .top3{background:var(--green)}.grid3 .top10{background:#7cb342}.grid3 .top20{background:#f9ab00}.grid3 .out{background:#d93025}.grid3 .you{outline:3px solid var(--ink);outline-offset:2px}
.rk{display:flex;gap:36px;align-items:center;flex-wrap:wrap}.rk .sum{flex:1;min-width:220px}.rk .sum b{display:block;font:700 34px/1.1 -apple-system,sans-serif;letter-spacing:-.02em}.legend{display:flex;gap:14px;flex-wrap:wrap;font-size:13px;color:var(--ink2)}.legend i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px;vertical-align:-1px}
.site{display:grid;grid-template-columns:300px 1fr;gap:28px;align-items:start}
.phone{border:9px solid #1d1d1f;border-radius:36px;overflow:hidden;height:560px;background:#fff;box-shadow:0 24px 60px rgba(0,0,0,.16)}
.phone iframe{width:100%;height:100%;border:0}
textarea{width:100%;font:inherit;padding:14px;border:1px solid var(--line);border-radius:16px;background:var(--paper);min-height:110px;resize:vertical;margin:6px 0 12px}
.reqs{list-style:none;padding:0;margin:16px 0 0}.reqs li{border-top:1px solid var(--line);padding:12px 0;font-size:15px}.reqs small{display:block;color:var(--ink3)}
.plan{display:flex;justify-content:space-between;gap:20px;flex-wrap:wrap;align-items:flex-start}
.price{font:700 44px/1 -apple-system,sans-serif;letter-spacing:-.03em}.price small{font-size:17px;color:var(--ink2);font-weight:500;letter-spacing:0}
.kv{display:grid;grid-template-columns:auto 1fr;gap:8px 18px;font-size:15px;margin-top:16px}.kv span{color:var(--ink2)}
.muted{color:var(--ink2);font-size:14px}.foot{color:var(--ink3);font-size:13px;margin-top:36px}.foot a{color:inherit}

.hsub{margin:10px 0 0;color:var(--ink2);font-size:16px;display:flex;align-items:center;gap:8px}.live{width:9px;height:9px;border-radius:50%;background:#34a853;box-shadow:0 0 0 4px #e6f4ea}
.pv2{display:grid;grid-template-columns:1fr 1.25fr;gap:20px}
.pvc{background:#fff;border-radius:26px;padding:22px;box-shadow:0 1px 2px rgba(0,0,0,.04),0 10px 30px rgba(0,0,0,.05);display:flex;flex-direction:column;gap:16px}
.pvh{display:flex;justify-content:space-between;align-items:flex-start;gap:10px}.pvh small{font-size:11.5px;font-weight:700;letter-spacing:.08em;color:var(--ink3)}.pvh h2{font:700 21px/1.2 -apple-system,sans-serif;letter-spacing:-.02em;margin:2px 0 0}
.gp{border:1px solid #dadce0;border-radius:18px;overflow:hidden;font-family:Roboto,Arial,sans-serif;background:#fff;flex:1}
.gp-ph{display:grid;gap:2px;height:150px;background:#f1f3f4}.gp-ph img{width:100%;height:100%;object-fit:cover;display:block}
.gp-ph.n2{grid-template-columns:2fr 1fr}.gp-ph.n3,.gp-ph.n4{grid-template-columns:2fr 1fr;grid-template-rows:1fr 1fr}.gp-ph.n3 img:first-child,.gp-ph.n4 img:first-child{grid-row:1/3}.gp-ph.n4 img:nth-child(4){display:none}
.gp-ph.none{display:grid;place-items:center;color:#5f6368;font-size:13.5px;padding:0 20px;text-align:center}
.gp-b{padding:14px 16px 6px}.gp-b h3{font:400 22px/1.25 "Google Sans",Roboto,Arial,sans-serif;margin:0;color:#202124}
.gp-r{display:flex;align-items:center;gap:6px;font-size:14px;color:#70757a;margin-top:2px}.gp-r b{color:#202124;font-weight:400}.gp-r .stars{font-size:13px}
.gp-c{font-size:14px;color:#70757a;margin-top:2px}
.gp-a{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;margin:14px 0 6px;border-bottom:1px solid #ebebeb;padding-bottom:12px}
.gp-a span{display:flex;flex-direction:column;align-items:center;gap:6px;font-size:12px;color:#1a73e8;font-weight:500}
.gp-a i{width:36px;height:36px;border-radius:50%;border:1px solid #dadce0;display:grid;place-items:center}.gp-a svg{width:17px;height:17px;stroke:#1a73e8;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.gp-l{list-style:none;margin:0;padding:4px 0 8px}.gp-l li{display:flex;gap:14px;align-items:flex-start;padding:7px 0;font-size:14px;color:#3c4043}.gp-l svg{width:18px;height:18px;stroke:#1a73e8;fill:none;stroke-width:2;flex:none;stroke-linecap:round;stroke-linejoin:round}
.gp-empty{flex:1;min-height:260px;border:1.5px dashed var(--line);border-radius:18px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;text-align:center;padding:20px;color:var(--ink2)}
.gp-empty svg{width:34px;height:34px;stroke:var(--ink3);fill:none;stroke-width:1.6}.gp-empty b{color:var(--ink)}
.br{border:1px solid var(--line);border-radius:16px;overflow:hidden;flex:1;display:flex;flex-direction:column;min-height:360px}
.br-bar{display:flex;align-items:center;gap:6px;padding:10px 12px;background:#f5f5f7;border-bottom:1px solid var(--line)}.br-bar i{width:10px;height:10px;border-radius:50%;background:#d2d2d7}
.br-bar span{margin-left:10px;flex:1;background:#fff;border-radius:8px;padding:4px 10px;font-size:12.5px;color:var(--ink2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.br-v{position:relative;flex:1;overflow:hidden;background:#fff}.br-v iframe{position:absolute;top:0;left:0;width:200%;height:200%;border:0;transform:scale(.5);transform-origin:0 0;pointer-events:none}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:16px}
.kpi{background:#fff;border-radius:22px;padding:20px 22px;box-shadow:0 1px 2px rgba(0,0,0,.04),0 8px 24px rgba(0,0,0,.04);display:flex;flex-direction:column;gap:2px}
.kpi small{color:var(--ink2);font-size:14px;font-weight:500}.kpi b{font:700 40px/1.1 -apple-system,"SF Pro Display",sans-serif;letter-spacing:-.03em;margin-top:6px}.kpi b em{font-style:normal;font-size:18px;color:var(--ink3);font-weight:600;letter-spacing:0}
.kpi .ks{color:var(--ink2);font-size:13.5px}.kpi .up,.kpi .dn,.kpi .fl{margin-top:8px;font-size:13px;font-weight:700;align-self:flex-start;border-radius:999px;padding:3px 9px}
.kpi .up{background:var(--green-soft);color:#0d652d}.kpi .dn{background:#fce8e6;color:var(--red)}.kpi .fl{background:var(--paper);color:var(--ink2)}
.ph{margin:0 0 8px;font-size:17px}.more{margin-top:10px}.more summary{cursor:pointer;font-weight:600;color:var(--ink2);padding:8px 0}
.tl{list-style:none;margin:0;padding:0 0 0 18px;border-left:2px solid var(--line)}.tl li{position:relative;padding:0 0 16px 4px}.tl li:empty{display:none}
.tl li:before{content:"";position:absolute;left:-25px;top:5px;width:10px;height:10px;border-radius:50%;background:var(--green);box-shadow:0 0 0 3px #fff}.tl b{display:block;font-size:15px;font-weight:600}.tl small{color:var(--ink3)}
@media(max-width:1100px){.pv2{grid-template-columns:1fr}.kpis{grid-template-columns:1fr 1fr}}
@media(max-width:560px){.kpis{grid-template-columns:1fr 1fr;gap:10px}.kpi{padding:16px}.kpi b{font-size:32px}.br{min-height:300px}}
@media(max-width:1100px){.tiles{grid-template-columns:repeat(3,1fr)}.two{grid-template-columns:1fr}}
@media(max-width:860px){.tiles{grid-template-columns:repeat(2,1fr)}.site{grid-template-columns:1fr}.phone{height:480px;max-width:300px}.steps{grid-template-columns:repeat(5,minmax(0,1fr))}.steps li{font-size:11px}.ghead .str{margin-left:0;text-align:left}}
`;

const I: Record<string, string> = {
  map: `<path d="M12 21s7-6.3 7-12a7 7 0 0 0-14 0c0 5.7 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/>`,
  star: `<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>`,
  photo: `<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>`,
  clock: `<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>`,
  list: `<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>`,
  ask: `<path d="M4 5h16v11H8l-4 4z"/><path d="m12 8 .9 1.8 2 .3-1.5 1.4.4 2-1.8-1-1.8 1 .4-2-1.5-1.4 2-.3z"/>`,
  post: `<rect x="4" y="3" width="13" height="18" rx="2"/><path d="M8 8h5M8 12h5M8 16h3M19 6v6M16 9h6"/>`,
  chart: `<path d="M3 17l5-5 4 4 8-8M15 8h5v5"/>`,
  globe: `<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>`,
  check: `<path d="m5 12 5 5 9-10"/>`,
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

export async function readypinDashboard(pool: pg.Pool, customerId: number, baseUrl: string, flash?: string, now = new Date()): Promise<string> {
  const c = (await pool.query(`SELECT c.id, c.email, c.livemode, p.id AS pid, p.business_name, p.place_id, p.contact_first_name FROM customers c LEFT JOIN prospects p ON p.id = c.prospect_id WHERE c.id = $1`, [customerId])).rows[0];
  const f = c?.pid ? (await pool.query(`SELECT * FROM start_flows WHERE prospect_id = $1`, [c.pid])).rows[0] ?? null : null;
  const g = f?.gscore_token
    ? (await pool.query(`SELECT token, report FROM gscores WHERE token = $1`, [f.gscore_token])).rows[0]
    : c?.pid ? (await pool.query(`SELECT token, report FROM gscores WHERE prospect_id = $1 ORDER BY id DESC LIMIT 1`, [c.pid])).rows[0] : null;
  // Show the latest check of their listing (the weekly re-check), falling back to the sign-up one.
  const latest = g ? (await pool.query(`SELECT token, report FROM gscores WHERE place_id = (SELECT place_id FROM gscores WHERE token = $1) ORDER BY created_at DESC LIMIT 1`, [g.token])).rows[0] : null;
  if (latest) Object.assign(g, latest);
  const r: ScoreReport | null = g?.report ?? null;
  const val = (k: string) => String(f?.answers?.[k] ?? f?.prefill?.[k] ?? "").trim();
  const name = val("business_name") || r?.detail.name || c?.business_name || "Your business";
  const firstName = c?.contact_first_name || null;
  const st = setupStatus(f);
  const placeId = r?.detail.id ?? c?.place_id ?? null;
  const mapsUrl = r?.detail.mapsUrl ?? (placeId ? `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(placeId)}` : null);
  const siteUrl = f?.approved_look ? `${baseUrl}/start/${f.token}/live` : null;
  const reqs = c?.pid ? (await pool.query(`SELECT detail->>'text' AS text, created_at FROM events WHERE subject_type = 'prospect' AND subject_id = $1 AND track = 'rp_change_request' ORDER BY id DESC LIMIT 10`, [String(c.pid)])).rows : [];

  // Billing: Stripe is the source of truth; if it can't be reached we say so.
  let sub: { status: string; periodEnd: Date | null; cancelAtEnd: boolean } | null = null, subErr = false;
  if (f?.subscription_id) {
    try {
      const { stripe } = await import("../billing/stripe.js");
      const s = await stripe("GET", `/v1/subscriptions/${f.subscription_id}`);
      const end = s.current_period_end ?? s.items?.data?.[0]?.current_period_end;
      sub = { status: s.status, periodEnd: end ? new Date(end * 1000) : null, cancelAtEnd: !!s.cancel_at_period_end };
    } catch { subErr = true; }
  }

  // ---- summary cards ----
  const score = r?.score.score ?? null;
  const ringPct = score ?? 0;
  const ringColor = score === null ? "#c7c7cc" : score >= 70 ? "#1e8e3e" : score >= 45 ? "#f9ab00" : "#d93025";
  const ring = `<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15.5" fill="none" stroke="#eef0f2" stroke-width="4"/><circle cx="18" cy="18" r="15.5" fill="none" stroke="${ringColor}" stroke-width="4" stroke-linecap="round" stroke-dasharray="${(ringPct / 100) * 97.4} 97.4" transform="rotate(-90 18 18)"/><text x="18" y="21.5" text-anchor="middle" font-size="10" font-weight="700" fill="#1d1d1f">${score ?? "–"}</text></svg>`;
  const fixes = r?.score.checks.filter((x) => x.status === "fix") ?? [];
  const pts = r?.grid?.points ?? [];
  const inTop = pts.filter((p) => p.position !== null && p.position <= 20);
  const avg = inTop.length ? Math.round(inTop.reduce((a, p) => a + (p.position ?? 0), 0) / inTop.length) : null;
  const cards = `<div class="sh-cards">
<div class="sh-card"><h3>Profile strength</h3><div class="ring">${ring}<div><b style="font-size:18px">${score === null ? "Not checked yet" : score >= 70 ? "Strong" : score >= 45 ? "Getting there" : "Needs work"}</b><div class="muted">${fixes.length ? `${fixes.length} thing${fixes.length > 1 ? "s" : ""} we're fixing` : score === null ? "We'll check your profile soon." : "Nothing to fix right now."}</div></div></div>
${r ? `<p class="sh-note">Checked ${esc(ago(new Date(r.at)))} from your public Google listing.</p>` : ""}</div>
<div class="sh-card"><h3>Google rating</h3>${r?.detail.rating ? `<div class="sh-big">${r.detail.rating.toFixed(1)}</div><div>${starRow(r.detail.rating)} <span class="muted">${r.detail.reviews} review${r.detail.reviews === 1 ? "" : "s"}</span></div>` : `<div class="sh-big">–</div><p class="sh-note">No reviews on Google yet. Ask your first customers below.</p>`}</div>
<div class="sh-card"><h3>Map rank around town</h3>${pts.length ? `<div class="sh-big">${inTop.length}<small>of ${pts.length} spots</small></div><p class="sh-note">In the top 20 for "${esc(r!.grid!.query)}"${avg ? `, average #${avg}` : ""}.</p>` : `<div class="sh-big">–</div><p class="sh-note">We'll measure this once you're on Google Maps.</p>`}</div>
</div>`;

  // ---- Google panel (modelled on Google's own merchant panel) ----
  const tile = (icon: string, label: string, href: string | null, o: { soon?: boolean; go?: boolean; ext?: boolean } = {}) =>
    o.soon || !href ? `<div class="tile soon" title="Available once Google connects your profile to Readypin">${svg(icon)}${esc(label)}<em>SOON</em></div>`
      : `<a class="tile${o.go ? " go" : ""}" href="${esc(href)}"${o.ext ? ' target="_blank" rel="noopener"' : ""}>${svg(icon)}${esc(label)}</a>`;
  const photo = r?.detail.photos?.length && g ? `<img src="/score/${esc(g.token)}/photo/0" alt="">` : esc(name.slice(0, 1).toUpperCase());
  const google = `<section class="rp-sec" id="google"><h2>Your business on Google</h2><p class="lead">The same tools Google gives owners, handled for you.</p>
<div class="gpanel"><div class="ghead"><div class="gavatar">${photo}${f?.step === "live" ? `<span class="v">${svg("check")}</span>` : ""}</div>
<div><h3>${esc(name)}</h3><small>${esc([r?.detail.primaryTypeLabel, (r?.city ?? "").split(",")[0]].filter(Boolean).join(" · ") || val("category"))}</small></div>
<div class="str"><b>${score === null ? "–" : `${score}/100`}</b>Profile strength</div></div>
<div class="tiles">
${tile("map", "See it on Maps", mapsUrl, { ext: true })}
${tile("star", "Read reviews", "#reviews")}
${tile("ask", "Ask for reviews", placeId ? "#ask" : null, { go: true })}
${tile("globe", "Your website", siteUrl ? "#site" : null)}
${tile("list", "What we're fixing", "#fixes")}
${tile("chart", "Map rank", "#rank")}
${tile("photo", "Photos", null, { soon: true })}
${tile("clock", "Hours & holidays", null, { soon: true })}
${tile("post", "Weekly posts", null, { soon: true })}
${tile("chart", "Calls & views", null, { soon: true })}
</div>
<p class="gnote">Tiles marked SOON turn on once Google approves Readypin's access to manage profiles. Until then, tell us any change under <a href="#site">Request a change</a> and we'll make it.</p></div></section>`;

  // ---- fixes ----
  const fixList = r ? `<ul class="fx">${[...r.score.checks].sort((a, b) => ({ fix: 0, unknown: 1, good: 2 }[a.status] - { fix: 0, unknown: 1, good: 2 }[b.status])).map((x) =>
    `<li><i class="${x.status}">${x.status === "good" ? "✓" : x.status === "fix" ? "!" : "?"}</i><div><b>${esc(x.label)}</b><small>${esc(x.status === "fix" ? x.fix : x.detail)}</small></div><span class="pill ${x.status}">${x.status === "good" ? "Done" : x.status === "fix" ? "We're on it" : "Couldn't check"}</span></li>`).join("")}</ul>`
    : `<p class="muted">We'll run your first Google check as soon as your profile is live.</p>`;
  const fixesSec = `<section class="rp-sec" id="fixes"><h2>What we're fixing</h2><p class="lead">Every item from your Google check, and where it stands.</p><div class="panel">${fixList}</div></section>`;

  // ---- reviews ----
  const rvList = (r?.detail.reviewList ?? []).slice(0, 5);
  const link = placeId ? reviewLink(placeId) : null;
  const smsBody = link ? `Thanks for choosing ${name}! Would you leave us a quick Google review? ${link}` : "";
  const reviews = `<section class="rp-sec" id="reviews"><h2>Reviews</h2><p class="lead">More reviews is the fastest way up Google Maps.</p><div class="two">
<div class="panel"><h3 style="margin:0 0 10px;font-size:17px">Latest on Google</h3>${rvList.length ? rvList.map((x) =>
    `<div class="rv"><b>${esc(x.author)}</b> ${x.rating ? starRow(x.rating) : ""} <small>${esc(x.when ?? "")}</small><p>${esc(x.text.slice(0, 280))}${x.text.length > 280 ? "…" : ""}</p></div>`).join("")
    : `<p class="muted">No reviews yet. Your first five make the biggest difference.</p>`}
<p class="gnote">Replying to reviews from here turns on once Google approves our access.</p></div>
<div class="panel ask" id="ask"><h3 style="margin:0 0 6px;font-size:17px">Ask for reviews</h3>${link ? `<p class="muted">Send this link to happy customers. It opens Google's review box for ${esc(name)}.</p>
<div class="link"><input id="rvlink" readonly value="${esc(link)}" onclick="this.select()"><button class="btn ghost" type="button" onclick="navigator.clipboard.writeText(document.getElementById('rvlink').value).then(()=>{this.textContent='Copied'})">Copy</button></div>
<div class="btns"><a class="btn g" href="sms:?&body=${encodeURIComponent(smsBody)}">Text it</a><a class="btn ghost" href="mailto:?subject=${encodeURIComponent(`A quick favor from ${name}`)}&body=${encodeURIComponent(smsBody)}">Email it</a></div>
<p class="gnote">Tip: ask right after a job goes well, while it's fresh.</p>` : `<p class="muted">Your review link appears here as soon as your business is on Google Maps.</p>`}</div></div></section>`;

  // ---- rank grid ----
  const cls = (p: number | null) => p === null || p > 20 ? "out" : p <= 3 ? "top3" : p <= 10 ? "top10" : "top20";
  const rank = `<section class="rp-sec" id="rank"><h2>Map rank around town</h2><p class="lead">Where you show up when people nearby search${r?.grid ? ` "${esc(r.grid.query)}"` : ""}.</p><div class="panel">${pts.length === 9
    ? `<div class="rk"><div class="grid3">${pts.map((p, i) => `<div class="${cls(p.position)}${i === 4 ? " you" : ""}" title="${p.position ? `#${p.position}` : "Not in the top 20"}">${p.position ?? "20+"}</div>`).join("")}</div>
<div class="sum"><b>${inTop.length} of 9</b><span class="muted">spots around you show ${esc(name)} in Google's top 20${avg ? `, at #${avg} on average` : ""}. Your location is the outlined square in the middle. More reviews and a complete profile push these numbers up.</span></div></div>
<div class="legend"><span><i style="background:#1e8e3e"></i>Top 3</span><span><i style="background:#7cb342"></i>4–10</span><span><i style="background:#f9ab00"></i>11–20</span><span><i style="background:#d93025"></i>Not in top 20</span><span><i style="background:#fff;outline:2px solid #1d1d1f"></i>Your location</span></div>
<p class="gnote">Spots are about ${r!.grid!.spacingMiles} mile${r!.grid!.spacingMiles === 1 ? "" : "s"} apart. Checked ${esc(ago(new Date(r!.at)))}.</p>`
    : `<p class="muted">We'll measure your rank once you're on Google Maps.</p>`}</div></section>`;

  // ---- website ----
  const site = `<section class="rp-sec" id="site"><h2>Request a change</h2><p class="lead">Your website and your Google profile, updated for you.</p><div class="panel"><div><div id="change"><p class="muted">Website or Google profile: new hours, a service, a phone number, a photo you want added. Tell us like you'd tell an assistant. Small changes are included.</p>
<form method="post" action="/dashboard/rp/request"><textarea name="text" maxlength="2000" required placeholder="e.g. We're closed Dec 24–26. Add mobile grooming to our services."></textarea>
<div class="btns"><button class="btn" type="submit">Send request</button>${siteUrl ? `<a class="btn ghost" href="${esc(siteUrl)}" target="_blank" rel="noopener">Open site ↗</a>` : ""}</div></form>
${reqs.length ? `<ul class="reqs">${reqs.map((x: any) => `<li>${esc(x.text)}<small>Sent ${esc(ago(new Date(x.created_at)))}</small></li>`).join("")}</ul>` : ""}</div></div></div></section>`;

  // ---- plan ----
  const live = f?.step === "live";
  const plan = `<section class="rp-sec" id="plan"><h2>Your plan</h2><p class="lead">Google profile management and your website.</p><div class="panel"><div class="plan">
<div><div class="price">$99<small> /month</small></div><div class="kv">
<span>Status</span><b>${sub ? (sub.cancelAtEnd ? `Ends ${esc(sub.periodEnd ? ago(sub.periodEnd) : "at period end")}` : sub.status === "active" ? "Active" : esc(sub.status)) : live ? (subErr ? "Active (billing details unavailable right now)" : "Active") : "Starts when Google verifies you · $0 until then"}</b>
${sub?.periodEnd && !sub.cancelAtEnd ? `<span>Next charge</span><b>${esc(sub.periodEnd.toLocaleDateString("en-US", { month: "long", day: "numeric" }))}</b>` : ""}
<span>Email</span><b>${esc(c?.email ?? "")}</b></div></div>
<div class="btns">${sub && !sub.cancelAtEnd ? `<form method="post" action="/dashboard/rp/cancel" onsubmit="return confirm('Cancel your plan? Everything keeps working until the end of the month you paid for.')"><button class="btn ghost" type="submit">Cancel plan</button></form>`
    : sub?.cancelAtEnd ? `<form method="post" action="/dashboard/rp/resume"><button class="btn g" type="submit">Keep my plan</button></form>` : ""}</div></div>
<p class="gnote">Cancel anytime. No charge until Google verifies your profile. Questions? Email <a href="mailto:hello@mail.readypin.co">hello@mail.readypin.co</a>.</p></div></section>`;


  // ---- what customers see: Google listing preview + website preview ----
  const d = r?.detail;
  const today = now.toLocaleDateString("en-US", { weekday: "long", timeZone: "America/Los_Angeles" });
  const todayHours = (d?.hoursText ?? []).find((h) => h.startsWith(today))?.replace(/^\w+:\s*/, "") ?? null;
  const photoN = Math.min(d?.photos?.length ?? 0, 4);
  const photos = g && photoN ? Array.from({ length: photoN }, (_, i) => `<img src="/score/${esc(g.token)}/photo/${i}" alt="" loading="lazy">`).join("") : "";
  const phone = d?.phone ?? (val("phone") || null);
  const gp = `<div class="gp">${photos ? `<div class="gp-ph n${photoN}">${photos}</div>` : `<div class="gp-ph none"><span>No photos on Google yet. We're adding them.</span></div>`}
<div class="gp-b"><h3>${esc(name)}</h3>
${d?.rating ? `<div class="gp-r"><b>${d.rating.toFixed(1)}</b> ${starRow(d.rating)} <span>(${d.reviews})</span></div>` : `<div class="gp-r"><span>No reviews yet</span></div>`}
<div class="gp-c">${esc([d?.primaryTypeLabel ?? val("category"), (r?.city ?? "").split(",")[0]].filter(Boolean).join(" · "))}</div>
<div class="gp-a"><span><i>${svg("map")}</i>Directions</span><span><i>${svg("globe")}</i>Website</span><span><i>${svg("ask")}</i>Reviews</span><span><i>${svg("clock")}</i>Hours</span></div>
<ul class="gp-l">${d?.address ? `<li>${svg("map")}<span>${esc(d.address)}</span></li>` : ""}${todayHours ? `<li>${svg("clock")}<span><b>${esc(today)}</b> · ${esc(todayHours)}</span></li>` : ""}${phone ? `<li>${svg("ask")}<span>${esc(phone)}</span></li>` : ""}${d?.website || siteUrl ? `<li>${svg("globe")}<span>${esc((d?.website ?? siteUrl ?? "").replace(/^https?:\/\//, "").replace(/\/$/, "").slice(0, 40))}</span></li>` : ""}</ul></div></div>`;
  const previews = `<section class="rp-sec" id="online"><div class="pv2">
<div class="pvc"><div class="pvh"><div><small>WHAT CUSTOMERS SEE ON GOOGLE</small><h2>Your Google profile</h2></div>${f?.step === "live" ? `<span class="pill good">Verified</span>` : `<span class="pill unknown">${d ? "Not verified yet" : "Being created"}</span>`}</div>
${d ? gp : `<div class="gp-empty">${svg("map")}<b>Your profile is being set up</b><span>It appears here as soon as Google shows it.</span></div>`}
<div class="btns">${mapsUrl ? `<a class="btn" href="${esc(mapsUrl)}" target="_blank" rel="noopener">Open on Google ↗</a>` : ""}<a class="btn ghost" href="https://business.google.com/locations" target="_blank" rel="noopener">Manage on Google ↗</a></div>
<p class="gnote">"Manage on Google" opens Google's owner page. Sign in with the Google account you used to verify.</p></div>
<div class="pvc"><div class="pvh"><div><small>WHAT CUSTOMERS SEE ON YOUR SITE</small><h2>Your website</h2></div>${siteUrl ? `<span class="pill good">Live</span>` : `<span class="pill unknown">Not picked yet</span>`}</div>
${siteUrl ? `<div class="br"><div class="br-bar"><i></i><i></i><i></i><span>${esc(siteUrl.replace(/^https?:\/\//, ""))}</span></div><div class="br-v"><iframe src="${esc(siteUrl)}" title="Your website" loading="lazy" tabindex="-1"></iframe></div></div>`
    : `<div class="gp-empty">${svg("globe")}<b>Pick your website design</b><span>Three designs are waiting for you.</span>${f ? `<a class="btn" href="/start/${esc(f.token)}">Pick a design</a>` : ""}</div>`}
<div class="btns">${siteUrl ? `<a class="btn" href="${esc(siteUrl)}" target="_blank" rel="noopener">Open website ↗</a>` : ""}<a class="btn ghost" href="#change">Request a change</a></div></div>
</div></section>`;

  // ---- results: first check vs latest check ----
  const hist: { report: ScoreReport }[] = placeId ? (await pool.query(`SELECT report FROM gscores WHERE place_id = $1 ORDER BY created_at`, [placeId])).rows : [];
  const first = hist[0]?.report ?? r, last = hist[hist.length - 1]?.report ?? r;
  const spots = (x: ScoreReport | null | undefined) => x?.grid?.points?.length ? x.grid.points.filter((p) => p.position !== null && p.position <= 20).length : null;
  const delta = (a: number | null | undefined, b: number | null | undefined, unit = "") => a == null || b == null || hist.length < 2 ? "" : b > a ? `<span class="up">▲ ${+(b - a).toFixed(1)}${unit} since you joined</span>` : b < a ? `<span class="dn">▼ ${+(a - b).toFixed(1)}${unit} since you joined</span>` : `<span class="fl">No change yet</span>`;
  const nextCheck = last ? new Date(new Date(last.at).getTime() + 7 * 86_400_000) : null;
  const kpi = (label: string, big: string, sub: string, dl: string) => `<div class="kpi"><small>${label}</small><b>${big}</b><span class="ks">${sub}</span>${dl}</div>`;
  const results = `<section class="rp-sec" id="results"><h2>Your results</h2><p class="lead">${hist.length >= 2 ? `Your first Google check vs your latest one.` : last ? `This is your starting point. We re-check your Google listing every week${nextCheck ? `, next on ${esc(ago(nextCheck))}` : ""}, and show what changed here.` : "Your first check runs once your profile is on Google."}</p>
<div class="kpis">
${kpi("Profile score", last?.score.score != null ? `${last.score.score}<em>/100</em>` : "–", first && hist.length >= 2 ? `Started at ${first.score.score ?? "–"}` : "Out of 100", delta(first?.score.score, last?.score.score))}
${kpi("Google reviews", last ? String(last.detail.reviews) : "–", last?.detail.rating ? `${last.detail.rating.toFixed(1)} ★ average` : "No rating yet", delta(first?.detail.reviews, last?.detail.reviews))}
${kpi("Spots in the top 20", spots(last) != null ? `${spots(last)}<em>/9</em>` : "–", last?.grid ? `Searching "${esc(last.grid.query)}"` : "Measured once you're on Maps", delta(spots(first), spots(last)))}
${kpi("Things fixed", `${last?.score.checks.filter((x) => x.status === "good").length ?? 0}<em>/${last?.score.checks.length ?? 0}</em>`, fixes.length ? `${fixes.length} still in progress` : "All done", "")}
</div></section>`;

  // ---- what we did: real events only ----
  const evs = c?.pid ? (await pool.query(`SELECT track, detail, created_at FROM events WHERE subject_type = 'prospect' AND subject_id = $1 AND track = ANY($2) ORDER BY id DESC LIMIT 12`,
    [String(c.pid), ["start_flow_created", "start_site_approved", "start_details_confirmed", "start_card_saved", "start_profile", "start_verified", "start_charged", "rp_change_request", "rp_change_done", "rp_cancel", "rp_resume"]])).rows : [];
  const evText = (e: any): string | null => ({
    start_flow_created: "You signed up", start_site_approved: "You picked your website design", start_details_confirmed: "You confirmed your business details",
    start_card_saved: "Card saved, $0 charged", start_profile: e.detail?.status === "verification_pending" ? "We created your Google profile and asked Google to verify it" : "We started your Google profile",
    start_verified: "Google verified your profile", start_charged: "Your plan started", rp_change_request: `You asked: "${String(e.detail?.text ?? "").slice(0, 80)}"`,
    rp_change_done: `Done: ${String(e.detail?.text ?? "").slice(0, 80)}`, rp_cancel: "You canceled your plan", rp_resume: "You kept your plan",
  } as Record<string, string>)[e.track] ?? null;
  const done = (last?.score.checks ?? []).filter((x) => x.status === "good");
  const activity = `<section class="rp-sec" id="activity"><h2>What we're doing for you</h2><p class="lead">Fixes on your Google profile and everything that's happened so far.</p><div class="two">
<div class="panel"><h3 class="ph">In progress</h3>${fixes.length ? `<ul class="fx">${fixes.map((x) => `<li><i class="fix">!</i><div><b>${esc(x.label)}</b><small>${esc(x.fix)}</small></div><span class="pill fix">We're on it</span></li>`).join("")}</ul>` : `<p class="muted">Nothing in progress. Your profile checks out.</p>`}
${done.length ? `<details class="more"><summary>${done.length} already done</summary><ul class="fx">${done.map((x) => `<li><i class="good">✓</i><div><b>${esc(x.label)}</b><small>${esc(x.detail)}</small></div><span class="pill good">Done</span></li>`).join("")}</ul></details>` : ""}</div>
<div class="panel"><h3 class="ph">Timeline</h3>${evs.length ? `<ol class="tl">${evs.map((e: any) => { const t = evText(e); return t ? `<li><b>${esc(t)}</b><small>${esc(ago(new Date(e.created_at)))}</small></li>` : ""; }).join("")}</ol>` : `<p class="muted">Your timeline starts when you sign up.</p>`}</div></div></section>`;

  // ---- page ----
  const steps = ["Website", "Details", "Card", "Google", "Live"];
  const stepper = `<ol class="steps">${steps.map((s, i) => `<li class="${i < st.idx ? "done" : i === st.idx ? "now" : ""}">${s}</li>`).join("")}</ol>`;
  const statusBar = `<div class="status"><div class="dot">${svg(st.idx >= 5 ? "check" : "map")}</div><div class="gx"><b>${esc(st.title)}</b><span>${esc(st.text)}</span></div>${f && st.idx < 4 && f.step !== "live" ? `<a class="btn" href="/start/${esc(f.token)}">Continue setup</a>` : ""}</div>`;
  const nav = sidebar({ brand: "Readypin", home: "/dashboard", who: name, signOut: `<form method="post" action="/logout"><button type="submit">Sign out</button></form>`,
    groups: [{ items: [{ id: "home", label: "Overview", icon: "home" }, { id: "results", label: "Results", icon: "chart" }, { id: "activity", label: "What we're doing", icon: "check", badge: fixes.length || null }, { id: "reviews", label: "Reviews", icon: "star" }, { id: "rank", label: "Map rank", icon: "pin" }] },
      { title: "Account", items: [{ id: "site", label: "Changes", icon: "edit" }, { id: "plan", label: "Plan", icon: "dollar" }] }] })
    .replace('class="sh-logo" href="/dashboard">Readypin', `class="sh-logo" href="/dashboard"><svg width="20" height="26" viewBox="0 0 28 36" aria-hidden="true"><path d="M14 35C14 35 27 21 27 13A13 13 0 0 0 1 13C1 21 14 35 14 35Z" fill="#1d1d1f"/><path d="M8 13l4 4 8-8" stroke="#34a853" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>Readypin`);
  const headHtml = `<div class="sh-head" id="home"><div><h1>${esc(greeting(firstName, now))}</h1><p class="hsub">${f?.step === "live" ? `<span class="live"></span>${esc(name)} is live on Google and we're managing it.` : esc(name)}</p></div><div class="dt">${esc(now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "America/Los_Angeles" }))}</div></div>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(name)} · Readypin</title><meta name="theme-color" content="#f5f5f7"><style>${SHELL_CSS}${RP_CSS}</style></head>
<body class="sh">${nav}<main class="sh-main">${headHtml}${flash ? `<div class="flash">${esc(flash)}</div>` : ""}${f?.step === "live" ? "" : statusBar + stepper}${previews}${results}${activity}${reviews}${rank}${site}${plan}
<p class="foot">${RP_LEGAL_LINKS} · Readypin is not affiliated with Google.</p></main></body></html>`;
}

/** Readypin login page (passwordless, same flow as the shared login). */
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
