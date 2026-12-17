// Low-usage and reset alerts (docs/specs/minion-alerts.md, E44). Pure: no Electron, no clock of its own.
// decide({state, settings, rows, now, levels}) -> {notes, state}. main.mjs shows the notes and keeps the state on disk.
// A low alert fires when a bar turns yellow or red, so the lines are Appearance's (appearance.mjs), passed in as `levels` {warn, bad}.
import fs from "node:fs";
import path from "node:path";
import { DEFAULTS as APPEARANCE, levelOf } from "./appearance.mjs";
import { windowClass } from "./sparkspan.mjs";

export const DEFAULTS = { enabled: true, yellow: true, red: true, resetWeek: "always", resetShort: "low", muted: [] };
export const RESET_MODES = ["low", "always", "off"];
export const LEVEL_NAMES = ["warn", "bad"]; // shallowest first; alert state is keyed by these names, never by a number
// A reading's period end may wobble by seconds between fetches; a move larger than this is a new period.
const SAME_PERIOD_MS = 10 * 60_000;
const FORGET_MS = 30 * 86_400_000;

// resetWeek: week-class windows; resetShort: sub-week windows such as 5h (windowClass decides). The first version had one `reset`
// for both: a saved "always" or "off" seeds both new settings, a saved "low" was the old default so the new defaults apply.
const resetOf = (r, key, legacy) => (RESET_MODES.includes(r[key]) ? r[key] : legacy ?? DEFAULTS[key]);

// The first version had two numbers, `first` and `second`. They are dropped (the lines are Appearance's now); a first alert that was
// turned off (null, empty or "off") becomes "yellow off". Anything else about them is forgotten.
const wasOff = (v) => v === null || v === "" || v === "off" || v === false;
const flag = (r, key, legacyOff) => (typeof r[key] === "boolean" ? r[key] : legacyOff ? false : DEFAULTS[key]);

// Whatever arrives (a page, a file on disk) becomes a settings object with only known fields.
export function cleanSettings(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const old = r.resetMode ?? r.reset;
  const legacy = old === "always" || old === "off" ? old : undefined;
  return {
    enabled: r.enabled === undefined ? DEFAULTS.enabled : Boolean(r.enabled),
    yellow: flag(r, "yellow", "first" in r && wasOff(r.first)),
    red: flag(r, "red", false),
    resetWeek: resetOf(r, "resetWeek", legacy),
    resetShort: resetOf(r, "resetShort", legacy),
    muted: Array.isArray(r.muted) ? [...new Set(r.muted.map(String))] : [],
  };
}

// Alert state from before the levels were named kept the numbers it had alerted at (20, 10). The deeper the line, the later in the list:
// the shallowest number is the yellow alert and the next the red one, so an upgrade repeats nothing.
const sentNames = (sent) => {
  const out = (sent ?? []).filter((x) => LEVEL_NAMES.includes(x));
  const nums = (sent ?? []).filter((x) => typeof x === "number").sort((a, b) => b - a);
  nums.forEach((_, i) => { if (LEVEL_NAMES[i]) out.push(LEVEL_NAMES[i]); });
  return [...new Set(out)];
};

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

export function decide({ state, settings, rows, now, levels }) {
  const s = cleanSettings(settings);
  const next = { windows: { ...(state?.windows ?? {}) } };
  if (!s.enabled) return { notes: [], state: next };
  const lines = { warn: Number.isFinite(levels?.warn) ? levels.warn : APPEARANCE.warn, bad: Number.isFinite(levels?.bad) ? levels.bad : APPEARANCE.bad };
  const wanted = { warn: s.yellow, bad: s.red };
  const low = [];
  const resets = [];

  for (const row of rows ?? []) {
    if (!eligible(row) || s.muted.includes(row.id)) continue;
    for (const w of row.windows ?? []) {
      if (w.web || typeof w.left !== "number" || !Number.isFinite(w.left)) continue;
      const k = keyOf(row.id, w.key);
      const R = typeof w.resetsAt === "number" ? w.resetsAt : null;
      let e = next.windows[k];

      // First sighting starts empty sent. A 5h rollover or a moved end must not wipe it — a still-low bar already said is not a new sighting.
      if (!e) {
        e = { R, left: w.left, sent: [], low: false };
      } else if (e.R !== null && R !== e.R) {
        const moved = R !== null ? Math.abs(R - e.R) > SAME_PERIOD_MS : false;
        // Confirm a reset only with a later known end. Unknown next end is not a reset (no "No reset time known yet").
        const wasReset = now >= e.R && R !== null && R > e.R + SAME_PERIOD_MS;
        if (wasReset) {
          const oldLow = e.low;
          const cls = windowClass(w.key, R, now);
          const mode = cls === "week" ? s.resetWeek : s.resetShort;
          if (mode === "always" || (mode === "low" && oldLow)) resets.push({ row, w, R, cls });
          e.low = false; // leftover low must not arm the next rollover unless this reading sends a new one
          e.R = R;
        } else if (moved) {
          e.R = R;
        }
      }
      e.sent = sentNames(e.sent);
      // A bar's level is Appearance's (levelOf, strict on the unrounded number): yellow is crossed at "warn" and "bad", red at "bad".
      const at = levelOf(w.left, lines);
      const crossed = at === "bad" ? ["warn", "bad"] : at === "warn" ? ["warn"] : [];
      e.sent = e.sent.filter((n) => crossed.includes(n)); // recover strictly above a line re-arms it, whether or not R is set
      if (e.R === null && R !== null) e.R = R;

      const fresh_ = crossed.filter((n) => wanted[n] && !e.sent.includes(n));
      if (fresh_.length) {
        // One reading, one note: the deepest line crossed. Every line crossed is marked sent, by name, so moving a line in Appearance
        // part-way through a period repeats nothing already said.
        low.push({ row, w, R, level: fresh_[fresh_.length - 1] });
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
  for (const { row, w, R, level } of low) {
    // The card rounds, but a note says "below t": 9.6 against 10 reads 9, not 10.
    const t = lines[level];
    const shown = Math.min(Math.round(w.left), t - 1);
    const label = labelOf(w.key);
    notes.push({
      kind: "low", id: row.id, key: w.key, level, threshold: t,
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
      body: `Next reset ${when(R, now)}`,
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
