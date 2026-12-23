/**
 * Readypin start flow (owner decision 2026-12-11).
 *   1. site     – pick one of 3 designs; "Try again" builds 3 entirely new ones.
 *   2. details  – mobile survey: confirm what we pulled, ask only what is missing, consent.
 *   3. card     – Stripe saves a card, $0 today.
 *   4. verify   – we create the Google profile; the owner completes Google's verification.
 *   5. live     – verification confirmed -> first $99 charge -> management starts.
 * Steps, consent, charges and retries are deterministic code. Nothing here simulates
 * a Google profile, a verification or a charge: unconfigured integrations report "waiting".
 */
import { randomBytes } from "node:crypto";
import type pg from "pg";
import type { Look } from "../build/looks.js";

export type Step = "site" | "details" | "card" | "verify" | "live" | "closed";
export const DESIGNS_PER_ROUND = 3;
export const ROUNDS_PER_DAY = 5;
export const CONSENT_TEXT =
  "I authorize Readypin to create and manage a Google Business Profile for my business using these details. " +
  "I stay the owner of the profile. Readypin is not affiliated with Google.";
export const CARD_TERMS =
  "$0 today. Your $99/month plan starts the day Google verifies your profile and you're live on Google Maps. Cancel anytime.";

// ---------- survey (pure) ----------
export type FieldKey = "business_name" | "category" | "phone" | "email" | "location_type" | "address" | "service_towns" | "hours" | "services" | "texts_ok";
export interface Field { key: FieldKey; label: string; ask: string; kind: "text" | "email" | "tel" | "choice" | "chips" | "hours" | "yesno"; required: boolean; choices?: string[]; help?: string }

export const FIELDS: Field[] = [
  { key: "business_name", label: "Business name", ask: "What's your business called?", kind: "text", required: true, help: "Exactly as customers should see it on Google." },
  { key: "category", label: "Type of business", ask: "What kind of business is it?", kind: "text", required: true, help: "For example: Nail salon, Mobile mechanic, Bakery." },
  { key: "phone", label: "Phone for customers", ask: "What number should customers call?", kind: "tel", required: true },
  { key: "email", label: "Email", ask: "What email should we use for updates?", kind: "email", required: true },
  { key: "location_type", label: "Where you serve customers", ask: "Do customers come to you?", kind: "choice", required: true,
    choices: ["Customers come to my location", "I go to my customers", "Both"] },
  { key: "address", label: "Business address", ask: "What's the address customers visit?", kind: "text", required: false, help: "Street, city, state and ZIP." },
  { key: "service_towns", label: "Towns you serve", ask: "Which towns do you serve?", kind: "text", required: false, help: "Separate with commas. Up to 20." },
  { key: "hours", label: "Hours", ask: "What are your hours?", kind: "hours", required: true },
  { key: "services", label: "Services", ask: "What do you offer?", kind: "chips", required: true, help: "Tap all that apply, or add your own." },
  { key: "texts_ok", label: "Text updates", ask: "Can we text you about your profile?", kind: "yesno", required: true, help: "Only about your setup and Google verification. Reply STOP anytime." },
];
export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

/** Which fields apply given the answers so far (address only for storefronts, towns only for service areas). Pure. */
export function activeFields(v: Record<string, string>): Field[] {
  const lt = v.location_type ?? "";
  return FIELDS.filter((f) => {
    if (f.key === "address") return lt !== "I go to my customers";
    if (f.key === "service_towns") return lt === "I go to my customers" || lt === "Both";
    return true;
  });
}

/** Effective value: the owner's answer wins over what we pulled. Pure. */
export const valueOf = (prefill: Record<string, string>, answers: Record<string, string>, k: string) =>
  (answers[k] ?? prefill[k] ?? "").trim();

/**
 * The survey screens in order: each pulled value is shown once to confirm ("Looks right / Fix it"),
 * each missing one is asked. A screen is done once it has an answer (a confirm stores the pulled value). Pure.
 */
export function surveyScreens(prefill: Record<string, string>, answers: Record<string, string>) {
  const merged: Record<string, string> = {};
  for (const f of FIELDS) merged[f.key] = valueOf(prefill, answers, f.key);
  return activeFields(merged).map((f) => ({
    field: f, mode: prefill[f.key]?.trim() ? ("confirm" as const) : ("ask" as const),
    value: merged[f.key]!, done: answers[f.key] !== undefined,
  }));
}

