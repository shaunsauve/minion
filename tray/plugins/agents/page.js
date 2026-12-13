// The Agents page: draws the rows the plugin sends. Text only (textContent), so nothing a row holds can become markup.
const $ = (id) => document.getElementById(id);
const hm = (ms) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const span = (ms) => { const m = Math.round(ms / 60000); return m < 1 ? "<1 min" : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 1440)} d`; };

function cell(tr, text, cls) { const td = document.createElement("td"); td.textContent = text; if (cls) td.className = cls; tr.appendChild(td); }
function line(r, child, at) {
  const tr = document.createElement("tr");
  if (child) tr.className = "child";
  cell(tr, (child ? "↳ " : "") + r.tool);
  cell(tr, r.project);
  cell(tr, r.login, r.matched ? "" : "unk");
  cell(tr, r.model, r.matched ? "" : "unk");
  cell(tr, r.state === "working" ? "working" : r.idleMs === null ? "idle" : `idle ${span(r.idleMs)}`, r.state);
  cell(tr, span(at - r.started));
  cell(tr, String(r.pid));
  return tr;
}

function draw(d) {
  const b = $("b");
  b.textContent = "";
  for (const r of d.rows) { b.appendChild(line(r, false, d.at)); for (const c of r.children) b.appendChild(line(c, true, d.at)); }
  $("t").hidden = !d.rows.length;
  $("empty").hidden = d.rows.length > 0 || !d.at;
  $("sub").textContent = !d.at ? (d.stale ? `Could not list agents: ${d.error}` : "Looking…") : `${d.counts.working} working · ${d.counts.idle} idle` + (d.stale ? ` · as of ${hm(d.at)} (${d.error})` : "");
}

window.minion.on("rows", draw);
window.minion.call("refresh").then(draw).catch((e) => { $("sub").textContent = String(e.message ?? e); });
