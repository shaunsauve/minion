// Which folders are projects (docs/specs/minion-projects.md R1-R7): the registry the operator edits, the merge with what the
// session logs discovered, and the scan for candidates under a folder. Plain node, no Electron; fs access is injectable where a
// test needs it. Paths are real paths; the page only ever sees ids and `~` paths (R14).
//
// See also:
//   tray/projects/codestats.mjs - what a project's code is (shares the skip-folder rule).
//   tray/history/store.mjs - projectsUsed(): the discovered side of the merge.
//   tray/alerts.mjs - readJson/writeJson (atomic) that main.mjs uses for projects.json.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { skipDir } from "./codestats.mjs";

export const LIMITS = { projects: 500, roots: 20, ignored: 500, candidates: 300, depth: 3 };
const MANIFESTS = new Set(["package.json", "pyproject.toml", "setup.py", "requirements.txt", "Cargo.toml", "go.mod", "Gemfile", "pom.xml", "build.gradle", "build.gradle.kts", "Package.swift", "pubspec.yaml", "composer.json", "mix.exs"]);

const abs = (p) => typeof p === "string" && path.isAbsolute(p);
export const idOf = (p) => crypto.createHash("sha1").update(p).digest("hex").slice(0, 12);
export const tilde = (p, home) => (p === home ? "~" : p.startsWith(home + path.sep) ? "~" + p.slice(home.length) : p);
export const realOrSame = (p) => { try { return fs.realpathSync(p); } catch { return p; } };

export const EMPTY = () => ({ version: 1, projects: [], scanRoots: [], ignored: [] });

// Whatever is on disk becomes a registry with only known fields (R3); anything else reads as empty.
export function cleanRegistry(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const out = EMPTY();
  const seen = new Set();
  for (const p of Array.isArray(r.projects) ? r.projects : []) {
    if (!abs(p?.path) || seen.has(p.path) || out.projects.length >= LIMITS.projects) continue;
    seen.add(p.path);
    out.projects.push({ path: p.path, added: Number.isFinite(p.added) ? p.added : 0, source: p.source === "scan" ? "scan" : "manual" });
  }
  const roots = new Set();
  for (const p of Array.isArray(r.scanRoots) ? r.scanRoots : []) if (abs(p) && !roots.has(p) && roots.size < LIMITS.roots) roots.add(p);
  out.scanRoots = [...roots];
  const ign = new Set();
  for (const e of Array.isArray(r.ignored) ? r.ignored : []) {
    if (!abs(e?.path) || ign.has(e.path) || ign.size >= LIMITS.ignored) continue;
    ign.add(e.path);
    out.ignored.push({ path: e.path, at: Number.isFinite(e.at) ? e.at : 0 });
  }
  return out;
}

// Add folders (R5). Registering an ignored path stops ignoring it (R4). Returns {reg, refused:[{path, why}]}.
export function addPaths(reg, paths, source, { now = Date.now(), home, isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } }, real = realOrSame } = {}) {
  const next = cleanRegistry(reg);
  const refused = [];
  for (const raw of paths) {
    if (!abs(raw)) { refused.push({ path: String(raw), why: "not a folder path" }); continue; }
    const p = real(raw);
    if (!isDir(p)) { refused.push({ path: p, why: "not a folder" }); continue; }
    if (home && p === real(home)) { refused.push({ path: p, why: "the home folder is not a project" }); continue; }
    next.ignored = next.ignored.filter((e) => e.path !== p);
    if (!next.projects.some((e) => e.path === p) && next.projects.length < LIMITS.projects) next.projects.push({ path: p, added: now, source: source === "scan" ? "scan" : "manual" });
  }
  return { reg: next, refused };
}

export function rememberRoot(reg, root) {
  const next = cleanRegistry(reg);
  if (abs(root) && !next.scanRoots.includes(root) && next.scanRoots.length < LIMITS.roots) next.scanRoots.push(root);
  return next;
}
export function forgetRoot(reg, root) {
  const next = cleanRegistry(reg);
  next.scanRoots = next.scanRoots.filter((r) => r !== root);
  return next;
}

