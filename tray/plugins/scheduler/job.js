// Hidden job page (SC19): operator prompt from schedules.json, history from runs.json / *.log.
const $ = (id) => document.getElementById(id);
const el = (tag, text, attrs = {}) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; Object.assign(e, attrs); return e; };
const call = (m, a) => window.minion.call(m, a);
const NS = "http://www.w3.org/2000/svg";
const mk = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
function lucide(children) {
  const svg = mk("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" });
  for (const c of children) svg.append(c);
  return svg;
}
const ICONS = {
  edit: () => lucide([mk("path", { d: "M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" }), mk("path", { d: "m15 5 4 4" })]),
  play: () => lucide([mk("polygon", { points: "6 3 20 12 6 21 6 3" })]),
  square: () => lucide([mk("rect", { width: "18", height: "18", x: "3", y: "3", rx: "2" })]),
  trash: () => lucide([
    mk("path", { d: "M3 6h18" }), mk("path", { d: "M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" }), mk("path", { d: "M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" }),
    mk("line", { x1: "10", x2: "10", y1: "11", y2: "17" }), mk("line", { x1: "14", x2: "14", y1: "11", y2: "17" }),
  ]),
};
function ibtn(label, icon, fn, extraClass) {
  const b = el("button");
  b.type = "button";
  b.className = extraClass ? `ibtn ${extraClass}` : "ibtn";
  b.setAttribute("aria-label", label);
  b.title = label;
  b.append(icon());
  b.onclick = fn;
  return b;
}
function openJobEditor(job) {
  window.minion.ui.openDialog({
    file: "editor.html",
    title: job ? "Edit job" : "New job",
    width: 400,
    height: 640,
    minHeight: 400,
    query: job?.id ? { mode: "job", id: job.id } : { mode: "job" },
  });
}
function openScheduleEditor(job, sched) {
  window.minion.ui.openDialog({
    file: "editor.html",
    title: sched ? "Edit schedule" : "Add schedule",
    width: 400,
    height: 520,
    minHeight: 400,
    query: sched?.id ? { mode: "schedule", id: sched.id, jobId: job.id } : { mode: "schedule", jobId: job.id },
  });
}
async function runNow(s) {
  try { await call("runNow", { id: s.id }); } catch (e) { $("sub").textContent = e.message || "the plugin did not answer"; }
}
async function cancel(s) {
  await call("cancel", { id: s.id });
}
async function remove(s) {
  try { await call("removeJob", { id: s.id }); goJobs(); } catch (e) { $("sub").textContent = e.message || "the plugin did not answer"; }
}
const fmt = (iso) => (iso ? iso.replace("T", " ").slice(0, 16) : "");
// S5: a job an agent added says so (the runtime after "mcp:", and when); an operator's job shows nothing.
const addedLine = (s) => (typeof s?.createdBy === "string" && s.createdBy.startsWith("mcp:") ? `Added by ${s.createdBy.slice(4)}${s.createdAt ? ` · ${fmt(s.createdAt)}` : ""}` : "");
const dur = (ms, live) => {
  if (live) return "—";
  if (!ms) return "";
  if (ms < 60_000) return `${Math.max(1, Math.round(ms / 1000))} s`;
  return `${Math.round(ms / 60_000)} min`;
};

