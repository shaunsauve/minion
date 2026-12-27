import test from "node:test";
import assert from "node:assert/strict";
import { usageSection } from "./usagecard.mjs";

const rows = [{ id: "a1", name: "Claude work", windows: [{ key: "5h", left: 72, level: "ok", resetsAt: 1 }, { key: "week", left: 140, level: "ok" }, { key: "bad", left: NaN }] }, { id: "a2", name: "Empty", windows: [] }];
test("usage section: the named account's windows, clamped, bad ones dropped", () => {
  assert.deepEqual(usageSection("a1", rows), { name: "Claude work", windows: [{ key: "5h", left: 72, level: "ok" }, { key: "week", left: 100, level: "ok" }] });
});
test("usage section: unknown account, no windows, or no id gives nothing", () => {
  assert.equal(usageSection("zz", rows), null);
  assert.equal(usageSection("a2", rows), null);
  assert.equal(usageSection(undefined, rows), null);
  assert.equal(usageSection("a1", undefined), null);
});
