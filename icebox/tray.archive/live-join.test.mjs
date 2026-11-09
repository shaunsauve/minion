// Drives the shipped one-command entry, node desktop/cli.mjs, from the repo root.
// Spawning electron on main.mjs with a prechosen port does not count.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { shellLogPath } from './cli.mjs';
import { shellUserData } from './main.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');
const cli = path.join(here, 'cli.mjs');

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function listenerPid(port) {
  const out = spawnSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN'], { encoding: 'utf8' });
  const line = out.stdout.split('\n').find((row) => row.includes(`:${port}`));
  if (!line) return null;
  const pid = Number(line.trim().split(/\s+/)[1]);
  return Number.isInteger(pid) ? pid : null;
}

function reserved4247() {
  const out = spawnSync('lsof', ['-nP', '-iTCP:4247', '-sTCP:LISTEN'], { encoding: 'utf8' });
  const line = out.stdout.split('\n').find((row) => row.includes(':4247'));
  return line ? line.trim() : 'none';
}

function socketHeld() {
  const sock = path.join(shellUserData(repoRoot), 'commands.sock');
  const out = spawnSync('lsof', ['-nP', sock], { encoding: 'utf8' });
  return out.status === 0;
}

function launch(args, port) {
  const env = { ...process.env, IAHP_SERVER_PORT: String(port) };
  delete env.IAHP_OPERATOR_SERVER;
  const logPath = shellLogPath(repoRoot);
  const offset = fs.existsSync(logPath) ? fs.statSync(logPath).size : 0;
  const child = spawn(process.execPath, [cli, ...args], {
    cwd: repoRoot,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let text = '';
  child.stdout.on('data', (chunk) => { text += chunk; });
  child.stderr.on('data', (chunk) => { text += chunk; });
  return {
    child,
    text: () => text,
    log() {
      if (!fs.existsSync(logPath)) return '';
      return fs.readFileSync(logPath).subarray(offset).toString('utf8');
    },
  };
}

async function waitFor(predicate, timeoutMs, label) {
  const start = Date.now();
  for (;;) {
    const value = await predicate();
    if (value) return value;
    if (Date.now() - start > timeoutMs) throw new Error(`timeout waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

async function get(port, pathname) {
  const response = await fetch(`http://127.0.0.1:${port}${pathname}`);
  const body = await response.text();
  return { status: response.status, body };
}

test('node desktop/cli.mjs starts one server, a second launch joins it, and quit stops both', async () => {
  const before4247 = reserved4247();
  const clearPort = await freePort();
  assert.notEqual(clearPort, 4247);
  const clearing = launch(['quit'], clearPort);
  await waitFor(() => clearing.child.exitCode !== null, 20000, 'quit to return');
  assert.equal(clearing.child.exitCode, 0);
  await waitFor(() => !socketHeld(), 20000, 'old shell to exit');

  const port = await freePort();
  assert.notEqual(port, 4247);
  const primary = launch([], port);
  let boot;
  try {
    boot = await waitFor(() => {
      const match = primary.text().match(/iahp shell: port (\d+) pid (\d+)/);
      return match && { port: Number(match[1]), pid: Number(match[2]) };
    }, 20000, 'shell port line');
    await waitFor(() => primary.child.exitCode === 0, 5000, 'launcher to return');
  } catch (err) {
    throw new Error(`${err.message}\n${primary.text()}\n${primary.log()}`);
  }
  assert.equal(boot.port, port);
  assert.notEqual(boot.port, 4247);

  let loaded;
  try {
    loaded = await waitFor(() => {
      const match = primary.log().match(/iahp shell: loaded (\S+)/);
      return match ? match[1] : null;
    }, 30000, 'window url');
  } catch (err) {
    throw new Error(`${err.message}\n${primary.log()}`);
  }
  assert.equal(loaded, `http://127.0.0.1:${port}/`);
  assert.doesNotMatch(primary.log(), /load-failed/);

  const health = await waitFor(async () => {
    try {
      const got = await get(port, '/health');
      if (got.status !== 200) return null;
      const body = JSON.parse(got.body);
      if (body.ok !== true || typeof body.pid !== 'number') return null;
      return body;
    } catch {
      return null;
    }
  }, 20000, '/health');
  const serverPid = listenerPid(port);
  assert.equal(serverPid, health.pid);
  assert.equal(spawnSync('kill', ['-0', String(boot.pid)]).status, 0);

  const sessions = await get(port, '/sessions');
  assert.equal(sessions.status, 200);
  const sessionBody = JSON.parse(sessions.body);
  assert.ok(Array.isArray(sessionBody.sessions));

  const second = launch([], port);
  await waitFor(() => second.child.exitCode !== null, 20000, 'second launch to return');
  assert.equal(second.child.exitCode, 0);
  await waitFor(() => /second-exit/.test(second.log()), 10000, 'second-exit');
  assert.equal(spawnSync('kill', ['-0', String(boot.pid)]).status, 0);
  const again = await get(port, '/health');
  assert.equal(JSON.parse(again.body).pid, health.pid);
  assert.equal(listenerPid(port), health.pid);
  assert.equal(reserved4247(), before4247);

  const quitting = launch(['quit'], port);
  await waitFor(() => quitting.child.exitCode !== null, 20000, 'quit to return');
  assert.equal(quitting.child.exitCode, 0);
  await waitFor(() => {
    const shellGone = spawnSync('kill', ['-0', String(boot.pid)]).status !== 0;
    const serverGone = listenerPid(port) === null;
    return shellGone && serverGone;
  }, 20000, 'shell and server to exit');
  assert.equal(reserved4247(), before4247);
});
