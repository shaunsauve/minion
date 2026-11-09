#!/usr/bin/env node
// The desktop app. Starts the Electron shell, which starts the Python server
// and leaves a menu-bar icon up. A second run reveals the shell already running.
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { shellUserData } from './main.mjs';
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

export function shellLogPath(root = repoRoot) {
  return path.join(shellUserData(root), 'shell.log');
}

function isDirect() {
  const entry = process.argv[1];
  return Boolean(entry) && path.resolve(entry) === fileURLToPath(import.meta.url);
}

// The command returns on the port line, which is printed before the window loads.
// A pipe would close on that return and the next shell write would die with SIGPIPE,
// taking the server with it. The shell keeps this log open and the command only tails it.
function followShell(electron, args, env) {
  const logPath = shellLogPath();
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  const offset = fs.existsSync(logPath) ? fs.statSync(logPath).size : 0;
  const outFd = fs.openSync(logPath, 'a');
  const errFd = fs.openSync(logPath, 'a');
  const child = spawn(electron, [path.join(here, 'main.mjs'), ...args], {
    env,
    detached: true,
    stdio: ['ignore', outFd, errFd],
  });
  child.unref();
  fs.closeSync(outFd);
  fs.closeSync(errFd);

  const started = Date.now();
  let shown = 0;
  let finished = false;
  const finish = (code) => {
    if (finished) return;
    finished = true;
    clearInterval(timer);
    process.exit(code);
  };
  const readNew = () => {
    try {
      const buf = fs.readFileSync(logPath);
      return buf.subarray(offset).toString('utf8');
    } catch {
      return '';
    }
  };
  const timer = setInterval(() => {
    const text = readNew();
    if (text.length > shown) {
      fs.writeSync(2, text.slice(shown));
      shown = text.length;
    }
    // second-exit is the joiner leaving. The port line after it is the primary's.
    if (/iahp shell: port /.test(text)) finish(0);
    else if (Date.now() - started > 20000) {
      console.error(text || 'iahp: shell did not start');
      finish(1);
    }
  }, 30);
  child.on('exit', (code) => {
    const text = readNew();
    if (text.length > shown) {
      fs.writeSync(2, text.slice(shown));
      shown = text.length;
    }
    if (/iahp shell: port /.test(text)) finish(0);
    else if (code !== 0) finish(code ?? 1);
  });
}

if (isDirect()) {
  try {
    const env = commandEnv(process.env, pickPort(process.env));
    const require = createRequire(path.join(here, 'package.json'));
    const electron = require('electron');
    followShell(electron, launchArgs(), env);
  } catch (err) {
    console.error(err && err.message ? err.message : err);
    process.exit(1);
  }
}
