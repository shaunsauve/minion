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

if (launch.log) {
  const fd = fs.openSync(launch.log, "w");
  const child = spawn(launch.binary, [here], {
    cwd: here,
    detached: true,
    stdio: ["ignore", fd, fd],
  });
  child.unref();
  console.log(`minion started (log: ${launch.log})`);
} else {
  const child = spawn(launch.binary, [here], { cwd: here, stdio: "inherit" });
  child.on("exit", (code) => process.exit(code ?? 0));
}
