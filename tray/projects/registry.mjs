// Which folders are searched for projects (docs/specs/minion-projects.md R17-R20): the registry the operator edits (approved folders,
// ignored paths and suggestions, primaries, splits, the cached search results) and the suggestions derived from the session logs.
// Plain node, no Electron. Paths are real paths; the page only ever sees ids and `~` paths (R14, R27).
//
// See also:
//   tray/projects/finder.mjs - the recursive search that fills `found`; tray/projects/group.mjs - copies, groups, counting.
//   tray/history/store.mjs - projectsUsed(): the session-log side that feeds suggestions.
//   tray/alerts.mjs - readJson/writeJson (atomic) that main.mjs uses for projects.json.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const LIMITS = { folders: 50, ignored: 500, ignoredSuggestions: 500, splits: 500, primary: 500, foundProjects: 3000 };

const abs = (p) => typeof p === "string" && path.isAbsolute(p);
export const idOf = (p) => crypto.createHash("sha1").update(p).digest("hex").slice(0, 12);
export const tilde = (p, home) => (p === home ? "~" : p.startsWith(home + path.sep) ? "~" + p.slice(home.length) : p);
export const realOrSame = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
const isDirSync = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
export const inside = (p, dir) => p === dir || p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep);

export const EMPTY = () => ({ version: 2, folders: [], ignored: [], ignoredSuggestions: [], primary: {}, splits: [], found: {} });

const num = (n) => (Number.isFinite(n) ? n : 0);
function pathList(list, key, cap, extra) {
  const out = [], seen = new Set();
  for (const e of Array.isArray(list) ? list : []) {
    const p = typeof e === "string" ? e : e?.path;
    if (!abs(p) || seen.has(p) || out.length >= cap) continue;
    seen.add(p);
    out.push(extra(p, e));
  }
  return out;
}

// Whatever is on disk becomes a v2 registry with only known fields (R20); v1 migrates; anything else reads as empty.
export function cleanRegistry(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const out = EMPTY();
  const folderSrc = r.version === 2 ? r.folders : [...(Array.isArray(r.scanRoots) ? r.scanRoots : []), ...(Array.isArray(r.projects) ? r.projects : [])];
  out.folders = pathList(folderSrc, "path", LIMITS.folders, (p, e) => ({ path: p, added: num(e?.added) }));
  out.ignored = pathList(r.ignored, "path", LIMITS.ignored, (p, e) => ({ path: p, at: num(e?.at) }));
  if (r.version === 2) {
    out.ignoredSuggestions = pathList(r.ignoredSuggestions, "path", LIMITS.ignoredSuggestions, (p, e) => ({ path: p, at: num(e?.at) }));
    out.splits = pathList(r.splits, "path", LIMITS.splits, (p) => p);
    if (r.primary && typeof r.primary === "object") for (const [k, v] of Object.entries(r.primary)) if (abs(v) && Object.keys(out.primary).length < LIMITS.primary) out.primary[k] = v;
    if (r.found && typeof r.found === "object") {
      for (const f of out.folders) {
        const e = r.found[f.path];
        if (!e || typeof e !== "object") continue;
        out.found[f.path] = { at: num(e.at), partial: !!e.partial, projects: pathList(e.projects, "path", LIMITS.foundProjects, (p) => p) };
      }
    }
  }
  return out;
}

// R19: approve folders. A refused one comes back with a sentence. Approving a suggestion that was ignored restores it.
// Returns {reg, added:[path], refused:[{path, why}]}.
const HOME_WHY = "the home folder is too big to search; pick a folder inside it";
function kindOf(p) {
  try {
    const st = fs.statSync(p);
    return st.isDirectory() ? "dir" : "file";
  } catch { return "missing"; }
}

