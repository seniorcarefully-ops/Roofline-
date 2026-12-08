import type pg from "pg";

/**
 * Owner request 2026-12-06: email the owner when a prospect opens their audit page or website preview.
 * Link scanners and chat-app previewers open links too, so known bots are ignored (they would be false alarms).
 * At most one email per prospect per page per day. Existing customers are skipped; owner end-to-end tests are labelled [TEST].
 */
export const BOT_UA = /bot|crawl|spider|preview|scanner|facebookexternalhit|slack|whatsapp|telegram|discord|skype|curl|wget|python|node-fetch|headless|lighthouse|proofpoint|mimecast|barracuda|safelinks|outlook-iOS-Android\/.*preview|google-read-aloud|apple.*mail.*fetch/i;

export function isBot(ua: string | undefined | null): boolean {
  const u = String(ua ?? "");
  if (!u || BOT_UA.test(u)) return true;
  // Automated browsers (Playwright's iPhone profile) claim iOS 15 with a much newer Safari version; real iPhones keep them in step.
  const os = u.match(/iPhone OS (\d+)_/), sv = u.match(/Version\/(\d+)/);
  return !!(os && sv && Number(sv[1]) - Number(os[1]) >= 4);
}

export async function notifyView(pool: pg.Pool, prospectId: number | string, kind: "audit" | "site", ua: string | undefined) {
  if (isBot(ua)) return { sent: false, reason: "bot" };
  const pid = String(prospectId);
  const p = (await pool.query(`SELECT p.business_name, p.phone, p.address, p.contact_first_name,
      EXISTS (SELECT 1 FROM events t WHERE t.track = 'e2e_test' AND t.subject_type = 'prospect' AND t.subject_id = $1) AS test,
      EXISTS (SELECT 1 FROM customers c WHERE c.prospect_id = p.id) AS customer,
      (SELECT count(*)::int FROM events e WHERE e.subject_type = 'prospect' AND e.subject_id = $1 AND e.track = $2) AS opens,
      (SELECT count(*)::int FROM messages m WHERE m.prospect_id = p.id AND m.channel = 'email' AND m.direction = 'inbound') AS replies
    FROM prospects p WHERE p.id = $3`, [pid, kind === "audit" ? "optin_view" : "preview_view", pid])).rows[0];
  if (!p || p.customer) return { sent: false, reason: "skipped" };
  const what = kind === "audit" ? "their website audit" : "their new website";
  const city = String(p.address ?? "").split(",").slice(-3, -2)[0]?.trim();
  const { notifyOwner } = await import("../leads/email.js");
  return notifyOwner(pool, `view_${kind}_${pid}`, `${p.test ? "[TEST] " : ""}${p.business_name} just opened ${what}`,
    `${p.business_name}${city ? ` (${city})` : ""} just opened ${what}.
${p.opens > 1 ? `They've opened it ${p.opens} times so far.` : "This is the first time."}${p.replies ? ` They've replied ${p.replies} time(s).` : ""}
${p.phone ? `Phone: ${p.phone}` : ""}

A good time to call while it's on their mind. Details: https://rooflinewebsites.com/owner#warm`);
}
