const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("plans", {
  snapshot: () => ipcRenderer.invoke("snapshot"),
  useLocal: (id) => ipcRenderer.invoke("use-local", id),
  saveKey: (id, secret) => ipcRenderer.invoke("save-key", id, secret),
  forget: (id) => ipcRenderer.invoke("forget", id),
});
