import { createHash } from "node:crypto";
import type { OptinData } from "./optin.js";

/**
 * "Guided" audit variant (owner request 2026-12-08): the same real audit, told as a short story that teaches the
 * owner why it matters: (1) the truth about how homeowners find them, (2) how Google decides who to show,
 * (3) reviews, (4) missed calls. Every number is a published figure with its source linked on the page.
 * The add-on is labelled as a pre-order (not live until January 2027). Nothing here is invented or simulated.
 */
export type AuditVariant = "classic" | "guided";

/** Deterministic 50/50 split, independent of the price test (which uses id parity). AUDIT_TEST=classic|guided forces one. */
export function auditVariantFor(prospectId: number): AuditVariant {
  if (process.env.AUDIT_TEST === "classic" || process.env.AUDIT_TEST === "guided") return process.env.AUDIT_TEST;
  return parseInt(createHash("sha1").update(`audit:${prospectId}`).digest("hex").slice(0, 8), 16) % 2 ? "guided" : "classic";
}

export const SOURCES = {
  phone: { n: 1, label: "Google / Think with Google, local search study (2016)", url: "https://www.thinkwithgoogle.com/data/local-search-conversion-statistics/" },
  ranking: { n: 2, label: "Google Business Profile Help: How Google determines local ranking", url: "https://support.google.com/business/answer/7091" },
  reviews: { n: 3, label: "BrightLocal, Local Consumer Review Survey (2026)", url: "https://www.brightlocal.com/research/local-consumer-review-survey/" },
  reviewsGoogle: { n: 5, label: "BrightLocal, Local Consumer Review Survey (2025)", url: "https://www.brightlocal.com/research/local-consumer-review-survey-2025/" },
  speed: { n: 4, label: "Harvard Business Review, \"The Short Life of Online Sales Leads\" (2011)", url: "https://hbr.org/2011/03/the-short-life-of-online-sales-leads" },
} as const;

const sup = (k: keyof typeof SOURCES) => `<sup><a href="#src-${SOURCES[k].n}">${SOURCES[k].n}</a></sup>`;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Short, plain names for what's missing (used in "you're missing x, y and z"). */
const MISSING: Record<string, string> = {
  listing_link_broken: "a working website link on Google", no_tap_to_call: "a tap-to-call button", no_estimate_cta: "an easy way to request an estimate",
  mobile_overflow: "a site that fits a phone screen", broken_form: "a contact form that works", unclear_services: "a clear list of your services",
  phone_mismatch: "the same phone number on Google and your site", unclear_service_area: "the towns you serve", no_https: "a secure (HTTPS) site",
  broken_links: "links that work", small_text: "text people can read on a phone", no_reviews_shown: "your reviews on your site",
  stale_copyright: "a site that looks up to date", heavy_page: "a page that loads fast on phones", no_license_shown: "your license number",
  no_work_photos: "photos of your work",
};

export function missingList(d: OptinData): string[] {
  const out: string[] = [];
  const t = d.speed?.theirs;
  if (t && t.score < 50) out.push("a site that loads fast on phones");
  for (const f of d.findings) { const m = MISSING[f.code]; if (m && !out.includes(m)) out.push(m); }
  return out.slice(0, 3);
}

const joinAnd = (xs: string[]) => xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;

export function guidedSections(d: OptinData, c: string, compare: string): string {
  const miss = missingList(d);
  const noSite = d.template === "no_website";
  const steps = ["The truth", "Google", "Reviews", "Missed calls"];
  const nav = `<nav class="gsteps" aria-label="Sections">${steps.map((s, i) => `<a href="#g${i + 1}"><b>${i + 1}</b>${s}</a>`).join("")}</nav>`;

  const truth = `<section class="g" id="g1"><div class="wrap"><span class="kicker">1 · Here's the truth</span>
<h2>Homeowners find you on their phone. Then they decide in seconds.</h2>
<div class="bigstat"><b>76%</b><p>of people who search on their phone for something nearby visit a business within a day.${sup("phone")}</p></div>
<p class="lead">That's how people find a roofer now: a quick search, a look at the top few results, and a call to whoever looks most trustworthy. ${noSite
    ? `${c} has no website linked to your Google listing, so when they tap to learn more, there's nothing there.`
    : miss.length ? `When they land on ${c}'s site today, they don't find ${esc(joinAnd(miss))}.` : `Your current site isn't built for that moment.`}</p>
${miss.length && !noSite ? `<ul class="miss">${miss.map((m) => `<li><span>✕</span>Missing ${esc(m)}</li>`).join("")}</ul>` : ""}
<p class="answer"><b>So we built you a new site that fixes ${noSite ? "this" : miss.length > 1 ? "all of it" : "it"}.</b> It's already done. See for yourself.</p>
</div></section>${compare}`;

  const google = `<section class="g alt" id="g2"><div class="wrap"><span class="kicker">2 · How Google decides who to show</span>
