// minion: a menu-bar icon. One click shows the usage left for each registered agent.
// The fetchers in ./usage/ came from the previous desktop app, promoted out of the
// icebox — nothing here copies or restyles them.
import { shortUse, sparkWindows, windowClass } from "./sparkspan.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { fullerPath } from "./envpath.mjs";
import { createDebugLog } from "./debuglog.mjs";
import { routeOpen, cleanTab, appMenuTemplate, popoverMenuTemplate } from "./settingsroute.mjs";
import { FETCHERS, snapshot } from "./usage/fetch-usage.mjs";
import { usageSection } from "./usagecard.mjs";
import { REFRESH_MS, createRefresher, glanceRows as buildRows, shouldSendGlance } from "./refresh.mjs";
import { createTabs } from "./glance/tabs.mjs";
import { createUsageTab } from "./usage/glance-tab.mjs";
import { activeAccounts, createLive, iconGreen, runVia } from "./live.mjs";
import { probeAgents } from "./plugins/agents/probe.mjs";
import { newestWeb, projectUsage, projectsUsed, query as queryHistory, record as recordHistory, knownRepoNames, recordNames, repos as repoRows, trim as trimHistory } from "./history/store.mjs";
import { addFolders, addProject, addSplit, cleanRegistry, idOf, ignorePaths, ignoreSuggestion, realOrSame, removeFolder, restoreSuggestion, setPrimary, storeFound, suggestFolders, tilde as tildePath, unignorePath } from "./projects/registry.mjs";
import { buildProjects, ownerOf } from "./projects/group.mjs";
import { repoOf } from "./projects/repos.mjs";
import { highlight as highlightMd } from "./mdhl.mjs";
import { addRoot as addSkillRoot, cleanSkillsRegistry, dropInjection, ignoreRoot as ignoreSkillRoot, recordInjection, removeRoot as removeSkillRoot, restoreRoot as restoreSkillRoot, setInjectOption } from "./skills/registry.mjs";
import { MODELS } from "./skills/roots.mjs";
import { detailShape, listShape } from "./skills/shape.mjs";
import { joinNames, projectKeys, skillsUsedBy } from "./skills/tally.mjs";
import { activeModels, aggregateRows, dailyByModel, loadRows, readActivity, topSkills, TOP_DAYS } from "./skills/uses.mjs";
import { injectFile, installAssets, removeFile as removeInjected, restoreBackup } from "./skills/inject.mjs";
import { byId as injectableById, optionsFor as injectOptionsFor } from "./skills/injectables.mjs";
import { injectionsState } from "./skills/injections.mjs";
import { sameLogin, scan as scanLogs } from "./history/logs.mjs";
import { renewals as buildRenewals } from "./usage/renewals.mjs";
import { signals } from "./usage/signals.mjs";
import { cleanSettings, decide as decideAlerts, readJson, writeJson } from "./alerts.mjs";
import { cleanAppearance, levelsOf, payloadOf } from "./appearance.mjs";
import { usageForPlugins as buildUsageForPlugins } from "./plugins/usage.mjs";
import { createHoverCard } from "./hovercard.mjs";
import { createSignIn, resolveCli } from "./usage/signin.mjs";
import { createLinks } from "./hub/links.mjs";
import { createRecords } from "./hub/records.mjs";
import { createBrowserLinks, createHub, createOpTable } from "./hub/server.mjs";

// Plugins (the scheduler) and sign-in spawn agent CLIs; a Finder launch would not find them on its PATH.
process.env.PATH = fullerPath(process.env.PATH, os.homedir());
import { claimHub } from "./hub/socket.mjs";
import { STORE_ID } from "./hub/host.mjs";
import { connectCard, inLinkedWorktree, installed as installedBrowsers, refreshPacks, registerBrowserHosts } from "./hub/register.mjs";
import { doubleClickWaitMs, hideDock, hubAddress, placeNearTray, prepareNotifier, revealLabel, trayIcon, waitsForDoubleClick } from "./platform.mjs";
import { PROVIDERS, accountStatus, cliLogins, signInSpec, identityOf, loginOf, addAccount, defaultName, importLogins, importOffer, importPending, paneRows, readAccounts, reauthAccount, removeAccount, renameAccount, saveKey, setRenewal, clearRenewal, skipImport } from "./usage/sources.mjs";
import { cacheDir, dataDir, dataDirArg, injectablesDir, logsDir, overridden, retiredEnv, tallyDir, userDataDir } from "./places.mjs";
import { clearPrevious, hostManifests, legacyRoot, listPrevious, migrateLegacy, needsChoice, previousMode, writeChoice } from "./usage/previous.mjs";

// N5: a retired variable (tray/places.mjs retiredEnv) stops the launch before anything is read or written, so a stale isolation line never falls
// through to the operator's real folders.
{ const retired = retiredEnv(process.env); if (retired) { process.stderr.write(retired + "\n"); process.exit(1); } }

// A data root given on the command line (`--data-dir /tmp/minion-smoke`) is handed to the plugin processes through the environment, so
// every part of the app reads the same folder.
if (dataDirArg()) process.env.MINION_DATA_DIR = dataDirArg();


const require = createRequire(import.meta.url);
const { app, BrowserWindow, Tray, nativeImage, ipcMain, screen, shell, Menu, Notification, dialog, utilityProcess, WebContentsView, protocol, powerMonitor, net } = require("electron");

// The debug log (tray/debuglog.mjs): ~/Library/Logs/Minion/debug.log, rotating at 2 MB, two old files kept. Wired before anything else
// registers so every IPC call, window, plugin, refresh and crash leaves a breadcrumb.
// Detailed breadcrumbs only when asked for at launch (--debug or MINION_DEBUG=1); otherwise start, quit, crashes, warnings and errors.
const DEBUG_LOG = process.argv.includes("--debug") || process.env.MINION_DEBUG === "1";
export const dlog = createDebugLog({ dir: logsDir(), level: DEBUG_LOG ? "debug" : "info" });
dlog.info("app", "start", { debug: DEBUG_LOG, pid: process.pid, version: app.getVersion?.(), electron: process.versions.electron, node: process.versions.node, platform: `${process.platform}-${process.arch}` });
process.on("uncaughtExceptionMonitor", (e) => { dlog.error("process", "uncaughtException", { err: e, stack: e?.stack?.split("\n").slice(0, 6).join(" | ") }); });
process.on("unhandledRejection", (e) => { dlog.error("process", "unhandledRejection", { err: e, stack: e?.stack?.split("\n").slice(0, 6).join(" | ") }); });
for (const lv of ["log", "warn", "error"]) {
  const orig = console[lv].bind(console);
  console[lv] = (...a) => { orig(...a); dlog[lv === "log" ? "debug" : lv]("console", lv, { msg: a.map((x) => (typeof x === "string" ? x : x instanceof Error ? `${x.name}: ${x.message}` : (() => { try { return JSON.stringify(x); } catch { return String(x); } })())).join(" ") }); };
}
// Every IPC channel by name and duration, never its payload. A handler that never returns shows as a .start with no .done.
{
  const handle = ipcMain.handle.bind(ipcMain), on = ipcMain.on.bind(ipcMain);
  ipcMain.handle = (ch, fn) => handle(ch, async (...a) => { const s = dlog.span("ipc", ch); try { const r = await fn(...a); s.end(); return r; } catch (e) { s.fail(e); throw e; } });
  ipcMain.on = (ch, fn) => on(ch, (...a) => { dlog.debug("ipc", ch); try { return fn(...a); } catch (e) { dlog.warn("ipc", `${ch}.failed`, { err: e }); throw e; } });
}
let quitting = false;
app.on("before-quit", () => { quitting = true; });
process.on("SIGTERM", () => { quitting = true; dlog.info("app", "sigterm"); dlog.flush(); app.quit(); }); // a handler replaces the default exit: quit on purpose
// A window that goes away while Minion is quitting or being stopped is the quit, not a crash.
app.on("render-process-gone", (_e, wc, d) => (quitting || d?.reason === "killed" ? dlog.info : dlog.error)("window", "render-process-gone", { url: wc?.getURL?.()?.split("/").pop(), reason: d?.reason, exitCode: d?.exitCode }));
app.on("child-process-gone", (_e, d) => dlog.error("process", "child-process-gone", { type: d?.type, name: d?.name, reason: d?.reason, exitCode: d?.exitCode }));
// A page's own warnings and errors (a script error in app.html, the popover or the card) come here too, with where they happened.
app.on("web-contents-created", (_e, wc) => {
  wc.on("console-message", (...a) => {
    const ev = a[0], level = ev?.level ?? a[1], message = ev?.message ?? a[2], lineNo = ev?.lineNumber ?? a[3], source = ev?.sourceId ?? a[4];
    const lv = typeof level === "string" ? level : ["verbose", "info", "warning", "error"][level] ?? "info";
    if (lv === "warning" || lv === "error") dlog[lv === "error" ? "error" : "warn"]("page", lv, { page: String(wc.getURL?.() ?? "").split("/").pop()?.split("#")[0], at: `${String(source ?? "").split("/").pop()}:${lineNo}`, msg: message });
  });
  wc.on("preload-error", (_ev, preloadPath, err) => dlog.error("page", "preload-error", { preload: path.basename(preloadPath ?? ""), err }));
});
app.on("browser-window-created", (_e, w) => { w.webContents.on("unresponsive", () => dlog.warn("window", "unresponsive", { title: w.getTitle() })); w.webContents.on("responsive", () => dlog.info("window", "responsive", { title: w.getTitle() })); });
app.on("will-quit", () => { dlog.info("app", "quit"); dlog.flush(); });
// Memory once a minute; a warning past 1 GB of heap, so a leak shows in the log long before the process dies.
setInterval(() => { const m = process.memoryUsage(); const mb = (x) => Math.round(x / 1048576); (m.heapUsed > 1024 * 1048576 ? dlog.warn : dlog.debug)("app", "memory", { rssMB: mb(m.rss), heapMB: mb(m.heapUsed), heapTotalMB: mb(m.heapTotal), externalMB: mb(m.external) }); }, 60_000).unref();

const here = path.dirname(fileURLToPath(import.meta.url));

// productName ("Minion") would move Electron's userData; tray/places.mjs pins it, to the folder existing installs keep their app state in.
// MINION_DATA_DIR puts it inside the isolated data folder, so a scratch launch never writes the operator's real userData.
app.setPath("userData", userDataDir());
// Electron fills userData once it is ready. A folder that was not here at launch is this
// process's own, so it is not "settings from the last install" and is not offered for clearing.
const userDataAtLaunch = app.getPath("userData");
const userDataWasThere = fs.existsSync(userDataAtLaunch);
prepareNotifier(app); // Windows: AppUserModel id and the toast shortcut, before any Notification
if (process.env.MINION_SHOW_DATA_DIR) console.log("data:", dataDir(), "userData:", app.getPath("userData"));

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
// The browser's reported windows ride beside the fetched ones as their own web bars.
// The yellow and red lines come from the Appearance settings (appearance.mjs), so every level below is computed here.
let activeIds = new Set(); // tray/live.mjs: the accounts on the one working-now list (a live agent CLI whose matched log worked in the last 30 s)
// Each row carries its provider's catalog card (template, glance default, window labels) so the glance reads no window literals of its own.
const cardOf = (provider) => { const c = PROVIDERS.find((p) => p.id === provider); return c ? { glanceTemplate: c.glanceTemplate, glanceDefault: c.glanceDefault, name: c.name, windows: c.windows.map(({ key, label, class: cls }) => ({ key, label, class: cls })) } : null; };
const glanceRows = (rows) => buildRows(rows, refresher.windows(), iconSvg, newestWeb(), levelsOf(appearanceNow()), activeIds).map((r) => ({ ...r, card: cardOf(r.provider) }));

// Test-only: MINION_FAKE_USAGE=<json file of {accountId: {ok, line, windows}}> answers for the listed accounts
// without credentials or a network call. Inert unless the variable is set.
const fakeUsage = (() => {
  if (!process.env.MINION_FAKE_USAGE) return null;
  try { return JSON.parse(fs.readFileSync(process.env.MINION_FAKE_USAGE, "utf8")); } catch { return null; }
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

// docs/specs/minion-alerts.md: low-usage and reset alerts. alerts.mjs decides; this only shows and keeps.
// Both files sit in userData: the settings the operator chose, and what has already been said (so a restart is quiet).
const alertFile = (name) => path.join(app.getPath("userData"), name);
let alertSettings = null;
let alertState = null;
const liveNotes = new Set(); // a Notification collected before the click would lose its handler
const settingsNow = () => (alertSettings ??= cleanSettings(readJson(alertFile("alert-settings.json"), {})));
function showNote(note, onClick) {
  if (overridden()) return; // an isolated launch shares the operator Notification Center; never post there
  if (!Notification.isSupported()) { dlog.info("notify", "unsupported"); return; }
  // Stable id so a later show of the same (account, window, kind) replaces instead of stacking. Plugin notify has no key/kind.
  const id = note.key != null && note.kind ? `minion:${note.id}|${note.key}|${note.kind}` : note.notifyId;
  const n = new Notification({ title: note.title, body: note.body, ...(id ? { id } : {}) }); // no sound option: the macOS default applies
  liveNotes.add(n);
  n.on("click", onClick);
  n.on("close", () => liveNotes.delete(n));
  // Whether macOS took it: "failed" carries the reason (not allowed, for one). Logged without the text (operator 2026-12-16: testing notifications).
  n.on("show", () => dlog.info("notify", "shown", { bundle: app.getName() }));
  n.on("failed", (_e, err) => dlog.info("notify", "failed", { err: String(err) }));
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

// docs/specs/minion-appearance.md: window colours, the yellow and red lines, pinned repo colours. appearance.mjs cleans and derives;
// this keeps appearance.json in userData and tells every window. Only hex colours, whole numbers and repo names cross.
let appearance = null;
const appearanceNow = () => (appearance ??= cleanAppearance(readJson(alertFile("appearance.json"), {})));
// The hub relay answers from disk when this app is not running; it reads the yellow and red lines from here so its levels still follow Appearance.
const shareLevels = () => { try { writeJson(path.join(dataDir(), "levels.json"), levelsOf(appearanceNow())); } catch { /* the relay falls back to 20 and 10 */ } };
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
    usageTab.push(rows);
    usageAt = Date.now();
    // An open card follows the round: an account card's windows, and an agent card's usage section (AG-USE), redraw with the new numbers.
    if (cardShownId && card && !card.isDestroyed() && card.isVisible()) cardPayload(cardShownId).then((p) => { if (p) card.webContents.send("card-show", p); }).catch(() => {});
    try { plugins.usageChanged(usageForPlugins(glanceRows(rows), usageHeld(rows))); } catch { /* a plugin must never stop a round */ }
  },
});

