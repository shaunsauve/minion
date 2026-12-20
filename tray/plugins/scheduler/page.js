// PLUG-3: the Scheduler page. Everything is drawn with textContent (P11 spirit); nothing from a schedule or a log is ever HTML.
const $ = (id) => document.getElementById(id);
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
let data = { schedules: [], projects: [], accounts: [], clis: [], sources: [] };
let editing = null; // the schedule being edited, or {} for a new one
let shownHash = null; // hash of the command the operator was shown for the current values
let viewing = null;
let sheetOpen = false;
let sheetOpener = null;
let pickedProject = "";
let comboHits = [];
let comboActive = -1;
let comboOpen = false;

const el = (tag, text, attrs = {}) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; Object.assign(e, attrs); return e; };
const fmt = (iso) => (iso ? iso.replace("T", " ").slice(0, 16) : "");
const call = (m, a) => window.minion.call(m, a);
const say = (t) => { $("msg").textContent = t ?? ""; };

function lastCell(s) {
  if (s.running) return { cls: "chip run", text: "running" };
  const r = s.lastRun;
  if (!r) return { cls: "chip muted", text: "—" };
  const failed = /^(failed|missed|timed out|cancelled)/.test(r.result);
  const cls = r.ok === true ? "chip ok" : r.ok === false || failed ? "chip down" : r.result === "ok" ? "chip ok" : "chip down";
  const text = r.summary || r.result;
  return { cls, text };
}

async function refresh() {
  data = await call("list");
  const rows = $("rows"); rows.textContent = "";
  $("empty").hidden = data.schedules.length > 0;
  for (const s of data.schedules) {
    const tr = el("tr");
    tr.dataset.id = s.id;
    const last = lastCell(s);
    const chip = el("span", last.text); chip.className = last.cls;
    const lastTd = el("td"); lastTd.append(chip);
    tr.append(
      el("td", s.name + (s.enabled ? "" : " (off)")),
      el("td", s.whenLabel || ""),
      el("td", s.projectName ?? "project not found"),
      el("td", s.agent.cli + (s.accountName ? ` · ${s.accountName}` : "")),
      el("td", s.running ? "running" : s.when?.kind === "trigger" && s.enabled ? "on trigger" : s.enabled ? fmt(s.nextRun) : ""),
      lastTd,
    );
    const td = el("td");
    const btn = (t, fn) => { const b = el("button", t); b.onclick = fn; td.append(b); };
    btn("Edit", () => edit(s, td.querySelector("button")));
    btn("Runs", () => showRuns(s));
    if (s.running) btn("Cancel", async () => { await call("cancel", { id: s.id }); refresh(); });
    else btn("Run now", async () => { try { await call("runNow", { id: s.id }); } catch (e) { alert_(e.message); } refresh(); });
    btn("Delete", async () => { try { await call("remove", { id: s.id }); } catch (e) { alert_(e.message); } if (editing?.id === s.id) closeSheet(true); refresh(); });
    tr.append(td); rows.append(tr);
  }
  $("sub").textContent = data.schedules.length
    ? `${data.schedules.filter((s) => s.enabled).length} on · ${data.schedules.length} total`
    : "One prompt, one project, one harness. Extra steps belong in the skill the prompt names.";
  if (viewing) showRuns(data.schedules.find((s) => s.id === viewing.id) ?? null, true);
}
function alert_(t) { $("empty").hidden = false; $("empty").textContent = t; }

function fill(sel, items, val) {
  sel.textContent = "";
  for (const [v, label, disabled] of items) { const o = el("option", label); o.value = v; o.disabled = !!disabled; sel.append(o); }
  sel.value = val ?? items.find((i) => !i[2])?.[0] ?? "";
}

function fillSources(source, event) {
  const srcs = data.sources?.length ? data.sources : [{ id: "webhook", label: "Webhook", events: [{ id: "post", label: "POST" }] }];
  fill($("source"), srcs.map((s) => [s.id, s.label]), source ?? srcs[0]?.id);
  fillEvents(event);
}
function fillEvents(event) {
  const src = (data.sources ?? []).find((s) => s.id === $("source").value);
  const evs = src?.events?.length ? src.events : [{ id: "post", label: "POST" }];
  fill($("event"), evs.map((e) => [e.id, e.label]), event ?? evs[0]?.id);
}

