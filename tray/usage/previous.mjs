// A new install sitting on an earlier Minion's files. The page asks once: keep them, or
// move them to the Trash. The choice is a file in userData, so deleting the app's
// settings (and leaving the history) asks again. Paths are an allowlist; nothing
// outside it is removed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const CHOICE_FILE = "previous-choice.json";

const HOST_DIRS = [
  ["Google", "Chrome"],
  ["Arc", "User Data"],
  ["BraveSoftware", "Brave-Browser"],
  ["Microsoft Edge"],
  ["Mozilla"],
];

// The folder an install that predates ~/.minion still keeps its data in.
export function legacyRoot(home = os.homedir()) {
  return path.join(home, ".config", "iahp-usage");
}

export function hostManifests(home = os.homedir()) {
  return HOST_DIRS.map((parts) => path.join(home, "Library", "Application Support", ...parts, "NativeMessagingHosts", "com.snowcreeksoftware.minion.json"));
}

function shown(abs, home) {
  const rel = path.relative(home, abs);
  return rel.startsWith("..") ? abs : `~/${rel}`;
}

function hasEntries(dir) {
  try {
    return fs.readdirSync(dir).some((name) => name !== CHOICE_FILE);
  } catch {
    return false;
  }
}

// Roots that still hold something. `usage` is the live history folder, `legacy` the older
// ~/.minion copy, `userData` the app's settings, `hosts` the browser connection files.
export function listPrevious({ usage, legacy, userData, hosts = [], home = os.homedir() }) {
  const rows = [];
  const pushDir = (id, label, dir) => {
    if (!dir || !hasEntries(dir)) return;
    const abs = path.resolve(dir);
    if (rows.some((r) => r.abs === abs)) return;
    rows.push({ id, label, abs, shown: shown(abs, home), kind: "dir" });
  };
  pushDir("usage", "Accounts and usage history", usage);
  pushDir("legacy", "An older Minion folder", legacy);
  pushDir("settings", "Settings from the last install", userData);
  const present = [];
  for (const file of hosts) {
    try {
      if (fs.statSync(file).isFile()) present.push(path.resolve(file));
    } catch { /* not installed for that browser */ }
  }
  if (present.length) {
    rows.push({
      id: "hosts",
      label: "Browser connections",
      abs: present[0],
      files: present,
      shown: `${present.length} browser host ${present.length === 1 ? "file" : "files"}`,
      kind: "files",
    });
  }
  return rows;
}

export function choicePath(userData) {
  return path.join(userData, CHOICE_FILE);
}

// What happens when an old data folder is found: `ask` (the card), `keep` (move it into the live home), `clear` (trash it), or
// `ignore` (leave it alone). A test or a smoke run says what it wants: `--previous ignore`.
export const PREVIOUS_MODES = ["ask", "keep", "clear", "ignore"];
export function previousMode(argv = process.argv) {
  const i = argv.indexOf("--previous");
  const inline = argv.find((a) => typeof a === "string" && a.startsWith("--previous="));
  const v = i >= 0 ? argv[i + 1] : inline ? inline.slice("--previous=".length) : "";
  return PREVIOUS_MODES.includes(v) ? v : "ask";
}

// The one-time move: an install whose data still sits in the old folder moves it into the live home (~/.minion). It happens once, when the
// operator keeps the old data; the old folder is never read again. The Electron userData (the app's own settings) stays where it is.
export function migrateLegacy({ home = os.homedir(), live = path.join(home, ".minion") } = {}) {
  const old = path.join(home, ".config", "iahp-usage");
  if (!fs.existsSync(old)) return { moved: false };
  if (fs.existsSync(live)) {
    // The live home already exists: move in only the names it does not have, and leave the rest where it is.
    fs.mkdirSync(live, { recursive: true });
    for (const name of fs.readdirSync(old)) {
      if (name === "hub.sock") continue;
      const to = path.join(live, name);
      if (fs.existsSync(to)) continue;
      fs.renameSync(path.join(old, name), to);
    }
    const left = fs.readdirSync(old).filter((n) => n !== "hub.sock");
    if (left.length === 0) fs.rmSync(old, { recursive: true, force: true });
  } else {
    fs.mkdirSync(path.dirname(live), { recursive: true });
    fs.renameSync(old, live);
  }
  // The socket in the moved folder is dead: the app binds a new one.
  try { fs.unlinkSync(path.join(fs.existsSync(live) ? live : old, "hub.sock")); } catch { /* no socket, or still live */ }
  return { moved: true };
}

export function needsChoice(userData, rows) {
  if (!rows.length) return false;
  try {
    return !fs.existsSync(choicePath(userData));
  } catch {
    return false;
  }
}

export function writeChoice(userData, choice) {
  if (choice !== "keep" && choice !== "clear") throw new Error("unknown choice");
  fs.mkdirSync(userData, { recursive: true });
  fs.writeFileSync(choicePath(userData), JSON.stringify({ choice, at: new Date().toISOString() }) + "\n");
}

function owned(abs, allowed) {
  const r = path.resolve(abs);
  const home = path.resolve(os.homedir());
  if (r === home || r === path.parse(r).root || !allowed.includes(r)) {
    throw new Error("refusing to remove a folder Minion does not own");
  }
  return r;
}

function moveAside(abs, trashDir) {
  fs.mkdirSync(trashDir, { recursive: true });
  const to = path.join(trashDir, `minion-${path.basename(abs)}-${Date.now()}`);
  try {
    fs.renameSync(abs, to);
  } catch {
    fs.cpSync(abs, to, { recursive: true });
    fs.rmSync(abs, { recursive: true, force: true });
  }
  return to;
}

// Moves each listed root to `trashDir`. A path not in this list is refused.
export function clearPrevious(rows, trashDir) {
  const allowed = [];
  for (const row of rows) {
    if (row.kind === "files") allowed.push(...row.files.map((f) => path.resolve(f)));
    else allowed.push(path.resolve(row.abs));
  }
  for (const row of rows) {
    const targets = row.kind === "files" ? row.files : [row.abs];
    for (const target of targets) moveAside(owned(target, allowed), trashDir);
  }
}
