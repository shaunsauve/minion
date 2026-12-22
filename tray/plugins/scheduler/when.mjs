// PLUG-3 (docs/specs/minion-plugins.md SC5, SC7, SC16 Custom): when a schedule next runs, on the local calendar. Pure: no clock, no disk, no process.
// Times are epoch ms; "local" is whatever zone the process runs in (TZ), so tests pin TZ.
// `trigger` has no next clock time: the engine waits for fireTrigger. `once` is a single local instant.
// See also:
//   tray/plugins/scheduler/engine.mjs - decides run / missed / wait with decide() and keeps nextRun on disk.
//   tray/plugins/scheduler/triggers.mjs - the trigger source registry.
import { checkTrigger } from "./triggers.mjs";

export const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
export const MIN_INTERVAL_MIN = 15;
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d)$/;
const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;
const CLOCK = new Set(["interval", "daily", "weekly", "monthly", "yearly"]);
const NO_ENDS = new Set(["once", "dates", "trigger"]);

function pad2(n) { return String(n).padStart(2, "0"); }

// The instant of h:mi on local calendar day y-m-d. A time inside a spring-forward gap does not exist: it becomes the first minute after the gap.
// On a fall-back day an hour repeats; the first one is used (Date's own choice), and callers only ask for instants after `after`, so it never doubles.
export function atLocal(y, m, d, h, mi) {
  const r = new Date(y, m, d, h, mi, 0, 0);
  if (r.getHours() === h && r.getMinutes() === mi) return r.getTime();
  const day = new Date(y, m, d).getDate();
  for (let t = new Date(y, m, d, 0, 0, 0, 0).getTime(); ; t += 60_000) {
    const x = new Date(t);
    if (x.getDate() !== day || x.getHours() * 60 + x.getMinutes() >= h * 60 + mi) return t;
  }
}

export function parseLocalDate(s) {
  const m = typeof s === "string" ? DATE.exec(s) : null;
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const probe = new Date(y, mo - 1, d);
  if (probe.getFullYear() !== y || probe.getMonth() !== mo - 1 || probe.getDate() !== d) return null; // 2026-02-30
  return atLocal(y, mo - 1, d, h, mi);
}

function parseYmd(s) {
  const m = typeof s === "string" ? YMD.exec(s) : null;
  if (!m) return null;
  const [y, mo, d] = m.slice(1).map(Number);
  const probe = new Date(y, mo - 1, d);
  if (probe.getFullYear() !== y || probe.getMonth() !== mo - 1 || probe.getDate() !== d) return null;
  return { y, mo, d };
}

function ymdOf(ms) {
  const x = new Date(ms);
  return `${x.getFullYear()}-${pad2(x.getMonth() + 1)}-${pad2(x.getDate())}`;
}

function lastDay(y, m0) { return new Date(y, m0 + 1, 0).getDate(); }

function atYmd(parts, h, mi) {
  const d = Math.min(parts.d, lastDay(parts.y, parts.mo - 1));
  return atLocal(parts.y, parts.mo - 1, d, h, mi);
}

function checkEnds(w) {
  const hasUntil = w.until != null && w.until !== "";
  const hasCount = w.count != null;
  if (hasUntil && hasCount) return "until and count cannot both be set";
  if (NO_ENDS.has(w.kind) && (hasUntil || hasCount)) return "Ends is not used on this kind";
  if (hasUntil && !parseYmd(w.until)) return "until is a local YYYY-MM-DD";
  if (hasCount && !(Number.isInteger(w.count) && w.count >= 1)) return "count is at least 1";
  return null;
}

function checkEveryFrom(w, fromAlways) {
  if (w.every != null && !(Number.isInteger(w.every) && w.every >= 1)) return "every is at least 1";
  const n = w.every ?? 1;
  if ((fromAlways || n > 1) && !parseYmd(w.from)) return "from is a local YYYY-MM-DD";
  return null;
}

function checkClockTime(w) {
  if (!HHMM.test(w.time)) return "time is HH:MM";
  return checkEnds(w);
}

