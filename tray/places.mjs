// Every folder Minion keeps on disk and both of its ids, defined once (docs/specs/minion-names.md § tray/places.mjs, N10). Each function takes
// { env, home, platform } so a test asks "where would this go?" without swapping HOME or setting process.env.
// It imports nothing but node:os and node:path on purpose: the sandboxed plugins and bin/minion import it, and neither may pull in Electron or the
// usage module.
// The defaults are the new layout: app data in Application Support/Minion, caches in Caches/Minion, logs in Logs/Minion. The one-time move
// from the old folders is tray/places/migrate.mjs, which main.mjs runs before anything reads these; it reads its destinations from here.
// See also:
//   tray/main.mjs - runs the move, then sets Electron's userData from userDataDir(); refuses a retired variable at start (retiredEnv).
//   tray/places/migrate.mjs - the old folders, the move, and layoutState() (what bin/minion and the relay check before they serve).
//   tray/bin/minion - the CLI's tripwire, and its host wrappers under binDir().
//   tray/hub/host-main.mjs - the native host's tripwire.
//   tray/platform.mjs - APP_ID (Windows AppUserModelID), HOST_NAME and binDir() for the Windows host stub.
//   tray/package.json - build.appId, the one other copy of APP_ID: electron-builder strips `build` from the packaged package.json, so the app cannot
//     read it back at run time. tray/places.test.mjs pins the two equal.
import os from "node:os";
import path from "node:path";

// One company id (spec decision b). The bundle id and the NativeMessagingHosts name are different namespaces, so one string serves both.
export const HOST_NAME = "com.snowcreeksoftware.minion";
export const APP_ID = HOST_NAME;

const at = ({ env = process.env, home = os.homedir(), platform = process.platform } = {}) => ({ env, home, platform });

// MINION_DATA_DIR isolates a test or agent launch (promise 5, N4): data, userData, injectables, logs and caches all go under it.
export const overridden = (o) => Boolean(at(o).env.MINION_DATA_DIR);

// The one session that runs on the old layout: the move was deferred because agents still use the old account homes (spec § The gate). main.mjs
// pins the folders migrate() named, for this process and its own home only; a caller asking about another home, or under the override, is not
// affected. Never set anywhere else, and never across a restart: the next start checks again.
let pinned = null;
export function pinOldLayout(use) { pinned = use ? { ...use, home: os.homedir() } : null; }
const pinFor = ({ env, home }) => (pinned && !env.MINION_DATA_DIR && home === pinned.home ? pinned : null);

function appDataRoot({ env, home, platform }) {
  return platform === "win32" ? env.APPDATA || path.join(home, "AppData", "Roaming") : path.join(home, "Library", "Application Support");
}

// Where app data lives with no override and no pin: ~/Library/Application Support/Minion (%APPDATA%\Minion). The move's destination.
export function defaultDataDir(o) {
  return path.join(appDataRoot(at(o)), "Minion");
}
// Where the three refetchable caches live with no override: ~/Library/Caches/Minion (%LOCALAPPDATA%\Minion\Cache).
export function defaultCacheDir(o) {
  const a = at(o);
  return a.platform === "win32" ? path.join(localAppData(a), "Minion", "Cache") : path.join(a.home, "Library", "Caches", "Minion");
}

// Accounts, plans, levels, history, hub records, account homes, host wrappers.
export function dataDir(o) {
  const a = at(o);
  return a.env.MINION_DATA_DIR || pinFor(a)?.data || defaultDataDir(a);
}

// Electron's userData: settings, plugin state, projects, Chromium session data. The same folder as the data (spec § The folders, by kind).
export function userDataDir(o) {
  const a = at(o);
  return a.env.MINION_DATA_DIR || pinFor(a)?.userData || defaultDataDir(a);
}

export function logsDir(o) {
  const { env, home, platform } = at(o);
  if (env.MINION_DATA_DIR) return path.join(env.MINION_DATA_DIR, "Logs");
  if (platform === "win32") return path.join(localAppData({ env, home }), "Minion", "Logs");
  return path.join(home, "Library", "Logs", "Minion");
}

// Refetched when missing (catalog cache, readmes, plugin downloads), so outside app data.
export function cacheDir(o) {
  const a = at(o);
  return a.env.MINION_DATA_DIR ? path.join(a.env.MINION_DATA_DIR, "Caches") : defaultCacheDir(a);
}

export const homesDir = (o) => path.join(dataDir(o), "homes");

// Generated host wrappers (darwin) and host stubs (Windows). Windows keeps them in per-machine app data, never beside the script: under
// Program Files that folder is read-only.
export function binDir(o) {
  const { env, home, platform } = at(o);
  if (platform === "win32" && !env.MINION_DATA_DIR) return path.join(localAppData({ env, home }), "Minion", "hub", "bin");
  return path.join(dataDir(o), "hub", "bin");
}

// Where an injectable's assets and logs go (`<injectablesDir>/<id>/`): the data dir itself (spec decision c), so no dot-folder in HOME.
export function injectablesDir(o) {
  const a = at(o);
  return a.env.MINION_DATA_DIR || pinFor(a)?.injectables || defaultDataDir(a);
}
export const tallyDir = (o) => path.join(injectablesDir(o), "skill-tally");
// The optional executable that prints a MiniMax key; MINION_MINIMAX_KEY_CMD names another.
export const minimaxKeyFile = (o) => path.join(injectablesDir(o), "minimax-key");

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
