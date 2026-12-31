// The one-time move from the three old folders into one app-data home (docs/specs/minion-names.md § Migration, slice 3). It is the only file in
// tray/ that names an old folder, the old keychain service or the stale host manifest; its test builds the old paths from the constants
// exported here so the test spells none of them.
//
// Everything that touches the outside is injected: the home (never a swapped HOME), the keychain, the two gate probes, the clock and the log.
// Nothing here imports Electron, the usage module or platform.mjs, so bin/minion and the relay can call layoutState() (a read-only stat, N7).
//
// Three rules shape every line below:
//   N1 one home: only this module reads an old folder, and only to move it.
//   N2 each step is one rename(2) or an idempotent copy, recorded in a write-ahead journal, so a crash anywhere is finished by the next start.
//   N3 nothing is overwritten and nothing is deleted: a name in both places stops the move; whatever is retired goes to the Trash. The only
//      removals are a dead socket, empty folders (rmdir cannot remove data) and, at step 7, the old keychain items already copied and verified.
//
// See also:
//   tray/places.mjs - the new locations and ids; this module adds only the old ones.
//   tray/usage/sources.mjs - claudeService(), the hash Claude Code finds its login by; the test pins this module's copy equal to it.
//   tray/hub/register.mjs - HOST_DIR (where each browser keeps NativeMessagingHosts) and registerBrowserHosts, which main runs right after this.
//   tray/hub/socket.mjs - askHub, the ping the default old-app probe sends.
//   tray/main.mjs - runs migrate() first at start (wired in slice 4, not here).
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// The old folders, relative to the home (spec § Migration, Sources). OLD_DOT holds other things the operator may have put there; only these two
// entries are Minion's.
export const OLD_DATA = [".config", "iahp-usage"];
export const OLD_USERDATA = ["Library", "Application Support", "minion-watch"];
export const OLD_DOT = [".minion"];
export const OLD_DOT_ENTRIES = ["skill-tally", "minimax-key"];
export const OLD_PLAN_SERVICE = "iahp-plan";
export const PLAN_SERVICE = "minion-plan";
export const OLD_HOST_NAME = "com.iahp.minion";
// The destination is not this module's to name: the caller passes the data folder of the layout in use (tray/places.mjs dataDir()). Development is
// <checkout>/build/data, a release is ~/Library/Application Support/Minion, and MINION_DATA_DIR is its own thing (N4).
// The three caches are not moved: they already sit in the old userData folder, and step 2 carries them in with everything else (spec § Migration,
// "The caches need no step").
export const CACHE_ENTRIES = ["catalog-cache.json", "catalog-readmes", "plugin-downloads"];
export const JOURNAL = ".migration.json";
export const INCOMING = ".incoming";
export const LAST_STEP = 7;
// The one line the move leaves behind, naming the folder it moved into.
export const MOVED_LINE = (newData) => `migration: moved the old data folders into ${newData}`;
export const OLD_APP_LINE = "migration: an older Minion is running; quit it and open Minion again";

// Same rule as tray/usage/sources.mjs claudeService. Copied rather than imported so layoutState() stays light enough for bin/minion; the
// test asserts the two agree, which is what keeps a re-key from writing a service Claude Code never reads.
export function claudeService(home) {
  return "Claude Code-credentials-" + crypto.createHash("sha256").update(home).digest("hex").slice(0, 8);
}

// Every path the engine touches. `home` is injected; tests pass a fixture folder. `newData` is the destination: the data folder of the layout in
// use, named by the caller (tray/places.mjs dataDir()). `inWorktree` marks a linked worktree, which never migrates (N12).
export function defaultPaths(home, newData, { inWorktree = false } = {}) {
  if (!newData) throw new Error("defaultPaths needs the destination: the data dir of the layout in use");
  const j = (segs) => path.join(home, ...segs);
  return {
    home,
    oldData: j(OLD_DATA),
    oldUserData: j(OLD_USERDATA),
    oldDot: j(OLD_DOT),
    newData,
    inWorktree,
    trash: path.join(home, ".Trash"),
    support: path.join(home, "Library", "Application Support"),
    hostDirs: null, // null: read from tray/hub/register.mjs HOST_DIR under `support`
  };
}

