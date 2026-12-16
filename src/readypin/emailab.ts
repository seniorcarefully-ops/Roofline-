/** Readypin cold email results by variant, read from Instantly (campaigns whose name starts with "Readypin").
 * Read-only: nothing here sends, pauses or edits a campaign. A leader is named only with enough sends (fixed rule below). */
export const MIN_SENT = 200;      // each variant needs this many first emails before we compare
export const LEAD_RATIO = 1.5;    // leader's reply rate must be at least this times every other variant's

async function api(path: string) {
  const headers: Record<string, string> = process.env.INSTANTLY_API_KEY ? { Authorization: `Bearer ${process.env.INSTANTLY_API_KEY}` } : {};
  const r = await fetch(`https://api.instantly.ai${path}`, { headers });
  if (!r.ok) throw new Error(`Instantly ${r.status}`);
  return r.json() as Promise<any>;
}

export type Variant = { step: number; variant: number; label: string; subject: string; sent: number; opened: number; replies: number; clicks: number; replyRate: number };
export type CampaignAB = { id: string; name: string; status: string; variants: Variant[]; verdict: string };

const STATUS: Record<string, string> = { "0": "Draft", "1": "Sending", "2": "Paused", "3": "Finished", "-1": "Accounts unhealthy", "-2": "Bounce protect" };

export function verdict(vs: Variant[]): string {
  const first = vs.filter((v) => v.step === 0);
  if (first.length < 2) return first.length ? "Only one version of the first email, so nothing to compare yet." : "Nothing sent yet.";
  const short = first.filter((v) => v.sent < MIN_SENT);
  if (short.length) return `Too early: each version needs ${MIN_SENT} sends before we compare (lowest has ${Math.min(...first.map((v) => v.sent))}).`;
  const sorted = [...first].sort((a, b) => b.replyRate - a.replyRate);
  const [top, next] = [sorted[0]!, sorted[1]!];
  if (top.replyRate === 0) return "No replies yet on any version.";
  if (top.replyRate >= next.replyRate * LEAD_RATIO) return `Version ${top.label} is leading: ${(top.replyRate * 100).toFixed(1)}% replies vs ${(next.replyRate * 100).toFixed(1)}%.`;
  return "Too close to call: no version is clearly ahead.";
}

export async function readypinCampaigns(fetcher: (p: string) => Promise<any> = api): Promise<{ campaigns: CampaignAB[]; error?: string }> {
  try {
    const list = ((await fetcher(`/api/v2/campaigns?limit=100`)).items ?? []).filter((c: any) => /^readypin/i.test(String(c.name ?? "")));
    const out: CampaignAB[] = [];
    for (const c of list) {
      const detail = await fetcher(`/api/v2/campaigns/${c.id}`).catch(() => ({}));
      const steps = detail.sequences?.[0]?.steps ?? [];
      const rows: any[] = await fetcher(`/api/v2/campaigns/analytics/steps?campaign_id=${c.id}`).catch(() => []);
      const variants: Variant[] = (Array.isArray(rows) ? rows : []).map((r) => {
        const step = Number(r.step), variant = Number(r.variant), sent = Number(r.sent ?? 0), replies = Number(r.unique_replies ?? r.replies ?? 0);
        return { step, variant, label: String.fromCharCode(65 + variant), subject: String(steps[step]?.variants?.[variant]?.subject ?? "") || (step ? "(same thread)" : "(unknown)"),
          sent, opened: Number(r.unique_opened ?? 0), replies, clicks: Number(r.unique_clicks ?? 0), replyRate: sent ? replies / sent : 0 };
      }).sort((a, b) => a.step - b.step || a.variant - b.variant);
      out.push({ id: c.id, name: c.name, status: STATUS[String(c.status)] ?? String(c.status), variants, verdict: verdict(variants) });
    }
    return { campaigns: out };
  } catch (e) { return { campaigns: [], error: e instanceof Error ? e.message : String(e) }; }
}
