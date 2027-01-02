// Plan-usage history (docs/specs/minion-history.md). Appends one line per fresh usage answer and reads
// them back as per-window series. No network, no Electron: plain node, so the tests stub it.
// Unreadable or corrupt files count as absent, never fatal.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { dataDir } from "../places.mjs";
import { tilde } from "../tilde.mjs";

const GAP_MS = 15 * 60_000; // R2: two samples further apart than this are not joined
const MAX_POINTS = 300;
const KEEP_MONTHS = 13;     // R10: full detail this long, then one line per UTC day
const DAY = 86_400_000;
// R17: "all" has no fixed span; it reaches back to the oldest line read.
const RANGES = { "24h": DAY, "7d": 7 * DAY, "30d": 30 * DAY, "3mo": 90 * DAY, "13mo": 396 * DAY, all: Infinity };
const WEEKLY_AFTER_DAYS = 300; // R17: All's plan points go from days to weeks past this many days

export const historyDir = () => path.join(dataDir(), "history");

// E39: hub records live beside history, not in it (docs/specs/minion-hub.md H12).
export const hubDir = () => path.join(dataDir(), "hub");
const KEEP_RECORD_MONTHS = 3;

const toMs = (at) => (at instanceof Date ? at.getTime() : typeof at === "string" ? Date.parse(at) : Number(at));
const monthKey = (ms) => new Date(ms).toISOString().slice(0, 7);
const monthIndex = (y, m) => y * 12 + (m - 1);

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; }
}

// payload: windows {key: [usedPercent, resetsAt]} or {err}. Whole line, one append (a crash loses at most one).
// src "web" (E39 hub H10): a window the browser reported, under its own "web " keys; fetched lines carry no src.
export function record(id, at, payload, { src } = {}) {
  const ms = toMs(at);
  if (!id || Number.isNaN(ms)) return;
  const line = { t: new Date(ms).toISOString(), a: id };
  if (typeof payload?.err === "string") line.err = payload.err;
  // History keeps the total only: a window's third element (the per-product split) is never written.
  else if (payload && typeof payload === "object") line.w = Object.fromEntries(Object.entries(payload).map(([k, v]) => [k, Array.isArray(v) ? v.slice(0, 2) : v]));
  else return;
  if (src === "web") line.src = "web";
  const dir = historyDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.appendFileSync(path.join(dir, `plan-${monthKey(ms)}.jsonl`), JSON.stringify(line) + "\n", { mode: 0o600 });
}

// E39 hub H10: the newest browser-reported (src "web") windows per account, {id: {t, w}}, from the newest month that
// has any. Kept apart from fetched lines so neither ever hides the other.
export function newestWeb() {
  const dir = historyDir();
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => /^plan-\d{4}-\d{2}\.jsonl$/.test(f)).sort().reverse().slice(0, 2); } catch { return {}; }
  const out = {};
  for (const f of files) {
    let text = "";
    try { text = fs.readFileSync(path.join(dir, f), "utf8"); } catch { continue; }
    for (const raw of text.split("\n")) {
      if (!raw.includes('"src":"web"')) continue;
      let s;
      try { s = JSON.parse(raw); } catch { continue; }
      const t = Date.parse(s?.t);
      if (s?.src !== "web" || typeof s.a !== "string" || Number.isNaN(t) || !s.w || typeof s.w !== "object") continue;
      if (!out[s.a] || out[s.a].t < t) out[s.a] = { t, w: s.w };
    }
    if (Object.keys(out).length) break;
  }
  return out;
}

// Newest fetched `included` pair for an account (refresh R8 / T-GROK-BARS). Same files as newestWeb.
// Skip err, src web, and lines with no included so an empty-ok sample cannot hide last-good week remaining.
export function newestFetchedIncluded(id) {
  if (!id) return null;
  const dir = historyDir();
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => /^plan-\d{4}-\d{2}\.jsonl$/.test(f)).sort().reverse().slice(0, 2); } catch { return null; }
  let best = null;
  for (const f of files) {
    let text = "";
    try { text = fs.readFileSync(path.join(dir, f), "utf8"); } catch { continue; }
    for (const raw of text.split("\n")) {
      if (!raw) continue;
      let s;
      try { s = JSON.parse(raw); } catch { continue; }
      if (s.a !== id || typeof s.err === "string" || s.src === "web") continue;
      const pair = s.w?.included;
      if (!Array.isArray(pair) || pair.length < 1) continue;
      const t = Date.parse(s.t);
      if (Number.isNaN(t)) continue;
      if (!best || t > best.t) best = { t, included: pair.slice(0, 2) };
    }
    if (best) break;
  }
  return best ? best.included : null;
}