function subsequence(hay, needle) {
  const h = (hay || "").toLowerCase();
  const n = needle.toLowerCase();
  let from = 0, first = -1, last = -1;
  for (const ch of n) {
    const i = h.indexOf(ch, from);
    if (i < 0) return null;
    if (first < 0) first = i;
    last = i;
    from = i + 1;
  }
  return { first, span: last - first + 1 };
}

function rankProjects(query) {
  const q = query.trim();
  const items = data.projects.slice();
  if (!q) return items.sort((a, b) => a.name.localeCompare(b.name));
  const scored = [];
  for (const p of items) {
    const inName = subsequence(p.name, q);
    const inPath = subsequence(p.path, q);
    if (!inName && !inPath) continue;
    const hit = inName || inPath;
    scored.push({ p, where: inName ? 0 : 1, first: hit.first, span: hit.span });
  }
  scored.sort((a, b) => a.where - b.where || a.first - b.first || a.span - b.span || a.p.name.localeCompare(b.p.name));
  return scored.map((x) => x.p);
}

function setComboExpanded(on) {
  comboOpen = on;
  $("project").setAttribute("aria-expanded", on ? "true" : "false");
  if (!on) $("project").removeAttribute("aria-activedescendant");
}

function collapseCombo() {
  $("projectList").hidden = true;
  $("projectList").textContent = "";
  comboHits = [];
  comboActive = -1;
  setComboExpanded(false);
}

function markActive() {
  const list = $("projectList");
  const opts = [...list.querySelectorAll('[role="option"]')];
  opts.forEach((o, i) => {
    o.setAttribute("aria-selected", i === comboActive ? "true" : "false");
    if (i === comboActive) {
      $("project").setAttribute("aria-activedescendant", o.id);
      o.scrollIntoView({ block: "nearest" });
    }
  });
  if (comboActive < 0) $("project").removeAttribute("aria-activedescendant");
}

function paintProjectList() {
  const field = $("project");
  const list = $("projectList");
  const status = $("projectStatus");
  const emptyCat = !data.projects.length;
  list.textContent = "";
  if (emptyCat) {
    field.disabled = true;
    field.placeholder = "Filter by name or path";
    status.hidden = false;
    status.textContent = "No projects registered. Add one in Projects, then come back.";
    list.hidden = true;
    setComboExpanded(false);
    return;
  }
  field.disabled = false;
  status.hidden = true;
  status.textContent = "";
  comboHits = rankProjects(field.value);
  if (!comboHits.length) {
    const st = el("div", "No project matches.");
    st.id = "projectNoMatch";
    st.setAttribute("role", "status");
    list.append(st);
    list.hidden = false;
    comboActive = -1;
    setComboExpanded(true);
    field.removeAttribute("aria-activedescendant");
    return;
  }
  comboHits.forEach((p, i) => {
    const opt = el("div");
    opt.setAttribute("role", "option");
    opt.id = `projectOpt-${i}`;
    opt.setAttribute("aria-selected", "false");
    opt.append(el("span", p.name));
    const path = el("span", p.path || "");
    path.className = "mp-combo-path";
    if (p.path) path.title = p.path;
    opt.append(path);
    opt.onmousedown = (e) => { e.preventDefault(); commitProject(p); };
    list.append(opt);
  });
  if (comboActive >= comboHits.length) comboActive = comboHits.length - 1;
  if (comboActive < 0) comboActive = 0;
  list.hidden = false;
  setComboExpanded(true);
  markActive();
}

function commitProject(p) {
  pickedProject = p.id;
  $("project").value = p.name;
  collapseCombo();
  invalidate();
}

function syncPickedFromField() {
  const p = data.projects.find((x) => x.id === pickedProject);
  if (!p || $("project").value !== p.name) pickedProject = "";
}

function setPageInert(on) {
  for (const n of document.body.children) {
    if (n === $("edSheet") || n === $("edBackdrop")) continue;
    n.inert = on;
  }
}

