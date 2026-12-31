// Copies, groups and counting (docs/specs/minion-projects.md R22, R23): found folders that are copies of one project become one entry,
// and every token line is charged to exactly one copy. Pure functions over plain data; the git facts come from finder.mjs.
//
// See also:
//   tray/projects/registry.mjs - idOf, the registry that holds splits, primaries and the found paths.
//   tray/history/store.mjs - projectsUsed() (the per-repo totals assigned here) and projectUsage(.., {owns}) (the chart).
import fs from "node:fs";
import path from "node:path";
import { idOf } from "./registry.mjs";
import crypto from "node:crypto";

const REASON = ["worktree", "same remote", "same history", "same name"]; // checked in this order (R22)
const hash = (s) => crypto.createHash("sha1").update(s).digest("hex").slice(0, 12);
const realOrSame = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
const dirExists = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

// R22: group copies [{path, name, git:{commonDir, origin, root}}]. Returns [{key, members:[copy + {why}]}] (why: a REASON word or null for a lone copy).
export function groupCopies(copies, splits = []) {
  const split = new Set(splits);
  const n = copies.length;
  const parent = copies.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const members = copies.map((_, i) => [i]);
  const union = (a, b) => {
    a = find(a); b = find(b);
    if (a === b) return;
    parent[b] = a;
    members[a].push(...members[b]);
  };
  const rank = copies.map(() => 9); // best (lowest) reason each copy took part in
  const g = (i) => copies[i].git || {};
  const joinable = (i) => !split.has(copies[i].path);
  for (const [pass, field] of [[0, "commonDir"], [1, "origin"], [2, "root"]]) {
    const first = new Map();
    for (let i = 0; i < n; i++) {
      const v = g(i)[field];
      if (!v || !joinable(i)) continue;
      if (first.has(v)) { const j = first.get(v); union(j, i); rank[i] = Math.min(rank[i], pass); rank[j] = Math.min(rank[j], pass); } else first.set(v, i);
    }
  }
  const clash = (ci, cj) => members[ci].some((a) => members[cj].some((b) => (g(a).origin && g(b).origin && g(a).origin !== g(b).origin) || (g(a).root && g(b).root && g(a).root !== g(b).root)));
  const byName = new Map();
  for (let i = 0; i < n; i++) if (joinable(i)) { const k = copies[i].name.toLowerCase(); (byName.get(k) ?? byName.set(k, []).get(k)).push(i); }
  for (const idx of byName.values()) {
    for (let a = 1; a < idx.length; a++) {
      for (let b = 0; b < a; b++) {
        const ca = find(idx[a]), cb = find(idx[b]);
        if (ca === cb) { rank[idx[a]] = Math.min(rank[idx[a]], 3); rank[idx[b]] = Math.min(rank[idx[b]], 3); break; }
        if (!clash(ca, cb)) { union(cb, ca); rank[idx[a]] = Math.min(rank[idx[a]], 3); rank[idx[b]] = Math.min(rank[idx[b]], 3); break; }
      }
    }
  }
  const comps = new Map();
  for (let i = 0; i < n; i++) (comps.get(find(i)) ?? comps.set(find(i), []).get(find(i))).push(i);
  const used = new Set();
  const out = [];
  for (const idx of comps.values()) {
    const ms = idx.map((i) => ({ ...copies[i], why: idx.length > 1 ? REASON[rank[i]] ?? "same name" : null }));
    const pick = (f) => idx.map((i) => g(i)[f]).filter(Boolean).sort()[0];
    let ident = idx.length === 1 && split.has(copies[idx[0]].path) ? "path:" + copies[idx[0]].path : pick("origin") ? "remote:" + pick("origin") : pick("root") ? "root:" + pick("root") : pick("commonDir") ? "git:" + pick("commonDir") : "name:" + copies[idx[0]].name.toLowerCase();
    let key = hash(ident);
    if (used.has(key)) key = hash(ident + "|" + ms.map((m) => m.path).sort()[0]);
    used.add(key);
    out.push({ key, members: ms });
  }
  return out;
}

// R23: the deepest copy path that contains `repoPath`, or null. `copySet` is a Set of copy paths; `real` resolves symlinks (cached by the caller).
export function ownerOf(repoPath, copySet) {
  for (let q = repoPath; ; q = path.dirname(q)) {
    if (copySet.has(q)) return q;
    if (q === path.dirname(q)) return null;
  }
}

// Per-copy usage from projectsUsed() rows: each row (one recorded repo path) goes to exactly one copy (R23).
export function assignUsage(used, copySet, real = realOrSame) {
  const per = new Map();
  for (const u of used) {
    const owner = ownerOf(real(u.path), copySet);
    if (!owner) continue;
    const cur = per.get(owner) ?? { tokens30: 0, tokens3m: 0, tokens13: 0, accounts: {}, last: 0 };
    cur.tokens30 += u.tokens30 || 0;
    cur.tokens3m += u.tokens3m || 0;
    cur.tokens13 += u.tokens13 || 0;
    cur.last = Math.max(cur.last, u.last || 0);
    for (const [a, t] of Object.entries(u.accounts || {})) cur.accounts[a] = (cur.accounts[a] || 0) + t;
    per.set(owner, cur);
  }
  return per;
}

