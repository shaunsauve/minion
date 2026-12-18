// The details card (E37). Receives one payload of words, numbers and times (glance spec R9); sends two booleans/ids back.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("card", {
  onShow: (fn) => ipcRenderer.on("card-show", (_event, payload) => fn(payload)),
  // The page has no Node. The extras heading is this process's OS, not navigator.platform.
  platform: process.platform,
  pointer: (inside) => ipcRenderer.send("card-pointer", Boolean(inside)),
  size: (id, height) => ipcRenderer.send("card-size", id, height),
  appearance: () => ipcRenderer.invoke("appearance"),
  onAppearance: (fn) => ipcRenderer.on("appearance", (_event, a) => fn(a)),
  signIn: (id) => ipcRenderer.send("card-signin", id),
  openPlugin: (plugin, open) => ipcRenderer.send("card-open-plugin", plugin, open),
});
