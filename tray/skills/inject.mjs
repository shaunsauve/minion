// E49 (docs/specs/minion-skills.md S22-S38): injecting a built-in skill's line into the instruction file each model reads. Each injectable
// (tray/skills/injectables.mjs) has its own marker line, so one file can carry several and each comes out alone.
// Writes happen only here, only for files main lists, only on an explicit click (main.mjs). A file is read only to find a marker or a
// foreign mention; its text never leaves this module.
//
// See also:
//   tray/skills/injectables.mjs - the catalog (line, marker, assets, options); tray/skills/roots.mjs - INSTRUCTIONS (which file each model reads);
//   tray/skills/injectables/<id>/ - the assets installed into the data folder's own sub-folder; tray/skills/tally.mjs - reads the tally's log back.
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ANY_MARKER, byId, CATALOG, filesFor, lineOf, markerOf, optionsFor } from "./injectables.mjs";
import { INSTRUCTIONS, libraryFile } from "./roots.mjs";
import { injectablesDir } from "../places.mjs";

const MAX_READ = 2_000_000;
export const BAK = ".minion-bak";

// Where an injectable's assets live: the data folder of the layout in use (spec § The folders, by kind). The line names that path, so the two
// always agree. `dataDir` stands in for the data folder where a test needs its own (the same idea as deps.keychain).
export const dirFor = (entry, home, dataDir = null) => path.join(dataDir ?? injectablesDir({ home }), entry.id);

// Copies an injectable's assets into the data folder's own sub-folder, writing a file only when its bytes differ (idempotent).
export async function installAssets(home, entry, assetsDir, opts = optionsFor(null, entry.id), dataDir = null) {
  const dest = dirFor(entry, home, dataDir), files = filesFor(entry, opts);
  if (!files.length) return [];
  await fsp.mkdir(dest, { recursive: true });
  const done = [];
  for (const f of files) {
    const src = await fsp.readFile(path.join(assetsDir, entry.id, f.name));
    let cur = null;
    try { cur = await fsp.readFile(path.join(dest, f.name)); } catch { /* not installed yet */ }
    if (cur && cur.equals(src)) continue;
    const tmp = path.join(dest, `.${f.name}.tmp`);
    await fsp.writeFile(tmp, src, { mode: 0o644 });
    await fsp.rename(tmp, path.join(dest, f.name));
    done.push(f.name);
  }
  return done;
}

// {files: [{name, state: "current"|"stale"|"missing"}], state: "none"|"current"|"stale"|"missing"}; read only. "none" = no assets.
export async function assetStatus(home, entry, assetsDir, opts = optionsFor(null, entry.id), dataDir = null) {
  const files = [];
  for (const f of filesFor(entry, opts)) {
    let src = null, cur = null;
    try { src = await fsp.readFile(path.join(assetsDir, entry.id, f.name)); } catch { /* the app ships without it: reported stale */ }
    try { cur = await fsp.readFile(path.join(dirFor(entry, home, dataDir), f.name)); } catch { /* not installed */ }
    files.push({ name: f.name, state: !cur ? "missing" : src && cur.equals(src) ? "current" : "stale" });
  }
  const state = !files.length ? "none" : files.every((f) => f.state === "current") ? "current" : files.some((f) => f.state === "current" || f.state === "stale") ? "stale" : "missing";
  return { files, state };
}

// -> {exists, real, link, mtimeMs, backup, marks: {<id>: {injected, foreign, stale}}, notFile?, error?}
// injected = this injectable's marker is there; foreign = it is not, but something Minion does not own already does the job;
// stale = injected, but the line is not the current one (an older Minion wrote it).
export async function fileState(file, catalog = CATALOG, home = os.homedir(), dataDir = null) {
  let real = file, link = null;
  try {
    if ((await fsp.lstat(file)).isSymbolicLink()) { real = await fsp.realpath(file); link = real; }
  } catch (e) { return { exists: false, real: file, link: null, marks: {}, backup: false, error: e.code === "ENOENT" ? undefined : e.code }; }
  try {
    const st = await fsp.stat(real);
    if (!st.isFile()) return { exists: false, real, link, marks: {}, backup: false, notFile: true };
    const text = st.size > MAX_READ ? "" : await fsp.readFile(real, "utf8");
    const lines = text.split("\n");
    const marks = {};
    for (const e of catalog) {
      const injected = text.includes(markerOf(e.id));
      marks[e.id] = { injected, foreign: !injected && (e.detectForeign ?? []).some((re) => re.test(text)), stale: injected && !lines.includes(lineOf(e, dirFor(e, home, dataDir))) };
    }
    let backup = false;
    try { backup = (await fsp.stat(real + BAK)).isFile(); } catch { /* none */ }
    return { exists: true, real, link, mtimeMs: st.mtimeMs, backup, marks, big: st.size > MAX_READ };
  } catch (e) { return { exists: false, real, link, marks: {}, backup: false, error: e.code ?? "ERR" }; }
}

