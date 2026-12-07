const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("glance", {
  rows: () => ipcRenderer.invoke("glance"),
  height: (px) => ipcRenderer.send("glance-height", px),
  settings: () => ipcRenderer.send("glance-settings"),
  hover: (id, top, height) => ipcRenderer.send("glance-hover", id, top, height),
  openAccount: (id) => ipcRenderer.send("glance-open-account", id),
  onRows: (fn) => ipcRenderer.on("glance-rows", (_event, rows) => fn(rows)),
  onOpen: (fn) => ipcRenderer.on("glance-open", () => fn()),
});
