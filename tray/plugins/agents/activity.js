// The Activity page: the overview, organised like Usage's top page (operator, 2026-12-14: "same organization and navigation structure"). Tiles, one stacked
// chart over the range (2 h and 24 h in 5-minute columns, 7 d in 1-hour columns, by project or by harness), then two cards: Top agents (a row opens that agent's page on
// the Agents topic) and Top projects (a row opens the project's page in the core Projects topic). Nothing here filters the page. The numbers come from the
// plugin's `overview` call (history.mjs); this file only draws them.
// Text only (textContent / createElementNS).
const $ = (id) => document.getElementById(id);
const el = window.mkEl;
const st = { range: "24h", by: "project" };
let snap = { at: 0, counts: { working: 0, idle: 0 } }, ov = null;
let solo = null; // the legend key shown alone, or null for all

function tile(label, value, sub) {
  const t = el("div", "mp-tile");
  t.append(el("div", "k", label), el("div", "big", value), el("div", "rs", sub ?? ""));
  return t;
}

function drawTiles() {
  const box = $("tiles");
  box.textContent = "";
  if (!ov) return;
  const rl = window.RANGE_WORDS[st.range][0], t = ov.tiles;
  box.append(
    tile("Working now", String(ov.now.working), `of ${ov.now.running} running`),
    tile("Agent-hours", fmtHours(t.hours), `of work in the last ${rl}`),
    ...(t.delegatedMs ? [tile("Delegated to MiniMax", fmtHours(t.delegatedMs / 3_600_000), `of sub-agent work in the last ${rl}; the grey bars`)] : []), // DELEG (operator, 2026-12-15)
    tile("Duty cycle", t.active == null ? "–" : `${t.active}%`, "of sampled time with an agent working"),
  );
}

function drawChart() {
  const sec = $("chartSec");
  sec.hidden = !ov;
  if (!ov) return;
  $("byBox").textContent = "";
  const seg = el("div", "mp-seg");
  seg.setAttribute("role", "group"); seg.setAttribute("aria-label", "Stack by");
  for (const [id, label] of [["project", "By project"], ["harness", "By harness"]]) {
    const b = el("button", null, label); b.type = "button"; b.setAttribute("aria-pressed", String(st.by === id)); b.dataset.fk = "by:" + id;
    b.addEventListener("click", () => { st.by = id; solo = null; load(); });
    seg.append(b);
  }
  $("byBox").append(seg);
  if (solo && !ov.groups.some((g) => g.key === solo)) solo = null;
  // Solo keeps every group in place (zeroed) so each keeps its colour; the axis fits what is shown.
  const shown = ov.groups.map((g) => (!solo || g.key === solo ? g : { ...g, values: g.values.map((v) => (v == null ? v : 0)) }));
  const max = Math.max(1, Math.ceil(Math.max(0, ...ov.sampled.map((_, i) => shown.reduce((a, g) => a + (g.values[i] ?? 0), 0)))));
  const host = $("chart");
  host.textContent = "";
  const only = solo ? ov.groups.find((g) => g.key === solo)?.name : null;
  host.append(window.stackChart({ overlay: ov.tiles.delegatedMs ? { name: "Delegated to MiniMax", values: ov.delegated } : null, groups: shown, sampled: ov.sampled, from: ov.from, bucketMs: ov.bucketMs, max, label: `Agents working over the last ${window.RANGE_WORDS[st.range][1]}, by ${st.by}${only ? `, ${only} only` : ""}`, unit: "working" }));
  const lg = $("legend");
  lg.textContent = "";
  ov.groups.forEach((g, j) => {
    const k = el("button", "key" + (solo && solo !== g.key ? " off" : ""));
    k.type = "button"; k.dataset.fk = "key:" + g.key;
    k.setAttribute("aria-pressed", String(solo === g.key));
    const rl = window.RANGE_WORDS[st.range][1], who = st.by === "harness" ? `${g.name} agents` : `Agents in ${g.name}`;
    k.title = `${who} worked ${fmtHours(g.hours)} in the last ${rl}, added up across agents. ${solo === g.key ? "Click to show all." : `Click to show only ${g.name}.`}`;
    const sw = el("i"); sw.style.background = window.colorOf(g, j);
    k.append(sw, g.name, el("small", null, fmtHours(g.hours)));
    k.addEventListener("click", () => { solo = solo === g.key ? null : g.key; window.keepFocus(drawChart); });
    lg.append(k);
  });
  if (!ov.groups.length) lg.append(el("span", "none", "No agent worked in this range."));
  const total = (ov.to - ov.from) / 3_600_000;
  window.setNote($("chartH"), "Each column is how many agents were working at that time. The time beside each name is how long its agents worked in this range, added up: two agents working 10 min each make 20 min. Click a name to show only it."
    + (ov.tiles.sampledHours < total - 0.1
      ? ` Minion sampled ${fmtHours(ov.tiles.sampledHours)} of these ${fmtHours(total)}; the hatched columns were not sampled (Minion was not running or the Mac slept), they are not idle time.`
      : ""));
}