const lexists = (p) => {
  try { fs.lstatSync(p); return true; } catch { return false; }
};
const readJson = (p) => {
  try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; }
};
const isDir = (p) => {
  try { return fs.lstatSync(p).isDirectory(); } catch { return false; }
};

function sourcesPresent(p) {
  const found = [];
  if (lexists(p.oldData)) found.push(p.oldData);
  if (lexists(p.oldUserData)) found.push(p.oldUserData);
  for (const e of OLD_DOT_ENTRIES) if (lexists(path.join(p.oldDot, e))) found.push(path.join(p.oldDot, e));
  return found;
}

// True when `dir` holds folders only, at any depth: the state table lets such a NEW be cleared and migrated, because rmdir cannot lose data.
function onlyEmptyFolders(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory() || !onlyEmptyFolders(path.join(dir, e.name))) return false;
  }
  return true;
}
function rmdirTree(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) rmdirTree(path.join(dir, e.name));
  fs.rmdirSync(dir);
}

// The state table (§ States at start), read-only: no write, no mkdir, no keychain. bin/minion and the relay call this (N7).
//   override | fresh | move | resume | conflict | moved
export function layoutState({ paths, env = {} }) {
  const p = paths;
  if (env.MINION_DATA_DIR) return { state: "override" };
  // N12: a linked worktree has its own build/ and never migrates the old folders, which would go with it.
  if (p.inWorktree) return { state: "fresh" };
  const sources = sourcesPresent(p);
  if (!lexists(p.newData)) return sources.length ? { state: "move", sources } : { state: "fresh" };
  const journal = readJson(path.join(p.newData, JOURNAL));
  if (lexists(path.join(p.newData, INCOMING))) return { state: "resume", step: journal?.doing ?? 4, journal, sources };
  if (journal && journal.step < LAST_STEP) return { state: "resume", step: journal.doing ?? journal.step + 1, journal, sources };
  if (sources.length && !journal) {
    return onlyEmptyFolders(p.newData) ? { state: "move", sources, clearEmpty: true } : { state: "conflict", sources };
  }
  // A journal that says done while an old folder reappeared: N1, the old folder is never read again.
  return { state: "moved", sources };
}

// --- the Trash: retire, never delete ---------------------------------------------------------------------------------------------------

// The folder where `abs` can be renamed to the Trash. ~/.Trash when it is on the home's volume; otherwise that volume's own .Trashes/<uid>,
// which is where macOS keeps the Trash for a second volume. A cross-volume "move to the Trash" by copy-and-delete would be a delete.
function trashFor(abs, p, uid) {
  const dev = fs.lstatSync(abs).dev;
  fs.mkdirSync(p.trash, { recursive: true });
  if (fs.statSync(p.trash).dev === dev) return p.trash;
  let root = fs.realpathSync(path.dirname(abs));
  while (path.dirname(root) !== root && fs.statSync(path.dirname(root)).dev === dev) root = path.dirname(root);
  const t = path.join(root, ".Trashes", String(uid));
  fs.mkdirSync(t, { recursive: true, mode: 0o700 });
  return t;
}

// `~/.Trash/minion-<name>-<time>` (the naming platform.mjs moveIntoFolder uses), with a suffix if that name is taken.
function toTrash(abs, ctx, rename = ctx.ops.rename) {
  const dir = trashFor(abs, ctx.paths, ctx.uid);
  const base = `minion-${path.basename(abs)}-${ctx.now()}`;
  let to = path.join(dir, base);
  for (let i = 1; lexists(to); i++) to = path.join(dir, `${base}-${i}`);
  rename(abs, to);
  ctx.trashed.push(to);
  return to;
}

// --- one move, with the EXDEV path ---------------------------------------------------------------------------------------------------