// null when `when` is valid, otherwise the reason.
export function checkWhen(w) {
  if (!w || typeof w !== "object") return "when is missing";
  switch (w.kind) {
    case "interval": {
      if (!(Number.isInteger(w.everyMin) && w.everyMin >= MIN_INTERVAL_MIN && w.everyMin <= 525600)) return `an interval is at least ${MIN_INTERVAL_MIN} minutes`;
      return checkEnds(w);
    }
    case "daily": {
      const bad = checkClockTime(w);
      if (bad) return bad;
      return checkEveryFrom(w, false);
    }
    case "weekly": {
      const bad = checkClockTime(w);
      if (bad) return bad;
      if (!(Array.isArray(w.days) && w.days.length && w.days.every((d) => DAYS.includes(d)))) return "pick at least one day";
      return checkEveryFrom(w, false);
    }
    case "monthly":
    case "yearly": {
      const bad = checkClockTime(w);
      if (bad) return bad;
      return checkEveryFrom(w, true);
    }
    case "dates": {
      const bad = checkEnds(w);
      if (bad) return bad;
      return Array.isArray(w.dates) && w.dates.length && w.dates.length <= 200 && w.dates.every((d) => parseLocalDate(d) !== null) ? null : "dates are local YYYY-MM-DDTHH:MM";
    }
    case "once": {
      const bad = checkEnds(w);
      if (bad) return bad;
      return parseLocalDate(w.at) !== null ? null : "time is local YYYY-MM-DDTHH:MM";
    }
    case "trigger": {
      const bad = checkEnds(w);
      if (bad) return bad;
      return checkTrigger(w);
    }
    default: return `unknown kind "${String(w.kind).slice(0, 20)}"`;
  }
}

function applyEnds(w, t) {
  if (t == null) return null;
  if (w.until && ymdOf(t) > w.until) return null;
  return t;
}

function hm(w) { return w.time.split(":").map(Number); }

function nextDaily(w, after) {
  const [h, mi] = hm(w);
  const n = w.every ?? 1;
  if (n <= 1) {
    const a = new Date(after);
    for (let i = 0; i <= 8; i++) {
      const d = new Date(a.getFullYear(), a.getMonth(), a.getDate() + i, 12);
      const t = atLocal(d.getFullYear(), d.getMonth(), d.getDate(), h, mi);
      if (t > after) return t;
    }
    return null;
  }
  const from = parseYmd(w.from);
  const fromT = atYmd(from, h, mi);
  for (let k = 0; k < 4000; k++) {
    const d = new Date(from.y, from.mo - 1, from.d + k * n);
    const t = atLocal(d.getFullYear(), d.getMonth(), d.getDate(), h, mi);
    if (t > after && t >= fromT) return t;
  }
  return null;
}

function weekStartUtc(y, m0, d) {
  const dt = new Date(y, m0, d);
  dt.setDate(dt.getDate() - dt.getDay());
  return Date.UTC(dt.getFullYear(), dt.getMonth(), dt.getDate());
}

function nextWeekly(w, after) {
  const [h, mi] = hm(w);
  const n = w.every ?? 1;
  if (n <= 1) {
    const a = new Date(after);
    for (let i = 0; i <= 8; i++) {
      const d = new Date(a.getFullYear(), a.getMonth(), a.getDate() + i, 12);
      const t = atLocal(d.getFullYear(), d.getMonth(), d.getDate(), h, mi);
      if (t > after && w.days.includes(DAYS[d.getDay()])) return t;
    }
    return null;
  }
  const from = parseYmd(w.from);
  const fromT = atYmd(from, h, mi);
  const fromWeek = weekStartUtc(from.y, from.mo - 1, from.d);
  const start = new Date(Math.max(after + 1, fromT));
  for (let i = 0; i <= n * 7 + 14; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i, 12);
    const t = atLocal(d.getFullYear(), d.getMonth(), d.getDate(), h, mi);
    if (t <= after || t < fromT) continue;
    if (!w.days.includes(DAYS[d.getDay()])) continue;
    const weeks = Math.floor((weekStartUtc(d.getFullYear(), d.getMonth(), d.getDate()) - fromWeek) / (7 * 86_400_000));
    if (weeks >= 0 && weeks % n === 0) return t;
  }
  return null;
}

function nextMonthly(w, after) {
  const [h, mi] = hm(w);
  const n = w.every ?? 1;
  const from = parseYmd(w.from);
  const fromT = atYmd(from, h, mi);
  const origin = from.y * 12 + (from.mo - 1);
  for (let k = 0; k < 2400; k++) {
    const months = origin + k * n;
    const y = Math.floor(months / 12);
    const m0 = months % 12;
    const t = atLocal(y, m0, Math.min(from.d, lastDay(y, m0)), h, mi);
    if (t > after && t >= fromT) return t;
  }
  return null;
}

