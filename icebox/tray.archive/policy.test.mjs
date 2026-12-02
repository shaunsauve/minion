import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createShell,
  revealDecision,
  usageDecision,
  REVEAL_TRIGGERS,
  GLOBAL_SHORTCUT,
  menuItems,
} from './policy.mjs';
import { snapshot } from './usage/fetch-usage.mjs';
import { PROVIDERS } from './usage/sources.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { wire, serverChild } from './main.mjs';
import { claimShell } from './instance.mjs';

const primaryClaim = async () => ({ role: 'primary', async close() {} });

function fakeElectron() {
  const app = {
    paths: {},
    handlers: {},
    quitCount: 0,
    lock: true,
    setPath(key, value) { this.paths[key] = value; },
    setName() {},
    requestSingleInstanceLock() { return this.lock; },
    quit() { this.quitCount += 1; },
    on(event, fn) { this.handlers[event] = fn; },
    whenReady() { return Promise.resolve(); },
    dock: { hidden: false, hide() { this.hidden = true; } },
  };
  const registered = [];
  const windows = [];
  function BrowserWindow(opts) {
    this.opts = opts;
    this.handlers = {};
    this.url = null;
    this.file = null;
    this.shown = 0;
    this.hidden = 0;
    const win = this;
    this.webContents = {
      handlers: {},
      on(event, fn) { this.handlers[event] = fn; },
      getURL() { return win.url; },
    };
    windows.push(this);
  }
  BrowserWindow.prototype.on = function on(event, fn) { this.handlers[event] = fn; };
  BrowserWindow.prototype.loadURL = function loadURL(url) {
    this.url = url;
    this.webContents.handlers['did-finish-load']?.();
  };
  BrowserWindow.prototype.loadFile = function loadFile(file) {
    this.file = file;
  };
  BrowserWindow.prototype.show = function show() { this.shown += 1; };
  BrowserWindow.prototype.hide = function hide() { this.hidden += 1; };
  BrowserWindow.prototype.focus = function focus() { this.focused = true; };
  BrowserWindow.prototype.isMinimized = function isMinimized() { return false; };
  function Tray() { this.menu = null; this.handlers = {}; }
  Tray.prototype.setContextMenu = function setContextMenu(menu) { this.menu = menu; };
  Tray.prototype.setToolTip = function setToolTip() {};
  Tray.prototype.on = function on(event, fn) { this.handlers[event] = fn; };
  const ipcMain = {
    handlers: {},
    handle(channel, fn) { this.handlers[channel] = fn; },
  };
  return {
    app,
    registered,
    windows,
    ipcMain,
    BrowserWindow,
    Tray,
    Menu: { buildFromTemplate(template) { return template; } },
    globalShortcut: {
      register(accel, fn) { registered.push({ accel, fn }); return true; },
      unregisterAll() {},
    },
    nativeImage: { createFromPath() { return { setTemplateImage() {} }; } },
  };
}

test('four triggers are one reveal path and do not start a server', () => {
  const shell = createShell(40816);
  const booted = shell.boot();
  assert.deepEqual(booted.effects, ['start-server', 'show']);
  assert.equal(shell.serversStarted, 1);

  const decisions = REVEAL_TRIGGERS.map((trigger) => revealDecision(trigger));
  for (const decision of decisions) assert.deepEqual(decision.effects, ['show']);

  assert.equal(shell.reveal('menu-open').trigger, 'menu-open');
  assert.equal(shell.handleArgv(['node', 'cli.mjs', 'shortcut']).trigger, 'shortcut');
  assert.equal(shell.handleArgv(['node', 'cli.mjs', 'open']).trigger, 'iahp-open');
  assert.equal(shell.secondLaunch().trigger, 'second-launch');
  assert.equal(shell.handleArgv(['node', 'cli.mjs']).trigger, 'second-launch');
  assert.equal(
    shell.handleArgv(['/Electron', '--flag', '/Users/user/src/iahp/desktop/main.mjs']).trigger,
    'second-launch',
  );

  assert.equal(shell.serversStarted, 1);
  assert.equal(shell.serverUp, true);
  assert.deepEqual(
    shell.decisions.filter((d) => d.action === 'reveal').map((d) => d.trigger),
    ['menu-open', 'shortcut', 'iahp-open', 'second-launch', 'second-launch', 'second-launch'],
  );
  assert.equal(shell.decisions.filter((d) => d.effects.includes('start-server')).length, 1);
});

