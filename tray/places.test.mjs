// NO-FOLD: contract. The names scrub, slice 4 (docs/specs/minion-names.md § The test that fails today, tests 1, 2 and 5; A405, A406, A417, A419,
// A420): one definition of every folder and id, the two layouts, the N5 tripwire at each entry point, and the Windows host under its real name in
// per-machine app data.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { APP_ID, HOST_NAME, binDir, dataDir, devLog, hubSocket, layout, logsDir, minimaxKeyFile, retiredEnv, tallyDir, userDataDir } from "./places.mjs";
import { installBrowserHost } from "./platform.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const scratch = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "minion-places-")));

test("one id, one definition of each folder, and MINION_DATA_DIR holds everything under it", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(here, "package.json"), "utf8"));
  assert.equal(APP_ID, "com.snowcreeksoftware.minion");
  assert.equal(HOST_NAME, APP_ID);
  assert.equal(pkg.build.appId, APP_ID, "electron-builder's appId is the one other copy, and it must match");
  const env = { MINION_DATA_DIR: "/tmp/mx" };
  for (const [fn, want] of [[dataDir, "/tmp/mx"], [userDataDir, "/tmp/mx"], [logsDir, "/tmp/mx/Logs"], [binDir, "/tmp/mx/hub/bin"], [hubSocket, "/tmp/mx/hub.sock"], [tallyDir, "/tmp/mx/skill-tally"], [minimaxKeyFile, "/tmp/mx/minimax-key"], [devLog, "/tmp/mx/Logs/dev.log"]]) {
    assert.equal(fn({ env, home: "/Users/x", platform: "darwin" }), want, fn.name);
  }
  // Every .mjs/.cjs and bin/minion outside places.mjs (and the migration module, slice 3) spells none of the places or ids itself. The names
  // come from places.mjs, so this file does not spell them either. The browser's own NativeMessagingHosts folders are the browser's, not Minion's
  // data home, so only a "Minion" joined to them counts.
  const at = { env: {}, home: "/h", platform: "darwin" };
  const quoted = [APP_ID].map((n) => `["'\`]${n.replace(/\./g, "\\.")}(["'\`]|\\.json)`);
  const spelled = new RegExp([...quoted, `"Logs",\\s*"Minion"`, `"Application Support",\\s*"Minion"`, `iahp-usage`, `minion-watch`, `"\\.minion"`].join("|"));
  const hits = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (!["node_modules", "dist"].includes(e.name)) walk(p); continue; }
      const rel = path.relative(here, p);
      if (!/\.(mjs|cjs)$/.test(e.name) && rel !== path.join("bin", "minion")) continue;
      if (rel === "places.mjs" || rel === path.join("places", "migrate.mjs") || /\.test\.mjs$/.test(e.name)) continue;
      fs.readFileSync(p, "utf8").split("\n").forEach((l, i) => { if (spelled.test(l)) hits.push(`${rel}:${i + 1}`); });
    }
  };
  walk(here);
  assert.deepEqual(hits, []);
});

test("the defaults follow the layout: a checkout keeps build/data and build/logs, a release Application Support/Minion and Logs/Minion", () => {
  const dev = { env: {}, home: "/Users/x", platform: "darwin", self: "/Users/x/src/minion/tray/places.mjs" };
  assert.equal(layout(dev).kind, "development");
  assert.equal(dataDir(dev), "/Users/x/src/minion/build/data");
  assert.equal(logsDir(dev), "/Users/x/src/minion/build/logs");
  assert.equal(userDataDir(dev), dataDir(dev), "userData is the data folder in both layouts");
  const rel = { env: {}, home: "/Users/x", platform: "darwin", self: "/Applications/Minion.app/Contents/Resources/app.asar/tray/places.mjs" };
  assert.equal(layout(rel).kind, "release");
  assert.equal(dataDir(rel), "/Users/x/Library/Application Support/Minion");
  assert.equal(logsDir(rel), "/Users/x/Library/Logs/Minion");
  assert.equal(layout({ env: { MINION_DATA_DIR: "/tmp/mx" }, home: "/h", platform: "darwin" }).kind, "override");
});

