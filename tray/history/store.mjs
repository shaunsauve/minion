// Plan-usage history (docs/specs/minion-watch-history.md). Appends one line per fresh usage answer and reads
// them back as per-window series. No network, no Electron: plain node, so the tests stub it.
// Unreadable or corrupt files count as absent, never fatal.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const GAP_MS = 15 * 60_000; // R2: two samples further apart than this are not joined
const MAX_POINTS = 300;
const KEEP_MONTHS = 13;     // R10
const DAY = 86_400_000;
const RANGES = { "24h": DAY, "7d": 7 * DAY, "30d": 30 * DAY, "13mo": 396 * DAY };

export const historyDir = () =>
  path.join(process.env.IAHP_USAGE_ROOT || path.join(os.homedir(), ".config", "iahp-usage"), "history");

// E39: hub records live beside history, not in it (docs/specs/minion-watch-hub.md H12).
export const hubDir = () => path.join(path.dirname(historyDir()), "hub");
const KEEP_RECORD_MONTHS = 3;

const toMs = (at) => (at instanceof Date ? at.getTime() : typeof at === "string" ? Date.parse(at) : Number(at));
const monthKey = (ms) => new Date(ms).toISOString().slice(0, 7);
const monthIndex = (y, m) => y * 12 + (m - 1);

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; }
}

