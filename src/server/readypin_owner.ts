/** Owner page: a business you just called -> their private Readypin sign-up link to text them. */
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

export function newSignupPage(o: { link?: string; name?: string; error?: string; values?: Record<string, string | null> }): string {
  const v = o.values ?? {};
  const inp = (k: string, label: string, type = "text", req = false) =>
    `<label>${label}<input name="${k}" type="${type}" value="${esc(v[k] ?? "")}"${req ? " required" : ""}></label>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>New Readypin sign-up</title><style>
body{font:16px/1.5 system-ui,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#1d1d1f}
label{display:block;margin:12px 0;font-weight:600;font-size:14px}input{display:block;width:100%;box-sizing:border-box;padding:12px;border:1px solid #ccc;border-radius:10px;font:inherit;margin-top:4px}
button{padding:14px 18px;border:0;border-radius:12px;background:#1e8e3e;color:#fff;font:inherit;font-weight:700;width:100%;margin-top:8px}
.box{padding:14px;border-radius:12px;margin:16px 0}.ok{background:#e8f5ec}.err{background:#fdecea}
#sug div{padding:10px;border:1px solid #eee;border-radius:8px;margin:4px 0;cursor:pointer}small{color:#666}
</style></head><body><p><a href="/owner?brand=readypin#signups">← Back</a></p><h1>New sign-up from a call</h1>
${o.link ? `<div class="box ok"><b>${esc(o.name)}</b>: text them this link<br><input readonly value="${esc(o.link)}" onclick="this.select()"><small>Opening it shows 3 site designs, then their details, card ($0 today), and Google.</small></div>` : ""}
${o.error ? `<div class="box err">${esc(o.error)}</div>` : ""}
<form method="post">
<label>Find them on Google (optional)<input id="q" placeholder="Business name and town" autocomplete="off"></label><div id="sug"></div>
<input type="hidden" name="placeId" id="placeId" value="${esc(v.placeId ?? "")}"><small id="picked">${v.placeId ? "Google listing picked." : "No listing picked: we'll use only what you type below."}</small>
${inp("name", "Business name", "text", true)}${inp("phone", "Phone", "tel", true)}${inp("category", "Type of business")}${inp("town", "Town")}${inp("email", "Email (optional)", "email")}
<button>Create their link</button></form>
<script>
let t;const q=document.getElementById("q"),s=document.getElementById("sug");
q.addEventListener("input",()=>{clearTimeout(t);t=setTimeout(async()=>{if(q.value.length<3){s.innerHTML="";return}
const r=await fetch("/score/suggest?q="+encodeURIComponent(q.value));const l=await r.json();s.innerHTML="";
for(const x of l){const d=document.createElement("div");d.textContent=x.name+" — "+(x.address||"");d.onclick=()=>{document.getElementById("placeId").value=x.id;
document.querySelector("[name=name]").value=x.name;document.getElementById("picked").textContent="Picked: "+x.name;s.innerHTML=""};s.appendChild(d)}},300)});
</script></body></html>`;
}
