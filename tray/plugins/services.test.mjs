// E51-A spec (b): services between plugins and the usage permission, driven with fake processes and a fake clock (host.test.mjs's pattern).
import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createPluginHost } from "./host.mjs";
import { makeClock, makeTree, makeWorld, pkg } from "./testkit.mjs";

const shimPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "shim.mjs");
const settle = () => new Promise((r) => setImmediate(r));

async function setup(services = {}) {
  const clock = makeClock(), world = makeWorld();
  const tree = makeTree({
    prov: pkg("prov", { contributes: { services: [{ name: "activity.now", timeout: 2000 }] } }),
    caller: pkg("caller", { permissions: { services: ["activity.now"], usage: "read" } }),
    nope: pkg("nope", {}),
  });
  const host = createPluginHost({ ...tree, shimPath, fork: world.fork, now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, services: { log() {}, ...services } });
  await host.start();
  const start = async (id) => { await host.enable(id, { consent: true }); await host.activate(id, "onStartup"); await settle(); return world.procs.at(-1); };
  return { host, clock, start };
}

test("services.call: no provider answers null at once, never a throw; a plugin without the permission is refused", async () => {
  const { host, start } = await setup();
  const caller = await start("caller");
  assert.equal(await caller.plugin.call("services.call", { name: "activity.now", args: null }), null, "absent provider");
  const nope = await start("nope");
  await assert.rejects(nope.plugin.call("services.call", { name: "activity.now" }), /permission denied: services/);
  await host.stop();
});

test("services.call: a provider answers; a silent one is null at exactly 2 s; an error, a non-object, an oversized answer and a turned-off provider are null", async () => {
  const { host, clock, start } = await setup();
  const prov = await start("prov");
  const caller = await start("caller");
  await assert.rejects(prov.plugin.call("reg", { type: "service", key: "other.thing", regId: 1 }), /permission denied: services/, "only a declared service can be answered");
  await prov.plugin.call("reg", { type: "service", key: "activity.now", regId: 2 });
  const ask = () => caller.plugin.call("services.call", { name: "activity.now" });
  prov.onRequest = (m) => (m === "service" ? { agents: [] } : null);
  assert.deepEqual(await ask(), { agents: [] });
  prov.onRequest = () => new Promise(() => {});
  let verdict = "pending";
  ask().then((r) => { verdict = r; });
  await clock.advance(1999);
  assert.equal(verdict, "pending");
  await clock.advance(1);
  assert.equal(verdict, null, "timeout is null");
  prov.onRequest = () => { throw new Error("boom"); };
  assert.equal(await ask(), null, "error is null");
  prov.onRequest = () => [1];
  assert.equal(await ask(), null, "not an object is null");
  prov.onRequest = () => ({ big: "x".repeat(300 * 1024) });
  assert.equal(await ask(), null, "over 256 KB is null");
  await host.disable("prov");
  assert.equal(await ask(), null, "provider turned off");
  await host.stop();
});

test("usage: usage.get needs usage:read; usage.changed reaches only subscribed plugins that hold it", async () => {
  const snap = { asOf: 1, accounts: [] };
  const { host, start } = await setup({ usage: () => snap });
  const caller = await start("caller");
  const nope = await start("nope");
  assert.deepEqual(await caller.plugin.call("usage.get"), snap);
  await assert.rejects(nope.plugin.call("usage.get"), /permission denied: usage/);
  await caller.plugin.call("reg", { type: "on", key: "usage.changed", regId: 9 });
  await nope.plugin.call("reg", { type: "on", key: "usage.changed", regId: 9 });
  const heard = [];
  for (const [name, p] of [["caller", caller], ["nope", nope]]) { const fn = p.toPlugin; p.toPlugin = (m) => { if (m?.k === "evt") heard.push([name, m.n]); fn(m); }; }
  host.usageChanged(snap);
  await settle();
  assert.deepEqual(heard, [["caller", "usage.changed"]]);
  await host.stop();
});
