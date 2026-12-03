import type pg from "pg";

/**
 * Read-only snapshot for the role agents (COO, CMO, ...). No names, emails or phone numbers of prospects.
 * Used by `cli owner-report` in production and by the simulation (sim/scenarios.ts) against the test database.
 */
export async function ownerReport(pool: pg.Pool) {
  const q = async (sql: string) => (await pool.query(sql)).rows;
  const cp = await import("./checkpoints.js");
  const fn = await cp.funnel(pool);
  return {
      at: new Date().toISOString(),
      overview: await (await import("../server/owner.js")).businessOverview(pool),
      checkpoints: { ...fn, checks: cp.evaluate(fn.f, fn.days) },
      pipeline: await (await import("./pipeline.js")).pipeline(pool),
      emailHealth: await (await import("../outreach/instantly.js")).emailHealth().catch((e) => ({ error: String(e) })),
      spend: await (await import("../costs/meter.js")).spendThisMonth(pool),
      retention: await (await import("../billing/retention.js")).retentionStats(pool),
      dailyRuns: await q(`SELECT created_at, detail FROM events WHERE track = 'daily_run' ORDER BY id DESC LIMIT 3`),
      exceptions7d: await q(`SELECT created_at, subject_type, reason FROM exceptions WHERE created_at > now() - interval '7 days' ORDER BY id DESC LIMIT 30`),
      replyIntents7d: await q(`SELECT detail->>'intent' AS intent, count(*)::int n FROM events WHERE track = 'reply_decision' AND created_at > now() - interval '7 days' GROUP BY 1`),
      inboundReplies7d: await q(`SELECT left(regexp_replace(body, '[\\w.+-]+@[\\w-]+\\.[\\w.]+|\\+?\\d[\\d\\s().-]{8,}\\d', '[removed]', 'g'), 400) AS body, created_at FROM messages WHERE channel = 'email' AND direction = 'inbound' AND created_at > now() - interval '7 days' ORDER BY id DESC LIMIT 40`),
          emailPlan: await (async () => { const P = await import("./pipeline.js"); const m = new Date().toISOString().slice(0, 7);
        return { month: m, targetBusinesses: P.emailTargetFor(m), emailedThisMonth: await P.emailedThisMonth(pool) }; })(),
      customerIssues: {
        domainsPendingOver2Days: await q(`SELECT d.customer_id, d.status, d.last_error, d.created_at FROM customer_domains d WHERE d.status IN ('pending','failed') AND d.created_at < now() - interval '2 days' ORDER BY d.created_at LIMIT 20`),
        editsNotDone: await q(`SELECT customer_id, status, left(body, 300) AS request, left(note, 200) AS note, created_at FROM change_requests WHERE status IN ('open','in_progress','declined') AND created_at > now() - interval '14 days' ORDER BY id DESC LIMIT 20`),
        cancelRequests30d: await q(`SELECT e.subject_id AS customer_id, e.detail->>'reason' AS reason, left(e.detail->>'note', 300) AS note, e.created_at,
          EXISTS (SELECT 1 FROM events o WHERE o.subject_id = e.subject_id AND o.track = 'save_offer_accepted') AS save_offer_accepted,
          EXISTS (SELECT 1 FROM change_requests r WHERE r.customer_id::text = e.subject_id AND r.body LIKE 'Free tune-up:%') AS tuneup_ran
          FROM events e WHERE e.track = 'cancel_requested' AND e.created_at > now() - interval '30 days' ORDER BY e.id DESC LIMIT 20`),
        paymentProblems: await q(`SELECT customer_id, service, status FROM subscriptions WHERE livemode AND status IN ('past_due','unpaid','incomplete') LIMIT 20`),
      },
  };
}
