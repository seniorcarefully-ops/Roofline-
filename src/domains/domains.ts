import type pg from "pg";

/**
 * Customer domains, served by our Render web service as custom domains.
 * Render issues the HTTPS certificate once the customer's DNS points at us.
 * Needs RENDER_API_KEY and RENDER_SERVICE_ID on the server.
 */
const SERVICE = () => process.env.RENDER_SERVICE_ID ?? "srv-dbuui156e07s73enuvk0";
export const RENDER_TARGET = "roofline-56l1.onrender.com";          // CNAME target for www / subdomains
export const RENDER_APEX_IP = process.env.RENDER_APEX_IP ?? "216.24.57.1"; // Render's apex A record (confirm on first live customer)

async function render(method: "GET" | "POST" | "DELETE", path: string, body?: unknown) {
  const headers: Record<string, string> = { Accept: "application/json", "Content-Type": "application/json" };
  if (process.env.RENDER_API_KEY) headers.Authorization = `Bearer ${process.env.RENDER_API_KEY}`;
  const r = await fetch(`https://api.render.com/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const d: any = r.status === 204 ? {} : await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Render ${r.status}: ${d?.message ?? JSON.stringify(d).slice(0, 160)}`);
  return d;
}

/** "https://WWW.Acme-Roofing.com/about" -> "acme-roofing.com". Returns null if it isn't a plausible domain. Pure, tested. */
export function normalizeDomain(input: string): string | null {
  let s = String(input ?? "").trim().toLowerCase();
  s = s.replace(/^[a-z]+:\/\//, "").split(/[/?#]/)[0]!.replace(/:\d+$/, "").replace(/\.$/, "");
  s = s.replace(/^www\./, "");
  if (!/^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(s)) return null;
  if (/(^|\.)rooflinewebsites\.com$|onrender\.com$/.test(s)) return null;
  return s;
}

/** DNS records the customer adds at their registrar. */
export function dnsInstructions(domain: string) {
  return [
    { type: "A", host: "@", value: RENDER_APEX_IP, note: `For ${domain}` },
    { type: "CNAME", host: "www", value: RENDER_TARGET, note: `For www.${domain}` },
  ];
}

export async function connectDomain(pool: pg.Pool, customerId: number, input: string) {
  const domain = normalizeDomain(input);
  if (!domain) return { ok: false as const, error: "That doesn't look like a domain. Enter it like yourcompany.com." };
  const taken = await pool.query(`SELECT customer_id FROM customer_domains WHERE domain = $1 AND status <> 'removed'`, [domain]);
  if (taken.rowCount && Number(taken.rows[0].customer_id) !== customerId) return { ok: false as const, error: "That domain is already connected to another account." };
  let renderId: string | null = null;
  try {
    const created = await render("POST", `/services/${SERVICE()}/custom-domains`, { name: domain });
    renderId = (Array.isArray(created) ? created[0] : created)?.id ?? null;
  } catch (e) {
    if (!/already|exists/i.test(String(e))) {
      await pool.query(`INSERT INTO exceptions(subject_type, subject_id, reason) VALUES ('customer',$1,$2)`, [String(customerId), `connect ${domain}: ${String(e)}`.slice(0, 300)]).catch(() => {});
      console.error("connectDomain failed:", String(e));
      return { ok: false as const, error: "We couldn't add that domain right now. We've been notified." };
    }
  }
  await pool.query(`INSERT INTO customer_domains(customer_id, domain, render_id, status) VALUES ($1,$2,$3,'pending')
    ON CONFLICT (domain) DO UPDATE SET customer_id = EXCLUDED.customer_id, render_id = COALESCE(EXCLUDED.render_id, customer_domains.render_id), status = 'pending', last_error = NULL`,
    [customerId, domain, renderId]);
  return { ok: true as const, domain };
}

/** Ask Render to verify DNS; mark live and email the customer the first time it works. */
export async function checkDomain(pool: pg.Pool, domainId: number) {
  const d = (await pool.query(`SELECT cd.*, COALESCE(c.email, c.lead_email) AS email FROM customer_domains cd JOIN customers c ON c.id = cd.customer_id WHERE cd.id = $1`, [domainId])).rows[0];
  if (!d || d.status === "removed") return { status: "missing" };
  try {
    await render("POST", `/services/${SERVICE()}/custom-domains/${encodeURIComponent(d.render_id ?? d.domain)}/verify`).catch(() => {});
    const info = await render("GET", `/services/${SERVICE()}/custom-domains/${encodeURIComponent(d.render_id ?? d.domain)}`);
    const verified = (info.verificationStatus ?? info.customDomain?.verificationStatus) === "verified";
    if (!verified) { await pool.query(`UPDATE customer_domains SET last_error = 'waiting for DNS' WHERE id = $1`, [domainId]); return { status: "pending" }; }
    if (d.status !== "live") {
      await pool.query(`UPDATE customer_domains SET status = 'live', live_at = now(), last_error = NULL WHERE id = $1`, [domainId]);
      const test = (await pool.query(`SELECT 1 FROM customers c JOIN events e ON e.subject_type = 'prospect' AND e.subject_id = c.prospect_id::text AND e.track = 'e2e_test' WHERE c.id = $1`, [d.customer_id])).rowCount;
      if (d.email && !test) {
        const { sendEmail } = await import("../leads/email.js");
        await sendEmail({ to: d.email, from: "Roofline Websites <hello@mail.rooflinewebsites.com>", subject: `Your website is live at ${d.domain}`,
          text: `Good news: your new website is live at https://${d.domain}\n\nNew estimate requests go straight to your email, and you can see them all in your dashboard: https://rooflinewebsites.com/dashboard`,
          html: `<div style="font:16px/1.5 system-ui,sans-serif;color:#111827"><p>Good news: your new website is live at <a href="https://${d.domain}">${d.domain}</a>.</p><p>New estimate requests go straight to your email, and you can see them all in your <a href="https://rooflinewebsites.com/dashboard">dashboard</a>.</p></div>` }).catch(() => {});
      }
    }
    return { status: "live" };
  } catch (e) {
    await pool.query(`UPDATE customer_domains SET last_error = $2 WHERE id = $1`, [domainId, String(e).slice(0, 200)]);
    return { status: "error" };
  }
}

export async function checkPendingDomains(pool: pg.Pool) {
  const ids = (await pool.query(`SELECT id FROM customer_domains WHERE status = 'pending' AND created_at > now() - interval '30 days' ORDER BY id LIMIT 100`)).rows;
  const out: Record<string, number> = {};
  for (const r of ids) { const s = (await checkDomain(pool, Number(r.id))).status; out[s] = (out[s] ?? 0) + 1; }
  return out;
}

/** Which customer site does this Host header belong to? Null for our own hosts. */
export async function siteForHost(pool: pg.Pool, host: string | undefined): Promise<{ token: string; prospectId: number; test?: boolean } | null> {
  const h = String(host ?? "").toLowerCase().split(":")[0]!.replace(/^www\./, "");
  // Our own hosts. (Other *.rooflinewebsites.com subdomains are allowed, which lets us test end to end.)
  if (!h || /^rooflinewebsites\.com$|onrender\.com$|^localhost$|^127\.0\.0\.1$/.test(h)) return null;
  const r = (await pool.query(`SELECT c.prospect_id,
      EXISTS (SELECT 1 FROM events e WHERE e.subject_type = 'prospect' AND e.subject_id = c.prospect_id::text AND e.track = 'e2e_test') AS test,
      (SELECT pv.token FROM previews pv WHERE pv.prospect_id = c.prospect_id AND (SELECT verdict FROM reviews WHERE preview_id = pv.id ORDER BY id DESC LIMIT 1) = 'approved' ORDER BY pv.version DESC LIMIT 1) AS token
    FROM customer_domains cd JOIN customers c ON c.id = cd.customer_id WHERE cd.domain = $1 AND cd.status IN ('pending','live')`, [h])).rows[0];
  return r?.token ? { token: r.token, prospectId: Number(r.prospect_id), test: !!r.test } : null;
}
