// PLUG-3: Scheduler editor. Lives in a child BrowserWindow (openDialog); the list stays on page.js.
const $ = (id) => document.getElementById(id);
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const DAY_NAME = { sun: "Sunday", mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday" };
const JS_DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
let data = { schedules: [], projects: [], accounts: [], clis: [], sources: [] };
let editing = null;
let shownHash = null;
let pickedProject = "";
let comboHits = [];
let comboActive = -1;
let comboOpen = false;
let lastRepeat = "once";
let customKind = "interval";
let customCommitted = false;
let customPrev = "once";

const el = (tag, text, attrs = {}) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; Object.assign(e, attrs); return e; };
const call = (m, a) => window.minion.call(m, a);
const say = (t) => { $("msg").textContent = t ?? ""; };
const closeEditor = () => { window.close(); };

function pad2(n) { return String(n).padStart(2, "0"); }
function localYmd(d = new Date()) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
function weekdayOf(ymd) {
  const [y, m, d] = String(ymd || localYmd()).split("-").map(Number);
  return JS_DAYS[new Date(y, (m || 1) - 1, d || 1).getDay()];
}
function nextYmdFor(day) {
  const want = JS_DAYS.indexOf(day);
  const dt = new Date();
  dt.setDate(dt.getDate() + ((want - dt.getDay() + 7) % 7));
  return localYmd(dt);
}
function dayList(days) { return days.map((d) => d[0].toUpperCase() + d.slice(1, 3)).join(", "); }
function daysEq(a, b) { return a.length === b.length && a.every((d) => b.includes(d)); }
function selectedDays() { return [...$("wDays").querySelectorAll("input:checked")].map((c) => c.value); }

function fill(sel, items, val) {
  sel.textContent = "";
  for (const [v, label, disabled] of items) { const o = el("option", label); o.value = v; o.disabled = !!disabled; sel.append(o); }
  sel.value = val ?? items.find((i) => !i[2])?.[0] ?? "";
}

