// The account dashboard's "Plan left over time" chart keeps its future-third logic inline in app.html (one inline script, no imports);
// this lifts the marked block out and tests it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("./app.html", import.meta.url), "utf8");
const block = html.match(/\/\/ <chart-future>([\s\S]*?)\/\/ <\/chart-future>/)[1];
const { periodOf, futureOf, futureResets } = new Function(`${block}; return { periodOf, futureOf, futureResets };`)();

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
