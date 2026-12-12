import { test } from "node:test";
import assert from "node:assert/strict";
import { createHoverCard } from "./hovercard.mjs";

const tick = (ms) => new Promise((r) => setTimeout(r, ms));

function rig(over = {}) {
  const log = [];
  let visible = true;
  const deps = {
    glanceVisible: () => visible,
    payload: async (id) => ({ id }),
    measure: async () => 100,
    show: (p, h, top) => log.push(["show", p.id, h, top]),
    hide: () => log.push(["hide"]),
    ...over,
  };
  return { hc: createHoverCard(deps, { closeMs: 20, measureMs: 30 }), log, setVisible: (v) => { visible = v; } };
}

test("hide, reopen, hover shows the card again", async () => {
  const { hc, log } = rig();
  await hc.hover("a", 5);
  hc.hide();
  await hc.hover("a", 5);
  assert.deepEqual(log.filter((l) => l[0] === "show").length, 2);
});

test("a page that never answers a measure (hidden rAF) still shows after the limit", async () => {
  let calls = 0;
  const { hc, log } = rig({ measure: () => (++calls === 1 ? Promise.resolve(80) : new Promise(() => {})) });
  await hc.hover("a", 0);
  hc.hide();
  await hc.hover("a", 0);
  await hc.hover("a", 0);
  assert.equal(log.filter((l) => l[0] === "show").length, 3);
});

test("a hover begun before a hide cannot show after it", async () => {
  let release;
  const { hc, log } = rig({ payload: (id) => new Promise((r) => { release = () => r({ id }); }) });
  const pending = hc.hover("a", 0);
  hc.hide();
  release();
  await pending;
  assert.equal(log.filter((l) => l[0] === "show").length, 0);
});

test("a stale pointer-inside does not survive a hide, so the card still closes", async () => {
  const { hc, log } = rig();
  await hc.hover("a", 0);
  hc.pointer(true);
  hc.hide();
  await hc.hover("b", 0);
  await hc.hover(null);
  await tick(50);
  assert.equal(log.filter((l) => l[0] === "hide").length, 2);
});

test("hover while the glance is hidden is ignored", async () => {
  const { hc, log, setVisible } = rig();
  setVisible(false);
  await hc.hover("a", 0);
  assert.equal(log.length, 0);
});