function fillSources(source, event) {
  const srcs = data.sources?.length ? data.sources : [{ id: "webhook", label: "Webhook", events: [{ id: "post", label: "POST" }] }];
  fill($("source"), [["", "(none)"], ...srcs.map((s) => [s.id, s.label])], source ?? "");
  fillEvents(event);
}
function fillEvents(event) {
  const src = (data.sources ?? []).find((s) => s.id === $("source").value);
  const evs = src?.events?.length ? src.events : [{ id: "post", label: "POST" }];
  fill($("event"), evs.map((e) => [e.id, e.label]), event ?? evs[0]?.id);
  $("event").disabled = !$("source").value;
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

function customOpen() { return !$("customDlg").hidden; }

function sheetItems() {
  const root = customOpen() ? $("customDlg") : $("edSheet");
  return [...root.querySelectorAll("button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary")].filter((n) => {
    if (n.closest("[hidden]")) return false;
    const d = n.closest("details");
    if (d && !d.open && n.tagName !== "SUMMARY") return false;
    return true;
  });
}

function paintDays(picked) {
  $("wDays").textContent = "";
  $("wDays").setAttribute("role", "group");
  $("wDays").setAttribute("aria-label", "Weekdays");
  for (const d of DAYS) {
    const l = el("label");
    const c = el("input");
    c.type = "checkbox";
    c.value = d;
    c.checked = picked.includes(d);
    l.append(c, document.createTextNode(d[0].toUpperCase() + d.slice(1, 3)));
    $("wDays").append(l);
  }
}

function retitleWeekly() {
  const name = DAY_NAME[weekdayOf($("date").value)] ?? "Thursday";
  $("repeatWeekly").textContent = `Weekly on ${name}`;
}

function customSummaryText() {
  if (customKind === "interval") return `Every ${Math.max(15, Number($("every").value) || 60)} minutes`;
  if (customKind === "weekly") return `Weekly on ${dayList(selectedDays())}`;
  const n = $("dates").value.split("\n").map((x) => x.trim()).filter(Boolean).length;
  return `On ${n} date${n === 1 ? "" : "s"}`;
}

function commitCustom(kind, summary) {
  customKind = kind;
  customCommitted = true;
  lastRepeat = "custom";
  $("repeatCustom").textContent = summary;
  $("repeat").value = "custom";
  $("ckInterval").checked = kind === "interval";
  $("ckWeekly").checked = kind === "weekly";
  $("ckDates").checked = kind === "dates";
}

function setTriggerMode(on) {
  const sel = $("repeat");
  let opt = $("repeatTrigger");
  if (on) {
    if (!opt) {
      opt = el("option", "On a trigger");
      opt.id = "repeatTrigger";
      opt.value = "on-trigger";
      sel.append(opt);
    }
    sel.value = "on-trigger";
    sel.disabled = true;
  } else {
    if (opt) opt.remove();
    sel.disabled = false;
    if (sel.value === "on-trigger" || !sel.value) sel.value = lastRepeat;
  }
}

function placeWhen() {
  const trigger = !!$("source").value;
  $("edSheet").classList.toggle("grow", $("more").open || customOpen());
  setTriggerMode(trigger);
  if (trigger) {
    $("dateTime").hidden = true;
    $("repeatHint").hidden = true;
    return;
  }
  $("dateTime").hidden = false;
  const r = $("repeat").value;
  $("wTime").hidden = r === "custom" && (customKind === "interval" || customKind === "dates");
  const hint = r === "daily" ? "Every day at this time."
    : r === "weekdays" ? "Every Monday–Friday at this time."
    : "";
  $("repeatHint").textContent = hint;
  $("repeatHint").hidden = !hint;
}

function applyWhen(w) {
  $("time").value = w?.time ?? "07:30";
  $("every").value = w?.everyMin ?? 60;
  $("dates").value = (w?.dates ?? []).join("\n");
  const days = w?.days ?? ["mon", "tue", "wed", "thu", "fri"];
  paintDays(days);
  lastRepeat = "once";
  customKind = "interval";
  customCommitted = false;
  $("repeatCustom").textContent = "Custom…";
  $("date").value = localYmd();
  $("more").open = false;
  $("customDlg").hidden = true;
  if (!w?.kind) {
    fillSources("", "");
    $("repeat").value = "once";
    retitleWeekly();
    return;
  }
  if (w.kind === "trigger") {
    fillSources(w.source, w.event);
    $("more").open = true;
    lastRepeat = "once";
    $("repeat").value = "once";
    retitleWeekly();
    return;
  }
  fillSources("", "");
  if (w.kind === "once") {
    const at = w.at || "";
    if (at.length >= 16) { $("date").value = at.slice(0, 10); $("time").value = at.slice(11, 16); }
    $("repeat").value = "once";
    lastRepeat = "once";
  } else if (w.kind === "daily") {
    if (w.time) $("time").value = w.time;
    $("repeat").value = "daily";
    lastRepeat = "daily";
  } else if (w.kind === "weekly" && daysEq(days, ["mon", "tue", "wed", "thu", "fri"])) {
    if (w.time) $("time").value = w.time;
    $("repeat").value = "weekdays";
    lastRepeat = "weekdays";
  } else if (w.kind === "weekly" && days.length === 1) {
    $("date").value = nextYmdFor(days[0]);
    if (w.time) $("time").value = w.time;
    $("repeat").value = "weekly";
    lastRepeat = "weekly";
  } else if (w.kind === "weekly") {
    if (w.time) $("time").value = w.time;
    commitCustom("weekly", `Weekly on ${dayList(days)}`);
  } else if (w.kind === "interval") {
    commitCustom("interval", `Every ${w.everyMin ?? 60} minutes`);
  } else if (w.kind === "dates") {
    const n = (w.dates ?? []).length;
    commitCustom("dates", `On ${n} date${n === 1 ? "" : "s"}`);
  }
  retitleWeekly();
}

function fillForm(s) {
  editing = s ?? {};
  const title = s ? "Edit schedule" : "New schedule";
  $("edTitle").textContent = title;
  document.title = title;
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
  applyWhen(s?.when);
  $("enabled").checked = s?.enabled === true;
  shownHash = s?.approved ?? null;
  invalidate(s?.approved ? "shown earlier" : "");
  $("enabled").disabled = !s?.approved;
  if (!s) $("enabled").checked = false;
  placeWhen(); say("");
  $("name").focus();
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

function whenFromForm() {
  if ($("source").value) return { kind: "trigger", source: $("source").value, event: $("event").value };
  const r = $("repeat").value;
  const time = $("time").value || "07:30";
  if (r === "once") return { kind: "once", at: $("date").value ? `${$("date").value}T${time}` : "" };
  if (r === "daily") return { kind: "daily", time };
  if (r === "weekly") return { kind: "weekly", days: [weekdayOf($("date").value)], time };
  if (r === "weekdays") return { kind: "weekly", days: ["mon", "tue", "wed", "thu", "fri"], time };
  if (customKind === "interval") return { kind: "interval", everyMin: Math.max(15, Number($("every").value) || 60) };
  if (customKind === "weekly") return { kind: "weekly", days: selectedDays(), time };
  return { kind: "dates", dates: $("dates").value.split("\n").map((x) => x.trim()).filter(Boolean) };
}

function draft() {
  return {
    id: editing?.id, name: $("name").value, project: pickedProject, enabled: $("more").open ? $("enabled").checked : false, prompt: $("prompt").value, when: whenFromForm(),
    timeoutMin: Number($("timeout").value), agent: { cli: $("cli").value, account: $("account").value || null, model: $("model").value, permissionMode: $("mode").value },
  };
}
function invalidate(note = "") {
  shownHash = null; $("enabled").disabled = true;
  if (!note) $("enabled").checked = false;
  $("cmd").hidden = true; $("show").setAttribute("aria-expanded", "false"); $("cmdState").textContent = note || "show the command to enable";
}

function openCustom() {
  customPrev = lastRepeat === "custom" ? "custom" : lastRepeat;
  if (!customCommitted) {
    $("ckInterval").checked = true;
    $("ckWeekly").checked = false;
    $("ckDates").checked = false;
    customKind = "interval";
  } else {
    $("ckInterval").checked = customKind === "interval";
    $("ckWeekly").checked = customKind === "weekly";
    $("ckDates").checked = customKind === "dates";
  }
  $("customDlg").hidden = false;
  placeWhen();
}
function closeCustom(commit) {
  if (commit) {
    if ($("ckInterval").checked) customKind = "interval";
    else if ($("ckWeekly").checked) customKind = "weekly";
    else customKind = "dates";
    if (customKind === "weekly" && !selectedDays().length) { say("Pick at least one day."); return; }
    if (customKind === "interval") $("every").value = String(Math.max(15, Number($("every").value) || 60));
    commitCustom(customKind, customSummaryText());
    invalidate();
  } else {
    $("repeat").value = customPrev;
    if (customPrev !== "custom") {
      customCommitted = false;
      $("repeatCustom").textContent = "Custom…";
      lastRepeat = customPrev;
    }
  }
  $("customDlg").hidden = true;
  say("");
  placeWhen();
}

$("cli").onchange = () => { fillAccounts(); fillModes(); invalidate(); };
$("mode").onchange = () => { $("modeWarn").hidden = $("mode").value !== "bypassPermissions"; invalidate(); };
$("source").onchange = () => { fillEvents(); placeWhen(); invalidate(); };
for (const id of ["account", "model", "prompt"]) $(id).oninput = () => invalidate();
$("repeat").onchange = () => {
  if ($("repeat").value === "custom") { openCustom(); return; }
  lastRepeat = $("repeat").value;
  customCommitted = false;
  $("repeatCustom").textContent = "Custom…";
  placeWhen();
  invalidate();
};
$("more").addEventListener("toggle", placeWhen);
$("every").oninput = () => invalidate();
$("time").oninput = () => invalidate();
$("date").oninput = () => { retitleWeekly(); invalidate(); };
$("dates").oninput = () => invalidate();
$("customDone").onclick = () => closeCustom(true);
$("customCancel").onclick = () => closeCustom(false);
$("customDlg").addEventListener("mousedown", (e) => { if (e.target === $("customDlg")) closeCustom(false); });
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
  const d = draft();
  if (d.when.kind === "once" && !d.when.at) { say("Pick a date."); return; }
  if (d.when.kind === "weekly" && !(d.when.days ?? []).length) { say("Pick at least one day."); return; }
  try {
    await call("save", d);
    closeEditor();
  } catch (e) { say(e.message); }
};
$("cancelEdit").onclick = () => closeEditor();

$("edSheet").addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    e.preventDefault();
    if (customOpen()) { closeCustom(false); return; }
    if (comboOpen) { collapseCombo(); return; }
    closeEditor();
    return;
  }
  if (e.key !== "Tab") return;
  const items = sheetItems();
  if (!items.length) return;
  const first = items[0], last = items[items.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});

window.minion.on("changed", async () => {
  if (!editing?.id) return;
  data = await call("list");
  if (!data.schedules.some((s) => s.id === editing.id)) closeEditor();
});

(async () => {
  data = await call("list");
  const id = new URLSearchParams(location.search).get("id");
  const s = id ? data.schedules.find((x) => x.id === id) : null;
  if (id && !s) { closeEditor(); return; }
  fillForm(s);
})();
