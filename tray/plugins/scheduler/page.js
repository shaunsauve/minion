// Scheduler calendar (SC20, E77): Day / Week / Month / Schedule (30-day list) of planned occurrences. New/Edit still open editor.html.
import { occurrences, parseLocalDate } from "./when.mjs";

const $ = (id) => document.getElementById(id);
let data = { schedules: [], projects: [], accounts: [], clis: [], sources: [] };
let view = "week";
let cursor = startOfLocalDay(Date.now());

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
  prev: () => lucide([mk("path", { d: "m15 18-6-6 6-6" })]),
  next: () => lucide([mk("path", { d: "m9 18 6-6-6-6" })]),
  plus: () => lucide([mk("path", { d: "M5 12h14" }), mk("path", { d: "M12 5v14" })]),
};

function startOfLocalDay(ms) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}
function addDays(ms, n) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime();
}
function ymd(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}
function hhmm(ms) {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
function firstWeekday() {
  try {
    const loc = new Intl.Locale(navigator.language || "en");
    const inf = loc.weekInfo || (typeof loc.getWeekInfo === "function" ? loc.getWeekInfo() : null);
    const fd = inf?.firstDay;
    if (fd === 7) return 0;
    if (Number.isInteger(fd) && fd >= 1 && fd <= 7) return fd;
  } catch { /* Sunday */ }
  return 0;
}
function weekStart(ms) {
  const d = new Date(startOfLocalDay(ms));
  const fw = firstWeekday();
  const shift = (d.getDay() - fw + 7) % 7;
  return addDays(d.getTime(), -shift);
}
function monShort(ms) {
  return new Date(ms).toLocaleDateString("en-GB", { month: "short" });
}
function monLong(ms) {
  return new Date(ms).toLocaleDateString("en-GB", { month: "long" });
}
function wdLong(ms) {
  return new Date(ms).toLocaleDateString("en-GB", { weekday: "long" });
}
function wdShort(ms) {
  return new Date(ms).toLocaleDateString(undefined, { weekday: "short" });
}

function visibleRange() {
  if (view === "day") {
    const from = startOfLocalDay(cursor);
    return { from, to: addDays(from, 1) };
  }
  if (view === "schedule") {
    // Calendar days via addDays so a DST change inside the 30 days does not shift the end off midnight.
    const from = startOfLocalDay(cursor);
    return { from, to: addDays(from, 30) };
  }
  if (view === "week") {
    const from = weekStart(cursor);
    return { from, to: addDays(from, 7) };
  }
  const d = new Date(cursor);
  const first = new Date(d.getFullYear(), d.getMonth(), 1);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  const fw = firstWeekday();
  const from = addDays(first.getTime(), -((first.getDay() - fw + 7) % 7));
  const to = addDays(addDays(last.getTime(), (fw + 6 - last.getDay() + 7) % 7), 1);
  return { from, to };
}

function rangeCopy(from, to) {
  if (view === "day") return `Day of ${wdLong(from)} ${new Date(from).getDate()} ${monShort(from)} ${new Date(from).getFullYear()}`;
  if (view === "month") return `Month of ${monLong(cursor)} ${new Date(cursor).getFullYear()}`;
  const lead = view === "schedule" ? "Schedule from " : "Week of ";
  const a = new Date(from), b = new Date(to - 1);
  const da = a.getDate(), db = b.getDate();
  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) {
    return `${lead}${da}–${db} ${monShort(from)} ${a.getFullYear()}`;
  }
  if (a.getFullYear() === b.getFullYear()) {
    return `${lead}${da} ${monShort(from)} – ${db} ${monShort(to - 1)} ${a.getFullYear()}`;
  }
  return `${lead}${da} ${monShort(from)} ${a.getFullYear()} – ${db} ${monShort(to - 1)} ${b.getFullYear()}`;
}

function ticksBefore(w, from) {
  if (!w || !Number.isFinite(from)) return 0;
  if (w.kind === "once") {
    const t = parseLocalDate(w.at);
    return t != null && t < from ? 1 : 0;
  }
  if (w.kind === "dates") {
    let n = 0;
    for (const d of w.dates ?? []) {
      const t = parseLocalDate(d);
      if (t != null && t < from) n += 1;
    }
    return n;
  }
  return 0;
}

function plan(from, to) {
  const clock = [];
  const triggers = [];
  for (const s of data.schedules || []) {
    if (s.when?.kind === "trigger") { triggers.push(s); continue; }
    const times = occurrences(s.when, from, to, undefined, ticksBefore(s.when, from));
    for (const t of times) clock.push({ s, t });
  }
  clock.sort((a, b) => a.t - b.t || String(a.s.name).localeCompare(String(b.s.name)));
  return { clock, triggers };
}