// R4: names.json is account id -> {provider, name, removed?}. An id not in the current rows is marked removed, not dropped.
export function recordNames(rows) {
  const dir = historyDir();
  const file = path.join(dir, "names.json");
  const names = readJson(file) ?? {};
  const seen = new Set();
  for (const { id, provider, name } of rows) {
    if (!id) continue;
    seen.add(id);
    names[id] = { provider, name };
  }
  for (const id of Object.keys(names)) if (!seen.has(id)) names[id].removed = true;
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(names), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

// Months a [from, to] window touches, by file name; an unbounded start reads every month.
const monthSpan = (from, to) => [Number.isFinite(from) ? monthKey(from) : "0000-00", monthKey(to)];

// days: also return R12 day lines, as {t: the UTC day's start, day: true, w: {key: [highest used, resetsAt]}}.
// Only All asks for them (R17): the fixed ranges read full detail.
function samplesSince(from, to, { days = false } = {}) {
  const dir = historyDir();
  let files = [];
  try { files = fs.readdirSync(dir); } catch { return []; }
  const [first, last] = monthSpan(from, to);
  const out = [];
  for (const f of files.sort()) {
    const m = /^plan-(\d{4}-\d{2})\.jsonl$/.exec(f);
    if (!m || m[1] < first || m[1] > last) continue;
    let text = "";
    try { text = fs.readFileSync(path.join(dir, f), "utf8"); } catch { continue; }
    for (const raw of text.split("\n")) {
      if (!raw) continue;
      let s;
      try { s = JSON.parse(raw); } catch { continue; }
      if (typeof s?.d === "string") {
        const t = Date.parse(`${s.d}T00:00:00Z`);
        if (!days || typeof s.a !== "string" || Number.isNaN(t) || t + DAY <= from || t > to || !s.w || typeof s.w !== "object") continue;
        const w = {};
        for (const [k, v] of Object.entries(s.w)) if (Array.isArray(v) && typeof v[1] === "number") w[k] = [v[1], v[3] ?? null];
        out.push({ t, a: s.a, day: true, w });
        continue;
      }
      const t = Date.parse(s?.t);
      if (typeof s?.a !== "string" || Number.isNaN(t) || t < from || t > to) continue;
      if (typeof s.err !== "string" && (!s.w || typeof s.w !== "object")) continue;
      out.push({ t, a: s.a, err: s.err, w: s.w, src: s.src === "web" ? "web" : "" });
    }
  }
  return out.sort((x, y) => x.t - y.t);
}

// E37 R7: a bucket keeps its lowest % left, which is its highest % used. A mean of a 5-hour sawtooth hides
// how close the window came to running out, and running out is what the glance colours warn about.
function bucket(segment, width) {
  if (width <= 0) return segment;
  const out = [];
  let cur = null;
  for (const [t, v, reset] of segment) {
    const b = Math.floor(t / width);
    if (cur && cur.b === b) { cur.max = Math.max(cur.max, v); cur.last = t; cur.reset = reset; }
    else {
      if (cur) out.push([cur.last, cur.max, cur.reset]);
      cur = { b, max: v, last: t, reset };
    }
  }
  if (cur) out.push([cur.last, cur.max, cur.reset]);
  return out;
}

// Returns { range, from, to, accounts: [{id, name, provider, removed, windows: {key: [segment, ...]}}] };
// a segment is [[epochMs, usedPercent, resetsAt], ...]. Only ids, names, times and numbers (R11).
export function query(range, accountId, { now = Date.now() } = {}) {
  const names = readJson(path.join(historyDir(), "names.json")) ?? {};
  if (range === "all") return queryAll(accountId, now, names);
  const span = RANGES[range] && Number.isFinite(RANGES[range]) ? RANGES[range] : RANGES["24h"];
  const to = now;
  const from = to - span;
  // H10: gaps are kept per source, so a browser's reports between two fetches never join a fetched gap, nor the reverse.
  const per = new Map(); // id -> { windows: {key: segments}, open: {src: {key: segment}}, last: {src: t} }
  for (const s of samplesSince(from, to)) {
    if (accountId && s.a !== accountId) continue;
    let acc = per.get(s.a);
    if (!acc) per.set(s.a, (acc = { windows: {}, open: {}, last: {} }));
    const last = acc.last[s.src] ?? null;
    if (s.err !== undefined || (last !== null && s.t - last > GAP_MS)) acc.open[s.src] = {};
    if (s.err !== undefined) { acc.last[s.src] = null; continue; }
    acc.last[s.src] = s.t;
    const open = (acc.open[s.src] ??= {});
    for (const [key, val] of Object.entries(s.w)) {
      if (!Array.isArray(val) || typeof val[0] !== "number") continue;
      let seg = open[key];
      if (!seg) {
        seg = open[key] = [];
        (acc.windows[key] ??= []).push(seg);
      }
      seg.push([s.t, val[0], val[1] ?? null]);
    }
  }
  const width = Math.floor(span / MAX_POINTS);
  const accounts = [...per].map(([id, { windows }]) => {
    const bucketed = {};
    for (const [key, segs] of Object.entries(windows)) bucketed[key] = segs.map((seg) => bucket(seg, width));
    const n = names[id];
    return { id, name: n?.name ?? id, provider: n?.provider ?? "", removed: Boolean(n?.removed), windows: bucketed };
  });
  return { range, from, to, accounts };
}

// R17: All is one point per UTC day at its highest used % (E37 R7), per week past ~300 days; points join only when
// their days (or weeks) are consecutive, so a missing day is a gap (R2). Error samples add no point.
function queryAll(accountId, now, names) {
  const per = new Map(); // id -> key -> Map(dayIndex -> [max, lastT, reset])
  let first = Infinity;
  for (const s of samplesSince(-Infinity, now, { days: true })) {
    if ((accountId && s.a !== accountId) || s.err !== undefined) continue;
    const di = Math.floor(s.t / DAY);
    first = Math.min(first, di);
    let keys = per.get(s.a);
    if (!keys) per.set(s.a, (keys = new Map()));
    for (const [key, val] of Object.entries(s.w)) {
      if (!Array.isArray(val) || typeof val[0] !== "number") continue;
      let days = keys.get(key);
      if (!days) keys.set(key, (days = new Map()));
      const cur = days.get(di);
      if (!cur) days.set(di, [val[0], s.t, val[1] ?? null]);
      else { cur[0] = Math.max(cur[0], val[0]); if (s.t >= cur[1]) { cur[1] = s.t; cur[2] = val[1] ?? null; } }
    }
  }
  const from = Number.isFinite(first) ? first * DAY : now - DAY;
  // Day 0 (1970-01-01) is a Thursday; +3 starts weeks on Monday, like the token buckets.
  const weekly = (now - from) / DAY > WEEKLY_AFTER_DAYS;
  const unit = weekly ? 7 : 1;
  const idxOf = (di) => (weekly ? Math.floor((di + 3) / 7) : di);
  const startOf = (i) => (weekly ? i * 7 - 3 : i) * DAY;
  const accounts = [...per].map(([id, keys]) => {
    const windows = {};
    for (const [key, days] of keys) {
      const buckets = new Map();
      for (const [di, [max, , reset]] of days) {
        const i = idxOf(di);
        const b = buckets.get(i);
        if (!b) buckets.set(i, [max, reset]);
        else if (max > b[0]) b[0] = max;
      }
      const segs = [];
      let prev = null;
      for (const i of [...buckets.keys()].sort((x, y) => x - y)) {
        const [max, reset] = buckets.get(i);
        if (prev === null || i !== prev + 1) segs.push([]);
        segs[segs.length - 1].push([startOf(i) + (unit * DAY) / 2, max, reset]);
        prev = i;
      }
      windows[key] = segs;
    }
    const n = names[id];
    return { id, name: n?.name ?? id, provider: n?.provider ?? "", removed: Boolean(n?.removed), windows };
  });
  return { range: "all", from, to: now, accounts };
}

// ---- tokens (E36 part 2, E38) ----
const HOUR = 3_600_000;
const dayStart = (ms) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
const addDays = (ms, n) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime(); };

