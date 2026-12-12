/** Shared dashboard shell (owner HQ + customer dashboard): left sidebar, big greeting, summary cards. Roofline navy + orange. */
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

export const SHELL_CSS = `
:root{color-scheme:light;--bg:#f3f1ec;--tile:#faf8f4;--accent:#e4572e;--accent-ink:#c2410c;--ok:#1d7a3a;--warn:#c2410c;--shadow:0 1px 2px rgba(31,42,55,.04);--muted:#5b6370;--paper:#f3f1ec;--card:#fff;--navy:#1f2a37;--orange:#e4572e;--orange-soft:#fdebe5;--ink:#161b22;--ink2:#5b6370;--ink3:#8a909a;--line:#e7e3dc;--green:#1d7a3a;--green-soft:#e6f4ea}
body.sh{margin:0;background:var(--paper);color:var(--ink)}
.sh-side{position:fixed;inset:0 auto 0 0;width:248px;background:#fff;border-right:1px solid var(--line);display:flex;flex-direction:column;padding:22px 14px;z-index:20;overflow-y:auto}
.sh-logo{display:flex;align-items:center;gap:10px;padding:0 10px 22px;font:800 21px/1 "Inter Tight",Inter,system-ui,sans-serif;letter-spacing:-.02em;color:var(--navy);text-decoration:none;text-transform:uppercase}
.sh-logo i{font-style:normal;font:700 11px/1 Inter,system-ui,sans-serif;background:var(--navy);color:#fff;border-radius:6px;padding:4px 6px;letter-spacing:.04em}
.sh-switch{display:flex;background:var(--paper);border-radius:12px;padding:4px;margin:0 4px 8px}
.sh-switch a{flex:1;text-align:center;padding:8px 6px;border-radius:9px;font-weight:600;font-size:14px;color:var(--ink2);text-decoration:none}
.sh-switch a.on{background:#fff;color:var(--ink);box-shadow:0 1px 3px rgba(0,0,0,.08)}
.sh-group{font-size:12.5px;color:var(--ink3);padding:18px 12px 6px;font-weight:500}
.sh-side a.it{display:flex;align-items:center;gap:12px;padding:10px 12px;border-radius:12px;color:var(--ink);text-decoration:none;font-weight:600;font-size:15px}
.sh-side a.it:hover{background:var(--paper);text-decoration:none}
.sh-side a.it.on{background:var(--orange);color:#fff}
.sh-side a.it svg{width:19px;height:19px;flex:none;stroke:currentColor;fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.sh-side a.it .bd{margin-left:auto;font-size:12px;font-weight:700;min-width:24px;height:22px;border-radius:999px;display:grid;place-items:center;border:1px solid var(--line);color:var(--ink2);padding:0 7px}
.sh-side a.it.on .bd{background:#fff;color:var(--orange);border-color:#fff}
.sh-foot{margin-top:auto;padding:16px 8px 0;border-top:1px solid var(--line)}
.sh-foot .who{border:1px solid var(--line);border-radius:12px;padding:10px 12px;font-weight:600;font-size:14px;margin-bottom:10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sh-foot button,.sh-foot a{background:none;border:0;padding:4px;font:600 13px Inter,system-ui,sans-serif;letter-spacing:.04em;text-transform:uppercase;color:var(--ink);text-decoration:underline;cursor:pointer}
.sh-main{margin-left:248px;padding:44px 48px 90px;max-width:1340px}
.sh-head{display:flex;justify-content:space-between;align-items:flex-end;gap:20px;margin-bottom:28px}
.sh-head h1{font:800 clamp(30px,4.2vw,52px)/1 "Inter Tight",Inter,system-ui,sans-serif;letter-spacing:-.025em;text-transform:uppercase;margin:0;color:var(--ink)}
.sh-head .dt{font-size:13px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--ink2);white-space:nowrap;padding-bottom:6px}
.sh-cards{display:grid;grid-template-columns:1.25fr 1fr 1fr;gap:20px;margin-bottom:28px}
.sh-card{background:var(--card);border-radius:22px;padding:24px 26px;box-shadow:0 1px 2px rgba(31,42,55,.04)}
.sh-card h3{margin:0 0 8px;font:500 16px Inter,system-ui,sans-serif;color:var(--ink2);letter-spacing:0;text-transform:none}
.sh-big{font:800 54px/1.05 "Inter Tight",Inter,system-ui,sans-serif;letter-spacing:-.03em;color:var(--ink);font-variant-numeric:tabular-nums}
.sh-big.o{color:var(--orange)}.sh-big small{font:600 20px Inter,system-ui,sans-serif;color:var(--ink2);letter-spacing:0;margin-left:4px}
.sh-tag{display:inline-block;background:var(--green-soft);color:var(--green);font-weight:600;font-size:13px;border-radius:8px;padding:3px 9px;margin-right:8px}
.sh-tag.flat{background:var(--paper);color:var(--ink2)}
.sh-meta{color:var(--ink);font-size:14.5px;margin-top:10px}
.sh-chart{display:flex;align-items:flex-end;gap:10px;height:110px;margin:20px 0 6px;border-bottom:1px solid var(--line)}
.sh-chart div{flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;height:100%}
.sh-chart b{display:block;width:100%;max-width:30px;border-radius:5px 5px 0 0;background:var(--navy);min-height:2px}
.sh-chart div.now b{background:var(--orange)}
.sh-chart span{font-size:11px;color:var(--ink3);font-weight:600;margin-bottom:-22px;padding-top:4px}
.sh-chart div:hover b{filter:brightness(1.15)}
.sh-legend{display:flex;gap:16px;font-size:12.5px;color:var(--ink2);margin-top:28px}.sh-legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;vertical-align:-1px}
.sh-list{list-style:none;margin:14px 0 0;padding:0}
.sh-list li{display:flex;justify-content:space-between;gap:12px;padding:12px 0;border-top:1px solid var(--line)}
.sh-list li b{display:block;font-size:15px}.sh-list li span{font-size:14px;color:var(--ink2)}
.sh-list li em{font-style:normal;font-size:13px;color:var(--ink3);white-space:nowrap}
.sh-list a{color:inherit;text-decoration:none}.sh-list a:hover b{text-decoration:underline}
.sh-note{color:var(--ink2);font-size:14.5px;margin-top:8px}
.sh-guide{background:var(--card);border-radius:22px;padding:24px 26px;margin-bottom:28px}
.sh-guide h3{margin:0;font:500 16px Inter,system-ui,sans-serif;color:var(--ink2)}
.sh-guide .g{border-left:3px solid var(--orange);padding:4px 0 4px 16px;margin-top:16px}
.sh-guide .g small{display:block;font-size:12.5px;color:var(--ink3);font-weight:600}
.sh-guide .g b{display:block;font-size:16px;margin:2px 0}.sh-guide .g span{font-size:14.5px;color:var(--ink2)}
.sh-guide .g.ok{border-color:var(--green)}
.sh-burger{display:none}
@media(max-width:1100px){.sh-cards{grid-template-columns:1fr 1fr}.sh-cards>:first-child{grid-column:1/-1}}
@media(max-width:860px){
.sh-side{transform:translateX(-100%);transition:transform .2s;box-shadow:0 0 40px rgba(0,0,0,.2)}
body.sh.open .sh-side{transform:none}
.sh-burger{display:flex;position:sticky;top:0;z-index:15;align-items:center;justify-content:space-between;background:#fff;border-bottom:1px solid var(--line);padding:12px 16px}
.sh-burger b{font:800 18px "Inter Tight",Inter,sans-serif;text-transform:uppercase;color:var(--navy)}
.sh-burger button{background:none;border:1px solid var(--line);border-radius:10px;padding:8px 12px;font:600 14px Inter,sans-serif;color:var(--ink)}
.sh-main{margin-left:0;padding:24px 16px 80px}.sh-cards{grid-template-columns:1fr}.sh-head{flex-direction:column;align-items:flex-start;gap:6px}.sh-big{font-size:44px}}
`;

