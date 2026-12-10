import { test } from "node:test";
import assert from "node:assert/strict";
import { sparkSpanMs, sparkWindows } from "./sparkspan.mjs";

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
  assert.deepEqual(w["5h"], { from: to - 5 * H, to, segs: [[[to - 4 * H, 80], [to - 1 * H, 70]]] });
  assert.equal(w.week.from, to - 24 * H);
  assert.equal(w.week.segs[0].length, 3);
});

test("a segment wholly outside the span is dropped", () => {
  const to = 100 * H;
  const w = sparkWindows({ "5h": [[[to - 9 * H, 5]], [[to - 1 * H, 5]]] }, to);
  assert.equal(w["5h"].segs.length, 1);
});
