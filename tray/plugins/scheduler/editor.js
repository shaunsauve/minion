// Scheduler New/Edit. Child window (openDialog). Layout: docs/research/scheduler-maker.md.
const $ = (id) => document.getElementById(id);
const DAY_CHIPS = [
  ["sun", "S", "Sunday"], ["mon", "M", "Monday"], ["tue", "T", "Tuesday"],
  ["wed", "W", "Wednesday"], ["thu", "T", "Thursday"], ["fri", "F", "Friday"], ["sat", "S", "Saturday"],
];
const DAY_NAME = { sun: "Sunday", mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday" };
const JS_DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
let data = { jobs: [], schedules: [], projects: [], accounts: [], clis: [], sources: [] };
let editing = null;
let editorMode = "job";
let knownJobId = "";
let shownHash = null;
let pickedProject = "";
let projectSource = "projects";
let comboHits = [];
let comboActive = -1;
let comboOpen = false;
let lastRepeat = "once";
let customCommitted = false;
let customPrev = "once";
let loadedDates = null;
let rememberedDays = [];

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
function daysEq(a, b) { return a.length === b.length && a.every((d) => b.includes(d)); }
function selectedDays() { return [...$("wDays").querySelectorAll('button[aria-pressed="true"]')].map((b) => b.dataset.day); }
function hasEnds(w) { return !!(w?.until || w?.count); }
function customOpen() { return !$("customDlg").hidden; }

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

function rankItems(items, query) {
  const q = query.trim();
  const list = items.slice();
  if (!q) return list.sort((a, b) => a.name.localeCompare(b.name));
  const scored = [];
  for (const p of list) {
    const inName = subsequence(p.name, q);
    const inPath = subsequence(p.path, q);
    if (!inName && !inPath) continue;
    const hit = inName || inPath;
    scored.push({ p, where: inName ? 0 : 1, first: hit.first, span: hit.span });
  }
  scored.sort((a, b) => a.where - b.where || a.first - b.first || a.span - b.span || a.p.name.localeCompare(b.p.name));
  return scored.map((x) => x.p);
}
function rankProjects(query) { return rankItems(data.projects, query); }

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

function setProjectStatus(text) {
  const status = $("projectStatus");
  status.textContent = text ?? "";
  status.hidden = !text;
}
function sourceButtons() { return [...$("projectSource").querySelectorAll('[role="radio"]')]; }
function setSourceChrome(src) {
  projectSource = src;
  for (const b of sourceButtons()) b.setAttribute("aria-checked", b.getAttribute("data-source") === src ? "true" : "false");
}
function upsertProject(p) {
  if (!p?.id) return;
  const i = data.projects.findIndex((x) => x.id === p.id);
  if (i >= 0) data.projects[i] = p; else data.projects.push(p);
}
function paintOptions(hits, onPick, emptyCopy) {
  const field = $("project");
  const list = $("projectList");
  list.textContent = "";
  comboHits = hits;
  if (!comboHits.length) {
    const st = el("div", emptyCopy);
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
    const pathEl = el("span", p.path || "");
    pathEl.className = "combo-path";
    if (p.path) pathEl.title = p.path;
    opt.append(pathEl);
    opt.onmousedown = (e) => { e.preventDefault(); onPick(p); };
    list.append(opt);
  });
  if (comboActive >= comboHits.length) comboActive = comboHits.length - 1;
  if (comboActive < 0) comboActive = 0;
  list.hidden = false;
  setComboExpanded(true);
  markActive();
}
async function paintProjectList() {
  const field = $("project");
  const list = $("projectList");
  list.textContent = "";
  field.disabled = false;
  if (projectSource === "new" || projectSource === "folder") {
    list.hidden = true;
    setComboExpanded(false);
    return;
  }
  if (projectSource === "agents") {
    let rows = [];
    try { rows = await call("tmuxAgents") ?? []; } catch { rows = []; }
    if (!rows.length) {
      setProjectStatus("No live agents in tmux.");
      list.hidden = true;
      setComboExpanded(false);
      comboHits = [];
      return;
    }
    setProjectStatus("");
    const items = rows.map((a) => ({ id: a.sessionId, name: a.sessionName || a.sessionId, path: a.cwd, agent: a }));
    paintOptions(rankItems(items, field.value), (p) => commitAgent(p.agent), "No matching agent");
    return;
  }
  if (!data.projects.length) {
    setProjectStatus("No projects yet. New or Folder, or add one in Projects.");
    list.hidden = true;
    setComboExpanded(false);
    comboHits = [];
    return;
  }
  setProjectStatus("");
  paintOptions(rankProjects(field.value), commitProject, "No matching project");
}