function sheetItems() {
  return [...$("edSheet").querySelectorAll("button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary")].filter((n) => {
    if (n.closest("[hidden]")) return false;
    const d = n.closest("details");
    if (d && !d.open && n.tagName !== "SUMMARY") return false;
    return true;
  });
}

function coverWindow(on) { window.minion.ui.coverWindow?.(on); }

function closeSheet(quiet = false) {
  if (!sheetOpen) return;
  sheetOpen = false;
  coverWindow(false);
  collapseCombo();
  editing = null;
  const bd = $("edBackdrop"), sh = $("edSheet");
  const finish = () => {
    bd.hidden = true; sh.hidden = true;
    bd.classList.remove("leaving"); sh.classList.remove("leaving");
    setPageInert(false);
    if (!quiet) {
      const op = sheetOpener;
      (op && op.isConnected ? op : $("new")).focus();
    }
  };
  if (quiet || matchMedia("(prefers-reduced-motion: reduce)").matches) { finish(); return; }
  bd.classList.add("leaving"); sh.classList.add("leaving");
  setTimeout(finish, 140);
}

function showEdSheet() {
  const bd = $("edBackdrop"), sh = $("edSheet");
  bd.classList.remove("leaving"); sh.classList.remove("leaving");
  bd.hidden = false; sh.hidden = false;
  sheetOpen = true;
  coverWindow(true);
  setPageInert(true);
  $("name").focus();
}

