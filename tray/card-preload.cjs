// The details card (E37). Receives one payload of words, numbers and times (glance spec R9); sends two booleans/ids back.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("card", {
  onShow: (fn) => ipcRenderer.on("card-show", (_event, payload) => fn(payload)),
  pointer: (inside) => ipcRenderer.send("card-pointer", Boolean(inside)),
  size: (id, height) => ipcRenderer.send("card-size", id, height),
  signIn: (id) => ipcRenderer.send("card-signin", id),
});