function commitProject(p) {
  pickedProject = p.id;
  $("project").value = p.name;
  collapseCombo();
  if ($("runHow").value === "attach") refreshTmux();
  invalidate();
}
async function commitAgent(a) {
  const prevHow = $("runHow").value;
  const prevAttach = attachPick;
  $("runHow").value = "attach";
  attachPick = { id: a.sessionId, cwd: a.cwd };
  try {
    const p = await call("projectsAdd", { path: a.cwd });
    upsertProject(p);
    pickedProject = p.id;
    $("project").value = p.name;
    collapseCombo();
    placeRunHow();
    invalidate();
    setProjectStatus("");
  } catch (e) {
    $("runHow").value = prevHow;
    attachPick = prevAttach;
    setProjectStatus(e.message);
  }
}
async function pickAndAdd({ create }) {
  let folder;
  try { folder = await call("pickFolder", create ? { create: true } : {}); } catch (e) { setProjectStatus(e.message); return false; }
  if (folder == null) return false;
  try {
    const p = await call("projectsAdd", create ? { path: folder, create: true } : { path: folder });
    upsertProject(p);
    pickedProject = p.id;
    $("project").value = p.name;
    collapseCombo();
    if ($("runHow").value === "attach") refreshTmux();
    invalidate();
    setProjectStatus("");
    return true;
  } catch (e) { setProjectStatus(e.message); return false; }
}
async function chooseSource(src) {
  const prev = projectSource;
  setSourceChrome(src);
  if (src === "new" || src === "folder") {
    const ok = await pickAndAdd({ create: src === "new" });
    if (!ok) setSourceChrome(prev);
    return;
  }
  await paintProjectList();
}

function syncPickedFromField() {
  const p = data.projects.find((x) => x.id === pickedProject);
  if (!p || $("project").value !== p.name) pickedProject = "";
}

function sheetItems() {
  const root = customOpen() ? $("customDlg") : $("edSheet");
  return [...root.querySelectorAll("button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary")].filter((n) => {
    if (n.closest("[hidden]")) return false;
    if (customOpen() && $("makerBody").contains(n)) return false;
    const d = n.closest("details");
    if (d && !d.open && n.tagName !== "SUMMARY") return false;
    return true;
  });
}

function paintDays(picked) {
  const set = picked.length ? picked : [weekdayOf($("date").value)];
  $("wDays").textContent = "";
  $("wDays").setAttribute("role", "group");
  $("wDays").setAttribute("aria-label", "Repeat on");
  for (const [id, letter, name] of DAY_CHIPS) {
    const b = el("button", letter);
    b.type = "button";
    b.dataset.day = id;
    b.setAttribute("aria-label", name);
    b.setAttribute("aria-pressed", set.includes(id) ? "true" : "false");
    b.onclick = () => {
      const on = b.getAttribute("aria-pressed") === "true";
      if (on && selectedDays().length === 1) return;
      b.setAttribute("aria-pressed", on ? "false" : "true");
      rememberedDays = selectedDays();
    };
    $("wDays").append(b);
  }
  rememberedDays = selectedDays();
}

function retitleWeekly() {
  const name = DAY_NAME[weekdayOf($("date").value)] ?? "Thursday";
  $("repeatWeekly").textContent = `Weekly on ${name}`;
}

function endsSuffix() {
  if ($("endsOn").checked && $("untilDate").value) return ` until ${$("untilDate").value}`;
  if ($("endsAfter").checked) return `, ${Math.max(1, Number($("countN").value) || 13)} times`;
  return "";
}

function customSummaryText() {
  const n = Number($("everyN").value) || 1;
  const unit = $("everyUnit").value;
  let label;
  if (unit === "minutes") label = `Every ${Math.max(15, n)} minutes`;
  else if (unit === "day") label = n === 1 ? "Daily" : `Every ${n} days`;
  else if (unit === "week") {
    const days = selectedDays();
    const names = days.map((d) => DAY_NAME[d]).join(", ");
    if (n === 1 && days.length === 1) label = `Weekly on ${DAY_NAME[days[0]]}`;
    else if (n === 1) label = `Weekly on ${names}`;
    else label = `Every ${n} weeks on ${names}`;
  } else if (unit === "month") label = n === 1 ? "Monthly" : `Every ${n} months`;
  else label = n === 1 ? "Yearly" : `Every ${n} years`;
  return label + endsSuffix();
}

function commitCustom(summary) {
  customCommitted = true;
  lastRepeat = "custom";
  $("repeatCustom").textContent = summary;
  $("repeat").value = "custom";
  dropDatesOpt();
}

function dropDatesOpt() { $("repeatDates")?.remove(); }

function setDatesRepeat() {
  const sel = $("repeat");
  let opt = $("repeatDates");
  if (!opt) {
    opt = el("option", "On these dates");
    opt.id = "repeatDates";
    opt.value = "dates";
    sel.append(opt);
  }
  sel.value = "dates";
  lastRepeat = "dates";
  customCommitted = false;
  $("repeatCustom").textContent = "Custom…";
}

function syncEndsEnabled() {
  $("untilDate").disabled = !$("endsOn").checked;
  $("countN").disabled = !$("endsAfter").checked;
}

function fillEnds(w) {
  $("endsNever").checked = !w?.until && !w?.count;
  $("endsOn").checked = !!w?.until;
  $("endsAfter").checked = !!w?.count;
  $("untilDate").value = w?.until || $("date").value || localYmd();
  $("countN").value = String(w?.count ?? 13);
  syncEndsEnabled();
}