async function atomicWrite(target, text, mode) {
  const tmp = path.join(path.dirname(target), `.${path.basename(target)}.minion-tmp`);
  await fsp.writeFile(tmp, text, { mode });
  await fsp.chmod(tmp, mode);
  await fsp.rename(tmp, target);
}

// The one blank line Minion sets apart from the text: before the line at the end, after it at the top (remove undoes either).
// "top" goes after a leading `---` front matter block when there is one.
export function placeLine(text, line, placement) {
  if (placement === "top") {
    const fm = /^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
    let head = fm ? text.slice(0, fm[0].length) : "";
    const rest = text.slice(head.length);
    if (head && !head.endsWith("\n")) head += "\n";
    return head + line + "\n" + (rest.length ? "\n" : "") + rest;
  }
  const sep = text.length === 0 ? "" : text.endsWith("\n") ? "\n" : "\n\n";
  return text + sep + line + "\n";
}

const reason = (e) => (e.code === "EACCES" || e.code === "EPERM" ? "Permission denied." : e.code === "ENOENT" ? "Folder not found." : String(e.message ?? e));

// One file, one injectable. -> {file, id, result: "written"|"present"|"failed", reason?, created?, target?, via?}
// ctx: {home, assetsDir, options (skills.json injectOptions), catalog}. Writes to the symlink's target (the screen showed it).
export async function injectFile(file, id, ctx) {
  const catalog = ctx.catalog ?? CATALOG, entry = byId(id, catalog);
  if (!entry) return { file, id, result: "failed", reason: "Unknown injectable." };
  const opts = optionsFor(ctx.options, id);
  try { await installAssets(ctx.home, entry, ctx.assetsDir, opts, ctx.dataDir ?? null); } catch (e) { return { file, id, result: "failed", reason: `Could not install the files: ${e.code ?? e.message}` }; }
  try {
    const st = await fileState(file, catalog, ctx.home, ctx.dataDir ?? null);
    if (st.notFile) return { file, id, result: "failed", reason: "Not a file." };
    if (st.error) return { file, id, result: "failed", reason: reason({ code: st.error }) };
    const target = st.real, mark = st.marks[id];
    if (mark?.injected || mark?.foreign) return { file, id, result: "present", target, via: mark.injected ? "minion" : "other" };
    const line = lineOf(entry, dirFor(entry, ctx.home, ctx.dataDir ?? null));
    if (!st.exists) {
      await fsp.access(path.dirname(target));
      await atomicWrite(target, line + "\n", 0o644);
      return { file, id, result: "written", created: true, target };
    }
    if (st.big) return { file, id, result: "failed", reason: "The file is too large to edit safely." };
    const text = await fsp.readFile(target, "utf8");
    const mode = (await fsp.stat(target)).mode & 0o7777;
    // One backup per file: the file as it was before Minion's first change of any kind. A file that already carries a Minion marker has had it.
    if (opts.backup && !ANY_MARKER.test(text)) {
      try { await fsp.copyFile(target, target + BAK, 1 /* COPYFILE_EXCL */); } catch (e) { if (e.code !== "EEXIST") throw e; }
    }
    await atomicWrite(target, placeLine(text, line, opts.placement), mode);
    return { file, id, result: "written", target };
  } catch (e) { return { file, id, result: "failed", reason: reason(e) }; }
}

// Rewrites this injectable's marked line in place, under its marker, to the current line — the Skills page's Update on an old tally line
// (spec § Migration, step 6: the move writes nothing into the operator's instruction files; the page offers to update the line, and confirming
// points it at the new quoted script). Only that line changes; the rest of the file, and every other injectable's line, are untouched.
// -> {file, id, result: "updated"|"current"|"absent"|"failed", reason?, target?}
export async function updateFile(file, id, ctx = {}) {
  try {
    const catalog = ctx.catalog ?? CATALOG, entry = byId(id, catalog);
    if (!entry) return { file, id, result: "failed", reason: "Unknown injectable." };
    const st = await fileState(file, catalog, ctx.home, ctx.dataDir ?? null);
    if (!st.exists) return { file, id, result: "absent" };
    const target = st.real, marker = markerOf(id);
    const text = await fsp.readFile(target, "utf8");
    const i = text.indexOf(marker);
    if (i < 0) return { file, id, result: "absent", target };
    if (text.lastIndexOf("\n", i - 1) + 1 !== i) return { file, id, result: "failed", reason: "The marker is not at the start of a line; left alone." };
    const end = text.indexOf("\n", i);
    const line = lineOf(entry, dirFor(entry, ctx.home, ctx.dataDir ?? null));
    const out = text.slice(0, i) + line + "\n" + text.slice(end < 0 ? text.length : end + 1);
    if (out === text) return { file, id, result: "current", target };
    await atomicWrite(target, out, (await fsp.stat(target)).mode & 0o7777);
    return { file, id, result: "updated", target };
  } catch (e) { return { file, id, result: "failed", reason: String(e.code ?? e.message) }; }
}

