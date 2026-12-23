/** Readypin cold email through Instantly. Deterministic gates, no model decides anything here.
 * - The wording below is a DRAFT until the owner approves this exact version in HQ (settings.readypin_email_approved = DRAFT_VERSION).
 * - Nothing queues while settings.readypin_outreach_paused is true (default). Only the owner unpauses.
 * - Only email-list leads checked against Google and not found there, never suppressed, never queued before.
 * - The campaign is created as a draft in Instantly; the owner activates it there.
 * - Build on reply (owner decision): the first email says the site is built and has no link; the site is built the moment
 *   they reply (anything but a stop), before any link is sent. A failed build alerts the owner. Replies land in the HQ inbox; no automatic answers. */
import type pg from "pg";
import { createHash } from "node:crypto";
import { instantlyApi as api } from "../outreach/instantly.js";

export const RP_CAMPAIGN = "Readypin · new businesses · main";
export const RP_SENDERS = ["micah@tryreadypin.com", "m@tryreadypin.com", "micah@getreadypin.com", "m@getreadypin.com"];
/** CAN-SPAM: the postal address lives in the signature and the opt-out is a plain sentence in the message. */
const SIG = `Micah\nReadypin · PO Box 2106, Woodinville, WA 98072`;
const OUT = `If it's not for you, just reply "no thanks" and I won't reach out again.`;

export function draft(v: "A" | "B", o: { first: string | null; business: string; recent?: boolean }) {
  const hi = o.first ? `Hi ${o.first},` : "Hi there,";
  if (v === "A") return { subject: `I made a website for ${o.business}`,
    body: `${hi}\n\n${o.recent ? `Congrats on starting ${o.business}. ` : ""}I went ahead and built you a website. It's done and ready to go.\n\nI also couldn't find you on Google Maps. I can set that up and keep it optimized for you, so people nearby find you when they search.\n\nIt's $0 until Google verifies you, then $99/month for both. Want me to send the site over? ${OUT}\n\n${SIG}` };
  return { subject: `website for ${o.business}?`,
    body: `${hi}\n\nI built ${o.business} a website. I also noticed you're not on Google Maps yet. I can set that up and keep it optimized for you. $0 until Google verifies you, then $99/month.\n\nShould I send the site to this email for your review, or is there a cell number I should text it to? ${OUT}\n\n${SIG}` };
}
export function followUp(o: { first: string | null; business: string }) {
  return `${o.first ? `Hi ${o.first},` : "Hi there,"}\n\nYour site for ${o.business} is still here if you want it. Want the link? And if the timing's off, no worries. A quick "no thanks" and I'll leave you be.\n\n${SIG}`;
}
/** Changes whenever any wording changes, so an old approval never covers new words. */
export const DRAFT_VERSION = createHash("sha256").update(JSON.stringify([draft("A", { first: "X", business: "Y" }), draft("B", { first: "X", business: "Y" }), followUp({ first: "X", business: "Y" })])).digest("hex").slice(0, 12);
export const variantFor = (id: number) => (id % 2 ? "A" : "B") as "A" | "B";

export async function emailState(pool: pg.Pool) {
  const s = (await pool.query(`SELECT readypin_outreach_paused AS paused, readypin_email_approved AS approved FROM settings`)).rows[0] ?? { paused: true, approved: null };
  return { paused: s.paused !== false, approved: s.approved === DRAFT_VERSION, approvedOld: !!s.approved && s.approved !== DRAFT_VERSION };
}

/** Leads that may be emailed now. */
export async function eligible(pool: pg.Pool, limit: number) {
  return (await pool.query(`SELECT l.* FROM rp_leads l WHERE l.list = 'email' AND l.email IS NOT NULL AND l.on_google = false AND l.google_checked_at IS NOT NULL
    AND l.queued_at IS NULL AND l.flow_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM suppressions s WHERE s.address = lower(l.email) AND s.channel IN ('email','all'))
    ORDER BY l.formed_on DESC NULLS LAST, l.id LIMIT $1`, [limit])).rows;
}

