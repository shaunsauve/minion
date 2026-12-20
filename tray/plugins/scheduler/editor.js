// PLUG-3: Scheduler editor. Lives in a child BrowserWindow (openDialog); the list stays on page.js.
const $ = (id) => document.getElementById(id);
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
let data = { schedules: [], projects: [], accounts: [], clis: [], sources: [] };
let editing = null;
let shownHash = null;
let pickedProject = "";
let comboHits = [];
let comboActive = -1;
let comboOpen = false;

const el = (tag, text, attrs = {}) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; Object.assign(e, attrs); return e; };
const call = (m, a) => window.minion.call(m, a);
const say = (t) => { $("msg").textContent = t ?? ""; };
const closeEditor = () => { window.close(); };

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

function sheetItems() {
  return [...$("edSheet").querySelectorAll("button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary")].filter((n) => {
    if (n.closest("[hidden]")) return false;
    const d = n.closest("details");
    if (d && !d.open && n.tagName !== "SUMMARY") return false;
    return true;
  });
}

function fillForm(s) {
  editing = s ?? {};
  $("advanced").open = false;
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
    await call("save", draft());
    closeEditor();
  } catch (e) { say(e.message); }
};
$("cancelEdit").onclick = () => closeEditor();

$("edSheet").addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    e.preventDefault();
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
