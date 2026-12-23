/** Readypin HQ · Outreach: cold calls (log a call, text an interested owner their site, follow it to a sign-up) and cold email results by variant. */
import type pg from "pg";
import { magPage } from "./readypin_dash.js";
import { OUTCOMES, callbacks, callStats, recentCalls } from "../readypin/calls.js";
import { readypinCampaigns } from "../readypin/emailab.js";
import { callList, emailList, leadCounts } from "../readypin/leads.js";

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const pct = (a: number, b: number) => b ? `${Math.round((a / b) * 100)}%` : "—";
const fmtPhone = (p: string) => p.length === 10 ? `(${p.slice(0, 3)}) ${p.slice(3, 6)}-${p.slice(6)}` : p;
export const OUTREACH_NAV = (on: "overview" | "outreach") => `<a${on === "overview" ? ' class="on"' : ""} href="/owner?brand=readypin">Overview</a><a${on === "outreach" ? ' class="on"' : ""} href="/owner/readypin/outreach">Outreach</a><a href="/score" target="_blank" rel="noopener">Free check ↗</a>`;

const SMS_NOTE: Record<string, string> = {
  sent: "Text sent with their link.",
  not_set_up: "Not texted: Readypin's texting number isn't set up yet. Send the link yourself.",
  no_consent: "Not texted: they didn't say yes to a text. Send the link another way.",
  failed: "The text failed. Send the link yourself.",
};

