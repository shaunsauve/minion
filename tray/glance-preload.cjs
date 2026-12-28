const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("glance", {
  rows: () => ipcRenderer.invoke("glance"),
  height: (px) => ipcRenderer.send("glance-height", px),
  openApp: () => ipcRenderer.send("glance-open-app"),
  action: (what) => ipcRenderer.send("glance-action", what), // "settings" | "help" | "quit"
  hover: (id, top, height) => ipcRenderer.send("glance-hover", id, top, height),
  openAccount: (id) => ipcRenderer.send("glance-open-account", id),
  onRows: (fn) => ipcRenderer.on("glance-rows", (_event, rows) => fn(rows)),
  appearance: () => ipcRenderer.invoke("appearance"),
  onAppearance: (fn) => ipcRenderer.on("appearance", (_event, a) => fn(a)),
  openPlugin: (id, open) => ipcRenderer.send("glance-open-plugin", id, open),
  tabs: () => ipcRenderer.invoke("glance-tabs"),
  onTabs: (fn) => ipcRenderer.on("glance-tabs", (_event, list) => fn(list)),
  tabContent: (id) => ipcRenderer.invoke("glance-tab-content", id),
  onTabContent: (fn) => ipcRenderer.on("glance-tab-content", (_event, c) => fn(c)),
  onOpen: (fn) => ipcRenderer.on("glance-open", () => fn()),
  offer: () => ipcRenderer.invoke("app-update-offer"),
  onOffer: (fn) => ipcRenderer.on("app-update-offer", (_event, o) => fn(o)),
  install: () => ipcRenderer.invoke("app-update-install"),
  dismiss: () => ipcRenderer.invoke("app-update-dismiss"),
});
