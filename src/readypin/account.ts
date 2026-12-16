/** Readypin customer actions from the dashboard. Deterministic; Stripe is the source of truth for billing. */
import type pg from "pg";

async function flowFor(pool: pg.Pool, customerId: number) {
  return (await pool.query(`SELECT f.*, c.email, p.business_name FROM customers c JOIN start_flows f ON f.prospect_id = c.prospect_id JOIN prospects p ON p.id = c.prospect_id WHERE c.id = $1`, [customerId])).rows[0] ?? null;
}

/** A website or Google profile change the customer asked for: logged and sent to the owner. */
export async function changeRequest(pool: pg.Pool, customerId: number, raw: string): Promise<boolean> {
  const text = raw.replace(/\s+/g, " ").trim().slice(0, 2000);
  const f = await flowFor(pool, customerId);
  if (!f || text.length < 3) return false;
  await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('prospect',$1,'rp_change_request','customer',$2)`, [String(f.prospect_id), JSON.stringify({ text, customer_id: customerId })]);
  await (await import("./support.js")).addSupport(pool, { kind: "change", prospectId: f.prospect_id, from: f.email, subject: "Change request", body: text });
  const { notifyOwner } = await import("../leads/email.js");
  await notifyOwner(pool, `rp_change_${customerId}_${Date.now()}`, `Change request: ${f.business_name}`, `${f.business_name} (${f.email ?? "no email"}) asked:\n\n${text}\n\nMark it done in Readypin HQ: https://readypin.co/owner#support`, { readypin: true }).catch(() => {});
  return true;
}

/** Cancel at the end of the paid month, or undo that. */
export async function setCancel(pool: pg.Pool, customerId: number, cancel: boolean): Promise<{ ok: boolean; until?: string; error?: string }> {
  const f = await flowFor(pool, customerId);
  if (!f?.subscription_id) return { ok: false, error: "There's no active plan to change. Nothing is being charged." };
  const { stripe } = await import("../billing/stripe.js");
  const s = await stripe("POST", `/v1/subscriptions/${f.subscription_id}`, { cancel_at_period_end: cancel ? "true" : "false" }).catch(() => null);
  if (!s) return { ok: false, error: "We couldn't reach billing just now. Please try again in a minute or email hello@mail.readypin.co." };
  const end = s.current_period_end ?? s.items?.data?.[0]?.current_period_end;
  const until = end ? new Date(end * 1000).toLocaleDateString("en-US", { month: "long", day: "numeric" }) : "the end of this month";
  await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('prospect',$1,$2,'customer',$3)`, [String(f.prospect_id), cancel ? "rp_cancel" : "rp_resume", JSON.stringify({ subscription: f.subscription_id, until })]);
  if (cancel) await (await import("./support.js")).addSupport(pool, { kind: "cancel", prospectId: f.prospect_id, from: f.email, subject: "Canceled", body: `Canceled from the dashboard. Service runs until ${until}. Worth a call to ask why.` });
  const { notifyOwner } = await import("../leads/email.js");
  await notifyOwner(pool, `rp_${cancel ? "cancel" : "resume"}_${customerId}`, `${f.business_name} ${cancel ? "canceled" : "kept their plan"}`, `${f.business_name} ${cancel ? `canceled. Service runs until ${until}.` : "undid their cancellation."}`, { readypin: true }).catch(() => {});
  return { ok: true, until };
}
