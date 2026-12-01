import { randomBytes } from "node:crypto";
import type pg from "pg";
import { APP_BASE_URL } from "../build/pipeline.js";

export type AssetKind = "photo" | "logo" | "team" | "gallery" | "hero" | "story";
export const LIMITS: Record<AssetKind, number> = { photo: 12, logo: 1, team: 8, gallery: 12, hero: 1, story: 1 };
export const MAX_PHOTOS = LIMITS.photo;
export const MAX_BYTES = 4_000_000;

/** Detect the real image type from its first bytes (never trust the browser's label). Pure, tested. */
export function sniffImage(buf: Buffer): "image/jpeg" | "image/png" | "image/webp" | null {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.length > 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return null;
}

export const assetUrl = (key: string) => `${APP_BASE_URL}/a/${key}`;
const clean = (s: unknown, max: number) => String(s ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);

/** caption: team = "Name|Role", gallery = short caption. */
export async function saveAsset(pool: pg.Pool, customerId: number, kind: AssetKind, dataB64: string, w?: number, h?: number, caption?: string) {
  const buf = Buffer.from(dataB64, "base64");
  if (!buf.length || buf.length > MAX_BYTES) return { ok: false as const, error: "Image is too large (max 4 MB)." };
  const mime = sniffImage(buf);
  if (!mime) return { ok: false as const, error: "Please upload a JPEG, PNG or WebP image." };
  if (kind === "logo" || kind === "hero" || kind === "story") {
    await pool.query(`DELETE FROM customer_assets WHERE customer_id = $1 AND kind = $2`, [customerId, kind]); // one at a time: the new one replaces it
  } else {
    const n = (await pool.query(`SELECT count(*)::int n FROM customer_assets WHERE customer_id = $1 AND kind = $2`, [customerId, kind])).rows[0].n;
    if (n >= LIMITS[kind]) return { ok: false as const, error: `You can keep up to ${LIMITS[kind]} of these. Remove one first.` };
  }
  let cap: string | null = null;
  if (kind === "team") {
    const [name, role] = String(caption ?? "").split("|");
    if (clean(name, 60).length < 2) return { ok: false as const, error: "Please add the person's name." };
    cap = `${clean(name, 60)}|${clean(role, 60)}`;
  } else if (kind === "gallery") cap = clean(caption, 100) || null;
  const key = randomBytes(12).toString("base64url");
  await pool.query(`INSERT INTO customer_assets(customer_id, kind, key, mime, bytes, width, height, caption) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [customerId, kind, key, mime, buf, w ?? null, h ?? null, cap]);
  return { ok: true as const, key };
}

export async function deleteAsset(pool: pg.Pool, customerId: number, key: string) {
  await pool.query(`DELETE FROM customer_assets WHERE customer_id = $1 AND key = $2`, [customerId, key]);
}

export type TextSection = "warranty" | "financing" | "certifications";

/** "Our story": only the customer's own facts, in their words (the model may tidy, never invent). */
export async function saveStory(pool: pg.Pool, customerId: number, title: string, text: string) {
  const c = (await pool.query(`SELECT prospect_id FROM customers WHERE id = $1`, [customerId])).rows[0];
  if (!c?.prospect_id) return;
  const p = (await pool.query(`SELECT site_overrides FROM prospects WHERE id = $1`, [c.prospect_id])).rows[0];
  const o = p?.site_overrides ?? {};
  const body = String(text ?? "").replace(/[<>]/g, "").trim().slice(0, 1500);
  const story = body ? { title: clean(title, 80) || "How we got started", text: body, photo: o.sections?.story?.photo ?? null } : null;
  await pool.query(`UPDATE prospects SET site_overrides = $2 WHERE id = $1`, [c.prospect_id, JSON.stringify({ ...o, sections: { ...(o.sections ?? {}), story } })]);
}

/** Save (or clear with empty text) one of the text sections. Certifications: one per line. */
export async function saveTextSection(pool: pg.Pool, customerId: number, type: TextSection, text: string) {
  const c = (await pool.query(`SELECT prospect_id FROM customers WHERE id = $1`, [customerId])).rows[0];
  if (!c?.prospect_id) return;
  const p = (await pool.query(`SELECT site_overrides FROM prospects WHERE id = $1`, [c.prospect_id])).rows[0];
  const o = p?.site_overrides ?? {};
  const sections = { ...(o.sections ?? {}) };
  if (type === "certifications") sections.certifications = String(text ?? "").split(/\n|,/).map((x) => clean(x, 60)).filter((x) => x.length >= 2).slice(0, 8);
  else sections[type] = clean(text, 400) || null;
  await pool.query(`UPDATE prospects SET site_overrides = $2 WHERE id = $1`, [c.prospect_id, JSON.stringify({ ...o, sections })]);
}

/** Put the customer's uploads and sections into their site overrides and rebuild (reviewer must approve). */
export async function applyAssetsToSite(pool: pg.Pool, customerId: number) {
  const c = (await pool.query(`SELECT prospect_id FROM customers WHERE id = $1`, [customerId])).rows[0];
  if (!c?.prospect_id) return { status: "no_site" };
  const assets = (await pool.query(`SELECT kind, key, caption FROM customer_assets WHERE customer_id = $1 ORDER BY created_at`, [customerId])).rows;
  const photos = assets.filter((a) => a.kind === "photo").map((a) => assetUrl(a.key));
  const logo = assets.find((a) => a.kind === "logo");
  const team = assets.filter((a) => a.kind === "team").map((a) => { const [name, role] = String(a.caption ?? "").split("|"); return { name: name ?? "", role: role ?? "", photo: assetUrl(a.key) }; });
  const gallery = assets.filter((a) => a.kind === "gallery").map((a) => ({ photo: assetUrl(a.key), caption: a.caption ?? "" }));
  const p = (await pool.query(`SELECT site_overrides FROM prospects WHERE id = $1`, [c.prospect_id])).rows[0];
  const before = p?.site_overrides ?? {};
  const hero = assets.find((a) => a.kind === "hero"), storyImg = assets.find((a) => a.kind === "story");
  const story = before.sections?.story ? { ...before.sections.story, photo: storyImg ? assetUrl(storyImg.key) : null } : null;
  const next = { ...before, photos, heroPhoto: hero ? assetUrl(hero.key) : null, logo: logo ? assetUrl(logo.key) : null, sections: { ...(before.sections ?? {}), team, gallery, story } };
  await pool.query(`UPDATE prospects SET site_overrides = $2, website_state = 'none', revision_count = 0 WHERE id = $1`, [c.prospect_id, JSON.stringify(next)]);
  await pool.query(`INSERT INTO events(subject_type, subject_id, track, to_state, actor, detail) VALUES ('prospect',$1,'website_state','none','customer_assets',$2)`,
    [String(c.prospect_id), { photos: photos.length, logo: !!logo, team: team.length, gallery: gallery.length }]);
  const { buildAndReview } = await import("../build/pipeline.js");
  const out: any = await buildAndReview(pool, Number(c.prospect_id)).catch((e) => ({ verdict: "error", error: String(e) }));
  if (out.verdict !== "approved") {
    await pool.query(`UPDATE prospects SET site_overrides = $2 WHERE id = $1`, [c.prospect_id, JSON.stringify(before)]);
    await pool.query(`INSERT INTO exceptions(subject_type, subject_id, reason) VALUES ('customer',$1,$2)`,
      [String(customerId), `site update not approved: ${JSON.stringify(out.checks?.filter((x: any) => !x.pass) ?? out.error).slice(0, 250)}`]);
    return { status: "escalated" };
  }
  return { status: "live" };
}