function runTickOf(s, times, now) {
  if (!s.running) return null;
  let best = null;
  for (const t of times) if (t <= now && (best == null || t > best)) best = t;
  return best;
}

function occBtn(s, t, running) {
  const time = hhmm(t);
  const name = s.name || "";
  const b = el("button");
  b.type = "button";
  b.className = "occ" + (s.enabled === false ? " muted" : "") + (running ? " chip run" : "");
  const runText = running ? ((s.progress && String(s.progress).trim()) || "running") : "";
  const bits = [time, name];
  if (s.enabled === false) bits.push("off");
  if (runText) bits.push(runText);
  b.setAttribute("aria-label", bits.join(", "));
  b.title = `${time} ${name}`;
  const tm = el("span", time); tm.className = "t";
  const nm = el("span", name); nm.className = "n";
  b.append(tm, nm);
  if (runText) { const r = el("span", runText); r.className = "r"; b.append(r); }
  b.onclick = () => call("openJob", { id: s.jobId || s.id });
  return b;
}

function nowLine() {
  const l = el("div"); l.className = "now-line"; l.setAttribute("aria-hidden", "true");
  return l;
}

function trigBtn(s) {
  const b = el("button");
  b.type = "button";
  b.className = "trig-row" + (s.enabled === false ? " muted" : "");
  const bits = [s.name || "", "on trigger"];
  if (s.enabled === false) bits.push("off");
  b.setAttribute("aria-label", bits.join(", "));
  b.title = s.name || "";
  b.append(el("span", s.name || ""));
  b.onclick = () => call("openJob", { id: s.jobId || s.id });
  return b;
}

function edit(s) {
  window.minion.ui.openDialog({
    file: "editor.html",
    title: s ? "Edit schedule" : "Schedule…",
    width: 400,
    height: 520,
    minHeight: 400,
    query: s?.id ? { mode: "schedule", id: s.id, jobId: s.jobId } : { mode: "schedule" },
  });
}

function unitWord() {
  return view === "day" ? "day" : view === "month" ? "month" : view === "schedule" ? "30 days" : "week";
}

function setView(v) {
  view = v;
  if (v === "schedule") cursor = startOfLocalDay(Date.now());
  $("viewDay").setAttribute("aria-pressed", v === "day" ? "true" : "false");
  $("viewWeek").setAttribute("aria-pressed", v === "week" ? "true" : "false");
  $("viewMonth").setAttribute("aria-pressed", v === "month" ? "true" : "false");
  $("viewSchedule").setAttribute("aria-pressed", v === "schedule" ? "true" : "false");
  $("today").hidden = v === "schedule";
  $("prev").setAttribute("aria-label", `Previous ${unitWord()}`);
  $("next").setAttribute("aria-label", `Next ${unitWord()}`);
  paint();
}

function step(dir) {
  const d = new Date(cursor);
  if (view === "day") cursor = addDays(cursor, dir);
  else if (view === "week") cursor = addDays(cursor, dir * 7);
  else if (view === "schedule") cursor = addDays(cursor, dir * 30);
  else cursor = new Date(d.getFullYear(), d.getMonth() + dir, d.getDate()).getTime();
  paint();
}

