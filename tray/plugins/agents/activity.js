// The Activity page: the overview, like Usage's top page. Tiles, one stacked chart over the range (24 h in 5-minute columns, 7 d in 1-hour columns, by project
// or by harness), the projects ranked by agent-hours, then Recently ended. A project click opens that project's page, like an account's page under Usage
// (operator, 2026-12-14): Back, its tiles, its chart stacked by agent, and its agents. Every agent is a link to its page
// on the Agents topic (openAgent in index.mjs). The numbers come from the plugin's `overview` call (history.mjs); this file only draws them.
// Text only (textContent / createElementNS).
const $ = (id) => document.getElementById(id);
const el = window.mkEl;
const st = { range: "24h", by: "project", project: null };
let snap = { at: 0, ended: [], counts: { working: 0, idle: 0 } }, ov = null;

function tile(label, value, sub) {
  const t = el("div", "mp-tile");
  t.append(el("div", "k", label), el("div", "big", value), el("div", "rs", sub ?? ""));
  return t;
}

const proj = () => (st.project && ov ? ov.projects.find((p) => p.key === st.project) ?? null : null);

function drawTiles() {
  const box = $("tiles");
  box.textContent = "";
  if (!ov) return;
  const rl = st.range === "24h" ? "24 h" : "7 d", t = ov.tiles;
  if (st.project) {
    const p = proj(), ag = p?.agents ?? [], live = ag.filter((a) => a.state !== "ended");
    box.append(
      tile("Working now", String(live.filter((a) => a.state === "working").length), `of ${live.length} running`),
      tile("Agent-hours", fmtHours(p?.hours ?? 0), `of work in the last ${rl}`),
      tile("Active", p ? `${p.active}%` : "–", "of sampled time with an agent working"),
      tile("Agents", String(ag.length), `seen in the last ${rl}`),
    );
    return;
  }
  box.append(
    tile("Working now", String(ov.now.working), `of ${ov.now.running} running`),
    tile("Agent-hours", fmtHours(t.hours), `of work in the last ${rl}`),
    tile("Active", t.active == null ? "–" : `${t.active}%`, "of sampled time with an agent working"),
    tile("Most at once", t.peak == null ? "–" : String(t.peak), "agents working"),
    tile("Cut short", String(ov.cutShort), "AI sessions in the last 24 h"),
  );
}

function drawChart() {
  const sec = $("chartSec");
  sec.hidden = !ov;
  if (!ov) return;
  $("byBox").textContent = "";
  $("byBox").hidden = !!st.project;
  const seg = el("div", "mp-seg");
  seg.setAttribute("role", "group"); seg.setAttribute("aria-label", "Stack by");
  for (const [id, label] of [["project", "By project"], ["harness", "By harness"]]) {
    const b = el("button", null, label); b.type = "button"; b.setAttribute("aria-pressed", String(st.by === id)); b.dataset.fk = "by:" + id;
    b.addEventListener("click", () => { st.by = id; load(); });
    seg.append(b);
  }
  $("byBox").append(seg);
  const max = Math.max(1, Math.ceil(Math.max(0, ...ov.sampled.map((_, i) => ov.groups.reduce((a, g) => a + (g.values[i] ?? 0), 0)))));
  const host = $("chart");
  host.textContent = "";
  host.append(window.stackChart({ groups: ov.groups, sampled: ov.sampled, from: ov.from, bucketMs: ov.bucketMs, max, label: `Agents working over the last ${st.range === "24h" ? "24 hours" : "7 days"}, by ${st.project ? "agent" : st.by}`, unit: "working" }));
  const lg = $("legend");
  lg.textContent = "";
  ov.groups.forEach((g, j) => {
    const k = el("span", "key");
    const sw = el("i"); sw.style.background = window.colorOf(g, j);
    k.append(sw, `${g.name} ${fmtHours(g.hours)}`);
    lg.append(k);
  });
  if (!ov.groups.length) lg.append(el("span", "none", "No agent worked in this range."));
  const total = (ov.to - ov.from) / 3_600_000;
  $("cover").textContent = ov.tiles.sampledHours < total - 0.1
    ? `Minion sampled ${fmtHours(ov.tiles.sampledHours)} of these ${fmtHours(total)}; the hatched columns were not sampled (Minion was not running or the Mac slept), they are not idle time.`
    : "";
}