// docs/specs/minion-companion.md: what plugins holding usage: "read" are given (plugins/usage.mjs works out levels, pace and window class).
let usageAt = 0;
const usageHeld = (rows) => new Set(rows.filter((r) => (refresher.notBefore(r.id) ?? 0) > Date.now()).map((r) => r.id));
const usageForPlugins = (rows, held) => buildUsageForPlugins({ rows, held, levels: levelsOf(appearanceNow()), now: Date.now(), asOf: usageAt || Date.now(), minion: app.getVersion() });
const usageSnapshot = () => { const rows = refresher.rows() ?? []; return usageForPlugins(glanceRows(rows), usageHeld(rows)); };

let tray = null;
let glance = null;
let glanceShown = false;
let liveOffer = null;
let checkNowStatus = null;
let updateDelay = null;
let updateTimer = null;
let updateChecking = null;

// The popover's tabs (glance/tabs.mjs). Usage registers itself; plugins are synced from the operator's opt-ins (syncPluginTabs, below).
// Every send to the popover about tabs goes through sendGlance so a hidden or closed window is never written to.
const tabs = createTabs();
const sendGlance = (channel, payload) => {
  if (glance && !glance.isDestroyed() && shouldSendGlance({ shown: glanceShown, destroyed: glance.isDestroyed() })) {
    glance.webContents.send(channel, payload);
  }
};
// The one working-now fact (tray/live.mjs, docs/specs/minion-live.md): detector (A) in the host, one scheduler. The Activity plugin's prefs (window,
// CPU) are its knobs; with the plugin off the defaults hold and tmux (the plugin's consented tool, names only) is not run.
const agentsPrefs = () => { try { return { on: true, values: plugins.pagePrefs("agents").values }; } catch { return { on: false, values: {} }; } };
const live = createLive({
  probe: async () => {
    const p = agentsPrefs();
    const [accounts, projects] = await Promise.all([accountsForPlugins().catch(() => []), Promise.resolve().then(() => { projectList(); return [...projectIndex.values()].map((x) => ({ id: x.id, name: x.name, path: x.path, lastBy: x.lastBy ?? {} })); }).catch(() => [])]);
    return probeAgents({ run: runVia(spawnProgram(childProcess)), uid: process.getuid?.() ?? 0, home: os.homedir(), now: Date.now, accounts, projects, prefs: p.values, tmux: p.on });
  },
  onRound: (s) => onLiveRound(s),
});
let liveNow = live.snapshot();
const usageTab = createUsageTab({ tabs, refresher, buildRows: glanceRows, send: sendGlance });
let appWindow = null;
let settingsWindow = null; // the Settings window (tray/settingsroute.mjs): same page and preload as the app window, in "settings" mode
let card = null;
// The wizard runs in the app window on the launch that finds accounts.json absent. It ends on
// "Open Accounts", on Set up later, or when the window is closed.
let wizardActive = false;
let previousActive = false;
let previousBusy = false;
let previousFound = [];
let previousResolve = null;
const WIZARD_SIZE = { width: 440, height: 560 };
const ACCOUNTS_SIZE = { width: 720, height: 480 };
const SETTINGS_SIZE = { width: 680, height: 560 };

function anchor(win) {
  const bounds = tray.getBounds();
  const display = screen.getDisplayNearestPoint({ x: bounds.x, y: bounds.y });
  const [width, height] = win.getSize();
  const pos = placeNearTray(bounds, { width, height }, display.workArea, display.bounds);
  win.setPosition(pos.x, pos.y);
}

let glanceMenuOpen = false;
function ensureGlance() {
  if (glance && !glance.isDestroyed()) return glance;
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
  glance.webContents.on("did-finish-load", () => {
    if (glance && !glance.isDestroyed()) glance.webContents.send("app-update-offer", liveOffer ? { version: liveOffer.version } : null);
  });
  glance.on("blur", () => { if (!glanceMenuOpen && glance && !glance.isDestroyed()) glance.hide(); }); // a native menu from the footer takes key focus; the popover stays while it is up
  glance.on("hide", () => { glanceShown = false; hideCard(); plugins.glanceClosed(); live.setOpen("glance", false); });
  glance.on("closed", () => { glance = null; glanceShown = false; hideCard(); plugins.glanceClosed(); live.setOpen("glance", false); });
  return glance;
}

// The details card is its own window beside the glance, so a hover never grows the glance (spec R5).
function ensureCard() {
  const file = path.join(here, "card.html");
  if (!card || card.isDestroyed()) {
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
    card.on("closed", () => { card = null; });
    loadCardHtml(file);
    return card;
  }
  if (card._cardReady) return card;
  let mt = 0;
  try { mt = fs.statSync(file).mtimeMs; } catch { return card; }
  if (mt > (card._cardMtime || 0)) loadCardHtml(file);
  return card;
}

// WHY: the card window lives for the process; disk card.html can land after the first loadFile (T-CARD-SHORT-LIVE).
function loadCardHtml(file) {
  const win = card;
  win.loadFile(file);
  win._cardReady = new Promise((resolve) => {
    win.webContents.once("did-finish-load", () => {
      if (!win.isDestroyed()) {
        try { win._cardMtime = fs.statSync(file).mtimeMs; } catch { win._cardMtime = 0; }
        win._cardReady = null;
      }
      resolve();
    });
  });
}

function sendCardShow(payload) {
  const win = ensureCard();
  const go = () => { if (win && !win.isDestroyed()) win.webContents.send("card-show", payload); };
  if (win._cardReady) win._cardReady.then(go);
  else go();
}

function hideCard() { hoverCard.hide(); }

// On the glance's left when there is room, else its right; 6 pt away, level with the hovered row, inside the work area.
function placeCard(rowTop) {
  if (!glance || glance.isDestroyed() || !card || card.isDestroyed()) return;
  const [gx, gy] = glance.getPosition();
  const [gw] = glance.getSize();
  const [cw, ch] = card.getSize();
  const area = screen.getDisplayNearestPoint({ x: gx, y: gy }).workArea;
  const left = gx - 6 - cw;
  const x = left >= area.x ? left : gx + gw + 6;
  const y = Math.round(Math.min(Math.max(gy + rowTop, area.y), area.y + area.height - ch));
  card.setPosition(Math.round(x), y);
}

// A popover plugin row's card: "prow:<tab id>:<row key>". Only the row's cleaned card fields cross (P11), plus Minion's own icon.
function pluginRowCard(id) {
  const m = /^prow:(plugin:[^:]+):(.+)$/.exec(id);
  if (!m) return null;
  const rows = tabs.content(m[1]) ?? [];
  const r = rows.find((x, i) => (x.open ?? String(i)) === m[2]);
  if (!r?.card) return null;
  // The account the row runs as (cleaned, accounts:read plugins only): that account's windows from Usage's own rows, drawn last; nothing when unknown.
  const usage = r.account ? usageSection(r.account, glanceRows(refresher.rows() ?? [])) : null;
  return { kind: "rows", id, name: r.label, icon: r.icon ?? "", status: r.status ?? null, value: r.value ?? "", lines: r.card.lines, spark: r.card.spark ?? null, sparkLabel: r.card.sparkLabel ?? "", ...(usage ? { usage, levels: levelsOf(appearanceNow()) } : {}), now: Date.now() };
}
async function cardPayload(id) {
  if (String(id).startsWith("prow:")) return pluginRowCard(String(id));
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
    active: activeIds.has(id), // this account is on the working-now list (tray/live.mjs): the header says working, its icon green
    windows: row?.windows ?? [],
    spark: { windows, short: shortUse(hist?.windows, row?.windows ?? [], to) },
    login,
    checkedAt: refresher.checkedAt(id),
    heldUntil: notBefore && notBefore > to ? notBefore : null,
    heldWhy: notBefore && notBefore > to ? refresher.heldLine(id) : null,
    levels: levelsOf(appearanceNow()), // the yellow and red lines the card draws its bands at
    // The account.card slot (docs/specs/minion-modules.md): whatever running plugins put there for this account, or nothing.
    extras: plugins.filled("account.card", id).map((f) => ({ plugin: f.plugin, title: f.title, rows: withIcons(f.rows) })),
  };
}

// The menu-bar icon: the template (black or white with the menu bar) when no account is in use, green while one is (operator, 2026-12-15:
// "when usage is active, can the minion icon go green? and back to normal when not working"). The green copy is the template's shape
// recoloured, built once per scale; a template image cannot carry a colour.
const TRAY_GREEN = [0x34, 0xc7, 0x59]; // the app's working green
const trayImages = {};
function trayImage(green) {
  const icon = trayIcon(here);
  // A colour logo is the Windows tray image. Recolouring it would paint the mark green.
  const key = icon.template && green ? "green" : "plain";
  if (trayImages[key]) return trayImages[key];
  const base = nativeImage.createFromPath(icon.file);
  if (!icon.template || !green) {
    if (icon.template) base.setTemplateImage?.(true);
    return (trayImages[key] = base);
  }
  const out = nativeImage.createEmpty();
  for (const scaleFactor of [1, 2]) {
    const { width, height } = base.getSize(); // points; the bitmap at this scale is width*scale by height*scale pixels
    const bmp = Buffer.from(base.toBitmap({ scaleFactor })); // BGRA, premultiplied
    if (bmp.length !== width * scaleFactor * height * scaleFactor * 4) continue;
    for (let i = 0; i < bmp.length; i += 4) {
      const a = bmp[i + 3] / 255;
      bmp[i] = Math.round(TRAY_GREEN[2] * a); bmp[i + 1] = Math.round(TRAY_GREEN[1] * a); bmp[i + 2] = Math.round(TRAY_GREEN[0] * a);
    }
    out.addRepresentation({ scaleFactor, width: width * scaleFactor, height: height * scaleFactor, buffer: bmp });
  }
  return (trayImages[key] = out.isEmpty() ? base : out);
}
let trayGreen = false;
function paintTrayIcon() {
  const green = iconGreen(liveNow); // green iff the working-now list is non-empty; unknown (probe failed, asleep) is template
  if (!tray || tray.isDestroyed?.() || green === trayGreen) return;
  trayGreen = green;
  dlog.info("tray", "icon", { green, status: liveNow.status, working: liveNow.list.length });
  try { tray.setImage(trayImage(green)); } catch { /* the plain icon stays */ }
}

// Each finished working-now round: the icon, the Usage rows and an open account card redraw from the same list; the Activity plugin gets the rows.
function onLiveRound(s) {
  liveNow = s;
  const before = activeIds;
  activeIds = activeAccounts(s);
  if (activeIds.size !== before.size || [...activeIds].some((id) => !before.has(id))) {
    usageTab.push();
    if (cardShownId && card && !card.isDestroyed() && card.isVisible()) cardPayload(cardShownId).then((p) => { if (p) card.webContents.send("card-show", p); }).catch(() => {});
  }
  paintTrayIcon();
  plugins.liveChanged(s);
}
// This is what a click on the icon calls.
export function showGlance() {
  const win = ensureGlance();
  if (!glanceShown) {
    glanceShown = true;
    refresher.openFromHidden();
  }
  anchor(win);
  win.show();
  win.focus();
  win.webContents.send("glance-open");
  plugins.glanceOpened();
  live.setOpen("glance", true); // glance-open: one working-now round now, then the 10 s cadence while glanceShown
}

