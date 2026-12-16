// PLUG-3 (docs/specs/minion-plugins.md SC5, SC7): when a schedule next runs, on the local calendar. Pure: no clock, no disk, no process.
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

// null when `when` is valid, otherwise the reason.
export function checkWhen(w) {
  if (!w || typeof w !== "object") return "when is missing";
  switch (w.kind) {
    case "interval": return Number.isInteger(w.everyMin) && w.everyMin >= MIN_INTERVAL_MIN && w.everyMin <= 525600 ? null : `an interval is at least ${MIN_INTERVAL_MIN} minutes`;
    case "daily": return HHMM.test(w.time) ? null : "time is HH:MM";
    case "weekly":
      if (!HHMM.test(w.time)) return "time is HH:MM";
      return Array.isArray(w.days) && w.days.length && w.days.every((d) => DAYS.includes(d)) ? null : "pick at least one day";
    case "dates":
      return Array.isArray(w.dates) && w.dates.length && w.dates.length <= 200 && w.dates.every((d) => parseLocalDate(d) !== null) ? null : "dates are local YYYY-MM-DDTHH:MM";
    case "once":
      return parseLocalDate(w.at) !== null ? null : "time is local YYYY-MM-DDTHH:MM";
    case "trigger":
      return checkTrigger(w);
    default: return `unknown kind "${String(w.kind).slice(0, 20)}"`;
  }
}

// The next scheduled instant strictly after `after`, or null when there is none (a `dates` list that is all in the past).
// `prev` is the previous scheduled time and anchors `interval` (it counts from scheduled times, not from finishes); without it the count starts at `after`.
export function nextRun(w, after, prev) {
  if (checkWhen(w)) return null;
  if (w.kind === "interval") {
    const step = w.everyMin * 60_000;
    if (!Number.isFinite(prev)) return after + step;
    let t = prev + step;
    if (t <= after) t += Math.ceil((after - t + 1) / step) * step; // several missed steps collapse (SC7)
    return t;
  }
  if (w.kind === "trigger") return null;
  if (w.kind === "once") {
    const t = parseLocalDate(w.at);
    return t !== null && t > after ? t : null;
  }
  if (w.kind === "dates") {
    const future = w.dates.map(parseLocalDate).filter((t) => t > after).sort((a, b) => a - b);
    return future[0] ?? null;
  }
  const [h, mi] = w.time.split(":").map(Number);
  const days = w.kind === "daily" ? DAYS : w.days;
  const a = new Date(after);
  for (let i = 0; i <= 8; i++) {
    const d = new Date(a.getFullYear(), a.getMonth(), a.getDate() + i, 12); // noon: never in a gap, so the weekday is the calendar's
    const t = atLocal(d.getFullYear(), d.getMonth(), d.getDate(), h, mi);
    if (t > after && days.includes(DAYS[d.getDay()])) return t;
  }
  return null;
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
