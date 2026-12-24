// The account dashboard's "Plan left over time" chart keeps its future-third logic inline in app.html (one inline script, no imports);
// this lifts the marked block out and tests it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("./app.html", import.meta.url), "utf8");
const block = html.match(/\/\/ <chart-future>([\s\S]*?)\/\/ <\/chart-future>/)[1];
const { periodOf, futureOf, futureResets, windowClass, resetPlan, expiryAt } = new Function(`${block}; return { periodOf, futureOf, futureResets, windowClass, resetPlan, expiryAt };`)();
const spark = readFileSync(new URL("./sparkspan.mjs", import.meta.url), "utf8");
const shared = (src) => src.match(/\/\/ <win-class>([\s\S]*?)\/\/ <\/win-class>/)[1];

const H = 3_600_000, D = 24 * H;

test("the future is half the range for every range, so now is two thirds across", () => {
  const now = 1_000 * D;
  for (const span of [24 * H, 7 * D, 30 * D, 395 * D]) {
    const from = now - span;
    assert.equal(futureOf(from, now), span / 2);
    assert.equal((now - from) / (now + futureOf(from, now) - from), 2 / 3);
  }
  assert.equal(futureOf(0, 24 * H), 12 * H);
  assert.equal(futureOf(0, 7 * D), 3.5 * D);
});

test("periods: 5h and week* are known, others are not", () => {
  assert.equal(periodOf("5h"), 5 * H);
  assert.equal(periodOf("week"), 7 * D);
  assert.equal(periodOf("week opus"), 7 * D);
  assert.equal(periodOf("bot"), null);
});

test("a 5h window resets more than once in the 12 h future of the 24 h range", () => {
  const now = 100 * D, end = now + 12 * H;
  assert.deepEqual(futureResets(now + 1 * H, 5 * H, now, end), [now + 1 * H, now + 6 * H, now + 11 * H]);
});

test("an unknown period draws only the next reset; a reset outside (now, end] draws none", () => {
  const now = 100 * D, end = now + 12 * H;
  assert.deepEqual(futureResets(now + 1 * H, null, now, end), [now + 1 * H]);
  assert.deepEqual(futureResets(now + 13 * H, 5 * H, now, end), []);
  assert.deepEqual(futureResets(now - 1, 5 * H, now, end), []);
  assert.deepEqual(futureResets(null, 5 * H, now, end), []);
  assert.deepEqual(futureResets(now + 3.5 * D, 7 * D, now, now + 3.5 * D), [now + 3.5 * D]);
});

test("the window-class block in app.html is byte for byte the one in sparkspan.mjs, which the card payload uses", () => {
  assert.equal(shared(html), shared(spark));
});

test("the dashboard classifies as the card does, and supersedes week over short", () => {
  assert.equal(windowClass("week opus"), "week");
  assert.equal(windowClass("5h"), "short");
  assert.equal(windowClass("included"), "week");
  assert.equal(windowClass("bot"), "week");
  assert.equal(windowClass("chat auto", 3 * H, 0), "short");
  assert.equal(windowClass("chat auto", 2 * D, 0), "week");
  const now = 100 * D, end = now + 12 * H;
  const fiveH = futureResets(now + 1 * H, periodOf("5h"), now, end); // +1, +6, +11
  const weekAt = Math.min(Infinity, ...futureResets(now + 7 * H, periodOf("week"), now, end));
  assert.deepEqual(resetPlan("short", fiveH, weekAt), { ts: [now + 1 * H, now + 6 * H], fullAt: now + 1 * H });
  assert.deepEqual(resetPlan("week", futureResets(now + 7 * H, periodOf("week"), now, end), weekAt), { ts: [now + 7 * H], fullAt: now + 7 * H });
  assert.deepEqual(resetPlan("short", fiveH, Infinity).ts, fiveH);
  assert.equal(expiryAt({ state: "expires", at: now + 2 * H }, now, end), now + 2 * H);
  assert.equal(expiryAt({ state: "renews", at: now + 2 * H }, now, end), null);
});

// E75 / T-CHART-SLEEPGAP pins (ax) A325, (ay) A326, (ba) A328, (bb) A329 for the dashboard painter: the real <chart-join> block of app.html
// driven with the real pastResets. Measured shape (UTC stands in for the operator's -5 h): samples to Wed 23:46Z (64 used), DarkWake 01:44Z and
// 02:45Z, resetsAt Thu 06:00Z, first wake sample Thu 08:58:37Z at 0 used, then 5-min samples to now 09:10Z.
// NO-FOLD: extract drawChart's join block from app.html; no Electron.
const chartJoin = () => {
  const m = html.match(/\/\/ <chart-join>([\s\S]*?)\/\/ <\/chart-join>/);
  assert.ok(m, "app.html has a marked <chart-join> block");
  const wc = shared(html);
  return new Function(`${wc}; ${m[1]}; return { joinPlan, inferStyle, pastResets };`)();
};
const Z = (s) => Date.parse(`2026-12-${s}Z`);
const RESET = Z("17T06:00:00"), NEXT = Z("24T06:00:00");
function sleepSeed({ raw = RESET, wakeLeft = 100, wakeRaw = NEXT } = {}) {
  const pre = [[Z("16T18:00:00"), 80, raw], [Z("16T20:00:00"), 60, raw], [Z("16T22:00:00"), 45, raw], [Z("16T23:46:00"), 36, raw]];
  const dark = [[Z("17T01:44:00"), 36, raw], [Z("17T02:45:00"), 36, raw]];
  const wake = []; for (let t = Z("17T08:58:37"); t <= Z("17T09:10:00"); t += 5 * 60_000) wake.push([t, wakeLeft, wakeRaw]);
  return { segs: [pre, dark.slice(0, 1), dark.slice(1), wake], now: Z("17T09:10:00") };
}
const plan = (seed, K = chartJoin()) => ({ K, p: K.joinPlan(seed.segs, K.pastResets(seed.segs, 0, seed.now)) });
const stretches = (p) => p.inferred.filter(([a]) => a[1] === 100 && a[0] === RESET);

