import { test } from "node:test";
import assert from "node:assert/strict";
import { sparkSpanMs, sparkFutureMs, sparkWindows, windowClass, resetPlan, expiryAt } from "./sparkspan.mjs";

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
  assert.deepEqual(w["5h"], { from: to - 5 * H, to: to + 2.5 * H, now: to, segs: [[[to - 4 * H, 80], [to - 1 * H, 70]]], cls: "short", resets: [], weekAt: null, fullAt: null, expiresAt: null });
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
  for (const k of ["5h", "included", "bot", "chat auto", "chat heavy", "x week"]) assert.equal(windowClass(k), "short", k);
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

test("a Grok-like card: included and bot are short windows with their own colour class and resets", () => {
  const to = 100 * H;
  const w = sparkWindows({}, to, [{ key: "included", resetsAt: to + 3 * H }, { key: "bot", resetsAt: to + 20 * H }]);
  assert.equal(w.included.cls, "short");
  assert.equal(w.bot.cls, "short");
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
