// T-EXT-EASY (docs/specs/minion-hub.md H14-H18, § One-click setup): the app registers its own native messaging host at every start, so connecting a
// browser needs no terminal. For each installed browser it writes the wrapper (`<root>/hub/bin/host-<browser>`) and the host manifest, each only
// when its bytes differ, so a second start moves no mtime. It also points the Load-unpacked guide at each extension pack (the checkout's own, or a copy under userData), and builds the Browsers page's "Connect your browser" card from the results and the hub's live links.
// Nothing here shows a dialog or a notification (H17); every browser succeeds or fails on its own.
// See also:
//   tray/hub/host.mjs - BROWSERS, callers() (the allow list) and runHost, the host the wrapper starts.
//   tray/hub/host-main.mjs - the entry the wrapper names.
//   tray/bin/minion - `install --browser`, the manual fallback; it writes the same manifest through hostManifest().
//   tray/main.mjs - calls registerBrowserHosts at start (only once the hub socket is bound) and serves the card to the Browsers page.
//   tray/plugins/browser/page.js - draws the card.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BROWSERS, STORE_ID, callers } from "./host.mjs";
import { writeFileAtomic } from "./records.mjs";
import { HOST_NAME, dataDir } from "../places.mjs";

export { HOST_NAME };
export const NAMES = { chrome: "Chrome", arc: "Arc", brave: "Brave", edge: "Edge", firefox: "Firefox" };
// H17: a browser is installed when its own support folder exists. Registration never creates it. Firefox's manifests live under Mozilla/, which
// is created when Firefox/ exists.
export const SUPPORT_DIR = { chrome: ["Google", "Chrome"], arc: ["Arc", "User Data"], brave: ["BraveSoftware", "Brave-Browser"], edge: ["Microsoft Edge"], firefox: ["Firefox"] };
export const HOST_DIR = { chrome: ["Google", "Chrome"], arc: ["Arc", "User Data"], brave: ["BraveSoftware", "Brave-Browser"], edge: ["Microsoft Edge"], firefox: ["Mozilla"] };
export const MOVE_SENTENCE = "Move Minion to Applications, then open it again.";

const extRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "extension");
const packOf = (browser) => (browser === "firefox" ? "firefox" : "chromium");
const q = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;

export const defaultSupport = () => path.join(os.homedir(), "Library", "Application Support");
// The data folder with no override: registration runs only for it (N4).
export const defaultUsageRoot = () => dataDir({ env: {} });

// The manifest the browser reads. Shared with `minion install --browser`, so both doors write one shape (H16: two ids only when there is a store id).
export function hostManifest(browser, wrapper, { storeId = STORE_ID } = {}) {
  const { origins, gecko } = callers({ storeId });
  return {
    name: HOST_NAME,
    description: "Minion: the browser reports usage, AI tabs and clicked pages to the app on this Mac.",
    path: wrapper,
    type: "stdio",
    ...(browser === "firefox" ? { allowed_extensions: [gecko] } : { allowed_origins: origins }),
  };
}

// H15: the app's own binary in node mode, never a system node, so a packaged app and a Homebrew upgrade both leave it working.
export const wrapperText = (browser, execPath, entry) => `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec ${q(execPath)} ${q(entry)} --browser ${browser} "$@"\n`;

// Why registration is off for this copy, or null. A test root, a worktree (reaped later) or a DMG/translocated copy would each write a path that
// either points the operator's browsers away from the operator's Minion or soon stops existing (H17).
export function skipReason({ root, defaultRoot = defaultUsageRoot(), execPath, worktree = false }) {
  if (path.resolve(root) !== path.resolve(defaultRoot)) return "root";
  if (worktree) return "worktree";
  if (String(execPath).includes("/AppTranslocation/")) return "translocated";
  if (String(execPath).startsWith("/Volumes/")) return "volumes";
  return null;
}

