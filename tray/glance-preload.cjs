const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("glance", {
  rows: () => ipcRenderer.invoke("glance"),
  height: (px) => ipcRenderer.send("glance-height", px),
  settings: () => ipcRenderer.send("glance-settings"),
  hover: (id, top, height) => ipcRenderer.send("glance-hover", id, top, height),
  openAccount: (id) => ipcRenderer.send("glance-open-account", id),
  onRows: (fn) => ipcRenderer.on("glance-rows", (_event, rows) => fn(rows)),
  appearance: () => ipcRenderer.invoke("appearance"),
  onAppearance: (fn) => ipcRenderer.on("appearance", (_event, a) => fn(a)),
  openPlugin: (id) => ipcRenderer.send("glance-open-plugin", id),
  sections: () => ipcRenderer.invoke("glance-sections"),
  onSections: (fn) => ipcRenderer.on("glance-sections", (_event, s) => fn(s)),
  onOpen: (fn) => ipcRenderer.on("glance-open", () => fn()),
});