// Removes exactly this injectable's marker line and the one blank line Minion set apart; other injectables' lines are not touched.
// A file Minion created and that is now empty goes. -> {file, id, result: "removed"|"absent"|"failed", reason?, deleted?, target?}
export async function removeFile(file, id, ctx = {}) {
  try {
    const catalog = ctx.catalog ?? CATALOG, entry = byId(id, catalog);
    if (!entry) return { file, id, result: "failed", reason: "Unknown injectable." };
    const st = await fileState(file, catalog);
    if (!st.exists) return { file, id, result: "absent" };
    const target = st.real, marker = markerOf(id);
    const text = await fsp.readFile(target, "utf8");
    const i = text.indexOf(marker);
    if (i < 0) return { file, id, result: "absent", target };
    if (text.lastIndexOf("\n", i - 1) + 1 !== i) return { file, id, result: "failed", reason: "The marker is not at the start of a line; left alone." };
    let end = text.indexOf("\n", i); end = end < 0 ? text.length : end + 1;
    let head = text.slice(0, i), tail = text.slice(end);
    if (head.endsWith("\n\n")) head = head.slice(0, -1);
    else if (tail.startsWith("\n")) tail = tail.slice(1);
    let out = head + tail;
    let orig = null;
    try { orig = await fsp.readFile(target + BAK, "utf8"); } catch { /* none */ }
    // an original with no final newline got two newlines before the line; give that one back
    if (orig !== null && orig.length && !orig.endsWith("\n") && out === orig + "\n") out = orig;
    if (out === "" && orig === null) { await fsp.unlink(target); return { file, id, result: "removed", deleted: true, target }; }
    await atomicWrite(target, out, (await fsp.stat(target)).mode & 0o7777);
    return { file, id, result: "removed", target };
  } catch (e) { return { file, id, result: "failed", reason: String(e.code ?? e.message) }; }
}

// Puts the backup back as the file, atomically, and spends it. Only for a file no injectable is in (a Minion line there says remove first).
// -> {file, result: "restored"|"failed", reason?, target?}
export async function restoreBackup(file, ctx = {}) {
  try {
    const st = await fileState(file, ctx.catalog ?? CATALOG);
    const target = st.real;
    if (!st.backup) return { file, result: "failed", reason: "There is no backup." };
    if (st.exists && ANY_MARKER.test(await fsp.readFile(target, "utf8"))) return { file, result: "failed", reason: "Still injected; remove the injected lines first." };
    const tmp = path.join(path.dirname(target), `.${path.basename(target)}.minion-tmp`);
    await fsp.copyFile(target + BAK, tmp);
    if (st.exists) await fsp.chmod(tmp, (await fsp.stat(target)).mode & 0o7777);
    await fsp.rename(tmp, target);
    await fsp.unlink(target + BAK);
    return { file, result: "restored", target };
  } catch (e) { return { file, result: "failed", reason: reason(e) }; }
}

// Instruction-file targets for the libraries (merged roots from registry.mjs, plus per-root `tallies`: a skill under it names the script).
// Built-in and plugin libraries are not the operator's to instruct. -> [{file, models, libraries:[root path], libraryTallies}] one per distinct file.
export function targetsFor(roots, home) {
  const byFile = new Map();
  for (const r of roots) {
    if (r.source !== "user" && r.source !== "project") continue;
    // DEDUP-1: a merged row keeps one entry per link path with the models of the row that named it (the file beside a link differs per link)
    for (const { dir, models } of r.linkSet ?? r.dirs.map((d) => ({ dir: d, models: r.models }))) {
      for (const m of models) {
        const f = r.source === "project" && r.projectPath ? INSTRUCTIONS[m].project(r.projectPath) : libraryFile(m, dir, home);
        const e = byFile.get(f) ?? { file: f, models: new Set(), libraries: new Set(), libraryTallies: false };
        e.models.add(m); e.libraries.add(r.path); if (r.tallies) e.libraryTallies = true;
        byFile.set(f, e);
      }
    }
  }
  return [...byFile.values()].map((e) => ({ file: e.file, models: [...e.models], libraries: [...e.libraries], libraryTallies: e.libraryTallies }));
}
