// PLUG-1 (docs/specs/minion-plugins.md "Install"): install a plugin from an unpacked folder into <userDir>/<id>/. Pure of Electron and of the
// host: it validates first, so a bad folder leaves nothing behind, and returns {id, version} or {error}. A later catalog task downloads and
// verifies a package, unpacks it to a folder and calls this same function; nothing here knows where the folder came from.
// See also:
//   tray/plugins/host.mjs - calls it, then records the source in plugins.json and rescans.
//   tray/plugins/manifest.mjs - the validation it reuses.
import fs from "node:fs";
import path from "node:path";
import { readPlugin } from "./manifest.mjs";

export function installFromDir(srcDir, { dir, bundledIds = [] }) {
  let real, pkg;
  try { real = fs.realpathSync(srcDir); pkg = JSON.parse(fs.readFileSync(path.join(real, "package.json"), "utf8")); } catch { return { error: "that folder has no readable package.json" }; }
  const id = pkg?.minion?.id;
  const v = readPlugin(real, typeof id === "string" ? id : "");
  if (!v.ok) return { error: `not a plugin: ${v.reason}` };
  if (bundledIds.includes(id)) return { error: `a built-in plugin already has the id "${id}"` };
  const dest = path.join(dir, id);
  if (path.resolve(real) === path.resolve(dest)) return { error: "that folder is already installed" };
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.rmSync(dest, { recursive: true, force: true });
    fs.cpSync(real, dest, { recursive: true, filter: (s) => path.basename(s) !== ".git" });
  } catch (e) {
    fs.rmSync(dest, { recursive: true, force: true });
    return { error: `could not copy the plugin: ${e.code ?? e.message}` };
  }
  return { id, version: v.manifest.version };
}