function edit(s, opener) {
  editing = s ?? {};
  sheetOpener = opener || $("new");
  $("advanced").open = false;
  $("edTitle").textContent = s ? "Edit schedule" : "New schedule";
  $("name").value = s?.name ?? ""; $("prompt").value = s?.prompt ?? ""; $("model").value = s?.agent.model ?? "";
  $("timeout").value = s?.timeoutMin ?? 30;
  const proj = data.projects.find((p) => p.id === s?.project);
  pickedProject = proj ? proj.id : "";
  $("project").value = proj ? proj.name : "";
  collapseCombo();
  paintProjectList();
  collapseCombo();
  $("projectStatus").hidden = !!data.projects.length;
  if (!data.projects.length) {
    $("project").disabled = true;
    $("projectStatus").hidden = false;
    $("projectStatus").textContent = "No projects registered. Add one in Projects, then come back.";
  } else {
    $("project").disabled = false;
    $("projectStatus").hidden = true;
  }
  fill($("cli"), data.clis.map((c) => [c.cli, c.supported ? c.cli : `${c.cli} (unsupported: ${c.reason})`, !c.supported]), s?.agent.cli);
  fillAccounts(s?.agent.account);
  fillModes(s?.agent.permissionMode);
  const w = s?.when ?? { kind: "daily", time: "07:30" };
  $("kind").value = w.kind; $("every").value = w.everyMin ?? 60; $("time").value = w.time ?? "07:30"; $("dates").value = (w.dates ?? []).join("\n");
  $("onceAt").value = w.at ?? w.dates?.[0] ?? "";
  fillSources(w.source, w.event);
  $("wDays").textContent = "";
  $("wDays").setAttribute("role", "group");
  $("wDays").setAttribute("aria-label", "Weekdays");
  const picked = w.days ?? ["mon", "tue", "wed", "thu", "fri"];
  for (const d of DAYS) {
    const l = el("label");
    const c = el("input");
    c.type = "checkbox";
    c.value = d;
    c.checked = picked.includes(d);
    l.append(c, document.createTextNode(d[0].toUpperCase() + d.slice(1, 3)));
    $("wDays").append(l);
  }
  $("enabled").checked = s?.enabled === true;
  shownHash = s?.approved ?? null; // the same values are still approved; any change below clears it
  invalidate(s?.approved ? "shown earlier" : "");
  $("enabled").disabled = !s?.approved;
  if (!s) $("enabled").checked = false;
  placeWhen(); say("");
  showEdSheet();
}
function fillAccounts(val) {
  const cli = data.clis.find((c) => c.cli === $("cli").value);
  const want = { claude: "claude", grok: "grok" }[cli?.cli];
  fill($("account"), [["", "default login"], ...data.accounts.filter((a) => !want || a.provider === want).map((a) => [a.id, a.name])], val ?? "");
}
function fillModes(val) {
  const c = data.clis.find((x) => x.cli === $("cli").value);
  fill($("mode"), (c?.modes?.length ? c.modes : ["default"]).map((m) => [m, m]), val ?? "default");
  $("modeWarn").hidden = $("mode").value !== "bypassPermissions";
}
function syncWhen() {
  const k = $("kind").value;
  $("wEvery").hidden = k !== "interval"; $("wTime").hidden = !(k === "daily" || k === "weekly");
  $("wDays").hidden = k !== "weekly"; $("wDates").hidden = k !== "dates";
  $("wOnce").hidden = k !== "once"; $("wTrigger").hidden = k !== "trigger";
}
function placeWhen() {
  const adv = !!$("advanced").open;
  $("edSheet").classList.toggle("grow", adv);
  $("whenAdvanced").hidden = !adv;
  $("whenExtras").hidden = !adv;
  $("whenSimple").hidden = false;
  $("whenLead").hidden = adv;
  const wTime = $("wTime");
  if (adv) {
    $("kindWrap").after(wTime);
    $("timeLab").hidden = false;
    $("time").removeAttribute("aria-labelledby");
    syncWhen();
  } else {
    $("whenSimple").append(wTime);
    $("timeLab").hidden = true;
    $("time").setAttribute("aria-labelledby", "whenLabel whenLead");
    const k = $("kind").value;
    $("whenLead").textContent = k === "interval" ? `Every ${$("every").value || 60} minutes`
      : k === "weekly" ? "On weekdays"
      : k === "once" ? "Once"
      : k === "dates" ? "On dates"
      : k === "trigger" ? "On a trigger"
      : "Every day at";
    wTime.hidden = k !== "daily";
    for (const id of ["wEvery", "wDays", "wDates", "wOnce", "wTrigger"]) $(id).hidden = true;
  }
}
function draft() {
  const k = $("kind").value;
  const when = k === "interval" ? { kind: k, everyMin: Number($("every").value) }
    : k === "daily" ? { kind: k, time: $("time").value }
    : k === "weekly" ? { kind: k, time: $("time").value, days: [...$("wDays").querySelectorAll("input:checked")].map((c) => c.value) }
    : k === "once" ? { kind: k, at: $("onceAt").value }
    : k === "trigger" ? { kind: k, source: $("source").value, event: $("event").value }
    : { kind: k, dates: $("dates").value.split("\n").map((x) => x.trim()).filter(Boolean) };
  return {
    id: editing?.id, name: $("name").value, project: pickedProject, enabled: $("advanced").open ? $("enabled").checked : false, prompt: $("prompt").value, when,
    timeoutMin: Number($("timeout").value), agent: { cli: $("cli").value, account: $("account").value || null, model: $("model").value, permissionMode: $("mode").value },
  };
}
// Any change to a value that is part of the command takes the "shown" tick away (SC1).
function invalidate(note = "") {
  shownHash = null; $("enabled").disabled = true;
  if (!note) $("enabled").checked = false;
  $("cmd").hidden = true; $("show").setAttribute("aria-expanded", "false"); $("cmdState").textContent = note || "show the command to enable";
}

