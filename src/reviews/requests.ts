import { randomBytes } from "node:crypto";
import type pg from "pg";
import { displayName } from "../build/branding.js";

/**
 * Google review requests for texting-bundle customers.
 * Rules: email only for now (texts need recorded consent + carrier approval); ask everyone (no gating);
 * no incentives; one request and at most one reminder 7 days later; instant opt-out; never the same person twice.
 * Test-mode (sandbox) customers: only their own address is emailed, everyone else is marked not_sent_test.
 */
export const reviewLink = (placeId: string) => `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId)}`;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;

/** Parse a pasted or uploaded contact list (CSV or one per line). Finds name/email/phone columns by header or by shape. Pure, tested. */
export function parseContacts(text: string, max = 2000): { name: string; email: string; phone: string }[] {
  const lines = String(text ?? "").replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return [];
  const split = (l: string) => (l.match(/("([^"]|"")*"|[^,;\t]+|(?<=[,;\t])(?=[,;\t])|^(?=[,;\t]))/g) ?? []).map((c) => c.replace(/^"|"$/g, "").replace(/""/g, '"').trim());
  const head = split(lines[0]!).map((h) => h.toLowerCase());
  const hasHeader = head.some((h) => /mail|name|phone|mobile/.test(h)) && !head.some((h) => EMAIL.test(h));
  const col = (re: RegExp) => head.findIndex((h) => re.test(h));
  const ci = { email: col(/mail/), phone: col(/phone|mobile|cell/), first: col(/^first|given/), last: col(/^last|surname|family/), name: col(/name/) };
  const out: { name: string; email: string; phone: string }[] = [];
  const seen = new Set<string>();
  for (const l of lines.slice(hasHeader ? 1 : 0)) {
    const c = split(l);
    let email = hasHeader && ci.email >= 0 ? c[ci.email] ?? "" : c.find((x) => EMAIL.test(x)) ?? "";
    email = email.toLowerCase().replace(/^mailto:/, "");
    if (!EMAIL.test(email) || seen.has(email)) continue;
    seen.add(email);
    let name = hasHeader ? (ci.first >= 0 ? `${c[ci.first] ?? ""} ${ci.last >= 0 ? c[ci.last] ?? "" : ""}` : ci.name >= 0 ? c[ci.name] ?? "" : "")
      : c.find((x) => x && !EMAIL.test(x) && !/\d{3}/.test(x)) ?? "";
    const phone = hasHeader && ci.phone >= 0 ? c[ci.phone] ?? "" : c.find((x) => /\d{3}.*\d{4}/.test(x)) ?? "";
    out.push({ name: name.replace(/\s+/g, " ").trim().slice(0, 80), email: email.slice(0, 160), phone: phone.replace(/[^\d+() -]/g, "").slice(0, 20) });
    if (out.length >= max) break;
  }
  return out;
}

export async function addContacts(pool: pg.Pool, customerId: number, list: { name: string; email: string; phone?: string }[], source: "import" | "job") {
  let added = 0, skipped = 0;
  for (const x of list) {
    if (!EMAIL.test(x.email)) { skipped++; continue; }
    const optedOut = await pool.query(`SELECT 1 FROM suppressions WHERE channel IN ('email','all') AND address = $1`, [x.email.toLowerCase()]);
    if (optedOut.rowCount) { skipped++; continue; }
    const r = await pool.query(`INSERT INTO review_contacts(customer_id, name, email, phone, source, token) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id`,
      [customerId, x.name || null, x.email.toLowerCase(), x.phone || null, source, randomBytes(16).toString("base64url")]);
    r.rowCount ? added++ : skipped++;
  }
  return { added, skipped };
}

async function businessFor(pool: pg.Pool, customerId: number) {
  return (await pool.query(`SELECT c.id, c.livemode, COALESCE(c.lead_email, c.email) AS owner_email, p.business_name, p.place_id, p.address,
      (SELECT profile->>'ownerName' FROM sms_profiles WHERE customer_id = c.id) AS owner_name
    FROM customers c JOIN prospects p ON p.id = c.prospect_id WHERE c.id = $1`, [customerId])).rows[0];
}

export function reviewEmail(b: { business: string; ownerName: string | null; link: string; unsub: string }, name: string | null, reminder: boolean) {
  const hi = name ? `Hi ${name.split(" ")[0]},` : "Hi there,";
  const subject = reminder ? `Quick reminder from ${b.business}` : `Thanks for choosing ${b.business}`;
  const body = reminder
    ? `${hi}\n\nJust a quick reminder in case it got buried: if you have a minute, a short Google review would mean a lot to our small business.\n\n${b.link}\n\nThank you!\n${b.ownerName ? `${b.ownerName}, ` : ""}${b.business}`
    : `${hi}\n\nThank you for trusting ${b.business} with your home. If you have a minute, would you share how it went in a quick Google review? It helps neighbors find someone they can trust.\n\n${b.link}\n\nThank you!\n${b.ownerName ? `${b.ownerName}, ` : ""}${b.business}`;
  const foot = `\n\n—\nDon't want emails like this? Unsubscribe: ${b.unsub}`;
  const html = `<div style="font:16px/1.55 system-ui,sans-serif;color:#111827;max-width:520px">${body.split("\n\n").map((p) => p === b.link
    ? `<p><a href="${b.link}" style="display:inline-block;background:#1a73e8;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:600">Leave a Google review</a></p>`
    : `<p>${p.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>")}</p>`).join("")}
<p style="color:#9ca3af;font-size:12px;margin-top:24px">Don't want emails like this? <a href="${b.unsub}" style="color:#9ca3af">Unsubscribe</a>.</p></div>`;
  return { subject, text: body + foot, html };
}

/** Send due requests and reminders (daily step). Paced per customer so a big import goes out over several days. */
export async function sendDueReviewRequests(pool: pg.Pool, baseUrl: string, perCustomerPerDay = 60) {
  const out = { sent: 0, reminded: 0, failed: 0, skippedTest: 0 };
  const custs = (await pool.query(`SELECT DISTINCT rc.customer_id FROM review_contacts rc
    WHERE rc.status = 'queued' OR (rc.status = 'sent' AND rc.sent_at < now() - interval '7 days')`)).rows;
  const { sendEmail } = await import("../leads/email.js");
  for (const { customer_id } of custs) {
    const active = await pool.query(`SELECT 1 FROM subscriptions WHERE customer_id = $1 AND service = 'sms' AND status IN ('active','trialing','past_due')`, [customer_id]);
    if (!active.rowCount) continue;
    const b = await businessFor(pool, Number(customer_id));
    if (!b?.place_id) continue;
    const biz = displayName(b.business_name);
    const due = (await pool.query(`SELECT * FROM review_contacts WHERE customer_id = $1 AND (status = 'queued' OR (status = 'sent' AND sent_at < now() - interval '7 days'))
      ORDER BY (status = 'sent') DESC, id LIMIT $2`, [customer_id, perCustomerPerDay])).rows;
    for (const r of due) {
      const reminder = r.status === "sent";
      if (!b.livemode && String(r.email).toLowerCase() !== String(b.owner_email ?? "").toLowerCase()) {
        await pool.query(`UPDATE review_contacts SET status = 'not_sent_test' WHERE id = $1`, [r.id]); out.skippedTest++; continue;
      }
      const m = reviewEmail({ business: biz, ownerName: b.owner_name, link: reviewLink(b.place_id), unsub: `${baseUrl}/rv/u/${r.token}` }, r.name, reminder);
      try {
        await sendEmail({ to: r.email, from: `${biz} <reviews@mail.rooflinewebsites.com>`, replyTo: b.owner_email ?? undefined, ...m });
        await pool.query(reminder ? `UPDATE review_contacts SET status = 'reminded', reminded_at = now() WHERE id = $1` : `UPDATE review_contacts SET status = 'sent', sent_at = now() WHERE id = $1`, [r.id]);
        reminder ? out.reminded++ : out.sent++;
      } catch (e) {
        await pool.query(`UPDATE review_contacts SET status = 'failed', last_error = $2 WHERE id = $1`, [r.id, String(e).slice(0, 200)]); out.failed++;
      }
    }
  }
  return out;
}

export async function optOut(pool: pg.Pool, token: string) {
  const r = (await pool.query(`UPDATE review_contacts SET status = 'opted_out' WHERE token = $1 RETURNING email`, [token])).rows[0];
  if (r?.email) await pool.query(`INSERT INTO suppressions(channel, address, reason) VALUES ('email',$1,'review request unsubscribe') ON CONFLICT DO NOTHING`, [String(r.email).toLowerCase()]);
  return !!r;
}

export async function reviewStats(pool: pg.Pool, customerId: number) {
  return (await pool.query(`SELECT count(*)::int total, count(*) FILTER (WHERE status = 'queued')::int queued,
      count(*) FILTER (WHERE status IN ('sent','reminded'))::int sent, count(*) FILTER (WHERE status = 'reminded')::int reminded,
      count(*) FILTER (WHERE status = 'opted_out')::int opted_out, count(*) FILTER (WHERE status = 'not_sent_test')::int test_skipped
    FROM review_contacts WHERE customer_id = $1`, [customerId])).rows[0];
}
