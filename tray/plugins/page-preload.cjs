// PLUG-1 (P10): the one preload a plugin page gets. Its calls, and nothing else; which plugin a call is for is decided in main from the
// sender, never from anything the page says.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("minion", {
  call: (method, ...args) => ipcRenderer.invoke("plugin-call", String(method), args).catch((e) => { throw new Error(String(e?.message ?? e).replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, "")); }), // Electron prefixes every rejected invoke; pages show the plugin's own sentence
  // The plugin's own preferences (main decides which plugin from the sender): get() -> {values, preferences}, set(id, value) -> the stored values.
  prefs: {
    get: () => ipcRenderer.invoke("plugin-prefs-get"),
    set: (id, value) => ipcRenderer.invoke("plugin-prefs-set", String(id), value),
    onChange: (fn) => { ipcRenderer.on("plugin-prefs", (_event, values) => fn(values)); },
  },
  // Ask Minion to open this plugin's settings sheet (for a page that draws its own title row and its own cog). Which plugin is decided in main from the sender.
  ui: {
    openSettings: () => ipcRenderer.invoke("plugin-open-settings"),
    coverWindow: (on) => ipcRenderer.invoke("plugin-cover-window", on === true),
    openDialog: (opts) => ipcRenderer.invoke("plugin-open-dialog", opts),
  },
  on: (topic, fn) => { ipcRenderer.on("plugin-post", (_event, t, data) => { if (t === topic) fn(data); }); },
});