function syncCustomChrome() {
  const unit = $("everyUnit").value;
  const min = unit === "minutes" ? 15 : 1;
  $("everyN").min = String(min);
  if ((Number($("everyN").value) || 0) < min) $("everyN").value = String(min);
  $("everyMinHint").hidden = unit !== "minutes";
  if (unit === "minutes") $("everyN").setAttribute("aria-describedby", "everyMinHint");
  else $("everyN").removeAttribute("aria-describedby");
  $("repeatOnBlock").hidden = unit !== "week";
  if (unit === "week" && !selectedDays().length) paintDays(rememberedDays.length ? rememberedDays : [weekdayOf($("date").value)]);
}

function fillCustomFromWhen(w) {
  if (w.kind === "interval") { $("everyUnit").value = "minutes"; $("everyN").value = String(w.everyMin ?? 60); }
  else if (w.kind === "daily") { $("everyUnit").value = "day"; $("everyN").value = String(w.every ?? 1); }
  else if (w.kind === "weekly") { $("everyUnit").value = "week"; $("everyN").value = String(w.every ?? 1); paintDays(w.days ?? [weekdayOf($("date").value)]); }
  else if (w.kind === "monthly") { $("everyUnit").value = "month"; $("everyN").value = String(w.every ?? 1); }
  else if (w.kind === "yearly") { $("everyUnit").value = "year"; $("everyN").value = String(w.every ?? 1); }
  if (w.from) $("date").value = w.from;
  fillEnds(w);
  syncCustomChrome();
}

function snapPreset(w) {
  if (hasEnds(w)) return false;
  if (w.kind === "daily" && !(w.every > 1)) {
    $("repeat").value = "daily"; lastRepeat = "daily"; customCommitted = false; $("repeatCustom").textContent = "Custom…";
    return true;
  }
  if (w.kind === "weekly" && !(w.every > 1)) {
    const days = w.days ?? [];
    if (daysEq(days, ["mon", "tue", "wed", "thu", "fri"])) {
      $("repeat").value = "weekdays"; lastRepeat = "weekdays"; customCommitted = false; $("repeatCustom").textContent = "Custom…";
      return true;
    }
    if (days.length === 1) {
      $("date").value = nextYmdFor(days[0]);
      $("repeat").value = "weekly"; lastRepeat = "weekly"; customCommitted = false; $("repeatCustom").textContent = "Custom…";
      return true;
    }
  }
  return false;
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

const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d)$/;
const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