/** Validate and normalize one answer. Returns the clean value or an error message. Pure. */
export function cleanAnswer(f: Field, raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const v = raw.replace(/\s+/g, " ").trim().slice(0, 600);
  if (!v && f.required) return { ok: false, error: "Please fill this in." };
  if (f.kind === "email" && v && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return { ok: false, error: "That email doesn't look right." };
  if (f.kind === "tel" && v) {
    const d = v.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
    if (d.length !== 10) return { ok: false, error: "Please enter a 10-digit US phone number." };
    return { ok: true, value: `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` };
  }
  if (f.kind === "choice" && !f.choices!.includes(v)) return { ok: false, error: "Please pick one." };
  if (f.kind === "yesno" && v !== "yes" && v !== "no") return { ok: false, error: "Please pick one." };
  if (f.key === "address" && v && !/\d/.test(v)) return { ok: false, error: "Please include the street number." };
  return { ok: true, value: v };
}

/** Hours form fields -> "Mon 9:00-17:00; Tue closed; ...". Pure. */
export function hoursFromForm(f: URLSearchParams): string {
  return DAYS.map((d) => {
    if (f.get(`${d}_closed`) || !f.get(`${d}_open`) || !f.get(`${d}_close`)) return `${d} closed`;
    return `${d} ${f.get(`${d}_open`)}-${f.get(`${d}_close`)}`;
  }).join("; ");
}

/** Every applicable required field has a value. Pure. */
export function missingRequired(prefill: Record<string, string>, answers: Record<string, string>): FieldKey[] {
  const s = surveyScreens(prefill, answers);
  const out = s.filter((x) => (x.field.required && !x.value) || !x.done).map((x) => x.field.key);
  const lt = valueOf(prefill, answers, "location_type");
  if (lt !== "I go to my customers" && !valueOf(prefill, answers, "address")) out.push("address");
  if ((lt === "I go to my customers" || lt === "Both") && !valueOf(prefill, answers, "service_towns")) out.push("service_towns");
  return [...new Set(out)];
}

/** Common services by business type, offered as tap chips. Pure. */
export function serviceChips(category: string): string[] {
  const c = category.toLowerCase();
  const T: [RegExp, string[]][] = [
    [/roof/, ["Roof repair", "Roof replacement", "Inspections", "Gutters", "Storm damage", "Skylights"]],
    [/nail|manicur/, ["Manicures", "Pedicures", "Gel nails", "Acrylics", "Nail art", "Dip powder"]],
    [/hair|salon|barber/, ["Haircuts", "Color", "Highlights", "Blowouts", "Beard trims", "Kids cuts"]],
    [/mechanic|auto|car repair/, ["Oil changes", "Brakes", "Diagnostics", "Batteries", "Tires", "Tune-ups"]],
    [/clean/, ["Home cleaning", "Deep cleaning", "Move-out cleaning", "Office cleaning", "Windows"]],
    [/landscap|lawn/, ["Mowing", "Cleanups", "Mulch", "Planting", "Hardscaping", "Snow removal"]],
    [/bak|cafe|coffee/, ["Coffee", "Pastries", "Custom cakes", "Catering", "Breakfast"]],
    [/plumb/, ["Leaks", "Drains", "Water heaters", "Toilets", "Emergency service"]],
    [/electric/, ["Wiring", "Panels", "Lighting", "EV chargers", "Emergency service"]],
    [/mov/, ["Local moves", "Long distance", "Packing", "Storage", "Junk removal"]],
    [/tow/, ["Towing", "Roadside help", "Lockouts", "Jump starts", "Winch-outs"]],
  ];
  return T.find(([r]) => r.test(c))?.[1] ?? [];
}

// ---------- design rounds ----------
const comboOf = (l: Look) => `${l.layout}|${l.font}`;

/** Next round: 3 looks that differ from every look shown before (layout+font, accent, photos). Pure given `render`. */
export function nextRound(shown: Look[], render: (avoid: { combos: string[]; accents: string[]; photos: string[] }) => Look | null): Look[] {
  const avoid = { combos: shown.map(comboOf), accents: shown.map((l) => l.accent), photos: shown.flatMap((l) => l.photos) };
  const out: Look[] = [];
  for (let i = 0; i < DESIGNS_PER_ROUND; i++) {
    const l = render(avoid);
    if (!l) break;
    if (out.some((o) => comboOf(o) === comboOf(l))) break; // design space exhausted
    out.push(l);
    avoid.combos.push(comboOf(l)); avoid.accents.push(l.accent); avoid.photos.push(...l.photos);
    // Accents repeat once all are used; reset so layouts still differ.
    if (avoid.accents.length >= 7) avoid.accents = [];
  }
  return out;
}

// ---------- database ----------
export interface Flow {
  id: number; prospect_id: number; token: string; step: Step; rounds: Look[][];
  rounds_day: string | null; rounds_today: number; approved_round: number | null; approved_style: number | null; approved_look: Look | null;
  prefill: Record<string, string>; answers: Record<string, string>; consent_at: string | null; card_saved_at: string | null;
  stripe_customer_id: string | null; payment_method_id: string | null; livemode: boolean | null;
  gbp_status: string; verification_method: string | null; owner_says_done_at: string | null; verified_at: string | null;
  charge_state: string; charge_error: string | null; subscription_id: string | null; reminders_sent?: number;
  gbp_location_id?: string | null; verification_name?: string | null; code_tries?: number; code_resends?: number; site_url?: string | null; keep_site?: string | null;
}

export async function flowByToken(pool: pg.Pool, token: string): Promise<Flow | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  return (await pool.query(`SELECT * FROM start_flows WHERE token = $1`, [token])).rows[0] ?? null;
}

/** What we already know about the business, used to prefill the survey. Never guessed: missing stays empty. */
async function prefillFor(pool: pg.Pool, prospectId: number): Promise<Record<string, string>> {
  const p = (await pool.query(`SELECT p.business_name, p.phone, p.address, p.service_area, p.contact_email, v.config->>'niche' AS niche
    FROM prospects p JOIN niche_versions v ON v.id = p.niche_version_id WHERE p.id = $1`, [prospectId])).rows[0];
  if (!p) throw new Error("prospect not found");
  const out: Record<string, string> = {};
  if (p.business_name) out.business_name = p.business_name;
  if (p.phone) out.phone = p.phone;
  if (p.contact_email) out.email = p.contact_email;
  if (p.address && /\d/.test(p.address)) out.address = p.address;
  if (p.service_area) out.service_towns = p.service_area;
  const niche = String(p.niche ?? "");
  if (niche) out.category = niche.replace(/[-_]/g, " ").replace(/^./, (c) => c.toUpperCase());
  return out;
}

