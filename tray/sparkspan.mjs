// The glance hover card's sparkline span, per window key.
// Operator, 2026-12-10: "for the 5hr graph, showing the last 5 hr window would be best. For week the last 24hrs."
// 5h spans 5 hours; week keys span 24 hours; any other key keeps 24 hours.
// Operator, 2026-12-10: "I'd like the time graphs to not use the right edge as 'now', but instead about two thirds of the way
// with a vertical line showing now, so that the reset time, if coming within the upcoming window can be also shown as a vertical line."
// So that span is the PAST and fills the left two thirds; the right third is the future, half the past.
const HOUR = 3_600_000;

export function sparkSpanMs(key) {
  return key === "5h" ? 5 * HOUR : 24 * HOUR;
}

export function sparkFutureMs(key) {
  return sparkSpanMs(key) / 2;
}

// hist: { key: [[t, usedPct][]] } from a 24h query. Returns { key: { from, to, now, segs: [[t, left][]] } },
// numbers only (R9), each series clipped to its own past span (nothing is drawn in the future), empty segments dropped.
export function sparkWindows(hist, to) {
  const out = {};
  for (const [key, segs] of Object.entries(hist ?? {})) {
    const from = to - sparkSpanMs(key);
    const end = to + sparkFutureMs(key);
    const kept = segs
      .map((seg) => seg.filter(([t]) => t >= from && t <= to).map(([t, used]) => [t, Math.max(0, 100 - used)]))
      .filter((seg) => seg.length);
    out[key] = { from, to: end, now: to, segs: kept };
  }
  return out;
}