// R28: register one directory so scheduler Save can store a project id (SC8).
export function addProject(reg, raw, { create = false, now = Date.now(), home, isDir = isDirSync, real = realOrSame, mkdir = (p) => fs.mkdirSync(p) } = {}) {
  if (!abs(raw)) return { ok: false, path: String(raw ?? ""), why: "not a folder path" };
  let p = raw;
  let kind = kindOf(p);
  if (kind === "missing") {
    try { kind = kindOf(real(p)); } catch { /* keep missing */ }
  }
  if (kind === "missing") {
    if (!create) return { ok: false, path: p, why: "not a folder" };
    const parent = path.dirname(p);
    if (!isDir(parent) && !isDir(real(parent))) return { ok: false, path: p, why: "parent folder is missing" };
    if (kindOf(p) === "file" || kindOf(real(p)) === "file") return { ok: false, path: p, why: "a file is in the way" };
    try { mkdir(p); } catch (e) {
      return { ok: false, path: p, why: e?.code === "EEXIST" ? "a file is in the way" : (e?.message || "could not create the folder") };
    }
  }
  p = real(p);
  if (!isDir(p)) return { ok: false, path: p, why: "not a folder" };
  if (home && p === real(home)) return { ok: false, path: p, why: HOME_WHY };
  const next = cleanRegistry(reg);
  for (const f of Object.values(next.found)) {
    for (const proj of f.projects ?? []) {
      if (real(proj) === p) return { ok: true, reg: next, path: p };
    }
  }
  const cover = next.folders.find((f) => { const d = real(f.path); return d !== p && inside(p, d); });
  if (cover) {
    const cur = next.found[cover.path] ?? { at: now, partial: false, projects: [] };
    if (!cur.projects.some((x) => real(x) === p)) {
      if (cur.projects.length >= LIMITS.foundProjects) return { ok: false, path: p, why: `at most ${LIMITS.foundProjects} folders` };
      cur.projects = [...cur.projects, p];
    }
    next.found[cover.path] = { at: cur.at || now, partial: !!cur.partial, projects: cur.projects };
    return { ok: true, reg: next, path: p };
  }
  const r = addFolders(next, [p], { now, home, isDir, real });
  if (r.refused.length && !r.added.length && !r.reg.folders.some((f) => real(f.path) === p)) {
    return { ok: false, path: p, why: r.refused[0].why };
  }
  const key = r.reg.folders.find((f) => real(f.path) === p)?.path ?? p;
  const cur = r.reg.found[key] ?? { at: now, partial: false, projects: [] };
  if (!cur.projects.some((x) => real(x) === p)) cur.projects = [...cur.projects, p];
  r.reg.found[key] = { at: cur.at || now, partial: !!cur.partial, projects: cur.projects };
  return { ok: true, reg: r.reg, path: p };
}

