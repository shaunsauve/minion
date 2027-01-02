// The glance hover card's sparkline span, per window key.
// Operator, 2026-12-10: "for the 5hr graph, showing the last 5 hr window would be best. For week the last 24hrs."
// 5h spans 5 hours; week keys span 24 hours; any other key keeps 24 hours.
// Operator, 2026-12-10: "I'd like the time graphs to not use the right edge as 'now', but instead about two thirds of the way
// with a vertical line showing now, so that the reset time, if coming within the upcoming window can be also shown as a vertical line."
// So that span is the PAST and fills the left two thirds; the right third is the future, half the past.
import { PROVIDERS } from "./usage/catalog.mjs";
const HOUR = 3_600_000;
const GAP_MS = 15 * 60_000;

// Operator, 2026-12-10: "grok bot, doesn't seem to use the same template, and the labels and colors off". The past follows the class, not
// the name: a short window (period <= 1 day) spans its own period (5 h at most), a long window spans 24 h. See <win-class> for the table.
export function sparkSpanMs(key, resetsAt, now) {
  if (windowClass(key, resetsAt, now) === "week") return 24 * HOUR;
  return Math.min(5 * HOUR, periodOf(key) ?? 5 * HOUR);
}

export function sparkFutureMs(key, resetsAt, now) {
  return sparkSpanMs(key, resetsAt, now) / 2;
}