const ICON: Record<string, string> = {
  home: `<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>`,
  phone: `<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>`,
  fire: `<path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-4-1-6 1-9z"/>`,
  mail: `<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>`,
  chart: `<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M8 16v-4M12 16V8M16 16v-6"/>`,
  check: `<rect x="3" y="3" width="18" height="18" rx="3"/><path d="m8 12 3 3 5-6"/>`,
  dollar: `<path d="M12 3v18M16 7.5C16 5.6 14.2 5 12 5s-4 1-4 3 2 2.6 4 3 4 1.2 4 3.3S14 18 12 18s-4.2-.8-4.2-2.7"/>`,
  pulse: `<path d="M3 12h4l2-5 4 10 2-5h6"/>`,
  pin: `<path d="M12 21s7-6.3 7-12a7 7 0 0 0-14 0c0 5.7 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/>`,
  users: `<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>`,
  edit: `<path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/>`,
  star: `<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>`,
  plus: `<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M12 8v8M8 12h8"/>`,
  gear: `<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>`,
  globe: `<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>`,
};

export interface NavItem { id: string; label: string; icon: keyof typeof ICON | string; badge?: number | null }
export interface NavGroup { title?: string; items: NavItem[] }

export function sidebar(o: { brand: string; tag?: string; home: string; groups: NavGroup[]; who: string; signOut: string; switcher?: { label: string; href: string; on: boolean }[] }) {
  const items = o.groups.map((g) => `${g.title ? `<div class="sh-group">${esc(g.title)}</div>` : ""}${g.items.map((it, i) =>
    `<a class="it${g === o.groups[0] && i === 0 ? " on" : ""}" href="#${esc(it.id)}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[it.icon] ?? ICON.home}</svg>${esc(it.label)}${it.badge ? `<span class="bd">${it.badge > 99 ? "99+" : it.badge}</span>` : ""}</a>`).join("")}`).join("");
  return `<div class="sh-burger"><b>${esc(o.brand)}</b><button type="button" onclick="document.body.classList.toggle('open')" aria-label="Menu">Menu</button></div>
<aside class="sh-side"><a class="sh-logo" href="${esc(o.home)}">${esc(o.brand)}${o.tag ? `<i>${esc(o.tag)}</i>` : ""}</a>${o.switcher ? `<div class="sh-switch" role="tablist">${o.switcher.map((x) => `<a role="tab" aria-selected="${x.on}" class="${x.on ? "on" : ""}" href="${esc(x.href)}">${esc(x.label)}</a>`).join("")}</div>` : ""}<nav>${items}</nav>
<div class="sh-foot"><div class="who">${esc(o.who)}</div>${o.signOut}</div></aside>
<script>(function(){var l=document.querySelectorAll(".sh-side a.it");l.forEach(function(a){a.addEventListener("click",function(){l.forEach(function(x){x.classList.remove("on")});a.classList.add("on");document.body.classList.remove("open")})});
if("IntersectionObserver" in window){var m={};l.forEach(function(a){var s=document.getElementById(a.getAttribute("href").slice(1));if(s)m[s.id]=a});
var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting&&m[e.target.id]){l.forEach(function(x){x.classList.remove("on")});m[e.target.id].classList.add("on")}})},{rootMargin:"-30% 0px -60% 0px"});Object.keys(m).forEach(function(k){io.observe(document.getElementById(k))})}})();</script>`;
}

/** "GOOD AFTERNOON, MICAH" in Pacific time. Pure given `now`. */
export function greeting(name: string | null, now = new Date()) {
  const h = Number(now.toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone: "America/Los_Angeles" })) % 24;
  const part = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  return name ? `${part}, ${name}` : part;
}

