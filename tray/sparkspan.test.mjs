import { test } from "node:test";
import assert from "node:assert/strict";
import { shortCycles, capShortSeries, pastResets, futureResets, paceEnds, paceMs, paceSegments, paceLeft, sparkSpanMs, sparkFutureMs, sparkWindows, windowClass, resetPlan, expiryAt } from "./sparkspan.mjs";

const H = 3_600_000;

test("5h spans 5 hours, week and every other key 24 hours", () => {
  assert.equal(sparkSpanMs("5h"), 5 * H);
  assert.equal(sparkSpanMs("week"), 24 * H);
  assert.equal(sparkSpanMs("week opus"), 24 * H);
  assert.equal(sparkSpanMs("included"), 24 * H);
  assert.equal(sparkSpanMs("bot"), 24 * H);
});

test("each window gets its own from/to and is clipped to it, as % left", () => {
  const to = 100 * H;
  const pts = [[to - 10 * H, 10], [to - 4 * H, 20], [to - 1 * H, 30]];
  const w = sparkWindows({ "5h": [pts], week: [pts] }, to);
  assert.deepEqual(w["5h"], { from: to - 5 * H, to: to + 2.5 * H, now: to, segs: [[[to - 4 * H, 80], [to - 1 * H, 70]]], cls: "short", resets: [], weekAt: null, fullAt: null, expiresAt: null, pace: [], refills: [] });
  assert.equal(w.week.from, to - 24 * H);
  assert.equal(w.week.segs[0].length, 3);
});

test("a segment wholly outside the span is dropped", () => {
  const to = 100 * H;
  const w = sparkWindows({ "5h": [[[to - 9 * H, 5]], [[to - 1 * H, 5]]] }, to);
  assert.equal(w["5h"].segs.length, 1);
});

test("the future is half the past: now sits two thirds across", () => {
  assert.equal(sparkFutureMs("5h"), 2.5 * H);
  assert.equal(sparkFutureMs("week"), 12 * H);
  const to = 100 * H;
  for (const key of ["5h", "week", "bot"]) {
    const w = sparkWindows({ [key]: [[[to - H, 5]]] }, to)[key];
    assert.equal((w.now - w.from) / (w.to - w.from), 2 / 3);
  }
});

// Operator, 2026-12-10: "choose two colors 1 for week 1 for 5hr (or whatever the sub-week window is, that could vary by provider)".
test("a window is week when its key starts with week, short otherwise (5h, Grok's included and bot, chat modes)", () => {
  for (const k of ["week", "week opus", "week sonnet", "week · opus"]) assert.equal(windowClass(k), "week", k);
  for (const k of ["5h"]) assert.equal(windowClass(k), "short", k);
});

// Operator, 2026-12-10: "grok bot, doesn't seem to use the same template, and the labels and colors off". Class follows the period, not the name.
test("class follows the period: Grok's included and bot are long (week colour); an unknown key is long only when its reset is over a day away", () => {
  const now = 100 * H;
  for (const k of ["included", "bot"]) assert.equal(windowClass(k, now + 1 * H, now), "week", k);
  assert.equal(windowClass("chat auto", now + 2 * H, now), "short");
  assert.equal(windowClass("chat auto", now + 30 * H, now), "week");
  assert.equal(windowClass("chat auto"), "short"); // no reset known
  assert.equal(windowClass("5h", now + 30 * H, now), "short"); // a known period wins over the heuristic
  assert.equal(windowClass("week", now + 1 * H, now), "week");
});

test("the past follows the class: short is 5 h, long is 24 h; Grok's windows are long", () => {
  const now = 100 * H;
  assert.equal(sparkSpanMs("bot", now + 5 * H, now), 24 * H);
  assert.equal(sparkSpanMs("included", now + 3 * H, now), 24 * H);
  assert.equal(sparkSpanMs("chat auto", now + 2 * H, now), 5 * H);
  assert.equal(sparkSpanMs("chat auto", now + 90 * H, now), 24 * H);
  const w = sparkWindows({}, now, [{ key: "included", resetsAt: now + 93 * H }, { key: "bot", resetsAt: now + 131 * H }]);
  assert.equal(w.included.cls, "week");
  assert.equal(w.bot.cls, "week");
  assert.equal(w.bot.now - w.bot.from, 24 * H);
});

