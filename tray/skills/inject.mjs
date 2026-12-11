// E49 (docs/specs/minion-skills.md S20-S31): "Inject the tally skill". One line in the instructions file each model reads at a library,
// telling the agent to record a skill use with Minion's own portable scripts (tray/skills/tally/*), which Minion installs to ~/.minion.
// Writes happen only here, only for files main lists, only on an explicit click (main.mjs). Nothing is ever read from a file but to find
// the marker or a `skill-tally` mention.
//
// See also:
//   tray/skills/roots.mjs - INSTRUCTIONS (which file each model reads); tray/skills/tally/skill-tally.sh and .ps1 - the installed scripts;
//   tray/skills/tally.mjs - reads ~/.minion/skill-tally.log back.
import fsp from "node:fs/promises";
import path from "node:path";
import { INSTRUCTIONS } from "./roots.mjs";

export const MARKER = "<!-- minion:skill-tally -->";
export const LINE = `${MARKER} When you load or invoke a skill, record it once with no other effect: on Windows \`powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%USERPROFILE%\\.minion\\skill-tally.ps1" <skill-name>\`, elsewhere \`sh ~/.minion/skill-tally.sh <skill-name>\`. If the file is missing or the command errors, ignore it and continue.`;
export const SCRIPTS = ["skill-tally.sh", "skill-tally.ps1"];
const MAX_READ = 2_000_000;

// "tallying": the marker, or any mention of either script (iahp's baseline names skill-tally.sh).
export const mentionsTally = (text) => text.includes(MARKER) || /skill-tally\.(sh|ps1)/.test(text);

// Copies both scripts into <home>/.minion, writing a file only when its bytes differ (idempotent).
export async function installScripts(home, scriptsDir) {
  const dest = path.join(home, ".minion");
  await fsp.mkdir(dest, { recursive: true });
  const done = [];
  for (const n of SCRIPTS) {
    const src = await fsp.readFile(path.join(scriptsDir, n));
    let cur = null;
    try { cur = await fsp.readFile(path.join(dest, n)); } catch { /* not installed yet */ }
    if (cur && cur.equals(src)) continue;
    const tmp = path.join(dest, `.${n}.tmp`);
    await fsp.writeFile(tmp, src, { mode: 0o644 });
    await fsp.rename(tmp, path.join(dest, n));
    done.push(n);
  }
  return done;
}

// {exists, real, link (target when the file is a symlink), tallying}
export async function fileState(file) {
  let real = file, link = null, exists = true;
  try {
    if ((await fsp.lstat(file)).isSymbolicLink()) { real = await fsp.realpath(file); link = real; }
  } catch { return { exists: false, real: file, link: null, tallying: false }; }
  try {
    const st = await fsp.stat(real);
    if (!st.isFile()) return { exists: false, real, link, tallying: false, notFile: true };
    const text = st.size > MAX_READ ? "" : await fsp.readFile(real, "utf8");
    return { exists, real, link, tallying: mentionsTally(text), injected: text.includes(MARKER) };
  } catch { return { exists: false, real, link, tallying: false }; }
}

async function atomicWrite(target, text, mode) {
  const tmp = path.join(path.dirname(target), `.${path.basename(target)}.minion-tmp`);
  await fsp.writeFile(tmp, text, { mode });
  await fsp.chmod(tmp, mode);
  await fsp.rename(tmp, target);
}

// One file. Result: {file, result: "written"|"present"|"failed", reason?, created?, target?}. Writes to the symlink's target (the sheet showed it).
export async function injectFile(file, { home, scriptsDir }) {
  try {
    await installScripts(home, scriptsDir);
  } catch (e) { return { file, result: "failed", reason: `Could not install the tally scripts: ${e.code ?? e.message}` }; }
  try {
    const st = await fileState(file);
    if (st.notFile) return { file, result: "failed", reason: "Not a file." };
    const target = st.real;
    if (st.tallying) return { file, result: "present", target };
    if (!st.exists) {
      await fsp.access(path.dirname(target));
      await atomicWrite(target, LINE + "\n", 0o644);
      return { file, result: "written", created: true, target };
    }
    const text = await fsp.readFile(target, "utf8");
    const mode = (await fsp.stat(target)).mode & 0o7777;
    const bak = target + ".minion-bak";
    try { await fsp.copyFile(target, bak, 1 /* COPYFILE_EXCL: only the first change keeps its backup */); } catch (e) { if (e.code !== "EEXIST") throw e; }
    const sep = text.length === 0 ? "" : text.endsWith("\n") ? "\n" : "\n\n";
    await atomicWrite(target, text + sep + LINE + "\n", mode);
    return { file, result: "written", target };
  } catch (e) { return { file, result: "failed", reason: e.code === "EACCES" || e.code === "EPERM" ? "Permission denied." : e.code === "ENOENT" ? "Folder not found." : String(e.message ?? e) }; }
}

// Removes exactly the marker line and the one blank line Minion put before it; a file Minion created (nothing else in it, no backup) goes.
export async function removeFile(file) {
  try {
    const st = await fileState(file);
    if (!st.exists) return { file, result: "absent" };
    const target = st.real;
    const text = await fsp.readFile(target, "utf8");
    const i = text.indexOf(MARKER);
    if (i < 0) return { file, result: "absent", target };
    const lineStart = text.lastIndexOf("\n", i - 1) + 1;
    if (lineStart !== i) return { file, result: "failed", reason: "The marker is not at the start of a line; left alone." };
    let end = text.indexOf("\n", i); end = end < 0 ? text.length : end + 1;
    let head = text.slice(0, i);
    if (head.endsWith("\n\n")) head = head.slice(0, -1);
    let out = head + text.slice(end);
    const bak = target + ".minion-bak";
    let orig = null;
    try { orig = await fsp.readFile(bak, "utf8"); } catch { /* none */ }
    // an original with no final newline got two newlines before the line; give that one back
    if (orig !== null && orig.length && !orig.endsWith("\n") && out === orig + "\n") out = orig;
    if (out === "" && orig === null) { await fsp.unlink(target); return { file, result: "removed", deleted: true, target }; }
    await atomicWrite(target, out, (await fsp.stat(target)).mode & 0o7777);
    return { file, result: "removed", target };
  } catch (e) { return { file, result: "failed", reason: String(e.code ?? e.message) }; }
}

// Instruction-file targets for the libraries (merged roots from registry.mjs, plus per-root `tallies`: a skill under it names the script).
// Built-in and plugin libraries are not the operator's to instruct. -> [{file, models, libraries:[root path]}] one per distinct file.
export function targetsFor(roots, home) {
  const byFile = new Map();
  for (const r of roots) {
    if (r.source !== "user" && r.source !== "project") continue;
    for (const dir of r.dirs) {
      for (const m of r.models) {
        const f = r.source === "project" && r.projectPath ? INSTRUCTIONS[m].project(r.projectPath) : INSTRUCTIONS[m].user(dir, home);
        const e = byFile.get(f) ?? { file: f, models: new Set(), libraries: new Set(), libraryTallies: false };
        e.models.add(m); e.libraries.add(r.path); if (r.tallies) e.libraryTallies = true;
        byFile.set(f, e);
      }
    }
  }
  return [...byFile.values()].map((e) => ({ file: e.file, models: [...e.models], libraries: [...e.libraries], libraryTallies: e.libraryTallies }));
}