/** One flow per prospect; the token is the private link. Requires an approved preview (we only show built sites). */
export async function ensureFlow(pool: pg.Pool, prospectId: number): Promise<Flow> {
  const have = (await pool.query(`SELECT * FROM start_flows WHERE prospect_id = $1`, [prospectId])).rows[0];
  if (have) return have;
  const ok = (await pool.query(`SELECT 1 FROM previews pv WHERE pv.prospect_id = $1 AND
    (SELECT verdict FROM reviews WHERE preview_id = pv.id ORDER BY id DESC LIMIT 1) = 'approved'`, [prospectId])).rowCount;
  if (!ok) throw new Error("no approved site for this prospect yet");
  const prefill = await prefillFor(pool, prospectId);
  const r = await pool.query(`INSERT INTO start_flows(prospect_id, token, prefill) VALUES ($1,$2,$3)
    ON CONFLICT (prospect_id) DO UPDATE SET updated_at = now() RETURNING *`, [prospectId, randomBytes(18).toString("base64url"), prefill]);
  const f: Flow = r.rows[0];
  if (!f.rounds.length) return (await buildRound(pool, f, { force: true })).flow;
  return f;
}

async function latestApproved(pool: pg.Pool, prospectId: number) {
  return (await pool.query(`SELECT pv.brief, v.config FROM previews pv JOIN prospects p ON p.id = pv.prospect_id JOIN niche_versions v ON v.id = p.niche_version_id
    WHERE pv.prospect_id = $1 AND (SELECT verdict FROM reviews WHERE preview_id = pv.id ORDER BY id DESC LIMIT 1) = 'approved' AND pv.brief IS NOT NULL
    ORDER BY pv.version DESC LIMIT 1`, [prospectId])).rows[0] ?? null;
}

/** Render one design of the approved site. `look` locks layout, fonts, accent and photos. */
export async function renderDesign(pool: pg.Pool, f: Flow, look: Look | null): Promise<string | null> {
  if (isLocalFlow(f)) { const L = await localFor(pool, f); return L ? L.render(look) : null; }
  const pv = await latestApproved(pool, f.prospect_id);
  if (!pv) return null;
  const { renderRidge } = await import("../build/render.js");
  const { NicheConfig } = await import("../niches/schema.js");
  const cfg = NicheConfig.parse(pv.config);
  return renderRidge(pv.brief, cfg.brand, { purchaseUrl: `/start/${f.token}`, niche: cfg.niche, look: look ? { locked: look } : {}, bare: true });
}

/** Flows started from a score report or a call use the light local template, not a Roofline preview. */
export const isLocalFlow = (f: Flow) => (f as any).source === "score" || (f as any).source === "call";

/** Facts for a local flow's site (Google listing, or only what the caller told us) plus a picker over its styles. */
async function localFor(pool: pg.Pool, f: Flow) {
  const L = await import("../build/local.js");
  const { APP_BASE_URL } = await import("../build/pipeline.js");
  let site: import("../build/local.js").LocalSite;
  const tok = (f as any).gscore_token as string | null;
  const g = tok ? (await pool.query(`SELECT report FROM gscores WHERE token = $1`, [tok])).rows[0] : null;
  if (g) site = (await import("../server/score.js")).localSiteFromReport(g.report, tok!, APP_BASE_URL);
  else {
    const p = (await pool.query(`SELECT business_name, phone, service_area FROM prospects WHERE id = $1`, [f.prospect_id])).rows[0];
    if (!p) return null;
    site = { kind: "local", name: valueOf(f.prefill, f.answers, "business_name") || p.business_name, category: valueOf(f.prefill, f.answers, "category") || null,
      town: p.service_area ? String(p.service_area).split(",")[0]!.trim() : null, address: null, phone: valueOf(f.prefill, f.answers, "phone") || p.phone, mapsUrl: null,
      hours: [], rating: null, reviewCount: null, reviews: [], photos: [], summary: null, formNote: "Preview: this form becomes active when the site goes live." };
  }
  // Studio designs (25 per niche, seeded variations). Looks are stored as layout "st<design>", font "<seed>".
  const S = await import("../build/studio/index.js");
  const svc = valueOf(f.prefill, f.answers, "services");
  const services = svc ? svc.split(/[,\n;]+/).map((x) => x.trim()).filter(Boolean).slice(0, 8) : null;
  const salt = [...f.token].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  return {
    pick: (avoid: { combos: string[]; accents: string[] }) => {
      const shown = avoid.combos.map((c) => /^st(\d+)\|(\d+)$/.exec(c)).filter(Boolean).map((m) => ({ design: Number(m![1]), seed: Number(m![2]) }));
      const p = S.nextPick(site, shown, salt);
      return { layout: `st${p.design}`, font: String(p.seed), accent: p.accent, photos: p.photos };
    },
    render: (look: Look | null) => {
      const m = look ? /^st(\d+)$/.exec(look.layout) : null;
      if (look && !m) return L.renderLocal({ ...site, style: { layout: look.layout as "full" | "split", font: look.font as keyof typeof L.FONTS, accent: look.accent } }); // older designs
      return S.renderStudio(site, m ? { design: Number(m[1]), seed: Number(look!.font), accent: look!.accent, services } : { design: 1 + (salt % S.DESIGN_COUNT), seed: salt, services });
    },
  };
}

/** Build the next 3 designs. Capped per day so nobody runs up build costs; each round differs from all before it. */
export async function buildRound(pool: pg.Pool, f: Flow, o: { force?: boolean } = {}): Promise<{ flow: Flow; error?: string }> {
  const today = new Date().toISOString().slice(0, 10);
  const used = f.rounds_day && String(f.rounds_day).slice(0, 10) === today ? f.rounds_today : 0;
  if (!o.force && used >= ROUNDS_PER_DAY) return { flow: f, error: "limit" };
  const shown = f.rounds.flat();
  let looks: Look[];
  if (isLocalFlow(f)) {
    const L = await localFor(pool, f);
    if (!L) return { flow: f, error: "no_site" };
    looks = nextRound(shown, L.pick);
  } else {
    const pv = await latestApproved(pool, f.prospect_id);
    if (!pv) return { flow: f, error: "no_site" };
    const { renderRidge } = await import("../build/render.js");
    const { NicheConfig } = await import("../niches/schema.js");
    const cfg = NicheConfig.parse(pv.config);
    looks = nextRound(shown, (avoid) => {
      let got: Look | null = null;
      renderRidge(pv.brief, cfg.brand, { purchaseUrl: "#", niche: cfg.niche, look: { avoid }, collectLook: (l) => { got = l; } });
      return got;
    });
  }
  if (!looks.length) return { flow: f, error: "exhausted" };
  const r = await pool.query(`UPDATE start_flows SET rounds = rounds || $2::jsonb, rounds_day = $3::date, rounds_today = $4, updated_at = now()
    WHERE id = $1 RETURNING *`, [f.id, JSON.stringify([looks]), today, used + 1]);
  await event(pool, f.prospect_id, "start_round", { round: f.rounds.length, looks: looks.map(comboOf) });
  return { flow: r.rows[0] };
}

