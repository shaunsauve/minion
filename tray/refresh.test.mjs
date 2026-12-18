// NO-FOLD: pure-contract — hidden→shown is a full round; send on glanceShown, not isVisible. No Electron.
import assert from "node:assert/strict";
import test from "node:test";
import { createRefresher, shouldSendGlance } from "./refresh.mjs";

const AGENTS = [
  { id: "a", provider: "claude", name: "A" },
  { id: "b", provider: "grok", name: "B" },
];

function counting(calls) {
  return {
    claude: async (_c, account) => { calls.push(account.id); return { ok: true, line: "c" }; },
    grok: async (_c, account) => { calls.push(account.id); return { ok: true, line: "g" }; },
  };
}

function snapshotFor(agents) {
  return async ({ fetchers }) => {
    const rows = [];
    for (const account of agents) {
      const usage = await fetchers[account.provider]({}, account);
      rows.push({ id: account.id, provider: account.provider, name: account.name, ok: usage.ok, line: usage.line });
    }
    return rows;
  };
}

function make(calls, now) {
  return createRefresher({ snapshot: snapshotFor(AGENTS), fetchers: counting(calls), now });
}

// Drain the chain without starting a full round (held agents are not due).
const drain = (r) => r.refresh(false);

test("A258 hidden→shown is a full round; already-shown clicks stay stale-gated", async () => {
  let t = 0;
  const calls = [];
  const r = make(calls, () => t);

  await r.refresh(true);
  assert.deepEqual([...calls].sort(), ["a", "b"], "t=0 full: one call per agent");

  t = 1_000;
  r.click();
  await drain(r);
  assert.deepEqual([...calls].sort(), ["a", "b"], "t=1s click while already shown adds 0");

  const n = calls.length;
  r.openFromHidden();
  await drain(r);
  const added = calls.slice(n).sort();
  assert.deepEqual(added, ["a", "b"], "t=1s openFromHidden adds 1 call per agent");

  const two = [];
  t = 0;
  const r2 = make(two, () => t);
  await r2.refresh(true);
  two.length = 0;
  t = 1_000;
  r2.click();
  t = 2_000;
  r2.click();
  await drain(r2);
  const per = Object.groupBy(two, (id) => id);
  for (const id of ["a", "b"]) assert.ok((per[id]?.length ?? 0) <= 1, `two already-shown clicks: ≤1 for ${id}, got ${per[id]?.length ?? 0}`);

  const once = [];
  t = 0;
  const r3 = make(once, () => t);
  await r3.refresh(true);
  once.length = 0;
  t = 1_000;
  r3.openFromHidden();
  r3.click();
  await drain(r3);
  assert.deepEqual([...once].sort(), ["a", "b"], "openFromHidden then invoke click is one full, not two");
});

test("A259 shouldSendGlance uses shown, not visible", () => {
  assert.equal(shouldSendGlance({ shown: true, destroyed: false, visible: false }), true);
  assert.equal(shouldSendGlance({ shown: false, destroyed: false, visible: true }), false);
  assert.equal(shouldSendGlance({ shown: true, destroyed: true }), false);
  assert.equal(shouldSendGlance({ shown: false, destroyed: true, visible: true }), false);
});
