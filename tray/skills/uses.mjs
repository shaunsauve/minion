// E49-U (docs/specs/minion-skills.md S47-S49): the durable skill-use cache. Ledger events (ledger.mjs) and tally gaps are written as
// daily counts per (day, skill, project, model, source) beside the token history, and every read comes from that cache, so a removed
// repo, a pruned session log or a deleted tally file never removes a count. Plain node: no Electron, the tests point it at a temp dir.
//
// See also:
//   tray/skills/ledger.mjs - the session-log readers whose events this stores.
//   tray/skills/tally.mjs - the tally rows (readTallyFiles) and matchName, the name fold.
//   tray/history/store.mjs - historyDir() and the month-file, compact and trim conventions followed here (its own format is untouched).
//   tray/skills/uses-worker.mjs - runs ingest() off the UI thread.
import fs from "node:fs";
import path from "node:path";
import { historyDir } from "../history/store.mjs";
import { projectOf, scanLedger } from "./ledger.mjs";
import { matchName } from "./tally.mjs";

const DAY = 86_400_000;
const KEEP_MONTHS = 13;

export const usesDir = () => path.join(path.dirname(historyDir()), "skilluses");
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const monthIdx = (ms) => { const d = new Date(ms); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
function writeAtomic(file, obj) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj), { mode: 0o600 });
  fs.renameSync(tmp, file);
}
const rowKey = (r) => `${r.d}|${r.s}|${r.p}|${r.m}|${r.src}`;
const monthOfDay = (d) => d.slice(0, 7);

// ---- reading the cache ----
// -> [{d, s, p, m, src, n}] for the months inside the 13 that count, same-key lines summed.
export function loadRows(dir = usesDir(), now = Date.now()) {
  let names = [];
  try { names = fs.readdirSync(dir).filter((f) => /^uses-\d{4}-\d{2}\.jsonl$/.test(f)).sort(); } catch { return []; }
  const from = dayOf(now - 396 * DAY);
  const merged = new Map();
  for (const f of names) {
    let text = "";
    try { text = fs.readFileSync(path.join(dir, f), "utf8"); } catch { continue; }
    for (const line of text.split("\n")) {
      if (!line) continue;
      let e; try { e = JSON.parse(line); } catch { continue; }
      if (typeof e.d !== "string" || typeof e.s !== "string" || !(e.n > 0) || e.d < from) continue;
      const r = { d: e.d, s: e.s, p: e.p ?? "-", m: e.m ?? "claude", src: e.src === "tally" ? "tally" : "ledger", n: e.n };
      const k = rowKey(r), c = merged.get(k);
      if (c) c.n += r.n; else merged.set(k, r);
    }
  }
  return [...merged.values()];
}

// ---- writing ----
function appendRows(dir, rows) {
  const byMonth = new Map();
  for (const r of rows) { const m = monthOfDay(r.d); (byMonth.get(m) ?? byMonth.set(m, []).get(m)).push(r); }
  for (const [m, list] of byMonth) fs.appendFileSync(path.join(dir, `uses-${m}.jsonl`), list.map((r) => JSON.stringify(r)).join("\n") + "\n", { mode: 0o600 });
}

// One line per key in one month (temp file, then rename). The reader sums same-key lines, so a compacted and an uncompacted month read the same.
export function compactFile(file) {
  let text = "";
  try { text = fs.readFileSync(file, "utf8"); } catch { return; }
  const merged = new Map(); let raw = 0;
  for (const line of text.split("\n")) {
    if (!line) continue;
    let e; try { e = JSON.parse(line); } catch { continue; }
    raw++;
    const k = rowKey(e), c = merged.get(k);
    if (c) c.n += e.n; else merged.set(k, { ...e });
  }
  if (merged.size === raw) return;
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, [...merged.values()].map((e) => JSON.stringify(e)).join("\n") + "\n", { mode: 0o600 });
  fs.renameSync(tmp, file);
}

// Closed months are compacted; a month more than 13 back goes (counts and its seen list). Leftover .tmp files go.
export function trim(dir = usesDir(), now = Date.now()) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return; }
  const cur = monthIdx(now);
  for (const f of names) {
    const file = path.join(dir, f);
    if (f.endsWith(".tmp")) { try { fs.rmSync(file); } catch { /* next trim */ } continue; }
    const m = /^(uses|seen)-(\d{4})-(\d{2})\.(?:jsonl|txt)$/.exec(f);
    if (!m) continue;
    const idx = Number(m[2]) * 12 + Number(m[3]) - 1;
    if (idx < cur - KEEP_MONTHS) { try { fs.rmSync(file); } catch { /* next trim */ } }
    else if (m[1] === "uses" && idx < cur) { try { compactFile(file); } catch { /* reads the same uncompacted */ } }
  }
}

