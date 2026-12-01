import { app, BrowserWindow, ipcMain } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { snapshot } from "./fetch-usage.mjs";
import { forget, saveKey, writePlan } from "./sources.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

function createWindow() {
  const win = new BrowserWindow({
    width: 720,
    height: 640,
    title: "Plan usage",
    webPreferences: {
      preload: path.join(here, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.loadFile(path.join(here, "index.html"));
}

app.whenReady().then(() => {
  ipcMain.handle("snapshot", () => snapshot());
  ipcMain.handle("use-local", (_e, id) => {
    writePlan(id, "local");
    return snapshot();
  });
  ipcMain.handle("save-key", (_e, id, secret) => saveKey(id, secret).then(() => snapshot()));
  ipcMain.handle("forget", (_e, id) => forget(id).then(() => snapshot()));
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => app.quit());