test('tray click is usage, not reveal, and reveal never shows usage', () => {
  const shell = createShell(40816);
  shell.boot();
  const click = usageDecision();
  assert.deepEqual(click.effects, ['show-usage']);
  assert.equal(click.action, 'usage');
  assert.equal(click.trigger, 'tray-click');
  const fired = shell.usage();
  assert.deepEqual(fired.effects, ['show-usage']);
  assert.ok(!fired.effects.includes('show'));
  for (const trigger of REVEAL_TRIGGERS) {
    const decision = revealDecision(trigger);
    assert.deepEqual(decision.effects, ['show']);
    assert.ok(!decision.effects.includes('show-usage'));
  }
  assert.equal(shell.reveal('menu-open').action, 'reveal');
  assert.equal(shell.serversStarted, 1);
});

test('a second boot does not spawn another server', () => {
  const shell = createShell(40816);
  shell.boot();
  const again = shell.boot();
  assert.equal(again.action, 'reveal');
  assert.equal(again.trigger, 'second-launch');
  assert.ok(!again.effects.includes('start-server'));
  assert.equal(shell.serversStarted, 1);
});

test('hide leaves the server up and quit stops the server the shell started', () => {
  const shell = createShell(40816);
  shell.boot();
  const hidden = shell.hide();
  assert.deepEqual(hidden.effects, ['hide']);
  assert.equal(shell.serverUp, true);
  assert.equal(shell.visible, false);
  assert.equal(shell.running, true);
  const stopped = shell.quit();
  assert.deepEqual(stopped.effects, ['stop-server', 'quit-shell']);
  assert.equal(shell.serverUp, false);
  assert.equal(shell.running, false);
});

test('the chosen port is never 4247', () => {
  assert.throws(() => createShell(4247), /4247/);
  assert.throws(() => createShell('4247'), /4247/);
  assert.throws(() => createShell(''), /IAHP_SERVER_PORT/);
  const shell = createShell('40816');
  assert.equal(shell.port, 40816);
  assert.notEqual(shell.port, 4247);
});

test('server child refuses 4247 before it spawns and drops the operator flag', () => {
  let calls = 0;
  const refused = serverChild(() => { calls += 1; return { status: 0, stdout: '', stderr: '' }; });
  assert.throws(() => refused.start(4247), /4247/);
  assert.throws(() => refused.stop('4247'), /4247/);
  assert.equal(calls, 0);

  const seen = [];
  const child = serverChild((cmd, args, opts) => {
    seen.push({ cmd, args, env: opts.env });
    return { status: 0, stdout: '', stderr: '' };
  });
  child.start(40816);
  child.stop(40816);
  assert.equal(seen.length, 2);
  assert.match(seen[0].cmd, /iahp-server\.sh$/);
  assert.deepEqual(seen.map((call) => call.args[0]), ['start', 'stop']);
  for (const call of seen) {
    assert.equal(call.env.IAHP_SERVER_PORT, '40816');
    assert.equal(call.env.IAHP_OPERATOR_SERVER, undefined);
    assert.notEqual(call.env.IAHP_SERVER_PORT, '4247');
  }
});