const monthStart = (ms) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); };

// Hour buckets at 24h, day at 7d/30d/3mo, week (Monday) at 13mo, month at All from the month of `first` (R17); the last
// bucket holds `now`. DST-safe by stepping on dates.
function bucketsFor(range, now, first = now) {
  if (range === "all") {
    const out = [];
    const end = monthStart(now);
    for (let d = new Date(monthStart(Math.min(first, now))); d.getTime() <= end; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) out.push(d.getTime());
    return out;
  }
  if (range === "24h") { const end = Math.floor(now / HOUR) * HOUR; return Array.from({ length: 24 }, (_, i) => end - (23 - i) * HOUR); }
  const step = range === "13mo" ? 7 : 1;
  const count = range === "7d" ? 7 : range === "30d" ? 30 : range === "3mo" ? 90 : 57;
  let end = dayStart(now);
  if (range === "13mo") end = addDays(end, -((new Date(end).getDay() + 6) % 7));
  return Array.from({ length: count }, (_, i) => addDays(end, -(count - 1 - i) * step));
}

// A line's time: its hour, or for an R12 day line noon UTC, which stays on its date in any time zone within 12 h.
const lineMs = (e) => (typeof e.h === "string" ? Date.parse(e.h.slice(0, 13) + ":00:00Z") : Date.parse(`${e.d}T12:00:00Z`));