// Mirrors tray/plugins/scheduler/when.mjs so the editor preview matches engine nextRun on DST & recurrence rules.
function atLocal(y, m0, d, h, mi) {
  const r = new Date(y, m0, d, h, mi, 0, 0);
  if (r.getHours() === h && r.getMinutes() === mi) return r.getTime();
  const day = new Date(y, m0, d).getDate();
  for (let t = new Date(y, m0, d, 0, 0, 0, 0).getTime(); ; t += 60_000) {
    const x = new Date(t);
    if (x.getDate() !== day || x.getHours() * 60 + x.getMinutes() >= h * 60 + mi) return t;
  }
}
function parseYmd(s) {
  const m = typeof s === "string" ? YMD_RE.exec(s) : null;
  if (!m) return null;
  const [y, mo, d] = m.slice(1).map(Number);
  const p = new Date(y, mo - 1, d);
  if (p.getFullYear() !== y || p.getMonth() !== mo - 1 || p.getDate() !== d) return null;
  return { y, mo, d };
}
function parseLocalDate(s) {
  const m = typeof s === "string" ? DATE_RE.exec(s) : null;
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const p = new Date(y, mo - 1, d);
  if (p.getFullYear() !== y || p.getMonth() !== mo - 1 || p.getDate() !== d) return null;
  return atLocal(y, mo - 1, d, h, mi);
}
function lastDayOf(y, m0) { return new Date(y, m0 + 1, 0).getDate(); }
function atYmd(parts, h, mi) { return atLocal(parts.y, parts.mo - 1, Math.min(parts.d, lastDayOf(parts.y, parts.mo - 1)), h, mi); }
function weekStartUtc(y, m0, d) {
  const dt = new Date(y, m0, d);
  dt.setDate(dt.getDate() - dt.getDay());
  return Date.UTC(dt.getFullYear(), dt.getMonth(), dt.getDate());
}
function applyUntil(w, t) {
  if (t == null) return null;
  if (w.until && localYmd(new Date(t)) > w.until) return null;
  return t;
}
function nextOccurrence(w, after) {
  if (!w) return null;
  if (w.kind === "dates") {
    const future = (w.dates ?? []).map(parseLocalDate).filter((x) => x !== null && x > after).sort((a, b) => a - b);
    return future[0] ?? null;
  }
  if (w.kind === "once") {
    const t = parseLocalDate(w.at);
    return t !== null && t > after ? t : null;
  }
  const tm = typeof w.time === "string" ? HHMM_RE.exec(w.time) : null;
  if (!tm) return null;
  const h = Number(tm[1]), mi = Number(tm[2]);
  const n = Math.max(1, Number(w.every) || 1);
  let t = null;
  if (w.kind === "daily") {
    if (n <= 1) {
      const a = new Date(after);
      for (let i = 0; i <= 8; i++) {
        const d = new Date(a.getFullYear(), a.getMonth(), a.getDate() + i, 12);
        const c = atLocal(d.getFullYear(), d.getMonth(), d.getDate(), h, mi);
        if (c > after) { t = c; break; }
      }
    } else {
      const from = parseYmd(w.from);
      if (!from) return null;
      const fromT = atYmd(from, h, mi);
      const a = new Date(after);
      const diffDays = Math.floor((Date.UTC(a.getFullYear(), a.getMonth(), a.getDate()) - Date.UTC(from.y, from.mo - 1, from.d)) / 86_400_000);
      const k0 = Math.max(0, Math.floor(diffDays / n) - 1);
      for (let step = 0; step < 4000; step++) {
        const d = new Date(from.y, from.mo - 1, from.d + (k0 + step) * n);
        const c = atLocal(d.getFullYear(), d.getMonth(), d.getDate(), h, mi);
        if (c > after && c >= fromT) { t = c; break; }
      }
    }
  } else if (w.kind === "weekly") {
    const days = Array.isArray(w.days) ? w.days : [];
    if (!days.length) return null;
    if (n <= 1) {
      const a = new Date(after);
      for (let i = 0; i <= 8; i++) {
        const d = new Date(a.getFullYear(), a.getMonth(), a.getDate() + i, 12);
        const c = atLocal(d.getFullYear(), d.getMonth(), d.getDate(), h, mi);
        if (c > after && days.includes(JS_DAYS[d.getDay()])) { t = c; break; }
      }
    } else {
      const from = parseYmd(w.from);
      if (!from) return null;
      const fromT = atYmd(from, h, mi);
      const fromWeek = weekStartUtc(from.y, from.mo - 1, from.d);
      const start = new Date(Math.max(after + 1, fromT));
      for (let i = 0; i <= n * 7 + 14; i++) {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i, 12);
        const c = atLocal(d.getFullYear(), d.getMonth(), d.getDate(), h, mi);
        if (c <= after || c < fromT) continue;
        if (!days.includes(JS_DAYS[d.getDay()])) continue;
        const weeks = Math.floor((weekStartUtc(d.getFullYear(), d.getMonth(), d.getDate()) - fromWeek) / (7 * 86_400_000));
        if (weeks >= 0 && weeks % n === 0) { t = c; break; }
      }
    }
  } else if (w.kind === "monthly") {
    const from = parseYmd(w.from);
    if (!from) return null;
    const fromT = atYmd(from, h, mi);
    const origin = from.y * 12 + (from.mo - 1);
    for (let k = 0; k < 2400; k++) {
      const months = origin + k * n;
      const y = Math.floor(months / 12), m0 = months % 12;
      const c = atLocal(y, m0, Math.min(from.d, lastDayOf(y, m0)), h, mi);
      if (c > after && c >= fromT) { t = c; break; }
    }
  } else if (w.kind === "yearly") {
    const from = parseYmd(w.from);
    if (!from) return null;
    const fromT = atYmd(from, h, mi);
    for (let k = 0; k < 200; k++) {
      const y = from.y + k * n;
      const c = atLocal(y, from.mo - 1, Math.min(from.d, lastDayOf(y, from.mo - 1)), h, mi);
      if (c > after && c >= fromT) { t = c; break; }
    }
  }
  return applyUntil(w, t);
}

