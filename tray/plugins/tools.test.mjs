// PLUG-TOOLS: minion.tools validation, the consent words, and the status and install runner (fake resolve and execFile; nothing is installed).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { describePermissions, readPlugin, validateManifest } from "./manifest.mjs";
import { createTools, lastLine } from "./tools.mjs";
import { makeTree, pkg } from "./testkit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const tool = (extra = {}) => ({ id: "tmux", name: "tmux", why: "Shows panes.", check: "tmux", install: { brew: "tmux" }, ...extra });
const verdict = (tools) => {
  const tree = makeTree({ xx: pkg("xx", { tools }) });
  return validateManifest(JSON.parse(fs.readFileSync(path.join(tree.bundledDir, "xx", "package.json"), "utf8")), "xx", path.join(tree.bundledDir, "xx"));
};

test("minion.tools: a good list is carried; each bad shape is refused with its reason", () => {
  const good = verdict([tool(), { id: "ext", name: "Ext", why: "x", install: { url: "https://example.com/x" } }, { id: "r", name: "R", why: "x", install: { reveal: "sub" } }]);
  assert.equal(good.ok, true, good.reason);
  assert.deepEqual(good.manifest.tools[0], tool());
  assert.deepEqual(verdict(undefined).manifest.tools, []);
  const bad = [
    ["seven tools", Array.from({ length: 7 }, (_, i) => tool({ id: "t" + i })), /at most 6/],
    ["six tools", Array.from({ length: 6 }, (_, i) => tool({ id: "t" + i })), null],
    ["bad id", [tool({ id: "Tmux!" })], /unique id/],
    ["duplicate id", [tool(), tool()], /unique id/],
    ["check with a space", [tool({ check: "tmux x" })], /bare program/],
    ["check with a slash", [tool({ check: "/bin/tmux" })], /bare program/],
    ["check starting with a dash", [tool({ check: "-v" })], /bare program/],
    ["two install kinds", [tool({ install: { brew: "tmux", url: "https://a.com" } })], /exactly one/],
    ["unknown install kind", [tool({ install: { cask: "x" } })], /exactly one/],
    ["brew flag", [tool({ install: { brew: "--HEAD" } })], /no tap or flag/],
    ["brew flag lowercase", [tool({ install: { brew: "--head" } })], /no tap or flag/],
    ["brew tap", [tool({ install: { brew: "a/b/c" } })], /no tap or flag/],
    ["url not https", [tool({ install: { url: "http://a.com" } })], /https/],
    ["url javascript", [tool({ install: { url: "javascript:alert(1)" } })], /https/],
    ["long name", [tool({ name: "x".repeat(41) })], /name is/],
    ["long why", [tool({ why: "x".repeat(121) })], /why is/],
    ["absolute reveal", [tool({ install: { reveal: "/etc" } })], /relative/],
    ["not a list", { id: "tmux" }, /list/],
  ];
  for (const [why, tools, re] of bad) {
    const v = verdict(tools);
    if (re) { assert.equal(v.ok, false, why); assert.match(v.reason, re, why); } else assert.equal(v.ok, true, why);
  }
});

test("consent words say programs are optional to the host", () => {
  assert.deepEqual(describePermissions({ exec: ["tmux"] }), ["Run these programs if installed: tmux"]);
});

test("the bundled Activity and Browser manifests carry their tools", () => {
  const a = readPlugin(path.join(here, "agents"), "agents");
  assert.equal(a.ok, true, a.reason);
  assert.deepEqual(a.manifest.tools, [{ id: "tmux", name: "tmux", why: "Shows which tmux pane each agent is running in.", check: "tmux", install: { brew: "tmux" } }]);
  const b = readPlugin(path.join(here, "browser"), "browser");
  assert.equal(b.ok, true, b.reason);
  assert.equal(b.manifest.tools[0].id, "extension");
  assert.equal(b.manifest.tools[0].check, undefined);
  assert.ok(fs.existsSync(path.resolve(path.join(here, "browser"), b.manifest.tools[0].install.reveal)), "the reveal path is the repo's extension folder");
});

const plugin = (tools, extra = {}) => ({ id: "agents", bundled: true, tools, ...extra });
function rig({ present = {}, exec } = {}) {
  const calls = [];
  const opened = [];
  let changes = 0;
  const have = { ...present };
  const t = createTools({
    resolve: async (n) => have[n] ?? "",
    execFile: (file, args, opts, cb) => { calls.push({ file, args, opts }); (exec ?? ((f, a, o, c) => c(null, "", "")))(file, args, opts, cb, have); },
    openExternal: async (u) => opened.push(["url", u]),
    showItem: (p) => opened.push(["show", p]),
    onChange: () => { changes++; },
    probes: { "agents/seen": async () => true, "agents/unknown": async () => null },
    extensionDir: "",
  });
  return { t, calls, opened, have, changes: () => changes };
}
const settle = () => new Promise((r) => setTimeout(r, 5));
const only = async (r, tools = [tool()]) => (await r.t.decorate([plugin(tools)], true))[0].tools[0];

