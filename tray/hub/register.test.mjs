// NO-FOLD: contract. T-EXT-EASY (docs/specs/minion-hub.md H14-H17, § Where the code differs "The test that fails today"): the app's own host
// registration against a temp support root and usage root. The live checks (A397-A402) drive the real app; this pins the file contract.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { registerBrowserHosts, connectCard, refreshPacks, HOST_NAME } from "./register.mjs";

const EXEC = "/Applications/Minion.app/Contents/MacOS/Minion";
function sandbox() {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "minion-reg-")));
  const support = path.join(d, "support"), root = path.join(d, "root");
  for (const p of [["Google", "Chrome"], ["BraveSoftware", "Brave-Browser"]]) fs.mkdirSync(path.join(support, ...p), { recursive: true });
  return { d, support, root, entry: path.join(d, "host-main.mjs") };
}
const manifestOf = (support, ...p) => path.join(support, ...p, "NativeMessagingHosts", `${HOST_NAME}.json`);
const mtimes = (files) => files.map((f) => fs.statSync(f, { bigint: true }).mtimeNs);

test("installed browsers only; a second call moves no mtime; a stale manifest is rewritten; a read-only folder fails alone", () => {
  const { support, root, entry } = sandbox();
  const reg = () => registerBrowserHosts({ support, root, defaultRoot: root, execPath: EXEC, entry });
  const r = reg();
  assert.deepEqual(Object.keys(r), ["chrome", "brave"]);
  assert.ok(r.chrome.ok && r.brave.ok);
  assert.equal(fs.existsSync(path.join(support, "Microsoft Edge")), false, "no folder for an absent browser");
  for (const b of ["chrome", "brave"]) {
    const w = fs.readFileSync(path.join(root, "hub", "bin", `host-${b}`), "utf8");
    assert.ok(w.includes("ELECTRON_RUN_AS_NODE=1") && w.includes(EXEC), w);
  }
  const files = [path.join(root, "hub", "bin", "host-chrome"), path.join(root, "hub", "bin", "host-brave"), manifestOf(support, "Google", "Chrome"), manifestOf(support, "BraveSoftware", "Brave-Browser")];
  const before = mtimes(files);
  reg();
  assert.deepEqual(mtimes(files), before, "a second start writes nothing (H14)");

  fs.writeFileSync(files[2], JSON.stringify({ name: HOST_NAME, path: "/gone/host-chrome" }));
  reg();
  assert.equal(JSON.parse(fs.readFileSync(files[2], "utf8")).path, files[0], "a stale manifest is rewritten");

  const braveDir = path.dirname(files[3]);
  fs.rmSync(files[3]); fs.rmSync(files[1]); fs.chmodSync(braveDir, 0o555);
  try {
    const r2 = reg();
    assert.equal(r2.brave.ok, false);
    assert.equal(r2.brave.dir, braveDir);
    assert.equal(fs.existsSync(files[1]), false, "no wrapper without its manifest");
    assert.equal(r2.chrome.ok, true);
    assert.match(connectCard({ browsers: ["chrome", "brave"], results: r2, linked: new Set(), skipped: null }).rows[1].text, /^Couldn't set up Brave: Minion can't write to /);
  } finally { fs.chmodSync(braveDir, 0o755); }
});

test("skips write nothing: a translocated or DMG binary, a non-default root, a worktree", () => {
  for (const [args, skipped] of [
    [{ execPath: "/private/var/folders/xy/T/AppTranslocation/ABC/d/Minion.app/Contents/MacOS/Minion" }, "translocated"],
    [{ execPath: "/Volumes/Minion/Minion.app/Contents/MacOS/Minion" }, "volumes"],
    [{ execPath: EXEC, defaultRoot: "/not/the/root" }, "root"],
    [{ execPath: EXEC, worktree: true }, "worktree"],
  ]) {
    const { support, root, entry } = sandbox();
    assert.deepEqual(registerBrowserHosts({ support, root, defaultRoot: root, entry, ...args }), { skipped });
    assert.equal(fs.existsSync(path.join(root, "hub")), false, skipped);
    assert.equal(fs.existsSync(path.join(support, "Google", "Chrome", "NativeMessagingHosts")), false, skipped);
  }
});

test("H18: the card shows Connected only for a live link, and collapses when every installed browser has one", () => {
  const results = { chrome: { ok: true }, brave: { ok: true } };
  const one = connectCard({ browsers: ["chrome", "brave"], results, linked: new Set(["chrome"]), skipped: null });
  assert.deepEqual(one.rows.map((r) => r.state), ["connected", "not"]);
  assert.equal(connectCard({ browsers: ["chrome", "brave"], results, linked: new Set(["chrome", "brave"]), skipped: null }).sentence, "All browsers connected");
  assert.equal(connectCard({ browsers: [], results: {}, linked: new Set(), skipped: null }).state, "none");
  assert.equal(connectCard({ browsers: ["chrome"], results: {}, linked: new Set(), skipped: "translocated" }).sentence, "Move Minion to Applications, then open it again.");
});

test("refreshPacks: a checkout points at the bundled pack with no copy; a packaged app copies under userData and not under the usage root", () => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "minion-packs-")));
  const from = path.join(d, "ext");
  for (const p of ["chromium", "firefox"]) { fs.mkdirSync(path.join(from, "apps", p), { recursive: true }); fs.writeFileSync(path.join(from, "apps", p, "manifest.json"), JSON.stringify({ version: "1.2.3" })); }
  const userData = path.join(d, "ud");
  const co = refreshPacks({ userData, from, inCheckout: true });
  assert.equal(co.chromium.dir, path.join(from, "apps", "chromium"));
  assert.equal(fs.existsSync(path.join(userData, "extension")), false);
  const pk = refreshPacks({ userData, from, inCheckout: false });
  assert.equal(pk.chromium.dir, path.join(userData, "extension", "chromium"));
  assert.ok(fs.existsSync(path.join(userData, "extension", "chromium", "manifest.json")));
  const g = connectCard({ browsers: ["chrome"], results: {}, linked: new Set(), skipped: null, packs: pk }).rows[0].guide;
  assert.equal(g.folder, pk.chromium.dir);
  assert.match(g.steps[2], /^Drag the chromium folder onto the chrome:\/\/extensions page/);
});