// Operator, 2026-12-10: "for graphs, choose two colors 1 for week 1 for 5hr (or whatever the sub-week window is, that could vary by
// provider), so that the solid line represents current value, the dashed lines can represent resets. a week reset will supersede a
// sub-week window reset, so only the week reset needs to be shown. Also however expiry can be shown with a different style".
// The block between the markers is also pasted, byte for byte, into app.html (its one inline script cannot import); a test keeps the two equal.
// <win-class>
// The one period table, read from the provider catalog (tray/usage/providers.json): setWindowTable(cards) is called once at load here and
// when the app window receives the cards from main. A window is "short" only when its period is at most a day; every other window is "week".
//   A listed key with a periodMs takes that period (its class follows it). A listed key with no period and class "week" is long (Grok's
//   included and bot: days away, no period we can repeat). Any other key, listed or not, is long when its next reset is more than a day
//   away and short otherwise. That last rule is a heuristic, not a fact about the provider.
const DAY_MS = 86_400_000;
let WIN_TABLE = new Map();
const setWindowTable = (cards) => {
  const t = new Map();
  for (const c of cards ?? []) for (const w of c.windows ?? []) if (!t.has(w.key)) t.set(w.key, w);
  WIN_TABLE = t;
};
const GROUP_SEP = " \u00b7 ";
const baseSlot = (key) => { const i = typeof key === "string" ? key.lastIndexOf(GROUP_SEP) : -1; return i >= 0 ? key.slice(i + GROUP_SEP.length) : key; };
const groupPrefix = (key) => { const i = typeof key === "string" ? key.lastIndexOf(GROUP_SEP) : -1; return i >= 0 ? key.slice(0, i + GROUP_SEP.length) : ""; };
const winEntry = (key) => WIN_TABLE.get(key) ?? (typeof key === "string" && key.includes(GROUP_SEP) ? WIN_TABLE.get(baseSlot(key)) : undefined);
const periodOf = (key) => winEntry(key)?.periodMs ?? null;
const windowClass = (key, resetsAt, now) => {
  const period = periodOf(key);
  if (period) return period <= DAY_MS ? "short" : "week";
  if (winEntry(key)?.class === "week") return "week";
  return resetsAt - now > DAY_MS ? "week" : "short";
};
// project: repeat the period past the known next reset. Only a week window projects (Anthropic's weekly reset is fixed); a short window's
// cycle starts on first use after a reset, so cycles beyond the known next reset are speculation and draw nothing (operator, 2026-12-10).
function futureResets(next, period, now, end, project = true) {
  if (!(next > now && next <= end)) return [];
  const out = [next];
  if (period && project) for (let t = next + period; t <= end; t += period) out.push(t);
  return out;
}
// What one window draws. weekAt is the earliest week reset in range (Infinity for none): a short window's resets stop before it,
// because the week reset resets everything. fullAt is when the window is first full again, or null.
function resetPlan(cls, own, weekAt, aware = false) {
  const ts = cls === "week" || aware ? own : own.filter((t) => t < weekAt); // aware: the list already stops and restarts at week resets (shortCycles)
  const first = Math.min(ts[0] ?? Infinity, cls === "week" ? Infinity : weekAt);
  return { ts, fullAt: first === Infinity ? null : first };
}
const expiryAt = (login, now, end) => ((login?.state === "expires" || login?.state === "expired") && login.at > now && login.at <= end ? login.at : null);
// Operator, 2026-12-10: "plot on the graph very lightly an optimally efficient use curve, i.e. to use 100% in a given week", so "at a glance
// you can see if you're behind or ahead on usage". The even-pace line runs from 100% left at a window's start (reset - period) to 0% at its
// reset. A listed week-class window with no period (Grok's two meters) is its weekly pool, so it paces over a week.
const paceMs = (key) => periodOf(key) ?? (winEntry(key)?.class === "week" ? 7 * DAY_MS : null);
// ends: the reset times that close each cycle (past ones the data knows, then the next, then the repeats). One segment [t0, left0, t1, left1]
// per cycle, clipped to [from, end] and cut off at stop (the week reset that resets a short window early); a cycle outside draws nothing.
// stop: the week reset(s) that cut a short window's cycle (a number or a list); a wedge ends at the first one after its start. A wedge starts where the
// one before it ended when that is later than its own start (adjoining, never overlapping), unless a stop lies between (the cycle restarts there).
function paceSegments(period, ends, from, end, stop = Infinity) {
  if (!period) return [];
  const stops = [].concat(stop).filter(Number.isFinite).sort((a, b) => a - b);
  const es = [...ends].sort((a, b) => a - b);
  const out = [];
  es.forEach((r, i) => {
    const a0 = r - period, q = es[i - 1];
    let a = Math.max(a0, from);
    if (q !== undefined && q < r && q > a && !stops.some((s) => s >= a0 && s <= q)) a = q;
    const b = Math.min(r, end, stops.find((s) => s > a) ?? Infinity);
    if (b > a) out.push([a, (100 * (r - a)) / period, b, (100 * (r - b)) / period]);
  });
  return out;
}
// Operator, 2026-12-13: "the 5h ... should sync up and repeat". Glance R14 walk: between two consecutive 5h remaining-refill instants
// (jitter within 10 min is one) there is exactly one cycle end — the later refill. Project ±period only from the first and last refill
// in a stretch between week resets. Stepping +period from every known refill inserted a phantom 0% in idle (Claude 5h starts on first use)
// that is not a remaining jump, so pace wedges overlapped and a 0% did not share x with the remaining drop.
// ends close each cycle (a cycle cut by a week reset ends at its natural time past it; paceSegments cuts it at the week reset); resets are the ends
// that are real remaining-refills (not the one a week reset cut).
const CYCLE_CLUSTER_MS = 10 * 60_000;
// Never loops on bad input (2026-12-13: an ISO-string reset made `t + period` a growing string and the main process ran out of memory):
// every time is made a number, non-numbers are dropped, and the walk stops after MAX_CYCLES whatever happens.
const MAX_CYCLES = 2000;
function shortCycles(known, weeks, period, from, end) {
  const empty = { ends: [], resets: [] };
  if (!(period > 0) || !Number.isFinite(from) || !Number.isFinite(end)) return empty;
  const fin = (ts) => ts.map(resetMs).filter(Number.isFinite);
  const fills = [];
  for (const t of fin(known).sort((a, b) => a - b)) {
    if (fills.length && t - fills[fills.length - 1] < CYCLE_CLUSTER_MS) fills[fills.length - 1] = t;
    else fills.push(t);
  }
  const weekTs = fin(weeks).sort((a, b) => a - b);
  if (!fills.length && !weekTs.length) return empty;
  const ends = [], resets = [];
  const add = (t, real) => { if (ends.length >= MAX_CYCLES) throw new RangeError("too many cycles"); ends.push(t); if (real) resets.push(t); };
  const walkFwd = (start, hi) => {
    for (let t = start + period; ; t += period) {
      if (Number.isFinite(hi) && t >= hi - CYCLE_CLUSTER_MS) { add(t, false); break; }
      add(t, true);
      if (t >= end) break;
    }
  };
  try {
    const bounds = [-Infinity, ...weekTs, Infinity];
    for (let i = 0; i < bounds.length - 1; i++) {
      const lo = bounds[i], hi = bounds[i + 1];
      const inStretch = fills.filter((t) => t > lo && t < hi);
      if (inStretch.length) {
        const first = inStretch[0], last = inStretch[inStretch.length - 1];
        const floor = Number.isFinite(lo) ? Math.max(from, lo) : from;
        for (let t = first - period; t > floor; t -= period) add(t, true);
        for (const t of inStretch) add(t, true);
        walkFwd(last, hi);
      } else if (Number.isFinite(lo)) {
        walkFwd(lo, hi);
      }
    }
  } catch (e) { if (!(e instanceof RangeError)) throw e; }
  return { ends: ends.sort((a, b) => a - b), resets: resets.sort((a, b) => a - b) };
}
// R13: an account's short window cannot be spent while its week is gone. A series is [[t, left, ...]] segments; each short sample is drawn at 0
// when the nearest week sample at or before it (in any of weekSegs) is at 0 (rounded display 0, left < 0.5). Samples are copied, history is not rewritten.
// When `shortKey` is given and `weekSegs` is a keyed object ({ [key]: segs }), only week keys with the same "<group> · " prefix cap it.
function capShortSeries(shortSegs, weekSegs, shortKey) {
  const pfx = shortKey !== undefined ? groupPrefix(shortKey) : null;
  const segs = pfx !== null && weekSegs && !Array.isArray(weekSegs)
    ? Object.entries(weekSegs).filter(([k]) => groupPrefix(k) === pfx).flatMap(([, s]) => s)
    : weekSegs;
  const wk = (segs ?? []).flat().sort((a, b) => a[0] - b[0]);
  const zeroAt = (t) => { let last = null; for (const p of wk) { if (p[0] > t) break; last = p; } return last !== null && last[1] < 0.5; };
  return shortSegs.map((seg) => seg.map((p) => (p[1] > 0 && zeroAt(p[0]) ? [p[0], 0, ...p.slice(2)] : p)));
}
// The reset times that close the current cycle and every one that starts before end (the last may close past it; paceSegments clips).
function paceEnds(next, period, now, end, project = true) {
  if (!period || !(next > now)) return [];
  const out = [next];
  while (project && out[out.length - 1] < end) out.push(out[out.length - 1] + period);
  return out;
}
// Operator, 2026-12-10: "the resets should coincide with the optimal usage reaching 0 and be adjoining". ONE list of past reset instants feeds both the
// reset markers and the pace cycle ends. A series records the reset in effect on every sample, and Claude reports it with jitter (a minute or two,
// sometimes more), so the same reset shows as several near-equal values: those within RESET_CLUSTER_MS are one reset, kept at the latest sample's value.
// A value is a reset only on the last sample that carried it (a later sample before it means the window had not reset yet), inside [from, to].
const RESET_CLUSTER_MS = 10 * 60_000;
// A time as epoch ms, whatever form it was stored in (history keeps resets as ISO strings): a number, or NaN.
const resetMs = (v) => (typeof v === "number" ? v : typeof v === "string" ? Date.parse(v) : NaN);
// A window can refill remaining before the time it announced (operator, 2026-12-14: Grok announced Mon 10:12, remaining jumped Fri 16:47):
// when the next sample, in this segment or after a gap, is before r yet carries another reset and remaining jumping toward 100%, that sample
// is the remaining refill. Spend + resetsAt jitter is not one: |Δ| ≥ 1 on the series number fired on used% going up. Same reset (within
// RESET_CLUSTER_MS) or remaining not increasing (idle rolling resetsAt): not a refill yet. Hist is used%; drawChart segs are left% — remaining
// is 100−used when the series spends upward, else the stored left%.
function pastResets(segs, from, to) {
  const rs = [];
  const all = segs.flat().filter((p) => Array.isArray(p) && Number.isFinite(p[0])).sort((a, b) => a[0] - b[0]);
  let up = 0, down = 0;
  for (let i = 1; i < all.length; i++) {
    const d = (all[i][1] ?? 0) - (all[i - 1][1] ?? 0);
    if (d >= 1) up++;
    else if (d <= -1) down++;
  }
  const rem = (v) => (up >= down ? 100 - (v ?? 0) : (v ?? 0));
  all.forEach(([, v, raw], j) => {
    const r = resetMs(raw);
    if (!Number.isFinite(r)) return;
    const nx = all[j + 1];
    let at = r;
    if (nx && nx[0] < r) {
      const nr = resetMs(nx[2]);
      if (!Number.isFinite(nr) || Math.abs(nr - r) < RESET_CLUSTER_MS || rem(nx[1]) - rem(v) < 1) return;
      at = nx[0];
    }
    if (at >= from && at <= to) rs.push(at);
  });
  const out = [];
  for (const r of rs.sort((a, b) => a - b)) {
    if (out.length && r - out[out.length - 1] < RESET_CLUSTER_MS) out[out.length - 1] = r;
    else out.push(r);
  }
  return out;
}
// The % left an even pace would have right now, or null when the reset or the period is unknown.
const paceLeft = (period, resetsAt, now) => (period && resetsAt ? Math.max(0, Math.min(100, (100 * (resetsAt - now)) / period)) : null);
// </win-class>
setWindowTable(PROVIDERS);

