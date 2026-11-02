// Drives the shipped Electron entry. A mocked BrowserWindow does not count:
// this spawns desktop/main.mjs, which spawns _shared/iahp-server.sh.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, 'package.json'));
const electron = require('electron');
const main = path.join(here, 'main.mjs');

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

function launch(args, port) {
  const env = { ...process.env, IAHP_SERVER_PORT: String(port) };
  delete env.IAHP_OPERATOR_SERVER;
  const child = spawn(electron, [main, ...args], {
    env,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let text = '';
  child.stderr.on('data', (chunk) => { text += chunk; });
  child.stdout.on('data', (chunk) => { text += chunk; });
  return {
    child,
    text: () => text,
    release() {
      child.unref();
      child.stdout.unref();
      child.stderr.unref();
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

test('the shipped shell starts one server and a second launch does not', async () => {
  const before4247 = reserved4247();
  const quitPort = await freePort();
  assert.notEqual(quitPort, 4247);
  const quitting = launch(['quit'], quitPort);
  await waitFor(() => quitting.child.exitCode !== null, 15000, 'quit to exit');
  quitting.release();
  await waitFor(() => spawnSync('pgrep', ['-f', main], { encoding: 'utf8' }).status !== 0, 10000, 'old shell to exit');

  const port = await freePort();
  assert.notEqual(port, 4247);
  const primary = launch([], port);
  let boot;
  try {
    boot = await waitFor(() => {
      const match = primary.text().match(/iahp shell: port (\d+) pid (\d+)/);
      return match && { port: Number(match[1]), pid: Number(match[2]) };
    }, 20000, 'shell port line');
  } catch (err) {
    primary.child.kill('SIGTERM');
    throw new Error(`${err.message}\n${primary.text()}`);
  }
  assert.equal(boot.port, port);
  assert.notEqual(boot.port, 4247);

  const loaded = await waitFor(() => {
    const match = primary.text().match(/iahp shell: loaded (\S+)/);
    return match ? match[1] : null;
  }, 20000, 'window url');
  assert.equal(loaded, `http://127.0.0.1:${port}/`);
  assert.doesNotMatch(primary.text(), /load-failed/);

  const health = await waitFor(async () => {
    try {
      const got = await get(port, '/health');
      if (got.status !== 200 || !got.body.includes('"ok"')) return null;
      return got;
    } catch {
      return null;
    }
  }, 15000, '/health');
  const healthBody = JSON.parse(health.body);
  assert.equal(healthBody.ok, true);
  assert.equal(typeof healthBody.pid, 'number');

  const sessions = await get(port, '/sessions');
  assert.equal(sessions.status, 200);
  assert.ok(sessions.body.length > 0);

  const serverPid = listenerPid(port);
  assert.equal(serverPid, healthBody.pid);

  const second = launch([], port);
  await waitFor(() => second.text().includes('second-exit') && second.child.exitCode !== null, 15000, 'second launch to exit');
  assert.equal(second.child.exitCode, 0);
  assert.match(second.text(), /second-exit/);
  second.release();

  assert.equal(spawnSync('kill', ['-0', String(boot.pid)]).status, 0);
  const again = await get(port, '/health');
  assert.equal(JSON.parse(again.body).pid, healthBody.pid);
  assert.equal(listenerPid(port), healthBody.pid);
  assert.equal(reserved4247(), before4247);

  primary.release();
});