// What a tree holds, for the EXDEV check: relative name -> size and sha256 (or link target). Sockets are skipped: one cannot be copied, and the
// only one here (hub.sock) is dead and unlinked at the drain.
function inventory(root) {
  const out = new Map();
  const walk = (abs, rel) => {
    const st = fs.lstatSync(abs);
    if (st.isSocket()) return;
    if (st.isSymbolicLink()) out.set(rel, "l:" + fs.readlinkSync(abs));
    else if (st.isDirectory()) {
      out.set(rel, "d");
      for (const n of fs.readdirSync(abs)) walk(path.join(abs, n), rel ? path.join(rel, n) : n);
    } else out.set(rel, `f:${st.size}:` + crypto.createHash("sha256").update(fs.readFileSync(abs)).digest("hex"));
  };
  walk(root, "");
  return out;
}
function sameInventory(a, b) {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) if (b.get(k) !== v) return false;
  return true;
}
const summary = (inv) => {
  let files = 0, bytes = 0;
  for (const v of inv.values()) if (v.startsWith("f:")) { files++; bytes += Number(v.split(":")[1]); }
  return { files, bytes };
};

// rename(src, dst), or, across volumes (§ The move fails partway): copy to `<dst>.copy`, check it, rename it into place, send the source to
// the Trash. `dst` must not exist (N3); callers check first so the refusal names the right thing.
function move(src, dst, ctx) {
  try {
    ctx.ops.rename(src, dst);
    return;
  } catch (e) {
    if (e.code !== "EXDEV") throw e;
  }
  const copy = dst + ".copy";
  if (lexists(copy)) toTrash(copy, ctx, fs.renameSync); // an unchecked copy from a crash: retired, the source is still whole
  fs.cpSync(src, copy, {
    recursive: true, verbatimSymlinks: true, preserveTimestamps: true, errorOnExist: true, force: false,
    filter: (s) => !fs.lstatSync(s).isSocket(),
  });
  ctx.hooks.at("copied", { src, copy });
  const want = inventory(src), got = inventory(copy);
  if (!sameInventory(want, got)) {
    const w = summary(want), g = summary(got);
    throw Object.assign(new Error(`copy check failed for ${path.basename(src)}: ${g.files} files / ${g.bytes} bytes against ${w.files} / ${w.bytes}, or a file's contents differ`), { code: "ECOPYCHECK" });
  }
  ctx.log(`migration: ${path.basename(src)} is on another volume; copied ${summary(want).files} files and checked them`);
  fs.renameSync(copy, dst);
  ctx.hooks.at("copy-in-place", { src, dst });
  toTrash(src, ctx, fs.renameSync);
}

// --- the journal -----------------------------------------------------------------------------------------------------------------------