// This is what a double-click on the icon calls. One window: a second call focuses it.
// opts.view "account" opens it on that account's dashboard; the wizard is never interrupted by it.
export function showApp(opts = {}) {
  const route = routeOpen(opts); // a pane that used to open here (notifications, appearance, plugins) now has its own window
  if (route.window === "settings") { showSettings(route.tab); return; }
  if (glance && !glance.isDestroyed() && glance.isVisible()) glance.hide();
  const toAccount = opts.view === "account" && opts.id ? String(opts.id) : null;
  const toPlugin = opts.view === "plugin" && opts.id ? String(opts.id) : null; // the popover's "More…", a row's open, or a plugin's ui.openTopic
  const toTopic = opts.topic ? String(opts.topic) : null;
  const toProjects = opts.view === "projects"; // a plugin's ui.openProject: the list, or one project's page when an id is given
  const projectId = toProjects && opts.id ? String(opts.id) : null;
  const toHelp = opts.view === "help"; // the popover menu's Help and the application menu's Minion Help
  if (appWindow) {
    appWindow.show();
    appWindow.focus();
    if (toAccount && !wizardActive) showAccountView(toAccount);
    if (toPlugin && !wizardActive) appWindow.webContents.send("app-show-plugin", toPlugin, toTopic);
    if (toProjects && !wizardActive) appWindow.webContents.send("app-show-projects", projectId);
    if (toHelp && !wizardActive) appWindow.webContents.send("app-show-topic", "help");
    return;
  }
  wizardActive = previousActive ? false : importPending();
  appWindow = new BrowserWindow({
    ...(wizardActive || previousActive
      ? { ...WIZARD_SIZE, resizable: false, title: "Set up Minion" }
      : { ...ACCOUNTS_SIZE, resizable: true, minWidth: ACCOUNTS_SIZE.width, minHeight: ACCOUNTS_SIZE.height }),
    webPreferences: {
      preload: path.join(here, "app-preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  appWindow.loadFile(path.join(here, "app.html"), toHelp && !wizardActive ? { query: { topic: "help" } } : undefined); // a new window opens on Help through the query; an open one is told
  if (toAccount && !wizardActive) appWindow.webContents.once("did-finish-load", () => showAccountView(toAccount));
  if (toPlugin && !wizardActive) appWindow.webContents.once("did-finish-load", () => appWindow.webContents.send("app-show-plugin", toPlugin, toTopic));
  if (toProjects && !wizardActive) appWindow.webContents.once("did-finish-load", () => appWindow.webContents.send("app-show-projects", projectId));
  appWindow.on("focus", () => appWindow.webContents.send("app-focus"));
  appWindow.on("closed", () => {
    hidePluginPage();
    appWindow = null;
    // Closing the window mid-wizard counts as Set up later: the wizard does not open again, Import… is still there.
    const unfinished = wizardActive && importPending();
    wizardActive = false;
    // A click already in flight finishes that choice. Closing with none leaves the files and asks next launch.
    if (previousResolve && !previousBusy) { const resume = previousResolve; previousResolve = null; previousActive = false; resume(null); }
    if (unfinished) skipImport().catch(() => {});
  });
}

// App-wide settings: a fixed-width window whose tabs (General, Notifications, Appearance, Plugins) are tray/app.html in "settings" mode.
// One window: a second call focuses it and switches tab. It never hosts a plugin page (those belong to the app window only).
export function showSettings(tab) {
  const t = cleanTab(tab);
  if (glance && !glance.isDestroyed() && glance.isVisible()) glance.hide();
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.show();
    settingsWindow.focus();
    if (tab) settingsWindow.webContents.send("app-show-settings", t);
    return;
  }
  settingsWindow = new BrowserWindow({
    ...SETTINGS_SIZE, minWidth: SETTINGS_SIZE.width, maxWidth: SETTINGS_SIZE.width, minHeight: 420,
    title: "Settings", fullscreenable: false, maximizable: false,
    webPreferences: { preload: path.join(here, "app-preload.cjs"), contextIsolation: true, nodeIntegration: false },
  });
  settingsWindow.loadFile(path.join(here, "app.html"), { query: { mode: "settings", tab: t } });
  settingsWindow.on("focus", () => settingsWindow.webContents.send("app-focus"));
  settingsWindow.on("closed", () => { settingsWindow = null; });
}
// Every window that shows app.html hears about changes to what it lists; a window that is gone is skipped.
function sendApp(channel, ...args) {
  for (const w of [appWindow, settingsWindow]) if (w && !w.isDestroyed()) w.webContents.send(channel, ...args);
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
// Each account's sign-in runs here. A change in a child's state, or its exit, tells the window to re-read.
const signIn = createSignIn({
  status: (account) => accountStatus(account),
  onChange: (id) => {
    sendApp("app-changed");
    if (!signIn.view(id).error && signIn.view(id).state === "idle") roundSoon();
  },
});
app.on("before-quit", () => signIn.stopAll());

const paneState = async (error = "") => ({
  rows: (await paneRows()).map((row) => ({ ...row, signin: signIn.view(row.id) })),
  providers: PROVIDERS.map(({ id, name }) => ({ id, name, next: defaultName(readAccounts(), id) })),
  catalog: PROVIDERS,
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

// Main builds the calendar, the page draws it. A refusal comes back as `error`, never a throw.
// resets: each login's next weekly-limit reset as its provider reported it (operator 2026-12-15: "a toggle to show weekly reset and monthly
// account renewal"). The earliest week-class window per login; the page repeats it every 7 days across the calendar.
const weeklyResets = () => {
  const now = Date.now(), out = [];
  for (const r of glanceRows(refresher.rows() ?? [])) {
    if (!r.ok) continue;
    const at = r.windows.filter((w) => !w.web && w.resetsAt && windowClass(w.key, w.resetsAt, now) === "week").map((w) => w.resetsAt).filter((t) => t > now).sort((x, y) => x - y)[0];
    if (at) out.push({ id: r.id, provider: r.provider, name: r.name, at: new Date(at).toISOString() });
  }
  return out;
};
const renewalState = (error = "") => { const resets = weeklyResets(); return { ...buildRenewals(readAccounts(), localToday(), signals.view(), resets), resets, error }; };
const renewalMutate = (fn) => async (_event, ...args) => {
  let error = "";
  try { fn(...args.map(String)); } catch (e) { error = e?.refusal ? e.message : "Could not save the renewal date."; }
  return renewalState(error);
};
ipcMain.handle("app-renewals", () => renewalState());
ipcMain.handle("app-set-renewal", renewalMutate((id, date, cycle) => setRenewal(id, date, cycle)));
ipcMain.handle("app-clear-renewal", renewalMutate((id) => clearRenewal(id)));

// Ids, booleans and numbers only cross (R9). A page's answer is cleaned before it is kept.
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
  for (const w of [glance, card, appWindow, settingsWindow]) if (w && !w.isDestroyed()) w.webContents.send("appearance", payload);
  // Levels ride on the rows, so rebuild what is on screen now rather than at the next round.
  usageTab.push();
  if (cardShownId && card && !card.isDestroyed() && card.isVisible()) cardPayload(cardShownId).then((p) => { if (p) card.webContents.send("card-show", p); }).catch(() => {});
  return { ...payload, seen: knownRepoNames() };
});
ipcMain.handle("app-alerts-test", () => {
  showNote({ title: "Minion: test alert", body: "This is how a low-usage alert looks. Click to open Minion.", notifyId: "minion:test" }, () => showApp());
});

// docs/specs/minion-projects.md: the Projects topic and the Project folders window. The registry (projects.json) holds approved
// folders, ignores, primaries, splits and the cached search results; identities (project-identity.json) hold the git facts that say
// which folders are copies of one project. The page only ever gets ids and `~` paths (R14, R27); main maps an id back to the real path.
const registryNow = () => cleanRegistry(readJson(alertFile("projects.json"), {}));
const saveRegistry = (reg) => { try { writeJson(alertFile("projects.json"), reg); } catch { /* the change holds until quit only if saved; a failed write is silent like the other settings files */ } };
const identityFile = () => alertFile("project-identity.json");
let identityCache = null;
const identitiesNow = () => (identityCache ??= readJson(identityFile(), {}));
const home = os.homedir();
const projectIndex = new Map(); // group id -> listing entry (real paths)
const copyIndex = new Map(); // copy id -> {path, group}
const ignoredIndex = new Map(); // ignored id -> every registry spelling of that folder
let listedCopies = new Set(); // every listed copy path: the owners of R23
const realMemo = new Map();
const realCached = (p) => { let r = realMemo.get(p); if (r === undefined) { r = realOrSame(p); realMemo.set(p, r); } return r; };
const shapeCopy = (c) => ({ id: c.id, path: tildePath(c.path, home), why: c.why, primary: c.primary, tokens30: c.tokens30, tokens3m: c.tokens3m, tokens13: c.tokens13, last: c.last, lastCommit: c.lastCommit });
const shapeProject = (p) => ({ id: p.id, name: p.name, path: tildePath(p.path, home), primaryId: p.primaryId, exists: p.exists, hasSessions: p.hasSessions, copies: p.copies.length, accounts: Object.entries(p.accounts).sort((a, b) => b[1] - a[1]).map(([a]) => a), tokens30: p.tokens30, last: p.last });
const projectList = () => {
  const reg = registryNow();
  const used = projectsUsed();
  const { projects, ignored } = buildProjects(reg, used, identitiesNow(), { home, real: realCached });
  projectIndex.clear(); copyIndex.clear(); ignoredIndex.clear();
  listedCopies = new Set();
  for (const p of projects) { projectIndex.set(p.id, p); for (const c of p.copies) { copyIndex.set(c.id, { path: c.path, group: p }); listedCopies.add(c.path); } }
  for (const i of ignored) ignoredIndex.set(i.id, i.paths ?? [i.path]);
  // T-LAST-ACCOUNT: per project, the newest time each account spent tokens on it (30 d), the copies folded; only plugins holding accounts: "read" get it.
  // Keyed by real path on both sides (T-LASTBY-SYMLINK): the registry may spell a folder /tmp/x that is really /private/tmp/x.
  const ownerGroup = new Map();
  const realCopies = new Set();
  for (const p of projects) for (const c of p.copies) { const r = realCached(c.path); ownerGroup.set(r, p); realCopies.add(r); }
  for (const u of used) {
    const g = ownerGroup.get(ownerOf(realCached(u.path), realCopies));
    if (!g) continue;
    g.lastBy ??= {};
    for (const [a, ms] of Object.entries(u.lastBy ?? {})) if (ms > (g.lastBy[a] || 0)) g.lastBy[a] = ms;
  }
  return { projects: projects.map(shapeProject), ignored: ignored.map((p) => ({ id: p.id, name: p.name, path: tildePath(p.path, home) })), folders: new Set(reg.folders.map((f) => realCached(f.path))).size, searching: !!searchJob };
};
const projectOf = (id) => { if (!projectIndex.has(String(id))) projectList(); return projectIndex.get(String(id)) ?? null; };

// The search (R21): a worker thread over every approved folder (or the named ones); one at a time, a request made meanwhile runs after.
let searchJob = null;
let searchQueued = null; // null, or a Set of folder paths, or "all"
const notifyProjects = () => {
  if (appWindow && !appWindow.isDestroyed()) appWindow.webContents.send("app-projects-changed");
  if (foldersWindow && !foldersWindow.isDestroyed()) foldersWindow.webContents.send("folders-changed");
};
const SEARCH_LIMIT_MS = 10 * 60_000;
function runSearch(folders) {
  return new Promise((resolve) => {
    const w = new Worker(new URL("./projects/search-worker.mjs", import.meta.url), { workerData: { folders, identities: identitiesNow() } });
    const timer = setTimeout(() => { w.terminate(); resolve(null); }, SEARCH_LIMIT_MS);
    w.once("message", (m) => { clearTimeout(timer); resolve(m && !m.error ? m : null); });
    w.once("error", () => { clearTimeout(timer); resolve(null); });
  });
}
function searchFolders(only = null) {
  if (searchJob) { searchQueued = only === null || searchQueued === "all" ? "all" : new Set([...(searchQueued ?? []), ...only]); return searchJob; }
  const reg = registryNow();
  const folders = reg.folders.map((f) => f.path).filter((p) => !only || only.has(p));
  if (!folders.length) return Promise.resolve();
  searchJob = (async () => {
    notifyProjects();
    const res = await runSearch(folders);
    if (res) {
      const reg2 = storeFound(registryNow(), res.found);
      saveRegistry(reg2);
      const keep = new Set(Object.values(reg2.found).flatMap((f) => f.projects));
      identityCache = Object.fromEntries(Object.entries({ ...identitiesNow(), ...res.identities }).filter(([p]) => keep.has(p)));
      try { writeJson(identityFile(), identityCache); } catch { /* only a speed-up */ }
    }
  })().finally(() => {
    searchJob = null;
    const q = searchQueued; searchQueued = null;
    notifyProjects();
    if (q) searchFolders(q === "all" ? null : q);
  });
  return searchJob;
}
// On app start (R21): search when a folder has no result or its result is over 24 h old.
const DAY_MS = 24 * 3600 * 1000;
const searchIfStale = () => {
  const reg = registryNow();
  const stale = reg.folders.filter((f) => !reg.found[f.path] || Date.now() - reg.found[f.path].at > DAY_MS).map((f) => f.path);
  if (stale.length) searchFolders(new Set(stale));
};

// ---- the Project folders window (R19) ----
let foldersWindow = null;
function showFolders() {
  if (foldersWindow && !foldersWindow.isDestroyed()) { foldersWindow.show(); foldersWindow.focus(); return; }
  foldersWindow = new BrowserWindow({
    width: 680, height: 640, minWidth: 520, minHeight: 420, title: "Project folders",
    webPreferences: { preload: path.join(here, "folders-preload.cjs"), contextIsolation: true, nodeIntegration: false },
  });
  foldersWindow.loadFile(path.join(here, "folders.html"));
  foldersWindow.on("closed", () => { foldersWindow = null; });
}
const folderIndex = new Map(); // id -> path, from the last state
const folderPaths = new Map(); // approved-folder id -> every registry spelling of it
const foldersState = () => {
  const reg = registryNow();
  const { suggestions, ignored } = suggestFolders(projectsUsed(), reg, { home, real: realCached });
  folderIndex.clear();
  const idFor = (p) => { const id = idOf(p); folderIndex.set(id, p); return id; };
  return {
    searching: !!searchJob,
    suggestions: suggestions.map((s) => ({ id: idFor(s.path), path: tildePath(s.path, home), projects: s.projects, tokens13: s.tokens13 })),
    // DEDUP-1: one row per real folder; Remove acts on every spelling in the registry
    folders: [...reg.folders.reduce((m, f) => { const k = realCached(f.path); m.set(k, [...(m.get(k) ?? []), f]); return m; }, new Map()).entries()].map(([k, fs_]) => {
      const f = fs_.find((x) => x.path === k) ?? fs_[0], fnd = reg.found[f.path] ?? fs_.map((x) => reg.found[x.path]).find(Boolean);
      const id = idFor(f.path); folderPaths.set(id, fs_.map((x) => x.path));
      return { id, path: tildePath(f.path, home), alsoPaths: fs_.map((x) => tildePath(x.path, home)).filter((x) => x !== tildePath(f.path, home)), projects: fnd?.projects.length ?? null, at: fnd?.at ?? 0, partial: !!fnd?.partial };
    }),
    ignored: ignored.map((i) => ({ id: idFor(i.path), path: tildePath(i.path, home) })),
  };
};
const folderPath = (id) => { if (!folderIndex.has(String(id))) foldersState(); return folderIndex.get(String(id)) ?? null; };
function listedProjectAdd(a = {}) {
  const raw = a?.path;
  const r = addProject(registryNow(), raw, { create: a?.create === true, home, mkdir: (p) => fs.mkdirSync(p) });
  if (!r.ok) throw new Error(r.why);
  saveRegistry(r.reg);
  notifyProjects();
  projectList();
  const want = realCached(r.path);
  const p = [...projectIndex.values()].find((x) => realCached(x.path) === want || (x.copies ?? []).some((c) => realCached(c.path) === want));
  if (!p) throw new Error("not a folder");
  return { id: p.id, name: p.name, path: p.path };
}
async function pluginPickFolder(a = {}) {
  const create = a?.create === true;
  const dlg = [...pluginDialogs.values()].find((w) => w && !w.isDestroyed());
  const parent = dlg ?? (appWindow && !appWindow.isDestroyed() ? appWindow : undefined);
  const res = await dialog.showOpenDialog(parent, {
    properties: create ? ["openDirectory", "createDirectory"] : ["openDirectory"],
    title: create ? "New project folder" : "Choose project folder",
  });
  return res.canceled || !res.filePaths.length ? null : res.filePaths[0];
}
const approveFolders = (paths) => {
  const r = addFolders(registryNow(), paths, { home });
  saveRegistry(r.reg);
  if (r.added.length) searchFolders(new Set(r.added));
  notifyProjects();
  return { ...foldersState(), refused: r.refused.map((x) => `${path.basename(x.path)}: ${x.why}`) };
};
ipcMain.handle("folders-state", () => foldersState());
ipcMain.handle("folders-approve", (_event, id) => { const p = folderPath(id); return p ? approveFolders([p]) : foldersState(); });
ipcMain.handle("folders-ignore", (_event, id) => { const p = folderPath(id); if (p) saveRegistry(ignoreSuggestion(registryNow(), p)); notifyProjects(); return foldersState(); });
ipcMain.handle("folders-restore", (_event, id) => { const p = folderPath(id); if (p) saveRegistry(restoreSuggestion(registryNow(), p)); notifyProjects(); return foldersState(); });
ipcMain.handle("folders-add", async () => {
  const res = await dialog.showOpenDialog(foldersWindow && !foldersWindow.isDestroyed() ? foldersWindow : undefined, { properties: ["openDirectory", "multiSelections", "createDirectory"], title: "Add folders to search for projects" });
  return res.canceled || !res.filePaths.length ? { ...foldersState(), refused: [] } : approveFolders(res.filePaths);
});
ipcMain.handle("folders-remove", (_event, id) => { const p = folderPath(id); if (p) saveRegistry((folderPaths.get(String(id)) ?? [p]).reduce((r, x) => removeFolder(r, x), registryNow())); notifyProjects(); return foldersState(); });
ipcMain.handle("folders-search", () => { searchFolders(null); return foldersState(); });
ipcMain.handle("app-project-folders", () => showFolders());

// Stats (R10, R13, R23): the primary copy only; a worker thread per scan, one at a time per folder (a second request joins it), 60 s at most.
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
  if (!p) return { error: "Unknown project." };
  const from = tildePath(p.path, home);
  statsCache ??= readJson(statsFile(), {});
  const key = p.primaryId;
  if (statsInflight.has(key)) return statsInflight.get(key);
  const job = (async () => {
    const hit = statsCache[key];
    const res = await runStats(p.path, hit?.key ?? null, !!force);
    // Repos: every git copy of the project, read live (projects/repos.mjs); the primary first.
    const repos = () => [...p.copies].sort((x, y) => (y.primary ? 1 : 0) - (x.primary ? 1 : 0)).flatMap((c) => { const r = fs.existsSync(c.path) ? repoOf(c.path) : null; return r ? [{ path: tildePath(c.path, home), primary: !!c.primary, ...r }] : []; });
    if (res.unchanged && hit) return { ...hit.stats, from, repos: repos() };
    if (res.error || res.unchanged) return { error: res.error ?? "No answer." };
    statsCache[key] = { key: res.key, stats: res };
    try { writeJson(statsFile(), statsCache); } catch { /* the cache is only a speed-up */ }
    return { ...res, from, repos: repos() };
  })().finally(() => statsInflight.delete(key));
  statsInflight.set(key, job);
  return job;
}
ipcMain.handle("app-projects", () => projectList());
ipcMain.handle("app-project", async (_event, id, range) => {
  const p = projectOf(id);
  if (!p) return null;
  const mine = new Set(p.copies.map((c) => c.path));
  const owns = (repo) => { const o = ownerOf(realCached(repo), listedCopies); return !!o && mine.has(o); };
  // The skills this project used, from the tally logs, read afresh each time the page opens.
  let skills = [];
  try {
    const res = await skillsEnsure();
    const t = await skillsTally(res.skills);
    const idByName = new Map(res.skills.map((s) => [s.name, s.id]));
    skills = skillsUsedBy(p, t.byName, t.unmatched).map((r) => ({ ...r, skillId: idByName.get(r.name) ?? "" }));
  } catch { /* the page still draws without skills */ }
  // The project.page slot (docs/specs/minion-modules.md): what running plugins put on this project's page (Activity: its agents), or nothing.
  const extras = plugins.filled("project.page", String(id)).map((f) => ({ plugin: f.plugin, title: f.title, rows: withIcons(f.rows) }));
  return { project: shapeProject(p), copies: p.copies.map(shapeCopy), usage: projectUsage(p.path, String(range), { owns }), skills, extras };
});
ipcMain.handle("app-project-stats", (_event, id, force) => projectStats(id, force));
ipcMain.handle("app-project-reveal", (_event, id) => { const c = copyIndex.get(String(id)); if (c) shell.showItemInFolder(c.path); });
ipcMain.on("app-reveal-label", (event) => { event.returnValue = revealLabel(); });
// R17: Rescan re-searches every approved folder; the logs are read afresh with each listing.
ipcMain.handle("app-project-rescan", async () => { await searchFolders(null); return projectList(); });
// R26: the trash ignores every copy of the group.
ipcMain.handle("app-project-remove", (_event, id) => {
  const p = projectOf(id);
  if (p) saveRegistry(ignorePaths(registryNow(), p.copies.map((c) => c.path)));
  return projectList();
});
ipcMain.handle("app-project-unignore", (_event, id) => {
  const ps = ignoredIndex.get(String(id));
  if (ps) saveRegistry(ps.reduce((r, p) => unignorePath(r, p), registryNow()));
  return projectList();
});
// R25: per-copy actions.
ipcMain.handle("app-project-make-primary", (_event, id) => {
  const c = copyIndex.get(String(id));
  if (c) saveRegistry(setPrimary(registryNow(), c.group.id, c.path));
  return projectList();
});
ipcMain.handle("app-project-split", (_event, id) => {
  const c = copyIndex.get(String(id));
  if (c) saveRegistry(addSplit(registryNow(), c.path));
  return projectList();
});
ipcMain.handle("app-project-ignore-copy", (_event, id) => {
  const c = copyIndex.get(String(id));
  if (c) saveRegistry(ignorePaths(registryNow(), [c.path]));
  return projectList();
});


// docs/specs/minion-skills.md: the Skills topic. The scan runs in a worker (S16) and is cached in memory; the page gets `~` paths,
// ids and words only. skills.json holds the operator's added and ignored roots. Writes to instruction files happen only in the inject
// handlers below, only for files of the last listed state, only on a click (S23, S25).
const skillsRegFile = () => alertFile("skills.json");
const skillsRegNow = () => cleanSkillsRegistry(readJson(skillsRegFile(), {}));
const saveSkillsReg = (reg) => { try { writeJson(skillsRegFile(), reg); } catch { /* held until quit only if saved */ } };
let skillsCache = null; // {at, res}
let skillsJob = null;
const skillIndex = new Map(); // skill id -> raw skill
const rootIndex = new Map(); // root id -> every path that leads to that row's real folder (DEDUP-1: Ignore/Remove/Restore act on all of them)
const allProjectPaths = () => [...new Set(Object.values(registryNow().found).flatMap((f) => f.projects))];
function runSkillsWorker() {
  return new Promise((resolve) => {
    const w = new Worker(new URL("./skills/worker.mjs", import.meta.url), { workerData: { home, reg: skillsRegNow(), projectPaths: allProjectPaths() } });
    const timer = setTimeout(() => { w.terminate(); resolve(null); }, 120_000);
    w.once("message", (m) => { clearTimeout(timer); resolve(m && !m.error ? m : null); });
    w.once("error", () => { clearTimeout(timer); resolve(null); });
  });
}
function skillsScanNow() {
  if (!skillsJob) {
    skillsJob = (async () => {
      const res = await runSkillsWorker();
      if (res) { skillsCache = { at: Date.now(), res }; skillIndex.clear(); for (const s of res.skills) skillIndex.set(s.id, s); usesIngest(res.skills, true); }
    })().finally(() => { skillsJob = null; if (appWindow && !appWindow.isDestroyed()) appWindow.webContents.send("app-skills-changed"); });
  }
  return skillsJob;
}
const skillsEnsure = async () => { if (!skillsCache) await skillsScanNow(); return skillsCache?.res ?? { skills: [], roots: [], ignoredRoots: [] }; };

// S15: tally sources: Minion's own log, the skills library's and each found project's _shared copy; deduped by realpath.
// They are only inputs to the ingest below (S47); every number the page shows is read from the durable cache (S48).
const tallyFileList = () => {
  const files = [path.join(tallyDir(), "skill-tally.log"), path.join(injectablesDir(), "skill-tally.log") /* S36: the path before the move into its own folder */, path.join(home, ".claude", "skills", "_shared", "skill-tally.log"), ...allProjectPaths().map((p) => path.join(p, "_shared", "skill-tally.log"))];
  return files;
};
const skillCounts = (skills) => { const counts = new Map(); for (const s of skills) counts.set(s.name, (counts.get(s.name) ?? 0) + 1); return counts; };
let usesJob = null, usesAt = 0;
// S49: ingest in a worker, at most one at a time and at most once a minute unless `force`; the page redraws when it ends.
function usesIngest(skills, force) {
  if (usesJob || (!force && Date.now() - usesAt < 60_000)) return usesJob;
  usesJob = new Promise((resolve) => {
    const w = new Worker(new URL("./skills/uses-worker.mjs", import.meta.url), { workerData: { home, tallyFiles: tallyFileList(), known: [...skillCounts(skills)], machine: os.hostname().split(".")[0].toLowerCase() } });
    const timer = setTimeout(() => { w.terminate(); resolve(null); }, 300_000);
    w.once("message", (m) => { clearTimeout(timer); resolve(m && !m.error ? m : null); });
    w.once("error", () => { clearTimeout(timer); resolve(null); });
  }).then((r) => { usesAt = Date.now(); usesJob = null; if (r && (r.ledger || r.tally) && appWindow && !appWindow.isDestroyed()) appWindow.webContents.send("app-skills-changed"); return r; });
  return usesJob;
}
async function skillsTally(skills) {
  const rows = loadRows();
  return { ...joinNames(aggregateRows(rows), skillCounts(skills)), files: rows.length ? 1 : 0, rows };
}
const pageRoots = (res) => res.roots.map((r) => { rootIndex.set(idOf(r.path), r.paths ?? [r.path]); return { id: idOf(r.path), path: tildePath(r.path, home), alsoPaths: (r.alsoPaths ?? []).map((x) => tildePath(x, home)), models: r.models, source: r.added ? "added" : "found", alsoFound: r.added && r.found, kind: r.source, folders: r.folders, count: r.count, tally: rootTallyStatus(r) }; });
let rootTargets = new Map(); // root path -> [{state}] in the tally's words (tallying, injected, no-file, not-injected)
const rootTallyStatus = (r) => { const t = rootTargets.get(r.path); if (!t?.length) return "n/a"; return t.every((x) => x.state === "tallying" || x.state === "injected") ? (t.some((x) => x.state === "injected") ? "injected" : "tallying") : t.some((x) => x.state === "no-file") && t.every((x) => x.state !== "not-injected") ? "no file" : "not injected"; };

// What a plugin with accounts: "read" gets for each account (docs/specs/minion-modules.md "Subjects"): id, provider, name, the env its
// CLI is started with, and `dirs`, the CLI login folders on this Mac whose identity is this account's (the same match Usage uses), so a
// plugin joins on ids and never guesses from a folder's name. Never a key or a token; MiniMax's identity is not looked up (keychain).
let pluginAccounts = { at: 0, list: null };
async function accountsForPlugins() {
  if (pluginAccounts.list && Date.now() - pluginAccounts.at < 60_000) return pluginAccounts.list;
  const accounts = readAccounts();
  const ids = await Promise.all(accounts.map((a) => (a.provider === "minimax" ? "" : identityOf(a).catch(() => ""))));
  const logins = await cliLogins().catch(() => []);
  const list = accounts.map((a, i) => ({
    id: a.id, provider: a.provider, name: a.name, launchEnv: signInSpec(a)?.env ?? {},
    dirs: ids[i] ? logins.filter((l) => l.provider === a.provider && l.identity === ids[i] && l.dir).map((l) => l.dir) : [],
  }));
  pluginAccounts = { at: Date.now(), list };
  return list;
}

// S32-S42: the Injections screen. Targets are the libraries' instruction files plus the files the Minion accounts' own CLIs read (S39).
let injectIndex = new Map(); // target id -> {file, real, marks, backup, exists}: the last listed state, the only thing a write may act on
const assetsDir = path.join(here, "skills", "injectables");
async function injectionsNow(withAccounts = true) {
  const res = await skillsEnsure();
  const reg = skillsRegNow();
  let accounts = [], ids = [], logins = [];
  if (withAccounts) try {
    accounts = readAccounts().map((a) => ({ id: a.id, provider: a.provider, name: a.name }));
    ids = await Promise.all(accounts.map((a) => (a.provider === "minimax" ? "" : identityOf(a).catch(() => ""))));
    logins = await cliLogins();
  } catch { /* the screen still lists the libraries' files */ }
  const s = await injectionsState({
    home, roots: res.roots, accounts, ids, logins, reg, assetsDir, now: Date.now(),
    logFiles: (e) => (e.logs ?? []).map((l) => path.join(injectablesDir(), l)),
    foreignFiles: (e) => (e.foreignLogs ?? []).map((l) => path.join(home, l)),
  });
  if (withAccounts) injectIndex = s.index;
  // the Skills folders sheet's tally column speaks the tally's words, per library
  rootTargets = new Map();
  const word = { injected: "injected", foreign: "tallying", "no-file": "no-file", "not-injected": "not-injected", unknown: "not-injected" };
  for (const t of s.index.values()) for (const l of t.libraries) rootTargets.set(l, [...(rootTargets.get(l) ?? []), { state: word[t.marks["skill-tally"]] ?? "not-injected" }]);
  return s.payload;
}

async function skillsPayload() {
  const res = await skillsEnsure();
  const t = await skillsTally(res.skills);
  await injectionsNow(false); // fills the Skills folders sheet's tally column; the Injections screen asks for its own
  usesIngest(res.skills, false);
  const list = listShape(res.skills, t);
  const active = activeModels({ models: MODELS, providers: new Set(readAccounts().map((a) => a.provider)), activity: readActivity(), rows: t.rows });
  return {
    scanning: !!skillsJob || !!usesJob, at: skillsCache?.at ?? 0, models: MODELS.map((m) => ({ ...m, active: active.get(m.id) !== false })), usesDaily: dailyByModel(t.rows), usesTop: Object.fromEntries(Object.entries(TOP_DAYS).map(([k, days]) => [k, topSkills(t.rows, { days })])), ...list,
    roots: pageRoots(res), ignored: res.ignoredRoots.map((i) => { rootIndex.set(idOf(i.path), i.paths ?? [i.path]); return { id: idOf(i.path), path: tildePath(i.path, home), alsoPaths: (i.alsoPaths ?? []).map((x) => tildePath(x, home)) }; }),
  };
}
ipcMain.handle("app-skills", async (_event, rescan) => { if (rescan) await skillsScanNow(); return skillsPayload(); });
ipcMain.handle("app-skill", async (_event, id) => {
  const res = await skillsEnsure();
  const s = skillIndex.get(String(id));
  if (!s) return null;
  const t = await skillsTally(res.skills);
  projectList();
  const groups = [...projectIndex.values()];
  const d = detailShape(s, res.skills, t, { tilde: (p) => tildePath(p, home), projectsFor: (proj) => groups.find((x) => projectKeys(x).has(proj.toLowerCase())) });
  return { ...d, usesDaily: dailyByModel(t.rows, { skill: s.name }) };
});
ipcMain.handle("app-skill-reveal", (_event, id, i) => { const l = skillIndex.get(String(id))?.locations[Number(i)]; if (l) shell.showItemInFolder(l.path); });
// The skill's SKILL.md as text, for the Preview sheet (operator 2026-12-15: "there should be a preview button here too to see the skill body").
// Only a location the last listing named, only its SKILL.md, at most 256 KB; the page shows it with textContent.
ipcMain.handle("app-skill-read", (_event, id, i) => readSkillFile(id, i));
function readSkillFile(id, i) {
  const l = skillIndex.get(String(id))?.locations[Number(i)];
  if (!l) return { error: "That skill is no longer listed; rescan Skills." };
  const dir = fs.statSync(l.path, { throwIfNoEntry: false })?.isDirectory() ? l.path : path.dirname(l.path);
  const f = path.join(dir, "SKILL.md");
  try {
    const st = fs.statSync(f);
    const MAX = 256 * 1024;
    const fd = fs.openSync(f, "r");
    try { const buf = Buffer.alloc(Math.min(st.size, MAX)); fs.readSync(fd, buf, 0, buf.length, 0); return { path: tildePath(f, home), text: buf.toString("utf8"), cut: st.size > MAX }; } finally { fs.closeSync(fd); }
  } catch (e) { return { error: e.code === "ENOENT" ? "This folder has no SKILL.md." : `Could not read SKILL.md (${e.code ?? e.message}).` }; }
}
// Preview opens its own window (operator 2026-12-16: "the preview button should actually open with another simple view, preferably syntax
// highlighted with only a search option, and esc dismisses"). Main reads and highlights; the window gets lines of [class, text] for its webContents only.
const viewerDocs = new Map(); // webContents id -> the document that window shows
ipcMain.handle("app-skill-view", (_event, id, i, name) => {
  const r = readSkillFile(id, i);
  const doc = r.error ? { title: String(name || "SKILL.md"), error: r.error } : { title: String(name || "SKILL.md"), path: r.path, cut: r.cut, lines: highlightMd(r.text) };
  const w = new BrowserWindow({
    width: 760, height: 720, minWidth: 420, minHeight: 300, title: `${doc.title} — SKILL.md`,
    webPreferences: { preload: path.join(here, "viewer-preload.cjs"), contextIsolation: true, nodeIntegration: false },
  });
  const wid = w.webContents.id;
  viewerDocs.set(wid, doc);
  w.on("closed", () => viewerDocs.delete(wid));
  w.loadFile(path.join(here, "viewer.html"));
});
ipcMain.handle("viewer-doc", (event) => viewerDocs.get(event.sender.id) ?? { error: "Nothing to show." });
ipcMain.handle("app-skills-pick", async () => {
  const r = await dialog.showOpenDialog(appWindow && !appWindow.isDestroyed() ? appWindow : undefined, { properties: ["openDirectory", "multiSelections"], title: "Choose skills folders" });
  return r.canceled ? [] : r.filePaths.map((p) => ({ path: p, label: tildePath(p, home) }));
});
const afterRootChange = async () => { await skillsScanNow(); return skillsPayload(); };
ipcMain.handle("app-skills-add-root", async (_event, paths, models) => { let reg = skillsRegNow(); for (const p of Array.isArray(paths) ? paths : []) reg = addSkillRoot(reg, String(p), Array.isArray(models) ? models : [models]); saveSkillsReg(reg); return afterRootChange(); });
ipcMain.handle("app-skills-remove-root", async (_event, id) => { let reg = skillsRegNow(); for (const p of rootIndex.get(String(id)) ?? []) reg = removeSkillRoot(reg, p); saveSkillsReg(reg); return afterRootChange(); });
ipcMain.handle("app-skills-ignore-root", async (_event, id) => { let reg = skillsRegNow(); for (const p of rootIndex.get(String(id)) ?? []) reg = ignoreSkillRoot(reg, p); saveSkillsReg(reg); return afterRootChange(); });
ipcMain.handle("app-skills-restore-root", async (_event, id) => { let reg = skillsRegNow(); for (const p of rootIndex.get(String(id)) ?? []) reg = restoreSkillRoot(reg, p); saveSkillsReg(reg); return afterRootChange(); });
// S32-S42. The only writers of instruction files, and of ~/.minion/<id>/. Each acts only on target ids and injectable ids the last listing
// named, only for the state that allows it, only on a click; anything else writes nothing and says why.
ipcMain.handle("app-skill-injections", () => injectionsNow());
const reasonFor = { unknown: "Unknown injectable.", gone: "Not in the list." };
ipcMain.handle("app-skills-injections-run", async (_event, op, pairs) => {
  await injectionsNow(); // the state a click acts on is the state as it is now, not as it was drawn
  const results = [];
  let reg = skillsRegNow();
  for (const p of Array.isArray(pairs) ? pairs.slice(0, 500) : []) {
    const t = injectIndex.get(String(p?.target)), id = String(p?.id ?? "");
    const shown = t ? tildePath(t.file, home) : "";
    const base = { target: String(p?.target), id, path: shown };
    if (!t) { results.push({ ...base, result: "failed", reason: reasonFor.gone }); continue; }
    if (op === "restore") {
      const r = t.backup && !Object.values(t.marks).includes("injected") ? await restoreBackup(t.file) : { result: "failed", reason: t.backup ? "Still injected; remove the injected lines first." : "There is no backup." };
      results.push({ ...base, id: "", result: r.result, reason: r.reason ?? "" });
      continue;
    }
    const entry = injectableById(id);
    if (!entry) { results.push({ ...base, result: "failed", reason: reasonFor.unknown }); continue; }
    const state = t.marks[id];
    if (op === "inject") {
      if (state !== "not-injected" && state !== "no-file") { results.push({ ...base, result: "present", reason: state === "foreign" ? "Already done by something else." : "" }); continue; }
      const r = await injectFile(t.file, id, { home, assetsDir, options: reg.injectOptions });
      if (r.result === "written") reg = recordInjection(reg, id, r.target ?? t.real);
      results.push({ ...base, result: r.result, reason: r.reason ?? "", created: !!r.created });
    } else if (op === "remove") {
      if (state !== "injected") { results.push({ ...base, result: "failed", reason: "Not injected by Minion." }); continue; }
      const r = await removeInjected(t.file, id);
      if (r.result === "removed" || r.result === "absent") reg = dropInjection(reg, id, r.target ?? t.real);
      results.push({ ...base, result: r.result, reason: r.reason ?? "", deleted: !!r.deleted });
    }
  }
  saveSkillsReg(reg);
  return { results, payload: await injectionsNow() };
});
ipcMain.handle("app-skills-injection-reinstall", async (_event, id) => {
  const entry = injectableById(String(id));
  let error = "";
  if (entry) { try { await installAssets(home, entry, assetsDir, injectOptionsFor(skillsRegNow().injectOptions, entry.id)); } catch (e) { error = `Could not install the files: ${e.code ?? e.message}`; } }
  else error = "Unknown injectable.";
  return { error, payload: await injectionsNow() };
});
ipcMain.handle("app-skills-injection-option", async (_event, id, key, value) => {
  const ok = (String(id) === "*" || injectableById(String(id))) && ["placement", "backup", "scripts"].includes(key);
  if (ok) { const reg = skillsRegNow(); saveSkillsReg({ ...reg, injectOptions: setInjectOption(reg, String(id), key, value) }); }
  return injectionsNow();
});
ipcMain.handle("app-skills-injection-reveal", (_event, kind, id) => {
  if (kind === "target") { const t = injectIndex.get(String(id)); if (t) shell.showItemInFolder(t.exists ? t.real : path.dirname(t.file)); return; }
  const e = injectableById(String(id));
  if (kind === "log" && e?.logs?.length) { const f = path.join(injectablesDir(), e.logs[0]); shell.showItemInFolder(fs.existsSync(f) ? f : injectablesDir()); }
});

ipcMain.handle("app-icons", () => Object.fromEntries(PROVIDERS.map(({ id }) => [id, iconSvg(id)])));
ipcMain.handle("app-accounts", () => paneState());
// The card's payload minus the sparkline, plus the pane row's status and sign-in state.
ipcMain.handle("app-account", async (_event, id) => {
  const payload = await cardPayload(String(id));
  if (!payload) return null;
  const { spark, ...rest } = payload;
  const row = (await paneState()).rows.find((r) => r.id === payload.id);
  return { ...rest, catalog: PROVIDERS, status: row?.status ?? "", signin: row?.signin ?? null };
});
// Ids, names, times and numbers only (history R11).
ipcMain.handle("app-history", (_event, range, accountId) => queryHistory(String(range), accountId ? String(accountId) : undefined));
// Repos charged to this account's login (and any account with the same identity), from what the scan has recorded.
ipcMain.handle("app-repos", async (_event, range, accountId) => {
  const id = accountId ? String(accountId) : "";
  const group = id ? await sameLogin(readAccounts(), id).catch(() => []) : [];
  return repoRows(String(range), [id, ...group.map((g) => g.id)], { group });
});
// docs/specs/minion-usage.md: the Usage topic. One aggregate over the recorded token lines, with each recorded repo folder folded into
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
    // E46b groups: a repo folds into the group owning the deepest copy that holds it (exactly once, as R23).
    let bestLen = -1;
    for (const p of listed) for (const c of (p.copies?.length ? p.copies : [p])) if (real && (real === c.path || real.startsWith(c.path + path.sep)) && c.path.length > bestLen) { best = p; bestLen = c.path.length; }
    // Not in Projects (no approved folder holds it yet): still a project for Usage, by its AI session folder. A worktree or other path
    // with a hidden folder in it folds into the folder above that; same-named AI session folders combine (as E46b's same-name rule).
    let into = other;
    if (best) into = folded.get(best.id) ?? folded.set(best.id, { id: best.id, name: best.name, tokens: 0, prev: 0, series: zero() }).get(best.id);
    else if (real && real !== os.homedir()) {
      const parts = real.split(path.sep), cut = parts.findIndex((seg, i) => i > 0 && seg.startsWith("."));
      const base = (cut > 1 ? parts.slice(0, cut) : parts).join(path.sep);
      const home = os.homedir();
      if (base && base !== home && base !== path.sep && !(base.startsWith(home + path.sep) && path.relative(home, base).startsWith("."))) {
        const key = "u:" + path.basename(base).toLowerCase();
        into = folded.get(key) ?? folded.set(key, { id: null, unlisted: true, name: path.basename(base), tokens: 0, prev: 0, series: zero() }).get(key);
      }
    }
    into.tokens += r.tokens; into.prev += r.prev;
    r.series.forEach((v, i) => { into.series[i] += v; });
  }
  const { repos, ...rest } = u;
  const headroom = glanceRows(refresher.rows() ?? []).filter((r) => r.ok).map((r) => ({ id: r.id, windows: r.windows.filter((w) => !w.web).map(({ key, left, resetsAt }) => ({ key, left, resetsAt })) })).filter((r) => r.windows.length);
  return { ...rest, projects: [...folded.values()].sort((a, b) => b.tokens - a.tokens), otherProjects: other, headroom, catalog: PROVIDERS };
});
// Rescan: a full round through the refresher (one at a time, hold-backs kept), then the rows as they stand.
ipcMain.handle("app-rescan", async () => {
  await refresher.refresh(true).catch(() => {});
  return paneState();
});
ipcMain.handle("app-add", mutate((provider, name) => { addAccount(provider, name); roundSoon(); }, "Could not add the account."));
ipcMain.handle("app-rename", mutate((id, name) => renameAccount(id, name), "Could not rename the account."));
ipcMain.handle("app-remove", mutate(async (id) => { await removeAccount(id); refresher.forget(id); signals.forget(id); roundSoon(); }, "Could not remove the account."));
// Sign-in from scratch. Ignored while a sign-in runs for the account; otherwise clear, then sign in at once.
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