$("cli").onchange = () => { fillAccounts(); fillModes(); invalidate(); };
$("mode").onchange = () => { $("modeWarn").hidden = $("mode").value !== "bypassPermissions"; invalidate(); };
$("source").onchange = () => { fillEvents(); invalidate(); };
for (const id of ["account", "model", "prompt"]) $(id).oninput = () => invalidate();
$("kind").onchange = () => { placeWhen(); invalidate(); };
$("advanced").addEventListener("toggle", placeWhen);
$("every").oninput = () => { if (!$("advanced").open) placeWhen(); invalidate(); };
$("time").oninput = () => invalidate();
$("project").addEventListener("input", () => {
  syncPickedFromField();
  invalidate();
  paintProjectList();
});
$("project").addEventListener("focus", () => { if (data.projects.length) paintProjectList(); });
$("project").addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (!comboOpen) paintProjectList();
    if (!comboHits.length) return;
    if (e.key === "ArrowDown") comboActive = Math.min(comboHits.length - 1, comboActive + 1);
    else comboActive = Math.max(0, comboActive < 0 ? comboHits.length - 1 : comboActive - 1);
    markActive();
    return;
  }
  if (e.key === "Enter") {
    if (comboOpen && comboHits[comboActive]) { e.preventDefault(); commitProject(comboHits[comboActive]); }
    return;
  }
  if (e.key === "Tab") collapseCombo();
  if (e.key === "Escape" && comboOpen) { e.preventDefault(); e.stopPropagation(); collapseCombo(); }
});
$("show").onclick = async () => {
  say("");
  try {
    const p = await call("preview", draft());
    shownHash = p.hash;
    if (p.id) editing = { ...editing, id: p.id };
    $("cmd").textContent = p.text + (p.warning ? `\n\nWarning: ${p.warning}` : ""); $("cmd").hidden = false;
    $("show").setAttribute("aria-expanded", "true");
    $("enabled").disabled = false; $("cmdState").textContent = "shown";
  } catch (e) { say(e.message); }
};
$("save").onclick = async () => {
  say("");
  if (!pickedProject) { say("Pick a project."); return; }
  try {
    const s = await call("save", draft());
    editing = s; $("enabled").checked = s.enabled;
    const id = s.id;
    closeSheet(true);
    await refresh();
    const rowBtn = $("rows")?.querySelector(`tr[data-id="${CSS.escape(id)}"]`)?.querySelector("button");
    (rowBtn || $("new")).focus();
  } catch (e) { say(e.message); }
};
$("cancelEdit").onclick = () => closeSheet();
$("edBackdrop").onclick = () => closeSheet();
$("new").onclick = (e) => edit(null, e.currentTarget);

$("edSheet").addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    e.preventDefault();
    if (comboOpen) { collapseCombo(); return; }
    closeSheet();
    return;
  }
  if (e.key !== "Tab") return;
  const items = sheetItems();
  if (!items.length) return;
  const first = items[0], last = items[items.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});

async function showRuns(s, quiet = false) {
  if (!s) { $("history").hidden = true; viewing = null; return; }
  viewing = s; $("history").hidden = false; $("hTitle").textContent = `Runs of ${s.name}`;
  const runs = await call("runs", { id: s.id });
  const body = $("runs"); body.textContent = "";
  for (const r of runs) {
    const tr = el("tr");
    const result = r.detail && r.result !== "ok" ? `${r.result}: ${r.detail}` : r.result;
    tr.append(
      el("td", fmt(r.start)),
      el("td", r.durationMs ? `${Math.max(1, Math.round(r.durationMs / 1000))} s` : ""),
      el("td", result),
      el("td", r.outcome?.summary ?? ""),
    );
    const td = el("td");
    if (r.log) { const b = el("button", "Log"); b.onclick = async () => { $("log").hidden = false; $("log").textContent = await call("log", { id: s.id, run: r.id }); }; td.append(b); }
    tr.append(td); body.append(tr);
  }
  if (!quiet) $("log").hidden = true;
}

window.minion.on("changed", () => refresh());
refresh();

// The settings cog sits after New schedule, at the right of the title row; the sheet it opens is the host's (minion.ui.openSettings), and the cog is drawn only when the plugin has preferences.
{
  const cog = $("cog");
  const NS = "http://www.w3.org/2000/svg", mk = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
  const svg = mk("svg", { viewBox: "0 0 24 24", width: 17, height: 17, fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" });
  svg.append(mk("path", { d: "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" }), mk("circle", { cx: 12, cy: 12, r: 3 }));
  cog.append(svg);
  cog.addEventListener("click", () => { closeSheet(true); coverWindow(false); window.minion.ui.openSettings(); });
  window.minion.prefs.get().then((p) => { cog.hidden = !p.preferences.length; }, () => {});
}
