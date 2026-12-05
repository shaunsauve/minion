// Only status and the MiniMax key's one-way trip cross this boundary.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("app", {
  status: () => ipcRenderer.invoke("app-status"),
  saveMinimaxKey: (value) => ipcRenderer.invoke("app-save-minimax-key", value),
  onFocus: (fn) => ipcRenderer.on("app-focus", () => fn()),
});