// R4: what removing does depends on where the project comes from. discovered: it has token lines in the logs.
// Returns {reg, did: "ignored" | "removed" | "removed-still-discovered"}.
export function removeProject(reg, p, { discovered, now = Date.now() }) {
  const next = cleanRegistry(reg);
  const registered = next.projects.some((e) => e.path === p);
  next.projects = next.projects.filter((e) => e.path !== p);
  if (registered && discovered) return { reg: next, did: "removed-still-discovered" };
  if (registered) return { reg: next, did: "removed" };
  if (!next.ignored.some((e) => e.path === p)) next.ignored.push({ path: p, at: now });
  return { reg: next, did: "ignored" };
}
export function ignoreProject(reg, p, now = Date.now()) {
  const next = cleanRegistry(reg);
  next.projects = next.projects.filter((e) => e.path !== p);
  if (!next.ignored.some((e) => e.path === p)) next.ignored.push({ path: p, at: now });
  return next;
}
export function unignoreProject(reg, p) {
  const next = cleanRegistry(reg);
  next.ignored = next.ignored.filter((e) => e.path !== p);
  return next;
}

// R1/R2: discovered (from store.projectsUsed: [{path, name, tokens30, accounts, last, ...}]) merged with the registry, by real path.
// Returns {projects, ignored}: ignored ones are listed apart and never in projects.
export function mergeProjects(used, reg, { home, real = realOrSame, exists = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } } } = {}) {
  const r = cleanRegistry(reg);
  const ignoredSet = new Set(r.ignored.map((e) => real(e.path)));
  const byPath = new Map();
  const homeReal = home ? real(home) : null;
  for (const u of used) {
    const p = real(u.path);
    if (!p || p === homeReal || !abs(p) || (homeReal && p.startsWith(homeReal + path.sep) && path.relative(homeReal, p).startsWith("."))) continue; // R1: home and login folders (~/.claude...) are not projects
    const cur = byPath.get(p) ?? { path: p, name: u.name, discovered: true, registered: null, accounts: {}, tokens30: 0, last: 0 };
    cur.discovered = true;
    cur.tokens30 += u.tokens30 || 0;
    cur.last = Math.max(cur.last, u.last || 0);
    for (const [a, n] of Object.entries(u.accounts || {})) cur.accounts[a] = (cur.accounts[a] || 0) + n;
    byPath.set(p, cur);
  }
  for (const e of r.projects) {
    const p = real(e.path);
    const cur = byPath.get(p) ?? { path: p, name: path.basename(p), discovered: false, registered: null, accounts: {}, tokens30: 0, last: 0 };
    cur.registered = e.source;
    byPath.set(p, cur);
  }
  const all = [...byPath.values()].map((p) => ({ ...p, exists: exists(p.path), source: p.registered === "scan" ? "scanned" : p.registered === "manual" ? "added" : "discovered", id: idOf(p.path) }));
  // R2: two projects with one name get their parent folder in front.
  const count = new Map();
  for (const p of all) count.set(p.name.toLowerCase(), (count.get(p.name.toLowerCase()) ?? 0) + 1);
  for (const p of all) if (count.get(p.name.toLowerCase()) > 1) p.name = `${path.basename(path.dirname(p.path))}/${p.name}`;
  const projects = all.filter((p) => !ignoredSet.has(p.path)).sort((a, b) => b.tokens30 - a.tokens30 || a.name.localeCompare(b.name));
  const ignored = r.ignored.map((e) => ({ id: idOf(real(e.path)), path: real(e.path), name: path.basename(e.path), at: e.at })).filter((e, i, a) => a.findIndex((x) => x.path === e.path) === i);
  return { projects, ignored };
}

// R6: candidates under root. Stops descending at a found project. Returns {candidates:[{path, markers}], partial}.
export function findCandidates(root, { depth = LIMITS.depth, limit = LIMITS.candidates } = {}) {
  const found = [];
  let partial = false;
  const walk = (dir, d) => {
    if (found.length >= limit) { partial = true; return; }
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    const markers = [];
    for (const e of ents) {
      if (e.name === ".git") markers.push(".git");
      else if (e.isFile() && (MANIFESTS.has(e.name) || /\.(sln|csproj)$/.test(e.name))) markers.push(e.name);
    }
    if (markers.length && dir !== root) { found.push({ path: dir, markers }); return; }
    if (d >= depth) return;
    for (const e of ents.sort((a, b) => a.name.localeCompare(b.name))) if (e.isDirectory() && !skipDir(e.name)) walk(path.join(dir, e.name), d + 1);
  };
  walk(root, 0);
  return { candidates: found, partial };
}

// Candidates tagged for the sheet (R6): new, known (already in Projects) or ignored.
export function tagCandidates(cands, reg, knownPaths, real = realOrSame) {
  const ign = new Set(cleanRegistry(reg).ignored.map((e) => real(e.path)));
  const known = new Set(knownPaths);
  return cands.map((c) => {
    const p = real(c.path);
    return { path: p, markers: c.markers, state: ign.has(p) ? "ignored" : known.has(p) ? "known" : "new" };
  });
}