function writeAtomic(file, data, mode = 0o600) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`;
  const fd = fs.openSync(tmp, "wx", mode);
  try { fs.writeSync(fd, data); fs.fchmodSync(fd, mode); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
}

// --- the gate (N6) ---------------------------------------------------------------------------------------------------------------------

// The real probes, for main.mjs to pass in slice 4. Tests and the driver pass fakes.
export const realProbes = {
  // An older Minion answers ping on its socket. askHub is imported lazily so layoutState() callers do not load platform.mjs.
  async oldAppAnswers(sock) {
    if (!lexists(sock)) return false;
    const { askHub } = await import("../hub/socket.mjs");
    try { await askHub(sock, { op: "ping", src: "migration" }, { timeoutMs: 1000 }); return true; } catch { return false; }
  },
  // The user's own processes whose environment names a path under the old homes/ (macOS shows the environment of the user's own processes).
  async agentPids(oldHomes) {
    return agentsOnOldHomes(oldHomes);
  },
};

// The synchronous half of the gate: the user's own processes whose environment names a path under `oldHomes`. main.mjs reads it before it sets
// Electron's userData, because a session that waits for the move has to run on the old folders (N6).
export function agentsOnOldHomes(oldHomes) {
  if (!lexists(oldHomes)) return [];
  let out = "";
  try {
    out = execFileSync("ps", ["-E", "-ww", "-o", "pid=,command=", "-U", String(process.getuid())], { encoding: "utf8", maxBuffer: 64 << 20 });
  } catch {
    return []; // ps refused: the move waits for a start that can see them
  }
  return pidsNaming(out, oldHomes, process.pid);
}

// Lines from `ps -E -ww -o pid=,command=` whose text names `oldHomes` itself or a path under it.
export function pidsNaming(psText, oldHomes, self = -1) {
  const pids = [];
  const at = new RegExp(`=${oldHomes.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(/|\\s|$)`);
  for (const line of psText.split("\n")) {
    const m = /^\s*(\d+)\s(.*)$/.exec(line);
    if (m && Number(m[1]) !== self && at.test(m[2])) pids.push(Number(m[1]));
  }
  return pids;
}

// --- the steps -------------------------------------------------------------------------------------------------------------------------

// Step 1: copy each Claude login to the service hashed from its new home, read it back; copy a leftover iahp-plan item to an empty minion-plan.
// Nothing moves here, so a failure leaves only harmless orphans the next try overwrites. Returns what step 7 may delete.
async function rekey(accountsFile, ctx) {
  const p = ctx.paths;
  const accounts = readJson(accountsFile)?.accounts;
  const copied = [];
  for (const a of Array.isArray(accounts) ? accounts : []) {
    if (!a?.id) continue;
    if (a.provider === "claude") {
      const from = claudeService(path.join(p.oldData, "homes", a.id));
      const to = claudeService(path.join(p.newData, "homes", a.id));
      const secret = await ctx.keychain.get(from, "");
      if (secret) {
        await ctx.keychain.put(to, "", secret);
        if ((await ctx.keychain.get(to, "")) !== secret) throw new Error(`keychain read-back differs for ${a.id}`);
        copied.push({ service: from, account: "" });
      }
    }
    const name = a.keychainAccount || a.id;
    const legacy = await ctx.keychain.get(OLD_PLAN_SERVICE, name);
    if (legacy) {
      const live = await ctx.keychain.get(PLAN_SERVICE, name);
      if (!live) {
        await ctx.keychain.put(PLAN_SERVICE, name, legacy);
        if ((await ctx.keychain.get(PLAN_SERVICE, name)) !== legacy) throw new Error(`keychain read-back differs for ${a.id} plan`);
      }
      // Step 7 deletes the old item only when its value is now in minion-plan; a different live value means the old one was never copied.
      if (!live || live === legacy) copied.push({ service: OLD_PLAN_SERVICE, account: name });
    }
  }
  return copied;
}

// One entry from `fromDir` into `toDir`, refusing a name that exists (N3). `extension/` is the one allowed collision.
function drainEntry(fromDir, name, toDir, ctx, { allowExtension = false } = {}) {
  const src = path.join(fromDir, name), dst = path.join(toDir, name);
  if (name === "hub.sock") {
    if (fs.lstatSync(src).isSocket()) { fs.unlinkSync(src); return; } // a dead socket: the app binds a new one
  }
  if (lexists(dst)) {
    if (allowExtension && name === "extension") { toTrash(src, ctx); return; } // a stale pack copy, refreshed from the bundle anyway
    throw Object.assign(new Error(`${name} exists in both ${fromDir} and ${toDir}`), { code: "ECOLLISION", folders: [src, dst] });
  }
  move(src, dst, ctx);
}

// Step 5's cleanup half: a stale old-name host manifest goes only when it is provably Minion's (parses, its name is the old host name, and its
// path is under the old hub/bin or is a host-<browser> wrapper Minion wrote). Anything else under that name is left. It goes to the Trash.
async function staleManifests(ctx) {
  const p = ctx.paths;
  let dirs = p.hostDirs;
  if (!dirs) {
    const { HOST_DIR } = await import("../hub/register.mjs");
    dirs = Object.values(HOST_DIR).map((segs) => path.join(p.support, ...segs, "NativeMessagingHosts"));
  }
  const oldBin = path.join(p.oldData, "hub", "bin") + path.sep;
  for (const dir of dirs) {
    const file = path.join(dir, `${OLD_HOST_NAME}.json`);
    if (!lexists(file)) continue;
    const m = readJson(file);
    if (!m || m.name !== OLD_HOST_NAME || typeof m.path !== "string") continue;
    if (m.path.startsWith(oldBin) || wroteWrapper(m.path)) toTrash(file, ctx);
  }
}
// The wrapper register.mjs wrapperText writes: `host-<browser>`, a two-line sh script running the app's binary in node mode for that browser.
function wroteWrapper(file) {
  const b = /^host-(chrome|arc|brave|edge|firefox)$/.exec(path.basename(file));
  if (!b) return false;
  let text;
  try { text = fs.readFileSync(file, "utf8"); } catch { return false; }
  return new RegExp(`^#!/bin/sh\\nELECTRON_RUN_AS_NODE=1 exec '.*' '.*' --browser ${b[1]} "\\$@"\\n$`).test(text);
}