// hist: { key: [[t, usedPct][]] } from a 24h query; wins: the card's windows ({ key, resetsAt }); login: { state, at }.
// Returns { key: { from, to, now, segs: [[t, left][]], cls, resets, weekAt, fullAt, expiresAt, refills } }, numbers only (R9), each series
// clipped to its own past span (nothing is drawn in the future), empty segments dropped. resets are the times this window draws
// (own class); pace is the even-pace line, [t0, left0, t1, left1] per cycle; weekAt is the week reset a short window also draws (null otherwise); fullAt starts the faint 100% line.
export function sparkWindows(hist, to, wins = [], login = null) {
  const out = {};
  const keys = [...new Set([...Object.keys(hist ?? {}), ...wins.map((w) => w.key)])];
  const weeks = wins.filter((w) => windowClass(w.key, w.resetsAt, to) === "week");
  for (const key of keys) {
    const nextRaw = resetMs(wins.find((w) => w.key === key)?.resetsAt);
    const next = Number.isFinite(nextRaw) ? nextRaw : undefined;
    const from = to - sparkSpanMs(key, next, to);
    const end = to + sparkFutureMs(key, next, to);
    const cls = windowClass(key, next, to);
    let kept = (hist?.[key] ?? [])
      .map((seg) => seg.filter(([t]) => t >= from && t <= to).map(([t, used]) => [t, Math.max(0, 100 - used)]))
      .filter((seg) => seg.length);
    const period = paceMs(key);
    const pfx = groupPrefix(key);
    const sameWeeks = weeks.filter((w) => groupPrefix(w.key) === pfx);
    const weekFut = sameWeeks.flatMap((w) => futureResets(w.resetsAt, null, to, end));
    const weekAt = Math.min(Infinity, ...weekFut);
    let own, ends, stops = Infinity;
    if (cls === "short") {
      const weekKeys = sameWeeks.map((w) => w.key);
      const weekPast = weekKeys.flatMap((k) => pastResets(hist?.[k] ?? [], from, to));
      const cyc = shortCycles([...pastResets(hist?.[key] ?? [], from, to), ...(next > to && !weekFut.some((t) => t < next) ? [next] : [])],[...weekPast, ...weekFut], period, from, end);
      own = cyc.resets.filter((t) => t > to && t <= end);
      ends = cyc.ends;
      stops = [...weekPast, ...weekFut];
      // R13: a short sample taken while the week (in the same group, if prefixed) was at 0 is drawn at 0.
      const weekKept = weekKeys.flatMap((k) => (hist?.[k] ?? []).map((seg) => seg.filter(([t]) => t <= to).map(([t, used]) => [t, Math.max(0, 100 - used)])));
      kept = capShortSeries(kept, weekKept);
    } else {
      own = futureResets(next, period, to, end, true);
      ends = paceEnds(next, period, to, end, true);
    }
    // R13: while the week is used up, a short window is not full again at its own reset, only at the week reset.
    const weekEmpty = wins.some((w) => w.key === key && w.capped); // toWindows marks a short window the used-up week capped
    // R13a: so none of its own resets before the week's is drawn either (operator 2026-12-15: "why is there a dashed line on the right of 5h").
    if (cls === "short" && wins.some((w) => w.key === key && (w.capped || w.weekBound))) own = own.filter((t) => t >= weekAt);
    const r = resetPlan(cls, own, weekAt, true);
    const { ts } = r;
    const fullAt = cls === "short" && weekEmpty ? (weekAt < Infinity ? weekAt : null) : r.fullAt;
    const pace = paceSegments(period, ends, from, end, stops);
    let lead = null;
    if (kept[0]?.[0] && period) {
      const [t0, v0] = kept[0][0];
      const rawPts = (hist?.[key] ?? []).flatMap((seg) => seg.filter(([t]) => t >= from && t <= to));
      const rawFirst = rawPts.find(([t]) => t === t0) ?? rawPts[0];
      const rRaw = resetMs(rawFirst?.[2]);
      const r0 = Number.isFinite(rRaw) ? rRaw : next;
      if (Number.isFinite(r0) && r0 > t0) {
        const cycleStart = r0 - period;
        if (cycleStart < t0) {
          // Samples before `from`, or a first sample within one poll-gap of `from` (when queryHistory already clipped to [from, to]),
          // mean this cycle was already being sampled across the left edge — no spurious pre-first-sample dotted lead.
          const hasBefore = (hist?.[key] ?? []).some((seg) => seg.some(([t]) => t < from)) || (t0 - from <= GAP_MS);
          if (cycleStart >= from) lead = [cycleStart, 100];
          else if (!hasBefore && t0 > from) lead = [from, Math.max(0, Math.min(100, 100 + ((v0 - 100) * (from - cycleStart)) / (t0 - cycleStart)))];
        }
      }
    }
    out[key] = { from, to: end, now: to, segs: kept, cls, resets: ts, weekAt: cls === "short" && weekAt < Infinity ? weekAt : null, fullAt, expiresAt: expiryAt(login, to, end), pace, refills: pastResets(hist?.[key] ?? [], from, to), lead };
  }
  return out;
}

