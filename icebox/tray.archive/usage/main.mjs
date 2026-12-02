#!/usr/bin/env node
// Retired as a second Electron process. The shell owns the usage window.
import { fileURLToPath } from "node:url";
import path from "node:path";

function isDirect() {
  const entry = process.argv[1];
  return Boolean(entry) && path.resolve(entry) === fileURLToPath(import.meta.url);
}

if (isDirect()) {
  console.error("iahp: usage lives in the desktop shell. Run: node desktop/cli.mjs");
  process.exit(1);
}
