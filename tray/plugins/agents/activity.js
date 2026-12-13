// The Activity page: what is running now, most recently active first, each with its 2 h timeline. Text only (textContent / createElementNS), so nothing a row holds can become markup.
// A row opens that agent on the Agents topic through the plugin (openAgent in index.mjs); this page cannot navigate by itself (P10).
const $ = (id) => document.getElementById(id);
const SVGNS = "http://www.w3.org/2000/svg";
const hm = (ms) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const span = (ms) => { const m = Math.round(ms / 60000); return m < 1 ? "<1 min" : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
const stateText = (r) => (r.state === "working" ? "working" : r.idleMs === null ? "idle" : `idle ${span(r.idleMs)}`);

// The same drawing as the popover's richRow (tray/glance.html): a thin line over a fixed 24-slot axis ending at a "now" tick.
function spark(values) {
  const W = 600, H = 24, n = values.length, SL = 24;
  const x = (i) => ((SL - n + i + 0.5) / SL) * W, y = (v) => H - 1 - (v / 100) * (H - 2);
  const s = document.createElementNS(SVGNS, "svg");
  s.setAttribute("class", "spark"); s.setAttribute("viewBox", `0 0 ${W} ${H}`); s.setAttribute("preserveAspectRatio", "none"); s.setAttribute("aria-hidden", "true");
  const mk = (tag, attrs) => { const e = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); return e; };
  s.append(mk("line", { x1: 0, x2: W, y1: H - 0.5, y2: H - 0.5, class: "base" }));
  const pts = values.map((v, i) => [x(i), y(v)]);
  if (pts.length === 1) s.append(mk("circle", { cx: pts[0][0], cy: pts[0][1], r: 1.5, class: "pt" }));
  else if (pts.length) {
    const d = pts.map(([px, py], i) => (i ? "L" : "M") + px.toFixed(1) + " " + py.toFixed(1)).join("");
    s.append(mk("path", { d: d + `L${pts[pts.length - 1][0].toFixed(1)} ${H}L${pts[0][0].toFixed(1)} ${H}Z`, class: "area" }));
    s.append(mk("path", { d, class: "ln" }));
  }
  s.append(mk("line", { x1: W - 0.5, x2: W - 0.5, y1: 0, y2: H, class: "now" }));
  return s;
}

function row(r, data, child) {
  const el = document.createElement("div");
  el.className = "act" + (child ? " child" : "");
  el.setAttribute("role", "listitem");
  el.tabIndex = 0;
  el.setAttribute("aria-label", `${r.tool} in ${r.project}${r.worktree ? ` ${r.worktree.short}` : ""}, ${stateText(r)}. Open details`);
  const nm = document.createElement("span");
  nm.className = "nm";
  const ico = window.providerIcon(r.tool, r.state);
  const b = document.createElement("b");
  b.textContent = r.project + (r.worktree ? ` · ${r.worktree.short}` : "");
  nm.append(child ? "↳ " : "", ico, b);
  const st = document.createElement("span");
  st.className = "st " + r.state;
  st.textContent = stateText(r);
  el.append(nm, st, spark(data.timelines?.[r.pid] ?? []));
  const go = () => window.minion.call("openAgent", r.pid).catch(() => {});
  el.addEventListener("click", go);
  el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
  return el;
}

function draw(d) {
  const box = $("rows");
  box.textContent = "";
  // Most recently active first; an agent with no log write yet sorts by its start.
  const rows = [...d.rows].sort((a, b) => (b.lastActive || b.started || 0) - (a.lastActive || a.started || 0));
  for (const r of rows) { box.append(row(r, d, false)); for (const c of r.children) box.append(row(c, d, true)); } // children is empty when sub-agents are not shown
  $("empty").hidden = d.rows.length > 0 || !d.at;
  $("sub").textContent = !d.at ? (d.stale ? `Could not list agents: ${d.error}` : "Looking…") : `${d.counts.working} working · ${d.counts.idle} idle` + (d.stale ? ` · as of ${hm(d.at)} (${d.error})` : "");
}

window.minion.on("rows", draw);
window.minion.call("refresh").then(draw).catch((e) => { $("sub").textContent = String(e.message ?? e); });