// "a week reset will supersede a sub-week window reset, so only the week reset needs to be shown"
test("a week reset in range replaces the 5h resets at or after it; earlier ones stay; the week reset is the 5h card's extra line", () => {
  const to = 100 * H;
  const wins = [{ key: "5h", resetsAt: to + 1 * H }, { key: "week", resetsAt: to + 8 * H }];
  const w = sparkWindows({}, to, wins);
  // the week sparkline (12 h future) is not superseded
  assert.deepEqual(w.week.resets, [to + 8 * H]);
  assert.equal(w.week.weekAt, null);
  assert.equal(w.week.fullAt, to + 8 * H);
  // the 5h sparkline only reaches 2.5 h ahead, so the week reset is out of its range
  assert.deepEqual(w["5h"].resets, [to + 1 * H]);
  assert.equal(w["5h"].weekAt, null);
  // a week reset inside the 5h range: the 5h reset after it is dropped, the week line is drawn, and full starts at the first drawn
  const w2 = sparkWindows({}, to, [{ key: "5h", resetsAt: to + 2 * H }, { key: "week", resetsAt: to + 1 * H }]);
  assert.deepEqual(w2["5h"].resets, []);
  assert.equal(w2["5h"].weekAt, to + 1 * H);
  assert.equal(w2["5h"].fullAt, to + 1 * H);
  const w3 = sparkWindows({}, to, [{ key: "5h", resetsAt: to + 0.5 * H }, { key: "week", resetsAt: to + 2 * H }]);
  assert.deepEqual(w3["5h"].resets, [to + 0.5 * H]);
  assert.equal(w3["5h"].weekAt, to + 2 * H);
  assert.equal(w3["5h"].fullAt, to + 0.5 * H);
});

test("on a 24 h range (12 h ahead) the 5h repeats stop at the week reset", () => {
  const to = 100 * H;
  const p = resetPlan("short", [to + 1 * H, to + 6 * H, to + 11 * H], to + 7 * H);
  assert.deepEqual(p, { ts: [to + 1 * H, to + 6 * H], fullAt: to + 1 * H });
  assert.deepEqual(resetPlan("short", [to + 8 * H], to + 7 * H), { ts: [], fullAt: to + 7 * H });
  assert.deepEqual(resetPlan("week", [to + 8 * H], to + 7 * H), { ts: [to + 8 * H], fullAt: to + 8 * H });
  assert.deepEqual(resetPlan("short", [], Infinity), { ts: [], fullAt: null });
});

test("a Grok-like card: included (Grok usage) and bot are long windows, both in the week colour", () => {
  const to = 100 * H;
  const w = sparkWindows({}, to, [{ key: "included", resetsAt: to + 3 * H }, { key: "bot", resetsAt: to + 20 * H }]);
  assert.equal(w.included.cls, "week");
  assert.equal(w.bot.cls, "week");
  assert.deepEqual(w.included.resets, [to + 3 * H]);
  assert.deepEqual(w.bot.resets, []);
  assert.equal(w.bot.fullAt, null);
  assert.equal(w.included.weekAt, null);
});

// "Login expiry gets a different style": states expires/expired draw; renews auto-renews so it does not.
test("login expiry is drawn only for expires/expired inside the future range", () => {
  const to = 100 * H, end = to + 12 * H;
  assert.equal(expiryAt({ state: "expires", at: to + 3 * H }, to, end), to + 3 * H);
  assert.equal(expiryAt({ state: "expired", at: to + 3 * H }, to, end), to + 3 * H);
  assert.equal(expiryAt({ state: "renews", at: to + 3 * H }, to, end), null);
  assert.equal(expiryAt({ state: "expires", at: to + 13 * H }, to, end), null);
  assert.equal(expiryAt({ state: "expired", at: to - H }, to, end), null);
  assert.equal(expiryAt({ state: "key", at: null }, to, end), null);
  assert.equal(expiryAt(null, to, end), null);
  assert.equal(sparkWindows({}, to, [{ key: "5h" }], { state: "expires", at: to + 1 * H })["5h"].expiresAt, to + 1 * H);
});

