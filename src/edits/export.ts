import type pg from "pg";

/**
 * "Take your website with you": one self-contained HTML file of the customer's live site
 * (images embedded), that works on any web host. Forms become email links to their lead address,
 * since our lead service stops when they leave.
 */
export async function exportSite(pool: pg.Pool, customerId: number) {
  const c = (await pool.query(`SELECT c.prospect_id, COALESCE(c.lead_email, c.email) AS email, p.business_name FROM customers c JOIN prospects p ON p.id = c.prospect_id WHERE c.id = $1`, [customerId])).rows[0];
  if (!c) return null;
  const pv = (await pool.query(`SELECT pv.token, pv.brief, v.config FROM previews pv JOIN prospects p ON p.id = pv.prospect_id JOIN niche_versions v ON v.id = p.niche_version_id
    WHERE pv.prospect_id = $1 AND (SELECT verdict FROM reviews WHERE preview_id = pv.id ORDER BY id DESC LIMIT 1) = 'approved' ORDER BY pv.version DESC LIMIT 1`, [c.prospect_id])).rows[0];
  if (!pv) return null;
  const { renderRidge } = await import("../build/render.js");
  const { BuildBrief } = await import("../build/brief.js");
  const { NicheConfig } = await import("../niches/schema.js");
  const cfg = NicheConfig.parse(pv.config);
  const style = (await pool.query(`SELECT (site_overrides->>'style')::int AS s FROM prospects WHERE id = $1`, [c.prospect_id])).rows[0]?.s ?? undefined;
  let html = renderRidge(BuildBrief.parse(pv.brief), cfg.brand, { purchaseUrl: "#", niche: cfg.niche, leadUrl: "/l/export", style, look: await (await import("../build/looks.js")).lookFor(pool, c.prospect_id) });
  html = toPortable(html, c.email ?? "");
  // Embed images so the file has no dependency on our servers.
  const srcs = [...new Set([...html.matchAll(/<img[^>]+src="(https?:[^"]+)"/g)].map((m) => m[1]!.replace(/&amp;/g, "&")))].slice(0, 60);
  for (const src of srcs) {
    try {
      const r = await fetch(src, { signal: AbortSignal.timeout(15000) });
      if (!r.ok) continue;
      const type = (r.headers.get("content-type") ?? "image/jpeg").split(";")[0]!;
      if (!/^image\//.test(type)) continue;
      const b64 = Buffer.from(await r.arrayBuffer()).toString("base64");
      html = html.split(src.replace(/&/g, "&amp;")).join(`data:${type};base64,${b64}`).split(src).join(`data:${type};base64,${b64}`);
    } catch { /* keep the remote link */ }
  }
  const name = String(c.business_name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "website";
  return { filename: `${name}-website.html`, html };
}

/** Strip our live-only pieces: lead posting, visit counter, owner login link. Pure, tested. */
export function toPortable(html: string, email: string) {
  return html
    .replace(/ data-lead="[^"]*"/g, email ? ` action="mailto:${email}" method="post" enctype="text/plain"` : "")
    .replace(/<script>\(function\(\)\{var u=[\s\S]*?<\/script>/, "")                              // visit/tap counter
    .replace(/<script>\(function\(\)\{var t=Date\.now\(\);[\s\S]*?<\/script>/, "")                // JSON form sender
    .replace(/<a class="owner"[^>]*>Owner login<\/a>/, "")
    .replace(/ srcset="[^"]*"/g, "");
}
