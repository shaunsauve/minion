#!/usr/bin/env node
// One command from the repo root: node minion-watch/tray/start.mjs
// Hands this folder to the Electron installed here by `npm install`.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

const binary = path.join(here, "node_modules", ".bin", "electron");
if (!fs.existsSync(binary)) {
  console.error("minion-watch: no Electron found. Run `npm install` in minion-watch/tray/.");
  process.exit(1);
}

const child = spawn(binary, [here], { stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 0));
