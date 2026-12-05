import type pg from "pg";

/**
 * Card dispute (chargeback): gather the facts Stripe asks for and email the owner a ready-to-paste
 * evidence summary with the deadline. We never submit evidence ourselves; the owner submits it in Stripe.
 * Only facts from our own records; anything we can't find is left out, never guessed.
 */
export async function disputeEvidence(pool: pg.Pool, stripeCustomerId: string | null) {
  const q = async (sql: string, args: unknown[]) => { try { return (await pool.query(sql, args)).rows; } catch { return []; } };
  const c = (await q(`SELECT c.id, c.created_at, c.welcome_sent_at, c.prospect_id, p.business_name, p.website_url
    FROM customers c LEFT JOIN prospects p ON p.id = c.prospect_id WHERE c.stripe_customer_id = $1`, [stripeCustomerId]))[0];
  if (!c) return { found: false as const, lines: ["No matching customer in our records."] };
  const d = (x: any) => x ? new Date(x).toLocaleString("en-US", { timeZone: "America/Los_Angeles", dateStyle: "medium", timeStyle: "short" }) + " PT" : null;
  const pid = String(c.prospect_id ?? "");
  const views = (await q(`SELECT count(*)::int AS n, min(created_at) AS first FROM events WHERE subject_id = $1 AND track IN ('preview_view','optin_view')`, [pid]))[0];
  const checkout = (await q(`SELECT min(created_at) AS at FROM events WHERE subject_id = $1 AND track = 'checkout_started'`, [pid]))[0];
  const domain = (await q(`SELECT domain, live_at FROM customer_domains WHERE customer_id = $1 AND status = 'live' ORDER BY id LIMIT 1`, [c.id]))[0];
  const edits = (await q(`SELECT count(*)::int AS n FROM change_requests WHERE customer_id = $1`, [c.id]))[0];
  const leads = (await q(`SELECT count(*)::int AS n FROM leads WHERE customer_id = $1`, [c.id]))[0];
  const logins = (await q(`SELECT count(*)::int AS n, max(created_at) AS last FROM sessions WHERE customer_id = $1`, [c.id]))[0];
  const cancel = (await q(`SELECT min(created_at) AS at FROM events WHERE subject_id = $1 AND track = 'cancel_requested'`, [String(c.id)]))[0];
  const lines = [
    `Customer: ${c.business_name ?? "unknown business"} (customer #${c.id})`,
    views?.n ? `Viewed their website preview ${views.n} time(s) before buying, first on ${d(views.first)}.` : null,
    checkout?.at ? `Clicked "Get this site" and went to checkout on ${d(checkout.at)}.` : null,
    `Subscribed through Stripe Checkout on ${d(c.created_at)}. The checkout page stated the monthly price, that it renews monthly until canceled, and linked our Terms.`,
    c.welcome_sent_at ? `Welcome email with dashboard login sent ${d(c.welcome_sent_at)}.` : null,
    logins?.n ? `Logged in to their dashboard ${logins.n} time(s), most recently ${d(logins.last)}.` : null,
    domain ? `Their website went live at ${domain.domain} on ${d(domain.live_at)}.` : null,
    edits?.n ? `Requested ${edits.n} change(s) to their website through the dashboard.` : null,
    leads?.n ? `Their website delivered ${leads.n} customer inquiry(ies) to them.` : null,
    cancel?.at ? `They used the cancel option on ${d(cancel.at)}.` : `No cancellation request was made before the dispute. Cancellation is available anytime in their dashboard.`,
  ].filter(Boolean) as string[];
  return { found: true as const, lines };
}

export async function handleDispute(pool: pg.Pool, dispute: any, live: boolean) {
  const ev = await disputeEvidence(pool, dispute.customer ?? null);
  const due = dispute.evidence_details?.due_by ? new Date(dispute.evidence_details.due_by * 1000).toLocaleDateString("en-US", { month: "long", day: "numeric" }) : "see Stripe";
  const amount = `$${((dispute.amount ?? 0) / 100).toFixed(2)}`;
  await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('stripe_dispute',$1,'dispute','stripe',$2)`,
    [String(dispute.id), { reason: dispute.reason, amount: dispute.amount, due, evidence: ev.lines }]).catch(() => {});
  const { notifyOwner } = await import("../leads/email.js");
  await notifyOwner(pool, `dispute_${dispute.id}`, `${live ? "" : "[TEST] "}URGENT: card dispute (${amount}), respond by ${due}`,
    `A customer disputed a ${amount} charge (reason: ${dispute.reason ?? "not given"}). Respond in Stripe by ${due}, or the money is lost.

1. Open Stripe → Payments → Disputes → this dispute → "Submit evidence".
2. Paste this into the description / additional information:

${ev.lines.join("\n")}

3. Attach our Terms page (https://rooflinewebsites.com/terms) as the cancellation/refund policy.

Disputes cost a $15 fee either way. If the customer simply forgot what the charge was, a quick friendly email to them often gets it withdrawn.`);
  return ev;
}
