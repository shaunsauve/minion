#!/usr/bin/env node
// One command from the repo root: node iahp-desktop/tray/start.mjs
// Finds an Electron binary and hands this folder to it. No install needed while
// the archived app's node_modules is still here; otherwise `npm install` here.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

const candidates = [
  path.join(here, "node_modules", ".bin", "electron"),
  path.join(here, "..", "tray.archive", "node_modules", ".bin", "electron"),
];

const binary = candidates.find((candidate) => fs.existsSync(candidate));
if (!binary) {
  console.error("iahp tray: no Electron found. Run `npm install` in iahp-desktop/tray/.");
  process.exit(1);
}

const child = spawn(binary, [here], { stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 0));
