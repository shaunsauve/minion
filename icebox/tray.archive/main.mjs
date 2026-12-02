// Electron shell. Wires the tray, the shortcut, and the single-instance lock
// to desktop/policy.mjs, and spawns _shared/iahp-server.sh. The window loads
// that server. Closing the window hides it. Quit stops the child server.
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createShell, menuItems, GLOBAL_SHORTCUT, choosePort, parseArgs } from './policy.mjs';
import { claimShell } from './instance.mjs';
import { snapshot } from './usage/fetch-usage.mjs';
import { forget, saveKey, writePlan } from './usage/sources.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = path.resolve(here, '..');
export const serverScript = path.join(repoRoot, '_shared', 'iahp-server.sh');

export function shellUserData(root = repoRoot) {
  const result = spawnSync(
    'git',
    ['-C', root, 'rev-parse', '--path-format=absolute', '--git-common-dir'],
    { encoding: 'utf8' },
  );
  if (result.status !== 0) {
    throw new Error('iahp shell: not a git repository');
  }
  return path.join(result.stdout.trim(), 'iahp-shell');
}

export function serverChild(spawn = spawnSync) {
  function run(command, port) {
    const chosen = choosePort(port);
    const env = { ...process.env, IAHP_SERVER_PORT: String(chosen) };
    delete env.IAHP_OPERATOR_SERVER;
    return spawn(serverScript, [command], { cwd: repoRoot, env, encoding: 'utf8' });
  }
  return {
    start(port) {
      const result = run('start', port);
      if (result.status !== 0) {
        throw new Error((result.stderr || result.stdout || 'iahp-server.sh start failed').trim());
      }
    },
    stop(port) {
      const result = run('stop', port);
      if (result.status !== 0) {
        throw new Error((result.stderr || result.stdout || 'iahp-server.sh stop failed').trim());
      }
    },
  };
}

function showWindow(win) {
  if (!win) return;
  if (typeof win.isMinimized === 'function' && win.isMinimized()) win.restore?.();
  win.show();
  win.focus?.();
}