// Operator, 2026-12-10: "it shouldn't be grok bot and grok as separate, it should stick to the sub-week and week windows for each, just
// more compact I think". The glance, card and dashboard each carry a GROUP table; every grouped key must be a long window, and the three agree.
test("the period-group table is the same on the glance, card and dashboard, and holds only week-class windows", async () => {
  const fs = await import("node:fs");
  const tables = ["glance.html", "card.html", "app.html"].map((f) => fs.readFileSync(new URL(f, import.meta.url), "utf8").match(/const GROUP = (\{[^\n]*\});/)?.[1]);
  assert.ok(tables[0], "glance has a GROUP table");
  assert.equal(tables[1], tables[0]);
  assert.equal(tables[2], tables[0]);
  const group = JSON.parse(tables[0].replace(/(\w+):/g, '"$1":'));
  assert.deepEqual(Object.keys(group), ["included", "bot"]);
  for (const [key, [period]] of Object.entries(group)) {
    assert.equal(windowClass(key, Date.now() + 3 * 86_400_000, Date.now()), "week");
    assert.equal(period, "week");
  }
});

// Operator, 2026-12-10: "plot on the graph very lightly an optimally efficient use curve, i.e. to use 100% in a given week".
test("pace: one even line per cycle, 100% left at its start to 0% at its reset, clipped to the span", () => {
  const to = 100 * H, next = to + 2 * H; // a 5h window 3 h in
  const w = sparkWindows({}, to, [{ key: "5h", resetsAt: next }]);
  // the span is 5 h past and 2.5 h future: the cycle began 3 h ago (100 at to-3h) and hits 0 at next; the cycle repeats both ways, adjoining
  // (operator, 2026-12-13, reversing 2026-12-10): the one before is clipped to the span, the one after runs to its end
  assert.deepEqual(w["5h"].pace, [[to - 5 * H, 40, to - 3 * H, 0], [to - 3 * H, 100, next, 0], [next, 100, to + 2.5 * H, 90]]);
  assert.equal(paceLeft(5 * H, next, to), 40);
});

test("pace: a week window shows the part of its cycle inside the 24 h span; unknown period or reset draws nothing", () => {
  const to = 1000 * H;
  const w = sparkWindows({}, to, [{ key: "week", resetsAt: to + 84 * H }, { key: "mystery", resetsAt: to + 3 * H }]);
  assert.equal(w.week.pace.length, 1);
  const [t0, v0, t1, v1] = w.week.pace[0];
  assert.equal(t0, to - 24 * H); assert.equal(v0, 100 * (84 + 24) / 168);
  assert.equal(t1, to + 12 * H); assert.equal(v1, 100 * (84 - 12) / 168);
  assert.deepEqual(w.mystery.pace, []);
  assert.deepEqual(sparkWindows({}, to, [{ key: "week" }]).week.pace, []);
  assert.equal(paceLeft(null, to + H, to), null);
  assert.equal(paceLeft(7 * 24 * H, null, to), null);
});

test("pace: Grok's pools pace over a week; a past reset closes its own cycle (the sawtooth); a stop cuts a short window at the week reset", () => {
  assert.equal(paceMs("included"), 7 * 24 * H);
  assert.equal(paceMs("bot"), 7 * 24 * H);
  assert.equal(paceMs("5h"), 5 * H);
  assert.equal(paceMs("other"), null);
  const D = 24 * H;
  assert.deepEqual(paceSegments(7 * D, [10 * D, 17 * D], 8 * D, 20 * D), [[8 * D, (100 * 2) / 7, 10 * D, 0], [10 * D, 100, 17 * D, 0]]);
  assert.deepEqual(paceSegments(5 * H, [10 * H], 0, 20 * H, 8 * H), [[5 * H, 100, 8 * H, 40]]);
  assert.deepEqual(paceSegments(null, [10], 0, 20), []);
});