/** Approve exactly one design; the live site keeps it (site_looks), and the survey opens. */
export async function approveDesign(pool: pg.Pool, f: Flow, round: number, style: number): Promise<Flow | null> {
  const look = f.rounds[round]?.[style];
  if (!look || f.step !== "site") return null;
  const lat = (await pool.query(`SELECT lat, lng FROM prospects WHERE id = $1`, [f.prospect_id])).rows[0];
  await pool.query(`INSERT INTO site_looks(prospect_id, lat, lng, layout, font, accent, photos) VALUES ($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT (prospect_id) DO UPDATE SET layout = EXCLUDED.layout, font = EXCLUDED.font, accent = EXCLUDED.accent, photos = EXCLUDED.photos, locked_at = now()`,
    [f.prospect_id, lat?.lat ?? null, lat?.lng ?? null, look.layout, look.font, look.accent, look.photos]);
  const r = await pool.query(`UPDATE start_flows SET step = 'details', approved_round = $2, approved_style = $3, approved_look = $4, approved_at = now(), updated_at = now()
    WHERE id = $1 AND step = 'site' RETURNING *`, [f.id, round, style, look]);
  await event(pool, f.prospect_id, "start_site_approved", { round, style, look });
  return r.rows[0] ?? null;
}

/** Keep their own website: skip the design pick; their URL goes on the Google profile. */
export async function keepWebsite(pool: pg.Pool, f: Flow, url: string): Promise<Flow | null> {
  let u = url.trim(); if (!u || f.step !== "site") return null;
  if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
  try { const x = new URL(u); if (!/\./.test(x.hostname)) return null; u = x.toString(); } catch { return null; }
  const r = await pool.query(`UPDATE start_flows SET step = 'details', keep_site = $2, approved_at = now(), updated_at = now() WHERE id = $1 AND step = 'site' RETURNING *`, [f.id, u]);
  await event(pool, f.prospect_id, "start_site_kept", { url: u });
  return r.rows[0] ?? null;
}

/** Go back to the designs (only before the card is saved). */
export async function reopenDesigns(pool: pg.Pool, f: Flow) {
  if (f.step !== "details") return;
  await pool.query(`UPDATE start_flows SET step = 'site', updated_at = now() WHERE id = $1`, [f.id]);
}

export async function saveAnswer(pool: pg.Pool, f: Flow, key: string, value: string) {
  if (!FIELDS.some((x) => x.key === key)) return;
  await pool.query(`UPDATE start_flows SET answers = answers || jsonb_build_object($2::text, $3::text), updated_at = now() WHERE id = $1`, [f.id, key, value]);
}

/** Finish the survey: every required detail present and the authorization ticked. */
export async function confirmDetails(pool: pg.Pool, f: Flow, consent: boolean, ip: string | null): Promise<{ ok: boolean; missing: string[] }> {
  const missing: string[] = missingRequired(f.prefill, f.answers);
  if (!consent) missing.push("consent");
  if (missing.length || f.step !== "details") return { ok: false, missing };
  await pool.query(`UPDATE start_flows SET step = 'card', consent_text = $2, consent_at = now(), consent_ip = $3, details_confirmed_at = now(), updated_at = now() WHERE id = $1`,
    [f.id, CONSENT_TEXT, ip]);
  await event(pool, f.prospect_id, "start_details_confirmed", { fields: Object.keys(f.answers) });
  return { ok: true, missing: [] };
}

/** Stripe Checkout in setup mode: saves a card, charges nothing. */
export async function startCardSetup(pool: pg.Pool, f: Flow, baseUrl: string): Promise<string> {
  if (f.step !== "card") throw new Error("not at the card step");
  const { stripe } = await import("../billing/stripe.js");
  const email = valueOf(f.prefill, f.answers, "email") || undefined;
  const s = await stripe("POST", "/v1/checkout/sessions", {
    mode: "setup", currency: "usd", customer_creation: "always", customer_email: email,
    "payment_method_types[0]": "card",
    client_reference_id: String(f.prospect_id),
    metadata: { readypin_flow: f.token, prospect_id: String(f.prospect_id) },
    setup_intent_data: { metadata: { readypin_flow: f.token } },
    custom_text: { submit: { message: CARD_TERMS } },
    success_url: `${baseUrl}/start/${f.token}?card=1`,
    cancel_url: `${baseUrl}/start/${f.token}`,
  });
  await pool.query(`UPDATE start_flows SET setup_session_id = $2, updated_at = now() WHERE id = $1`, [f.id, s.id]);
  return s.url;
}

