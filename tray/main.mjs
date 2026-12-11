// minion: a menu-bar icon. One click shows the usage left for each registered agent.
// The fetchers in ./usage/ came from the previous desktop app, promoted out of the
// icebox — nothing here copies or restyles them.
import { sparkWindows } from "./sparkspan.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { FETCHERS, snapshot } from "./usage/fetch-usage.mjs";
import { REFRESH_MS, createRefresher, glanceRows as buildRows } from "./refresh.mjs";
import { newestWeb, projectUsage, projectsUsed, query as queryHistory, record as recordHistory, knownRepoNames, recordNames, repos as repoRows, trim as trimHistory } from "./history/store.mjs";
import { addPaths, cleanRegistry, findCandidates, forgetRoot, ignoreProject, mergeProjects, rememberRoot, removeProject, tagCandidates, tilde as tildePath, unignoreProject, idOf } from "./projects/registry.mjs";
import { sameLogin, scan as scanLogs } from "./history/logs.mjs";
import { renewals as buildRenewals } from "./usage/renewals.mjs";
import { signals } from "./usage/signals.mjs";
import { cleanSettings, decide as decideAlerts, readJson, writeJson } from "./alerts.mjs";
import { cleanAppearance, levelsOf, payloadOf } from "./appearance.mjs";
import { createHoverCard } from "./hovercard.mjs";
import { createSignIn } from "./usage/signin.mjs";
import { createLinks } from "./hub/links.mjs";
import { createRecords } from "./hub/records.mjs";
import { createHub } from "./hub/server.mjs";
import { claimHub } from "./hub/socket.mjs";
import { PROVIDERS, accountStatus, cliLogins, loginOf, addAccount, defaultName, importLogins, importOffer, importPending, paneRows, readAccounts, reauthAccount, removeAccount, renameAccount, saveKey, setRenewal, clearRenewal, skipImport, usageRoot } from "./usage/sources.mjs";

const require = createRequire(import.meta.url);
const { app, BrowserWindow, Tray, nativeImage, ipcMain, screen, shell, Menu, Notification, dialog } = require("electron");

const here = path.dirname(fileURLToPath(import.meta.url));

// productName ("Minion") would move Electron's userData; keep the folder named minion-watch, where existing installs keep the operator's app state.
// MINION_USER_DATA is a test/isolation override so a scratch launch never writes the operator's real userData.
app.setPath("userData", process.env.MINION_USER_DATA || path.join(app.getPath("appData"), "minion-watch"));
if (process.env.IAHP_SHOW_USERDATA) console.log("userData:", app.getPath("userData"));

// Icons are our own monochrome SVG files; markup crosses so the page can colour it with its text colour.
const iconCache = new Map();
export function iconSvg(provider) {
  if (!iconCache.has(provider)) {
    let svg = "";
    try { svg = fs.readFileSync(path.join(here, "icons", `${provider}.svg`), "utf8"); } catch { /* no icon */ }
    iconCache.set(provider, svg);
  }
  return iconCache.get(provider);
}

// Only these fields cross into the popover (glance spec R9). Credentials never leave the fetchers.
// E39 H10: the browser's reported windows ride beside the fetched ones as their own web bars.
// E45: the yellow and red lines come from the Appearance settings (appearance.mjs), so every level below is computed here.
const glanceRows = (rows) => buildRows(rows, refresher.windows(), iconSvg, newestWeb(), levelsOf(appearanceNow()));

// Test-only: IAHP_FAKE_USAGE=<json file of {accountId: {ok, line, windows}}> answers for the listed accounts
// without credentials or a network call. Inert unless the variable is set; used by the E37 live check.
const fakeUsage = (() => {
  if (!process.env.IAHP_FAKE_USAGE) return null;
  try { return JSON.parse(fs.readFileSync(process.env.IAHP_FAKE_USAGE, "utf8")); } catch { return null; }
})();
const fakeFetchers = fakeUsage && Object.fromEntries(Object.keys(FETCHERS).map((p) => [p, async (_cred, account) => fakeUsage[account.id]]));
const fakeSnapshot = fakeUsage && (async ({ fetchers }) => {
  const rows = [];
  for (const { id, provider, name } of readAccounts()) {
    if (!fakeUsage[id]) { rows.push({ id, provider, name, ok: false, line: "Not signed in." }); continue; }
    const usage = await fetchers[provider]({}, { id, provider, name });
    rows.push({ id, provider, name, ok: Boolean(usage.ok), line: usage.line || "No usage." });
  }
  return rows;
});