async function ensureCampaign(): Promise<string> {
  const found = await api("GET", `/api/v2/campaigns?search=${encodeURIComponent(RP_CAMPAIGN)}&limit=10`);
  const hit = (found.items ?? []).find((c: any) => c.name === RP_CAMPAIGN);
  const sequences = [{ steps: [
    { type: "email", delay: 4, variants: [{ subject: "{{subject}}", body: "{{body}}" }] },
    { type: "email", delay: 0, variants: [{ subject: "", body: "{{fu1}}" }] },
  ] }];
  if (hit) { if (hit.status === 0) await api("PATCH", `/api/v2/campaigns/${hit.id}`, { sequences }); return hit.id; }
  const c = await api("POST", "/api/v2/campaigns", { name: RP_CAMPAIGN,
    campaign_schedule: { schedules: [{ name: "Weekdays 9-5 local", timing: { from: "09:00", to: "17:00" }, days: { "1": true, "2": true, "3": true, "4": true, "5": true }, timezone: "America/Chicago" }] },
    sequences, email_list: RP_SENDERS, daily_limit: 60, stop_on_reply: true, stop_on_auto_reply: true,
    link_tracking: false, open_tracking: false, text_only: true, first_email_text_only: true, insert_unsubscribe_header: true, allow_risky_contacts: false });
  return c.id;
}

/** Push eligible leads to the Readypin campaign. Refuses unless approved and unpaused. */
export async function queueRpLeads(pool: pg.Pool, limit = 60, push: (campaign: string, lead: any) => Promise<unknown> = (c, l) => api("POST", "/api/v2/leads", { campaign: c, ...l })) {
  const st = await emailState(pool);
  if (st.paused) return { queued: 0, reason: "Readypin outreach is paused" };
  if (!st.approved) return { queued: 0, reason: "The Readypin email wording isn't approved" };
  const leads = await eligible(pool, limit);
  if (!leads.length) return { queued: 0, reason: "No eligible leads" };
  const campaign = await ensureCampaign();
  let queued = 0;
  for (const l of leads) {
    const v = variantFor(Number(l.id)), o = { first: l.first_name ?? null, business: l.business_name, recent: !!l.formed_on && Date.now() - new Date(l.formed_on).getTime() < 60 * 864e5 };
    const d = draft(v, o);
    await push(campaign, { email: l.email, first_name: l.first_name ?? "", company_name: l.business_name, skip_if_in_workspace: true,
      custom_variables: { subject: d.subject, body: d.body.replace(/\n/g, "<br>"), fu1: followUp(o).replace(/\n/g, "<br>"), variant: v } });
    await pool.query(`UPDATE rp_leads SET queued_at = now(), email_variant = $2 WHERE id = $1`, [l.id, v]);
    queued++;
  }
  return { queued, campaign };
}

