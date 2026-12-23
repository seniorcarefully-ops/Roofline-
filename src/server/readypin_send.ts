/** Readypin HQ · Build & send: build a business's site, preview it, then approve and send it by email or text. */
import { SEGMENT_LABEL } from "../readypin/segments.js";
import type pg from "pg";
import { magPage } from "./readypin_dash.js";
import { OUTREACH_NAV } from "./readypin_outreach.js";
import { messages, sendInfo } from "../readypin/send.js";

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const STYLE = `<style>
.need{display:flex;gap:16px;background:#fff;border-radius:20px;padding:18px 22px;box-shadow:0 1px 2px rgba(0,0,0,.04),0 14px 40px rgba(31,27,20,.06);border-left:4px solid #e09b0b;margin-bottom:16px}.need>div{flex:1}.need b{display:block;font-size:16px}.need span{color:#6e6e73;font-size:14.5px}.ok{border-left-color:#1e8e3e}
.f2{display:grid;grid-template-columns:1fr 1fr;gap:14px 18px}.f2 label{display:flex;flex-direction:column;gap:6px;font-size:13px;font-weight:600;color:#3a3a3c}.f2 input,.f2 textarea{font:inherit;font-size:15px;font-weight:400;padding:11px 14px;border:1px solid #dedcd6;border-radius:12px}.f2 .full{grid-column:1/-1}
#sug div{padding:10px 14px;border:1px solid #eee;border-radius:10px;margin:4px 0;cursor:pointer;background:#fff}
.pv{display:grid;grid-template-columns:1.4fr 1fr;gap:22px;align-items:start}.frame{border-radius:22px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.12);background:#fff}.frame .bar{display:flex;gap:6px;align-items:center;padding:10px 14px;background:#f1f0ec;font-size:12.5px;color:#6e6e73}.frame .bar i{width:10px;height:10px;border-radius:50%;background:#d9d7d1}
.frame iframe{width:200%;height:1500px;border:0;transform:scale(.5);transform-origin:0 0;margin-bottom:-750px}
.tabs{display:flex;gap:8px;margin-bottom:12px}.tabs a{padding:8px 14px;border-radius:999px;font-size:14px;text-decoration:none;color:#1d1d1f;box-shadow:inset 0 0 0 1px #dedcd6}.tabs a.on{background:#1d1d1f;color:#fff;box-shadow:none}
.ch{display:flex;gap:8px}.ch label{flex-direction:row;align-items:center;gap:8px;padding:10px 16px;border-radius:999px;box-shadow:inset 0 0 0 1px #dedcd6;cursor:pointer;font-size:14.5px;color:#1d1d1f;background:#fff}.ch input{display:none}.ch label:has(input:checked){background:#1d1d1f;color:#fff;box-shadow:none}
.msg{white-space:pre-wrap;background:#f7f6f2;border-radius:14px;padding:14px 16px;font-size:14.5px;line-height:1.5;margin:0}.sms-only,.email-only{display:none}form:has(input[value=sms]:checked) .sms-only,form:has(input[value=email]:checked) .email-only{display:block}
.hist{list-style:none;padding:0;margin:14px 0 0;font-size:14px;color:#3a3a3c}.hist li{padding:8px 0;border-top:1px solid #eee}
@media(max-width:900px){.pv,.f2{grid-template-columns:1fr}}
</style>`;

