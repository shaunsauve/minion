const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("glance", {
  rows: () => ipcRenderer.invoke("glance"),
  height: (px) => ipcRenderer.send("glance-height", px),
  onRows: (fn) => ipcRenderer.on("glance-rows", (_event, rows) => fn(rows)),
  onOpen: (fn) => ipcRenderer.on("glance-open", () => fn()),
});