test("status: check found or missing, no check is null, a probe answers for the plugin", async () => {
  const r = rig({ present: { tmux: "/bin/tmux", brew: "/opt/homebrew/bin/brew" } });
  assert.equal((await only(r)).installed, true);
  assert.equal((await only(rig({ present: { brew: "/b" } }))).installed, false);
  assert.equal((await only(r, [{ id: "x", name: "x", why: "x", install: { url: "https://a.com" } }])).installed, null);
  assert.equal((await only(r, [{ id: "seen", name: "s", why: "s" }])).installed, true);
  assert.equal((await only(r, [{ id: "unknown", name: "s", why: "s" }])).installed, null);
  const m = await only(rig({ present: { brew: "/b" } }));
  assert.equal(m.command, "brew install tmux");
  assert.equal(m.label, "Install");
});

test("no brew: the tool says Needs Homebrew and the click runs nothing", async () => {
  const r = rig();
  const v = await only(r);
  assert.equal(v.needsBrew, true);
  assert.equal(v.link, "https://brew.sh");
  const res = await r.t.act(plugin([tool()]), "tmux", "/x");
  assert.equal(res.ok, true);
  await settle();
  assert.equal(r.calls.length, 0);
  assert.equal((await only(r)).hint, "Needs Homebrew");
});

test("brew install: execFile with no shell, Installing… then installed and re-checked", async () => {
  let release;
  const r = rig({
    present: { brew: "/opt/homebrew/bin/brew" },
    exec: (f, a, o, cb, have) => { release = () => { have.tmux = "/opt/homebrew/bin/tmux"; cb(null, "", ""); }; },
  });
  assert.equal((await only(r)).installed, false);
  await r.t.act(plugin([tool()]), "tmux", "/x");
  await settle();
  assert.deepEqual(r.calls[0].args, ["install", "tmux"]);
  assert.equal(r.calls[0].file, "/opt/homebrew/bin/brew");
  assert.equal(r.calls[0].opts.timeout, 600000);
  assert.equal(r.calls[0].opts.shell, undefined);
  assert.equal((await only(r)).state, "installing");
  await r.t.act(plugin([tool()]), "tmux", "/x"); // a second click while installing starts nothing
  assert.equal(r.calls.length, 1);
  release();
  await settle();
  const v = await only(r);
  assert.equal(v.installed, true);
  assert.equal(v.state, "idle");
  assert.ok(r.changes() >= 2, "the page is told when it starts and when it ends");
});

test("brew install failure: the last stderr line, at most 200 characters", async () => {
  const long = "x".repeat(300);
  const r = rig({ present: { brew: "/b" }, exec: (f, a, o, cb) => cb(Object.assign(new Error("exit 1"), { code: 1 }), "", `==> Fetching\nError: no formula\n${long}\n\n`) });
  await r.t.act(plugin([tool()]), "tmux", "/x");
  await settle();
  const v = await only(r);
  assert.equal(v.state, "failed");
  assert.equal(v.hint.length, 200);
  assert.equal(lastLine("a\nb \n\n"), "b");
  const r2 = rig({ present: { brew: "/b" }, exec: (f, a, o, cb) => cb(Object.assign(new Error("exit 1"), { code: 1 }), "", "Error: no formula\n") });
  await r2.t.act(plugin([tool()]), "tmux", "/x");
  await settle();
  assert.equal((await only(r2)).hint, "Error: no formula");
});

test("brew install timeout is its own words", async () => {
  const r = rig({ present: { brew: "/b" }, exec: (f, a, o, cb) => cb(Object.assign(new Error("killed"), { killed: true, signal: "SIGTERM" }), "", "partial") });
  await r.t.act(plugin([tool()]), "tmux", "/x");
  await settle();
  const v = await only(r);
  assert.equal(v.state, "failed");
  assert.match(v.hint, /timed out after 10 minutes/);
});

test("url opens only https; reveal only inside the plugin folder or, for a bundled plugin, the extension folder", async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "tools-")));
  const dir = path.join(root, "plug"), ext = path.join(root, "extension"), outside = path.join(root, "outside");
  for (const d of [dir, path.join(dir, "sub"), ext, outside]) fs.mkdirSync(d, { recursive: true });
  fs.symlinkSync(outside, path.join(dir, "link"));
  const r = rig();
  r.t = createTools({ resolve: async () => "", execFile: () => assert.fail("no install"), openExternal: async (u) => r.opened.push(["url", u]), showItem: (p) => r.opened.push(["show", p]), extensionDir: ext });
  const act = (install, bundled = true) => r.t.act(plugin([{ id: "t", name: "t", why: "t", install }], { bundled }), "t", dir);
  assert.equal((await act({ url: "https://example.com/x" })).ok, true);
  assert.equal((await act({ url: "http://example.com/x" })).ok, false);
  assert.equal((await act({ reveal: "sub" })).ok, true);
  assert.equal((await act({ reveal: "../extension" })).ok, true);
  assert.equal((await act({ reveal: "../extension" }, false)).ok, false, "a plugin that is not bundled cannot reach the extension folder");
  assert.equal((await act({ reveal: "../outside" })).ok, false);
  assert.equal((await act({ reveal: "link" })).ok, false, "a symlink out of the folder is followed and refused");
  assert.equal((await act({ reveal: "missing" })).ok, false);
  assert.deepEqual(r.opened, [["url", "https://example.com/x"], ["show", path.join(dir, "sub")], ["show", ext]]);
  fs.rmSync(root, { recursive: true, force: true });
});
