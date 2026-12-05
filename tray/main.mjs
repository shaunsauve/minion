// minion-watch: a menu-bar icon. One click shows the usage left for each registered agent.
// The fetchers in ./usage/ came from the previous desktop app, promoted out of the
// icebox — nothing here copies or restyles them.
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { FETCHERS, snapshot } from "./usage/fetch-usage.mjs";
import { REFRESH_MS, createRefresher } from "./refresh.mjs";
import { paneStatus, saveKey } from "./usage/sources.mjs";

const require = createRequire(import.meta.url);
const { app, BrowserWindow, Tray, nativeImage, ipcMain, screen } = require("electron");

const here = path.dirname(fileURLToPath(import.meta.url));

// snapshot() marks an agent it has no plan and no local login for
// with this line. Until E33.4 registers agents from the app, "registered" means
// every row that is not that one.
const NOT_REGISTERED = "Not registered.";

export function registeredRows(rows) {
  return rows.filter((row) => row.line !== NOT_REGISTERED);
}

// Only these four fields cross into the popover. Credentials never leave the fetchers.
function glanceRows(rows) {
  return registeredRows(rows).map(({ id, name, ok, line }) => ({ id, name, ok, line }));
}

// Rounds, held answers and retry-after live in refresh.mjs; this file only wires it.
const refresher = createRefresher({
  snapshot,
  fetchers: FETCHERS,
  onRows: (rows) => {
    if (glance && !glance.isDestroyed() && glance.isVisible()) glance.webContents.send("glance-rows", glanceRows(rows));
  },
});

let tray = null;
let glance = null;
let appWindow = null;

function anchor(win) {
  const bounds = tray.getBounds();
  const area = screen.getDisplayNearestPoint({ x: bounds.x, y: bounds.y }).workArea;
  const [width, height] = win.getSize();
  const centred = bounds.x + bounds.width / 2 - width / 2;
  const x = Math.round(Math.min(Math.max(centred, area.x), area.x + area.width - width));
  const y = Math.round(bounds.y + bounds.height + 4);
  win.setPosition(x, y);
}

function ensureGlance() {
  if (glance) return glance;
  glance = new BrowserWindow({
    width: 300,
    height: 60,
    show: false,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    fullscreenable: false,
    webPreferences: {
      preload: path.join(here, "glance-preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  glance.loadFile(path.join(here, "glance.html"));
  glance.on("blur", () => glance.hide());
  return glance;
}

// This is what a click on the icon calls.
export function showGlance() {
  const win = ensureGlance();
  anchor(win);
  win.show();
  win.focus();
  win.webContents.send("glance-open");
}

// This is what a double-click on the icon calls. One window: a second call focuses it.
export function showApp() {
  if (glance?.isVisible()) glance.hide();
  if (appWindow) {
    appWindow.show();
    appWindow.focus();
    return;
  }
  appWindow = new BrowserWindow({
    width: 440,
    height: 420,
    webPreferences: {
      preload: path.join(here, "app-preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  appWindow.loadFile(path.join(here, "app.html"));
  appWindow.on("focus", () => appWindow.webContents.send("app-focus"));
  appWindow.on("closed", () => { appWindow = null; });
}

ipcMain.handle("app-status", () => paneStatus());
// The key goes straight to the keychain; the answer is status rows only, even on failure.
ipcMain.handle("app-save-minimax-key", async (_event, value) => {
  let error = "";
  try {
    await saveKey("minimax", value);
    refresher.forget("minimax"); // a new key is a new credential: the next click asks with it
  } catch {
    error = "Could not save the key."; // fixed sentence: an error's text could carry the secret
  }
  return { rows: await paneStatus(), error };
});

// The rows held now (null until the first round finishes); the click also queues a round behind them.
ipcMain.handle("glance", () => {
  const rows = refresher.click();
  return rows && glanceRows(rows);
});
ipcMain.on("glance-height", (_event, height) => {
  if (!glance) return;
  const [width] = glance.getSize();
  glance.setSize(width, Math.max(40, Math.ceil(Number(height) || 40)));
  anchor(glance);
});

// A tray app outlives its popover, so closing the popover must not quit.
app.on("window-all-closed", () => {});

app.whenReady().then(() => {
  refresher.refresh(true);
  setInterval(() => refresher.refresh(true), REFRESH_MS);
  const image = nativeImage.createFromPath(path.join(here, "iconTemplate.png"));
  image.setTemplateImage?.(true);
  tray = new Tray(image);
  tray.setToolTip?.("minion-watch");
  tray.on("click", () => showGlance());
  tray.on("double-click", () => showApp());
  app.dock?.hide?.();
});
