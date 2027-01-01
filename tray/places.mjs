// Every folder Minion keeps on disk and both of its ids, defined once (docs/specs/minion-names.md § tray/places.mjs, N10). Each function takes
// { env, home, platform } so a test asks "where would this go?" without swapping HOME or setting process.env.
// It imports nothing but node:os and node:path on purpose: the sandboxed plugins and bin/minion import it, and neither may pull in Electron or the
// usage module.
// Slice 1 of the names scrub (docs/specs/minion-names.md § Build slices): the names are final and every caller reads them here. The folder
// layout that slice 4 was going to switch to (a checkout's build/data, a release in Application Support) is superseded: the operator's 2026-12-30
// decision keeps the data in ~/.minion, and the two-layout spec is parked on the branch feat/minion-names-e86 until it is decided again.
// See also:
//   tray/main.mjs - sets Electron's userData from userDataDir() and refuses a retired variable at start (retiredEnv).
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

const at = ({ env = process.env, home = os.homedir(), platform = process.platform, argv = process.argv } = {}) => ({ env, home, platform, argv });

// The data root can be given on the command line, for a test or a smoke run: `--data-dir /tmp/minion-smoke`. It wins over the
// environment variable, which wins over the default (~/.minion).
export function dataDirArg(argv = process.argv) {
  const i = argv.indexOf("--data-dir");
  if (i >= 0) return argv[i + 1] ?? "";
  const m = argv.find((a) => typeof a === "string" && a.startsWith("--data-dir="));
  return m ? m.slice("--data-dir=".length) : "";
}

// MINION_DATA_DIR isolates a test or agent launch (promise 5, N4): data, userData, logs and caches go under it. The injectables follow it too.
export const overridden = (o) => Boolean(dataDirArg(at(o).argv) || at(o).env.MINION_DATA_DIR);

// Accounts, plans, levels, history, hub records, account homes, host wrappers.
// The operator's decision (2026-12-30): the data lives in ~/.minion, and the old ~/.config/iahp-usage folder is no longer opened. An install
// that still has its accounts and history in the old folder is asked once, and the offer is in tray/usage/previous.mjs.
export function dataDir(o) {
  const { env, home, argv } = at(o);
  return dataDirArg(argv) || env.MINION_DATA_DIR || path.join(home, ".minion");
}

// Electron's userData: settings, plugin state, projects, Chromium session data. It stays in the folder existing installs have, so an upgrade
// keeps its settings; under the override it is the data dir itself.
export function userDataDir(o) {
  const { env, home, platform } = at(o);
  if (env.MINION_DATA_DIR) return env.MINION_DATA_DIR;
  const appData = platform === "win32" ? env.APPDATA || path.join(home, "AppData", "Roaming") : path.join(home, "Library", "Application Support");
  return path.join(appData, "minion-watch");
}

export function logsDir(o) {
  const { env, home, platform } = at(o);
  if (env.MINION_DATA_DIR) return path.join(env.MINION_DATA_DIR, "Logs");
  if (platform === "win32") return path.join(localAppData({ env, home }), "Minion", "Logs");
  return path.join(home, "Library", "Logs", "Minion");
}

// Refetched when missing (catalog cache, readmes, plugin downloads). Still userData by default until slice 4.
export function cacheDir(o) {
  const { env } = at(o);
  return env.MINION_DATA_DIR ? path.join(env.MINION_DATA_DIR, "Caches") : userDataDir(o);
}

export const homesDir = (o) => path.join(dataDir(o), "homes");

// Generated host wrappers (darwin) and host stubs (Windows). Windows keeps them in per-machine app data, never beside the script: under
// Program Files that folder is read-only.
export function binDir(o) {
  const { env, home, platform } = at(o);
  if (platform === "win32" && !env.MINION_DATA_DIR) return path.join(localAppData({ env, home }), "Minion", "hub", "bin");
  return path.join(dataDir(o), "hub", "bin");
}

// Where an injectable's assets and logs go (`<injectablesDir>/<id>/`): the data folder's own sub-folder.
export function injectablesDir(o) {
  return dataDir(o);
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
