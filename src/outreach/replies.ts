import type pg from "pg";
import { decide } from "../ai/assistant.js";
import { NicheConfig } from "../niches/schema.js";
import { grantSms } from "./consent.js";
import { transition } from "../state.js";
import { APP_BASE_URL, previewUrlFor } from "../build/pipeline.js";
import { unsubscribeByToken } from "./unsubscribe.js";

async function api<T = any>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (process.env.INSTANTLY_API_KEY) headers.Authorization = `Bearer ${process.env.INSTANTLY_API_KEY}`;
  const r = await fetch(`https://api.instantly.ai${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const d: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Instantly ${r.status} ${path}: ${d?.message ?? ""}`);
  return d as T;
}

const textOf = (e: any) => (e?.body?.text ?? String(e?.body?.html ?? e?.content_preview ?? "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, ""))
  // Drop the quoted thread below the reply.
  .split(/\n\s*On .+wrote:\s*\n|\n-{2,}\s*Original Message|\n>/)[0]!.trim();

/** Webhook events from Instantly. Idempotent per event. */
export async function handleInstantlyEvent(pool: pg.Pool, ev: any) {
  const type = ev.event_type as string;
  if (/^readypin/i.test(String(ev.campaign_name ?? ""))) return (await import("../readypin/coldemail.js")).rpInstantlyEvent(pool, ev);
  const leadEmail = String(ev.lead_email ?? ev.email ?? "").toLowerCase();
  const key = `instantly:${type}:${ev.email_id ?? ev.id ?? ""}:${leadEmail}:${ev.timestamp ?? ""}`;
  if (!(await pool.query(`SELECT 1 FROM prospects WHERE lower(contact_email) = $1`, [leadEmail])).rowCount
    && (await pool.query(`SELECT 1 FROM rp_leads WHERE lower(email) = $1 AND queued_at IS NOT NULL`, [leadEmail])).rowCount) return (await import("../readypin/coldemail.js")).rpInstantlyEvent(pool, ev);
  const fresh = await pool.query(`INSERT INTO billing_events(stripe_event_id, type, created) VALUES ($1,$2,now()) ON CONFLICT DO NOTHING`, [key, type]);
  if (!fresh.rowCount) return { duplicate: true };
  const p = (await pool.query(`SELECT * FROM prospects WHERE lower(contact_email) = $1 ORDER BY id DESC LIMIT 1`, [leadEmail])).rows[0];
  await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('prospect',$1,'instantly','instantly',$2)`,
    [String(p?.id ?? "unknown"), { type, lead: leadEmail }]);
  if (!p) return { unknownLead: true };

  if (type === "email_sent") {
    if (p.website_state === "ready_to_send") await transition(pool, p.id, "website_state", "sent", "instantly");
    if (p.prospect_state === "qualified") await transition(pool, p.id, "prospect_state", "contacted", "instantly");
    await pool.query(`UPDATE messages SET status = 'sent' WHERE idempotency_key = $1`, [`initial_email:${p.id}`]);
  } else if (type === "email_bounced") {
    await pool.query(`INSERT INTO suppressions(channel, address, reason) VALUES ('email', lower($1), 'bounce') ON CONFLICT DO NOTHING`, [leadEmail]);
    await pool.query(`UPDATE prospects SET contact_verified = false, email_state = 'suppressed' WHERE id = $1`, [p.id]);
  } else if (type === "lead_unsubscribed") {
    await unsubscribeByToken(pool, p.unsub_token, "instantly");
  } else if (type === "reply_received") {
    return handleReply(pool, p, ev);
  }
  return { handled: type };
}

async function handleReply(pool: pg.Pool, p: any, ev: any) {
  // Fetch the actual received email (the webhook payload shape is not relied on for content).
  const list = await api("GET", `/api/v2/emails?lead=${encodeURIComponent(p.contact_email)}&email_type=received&limit=1&sort_order=desc`);
  const email = list.items?.[0];
  if (!email) throw new Error("reply email not found");
  const text = textOf(email) || String(ev.reply_text ?? "");
  await pool.query(`INSERT INTO messages(prospect_id, channel, direction, idempotency_key, provider_id, status, body, meta)
    VALUES ($1,'email','inbound',$2,$2,'received',$3,$4) ON CONFLICT (idempotency_key) DO NOTHING`,
    [p.id, `email_in:${email.id}`, text, JSON.stringify({ subject: email.subject, eaccount: email.eaccount })]);

  const cfg = NicheConfig.parse((await pool.query(`SELECT config FROM niche_versions WHERE id = $1`, [p.niche_version_id])).rows[0].config);
  // A preview built before the last price change is treated as missing, so it is rebuilt before the link goes out.
  const { PRICES_SINCE } = await import("../billing/catalog.js");
  const pv = (await pool.query(`SELECT token FROM previews WHERE prospect_id = $1 AND created_at >= $2 ORDER BY version DESC LIMIT 1`, [p.id, PRICES_SINCE])).rows[0];
  const history = (await pool.query(`SELECT direction, body FROM messages WHERE prospect_id = $1 AND channel = 'email' AND idempotency_key <> $2 ORDER BY id`, [p.id, `email_in:${email.id}`])).rows
    .map((m) => ({ from: m.direction === "outbound" ? "us" as const : "them" as const, text: m.body }));
  // Cost guard: at most 8 AI replies per prospect per day. Beyond that, a person looks at it.
  const today = (await pool.query(`SELECT count(*)::int n FROM events WHERE subject_type='prospect' AND subject_id=$1 AND track='reply_decision' AND created_at > now() - interval '1 day'`, [String(p.id)])).rows[0].n;
  if (today >= 8) {
    await pool.query(`INSERT INTO exceptions(subject_type, subject_id, reason) VALUES ('prospect',$1,'reply cap reached (8/day): AI paused for this conversation')`, [String(p.id)]);
    return { intent: "capped", replied: false, escalated: true };
  }
  let d = await decide({
    channel: "email", text, brand: cfg.brand, niche: cfg.niche, company: p.business_name, firstName: p.contact_first_name,
    previewUrl: pv ? previewUrlFor(pv.token) : null, optInUrl: pv ? `${APP_BASE_URL}/s/${pv.token}` : null,
    smsPermission: p.sms_state === "granted", smsLive: !!process.env.TWILIO_FROM_NUMBER, history, today: new Date().toISOString().slice(0, 10),
  });
  // Two-step test, version Q (owner 2026-12-09): their first reply (anything but a "no") gets the locked follow-up,
  // only after their site is built and approved, so "It's ready now" is always true.
  const init = (await pool.query(`SELECT meta FROM messages WHERE idempotency_key = $1`, [`initial_email:${p.id}`])).rows[0]?.meta ?? {};
  const qDone = (await pool.query(`SELECT 1 FROM events WHERE subject_type='prospect' AND subject_id=$1 AND track='q_reply'`, [String(p.id)])).rowCount;
  if (init.variant === "Q" && !qDone && !["unsubscribe", "not_interested", "wrong_person"].includes(d.intent) && Array.isArray(init.findings) && init.findings.length >= 2) {
    let ok = !!pv;
    if (!ok) {
      const { buildWithRetry } = await import("../edits/editor.js");
      await pool.query(`UPDATE prospects SET prospect_state = 'qualified' WHERE id = $1 AND prospect_state = 'discovered'`, [p.id]);
      const built: any = await buildWithRetry(pool, Number(p.id), 2);
      ok = !!(await pool.query(`SELECT 1 FROM previews pv WHERE pv.prospect_id = $1 AND (SELECT verdict FROM reviews WHERE preview_id = pv.id ORDER BY id DESC LIMIT 1) = 'approved'`, [p.id])).rowCount;
      if (!ok) {
        const { notifyOwner } = await import("../leads/email.js");
        await notifyOwner(pool, `build_fail_${p.id}`, `URGENT: site build failed for a prospect who replied (${p.business_name})`,
          `${p.business_name} replied to the "Quick question" email, but their site build didn't pass review (${String(built?.verdict ?? "")} ${String(built?.error ?? "").slice(0, 200)}).\nTheir reply: ${String(text).slice(0, 600)}\n\nNo reply was sent. Please look at it.`).catch(() => {});
        return { intent: d.intent, replied: false, escalated: true };
      }
    }
    const { renderQReply } = await import("./template.js");
    const { PERSONA } = await import("../server/home.js");
    const reply = renderQReply({ findings: init.findings, senderName: PERSONA.first });
    await api("POST", "/api/v2/emails/reply", { eaccount: email.eaccount, reply_to_uuid: email.id,
      subject: /^re:/i.test(email.subject ?? "") ? email.subject : `Re: ${email.subject ?? ""}`, body: { text: reply, html: reply.replace(/\n/g, "<br/>") } });
    await pool.query(`INSERT INTO messages(prospect_id, channel, direction, idempotency_key, status, body, meta) VALUES ($1,'email','outbound',$2,'sent',$3,$4)
      ON CONFLICT (idempotency_key) DO NOTHING`, [p.id, `email_reply:${email.id}`, reply, JSON.stringify({ intent: d.intent, variant: "Q", step: 2 })]);
    await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('prospect',$1,'q_reply','assistant',$2)`, [String(p.id), { intent: d.intent }]);
    if (p.prospect_state === "contacted") await transition(pool, p.id, "prospect_state", "interested", "assistant");
    return { intent: d.intent, replied: true, escalated: false };
  }
  // Build-on-reply: they asked to see it and the site isn't built yet. Build it now (a few minutes), then answer with the link.
  const wantsSite = ["gave_phone_and_permission", "interested_no_phone", "question"].includes(d.intent);
  if (wantsSite && !pv) {
    const { buildWithRetry } = await import("../edits/editor.js");
    await pool.query(`UPDATE prospects SET prospect_state = 'qualified' WHERE id = $1 AND prospect_state = 'discovered'`, [p.id]);
    const built: any = await buildWithRetry(pool, Number(p.id), 2);
    const pv2 = (await pool.query(`SELECT pv.token FROM previews pv WHERE pv.prospect_id = $1 AND (SELECT verdict FROM reviews WHERE preview_id = pv.id ORDER BY id DESC LIMIT 1) = 'approved' ORDER BY pv.version DESC LIMIT 1`, [p.id])).rows[0];
    if (pv2) {
      d = await decide({
        channel: "email", text, brand: cfg.brand, niche: cfg.niche, company: p.business_name, firstName: p.contact_first_name,
        previewUrl: previewUrlFor(pv2.token), optInUrl: `${APP_BASE_URL}/s/${pv2.token}`,
        smsPermission: p.sms_state === "granted", smsLive: !!process.env.TWILIO_FROM_NUMBER, history, today: new Date().toISOString().slice(0, 10),
      });
    } else {
      const { notifyOwner } = await import("../leads/email.js");
      await notifyOwner(pool, `build_fail_${p.id}`, `URGENT: site build failed for an interested prospect (${p.business_name})`,
        `${p.business_name} replied wanting to see their site, but the build didn't pass review (${String(built?.verdict ?? "")} ${String(built?.error ?? "").slice(0, 200)}).\nTheir reply: ${String(text).slice(0, 600)}\n\nNo reply was sent. Please look at it.`).catch(() => {});
      return { intent: d.intent, replied: false, escalated: true };
    }
  }
  await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('prospect',$1,'reply_decision','assistant',$2)`,
    [String(p.id), { intent: d.intent, escalate: d.escalate, reason: d.reason, followUpAfter: d.followUpAfter }]);

  // Deterministic side effects, by intent.
  if (d.intent === "unsubscribe") { await unsubscribeByToken(pool, p.unsub_token, "reply"); return { intent: d.intent }; }
  if (d.intent === "gave_phone_and_permission" && d.phone) {
    await grantSms(pool, p.id, d.phone, text, `email_reply:${email.id}`).catch(() => {});
  }
  if (["gave_phone_and_permission", "interested_no_phone", "question"].includes(d.intent) && p.prospect_state === "contacted")
    await transition(pool, p.id, "prospect_state", "interested", "assistant");
  if (["not_interested", "wrong_person"].includes(d.intent) && ["contacted", "interested"].includes(p.prospect_state))
    await transition(pool, p.id, "prospect_state", "closed", "assistant", { intent: d.intent });
  if (d.escalate) {
    await pool.query(`INSERT INTO exceptions(subject_type, subject_id, reason) VALUES ('prospect',$1,$2)`, [String(p.id), `reply needs attention: ${d.reason}`]);
    const { notifyOwner } = await import("../leads/email.js");
    await notifyOwner(pool, `reply_attention_${p.id}`, `Reply needs you: ${p.business_name}`,
      `${p.business_name}${p.contact_first_name ? ` (${p.contact_first_name})` : ""} replied and the AI handed it to you.\nWhy: ${d.reason}\n\nTheir message:\n${String(text).slice(0, 1200)}\n\nReply from Instantly's inbox (Unibox) so it stays in the thread.`).catch(() => {});
  }

  if (d.reply) {
    // Owner decision 2026-12-03: disclose AI once per conversation, only where a state law requires it (first AI reply).
    const st = stateOf(p.address);
    const disclosed = (await pool.query(`SELECT 1 FROM messages WHERE prospect_id = $1 AND channel = 'email' AND direction = 'outbound' AND meta->>'ai_disclosed' = 'true' LIMIT 1`, [p.id])).rowCount;
    const disclose = mustDisclose(st) && !disclosed;
    if (disclose) d.reply = withAiDisclosure(d.reply);
    const body = d.reply.replace(/\n/g, "<br/>");
    await api("POST", "/api/v2/emails/reply", {
      eaccount: email.eaccount, reply_to_uuid: email.id,
      subject: /^re:/i.test(email.subject ?? "") ? email.subject : `Re: ${email.subject ?? ""}`, body: { text: d.reply, html: body },
    });
    await pool.query(`INSERT INTO messages(prospect_id, channel, direction, idempotency_key, status, body, meta) VALUES ($1,'email','outbound',$2,'sent',$3,$4)
      ON CONFLICT (idempotency_key) DO NOTHING`, [p.id, `email_reply:${email.id}`, d.reply, JSON.stringify({ intent: d.intent, ai_disclosed: disclose })]);
  }
  return { intent: d.intent, replied: !!d.reply, escalated: d.escalate };
}

export const AI_DISCLOSURE = "I'm Roofline's AI assistant, here to help quickly. A real person on our team steps in whenever you need one.";
/** States whose laws require telling people they're talking to AI (settings list; add states as laws change). */
export const DISCLOSE_STATES = (process.env.AI_DISCLOSE_STATES ?? "CA,CO,ME,UT").split(",").map((x) => x.trim().toUpperCase()).filter(Boolean);
export const mustDisclose = (state: string | null) => !!state && DISCLOSE_STATES.includes(state);
/** "123 Main St, Fresno, CA 93701, USA" -> "CA". Pure, tested. */
export function stateOf(address: string | null | undefined): string | null {
  const m = String(address ?? "").match(/,\s*([A-Z]{2})\s+\d{5}(?:-\d{4})?\b/);
  return m ? m[1]! : null;
}
/** Append the disclosure once, under the sign-off. Pure, tested. */
export function withAiDisclosure(reply: string) {
  const r = reply.trimEnd();
  return r.includes(AI_DISCLOSURE) ? r : `${r}\n\n${AI_DISCLOSURE}`;
}
