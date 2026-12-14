// PLUG-TOOLS: the helper programs a plugin "works better with" (manifest minion.tools): whether each is there, and the one click that gets it.
// Nothing runs without that click. No Electron here: main hands in the lookups (resolveCli), execFile, and the three ways to open something.
//
// See also:
//   tray/plugins/manifest.mjs - validates minion.tools (text only, P11).
//   tray/usage/signin.mjs - resolveCli: PATH, then the login shell, remembered when found.
//   tray/main.mjs - wires this to app-plugins (status) and app-tool-act (the click).
import fs from "node:fs";
import path from "node:path";

const TIMEOUT_MS = 10 * 60 * 1000;
const CHECK_TTL_MS = 30_000;
const MAX_HINT = 200;
export const NEEDS_BREW = "https://brew.sh";

// The last non-empty line of a program's stderr, cut to what fits a hint.
export const lastLine = (s) => String(s ?? "").split("\n").map((l) => l.trim()).filter(Boolean).pop()?.slice(0, MAX_HINT) ?? "";

const real = (p) => { try { return fs.realpathSync(p); } catch { return ""; } };
const within = (root, p) => !!root && !!p && (p === root || p.startsWith(root + path.sep));

// resolve(name) -> absolute path or "". probes: { "plugin/tool": async () => true|false|null } for tools only their plugin can know about.
export function createTools({ resolve, execFile, probes = {}, extensionDir = "", env = () => process.env, openExternal, showItem, onChange = () => {}, now = Date.now }) {
  const runs = new Map(); // "plugin/tool" -> { state: "installing" | "failed", hint }
  const seen = new Map(); // program -> { at, found }
  const key = (pid, tid) => `${pid}/${tid}`;

  async function found(program, fresh) {
    const hit = seen.get(program);
    if (!fresh && hit && now() - hit.at < CHECK_TTL_MS) return hit.found;
    let ok = false;
    try { ok = !!(await resolve(program)); } catch { /* not found */ }
    seen.set(program, { at: now(), found: ok });
    return ok;
  }

  async function installedOf(pid, t, fresh) {
    if (t.check) return found(t.check, fresh);
    const probe = probes[key(pid, t.id)];
    if (probe) { try { const v = await probe(); return v === true || v === false ? v : null; } catch { return null; } }
    return null;
  }

  const ACTION = { brew: "Install", url: "Open", reveal: "Show in Finder" };

  // The plugin list with each tool's status filled in. `fresh` skips the 30 s memory (a page just opened, or an install just ended).
  async function decorate(list, fresh = false) {
    let brew = null;
    const out = [];
    for (const p of list) {
      if (!p.tools?.length) { out.push(p); continue; }
      const tools = [];
      for (const t of p.tools) {
        const installed = await installedOf(p.id, t, fresh);
        const kind = t.install ? Object.keys(t.install)[0] : "";
        const run = runs.get(key(p.id, t.id));
        const v = {
          id: t.id, name: t.name, why: t.why, installed, action: kind, label: ACTION[kind] ?? "",
          state: run?.state ?? "idle", hint: run?.hint ?? "", command: kind === "brew" ? `brew install ${t.install.brew}` : "",
        };
        if (kind === "brew" && installed !== true && v.state !== "installing") {
          brew ??= await found("brew", fresh);
          if (!brew) { v.needsBrew = true; v.link = NEEDS_BREW; }
        }
        tools.push(v);
      }
      out.push({ ...p, tools });
    }
    return out;
  }

  async function brewInstall(pid, t) {
    const k = key(pid, t.id);
    const brew = await resolve("brew").catch(() => "");
    if (!brew) { runs.set(k, { state: "failed", hint: "Needs Homebrew" }); return onChange(); }
    runs.set(k, { state: "installing", hint: "" });
    onChange();
    const result = await new Promise((done) => {
      try {
        execFile(brew, ["install", t.install.brew], { timeout: TIMEOUT_MS, env: env(), maxBuffer: 1 << 20 }, (err, _out, stderr) => done({ err, stderr }));
      } catch (e) { done({ err: e, stderr: "" }); }
    });
    if (!result.err) {
      if (!t.check || (await found(t.check, true))) runs.delete(k);
      else runs.set(k, { state: "failed", hint: `Installed, but ${t.check} is not on your PATH yet` });
    } else if (result.err.killed || result.err.signal === "SIGTERM") runs.set(k, { state: "failed", hint: "Install timed out after 10 minutes" });
    else runs.set(k, { state: "failed", hint: lastLine(result.stderr) || lastLine(result.err.message) || "Install failed" });
    if (t.check) seen.delete(t.check);
    onChange();
  }

  // The click. `plugin` is a host.list() entry (its tools carry the manifest's install), `dir` its folder, `bundled` whether it ships with Minion.
  async function act(plugin, toolId, dir) {
    const t = plugin?.tools?.find((x) => x.id === toolId);
    if (!t?.install) return { ok: false, error: "That tool has nothing to install." };
    const kind = Object.keys(t.install)[0];
    if (kind === "brew") {
      if (runs.get(key(plugin.id, t.id))?.state === "installing") return { ok: true };
      brewInstall(plugin.id, t).catch(() => {}); // the row shows Installing…, then the result, through onChange
      return { ok: true };
    }
    if (kind === "url") {
      const u = t.install.url;
      if (!/^https:\/\//i.test(u)) return { ok: false, error: "Only https addresses open." };
      await openExternal(u);
      return { ok: true };
    }
    // reveal: only a path that really lies inside the plugin's folder, or (for a bundled plugin) Minion's own extension folder
    const target = real(path.resolve(dir || "", t.install.reveal));
    const roots = [real(dir)];
    if (plugin.bundled) roots.push(real(extensionDir));
    if (!target || !roots.some((r) => within(r, target))) return { ok: false, error: "That folder is outside the plugin." };
    showItem(target);
    return { ok: true };
  }

  return { decorate, act, forget: () => seen.clear() };
}
