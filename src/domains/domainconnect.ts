import { createSign } from "node:crypto";
import { promises as dns } from "node:dns";

/**
 * Domain Connect (synchronous flow): the customer clicks "Connect", logs in at their own DNS provider,
 * approves our 2 fixed records. We never see their password. Only works once the provider has onboarded
 * our template (rooflinewebsites.com.website.json); otherwise we fall back to the provider guide.
 */
export const DC_PROVIDER = "rooflinewebsites.com";
export const DC_SERVICE = "website";
export const DC_KEY_HOST = "_dck1";                 // public key TXT lives at _dck1.dc.rooflinewebsites.com
export const DC_PUBKEY_DOMAIN = "dc.rooflinewebsites.com";
const REDIRECT = "https://rooflinewebsites.com/dashboard/domain/connected";

/** Known providers by nameserver, for guides when Domain Connect isn't available. Pure, tested. */
const NS_PROVIDERS: [RegExp, string, string][] = [
  [/domaincontrol\.com$/, "GoDaddy", "https://dcc.godaddy.com/control/portfolio"],
  [/registrar-servers\.com$/, "Namecheap", "https://ap.www.namecheap.com/domains/list/"],
  [/cloudflare\.com$/, "Cloudflare", "https://dash.cloudflare.com/"],
  [/ui-dns\.(com|org|de|biz)$/, "IONOS", "https://my.ionos.com/domains"],
  [/googledomains\.com$|squarespacedns\.com$/, "Squarespace", "https://account.squarespace.com/domains"],
  [/wixdns\.net$/, "Wix", "https://manage.wix.com/account/domains"],
  [/bluehost\.com$/, "Bluehost", "https://my.bluehost.com/"],
  [/hostgator\.com$/, "HostGator", "https://portal.hostgator.com/"],
  [/porkbun\.com$/, "Porkbun", "https://porkbun.com/account/domainsSpeedy"],
  [/awsdns/, "Amazon Route 53", "https://console.aws.amazon.com/route53/"],
  [/name-services\.com$/, "Network Solutions / Web.com", "https://www.networksolutions.com/my-account/"],
];
export function providerFromNs(ns: string[]) {
  for (const n of ns.map((x) => x.toLowerCase().replace(/\.$/, "")))
    for (const [re, name, url] of NS_PROVIDERS) if (re.test(n)) return { name, url };
  return null;
}

/** Sign the apply query string with our RSA key (RS256, base64). */
export function signQuery(query: string, privateKeyPem: string) {
  return createSign("RSA-SHA256").update(query).sign(privateKeyPem, "base64");
}

/** Public key TXT value(s) for _dck1.dc.rooflinewebsites.com (spec: p=index,a=RS256,d=chunk). Pure. */
export function pubKeyTxt(publicKeyDerBase64: string, chunk = 200) {
  const parts: string[] = [];
  for (let i = 0; i < publicKeyDerBase64.length; i += chunk) parts.push(publicKeyDerBase64.slice(i, i + chunk));
  return parts.map((d, i) => `p=${i + 1},a=RS256,d=${d}`);
}

export interface DetectResult { provider: { name: string; url: string } | null; connectUrl: string | null }

/** Detect the provider; if it supports Domain Connect AND our template, return a signed one-click URL. */
export async function detectDomain(domain: string, state: string): Promise<DetectResult> {
  let provider: DetectResult["provider"] = null;
  try { provider = providerFromNs(await dns.resolveNs(domain)); } catch { /* unknown */ }
  const key = process.env.DC_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (!key) return { provider, connectUrl: null };
  try {
    const txt = (await dns.resolveTxt(`_domainconnect.${domain}`)).map((r) => r.join(""))[0];
    if (!txt) return { provider, connectUrl: null };
    const api = `https://${txt.replace(/^https?:\/\//, "").replace(/\/$/, "")}`;
    const settings: any = await (await fetch(`${api}/v2/${domain}/settings`, { signal: AbortSignal.timeout(5000) })).json();
    if (settings?.providerDisplayName || settings?.providerName) provider = { name: settings.providerDisplayName ?? settings.providerName, url: provider?.url ?? "" };
    const ux = settings?.urlSyncUX; const urlAPI = settings?.urlAPI ?? api;
    if (!ux) return { provider, connectUrl: null };
    const t = await fetch(`${urlAPI}/v2/domainTemplates/providers/${DC_PROVIDER}/services/${DC_SERVICE}`, { signal: AbortSignal.timeout(5000) });
    if (!t.ok) return { provider, connectUrl: null };       // provider hasn't onboarded our template yet
    const q = new URLSearchParams({ domain, redirect_uri: REDIRECT, state }).toString();
    const sig = encodeURIComponent(signQuery(q, key));
    return { provider, connectUrl: `${ux}/v2/domainTemplates/providers/${DC_PROVIDER}/services/${DC_SERVICE}/apply?${q}&sig=${sig}&key=${DC_KEY_HOST}` };
  } catch { return { provider, connectUrl: null }; }
}