test("(ax) A325: the refill inside the sleep gap draws a dotted stretch from (01:00 100%) to the first wake sample", () => {
  const { p } = plan(sleepSeed());
  const st = stretches(p);
  assert.equal(st.length, 1);
  assert.deepEqual(st[0].map((q) => [q[0], q[1]]), [[RESET, 100], [Z("17T08:58:37"), 100]]);
  const wake = p.polys.find((poly) => poly[0][0] === RESET);
  assert.ok(wake && wake[wake.length - 1][0] === Z("17T09:08:37"), "hover geometry holds the stretch and the measured tail to now");
  const mid = wake; // hover at 02:30-equivalent between r and B reads 100% left
  assert.equal(mid[0][1], 100);
  // 30 used at wake: a straight join to 70
  const v = plan(sleepSeed({ wakeLeft: 70 })).p;
  assert.deepEqual(stretches(v)[0].map((q) => [q[0], q[1]]), [[RESET, 100], [Z("17T08:58:37"), 70]]);
  // two refills in the hole: the stretch starts at the earliest
  const K = chartJoin(), s = sleepSeed();
  const two = K.joinPlan(s.segs, [RESET, RESET + 5 * 3_600_000]);
  assert.equal(two.inferred.filter(([a]) => a[1] === 100).length, 1);
  assert.equal(two.inferred.find(([a]) => a[1] === 100)[0][0], RESET);
});

test("(ay) A326: inferred stroke is 2.4 1.2 butt at 7d/30d/3mo, 1.6 3.2 round at 24h, never a colliding value", () => {
  const { inferStyle } = chartJoin();
  for (const r of ["7d", "30d", "3mo"]) assert.deepEqual(inferStyle(r), { "stroke-dasharray": "2.4 1.2", "stroke-linecap": "butt" }, r);
  assert.deepEqual(inferStyle("24h"), { "stroke-dasharray": "1.6 3.2", "stroke-linecap": "round" });
  for (const r of ["24h", "7d", "30d", "3mo"]) assert.ok(!["0.1 3.2", "0.1 3", "3 2"].includes(inferStyle(r)["stroke-dasharray"]));
});

test("(ba) A328: nothing joins the old cycle to or through the refill; DarkWake samples stay", () => {
  const { p } = plan(sleepSeed());
  for (const poly of p.polys) assert.ok(!(poly.some((q) => q[0] <= Z("17T02:45:00")) && poly.some((q) => q[0] >= RESET)), "no polyline spans 21:45 to 01:00");
  for (const [a, b] of p.inferred) assert.ok(!(a[0] <= Z("17T02:45:00") && b[0] >= RESET), "no inferred path spans r");
  assert.equal(p.segs.flat().filter((q) => q[0] === Z("17T01:44:00") || q[0] === Z("17T02:45:00")).length, 2);
  const left = p.polys.some((poly) => poly[0][0] <= RESET - 1 && poly[poly.length - 1][0] >= RESET - 1);
  assert.equal(left, false, "hover just left of r reads nothing");
});

test("(bb) A329: unknown refill instant or an early jump draws no stretch; a sibling hole still joins", () => {
  // no resetsAt on the pre-sleep samples
  const none = plan(sleepSeed({ raw: null, wakeRaw: null })).p;
  assert.equal(stretches(none).length, 0);
  assert.equal(none.inferred.filter(([a]) => a[1] === 100 && a[0] < Z("17T08:58:37")).length, 0);
  // early jump: resetsAt announced Fri, remaining jumps to 100 at B's first sample
  const early = plan(sleepSeed({ raw: Z("18T06:00:00") })).p;
  assert.equal(early.inferred.filter(([a]) => a[0] >= Z("17T01:00:00") && a[0] < Z("17T08:58:37") && a[1] === 100).length, 0);
  assert.equal(early.polys.some((poly) => poly[0][0] === Z("17T08:58:37")), true, "the first sample starts the cycle");
  assert.equal(early.inferred.filter(([a, b]) => a[0] <= Z("17T02:45:00") && b[0] === Z("17T08:58:37")).length, 0, "no A-to-B diagonal join");
  // a hole with no refill still gets its ordinary join
  const K = chartJoin();
  const sib = K.joinPlan([[[1000, 50], [2000, 49]], [[9_000_000, 40], [9_001_000, 39]]], []);
  assert.equal(sib.inferred.length, 1);
  assert.equal(sib.polys.length, 1);
});