function paint() {
  const { from, to } = visibleRange();
  const { clock, triggers } = plan(from, to);
  const list = data.schedules || [];
  const now = Date.now();
  const y = clock.length;
  const n = clock.filter(c => c.s.enabled !== false && c.t >= now).length;
  $("sub").textContent = list.length ? `${rangeCopy(from, to)}. ${n === 1 ? "1 job invocation" : n + " job invocations"} pending of ${y} total.` : rangeCopy(from, to);

  const empty = $("empty");
  const grid = $("grid");
  const trigBox = $("triggers");
  const trigRows = $("trigRows");
  grid.textContent = "";
  trigRows.textContent = "";

  if (!list.length) {
    empty.hidden = false;
    empty.textContent = "No schedules yet.";
    grid.hidden = true;
    trigBox.hidden = true;
    return;
  }

  // Schedule view's list is empty on its own; the On trigger strip below it does not make it "something planned".
  const nothing = clock.length === 0 && (view === "schedule" || triggers.length === 0);
  empty.hidden = !nothing;
  empty.textContent = nothing ? (view === "schedule" ? "Nothing planned these 30 days." : `Nothing planned this ${unitWord()}.`) : "No schedules yet.";
  grid.hidden = false;

  const today = startOfLocalDay(now);
  const byDay = new Map();
  const timesById = new Map();
  for (const hit of clock) {
    const day = startOfLocalDay(hit.t);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(hit);
    if (!timesById.has(hit.s.id)) timesById.set(hit.s.id, []);
    timesById.get(hit.s.id).push(hit.t);
  }
  const runOf = (s) => runTickOf(s, timesById.get(s.id) || [], now);

  if (view === "day") {
    const wrap = el("div"); wrap.className = "day-agenda";
    for (const hit of (byDay.get(from) || [])) wrap.append(occBtn(hit.s, hit.t, runOf(hit.s) === hit.t));
    grid.append(wrap);
  } else if (view === "schedule") {
    const wrap = el("div"); wrap.className = "sched";
    for (const [day, hits] of [...byDay].sort((a, b) => a[0] - b[0])) {
      const g = el("div"); g.className = "sched-day";
      const date = el("div"); date.className = "sched-date";
      const d = new Date(day);
      const lbl = `${d.toLocaleDateString(undefined, { month: "short" })}, ${wdShort(day)}`.toUpperCase();
      date.append(el("span", String(d.getDate()), { className: "sched-num" + (day === today ? " today" : "") }), el("span", lbl, { className: "sched-lbl" }));
      const rows = el("div"); rows.className = "sched-rows";
      let lined = day !== today;
      for (const hit of hits) {
        if (!lined && hit.t >= now) { rows.append(nowLine()); lined = true; }
        rows.append(occBtn(hit.s, hit.t, runOf(hit.s) === hit.t));
      }
      if (!lined) rows.append(nowLine());
      g.append(date, rows);
      wrap.append(g);
    }
    grid.append(wrap);
  } else if (view === "week") {
    const wrap = el("div"); wrap.className = "week";
    for (let i = 0; i < 7; i++) {
      const day = addDays(from, i);
      const col = el("div"); col.className = "day-col" + (ymd(day) === ymd(today) ? " today" : "");
      const head = el("div"); head.className = "day-head";
      head.append(el("span", `${wdShort(day)} `), el("span", String(new Date(day).getDate()), { className: "num" }));
      const chips = el("div"); chips.className = "day-chips";
      for (const hit of (byDay.get(day) || [])) chips.append(occBtn(hit.s, hit.t, runOf(hit.s) === hit.t));
      col.append(head, chips);
      wrap.append(col);
    }
    grid.append(wrap);
  } else {
    const wrap = el("div"); wrap.className = "month";
    const head = el("div"); head.className = "month-head";
    for (let i = 0; i < 7; i++) head.append(el("span", wdShort(addDays(from, i))));
    const weeks = el("div"); weeks.className = "month-weeks";
    const curM = new Date(cursor).getMonth();
    for (let t = from; t < to; t = addDays(t, 1)) {
      const cell = el("div");
      const other = new Date(t).getMonth() !== curM;
      cell.className = "month-cell" + (!other && ymd(t) === ymd(today) ? " today" : "") + (other ? " other" : "");
      cell.append(el("div", String(new Date(t).getDate()), { className: "num" }));
      const chips = el("div"); chips.className = "month-chips";
      for (const hit of (byDay.get(t) || [])) chips.append(occBtn(hit.s, hit.t, runOf(hit.s) === hit.t));
      cell.append(chips);
      weeks.append(cell);
    }
    wrap.append(head, weeks);
    grid.append(wrap);
  }

  if (triggers.length) {
    trigBox.hidden = false;
    for (const s of triggers) trigRows.append(trigBtn(s));
  } else trigBox.hidden = true;
}

async function refresh() {
  try {
    data = await call("list");
  } catch (e) {
    $("empty").hidden = false;
    $("empty").textContent = e.message || "the plugin did not answer";
    return;
  }
  paint();
}

$("new").onclick = () => edit(null);
$("viewDay").onclick = () => setView("day");
$("viewWeek").onclick = () => setView("week");
$("viewMonth").onclick = () => setView("month");
$("viewSchedule").onclick = () => setView("schedule");
$("prev").onclick = () => step(-1);
$("next").onclick = () => step(1);
$("today").onclick = () => { cursor = startOfLocalDay(Date.now()); paint(); };

window.minion.on("changed", () => refresh());
refresh();

{
  $("prev").append(ICONS.prev());
  $("next").append(ICONS.next());
  $("new").append(ICONS.plus());
  const cog = $("cog");
  const svg = mk("svg", { viewBox: "0 0 24 24", width: 17, height: 17, fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" });
  svg.append(mk("path", { d: "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" }), mk("circle", { cx: 12, cy: 12, r: 3 }));
  cog.append(svg);
  cog.addEventListener("click", () => { window.minion.ui.openSettings(); });
  window.minion.prefs.get().then((p) => { cog.hidden = !p.preferences.length; }, () => {});
}