export function addFolders(reg, paths, { now = Date.now(), home, isDir = isDirSync, real = realOrSame } = {}) {
  const next = cleanRegistry(reg);
  const refused = [], added = [];
  for (const raw of paths) {
    if (!abs(raw)) { refused.push({ path: String(raw), why: "not a folder path" }); continue; }
    const p = real(raw);
    if (!isDir(p)) { refused.push({ path: p, why: "not a folder" }); continue; }
    if (home && p === real(home)) { refused.push({ path: p, why: "the home folder is too big to search; pick a folder inside it" }); continue; }
    if (next.folders.some((f) => f.path === p || real(f.path) === p)) continue; // DEDUP-1: an old entry stored as a link is the same folder
    const cover = next.folders.find((f) => inside(p, real(f.path)));
    if (cover) { refused.push({ path: p, why: `already searched as part of ${path.basename(cover.path)}` }); continue; }
    if (next.folders.length >= LIMITS.folders) { refused.push({ path: p, why: `at most ${LIMITS.folders} folders` }); continue; }
    next.folders.push({ path: p, added: now });
    added.push(p);
    next.ignoredSuggestions = next.ignoredSuggestions.filter((e) => e.path !== p);
  }
  return { reg: next, added, refused };
}
export function removeFolder(reg, p) {
  const next = cleanRegistry(reg);
  next.folders = next.folders.filter((f) => f.path !== p);
  delete next.found[p];
  return next;
}
export function ignoreSuggestion(reg, p, now = Date.now()) {
  const next = cleanRegistry(reg);
  if (abs(p) && !next.ignoredSuggestions.some((e) => e.path === p) && next.ignoredSuggestions.length < LIMITS.ignoredSuggestions) next.ignoredSuggestions.push({ path: p, at: now });
  return next;
}
export function restoreSuggestion(reg, p) {
  const next = cleanRegistry(reg);
  next.ignoredSuggestions = next.ignoredSuggestions.filter((e) => e.path !== p);
  return next;
}
// R26: ignore paths (every copy of a group at once). A path already ignored stays once.
export function ignorePaths(reg, paths, now = Date.now()) {
  const next = cleanRegistry(reg);
  for (const p of paths) if (abs(p) && !next.ignored.some((e) => e.path === p) && next.ignored.length < LIMITS.ignored) next.ignored.push({ path: p, at: now });
  return next;
}
export function unignorePath(reg, p) {
  const next = cleanRegistry(reg);
  next.ignored = next.ignored.filter((e) => e.path !== p);
  return next;
}
export function setPrimary(reg, key, p) {
  const next = cleanRegistry(reg);
  if (abs(p) && typeof key === "string") next.primary[key] = p;
  return next;
}
export function addSplit(reg, p) {
  const next = cleanRegistry(reg);
  if (abs(p) && !next.splits.includes(p) && next.splits.length < LIMITS.splits) next.splits.push(p);
  return next;
}
// A search finished: its results replace the cache for the folders it covered. Folders removed meanwhile are dropped.
export function storeFound(reg, results) {
  const next = cleanRegistry(reg);
  for (const f of next.folders) {
    const r = results[f.path];
    if (r) next.found[f.path] = { at: num(r.at), partial: !!r.partial, projects: r.projects.slice(0, LIMITS.foundProjects) };
  }
  return next;
}

const hiddenParts = (rel) => rel.split(path.sep).some((s) => s.startsWith("."));

// R18: suggestions from the session logs. `used` is projectsUsed(): [{path, tokens13, ...}] (only repos with token lines in 13 months).
// Returns {suggestions:[{path, projects, tokens13}], ignored:[{path, at}]}, biggest first.
export function suggestFolders(used, reg, { home, real = realOrSame } = {}) {
  const r = cleanRegistry(reg);
  const homeReal = home ? real(home) : null;
  const approved = r.folders.map((f) => real(f.path));
  const ignoredPaths = r.ignored.map((e) => real(e.path));
  const hidSug = new Set(r.ignoredSuggestions.map((e) => e.path));
  const byFolder = new Map();
  const seenRepo = new Set();
  for (const u of used) {
    if (!(u.tokens13 > 0) && !(u.tokens30 > 0)) continue;
    const p = real(u.path);
    if (!abs(p) || p === homeReal || p === path.sep) continue;
    if (homeReal && !inside(p, homeReal)) continue; // only suggest inside home: /private/tmp, /gemini etc. are session scratch, not projects (Add folder… still takes any folder)
    const rel = homeReal && inside(p, homeReal) ? path.relative(homeReal, p) : p.slice(1);
    if (hiddenParts(rel)) continue; // under a hidden folder (~/.claude..., or a worktree under <repo>/.claude/worktrees)
    if (approved.some((f) => inside(p, f)) || ignoredPaths.some((i) => inside(p, i))) continue;
    const parent = path.dirname(p);
    const folder = parent === homeReal || parent === path.sep ? p : parent;
    let e = byFolder.get(folder);
    if (!e) byFolder.set(folder, (e = { path: folder, projects: 0, tokens13: 0, repos: new Set() }));
    if (!e.repos.has(p)) { e.repos.add(p); e.projects++; }
    if (!seenRepo.has(u.path)) { seenRepo.add(u.path); e.tokens13 += u.tokens13 || u.tokens30 || 0; }
  }
  const all = [...byFolder.values()].map(({ path: p, projects, tokens13 }) => ({ path: p, projects, tokens13 })).sort((a, b) => b.tokens13 - a.tokens13 || a.path.localeCompare(b.path));
  return {
    suggestions: all.filter((s) => !hidSug.has(s.path)),
    ignored: r.ignoredSuggestions.slice().sort((a, b) => b.at - a.at),
  };
}
