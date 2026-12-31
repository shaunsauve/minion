// Every folder Minion keeps on disk and both of its ids, defined once (docs/specs/minion-names.md § tray/places.mjs, N10). Each function takes
// { env, home, platform, self } so a test asks "where would this go?" without swapping HOME or setting process.env.
// It imports nothing but node:os, node:path and node:url on purpose: the sandboxed plugins and bin/minion import it, and neither may pull in
// Electron or the usage module.
//
// Two layouts, chosen by how Minion runs (N11, § Two places): a checkout keeps everything under <checkout>/build/{data,logs}, and an installed
// app uses ~/Library/Application Support/Minion and ~/Library/Logs/Minion. MINION_DATA_DIR overrides both. The layout is decided from this
// module's own path, so the app, bin/minion, the native host and the plugins always agree.
// See also:
//   tray/main.mjs - sets Electron's userData from userDataDir(), runs the one-time move first, and refuses a retired variable at start (retiredEnv).
//   tray/bin/minion - the CLI's tripwire, its "finish the move first" line, and its host wrappers under binDir().
//   tray/hub/host-main.mjs - the native host's tripwire.
//   tray/platform.mjs - APP_ID (Windows AppUserModelID), HOST_NAME and binDir() for the Windows host stub.
//   tray/package.json - build.appId, the one other copy of APP_ID: electron-builder strips `build` from the packaged package.json, so the app cannot
//     read it back at run time. tray/places.test.mjs pins the two equal.
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// One company id (spec decision b). The bundle id and the NativeMessagingHosts name are different namespaces, so one string serves both.
export const HOST_NAME = "com.snowcreeksoftware.minion";
export const APP_ID = HOST_NAME;

const at = ({ env = process.env, home = os.homedir(), platform = process.platform, self = fileURLToPath(import.meta.url) } = {}) => ({ env, home, platform, self });

// MINION_DATA_DIR isolates a test or agent launch (promise 5, N4): data, userData and logs go under it. The injectables follow it too.
export const overridden = (o) => Boolean(at(o).env.MINION_DATA_DIR);

// N6: while agents still hold an old account home, the move waits and this session runs on the old folders — the two the install has today, which
// is one home (spec § The gate). main.mjs sets this once, before anything reads a location; nothing else writes it.
let session = null;
export const setSessionPaths = ({ data, userData } = {}) => { session = data ? { data, userData: userData ?? data } : null; };
export const sessionPaths = () => session;

// Which layout this copy runs in (N11, § Two places). A packaged app loads this module from inside app.asar; a checkout loads it from
// <checkout>/tray/places.mjs. The path is injectable so a test can read the release layout without an app.asar on disk.
export function layout(o = {}) {
  const { env, self } = at(o);
  if (env.MINION_DATA_DIR) return { kind: "override", checkout: null };
  const inAsar = self.split(path.sep).includes("app.asar");
  return { kind: inAsar ? "release" : "development", checkout: inAsar ? null : path.resolve(path.dirname(self), "..") };
}

// Accounts, plans, levels, history, hub records, account homes, host wrappers, the injectables and the three caches.
export function dataDir(o = {}) {
  const { env, home, platform } = at(o);
  if (session) return session.data;
  if (env.MINION_DATA_DIR) return env.MINION_DATA_DIR;
  const l = layout(o);
  if (l.kind === "development") return path.join(l.checkout, "build", "data");
  return platform === "win32" ? path.join(env.APPDATA || path.join(home, "AppData", "Roaming"), "Minion") : path.join(home, "Library", "Application Support", "Minion");
}

// Electron's userData: settings, plugin state, projects, Chromium session data. It is the data folder itself in both layouts (the two share no
// names except a stale `extension/`, spec § Migration, step 4).
export const userDataDir = (o = {}) => (session ? session.userData : dataDir(o));

export function logsDir(o = {}) {
  const { env, home, platform } = at(o);
  if (env.MINION_DATA_DIR) return path.join(env.MINION_DATA_DIR, "Logs");
  const l = layout(o);
  if (l.kind === "development") return path.join(l.checkout, "build", "logs");
  return platform === "win32" ? path.join(localAppData({ env, home }), "Minion", "Logs") : path.join(home, "Library", "Logs", "Minion");
}

// The three caches (catalog-cache.json, catalog-readmes/, plugin-downloads/) live in the data folder of the layout in use: there is no separate
// caches folder in either layout (spec § The folders, by kind). They are refetched when missing.

export const homesDir = (o = {}) => path.join(dataDir(o), "homes");

// Generated host wrappers (darwin) and host stubs (Windows). Windows keeps them in per-machine app data, never beside the script: under
// Program Files that folder is read-only.
export function binDir(o = {}) {
  const { env, home, platform } = at(o);
  if (platform === "win32" && !env.MINION_DATA_DIR) return path.join(localAppData({ env, home }), "Minion", "hub", "bin");
  return path.join(dataDir(o), "hub", "bin");
}

// Where an injectable's assets and logs go (`<injectablesDir>/<id>/`): the data folder, so nothing lives in a HOME dot-folder (spec decision c).
export const injectablesDir = (o = {}) => dataDir(o);
export const tallyDir = (o = {}) => path.join(injectablesDir(o), "skill-tally");
// The optional executable that prints a MiniMax key; MINION_MINIMAX_KEY_CMD names another.
export const minimaxKeyFile = (o = {}) => path.join(injectablesDir(o), "minimax-key");

// The hub's socket, beside the data it guards, so every checkout and every MINION_DATA_DIR get their own (N8).
export const hubSocket = (o = {}) => path.join(dataDir(o), "hub.sock");
// The development launch's own log, in the logs folder of the layout in use.
export const devLog = (o = {}) => path.join(logsDir(o), "dev.log");

function localAppData({ env, home }) {
  return env.LOCALAPPDATA || path.join(home, "AppData", "Local");
}

// N5: a retired variable stops the launch. Without it a launch line that still names an old override would silently fall through to the
// operator's real data, and agents have exported these names for weeks. The old userData override is retired the same way (pm, 2026-12-27): it
// was the other isolation variable. Any name with the old prefix trips, listed or not. Deleted with tray/places/migrate.mjs (spec § Proposed,
// not built).
const RETIRED = {
  IAHP_USAGE_ROOT: "MINION_DATA_DIR",
  MINION_USER_DATA: "MINION_DATA_DIR",
  IAHP_USAGE_TRASH: "MINION_TRASH",
  IAHP_LOG_ROOTS: "MINION_LOG_ROOTS",
  IAHP_FAKE_USAGE: "MINION_FAKE_USAGE",
  IAHP_SHOW_USERDATA: "MINION_SHOW_DATA_DIR",
  IAHP_CLI_HOME: "MINION_CLI_HOME",
  IAHP_SKILL_TALLY: null,
};

// The one line to print, or null when the environment is clean.
export function retiredEnv(env = process.env) {
  const name = Object.keys(env).sort().find((k) => /^IAHP_/.test(k) || Object.hasOwn(RETIRED, k));
  if (!name) return null;
  const to = RETIRED[name];
  return to ? `${name} is retired; use ${to}` : `${name} is retired and has no replacement; unset it`;
}