// True when `dir` sits in a linked git worktree: its nearest `.git` is a file whose gitdir is under another repository's `.git/worktrees/`.
// Read from disk rather than by running git, so start costs no process.
export function inLinkedWorktree(dir) {
  for (let d = path.resolve(dir); ; d = path.dirname(d)) {
    const g = path.join(d, ".git");
    try {
      const st = fs.lstatSync(g);
      if (st.isDirectory()) return false;
      const m = /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(g, "utf8"));
      return !!m && /[\\/]\.git[\\/]worktrees[\\/]/.test(path.resolve(d, m[1].trim()));
    } catch { /* no .git here */ }
    if (path.dirname(d) === d) return false;
  }
}

export const installed = (support = defaultSupport()) => BROWSERS.filter((b) => { try { return fs.statSync(path.join(support, ...SUPPORT_DIR[b])).isDirectory(); } catch { return false; } });

// Writes `data` only when the file's bytes differ (H14). A symlink at the path is replaced, never written through.
function writeIfDifferent(file, data, mode) {
  try {
    const st = fs.lstatSync(file);
    if (!st.isSymbolicLink() && st.isFile() && fs.readFileSync(file, "utf8") === data) {
      if ((st.mode & 0o777) !== mode) fs.chmodSync(file, mode); // a mode repair moves ctime, never mtime
      return false;
    }
  } catch { /* missing: written below */ }
  writeFileAtomic(file, data, mode);
  return true;
}

const unwritable = (e) => ["EACCES", "EPERM", "EROFS"].includes(e?.code);
const ERR = Symbol("dir");

function registerOne(browser, { support, root, execPath, entry, storeId }) {
  const hostDir = path.join(support, ...HOST_DIR[browser], "NativeMessagingHosts");
  const binDir = path.join(root, "hub", "bin");
  const at = (dir, fn) => { try { return fn(); } catch (e) { e[ERR] = dir; throw e; } };
  // Both folders are checked before either file is written, so a wrapper is never left without its manifest, or a manifest without its wrapper.
  at(hostDir, () => { fs.mkdirSync(hostDir, { recursive: true }); fs.accessSync(hostDir, fs.constants.W_OK); });
  at(binDir, () => { fs.mkdirSync(binDir, { recursive: true, mode: 0o700 }); fs.accessSync(binDir, fs.constants.W_OK); });
  const wrapper = path.join(binDir, `host-${browser}`);
  const manifest = path.join(hostDir, `${HOST_NAME}.json`);
  const wrote = [];
  if (at(binDir, () => writeIfDifferent(wrapper, wrapperText(browser, execPath, entry), 0o700))) wrote.push("wrapper");
  if (at(hostDir, () => writeIfDifferent(manifest, JSON.stringify(hostManifest(browser, wrapper, { storeId }), null, 2) + "\n", 0o644))) wrote.push("manifest");
  return { ok: true, wrote };
}

// Registers every installed browser, or only `only` (Connect, Check again). Returns {skipped} or {<browser>: {ok:true, wrote} | {ok:false, error, dir}}.
export function registerBrowserHosts({ support = defaultSupport(), root, defaultRoot = defaultUsageRoot(), execPath, entry, worktree = false, only = null, storeId = STORE_ID, log = () => {} }) {
  const skipped = skipReason({ root, defaultRoot, execPath, worktree });
  if (skipped) { log(`browser hosts: not registered (${skipped}).`); return { skipped }; }
  const out = {};
  for (const browser of installed(support)) {
    if (only && !only.includes(browser)) continue;
    try {
      out[browser] = registerOne(browser, { support, root, execPath, entry, storeId });
      log(`browser hosts: ${browser} ${out[browser].wrote.length ? `wrote ${out[browser].wrote.join(" and ")}` : "unchanged"}.`);
    } catch (e) {
      out[browser] = { ok: false, error: unwritable(e) ? "unwritable" : String(e?.message ?? e).slice(0, 200), ...(e?.[ERR] ? { dir: e[ERR] } : {}) };
      log(`browser hosts: ${browser} failed: ${e?.code ?? ""} ${e?.message ?? e}`);
    }
  }
  return out;
}

