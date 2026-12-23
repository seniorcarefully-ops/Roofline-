/** Readypin support inbox. Every customer email, change request and cancellation lands here and stays open until the owner marks it done.
 * Deterministic: nothing is answered or closed automatically. Open items older than a day are re-sent to the owner once a day. */
import type pg from "pg";

export type SupportKind = "email" | "change" | "cancel" | "sms";

export async function addSupport(pool: pg.Pool, s: { kind: SupportKind; prospectId?: number | null; from?: string | null; subject?: string | null; body: string }) {
  const body = s.body.trim().slice(0, 5000) || "(empty message)";
  const id = (await pool.query(`INSERT INTO rp_support(kind, prospect_id, from_addr, subject, body) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
    [s.kind, s.prospectId ?? null, s.from ?? null, s.subject?.slice(0, 300) ?? null, body])).rows[0].id as number;
  return id;
}

export async function openSupport(pool: pg.Pool) {
  return (await pool.query(`SELECT s.*, p.business_name FROM rp_support s LEFT JOIN prospects p ON p.id = s.prospect_id WHERE s.done_at IS NULL ORDER BY s.created_at`).catch(() => ({ rows: [] }))).rows;
}

export async function recentDone(pool: pg.Pool, limit = 5) {
  return (await pool.query(`SELECT s.*, p.business_name FROM rp_support s LEFT JOIN prospects p ON p.id = s.prospect_id WHERE s.done_at IS NOT NULL ORDER BY s.done_at DESC LIMIT $1`, [limit]).catch(() => ({ rows: [] }))).rows;
}

export async function markDone(pool: pg.Pool, id: number, note?: string) {
  const r = await pool.query(`UPDATE rp_support SET done_at = now(), done_note = $2 WHERE id = $1 AND done_at IS NULL`, [id, note?.trim().slice(0, 500) || null]);
  return (r.rowCount ?? 0) > 0;
}

/** Hourly: anything open for more than a day is re-sent to the owner (notifyOwner keeps it to once a day). */
export async function supportReminders(pool: pg.Pool) {
  const late = (await pool.query(`SELECT s.id, s.kind, s.created_at, coalesce(p.business_name, s.from_addr, 'unknown') AS who FROM rp_support s LEFT JOIN prospects p ON p.id = s.prospect_id
    WHERE s.done_at IS NULL AND s.created_at < now() - interval '1 day' ORDER BY s.created_at`)).rows;
  if (!late.length) return 0;
  const { notifyOwner } = await import("../leads/email.js");
  await notifyOwner(pool, "rp_support_overdue", `${late.length} Readypin support item${late.length === 1 ? "" : "s"} waiting over a day`,
    late.map((s: any) => `- ${s.who} (${s.kind}), since ${new Date(s.created_at).toDateString()}`).join("\n") + `\n\nOpen Readypin HQ: https://readypin.co/owner#support`, { readypin: true });
  return late.length;
}
