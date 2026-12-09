// Rows are words only (R9). The one thing that crosses toward main is a typed MiniMax key.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("app", {
  icons: () => ipcRenderer.invoke("app-icons"),
  accounts: () => ipcRenderer.invoke("app-accounts"),
  account: (id) => ipcRenderer.invoke("app-account", id),
  history: (range, accountId) => ipcRenderer.invoke("app-history", range, accountId),
  repos: (range, accountId) => ipcRenderer.invoke("app-repos", range, accountId),
  add: (provider, name) => ipcRenderer.invoke("app-add", provider, name),
  rename: (id, name) => ipcRenderer.invoke("app-rename", id, name),
  remove: (id) => ipcRenderer.invoke("app-remove", id),
  reauth: (id) => ipcRenderer.invoke("app-reauth", id),
  saveKey: (id, value) => ipcRenderer.invoke("app-save-key", id, value),
  rescan: () => ipcRenderer.invoke("app-rescan"),
  importOffer: () => ipcRenderer.invoke("app-import-offer"),
  importLogins: (ticked) => ipcRenderer.invoke("app-import", ticked),
  skipImport: () => ipcRenderer.invoke("app-import-skip"),
  renewals: () => ipcRenderer.invoke("app-renewals"),
  setRenewal: (id, date, cycle) => ipcRenderer.invoke("app-set-renewal", id, date, cycle),
  clearRenewal: (id) => ipcRenderer.invoke("app-clear-renewal", id),
  mode: () => ipcRenderer.invoke("app-mode"),
  endWizard: () => ipcRenderer.invoke("app-wizard-end"),
  signInStart: (id) => ipcRenderer.invoke("app-signin-start", id),
  signInCancel: (id) => ipcRenderer.invoke("app-signin-cancel", id),
  signInCode: (id, text) => ipcRenderer.invoke("app-signin-code", id, text),
  signInOpen: (id) => ipcRenderer.invoke("app-signin-open", id),
  // E39 slice C: which browser-reported site has several accounts to choose from, and the operator's choice.
  linksPending: () => ipcRenderer.invoke("app-links-pending"),
  link: (subj, acct, accountId) => ipcRenderer.invoke("app-link", subj, acct, accountId),
  onChanged: (fn) => ipcRenderer.on("app-changed", () => fn()),
  onShowAccount: (fn) => ipcRenderer.on("app-show-account", (_event, id) => fn(id)),
  onFocus: (fn) => ipcRenderer.on("app-focus", () => fn()),
});