// days: also return R12 day lines; only All asks (R17).
function tokenLines(from, to, { days = false } = {}) {
  const dir = historyDir();
  let files = [];
  try { files = fs.readdirSync(dir); } catch { return []; }
  // Antigravity is a single-login provider: roll pre-registration "cli:antigravity" lines into the active account on read without rewriting history.
  const rawAccs = readJson(path.join(dataDir(), "accounts.json"));
  const accList = Array.isArray(rawAccs) ? rawAccs : Array.isArray(rawAccs?.accounts) ? rawAccs.accounts : [];
  const agyId = accList.find((a) => a?.provider === "antigravity" && typeof a.id === "string" && a.id)?.id ?? null;
  const [first, last] = monthSpan(from, to);
  const out = [];
  for (const f of files.sort()) {
    const m = /^tokens-(\d{4}-\d{2})\.jsonl$/.exec(f);
    if (!m || m[1] < first || m[1] > last) continue;
    let text = "";
    try { text = fs.readFileSync(path.join(dir, f), "utf8"); } catch { continue; }
    for (const raw of text.split("\n")) {
      if (!raw) continue;
      try {
        const e = JSON.parse(raw);
        if (typeof e?.a === "string" && typeof e.r === "string" && (typeof e.h === "string" || (days && typeof e.d === "string"))) {
          if (agyId && e.a === "cli:antigravity") e.a = agyId;
          out.push(e);
        }
      } catch { /* corrupt line: absent */ }
    }
  }
  return out;
}

// Every repo name repos.json has ever recorded, sorted: the Appearance pane's suggestions for a pinned repo. Names only (R9).
export function knownRepoNames() {
  const known = readJson(path.join(historyDir(), "repos.json"))?.repos ?? {};
  return [...new Set(Object.values(known).map((k) => k?.name).filter((n) => typeof n === "string" && n))].sort((a, b) => a.localeCompare(b));
}

// Which repos each account's tokens were charged to over the last `days` days: Map account id -> [{ name, path, last }],
// names as repos.json has them (a repo never seen by name is left out), paths `~`-shortened. One read of the token
// lines for every account; the "Used by" label in the accounts pane is built from it.
export function usedRepos({ now = Date.now(), days = 30, home = os.homedir() } = {}) {
  const known = readJson(path.join(historyDir(), "repos.json"))?.repos ?? {};
  const from = now - days * DAY;
  const per = new Map();
  for (const e of tokenLines(from, now)) {
    const hs = lineMs(e);
    const k = known[e.r];
    if (!k?.name || hs < from || hs > now) continue;
    if (!(e.in || e.out || e.cw || e.cr)) continue;
    let m = per.get(e.a);
    if (!m) per.set(e.a, (m = new Map()));
    const last = Date.parse(e.l) || hs;
    // DEDUP-1: two names for one real folder (a link and its target) are one repo; the name of the spelling that is the real path wins.
    const rp = k.path && path.isAbsolute(k.path) ? realPath(k.path) : "";
    const key = rp ? "p:" + rp : k.name.toLowerCase();
    const cur = m.get(key);
    const canonical = !!rp && rp === k.path;
    const all = spent(e), sub = subSpent(e);
    if (!cur) m.set(key, { name: k.name, path: k.path ? tilde(rp || k.path, home) : "", last, canonical, all, sub });
    else {
      const win = canonical && !cur.canonical;
      m.set(key, { name: win ? k.name : cur.name, path: cur.path, last: Math.max(last, cur.last), canonical: cur.canonical || canonical, all: cur.all + all, sub: cur.sub + sub });
    }
  }
  // `subOnly`: the account's tokens in this repo all came from sub-agents (it only handed work to this account's models), set only when true.
  return new Map([...per].map(([a, m]) => [a, [...m.values()].map(({ canonical, all, sub, ...r }) => (all > 0 && sub === all ? { ...r, subOnly: true } : r))]));
}

