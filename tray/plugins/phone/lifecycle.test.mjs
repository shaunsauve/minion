// PHONE lifecycle (CP1, CP2): Phone is off by default and nothing runs, so nothing listens; the consent sheet names the permissions in plain words and a version that
// adds one is off again; turning a listening plugin off, or its process dying, closes the port without any code of its own running (P5), and Phone's own stop closes it too.
import assert from "node:assert/strict";
import child_process from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createPluginHost } from "../host.mjs";
import { nodeFork } from "../launch.mjs";
import { readPlugin } from "../manifest.mjs";
import { makeTree, pkg } from "../testkit.mjs";
import { createPhone } from "./index.mjs";
import { fakeMinion, request } from "./testkit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const shimPath = path.join(here, "..", "shim.mjs");
const refused = (port) => new Promise((resolve) => { const s = net.connect({ host: "127.0.0.1", port }); s.once("connect", () => { s.destroy(); resolve(false); }); s.once("error", (e) => resolve(e.code === "ECONNREFUSED")); });
const until = async (fn, ms = 4000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 25)); } return false; };

test("Phone ships off: its manifest asks for usage, serve, the Activity service and notifications; the host starts no process for it until it is turned on (CP1, CP2)", async () => {
  const r = readPlugin(here, "phone");
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.manifest.defaultEnabled, false);
  assert.deepEqual(r.manifest.permissions, { usage: "read", serve: "lan", services: ["activity.now"], notify: true });
  const tree = makeTree();
  fs.cpSync(here, path.join(tree.bundledDir, "phone"), { recursive: true });
  const host = createPluginHost({ ...tree, shimPath, fork: () => assert.fail("a process was started for a plugin that is off"), services: { log() {} } });
  await host.start();
  const p = host.list().find((x) => x.id === "phone");
  assert.equal(p.enabled, false);
  assert.equal(p.status, "disabled");
  assert.deepEqual(p.permissions, ["Read your plan usage", "Ask Activity which agents are running", "Serve to phones you pair, on your network", "Show notifications"]);
  await assert.rejects(host.enable("phone"), /consent required/);
  await host.stop();
});

test("a listening plugin's port is closed when it is turned off and when its process dies, with no code of its own running (P5, CP1)", async () => {
  const tree = makeTree();
  const dir = path.join(tree.bundledDir, "lis");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(pkg("lis", { permissions: { serve: "lan" } })));
  // It ignores `stop`: only the host's kill can close its port.
  fs.writeFileSync(path.join(dir, "index.mjs"), 'import net from "node:net"; export default async (minion) => { const s = net.createServer((c) => c.end()); await new Promise((r) => s.listen(0, "127.0.0.1", r)); await minion.store.set("port", s.address().port); minion.on("stop", () => new Promise(() => {})); };\n');
  const host = createPluginHost({ ...tree, shimPath, fork: nodeFork(child_process), timing: { stopMs: 300, pingMs: 5000, callMs: 3000, startMs: 5000 }, services: { log() {} } });
  const portOf = () => { try { return JSON.parse(fs.readFileSync(path.join(tree.dataRoot, "lis", "store.json"), "utf8")).port; } catch { return null; } };
  try {
    await host.start();
    await host.enable("lis", { consent: true });
    assert.ok(await until(() => portOf()), "the plugin listens");
    const port = portOf();
    assert.equal(await refused(port), false, "on: the port accepts");
    await host.disable("lis");
    assert.equal(await refused(port), true, "off: connection refused");
    await host.enable("lis", { consent: true });
    assert.ok(await until(async () => portOf() !== port));
    const second = portOf();
    assert.equal(await refused(second), false);
    await host.stop();
    assert.equal(await refused(second), true, "quitting Minion ends it too");
  } finally { await host.stop(); }
});

test("Phone's own stop closes its port, and a request after it is refused", async () => {
  const m = fakeMinion({ usage: { asOf: 1, minion: "0.2.0", levels: { warn: 20, bad: 10 }, accounts: [] } });
  const phone = await createPhone(m, { pickPort: () => 0, host: "127.0.0.1" });
  const port = phone.port();
  assert.equal((await request({ port, path: "/v1/state", ca: phone.certPem })).status, 401);
  await m.fire("stop");
  assert.equal(await refused(port), true);
});

test("the real Phone plugin under the real shim: turned on it pairs a phone over the page's own calls and serves Usage from the host; turned off its port is refused", async () => {
  const tree = makeTree();
  fs.cpSync(here, path.join(tree.bundledDir, "phone"), { recursive: true });
  const idx = path.join(tree.bundledDir, "phone", "index.mjs");
  fs.writeFileSync(idx, fs.readFileSync(idx, "utf8").replace("await createPhone(minion);", 'await createPhone(minion, { host: "127.0.0.1", pickPort: () => 0 });'));
  const usage = { asOf: 1, minion: "0.2.0", levels: { warn: 20, bad: 10 }, accounts: [{ id: "k1", provider: "claude", name: "Evo", state: "fresh", windows: [{ window: "week", label: "week", left: 70, resetsAt: null, level: "ok", class: "week", paceLeft: null, pace: null }] }] };
  const notes = [];
  const host = createPluginHost({ ...tree, shimPath, fork: nodeFork(child_process), timing: { stopMs: 1000, pingMs: 5000, callMs: 5000, startMs: 8000 }, services: { log() {}, usage: () => usage, notify: (id, n) => notes.push(n) } });
  const store = () => { try { return JSON.parse(fs.readFileSync(path.join(tree.dataRoot, "phone", "store.json"), "utf8")); } catch { return {}; } };
  try {
    await host.start();
    await host.enable("phone", { consent: true });
    assert.ok(await until(() => store().port && host.list().find((p) => p.id === "phone").status === "running"), "the plugin listens and is running");
    const port = store().port;
    const ca = fs.readFileSync(path.join(tree.dataRoot, "phone", "cert.pem"), "utf8");
    const sheet = await host.callPlugin("phone", "pairOpen");
    const secret = /[?&]s=([A-Z2-7]+)/.exec(sheet.link)[1];
    assert.ok(sheet.rows.length === sheet.size && sheet.rows[0].length === sheet.size);
    const paired = await request({ port, method: "POST", path: "/v1/pair", body: { secret, name: "Pixel 9" }, ca });
    assert.equal(paired.status, 200, paired.text);
    const state = await request({ port, path: "/v1/state", token: paired.json.token, ca });
    assert.equal(state.json.usage.accounts[0].name, "Evo");
    assert.deepEqual(state.json.activity, { running: false }, "no Activity plugin here: off");
    assert.equal((await host.callPlugin("phone", "status")).devices[0].name, "Pixel 9");
    assert.ok(await until(() => notes.length === 1), "the Mac says a phone was paired");
    await host.disable("phone");
    assert.equal(await refused(port), true);
  } finally { await host.stop(); }
});
