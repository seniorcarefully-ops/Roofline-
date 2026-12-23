/** Readypin cold calls. The owner logs each call's outcome; an interested call creates the sign-up and texts the link.
 * Deterministic: a text is sent only when the owner ticks that the person said yes on the call (recorded as consent with
 * that wording), the number isn't suppressed, and Readypin's own texting number is set (READYPIN_SMS_FROM). Otherwise
 * nothing is sent and the status says why. */
import type pg from "pg";

export type Outcome = "no_answer" | "voicemail" | "not_interested" | "call_back" | "interested";
export const OUTCOMES: [Outcome, string][] = [["no_answer", "No answer"], ["voicemail", "Left voicemail"], ["not_interested", "Not interested"], ["call_back", "Call back"], ["interested", "Interested"]];
export const CALL_CONSENT = "Said yes on a phone call with Readypin to getting a text with their new website and sign-up link. Logged by the caller.";
export const rpBase = () => process.env.READYPIN_BASE_URL ?? "https://readypin.co";
export const smsText = (name: string, link: string) => `Hi, it's Micah from Readypin. Here's the new website we made for ${name}, and your free Google setup: ${link} Reply STOP to opt out.`;

const digits10 = (s: string) => { const d = s.replace(/\D/g, ""); return d.length === 11 && d.startsWith("1") ? d.slice(1) : d.length === 10 ? d : ""; };

export async function logCall(pool: pg.Pool, c: { name: string; phone: string; placeId?: string | null; category?: string; town?: string; email?: string; outcome: Outcome; note?: string; leadId?: number | null; callbackAt?: string | null; saidYesToText?: boolean },
  send: (to: string, body: string, from: string) => Promise<unknown> = async (to, body, from) => (await import("../sms/twilio.js")).sendSms(to, body, from)) {
  const name = c.name.trim().slice(0, 120), phone = digits10(c.phone);
  if (!name) throw new Error("Add the business name.");
  if (!phone) throw new Error("Add a 10-digit phone number.");
  if (!OUTCOMES.some(([k]) => k === c.outcome)) throw new Error("Pick how the call went.");
  let prospectId: number | null = null, flowId: number | null = null, link: string | null = null;
  let sms: string | null = null, smsError: string | null = null;
  if (c.outcome === "interested") {
    const { flowFromCall } = await import("./intake.js");
    const f = await flowFromCall(pool, { name, phone, category: c.category, town: c.town, email: c.email, placeId: c.placeId || null });
    prospectId = f.prospect_id; flowId = f.id; link = `${rpBase()}/start/${f.token}`;
    const from = process.env.READYPIN_SMS_FROM;
    if (!c.saidYesToText) sms = "no_consent";
    else if (!from) sms = "not_set_up";
    else if ((await pool.query(`SELECT 1 FROM suppressions WHERE address = $1 AND channel IN ('sms','all')`, [`+1${phone}`])).rowCount) { sms = "failed"; smsError = "This number replied STOP."; }
    else {
      try {
        const { grantSms } = await import("../outreach/consent.js");
        const cur = (await pool.query(`SELECT sms_state FROM prospects WHERE id = $1`, [prospectId])).rows[0]?.sms_state;
        if (cur !== "granted") await grantSms(pool as any, prospectId, phone, CALL_CONSENT, "readypin_call");
        await send(`+1${phone}`, smsText(name, link), from);
        sms = "sent";
      } catch (e) { sms = "failed"; smsError = (e instanceof Error ? e.message : String(e)).slice(0, 300); }
    }
  }
  const id = (await pool.query(`INSERT INTO rp_calls(business_name, phone, place_id, outcome, note, callback_at, prospect_id, flow_id, sms_status, sms_error, lead_id)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    [name, phone, c.placeId || null, c.outcome, c.note?.trim().slice(0, 1000) || null, c.outcome === "call_back" && c.callbackAt ? new Date(c.callbackAt) : null, prospectId, flowId, sms, smsError, c.leadId || null])).rows[0].id as number;
  return { id, link, sms, smsError };
}

/** Calls to make again: the latest call per number was "call back" and it's due (or no time was set). */
export async function callbacks(pool: pg.Pool) {
  return (await pool.query(`SELECT * FROM (SELECT DISTINCT ON (phone) * FROM rp_calls WHERE lead_id IS NULL ORDER BY phone, created_at DESC) l
    WHERE outcome = 'call_back' ORDER BY coalesce(callback_at, created_at)`).catch(() => ({ rows: [] }))).rows;
}

/** Results of the calls since a date: outcomes, and what interested people did after the text. */
export async function callStats(pool: pg.Pool, days = 30) {
  const q = async (sql: string) => (await pool.query(sql, [days]).catch(() => ({ rows: [] }))).rows;
  const by: Record<string, number> = {};
  for (const r of await q(`SELECT outcome, count(*)::int n FROM rp_calls WHERE created_at > now() - make_interval(days => $1) GROUP BY outcome`)) by[r.outcome] = r.n;
  const f = (await q(`SELECT count(*)::int calls,
      count(*) FILTER (WHERE c.outcome = 'interested')::int interested,
      count(*) FILTER (WHERE c.sms_status = 'sent')::int texted,
      count(*) FILTER (WHERE EXISTS (SELECT 1 FROM events e WHERE e.subject_type = 'prospect' AND e.subject_id = c.prospect_id::text AND e.track = 'start_view' AND e.created_at > c.created_at))::int opened,
      count(*) FILTER (WHERE s.step IN ('details','card','verify','live'))::int picked,
      count(*) FILTER (WHERE s.card_saved_at IS NOT NULL)::int card,
      count(*) FILTER (WHERE s.step = 'live')::int live
    FROM rp_calls c LEFT JOIN start_flows s ON s.id = c.flow_id WHERE c.created_at > now() - make_interval(days => $1)`))[0] ?? {};
  return { by, funnel: f as Record<string, number> };
}

export async function recentCalls(pool: pg.Pool, limit = 40) {
  return (await pool.query(`SELECT c.*, s.step, s.card_saved_at, s.token,
      EXISTS (SELECT 1 FROM events e WHERE e.subject_type = 'prospect' AND e.subject_id = c.prospect_id::text AND e.track = 'start_view' AND e.created_at > c.created_at) AS opened
    FROM rp_calls c LEFT JOIN start_flows s ON s.id = c.flow_id ORDER BY c.created_at DESC LIMIT $1`, [limit]).catch(() => ({ rows: [] }))).rows;
}
