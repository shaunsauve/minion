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

export function legacyRoot(home = os.homedir()) {
  return path.join(home, ".minion");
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