// Sign in. The page names an account id; the command, its env and the URL stay in this process.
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

// Import. The offer is rows of words and answers at any time; an import answers with the pane
// state and the ids it made. The offer comes back only on an error, so the table can show what did import.
ipcMain.handle("app-mode", (event) => ({
  wizard: wizardActive && event.sender === appWindow?.webContents,
  previous: previousActive && event.sender === appWindow?.webContents,
  found: previousActive && event.sender === appWindow?.webContents ? previousFound.map(({ label, shown }) => ({ label, shown })) : [],
}));
ipcMain.handle("app-previous-choice", async (event, choice) => {
  if (event.sender !== appWindow?.webContents || !previousActive || previousBusy || (choice !== "keep" && choice !== "clear")) return { ok: false };
  previousBusy = true;
  try {
    if (choice === "clear") clearPrevious(previousFound, path.join(os.homedir(), ".Trash"));
    else movePreviousIn(); // keep: the old data comes into the live home
    writeChoice(userDataAtLaunch, choice);
  } catch {
    // The window is already gone, so nobody can retry. Continue startup with whatever is still on disk.
    if (!appWindow || appWindow.isDestroyed()) {
      previousActive = false;
      const resume = previousResolve;
      previousResolve = null;
      resume?.(null);
    }
    return { ok: false, error: choice === "clear" ? "Could not move the old files to the Trash." : "Could not save that choice." };
  } finally {
    previousBusy = false;
  }
  previousActive = false;
  const resume = previousResolve;
  previousResolve = null;
  wizardActive = importPending();
  if (wizardActive && appWindow && !appWindow.isDestroyed()) {
    appWindow.setResizable(false);
    appWindow.setSize(WIZARD_SIZE.width, WIZARD_SIZE.height);
    appWindow.setTitle("Set up Minion");
  }
  resume?.(choice);
  return { ok: true, wizard: wizardActive };
});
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
ipcMain.handle("glance", () => usageTab.click());
ipcMain.on("glance-open-app", () => showApp());
// The footer's icons (operator 2026-12-15: "open, settings, help, and exit just be independent icons on the bottom right"). Names only.
const GLANCE_ACTIONS = { settings: () => showSettings(), help: () => showApp({ view: "help" }), quit: () => app.quit() };
ipcMain.on("glance-action", (_event, what) => { if (Object.hasOwn(GLANCE_ACTIONS, what)) GLANCE_ACTIONS[what](); });
ipcMain.handle("app-open-settings", (_event, tab) => showSettings(String(tab))); // the main window's selectTopic for a pane that lives in Settings
ipcMain.handle("app-about", () => ({ version: app.getVersion(), ...updatePublic() }));
ipcMain.handle("app-update-offer", () => liveOffer ? { version: liveOffer.version } : null);
ipcMain.handle("app-update-dismiss", () => updateDismiss());
ipcMain.handle("app-update-install", () => updateInstall());
ipcMain.handle("app-update-set-check", (_event, on) => updateSetCheck(on === true));
ipcMain.handle("app-update-check-now", () => updateCheckNow());
ipcMain.on("glance-open-account", (_event, id) => {
  hideCard();
  showApp({ view: "account", id: String(id) });
});
// id null: the pointer left. The card closes 200 ms later unless the pointer reached it first (spec "Timing").
// Measuring once waited on requestAnimationFrame in the card page. A hidden page never fires it, so after the
// first hide the wait never ended and the card never showed again. The card page now reports its height itself.
const sizeWaiters = new Map();
// A height that arrives after the card is up (the page measured past the 400 ms wait, so the card opened at the 160 px fallback, or a live
// update changed its rows) resizes the open card in place (operator 2026-12-15: "hover window is cut or incomplete").
ipcMain.on("card-size", (_event, id, height) => {
  const wait = sizeWaiters.get(id);
  if (wait) { wait(Number(height)); return; }
  if (!card || card.isDestroyed() || !card.isVisible() || id !== cardShownId) return;
  const h = Math.max(60, Math.ceil(Number(height) || 0));
  const [w, cur] = card.getSize();
  if (!Number.isFinite(h) || h === cur) return;
  const area = screen.getDisplayMatching(card.getBounds()).workArea;
  const [x, y] = card.getPosition();
  card.setBounds({ x, y: Math.max(area.y, Math.min(y, area.y + area.height - h)), width: w, height: h });
});
const hoverCard = createHoverCard({
  glanceVisible: () => Boolean(glance && !glance.isDestroyed() && glance.isVisible()),
  payload: async (id) => { const s = dlog.span("card", "payload", { id }); try { const p = await cardPayload(id); s.end({ ok: !!p }); return p; } catch (e) { s.fail(e); throw e; } },
  measure: (payload) => new Promise((resolve) => {
    sizeWaiters.set(payload.id, (h) => { sizeWaiters.delete(payload.id); resolve(h); });
    cardShownId = payload.id;
    sendCardShow(payload);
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
ipcMain.on("card-open-plugin", (_event, plugin, open) => { hideCard(); openPluginTopic(String(plugin), plugins.glanceTopic(String(plugin)), open); });
ipcMain.on("card-signin", (_event, id) => {
  hideCard();
  showApp({ view: "account", id: String(id) });
});
ipcMain.on("glance-height", (_event, height) => {
  if (!glance || glance.isDestroyed()) return;
  const [width] = glance.getSize();
  const tray_ = tray?.getBounds();
  const max = tray_ ? screen.getDisplayNearestPoint({ x: tray_.x, y: tray_.y }).workArea.height - 40 : 800;
  glance.setSize(width, Math.min(max, Math.max(40, Math.ceil(Number(height) || 40))));
  anchor(glance);
});

// docs/specs/minion-hub.md: the hub socket. A second copy finds it answering and runs without the hub.
// Slice C: a browser's usage report is joined to an account (links.mjs); a linked one redraws the glance at once,
// an unlinked one with several candidates asks on the dashboard.
const links = createLinks({ accounts: () => readAccounts().map(({ id, provider, name }) => ({ id, provider, name })) });
function onUsage(stored) {
  const id = links.report(stored);
  if (id) usageTab.push();
  sendApp("app-changed");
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

// PLUG-1 (docs/specs/minion-plugins.md): the plugin framework's Electron glue. The logic is plugins/host.mjs; this only supplies the process
// launcher, the page view, the tray menu, the hub's two hooks and the four calls app.html makes (app-plugins, app-plugin-set, page show/hide).
import { createPluginHost } from "./plugins/host.mjs";
import { pluginViewBounds } from "./plugins/cover.mjs";
import { dialogUrl, DIALOG_WIDTH, DIALOG_MIN_HEIGHT } from "./plugins/dialog.mjs";
import { utilityFork } from "./plugins/launch.mjs";
import { spawnProgram } from "./plugins/exec.mjs";
import { resolveRequest, responseHeaders } from "./plugins/protocol.mjs";
import { OPEN_ID, resolveRowIcons } from "./plugins/clean.mjs";
import childProcess from "node:child_process";
import { createHash } from "node:crypto";
import * as appUpdate from "./app-update.mjs";

function updateUserData() { return app.getPath("userData"); }
function runningFamily() {
  try { return appUpdate.familyFromPlist(fs.readFileSync(path.join(path.dirname(process.execPath), "..", "Info.plist"), "utf8")); }
  catch { return "default"; }
}
function runningDest() { return path.resolve(process.execPath, "..", "..", ".."); }
function updateCtx(extra = {}) {
  const prefs = appUpdate.readPrefs(updateUserData());
  return {
    packaged: app.isPackaged === true,
    version: app.getVersion(),
    arch: process.arch,
    family: runningFamily(),
    caskroomRoots: appUpdate.DEFAULT_CASKROOM_ROOTS,
    checkEnabled: prefs.check,
    dismissed: prefs.dismissed,
    fetcher: githubLatest,
    userData: updateUserData(),
    ...extra,
  };
}
async function githubLatest() {
  const res = await net.fetch(appUpdate.RELEASES_LATEST, {
    headers: { "User-Agent": `Minion/${app.getVersion()}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) return { status: res.status };
  return res.json();
}
function updatePublic() {
  const ctx = updateCtx();
  const brew = app.isPackaged && appUpdate.isBrewCask(ctx);
  const channel = !app.isPackaged ? "dev" : brew ? "brew" : "packaged";
  const prefs = appUpdate.readPrefs(updateUserData());
  return {
    channel,
    check: prefs.check,
    offer: liveOffer ? { version: liveOffer.version } : null,
    checkNowStatus,
    sentence: channel === "dev" ? "This checkout does not update itself." : channel === "brew" ? "This copy is updated with Homebrew." : null,
  };
}
function broadcastUpdate() {
  const payload = liveOffer ? { version: liveOffer.version } : null;
  sendGlance("app-update-offer", payload);
  sendApp("app-update-offer", payload);
}
function applyCheckResult(out, now) {
  checkNowStatus = now ? out.status : null;
  liveOffer = out.status === "available" ? out.offer : null;
  broadcastUpdate();
}
async function runAutoCheck() {
  if (updateChecking) return updateChecking;
  updateChecking = appUpdate.check(updateCtx({ reason: "auto" })).then((out) => applyCheckResult(out, false)).catch(() => {}).finally(() => { updateChecking = null; });
  return updateChecking;
}
function stopUpdateTimer() {
  if (updateDelay) { clearTimeout(updateDelay); updateDelay = null; }
  if (updateTimer) { clearInterval(updateTimer); updateTimer = null; }
}
function startUpdateTimer() {
  stopUpdateTimer();
  if (!app.isPackaged || appUpdate.isBrewCask(updateCtx())) return;
  if (!appUpdate.readPrefs(updateUserData()).check) return;
  updateDelay = setTimeout(() => { runAutoCheck(); }, 30_000);
  updateDelay.unref?.();
  updateTimer = setInterval(() => { runAutoCheck(); }, 6 * 60 * 60 * 1000);
  updateTimer.unref?.();
}
function updateDismiss() {
  if (liveOffer) appUpdate.dismiss({ userData: updateUserData(), tag: liveOffer.version });
  liveOffer = null;
  checkNowStatus = null;
  broadcastUpdate();
  return updatePublic();
}
function updateSetCheck(on) {
  const prefs = appUpdate.readPrefs(updateUserData());
  appUpdate.writePrefs(updateUserData(), { check: on, dismissed: prefs.dismissed });
  if (!on) { liveOffer = null; checkNowStatus = null; stopUpdateTimer(); broadcastUpdate(); }
  else startUpdateTimer();
  return updatePublic();
}
async function updateCheckNow() {
  const out = await appUpdate.check(updateCtx({ reason: "now" }));
  applyCheckResult(out, true);
  return { ...updatePublic(), status: out.status };
}
function othersOnExe(exe) {
  try {
    const out = childProcess.execFileSync("lsof", ["-t", exe], { encoding: "utf8" });
    return out.trim().split(/\s+/).filter((p) => p && p !== String(process.pid));
  } catch { return []; }
}
function destOkForSwap(dest) {
  if (typeof dest !== "string" || !dest.endsWith("Minion.app")) return false;
  if (dest.includes(`${path.sep}tray${path.sep}node_modules${path.sep}electron`)) return false;
  try { fs.accessSync(dest, fs.constants.W_OK); } catch { return false; }
  const parent = path.dirname(dest);
  if (fs.existsSync(path.join(parent, "tray", "package.json")) && fs.existsSync(path.join(parent, ".git"))) return false;
  return true;
}
function tellUpdate(title, body) {
  const win = new BrowserWindow({ width: 380, height: 140, title, minimizable: false, maximizable: false, fullscreenable: false });
  const t = String(title).replace(/</g, ""), b = String(body).replace(/</g, "");
  win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(`<!doctype html><p style="font:13px/18px -apple-system,sans-serif;padding:16px">${t}<br>${b}</p>`));
}
async function downloadDmg(url, destFile, signal) {
  const res = await net.fetch(url, { signal, headers: { "User-Agent": `Minion/${app.getVersion()}` } });
  if (!res.ok) throw new Error("download failed");
  const fh = fs.openSync(destFile, "w");
  let n = 0;
  const hash = createHash("sha256");
  try {
    for await (const chunk of res.body) {
      const buf = Buffer.from(chunk);
      n += buf.length;
      if (n > appUpdate.MAX_DMG_BYTES) throw new Error("too large");
      hash.update(buf);
      fs.writeSync(fh, buf);
    }
  } finally { fs.closeSync(fh); }
  return hash.digest("hex");
}
function parseDigest(d) {
  const m = String(d || "").trim().match(/^sha256:([0-9a-f]{64})$/i);
  return m ? m[1].toLowerCase() : null;
}
async function updateInstall() {
  const offer = liveOffer;
  if (!offer || !app.isPackaged || appUpdate.isBrewCask(updateCtx())) return { ok: false };
  const userData = updateUserData();
  const dest = runningDest();
  const dmg = path.join(userData, path.basename(offer.name || "Minion.dmg"));
  const abort = new AbortController();
  const prog = new BrowserWindow({ width: 360, height: 120, title: "Minion update", minimizable: false, maximizable: false, fullscreenable: false });
  prog.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(`<!doctype html><p style="font:13px/18px -apple-system,sans-serif;padding:16px">Downloading Minion ${offer.version}…</p><p style="padding:0 16px"><button onclick="window.close()">Cancel</button></p>`));
  prog.on("closed", () => abort.abort());
  try {
    const hex = await downloadDmg(offer.url, dmg, abort.signal);
    const want = parseDigest(offer.digest);
    if (!want || hex !== want) {
      try { fs.unlinkSync(dmg); } catch { /* gone */ }
      tellUpdate("Update failed", "The download did not match GitHub's digest. This copy was left as it is.");
      return { ok: false };
    }
  } catch (e) {
    try { fs.unlinkSync(dmg); } catch { /* gone */ }
    if (abort.signal.aborted) return { ok: false };
    tellUpdate("Update failed", "Could not download the update. This copy was left as it is.");
    return { ok: false };
  } finally {
    if (!prog.isDestroyed()) prog.close();
  }
  const exe = path.join(dest, "Contents", "MacOS", "Minion");
  if (!destOkForSwap(dest) || othersOnExe(exe).length) {
    childProcess.execFile("open", [dmg], () => {});
    tellUpdate("Install Minion " + offer.version, "Drag Minion to Applications, then quit this copy.");
    return { ok: true, path: "open" };
  }
  let mount = "";
  try {
    const plist = childProcess.execFileSync("hdiutil", ["attach", "-nobrowse", "-readonly", "-plist", dmg], { encoding: "utf8" });
    const m = plist.match(/<key>mount-point<\/key>\s*<string>([^<]+)<\/string>/);
    mount = m ? m[1] : "";
    const bundled = path.join(mount, "Minion.app");
    if (!mount || !fs.existsSync(bundled)) throw new Error("no app");
    const info = fs.readFileSync(path.join(bundled, "Contents", "Info.plist"), "utf8");
    if (!info.includes("com.snowcreeksoftware.minion")) throw new Error("bundle id");
    const staging = path.join(userData, "Minion-update.app");
    fs.rmSync(staging, { recursive: true, force: true });
    childProcess.execFileSync("ditto", [bundled, staging]);
    try { childProcess.execFileSync("hdiutil", ["detach", mount, "-quiet"]); } catch { /* still staged */ }
    mount = "";
    const helper = path.join(userData, "update-helper.sh");
    fs.writeFileSync(helper, appUpdate.helperSource({ pid: process.pid, staging, dest }), { mode: 0o755 });
    const child = childProcess.spawn("/bin/sh", [helper], { detached: true, stdio: "ignore" });
    child.unref();
    app.quit();
    return { ok: true, path: "swap" };
  } catch {
    if (mount) try { childProcess.execFileSync("hdiutil", ["detach", mount, "-quiet"]); } catch { /* */ }
    childProcess.execFile("open", [dmg], () => {});
    tellUpdate("Install Minion " + offer.version, "Drag Minion to Applications, then quit this copy.");
    return { ok: true, path: "open" };
  }
}

protocol.registerSchemesAsPrivileged([{ scheme: "minion-plugin", privileges: { standard: true, secure: true } }]);

// Created here, ahead of the hub socket, so the host can register plugin kinds on it and it can hand records and reads back to the host.
const records = createRecords({
  onUsage: (stored) => onUsage(stored),
  onPluginRecord: (plugin, kind, stored) => plugins.onRecord(plugin, kind, stored),
  pluginAnswer: (plugin, kind, args) => plugins.answer(plugin, kind, args),
});
// The ops plugins declare (hubOps) and the standing links browsers keep open, shared by the plugin host and the hub.
const hubOps = createOpTable({ call: (plugin, name, args, ctx) => plugins.op(plugin, name, args, ctx) });
const hubLinks = createBrowserLinks();
const pluginViews = new Map(); // webContents id -> plugin id: which plugin a page call is for comes from here, never from the page
const pluginDialogs = new Map(); // plugin id -> child BrowserWindow (one editor at a time)
let pluginView = null;
let pluginViewId = null;
let pluginTopicId = null;
let pluginPageCover = false;
let lastPluginSlot = null;

const plugins = createPluginHost({
  bundledDir: path.join(here, "plugins"),
  userDir: path.join(app.getPath("userData"), "plugins"),
  dataRoot: path.join(app.getPath("userData"), "plugin-data"),
  stateFile: path.join(app.getPath("userData"), "plugins.json"),
  shimPath: path.join(here, "plugins", "shim.mjs"),
  fork: utilityFork(utilityProcess),
  onChange: () => {
    sendApp("app-plugins-changed");
    syncPluginTabs();
    pushTabContent();
  },
  services: {
    log: (...a) => { console.log(...a); },
    trace: (event, fields) => dlog.debug("plugin", event, fields),
    registerKind: (k, id) => { try { records.registerKind(k, id); } catch (e) { console.error("minion: plugin kind refused:", e.message); } },
    unregisterKind: (k, id) => records.unregisterKind(k, id),
    registerOp: (name, id) => { try { hubOps.register(name, id); } catch (e) { console.error("minion: plugin op refused:", e.message); } },
    unregisterOp: (name, id) => hubOps.unregister(name, id),
    linkOpen: (profile, url) => hubLinks.open(profile, url),
    linkAsk: (profile, msg) => hubLinks.ask(profile, msg),
    linkPush: (profile, msg) => hubLinks.push(profile, msg),
    notify: (id, n) => showNote({ title: n.title, body: n.body }, () => showApp()),
    projects: () => { projectList(); return [...projectIndex.values()].map((p) => ({ id: p.id, name: p.name, path: p.path, lastBy: p.lastBy ?? {} })); },
    projectsAdd: (a) => listedProjectAdd(a),
    pickFolder: (a) => pluginPickFolder(a),
    accounts: () => accountsForPlugins(),
    livePoke: () => live.poke(), // a page's refresh of a process-reading plugin (Activity): the host's one working-now round now (tray/live.mjs)
    usage: () => usageSnapshot(),
    spawn: spawnProgram(childProcess),
    openTopic: ({ id, topic, open }) => openPluginTopic(id, topic, open),
    openProject: (id) => showApp({ view: "projects", id }),
    prefsChanged: (id, values) => { if (pluginView && pluginViewId === id) pluginView.webContents.send("plugin-prefs", values); },
    post: (id, topic, data) => {
      if (pluginView && pluginViewId === id) pluginView.webContents.send("plugin-post", topic, data);
      const d = pluginDialogs.get(id);
      if (d && !d.isDestroyed()) d.webContents.send("plugin-post", topic, data);
    },
  },
});

// One WebContentsView per plugin; its topics share it, so switching topics loads the other page in the same view (pluginTopicId is the one loaded).
function pluginTopicOf(id, tid) {
  const ts = plugins.topicsOf(id);
  return ts.find((t) => t.id === tid) ?? ts[0] ?? null;
}
function pluginContentSize() {
  if (!appWindow || appWindow.isDestroyed()) return { width: 0, height: 0 };
  const [width, height] = appWindow.getContentSize();
  return { width, height };
}
function placePluginView(slot) {
  if (!pluginView) return;
  if (slot) lastPluginSlot = slot;
  const bounds = pluginViewBounds(pluginPageCover, lastPluginSlot, pluginContentSize());
  if (bounds) pluginView.setBounds(bounds);
}
function coverPluginPage(on) {
  pluginPageCover = on === true;
  placePluginView();
}
function closePluginDialog(id) {
  const w = pluginDialogs.get(id);
  if (w && !w.isDestroyed()) w.close();
}
function openPluginDialog(id, opts = {}, sender) {
  if (!appWindow || appWindow.isDestroyed()) return;
  const existing = pluginDialogs.get(id);
  if (existing && !existing.isDestroyed()) {
    if (sender && sender === existing.webContents) {
      pluginViews.delete(existing.webContents.id);
      pluginDialogs.delete(id);
      existing.close();
    } else {
      existing.show();
      existing.focus();
      return;
    }
  }
  const url = dialogUrl(id, opts.file, opts.query);
  if (!url || !plugins.dirOf(id)) return;
  const title = String(opts.title ?? "");
  const width = Math.max(320, Number(opts.width) || DIALOG_WIDTH);
  const height = Math.max(DIALOG_MIN_HEIGHT, Number(opts.height) || DIALOG_MIN_HEIGHT);
  const minHeight = Math.max(320, Number(opts.minHeight) || DIALOG_MIN_HEIGHT);
  const w = new BrowserWindow({
    parent: appWindow,
    modal: true,
    title,
    width,
    height,
    minWidth: 320,
    minHeight,
    useContentSize: true,
    fullscreenable: false,
    maximizable: false,
    webPreferences: {
      preload: path.join(here, "plugins", "page-preload.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  const origin = `minion-plugin://${id}/`;
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  w.webContents.on("will-navigate", (e, nav) => { if (!nav.startsWith(origin)) e.preventDefault(); });
  // The id is captured now: once the window is closed its webContents is destroyed and reading .id throws (T-DIALOG-DESTROYED).
  const viewId = w.webContents.id;
  pluginViews.set(viewId, id);
  pluginDialogs.set(id, w);
  w.on("closed", () => {
    pluginViews.delete(viewId);
    if (pluginDialogs.get(id) === w) pluginDialogs.delete(id);
  });
  w.loadURL(url);
}
function showPluginPage(id, rect, tid) {
  const topic = pluginTopicOf(id, tid);
  if (!appWindow || appWindow.isDestroyed() || !topic?.page || !rect) return;
  const n = (v) => Math.max(0, Math.round(Number(v) || 0));
  const bounds = { x: n(rect.x), y: n(rect.y), width: n(rect.width), height: n(rect.height) };
  if (pluginViewId !== id) {
    hidePluginPage();
    const view = new WebContentsView({ webPreferences: { preload: path.join(here, "plugins", "page-preload.cjs"), sandbox: true, contextIsolation: true, nodeIntegration: false } });
    const origin = `minion-plugin://${id}/`;
    view.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    view.webContents.on("will-navigate", (e, url) => { if (!url.startsWith(origin)) e.preventDefault(); });
    pluginViews.set(view.webContents.id, id);
    pluginView = view; pluginViewId = id;
    appWindow.contentView.addChildView(view);
    loadPluginTopic(id, topic);
    plugins.pageOpened(id);
    if (id === "agents") live.setOpen("page", true); // the Activity/Agents page: page-open is one round now, then 10 s
  } else if (pluginTopicId !== topic.id) {
    pluginPageCover = false;
    loadPluginTopic(id, topic);
  }
  placePluginView(bounds);
}
// A topic opened at an item (#a-<hex>) keeps that item when its page is loaded again without a new open: a late placement of the previous topic,
// or a plugin reload, reloads the page, and the pending open was already used (operator 2026-12-16: clicking an agent showed "Agent not found").
const lastPluginHash = new Map(); // "<plugin>/<topic>" -> "#<open>"
function loadPluginTopic(id, topic) {
  const k = `${id}/${topic.id}`;
  let hash = pendingPluginOpen?.id === id && pendingPluginOpen.topic === topic.id ? "#" + pendingPluginOpen.open : "";
  if (hash) { pendingPluginOpen = null; lastPluginHash.set(k, hash); }
  else if (topic.sidebar === false) hash = lastPluginHash.get(k) ?? ""; // only a page reached by a link (the agent page); a sidebar topic opens plain
  pluginTopicId = topic.id;
  pluginView.webContents.loadURL(`minion-plugin://${id}/${String(topic.page).replace(/^\/+/, "")}${hash}`);
}
function hidePluginPage() {
  if (!pluginView) return;
  const view = pluginView, id = pluginViewId;
  closePluginDialog(id);
  pluginPageCover = false; lastPluginSlot = null;
  pluginView = null; pluginViewId = null; pluginTopicId = null;
  pluginViews.delete(view.webContents.id);
  try { appWindow?.contentView.removeChildView(view); view.webContents.close(); } catch { /* the window is closing */ }
  plugins.pageClosed(id);
  if (id === "agents") live.setOpen("page", false);
}

// PLUG-TOOLS: each plugin's "works better with" tools. Status is looked up here (PATH, then the login shell); an install runs only on the click.
import { createTools } from "./plugins/tools.mjs";
import { pluginIdOfSender } from "./plugins/sender.mjs";
const pluginTools = createTools({
  resolve: (name) => resolveCli(name),
  execFile: childProcess.execFile,
  // The browser plugin knows its profiles; ask it through the hub op the agents use, so there is no new link between the two.
  probes: { "browser/extension": async () => { try { return (await plugins.op("browser", "browser_profiles", {})).profiles.length > 0; } catch { return null; } } },
  extensionDir: path.join(here, "..", "extension"),
  openExternal: (url) => shell.openExternal(url),
  showItem: (p) => shell.showItemInFolder(p),
  onChange: () => { sendApp("app-plugins-changed"); },
});
ipcMain.handle("app-plugins", (_event, fresh) => pluginTools.decorate(plugins.list(), fresh === true));
ipcMain.handle("app-tool-act", async (_event, id, toolId) => {
  try { return await pluginTools.act(plugins.list().find((p) => p.id === String(id)), String(toolId), plugins.dirOf(String(id))); } catch (e) { return { ok: false, error: e?.message ?? "Could not do that." }; }
});
ipcMain.handle("app-plugin-set", async (event, id, patch = {}) => {
  try {
    if (patch.reload) { hidePluginPage(); await plugins.reload(); } else if (patch.add) {
      const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender) ?? undefined, { title: "Add plugin", properties: ["openDirectory"], buttonLabel: "Add" });
      if (r.canceled || !r.filePaths[0]) return { ok: true, canceled: true };
      hidePluginPage();
      await plugins.install(r.filePaths[0]);
    } else {
      const pid = String(id);
      if (patch.prefs && typeof patch.prefs === "object") plugins.setPrefs(pid, patch.prefs);
      if (typeof patch.showInPopover === "boolean") plugins.setShowInPopover(pid, patch.showInPopover);
      if (patch.removeData) await plugins.removeData(pid);
      if (patch.restart) await plugins.restart(pid);
      if (patch.enabled === true) await plugins.enable(pid, { consent: patch.consent === true });
      else if (patch.enabled === false) { if (pluginViewId === pid) hidePluginPage(); await plugins.disable(pid); }
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e?.message ?? "Could not do that.", needsConsent: !!e?.needsConsent, permissions: e?.permissions };
  }
});
// PLUG-5 (docs/specs/minion-plugins.md Catalog): the Browse tab's calls. The logic is plugins/catalog.mjs and fetchinstall.mjs.
import { createCatalog, cardState, unlisted } from "./plugins/catalog.mjs";
import { httpsFetcher, installFromCatalog } from "./plugins/fetchinstall.mjs";
import { parseReadme } from "./plugins/readme.mjs";
const bundledIdsNow = () => plugins.list().filter((p) => p.bundled).map((p) => p.id);
const catalogFetcher = httpsFetcher((url, init) => net.fetch(url, init), { userAgent: `Minion/${app.getVersion()}` });
const catalog = createCatalog({
  fetcher: catalogFetcher, cacheFile: path.join(cacheDir(), "catalog-cache.json"), readmeDir: path.join(cacheDir(), "catalog-readmes"),
  bundledIds: bundledIdsNow, log: (...a) => console.log("minion:", ...a),
});
setInterval(() => { catalog.tick().catch(() => {}); }, 3_600_000).unref();
ipcMain.handle("app-catalog", async (_event, force) => {
  const v = force === "cached" ? catalog.view() : await catalog.refresh({ force: force === true }); // "cached": Installed's Update badges, no network
  const ctx = { installed: plugins.list(), bundledIds: bundledIdsNow(), appVersion: app.getVersion() };
  return {
    cards: v.entries.map((e) => cardState(e, ctx)), fetchedAt: v.fetchedAt, error: v.error, offline: v.offline, empty: v.empty,
    unlisted: ctx.installed.filter((p) => unlisted(p, v.entries)).map((p) => p.id),
  };
});
ipcMain.handle("app-open-https", (_event, url) => { if (/^https:\/\//i.test(String(url))) shell.openExternal(String(url)).catch(() => {}); });
ipcMain.handle("app-open-mailto", (_event, url) => {
  if (url !== undefined && url !== "mailto:feedback@snowcreeksoftware.com") return;
  shell.openExternal("mailto:feedback@snowcreeksoftware.com").catch(() => {});
});
ipcMain.handle("app-catalog-detail", async (_event, id) => ({ readme: parseReadme(await catalog.readme(String(id))), icon: await catalog.icon(String(id)) }));
ipcMain.handle("app-catalog-install", async (_event, id, mode) => {
  try {
    const entry = catalog.entryOf(String(id));
    if (!entry) throw new Error("That plugin is not in the catalog");
    hidePluginPage();
    await installFromCatalog({
      entry, mode: mode === "update" ? "update" : "install", fetcher: catalogFetcher, downloadsDir: path.join(cacheDir(), "plugin-downloads"),
      host: plugins, bundledIds: bundledIdsNow(), appVersion: app.getVersion(),
    });
    return { ok: true };
  } catch (e) { return { ok: false, error: e?.message ?? "Could not install that." }; }
});
// Plugin pages belong to the app window only: the Settings window lists and configures plugins but never hosts or disturbs a page.
const fromAppWindow = (event) => !!appWindow && !appWindow.isDestroyed() && event.sender === appWindow.webContents;
ipcMain.handle("app-plugin-page-show", (event, id, rect, tid) => fromAppWindow(event) && showPluginPage(String(id), rect, typeof tid === "string" ? tid : undefined));
ipcMain.handle("app-plugin-page-hide", (event) => { if (fromAppWindow(event)) hidePluginPage(); });
// The page is a native view over the pane, above any sheet the app draws: a sheet parks it (hidden, not destroyed) while it is open.
ipcMain.handle("app-plugin-page-park", (event, parked) => { if (!pluginView || !fromAppWindow(event)) return; pluginView.setVisible(parked !== true); if (parked !== true) { try { pluginView.webContents.focus(); } catch { /* closing */ } } });
// A page reads and changes its own plugin's preferences; the plugin is the sender's, never an argument.
const pluginOfSender = (event) => pluginIdOfSender(pluginViews, event.sender.id);
// A page with its own title row draws its own cog; it asks the app window to open this plugin's settings sheet.
ipcMain.handle("plugin-open-settings", (event) => {
  const id = pluginOfSender(event);
  if (appWindow && !appWindow.isDestroyed()) appWindow.webContents.send("app-plugin-settings", id);
});
ipcMain.handle("plugin-cover-window", (event, on) => {
  const id = pluginOfSender(event);
  if (!id || id !== pluginViewId) return;
  coverPluginPage(on === true);
});
ipcMain.handle("plugin-open-dialog", (event, opts) => {
  openPluginDialog(pluginOfSender(event), opts && typeof opts === "object" ? opts : {}, event.sender);
});
ipcMain.handle("plugin-prefs-get", (event) => plugins.pagePrefs(pluginOfSender(event)));
ipcMain.handle("plugin-prefs-set", (event, prefId, value) => plugins.pageSetPref(pluginOfSender(event), String(prefId), value));
ipcMain.handle("plugin-call", (event, method, args) => {
  const id = pluginViews.get(event.sender.id);
  if (!id) throw new Error("not a plugin page");
  if (id === "browser" && Object.hasOwn(CONNECT_CALLS, String(method))) return CONNECT_CALLS[String(method)](args);
  return plugins.callPlugin(id, String(method), Array.isArray(args) ? args : []);
});
// The popover opens on Usage; a plugin gets a tab only when the operator turned "Show in popover" on (2026-12-13).
// plugins.sections() already returns only those, so a plugin never offered cannot appear here. Tab ids are namespaced so a plugin id can never shadow "usage".
const pluginTabs = new Map(); // plugin id -> {title, order, dispose}
// A row's icon is a provider id (checked by cleanGlanceRows); it crosses as our own icon file's markup, or not at all.
const withIcons = (rows) => resolveRowIcons(rows, iconSvg);
function syncPluginTabs() {
  const want = new Map(plugins.sections().map((s, i) => [s.plugin, { title: s.title, order: 10 + i }]));
  for (const [id, t] of pluginTabs) {
    const w = want.get(id);
    if (!w || w.title !== t.title || w.order !== t.order) { t.dispose(); pluginTabs.delete(id); }
  }
  for (const [id, w] of want) {
    if (pluginTabs.has(id)) continue;
    const dispose = tabs.register({ id: "plugin:" + id, title: w.title, order: w.order, kind: "rows", more: id, source: () => withIcons(plugins.sections().find((s) => s.plugin === id)?.rows ?? []) });
    pluginTabs.set(id, { ...w, dispose });
  }
}
// Usage keeps its own glance-rows channel; every rows tab is pushed as {id, rows} (opted-in plugin rows change without the list changing).
function pushTabContent() {
  for (const t of tabs.list()) if (t.kind === "rows") sendGlance("glance-tab-content", { id: t.id, rows: tabs.content(t.id) ?? [] });
}
tabs.onChange(() => sendGlance("glance-tabs", tabs.list()));
ipcMain.handle("glance-tabs", () => { syncPluginTabs(); return tabs.list(); });
ipcMain.handle("glance-tab-content", (_event, id) => tabs.content(String(id)) ?? []);
// A row's `open` (already checked by cleanGlanceRows) is handed to the plugin's page as its location hash when the page is next placed.
let pendingPluginOpen = null;
// The topic it lands on is the manifest's glance.topic (default the first), so a plugin with several topics says which one its rows open.
function openPluginTopic(id, tid, open) {
  const topic = pluginTopicOf(id, tid);
  if (!topic) return;
  pendingPluginOpen = typeof open === "string" && OPEN_ID.test(open) ? { id, topic: topic.id, open } : null;
  if (pendingPluginOpen && pluginViewId === id) placePendingOpen();
  showApp({ view: "plugin", id, topic: topic.id });
}
ipcMain.on("app-open-plugin", (_event, id, open) => openPluginTopic(String(id), plugins.glanceTopic(String(id)), open)); // a project page's Agents row
ipcMain.on("glance-open-plugin", (_event, id, open) => openPluginTopic(String(id), plugins.glanceTopic(String(id)), open));
function placePendingOpen() {
  const p = pendingPluginOpen;
  if (!p || !pluginView || pluginViewId !== p.id) return;
  const topic = pluginTopicOf(p.id, p.topic);
  if (topic?.page) loadPluginTopic(p.id, topic); // consumes the pending open as the page's #hash
}

let quittingPlugins = false;
app.on("before-quit", (event) => {
  if (quittingPlugins) return;
  quittingPlugins = true;
  event.preventDefault();
  plugins.stop().catch(() => {}).finally(() => app.quit());
});

function editMenu(flags) {
  const on = (name) => !flags || flags[name] !== false;
  return Menu.buildFromTemplate([
    { role: "undo", enabled: on("canUndo") },
    { role: "redo", enabled: on("canRedo") },
    { type: "separator" },
    { role: "cut", enabled: on("canCut") },
    { role: "copy", enabled: on("canCopy") },
    { role: "paste", enabled: on("canPaste") },
    { type: "separator" },
    { role: "selectAll", enabled: on("canSelectAll") },
  ]);
}

// Electron emits context-menu while the right button is still down and then closes the menu on button-up.
// Remember the click and pop the menu only after the page has seen the button come up (or 400 ms).
app.on("browser-window-created", (_event, win) => {
  const watchButton = `(() => {
    if (window.__minionRightUp !== undefined) return;
    window.__minionRightUp = 0;
    addEventListener("mouseup", (e) => { if (e.button === 2) window.__minionRightUp = Date.now(); }, true);
  })()`;
  const arm = () => { win.webContents.executeJavaScript(watchButton, true).catch(() => {}); };
  win.webContents.on("dom-ready", arm);
  win.webContents.on("context-menu", (_event, params) => {
    if (!params.isEditable) return;
    const menu = editMenu(params.editFlags);
    const opened = Date.now();
    const tick = () => {
      if (win.isDestroyed()) return;
      win.webContents.executeJavaScript("window.__minionRightUp >= " + (opened - 40), true).then((up) => {
        if (win.isDestroyed()) return;
        if (!up && Date.now() - opened < 400) { setTimeout(tick, 16); return; }
        menu.popup({ window: win });
      }).catch(() => { if (!win.isDestroyed()) menu.popup({ window: win }); });
    };
    setTimeout(tick, 0);
  });
});

// T-EXT-EASY (docs/specs/minion-hub.md H14-H18): the app registers its own browser host, and the Browsers page's Connect card reads it from here.
// Registration runs only in the copy that bound the hub socket, after the bind; a second copy and a skipped copy write nothing (H17).
// The card is served by intercepting three of the browser page's calls in plugin-call below, because the state (registration results, the
// hub's link set) lives in this process; the plugin stays as it was. When the Browsers plugin is off there is no page, so no card (spec).
const hostReg = { results: {}, skipped: null, packs: {} };
const linkedBrowsers = new Map(); // hub conn -> browser name, for each conn whose `link` was accepted (H18)
const regArgs = () => ({ root: dataDir(), execPath: process.execPath, entry: path.join(here, "hub", "host-main.mjs"), worktree: inLinkedWorktree(here), log: (s) => dlog[/ failed/.test(s) ? "warn" : "info"]("hub", "browser-hosts", { msg: s }) });
function registerHosts(only = null) {
  if (hubClaim?.role !== "primary") { hostReg.skipped = hubClaim ? "second" : "nohub"; return; }
  if (process.platform !== "darwin") return; // Windows start registration is Proposed (spec)
  const r = registerBrowserHosts({ ...regArgs(), only });
  if (r.skipped) { hostReg.skipped = r.skipped; return; }
  hostReg.skipped = null;
  hostReg.results = only ? { ...hostReg.results, ...r } : r;
  if (!only) hostReg.packs = refreshPacks({ userData: app.getPath("userData"), log: regArgs().log });
}
function connectView() {
  return connectCard({ browsers: installedBrowsers(), results: hostReg.results, linked: new Set(linkedBrowsers.values()), skipped: hostReg.skipped, packs: hostReg.packs, checkout: !app.isPackaged });
}
function postConnect() {
  if (pluginView && pluginViewId === "browser") pluginView.webContents.send("plugin-post", "connect", connectView());
}
// Bundle ids for `open -b`, used only once a store listing exists (STORE_ID); until then Connect shows the guide.
const BUNDLE_ID = { chrome: "com.google.Chrome", arc: "company.thebrowser.Browser", brave: "com.brave.Browser", edge: "com.microsoft.edgemac" };
const CONNECT_CALLS = {
  connectView: () => connectView(),
  checkAgain: () => { registerHosts(); return connectView(); },
  // Show in Finder: only a folder the card itself offered, never a path the page names.
  showFolder: (args) => {
    const folder = String((Array.isArray(args) ? args[0] : args)?.folder ?? "");
    if (Object.values(hostReg.packs).some((p) => p.ok && p.dir === folder)) shell.showItemInFolder(folder);
  },
  connect: (args) => {
    const browser = String((Array.isArray(args) ? args[0] : args)?.browser ?? "");
    if (!installedBrowsers().includes(browser)) return connectView();
    registerHosts([browser]);
    if (STORE_ID && BUNDLE_ID[browser] && !hostReg.skipped) childProcess.execFile("open", ["-b", BUNDLE_ID[browser], `https://chromewebstore.google.com/detail/${STORE_ID}`], () => {});
    return connectView();
  },
};

let hubClaim = null;
async function startHub() {
  shareLevels();
  try {
    const hub = createHub({
      records,
      live: refresher,
      levels: () => levelsOf(appearanceNow()),
      ops: hubOps,
      links: hubLinks,
      services: {
        has: (name) => plugins.hasService(name),
        call: (name, args) => plugins.callService(name, args),
      },
      userData: app.getPath("userData"),
    });
    // H18: a conn whose `link` the hub accepted is that browser's live link until it closes; the card is redrawn on each change, so no polling.
    const handle = async (req, conn) => {
      const reply = await hub.handle(req, conn);
      if (conn && req?.op === "link" && reply?.ok === true && typeof req.src === "string" && req.src.startsWith("ext:") && !linkedBrowsers.has(conn)) {
        linkedBrowsers.set(conn, req.src.slice(4));
        postConnect();
      }
      return reply;
    };
    const onClose = (conn) => { hub.closed(conn); if (linkedBrowsers.delete(conn)) postConnect(); };
    hubClaim = await claimHub(hubAddress(dataDir()), handle, { onClose, lineLimit: hub.lineLimit });
    if (hubClaim.role === "second") console.log("minion: another copy answers the hub socket; running without the hub.");
    else console.log("minion: hub listening.");
  } catch (e) {
    console.error("minion: hub not started:", e?.message ?? e); // the app still works without it
  }
  // Registration is part of the hub, not of the Browsers plugin, so it runs whether or not that plugin is on. It never stops the app.
  try { registerHosts(); } catch (e) { console.error("minion: browser hosts not registered:", e?.message ?? e); }
}
app.on("before-quit", () => { hubClaim?.close().catch(() => {}); });

// A tray app outlives its popover, so closing the popover must not quit.
app.on("window-all-closed", () => {});

// The old data folder, moved into the live home. Once, and only when the operator keeps it.
function movePreviousIn() {
  try {
    const m = migrateLegacy({ home: os.homedir(), live: dataDir() });
    if (m.moved) dlog.info("migration", "the old data folder moved into the live home");
  } catch (e) {
    dlog.warn("migration", "the old data folder could not be moved; the app continues on the live home", { err: e?.message });
  }
}

app.whenReady().then(async () => {
  // Leftover accounts, history, or an older folder: what happens to them is the operator's call. `keep` moves them into the live home,
  // `clear` trashes them, `ignore` leaves them alone, and the default asks (the card). Closing the window keeps the files for this launch
  // and asks again next time. An override (N4) and a linked worktree (N12) never touch them.
  const found = listPrevious({
    usage: dataDir(),
    legacy: legacyRoot(),
    userData: userDataWasThere ? userDataAtLaunch : "",
    hosts: hostManifests(),
  });
  if (!overridden() && !inLinkedWorktree(here)) {
    if (previousMode() === "keep") movePreviousIn();
    else if (previousMode() === "clear") {
      try { clearPrevious(found, path.join(os.homedir(), ".Trash")); } catch (e) { dlog.warn("migration", "the old folder could not be trashed", { err: e?.message }); }
    }
  }
  // The card is for a NEW install that found an earlier Minion's files. An install that already has its settings has nothing to decide: its
  // data is its own, and offering to trash it would be offering to delete the running install's accounts.
  if (previousMode() === "ask" && !userDataWasThere && needsChoice(userDataAtLaunch, found)) {
    previousFound = found;
    previousActive = true;
    await new Promise((resolve) => { previousResolve = resolve; showApp(); });
  }
  // Ask before the first round: a round may migrate plans.json and write accounts.json.
  const firstLaunch = importPending();
  refresher.refresh(true);
  startHub();
  protocol.handle("minion-plugin", async (req) => {
    const r = resolveRequest(req.url, plugins.pluginDir, plugins.topicIcon);
    if (r.status !== 200) return new Response("not found", { status: r.status });
    const body = r.file ? await fs.promises.readFile(r.file) : r.body;
    // P10: Cache-Control no-store — Chromium otherwise keeps an old ES module on this standard+secure scheme.
    return new Response(body, { headers: responseHeaders(r.type) });
  });
  plugins.start().then(() => console.log(`minion: plugin host started; ${plugins.list().filter((p) => p.enabled).length} plugins enabled of ${plugins.list().length} found.`)).catch((e) => console.error("minion: plugin host not started:", e?.message ?? e));
  // sleep / wake (docs/specs/minion-live.md event set). display-off / display-on are not heard: Electron 45 powerMonitor has no display sleep event,
  // and the lock and login-session events are not the display, so nothing stands in for them (spec "Where the code differs").
  powerMonitor.on("suspend", () => { live.sleep(); plugins.sleep(); });
  powerMonitor.on("resume", () => { plugins.wake(); live.wake(); });
  setInterval(() => refresher.refresh(true), REFRESH_MS);
  tray = new Tray(trayImage(false));
  paintTrayIcon();
  live.start(); // the first working-now round; its timer re-arms itself from each finished round
  tray.setToolTip?.("Minion tracks your agentic workflow");
  // Darwin opens the glance on click. Windows also emits click for a double-click, and
  // setIgnoreDoubleClickEvents is macOS-only, so a single click waits out the system double-click time.
  let glanceClick = null;
  tray.on("click", () => {
    if (!waitsForDoubleClick()) { showGlance(); return; }
    clearTimeout(glanceClick);
    glanceClick = setTimeout(() => { glanceClick = null; showGlance(); }, doubleClickWaitMs());
  });
  // Build the popover hidden at start, so it gathers usage and plugin rows in the background and its first open is already drawn and
  // sized (operator, 2026-12-13: "can't it update that intermittently and low performance drag in background").
  setTimeout(() => { try { ensureGlance(); } catch { /* built on the first click instead */ } }, 2000).unref?.();
  tray.on("double-click", () => {
    if (glanceClick) { clearTimeout(glanceClick); glanceClick = null; }
    showApp();
  });
  // Built at each right-click, so a plugin's items (between Settings and the separator) are always the current ones.
  const trayMenu = () => Menu.buildFromTemplate([
    { label: "Open", click: () => showApp() },
    { label: "Settings…", click: () => showSettings() },
    ...plugins.menuItems().map((i) => ({ label: i.title, enabled: i.enabled, click: () => plugins.runCommand(i.plugin, i.command) })),
    { type: "separator" },
    { label: "Quit Minion", click: () => app.quit() },
  ]);
  tray.on("right-click", () => tray.popUpContextMenu(trayMenu()));
  Menu.setApplicationMenu(Menu.buildFromTemplate(appMenuTemplate(app.name, () => showSettings(), () => showApp({ view: "help" })))); // ⌘, from any Minion window
  hideDock(app);
  if (firstLaunch) showApp();
  setTimeout(searchIfStale, 4000);
  startUpdateTimer();
});
