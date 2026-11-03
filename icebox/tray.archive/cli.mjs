#!/usr/bin/env node
// The desktop app. Starts the Electron shell, which starts the Python server
// and leaves a menu-bar icon up. A second run reveals the shell already running.
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RESERVED_PORT } from './policy.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');

export function launchArgs(argv = process.argv) {
  return argv.slice(2);
}

export function commandEnv(baseEnv, port) {
  const text = String(port ?? '').trim();
  const n = Number(text);
  if (!text || !Number.isInteger(n) || n < 1 || n > 65535) {
    throw new Error(`iahp: refusing port ${port}`);
  }
  if (n === RESERVED_PORT) {
    throw new Error('iahp shell: refusing port 4247');
  }
  const env = { ...baseEnv, IAHP_SERVER_PORT: String(n) };
  delete env.IAHP_OPERATOR_SERVER;
  return env;
}

export function pickPort(env = process.env, run = spawnSync) {
  const given = env.IAHP_SERVER_PORT;
  if (given !== undefined && String(given).trim() !== '') return String(given).trim();
  const result = run('bash', ['-c', 'source _shared/harness-rung.sh && harness_port'], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    throw new Error((result.stderr || result.stdout || 'harness_port failed').trim());
  }
  return String(result.stdout).trim();
}

function isDirect() {
  const entry = process.argv[1];
  return Boolean(entry) && path.resolve(entry) === fileURLToPath(import.meta.url);
}

if (isDirect()) {
  try {
    const env = commandEnv(process.env, pickPort(process.env));
    const require = createRequire(path.join(here, 'package.json'));
    const electron = require('electron');
    const child = spawn(electron, [path.join(here, 'main.mjs'), ...launchArgs()], {
      env,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let text = '';
    const take = (chunk) => {
      text += chunk;
      process.stderr.write(chunk);
      if (/iahp shell: port /.test(text) || /second-exit/.test(text)) {
        child.unref();
        child.stdout.unref();
        child.stderr.unref();
        process.exit(0);
      }
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    child.on('exit', (code) => process.exit(code ?? 1));
    setTimeout(() => {
      console.error(text || 'iahp: shell did not start');
      process.exit(1);
    }, 20000).unref();
  } catch (err) {
    console.error(err && err.message ? err.message : err);
    process.exit(1);
  }
}