/** Stripe webhook: setup Checkout finished. Saves the card, then starts the Google profile. Idempotent. */
export async function onSetupCompleted(pool: pg.Pool, session: any): Promise<void> {
  const token = session?.metadata?.readypin_flow;
  if (!token || session.mode !== "setup") return;
  const f = await flowByToken(pool, token);
  if (!f || f.card_saved_at) return;
  const { stripe } = await import("../billing/stripe.js");
  const si = typeof session.setup_intent === "string" ? await stripe("GET", `/v1/setup_intents/${session.setup_intent}`) : session.setup_intent;
  const pm = typeof si?.payment_method === "string" ? si.payment_method : si?.payment_method?.id;
  const customer = session.customer ?? si?.customer;
  if (!pm || !customer) throw new Error("setup completed without a card or customer");
  await stripe("POST", `/v1/customers/${customer}`, { invoice_settings: { default_payment_method: pm } });
  const r = await pool.query(`UPDATE start_flows SET step = 'verify', stripe_customer_id = $2, payment_method_id = $3, livemode = $4, card_saved_at = now(), updated_at = now()
    WHERE id = $1 AND card_saved_at IS NULL RETURNING *`, [f.id, customer, pm, !!session.livemode]);
  if (!r.rowCount) return;
  await pool.query(`INSERT INTO customers(stripe_customer_id, livemode, prospect_id, email) VALUES ($1,$2,$3,$4) ON CONFLICT (stripe_customer_id) DO NOTHING`,
    [customer, !!session.livemode, f.prospect_id, valueOf(f.prefill, f.answers, "email") || null]);
  await event(pool, f.prospect_id, "start_card_saved", { livemode: !!session.livemode });
  await startProfile(pool, r.rows[0]);
}

/** Create the Google profile through the API adapter. Without approved API access it waits and tells the owner. */
export async function startProfile(pool: pg.Pool, f: Flow) {
  const G = await import("./gbp.js");
  const tok = (await pool.query(`SELECT pv.token FROM previews pv WHERE pv.prospect_id = $1 AND (SELECT verdict FROM reviews WHERE preview_id = pv.id ORDER BY id DESC LIMIT 1) = 'approved' ORDER BY pv.version DESC LIMIT 1`, [f.prospect_id])).rows[0]?.token;
  const { APP_BASE_URL } = await import("../build/pipeline.js");
  const res = await G.createProfile({ ...f, site_url: f.keep_site ? f.keep_site : tok ? `${APP_BASE_URL}/site/${tok}` : isLocalFlow(f) ? `${APP_BASE_URL}/start/${f.token}/live` : null }).catch((e) => ({ status: "failed" as const, error: String(e instanceof Error ? e.message : e) }));
  await pool.query(`UPDATE start_flows SET gbp_status = $2, gbp_location_id = $3, verification_method = $4, verification_name = $5, updated_at = now() WHERE id = $1`,
    [f.id, res.status, (res as any).locationId ?? null, (res as any).method ?? null, (res as any).verificationName ?? null]);
  await event(pool, f.prospect_id, "start_profile", res);
  if (res.status === "verification_pending" && (res as any).verificationName && G.CODE_METHODS.includes((res as any).method)) {
    const fresh: Flow | undefined = (await pool.query(`SELECT * FROM start_flows WHERE id = $1`, [f.id])).rows[0];
    if (fresh) await askForCode(pool, fresh).catch(() => {});
  }
  if (res.status !== "verification_pending") {
    const { notifyOwner } = await import("../leads/email.js");
    await notifyOwner(pool, `readypin_profile_${f.id}_${res.status}`, `Readypin: Google profile ${res.status === "waiting_api_access" ? "waiting on API access" : "needs you"}`,
      `Flow #${f.id} (prospect ${f.prospect_id}) saved a card and is ready for a Google profile. Status: ${res.status}${(res as any).error ? ` (${(res as any).error})` : ""}. Nothing has been charged.`).catch(() => {});
  }
}

/**
 * Customer typed Google's code on our page. Google checks it right away; when accepted they are live
 * and charged in the same request. Wrong codes are capped so nobody can guess.
 */
export const MAX_CODE_TRIES = 6;
export async function submitCode(pool: pg.Pool, f: Flow, pin: string): Promise<{ ok: boolean; error?: string }> {
  if (f.step !== "verify" || !f.verification_name) return { ok: false, error: "There's no code to enter right now." };
  if (!/^\d{4,8}$/.test(pin.replace(/\s/g, ""))) return { ok: false, error: "Enter the code Google sent (numbers only)." };
  if ((f.code_tries ?? 0) >= MAX_CODE_TRIES) return { ok: false, error: "Too many tries. Tap \"Send a new code\"." };
  await pool.query(`UPDATE start_flows SET code_tries = code_tries + 1, updated_at = now() WHERE id = $1`, [f.id]);
  const G = await import("./gbp.js");
  const r = await G.completeVerification(f.verification_name, pin);
  await event(pool, f.prospect_id, "start_code_entered", { ok: r.ok });
  if (!r.ok) return r;
  // Charge only on Google's own verified status, never on our code result alone.
  const st = await G.verificationStatus(f.gbp_location_id ?? null).catch(() => "unknown" as const);
  if (st === "verified") await markVerified(pool, f.id, "google_api");
  return { ok: true };
}
/** Send a new code (max 3), resetting the try counter. */
export async function resendCode(pool: pg.Pool, f: Flow): Promise<boolean> {
  if (f.step !== "verify" || !f.gbp_location_id || !f.verification_method || (f.code_resends ?? 0) >= 3) return false;
  const G = await import("./gbp.js");
  const name = await G.startVerification(f.gbp_location_id, f.verification_method, undefined, valueOf(f.prefill, f.answers, "email")).catch(() => null);
  if (!name) return false;
  await pool.query(`UPDATE start_flows SET verification_name = $2, code_tries = 0, code_resends = code_resends + 1, updated_at = now() WHERE id = $1`, [f.id, name]);
  return true;
}
/** Google pushed a notice about a location: re-check that flow right away (Google's status decides, not the notice). */
export async function onGoogleNotice(pool: pg.Pool, locationId: string) {
  const f: Flow | undefined = (await pool.query(`SELECT * FROM start_flows WHERE gbp_location_id = $1`, [locationId])).rows[0];
  if (f) await checkVerification(pool, f);
}