// ---- the gap rule (S47) ----
// tally: Map(key -> {skill, project, machine, count, date}) as readTallyFiles merges it. ledger: Map("skill\0project" -> uses).
// state.booked[key] is what was already written for that key. -> [{d, s, p, m, src:"tally", n}] new rows, state.booked raised.
export function tallyGaps({ tally, ledger, machine, known, booked, ledgerFirst, now }) {
  const out = [];
  const from = dayOf(now - 396 * DAY);
  const name = (t) => matchName(t, known) ?? t;
  const lc = (s) => String(s).toLowerCase();
  const book = (key, want, date, s, p) => {
    const delta = want - (booked[key] ?? 0);
    if (delta <= 0) return;
    let d = date;
    if (ledgerFirst && d >= ledgerFirst) d = dayOf(Date.parse(`${ledgerFirst}T12:00:00Z`) - DAY);
    booked[key] = want;
    if (d < from) return;
    out.push({ d, s, p, m: "claude", src: "tally", n: delta });
  };
  // this machine: grouped by folded name and project, since plugin:skill and skill are one skill
  const mine = new Map(), other = [];
  for (const e of tally.values()) {
    if (lc(e.machine) !== lc(machine)) { other.push(e); continue; }
    const k = `${name(e.skill)}\0${lc(e.project)}`;
    const g = mine.get(k) ?? { s: name(e.skill), p: lc(e.project), count: 0, date: "" };
    g.count += e.count; if (e.date > g.date) g.date = e.date;
    mine.set(k, g);
  }
  const named = new Map(); // skill -> projects with a row of their own, for the `*` rule
  for (const g of mine.values()) if (g.p !== "*") (named.get(g.s) ?? named.set(g.s, new Set()).get(g.s)).add(g.p);
  for (const g of mine.values()) {
    let seen;
    if (g.p === "*") {
      seen = 0;
      for (const [k, n] of ledger) { const [s, p] = k.split("\0"); if (s === g.s && !named.get(g.s)?.has(p)) seen += n; }
    } else seen = ledger.get(`${g.s}\0${g.p}`) ?? 0;
    book(`t ${g.s} ${g.p}`, Math.max(0, g.count - seen), g.date, g.s, g.p);
  }
  for (const e of other) book(`o ${name(e.skill)} ${lc(e.project)} ${lc(e.machine)}`, e.count, e.date, name(e.skill), lc(e.project));
  return out;
}

// ---- ingest ----
// known: Map(name -> how many discovered skills carry it). tally: the merged Map or null. roots: history/logs.mjs defaultRoots shape.
// -> {ledger: n new ledger uses, tally: n new tally uses, files: files read}
export function ingest({ dir = usesDir(), roots, known, tally = new Map(), machine, now = Date.now() }) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const state = readJson(path.join(dir, "state.json")) ?? {};
  state.files ??= {}; state.cwds ??= {}; state.booked ??= {};
  const knownName = (n) => matchName(n, known) != null;
  const { events, files } = scanLedger({ roots, known: knownName, state, now });

  const cutoff = now - 396 * DAY;
  const seenSets = new Map(), seenNew = new Map(), add = new Map();
  const seenOf = (m) => {
    let s = seenSets.get(m);
    if (!s) { s = new Set(); try { for (const k of fs.readFileSync(path.join(dir, `seen-${m}.txt`), "utf8").split("\n")) if (k) s.add(k); } catch { /* none yet */ } seenSets.set(m, s); }
    return s;
  };
  let nLedger = 0, first = state.ledgerFirst || "";
  for (const e of events) {
    if (e.ms < cutoff || e.ms > now + DAY) continue;
    const d = dayOf(e.ms), m = monthOfDay(d), set = seenOf(m);
    if (set.has(e.id)) continue;
    set.add(e.id);
    (seenNew.get(m) ?? seenNew.set(m, []).get(m)).push(e.id);
    const r = { d, s: matchName(e.skill, known) ?? e.skill, p: projectOf(e.cwd, state.cwds), m: e.model, src: "ledger", n: 1 };
    const k = rowKey(r), c = add.get(k);
    if (c) c.n++; else add.set(k, r);
    nLedger++;
    if (!first || d < first) first = d;
  }
  // events and ids are on disk before the offsets are: a crash between them re-reads, and the ids drop the repeats
  appendRows(dir, [...add.values()]);
  for (const [m, ids] of seenNew) fs.appendFileSync(path.join(dir, `seen-${m}.txt`), ids.join("\n") + "\n", { mode: 0o600 });
  state.ledgerFirst = first;
  writeAtomic(path.join(dir, "state.json"), state);

  // the tally only after the whole ledger is read, so a half-read ledger never books a false gap
  const ledger = new Map();
  for (const r of loadRows(dir, now)) if (r.src === "ledger") ledger.set(`${r.s}\0${r.p}`, (ledger.get(`${r.s}\0${r.p}`) ?? 0) + r.n);
  const gaps = tallyGaps({ tally, ledger, machine, known, booked: state.booked, ledgerFirst: state.ledgerFirst, now });
  appendRows(dir, gaps);
  writeAtomic(path.join(dir, "state.json"), state);
  trim(dir, now);
  return { ledger: nLedger, tally: gaps.reduce((n, g) => n + g.n, 0), files };
}

