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

// R10: whole months older than 13 months, by file name. Nothing else is deleted.
export function trim(now = Date.now()) {
  const dir = historyDir();
  const cur = new Date(now);
  const cutoff = monthIndex(cur.getUTCFullYear(), cur.getUTCMonth() + 1) - KEEP_MONTHS;
  let files = [];
  try { files = fs.readdirSync(dir); } catch { return; }
  for (const f of files) {
    const m = /^(?:plan|tokens)-(\d{4})-(\d{2})\.jsonl$/.exec(f);
    if (m && monthIndex(Number(m[1]), Number(m[2])) < cutoff) {
      try { fs.rmSync(path.join(dir, f)); } catch { /* next month's trim tries again */ }
    }
  }
}