<h2>Google shows the businesses it trusts most. Trust means calls.</h2>
<p class="lead">Google says it ranks local businesses on three things: how well they match the search, how close they are, and how well known and trusted they are across the web.${sup("ranking")} You can't change where you are. You can build trust.</p>
<div class="flow">
<div class="fin"><div><b>Your Google profile</b><span>Complete and accurate</span></div><div><b>A real website</b><span>That matches your profile</span></div><div><b>Reviews</b><span>Lots of them, recent</span></div></div>
<div class="farrow" aria-hidden="true">→</div><div class="fmid"><b>Google trusts you</b><span>more</span></div>
<div class="farrow" aria-hidden="true">→</div><div class="fmid"><b>You show up higher</b><span>in Maps and search</span></div>
<div class="farrow" aria-hidden="true">→</div><div class="fout"><b>More calls</b><span>from people ready to hire</span></div></div>
<p class="lead">${noSite
    ? `A Google profile with no website gives Google, and homeowners, less to go on. Your new site gives them both a real place to land.`
    : `A site that's slow, broken or missing the basics is a weak link in that chain. Your new site is fast, secure, matches your Google details, and tells Google exactly what you do and where.`}</p>
</div></section>`;

  const rv = d.reviews ?? 0;
  const top = (d.competitors ?? []).filter((x) => x.reviews > rv);
  const compareBar = top.length >= 1 && d.city ? (() => {
    const rows = [...top, { name: c, reviews: rv, you: true } as any];
    const max = Math.max(...rows.map((r) => r.reviews), 1);
    return `<div class="revs">${rows.map((r: any) => `<div class="rv${r.you ? " you" : ""}"><span>${r.you ? `${r.name} (you)` : esc(r.name)}</span><span class="bar" style="width:${Math.max(4, Math.round(r.reviews / max * 100))}%"></span><span class="n">${r.reviews.toLocaleString("en-US")}</span></div>`).join("")}</div>
<p class="src">Google review counts in ${esc(d.city)} when we checked.</p>`;
  })() : "";
  const reviews = `<section class="g" id="g3"><div class="wrap"><span class="kicker">3 · Reviews</span>
<h2>Reviews are the single biggest trust builder you have.</h2>
<div class="two"><div class="bigstat"><b>97%</b><p>of people read reviews when choosing a local business.${sup("reviews")}</p></div>
<div class="bigstat"><b>83%</b><p>use Google to read them, right where they find you.${sup("reviewsGoogle")}</p></div></div>
<p class="lead"><b>Reviews pay off twice.</b> They win over the homeowner, and Google says review count and rating factor into local ranking, so you're shown to more people.${sup("ranking")}</p>
<p class="lead">${rv ? `${c} has <b>${rv.toLocaleString("en-US")} Google review${rv === 1 ? "" : "s"}${d.rating ? ` averaging ${d.rating.toFixed(1)} stars` : ""}</b>.` : `${c} doesn't have Google reviews yet.`} ${top.length ? "The busiest roofers near you have more, so they get seen first and called first." : "More recent reviews keep you in front of more people."}</p>
${compareBar}
<div class="gap"><div><span class="tag inc">Included</span><b>Your reviews, front and center</b><p>Your new site shows your star rating and best Google reviews, so visitors trust you before they call.</p></div>
<div><span class="tag soon">Add-on · starts January 2027</span><b>Automatic review requests</b><p>Your past customers get a friendly request with a direct link to your Google review page. After each new job, one tap asks again. Pre-order now; nothing is charged until it starts.</p></div></div>
</div></section>`;

  const calls = `<section class="g alt" id="g4"><div class="wrap"><span class="kicker">4 · When you miss a call</span>
