// NO-FOLD: pure-contract — the usage tab's wiring over injected fakes; it has no Electron surface of its own.
import assert from "node:assert/strict";
import test from "node:test";
import { createTabs } from "../glance/tabs.mjs";
import { createUsageTab } from "./glance-tab.mjs";

test("usage registers first on the shared contract and is the only sender of glance-rows", () => {
  const tabs = createTabs(), sent = [];
  let held = null, clicks = 0;
  const refresher = { rows: () => held, click: () => { clicks++; return held; } };
  const u = createUsageTab({ tabs, refresher, buildRows: (r) => r.map((x) => ({ ...x, built: true })), send: (c, p) => sent.push([c, p]) });
  tabs.register({ id: "plug", title: "P", order: 10 });
  assert.deepEqual(tabs.list().map((t) => [t.id, t.kind]), [["usage", "usage"], ["plug", "rows"]]);
  assert.equal(u.rows(), null);
  u.push();
  assert.deepEqual(sent, [], "nothing held, nothing sent");
  held = [{ id: "a" }];
  u.push();
  u.push([{ id: "b" }]);
  assert.deepEqual(sent, [["glance-rows", [{ id: "a", built: true }]], ["glance-rows", [{ id: "b", built: true }]]]);
  assert.deepEqual(tabs.content("usage"), [{ id: "a", built: true }]);
  assert.deepEqual(u.click(), [{ id: "a", built: true }]);
  assert.equal(clicks, 1);
});