// payload: windows {key: [usedPercent, resetsAt]} or {err}. Whole line, one append (a crash loses at most one).
export function record(id, at, payload) {
  const ms = toMs(at);
  if (!id || Number.isNaN(ms)) return;
  const line = { t: new Date(ms).toISOString(), a: id };
  if (typeof payload?.err === "string") line.err = payload.err;
  else if (payload && typeof payload === "object") line.w = payload;
  else return;
  const dir = historyDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.appendFileSync(path.join(dir, `plan-${monthKey(ms)}.jsonl`), JSON.stringify(line) + "\n", { mode: 0o600 });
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

function samplesSince(from, to) {
  const dir = historyDir();
  let files = [];
  try { files = fs.readdirSync(dir); } catch { return []; }
  const first = monthKey(from);
  const last = monthKey(to);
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
      const t = Date.parse(s?.t);
      if (typeof s?.a !== "string" || Number.isNaN(t) || t < from || t > to) continue;
      if (typeof s.err !== "string" && (!s.w || typeof s.w !== "object")) continue;
      out.push({ t, a: s.a, err: s.err, w: s.w });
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
  const span = RANGES[range] ?? RANGES["24h"];
  const to = now;
  const from = to - span;
  const names = readJson(path.join(historyDir(), "names.json")) ?? {};
  const per = new Map(); // id -> { windows: {key: segments}, open: {key: segment}, last }
  for (const s of samplesSince(from, to)) {
    if (accountId && s.a !== accountId) continue;
    let acc = per.get(s.a);
    if (!acc) per.set(s.a, (acc = { windows: {}, open: {}, last: null }));
    if (s.err !== undefined || (acc.last !== null && s.t - acc.last > GAP_MS)) acc.open = {};
    if (s.err !== undefined) { acc.last = null; continue; }
    acc.last = s.t;
    for (const [key, val] of Object.entries(s.w)) {
      if (!Array.isArray(val) || typeof val[0] !== "number") continue;
      let seg = acc.open[key];
      if (!seg) {
        seg = acc.open[key] = [];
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

// ---- tokens (E36 part 2, E38) ----
const HOUR = 3_600_000;
const dayStart = (ms) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
const addDays = (ms, n) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime(); };

// Hour buckets at 24h, day at 7d/30d, week (Monday) at 13mo; the last bucket holds `now`. DST-safe by stepping on dates.
function bucketsFor(range, now) {
  if (range === "24h") { const end = Math.floor(now / HOUR) * HOUR; return Array.from({ length: 24 }, (_, i) => end - (23 - i) * HOUR); }
  const step = range === "13mo" ? 7 : 1;
  const count = range === "7d" ? 7 : range === "30d" ? 30 : 57;
  let end = dayStart(now);
  if (range === "13mo") end = addDays(end, -((new Date(end).getDay() + 6) % 7));
  return Array.from({ length: count }, (_, i) => addDays(end, -(count - 1 - i) * step));
}

const tilde = (p, home) => (p === home ? "~" : p.startsWith(home + path.sep) ? "~" + p.slice(home.length) : p);

function tokenLines(from, to) {
  const dir = historyDir();
  let files = [];
  try { files = fs.readdirSync(dir); } catch { return []; }
  const first = monthKey(from);
  const last = monthKey(to);
  const out = [];
  for (const f of files.sort()) {
    const m = /^tokens-(\d{4}-\d{2})\.jsonl$/.exec(f);
    if (!m || m[1] < first || m[1] > last) continue;
    let text = "";
    try { text = fs.readFileSync(path.join(dir, f), "utf8"); } catch { continue; }
    for (const raw of text.split("\n")) {
      if (!raw) continue;
      try { const e = JSON.parse(raw); if (typeof e?.a === "string" && typeof e.r === "string" && typeof e.h === "string") out.push(e); } catch { /* corrupt line: absent */ }
    }
  }
  return out;
}

// Rows for the account ids given (E1: the caller adds every account with the same login; `group` names the others).
// Only names, times and numbers (R11, E7): no session ids, cwds, branches or models.
export function repos(range, accountIds, { now = Date.now(), group = [], home = os.homedir() } = {}) {
  const want = new Set(Array.isArray(accountIds) ? accountIds : [accountIds]);
  const buckets = bucketsFor(RANGES[range] ? range : "24h", now);
  const index = new Map(buckets.map((b, i) => [b, i]));
  const bucketOf = range === "24h" || !RANGES[range] ? (ms) => Math.floor(ms / HOUR) * HOUR : range === "13mo" ? (ms) => { const d = dayStart(ms); return addDays(d, -((new Date(d).getDay() + 6) % 7)); } : dayStart;
  const from = buckets[0];
  const known = readJson(path.join(historyDir(), "repos.json"))?.repos ?? {};
  const scanned = readJson(path.join(historyDir(), "scan.json"))?.from;
  const rows = new Map();
  for (const e of tokenLines(from, now)) {
    if (!want.has(e.a)) continue;
    const hs = Date.parse(e.h.slice(0, 13) + ":00:00Z");
    const i = index.get(bucketOf(hs));
    if (i === undefined || hs > now) continue;
    let row = rows.get(e.r);
    if (!row) rows.set(e.r, (row = { r: e.r, sessions: new Set(), t: { in: 0, out: 0, cw: 0, cr: 0 }, last: 0, w: { o: 0, l: 0, k: 0 }, series: buckets.map(() => 0) }));
    row.sessions.add(e.s);
    for (const k of ["in", "out", "cw", "cr"]) row.t[k] += e[k] || 0;
    row.last = Math.max(row.last, Date.parse(e.l) || hs);
    row.w[e.b] = (row.w[e.b] ?? 0) + (e.in || 0) + (e.out || 0) + (e.cw || 0) + (e.cr || 0);
    row.series[i] += (e.in || 0) + (e.out || 0) + (e.cw || 0);
  }
  const out = [...rows.values()].map((row) => {
    const k = known[row.r];
    const p = k?.path ?? "";
    // The basis is the weakest source that covers most of the tokens: owner records only when they are the majority.
    const sum = row.w.o + row.w.l + row.w.k;
    const basis = row.w.o * 2 > sum ? "o" : row.w.k > row.w.l ? "k" : row.w.o && !row.w.l && !row.w.k ? "o" : "l";
    return { name: k?.name ?? "(unknown)", path: p ? tilde(p, home) : "", last: row.last, sessions: row.sessions.size, tokens: row.t, basis, series: row.series };
  });
  // E4: two rows with one name get their parent folder.
  const count = new Map();
  for (const r of out) count.set(r.name, (count.get(r.name) ?? 0) + 1);
  for (const r of out) if (count.get(r.name) > 1 && r.path) r.name = `${path.basename(path.dirname(r.path.replace(/^~/, home)))}/${r.name}`;
  out.sort((x, y) => y.tokens.in + y.tokens.out + y.tokens.cw - (x.tokens.in + x.tokens.out + x.tokens.cw));
  const seenSince = typeof scanned === "number" ? Math.max(from, scanned) : from;
  return { from, to: now, seenSince, shared: group.map((g) => g.name), buckets, repos: out };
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
    const key = `${e.h}|${e.a}|${e.r}|${e.s}`;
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

// R10: whole months older than 13 months, by file name, are deleted; last month's token file is compacted.
// Nothing else is deleted.
export function trim(now = Date.now()) {
  const cur = new Date(now);
  const thisMonth = monthIndex(cur.getUTCFullYear(), cur.getUTCMonth() + 1);
  const dir = historyDir();
  let files = [];
  try { files = fs.readdirSync(dir); } catch { /* no history yet; the hub's records are trimmed below */ }
  for (const f of files) {
    const m = /^(plan|tokens)-(\d{4})-(\d{2})\.jsonl$/.exec(f);
    if (!m) continue;
    const idx = monthIndex(Number(m[2]), Number(m[3]));
    if (idx < thisMonth - KEEP_MONTHS) {
      try { fs.rmSync(path.join(dir, f)); } catch { /* next month's trim tries again */ }
    } else if (m[1] === "tokens" && idx === thisMonth - 1) {
      try { compact(path.join(dir, f)); } catch { /* the uncompacted file reads the same */ }
    }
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