test("pace: ends close the current cycle and every one that starts before the span ends", () => {
  assert.deepEqual(paceEnds(10, 5, 0, 12), [10, 15]);
  assert.deepEqual(paceEnds(10, 5, 0, 8), [10]);
  assert.deepEqual(paceEnds(10, 5, 11, 20), []);
  assert.deepEqual(paceEnds(10, null, 0, 20), []);
});

// Operator, 2026-12-10: the pace must reach 0 exactly where a reset marker is drawn. Both come from pastResets.
test("pastResets: jittery near-duplicate resetsAt samples are one reset, and the pace ends equal the marker resets", () => {
  const M = 60_000, r = 10 * H;
  // 5h window: the same reset reported as r-1min, r, r+20s on successive samples, then the next cycle's value (a stale r is dropped).
  const seg = [[r - 3 * H, 50, r - M], [r - 2 * H, 40, r], [r - H, 30, r + 20_000], [r - 1000, 20, r + 20_000], [r + 2 * H, 90, r + 5 * H + M], [r + 3 * H, 80, r + 5 * H]];
  const marks = pastResets([seg], r - 5 * H, r + 3 * H);
  assert.deepEqual(marks, [r + 20_000]);
  const ends = [...marks, ...paceEnds(r + 5 * H, 5 * H, r + 3 * H, r + 6 * H)];
  const pace = paceSegments(5 * H, ends, r - 5 * H, r + 6 * H);
  // every cycle that closes inside the view closes at a drawn marker (or the coming reset), at 0% left, same ms
  assert.equal(pace.length, 3);
  assert.equal(pace[0][2], r + 20_000);
  assert.equal(pace[0][3], 0);
  assert.equal(pace[1][2], r + 5 * H);
  // A262: 5h remaining jump at J is that cycle's 0% x; 5h falling + jitter is not a false refill.
  const J = 12 * H;
  const jump = [[10 * H, 80, 15 * H], [11 * H, 95, 15 * H], [J, 0, 17 * H], [13 * H, 8, 17 * H]];
  assert.deepEqual(pastResets([jump], 0, 14 * H), [J], "A262 5h remaining jump is the refill");
  const fivePace = paceSegments(5 * H, [...pastResets([jump], 0, 14 * H), ...paceEnds(17 * H, 5 * H, 14 * H, 18 * H)], 9 * H, 18 * H);
  assert.equal(fivePace.find((sg) => sg[2] === J)?.[3], 0, "A262 0% x is J");
  const fall5 = [], n5 = r + 8 * H;
  for (let i = 0, t = r + 3 * H; t <= r + 6 * H; t += 20 * M, i++) {
    fall5.push([t, 10 + i * 2, n5 + (i % 3 === 0 ? 15 : i % 3 === 1 ? -12 : 2) * M]);
  }
  assert.deepEqual(pastResets([fall5], r + 3 * H, r + 6 * H), [], "A262 5h falling + jitter is not a refill");
});

test("pastResets: bounds, order and separate clusters", () => {
  const seg = [[5 * H - 2, 1, 5 * H], [5 * H - 1, 1, 5 * H + 3 * 60_000], [12 * H - 1, 1, 12 * H], [13 * H, 1, 40 * H]];
  assert.deepEqual(pastResets([seg], 0, 20 * H), [5 * H + 3 * 60_000, 12 * H]);
  assert.deepEqual(pastResets([seg], 6 * H, 20 * H), [12 * H]);
  assert.deepEqual(pastResets([[[0, 1, null]]], 0, 20 * H), []);
});