// The guide's folder. From a git checkout (a `.git` beside extension/) it is the bundled pack itself: the extension is plain JS with no build step,
// so that folder is already the built extension and keeps the fixed key, and a copy would only go stale. A packaged app has its packs inside the
// .app, which is hard to pick in a folder dialog and moves with the app, so there each pack is copied to `<userData>/extension/<pack>` (a visible
// folder in Minion's own app-data, not a hidden dot-folder), refreshed when its manifest.json version differs from the bundled one.
export function refreshPacks({ userData, from = extRoot, inCheckout = fs.existsSync(path.join(from, "..", ".git")), log = () => {} }) {
  const out = {};
  for (const pack of ["chromium", "firefox"]) {
    const src = path.join(from, "apps", pack);
    const dst = path.join(userData, "extension", pack);
    const version = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")).version ?? null; } catch { return null; } };
    try {
      const want = version(src);
      if (want === null) { out[pack] = { ok: false }; continue; }
      if (inCheckout) { out[pack] = { ok: true, dir: src, version: want }; continue; }
      if (version(dst) !== want) {
        fs.rmSync(dst, { recursive: true, force: true });
        fs.mkdirSync(path.dirname(dst), { recursive: true, mode: 0o700 });
        fs.cpSync(src, dst, { recursive: true, dereference: true });
        log(`browser hosts: extension copy ${pack} ${want}.`);
      }
      out[pack] = { ok: true, dir: dst, version: want };
    } catch (e) { out[pack] = { ok: false }; log(`browser hosts: extension copy ${pack} failed: ${e?.message ?? e}`); }
  }
  return out;
}

// The Load-unpacked guide: at most four steps. Minion cannot open chrome:// or about: pages itself; browsers refuse them from outside.
export function guideFor(browser, folder) {
  if (browser === "firefox") {
    return { folder, steps: ["Open about:debugging#/runtime/this-firefox in Firefox.", "Click Load Temporary Add-on.", "Press ⌘⇧G, paste the folder path, and choose manifest.json in it.", "Done. Firefox keeps an add-on loaded this way only until Firefox restarts."] };
  }
  return { folder, steps: [`Open chrome://extensions in ${NAMES[browser]}.`, "Turn on Developer mode.", "Drag the chromium folder onto the chrome://extensions page (Developer mode on), or click Load unpacked and pick it.", "Done."] };
}

// H18: Connected only while the hub holds a live link from that browser's src. `linked` is the set of browser names with a live link right now.
export function connectCard({ browsers, results, linked, skipped, packs = {}, checkout = false }) {
  if (skipped === "translocated" || skipped === "volumes") return { state: "move", sentence: MOVE_SENTENCE, rows: [] };
  if (skipped === "nohub") return { state: "off", sentence: "Minion's hub did not start, so no browser was set up. Quit Minion and open it again.", rows: [] };
  if (skipped) return { state: "off", sentence: skipped === "second" ? "Another copy of Minion is running; that copy sets up browsers." : "This copy of Minion does not set up browsers, because it uses a test folder or runs from a git worktree.", rows: [] };
  if (!browsers.length) return { state: "none", sentence: "No supported browser found. Install Chrome, Arc, Brave, Edge or Firefox, then click Check again.", rows: [] };
  const rows = browsers.map((browser) => {
    const name = NAMES[browser];
    const r = results?.[browser];
    if (linked.has(browser)) return { browser, name, state: "connected", text: "Connected" };
    if (r && r.ok === false) {
      const why = r.error === "unwritable" ? `Minion can't write to ${r.dir}.` : `${r.error}`;
      return { browser, name, state: "failed", text: `Couldn't set up ${name}: ${why}${checkout ? ` Or run tray/bin/minion install --browser ${browser} in Terminal.` : ""}` };
    }
    return { browser, name, state: "not", text: "Not connected", guide: guideFor(browser, packs[packOf(browser)]?.dir ?? null) };
  });
  if (rows.every((r) => r.state === "connected")) return { state: "all", sentence: "All browsers connected", rows };
  return { state: "rows", rows };
}
