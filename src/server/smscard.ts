const esc = (s: string) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
import type { Knowledge } from "../sms/agent.js";
import { firstText } from "../sms/agent.js";
import type { RegDetails } from "../sms/registration.js";

/**
 * Dashboard card for the AI texting add-on: status, phone-style practice chat, a short summary,
 * and a one-question-per-screen setup pop-up (opens by itself until setup is finished).
 */
export function smsCard(k: Knowledge, reg: { details: Partial<RegDetails>; status: string } | null, opts: { live: boolean; setupDone: boolean; email: string }) {
  const pr = k.profile, n = k.niche, who = pr.ownerName || "you";
  const r: Partial<RegDetails> = reg?.details ?? {};
  const regState = !reg ? "needed" : reg.status === "approved" ? "approved" : reg.status === "rejected" ? "rejected" : reg.status === "submitted" ? "submitted" : "ready";
  const step = (s: string) => ["needed"].includes(regState) ? (s === "setup" ? "now" : "") : "";
  const cfg = JSON.stringify({ rules: pr.rules, answers: pr.answers, autoOpen: !opts.setupDone }).replace(/</g, "\\u003c");
  const v = (x: unknown) => esc(String(x ?? ""));
  return `<section class="card wide addon sms" id="addon">
<div class="sms-top"><div><h2>Your AI texting assistant</h2><p class="muted">When you miss a call, it texts the caller back, answers simple questions and gets the job details for you.</p></div>
<span class="state ${opts.live ? "on" : "wait"}">${opts.live ? "● On" : regState === "needed" ? "● Finish setup" : "● Waiting on carrier approval"}</span></div>
${opts.live ? "" : `<ol class="track"><li class="done">Added</li><li class="${opts.setupDone && regState !== "needed" ? "done" : "now"}">Set up${step("setup") ? "<small>2 minutes</small>" : ""}</li>
<li class="${regState === "rejected" ? "bad" : opts.setupDone && regState !== "needed" ? "now" : ""}">Carrier approval<small>${regState === "rejected" ? "needs a fix" : "usually 1–3 weeks"}</small></li><li>Forward missed calls<small>1 minute</small></li><li>On</li></ol>`}
${opts.live ? "" : `<p class="soon"><b>Pre-ordered.</b> Texting starts January 2027, and you won't be charged until yours is on. Review requests already work.</p>`}
${!opts.setupDone || regState === "needed" ? `<div class="setup-cta"><div><b>Finish setup (2 minutes)</b><span>A few quick questions, then try it.</span></div><button class="btn" type="button" data-open="0">Start</button></div>` : ""}
<div class="sms-grid">
<div class="phone-col"><div class="phone2"><div class="ph-head"><b>${esc(k.business)}</b><small>Practice · nothing is sent</small></div>
<div class="chat" id="chat"><div class="b them">${esc(firstText(k))}</div></div>
<div class="tries" id="tries">${n.tries.map((q) => `<button type="button">${esc(q)}</button>`).join("")}</div>
<form class="chatf" onsubmit="return false"><input id="chatin" placeholder="Text like a customer…" maxlength="500" autocomplete="off"><button id="chatsend" type="button" aria-label="Send">↑</button></form></div>
<p class="muted tip">Play a customer who just called. Don't like an answer? Tap <b>Fix</b> under it and type what it should say.</p></div>
<div class="set-col">
<h4>How it answers</h4>
<dl class="sum">
<dt>Who calls back</dt><dd>${esc(pr.ownerName || "Not set")}</dd>
<dt>Prices</dt><dd>${pr.priceRule === "ranges" && pr.priceRanges ? `Shares your ranges: ${esc(pr.priceRanges)}` : "Never gives prices"}</dd>
<dt>Emergencies</dt><dd>${pr.emergency ? "Says you offer emergency help and alerts you" : "Says you'll call as soon as possible"}</dd>
<dt>Carrier approval</dt><dd>${regState === "needed" ? "Business details needed" : regState === "ready" ? "Details received · we'll submit them" : regState === "submitted" ? "Submitted · waiting on carriers" : regState === "approved" ? "Approved ✓" : "Needs a fix (we'll email you)"}</dd></dl>
<button class="btn ghost" type="button" data-open="0">Edit answers</button>
<h4>Things it knows</h4>
<ul class="rules" id="rules"></ul>
<details class="knows"><summary>Plus everything on your website</summary>
<p class="muted small">Services: ${esc(k.services.join(", ") || "none listed")}. Area: ${esc(k.serviceArea.join(", ") || "not listed")}.${k.warranty ? ` Warranty: ${esc(k.warranty)}` : ""}</p>
<p class="muted small">Change your site in "Update your site" and the assistant updates with it. If it doesn't know something, it says ${esc(who)} will cover it on the callback.</p></details>
<p class="saved" id="saved" aria-live="polite"></p>
</div></div>

<dialog id="wiz" class="wiz" aria-label="Set up your texting assistant">
<div class="wz-head"><div class="dots" id="dots"></div><button type="button" class="wz-x" id="wzx" aria-label="Close">×</button></div>
<div class="wz-step" data-s="0"><h3>Who calls the customer back?</h3><p class="muted">The assistant tells callers this person will follow up.</p>
<input id="w-own" value="${v(pr.ownerName)}" placeholder="Your first name, e.g. Mike" maxlength="40" autocomplete="given-name"></div>
<div class="wz-step" data-s="1"><h3>If someone asks about price…</h3>
<div class="choices"><button type="button" data-price="never" class="${pr.priceRule !== "ranges" ? "on" : ""}"><b>Don't give prices</b><span>Says every job is different and you'll give a clear estimate after a look.</span></button>
<button type="button" data-price="ranges" class="${pr.priceRule === "ranges" ? "on" : ""}"><b>Share my usual ranges</b><span>Always as "typically", never a quote.</span></button></div>
<textarea id="w-ranges" rows="2" maxlength="800" placeholder="${esc(n.priceExample)}" ${pr.priceRule === "ranges" ? "" : "hidden"}>${v(pr.priceRanges)}</textarea></div>
<div class="wz-step" data-s="2"><h3>${esc(n.emergencyQuestion)}</h3>
<div class="choices two"><button type="button" data-emg="1" class="${pr.emergency ? "on" : ""}"><b>Yes</b><span>It tells them you offer it and that you're being alerted.</span></button>
<button type="button" data-emg="0" class="${pr.emergency ? "" : "on"}"><b>No</b><span>It says you'll call as soon as you can.</span></button></div></div>
<div class="wz-step" data-s="3"><h3>Anything it should know?</h3><p class="muted">Optional. Tap one or type your own. You can add more anytime.</p>
<div class="ex" id="ex">${n.ruleExamples.map((x) => `<button type="button">+ ${esc(x)}</button>`).join("")}</div>
<ul class="rules" id="wrules"></ul><div class="addrule"><input id="w-rule" placeholder="Type something and press Add" maxlength="200"><button type="button" id="w-add">Add</button></div></div>
<div class="wz-step" data-s="4"><h3>Business details for carrier approval</h3>
<p class="muted">US phone carriers require every business that texts customers to be registered. We do it for you; this is the info they ask for. It's only used for that.</p>
<div class="grid2"><label class="full">Legal business name<input id="r-legal" value="${v(r.legalName)}" placeholder="As registered with your state or the IRS" maxlength="120"></label>
<label>Business type<select id="r-type">${[["llc", "LLC"], ["corporation", "Corporation"], ["partnership", "Partnership"], ["sole_proprietor", "Sole proprietor"]].map(([a, b]) => `<option value="${a}" ${r.businessType === a ? "selected" : ""}>${b}</option>`).join("")}</select></label>
<label id="ein-l">EIN (federal tax ID)<input id="r-ein" value="${v(r.ein)}" placeholder="12-3456789" inputmode="numeric" maxlength="10"></label>
<label class="full">Business street address<input id="r-street" value="${v(r.street)}" autocomplete="street-address" maxlength="120"></label>
<label>City<input id="r-city" value="${v(r.city)}" maxlength="60"></label>
<div class="row"><label>State<input id="r-state" value="${v(r.state)}" maxlength="2" placeholder="WA"></label><label>ZIP<input id="r-zip" value="${v(r.zip)}" inputmode="numeric" maxlength="10"></label></div>
<label>Your name<input id="r-name" value="${v(r.contactName)}" autocomplete="name" maxlength="80"></label>
<label>Your mobile<input id="r-phone" value="${v(r.contactPhone)}" type="tel" autocomplete="tel" maxlength="14"></label>
<label class="full">Email<input id="r-email" value="${v(r.contactEmail || opts.email)}" type="email" autocomplete="email" maxlength="120"></label></div>
<label class="agree"><input type="checkbox" id="r-agree" ${r.agreed ? "checked" : ""}> I'm authorized to register this business, and Roofline may register it with phone carriers to send texts to people who call us.</label>
</div>
<div class="wz-step" data-s="5"><h3>You're set up ✓</h3><p>Now try it: play a customer who just called and see how it answers. If an answer isn't right, tap <b>Fix</b> under it.</p>
<p class="muted">We'll submit your business to the carriers and email you when texting is approved (usually 1–3 weeks). Then you'll forward missed calls to your new texting number, which takes about a minute.</p></div>
<p class="err" id="r-err" role="alert" hidden></p>
<div class="wz-foot"><button type="button" class="btn ghost" id="wzback">Back</button><button type="button" class="btn" id="wznext">Next</button></div>
</dialog>

<script>(function(){var C=${cfg};
var saved=document.getElementById("saved"),tm;
function save(url,patch){return fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(patch)}).then(function(r){return r.json()})}
function prof(patch,msg){saved.textContent="Saving…";return save("/dashboard/sms/profile",patch).then(function(r){saved.textContent=r.ok?(msg||"Saved ✓"):"Couldn't save.";clearTimeout(tm);tm=setTimeout(function(){saved.textContent=""},2500);return r}).catch(function(){saved.textContent="Couldn't save. Check your connection."})}
function drawRules(el,withAnswers){el.innerHTML="";C.rules.forEach(function(r,i){var li=document.createElement("li");li.textContent=r;var x=document.createElement("button");x.type="button";x.textContent="×";x.title="Remove";x.onclick=function(){C.rules.splice(i,1);redraw();prof({rules:C.rules},"Removed ✓")};li.appendChild(x);el.appendChild(li)});
  if(withAnswers)C.answers.forEach(function(a,i){var li=document.createElement("li");li.className="ans";li.textContent="If asked “"+a.q+"”: "+a.a;var x=document.createElement("button");x.type="button";x.textContent="×";x.title="Remove";x.onclick=function(){C.answers.splice(i,1);redraw();prof({answers:C.answers},"Removed ✓")};li.appendChild(x);el.appendChild(li)})}
function redraw(){drawRules(document.getElementById("rules"),true);drawRules(document.getElementById("wrules"),false)}redraw();
/* setup pop-up */
var wiz=document.getElementById("wiz"),steps=[].slice.call(wiz.querySelectorAll(".wz-step")),cur=0,dots=document.getElementById("dots"),next=document.getElementById("wznext"),back=document.getElementById("wzback");
steps.forEach(function(){dots.appendChild(document.createElement("i"))});
function show(i){document.getElementById("r-err").hidden=true;cur=i;steps.forEach(function(s,j){s.hidden=j!==i});[].forEach.call(dots.children,function(d,j){d.className=j<=i?"on":""});back.style.visibility=i===0||i===steps.length-1?"hidden":"visible";next.textContent=i===steps.length-1?"Try it now":i===steps.length-2?"Finish":"Next";var f=steps[i].querySelector("input,textarea");if(f&&i<4)setTimeout(function(){f.focus()},50)}
function open(i){show(i||0);if(wiz.showModal)wiz.showModal();else wiz.setAttribute("open","")}
document.querySelectorAll("[data-open]").forEach(function(b){b.onclick=function(){open(Number(b.dataset.open))}});
document.getElementById("wzx").onclick=function(){wiz.close();location.reload()};
var price="${pr.priceRule === "ranges" ? "ranges" : "never"}",emg=${pr.emergency ? "true" : "false"};
wiz.querySelectorAll("[data-price]").forEach(function(b){b.onclick=function(){price=b.dataset.price;wiz.querySelectorAll("[data-price]").forEach(function(x){x.classList.toggle("on",x===b)});document.getElementById("w-ranges").hidden=price!=="ranges";if(price==="ranges")document.getElementById("w-ranges").focus()}});
wiz.querySelectorAll("[data-emg]").forEach(function(b){b.onclick=function(){emg=b.dataset.emg==="1";wiz.querySelectorAll("[data-emg]").forEach(function(x){x.classList.toggle("on",x===b)})}});
function addRule(t){t=(t||"").trim();if(t.length<3||C.rules.indexOf(t)>=0)return;C.rules.push(t);redraw();prof({rules:C.rules},"Got it ✓")}
document.getElementById("w-add").onclick=function(){var i=document.getElementById("w-rule");addRule(i.value);i.value=""};
document.getElementById("w-rule").addEventListener("keydown",function(e){if(e.key==="Enter"){e.preventDefault();document.getElementById("w-add").click()}});
document.querySelectorAll("#ex button").forEach(function(b){b.onclick=function(){addRule(b.textContent.replace(/^\\+ /,""));b.remove()}});
var tsel=document.getElementById("r-type");function einVis(){document.getElementById("ein-l").hidden=tsel.value==="sole_proprietor"}tsel.onchange=einVis;einVis();
function g(id){return document.getElementById(id).value}
back.onclick=function(){if(cur>0)show(cur-1)};
next.onclick=async function(){var err=document.getElementById("r-err");
  if(cur===0){if(g("w-own").trim().length<2){document.getElementById("w-own").focus();return}prof({ownerName:g("w-own")})}
  if(cur===1)prof({priceRule:price,priceRanges:g("w-ranges")});
  if(cur===2)prof({emergency:emg});
  if(cur===4){next.disabled=true;var r=await save("/dashboard/sms/register",{legalName:g("r-legal"),businessType:g("r-type"),ein:g("r-ein"),street:g("r-street"),city:g("r-city"),state:g("r-state"),zip:g("r-zip"),contactName:g("r-name"),contactPhone:g("r-phone"),contactEmail:g("r-email"),agreed:document.getElementById("r-agree").checked}).catch(function(){return{ok:false,error:"Couldn't save. Check your connection."}});
    next.disabled=false;if(!r||!r.ok){err.textContent=(r&&r.error)||"Couldn't save. Try again.";err.hidden=false;err.scrollIntoView({block:"nearest"});return}err.hidden=true;await prof({setupDone:true})}
  if(cur===steps.length-1){wiz.close();location.replace("/dashboard?m="+encodeURIComponent("Setup saved. Try your assistant below.")+"#addon");return}
  show(cur+1)};

/* practice chat */
var h=[{role:"assistant",text:document.querySelector("#chat .b").textContent}],box=document.getElementById("chat"),inp=document.getElementById("chatin"),btn=document.getElementById("chatsend");
function bubble(t,who){var d=document.createElement("div");d.className="b "+who;d.textContent=t;box.appendChild(d);box.scrollTop=box.scrollHeight;return d}
function fixable(d,q){var f=document.createElement("button");f.type="button";f.className="fix";f.textContent="Fix";f.onclick=function(){var a=window.prompt("What should it say when someone asks “"+q+"”?");if(a&&a.trim()){C.answers.push({q:q,a:a.trim()});redraw();prof({answers:C.answers},"Learned ✓ Ask again to see it.");f.remove()}};d.appendChild(f)}
async function go(text){var t=(text||inp.value).trim();if(!t)return;inp.value="";bubble(t,"me");h.push({role:"user",text:t});var w=bubble("…","them typing");btn.disabled=true;
  try{var r=await fetch("/dashboard/sms/try",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({history:h})}).then(function(x){return x.json()});
    w.classList.remove("typing");w.textContent=r.reply||r.error||"Try again.";if(r.reply){h.push({role:"assistant",text:r.reply});fixable(w,t)}}catch(e){w.textContent="Couldn't reach the assistant. Try again."}btn.disabled=false;box.scrollTop=box.scrollHeight}
