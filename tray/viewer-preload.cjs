// The SKILL.md viewer's one bridge (operator 2026-12-16): the document main opened this window for. Nothing else.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("viewer", {
  doc: () => ipcRenderer.invoke("viewer-doc"),
});