// One row of either card: lead (icon), name, bar, Active %, hours. `go` null: drawn greyed, no link.
function topRow({ lead, name, sub, top, hours, active, ended, fk, label, go }) {
  const r = el("div", "prow" + (ended || !go ? " dim" : ""));
  r.dataset.fk = fk;
  r.append(lead ?? el("span", "pico dot"), el("span", "nm", name));
  if (sub) r.lastChild.append(el("small", null, sub));
  const bar = el("span", "bar"), fill = el("i"); fill.style.width = `${Math.round((100 * hours) / top)}%`; bar.append(fill);
  r.append(bar, el("span", "pct", `${active}%`), el("span", "hrs", fmtHours(hours)));
  if (go) {
    r.tabIndex = 0;
    r.setAttribute("role", "link");
    r.setAttribute("aria-label", label);
    r.addEventListener("click", go);
    r.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
  }
  return r;
}
const call = (m, a) => window.minion.call(m, a).catch(() => {});

function drawCols() {
  $("cols").hidden = !ov || (!ov.agents.length && !ov.projects.length);
  const ab = $("topAgents"), pb = $("topProjs");
  ab.textContent = pb.textContent = "";
  if (!ov) return;
  const atop = Math.max(0.01, ...ov.agents.map((a) => a.hours));
  for (const a of ov.agents) {
    const ended = a.state === "ended", what = a.harnessName ?? a.provider ?? "agent";
    ab.append(topRow({
      lead: window.providerIcon(a.provider, a.state), name: a.project + (a.worktree ? ` · ${a.worktree}` : ""), sub: a.worktree ? "" : a.harnessName ?? "",
      top: atop, hours: a.hours, active: a.active, ended, fk: "agent:" + a.key,
      label: `${what} in ${a.project}${a.worktree ? ", worktree " + a.worktree : ""}, ${a.state}, duty cycle ${a.active}%. Open its page`,
      go: () => call("openAgent", a.key),
    }));
  }
  if (!ov.agents.length) ab.append(el("div", "none", "No agent worked in this range."));
  const ptop = Math.max(0.01, ...ov.projects.map((p) => p.hours));
  for (const p of ov.projects) {
    pb.append(topRow({
      name: p.name, top: ptop, hours: p.hours, active: p.active, fk: "proj:" + p.key,
      label: `${p.name}, duty cycle ${p.active}%, ${fmtHours(p.hours)}. Open its project page`,
      go: p.id ? () => call("openProject", p.id) : null,
    }));
  }
  if (!ov.projects.length) pb.append(el("div", "none", "No agent worked in this range."));
}
$("allAgents").addEventListener("click", () => call("openAgents"));
$("allProjs").addEventListener("click", () => call("openProjects"));

function drawHead() {
  const d = snap;
  $("rangeBox").textContent = "";
  $("rangeBox").append(window.rangeControl(st.range, (r) => { st.range = r; load(); }));
  // Only status stays on the page (looking, an error, stale data); the history note sits behind a "?" by the title (operator 2026-12-15).
  $("sub").textContent = !d.at ? (d.stale ? `Could not list agents: ${d.error}` : "Looking…") : d.stale ? `As of ${window.clock(d.at)} (${d.error})` : "";
  $("sub").hidden = !$("sub").textContent;
  window.setNote($("pageH"), d.since ? `Activity since ${new Date(d.since).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })} ${window.clock(d.since)}, kept across restarts.` : "");
  $("empty").hidden = !d.at || !!ov?.agents.length || d.counts.working + d.counts.idle > 0;
}

function draw() { window.keepFocus(() => { drawHead(); drawTiles(); drawChart(); drawCols(); }); }

let seq = 0;
function load() {
  const my = ++seq;
  window.minion.call("overview", { range: st.range, by: st.by }).then((o) => { if (my === seq) { ov = o; draw(); } }).catch((e) => { $("sub").textContent = String(e.message ?? e); $("sub").hidden = false; });
}

window.minion.on("rows", (d) => { snap = d; load(); });
window.minion.call("refresh").then((d) => { snap = d; load(); }).catch((e) => { $("sub").textContent = String(e.message ?? e); $("sub").hidden = false; });

// The settings cog sits after the range switch, at the right of the title row; the sheet it opens is the host's (minion.ui.openSettings), and the cog is drawn only when the plugin has preferences.
{
  const cog = $("cog");
  const NS = "http://www.w3.org/2000/svg", mk = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
  const svg = mk("svg", { viewBox: "0 0 24 24", width: 16, height: 16, fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" });
  svg.append(mk("path", { d: "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" }), mk("circle", { cx: 12, cy: 12, r: 3 }));
  cog.append(svg);
  cog.addEventListener("click", () => window.minion.ui.openSettings());
  window.minion.prefs.get().then((p) => { cog.hidden = !p.preferences.length; }, () => {});
}
