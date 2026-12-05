import type pg from "pg";

/**
 * "First month free" customers get one email about 3 days before their first $150 charge
 * (Stripe sends customer.subscription.trial_will_end). Owner test customers are never emailed.
 */
export async function trialEndingReminder(pool: pg.Pool, sub: any) {
  const c = (await pool.query(`SELECT c.id, COALESCE(c.email, c.lead_email) AS email, p.business_name,
      EXISTS (SELECT 1 FROM events e WHERE e.subject_type = 'prospect' AND e.subject_id = c.prospect_id::text AND e.track = 'e2e_test') AS test
    FROM customers c LEFT JOIN prospects p ON p.id = c.prospect_id WHERE c.stripe_customer_id = $1`, [sub.customer])).rows[0];
  if (!c?.email || c.test) return { sent: false };
  const key = `trial_reminder_${sub.id}`;
  if ((await pool.query(`SELECT 1 FROM events WHERE track = 'trial_reminder' AND subject_id = $1`, [key])).rowCount) return { sent: false };
  const when = sub.trial_end ? new Date(sub.trial_end * 1000).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "America/Los_Angeles" }) : "in a few days";
  const base = process.env.APP_BASE_URL ?? "https://rooflinewebsites.com";
  const text = `Hi,

A quick heads-up: your free month of Roofline Websites ends on ${when}. After that, your plan continues at $150/month, charged to the card you added.

Want to keep your website? There's nothing to do.
Want to stop? Cancel anytime from your dashboard before ${when} and you won't be charged: ${base}/dashboard

Questions? Just reply to this email.
Roofline Websites`;
  const { sendEmail } = await import("../leads/email.js");
  await sendEmail({ to: c.email, from: "Roofline Websites <hello@mail.rooflinewebsites.com>", replyTo: "hello@rooflinewebsites.com",
    subject: `Your free month ends ${when}`, text, html: `<div style="font:16px/1.55 system-ui,sans-serif;color:#111827;max-width:540px">${text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>")}</div>` });
  await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('customer',$1,'trial_reminder','system',$2)`, [key, { customer_id: c.id }]);
  return { sent: true };
}
