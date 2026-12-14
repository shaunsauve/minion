// The Activity page: one block per project, busiest first (operator, 2026-12-13: an active share per agent and per project (first called duty cycle), with the agents
// overlaid). Each block: the project's active share (share of the last 2 h with at least one agent working) and how many agents worked at once
// while it was active; a stacked column chart, one column per 5-minute slot, one coloured slice per agent as tall as the share of the slot it
// was working, so a column's height is how many worked at once and a gap is nobody; then the agents with their own active shares.
// Text only (textContent / createElementNS). A row opens that agent on the Agents topic through the plugin (openAgent in index.mjs).
const $ = (id) => document.getElementById(id);
const SVGNS = "http://www.w3.org/2000/svg";
const PALETTE = ["#34c759", "#0a84ff", "#ff9f0a", "#bf5af2", "#ff375f", "#64d2ff"];
const hm = (ms) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const mk = (tag, attrs) => { const e = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); return e; };
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

function chart(p) {
  const W = 600, H = 56, SL = 24, top = Math.max(1, p.agents.length);
  const bw = W / SL, y = (v) => H - (v / top) * (H - 2);
  const s = mk("svg", { class: "duty", viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none", role: "img",
    "aria-label": `${p.name}: active ${p.duty}% of the last 2 hours` + (p.together ? `, ${p.together} agents at once on average while active` : "") });
  for (let k = 1; k < top; k++) s.append(mk("line", { x1: 0, x2: W, y1: y(k), y2: y(k), class: "grid" })); // one faint line per agent count
  s.append(mk("line", { x1: 0, x2: W, y1: H - 0.5, y2: H - 0.5, class: "base" }));
  for (let i = 0; i < SL; i++) {
    let acc = 0;
    p.agents.forEach((a, j) => {
      const f = a.slots[i];
      if (!f) return;
      s.append(mk("rect", { x: i * bw + 1, width: bw - 2, y: y(acc + f), height: y(acc) - y(acc + f), fill: PALETTE[j % PALETTE.length] }));
      acc += f;
    });
  }
  s.append(mk("line", { x1: W - 0.5, x2: W - 0.5, y1: 0, y2: H, class: "now" }));
  return s;
}

function agentRow(a, j) {
  const r = el("div", "agent");
  r.tabIndex = 0;
  r.setAttribute("role", "link");
  const label = a.worktree ? a.worktree : a.harnessName ?? a.provider ?? "agent";
  // The harness is named only when it is not the provider's own (pi driving claude); Claude Code on a MiniMax model is the usual pairing here.
  const odd = a.harness && a.harness !== a.provider && !(a.harness === "claude" && a.provider === "minimax");
  const stateText = a.state === "ended" ? "ended" : a.state;
  r.setAttribute("aria-label", `${a.harnessName ?? a.provider}${a.tmux ? ` in tmux ${a.tmux.session}:${a.tmux.window}.${a.tmux.pane}` : ""}${a.worktree ? " in worktree " + a.worktree : ""}, ${stateText}, active ${a.duty ?? 0}% of the last 2 hours. Open details`);
  const sw = el("span", "sw"); sw.style.background = PALETTE[j % PALETTE.length];
  r.append(sw, window.providerIcon(a.provider, a.state), el("span", "an", label));
  if (odd && a.worktree) r.append(el("span", "hn", a.harnessName));
  if (a.tmux) r.append(el("span", "tm", `${a.tmux.session}:${a.tmux.window}.${a.tmux.pane}`));
  r.append(el("span", "st " + a.state, stateText), el("span", "pct", a.duty == null ? "–" : `${a.duty}%`));
  if (a.state !== "ended") {
    const go = () => window.minion.call("openAgent", a.pid).catch(() => {});
    r.addEventListener("click", go);
    r.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
  } else r.classList.add("gone");
  return r;
}

const ago = (ms) => { const m = Math.max(1, Math.round(ms / 60_000)); return m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ago`; };

function endedRow(e, at) {
  const r = el("div", "end");
  r.append(window.providerIcon(e.provider, "ended"), el("span", "en", e.project));
  if (e.worktree) r.lastChild.append(el("small", null, e.worktree));
  r.append(el("span", "ec" + (e.class === "cut short" ? " cut" : ""), e.class), el("span", "ew", ago(at - e.endedAt)));
  if (e.resume) {
    const b = el("button", null, "Copy resume command");
    b.type = "button";
    b.addEventListener("click", () => navigator.clipboard.writeText(e.resume).then(() => { b.textContent = "Copied"; setTimeout(() => { b.textContent = "Copy resume command"; }, 1500); }, () => { b.textContent = "Copy failed"; }));
    r.append(b);
  }
  return r;
}

// Recently ended: cut short, stopped and unknown rows in the order the plugin sent them; finished ones behind "N finished".
function drawEnded(d) {
  const box = $("ended");
  const open = box.querySelector("details")?.open ?? false;
  box.textContent = "";
  const all = d.ended ?? [];
  if (!all.length) return;
  box.append(el("h2", null, "Recently ended"));
  const done = all.filter((e) => e.class === "finished");
  for (const e of all) if (e.class !== "finished") box.append(endedRow(e, d.at));
  if (done.length) {
    const det = el("details");
    det.open = open;
    det.append(el("summary", null, `${done.length} finished`));
    for (const e of done) det.append(endedRow(e, d.at));
    box.append(det);
  }
}

function draw(d) {
  drawEnded(d);
  const box = $("rows");
  box.textContent = "";
  for (const p of d.projects ?? []) {
    const b = el("section", "proj");
    const hd = el("div", "ph");
    hd.append(el("b", null, p.name), el("span", "pd", `${p.duty}% active` + (p.together > 1 ? ` · ${p.together} agents at once` : "")));
    b.append(hd, chart(p));
    const ax = el("div", "ax"); ax.append(el("span", null, "2 h ago"), el("span", null, "now")); b.append(ax);
    p.agents.forEach((a, j) => b.append(agentRow(a, j)));
    box.append(b);
  }
  $("empty").hidden = (d.projects ?? []).length > 0 || !d.at;
  $("sub").textContent = !d.at ? (d.stale ? `Could not list agents: ${d.error}` : "Looking…")
    : `${d.counts.working} working · ${d.counts.idle} idle · active is the share of ${d.since && d.at - d.since < 2 * 3600_000 ? `the time since ${hm(d.since)} (when Minion started watching)` : "the last 2 hours"} spent working` + (d.stale ? ` · as of ${hm(d.at)} (${d.error})` : "");
}

window.minion.on("rows", draw);
window.minion.call("refresh").then(draw).catch((e) => { $("sub").textContent = String(e.message ?? e); });
