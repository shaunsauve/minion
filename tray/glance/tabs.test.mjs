// NO-FOLD: pure-contract — the registry is a pure module with no runtime surface of its own.
import assert from "node:assert/strict";
import test from "node:test";
import { createTabs, tabRowVisible } from "./tabs.mjs";

test("usage lists first whatever the registration order; dispose removes; one entry hides the row", () => {
  const tabs = createTabs();
  let changes = 0;
  tabs.onChange(() => changes++);
  const dropA = tabs.register({ id: "a", title: "A", order: 10, kind: "rows", source: () => [{ label: "x" }], more: "a" });
  tabs.register({ id: "usage", title: "Usage", order: 0, kind: "usage" });
  const dropB = tabs.register({ id: "b", title: "B", order: 10, kind: "rows" });
  assert.deepEqual(tabs.list().map((t) => t.id), ["usage", "a", "b"], "order, then registration");
  assert.equal(tabs.list()[1].more, "a");
  assert.deepEqual(tabs.content("a"), [{ label: "x" }]);
  assert.equal(tabRowVisible(tabs.list()), true);
  dropA(); dropB(); dropB();
  assert.deepEqual(tabs.list().map((t) => t.id), ["usage"]);
  assert.equal(tabRowVisible(tabs.list()), false, "one entry: no tab row");
  assert.equal(tabRowVisible([]), false);
  assert.equal(changes, 5, "3 registers + 2 effective disposes");
  assert.throws(() => tabs.register({ id: "usage", title: "U" }), /already/);
  assert.throws(() => tabs.register({ id: "z", kind: "html" }), /kind/);
  tabs.register({ id: "bad", source: () => { throw new Error("x"); } });
  assert.equal(tabs.content("bad"), null);
});
