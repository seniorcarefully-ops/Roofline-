import type pg from "pg";

/**
 * Carrier registration details (US A2P 10DLC). Every business that texts customers must be registered
 * with the carriers; we collect the details once in the setup pop-up. Submission to Twilio happens
 * after Roofline's own registration is approved (not built/tested yet): rows wait in status 'ready'.
 */
export interface RegDetails {
  legalName: string; businessType: "llc" | "corporation" | "sole_proprietor" | "partnership";
  ein: string; street: string; city: string; state: string; zip: string;
  contactName: string; contactEmail: string; contactPhone: string; agreed: boolean;
}

const clean = (s: unknown, n: number) => String(s ?? "").replace(/[<>]/g, "").trim().slice(0, n);

/** Validate. Returns the cleaned details or the first problem, worded for the customer. Pure, tested. */
export function checkDetails(x: any): { ok: true; d: RegDetails } | { ok: false; error: string } {
  const type = ["llc", "corporation", "sole_proprietor", "partnership"].includes(x?.businessType) ? x.businessType : null;
  const ein = String(x?.ein ?? "").replace(/\D/g, "");
  const phone = String(x?.contactPhone ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  const d: RegDetails = { legalName: clean(x?.legalName, 120), businessType: type ?? "llc", ein: ein ? `${ein.slice(0, 2)}-${ein.slice(2)}` : "",
    street: clean(x?.street, 120), city: clean(x?.city, 60), state: clean(x?.state, 2).toUpperCase(), zip: clean(x?.zip, 10),
    contactName: clean(x?.contactName, 80), contactEmail: clean(x?.contactEmail, 120).toLowerCase(), contactPhone: phone, agreed: x?.agreed === true };
  if (!type) return { ok: false, error: "Choose your business type." };
  if (d.legalName.length < 3) return { ok: false, error: "Enter your legal business name (as registered with the state or IRS)." };
  if (type !== "sole_proprietor" && ein.length !== 9) return { ok: false, error: "Enter your 9-digit EIN (federal tax ID). Sole proprietors can skip it." };
  if (d.street.length < 4 || d.city.length < 2 || !/^[A-Z]{2}$/.test(d.state) || !/^\d{5}(-\d{4})?$/.test(d.zip)) return { ok: false, error: "Enter your full business address." };
  if (d.contactName.length < 3) return { ok: false, error: "Enter your name." };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.contactEmail)) return { ok: false, error: "Enter a valid email." };
  if (phone.length !== 10) return { ok: false, error: "Enter your 10-digit mobile number." };
  if (!d.agreed) return { ok: false, error: "Please confirm we can register your business for texting." };
  return { ok: true, d };
}

export async function getRegistration(pool: pg.Pool, customerId: number) {
  return (await pool.query(`SELECT details, status, last_error FROM sms_registrations WHERE customer_id = $1`, [customerId])).rows[0] ?? null;
}

export async function saveRegistration(pool: pg.Pool, customerId: number, raw: any) {
  const r = checkDetails(raw);
  if (!r.ok) return r;
  const cur = await getRegistration(pool, customerId);
  if (cur && ["submitted", "approved"].includes(cur.status)) return { ok: false as const, error: "Your registration is already with the carriers. Ask us in Update your site if something changed." };
  await pool.query(`INSERT INTO sms_registrations(customer_id, details, status) VALUES ($1,$2,'ready')
    ON CONFLICT (customer_id) DO UPDATE SET details = EXCLUDED.details, status = 'ready', last_error = NULL, updated_at = now()`, [customerId, JSON.stringify(r.d)]);
  return { ok: true as const };
}