export function buildForm(o: { values?: Record<string, string>; error?: string } = {}) {
  const v = o.values ?? {};
  const inp = (k: string, label: string, type = "text", req = false) => `<label>${label}<input name="${k}" type="${type}" value="${esc(v[k] ?? "")}"${req ? " required" : ""}></label>`;
  const body = `${STYLE}<section class="mast"><div class="kick">Readypin HQ · Outreach</div><h1>Build &amp; send</h1><p class="dek">Build their site, check it, then send it by email or text.</p></section>
<section class="sec"><div class="sec-h"><h2>Who is it for?</h2><p>Pick them on Google for the best site and a free score report. Otherwise we use what you type.</p></div>
${o.error ? `<div class="need"><div><b>Couldn't build it</b><span>${esc(o.error)}</span></div></div>` : ""}
<form method="post" action="/owner/readypin/send" class="card f2" id="bf"><input type="hidden" name="leadId" value="${esc(v.leadId ?? "")}"><input type="hidden" name="placeId" id="placeId" value="${esc(v.placeId ?? "")}">
<label class="full">Find them on Google (optional)<input id="q" placeholder="Business name and town" autocomplete="off"></label><div id="sug" class="full"></div>
${inp("name", "Business name", "text", true)}${inp("category", "Type of business")}${inp("phone", "Phone", "tel")}${inp("email", "Email", "email")}${inp("town", "Town")}
<div class="full"><button class="btn">Build their site</button> <span style="color:#6e6e73;font-size:14px">Takes a few seconds. Nothing is sent yet.</span></div></form>
<script>let t;const q=document.getElementById("q"),s=document.getElementById("sug"),fm=document.getElementById("bf");
q.addEventListener("input",()=>{clearTimeout(t);t=setTimeout(async()=>{if(q.value.length<3){s.innerHTML="";return}const r=await fetch("/score/suggest?q="+encodeURIComponent(q.value));const l=await r.json();s.innerHTML="";
for(const x of l){const d=document.createElement("div");d.textContent=x.name+" · "+(x.address||"");d.onclick=()=>{fm.placeId.value=x.id;fm.name.value=x.name;q.value=x.name;s.innerHTML=""};s.appendChild(d)}},300)});</script></section>`;
  return magPage("Build & send · Readypin HQ", OUTREACH_NAV("outreach"), body, "", "/owner?brand=readypin", "HQ");
}

export async function previewPage(pool: pg.Pool, flowId: number, o: { result?: { ok: boolean; error?: string; channel?: string; to?: string }; view?: string } = {}) {
  const info = await sendInfo(pool, flowId);
  if (!info) return null;
  const m = messages({ name: info.f.business_name, first: info.first, site: info.site, report: info.report, segment: info.segment });
  const view = o.view === "report" && info.report ? "report" : "site";
  const src = view === "report" ? `/score/${esc(info.f.gscore_token)}` : `/start/${esc(info.f.token)}`;
  const smsReady = !!process.env.READYPIN_SMS_FROM;
  const res = o.result ? (o.result.ok ? `<div class="need ok"><div><b>Sent by ${o.result.channel === "sms" ? "text" : "email"} to ${esc(o.result.to)}</b><span>We'll show here when they open it and start.</span></div></div>`
    : `<div class="need"><div><b>Not sent</b><span>${esc(o.result.error)}</span></div></div>`) : "";
  const body = `${STYLE}<section class="mast"><div class="kick">Readypin HQ · Build &amp; send</div><h1>${esc(info.f.business_name)}</h1><p class="dek"><span class="pill">${esc(SEGMENT_LABEL[info.segment])}</span> Check what they'll see, then send it.</p></section>
<section class="sec">${res}<div class="pv"><div><div class="tabs"><a class="${view === "site" ? "on" : ""}" href="?view=site">Their website designs</a>${info.report ? `<a class="${view === "report" ? "on" : ""}" href="?view=report">Their Google report</a>` : ""}<a href="${src}" target="_blank" rel="noopener">Open full size ↗</a></div>
<div class="frame"><div class="bar"><i></i><i></i><i></i><span>${esc(view === "report" ? info.report : info.site)}</span></div><iframe src="${src}" loading="lazy" title="Preview"></iframe></div></div>
<form method="post" action="/owner/readypin/send/${flowId}" class="card f2" style="grid-template-columns:1fr">
<h3 style="margin:0">Approve and send</h3>
<div class="ch"><label><input type="radio" name="channel" value="email" ${info.email || !smsReady ? "checked" : ""}>Email</label><label><input type="radio" name="channel" value="sms" ${!info.email && smsReady ? "checked" : ""}>Text</label></div>
<div class="email-only"><label>Send to email<input name="toEmail" type="email" value="${esc(info.email)}" placeholder="name@example.com"></label><p style="font-size:13px;color:#6e6e73">Subject: ${esc(m.subject)}</p><pre class="msg">${esc(m.email)}</pre><p style="font-size:12.5px;color:#8e8e93">Plus our address and "not affiliated with Google" footer.</p></div>
<div class="sms-only"><label>Send to number<input name="toPhone" type="tel" value="${esc(info.phone)}" placeholder="(425) 555-0142"></label>
<label style="flex-direction:row;gap:10px;font-weight:500"><input type="checkbox" name="asked" value="yes" style="width:auto"> They asked us to text it to this number</label><pre class="msg">${esc(m.sms)}</pre>
${smsReady ? "" : `<p style="font-size:13px;color:#b45309">Texting isn't set up yet (Readypin needs its own number). Use email, or copy the link: <b>${esc(info.site)}</b></p>`}</div>
<label>Add a line (optional)<textarea name="note" rows="2" placeholder="e.g. Great talking with you today!"></textarea></label>
<button class="btn g">Approve and send</button>
${info.sends.length ? `<ul class="hist">${info.sends.map((x: any) => `<li>${x.status === "sent" ? "✓ Sent" : x.status === "blocked" ? "Blocked" : "Failed"} by ${x.channel === "sms" ? "text" : "email"} to ${esc(x.to_addr)} · ${esc(new Date(x.created_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" }))}${x.error ? ` · ${esc(x.error)}` : ""}</li>`).join("")}</ul>` : ""}
</form></div></section>`;
  return magPage(`${info.f.business_name} · Build & send`, OUTREACH_NAV("outreach"), body, "", "/owner?brand=readypin", "HQ");
}
