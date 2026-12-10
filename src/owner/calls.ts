import type pg from "pg";

/** Call outcomes the owner records from the call list. Deterministic effects; no model decides them. */
export const CALL_OUTCOMES = {
  no_answer: "No answer",
  voicemail: "Left voicemail",
  call_back: "Call back later",
  wants_site: "Yes, wants to see it",
  texted: "Texted the link",
  emailed: "Emailed the link",
  not_interested: "Not interested",
  wrong_number: "Wrong number",
  do_not_call: "Do not call",
} as const;
export type CallOutcome = keyof typeof CALL_OUTCOMES;
export const isOutcome = (s: unknown): s is CallOutcome => typeof s === "string" && s in CALL_OUTCOMES;

/** Outcomes that take a prospect off the call list for good. */
export const FINAL_OUTCOMES: CallOutcome[] = ["not_interested", "wrong_number", "do_not_call", "texted", "emailed"];

const e164 = (phone: string) => "+1" + phone.replace(/\D/g, "").slice(-10);

export async function logCall(pool: pg.Pool, prospectId: number, outcome: CallOutcome, opts: { note?: string; callbackAt?: string } = {}) {
  const p = (await pool.query(`SELECT id, phone FROM prospects WHERE id = $1`, [prospectId])).rows[0];
  if (!p) throw new Error("prospect not found");
  const cb = outcome === "call_back" && opts.callbackAt && !Number.isNaN(Date.parse(opts.callbackAt)) ? new Date(opts.callbackAt).toISOString() : null;
  await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('prospect', $1, 'call', 'owner', $2)`,
    [String(prospectId), JSON.stringify({ outcome, note: (opts.note ?? "").slice(0, 500) || undefined, callbackAt: cb ?? undefined })]);
  if (outcome === "do_not_call" && p.phone)
    await pool.query(`INSERT INTO suppressions(channel, address, reason) VALUES ('all', $1, 'do not call (owner call)') ON CONFLICT DO NOTHING`, [e164(p.phone)]);
  if (outcome === "texted" || outcome === "emailed")
    await pool.query(`UPDATE prospects SET prospect_state = 'interested' WHERE id = $1 AND prospect_state IN ('discovered','qualified','contacted')`, [prospectId]);
}

/** Owner tapped "Build site": queue a build for this prospect in the background. Failures alert the owner. */
export async function requestBuild(pool: pg.Pool, prospectId: number, run = true) {
  const p = (await pool.query(`SELECT id, business_name, website_state FROM prospects WHERE id = $1`, [prospectId])).rows[0];
  if (!p) throw new Error("prospect not found");
  if (["build_queued", "building", "reviewing"].includes(p.website_state)) return { started: false, reason: "already building" };
  await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('prospect', $1, 'call_build', 'owner', '{}')`, [String(prospectId)]);
  // No-website prospects have no audit; the owner's request qualifies them, as the nightly build does.
  await pool.query(`UPDATE prospects SET prospect_state = 'qualified' WHERE id = $1 AND prospect_state = 'discovered'`, [prospectId]);
  if (run) void (async () => {
    try {
      const { buildAndReview } = await import("../build/pipeline.js");
      const r: any = await buildAndReview(pool, prospectId);
      if (r.verdict !== "approved") throw new Error(`review verdict ${r.verdict}`);
    } catch (e) {
      const { notifyOwner } = await import("../leads/email.js");
      await notifyOwner(pool, `call_build_${prospectId}`, `Site build failed: ${p.business_name}`,
        `The site you asked for (${p.business_name}) did not pass. Nothing was sent. Reason: ${e instanceof Error ? e.message : String(e)}`).catch(() => {});
    }
  })();
  return { started: true };
}

/** Text the owner copies into their own phone after the prospect says yes. */
export function callText(first: string | null, business: string, url: string, owner = "Micah") {
  return `Hi${first ? " " + first : ""}, it's ${owner} from Roofline. Here's the site I built for ${business}: ${url}\nTake a look and text me back with any questions.`;
}
