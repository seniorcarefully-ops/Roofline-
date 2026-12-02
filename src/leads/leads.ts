import { createHash } from "node:crypto";
import type pg from "pg";
import { sendEmail } from "./email.js";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export const leadConsent = (business: string) =>
  `By sending this, you agree that ${business} may call or text you about your request and your job, including one request to review ${business} after the work is done. Reply STOP to opt out of texts. We don't share your information.`;

export interface LeadInput { service?: string; name?: string; phone?: string; zip?: string; message?: string; company?: string; ts?: string; page?: string }

/** Deterministic validation + spam checks. Returns an error string or null. Pure, tested. */
export function checkLead(x: LeadInput, now = Date.now()): string | null {
  if (x.company) return "spam";                                  // hidden honeypot field
  const t = Number(x.ts); if (!t || now - t < 2500) return "spam"; // submitted inhumanly fast
  if (!x.name || x.name.trim().length < 2 || x.name.length > 80) return "Please enter your name.";
  const digits = (x.phone ?? "").replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 11) return "Please enter a valid phone number.";
  if (x.zip && !/^\d{5}$/.test(x.zip.trim())) return "Please enter a 5-digit ZIP code.";
  if ((x.message ?? "").length > 2000 || /https?:\/\//i.test(x.message ?? "")) return "spam";
  return null;
}

const recent = new Map<string, number[]>();
function rateLimited(ipHash: string, now = Date.now()) {
  const list = (recent.get(ipHash) ?? []).filter((t) => now - t < 3600_000);
  list.push(now); recent.set(ipHash, list);
  return list.length > 5;
}

/** Store a lead for a purchased site and email it to the customer's lead address. */
export async function receiveLead(pool: pg.Pool, prospectId: number, x: LeadInput, ip: string) {
  const err = checkLead(x);
  const ipHash = createHash("sha256").update(`roofline:${ip}`).digest("hex").slice(0, 32);
  if (err === "spam" || rateLimited(ipHash)) return { ok: true as const, stored: false };   // look successful to bots
  if (err) return { ok: false as const, error: err };
  const p = (await pool.query(`SELECT p.business_name, c.id AS cid, COALESCE(c.lead_email, c.email) AS to
    FROM prospects p LEFT JOIN customers c ON c.prospect_id = p.id WHERE p.id = $1`, [prospectId])).rows[0];
  if (!p?.cid) return { ok: false as const, error: "This form isn't active yet. Please call instead." };
  const lead = (await pool.query(`INSERT INTO leads(prospect_id, customer_id, service, name, phone, zip, message, page_url, consent_text, ip_hash, email_to)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    [prospectId, p.cid, x.service?.slice(0, 80) ?? null, x.name!.trim(), x.phone!.trim(), x.zip?.trim() || null, x.message?.trim() || null,
      x.page?.slice(0, 300) ?? null, leadConsent(p.business_name), ipHash, p.to])).rows[0];
  if (!p.to) {
    await pool.query(`UPDATE leads SET email_status='no_recipient' WHERE id=$1`, [lead.id]);
    await pool.query(`INSERT INTO exceptions(subject_type, subject_id, reason) VALUES ('prospect',$1,'lead received but customer has no lead email')`, [String(prospectId)]);
    return { ok: true as const, stored: true };
  }
  const subject = `New estimate request${x.service ? `: ${x.service}` : ""} · ${x.name!.trim()}`;
  const rows: [string, string][] = [["Name", x.name!.trim()], ["Phone", x.phone!.trim()], ["Service", x.service ?? "-"], ["ZIP", x.zip ?? "-"], ...(x.message ? [["Message", x.message] as [string, string]] : [])];
  const text = `New estimate request from your website.\n\n${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\nCall them back soon: people usually hire whoever responds first.\n\nAll your leads: https://rooflinewebsites.com/dashboard\nSent by your Roofline website.`;
  const tel = x.phone!.replace(/[^\d+]/g, "");
  const html = `<div style="font:16px/1.5 system-ui,sans-serif;color:#111827;max-width:520px"><h2 style="margin:0 0 12px">New estimate request</h2>
<table style="border-collapse:collapse">${rows.map(([k, v]) => `<tr><td style="padding:6px 16px 6px 0;color:#6b7280">${k}</td><td style="padding:6px 0;font-weight:600">${k === "Phone" ? `<a href="tel:${esc(tel)}">${esc(v)}</a>` : esc(v)}</td></tr>`).join("")}</table>
<p style="margin:18px 0 0">Call them back soon: people usually hire whoever responds first.</p><p style="color:#6b7280;font-size:13px"><a href="https://rooflinewebsites.com/dashboard">See all your leads in your dashboard</a> · Sent by your Roofline website.</p></div>`;
  try {
    const id = await sendEmail({ to: p.to, subject, text, html });
    await pool.query(`UPDATE leads SET email_status='sent', email_id=$2 WHERE id=$1`, [lead.id, id]);
  } catch (e) {
    await pool.query(`UPDATE leads SET email_status='failed' WHERE id=$1`, [lead.id]);
    await pool.query(`INSERT INTO exceptions(subject_type, subject_id, reason) VALUES ('prospect',$1,$2)`, [String(prospectId), `lead email failed: ${(e as Error).message.slice(0, 200)}`]);
  }
  return { ok: true as const, stored: true };
}
