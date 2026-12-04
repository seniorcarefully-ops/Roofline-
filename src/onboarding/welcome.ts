import type pg from "pg";

/** One-time welcome email after purchase: how to log in and the 3 first steps. */
export async function sendWelcome(pool: pg.Pool, customerId: number) {
  // Owner test purchases (prospect marked e2e_test) never email the real business behind the test preview.
  const test = (await pool.query(`SELECT 1 FROM customers c JOIN events e ON e.subject_type = 'prospect' AND e.subject_id = c.prospect_id::text
    AND e.track = 'e2e_test' WHERE c.id = $1 LIMIT 1`, [customerId])).rowCount;
  if (test) return { sent: false };
  const c = (await pool.query(`UPDATE customers SET welcome_sent_at = now() WHERE id = $1 AND welcome_sent_at IS NULL
    RETURNING COALESCE(email, lead_email) AS email`, [customerId])).rows[0];
  if (!c?.email) return { sent: false };
  const { loginLinkFor } = await import("../server/dashboard.js");
  const login = await loginLinkFor(pool, customerId, process.env.APP_BASE_URL ?? "https://rooflinewebsites.com");
  const { sendEmail } = await import("../leads/email.js");
  const dash = "https://rooflinewebsites.com/login";
  const text = `Welcome to Roofline Websites! Your new website is yours.

Here's how to get started (about 10 minutes). If your plan started with a free month, you won't be charged for 30 days; cancel anytime from your dashboard.

1. Open your dashboard (one tap, no password): ${login}
   Later, log in anytime at ${dash} with this email address.

2. Connect your domain (in "Your website"). If you already own one, we show you the 2 records to add. If not, pick a free .com from the list (included).

3. Make it yours (in "Update your site"): add your logo, job photos, your team, your warranty. Ask for any change in plain words.

Every estimate request from your site goes straight to this email and into your dashboard.

Tip: add the Roofline app to your phone's home screen from the dashboard.

Questions? Ask in your dashboard anytime.
Roofline Websites`;
  const html = `<div style="font:16px/1.55 system-ui,sans-serif;color:#111827;max-width:540px"><h2 style="margin:0 0 10px">Welcome to Roofline Websites!</h2>
<p>Your new website is yours. Here's how to get started (about 10 minutes):</p>
<ol style="padding-left:20px"><li style="margin-bottom:10px"><b>Open your dashboard.</b> One tap, no password. (Later, log in anytime at rooflinewebsites.com/login with this email.)<br><a href="${login}" style="display:inline-block;margin-top:8px;background:#e4572e;color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none;font-weight:600">Open my dashboard</a></li>
<li style="margin-bottom:10px"><b>Connect your domain</b> (under "Your website"). We show you the 2 records to add. No domain yet? Pick a free .com from the list, it's included.</li>
<li><b>Make it yours</b> (under "Update your site"): your logo, job photos, your team, your warranty. Ask for any change in plain words.</li></ol>
<p>Every estimate request from your site goes straight to this email and into your dashboard.</p>
<p style="color:#6b7280;font-size:14px">Tip: add the Roofline app to your phone's home screen from the dashboard.</p></div>`;
  await sendEmail({ to: c.email, from: "Roofline Websites <hello@mail.rooflinewebsites.com>", subject: "Welcome! Here's how to get your new website live", text, html });
  return { sent: true };
}