// Operator, 2026-12-10 22:56 said a short window draws nothing past its known next reset; operator, 2026-12-13 reversed it: "they should sync up and repeat".
// futureResets/paceEnds still do not project a short window by themselves (project = false); shortCycles repeats it.
test("short windows repeat every period from the known reset (shortCycles); week windows still project", () => {
  const to = 100 * H, end = to + 12 * H;
  assert.deepEqual(futureResets(to + 4 * H, 5 * H, to, end, false), [to + 4 * H]);
  assert.deepEqual(futureResets(to + 4 * H, 5 * H, to, end), [to + 4 * H, to + 9 * H]);
  assert.deepEqual(paceEnds(to + 4 * H, 5 * H, to, end, false), [to + 4 * H]);
  const w = sparkWindows({ "5h": [[[to - H, 2]]] }, to, [{ key: "5h", resetsAt: to + 2 * H }]);
  assert.deepEqual(w["5h"].resets, [to + 2 * H, to + 7 * H].filter((t) => t <= to + 2.5 * H));
  assert.equal(w["5h"].pace.at(-2)[2], to + 2 * H);
  const D = 24 * H, wk = sparkWindows({ week: [[[to - H, 2]]] }, to, [{ key: "week", resetsAt: to + 2 * D }]);
  assert.ok(wk.week.pace.length >= 1);
  assert.ok(futureResets(to + 2 * D, 7 * D, to, to + 20 * D).length >= 2);
});

test("pastResets: an idle window's rolling resetsAt (sample time + 5 h) is never a reset", () => {
  const M = 60_000, seg = [];
  for (let t = 10 * H; t <= 16 * H; t += 5 * M) seg.push([t, 0, t + 5 * H]);
  assert.deepEqual(pastResets([seg], 0, 16 * H), []);
  // a window that really reset: its value is stable, then moves on
  const real = [[10 * H, 5, 12 * H], [11 * H, 8, 12 * H], [12 * H + 5 * M, 0, 17 * H]];
  assert.deepEqual(pastResets([real], 0, 14 * H), [12 * H]);
  // A260: week-class remaining 100% → ~12% over 6 d, resetsAt jitter in and out of 10 min, no jump toward 100%.
  const D = 24 * H, from = 0, now = 6 * D, monday = 8 * D;
  const spent = [], left = [];
  for (let i = 0, t = from; t <= now; t += 3 * H, i++) {
    const used = (88 * t) / now;
    const jit = (i % 3 === 0 ? 15 : i % 3 === 1 ? -12 : 2) * M;
    spent.push([t, used, monday + jit]);
    left.push([t, 100 - used, monday + jit]);
  }
  assert.deepEqual(pastResets([spent], from, now), [], "A260 used%: spend + jitter is not a remaining refill");
  assert.deepEqual(pastResets([left], from, now), [], "A260 left%: drawChart segs are remaining, same rule");
  const ends = [...pastResets([spent], from, now), ...paceEnds(monday, 7 * D, now, now + 3.5 * D, true)];
  const pace = paceSegments(7 * D, ends, from, now + 3.5 * D);
  assert.ok(pace.every((sg) => sg[2] !== now && sg[0] !== now), "A260 not 0% at now / not 100% at now");
  assert.equal(pace[0][2], monday, "A260 0% x is live next resetsAt");
  assert.equal(pace[0][3], 0);
});

test("pastResets: a window that reset before its announced time, across a sampling gap, resets when the new value was seen", () => {
  const D = 24 * H, ann = 7 * D, seen = 4 * D;
  // A261: announced Mon 14 Dec 10:12 (day 7); remaining jumped toward 100% Fri 11 Dec 16:47 (day 4, used 25→0), not because |Δ| ≥ 1 either way.
  const segs = [[[0, 10, ann], [3 * D, 25, ann]], [[seen, 0, 11 * D], [5 * D, 4, 11 * D]]];
  assert.deepEqual(pastResets(segs, 0, 8 * D), [seen], "the reset is day 4, not the stale day 7");
  // same thing inside one segment
  assert.deepEqual(pastResets([segs.flat()], 0, 8 * D), [seen]);
  const left = segs.map((seg) => seg.map(([t, u, at]) => [t, 100 - u, at]));
  assert.deepEqual(pastResets(left, 0, 8 * D), [seen], "A261 left% remaining jump is still seen");
});