/** The owner tapped "I've done it". This is NOT verification: we wait for Google (or the owner's confirmation). */
export async function ownerSaysDone(pool: pg.Pool, f: Flow) {
  if (f.step !== "verify") return;
  await pool.query(`UPDATE start_flows SET owner_says_done_at = now(), updated_at = now() WHERE id = $1`, [f.id]);
  await event(pool, f.prospect_id, "start_owner_says_verified", {});
  await checkVerification(pool, f);
}

/**
 * Google verification confirmed (by the API status check, or by the owner after checking Google).
 * Starts the $99 subscription on the saved card. Idempotent: never charges twice.
 */
export async function markVerified(pool: pg.Pool, flowId: number, source: "google_api" | "owner"): Promise<{ charged: boolean; error?: string }> {
  const claim = await pool.query(`UPDATE start_flows SET gbp_status = 'verified', verified_at = COALESCE(verified_at, now()), charge_state = 'pending', updated_at = now()
    WHERE id = $1 AND step = 'verify' AND card_saved_at IS NOT NULL AND charge_state IN ('none','failed') RETURNING *`, [flowId]);
  const f: Flow | undefined = claim.rows[0];
  if (!f) return { charged: false, error: "not ready or already charged" };
  await event(pool, f.prospect_id, "start_verified", { source });
  try {
    const { stripe } = await import("../billing/stripe.js");
    const { SERVICES } = await import("../billing/catalog.js");
    const prices = await stripe("GET", "/v1/prices", { "lookup_keys[]": SERVICES.readypin.lookupKey, active: "true" });
    const price = prices.data[0];
    if (!price) throw new Error("no active Readypin price; run billing setup");
    const sub = await stripe("POST", "/v1/subscriptions", {
      customer: f.stripe_customer_id, default_payment_method: f.payment_method_id,
      items: { 0: { price: price.id } }, payment_behavior: "error_if_incomplete",
      metadata: { prospect_id: String(f.prospect_id), service: "readypin", readypin_flow: f.token },
    }, `readypin_sub_${f.id}`);
    await pool.query(`UPDATE start_flows SET step = 'live', subscription_id = $2, charge_state = 'charged', charged_at = now(), charge_error = NULL, updated_at = now() WHERE id = $1`, [f.id, sub.id]);
    await pool.query(`UPDATE prospects SET prospect_state = 'purchased', updated_at = now() WHERE id = $1 AND prospect_state IN ('contacted','interested')`, [f.prospect_id]);
    await event(pool, f.prospect_id, "start_charged", { subscription: sub.id });
    try { const G = await import("./gbp.js"); if (f.gbp_location_id) { await G.inviteOwner(f.gbp_location_id, valueOf(f.prefill, f.answers, "email")); await pool.query(`UPDATE start_flows SET owner_invited_at = now() WHERE id = $1`, [f.id]); } }
    catch (e) { await event(pool, f.prospect_id, "start_owner_invite_failed", { error: String(e instanceof Error ? e.message : e).slice(0, 200) }); }
    await sendCustomer(pool, f, "You're live on Google Maps", "Google verified your business profile, so customers can now find you on Google Maps. Your $99/month plan has started. Reply anytime if you'd like a change.");
    return { charged: true };
  } catch (e) {
    const msg = String(e instanceof Error ? e.message : e).slice(0, 300);
    await pool.query(`UPDATE start_flows SET charge_state = 'failed', charge_error = $2, updated_at = now() WHERE id = $1`, [f.id, msg]);
    await event(pool, f.prospect_id, "start_charge_failed", { error: msg });
    const { notifyOwner } = await import("../leads/email.js");
    await notifyOwner(pool, `readypin_charge_${f.id}`, "Readypin: first charge failed", `Flow #${f.id} (prospect ${f.prospect_id}) is verified but the first charge failed: ${msg}`).catch(() => {});
    return { charged: false, error: msg };
  }
}

/**
 * Automatic verification check: asks Google whether each pending profile is verified and starts the
 * charge the moment it is. No owner step. Runs on the customer's page visit, on "I've done it", and daily.
 */
export async function checkVerification(pool: pg.Pool, f: Flow): Promise<boolean> {
  if (f.step !== "verify" || f.gbp_status !== "verification_pending") return false;
  const G = await import("./gbp.js");
  const st = await G.verificationStatus((f as any).gbp_location_id ?? null).catch(() => "unknown" as const);
  if (st !== "verified") return false;
  return (await markVerified(pool, f.id, "google_api")).charged;
}
export async function checkAllVerifications(pool: pg.Pool) {
  const rows: Flow[] = (await pool.query(`SELECT * FROM start_flows WHERE step = 'verify' AND gbp_status = 'verification_pending'`)).rows;
  let live = 0;
  for (const f of rows) if (await checkVerification(pool, f)) live++;
  return { checked: rows.length, live };
}

