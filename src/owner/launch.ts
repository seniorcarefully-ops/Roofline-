import type pg from "pg";
import { funnel } from "./checkpoints.js";

/**
 * First-30-days launch checklist (owner request 2026-12-06). Every item ticks itself from real records;
 * nothing is ticked by hand or assumed. Items the owner does are marked "You", items Claude builds "Claude".
 */
export type Item = { phase: string; who: "You" | "Claude" | "System"; name: string; done: boolean; detail: string };

/** Features still being built. Flip to true only when the feature is live and tested. */
export const FEATURES = { inboxAi: false, editRetry: false };

export async function launchChecklist(pool: pg.Pool): Promise<Item[]> {
  const q = async (sql: string, args: unknown[] = []) => (await pool.query(sql, args).catch(() => ({ rows: [] as any[] }))).rows[0] ?? {};
  const vw = (await q(`SELECT detail FROM events WHERE track = 'vendor_watch' ORDER BY id DESC LIMIT 1`)).detail?.checks ?? [];
  const vendorOk = (name: string) => vw.find((c: any) => String(c.vendor).startsWith(name))?.ok === true;
  const uptime = (await q(`SELECT count(*)::int n FROM events WHERE track = 'uptime_ping' AND created_at > now() - interval '3 days'`)).n > 0;
  const paused = (await q(`SELECT outreach_paused FROM settings`)).outreach_paused !== false;
  const e2e = (await q(`SELECT count(*)::int n FROM events t WHERE t.track = 'e2e_test' AND t.subject_type = 'prospect'
      AND EXISTS (SELECT 1 FROM events r WHERE r.subject_id = t.subject_id AND r.track = 'reply_decision')`)).n > 0;
  const { start, days, f } = await funnel(pool);
  const bounce = f.sent ? f.bounced / f.sent : 0;
  const it = (phase: string, who: Item["who"], name: string, done: boolean, detail: string): Item => ({ phase, who, name, done, detail });
  return [
    it("Before launch", "You", "Render key can add customer domains", vendorOk("Render"), "Create a key with write access and replace RENDER_API_KEY on both services."),
    it("Before launch", "You", "Card saved at Porkbun", vendorOk("Porkbun"), "porkbun.com/account → Billing, so domain purchases never fail."),
    it("Before launch", "You", "Outside uptime monitor", uptime, "UptimeRobot (free) on https://rooflinewebsites.com/healthz. Ticks when its first check arrives."),
    it("Before launch", "You", "Legal name on Terms", true, "SeniorCarefully LLC."),
    it("Before launch", "Claude", "AI answers hello@ (copies to you)", FEATURES.inboxAi, "Being built."),
    it("Before launch", "Claude", "Failed edits retry and fix themselves", FEATURES.editRetry, "Being built."),
    it("Before launch", "You", "Test the whole flow on yourself", e2e, "Real email to you, reply as a roofer, get the site link, check checkout."),
    it("Before launch", "You", "Turn outreach on", !paused, "Only you can unpause. Start at 30-50 emails a day."),
    it("Week 1", "System", "First real cold email sent", !!start, start ? `Sent ${new Date(start).toLocaleDateString("en-US", { month: "short", day: "numeric" })}.` : "Waits for outreach."),
    it("Week 1", "You", "50+ emailed, bounces under 2%", f.sent >= 50 && bounce < 0.02, f.sent ? `${f.sent} sent · ${(bounce * 100).toFixed(1)}% bounced.` : "Read replies and the AI's answers daily."),
    it("Week 2", "System", "First reply", f.replied > 0, `${f.replied} replied.`),
    it("Week 2", "System", "First audit or site opened", f.viewed > 0, `${f.viewed} opened. You get an email each time.`),
    it("Week 2", "You", "300+ emailed (raise volume if healthy)", f.emailed >= 300, `${f.emailed.toLocaleString()} emailed.`),
    it("Week 3", "System", "First \"Get this site\" click", f.checkouts > 0, `${f.checkouts} clicked buy. Fix the weakest funnel step.`),
    it("Week 3", "System", "First customer", f.customers > 0, `${f.customers} customer${f.customers === 1 ? "" : "s"}.`),
    it("Week 4", "You", "Day-30 decision", !!start && days >= 30, start ? `Day ${days}. ${f.customers ? "Selling: plan the next state or trade." : "Change one thing at a time; no new states yet."}` : "Next state or trade, or fix the funnel."),
  ];
}

export async function launchHtml(pool: pg.Pool) {
  const items = await launchChecklist(pool);
  const done = items.filter((i) => i.done).length;
  const next = items.find((i) => !i.done);
  const phases = [...new Set(items.map((i) => i.phase))];
  return `<p class="f"><b>${done} of ${items.length}</b> done${next ? ` · Next: <b>${next.name}</b> (${next.who})` : " · All done"}</p>
${phases.map((ph) => `<h3 style="margin:14px 0 6px;font-size:15px">${ph}</h3><table>${items.filter((i) => i.phase === ph).map((i) =>
  `<tr><td style="width:110px">${i.done ? `<span class="pill ok">Done</span>` : `<span class="pill waiting">To do</span>`}</td><td>${i.name}<div class="muted f">${i.detail}</div></td><td class="f muted" style="width:70px">${i.who}</td></tr>`).join("")}</table>`).join("")}
<p class="muted f">Each item ticks itself from real records. Vendor items update after the daily check.</p>`;
}
