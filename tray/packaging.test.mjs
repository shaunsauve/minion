// NO-FOLD: packaging JSON contract — two DMGs, Electron 45 default + 43.10 side (T-MAC-FLOOR).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const tray = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(fs.readFileSync(path.join(tray, "package.json"), "utf8"));
const justfile = fs.readFileSync(path.join(tray, "..", "justfile"), "utf8");
const sidePath = path.join(tray, "packaging", "macos12", "package.json");

test("1 tray electron stays 45", () => {
  assert.match(String(pkg.devDependencies.electron), /^[\^~]?45\./);
});

test("2 dist is the 45 recipe, not 43 or macos12", () => {
  const dist = String(pkg.scripts.dist);
  assert.match(dist, /electron-builder\s+--mac\s+dmg\s+--arm64\s+--x64/);
  assert.doesNotMatch(dist, /43/);
  assert.doesNotMatch(dist, /macos12/);
});

test("3 dist:macos12 exists and does not npm i into tray", () => {
  const script = pkg.scripts["dist:macos12"];
  assert.ok(script, "scripts.dist:macos12 is missing");
  assert.doesNotMatch(String(script), /npm i/);
});

test("4 default floor is 13.0 and artifactName has no macos12", () => {
  assert.equal(pkg.build.mac.minimumSystemVersion, "13.0");
  assert.equal(pkg.build.mac.artifactName, "${productName}-${version}-${arch}.${ext}");
  assert.doesNotMatch(pkg.build.mac.artifactName, /macos12/);
});

test("5 macos12 side electron is 43.10.x, not a range into 44", () => {
  const side = JSON.parse(fs.readFileSync(sidePath, "utf8"));
  const electron = String(side.devDependencies.electron);
  assert.match(electron, /^43\.10\./);
  assert.doesNotMatch(electron, /[\^~>=]|43$/);
});

test("6 justfile has dist-macos12; run still uses tray electron", () => {
  assert.match(justfile, /^dist-macos12:/m);
  assert.match(justfile, /tray\/node_modules\/electron/);
  assert.doesNotMatch(justfile.match(/^run:[\s\S]*?(?=^[a-zA-Z0-9_-]+:|$)/m)?.[0] ?? justfile, /packaging\/macos12/);
});

test("7 personal tap cask pins brew-cask C1–C7", () => {
  const cask = fs.readFileSync(path.join(tray, "..", "Casks", "minion.rb"), "utf8");
  assert.match(cask, /cask "minion"/);
  assert.match(cask, /Minion-#\{version\}-#\{arch\}\.dmg/);
  assert.doesNotMatch(cask, /macos12/);
  assert.match(cask, /depends_on macos: :ventura/);
  assert.doesNotMatch(cask, /auto_updates/);
  assert.match(cask, /livecheck/);
  assert.match(cask, /github_latest/);
  assert.match(cask, /minion-watch/);
  assert.match(cask, /Logs\/Minion/);
  assert.match(cask, /intel:\s*"x64"/);
});