test('wire: menu, shortcut, iahp open, and a second launch reveal once', async () => {
  const electron = fakeElectron();
  const started = [];
  const stopped = [];
  const result = await wire({
    electron,
    env: { IAHP_SERVER_PORT: '40816' },
    argv: ['electron', 'main.mjs'],
    claim: primaryClaim,
    realExit: false,
    server: {
      start(port) { started.push(port); },
      stop(port) { stopped.push(port); },
    },
  });

  assert.equal(result.role, 'primary');
  assert.deepEqual(started, [40816]);
  assert.equal(result.ctx.window.url, 'http://127.0.0.1:40816/');
  assert.notEqual(result.shell.port, 4247);
  assert.deepEqual(result.template.map((item) => item.label), ['Open', 'Quit']);
  assert.deepEqual(menuItems().map((item) => item.label), ['Open', 'Quit']);
  assert.equal(result.shortcut, GLOBAL_SHORTCUT);
  assert.equal(electron.registered.length, 1);
  assert.equal(electron.registered[0].accel, GLOBAL_SHORTCUT);
  assert.equal(result.ctx.window.shown, 1);

  result.template[0].click();
  electron.registered[0].fn();
  electron.app.handlers['second-instance']({}, ['electron', 'main.mjs', 'open']);
  electron.app.handlers['second-instance']({}, ['electron', 'main.mjs']);

  assert.deepEqual(started, [40816]);
  assert.deepEqual(stopped, []);
  assert.equal(result.shell.serversStarted, 1);
  assert.deepEqual(
    result.shell.decisions.filter((d) => d.action === 'reveal').map((d) => d.trigger),
    ['menu-open', 'shortcut', 'iahp-open', 'second-launch'],
  );
  assert.equal(result.ctx.window.url, 'http://127.0.0.1:40816/');
  const dashboardShown = result.ctx.window.shown;
  assert.equal(dashboardShown, 5);

  const usageShownBefore = result.ctx.usage.shown;
  result.tray.handlers.click();
  assert.equal(result.ctx.window.shown, dashboardShown);
  assert.equal(result.ctx.usage.shown, usageShownBefore + 1);
  assert.match(result.ctx.usage.file, /usage\/index\.html$/);
  assert.equal(result.ctx.window.url, 'http://127.0.0.1:40816/');
  assert.ok(!result.shell.decisions.filter((d) => d.action === 'usage').some((d) => d.effects.includes('show')));
  assert.deepEqual(result.template.map((item) => item.label), ['Open', 'Quit']);

  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 503, text: async () => '' });
  let fromIpc;
  let fromSnapshot;
  try {
    fromIpc = await electron.ipcMain.handlers.snapshot();
    fromSnapshot = await snapshot();
  } finally {
    globalThis.fetch = origFetch;
  }
  assert.deepEqual(fromIpc, fromSnapshot);
  assert.deepEqual(fromIpc.map((row) => row.name), PROVIDERS.map((p) => p.name));
  for (const row of fromIpc) {
    assert.equal(Object.hasOwn(row, 'token'), false);
    assert.equal(Object.hasOwn(row, 'secret'), false);
    assert.equal(Object.hasOwn(row, 'key'), false);
    assert.equal(typeof row.line, 'string');
  }

  let usagePrevented = false;
  result.ctx.usage.handlers.close({ preventDefault() { usagePrevented = true; } });
  assert.equal(usagePrevented, true);
  assert.equal(result.ctx.usage.hidden, 1);
  assert.equal(result.shell.serverUp, true);
  assert.deepEqual(stopped, []);

  let prevented = false;
  result.ctx.window.handlers.close({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(result.ctx.window.hidden, 1);
  assert.equal(result.shell.serverUp, true);
  assert.deepEqual(stopped, []);
  assert.ok(result.shell.decisions.some((d) => d.action === 'hide' && d.effects.includes('hide') && !d.effects.includes('stop-server')));

  electron.app.handlers['second-instance']({}, ['electron', 'main.mjs', 'hide']);
  assert.equal(result.shell.serverUp, true);
  assert.deepEqual(stopped, []);

  result.template[1].click();
  assert.deepEqual(stopped, [40816]);
  assert.equal(result.shell.serverUp, false);
  assert.equal(electron.app.quitCount, 1);
  assert.ok(result.shell.decisions.some((d) => d.action === 'quit' && d.effects.includes('stop-server')));
});

test('wire: a second process quits without starting a server', async () => {
  const electron = fakeElectron();
  electron.app.lock = false;
  const started = [];
  const result = await wire({
    electron,
    env: { IAHP_SERVER_PORT: '40816' },
    argv: ['electron', 'main.mjs'],
    claim: async () => ({ role: 'second', async close() {} }),
    realExit: false,
    server: { start(port) { started.push(port); }, stop() {} },
  });
  assert.equal(result.role, 'second');
  assert.deepEqual(started, []);
  assert.equal(result.shell.serversStarted, 0);
  assert.equal(electron.app.quitCount, 1);
});

test('a second claim delivers argv to the first shell and does not become primary', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iahp-shell-'));
  const got = [];
  const primary = await claimShell(dir, ['electron', 'main.mjs'], (argv) => got.push(argv));
  try {
    assert.equal(primary.role, 'primary');
    const open = await claimShell(dir, ['electron', 'main.mjs', 'open'], () => {});
    const again = await claimShell(dir, ['electron', 'main.mjs'], () => {});
    const hide = await claimShell(dir, ['electron', 'main.mjs', 'hide'], () => {});
    const quit = await claimShell(dir, ['electron', 'main.mjs', 'quit'], () => {});
    assert.equal(open.role, 'second');
    assert.equal(again.role, 'second');
    assert.equal(hide.role, 'second');
    assert.equal(quit.role, 'second');
    for (let i = 0; i < 20 && got.length < 4; i += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    assert.deepEqual(got, [
      ['electron', 'main.mjs', 'open'],
      ['electron', 'main.mjs'],
      ['electron', 'main.mjs', 'hide'],
      ['electron', 'main.mjs', 'quit'],
    ]);
  } finally {
    await primary.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('wire refuses port 4247 before any server spawn', async () => {
  const electron = fakeElectron();
  const started = [];
  await assert.rejects(
    () => wire({
      electron,
      env: { IAHP_SERVER_PORT: '4247' },
      argv: ['electron', 'main.mjs'],
      server: { start(port) { started.push(port); }, stop() {} },
    }),
    /4247/,
  );
  assert.deepEqual(started, []);
  assert.equal(electron.app.quitCount, 0);
});