// ---- shapes for the page ----
const later = (a, b) => (a > b ? a : b);
// Same shape tally.mjs aggregate() gives, so joinNames, listShape and skillsUsedBy take it unchanged; adds models and the ledger/tally split.
// -> Map(name -> {uses, last, projects: Map, machines: Set, rows: [], older, models: Map(model -> n), split: {ledger, tally}})
export function aggregateRows(rows) {
  const out = new Map();
  for (const r of rows) {
    let s = out.get(r.s);
    if (!s) out.set(r.s, (s = { uses: 0, last: "", projects: new Map(), machines: new Set(), rows: [], older: { uses: 0, last: "" }, models: new Map(), split: { ledger: 0, tally: 0 } }));
    s.uses += r.n; s.last = later(s.last, r.d);
    s.split[r.src] += r.n;
    s.models.set(r.m, (s.models.get(r.m) ?? 0) + r.n);
    const p = s.projects.get(r.p) ?? { uses: 0, last: "" };
    p.uses += r.n; p.last = later(p.last, r.d);
    s.projects.set(r.p, p);
  }
  return out;
}

// Daily counts by model for the chart: [[YYYY-MM-DD, {model: n}]] oldest first, the last `days` days (the page picks 24h, 7d, 30d, 3mo from them).
export function dailyByModel(rows, { now = Date.now(), days = 91, skill = null } = {}) {
  const from = dayOf(now - (days - 1) * DAY);
  const per = new Map();
  for (const r of rows) {
    if (r.d < from || (skill && r.s !== skill)) continue;
    const o = per.get(r.d) ?? per.set(r.d, {}).get(r.d);
    o[r.m] = (o[r.m] ?? 0) + r.n;
  }
  const out = [];
  for (let i = days - 1; i >= 0; i--) { const d = dayOf(now - i * DAY); out.push([d, per.get(d) ?? {}]); }
  return out;
}

// S60: the most used skills in a window (not over time): [{ s, n, by: { model: n } }], most used first. days 2 = today and yesterday ("24 h").
export function topSkills(rows, { now = Date.now(), days = 30 } = {}) {
  const from = dayOf(now - (days - 1) * DAY);
  const per = new Map();
  for (const r of rows) {
    if (r.d < from) continue;
    const o = per.get(r.s) ?? per.set(r.s, { s: r.s, n: 0, by: {} }).get(r.s);
    o.n += r.n; o.by[r.m] = (o.by[r.m] ?? 0) + r.n;
  }
  return [...per.values()].sort((a, b) => b.n - a.n || a.s.localeCompare(b.s));
}
export const TOP_DAYS = { "24h": 2, "7d": 7, "30d": 30, "3mo": 91 };

// ---- active models (S51) ----
const ACTIVE_DAYS = 30;
export function readActivity(dir = usesDir()) { return readJson(path.join(dir, "state.json"))?.activity ?? {}; }
// A model is active when Minion has an account for it, or its logs changed in the last 30 days, or the cache holds a use of it that recent.
// models: [{id}]; providers: Set of account providers; activity: {model: ms}; rows: cache rows. -> Map(id -> bool)
export function activeModels({ models, providers = new Set(), activity = {}, rows = [], now = Date.now() }) {
  const since = dayOf(now - ACTIVE_DAYS * DAY);
  const recent = new Set(rows.filter((r) => r.d >= since).map((r) => r.m));
  return new Map(models.map((m) => [m.id, providers.has(m.id) || recent.has(m.id) || (activity[m.id] ?? 0) >= now - ACTIVE_DAYS * DAY]));
}