// A login whose only windows are a week long still gets a look at the last few hours (operator 2026-12-16: "I want the sub window graph showed
// just to viz usage over the shorter span, but without % so not indicating a sub window limit"). From the week meter's own samples: how much
// of it was used in each of `n` buckets over the last `spanMs`. A drop in used (a reset) is not use. -> {from, to, values} or null.
// A week-only login's week window over the last 5 h, as points [t, used%] for a line scaled to its own range: a zoomed view, for reference
// only (operator 2026-12-16: "still be a line graph, but maybe scaled within the 5h to give a 'zoomed' view"). Starts at the value in force at
// `from` and carries the last value to `to`. `rise` is how much was used in the span (a reset is not use). null unless every window is week-class.
export function shortUse(hist, wins = [], to, spanMs = 5 * 3600e3) {
  if (!wins.length || wins.some((w) => windowClass(w.key, w.resetsAt, to) !== "week")) return null;
  const key = wins[0].key, from = to - spanMs;
  const pts = [];
  let before = null, rise = 0;
  for (const seg of hist?.[key] ?? []) {
    for (let i = 0; i < seg.length; i++) {
      const [t, u] = seg[i];
      if (t < from) { before = u; continue; }
      if (t > to) break;
      const prev = pts.length ? pts[pts.length - 1][1] : before;
      if (prev != null && u > prev) rise += u - prev;
      pts.push([t, u]);
    }
  }
  if (!pts.length && before == null) return null;
  if (before != null) pts.unshift([from, before]);
  pts.push([to, pts[pts.length - 1][1]]);
  return { from, to, points: pts.map(([t, u]) => [t, Math.round(u * 100) / 100]), rise: Math.round(rise * 100) / 100 };
}

export { shortCycles, capShortSeries, pastResets, paceMs, paceSegments, paceEnds, paceLeft, windowClass, periodOf, setWindowTable, futureResets, resetPlan, expiryAt, baseSlot, groupPrefix };
