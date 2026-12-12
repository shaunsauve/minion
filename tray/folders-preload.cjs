// The Project folders window's one bridge (docs/specs/minion-projects.md R19). Ids and `~` paths only; main maps an id back to the folder.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("folders", {
  state: () => ipcRenderer.invoke("folders-state"),
  approve: (id) => ipcRenderer.invoke("folders-approve", id),
  ignore: (id) => ipcRenderer.invoke("folders-ignore", id),
  restore: (id) => ipcRenderer.invoke("folders-restore", id),
  add: () => ipcRenderer.invoke("folders-add"),
  remove: (id) => ipcRenderer.invoke("folders-remove", id),
  search: () => ipcRenderer.invoke("folders-search"),
  onChanged: (fn) => ipcRenderer.on("folders-changed", () => fn()),
});