// --- the engine ------------------------------------------------------------------------------------------------------------------------

// migrate({ paths, env, keychain, probes, now, log, hooks, ops }) -> { state, ... }
//   keychain: { get(service, account) -> string, put(service, account, secret), del(service, account) }   (required)
//   probes:   { oldAppAnswers(sock) -> bool, agentPids(oldHomesDir) -> number[] }                       (required; realProbes for the app)
//   now:      () -> number, for Trash names and the journal                                                (required)
//   hooks.at(point, info): called after each step ("step1".."step7") and each drained entry ("drain:<name>"); a test throws here to crash.
//   ops.rename: fs.renameSync unless a test forces EXDEV.
// States returned: override, fresh, moved, migrated, pending (agents on old homes; `use` names the folders to run on), quit (an older Minion
// answers), conflict (both homes, nothing changed), error (a step failed; the journal holds it; `folders` names what is involved).
export async function migrate({ paths, env = {}, keychain, probes, now, log = () => {}, hooks = {}, ops = {}, uid = process.getuid?.() ?? 0 }) {
  if (!keychain || !probes || !now) throw new Error("migrate needs keychain, probes and now");
  const ctx = { paths, keychain, probes, now, log, uid, trashed: [], hooks: { at: hooks.at || (() => {}) }, ops: { rename: ops.rename || fs.renameSync } };
  const p = paths;
  const seen = layoutState({ paths, env });
  if (seen.state === "override") return { state: "override" };
  if (seen.state === "fresh") {
    fs.mkdirSync(p.newData, { recursive: true, mode: 0o700 });
    return { state: "fresh" };
  }
  if (seen.state === "moved") return { state: "moved" };
  if (seen.state === "conflict") return { state: "conflict", sources: seen.sources, folders: [p.newData, ...seen.sources] };

  // The gate runs while the old data folder is still where agents and an older app would use it, including on a resume before step 3.
  if (lexists(p.oldData)) {
    if (await probes.oldAppAnswers(path.join(p.oldData, "hub.sock"))) {
      log(OLD_APP_LINE);
      return { state: "quit" };
    }
    const pids = await probes.agentPids(path.join(p.oldData, "homes"));
    if (pids.length) {
      // This session runs on the old layout: the two folders in use today (or NEW as userData if step 2 already ran). One home each.
      return { state: "pending", pids, use: { data: p.oldData, userData: lexists(p.newData) ? p.newData : p.oldUserData } };
    }
  }

  const journalFile = path.join(p.newData, JOURNAL);
  let journal = seen.journal || { from: seen.sources, step: 0, keychain: { copied: [] } };
  const record = (patch) => {
    journal = { ...journal, ...patch, at: now() };
    writeAtomic(journalFile, JSON.stringify(journal, null, 2) + "\n");
  };
  let step = seen.state === "resume" ? seen.step : 1;

  try {
    if (step <= 1) {
      if (seen.clearEmpty) rmdirTree(p.newData);
      journal.keychain = { copied: await rekey(path.join(p.oldData, "accounts.json"), ctx) };
      hooks.at?.("step1");
      step = 2;
    }
    if (step <= 2) {
      // The journal rides inside the folder being renamed, so NEW never exists without it: a crash between the rename and a separate journal
      // write would otherwise read as "something else made NEW" and stop on a conflict.
      if (lexists(p.oldUserData) && !lexists(p.newData)) {
        writeAtomic(path.join(p.oldUserData, JOURNAL), JSON.stringify({ ...journal, step: 1, doing: 2, at: now() }, null, 2) + "\n");
        fs.mkdirSync(path.dirname(p.newData), { recursive: true });
        move(p.oldUserData, p.newData, ctx);
      } else if (!lexists(p.newData)) {
        fs.mkdirSync(p.newData, { recursive: true, mode: 0o700 }); // a crash before the journal below leaves an empty NEW: cleared and redone
      }
      fs.chmodSync(p.newData, 0o700);
      record({ step: 2, doing: 3 });
      hooks.at?.("step2");
      step = 3;
    }
    if (step <= 3) {
      const incoming = path.join(p.newData, INCOMING);
      if (lexists(p.oldData) && lexists(incoming)) {
        // Only the EXDEV path can leave both: its checked copy is in place and the source has not reached the Trash yet.
        if (!sameInventory(inventory(p.oldData), inventory(incoming))) throw Object.assign(new Error(`${INCOMING} differs from ${p.oldData}`), { folders: [p.oldData, incoming] });
        toTrash(p.oldData, ctx, fs.renameSync);
      } else if (lexists(p.oldData)) move(p.oldData, incoming, ctx);
      record({ step: 3, doing: 4 });
      hooks.at?.("step3");
      step = 4;
    }
    if (step <= 4) {
      const incoming = path.join(p.newData, INCOMING);
      if (lexists(incoming)) {
        for (const name of fs.readdirSync(incoming).sort()) {
          drainEntry(incoming, name, p.newData, ctx, { allowExtension: true });
          hooks.at?.(`drain:${name}`);
        }
        fs.rmdirSync(incoming);
      }
      for (const name of OLD_DOT_ENTRIES) {
        if (lexists(path.join(p.oldDot, name))) drainEntry(p.oldDot, name, p.newData, ctx); // a symlink moves as itself, target untouched
      }
      if (isDir(p.oldDot) && fs.readdirSync(p.oldDot).length === 0) fs.rmdirSync(p.oldDot); // only when empty: anything else there is the operator's
      record({ step: 4, doing: 5 });
      hooks.at?.("step4");
      step = 5;
    }
    if (step <= 5) {
      await staleManifests(ctx);
      record({ step: 5, doing: 6 });
      hooks.at?.("step5");
      step = 6;
    }
    if (step <= 6) {
      // Step 6 writes nothing: the operator's instruction files change only on their own confirm (the Skills page's Update).
      record({ step: 6, doing: 7 });
      hooks.at?.("step6");
      step = 7;
    }
    if (step <= 7) {
      for (const { service, account } of journal.keychain?.copied || []) {
        try { await keychain.del(service, account); } catch { /* a leftover is harmless; the copy is already verified */ }
      }
      record({ step: 7, doing: null });
      log(MOVED_LINE(p.newData));
      hooks.at?.("step7");
    }
  } catch (e) {
    if (e.crash) throw e; // a test's injected crash propagates as a crash would: nothing below runs
    const at = journal.doing ?? step;
    const folders = e.folders || [p.newData, ...sourcesPresent(p)];
    log(`migration: step ${at} failed: ${e.code || "error"}: ${e.message}`);
    return { state: "error", step: at, error: `${e.code || "error"}: ${e.message}`, folders, trashed: ctx.trashed };
  }
  return { state: "migrated", trashed: ctx.trashed };
}

// The "Use <NEW>" button on the two-places card (§ Both homes exist): each old source goes to the Trash as
// minion-<name>-<time>, and the app proceeds on NEW. Nothing is deleted or merged.
export function keepNew({ paths, now, uid = process.getuid?.() ?? 0 }) {
  const ctx = { paths, now, uid, trashed: [], ops: { rename: fs.renameSync } };
  const s = layoutState({ paths });
  if (s.state !== "conflict") return { state: s.state, trashed: [] };
  for (const src of s.sources) toTrash(src, ctx);
  if (isDir(paths.oldDot) && fs.readdirSync(paths.oldDot).length === 0) fs.rmdirSync(paths.oldDot);
  return { state: "moved", trashed: ctx.trashed };
}