function agentLink(a) {
  const r = el("div", "agent");
  r.tabIndex = 0;
  r.dataset.fk = "agent:" + a.key;
  r.setAttribute("role", "link");
  const label = a.worktree ? a.worktree : a.harnessName ?? a.provider ?? "agent";
  r.setAttribute("aria-label", `${a.harnessName ?? a.provider}${a.worktree ? " in worktree " + a.worktree : ""}, ${a.state}, active ${a.active}%. Open its page`);
  r.append(window.providerIcon(a.provider, a.state), el("span", "an", label));
  if (a.harnessName && a.worktree) r.append(el("span", "hn", a.harnessName));
  if (a.tmux) r.append(el("span", "tm", `${a.tmux.session}:${a.tmux.window}.${a.tmux.pane}`));
  r.append(el("span", "st " + a.state, a.state), el("span", "pct", `${a.active}%`), el("span", "hrs", fmtHours(a.hours)));
  const go = () => window.minion.call("openAgent", a.key).catch(() => {});
  r.addEventListener("click", go);
  r.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
  return r;
}

function drawProjects() {
  const box = $("projs");
  box.textContent = "";
  $("projSec").hidden = !ov || !ov.projects.length;
  if (!ov) return;
  $("projH").textContent = st.project ? "Agents" : "Projects";
  if (st.project) { const p = proj(); (p?.agents ?? []).forEach((a) => box.append(agentLink(a))); $("projSec").hidden = !p?.agents.length; return; }
  const top = Math.max(0.01, ...ov.projects.map((p) => p.hours));
  for (const p of ov.projects) {
    const row = el("div", "prow");
    row.tabIndex = 0;
    row.dataset.fk = "proj:" + p.key;
    row.setAttribute("role", "link");
    row.setAttribute("aria-label", `${p.name}, active ${p.active}%, ${fmtHours(p.hours)}, ${p.agents.length} agents. Open its page`);
    const bar = el("span", "bar"), fill = el("i"); fill.style.width = `${Math.round((100 * p.hours) / top)}%`; bar.append(fill);
    row.append(el("span", "nm", p.name), bar, el("span", "pct", `${p.active}%`), el("span", "hrs", fmtHours(p.hours)), el("span", "cnt", `${p.agents.length} agent${p.agents.length === 1 ? "" : "s"}`));
    const pick = () => openProject(p.key);
    row.addEventListener("click", pick);
    row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
    row.append(el("span", "chev", "›"));
    box.append(row);
  }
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

function drawHead() {
  const d = snap;
  $("back").hidden = !st.project;
  $("title").textContent = st.project ? (proj()?.name ?? "Project") : "Activity";
  $("ended").hidden = !!st.project || $("ended").hidden;
  $("rangeBox").textContent = "";
  $("rangeBox").append(window.rangeControl(st.range, (r) => { st.range = r; load(); }));
  $("sub").textContent = !d.at ? (d.stale ? `Could not list agents: ${d.error}` : "Looking…")
    : (d.since ? `Activity since ${new Date(d.since).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })} ${window.clock(d.since)}, kept across restarts` : "")
      + (d.stale ? ` · as of ${window.clock(d.at)} (${d.error})` : "");
  $("empty").hidden = !d.at || !!ov?.projects.length || d.counts.working + d.counts.idle > 0;
}

function draw() { window.keepFocus(() => { drawEnded(snap); drawHead(); drawTiles(); drawChart(); drawProjects(); }); }

// A project's page and back: the overview call is the same, filtered to the project and stacked by agent.
function openProject(key) { st.project = key; window.scrollTo(0, 0); load(); }
function closeProject() { const k = st.project; st.project = null; load(); setTimeout(() => document.querySelector(`[data-fk="${CSS.escape("proj:" + k)}"]`)?.focus({ preventScroll: true }), 120); }
$("back").addEventListener("click", closeProject);
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && st.project) closeProject(); });

let seq = 0;
function load() {
  const my = ++seq;
  window.minion.call("overview", { range: st.range, by: st.project ? "agent" : st.by, project: st.project }).then((o) => { if (my === seq) { ov = o; draw(); } }).catch((e) => { $("sub").textContent = String(e.message ?? e); });
}

window.minion.on("rows", (d) => { snap = d; load(); });
window.minion.call("refresh").then((d) => { snap = d; load(); }).catch((e) => { $("sub").textContent = String(e.message ?? e); });