// R13 and the repeating cycles (operator, 2026-12-13).
test("shortCycles: ends every period across the range, anchored on the known reset, adjoining wedges", () => {
  const from = 0, end = 24 * H, next = 5 * H;
  const { ends, resets } = shortCycles([next], [], 5 * H, from, end);
  assert.deepEqual(ends, [5 * H, 10 * H, 15 * H, 20 * H, 25 * H]);
  assert.deepEqual(resets, ends);
  const segs = paceSegments(5 * H, ends, from, end);
  assert.equal(segs.length, 5);
  segs.slice(1).forEach((sg, i) => { assert.equal(sg[0], segs[i][2]); assert.equal(sg[1], 100); });
  assert.deepEqual(segs.at(-1), [20 * H, 100, 24 * H, 20]);
  // a past known reset anchors the cycles back to the start
  assert.deepEqual(shortCycles([7 * H], [], 5 * H, 0, 12 * H).ends, [2 * H, 7 * H, 12 * H]);
});

test("shortCycles: none past a week reset, and a fresh cycle starts at it", () => {
  const W = 8 * H, { ends, resets } = shortCycles([5 * H], [W], 5 * H, 0, 24 * H);
  // 5h cycles: 5 (real), then 10 crosses the week reset at 8 (cut: an end, not a reset), then fresh from 8: 13, 18, 23, 28
  assert.deepEqual(ends, [5 * H, 10 * H, 13 * H, 18 * H, 23 * H, 28 * H]);
  assert.deepEqual(resets, [5 * H, 13 * H, 18 * H, 23 * H, 28 * H]);
  const segs = paceSegments(5 * H, ends, 0, 24 * H, [W]);
  assert.deepEqual(segs[1], [5 * H, 100, 8 * H, 40]); // cut at the week reset, not run to 0
  assert.deepEqual(segs[2], [8 * H, 100, 13 * H, 0]); // the week reset starts a fresh cycle
  assert.ok(segs.every((sg, i) => i === 0 || sg[0] >= segs[i - 1][2]));
});

test("capShortSeries: a 5h sample is drawn at 0 while the nearest earlier week sample is at 0", () => {
  const week = [[[0, 50], [10, 0], [20, 0.4], [30, 30]]];
  const five = [[[5, 100, "r"], [10, 100], [15, 60], [25, 100], [31, 100], [40, 70]]];
  assert.deepEqual(capShortSeries(five, week), [[[5, 100, "r"], [10, 0], [15, 0], [25, 0], [31, 100], [40, 70]]]);
  assert.deepEqual(capShortSeries(five, []), five);
  assert.deepEqual(capShortSeries([[[5, 100]]], [[[6, 0]]]), [[[5, 100]]]); // the week sample is later: no cap
});

test("sparkWindows draws the 5h line at 0 while the week was used up", () => {
  const to = 100 * H;
  const hist = { "5h": [[[to - 2 * H, 0], [to - H, 0]]], week: [[[to - 2 * H, 100], [to - H, 100]]] };
  const w = sparkWindows(hist, to, [{ key: "5h", resetsAt: to + 3 * H }, { key: "week", resetsAt: to + 60 * H }]);
  assert.deepEqual(w["5h"].segs[0].map((p) => p[1]), [0, 0]);
  assert.ok(w["5h"].pace.length >= 2);
});

test("R13: while the week is used up, a short window's faint 100% line starts at the week reset, not its own", () => {
  const H = 3_600_000, to = 1_000 * H;
  const hist = { "5h": [[[to - H, 0]]], week: [[[to - H, 100]]] };
  // the card's 5h sparkline looks 2.5 h ahead: its own reset in 1 h, the week reset in 2 h
  const w = sparkWindows(hist, to, [{ key: "5h", resetsAt: to + H, left: 0, own: 100, capped: true }, { key: "week", resetsAt: to + 2 * H, left: 0 }]);
  assert.equal(w["5h"].fullAt, to + 2 * H);
  const far = sparkWindows(hist, to, [{ key: "5h", resetsAt: to + H, left: 0, own: 100, capped: true }, { key: "week", resetsAt: to + 30 * H, left: 0 }]);
  assert.equal(far["5h"].fullAt, null, "week reset out of range: no 100% line at all");
  const ok = sparkWindows(hist, to, [{ key: "5h", resetsAt: to + H, left: 100 }, { key: "week", resetsAt: to + 2 * H, left: 40 }]);
  assert.equal(ok["5h"].fullAt, to + H, "week not used up: full again at its own reset");
});

