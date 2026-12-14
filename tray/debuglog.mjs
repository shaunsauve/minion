// The debug log (operator, 2026-12-13: "a debug log, something that self manages, overwrites so it doesn't get big, but very detailed so
// that as it interacts, as it prepares to do things, as it does things there's a clean breadcrumb for troubleshooting").
//
// One line per event: `<ISO time> <LEVEL> <area> <event> key=value …`. Files rotate at MAX_BYTES: debug.log → debug.1.log → debug.2.log,
// the oldest dropped, so the folder never holds more than about 3 × MAX_BYTES. Writes are buffered and flushed every FLUSH_MS, and
// synchronously on a crash or quit, so the last breadcrumbs before a crash are on disk.
//
// Never logged: a value whose key looks like a secret (token, key, secret, password, cookie, auth, credential, session id of a login),
// message payloads (IPC is logged by channel name and duration only), prompt or reply text. Strings are cut at MAX_STR.
//
// Levels: Minion writes info and above by default (start, quit, crashes, warnings, errors); the detailed breadcrumbs (every IPC call,
// span, plugin lifecycle step, page console line) are debug, written only when debug logging is on: launched with --debug or
// MINION_DEBUG=1 (operator, 2026-12-14: "when debug mode not on, the logs are not verbose like that, or very minimal"). setLevel
// changes it while running.
//
// See also: tray/main.mjs (wires it: IPC, windows, plugins, refresh, hub, memory, crashes), docs/specs/minion-debuglog.md.
import fs from "node:fs";
import path from "node:path";

export const MAX_BYTES = 2 * 1024 * 1024;
const KEEP = 2; // rotated files kept beside debug.log
const FLUSH_MS = 250;
const MAX_STR = 300;
const SECRET = /token|secret|password|passwd|cookie|credential|auth|apikey|api_key|bearer|^key$|_key$|Key$/i;
const LEVELS = ["debug", "info", "warn", "error"];

// A value as it appears in a line: numbers and booleans as is, strings quoted when they hold spaces, objects as compact JSON, all cut short.
export function fmt(v) {
  if (v === null || v === undefined) return String(v);
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (v instanceof Error) return fmt(`${v.name}: ${v.message}`);
  let s = typeof v === "string" ? v : (() => { try { return JSON.stringify(redact(v)); } catch { return String(v); } })();
  if (s.length > MAX_STR) s = s.slice(0, MAX_STR) + "…";
  return /[\s"=]/.test(s) ? JSON.stringify(s) : s;
}

// Copy of an object with secret-looking keys replaced, to a few levels.
export function redact(v, depth = 0) {
  if (!v || typeof v !== "object" || depth > 4) return v;
  if (Array.isArray(v)) return v.slice(0, 20).map((x) => redact(x, depth + 1));
  const out = {};
  for (const [k, x] of Object.entries(v)) out[k] = SECRET.test(k) ? "[redacted]" : redact(x, depth + 1);
  return out;
}

export function line(level, area, event, fields = {}, at = new Date()) {
  const kv = Object.entries(fields ?? {}).filter(([, x]) => x !== undefined).map(([k, x]) => `${k}=${SECRET.test(k) ? "[redacted]" : fmt(x)}`);
  return `${at.toISOString()} ${level.toUpperCase().padEnd(5)} ${area} ${event}${kv.length ? " " + kv.join(" ") : ""}\n`;
}

// dir: the folder (created 0700). fsImpl/now/setTimer for tests. Returns { debug, info, warn, error, span, flush, file }.
export function createDebugLog({ dir, fsImpl = fs, now = () => new Date(), setTimer = setTimeout, maxBytes = MAX_BYTES, level = "debug" } = {}) {
  const file = path.join(dir, "debug.log");
  let min = Math.max(0, LEVELS.indexOf(level));
  let buf = [];
  let size = 0;
  let timer = null;
  let ok = true;
  try {
    fsImpl.mkdirSync(dir, { recursive: true, mode: 0o700 });
    try { size = fsImpl.statSync(file).size; } catch { size = 0; }
  } catch { ok = false; }

  function rotate() {
    for (let i = KEEP; i >= 1; i--) {
      const from = i === 1 ? file : path.join(dir, `debug.${i - 1}.log`);
      try { fsImpl.renameSync(from, path.join(dir, `debug.${i}.log`)); } catch { /* not there yet */ }
    }
    size = 0;
  }
  function flush() {
    clearTimeout(timer);
    timer = null;
    if (!ok || !buf.length) { buf = []; return; }
    const text = buf.join("");
    buf = [];
    try {
      if (size + Buffer.byteLength(text) > maxBytes) rotate();
      fsImpl.appendFileSync(file, text, { mode: 0o600 });
      size += Buffer.byteLength(text);
    } catch { /* a log that cannot write must never break the app */ }
  }
  function write(lv, area, event, fields) {
    if (LEVELS.indexOf(lv) < min) return;
    buf.push(line(lv, area, event, fields, now()));
    if (lv === "error") flush();
    else if (!timer) timer = setTimer(flush, FLUSH_MS);
  }
  // span: "about to" now and "done" (or "failed") later, with the time it took: the prepare / do / done breadcrumb.
  function span(area, event, fields = {}) {
    if (min > 0) return { end: () => {}, fail: (err, more = {}) => write("warn", area, `${event}.failed`, { ...fields, ...more, err }) };
    const t0 = Date.now();
    write("debug", area, `${event}.start`, fields);
    return {
      end: (more = {}) => write("debug", area, `${event}.done`, { ...fields, ...more, ms: Date.now() - t0 }),
      fail: (err, more = {}) => write("warn", area, `${event}.failed`, { ...fields, ...more, ms: Date.now() - t0, err }),
    };
  }
  return {
    file,
    level: () => LEVELS[min],
    setLevel: (lv) => { if (LEVELS.includes(lv)) min = LEVELS.indexOf(lv); },
    debugOn: () => min === 0,
    debug: (a, e, f) => write("debug", a, e, f),
    info: (a, e, f) => write("info", a, e, f),
    warn: (a, e, f) => write("warn", a, e, f),
    error: (a, e, f) => write("error", a, e, f),
    span,
    flush,
  };
}