export async function outreachPage(pool: pg.Pool, o: { flash?: { name: string; link: string | null; sms: string | null; smsError?: string | null; outcome: string }; error?: string; values?: Record<string, string> } = {}) {
  const v = o.values ?? {};
  const [stats, due, recent, email, list, elist, counts] = await Promise.all([callStats(pool, 30), callbacks(pool), recentCalls(pool, 40), readypinCampaigns(), callList(pool, 100), emailList(pool, 100), leadCounts(pool)]);
  const F = new Proxy(stats.funnel, { get: (t, k) => Number((t as any)[k] ?? 0) }) as Record<string, number> & { [k: string]: number }, smsReady = !!process.env.READYPIN_SMS_FROM;
  const step = (_k: string, label: string, n: number | undefined, of?: number) => `<div><span>${label}</span><i style="width:${Math.round(((n || 0) / Math.max(1, F.calls || 0)) * 100)}%"></i><em>${n || 0}${of !== undefined ? `<small>${pct(n || 0, of || 0)}</small>` : ""}</em></div>`;
  const inp = (k: string, label: string, type = "text", req = false, extra = "") => `<label>${label}<input name="${k}" type="${type}" value="${esc(v[k] ?? "")}"${req ? " required" : ""}${extra}></label>`;
  const flash = o.flash ? `<div class="need ${o.flash.sms === "sent" || o.flash.outcome !== "interested" ? "allclear" : ""}"><div><b>${esc(o.flash.name)}: logged as ${esc(OUTCOMES.find(([k]) => k === o.flash!.outcome)?.[1] ?? o.flash.outcome)}</b>
<span>${o.flash.link ? `${esc(SMS_NOTE[o.flash.sms ?? ""] ?? "")}${o.flash.smsError ? ` (${esc(o.flash.smsError)})` : ""}</span><input readonly class="link" value="${esc(o.flash.link)}" onclick="this.select()">` : "Saved.</span>"}</div></div>` : "";
  const callRows = recent.map((c: any) => {
    const stage = c.outcome !== "interested" ? "" : c.step === "live" ? '<span class="pill ok">Live</span>' : c.card_saved_at ? '<span class="pill ok">Card added</span>' : c.step && c.step !== "site" ? '<span class="pill">Filling in</span>' : c.opened ? '<span class="pill">Opened link</span>' : '<span class="pill">Not opened</span>';
    return `<tr><td><b>${esc(c.business_name)}</b><small>${esc(fmtPhone(c.phone))} · ${esc(new Date(c.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric" }))}</small></td>
<td>${esc(OUTCOMES.find(([k]) => k === c.outcome)?.[1] ?? c.outcome)}${c.note ? `<small>${esc(c.note)}</small>` : ""}</td><td>${c.outcome === "interested" ? (c.sms_status === "sent" ? "Texted" : "Not texted") : ""}</td><td>${stage}</td>
<td style="text-align:right">${c.token ? `<a class="lnk" href="/start/${esc(c.token)}" target="_blank" rel="noopener">Their link ↗</a>` : ""}</td></tr>`;
  }).join("");
  const dueRows = due.map((c: any) => `<li><b>${esc(c.business_name)}</b> <a href="tel:+1${esc(c.phone)}">${esc(fmtPhone(c.phone))}</a><small>${c.callback_at ? `Call ${esc(new Date(c.callback_at).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }))}` : "No time set"}${c.note ? ` · ${esc(c.note)}` : ""}</small>
<button type="button" class="btn ghost sm" onclick='fill(${JSON.stringify({ name: c.business_name, phone: c.phone, placeId: c.place_id ?? "" }).replace(/'/g, "&#39;")})'>Log the call</button></li>`).join("");
  const emailHtml = email.error ? `<div class="need"><div><b>Couldn't reach Instantly</b><span>${esc(email.error)}</span></div></div>`
    : !email.campaigns.length ? `<div class="need"><div><b>No Readypin email campaign yet</b><span>The Readypin mailboxes are still warming up (about 2 to 3 weeks from Dec 14). Once a campaign whose name starts with "Readypin" exists in Instantly, each email version's sends, opens and replies show here, side by side.</span></div></div>`
    : email.campaigns.map((c) => `<div class="card"><div class="st-h"><b>${esc(c.name)}</b><span class="pill">${esc(c.status)}</span></div><p class="verdict">${esc(c.verdict)}</p>
<div style="overflow-x:auto"><table class="sg"><tr><th>Email</th><th>Version</th><th>Subject</th><th>Sent</th><th>Opened</th><th>Replied</th><th>Reply rate</th></tr>
${c.variants.map((x) => `<tr><td>${x.step === 0 ? "First" : `Follow-up ${x.step}`}</td><td>${x.label}</td><td>${esc(x.subject)}</td><td>${x.sent}</td><td>${pct(x.opened, x.sent)}</td><td>${x.replies}</td><td><b>${(x.replyRate * 100).toFixed(1)}%</b></td></tr>`).join("")}</table></div></div>`).join("");
  const body = `<style>
.need{display:flex;gap:16px;background:#fff;border-radius:20px;padding:18px 22px;box-shadow:0 1px 2px rgba(0,0,0,.04),0 14px 40px rgba(31,27,20,.06);border-left:4px solid #e09b0b;margin-bottom:14px}.need>div{flex:1}.need b{display:block;font-size:16px}.need span{color:#6e6e73;font-size:14.5px}.allclear{border-left-color:#1e8e3e}
.link{display:block;width:100%;margin-top:10px;font:inherit;font-size:15px;padding:10px 14px;border:1px solid #dedcd6;border-radius:12px;box-sizing:border-box}
.logf{display:grid;grid-template-columns:1fr 1fr;gap:14px 18px}.logf label{display:flex;flex-direction:column;gap:6px;font-size:13px;font-weight:600;color:#3a3a3c}.logf input,.logf textarea{font:inherit;font-size:15px;font-weight:400;padding:11px 14px;border:1px solid #dedcd6;border-radius:12px}
.logf .full{grid-column:1/-1}#sug div{padding:10px 14px;border:1px solid #eee;border-radius:10px;margin:4px 0;cursor:pointer;background:#fff}
.outs{display:flex;flex-wrap:wrap;gap:8px}.outs label{flex-direction:row;align-items:center;gap:8px;padding:10px 16px;border-radius:999px;box-shadow:inset 0 0 0 1px #dedcd6;cursor:pointer;font-size:14.5px;color:#1d1d1f;background:#fff}.outs input{display:none}.outs label:has(input:checked){background:#1d1d1f;color:#fff;box-shadow:none}
.yes{display:none;background:#f1f8f3;border-radius:14px;padding:14px 16px;font-size:14.5px}.yes label{flex-direction:row;align-items:flex-start;gap:10px;font-weight:500}form:has(input[value=interested]:checked) .yes{display:block}.logf .cb{display:none}.logf:has(input[value=call_back]:checked) .cb{display:flex}
.fun{display:grid;gap:12px}.fun div{display:grid;grid-template-columns:200px 1fr 80px;gap:14px;align-items:center;font-size:15px}.fun i{display:block;height:12px;border-radius:999px;background:#1d1d1f;min-width:4px}.fun em{font-style:normal;text-align:right;font-weight:700}.fun em small{display:block;font-weight:500;color:#8e8e93;font-size:12px}
table.sg{width:100%;border-collapse:collapse;font-size:15px}.sg th{text-align:left;font:700 11px/1 -apple-system,sans-serif;letter-spacing:.12em;text-transform:uppercase;color:#6e6e73;padding:0 10px 12px}.sg td{padding:13px 10px;border-top:1px solid #e8e6e1;vertical-align:middle}.sg td small{display:block;color:#8e8e93;font-size:12.5px;margin-top:2px}.lnk{font-size:14px;color:#6e6e73}
.due{list-style:none;margin:0;padding:0;display:grid;gap:10px}.due li{display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;background:#fff;border-radius:16px;padding:14px 18px;box-shadow:0 1px 2px rgba(0,0,0,.04)}.due small{color:#6e6e73;flex-basis:100%;order:3}.due .sm{margin-left:auto;padding:8px 14px;font-size:14px}
.st-h{display:flex;gap:10px;align-items:center}.verdict{margin:0;font-size:16px}details.more summary{cursor:pointer;list-style:none;display:inline-flex;gap:8px;font-weight:600;font-size:15px;padding:10px 18px;border-radius:999px;box-shadow:inset 0 0 0 1px #dedcd6;background:#fff}details.more summary::after{content:"▾"}details.more[open] summary::after{content:"▴"}
@media(max-width:760px){.logf{grid-template-columns:1fr}.fun div{grid-template-columns:120px 1fr 60px}}
</style>
<section class="mast"><div class="kick">Readypin HQ · Outreach</div><h1>Outreach</h1><p class="dek">Cold calls and cold email, and what each one turned into.</p></section>
<p style="margin:0 0 8px"><a class="btn" href="/owner/readypin/send">+ Build &amp; send a site</a></p>
<section class="sec" id="calllist"><div class="sec-h"><h2>Call list</h2><p>New local service businesses from free public license data: Washington and Oregon contractors, New York City home improvement contractors, and new Seattle, Orlando and New Orleans service licenses. Updated daily. Phone only, so we call, never text first. Check do-not-call and calling hours before dialing.</p></div>
<p class="lnk" style="margin:-8px 0 14px">${counts.call?.n ?? 0} not on Google · ${counts.call?.week ?? 0} added this week · ${list.length} to call now · ${counts.call?.google ?? 0} already on Google (hidden)${counts.call?.unchecked ? ` · ${counts.call.unchecked} still being checked` : ""}</p>
<details class="more"${list.length ? " open" : ""}><summary>${list.length ? `${list.length} to call` : "Nobody to call"}</summary>
<div class="card" style="overflow-x:auto;margin-top:14px"><table class="sg"><tr><th>Owner</th><th>Business</th><th>Phone</th><th>Location</th><th>Type</th><th>Licensed</th><th></th></tr>
${list.map((l: any) => `<tr><td><b>${esc(l.owner_name ?? "Unknown")}</b>${l.last_outcome ? `<small>Last: ${esc(OUTCOMES.find(([k]) => k === l.last_outcome)?.[1] ?? l.last_outcome)}${l.last_note ? ` · ${esc(l.last_note)}` : ""}</small>` : ""}</td><td>${esc(l.business_name)}</td>
<td><a href="tel:+1${esc(l.phone)}">${esc(fmtPhone(l.phone))}</a></td><td>${esc([l.city, l.state].filter(Boolean).join(", "))}</td><td>${esc(l.kind ?? "")}</td><td>${l.formed_on ? esc(new Date(l.formed_on).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })) : "Unknown"}</td>
<td style="text-align:right;white-space:nowrap"><a class="btn ghost sm" href="/owner/readypin/send?lead=${l.id}">${l.flow_id ? "Site sent / view" : "Build &amp; send"}</a> <button type="button" class="btn ghost sm" onclick='fill(${JSON.stringify({ name: l.business_name, phone: l.phone, leadId: l.id, category: l.kind ?? "", town: l.city ?? "" }).replace(/'/g, "&#39;")})'>Log call</button></td></tr>`).join("") || `<tr><td colspan="7" style="color:#8e8e93">The list fills from the daily import.</td></tr>`}</table></div></details></section>
<section class="sec" id="log"><div class="sec-h"><h2>Log a call</h2><p>${smsReady ? "Interested? Tick that they said yes to a text and we send their new site straight away." : "Texting isn't set up yet (Readypin needs its own number), so for now you get the link to send yourself."}</p></div>
${flash}${o.error ? `<div class="need"><div><b>Not saved</b><span>${esc(o.error)}</span></div></div>` : ""}
<form method="post" action="/owner/readypin/calls" class="card logf" id="logf">
<label class="full">Find them on Google (optional, gives a better site)<input id="q" placeholder="Business name and town" autocomplete="off"></label><div id="sug" class="full"></div>
<input type="hidden" name="placeId" id="placeId" value="${esc(v.placeId ?? "")}"><input type="hidden" name="leadId" value="${esc(v.leadId ?? "")}">
${inp("name", "Business name", "text", true)}${inp("phone", "Phone", "tel", true)}${inp("category", "Type of business")}${inp("town", "Town")}
${inp("email", "Email (optional)", "email")}<label>Note (optional)<input name="note" value="${esc(v.note ?? "")}"></label>
<div class="full"><div class="outs">${OUTCOMES.map(([k, l]) => `<label><input type="radio" name="outcome" value="${k}" required${v.outcome === k ? " checked" : ""}>${l}</label>`).join("")}</div></div>
<label class="full cb">When to call back<input type="datetime-local" name="callbackAt"></label>
<div class="full yes"><label><input type="checkbox" name="saidYes" value="yes"> <span>They said yes to getting a text with their new website. <small style="display:block;color:#6e6e73">Only tick this if they agreed on the call. It's saved as their permission to text.</small></span></label></div>
<div class="full"><button class="btn">Save call</button></div></form>
<script>
let t;const q=document.getElementById("q"),s=document.getElementById("sug"),fm=document.getElementById("logf");
q.addEventListener("input",()=>{clearTimeout(t);t=setTimeout(async()=>{if(q.value.length<3){s.innerHTML="";return}
const r=await fetch("/score/suggest?q="+encodeURIComponent(q.value));const l=await r.json();s.innerHTML="";
for(const x of l){const d=document.createElement("div");d.textContent=x.name+" · "+(x.address||"");d.onclick=()=>{fm.placeId.value=x.id;fm.name.value=x.name;q.value=x.name;s.innerHTML=""};s.appendChild(d)}},300)});
function fill(c){fm.name.value=c.name;fm.phone.value=c.phone;fm.placeId.value=c.placeId||"";fm.leadId.value=c.leadId||"";fm.category.value=c.category||"";fm.town.value=c.town||"";fm.note.value="";document.getElementById("log").scrollIntoView({behavior:"smooth"});fm.querySelector("[name=outcome]").focus()}
</script></section>
${due.length ? `<section class="sec"><div class="sec-h"><h2>Call back</h2><p>Latest call was "call back". Soonest first.</p></div><ul class="due">${dueRows}</ul></section>` : ""}
<section class="sec"><div class="sec-h"><h2>Calls, last 30 days</h2><p>From the call to a paying customer. Percentages are of the step above.</p></div>
<div class="card fun">${step("calls", "Calls", F.calls)}${step("interested", "Interested", F.interested, F.calls)}${step("texted", "Texted their site", F.texted, F.interested)}${step("opened", "Opened the link", F.opened, F.interested)}${step("picked", "Picked a design", F.picked, F.opened)}${step("card", "Added a card", F.card, F.picked)}${step("live", "Live and paying", F.live, F.card)}</div>
<p class="lnk" style="margin-top:12px">${["no_answer", "voicemail", "not_interested", "call_back"].map((k) => `${OUTCOMES.find(([x]) => x === k)![1]}: ${stats.by[k] ?? 0}`).join(" · ")}</p>
<details class="more" style="margin-top:14px"><summary>Every call (${recent.length})</summary><div class="card" style="overflow-x:auto;margin-top:14px"><table class="sg"><tr><th>Business</th><th>Outcome</th><th>Text</th><th>Since</th><th></th></tr>${callRows || `<tr><td colspan="5" style="color:#8e8e93">No calls logged yet.</td></tr>`}</table></div></details></section>
${await repliesAndCampaign(pool)}
<section class="sec" id="email"><div class="sec-h"><h2>Cold email</h2><p>Each version of the email side by side. We call a winner only after ${200} sends per version and a clear gap in replies.</p></div>${emailHtml}
<p class="lnk" style="margin:18px 0 10px">Email list: ${counts.email?.n ?? 0} new Connecticut service businesses not on Google (state registry, updated daily) · ${counts.email?.week ?? 0} added this week · ${counts.email?.google ?? 0} already on Google (hidden)${counts.email?.unchecked ? ` · ${counts.email.unchecked} still being checked` : ""}.</p>
<details class="more"><summary>See the email list</summary><div class="card" style="overflow-x:auto;margin-top:14px"><table class="sg"><tr><th>Business</th><th>Email</th><th>Location</th><th>Type</th><th>Registered</th><th></th></tr>
${elist.map((l: any) => `<tr><td><b>${esc(l.business_name)}</b></td><td>${esc(l.email)}</td><td>${esc([l.city, l.state].filter(Boolean).join(", "))}</td><td>${esc(l.kind ?? "")}</td><td>${l.formed_on ? esc(new Date(l.formed_on).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })) : "Unknown"}</td><td style="text-align:right"><a class="btn ghost sm" href="/owner/readypin/send?lead=${l.id}">${l.flow_id ? "View" : "Build &amp; send"}</a></td></tr>`).join("") || `<tr><td colspan="6" style="color:#8e8e93">Empty until the first import.</td></tr>`}</table></div></details></section>`;
  return magPage("Outreach · Readypin HQ", OUTREACH_NAV("outreach"), body, "", "/owner?brand=readypin", "HQ");
}

/** Replies inbox and the Readypin campaign controls (approve wording, pause/unpause). */
async function repliesAndCampaign(pool: pg.Pool) {
  const C = await import("../readypin/coldemail.js");
  const [st, rep, n, el] = await Promise.all([C.emailState(pool), C.openReplies(pool), C.emailCounts(pool), C.eligible(pool, 1000)]);
  const sample = { first: "Dana", business: "Bright Path Cleaning", recent: true };
  const box = (t: string) => `<pre style="white-space:pre-wrap;font:14px/1.5 inherit;margin:0">${esc(t)}</pre>`;
  const btn = (a: string, label: string, ghost = true) => `<form method="post" action="/owner/readypin/email" style="display:inline"><input type="hidden" name="a" value="${a}"><button class="btn${ghost ? " ghost" : ""} sm">${label}</button></form>`;
  const rows = rep.map((r: any) => `<div class="card" style="margin-bottom:12px"><p style="margin:0 0 6px"><b>${esc(r.business_name ?? r.email)}</b> · ${esc(r.email)} · ${esc(new Date(r.created_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" }))}</p>
${box(r.body ?? "(no text)")}
<form method="post" action="/owner/readypin/replies/${r.id}" style="margin-top:10px"><textarea name="text" rows="3" style="width:100%" placeholder="Type your answer. It goes out in the same email thread, with your signature and address added."></textarea>
<p style="margin:8px 0 0"><button class="btn sm" name="a" value="answer">Send answer</button> <button class="btn ghost sm" name="a" value="done">Mark done</button> ${r.lead_id ? `<a class="btn ghost sm" href="/owner/readypin/send?lead=${r.lead_id}">${r.flow_id ? "Site built: preview &amp; send" : "Build &amp; send their site"}</a>` : ""}</p></form></div>`).join("");
  return `<section class="sec" id="replies"><div class="sec-h"><h2>Replies (${rep.length})</h2><p>Every answer to the Readypin email. "Stop" replies and bounces are taken off the list automatically. Nothing is answered for you.</p></div>
${rows || `<div class="card" style="color:#8e8e93">No replies waiting.</div>`}</section>
<section class="sec" id="campaign"><div class="sec-h"><h2>Readypin email campaign</h2><p>${st.paused ? "Paused." : "Running: up to 60 new leads a day go to Instantly at 7am Pacific."} ${st.approved ? "Wording approved." : st.approvedOld ? "The wording changed since you approved it. Approve again to send." : "Wording not approved yet."} ${el.length} leads ready · ${n.queued} queued · ${n.sent} sent · ${n.replies} replies · ${n.stops} asked to stop · ${n.bounces} bounced.</p></div>
<div class="card"><p style="margin:0 0 8px"><b>Version A</b> · subject "${esc(C.draft("A", sample).subject)}"</p>${box(C.draft("A", sample).body)}
<p style="margin:18px 0 8px"><b>Version B</b> · subject "${esc(C.draft("B", sample).subject)}"</p>${box(C.draft("B", sample).body)}
<p style="margin:18px 0 8px"><b>Follow-up</b> (4 days later, same thread, only if no reply)</p>${box(C.followUp(sample))}
<p style="margin:16px 0 0">${st.approved ? btn("unapprove", "Withdraw approval") : btn("approve", "Approve this wording", false)} ${st.paused ? btn("unpause", "Start sending") : btn("pause", "Pause")}</p>
<p class="lnk" style="margin-top:10px">Sends from the four Readypin mailboxes. Half the leads get A, half get B. \"Congrats on starting\" shows only for businesses registered in the last 60 days. Each site is built the moment they reply; the email never links to it. The campaign is made as a draft in Instantly; it sends once you also turn it on there.</p></div></section>`;
}