// Rows for the account ids given (E1: the caller adds every account with the same login; `group` names the others).
// Only names, times and numbers (R11, E7): no session ids, cwds, branches or models.
export function repos(range, accountIds, { now = Date.now(), group = [], home = os.homedir() } = {}) {
  const want = new Set(Array.isArray(accountIds) ? accountIds : [accountIds]);
  const all = range === "all";
  const kind = RANGES[range] ? range : "24h";
  // All reads every month, day lines included, and starts at this account's oldest line (R17).
  const lines = all ? tokenLines(-Infinity, now, { days: true }).filter((e) => want.has(e.a)) : null;
  const first = all ? lines.reduce((m, e) => Math.min(m, lineMs(e) || m), now) : now;
  const buckets = bucketsFor(kind, now, first);
  const index = new Map(buckets.map((b, i) => [b, i]));
  const bucketOf = kind === "24h" ? (ms) => Math.floor(ms / HOUR) * HOUR : kind === "13mo" ? (ms) => { const d = dayStart(ms); return addDays(d, -((new Date(d).getDay() + 6) % 7)); } : all ? monthStart : dayStart;
  const from = buckets[0];
  const known = readJson(path.join(historyDir(), "repos.json"))?.repos ?? {};
  const scanned = readJson(path.join(historyDir(), "scan.json"))?.from;
  const rows = new Map();
  for (const e of lines ?? tokenLines(from, now)) {
    if (!want.has(e.a)) continue;
    const hs = lineMs(e);
    const i = index.get(bucketOf(hs));
    if (i === undefined || hs > now) continue;
    let row = rows.get(e.r);
    // R16: a bucket with no line is null, never 0, so a month without records draws as a gap.
    if (!row) rows.set(e.r, (row = { r: e.r, sessions: new Set(), ns: 0, t: { in: 0, out: 0, cw: 0, cr: 0 }, last: 0, w: { o: 0, l: 0, k: 0 }, sub: 0, all: 0, series: buckets.map(() => null) }));
    // A day line carries its distinct sessions as a count (R12); hour lines name theirs.
    if (typeof e.h === "string") row.sessions.add(e.s); else row.ns += Number(e.ns) || 0;
    for (const k of ["in", "out", "cw", "cr"]) row.t[k] += e[k] || 0;
    row.all += spent(e); row.sub += subSpent(e);
    row.last = Math.max(row.last, Date.parse(e.l) || hs);
    row.w[e.b] = (row.w[e.b] ?? 0) + (e.in || 0) + (e.out || 0) + (e.cw || 0) + (e.cr || 0);
    row.series[i] = (row.series[i] ?? 0) + (e.in || 0) + (e.out || 0) + (e.cw || 0);
  }
  const out = [...rows.values()].map((row) => {
    const k = known[row.r];
    const p = k?.path ?? "";
    // The basis is the weakest source that covers most of the tokens: owner records only when they are the majority.
    const sum = row.w.o + row.w.l + row.w.k;
    const basis = row.w.o * 2 > sum ? "o" : row.w.k > row.w.l ? "k" : row.w.o && !row.w.l && !row.w.k ? "o" : "l";
    return { name: k?.name ?? "(unknown)", path: p ? tilde(p, home) : "", last: row.last, sessions: row.sessions.size + row.ns, tokens: row.t, basis, series: row.series, ...(row.all > 0 && row.sub === row.all ? { subOnly: true } : {}) };
  });
  // E4: two rows with one name get their parent folder.
  const count = new Map();
  for (const r of out) count.set(r.name, (count.get(r.name) ?? 0) + 1);
  for (const r of out) if (count.get(r.name) > 1 && r.path) r.name = `${path.basename(path.dirname(r.path.replace(/^~/, home)))}/${r.name}`;
  out.sort((x, y) => y.tokens.in + y.tokens.out + y.tokens.cw - (x.tokens.in + x.tokens.out + x.tokens.cw));
  const seenSince = typeof scanned === "number" ? Math.max(from, scanned) : from;
  return { from, to: now, seenSince, shared: group.map((g) => g.name), buckets, repos: out };
}

// ---- Projects (docs/specs/minion-projects.md R1, R8, R9) ----
const realPath = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
const repoPath = (k) => k?.main || k?.path || "";
const spent = (e) => (e.in || 0) + (e.out || 0) + (e.cw || 0);
// SUBONLY (operator, 2026-12-15): the tokens of a line that came from sub-agent logs. An hour line carries `sub: 1`; a day line (compactDays) the count in `subt`; a line from before this has neither.
const subSpent = (e) => (e.subt != null ? Number(e.subt) || 0 : e.sub ? spent(e) : 0);

// Every repo the logs charged tokens to in the last 13 months, one entry per recorded folder: [{path (absolute), name, tokens30,
// accounts {id: tokens30}, lastBy {id: ms}, last}]. `lastBy` (T-LAST-ACCOUNT): the newest record time (`l`) of any 30-day line per account. Names and paths only (R14); the caller merges by real path.
export function projectsUsed({ now = Date.now(), days = 30 } = {}) {
  const known = readJson(path.join(historyDir(), "repos.json"))?.repos ?? {};
  const from13 = now - RANGES["13mo"], from30 = now - days * DAY, from3m = now - RANGES["3mo"];
  const per = new Map();
  for (const e of tokenLines(from13, now)) {
    const hs = lineMs(e), k = known[e.r];
    const p = repoPath(k);
    if (!p || !k.name || hs < from13 || hs > now || !spent(e) && !e.cr) continue;
    let cur = per.get(p);
    if (!cur) per.set(p, (cur = { path: p, name: k.name, tokens30: 0, tokens3m: 0, tokens13: 0, accounts: {}, lastBy: {}, last: 0 }));
    const last = Date.parse(e.l) || hs;
    if (last > cur.last) cur.last = last;
    cur.tokens13 += spent(e);
    if (hs >= from3m) cur.tokens3m += spent(e);
    if (hs >= from30) { cur.tokens30 += spent(e); cur.accounts[e.a] = (cur.accounts[e.a] || 0) + spent(e); if (last > (cur.lastBy[e.a] || 0)) cur.lastBy[e.a] = last; }
  }
  return [...per.values()];
}

