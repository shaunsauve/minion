// The glance hover card's sparkline span, per window key.
// Operator, 2026-12-10: "for the 5hr graph, showing the last 5 hr window would be best. For week the last 24hrs."
// 5h spans 5 hours; week keys span 24 hours; any other key keeps 24 hours.
const HOUR = 3_600_000;

export function sparkSpanMs(key) {
  return key === "5h" ? 5 * HOUR : 24 * HOUR;
}

// hist: { key: [[t, usedPct][]] } from a 24h query. Returns { key: { from, to, segs: [[t, left][]] } },
// numbers only (R9), each series clipped to its own span, empty segments dropped.
export function sparkWindows(hist, to) {
  const out = {};
  for (const [key, segs] of Object.entries(hist ?? {})) {
    const from = to - sparkSpanMs(key);
    const kept = segs
      .map((seg) => seg.filter(([t]) => t >= from && t <= to).map(([t, used]) => [t, Math.max(0, 100 - used)]))
      .filter((seg) => seg.length);
    out[key] = { from, to, segs: kept };
  }
  return out;
}
