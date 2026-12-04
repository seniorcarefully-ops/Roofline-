import type pg from "pg";

/**
 * Launch checkpoints (owner request 2026-12-03): week 2, 4 and 8 after the first real cold email.
 * Each check is deterministic: it reads real counts and says on track / behind / too early, plus what to change.
 * "Behind" emails the owner once per checkpoint.
 */
export type Funnel = { emailed: number; sent: number; bounced: number; replied: number; viewed: number; checkouts: number; customers: number };
export type Check = { id: string; week: number; name: string; status: "waiting" | "ok" | "behind"; detail: string; action: string };

const pct = (a: number, b: number) => (b ? `${(a / b * 100).toFixed(1)}%` : "–");

export function evaluate(f: Funnel, days: number): Check[] {
  const out: Check[] = [];
  const add = (id: string, week: number, name: string, behind: boolean, detail: string, action: string, enough = true) =>
    out.push({ id, week, name, detail, action, status: days < week * 7 || !enough ? "waiting" : behind ? "behind" : "ok" });

  add("w2_delivery", 2, "Emails are being delivered", f.sent > 0 && f.bounced / f.sent > 0.02,
    `${pct(f.bounced, f.sent)} bounced (keep under 2%)`, "Pause sending, clean the list, check mailbox health and warm-up.", f.sent >= 200);
  add("w2_replies", 2, "People reply", f.replied / Math.max(f.emailed, 1) < 0.01,
    `${f.replied} replies from ${f.emailed.toLocaleString()} businesses (${pct(f.replied, f.emailed)}, aim for 1%+)`,
    "Test new first-email versions (needs your approval) and tighten targeting to the best-fit businesses.", f.emailed >= 300);
  add("w4_views", 4, "Repliers look at their site", f.replied > 0 && f.viewed / f.replied < 0.3,
    `${f.viewed} opened their audit or site · ${f.replied} replied`, "Improve the reply message and call everyone who replied the same day.", f.replied >= 5);
  add("w4_checkout", 4, "Site viewers click buy", f.checkouts === 0,
    `${f.checkouts} clicked "Get this site" from ${f.viewed} who viewed`, "Test the offer (longer free trial or lower first month) and add a caller follow-up.", f.viewed >= 5);
  const expected = f.emailed * 0.002;
  add("w8_sales", 8, "First customers", f.customers === 0,
    `${f.customers} customers · worst-case plan expects ~${expected.toFixed(1)} by now`,
    "Plan B: call the 30-50 warmest yourself, add callers, change the offer, or try another trade or region.", f.emailed >= 1000);
  return out;
}

export async function funnel(pool: pg.Pool): Promise<{ start: Date | null; days: number; f: Funnel }> {
  // Owner end-to-end tests (e2e_test events) never count toward launch numbers.
  const real = `m.channel = 'email' AND m.direction = 'outbound' AND COALESCE(m.meta->>'test','false') <> 'true'
    AND m.prospect_id::text NOT IN (SELECT t.subject_id FROM events t WHERE t.track = 'e2e_test' AND t.subject_type = 'prospect')`;
  const start: Date | null = (await pool.query(`SELECT min(m.created_at) AS t FROM messages m WHERE ${real}`)).rows[0]?.t ?? null;
  const days = start ? Math.floor((Date.now() - new Date(start).getTime()) / 86400000) : 0;
  const q = async (sql: string) => Number((await pool.query(sql)).rows[0]?.n ?? 0);
  // One pass: the emailed set is built once (the load test showed 6 separate passes took ~1.7s at goal scale).
  const r = (await pool.query(`WITH em AS MATERIALIZED (SELECT DISTINCT m.prospect_id AS id, m.prospect_id::text AS sid FROM messages m WHERE ${real})
    SELECT (SELECT count(*) FROM em)::int AS emailed,
      (SELECT count(DISTINCT x.prospect_id) FROM messages x JOIN em ON em.id = x.prospect_id WHERE x.channel = 'email' AND x.direction = 'inbound')::int AS replied,
      (SELECT count(DISTINCT e.subject_id) FROM events e JOIN em ON em.sid = e.subject_id WHERE e.subject_type = 'prospect' AND e.track IN ('optin_view','preview_view'))::int AS viewed,
      (SELECT count(DISTINCT e.subject_id) FROM events e JOIN em ON em.sid = e.subject_id WHERE e.track = 'checkout_started')::int AS checkouts,
      (SELECT count(*) FROM customers c JOIN em ON em.id = c.prospect_id WHERE c.livemode)::int AS customers`)).rows[0];
  const f: Funnel = { emailed: r.emailed, sent: 0, bounced: 0, replied: r.replied, viewed: r.viewed, checkouts: r.checkouts, customers: r.customers };
  // Delivery numbers come from Instantly (real campaigns only); fall back to our own bounce suppressions.
  const h = await (await import("../outreach/instantly.js")).emailHealth().catch(() => null);
  if (h && h.sent) { f.sent = h.sent; f.bounced = h.bounced; }
  else { f.sent = f.emailed; f.bounced = start ? await q(`SELECT count(*)::int n FROM suppressions WHERE reason = 'bounce' AND created_at >= '${new Date(start).toISOString()}'`) : 0; }
  return { start, days, f };
}

/** Daily: email the owner once for each checkpoint that turns "behind". */
export async function checkCheckpoints(pool: pg.Pool) {
  const { start, days, f } = await funnel(pool);
  if (!start) return { started: false };
  const behind = evaluate(f, days).filter((c) => c.status === "behind");
  const { notifyOwner } = await import("../leads/email.js");
  let sent = 0;
  for (const c of behind) {
    const key = `checkpoint_${c.id}`;
    const ever = await pool.query(`SELECT 1 FROM events WHERE track = 'owner_alert' AND detail->>'key' = $1`, [key]);
    if (ever.rowCount) continue;
    const r = await notifyOwner(pool, key, `Week ${c.week} check: behind on "${c.name}"`,
      `Day ${days} since the first cold email.\n\n${c.name}: ${c.detail}\n\nWhat to change: ${c.action}\n\nDetails: ${process.env.APP_BASE_URL ?? "https://rooflinewebsites.com"}/owner`);
    if (r.sent) sent++;
  }
  return { started: true, days, behind: behind.length, alerted: sent };
}

export async function checkpointsHtml(pool: pg.Pool) {
  const { start, days, f } = await funnel(pool);
  if (!start) return `<p class="muted f">Starts counting at the first real cold email. Checks at week 2 (delivery, replies), week 4 (site views, buy clicks) and week 8 (first customers).</p>`;
  const icon = { ok: `<span class="pill ok">On track</span>`, behind: `<span class="pill behind">Behind</span>`, waiting: `<span class="pill waiting">Too early</span>` };
  return `<p class="f">Day <b>${days}</b> since the first cold email (${new Date(start).toLocaleDateString("en-US", { month: "short", day: "numeric" })}) · ${f.emailed.toLocaleString()} emailed · ${f.replied} replied · ${f.viewed} viewed · ${f.checkouts} clicked buy · <b>${f.customers} customers</b></p>
<table><tr><th>Week</th><th>Check</th><th>Status</th><th>Numbers</th><th>If behind</th></tr>
${evaluate(f, days).map((c) => `<tr><td class="n">${c.week}</td><td>${c.name}</td><td>${icon[c.status]}</td><td class="f">${c.detail}</td><td class="f">${c.status === "behind" ? `<b>${c.action}</b>` : `<span class="muted">${c.action}</span>`}</td></tr>`).join("")}</table>
<p class="muted f">"Too early" also means not enough volume yet to judge. You get one email when a check turns behind.</p>`;
}
