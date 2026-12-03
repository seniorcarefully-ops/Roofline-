import type pg from "pg";
import { claude, CONVERSATION_MODEL } from "../ai/client.js";

/**
 * Free tune-up (promised in the cancel flow when "not enough leads"): within minutes, not 48 hours.
 * 1) The AI writes a short improvement request for the site, using only facts already on it;
 *    it goes through the normal editor (validated ops, rebuild, reviewer, Undo, email to the customer).
 * 2) A Google Business Profile email with tips specific to their numbers.
 */
const SCHEMA = { type: "object", additionalProperties: false, required: ["request", "summary"],
  properties: { request: { type: "string" }, summary: { type: "string" } } } as const;

export async function runTuneUp(pool: pg.Pool, customerId: number) {
  const c = (await pool.query(`SELECT c.id, c.prospect_id, COALESCE(c.lead_email, c.email) AS email, p.business_name, p.place_id, p.google_review_count, p.google_rating, v.config,
      (SELECT brief FROM previews WHERE prospect_id = p.id ORDER BY version DESC LIMIT 1) AS brief
    FROM customers c JOIN prospects p ON p.id = c.prospect_id JOIN niche_versions v ON v.id = p.niche_version_id WHERE c.id = $1`, [customerId])).rows[0];
  if (!c?.brief) return { status: "no_site" };
  const d = await tuneUpRequest(pool, c);
  if (!d) return { status: "refused" };
  const r = await pool.query(`INSERT INTO change_requests(customer_id, body) VALUES ($1,$2) RETURNING id`, [customerId, `Free tune-up: ${String(d.request).slice(0, 2500)}`]);
  const { processChangeRequest } = await import("./editor.js");
  const out = await processChangeRequest(pool, Number(r.rows[0].id), String(d.request), "Free tune-up done: ").catch((e) => ({ status: "error", note: String(e) }));

  // Google profile tips, based on their real numbers.
  if (c.email) {
    const tips = [
      c.place_id ? null : "Set up your free Google Business Profile (your dashboard has a 10-minute guide). It's how you show up on Google Maps.",
      (c.google_review_count ?? 0) < 50 ? `You have ${c.google_review_count ?? 0} Google reviews. Ask your last 10 customers for one; a short personal text works best.` : null,
      "Add 5-10 recent job photos to your Google profile. Profiles with photos get noticeably more calls.",
      "Make sure your Google profile lists every service you offer and every town you serve, and links to your website.",
      "Post a quick update (a finished job, a seasonal tip) once a week. Google shows active profiles more often.",
      "Reply to every review, good or bad, within a few days.",
    ].filter(Boolean) as string[];
    const { sendEmail } = await import("../leads/email.js");
    await sendEmail({ to: c.email, from: "Roofline Websites <hello@mail.rooflinewebsites.com>", subject: "Your free tune-up: more calls from Google",
      text: `Here's your free tune-up.\n\nYour website: ${out.status === "done" ? "we improved your wording to turn more visitors into calls. You'll see it live now, and you can undo it from your dashboard." : "we're working on your wording improvements and will email you when they're live."}\n\nYour Google profile (this is where most calls start):\n${tips.map((t) => `• ${t}`).join("\n")}\n\nQuestions? Ask anytime in your dashboard: https://rooflinewebsites.com/dashboard`,
      html: `<div style="font:16px/1.55 system-ui,sans-serif;color:#111827;max-width:560px"><h2 style="margin:0 0 10px">Your free tune-up</h2><p><b>Your website:</b> ${out.status === "done" ? "we improved your wording to turn more visitors into calls. It's live now, and you can undo it from your dashboard." : "we're working on your wording improvements and will email you when they're live."}</p><p><b>Your Google profile</b> (this is where most calls start):</p><ul>${tips.map((t) => `<li style="margin-bottom:6px">${t.replace(/</g, "&lt;")}</li>`).join("")}</ul><p><a href="https://rooflinewebsites.com/dashboard">Open your dashboard</a></p></div>` }).catch(() => {});
  }
  return { status: out.status, summary: d.summary };
}

/** The AI's improvement request for a site (also used by the dry run). c = prospect row with brief + config. */
export async function tuneUpRequest(pool: pg.Pool, c: any): Promise<{ request: string; summary: string } | null> {
  const { siteLayout } = await import("./editor.js");
  const layout = siteLayout(c.brief, c.config);
  const stats = (await pool.query(`SELECT COALESCE(sum(visits),0)::int v, COALESCE(sum(calls),0)::int k FROM site_stats WHERE prospect_id = $1 AND day > current_date - 30`, [c.prospect_id])).rows[0];
  const msg = await claude.messages.create({
    model: CONVERSATION_MODEL, max_tokens: 1500, output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
    system: `You are improving a local ${c.config?.niche ?? "home services"} company's website so more visitors call or request an estimate. Write ONE change request (plain English, like the owner would type it) with 3-5 concrete wording improvements: a more specific headline, a warmer and clearer intro, clearer section titles, a helpful FAQ answer. Use ONLY facts already present in the site data below (services, towns, highlights, reviews). Never invent years, prices or awards. Do NOT mention licenses, insurance, bonding, warranties, guarantees or 24/7/emergency service at all, even if the site data mentions them (those claims need a person to check). Don't change the phone, hours or services list. summary: one friendly sentence to the owner about what you improved.`,
    messages: [{ role: "user", content: `<site>${JSON.stringify({ business: c.business_name, services: c.brief.services, serviceArea: c.brief.serviceArea, highlights: c.brief.facts?.highlights ?? [], rating: c.google_rating, reviews: c.google_review_count, text: layout.text, last30days: { visitors: stats.v, callTaps: stats.k } })}</site>` }],
  } as any);
  if ((msg as any).stop_reason === "refusal") return null;
  return JSON.parse(msg.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join(""));
}

/** Dry run on a preview token: what would the tune-up ask for, and how would the editor apply it? Changes nothing. */
export async function tuneUpDryRun(pool: pg.Pool, token: string) {
  const c = (await pool.query(`SELECT p.id AS prospect_id, p.business_name, p.google_review_count, p.google_rating, v.config, pv.brief
    FROM previews pv JOIN prospects p ON p.id = pv.prospect_id JOIN niche_versions v ON v.id = p.niche_version_id WHERE pv.token = $1`, [token])).rows[0];
  const d = await tuneUpRequest(pool, c);
  if (!d) return null;
  const { interpretForToken } = await import("./editor.js");
  return { request: d.request, summary: d.summary, editor: await interpretForToken(pool, token, d.request) };
}