test("N5: a retired variable stops every entry point with one line naming the replacement, and creates nothing", () => {
  assert.equal(retiredEnv({ PATH: "/bin" }), null);
  assert.equal(retiredEnv({ toString: "x" }), null, "only own names of the retired table count");
  const d = scratch(), x = path.join(d, "x");
  const rows = [
    [{ IAHP_USAGE_ROOT: x }, ["bin/minion", "mcp"], "IAHP_USAGE_ROOT is retired; use MINION_DATA_DIR"],
    [{ IAHP_USAGE_ROOT: x }, ["bin/minion", "browser", "tabs", "{}"], "IAHP_USAGE_ROOT is retired; use MINION_DATA_DIR"],
    [{ IAHP_USAGE_ROOT: x }, ["bin/minion", "install", "--agents"], "IAHP_USAGE_ROOT is retired; use MINION_DATA_DIR"],
    [{ IAHP_USAGE_ROOT: x }, ["hub/host-main.mjs", "--browser", "chrome"], "IAHP_USAGE_ROOT is retired; use MINION_DATA_DIR"],
    [{ MINION_DATA_DIR: path.join(d, "mx"), IAHP_USAGE_ROOT: x }, ["bin/minion", "mcp"], "IAHP_USAGE_ROOT is retired; use MINION_DATA_DIR"],
    [{ MINION_USER_DATA: x }, ["bin/minion", "mcp"], "MINION_USER_DATA is retired; use MINION_DATA_DIR"],
    [{ IAHP_USAGE_TRASH: x }, ["bin/minion", "mcp"], "IAHP_USAGE_TRASH is retired; use MINION_TRASH"],
    [{ IAHP_ZZZ: "1" }, ["bin/minion", "mcp"], "IAHP_ZZZ is retired and has no replacement; unset it"],
  ];
  for (const [vars, [entry, ...args], line] of rows) {
    const r = spawnSync(process.execPath, [path.join(here, entry), ...args], { env: { PATH: process.env.PATH, HOME: d, ...vars }, input: "", encoding: "utf8", timeout: 5000 });
    assert.notEqual(r.status, 0, `${entry} ${args[0] ?? ""} with ${Object.keys(vars)}`);
    assert.equal(r.stderr, line + "\n");
  }
  assert.ok(!fs.existsSync(x), "the retired folder was never created");
  assert.deepEqual(fs.readdirSync(d), [], "nothing was written into the scratch HOME");
});

test("Windows registers com.snowcreeksoftware.minion and writes its stub under %LOCALAPPDATA%\\Minion\\hub\\bin", () => {
  const local = scratch(), calls = [];
  const run = (exe, args) => {
    calls.push([exe.split("\\").pop(), ...args]);
    const out = args.find((a) => a.startsWith("/out:"));
    if (out) fs.writeFileSync(out.slice(5), "stub");
  };
  for (const browser of ["chrome", "edge", "brave", "firefox"]) {
    const r = installBrowserHost({ browser, nodePath: "C:\\node.exe", scriptPath: path.join(here, "bin", "minion"), origin: "chrome-extension://x/", gecko: "minion@snowcreeksoftware.com", platform: "win32", env: { LOCALAPPDATA: local }, run });
    assert.equal(r.code, 0);
    assert.equal(path.dirname(r.exe), path.join(local, "Minion", "hub", "bin"));
    assert.equal(JSON.parse(fs.readFileSync(r.manifest, "utf8")).name, HOST_NAME);
  }
  const keys = calls.filter((c) => c[0] === "reg.exe" && c[1] === "add").map((c) => c[2]);
  assert.equal(keys.length, 4);
  for (const k of keys) assert.ok(k.endsWith(`\\NativeMessagingHosts\\${HOST_NAME}`), k);
  assert.ok(!fs.readdirSync(path.join(here, "bin")).some((f) => f.startsWith("host-")), "nothing written beside tray/bin/minion");
});