/** Day 1, 3 and 7 reminders while Google verification is pending; owner alert after 7 days. Run daily. */
export const REMINDER_DAYS = [1, 3, 7];
export function reminderDue(cardSavedAt: Date, sent: number, now: Date): boolean {
  const day = REMINDER_DAYS[sent];
  return day !== undefined && now.getTime() - cardSavedAt.getTime() >= day * 86_400_000;
}
export async function verificationReminders(pool: pg.Pool, baseUrl: string, now = new Date()) {
  const rows: (Flow & { card_saved_at: string })[] = (await pool.query(
    `SELECT * FROM start_flows WHERE step = 'verify' AND gbp_status = 'verification_pending' AND card_saved_at IS NOT NULL`)).rows;
  let sent = 0, alerted = 0;
  for (const f of rows) {
    if (reminderDue(new Date(f.card_saved_at), f.reminders_sent ?? 0, now)) {
      await sendCustomer(pool, f, "One quick step to get on Google Maps",
        `Google needs to confirm your business before your profile goes live. It takes a few minutes: ${baseUrl}/start/${f.token}`);
      await pool.query(`UPDATE start_flows SET reminders_sent = reminders_sent + 1, last_reminder_at = now() WHERE id = $1`, [f.id]);
      sent++;
    }
    if (now.getTime() - new Date(f.card_saved_at).getTime() >= 7 * 86_400_000 && !(f as any).stuck_alerted_at) {
      const { notifyOwner } = await import("../leads/email.js");
      await notifyOwner(pool, `readypin_stuck_${f.id}`, "Readypin: verification stuck 7+ days", `Flow #${f.id} (prospect ${f.prospect_id}) hasn't finished Google verification after 7 days.`).catch(() => {});
      await pool.query(`UPDATE start_flows SET stuck_alerted_at = now() WHERE id = $1`, [f.id]);
      alerted++;
    }
  }
  return { sent, alerted };
}

/**
 * Reply-with-the-code: right after Google sends its code we text (if they said texts are OK) and email the
 * customer asking them to reply with it. Whichever reply arrives first is checked with Google.
 */
export const ASK_CODE_TEXT = "Readypin: Google just sent you a verification code. Reply to this message with the code and you'll be live on Google Maps. Reply STOP to opt out.";
export const digits10 = (p: string) => String(p ?? "").replace(/\D/g, "").slice(-10);
/** Pull Google's code (4-8 digits, spaces or dashes allowed) from a reply. Null if none or ambiguous. */
export function codeFromText(text: string): string | null {
  const found = new Set<string>();
  for (const m of String(text ?? "").slice(0, 500).matchAll(/(?<!\d[ -]?)\d(?:[ -]?\d){3,7}(?![ -]?\d)/g)) found.add(m[0].replace(/[ -]/g, ""));
  return found.size === 1 ? [...found][0]! : null;
}
export async function askForCode(pool: pg.Pool, f: Flow) {
  if (f.step !== "verify" || !f.verification_name) return;
  const phone = valueOf(f.prefill, f.answers, "phone"), smsFrom = process.env.READYPIN_SMS_FROM;
  if (valueOf(f.prefill, f.answers, "texts_ok") === "yes" && phone && smsFrom) {
    try { const { sendSms } = await import("../sms/twilio.js"); await sendSms(`+1${digits10(phone)}`, ASK_CODE_TEXT, smsFrom); await event(pool, f.prospect_id, "start_code_asked", { channel: "sms" }); }
    catch (e) { await event(pool, f.prospect_id, "start_code_ask_failed", { channel: "sms", error: String(e instanceof Error ? e.message : e).slice(0, 200) }); }
  } else await event(pool, f.prospect_id, "start_code_ask_skipped", { channel: "sms", reason: !smsFrom ? "READYPIN_SMS_FROM not set" : "no texts consent or phone" });
  await sendCustomer(pool, f, "Reply with Google's code to go live",
    "Google just sent you a verification code. Reply to this email with the code and you'll be live on Google Maps. (You can also enter it on your setup page.)");
}

/** A reply arrived by text or email. Match it to the waiting customer by phone or email, then check the code with Google. */
export async function handleCodeReply(pool: pg.Pool, msg: { channel: "sms" | "email"; from: string; text: string }): Promise<{ matched: boolean; ok?: boolean; reply?: string }> {
  const rows: Flow[] = (await pool.query(`SELECT * FROM start_flows WHERE step = 'verify' AND verification_name IS NOT NULL ORDER BY updated_at DESC`)).rows;
  const who = msg.channel === "sms" ? digits10(msg.from) : msg.from.trim().toLowerCase();
  const f = rows.find((r) => msg.channel === "sms" ? digits10(valueOf(r.prefill, r.answers, "phone")) === who && who.length === 10
    : valueOf(r.prefill, r.answers, "email").trim().toLowerCase() === who);
  if (!f) return { matched: false };
  if (msg.channel === "sms" && /^\s*(stop|stopall|unsubscribe|cancel|end|quit)\s*$/i.test(msg.text)) {
    await pool.query(`UPDATE start_flows SET answers = answers || '{"texts_ok":"no"}'::jsonb, updated_at = now() WHERE id = $1`, [f.id]);
    await event(pool, f.prospect_id, "start_sms_stop", {});
    return { matched: true };
  }
  const pin = codeFromText(msg.text);
  if (!pin) return { matched: true, ok: false, reply: "We couldn't find a code in your reply. Please reply with just the numbers Google sent." };
  const r = await submitCode(pool, f, pin);
  await event(pool, f.prospect_id, "start_code_reply", { channel: msg.channel, ok: r.ok });
  if (!r.ok) return { matched: true, ok: false, reply: `That code didn't work: ${r.error ?? "please check it and try again."}` };
  const now = (await pool.query(`SELECT step FROM start_flows WHERE id = $1`, [f.id])).rows[0]?.step;
  return { matched: true, ok: true, reply: now === "live" ? "Got it. You're live on Google Maps!" : "Got it. Google accepted your code; your profile will go live shortly." };
}

export const HELP_TEXT = () => `Readypin: Google Business Profile and website setup. Help: ${process.env.READYPIN_REPLY_TO || "readypin.co"}. Msg & data rates may apply. Reply STOP to opt out.`;
/** Any text to a Readypin number. STOP-type words opt the number out of all Readypin texts (deterministic);
 * a Google code goes to the waiting sign-up; anything else becomes a support item for the owner. */
