/** Transactional email through Resend. Key from RESEND_API_KEY (Render) or the session proxy. */
export const LEADS_FROM = process.env.LEADS_FROM ?? "Roofline Leads <leads@mail.rooflinewebsites.com>";

export async function sendEmail(m: { to: string; subject: string; text: string; html: string; replyTo?: string; from?: string }) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (process.env.RESEND_API_KEY) headers.Authorization = `Bearer ${process.env.RESEND_API_KEY}`;
  const r = await fetch("https://api.resend.com/emails", { method: "POST", headers,
    body: JSON.stringify({ from: m.from ?? LEADS_FROM, to: [m.to], subject: m.subject, text: m.text, html: m.html, ...(m.replyTo ? { reply_to: m.replyTo } : {}) }) });
  const d: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Resend ${r.status}: ${d?.message ?? "error"}`);
  return d.id as string;
}

/** Email the owner (OWNER_EMAIL on the server). At most one email per alert key per day. */
export async function notifyOwner(pool: import("pg").Pool, key: string, subject: string, text: string, o: { readypin?: boolean } = {}) {
  const to = process.env.OWNER_EMAIL; if (!to) return { sent: false, reason: "OWNER_EMAIL not set" };
  const dup = await pool.query(`SELECT 1 FROM events WHERE track = 'owner_alert' AND detail->>'key' = $1 AND created_at > now() - interval '1 day'`, [key]);
  if (dup.rowCount) return { sent: false, reason: "already sent today" };
  await sendEmail({ to, from: o.readypin ? (process.env.READYPIN_FROM ?? "Readypin <hello@mail.readypin.co>") : "Roofline Alerts <hello@mail.rooflinewebsites.com>", subject: `${o.readypin ? "Readypin" : "Roofline"} alert: ${subject}`, text, html: `<p>${text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>")}</p>` });
  await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('system','owner','owner_alert','system',$1)`, [{ key, subject }]);
  return { sent: true };
}
