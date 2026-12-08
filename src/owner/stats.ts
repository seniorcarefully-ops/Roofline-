import type pg from "pg";
import { isBot } from "./views.js";

/**
 * Owner stats (request 2026-12-08): emails sent, replies, audits opened, sites opened, buy clicks,
 * for today, the last 7 days and all time. Sent/replies come from Instantly (the sender of record);
 * opens come from our own page views with bots, our own tools and owner tests removed.
 */
export type Period = { label: string; sent: number; replies: number; audits: number; sites: number; buys: number };

const pacificDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });

export async function ownerStats(pool: pg.Pool, deps: { daily?: (campaignId: string) => Promise<any[]> } = {}): Promise<Period[]> {
  const today = pacificDay(new Date());
  const weekAgo = pacificDay(new Date(Date.now() - 6 * 86400000));
  const camps = (await pool.query(`SELECT DISTINCT meta->>'campaign' c FROM messages WHERE idempotency_key LIKE 'initial_email:%'
    AND NOT coalesce((meta->>'test')::bool, false) AND meta->>'campaign' IS NOT NULL`)).rows.map((r) => r.c as string);
  const daily = deps.daily ?? (async (id: string) => (await import("../outreach/instantly.js")).instantlyApi("GET",
    `/api/v2/campaigns/analytics/daily?campaign_id=${id}&start_date=2026-01-01&end_date=${pacificDay(new Date(Date.now() + 2 * 86400000))}`));
  const days: { date: string; sent: number; replies: number }[] = [];
  for (const c of camps) for (const d of (await daily(c).catch(() => [])) ?? []) days.push({ date: d.date, sent: Number(d.sent ?? 0), replies: Number(d.unique_replies ?? 0) });

  const views = (await pool.query(`SELECT e.subject_id, e.track, e.created_at, e.detail->>'ua' ua FROM events e
    WHERE e.subject_type = 'prospect' AND e.track IN ('optin_view','preview_view','checkout_started')
      AND e.subject_id NOT IN (SELECT t.subject_id FROM events t WHERE t.track = 'e2e_test' AND t.subject_type = 'prospect')
      AND EXISTS (SELECT 1 FROM messages m WHERE m.prospect_id::text = e.subject_id AND m.idempotency_key LIKE 'initial_email:%'
        AND NOT coalesce((m.meta->>'test')::bool, false) AND m.created_at <= e.created_at)`)).rows
    .filter((v) => v.track === "checkout_started" || !isBot(v.ua));

  const period = (label: string, from: string | null): Period => {
    const inP = (date: string) => !from || date >= from;
    const uniq = (track: string) => new Set(views.filter((v) => v.track === track && inP(pacificDay(new Date(v.created_at)))).map((v) => v.subject_id)).size;
    const ds = days.filter((d) => inP(d.date));
    return { label, sent: ds.reduce((a, d) => a + d.sent, 0), replies: ds.reduce((a, d) => a + d.replies, 0),
      audits: uniq("optin_view"), sites: uniq("preview_view"), buys: uniq("checkout_started") };
  };
  return [period("Today", today), period("Last 7 days", weekAgo), period("All time", null)];
}

export async function statsHtml(pool: pg.Pool) {
  const ps = await ownerStats(pool).catch(() => null);
  if (!ps) return `<p class="muted f">Stats unavailable right now.</p>`;
  const pct = (n: number, d: number) => d ? `<div class="muted f">${((n / d) * 100).toFixed(1)}%</div>` : "";
  const row = (name: string, k: keyof Period, rate = true) => `<tr><td>${name}</td>${ps.map((p) => `<td class="n"><b>${(p[k] as number).toLocaleString()}</b>${rate && k !== "sent" ? pct(p[k] as number, p.sent) : ""}</td>`).join("")}</tr>`;
  return `<table><tr><th></th>${ps.map((p) => `<th class="n">${p.label}</th>`).join("")}</tr>
${row("Emails sent", "sent")}${row("Replies", "replies")}${row("Opened audit", "audits")}${row("Opened new site", "sites")}${row("Clicked buy", "buys")}</table>
<p class="muted f">Percent = share of emails sent in that period. Opens count each business once; bots, our own tools and your own visits are left out. Days are Pacific time.</p>
${await variantHtml(pool)}`;
}

/**
 * Audit split test (classic vs guided). The audit page is where the versions differ, so the fair comparison is
 * among businesses that opened their audit: how many then opened the site, replied, or clicked buy.
 */
export async function variantStats(pool: pg.Pool) {
  const { auditVariantFor } = await import("../server/guided.js");
  const emailed = (await pool.query(`SELECT DISTINCT m.prospect_id id, m.created_at FROM messages m WHERE m.idempotency_key LIKE 'initial_email:%'
    AND NOT coalesce((m.meta->>'test')::bool, false)
    AND m.prospect_id::text NOT IN (SELECT t.subject_id FROM events t WHERE t.track = 'e2e_test' AND t.subject_type = 'prospect')`)).rows;
  const ev = (await pool.query(`SELECT e.subject_id, e.track, e.created_at, e.detail->>'ua' ua FROM events e
    WHERE e.subject_type = 'prospect' AND e.track IN ('optin_view','preview_view','checkout_started')`)).rows;
  const replied = new Set((await pool.query(`SELECT DISTINCT prospect_id::text id FROM messages WHERE channel = 'email' AND direction = 'inbound'`)).rows.map((r) => r.id));
  const out = { classic: { emailed: 0, audits: 0, sites: 0, replies: 0, buys: 0 }, guided: { emailed: 0, audits: 0, sites: 0, replies: 0, buys: 0 } };
  for (const p of emailed) {
    const v = out[auditVariantFor(Number(p.id))], sid = String(p.id), since = new Date(p.created_at);
    const has = (t: string) => ev.some((e) => e.subject_id === sid && e.track === t && new Date(e.created_at) >= since && (t === "checkout_started" || !isBot(e.ua)));
    v.emailed++;
    if (!has("optin_view")) continue;
    v.audits++;
    if (has("preview_view")) v.sites++;
    if (replied.has(sid)) v.replies++;
    if (has("checkout_started")) v.buys++;
  }
  return out;
}

export async function variantHtml(pool: pg.Pool) {
  const s = await variantStats(pool).catch(() => null);
  if (!s) return "";
  const pct = (n: number, d: number) => d ? ` <span class="muted f">${Math.round((n / d) * 100)}%</span>` : "";
  const row = (name: string, k: keyof typeof s.classic, base?: keyof typeof s.classic) =>
    `<tr><td>${name}</td>${(["classic", "guided"] as const).map((v) => `<td class="n"><b>${s[v][k]}</b>${base ? pct(s[v][k], s[v][base]) : ""}</td>`).join("")}</tr>`;
  const n = Math.min(s.classic.audits, s.guided.audits);
  return `<h3 style="margin:18px 0 6px;font-size:15px">Audit test: classic vs guided</h3>
<table><tr><th></th><th class="n">Classic</th><th class="n">Guided</th></tr>
${row("Emailed", "emailed")}${row("Opened audit", "audits", "emailed")}${row("Then opened new site", "sites", "audits")}${row("Then replied", "replies", "audits")}${row("Then clicked buy", "buys", "audits")}</table>
<p class="muted f">Each business always sees the same version (half get each). Compare the "then" rows. ${n < 30 ? `Too early to call: wait until each version has about 30 audit opens (now ${s.classic.audits} and ${s.guided.audits}).` : "Enough opens to start reading the difference; bigger gaps are more trustworthy."}</p>`;
}