export function head(name: string | null, now = new Date()) {
  return `<div class="sh-head" id="home"><h1>${esc(greeting(name, now))}</h1><div class="dt">${esc(now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "America/Los_Angeles" }))}</div></div>`;
}

/** Bar chart from real counts; the last bar is "this month/week". */
export function bars(points: { label: string; value: number }[], fmt: (n: number) => string = String) {
  const max = Math.max(1, ...points.map((p) => p.value));
  return `<div class="sh-chart" role="img" aria-label="${esc(points.map((p) => `${p.label}: ${fmt(p.value)}`).join(", "))}">${points.map((p, i) =>
    `<div class="${i === points.length - 1 ? "now" : ""}" title="${esc(`${p.label}: ${fmt(p.value)}`)}"><b style="height:${Math.round((p.value / max) * 100)}%"></b><span>${esc(p.label)}</span></div>`).join("")}</div>`;
}

export function listCard(title: string, count: number, items: { title: string; sub: string; when?: string; href?: string }[], empty: string, more?: string) {
  return `<div class="sh-card"><h3>${esc(title)}</h3><div class="sh-big">${count}</div>${items.length
    ? `<ul class="sh-list">${items.map((x) => `<li>${x.href ? `<a href="${esc(x.href)}">` : "<div>"}<b>${esc(x.title)}</b><span>${esc(x.sub)}</span>${x.href ? "</a>" : "</div>"}${x.when ? `<em>${esc(x.when)}</em>` : ""}</li>`).join("")}</ul>${more ? `<p class="sh-note">${esc(more)}</p>` : ""}`
    : `<p class="sh-note">${esc(empty)}</p>`}</div>`;
}

export function guidance(items: { tag: string; title: string; text: string; ok?: boolean }[]) {
  if (!items.length) return "";
  return `<div class="sh-guide" id="guide"><h3>What to do next</h3>${items.map((g) => `<div class="g${g.ok ? " ok" : ""}"><small>${esc(g.tag)}</small><b>${esc(g.title)}</b><span>${esc(g.text)}</span></div>`).join("")}</div>`;
}

export const pct = (now: number, before: number) => before > 0 ? Math.round(((now - before) / before) * 100) : null;
