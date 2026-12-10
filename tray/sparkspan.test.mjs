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
