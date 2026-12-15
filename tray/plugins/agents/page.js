// The Agents page: a list of the rows the plugin sends, and one agent's page on click (a breakdown like an account's page: tiles, a working-over-time chart
// over 24 h or 7 d, sub-agents, details). An agent is identified by pid@started, so a reused pid is another agent; one that has ended still has a page
// while its history is kept (7 days). Text only (textContent), so nothing a row holds can become markup.
const $ = (id) => document.getElementById(id);
const el = window.mkEl;
const hm = window.clock;
const when = (ms) => { const d = new Date(ms); return d.toDateString() === new Date().toDateString() ? `today ${hm(ms)}` : `${d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })} ${hm(ms)}`; };
const span = (ms) => { const m = Math.round(ms / 60000); return m < 1 ? "<1 min" : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 1440)} d`; };
const stateText = (r) => (r.state === "working" ? "working" : r.idleMs === null ? "idle" : `idle ${span(r.idleMs)}`);
const keyOf = (r) => `${r.pid}@${r.started}`;

let data = { rows: [], at: 0 };
let open = null; // the pid@started of the agent whose page is shown, or null for the list
let range = "24h";
let view = null; // the plugin's `agent` answer for `open`
let seq = 0;

function cell(tr, text, cls) { const td = document.createElement("td"); td.textContent = text; if (cls) td.className = cls; tr.appendChild(td); }
function line(r, child, at) {
  const tr = document.createElement("tr");
  tr.className = "go" + (child ? " child" : "");
  tr.tabIndex = 0;
  tr.dataset.key = keyOf(r);
  tr.dataset.fk = "row:" + keyOf(r);
  tr.setAttribute("role", "link");
  tr.setAttribute("aria-label", `${r.harnessName ?? r.provider} in ${r.project}, ${stateText(r)}. Open its page`);
  const td = document.createElement("td");
  const ico = window.providerIcon(r.provider, r.state);
  ico.setAttribute("role", "img"); ico.setAttribute("aria-label", r.provider || "provider unknown");
  td.append(child ? "↳ " : "", ico);
  tr.appendChild(td);
  // Compact (operator, 2026-12-14): icon, project and state only; harness, account, model and running time are on the agent's page.
  td.title = r.harnessName ?? r.provider ?? "";
  cell(tr, r.project + (r.worktree ? ` · ${r.worktree.short}` : ""), "pn");
  cell(tr, stateText(r), r.state + " st");
  cell(tr, "›", "chev");
  const go = () => show(keyOf(r));
  tr.addEventListener("click", go);
  tr.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
  return tr;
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

// Recently ended (moved here from the Activity overview, operator 2026-12-14): cut short, stopped and unknown rows in the order the plugin sent them; finished ones behind "N finished".
function drawEnded(d) {
  const box = $("ended");
  const open = box.querySelector("details")?.open ?? false;
  box.textContent = "";
  const all = d.ended ?? [];
  box.hidden = !all.length;
  if (!all.length) return;
  const bh = el("div", "mp-bh"); bh.append(el("h2", null, "Recently ended")); box.append(bh);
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

function find(key) {
  for (const r of data.rows) {
    if (keyOf(r) === key) return { r, parent: null };
    for (const c of r.children) if (keyOf(c) === key) return { r: c, parent: r };
  }
  return null;
}

function drawList() {
  const d = data, b = $("b");
  b.textContent = "";
  for (const r of d.rows) { b.appendChild(line(r, false, d.at)); for (const c of r.children) b.appendChild(line(c, true, d.at)); }
  $("t").hidden = !d.rows.length;
  $("empty").hidden = d.rows.length > 0 || !d.at;
  drawEnded(d);
  $("sub").textContent = !d.at ? (d.stale ? `Could not list agents: ${d.error}` : "Looking…") : `${d.counts.working} working · ${d.counts.idle} idle` + (d.stale ? ` · as of ${hm(d.at)} (${d.error})` : "");
}

function tile(label, value, sub) {
  const t = el("div", "mp-tile");
  t.append(el("div", "k", label), el("div", "big", value), el("div", "rs", sub ?? ""));
  return t;
}

function drawDetail() {
  const hit = find(open), id = hit ? null : view?.found ? view.id : null;
  const dl = $("dl");
  dl.textContent = "";
  $("kb").textContent = "";
  $("dTiles").textContent = "";
  $("dChartSec").hidden = true;
  if (!hit && !id) {
    $("dTitle").textContent = view ? "Agent not found" : "Agent";
    $("dSub").textContent = view ? "It ended more than 7 days ago, or Minion has no record of it." : "Looking…";
    $("kids").hidden = $("kidsBox").hidden = true;
    return;
  }
  const r = hit?.r, parent = hit?.parent, at = data.at;
  const who = r ?? { harnessName: id.harnessName, provider: id.provider, project: id.project, worktree: id.worktree ? { short: id.worktree } : null, tmux: id.tmux };
  const title = $("dTitle");
  title.textContent = "";
  title.append(window.providerIcon(who.provider, r?.state), `${who.project}${who.worktree ? ` · ${who.worktree.short}` : ""}`);
  $("dSub").textContent = (r ? stateText(r) : `ended ${when(id.ended)}`) + ` · ${who.harnessName ?? who.provider ?? "agent"}` + (who.tmux ? ` · tmux ${who.tmux.session}:${who.tmux.window}.${who.tmux.pane}` : "") + (data.stale && r ? ` · as of ${hm(at)}` : "");
  $("dSub").className = r ? r.state : "ended";
  const rl = range === "24h" ? "24 h" : "7 d";
  const started = r?.started ?? id.started;
  $("dTiles").append(
    tile("Duty cycle", view?.active == null ? "–" : `${view.active}%`, `of the time it was sampled in the last ${rl}`),
    tile("Working time", view?.found ? fmtSpan(view.workingMs) : "–", `in the last ${rl}`),
    tile(r ? "Running for" : "Ran for", started ? fmtSpan((r ? at : id.ended) - started) : "–", started ? `since ${when(started)}` : ""),
    tile("Idle for", r ? (r.state === "working" ? "working" : r.idleMs === null ? "–" : fmtSpan(r.idleMs)) : "–", r ? "since its last activity" : "it has ended"),
  );
  if (view?.found) {
    $("dChartSec").hidden = false;
    $("dRange").textContent = "";
    $("dRange").append(window.rangeControl(range, (x) => { range = x; load(); }));
    const c = $("dChart");
    c.textContent = "";
    c.append(window.stackChart({ groups: [{ key: "w", name: "Working", values: view.values }], sampled: null, from: view.from, bucketMs: view.bucketMs, max: 1, percent: true, unit: "not working", label: `Share of each ${view.bucketMs >= 3_600_000 ? "hour" : "5 minutes"} this agent was working, last ${rl}` }));
    $("dCover").textContent = "Hatched columns: no sample of this agent (it was not running, or Minion was not).";
  }
  const item = (k, v, cls) => { if (v == null || v === "") return; const dt = document.createElement("dt"), dd = document.createElement("dd"); dt.textContent = k; dd.textContent = v; if (cls) dd.className = cls; dl.append(dt, dd); };
  item("Harness", who.harnessName);
  item("Provider", who.provider ?? "unknown", who.provider ? "" : "unk");
  if (who.tmux) item("tmux", `${who.tmux.session}:${who.tmux.window}.${who.tmux.pane}${who.tmux.windowName && who.tmux.windowName !== who.tmux.session ? ` · ${who.tmux.windowName}` : ""}`);
  item("Project", who.project);
  if (r) {
    item("Folder", r.cwd);
    if (r.worktree) item("Worktree", `${r.worktree.name} (${r.worktree.dir})`);
    item("Account", !r.matched ? "unknown (no AI session log matched)" : r.accountId ? r.account : `Other CLI login (${r.login})`, r.accountId ? "" : "unk");
    item("Model", r.matched ? r.model : "unknown", r.matched ? "" : "unk");
    item("Last log write", r.lastActive ? `${when(r.lastActive)} (${span(Math.max(0, at - r.lastActive))} ago)` : "");
    item("CPU", `${r.cpu.toFixed(1)}%`);
    item("AI session", r.aiSession ?? "");
    item("Log folder", r.root ?? "");
    if (parent) item("Parent", `${parent.harnessName ?? parent.provider} · ${parent.project} (process ${parent.pid})`);
  } else if (who.worktree) item("Worktree", who.worktree.short);
  item("Started", started ? `${when(started)}${r ? ` (${span(at - started)} ago)` : ""}` : "");
  if (!r) item("Ended", when(id.ended));
  item("Process", String(who.pid ?? id?.pid));
  if (r) item("Command", r.cmd, "mono");
  $("kids").hidden = $("kidsBox").hidden = !r?.children.length;
  for (const c of r?.children ?? []) $("kb").appendChild(line(c, false, at));
}

function draw() {
  window.keepFocus(() => {
    $("list").hidden = open !== null;
    $("detail").hidden = open === null;
    if (open === null) drawList(); else drawDetail();
  });
}
// The plugin's history for the open agent: re-asked when the page, the range or a round changes.
function load() {
  if (open === null) return;
  const my = ++seq, key = open;
  window.minion.call("agent", { key, range }).then((v) => { if (my === seq && open === key) { view = v; draw(); } }).catch(() => {});
}
function show(key) { open = key; view = null; draw(); load(); window.scrollTo(0, 0); $("back").focus(); }
function back() { const was = open; open = null; view = null; if (location.hash) history.replaceState(null, "", location.pathname); draw(); document.querySelector(`#b tr[data-key="${was}"]`)?.focus(); }

// The popover's row opens this page at #pid-<pid> (a running agent); the Activity page at #agent-<pid>-<started> (running or ended).
const fromHash = () => {
  let m = /^#agent-(\d+)-(\d+)$/.exec(location.hash);
  if (m) return show(`${m[1]}@${m[2]}`);
  m = /^#pid-(\d+)$/.exec(location.hash);
  if (m) {
    const pid = Number(m[1]);
    for (const r of data.rows) for (const x of [r, ...r.children]) if (x.pid === pid) return show(keyOf(x));
    show(`${pid}@0`);
  }
};
window.addEventListener("hashchange", fromHash);
$("back").addEventListener("click", back);
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && open !== null) back(); });
let first = true;
const take = (d) => { data = d; if (first) { first = false; fromHash(); } if (open !== null) load(); draw(); };
window.minion.on("rows", take);
window.minion.call("refresh").then(take).catch((e) => { $("sub").textContent = String(e.message ?? e); });
