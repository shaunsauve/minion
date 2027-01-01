#!/usr/bin/env node
// One command from the repo root: node tray/start.mjs
// Hands this folder to the Electron installed here by `npm install`.
// On Windows the .bin shim is electron.cmd, and spawning a .cmd raises EINVAL.
// The binary is electron.exe, and a previous copy is stopped only when its image is that file.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { devLauncher, stopOwnElectron } from "./platform.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const launch = devLauncher(here);

if (!fs.existsSync(launch.binary)) {
  console.error("minion: no Electron found. Run `npm install` in tray/.");
  process.exit(1);
}

if (launch.stopOwn) stopOwnElectron(launch.binary);

// The flags that tell the app where its data is and what to do with old data are passed on to it: a test or a smoke run says
// `node tray/start.mjs --data-dir /tmp/minion-smoke --previous ignore`.
const passed = [];
{
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--data-dir" || a === "--previous") { passed.push(a, argv[i + 1] ?? ""); i++; continue; }
    if (typeof a === "string" && (a.startsWith("--data-dir=") || a.startsWith("--previous="))) passed.push(a);
  }
}

if (launch.log) {
  const fd = fs.openSync(launch.log, "w");
  const child = spawn(launch.binary, [here, ...passed], {
    cwd: here,
    detached: true,
    stdio: ["ignore", fd, fd],
  });
  child.unref();
  console.log(`minion started (log: ${launch.log})`);
} else {
  const child = spawn(launch.binary, [here, ...passed], { cwd: here, stdio: "inherit" });
  child.on("exit", (code) => process.exit(code ?? 0));
}
