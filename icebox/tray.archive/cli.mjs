#!/usr/bin/env node
// `iahp open` — launches the Electron shell, or reveals the one already running.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export function launchArgs(argv = process.argv) {
  return argv.slice(2);
}

function isDirect() {
  const entry = process.argv[1];
  return Boolean(entry) && path.resolve(entry) === fileURLToPath(import.meta.url);
}

if (isDirect()) {
  const require = createRequire(path.join(here, 'package.json'));
  const electron = require('electron');
  const child = spawn(electron, [path.join(here, 'main.mjs'), ...launchArgs()], {
    stdio: 'inherit',
    env: process.env,
  });
  child.on('exit', (code) => process.exit(code ?? 1));
}