// Rounds, held answers and retry-after live in refresh.mjs; this file only wires it.
// History (docs/specs/minion-history.md): a real fetch is recorded; a held answer never reaches onAnswer (R1).
// The first round of a calendar month trims whole months past 13 (R10). A disk error never stops a round.
let trimmedMonth = "";
// R9: one log scan after each round, on its own promise chain so two never overlap and a round never waits for one.
// One waiting is enough: it reads whatever the logs hold when it starts.
let scanChain = Promise.resolve();
let scanWaiting = false;
function queueScan() {
  if (scanWaiting) return;
  scanWaiting = true;
  scanChain = scanChain.then(async () => {
    scanWaiting = false;
    try { await scanLogs(readAccounts(), await cliLogins()); } catch { /* history is best effort */ }
  });
}
const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

// E44 (docs/specs/minion-alerts.md): low-usage and reset alerts. alerts.mjs decides; this only shows and keeps.
// Both files sit in userData: the settings the operator chose, and what has already been said (so a restart is quiet).
const alertFile = (name) => path.join(app.getPath("userData"), name);
let alertSettings = null;
let alertState = null;
const liveNotes = new Set(); // a Notification collected before the click would lose its handler
const settingsNow = () => (alertSettings ??= cleanSettings(readJson(alertFile("alert-settings.json"), {})));
function showNote(note, onClick) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title: note.title, body: note.body }); // no sound option: the macOS default applies
  liveNotes.add(n);
  n.on("click", onClick);
  n.on("close", () => liveNotes.delete(n));
  n.show();
}
function runAlerts(rows) {
  try {
    alertState ??= readJson(alertFile("alert-state.json"), { windows: {} });
    const held = new Set(rows.filter((r) => (refresher.notBefore(r.id) ?? 0) > Date.now()).map((r) => r.id));
    const res = decideAlerts({ state: alertState, settings: settingsNow(), rows: rows.map((r) => ({ ...r, held: held.has(r.id) })), now: Date.now(), levels: levelsOf(appearanceNow()) });
    alertState = res.state;
    writeJson(alertFile("alert-state.json"), alertState);
    for (const note of res.notes) showNote(note, () => showApp({ view: "account", id: note.id }));
  } catch { /* an alert must never stop a round */ }
}

// E45 (docs/specs/minion-appearance.md): window colours, the yellow and red lines, pinned repo colours. appearance.mjs cleans and derives;
// this keeps appearance.json in userData and tells every window. Only hex colours, whole numbers and repo names cross.
let appearance = null;
const appearanceNow = () => (appearance ??= cleanAppearance(readJson(alertFile("appearance.json"), {})));
// The hub relay answers from disk when this app is not running; it reads the yellow and red lines from here so its levels still follow Appearance.
const shareLevels = () => { try { writeJson(path.join(usageRoot(), "levels.json"), levelsOf(appearanceNow())); } catch { /* the relay falls back to 20 and 10 */ } };
const appearancePayload = () => payloadOf(appearanceNow());
let cardShownId = null;

const refresher = createRefresher({
  snapshot: fakeSnapshot ?? snapshot,
  fetchers: fakeFetchers ?? FETCHERS,
  onAnswer: (id, usage, at) => {
    recordHistory(id, at, usage?.windows ?? { err: usage?.error || usage?.line || "no answer" });
  },
  onRows: (rows) => {
    try {
      const month = new Date().toISOString().slice(0, 7);
      if (month !== trimmedMonth) { trimmedMonth = month; trimHistory(); }
      recordNames(rows);
    } catch { /* history is best effort */ }
    queueScan();
    runAlerts(glanceRows(rows));
    if (glance && !glance.isDestroyed() && glance.isVisible()) glance.webContents.send("glance-rows", glanceRows(rows));
  },
});

let tray = null;
let glance = null;
let appWindow = null;
let card = null;
// The wizard (E35.6) runs in the app window on the launch that finds accounts.json absent. It ends on
// "Open Accounts", on Set up later, or when the window is closed.
let wizardActive = false;
const WIZARD_SIZE = { width: 440, height: 560 };
const ACCOUNTS_SIZE = { width: 720, height: 480 };

function anchor(win) {
  const bounds = tray.getBounds();
  const area = screen.getDisplayNearestPoint({ x: bounds.x, y: bounds.y }).workArea;
  const [width, height] = win.getSize();
  const centred = bounds.x + bounds.width / 2 - width / 2;
  const x = Math.round(Math.min(Math.max(centred, area.x), area.x + area.width - width));
  const y = Math.round(bounds.y + bounds.height + 4);
  win.setPosition(x, y);
}

