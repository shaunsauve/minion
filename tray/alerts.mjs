// Low-usage and reset alerts (docs/specs/minion-alerts.md, E44). Pure: no Electron, no clock of its own.
// decide({state, settings, rows, now}) -> {notes, state}. main.mjs shows the notes and keeps the state on disk.
import fs from "node:fs";
import path from "node:path";
import { windowClass } from "./sparkspan.mjs";

export const DEFAULTS = { enabled: true, first: 20, second: 10, resetWeek: "always", resetShort: "low", muted: [] };
export const RESET_MODES = ["low", "always", "off"];
// A reading's period end may wobble by seconds between fetches; a move larger than this is a new period.
const SAME_PERIOD_MS = 10 * 60_000;
const FORGET_MS = 30 * 86_400_000;

const pct = (v, fallback) => {
  const n = typeof v === "string" && v.trim() === "" ? NaN : Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 99 ? n : fallback;
};

// resetWeek: week-class windows; resetShort: sub-week windows such as 5h (windowClass decides). The first version had one `reset`
// for both: a saved "always" or "off" seeds both new settings, a saved "low" was the old default so the new defaults apply.
const resetOf = (r, key, legacy) => (RESET_MODES.includes(r[key]) ? r[key] : legacy ?? DEFAULTS[key]);

// Whatever arrives (a page, a file on disk) becomes a settings object with only known fields. second may be null (off).
export function cleanSettings(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const old = r.resetMode ?? r.reset;
  const legacy = old === "always" || old === "off" ? old : undefined;
  return {
    enabled: r.enabled === undefined ? DEFAULTS.enabled : Boolean(r.enabled),
    first: pct(r.first, DEFAULTS.first),
    second: r.second === null || r.second === "" || r.second === "off" ? null : r.second === undefined ? DEFAULTS.second : pct(r.second, null),
    resetWeek: resetOf(r, "resetWeek", legacy),
    resetShort: resetOf(r, "resetShort", legacy),
    muted: Array.isArray(r.muted) ? [...new Set(r.muted.map(String))] : [],
  };
}

export const thresholdsOf = (s) => [...new Set([s.first, s.second].filter((n) => Number.isInteger(n)))].sort((a, b) => b - a);

// Same wording as the card (card.html): today the clock alone, another day its weekday first; spans in d / h / m.
const pad = (n) => String(n).padStart(2, "0");
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const hm = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const when = (ms, now) => (new Date(ms).toDateString() === new Date(now).toDateString() ? "" : `${DAYS[new Date(ms).getDay()]} `) + hm(ms);
export function inSpan(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mi = m % 60;
  return d ? `${d} d${h ? ` ${h} h` : ""}` : h ? `${h} h${mi ? ` ${mi} m` : ""}` : `${mi} m`;
}
export const labelOf = (key) => (key === "bot" ? "Grok Bot" : key === "included" ? "Grok" : key.replace(/^week /, "week · "));

const eligible = (row) => row.ok === true && row.state === "ok" && !row.held;
const keyOf = (id, key) => `${id}|${key}`;

export function decide({ state, settings, rows, now }) {
  const s = cleanSettings(settings);
  const next = { windows: { ...(state?.windows ?? {}) } };
  if (!s.enabled) return { notes: [], state: next };
  const thresholds = thresholdsOf(s);
  const low = [];
  const resets = [];

  for (const row of rows ?? []) {
    if (!eligible(row) || s.muted.includes(row.id)) continue;
    for (const w of row.windows ?? []) {
      if (w.web || typeof w.left !== "number" || !Number.isFinite(w.left)) continue;
      const k = keyOf(row.id, w.key);
      const R = typeof w.resetsAt === "number" ? w.resetsAt : null;
      let e = next.windows[k];

      // Has the period turned over? Its end passed and this reading carries a later end (or none, with usage back).
      let fresh = !e;
      if (e && e.R !== null && R !== e.R) {
        const moved = R !== null ? Math.abs(R - e.R) > SAME_PERIOD_MS : false;
        const wasReset = now >= e.R && ((R !== null && R > e.R + SAME_PERIOD_MS) || (R === null && w.left > e.left));
        if (wasReset) {
          fresh = true;
          const cls = windowClass(w.key, R, now);
          const mode = cls === "week" ? s.resetWeek : s.resetShort;
          if (mode === "always" || (mode === "low" && e.low)) resets.push({ row, w, R, cls });
        } else if (moved) {
          fresh = true; // the end moved without the old one passing: a new period, no reset to announce
        }
      }
      if (fresh) e = { R, left: w.left, sent: [], low: false };
      if (e.R === null) {
        e.sent = e.sent.filter((t) => w.left < t); // no period end known: recovering above a line re-arms it
        if (R !== null) e.R = R;
      }

      const crossed = thresholds.filter((t) => w.left < t);
      const fresh_ = crossed.filter((t) => !e.sent.includes(t));
      if (fresh_.length) {
        // One reading, one note: the deepest line crossed. Every line crossed is marked sent.
        low.push({ row, w, R, t: Math.min(...fresh_) });
        e.sent = [...new Set([...e.sent, ...fresh_])];
        e.low = true;
      }
      e.left = w.left;
      e.seen = now;
      next.windows[k] = e;
    }
  }
  for (const [k, e] of Object.entries(next.windows)) if (now - (e.seen ?? 0) > FORGET_MS) delete next.windows[k];

  const notes = [];
  for (const { row, w, R, t } of low) {
    // The card rounds, but a note says "below t": 9.6 against 10 reads 9, not 10.
    const shown = Math.min(Math.round(w.left), t - 1);
    const label = labelOf(w.key);
    notes.push({
      kind: "low", id: row.id, key: w.key, threshold: t,
      title: `${row.name}: ${label} at ${shown}% left`,
      body: R === null ? "No reset time known" : `Resets ${when(R, now)} (in ${inSpan(R - now)})`,
    });
  }
  // A week reset resets the short window with it: one note per account, the long one.
  const longReset = new Set(resets.filter((r) => r.cls === "week").map((r) => r.row.id));
  for (const { row, w, R, cls } of resets) {
    if (cls === "short" && longReset.has(row.id)) continue;
    notes.push({
      kind: "reset", id: row.id, key: w.key,
      title: `${row.name}: ${labelOf(w.key)} reset — ${Math.round(w.left)}% left`,
      body: R === null ? "No reset time known yet" : `Next reset ${when(R, now)}`,
    });
  }
  return { notes, state: next };
}

// Disk: small JSON files in userData. A missing or broken file is an empty one.
export function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}
export function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, file);
}
