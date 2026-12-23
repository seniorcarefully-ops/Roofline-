/** Readypin "build and send": the owner builds a business's site (and score report when we have their Google listing),
 * previews exactly what they'll get, then approves and sends the link by email or text.
 * Deterministic and owner-approved: nothing is sent without the owner's click. Suppressed addresses are never sent to.
 * A text goes only to a number the person asked us to use (the owner ticks it; saved as SMS consent) and only from
 * Readypin's own number (READYPIN_SMS_FROM). Never simulated: a missing sender is reported, not faked. */
import type pg from "pg";
import { rpBase } from "./calls.js";
import { segmentOf, opening, type Segment } from "./segments.js";

export const SMS_ASKED = "Asked Readypin to text their new website link to this number. Logged by the owner.";
const digits = (s: string) => s.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
const emailOk = (s: string) => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(s.trim());

export async function buildFor(pool: pg.Pool, c: { leadId?: number | null; name: string; phone?: string; email?: string; category?: string; town?: string; placeId?: string | null }) {
  const { flowFromCall } = await import("./intake.js");
  const f = await flowFromCall(pool, { name: c.name, phone: c.phone ?? "", email: c.email, category: c.category, town: c.town, placeId: c.placeId || null });
  if (c.leadId) await pool.query(`UPDATE rp_leads SET flow_id = $2 WHERE id = $1`, [c.leadId, f.id]);
  return f;
}

export async function sendInfo(pool: pg.Pool, flowId: number) {
  const f = (await pool.query(`SELECT f.*, p.business_name, p.website_url, l.on_google, p.contact_first_name, l.id AS lead_id, l.first_name AS lead_first, l.email AS lead_email, l.phone AS lead_phone
    FROM start_flows f JOIN prospects p ON p.id = f.prospect_id LEFT JOIN rp_leads l ON l.flow_id = f.id WHERE f.id = $1`, [flowId])).rows[0];
  if (!f) return null;
  const site = `${rpBase()}/start/${f.token}`, report = f.gscore_token ? `${rpBase()}/score/${f.gscore_token}` : null;
  const first = f.lead_first ?? f.contact_first_name ?? null;
  const segment = segmentOf(f.website_url ?? (f.lead_id ? undefined : null), f.on_google ?? (f.gscore_token ? true : null));
  return { f, site, report, first, segment, email: (f.answers?.email ?? f.prefill?.email ?? f.lead_email ?? "") as string, phone: (f.answers?.phone ?? f.prefill?.phone ?? f.lead_phone ?? "") as string,
    sends: (await pool.query(`SELECT * FROM rp_sends WHERE flow_id = $1 ORDER BY id DESC`, [flowId])).rows };
}