test("shortCycles never runs away: ISO-string resets (as history stores them) are read as times; junk is dropped (2026-12-13 crash)", () => {
  const H = 3_600_000, to = Date.parse("2026-12-13T18:00:00Z");
  const hist = { "5h": [[[to - H, 0, new Date(to - 0.5 * H).toISOString()], [to - 1000, 0, new Date(to + 4 * H).toISOString()]]], week: [[[to - H, 100, new Date(to + 100 * H).toISOString()]]] };
  const wins = [{ key: "5h", resetsAt: new Date(to + 4 * H).toISOString(), left: 0, own: 100, capped: true }, { key: "week", resetsAt: new Date(to + 100 * H).toISOString(), left: 0 }];
  const out = sparkWindows(hist, to, wins);
  assert.ok(out["5h"].pace.length < 50, "a handful of cycles, not a runaway");
  assert.ok(out["5h"].pace.every(([a, , b]) => Number.isFinite(a) && Number.isFinite(b)), "numbers, never strings");
  assert.deepEqual(shortCycles(["junk", null, undefined], [NaN], 5 * H, to - 5 * H, to + 3 * H), { ends: [], resets: [] });
  assert.deepEqual(shortCycles([to], [], 0, to - H, to + H), { ends: [], resets: [] }, "no period: nothing");
});

test("R13a: a 5h window bound to a used-up week draws none of its own resets before the week's", () => {
  const to = Date.parse("2026-12-15T19:04:00Z"), week = to + 52 * 3_600_000;
  const wins = [{ key: "week", left: 0, resetsAt: week }, { key: "5h", left: 0, resetsAt: week, ownResetsAt: to + 2 * 3_600_000, weekBound: true }];
  const H = 3_600_000; // a past 5h reset 3 h ago, so the cycle would project another 2 h ahead
  const hist = { "5h": [[[to - 6 * H, 90], [to - 3.2 * H, 100], [to - 3 * H, 0], [to - 2 * H, 60], [to - H, 100], [to, 100]]], week: [[[to - 6 * H, 95], [to, 100]]] };
  const s = sparkWindows(hist, to, wins)["5h"];
  assert.ok(s.resets.every((t) => t >= week), `resets ${s.resets.map((t) => new Date(t).toISOString())}`);
});

test("SHORT-USE: a week-only login's week used % over the last 5 h as points, from the value in force 5 h ago to now; a reset is not use", async () => {
  const { shortUse } = await import("./sparkspan.mjs");
  const to = Date.parse("2026-12-16T12:00:00Z"), H = 3600e3;
  const week = [{ key: "included", resetsAt: new Date(to + 60 * H).toISOString() }];
  const hist = { included: [[[to - 6 * H, 10], [to - 4.9 * H, 12], [to - 2 * H, 20], [to - 1 * H, 5], [to - 0.1 * H, 9]]] };
  const r = shortUse(hist, week, to);
  assert.deepEqual(r.points.map((p) => p[1]), [10, 12, 20, 5, 9, 9]);
  assert.deepEqual([r.points[0][0], r.points.at(-1)[0]], [to - 5 * H, to]);
  assert.equal(r.rise, 2 + 8 + 4); // 10->12, 12->20, 20->5 is a reset (not use), 5->9
  assert.equal(shortUse(hist, [...week, { key: "5h", resetsAt: new Date(to + 2 * H).toISOString() }], to), null); // a real short window: none
  assert.equal(shortUse({}, week, to), null);
});