btn.onclick=function(){go()};inp.addEventListener("keydown",function(e){if(e.key==="Enter"){e.preventDefault();go()}});
document.querySelectorAll("#tries button").forEach(function(b){b.onclick=function(){go(b.textContent)}});
})();</script></section>`;
}

export const SMS_CARD_CSS = `.setup-cta{display:flex;justify-content:space-between;align-items:center;gap:14px;background:#fff7e6;border:1px solid #fde7bf;border-radius:14px;padding:14px 16px;margin:14px 0 0}
.setup-cta b{display:block}.setup-cta span{font-size:14px;color:var(--ink2)}.track li.bad{color:#b91c1c;border-color:#ef4444}
.sum{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;font-size:14.5px;margin:0 0 12px}.sum dt{font-weight:600;color:var(--ink2)}.sum dd{margin:0}
.wiz{border:0;border-radius:22px;padding:0;width:min(560px,calc(100% - 24px));max-height:calc(100vh - 40px);box-shadow:0 30px 80px rgba(0,0,0,.35)}
.wiz::backdrop{background:rgba(11,15,23,.55)}.wz-head{display:flex;justify-content:space-between;align-items:center;padding:16px 20px 0}
.dots{display:flex;gap:6px}.dots i{width:26px;height:5px;border-radius:9px;background:var(--line)}.dots i.on{background:var(--accent,#e4572e)}
.wz-x{border:0;background:none;font-size:28px;line-height:1;cursor:pointer;color:var(--muted)}
.wz-step{padding:14px 22px 6px}.wz-step h3{font-size:22px;margin:4px 0 8px}.wz-step input,.wz-step textarea,.wz-step select{width:100%;margin:6px 0 0}
.choices{display:grid;gap:10px;margin-top:6px}.choices.two{grid-template-columns:1fr 1fr}
.choices button{text-align:left;border:1.5px solid var(--line);background:#fff;border-radius:14px;padding:14px;cursor:pointer;font:inherit}
.choices button b{display:block;font-size:16px}.choices button span{font-size:13.5px;color:var(--muted)}.choices button.on{border-color:var(--accent,#e4572e);background:#fff6f2}
.ex{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 10px}.ex button{border:1px dashed var(--line);background:var(--soft);border-radius:999px;padding:7px 12px;font:500 13.5px Inter,sans-serif;cursor:pointer}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:4px 12px}.grid2 label{font-weight:600;font-size:14px}.grid2 .full{grid-column:1/-1}.grid2 .row{display:flex;gap:10px}.grid2 .row label{flex:1}
.agree{display:flex;gap:10px;align-items:flex-start;font-size:13.5px;color:var(--ink2);margin-top:12px}.agree input{width:auto;margin:3px 0 0}
.wiz .err{background:#fee2e2;color:#991b1b;border-radius:10px;padding:10px 12px;font-size:14px;margin:0 22px}
.wz-foot{display:flex;justify-content:space-between;padding:14px 22px 20px}
@media (max-width:600px){.grid2{grid-template-columns:1fr}.choices.two{grid-template-columns:1fr}.wiz{width:100%;max-height:100vh;border-radius:18px 18px 0 0;margin-bottom:0}}`;
