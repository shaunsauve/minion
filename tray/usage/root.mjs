// Where Minion keeps accounts, plans, history and the hub socket: ~/.minion.
// An existing install still has them in ~/.config/iahp-usage. The first read moves that
// directory here (merging if ~/.minion already holds the skill tally) and drops the old name.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

let moved = false;

export function usageRoot() {
  if (process.env.IAHP_USAGE_ROOT) return process.env.IAHP_USAGE_ROOT;
  const next = path.join(os.homedir(), ".minion");
  if (!moved) {
    moved = true;
    migrateUsage(path.join(os.homedir(), ".config", "iahp-usage"), next);
  }
  return next;
}

// Move oldRoot onto next. A stale hub.sock is removed; the app binds a new one.
// A name next already has (the skill tally) is left in place. Browser host manifests
// that point into oldRoot are rewritten to the moved path.
export function migrateUsage(oldRoot, next) {
  if (!oldRoot || !next || path.resolve(oldRoot) === path.resolve(next)) return;
  let st;
  try { st = fs.statSync(oldRoot); } catch { return; }
  if (!st.isDirectory()) return;
  if (!fs.existsSync(next)) {
    fs.mkdirSync(path.dirname(next), { recursive: true });
    fs.renameSync(oldRoot, next);
  } else {
    for (const name of fs.readdirSync(oldRoot)) {
      if (name === "hub.sock") continue;
      const to = path.join(next, name);
      if (fs.existsSync(to)) continue;
      fs.renameSync(path.join(oldRoot, name), to);
    }
    const left = fs.readdirSync(oldRoot).filter((n) => n !== "hub.sock");
    if (left.length === 0) fs.rmSync(oldRoot, { recursive: true, force: true });
  }
  try { fs.unlinkSync(path.join(fs.existsSync(next) ? next : oldRoot, "hub.sock")); } catch { /* no socket, or still live */ }
  retargetHosts(oldRoot, next);
}

function retargetHosts(oldRoot, next) {
  const support = path.join(os.homedir(), "Library", "Application Support");
  const dirs = [
    ["Google", "Chrome"],
    ["Arc", "User Data"],
    ["BraveSoftware", "Brave-Browser"],
    ["Microsoft Edge"],
    ["Mozilla"],
  ];
  for (const parts of dirs) {
    const file = path.join(support, ...parts, "NativeMessagingHosts", "com.iahp.minion.json");
    let manifest;
    try { manifest = JSON.parse(fs.readFileSync(file, "utf8")); } catch { continue; }
    if (typeof manifest.path !== "string" || !(manifest.path === oldRoot || manifest.path.startsWith(oldRoot + path.sep))) continue;
    manifest.path = next + manifest.path.slice(oldRoot.length);
    fs.writeFileSync(file, JSON.stringify(manifest, null, 2) + "\n");
  }
}