/** The exact words that go out. Pure, tested. */
export function messages(o: { name: string; first: string | null; site: string; report: string | null; note?: string; segment?: Segment }) {
  const hi = o.first ? `Hi ${o.first},` : "Hi,";
  const note = o.note?.trim() ? `\n\n${o.note.trim()}` : "";
  const email = `${hi}\n\n${o.segment && o.segment !== "unknown" ? opening(o.segment, o.name) + " Here it is:" : `As promised, here's the new website we made for ${o.name}:`}\n${o.site}\n\nPick the design you like best, confirm your details, and we'll set up and manage your Google Business Profile so customers can find you on Google Maps.${o.report ? `\n\nYour free Google profile report (what's working and what to fix):\n${o.report}` : ""}\n\n$0 today. $99/month starts only once Google verifies your profile, and you can cancel anytime.${note}\n\nMicah\nReadypin`;
  const sms = `Hi${o.first ? ` ${o.first}` : ""}, it's Micah from Readypin. Here's the new website we made for ${o.name}: ${o.site}${o.report ? ` Your Google report: ${o.report}` : ""}${note ? ` ${o.note!.trim()}` : ""} Reply STOP to opt out.`;
  return { subject: `Your new website, ${o.name}`, email, sms };
}

export async function sendSite(pool: pg.Pool, flowId: number, o: { channel: "email" | "sms"; to: string; asked?: boolean; note?: string },
  deps: { email?: (m: { to: string; subject: string; text: string; html: string; from: string; replyTo?: string }) => Promise<unknown>; sms?: (to: string, body: string, from: string) => Promise<unknown> } = {}) {
  const info = await sendInfo(pool, flowId);
  if (!info) return { ok: false, error: "Sign-up not found." };
  const m = messages({ name: info.f.business_name, first: info.first, site: info.site, report: info.report, note: o.note, segment: info.segment });
  const log = async (to: string, body: string, status: "sent" | "failed" | "blocked", error: string | null) => {
    await pool.query(`INSERT INTO rp_sends(flow_id, lead_id, channel, to_addr, body, status, error) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [flowId, info.f.lead_id ?? null, o.channel, to, body, status, error]);
    await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('prospect',$1,'rp_site_sent','owner',$2)`, [String(info.f.prospect_id), JSON.stringify({ channel: o.channel, status })]).catch(() => {});
    return status === "sent" ? { ok: true as const } : { ok: false as const, error: error ?? status };
  };
  if (o.channel === "email") {
    const to = o.to.trim().toLowerCase();
    if (!emailOk(to)) return { ok: false, error: "That email address doesn't look right." };
    if ((await pool.query(`SELECT 1 FROM suppressions WHERE address = $1 AND channel IN ('email','all')`, [to])).rowCount) return log(to, m.email, "blocked", "This address asked not to be emailed.");
    const from = process.env.READYPIN_FROM;
    if (!from) return log(to, m.email, "failed", "Readypin's sending address isn't set (READYPIN_FROM).");
    const { rpEmail } = await import("./start.js");
    try {
      const send = deps.email ?? (async (x) => (await import("../leads/email.js")).sendEmail(x as any));
      await send({ to, subject: m.subject, ...rpEmail(m.email), from, ...(process.env.READYPIN_REPLY_TO ? { replyTo: process.env.READYPIN_REPLY_TO } : {}) });
      return log(to, m.email, "sent", null);
    } catch (e) { return log(to, m.email, "failed", (e instanceof Error ? e.message : String(e)).slice(0, 300)); }
  }
  const d = digits(o.to);
  if (d.length !== 10) return { ok: false, error: "Add a 10-digit phone number." };
  const to = `+1${d}`;
  if (!o.asked) return { ok: false, error: "Tick that they asked us to text this number. Without that we can't text them." };
  if ((await pool.query(`SELECT 1 FROM suppressions WHERE address = $1 AND channel IN ('sms','all')`, [to])).rowCount) return log(to, m.sms, "blocked", "This number replied STOP.");
  const from = process.env.READYPIN_SMS_FROM;
  if (!from) return log(to, m.sms, "failed", "Texting isn't set up yet: Readypin needs its own number (READYPIN_SMS_FROM). Send it by email, or copy the link.");
  try {
    const cur = (await pool.query(`SELECT sms_state FROM prospects WHERE id = $1`, [info.f.prospect_id])).rows[0]?.sms_state;
    // Proof: when they gave this number in an email reply, keep their words with the consent record.
    const said = info.f.lead_id ? (await pool.query(`SELECT id, body, created_at FROM rp_replies WHERE lead_id = $1 AND kind = 'reply' AND regexp_replace(coalesce(body,''), '\\D', '', 'g') LIKE '%' || $2 || '%' ORDER BY id DESC LIMIT 1`, [info.f.lead_id, d])).rows[0] : null;
    const wording = said ? `${SMS_ASKED} Their email reply #${said.id} (${new Date(said.created_at).toISOString()}): "${String(said.body).slice(0, 600)}"` : SMS_ASKED;
    if (cur !== "granted") await (await import("../outreach/consent.js")).grantSms(pool as any, info.f.prospect_id, d, wording, said ? "readypin_email_reply" : "readypin_send");
    await (deps.sms ?? (async (t, b, f) => (await import("../sms/twilio.js")).sendSms(t, b, f)))(to, m.sms, from);
    return log(to, m.sms, "sent", null);
  } catch (e) { return log(to, m.sms, "failed", (e instanceof Error ? e.message : String(e)).slice(0, 300)); }
}
