#!/usr/bin/env node
// Package the same tray files with Electron 43 for macOS 12. Never npm-installs into tray/.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const tray = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const side = path.join(tray, "packaging", "macos12");

const die = (msg) => {
  console.error(`dist-macos12: ${msg}`);
  process.exit(1);
};

const readPkg = (dir) => JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
const declared = (pkg) => String(pkg.devDependencies?.electron ?? "");
const major = (v) => String(v).replace(/^[\^~]/, "").split(".")[0];
const installed = (root) => {
  const p = path.join(root, "node_modules", "electron", "package.json");
  if (!fs.existsSync(p)) return "";
  return String(JSON.parse(fs.readFileSync(p, "utf8")).version ?? "");
};

const trayDecl = declared(readPkg(tray));
const sideDecl = declared(readPkg(side));
if (major(trayDecl) !== "45") die(`tray electron must be 45.x, got ${trayDecl || "(missing)"}`);
if (major(sideDecl) !== "43") die(`side electron must be 43.x, got ${sideDecl || "(missing)"}`);

const electronDist = path.join(side, "node_modules", "electron", "dist");
if (!fs.existsSync(electronDist)) {
  const ci = spawnSync("npm", ["ci"], { cwd: side, stdio: "inherit" });
  if (ci.status) process.exit(ci.status ?? 1);
}

const trayVer = installed(tray);
const sideVer = installed(side);
if (!trayVer.startsWith("45.")) die(`tray electron must be 45.x, got ${trayVer || "(missing)"}`);
if (!sideVer.startsWith("43.")) die(`side electron must be 43.x, got ${sideVer || "(missing)"}`);
if (!fs.existsSync(electronDist)) die(`missing electronDist at ${electronDist}`);

const builder = path.join(tray, "node_modules", ".bin", "electron-builder");
if (!fs.existsSync(builder)) die(`electron-builder not in tray/node_modules`);

const args = [
  "--mac", "dmg",
  "--arm64", "--x64",
  "--publish", "never",
  `-c.electronVersion=${sideVer}`,
  `-c.electronDist=${electronDist}`,
  "-c.mac.minimumSystemVersion=12.0",
  "-c.mac.artifactName=${productName}-${version}-macos12-${arch}.${ext}",
];
const r = spawnSync(builder, args, { cwd: tray, stdio: "inherit" });
process.exit(r.status ?? 1);