const STOP = /^\s*(stop|unsubscribe|remove( me)?|take me off|no thanks?|not interested)\b/i;
const textOf = (e: any) => String(e?.body?.text ?? String(e?.body?.html ?? e?.content_preview ?? "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, ""))
  .split(/\n\s*On .+wrote:\s*\n|\n-{2,}\s*Original Message|\n>/)[0]!.trim();

/** Instantly webhook events for the Readypin campaign. Idempotent. Stop words and bounces suppress (deterministic). */
export async function rpInstantlyEvent(pool: pg.Pool, ev: any, fetchReply: (email: string) => Promise<any> = async (e) =>
  (await api("GET", `/api/v2/emails?lead=${encodeURIComponent(e)}&email_type=received&limit=1&sort_order=desc`)).items?.[0]) {
  const type = String(ev.event_type ?? ""), email = String(ev.lead_email ?? ev.email ?? "").toLowerCase();
  const key = `instantly:rp:${type}:${ev.email_id ?? ev.id ?? ""}:${email}:${ev.timestamp ?? ""}`;
  if (!(await pool.query(`INSERT INTO billing_events(stripe_event_id, type, created) VALUES ($1,$2,now()) ON CONFLICT DO NOTHING`, [key, type])).rowCount) return { duplicate: true };
  const lead = (await pool.query(`SELECT * FROM rp_leads WHERE lower(email) = $1 ORDER BY id DESC LIMIT 1`, [email])).rows[0];
  const suppress = (reason: string) => pool.query(`INSERT INTO suppressions(channel, address, reason) VALUES ('email', $1, $2) ON CONFLICT DO NOTHING`, [email, reason]);
  if (type === "email_sent") { if (lead) await pool.query(`UPDATE rp_leads SET emailed_at = coalesce(emailed_at, now()) WHERE id = $1`, [lead.id]); return { handled: type }; }
  if (type === "email_bounced" || type === "lead_unsubscribed") {
    await suppress(type === "email_bounced" ? "bounce" : "unsubscribe");
    await pool.query(`INSERT INTO rp_replies(lead_id, email, kind, status) VALUES ($1,$2,$3,'done')`, [lead?.id ?? null, email, type === "email_bounced" ? "bounce" : "unsubscribe"]);
    return { handled: type };
  }
  if (type !== "reply_received") return { ignored: type };
  const m = await fetchReply(email).catch(() => null);
  const body = (m ? textOf(m) : "") || String(ev.reply_text ?? "");
  const stop = STOP.test(body);
  if (stop) await suppress("asked to stop");
  await pool.query(`INSERT INTO rp_replies(lead_id, email, kind, subject, body, provider_id, eaccount, status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (provider_id) DO NOTHING`,
    [lead?.id ?? null, email, stop ? "stop" : "reply", m?.subject ?? null, body.slice(0, 8000), m?.id ?? null, m?.eaccount ?? null, stop ? "done" : "open"]);
  if (!stop) {
    const { notifyOwner } = await import("../leads/email.js");
    if (lead && !lead.flow_id) {
      try {
        const { asReadypin } = await import("../costs/meter.js");
        await asReadypin(async () => (await import("./send.js")).buildFor(pool, { leadId: lead.id, name: lead.business_name, phone: lead.phone ?? "", email: lead.email, category: lead.kind ?? undefined, town: lead.city ?? undefined }));
      } catch (e) {
        await notifyOwner(pool, `rp_build_fail_${lead.id}`, `URGENT: Readypin site build failed for ${lead.business_name}, who replied`,
          `${lead.business_name} replied, but their site didn't build (${String(e instanceof Error ? e.message : e).slice(0, 200)}). Build it from HQ → Outreach → Replies before sending a link.\n\nTheir reply: ${body.slice(0, 600)}`, { readypin: true }).catch(() => {});
      }
    }
    await notifyOwner(pool, `rp_reply_${m?.id ?? key}`, `Readypin: ${lead?.business_name ?? email} replied`,
      `${lead?.business_name ?? email} replied to the Readypin email:\n\n${body.slice(0, 800)}\n\nAnswer it in Readypin HQ → Outreach → Replies.`, { readypin: true }).catch(() => {});
  }
  return { reply: true, stop };
}

/** Owner answers from HQ: sends their own typed words as a reply in the same thread. */
export async function answerReply(pool: pg.Pool, id: number, text: string, send: (b: any) => Promise<unknown> = (b) => api("POST", "/api/v2/emails/reply", b)) {
  const r = (await pool.query(`SELECT * FROM rp_replies WHERE id = $1`, [id])).rows[0];
  if (!r || !text.trim()) return { ok: false, error: "Nothing to send." };
  if (!r.provider_id || !r.eaccount) return { ok: false, error: "This reply can't be answered from here. Answer it in Instantly." };
  if ((await pool.query(`SELECT 1 FROM suppressions WHERE address = $1 AND channel IN ('email','all')`, [r.email])).rowCount) return { ok: false, error: "This address asked not to be emailed." };
  const t = /PO Box 2106/.test(text) ? text.trim() : `${text.trim()}\n\n${SIG}`;
  await send({ eaccount: r.eaccount, reply_to_uuid: r.provider_id, subject: /^re:/i.test(r.subject ?? "") ? r.subject : `Re: ${r.subject ?? ""}`, body: { text: t, html: t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br/>") } });
  await pool.query(`UPDATE rp_replies SET status = 'done', answer = $2, done_at = now() WHERE id = $1`, [id, t]);
  return { ok: true };
}
export const openReplies = async (pool: pg.Pool) => (await pool.query(`SELECT r.*, l.business_name, l.first_name, l.flow_id FROM rp_replies r LEFT JOIN rp_leads l ON l.id = r.lead_id WHERE r.status = 'open' ORDER BY r.created_at DESC LIMIT 100`)).rows;
export const emailCounts = async (pool: pg.Pool) => (await pool.query(`SELECT (SELECT count(*)::int FROM rp_leads WHERE queued_at IS NOT NULL) queued, (SELECT count(*)::int FROM rp_leads WHERE emailed_at IS NOT NULL) sent,
  (SELECT count(*)::int FROM rp_replies WHERE kind = 'reply') replies, (SELECT count(*)::int FROM rp_replies WHERE kind IN ('stop','unsubscribe')) stops, (SELECT count(*)::int FROM rp_replies WHERE kind = 'bounce') bounces`)).rows[0];