function nextYearly(w, after) {
  const [h, mi] = hm(w);
  const n = w.every ?? 1;
  const from = parseYmd(w.from);
  const fromT = atYmd(from, h, mi);
  for (let k = 0; k < 200; k++) {
    const y = from.y + k * n;
    const t = atLocal(y, from.mo - 1, Math.min(from.d, lastDay(y, from.mo - 1)), h, mi);
    if (t > after && t >= fromT) return t;
  }
  return null;
}

// The next scheduled instant strictly after `after`, or null when there is none (a `dates` list that is all in the past).
// `prev` is the previous scheduled time and anchors `interval` (it counts from scheduled times, not from finishes); without it the count starts at `after`.
// `occurred` is how many due ticks the series has already consumed (run / miss / skip); compared to `when.count`.
export function nextRun(w, after, prev, occurred = 0) {
  if (checkWhen(w)) return null;
  if (Number.isInteger(w.count) && occurred >= w.count) return null;
  let t = null;
  if (w.kind === "interval") {
    const step = w.everyMin * 60_000;
    if (!Number.isFinite(prev)) t = after + step;
    else {
      t = prev + step;
      if (t <= after) t += Math.ceil((after - t + 1) / step) * step; // several missed steps collapse (SC7)
    }
  } else if (w.kind === "trigger") return null;
  else if (w.kind === "once") {
    t = parseLocalDate(w.at);
    return t !== null && t > after ? t : null;
  } else if (w.kind === "dates") {
    const future = w.dates.map(parseLocalDate).filter((x) => x > after).sort((a, b) => a - b);
    return future[0] ?? null;
  } else if (w.kind === "daily") t = nextDaily(w, after);
  else if (w.kind === "weekly") t = nextWeekly(w, after);
  else if (w.kind === "monthly") t = nextMonthly(w, after);
  else if (w.kind === "yearly") t = nextYearly(w, after);
  return CLOCK.has(w.kind) ? applyEnds(w, t) : t;
}

// Planned instants in [from, to). Reuses nextRun; trigger-only is never a clock slot.
export function occurrences(w, from, to, prev, occurred) {
  if (w?.kind === "trigger") return [];
  const cap = Math.max(1, Math.ceil((to - from) / (MIN_INTERVAL_MIN * 60_000)));
  let after = from - 1;
  let p = Number.isFinite(prev) && prev < from ? prev : undefined;
  let n = Number.isInteger(occurred) && occurred >= 0 ? occurred : 0;
  const out = [];
  for (;;) {
    const t = nextRun(w, after, p, n);
    if (t == null || t >= to || out.length >= cap) break;
    if (t >= from) out.push(t);
    after = t;
    p = t;
    n = n + 1;
  }
  return out;
}

// SC7: what to do with a schedule whose nextRun is `due` at `now`. `slackMs` absorbs timer jitter so an on-time run is never "missed" at grace 0.
export function decide(due, now, graceMs, slackMs = 5000) {
  if (!Number.isFinite(due) || due > now) return "wait";
  return now - due <= graceMs + slackMs ? "run" : "missed";
}

export function formatWhen(w) {
  if (!w || typeof w !== "object") return "";
  switch (w.kind) {
    case "interval": return `every ${w.everyMin} min`;
    case "daily": return `daily ${w.time}`;
    case "weekly": return `${(w.days ?? []).join(", ")} ${w.time}`;
    case "monthly": return `monthly ${w.time}`;
    case "yearly": return `yearly ${w.time}`;
    case "dates": return (w.dates?.length === 1 ? String(w.dates[0]) : `${w.dates?.length ?? 0} dates`).replace("T", " ");
    case "once": return String(w.at ?? "").replace("T", " ");
    case "trigger": return w.event && w.event !== "post" ? `on ${w.source} ${w.event}` : `on ${w.source}`;
    default: return String(w.kind ?? "");
  }
}

export function toLocalISO(ms) {
  const d = new Date(ms), p = (n) => String(n).padStart(2, "0");
  const off = -d.getTimezoneOffset(), sign = off < 0 ? "-" : "+", a = Math.abs(off);
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${sign}${p(Math.floor(a / 60))}:${p(a % 60)}`;
}