export async function wire(opts) {
  const electron = opts.electron;
  const { app, BrowserWindow, Tray, Menu, globalShortcut, nativeImage, ipcMain } = electron;
  const env = opts.env ?? process.env;
  const argv = opts.argv ?? process.argv;
  const server = opts.server ?? serverChild();
  const shell = createShell(env.IAHP_SERVER_PORT);
  const ctx = { shell, server, quitting: false, window: null, usage: null };
  // Only the primary announces. A joiner has its own port and pid by the time this
  // runs, and the launcher returns on the first port line it sees. Announcing here
  // made a second unpinned launch look like a different shell.
  const announce = () => {
    console.error(`iahp shell: port ${shell.port} pid ${process.pid} ppid ${process.ppid}`);
  };

  const apply = (decision) => {
    if (decision.action === 'quit') ctx.quitting = true;
    for (const effect of decision.effects) {
      if (effect === 'start-server') server.start(shell.port);
      else if (effect === 'stop-server') server.stop(shell.port);
      else if (effect === 'show') showWindow(ctx.window);
      else if (effect === 'show-usage') showWindow(ctx.usage);
      else if (effect === 'hide') ctx.window?.hide();
      else if (effect === 'hide-usage') ctx.usage?.hide();
      else if (effect === 'quit-shell') leave('quit');
      else throw new Error(`iahp shell: unknown effect ${effect}`);
    }
    return decision;
  };

  // The close listener and the hide command are one path: hide, leave the server.
  const onClose = (event) => {
    if (ctx.quitting) return;
    event?.preventDefault?.();
    apply(shell.hide());
  };

  const leave = (why) => {
    console.error(`iahp shell: ${why}`);
    if (opts.realExit === false) {
      app.quit();
      return;
    }
    process.exit(0);
  };

  const userData = shellUserData();
  if (typeof app.setPath === 'function') app.setPath('userData', userData);
  if (typeof app.setName === 'function') app.setName('IAHP');

  const acceptArgv = (secondArgv) => {
    announce();
    console.error(`iahp shell: command ${JSON.stringify(secondArgv)}`);
    try {
      if (parseArgs(secondArgv).command === 'hide') {
        onClose({ preventDefault() {} });
        return;
      }
      apply(shell.handleArgv(secondArgv));
    } catch (err) {
      // A bad argv must not raise Electron's uncaught-exception dialog.
      console.error(err && err.stack ? err.stack : err);
    }
  };

  const claim = opts.claim ?? claimShell;
  const claimed = await claim(userData, argv, acceptArgv);
  ctx.claimed = claimed;
  if (claimed.role === 'second') {
    leave('second-exit');
    return { role: 'second', shell, ctx };
  }

  // After the socket claim, so a second process delivers the real argv and
  // exits before Electron rewrites it. Electron resolves `ready` only once
  // this module finishes evaluating; this call stays before whenReady.
  if (!app.requestSingleInstanceLock()) {
    await claimed.close?.();
    leave('second-exit');
    return { role: 'second', shell, ctx };
  }
  app.on('will-quit', () => claimed.close?.());

  app.on('second-instance', (_event, secondArgv) => acceptArgv(secondArgv));
  app.on('window-all-closed', () => {});
  app.on('will-quit', () => globalShortcut.unregisterAll?.());

  announce();

  // Boot before the window exists so a tray or shortcut failure cannot skip the server.
  const decision = shell.handleArgv(argv);
  if (decision.action === 'quit') {
    apply(decision);
  } else if (decision.action !== 'hide') {
    for (const effect of decision.effects) {
      if (effect === 'start-server') server.start(shell.port);
      else if (effect === 'stop-server') server.stop(shell.port);
    }
  }

  await app.whenReady();

  const image = nativeImage.createFromPath(path.join(here, 'iconTemplate.png'));
  image.setTemplateImage?.(true);
  ipcMain.handle('snapshot', () => snapshot());
  ipcMain.handle('use-local', (_e, id) => {
    writePlan(id, 'local');
    return snapshot();
  });
  ipcMain.handle('save-key', (_e, id, secret) => saveKey(id, secret).then(() => snapshot()));
  ipcMain.handle('forget', (_e, id) => forget(id).then(() => snapshot()));

  const tray = new Tray(image);
  tray.setToolTip?.('IAHP');
  const template = menuItems().map((item) => ({
    label: item.label,
    click: () => {
      if (item.trigger === 'quit') apply(shell.quit());
      else apply(shell.reveal(item.trigger));
    },
  }));
  tray.setContextMenu(Menu.buildFromTemplate(template));
  tray.on?.('click', () => apply(shell.usage()));
  app.dock?.hide?.();

  const registered = globalShortcut.register(GLOBAL_SHORTCUT, () => {
    apply(shell.reveal('shortcut'));
  });

  const win = new BrowserWindow({
    width: 1100,
    height: 760,
    show: false,
    title: 'IAHP',
    webPreferences: { nodeIntegration: false, contextIsolation: true },
  });
  ctx.window = win;
  win.on('close', onClose);
  win.webContents.on('did-finish-load', () => {
    console.error(`iahp shell: loaded ${win.webContents.getURL()}`);
  });
  win.webContents.on('did-fail-load', (_event, code, description, url) => {
    console.error(`iahp shell: load-failed ${code} ${url} ${description}`);
  });
  win.loadURL(`http://127.0.0.1:${shell.port}/`);

  const usageWin = new BrowserWindow({
    width: 720,
    height: 640,
    show: false,
    title: 'Plan usage',
    webPreferences: {
      preload: path.join(here, 'usage', 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  ctx.usage = usageWin;
  usageWin.on('close', (event) => {
    if (ctx.quitting) return;
    event?.preventDefault?.();
    apply(shell.hideUsage());
  });
  usageWin.loadFile(path.join(here, 'usage', 'index.html'));

  if (decision.effects.includes('show')) showWindow(win);

  return { role: 'primary', shell, ctx, tray, template, shortcut: GLOBAL_SHORTCUT, registered };
}

function isDirect() {
  const entry = process.argv[1];
  return Boolean(entry) && path.resolve(entry) === fileURLToPath(import.meta.url);
}

if (isDirect()) {
  const require = createRequire(import.meta.url);
  let imported;
  try {
    imported = require('electron');
  } catch (err) {
    console.error(err && err.stack ? err.stack : err);
    process.exit(1);
  }
  const electron = imported && imported.app ? imported : imported && imported.default;
  if (!electron?.app) {
    const keys = imported && typeof imported === 'object' ? Object.keys(imported).join(',') : typeof imported;
    console.error(`electron.app missing (${keys})`);
    process.exit(1);
  }
  // Not awaited. The entry module must finish evaluating before Electron will
  // resolve app.whenReady(); awaiting that promise here never returns.
  void wire({ electron }).catch((err) => {
    console.error(err && err.stack ? err.stack : err);
    process.exit(1);
  });
}