function formatFirstRun(ms) {
  const dt = new Date(ms);
  const wd = dt.toLocaleString("en-GB", { weekday: "short" });
  const mon = dt.toLocaleString("en-GB", { month: "short" });
  return `First run ${wd} ${dt.getDate()} ${mon} ${dt.getFullYear()}, ${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
}

function firstRunHint() {
  const w = whenFromForm();
  if (w.kind !== "dates") {
    if (!$("time").disabled && !$("time").value) return "";
    if (!$("date").disabled && !$("date").value) return "";
  }
  const now = Date.now();
  if (w.kind === "once") {
    const t = parseLocalDate(w.at);
    if (t == null) return "";
    if (t <= now) return "In the past — pick a future date or time";
    return formatFirstRun(t);
  }
  const t = nextOccurrence(w, now);
  if (t == null) return "No upcoming runs";
  return formatFirstRun(t);
}

function paintFoot() {
  const on = $("details").open && $("enabled").checked;
  $("footStatus").textContent = on ? "Will run on schedule." : "Saves turned off. It will not run yet.";
  $("footStatus").classList.toggle("on", on);
}

function placeWhen() {
  $("edSheet").classList.toggle("grow", $("details").open || customOpen());
  if (editorMode === "job" && !!editing?.id) {
    $("dateTime").hidden = true;
    $("repeatHint").hidden = true;
    return;
  }
  const trigger = !!$("source").value;
  setTriggerMode(trigger);
  if (trigger) {
    $("dateTime").hidden = true;
    $("repeatHint").textContent = "Runs only when you start it";
    $("repeatHint").hidden = false;
    return;
  }
  const r = $("repeat").value;
  const unit = $("everyUnit").value;
  const n = Math.max(1, Number($("everyN").value) || 1);
  if (r === "custom" && unit === "minutes") {
    $("dateTime").hidden = true;
    $("repeatHint").textContent = `Every ${Math.max(15, Number($("everyN").value) || 60)} minutes, starting when enabled`;
    $("repeatHint").hidden = false;
    return;
  }
  const isDates = r === "dates";
  const anchorSeries = r === "custom" && (unit === "month" || unit === "year" || ((unit === "day" || unit === "week") && n > 1));
  const dateDisabled = isDates || r === "daily" || r === "weekdays" || (r === "custom" && (unit === "day" || unit === "week") && n <= 1);
  const timeDisabled = isDates;
  $("dateTime").hidden = false;
  $("date").disabled = dateDisabled;
  $("wDate").classList.toggle("is-off", dateDisabled);
  $("time").disabled = timeDisabled;
  $("wTime").classList.toggle("is-off", timeDisabled);
  $("dateLabel").textContent = anchorSeries ? "Start date" : "Date";
  const hint = firstRunHint();
  $("repeatHint").textContent = hint;
  $("repeatHint").hidden = !hint;
}

// Default first-run date for a new schedule: today, or tomorrow once today's 07:30 default has passed
// (T-LIVE-1224-FIXES: the editor offered a first run already in the past).
function defaultYmd(now = new Date()) {
  const past = now.getHours() * 60 + now.getMinutes() >= 7 * 60 + 30;
  return localYmd(past ? new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) : now);
}

function applyWhen(w) {
  const dflt = w ? localYmd() : defaultYmd();
  $("time").value = w?.time ?? "07:30";
  loadedDates = w?.kind === "dates" ? [...(w.dates ?? [])] : null;
  paintDays(w?.days?.length ? w.days : [weekdayOf(dflt)]);
  lastRepeat = "once";
  customCommitted = false;
  $("repeatCustom").textContent = "Custom…";
  $("date").value = w?.from || dflt;
  $("everyUnit").value = "week";
  $("everyN").value = "1";
  fillEnds({});
  $("details").open = false;
  $("customDlg").hidden = true;
  $("makerBody").hidden = false;
  $("makerFoot").hidden = false;
  dropDatesOpt();
  if (!w?.kind) {
    fillSources("", "");
    $("repeat").value = "once";
    retitleWeekly();
    return;
  }
  if (w.kind === "trigger") {
    fillSources(w.source, w.event);
    $("details").open = true;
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
  } else if (w.kind === "daily" && !(w.every > 1) && !hasEnds(w)) {
    if (w.time) $("time").value = w.time;
    $("repeat").value = "daily";
    lastRepeat = "daily";
  } else if (w.kind === "weekly" && daysEq(w.days ?? [], ["mon", "tue", "wed", "thu", "fri"]) && !(w.every > 1) && !hasEnds(w)) {
    if (w.time) $("time").value = w.time;
    $("repeat").value = "weekdays";
    lastRepeat = "weekdays";
  } else if (w.kind === "weekly" && (w.days ?? []).length === 1 && !(w.every > 1) && !hasEnds(w)) {
    $("date").value = nextYmdFor(w.days[0]);
    if (w.time) $("time").value = w.time;
    $("repeat").value = "weekly";
    lastRepeat = "weekly";
  } else if (w.kind === "dates") {
    setDatesRepeat();
  } else {
    if (w.time) $("time").value = w.time;
    fillCustomFromWhen(w);
    commitCustom(customSummaryText());
  }
  retitleWeekly();
}

function fillForm(s) {
  editing = s ?? {};
  const q = new URLSearchParams(location.search);
  editorMode = q.get("mode") || "job";
  knownJobId = q.get("jobId") || s?.jobId || (editorMode === "job" ? (s?.id || "") : "");
  const isSched = editorMode === "schedule";
  const isEditJob = editorMode === "job" && !!s?.id;
  let title = "New job";
  if (isSched && s?.id) title = "Edit schedule";
  else if (isSched && knownJobId) title = "Add schedule";
  else if (isSched) title = "Schedule…";
  else if (isEditJob) title = "Edit job";
  $("edTitle").textContent = title;
  document.title = title;
  $("jobPick").hidden = !(isSched && !knownJobId);
  $("nameField").hidden = isSched;
  $("projectField").hidden = isSched;
  $("prompt").closest(".field").hidden = isSched;
  $("cli").closest(".field").hidden = isSched;
  $("account").closest(".field").hidden = isSched;
  $("model").closest(".field").hidden = isSched;
  $("timeout").closest(".clock").hidden = isSched;
  $("runHow").closest(".field").hidden = isSched;
  $("dateTime").hidden = isEditJob;
  $("repeat").closest(".field").hidden = isEditJob;
  if (isSched && !knownJobId) {
    const jobs = data.jobs || [];
    fill($("jobSel"), jobs.length ? jobs.map((j) => [j.id, j.name]) : [["", ""]], jobs[0]?.id ?? "");
    $("jobPickEmpty").hidden = jobs.length > 0;
    $("jobSel").hidden = false;
    $("jobSel").disabled = jobs.length === 0;
    $("jobNew").disabled = false;
    $("save").disabled = jobs.length === 0;
  }
  const job = isSched ? (data.jobs || []).find((j) => j.id === (knownJobId || s?.jobId)) : s;
  const src = job ?? s ?? {};
  $("name").value = src.name ?? ""; $("prompt").value = src.prompt ?? ""; $("model").value = src.agent?.model ?? "";
  $("timeout").value = src.timeoutMin ?? 30;
  const proj = data.projects.find((p) => p.id === src.project);
  pickedProject = proj ? proj.id : "";
  $("project").value = proj ? proj.name : "";
  $("project").disabled = false;
  setSourceChrome("projects");
  collapseCombo();
  paintProjectList();
  collapseCombo();
  if (data.projects.length) setProjectStatus("");
  else setProjectStatus("No projects yet. New or Folder, or add one in Projects.");
  fill($("cli"), data.clis.map((c) => [c.cli, c.supported ? c.cli : `${c.cli} (unsupported: ${c.reason})`, !c.supported]), src.agent?.cli);
  fillAccounts(src.agent?.account);
  fillModes(src.agent?.permissionMode, { create: !s });
  $("runHow").value = src.runHow?.kind === "attach" ? "attach" : "new";
  attachPick = src.runHow?.kind === "attach" ? { id: src.runHow.tmuxSessionId, cwd: src.runHow.cwd } : null;
  placeRunHow();
  if (isSched) $("attachPick").hidden = true;
  applyWhen(s?.when);
  $("enabled").checked = s?.enabled === true;
  shownHash = s?.approved ?? null;
  invalidate(s?.approved ? "shown earlier" : "");
  $("enabled").disabled = !s?.approved;
  if (!s) $("enabled").checked = false;
  placeWhen();
  paintFoot();
  say("");
  $("name").focus();
}
function fillAccounts(val) {
  const cli = data.clis.find((c) => c.cli === $("cli").value);
  const want = cli?.provider;
  fill($("account"), [["", "default login"], ...data.accounts.filter((a) => !want || a.provider === want).map((a) => [a.id, a.name])], val ?? "");
}
function fillModes(val, { create = false } = {}) {
  const c = data.clis.find((x) => x.cli === $("cli").value);
  const modes = c?.modes?.length ? c.modes : ["default"];
  const want = val || (create ? "bypassPermissions" : "default");
  fill($("mode"), modes.map((m) => [m, m]), want);
  $("modeWarn").hidden = $("mode").value !== "bypassPermissions";
}

let attachPick = null;
function placeRunHow() {
  const attach = $("runHow").value === "attach";
  $("attachPick").hidden = !attach;
  if (attach) refreshTmux();
}
async function refreshTmux() {
  const proj = data.projects.find((p) => p.id === pickedProject);
  const list = $("tmuxSession");
  const empty = $("tmuxEmpty");
  list.textContent = "";
  if (!proj) {
    empty.hidden = false;
    empty.textContent = "No tmux session in this project.";
    list.hidden = true;
    attachPick = null;
    return;
  }
  let sessions = [];
  try { sessions = await call("tmuxSessions", { path: proj.path }) ?? []; } catch { sessions = []; }
  if (!sessions.length) {
    empty.hidden = false;
    empty.textContent = "No tmux session in this project.";
    list.hidden = true;
    attachPick = null;
    return;
  }
  empty.hidden = true;
  list.hidden = false;
  const keep = attachPick && sessions.some((s) => s.id === attachPick.id);
  if (!keep) attachPick = null;
  fill(list, sessions.map((s) => [s.id, s.name || s.id]), keep ? attachPick.id : sessions[0].id);
  const cur = sessions.find((s) => s.id === list.value) ?? sessions[0];
  attachPick = { id: cur.id, cwd: cur.cwd };
  list.onchange = () => {
    const s = sessions.find((x) => x.id === list.value);
    attachPick = s ? { id: s.id, cwd: s.cwd } : null;
    invalidate();
  };
}

function endsFields() {
  if ($("endsOn").checked) return { until: $("untilDate").value };
  if ($("endsAfter").checked) return { count: Math.max(1, Number($("countN").value) || 13) };
  return {};
}

function customWhen() {
  const n = Number($("everyN").value) || 1;
  const unit = $("everyUnit").value;
  const time = $("time").value || "07:30";
  const from = $("date").value || localYmd();
  const ends = endsFields();
  if (unit === "minutes") return { kind: "interval", everyMin: Math.max(15, n), ...ends };
  if (unit === "day") {
    const w = { kind: "daily", time, ...ends };
    if (n > 1) { w.every = n; w.from = from; }
    return w;
  }
  if (unit === "week") {
    const w = { kind: "weekly", days: selectedDays(), time, ...ends };
    if (n > 1) { w.every = n; w.from = from; }
    return w;
  }
  if (unit === "month") {
    const w = { kind: "monthly", time, from, ...ends };
    if (n > 1) w.every = n;
    return w;
  }
  const w = { kind: "yearly", time, from, ...ends };
  if (n > 1) w.every = n;
  return w;
}

function whenFromForm() {
  if ($("source").value) return { kind: "trigger", source: $("source").value, event: $("event").value };
  const r = $("repeat").value;
  const time = $("time").value || "07:30";
  if (r === "once") return { kind: "once", at: $("date").value ? `${$("date").value}T${time}` : "" };
  if (r === "daily") return { kind: "daily", time };
  if (r === "weekly") return { kind: "weekly", days: [weekdayOf($("date").value)], time };
  if (r === "weekdays") return { kind: "weekly", days: ["mon", "tue", "wed", "thu", "fri"], time };
  if (r === "dates") return { kind: "dates", dates: loadedDates ?? [] };
  return customWhen();
}

function draft() {
  const attach = $("runHow").value === "attach";
  return {
    id: editing?.id, jobId: knownJobId || $("jobSel")?.value || undefined,
    name: $("name").value, project: pickedProject, enabled: $("details").open ? $("enabled").checked : false, prompt: $("prompt").value, when: whenFromForm(),
    timeoutMin: Number($("timeout").value), agent: { cli: $("cli").value, account: $("account").value || null, model: $("model").value, permissionMode: $("mode").value },
    runHow: attach && attachPick?.id && attachPick?.cwd
      ? { kind: "attach", tmuxSessionId: attachPick.id, cwd: attachPick.cwd }
      : { kind: "new" },
  };
}
function invalidate(note = "") {
  shownHash = null; $("enabled").disabled = true;
  if (!note) $("enabled").checked = false;
  $("cmd").hidden = true; $("show").setAttribute("aria-expanded", "false"); $("cmdState").textContent = note || "show the command to enable";
  paintFoot();
}

function customSay(t) { $("customMsg").textContent = t ?? ""; }

function setLayer(custom) {
  $("makerBody").hidden = custom;
  $("makerFoot").hidden = custom;
  $("customDlg").hidden = !custom;
  $("edSheet").classList.toggle("grow", custom || $("details").open);
}

function openCustom() {
  customPrev = lastRepeat === "custom" ? "custom" : lastRepeat;
  if (!customCommitted) {
    $("everyUnit").value = "week";
    $("everyN").value = "1";
    paintDays([weekdayOf($("date").value)]);
    fillEnds({});
    $("untilDate").value = $("date").value || localYmd();
  }
  syncCustomChrome();
  syncEndsEnabled();
  customSay("");
  setLayer(true);
  $("everyN").focus();
}
function closeCustom(commit) {
  if (commit) {
    const unit = $("everyUnit").value;
    const n = Number($("everyN").value);
    if (unit === "minutes" && !(n >= 15)) { customSay("at least 15"); $("everyN").focus(); return; }
    if (unit === "week" && !selectedDays().length) { customSay("Repeat on needs at least one day."); return; }
    if ($("endsOn").checked && !$("untilDate").value) { customSay("Date and time are required."); $("untilDate").focus(); return; }
    if ($("endsAfter").checked && !(Number($("countN").value) >= 1)) { customSay("occurrences must be at least 1."); $("countN").focus(); return; }
    if (unit === "minutes") $("everyN").value = String(Math.max(15, n || 60));
    const w = customWhen();
    loadedDates = null;
    dropDatesOpt();
    if (!snapPreset(w)) commitCustom(customSummaryText());
    invalidate();
  } else {
    if (customPrev === "dates") setDatesRepeat();
    else {
      $("repeat").value = customPrev;
      if (customPrev !== "custom") {
        customCommitted = false;
        $("repeatCustom").textContent = "Custom…";
        lastRepeat = customPrev;
      }
    }
  }
  setLayer(false);
  customSay("");
  say("");
  placeWhen();
}

function fieldErr(id, text) {
  const n = $(id);
  if (!n) return;
  n.textContent = text ?? "";
  n.hidden = !text;
}

function clearFieldErrs() {
  for (const id of ["nameErr", "whenErr", "projectErr", "promptErr", "jobPickErr"]) fieldErr(id, "");
}

$("cli").onchange = () => { fillAccounts(); fillModes($("mode").value, { create: !editing?.id }); invalidate(); };
$("mode").onchange = () => { $("modeWarn").hidden = $("mode").value !== "bypassPermissions"; invalidate(); };
$("runHow").onchange = () => { placeRunHow(); invalidate(); };
$("source").onchange = () => { fillEvents(); placeWhen(); invalidate(); };
$("enabled").onchange = () => paintFoot();
function bindQbtnHints() {
  const tip = document.createElement("div");
  tip.className = "hint";
  tip.setAttribute("role", "tooltip");
  tip.hidden = true;
  document.body.append(tip);
  const hide = () => { tip.hidden = true; };
  const show = (btn) => {
    const text = (btn.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
    if (!text) return;
    tip.textContent = text;
    tip.hidden = false;
    if (typeof btn.getBoundingClientRect !== "function") return;
    const r = btn.getBoundingClientRect();
    const t = typeof tip.getBoundingClientRect === "function" ? tip.getBoundingClientRect() : { height: 0, width: 0 };
    const m = 6;
    const vh = window.innerHeight || 0, vw = window.innerWidth || 0;
    let top = r.bottom + 6;
    if (vh && top + t.height > vh - m) top = r.top - 6 - t.height;
    const left = vw ? Math.min(Math.max(m, r.left + (r.width || 0) / 2 - t.width / 2), vw - t.width - m) : r.left;
    tip.style.top = Math.max(m, top) + "px";
    tip.style.left = left + "px";
  };
  for (const btn of document.querySelectorAll(".qbtn")) {
    btn.addEventListener("mouseenter", () => show(btn));
    btn.addEventListener("focus", () => show(btn));
    btn.addEventListener("mouseleave", hide);
    btn.addEventListener("blur", hide);
  }
}
bindQbtnHints();
for (const id of ["account", "model", "prompt"]) $(id).oninput = () => invalidate();
$("repeat").onchange = () => {
  if ($("repeat").value === "custom") { openCustom(); return; }
  lastRepeat = $("repeat").value;
  customCommitted = false;
  $("repeatCustom").textContent = "Custom…";
  placeWhen();
  invalidate();
};
$("repeat").addEventListener("click", () => {
  if ($("repeat").value === "custom" && !customOpen()) openCustom();
});
$("details").addEventListener("toggle", () => { placeWhen(); paintFoot(); });
$("everyUnit").onchange = () => syncCustomChrome();
for (const id of ["endsNever", "endsOn", "endsAfter"]) $(id).onchange = syncEndsEnabled;
$("time").oninput = () => { placeWhen(); invalidate(); };
$("time").onchange = $("time").oninput;
$("date").oninput = () => { retitleWeekly(); placeWhen(); invalidate(); };
$("date").onchange = $("date").oninput;
$("customDone").onclick = () => closeCustom(true);
$("customCancel").onclick = () => closeCustom(false);
$("project").addEventListener("input", () => {
  syncPickedFromField();
  invalidate();
  paintProjectList();
});
$("project").addEventListener("focus", () => { paintProjectList(); });
document.addEventListener("pointerdown", (e) => {
  const t = e.target;
  if (t && typeof t.closest === "function" && (t.closest("#project") || t.closest("#projectList") || t.closest("#projectSource") || t.closest("#projectField"))) return;
  collapseCombo();
});
for (const b of sourceButtons()) {
  b.addEventListener("click", () => { chooseSource(b.getAttribute("data-source")); });
}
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
    if (comboOpen && comboHits[comboActive]) {
      e.preventDefault();
      const hit = comboHits[comboActive];
      if (hit.agent) commitAgent(hit.agent); else commitProject(hit);
    }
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
  clearFieldErrs();
  const isSched = editorMode === "schedule";
  const isEditJob = editorMode === "job" && !!editing?.id;
  if (isSched) {
    const jobId = knownJobId || $("jobSel")?.value;
    if (!jobId) {
      fieldErr("jobPickErr", "Job is required.");
      $("jobNew").focus();
      return;
    }
  } else {
    const name = $("name").value.trim();
    if (!name) { fieldErr("nameErr", "Name is required."); $("name").focus(); return; }
    if (name.length > 60) { fieldErr("nameErr", "Name must be 60 characters or fewer."); $("name").focus(); return; }
    if (!pickedProject) { fieldErr("projectErr", "Project is required."); $("project").focus(); return; }
    if (!$("prompt").value.trim()) { fieldErr("promptErr", "Prompt is required."); $("prompt").focus(); return; }
    if ($("runHow").value === "attach" && !(attachPick?.id && attachPick?.cwd)) {
      say("No tmux session in this project.");
      $("runHow").focus();
      return;
    }
  }
  const d = draft();
  d.name = $("name").value.trim();
  const needsWhen = isSched || !isEditJob;
  if (needsWhen) {
    const needsClock = d.when.kind !== "trigger" && d.when.kind !== "interval" && d.when.kind !== "dates";
    if (needsClock) {
      if ($("date").disabled) {
        if (!$("time").value) {
          fieldErr("whenErr", "Time is required.");
          $("time").focus();
          return;
        }
      } else if ((d.when.kind === "once" && !d.when.at) || !$("date").value || !$("time").value) {
        fieldErr("whenErr", "Date and time are required.");
        (!$("date").value ? $("date") : $("time")).focus();
        return;
      }
    }
    if (d.when.kind === "weekly" && !(d.when.days ?? []).length) { fieldErr("whenErr", "Repeat on needs at least one day."); return; }
  } else {
    delete d.when;
  }
  $("save").disabled = true;
  try {
    if (isSched) {
      const jobId = knownJobId || $("jobSel").value;
      await call("saveSchedule", { id: editing?.id, jobId, when: d.when, enabled: d.enabled });
    } else {
      await call("save", d);
    }
    closeEditor();
  } catch (e) {
    $("save").disabled = false;
    say(e.message);
  }
};
$("jobNew").onclick = () => {
  window.minion.ui.openDialog({
    file: "editor.html",
    title: "New job",
    width: 400,
    height: 640,
    minHeight: 400,
    query: { mode: "job" },
  });
};
$("cancelEdit").onclick = () => closeEditor();

$("edSheet").addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    e.preventDefault();
    if (comboOpen) { collapseCombo(); return; }
    if (customOpen()) { closeCustom(false); return; }
    const openTip = [...document.querySelectorAll('[role="tooltip"]')].find((n) => !n.hidden);
    if (openTip) { openTip.hidden = true; return; }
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
  const still = (data.jobs || []).some((j) => j.id === editing.id)
    || (data.schedules || []).some((s) => s.id === editing.id);
  if (!still) closeEditor();
});

(async () => {
  data = await call("list");
  const q = new URLSearchParams(location.search);
  const mode = q.get("mode") || "job";
  const id = q.get("id");
  let s = null;
  if (id && mode === "schedule") s = (data.schedules || []).find((x) => x.id === id);
  else if (id) s = (data.jobs || []).find((x) => x.id === id);
  if (id && !s) { closeEditor(); return; }
  fillForm(s);
})();
