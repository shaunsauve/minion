// PLUG-4 (docs/specs/minion-plugins.md "Plugin: browser", spec tests (d) and (g)): the real plugin, in a forked node child through shim.mjs, wired to
// the real hub records.mjs exactly as main.mjs wires them. Records go in through records.write as the native host would send them.
import assert from "node:assert/strict";
import child_process from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createRecords } from "../../hub/records.mjs";
import { createPluginHost } from "../host.mjs";
import { nodeFork } from "../launch.mjs";
import { makeTree } from "../testkit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const A = "a".repeat(26), B = "b".repeat(26);
const tab = (i, over = {}) => ({ host: "claude.ai", path: `/chat/${i}`, title: `Chat ${i}`, active: i === 0, ...over });
const until = async (fn, what) => { for (let i = 0; i < 300; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 20)); } assert.fail(`timed out waiting for ${what}`); };

test("browser plugin end to end: two profiles, hub reads of tabs answered by the plugin, empty and refused when it is disabled (BR1, BR7, P12)", async () => {
  const tree = makeTree();
  const hubDir = fs.mkdtempSync(path.join(os.tmpdir(), "minion-hub-"));
  let host;
  // Only this plugin: a bundled dir holding a copy of it, so agents/scheduler do not start here.
  const onlyBrowser = fs.mkdtempSync(path.join(os.tmpdir(), "minion-bundled-"));
  fs.cpSync(here, path.join(onlyBrowser, "browser"), { recursive: true }); // a copy: discovery refuses symlinked plugin folders
  fs.copyFileSync(path.join(here, "..", "tmux.mjs"), path.join(onlyBrowser, "tmux.mjs")); // the plugin imports the shared tmux helpers from the bundled folder
  const records = createRecords({ dir: hubDir, onPluginRecord: (id, k, s) => host.onRecord(id, k, s), pluginAnswer: (id, k, a) => host.answer(id, k, a) });
  host = createPluginHost({
    bundledDir: onlyBrowser, userDir: tree.userDir, dataRoot: tree.dataRoot, stateFile: tree.stateFile, shimPath: path.join(here, "..", "shim.mjs"),
    fork: nodeFork(child_process), timing: { pingMs: 5000, callMs: 3000, startMs: 8000, stopMs: 1000 },
    services: { registerKind: (k, id) => records.registerKind(k, id), unregisterKind: (k, id) => records.unregisterKind(k, id) },
  });
  const me = () => host.list().find((p) => p.id === "browser");
  const refused = (fn, re) => assert.throws(fn, (e) => e.refusal && re.test(e.message));
  try {
    await host.start();
    assert.equal(me().enabled, true, "on by default, consent recorded as part of Minion");
    assert.deepEqual(me().permissions, ["Run these programs if installed: tmux", "See which programs are running (ps and lsof)", "Read your projects list", "Read your logins (names and folders, never keys)", "Open web pages in your browsers when an agent asks", "Let agents you hand a browser window to read and act in that window's tabs"], "asks to open tabs (E50), to drive a handed-over window (E80 S3a) and, for the side panel (E80 S1), to run tmux and (E80 S2) read projects and logins; shown at consent");
    await until(() => me().status === "running", "the plugin to start");
    // Other bundled plugins (agents, scheduler) share bundledDir; look only at this one's section.
    host.setShowInPopover("browser", true); // sections() lists only plugins the operator opted into the popover
    const mine = () => host.sections().filter((x) => x.plugin === "browser");
    await until(() => mine().length === 1, "the glance section");
    assert.deepEqual(mine()[0].rows, [{ label: "No browser reporting", value: "install the extension" }]);

    const sub = (id) => `profile:${id}`;
    records.write("ext:chrome", { kind: "browser.tabs", subj: sub(A), p: { tabs: [tab(0), tab(1)] } });
    records.write("ext:chrome", { kind: "browser.tabs", subj: sub(B), p: { tabs: [tab(2, { host: "grok.com", path: "/" })] } });
    records.write("ext:chrome", { kind: "browser.signin", subj: sub(A), p: { host: "claude.ai", signedIn: true } });
    await until(async () => ((await records.answer({ kind: "tabs" })) ?? []).length === 2, "both profiles");

    // MCP `records {kind:"tabs"}` is the plugin's answer: one record per profile, label included, nothing from hub files.
    const rows = await records.answer({ kind: "tabs" });
    assert.deepEqual(rows.map((r) => [r.src, r.kind, r.untrusted, r.p.label, r.p.tabs.length]).sort(), [
      ["plugin:browser", "browser.tabs", true, "Chrome profile 1", 2], ["plugin:browser", "browser.tabs", true, "Chrome profile 2", 1],
    ]);
    assert.deepEqual(rows.map((r) => r.subj).sort(), [sub(A), sub(B)]);
    const signin = await records.answer({ kind: "browser.signin" });
    assert.deepEqual(signin.map((r) => [r.subj, r.p.sites.map((s) => s.signedIn)]), [[sub(A), [true]]]);
    assert.deepEqual(fs.readdirSync(hubDir), [], "the hub wrote no file for browser kinds");

    // The page's calls: rename sticks and shows in the next read and the glance.
    const v = await host.callPlugin("browser", "rename", [{ browser: "chrome", id: A, label: "Work" }]);
    assert.equal(v.browsers[0].profiles[0].label, "Work");
    await until(() => mine()[0]?.rows.some((r) => r.label === "Chrome · Work"), "the glance to follow the label");
    assert.equal((await records.answer({ kind: "tabs" })).find((r) => r.subj === sub(A)).p.label, "Work");

    // Refusals: the hub's checks run first, and nothing reaches the plugin.
    refused(() => records.write("ext:chrome", { kind: "browser.tabs", subj: sub(A), p: { tabs: [tab(0, { title: "jane@example.com" })] } }), /email/);
    refused(() => records.write("ext:chrome", { kind: "browser.tabs", subj: sub(A), p: { tabs: [tab(0, { title: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc" })] } }), /credential/);
    refused(() => records.write("ext:chrome", { kind: "browser.signin", subj: sub(A), p: { host: "claude.ai", signedIn: true, cookie: "a=b" } }), /credential/);
    refused(() => records.write("ext:chrome", { kind: "browser.signin", subj: sub(A), p: { host: "claude.ai", signedIn: true, name: "jane@example.com" } }), /email/);
    refused(() => records.write("ext:chrome", { kind: "tabs", subj: "browser:chrome", p: { tabs: [] } }), /kind/);
    // A record that passes the hub but is not the plugin's shape is dropped by the plugin and changes nothing.
    records.write("ext:chrome", { kind: "browser.tabs", subj: sub(A), p: { tabs: [tab(0, { path: "/c?q=1" })] } });
    records.write("ext:chrome", { kind: "browser.signin", subj: sub(A), p: { host: "claude.ai", signedIn: false } });
    await until(async () => (await records.answer({ kind: "browser.signin" }))[0].p.sites[0].signedIn === false, "the good sign-in record");
    assert.equal((await records.answer({ kind: "tabs" })).find((r) => r.subj === sub(A)).p.tabs.length, 2, "the bad snapshot did not replace the good one");

    // Only its own data folder is touched (P6, spec test (g)).
    assert.deepEqual(fs.readdirSync(tree.dataRoot), ["browser"]);

    await host.disable("browser");
    assert.equal(await records.answer({ kind: "tabs" }), null, "the plugin is off: the hub has nothing to ask");
    assert.deepEqual(records.query({ kind: "tabs" }), [], "and its own files hold no tabs");
    refused(() => records.write("ext:chrome", { kind: "browser.tabs", subj: sub(A), p: { tabs: [] } }), /no plugin takes browser\.tabs/);
    assert.deepEqual(mine(), []);

    await host.enable("browser", { consent: true });
    await until(() => me().status === "running", "the restart");
    await until(async () => ((await records.answer({ kind: "tabs" })) ?? []).length === 2, "its data to come back");
  } finally {
    await host.stop();
  }
});