// R17, R22-R24: the list. reg is a clean v2 registry, used = projectsUsed(), identities = {path: git facts}. Returns {projects, ignored}.
export function buildProjects(reg, used, identities, { home, real = realOrSame, exists = dirExists } = {}) {
  const rl = memo(real);
  // DEDUP-1 (minion-projects.md R30): a folder reached under two names (a symlinked parent, a link to a registered folder) is one folder;
  // the path that is its own real path is the one kept, so it matches the identities and the usage owner.
  const ignored = new Set(reg.ignored.flatMap((e) => [e.path, rl(e.path)]));
  const homeReal = home ? real(home) : null;
  const paths = new Set();
  for (const f of Object.values(reg.found)) for (const p of f.projects) paths.add(p);
  const byReal = new Map();
  for (const p of [...paths].sort((a, b) => Number(rl(a) !== a) - Number(rl(b) !== b) || (a < b ? -1 : 1))) if (!byReal.has(rl(p))) byReal.set(rl(p), p);
  const list = [...byReal.values()].filter((p) => p !== homeReal && !ignored.has(p) && !ignored.has(rl(p)) && exists(p)).sort();
  const copySet = new Set(list);
  const usage = assignUsage(used, copySet, memo(real));
  const copies = list.map((p) => ({ path: p, name: path.basename(p), git: identities[p] || {} }));
  const groups = groupCopies(copies, reg.splits);
  const projects = groups.map(({ key, members }) => {
    const rows = members.map((m) => {
      const u = usage.get(m.path) ?? { tokens30: 0, tokens3m: 0, tokens13: 0, accounts: {}, last: 0 };
      return { path: m.path, id: idOf(m.path), why: m.why, tokens30: u.tokens30, tokens3m: u.tokens3m, tokens13: u.tokens13, accounts: u.accounts, last: u.last, lastCommit: m.git.lastCommit || 0, primary: false, main: !!m.git.commonDir && path.resolve(m.git.commonDir, "..") === path.resolve(m.path) }; // resolved on both sides: path.join leaves a rooted "/s/app" as "\s\app" on Windows
    });
    const want = reg.primary[key];
    const pri = rows.find((r) => r.path === want) ?? rows.slice().sort((a, b) => b.last - a.last || b.lastCommit - a.lastCommit || a.path.length - b.path.length || a.path.localeCompare(b.path))[0];
    pri.primary = true;
    rows.sort((a, b) => Number(b.primary) - Number(a.primary) || b.last - a.last || a.path.localeCompare(b.path));
    const accounts = {};
    for (const r of rows) for (const [a, t] of Object.entries(r.accounts)) accounts[a] = (accounts[a] || 0) + t;
    return {
      id: key, name: nameOf(rows, pri), path: pri.path, primaryId: pri.id, exists: true, copies: rows, accounts,
      tokens30: rows.reduce((s, r) => s + r.tokens30, 0), tokens3m: rows.reduce((s, r) => s + r.tokens3m, 0), tokens13: rows.reduce((s, r) => s + r.tokens13, 0),
      last: Math.max(0, ...rows.map((r) => r.last)), lastCommit: Math.max(0, ...rows.map((r) => r.lastCommit)), hasSessions: rows.some((r) => r.tokens13 > 0),
    };
  });
  const count = new Map();
  for (const p of projects) count.set(p.name.toLowerCase(), (count.get(p.name.toLowerCase()) ?? 0) + 1);
  for (const p of projects) if (count.get(p.name.toLowerCase()) > 1) p.name = `${path.basename(path.dirname(p.path))}/${p.name}`;
  projects.sort((a, b) => b.tokens30 - a.tokens30 || a.name.localeCompare(b.name));
  return { projects, ignored: dedupeIgnored(reg.ignored, rl) };
}
// One ignored row per real folder; `paths` are every spelling in the registry (Restore removes them all).
function dedupeIgnored(entries, rl) {
  const by = new Map();
  for (const e of entries) { const k = rl(e.path); const g = by.get(k); if (g) g.paths.push(e.path); else by.set(k, { paths: [e.path], at: e.at, shown: e.path }); }
  return [...by.entries()].map(([k, g]) => { const shown = g.paths.includes(k) ? k : g.shown; return { id: idOf(shown), path: shown, paths: g.paths, name: path.basename(shown), at: g.at }; });
}
// The project's name is its main checkout's folder name (a worktree called "wt1" is still the project "app"), else the commonest folder name, else the primary's.
function nameOf(rows, pri) {
  const main = rows.find((r) => r.main);
  if (main) return path.basename(main.path);
  const count = new Map();
  for (const r of rows) count.set(path.basename(r.path), (count.get(path.basename(r.path)) ?? 0) + 1);
  const best = [...count.entries()].sort((a, b) => b[1] - a[1])[0];
  return best[1] > 1 ? best[0] : path.basename(pri.path);
}
const memo = (f) => { const m = new Map(); return (p) => { if (!m.has(p)) m.set(p, f(p)); return m.get(p); }; };
export { memo };
