// PLUG-1 (P10): the one preload a plugin page gets. Two calls and nothing else; which plugin a call is for is decided in main from the
// sender, never from anything the page says.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("minion", {
  call: (method, ...args) => ipcRenderer.invoke("plugin-call", String(method), args),
  on: (topic, fn) => { ipcRenderer.on("plugin-post", (_event, t, data) => { if (t === topic) fn(data); }); },
});