// One project's token use (R9): totals for 24 h, 7 d, 30 d, 3 mo and 13 mo, and per-account series over `range`. The project is the folder
// `projectPath`; every repo key whose recorded folder resolves to it counts. cache reads are summed apart (R9).
// `owns(repoPath)` (R23) replaces the equal-to-projectPath test when the project is a group of copies: the caller decides which recorded
// folders belong to it, so a line is charged to exactly one copy.
export function projectUsage(projectPath, range, { now = Date.now(), real = realPath, owns = null } = {}) {
  const known = readJson(path.join(historyDir(), "repos.json"))?.repos ?? {};
  const keys = new Set(Object.entries(known).filter(([, k]) => repoPath(k) && (owns ? owns(repoPath(k)) : real(repoPath(k)) === projectPath)).map(([r]) => r));
  const kind = RANGES[range] && range !== "all" ? range : "7d";
  const buckets = bucketsFor(kind, now);
  const index = new Map(buckets.map((b, i) => [b, i]));
  const bucketOf = kind === "24h" ? (ms) => Math.floor(ms / HOUR) * HOUR : kind === "13mo" ? (ms) => { const d = dayStart(ms); return addDays(d, -((new Date(d).getDay() + 6) % 7)); } : dayStart;
  const totals = { "24h": 0, "7d": 0, "30d": 0, "3mo": 0, "13mo": 0 };
  const accounts = new Map();
  let cacheReads = 0, last = 0;
  const sessions = new Set();
  const from = buckets[0];
  for (const e of keys.size ? tokenLines(now - RANGES["13mo"], now) : []) {
    if (!keys.has(e.r)) continue;
    const hs = lineMs(e);
    if (hs > now || hs < now - RANGES["13mo"]) continue;
    const n = spent(e);
    for (const w of ["24h", "7d", "30d", "3mo", "13mo"]) if (hs >= now - RANGES[w]) totals[w] += n;
    last = Math.max(last, Date.parse(e.l) || hs);
    const i = index.get(bucketOf(hs));
    if (i === undefined) continue;
    let a = accounts.get(e.a);
    if (!a) accounts.set(e.a, (a = { id: e.a, tokens: 0, series: buckets.map(() => 0) }));
    a.tokens += n; a.series[i] += n;
    cacheReads += e.cr || 0;
    if (typeof e.h === "string") sessions.add(e.s);
  }
  const list = [...accounts.values()].filter((a) => a.tokens > 0).sort((x, y) => y.tokens - x.tokens);
  return { range: kind, from, to: now, buckets, totals, accounts: list, cacheReads, last, sessions: sessions.size, hasTokens: totals["13mo"] > 0 };
}

// ---- Usage overview (docs/specs/minion-usage.md U3-U10) ----
// One pass over the token lines for the whole page: totals for the range and for the equal period before it, a stacked series per
// account and per recorded repo folder, and a total and top account per day. The caller (main) folds repo folders into projects (U7).
// Tokens are in + out + cw (U3); cache reads are summed apart. Names, ids, paths, times and numbers only (U10).
export function usageOverview(range, { now = Date.now(), home = os.homedir() } = {}) {
  const kind = RANGES[range] && range !== "all" ? range : "30d";
  const buckets = bucketsFor(kind, now);
  const index = new Map(buckets.map((b, i) => [b, i]));
  const bucketOf = kind === "24h" ? (ms) => Math.floor(ms / HOUR) * HOUR : kind === "13mo" ? (ms) => { const d = dayStart(ms); return addDays(d, -((new Date(d).getDay() + 6) % 7)); } : dayStart;
  const from = buckets[0];
  // The previous period is as long as the buckets cover, ending where they start.
  const stepDays = kind === "13mo" ? 7 : 1;
  const prevFrom = kind === "24h" ? from - DAY : addDays(from, -buckets.length * stepDays);
  const names = readJson(path.join(historyDir(), "names.json")) ?? {};
  const known = readJson(path.join(historyDir(), "repos.json"))?.repos ?? {};
  const accounts = new Map(), repoRows = new Map(), perDay = new Map();
  let total = 0, prevTotal = 0, cacheReads = 0;
  const hourly = new Map();
  for (const e of tokenLines(prevFrom, now, { days: true })) {
    const hs = lineMs(e);
    if (!(hs <= now) || hs < prevFrom) continue;
    const n = spent(e);
    const cur = hs >= from;
    const acc = accounts.get(e.a) ?? { id: e.a, tokens: 0, prev: 0, series: buckets.map(() => 0) };
    accounts.set(e.a, acc);
    const k = known[e.r];
    const rp = repoPath(k);
    const repo = repoRows.get(e.r) ?? { name: k?.name ?? "(unknown)", path: rp ? tilde(rp, home) : "", abs: rp, tokens: 0, prev: 0, series: buckets.map(() => 0) };
    repoRows.set(e.r, repo);
    if (!cur) { acc.prev += n; repo.prev += n; prevTotal += n; continue; }
    const i = index.get(bucketOf(hs));
    if (i === undefined) continue;
    acc.tokens += n; acc.series[i] += n; repo.tokens += n; repo.series[i] += n;
    total += n; cacheReads += e.cr || 0;
    if (kind === "24h") hourly.set(i, (hourly.get(i) ?? 0) + n);
    else {
      const d = dayStart(hs);
      const day = perDay.get(d) ?? { t: d, n: 0, by: new Map() };
      perDay.set(d, day);
      day.n += n; day.by.set(e.a, (day.by.get(e.a) ?? 0) + n);
    }
  }
  // Days, oldest first, from the first bucket to today; a day with no line is { n: 0 } (a gap, history R2).
  const days = [];
  if (kind !== "24h") {
    for (let d = from; d <= dayStart(now); d = addDays(d, 1)) {
      const day = perDay.get(d);
      const top = day ? [...day.by].sort((x, y) => y[1] - x[1])[0] : null;
      days.push({ t: d, n: day?.n ?? 0, top: top ? { a: top[0], n: top[1] } : null });
    }
  }
  const busiest = kind === "24h"
    ? [...hourly].sort((x, y) => y[1] - x[1])[0]
    : days.reduce((m, d) => (d.n > (m?.n ?? 0) ? d : m), null);
  const pick = (r) => r.tokens > 0 || r.prev > 0;
  return {
    range: kind, from, to: now, buckets, total, prevTotal, cacheReads,
    busiest: busiest ? (kind === "24h" ? { t: buckets[busiest[0]], n: busiest[1], unit: "hour" } : { t: busiest.t, n: busiest.n, unit: "day" }) : null,
    accounts: [...accounts.values()].filter(pick).map((a) => ({ ...a, name: names[a.id]?.name ?? "", provider: names[a.id]?.provider ?? "" })).sort((x, y) => y.tokens - x.tokens),
    repos: [...repoRows.values()].filter(pick).sort((x, y) => y.tokens - x.tokens),
    days,
  };
}