function jobId() {
  return (location.hash || "").replace(/^#/, "");
}

function lastOf(s) {
  if (s?.running) return { cls: "chip run", text: "running" };
  const r = s?.lastRun;
  if (!r) return { cls: "chip muted", text: "never run" };
  const failed = /^(failed|missed|timed out|cancelled)/.test(r.result);
  const cls = r.ok === true ? "chip ok" : r.ok === false || failed ? "chip down" : r.result === "ok" ? "chip ok" : "chip down";
  return { cls, text: r.result || "never run" };
}

function goJobs() {
  call("openJobs");
}

// E79: the exact text a run sends, from the engine's own preview (never built here, so it cannot drift).
let current = null;
let fullSeq = 0; // only the latest call may write, or overlapping calls append twice
async function showFull() {
  const body = $("fullBody");
  const mySeq = ++fullSeq;
  body.textContent = "";
  if (!current) return;
  const trig = (current.schedules || []).find((x) => x.when?.kind === "trigger");
  const args = { id: current.id, promptOnly: true };
  if (trig) args.when = trig.when;
  try {
    const p = await call("preview", args);
    if (mySeq !== fullSeq) return;
    const footer = p.footer || "";
    const mine = el("pre", footer ? p.prompt.slice(0, p.prompt.length - footer.length) : p.prompt);
    mine.id = "fullMine";
    body.append(mine);
    if (footer) {
      const label = el("div", "Added by Minion");
      label.id = "fullLabel"; label.className = "by";
      const rest = el("pre", footer.replace(/^\s*---\s*/, ""));
      rest.id = "fullFooter";
      body.append(label, rest);
    }
  } catch (e) {
    if (mySeq !== fullSeq) return;
    const m = e.message || "the plugin did not answer";
    body.append(el("div", m === "project not found" ? "Can't build the full prompt: project not found. This job's project is no longer in Minion's project list." : m));
  }
}
$("fullPrompt").addEventListener("toggle", () => { if ($("fullPrompt").open) showFull(); });

function paint(s, runs) {
  current = s;
  if ($("fullPrompt").open) showFull(); else { fullSeq++; $("fullBody").textContent = ""; }
  $("title").textContent = s.name;
  $("title").title = s.name;
  $("jobId").textContent = s.id;
  $("jobId").title = s.id;
  const last = lastOf(s);
  const st = $("state");
  st.textContent = "";
  const chip = el("span", last.text); chip.className = last.cls;
  st.append(chip);
  const ops = $("ops");
  ops.textContent = "";
  ops.append(
    ibtn("Edit job", ICONS.edit, () => openJobEditor(s)),
    s.running
      ? ibtn("Cancel", ICONS.square, () => cancel(s))
      : ibtn("Run now", ICONS.play, () => runNow(s)),
    ibtn("Delete job", ICONS.trash, () => remove(s), "danger-ico"),
  );
  const bits = [s.projectName ?? "project not found", s.agent?.cli].filter(Boolean);
  if (s.accountName) bits.push(s.accountName);
  $("sub").textContent = bits.join(" · ");
  const added = addedLine(s);
  $("added").textContent = added;
  $("added").hidden = !added;
  const prompt = (s.prompt && String(s.prompt)) || "";
  $("prompt").textContent = prompt.trim() ? prompt : "No prompt.";
  const ofJob = (s.schedules || []).filter((x) => x.jobId === s.id);
  const schedRows = $("schedRows");
  schedRows.textContent = "";
  $("schedEmpty").hidden = ofJob.length > 0;
  for (const sch of ofJob) {
    const row = el("div");
    row.className = "sched-row" + (sch.enabled ? "" : " off");
    const lab = el("span", sch.whenLabel || "On trigger");
    lab.className = "when";
    lab.title = sch.whenLabel || "On trigger";
    const en = el("input");
    en.type = "checkbox";
    en.checked = sch.enabled === true;
    en.setAttribute("aria-label", `Enable, ${sch.whenLabel || "On trigger"}`);
    en.onchange = async () => {
      try { await call("saveSchedule", { ...sch, jobId: s.id, enabled: en.checked }); }
      catch (e) { $("sub").textContent = e.message || "the plugin did not answer"; en.checked = sch.enabled === true; }
    };
    const edit = ibtn("Edit schedule", ICONS.edit, () => openScheduleEditor(s, sch));
    const del = ibtn("Delete schedule", ICONS.trash, async () => {
      try { await call("removeSchedule", { id: sch.id }); } catch (e) { $("sub").textContent = e.message || "the plugin did not answer"; }
    }, "danger-ico");
    row.append(lab, en, edit, del);
    schedRows.append(row);
  }
  $("addSched").onclick = () => openScheduleEditor(s, null);
  const body = $("runs"); body.textContent = "";
  $("log").hidden = true;
  $("log").textContent = "";
  const histBh = $("histBox").querySelector(".mp-bh");
  for (const b of [...histBh.querySelectorAll("button")]) b.remove();
  let rows = Array.isArray(runs) ? [...runs] : [];
  if (s.running) {
    const live = rows.find((r) => r.result === "running") || {
      start: "", durationMs: 0, result: "running", progress: s.progress, live: true,
    };
    live.progress = s.progress || live.progress;
    live.live = true;
    rows = [live, ...rows.filter((r) => r !== live && r.result !== "running")];
  }
  const empty = !rows.length;
  $("histEmpty").hidden = !empty;
  $("histTable").hidden = empty;
  for (const r of rows) {
    const tr = el("tr");
    const live = r.live || r.result === "running";
    const resultText = r.detail && r.result !== "ok" ? `${r.result}: ${r.detail}` : (live ? "running" : r.result);
    const result = el("td");
    const rchip = el("span", resultText); rchip.className = live ? "chip run" : /^(failed|missed|timed out|cancelled)/.test(r.result) ? "chip down" : r.result === "ok" ? "chip ok" : "chip muted";
    result.append(rchip);
    const sum = el("td");
    const summary = r.outcome?.summary ?? "";
    if (summary) sum.append(el("span", summary));
    if (r.outcomeFrom === "mcp" || r.outcomeFrom === "file") {
      if (summary) sum.append(" ");
      const mark = el("span", r.outcomeFrom === "mcp" ? "MCP" : "file");
      mark.className = "muted";
      sum.append(mark);
    }
    const prog = el("td", live ? (s.progress || r.progress || "") : (r.progress || ""));
    if (live) { prog.setAttribute("aria-live", "polite"); prog.setAttribute("aria-atomic", "true"); }
    const runTd = el("td", r.id || "—");
    runTd.title = r.id || "—";
    tr.append(runTd, el("td", fmt(r.start)), el("td", dur(r.durationMs, live)), result, sum, prog);
    body.append(tr);
  }
  const logged = rows.find((r) => r.log && r.id);
  if (logged) {
    const b = el("button", "Log");
    b.type = "button";
    b.setAttribute("aria-label", `Log for run started ${fmt(logged.start)}`);
    b.onclick = async () => {
      $("log").hidden = false;
      $("log").textContent = await call("log", { id: s.id, run: logged.id });
    };
    histBh.append(b);
  }
}

async function load() {
  const id = jobId();
  if (!id) { goJobs(); return; }
  $("sub").textContent = $("sub").textContent || "Looking…";
  let data;
  try { data = await call("list"); } catch (e) {
    $("sub").textContent = e.message || "the plugin did not answer";
    return;
  }
  const s = (data.jobs || []).find((x) => x.id === id);
  if (!s) { goJobs(); return; }
  s.schedules = (data.schedules || []).filter((x) => x.jobId === id);
  let runs = [];
  try { runs = await call("runs", { id }); } catch { runs = []; }
  paint(s, runs);
}

$("back").addEventListener("click", goJobs);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") goJobs(); });
window.addEventListener("hashchange", () => load());
window.minion.on("changed", () => load());
load();
$("back").focus({ preventScroll: true, focusVisible: false });
