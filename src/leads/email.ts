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