<h2>The first roofer to answer usually gets the job.</h2>
<div class="two"><div class="bigstat"><b>7×</b><p>more likely to reach the decision maker when you respond within an hour instead of later.${sup("speed")}</p></div>
<div class="bigstat"><b>60×</b><p>more likely than waiting a day or longer.${sup("speed")}</p></div></div>
<p class="lead">You're on a roof, driving, or with a customer. The phone rings, you can't answer, and that homeowner calls the next roofer on the list.</p>
<div class="sms"><div class="phonebox"><p class="ex">Example of how it works</p>
<div class="b them">Missed call · (425) 555-0142</div>
<div class="b us">Hi, it's ${c}. Sorry we missed your call! Is this about a repair, a new roof, or an inspection?</div>
<div class="b them">Leak over the garage after the storm</div>
<div class="b us">Got it. What's the address, and is water coming in right now? We'll call you back shortly.</div>
<div class="b them">412 Pine St. Yes, a little</div></div>
<div class="lead2"><div class="card"><span class="vlabel">You get this right away</span><b>New lead: active leak over garage</b><p>412 Pine St · (425) 555-0142 · wants a call back today</p></div>
<p>Our AI texts every missed caller within seconds, answers their questions, collects the job details, and sends them to you as a warm lead to call back. They stay with you instead of moving down the list.</p>
<span class="tag soon">Add-on · $100/month · starts January 2027 · pre-order now, nothing charged until it starts</span></div></div>
</div></section>`;

  return `${nav}${truth}${google}${reviews}${calls}`;
}

export function sourcesFooter(): string {
  return `<section class="gsrc"><div class="wrap"><h3>Sources</h3><ol>${Object.values(SOURCES).sort((a, b) => a.n - b.n)
    .map((s) => `<li id="src-${s.n}"><a href="${s.url}" target="_blank" rel="noopener">${esc(s.label)}</a></li>`).join("")}</ol></div></section>`;
}

export const GUIDED_CSS = `
.gsteps{position:sticky;top:0;z-index:5;display:flex;gap:6px;justify-content:center;flex-wrap:wrap;padding:10px 12px;background:rgba(255,255,255,.92);backdrop-filter:blur(8px);border-bottom:1px solid var(--line)}
.gsteps a{display:flex;align-items:center;gap:6px;padding:6px 12px;border-radius:999px;color:var(--ink2);text-decoration:none;font-size:14px;font-weight:600;background:var(--soft)}
.gsteps b{display:inline-grid;place-items:center;width:20px;height:20px;border-radius:50%;background:var(--accent);color:#fff;font-size:12px}
.g{padding:72px 0;text-align:left}.g p,.g .lead{text-align:left}.lead2 .tag{display:inline-block;margin-top:10px}.g.alt{background:var(--soft)}.g h2{font-size:clamp(28px,4.6vw,44px);max-width:20ch;margin:10px 0 22px}
.g .lead{font-size:18px;color:var(--ink2);max-width:62ch}
.bigstat{display:flex;gap:18px;align-items:center;margin:22px 0;padding:20px 22px;border-radius:18px;background:#fff;border:1px solid var(--line);box-shadow:0 10px 30px rgba(15,22,33,.06)}
.g.alt .bigstat{background:#fff}.bigstat b{font:800 clamp(44px,8vw,64px)/1 "Inter Tight",sans-serif;color:var(--accent);letter-spacing:-.03em;flex:none}.bigstat p{margin:0;font-size:17px}
.bigstat sup a,.lead sup a{color:var(--muted);text-decoration:none;font-size:11px;margin-left:2px}
.two{display:grid;grid-template-columns:1fr 1fr;gap:14px}.two .bigstat{margin:8px 0}
.miss{list-style:none;padding:0;margin:18px 0;display:grid;gap:8px;max-width:520px}.miss li{display:flex;gap:10px;align-items:center;padding:12px 14px;border-radius:12px;background:#fef2f2;color:#7f1d1d;font-weight:600}
.miss span{display:inline-grid;place-items:center;width:22px;height:22px;border-radius:50%;background:var(--bad);color:#fff;font-size:12px;flex:none}
.answer{font-size:19px;margin-top:22px}
.flow{display:flex;align-items:center;gap:10px;margin:26px 0;flex-wrap:wrap}
.flow .fin{display:grid;gap:8px}.flow .fin div,.flow .fmid,.flow .fout{padding:12px 14px;border-radius:14px;background:#fff;border:1px solid var(--line)}
.flow b{display:block;font-size:15px}.flow span{font-size:13px;color:var(--muted)}
.flow .fout{background:var(--accent);border-color:var(--accent)}.flow .fout b,.flow .fout span{color:#fff}
.farrow{font-size:24px;color:var(--accent);font-weight:700}
.sms{display:grid;grid-template-columns:minmax(0,340px) 1fr;gap:28px;align-items:start;margin-top:26px}
.phonebox{padding:16px;border-radius:28px;background:#0b0f17;display:grid;gap:8px}.phonebox .ex{margin:0 0 4px;text-align:center;color:#94a3b8;font-size:12px;text-transform:uppercase;letter-spacing:.08em}
.b{max-width:85%;padding:9px 13px;border-radius:18px;font-size:14.5px;line-height:1.4}.b.them{background:#2a3240;color:#e5e7eb;justify-self:start}.b.us{background:#0a84ff;color:#fff;justify-self:end}
.lead2 .card{padding:16px 18px;border-radius:16px;background:#fff;border:1px solid var(--line);border-left:4px solid #16a34a;margin-bottom:14px}.lead2 .card p{margin:4px 0 0;color:var(--muted)}
.lead2 .vlabel{display:block;font-size:12px;text-transform:uppercase;letter-spacing:.08em;color:#16a34a;font-weight:700}
.gsrc{padding:28px 0;font-size:13px;color:var(--muted)}.gsrc h3{font-size:14px;margin-bottom:6px}.gsrc a{color:var(--muted)}
details.full{margin:0 auto;max-width:1040px;padding:0 22px}details.full>summary{cursor:pointer;font:700 18px "Inter Tight",sans-serif;padding:20px 0}
@media (max-width:700px){.two,.sms{grid-template-columns:1fr}.flow{flex-direction:column;align-items:stretch}.farrow{transform:rotate(90deg);text-align:center}.g{padding:52px 0}}
`;