export async function handleInboundSms(pool: pg.Pool, msg: { from: string; text: string }): Promise<{ reply?: string }> {
  const d = digits10(msg.from);
  if (/^\s*(stop|stopall|unsubscribe|cancel|end|quit|revoke|optout|opt out)\s*$/i.test(msg.text)) {
    if (d) await pool.query(`INSERT INTO suppressions(channel, address, reason) VALUES ('sms', $1, 'replied STOP') ON CONFLICT DO NOTHING`, [`+1${d}`]);
    await handleCodeReply(pool, { channel: "sms", from: msg.from, text: msg.text }).catch(() => {});
    return {};
  }
  if (/^\s*(help|info)\s*$/i.test(msg.text)) return { reply: HELP_TEXT() };
  if (/^\s*(start|unstop|yes)\s*$/i.test(msg.text) && d) await pool.query(`DELETE FROM suppressions WHERE channel = 'sms' AND address = $1 AND reason = 'replied STOP'`, [`+1${d}`]);
  const r = await handleCodeReply(pool, { channel: "sms", from: msg.from, text: msg.text });
  if (r.ok) return { reply: r.reply };
  const pid = d ? (await pool.query(`SELECT prospect_id FROM start_flows WHERE regexp_replace(coalesce(answers->>'phone', prefill->>'phone',''), '\\D', '', 'g') LIKE '%' || $1 ORDER BY updated_at DESC LIMIT 1`, [d])).rows[0]?.prospect_id ?? null : null;
  await (await import("./support.js")).addSupport(pool, { kind: "sms", prospectId: pid, from: msg.from, subject: "Text message", body: msg.text });
  const { notifyOwner } = await import("../leads/email.js");
  await notifyOwner(pool, `rp_sms_${d}_${Date.now()}`, `Readypin: text from ${msg.from}`, `${msg.from} texted a Readypin number:\n\n${msg.text.slice(0, 800)}\n\nIt's in Readypin HQ → Support.`, { readypin: true }).catch(() => {});
  return r.matched ? { reply: r.reply } : {};
}

/** Inbound email to the Readypin reply address: fetch it from Resend once, run the code check, answer by email. */
export async function handleCodeEmail(pool: pg.Pool, emailId: string, fetchEmail?: (id: string) => Promise<any>) {
  const fresh = await pool.query(`INSERT INTO billing_events(stripe_event_id, type, created) VALUES ($1,'readypin_inbound',now()) ON CONFLICT DO NOTHING`, [`readypin:${emailId}`]);
  if (!fresh.rowCount) return { duplicate: true };
  const H = await import("../inbox/hello.js");
  const e = await (fetchEmail ?? ((id: string) => H.resend(`/emails/receiving/${id}`)))(emailId);
  const from = H.addr(e.from ?? "");
  const text = H.stripQuoted(String(e.text ?? String(e.html ?? "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ")));
  const r = await handleCodeReply(pool, { channel: "email", from, text: `${text}\n${String(e.subject ?? "").replace(/^re:\s*/i, "")}`.slice(0, 500) });
  if (!r.ok) {
    // Not an accepted Google code: a person needs to read it. Never dropped.
    const pid = (await pool.query(`SELECT prospect_id FROM start_flows WHERE lower(coalesce(answers->>'email', prefill->>'email')) = $1 ORDER BY updated_at DESC LIMIT 1`, [from.trim().toLowerCase()]).catch(() => ({ rows: [] }))).rows[0]?.prospect_id ?? null;
    await (await import("./support.js")).addSupport(pool, { kind: "email", prospectId: pid, from, subject: String(e.subject ?? ""), body: text });
    const { notifyOwner } = await import("../leads/email.js");
    await notifyOwner(pool, `rp_email_${emailId}`, `Email from ${from}`, `${String(e.subject ?? "(no subject)")}\n\n${text.slice(0, 3000)}\n\nReply to them, then mark it done in Readypin HQ: https://readypin.co/owner#support`, { readypin: true }).catch(() => {});
  }
  const sender = process.env.READYPIN_FROM;
  if (r.reply && sender) {
    const { sendEmail } = await import("../leads/email.js");
    await sendEmail({ to: from, from: sender, subject: r.ok ? "You're live on Google Maps" : "About your Google code", ...rpEmail(r.reply),
      ...(process.env.READYPIN_REPLY_TO ? { replyTo: process.env.READYPIN_REPLY_TO } : {}) }).catch(() => {});
  }
  return r;
}

/** Every Readypin email ends with who we are, our address, and that we're not Google (CAN-SPAM). */
export const RP_FOOTER = "Readypin · PO Box 2106, Woodinville, WA 98072 · Readypin is not affiliated with Google. Reply STOP or \"unsubscribe\" and we'll stop emailing you.";
export function rpEmail(text: string) {
  const esc = (x: string) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return { text: `${text}\n\n--\n${RP_FOOTER}`, html: `<p>${esc(text).replace(/\n/g, "<br>")}</p><p style="margin-top:24px;color:#6e6e73;font-size:12px">${esc(RP_FOOTER)}</p>` };
}
async function sendCustomer(pool: pg.Pool, f: Flow, subject: string, text: string) {
  const to = valueOf(f.prefill, f.answers, "email");
  if (!to) return;
  const { sendEmail } = await import("../leads/email.js");
  const from = process.env.READYPIN_FROM;
  if (!from) { await event(pool, f.prospect_id, "start_email_skipped", { subject, reason: "READYPIN_FROM not set" }); return; }
  await sendEmail({ to, subject, ...rpEmail(text), from, ...(process.env.READYPIN_REPLY_TO ? { replyTo: process.env.READYPIN_REPLY_TO } : {}) });
  await event(pool, f.prospect_id, "start_email", { subject });
}

async function event(pool: pg.Pool, prospectId: number, track: string, detail: unknown) {
  await pool.query(`INSERT INTO events(subject_type, subject_id, track, actor, detail) VALUES ('prospect',$1,$2,'readypin',$3)`,
    [String(prospectId), track, JSON.stringify(detail ?? {})]).catch(() => {});
}