function ensureGlance() {
  if (glance) return glance;
  glance = new BrowserWindow({
    width: 320,
    height: 60,
    show: false,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    fullscreenable: false,
    webPreferences: {
      preload: path.join(here, "glance-preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  glance.loadFile(path.join(here, "glance.html"));
  glance.on("blur", () => glance.hide());
  glance.on("hide", hideCard);
  return glance;
}

// E37: the details card is its own window beside the glance, so a hover never grows the glance (spec R5).
function ensureCard() {
  if (card) return card;
  card = new BrowserWindow({
    width: 300,
    height: 120,
    show: false,
    frame: false,
    resizable: false,
    focusable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: true,
    fullscreenable: false,
    webPreferences: {
      preload: path.join(here, "card-preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  card.loadFile(path.join(here, "card.html"));
  return card;
}

function hideCard() { hoverCard.hide(); }

// On the glance's left when there is room, else its right; 6 pt away, level with the hovered row, inside the work area.
function placeCard(rowTop) {
  const [gx, gy] = glance.getPosition();
  const [gw] = glance.getSize();
  const [cw, ch] = card.getSize();
  const area = screen.getDisplayNearestPoint({ x: gx, y: gy }).workArea;
  const left = gx - 6 - cw;
  const x = left >= area.x ? left : gx + gw + 6;
  const y = Math.round(Math.min(Math.max(gy + rowTop, area.y), area.y + area.height - ch));
  card.setPosition(Math.round(x), y);
}

async function cardPayload(id) {
  const account = accountById(id);
  if (!account) return null;
  const rows = glanceRows(refresher.rows() ?? []);
  const row = rows.find((r) => r.id === id);
  const to = Date.now();
  const hist = queryHistory("24h", id).accounts.find((a) => a.id === id);
  const login = await loginOf(account);
  const windows = sparkWindows(hist?.windows, to, row?.windows ?? [], login);
  const notBefore = refresher.notBefore(id);
  return {
    id, provider: account.provider, name: account.name, icon: iconSvg(account.provider), now: to,
    windows: row?.windows ?? [],
    spark: { windows },
    login,
    checkedAt: refresher.checkedAt(id),
    heldUntil: notBefore && notBefore > to ? notBefore : null,
    heldWhy: notBefore && notBefore > to ? refresher.heldLine(id) : null,
    levels: levelsOf(appearanceNow()), // the yellow and red lines the card draws its bands at
  };
}

// This is what a click on the icon calls.
export function showGlance() {
  const win = ensureGlance();
  anchor(win);
  win.show();
  win.focus();
  win.webContents.send("glance-open");
}

// This is what a double-click on the icon calls. One window: a second call focuses it.
// opts.view "account" (E37) opens it on that account's dashboard; the wizard is never interrupted by it.
export function showApp(opts = {}) {
  if (glance?.isVisible()) glance.hide();
  const toAccount = opts.view === "account" && opts.id ? String(opts.id) : null;
  if (appWindow) {
    appWindow.show();
    appWindow.focus();
    if (toAccount && !wizardActive) showAccountView(toAccount);
    return;
  }
  wizardActive = importPending();
  appWindow = new BrowserWindow({
    ...(wizardActive
      ? { ...WIZARD_SIZE, resizable: false, title: "Set up Minion" }
      : { ...ACCOUNTS_SIZE, resizable: true, minWidth: ACCOUNTS_SIZE.width, minHeight: ACCOUNTS_SIZE.height }),
    webPreferences: {
      preload: path.join(here, "app-preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  appWindow.loadFile(path.join(here, "app.html"));
  if (toAccount && !wizardActive) appWindow.webContents.once("did-finish-load", () => showAccountView(toAccount));
  appWindow.on("focus", () => appWindow.webContents.send("app-focus"));
  appWindow.on("closed", () => {
    appWindow = null;
    // Closing the window mid-wizard counts as Set up later: the wizard does not open again, Import… is still there.
    const unfinished = wizardActive && importPending();
    wizardActive = false;
    if (unfinished) skipImport().catch(() => {});
  });
}

// The dashboard needs room for its charts: grow to 600 tall when shorter, then tell the page.
function showAccountView(id) {
  if (!appWindow || appWindow.isDestroyed()) return;
  const [width, height] = appWindow.getSize();
  if (height < 600) appWindow.setSize(width, 600);
  appWindow.webContents.send("app-show-account", id);
}

// The wizard hands over to Accounts in the same window: resizable again, 720 x 480 at least.
async function endWizard() {
  if (importPending()) await skipImport(); // nothing was imported: write accounts.json as Set up later does
  wizardActive = false;
  if (!appWindow || appWindow.isDestroyed()) return;
  appWindow.setResizable(true);
  appWindow.setMinimumSize(ACCOUNTS_SIZE.width, ACCOUNTS_SIZE.height);
  appWindow.setSize(ACCOUNTS_SIZE.width, ACCOUNTS_SIZE.height);
}

// Every pane call answers with fresh rows and the provider list; errors are fixed sentences or R4's own
// (which name only what the operator typed), never a key.
// Each account's sign-in runs here (E35.8). A change in a child's state, or its exit, tells the window to re-read.
const signIn = createSignIn({
  status: (account) => accountStatus(account),
  onChange: (id) => {
    if (appWindow && !appWindow.isDestroyed()) appWindow.webContents.send("app-changed");
    if (!signIn.view(id).error && signIn.view(id).state === "idle") roundSoon();
  },
});
app.on("before-quit", () => signIn.stopAll());

const paneState = async (error = "") => ({
  rows: (await paneRows()).map((row) => ({ ...row, signin: signIn.view(row.id) })),
  providers: PROVIDERS.map(({ id, name }) => ({ id, name, next: defaultName(readAccounts(), id) })),
  error,
});
const mutate = (fn, fallback) => async (_event, ...args) => {
  let error = "";
  try {
    await fn(...args);
  } catch (e) {
    error = e?.refusal ? e.message : fallback;
  }
  return paneState(error);
};
// A changed set of accounts changes the glance too, so ask for a round rather than wait for the timer.
const roundSoon = () => refresher.refresh(true).catch(() => {});

// E42: main builds the calendar, the page draws it. A refusal comes back as `error`, never a throw.
const renewalState = (error = "") => ({ ...buildRenewals(readAccounts(), localToday(), signals.view()), error });
const renewalMutate = (fn) => async (_event, ...args) => {
  let error = "";
  try { fn(...args.map(String)); } catch (e) { error = e?.refusal ? e.message : "Could not save the renewal date."; }
  return renewalState(error);
};
ipcMain.handle("app-renewals", () => renewalState());
ipcMain.handle("app-set-renewal", renewalMutate((id, date, cycle) => setRenewal(id, date, cycle)));
ipcMain.handle("app-clear-renewal", renewalMutate((id) => clearRenewal(id)));

// E44: ids, booleans and numbers only cross (R9). A page's answer is cleaned before it is kept.
const alertsPayload = async () => ({
  settings: settingsNow(),
  accounts: readAccounts().map(({ id, name, provider }) => ({ id, name, provider })),
});
ipcMain.handle("app-alerts", () => alertsPayload());
ipcMain.handle("app-alerts-set", (_event, next) => {
  alertSettings = cleanSettings(next);
  try { writeJson(alertFile("alert-settings.json"), alertSettings); } catch { /* the choice still holds until quit */ }
  return alertsPayload();
});
ipcMain.handle("app-appearance", () => ({ ...appearancePayload(), seen: knownRepoNames() }));
ipcMain.handle("appearance", () => appearancePayload());
ipcMain.handle("app-appearance-set", (_event, next) => {
  appearance = cleanAppearance(next);
  try { writeJson(alertFile("appearance.json"), appearance); } catch { /* the choice still holds until quit */ }
  shareLevels();
  const payload = appearancePayload();
  for (const w of [glance, card, appWindow]) if (w && !w.isDestroyed()) w.webContents.send("appearance", payload);
  // Levels ride on the rows, so rebuild what is on screen now rather than at the next round.
  const rows = refresher.rows();
  if (rows && glance && !glance.isDestroyed() && glance.isVisible()) glance.webContents.send("glance-rows", glanceRows(rows));
  if (cardShownId && card && !card.isDestroyed() && card.isVisible()) cardPayload(cardShownId).then((p) => { if (p) card.webContents.send("card-show", p); }).catch(() => {});
  return { ...payload, seen: knownRepoNames() };
});
ipcMain.handle("app-alerts-test", () => {
  showNote({ title: "Minion: test alert", body: "This is how a low-usage alert looks. Click to open Minion." }, () => showApp());
});

// E46 (docs/specs/minion-projects.md): the Projects topic. The registry (projects.json) and the code-stats cache live in userData;
// the page only ever gets ids and `~` paths (R14), and main maps an id back to the real path from the last listing.
const registryNow = () => cleanRegistry(readJson(alertFile("projects.json"), {}));
const saveRegistry = (reg) => { try { writeJson(alertFile("projects.json"), reg); } catch { /* the change holds until quit only if saved; a failed write is silent like the other settings files */ } };
const projectIndex = new Map(); // id -> list entry (with its real path), from the last listing
const home = os.homedir();
const shapeProject = (p) => ({ id: p.id, name: p.name, path: tildePath(p.path, home), exists: p.exists, source: p.source, discovered: p.discovered, accounts: Object.entries(p.accounts).sort((a, b) => b[1] - a[1]).map(([a]) => a), tokens30: p.tokens30, last: p.last });
const projectList = () => {
  const reg = registryNow();
  const { projects, ignored } = mergeProjects(projectsUsed(), reg, { home });
  projectIndex.clear();
  for (const p of projects) projectIndex.set(p.id, p);
  for (const p of ignored) projectIndex.set(p.id, { ...p, ignoredEntry: true });
  return { projects: projects.map(shapeProject), ignored: ignored.map((p) => ({ id: p.id, name: p.name, path: tildePath(p.path, home) })), roots: reg.scanRoots.map((r) => tildePath(r, home)) };
};
const projectOf = (id) => { if (!projectIndex.has(String(id))) projectList(); return projectIndex.get(String(id)) ?? null; };
let pendingCandidates = new Map(); // id -> real path, from the last scan sheet
const candidatePayload = (tagged) => { pendingCandidates = new Map(tagged.map((c) => [idOf(c.path), c.path])); return tagged.map((c) => ({ id: idOf(c.path), name: path.basename(c.path), path: tildePath(c.path, home), markers: c.markers, state: c.state })); };
const scanRoot = (root) => {
  const { candidates, partial } = findCandidates(root);
  return { tagged: tagCandidates(candidates, registryNow(), [...projectIndex.values()].filter((p) => !p.ignoredEntry).map((p) => p.path)), partial };
};
const pickFolders = async (multi) => {
  const res = await dialog.showOpenDialog(appWindow && !appWindow.isDestroyed() ? appWindow : undefined, { properties: ["openDirectory", ...(multi ? ["multiSelections", "createDirectory"] : [])], title: multi ? "Add projects" : "Scan this folder for projects" });
  return res.canceled ? [] : res.filePaths;
};
// Stats (R10, R13): a worker thread per scan, one at a time per project (a second request joins it), 60 s at most.
const statsFile = () => alertFile("project-stats.json");
let statsCache = null;
const statsInflight = new Map();
const runStats = (root, knownKey, force) => new Promise((resolve) => {
  const w = new Worker(new URL("./projects/worker.mjs", import.meta.url), { workerData: { root, knownKey, force } });
  const timer = setTimeout(() => { w.terminate(); resolve({ error: "Took too long (over 60 s). Try again." }); }, 60_000);
  w.once("message", (m) => { clearTimeout(timer); resolve(m); });
  w.once("error", () => { clearTimeout(timer); resolve({ error: "Could not read this folder." }); });
});
async function projectStats(id, force) {
  const p = projectOf(id);
  if (!p || p.ignoredEntry) return { error: "Unknown project." };
  if (!p.exists) return { missing: true };
  statsCache ??= readJson(statsFile(), {});
  if (statsInflight.has(p.id)) return statsInflight.get(p.id);
  const job = (async () => {
    const hit = statsCache[p.id];
    const res = await runStats(p.path, hit?.key ?? null, !!force);
    if (res.unchanged && hit) return hit.stats;
    if (res.error || res.unchanged) return { error: res.error ?? "No answer." };
    statsCache[p.id] = { key: res.key, stats: res };
    try { writeJson(statsFile(), statsCache); } catch { /* the cache is only a speed-up */ }
    return res;
  })().finally(() => statsInflight.delete(p.id));
  statsInflight.set(p.id, job);
  return job;
}
ipcMain.handle("app-projects", () => projectList());
ipcMain.handle("app-project", (_event, id, range) => {
  const p = projectOf(id);
  if (!p || p.ignoredEntry) return null;
  return { project: shapeProject(p), usage: projectUsage(p.path, String(range)) };
});
ipcMain.handle("app-project-stats", (_event, id, force) => projectStats(id, force));
ipcMain.handle("app-project-reveal", (_event, id) => { const p = projectOf(id); if (p && !p.ignoredEntry && p.exists) shell.showItemInFolder(p.path); });
ipcMain.handle("app-project-add", async () => {
  const picked = await pickFolders(true);
  let refused = [];
  if (picked.length) { const r = addPaths(registryNow(), picked, "manual", { home }); saveRegistry(r.reg); refused = r.refused.map((x) => `${path.basename(x.path)}: ${x.why}`); }
  return { ...projectList(), refused };
});
ipcMain.handle("app-project-scan-pick", async () => {
  const [root] = await pickFolders(false);
  if (!root) return null;
  saveRegistry(rememberRoot(registryNow(), root));
  projectList();
  const { tagged, partial } = scanRoot(root);
  return { root: tildePath(root, home), candidates: candidatePayload(tagged), partial };
});
// R7: Rescan re-reads the logs and every remembered root; what it finds is offered, never added.
ipcMain.handle("app-project-rescan", () => {
  const list = projectList();
  const seen = new Map();
  let partial = false;
  for (const root of registryNow().scanRoots) { const r = scanRoot(root); partial ||= r.partial; for (const c of r.tagged) seen.set(c.path, c); }
  const fresh = [...seen.values()].filter((c) => c.state !== "known");
  return { ...list, found: candidatePayload(fresh), partial };
});
ipcMain.handle("app-project-scan-add", (_event, ids) => {
  const paths = (Array.isArray(ids) ? ids : []).map((i) => pendingCandidates.get(String(i))).filter(Boolean);
  const r = addPaths(registryNow(), paths, "scan", { home });
  saveRegistry(r.reg);
  return projectList();
});
ipcMain.handle("app-project-remove", (_event, id, mode) => {
  const p = projectOf(id);
  if (!p || p.ignoredEntry) return projectList();
  const reg = mode === "ignore" ? ignoreProject(registryNow(), p.path) : removeProject(registryNow(), p.path, { discovered: p.discovered }).reg;
  saveRegistry(reg);
  return projectList();
});
ipcMain.handle("app-project-unignore", (_event, id) => {
  const p = projectOf(id);
  if (p) saveRegistry(unignoreProject(registryNow(), p.path));
  return projectList();
});
ipcMain.handle("app-project-forget-root", (_event, root) => {
  const reg = registryNow();
  const match = reg.scanRoots.find((r) => tildePath(r, home) === String(root));
  if (match) saveRegistry(forgetRoot(reg, match));
  return projectList();
});

ipcMain.handle("app-icons", () => Object.fromEntries(PROVIDERS.map(({ id }) => [id, iconSvg(id)])));
ipcMain.handle("app-accounts", () => paneState());
// The card's payload minus the sparkline, plus the pane row's status and sign-in state.
ipcMain.handle("app-account", async (_event, id) => {
  const payload = await cardPayload(String(id));
  if (!payload) return null;
  const { spark, ...rest } = payload;
  const row = (await paneState()).rows.find((r) => r.id === payload.id);
  return { ...rest, status: row?.status ?? "", signin: row?.signin ?? null };
});
// Ids, names, times and numbers only (history R11).
ipcMain.handle("app-history", (_event, range, accountId) => queryHistory(String(range), accountId ? String(accountId) : undefined));
// E38: repos charged to this account's login (and any account with the same identity), from what the scan has recorded.
ipcMain.handle("app-repos", async (_event, range, accountId) => {
  const id = accountId ? String(accountId) : "";
  const group = id ? await sameLogin(readAccounts(), id).catch(() => []) : [];
  return repoRows(String(range), [id, ...group.map((g) => g.id)], { group });
});
// E48 (docs/specs/minion-usage.md): the Usage topic. One aggregate over the recorded token lines, with each recorded repo folder folded into
// the project the Projects topic lists for it (U7: the folder itself or the nearest listed folder above it), plus the plan windows now.
// The page gets project ids, never paths of folders (U10).
import { usageOverview } from "./history/store.mjs";
const realOr = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
ipcMain.handle("app-usage", (_event, range) => {
  const u = usageOverview(String(range));
  const listed = projectList().projects.map((p) => projectIndex.get(p.id)).filter((p) => p && !p.ignoredEntry);
  const zero = () => u.buckets.map(() => 0);
  const other = { tokens: 0, prev: 0, series: zero() };
  const folded = new Map();
  for (const r of u.repos) {
    const real = r.abs ? realOr(r.abs) : "";
    let best = null;
    for (const p of listed) if (real && (real === p.path || real.startsWith(p.path + path.sep)) && (!best || p.path.length > best.path.length)) best = p;
    const into = best ? (folded.get(best.id) ?? folded.set(best.id, { id: best.id, name: best.name, tokens: 0, prev: 0, series: zero() }).get(best.id)) : other;
    into.tokens += r.tokens; into.prev += r.prev;
    r.series.forEach((v, i) => { into.series[i] += v; });
  }
  const { repos, ...rest } = u;
  const headroom = glanceRows(refresher.rows() ?? []).filter((r) => r.ok).map((r) => ({ id: r.id, windows: r.windows.filter((w) => !w.web).map(({ key, left, resetsAt }) => ({ key, left, resetsAt })) })).filter((r) => r.windows.length);
  return { ...rest, projects: [...folded.values()].sort((a, b) => b.tokens - a.tokens), otherProjects: other, headroom };
});
// Rescan: a full round through the refresher (one at a time, hold-backs kept), then the rows as they stand.
ipcMain.handle("app-rescan", async () => {
  await refresher.refresh(true).catch(() => {});
  return paneState();
});
ipcMain.handle("app-add", mutate((provider, name) => { addAccount(provider, name); roundSoon(); }, "Could not add the account."));
ipcMain.handle("app-rename", mutate((id, name) => renameAccount(id, name), "Could not rename the account."));
ipcMain.handle("app-remove", mutate(async (id) => { await removeAccount(id); refresher.forget(id); signals.forget(id); roundSoon(); }, "Could not remove the account."));
// E35.10: sign-in from scratch. Ignored while a sign-in runs for the account; otherwise clear, then sign in at once.
ipcMain.handle("app-reauth", async (_event, id) => {
  let error = "";
  const account = accountById(id);
  if (account && signIn.view(account.id).state !== "waiting") {
    try {
      await reauthAccount(account.id);
      refresher.forget(account.id);
      signIn.start(account);
      roundSoon();
    } catch {
      error = "Could not sign the account in again.";
    }
  }
  return paneState(error);
});
// The key goes straight to the keychain; the answer carries status words only, even on failure.
ipcMain.handle("app-save-key", async (_event, id, value) => {
  let error = "";
  try {
    await saveKey(id, value);
    refresher.forget(id); // a new key is a new credential: the next click asks with it
  } catch {
    error = "Could not save the key."; // fixed sentence: an error's text could carry the secret
  }
  return paneState(error);
});

// Sign in (E35.8). The page names an account id; the command, its env and the URL stay in this process.
const accountById = (id) => readAccounts().find((a) => a.id === String(id));
ipcMain.handle("app-signin-start", async (_event, id) => {
  const account = accountById(id);
  if (account && (await accountStatus(account)) !== "ready") signIn.start(account);
  return paneState();
});
ipcMain.handle("app-signin-cancel", async (_event, id) => {
  signIn.cancel(String(id));
  return paneState();
});
ipcMain.handle("app-signin-code", async (_event, id, text) => {
  signIn.sendCode(String(id), text);
  return paneState();
});
ipcMain.handle("app-signin-open", async (_event, id) => {
  const url = signIn.url(String(id));
  if (url.startsWith("https://")) await shell.openExternal(url).catch(() => {});
});

// Import (E35.4, E35.6). The offer is rows of words and answers at any time; an import answers with the pane
// state and the ids it made. The offer comes back only on an error, so the table can show what did import.
ipcMain.handle("app-mode", () => ({ wizard: wizardActive }));
ipcMain.handle("app-import-offer", () => importOffer().catch(() => []));
ipcMain.handle("app-import", async (_event, ticked) => {
  let error = "";
  let made = [];
  try {
    made = await importLogins(Array.isArray(ticked) ? ticked.map(String) : []);
  } catch (e) {
    error = "Could not import every login.";
    made = Array.isArray(e?.made) ? e.made : [];
  }
  if (made.length) roundSoon();
  const res = { ...(await paneState(error)), made: made.map((a) => a.id) };
  if (error) res.offer = await importOffer().catch(() => []);
  return res;
});
ipcMain.handle("app-import-skip", async () => {
  await skipImport();
  return paneState();
});
ipcMain.handle("app-wizard-end", async () => {
  await endWizard();
  return paneState();
});

// The rows held now (null until the first round finishes); the click also queues a round behind them.
ipcMain.handle("glance", () => {
  const rows = refresher.click();
  return rows && glanceRows(rows);
});
ipcMain.on("glance-settings", () => showApp());
ipcMain.on("glance-open-account", (_event, id) => {
  hideCard();
  showApp({ view: "account", id: String(id) });
});
// id null: the pointer left. The card closes 200 ms later unless the pointer reached it first (spec "Timing").
// Measuring once waited on requestAnimationFrame in the card page. A hidden page never fires it, so after the
// first hide the wait never ended and the card never showed again. The card page now reports its height itself.
const sizeWaiters = new Map();
ipcMain.on("card-size", (_event, id, height) => { sizeWaiters.get(id)?.(Number(height)); });
const hoverCard = createHoverCard({
  glanceVisible: () => Boolean(glance && !glance.isDestroyed() && glance.isVisible()),
  payload: (id) => cardPayload(id),
  measure: (payload) => new Promise((resolve) => {
    sizeWaiters.set(payload.id, (h) => { sizeWaiters.delete(payload.id); resolve(h); });
    cardShownId = payload.id;
    ensureCard().webContents.send("card-show", payload);
  }),
  show: (payload, height, rowTop) => {
    const win = ensureCard();
    win.setSize(300, Math.max(60, Math.ceil(Number(height) || 160)));
    placeCard(rowTop);
    win.showInactive();
  },
  hide: () => { if (card && !card.isDestroyed() && card.isVisible()) card.hide(); },
});
ipcMain.on("glance-hover", (_event, id, rowTop) => { hoverCard.hover(id, rowTop); });
ipcMain.on("card-pointer", (_event, inside) => hoverCard.pointer(inside));
ipcMain.on("card-signin", (_event, id) => {
  hideCard();
  showApp({ view: "account", id: String(id) });
});
ipcMain.on("glance-height", (_event, height) => {
  if (!glance) return;
  const [width] = glance.getSize();
  const tray_ = tray?.getBounds();
  const max = tray_ ? screen.getDisplayNearestPoint({ x: tray_.x, y: tray_.y }).workArea.height - 40 : 800;
  glance.setSize(width, Math.min(max, Math.max(40, Math.ceil(Number(height) || 40))));
  anchor(glance);
});

// E39 (docs/specs/minion-hub.md): the hub socket. A second copy finds it answering and runs without the hub.
// Slice C: a browser's usage report is joined to an account (links.mjs); a linked one redraws the glance at once,
// an unlinked one with several candidates asks on the dashboard.
const links = createLinks({ accounts: () => readAccounts().map(({ id, provider, name }) => ({ id, provider, name })) });
function onUsage(stored) {
  const id = links.report(stored);
  if (id) {
    const rows = refresher.rows();
    if (rows && glance && !glance.isDestroyed() && glance.isVisible()) glance.webContents.send("glance-rows", glanceRows(rows));
  }
  if (appWindow && !appWindow.isDestroyed()) appWindow.webContents.send("app-changed");
}
ipcMain.handle("app-links-pending", () => links.pending());
ipcMain.handle("app-link", (_event, subj, acct, accountId) => {
  try {
    links.link(String(subj), acct === null ? null : String(acct), String(accountId));
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e?.message ?? "Could not link." };
  }
});

let hubClaim = null;
async function startHub() {
  shareLevels();
  try {
    const hub = createHub({ records: createRecords({ onUsage }), live: refresher, levels: () => levelsOf(appearanceNow()) });
    hubClaim = await claimHub(path.join(usageRoot(), "hub.sock"), hub.handle);
    if (hubClaim.role === "second") console.log("minion: another copy answers the hub socket; running without the hub.");
    else console.log("minion: hub listening.");
  } catch (e) {
    console.error("minion: hub not started:", e?.message ?? e); // the app still works without it
  }
}
app.on("before-quit", () => { hubClaim?.close().catch(() => {}); });

// A tray app outlives its popover, so closing the popover must not quit.
app.on("window-all-closed", () => {});

app.whenReady().then(() => {
  // Ask before the first round: a round may migrate plans.json and write accounts.json.
  const firstLaunch = importPending();
  refresher.refresh(true);
  startHub();
  setInterval(() => refresher.refresh(true), REFRESH_MS);
  const image = nativeImage.createFromPath(path.join(here, "iconTemplate.png"));
  image.setTemplateImage?.(true);
  tray = new Tray(image);
  tray.setToolTip?.("Minion tracks your agentic workflow");
  tray.on("click", () => showGlance());
  tray.on("double-click", () => showApp());
  const trayMenu = Menu.buildFromTemplate([
    { label: "Open", click: () => showApp() },
    { label: "Settings", click: () => showApp() },
    { type: "separator" },
    { label: "Quit Minion", click: () => app.quit() },
  ]);
  tray.on("right-click", () => tray.popUpContextMenu(trayMenu));
  app.dock?.hide?.();
  if (firstLaunch) showApp();
});