// Rewrites one closed month with one line per h+a+r+s (temp file, then rename). The reader sums same-key lines, so
// a compacted and an uncompacted month read the same.
function compact(file) {
  let text = "";
  try { text = fs.readFileSync(file, "utf8"); } catch { return; }
  const rank = { k: 0, l: 1, o: 2 };
  const merged = new Map();
  let raw = 0;
  for (const line of text.split("\n")) {
    if (!line) continue;
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    raw++;
    const key = `${e.h}|${e.a}|${e.r}|${e.s}|${e.sub ? 1 : 0}`; // SUBONLY (operator, 2026-12-15): a sub-agent line stays its own line
    const m = merged.get(key);
    if (!m) { merged.set(key, { ...e }); continue; }
    for (const k of ["in", "out", "cw", "cr", "n"]) m[k] = (m[k] || 0) + (e[k] || 0);
    if ((rank[e.b] ?? 1) < (rank[m.b] ?? 1)) m.b = e.b;
    if (e.l > m.l) m.l = e.l;
  }
  if (merged.size === raw) return;
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, [...merged.values()].map((e) => JSON.stringify(e)).join("\n") + "\n", { mode: 0o600 });
  fs.renameSync(tmp, file);
}

// R12: a month past 13 becomes one line per UTC day: plan per day x account, tokens per day x account x repo. Day
// lines merged with day lines give the same lines, and an unchanged result is not rewritten, so a second run changes
// no bytes. Unreadable lines are dropped (they already read as absent). Temp file, then rename.
export function compactDays(file) {
  let text = "";
  try { text = fs.readFileSync(file, "utf8"); } catch { return; }
  const tokens = path.basename(file).startsWith("tokens-");
  const rank = { k: 0, l: 1, o: 2 };
  const days = new Map();
  const parsed = [];
  for (const line of text.split("\n")) {
    if (!line) continue;
    try { const e = JSON.parse(line); if (e && typeof e === "object" && typeof e.a === "string") parsed.push(e); } catch { /* corrupt: absent */ }
  }
  // Plan "last" is the latest sample's; samples are appended in time order, and day lines come before them.
  const timeOf = (e) => (typeof e.d === "string" ? Date.parse(`${e.d}T00:00:00Z`) - 1 : Date.parse(tokens ? e.l : e.t));
  parsed.sort((x, y) => (timeOf(x) || 0) - (timeOf(y) || 0));
  for (const e of parsed) {
    const d = typeof e.d === "string" ? e.d : String(tokens ? e.h : e.t).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    if (tokens) {
      if (typeof e.r !== "string") continue;
      const key = `${d}|${e.a}|${e.r}`;
      let m = days.get(key);
      if (!m) days.set(key, (m = { d, a: e.a, r: e.r, b: e.b, l: e.l, ns: 0, sids: new Set(), in: 0, out: 0, cw: 0, cr: 0, n: 0, subt: 0 }));
      for (const k of ["in", "out", "cw", "cr", "n"]) m[k] += Number(e[k]) || 0;
      m.subt += subSpent(e);
      if ((rank[e.b] ?? 1) < (rank[m.b] ?? 1)) m.b = e.b;
      if (typeof e.l === "string" && !(e.l <= m.l)) m.l = e.l;
      if (typeof e.d === "string") m.ns += Number(e.ns) || 0; else m.sids.add(e.s);
    } else {
      const key = `${d}|${e.a}`;
      let m = days.get(key);
      if (!m) days.set(key, (m = { d, a: e.a, n: 0, e: 0, w: {} }));
      if (typeof e.d === "string") { m.n += Number(e.n) || 0; m.e += Number(e.e) || 0; }
      else if (typeof e.err === "string") { m.e += 1; continue; }
      else m.n += 1;
      for (const [k, v] of Object.entries(e.w ?? {})) {
        if (!Array.isArray(v)) continue;
        // A day line holds [min, max, last, reset]; a sample [used, reset].
        const [lo, hi, last, reset] = typeof e.d === "string" ? v : [v[0], v[0], v[0], v[1]];
        if (typeof lo !== "number") continue;
        const w = m.w[k];
        if (!w) m.w[k] = [lo, hi, last, reset ?? null];
        else { w[0] = Math.min(w[0], lo); w[1] = Math.max(w[1], hi); w[2] = last; w[3] = reset ?? null; }
      }
    }
  }
  const out = [...days.values()].sort((x, y) => (x.d < y.d ? -1 : x.d > y.d ? 1 : x.a < y.a ? -1 : x.a > y.a ? 1 : (x.r ?? "") < (y.r ?? "") ? -1 : (x.r ?? "") > (y.r ?? "") ? 1 : 0)).map((m) => {
    if (!tokens) return { d: m.d, a: m.a, n: m.n, e: m.e, w: Object.fromEntries(Object.keys(m.w).sort().map((k) => [k, m.w[k]])) };
    return { d: m.d, a: m.a, r: m.r, b: m.b, l: m.l, ns: m.ns + m.sids.size, in: m.in, out: m.out, cw: m.cw, cr: m.cr, n: m.n, ...(m.subt ? { subt: m.subt } : {}) };
  });
  const next = out.map((e) => JSON.stringify(e)).join("\n") + (out.length ? "\n" : "");
  if (next === text) return;
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, next, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

// R10 (E40): nothing in history is deleted. A leftover .tmp goes first (every writer here writes and renames in one
// synchronous step, so one that exists now was left by a crash). Then every closed tokens month is compacted to one
// line per key, and every plan/tokens month past 13 to day lines, oldest first; that month's counted list (R13) is
// the only file removed. Unreadable files are left for the next trim.
export function trim(now = Date.now()) {
  const cur = new Date(now);
  const thisMonth = monthIndex(cur.getUTCFullYear(), cur.getUTCMonth() + 1);
  const dir = historyDir();
  let files = [];
  try { files = fs.readdirSync(dir); } catch { /* no history yet; the hub's records are trimmed below */ }
  for (const f of files) {
    if (f.endsWith(".tmp")) try { fs.rmSync(path.join(dir, f)); } catch { /* next trim */ }
  }
  const monthOf = (f) => /-(\d{4}-\d{2})\.\w+$/.exec(f)?.[1] ?? "";
  // A month's counted list goes only once both its plan and tokens files compacted (or were absent), so a failed
  // compaction never leaves a full-detail month with nothing to stop a re-count (R13).
  const failed = new Set();
  const counted = [];
  for (const f of files.filter((x) => !x.endsWith(".tmp")).sort((x, y) => monthOf(x).localeCompare(monthOf(y)) || x.localeCompare(y))) {
    const m = /^(plan|tokens|counted)-(\d{4})-(\d{2})\.(jsonl|txt)$/.exec(f);
    if (!m) continue;
    const idx = monthIndex(Number(m[2]), Number(m[3]));
    const file = path.join(dir, f);
    if (idx < thisMonth - KEEP_MONTHS) {
      if (m[1] === "counted") counted.push([`${m[2]}-${m[3]}`, file]);
      else try { compactDays(file); } catch { failed.add(`${m[2]}-${m[3]}`); /* the full-detail file reads the same */ }
    } else if (m[1] === "tokens" && idx < thisMonth) {
      try { compact(file); } catch { /* the uncompacted file reads the same */ }
    }
  }
  for (const [month, file] of counted) {
    if (!failed.has(month)) try { fs.rmSync(file); } catch { /* next trim */ }
  }
  // H12: note and event records are kept 3 months.
  let records = [];
  try { records = fs.readdirSync(hubDir()); } catch { return; }
  for (const f of records) {
    const m = /^records-(\d{4})-(\d{2})\.jsonl$/.exec(f);
    if (m && monthIndex(Number(m[1]), Number(m[2])) < thisMonth - KEEP_RECORD_MONTHS) {
      try { fs.rmSync(path.join(hubDir(), f)); } catch { /* next month's trim tries again */ }
    }
  }
}
