// One agent's own page (the hidden `agent` topic). An agent is its harness + its place and outlives its processes (operator, 2026-12-14), so this page holds
// the agent's history across all its runs (history.mjs agentView), the newest live run's details when it has one, and a Runs card. Opened by `#a-<hex>`.
// Text only (textContent), so nothing a row holds can become markup.
const $ = (id) => document.getElementById(id);
const el = window.mkEl;
const hm = window.clock;
const when = (ms) => { const d = new Date(ms); return d.toDateString() === new Date().toDateString() ? `today ${hm(ms)}` : `${d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })} ${hm(ms)}`; };
const span = (ms) => { const m = Math.round(ms / 60000); return m < 1 ? "<1 min" : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 1440)} d`; };
const ago = (ms) => `${span(Math.max(0, ms))} ago`;
const stateText = (g) => (g.state === "working" ? "working" : g.idleMs === null ? "idle" : `idle ${span(g.idleMs)}`);
const AID = /^#(a-[0-9a-f]{12})$/;

let data = { agents: [], at: 0 };
let key = AID.exec(location.hash)?.[1] ?? null;
let range = "24h";
let view = null; // the plugin's `agent` answer for `key`
let seq = 0;

function tile(label, value, sub) {
  const t = el("div", "mp-tile");
  t.append(el("div", "k", label), el("div", "big", value), el("div", "rs", sub ?? ""));
  return t;
}

function draw() {
  window.keepFocus(() => {
    const g = data.agents.find((x) => x.aid === key), rep = g?.runs[0];
    const id = view?.found ? view.id : null, at = data.at || view?.at || Date.now();
    const dl = $("dl");
    dl.textContent = "";
    $("tiles").textContent = "";
    $("kids").textContent = "";
    $("runs").textContent = "";
    $("chartSec").hidden = $("runsBox").hidden = $("kidsBox").hidden = true;
    const title = $("title");
    title.textContent = "";
    if (!rep && !id) {
      title.append(key ? (view ? "Agent not found" : "Agent") : "Agent not found");
      $("state").textContent = "";
      $("sub").textContent = !key || view ? "Minion has no record of this agent: it ended more than 7 days ago, or never ran." : "Looking…";
      return;
    }
    const who = rep ?? { harnessName: id.harnessName, provider: id.provider, project: id.project, worktree: id.worktree ? { short: id.worktree } : null, tmux: id.tmux };
    title.append(window.providerIcon(who.provider, g?.state), `${who.project}${who.worktree ? ` · ${who.worktree.short}` : ""}`);
    const st = $("state");
    st.textContent = g ? stateText(g) + (g.running > 1 ? ` · ${g.running} running` : "") : `Not running · last run ended ${ago(at - (id.ended ?? at))}`;
    st.className = g ? g.state : "ended";
    $("sub").textContent = `${who.harnessName ?? who.provider ?? "agent"}` + (who.tmux ? ` · tmux ${who.tmux.session}:${who.tmux.window}.${who.tmux.pane}` : "") + (data.stale && g ? ` · as of ${hm(at)} (${data.error})` : "");
    const rl = window.RANGE_WORDS[range][0], rlN = rl.replace(/ /g, "\u00a0"); // the range never wraps mid-unit
    const live = g ? g.runs : [];
    $("tiles").append(
      // Two tiles, not four (operator 2026-12-16: "this could be consolidated"): how much it worked (time, and that as a share of the range: the
      // duty cycle), and how long it has run (and how long it has been idle).
      // "19% (3 h)": the duty cycle and the working time it is (operator 2026-12-16: "Duty cycle could say 19% (3hrs) spent working over past xx hrs").
      tile("Duty cycle", view?.active == null ? (view?.found ? fmtSpan(view.workingMs) : "–") : `${view.active}% (${fmtSpan(view.workingMs)})`, `spent working over the last ${rlN}`),
      ...(view?.delegatedMs ? [tile("Delegated to MiniMax", fmtSpan(view.delegatedMs), `in the last ${rlN}; the grey bars in the chart`)] : []), // DELEG (operator, 2026-12-15)
      tile(rep ? "Running" : "Not running", rep?.started ? fmtSpan(at - rep.started) : "–",
        !g ? "its last run has ended" : [rep?.started ? `since ${when(rep.started)}` : "", g.state === "working" ? "working now" : g.idleMs === null ? "" : `idle ${fmtSpan(g.idleMs)}`].filter(Boolean).join(" · ")),
    );
    if (view?.found) {
      $("chartSec").hidden = false;
      $("rangeBox").textContent = "";
      $("rangeBox").append(window.rangeControl(range, (x) => { range = x; load(); }));
      const c = $("chart");
      c.textContent = "";
      c.append(window.stackChart({ groups: [{ key: "w", name: "Working", values: view.values }], sampled: null, from: view.from, bucketMs: view.bucketMs, max: 1, percent: true, unit: "not working", overlay: view.delegatedMs ? { name: "Delegated to MiniMax", values: view.delegated } : null, label: `Share of each ${view.bucketMs >= 3_600_000 ? "hour" : "5 minutes"} this agent was working, last ${rl}, across its runs` }));
      window.setNote($("chartH"), "Hatched columns: no sample of this agent (it was not running, or Minion was not). A restart continues the same chart.");
      if (view.runs?.length) {
        $("runsBox").hidden = false;
        for (const r of view.runs) {
          const tr = document.createElement("tr");
          for (const t of [when(r.started), r.ended == null ? "running" : when(r.ended), span((r.ended ?? at) - r.started), String(r.pid), r.aiSession ? String(r.aiSession).slice(0, 8) : "–"]) { const td = document.createElement("td"); td.textContent = t; tr.append(td); }
          if (r.ended == null) tr.className = "working";
          $("runs").append(tr);
        }
      }
    }
    const subs = live.flatMap((r) => r.children.map((c) => ({ c, of: r })));
    $("kidsBox").hidden = !subs.length;
    for (const { c } of subs) {
      const tr = document.createElement("tr");
      const ic = document.createElement("td");
      ic.append(window.providerIcon(c.provider, c.state));
      const nm = document.createElement("td"); nm.textContent = `${c.harnessName ?? c.provider ?? "agent"} · ${c.project}`; nm.className = "pn";
      const sc = document.createElement("td"); sc.textContent = c.state === "working" ? "working" : c.idleMs == null ? "idle" : `idle ${span(c.idleMs)}`; sc.className = c.state + " st";
      tr.append(ic, nm, sc);
      $("kids").append(tr);
    }
    const item = (k, v, cls) => { if (v == null || v === "") return; const dt = document.createElement("dt"), dd = document.createElement("dd"); dt.textContent = k; dd.textContent = v; if (cls) dd.className = cls; dl.append(dt, dd); };
    item("Harness", who.harnessName);
    item("Provider", who.provider ?? "unknown", who.provider ? "" : "unk");
    if (who.tmux) item("tmux", `${who.tmux.session}:${who.tmux.window}.${who.tmux.pane}${who.tmux.windowName && who.tmux.windowName !== who.tmux.session ? ` · ${who.tmux.windowName}` : ""}`);
    item("Project", who.project);
    if (rep) {
      item("Folder", rep.cwd);
      if (rep.worktree) item("Worktree", `${rep.worktree.name} (${rep.worktree.dir})`);
      item("Account", !rep.matched ? "unknown (no AI session log matched)" : rep.account, rep.accountId ? "" : "unk");
      item("Model", rep.matched ? rep.model : "unknown", rep.matched ? "" : "unk");
      // In-process sub-agents working now, by model (operator 2026-12-16: the count belongs on the agent's details, not the popover row).
      const sm = live.flatMap((r) => r.subagents ?? []), by = new Map();
      for (const m of sm) by.set(m, (by.get(m) ?? 0) + 1);
      if (sm.length) item("Sub-agents", `${sm.length} working · ${[...by].map(([m, n]) => (n > 1 ? `${m} ×${n}` : m)).join(", ")}`);
    } else if (who.worktree) item("Worktree", who.worktree.short);
    if (g?.state === "working" && g.activeSince) item("Active", `${span(Math.max(0, at - g.activeSince))} without a break`); // apart from the duty cycle (operator 2026-12-16)
    if (view?.duty != null) item("Duty cycle", `${view.duty}% over the last 2 h`);
    if (rep) {
      item("Last log write", rep.lastActive ? `${when(rep.lastActive)} (${ago(at - rep.lastActive)})` : "");
      item("CPU", `${rep.cpu.toFixed(1)}%`);
      item("AI session", rep.aiSession ?? "");
      item("Log folder", rep.root ?? "");
      item("Started", rep.started ? `${when(rep.started)} (${ago(at - rep.started)})` : "");
      item("Process", String(rep.pid));
      item("Command", rep.cmd, "mono");
    } else if (id) {
      item("Last run ended", when(id.ended ?? at));
      item("Process", String(id.pid));
    }
  });
}

// The plugin's history for this agent: re-asked when the range or a round changes.
function load() {
  if (!key) return;
  const my = ++seq;
  window.minion.call("agent", { key, range }).then((v) => { if (my === seq) { view = v; draw(); } }).catch(() => {});
}
const take = (d) => { data = d; load(); draw(); };
window.addEventListener("hashchange", () => { key = AID.exec(location.hash)?.[1] ?? null; view = null; load(); draw(); });
$("back").addEventListener("click", () => window.minion.call("openAgents").catch(() => {}));
document.addEventListener("keydown", (e) => { if (e.key === "Escape") window.minion.call("openAgents").catch(() => {}); });
window.minion.on("rows", take);
window.minion.call("refresh").then(take).catch((e) => { $("sub").textContent = String(e.message ?? e); });
draw();
$("back").focus({ preventScroll: true, focusVisible: false });
