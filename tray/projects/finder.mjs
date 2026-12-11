// The recursive search for projects under an approved folder (docs/specs/minion-projects.md R21) and the git facts that say two
// folders are copies of one project (R22). Runs in a worker thread (search-worker.mjs); plain node, nothing here reads file contents.
//
// See also:
//   tray/projects/codestats.mjs - SKIP_DIRS / skipDir, the folder-name rule shared with the code stats.
//   tray/projects/group.mjs - what the identity facts are used for.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { skipDir } from "./codestats.mjs";

export const CAPS = { dirs: 200_000, projects: 3000, ms: 30_000 };
const MANIFESTS = new Set(["package.json", "pyproject.toml", "setup.py", "requirements.txt", "Cargo.toml", "go.mod", "Gemfile", "pom.xml", "build.gradle", "build.gradle.kts", "Package.swift", "pubspec.yaml", "composer.json", "mix.exs"]);
const isManifest = (name) => MANIFESTS.has(name) || /\.(sln|csproj)$/.test(name);
const realOrSame = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
const inside = (p, dir) => p === dir || p.startsWith(dir + path.sep);

const git = (cwd, args, timeout = 5000) => {
  try { return execFileSync("git", args, { cwd, timeout, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 4 << 20 }).trim(); } catch { return null; }
};

// `git worktree list --porcelain` paths for a repo (R21). Only asked when the git dir has a `worktrees` folder, so most repos cost no process.
export function worktreesOf(repo, run = git) {
  let has = false;
  try { has = fs.readdirSync(path.join(repo, ".git", "worktrees")).length > 0; } catch { /* not a normal repo, or no linked worktrees */ }
  if (!has) return [];
  const out = run(repo, ["worktree", "list", "--porcelain"]);
  if (!out) return [];
  const paths = [];
  for (const line of out.split("\n")) if (line.startsWith("worktree ")) paths.push(line.slice(9));
  return paths;
}

// R21: the whole tree under `root`. Returns {projects:[real paths], partial, dirs}. `now` and `caps` are injectable for tests.
export function searchFolder(root, { caps = CAPS, clock = Date.now, worktrees = worktreesOf } = {}) {
  const started = clock();
  const found = [];
  const seen = new Set();
  let dirs = 0, partial = false;
  const add = (p) => { if (!seen.has(p)) { seen.add(p); found.push(p); } };
  const gitRepos = [];
  const stack = [root];
  while (stack.length) {
    if (found.length >= caps.projects || dirs >= caps.dirs || clock() - started > caps.ms) { partial = true; break; }
    const dir = stack.pop();
    dirs++;
    let ents;
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    let hasGit = false, project = false;
    for (const e of ents) {
      if (e.name === ".git") { hasGit = true; project = true; }
      else if ((e.isFile() || e.isSymbolicLink()) && isManifest(e.name)) project = true;
    }
    if (project) { add(dir); if (hasGit) gitRepos.push(dir); continue; } // R21: never into a found project
    const subs = [];
    for (const e of ents) if (e.isDirectory() && !skipDir(e.name)) subs.push(path.join(dir, e.name));
    subs.sort().reverse(); // popped in name order
    stack.push(...subs);
  }
  // linked worktrees of found repos, wherever they live inside the searched folder (hidden folders included)
  for (const repo of gitRepos) {
    for (const w of worktrees(repo)) {
      const p = realOrSame(w);
      if (p !== repo && inside(p, root) && !seen.has(p) && found.length < caps.projects) { try { if (fs.statSync(p).isDirectory()) add(p); } catch { /* pruned worktree */ } }
    }
  }
  found.sort();
  return { projects: found, partial, dirs };
}

// R22 (b): one remote spelled many ways is one remote.
export function normaliseRemote(url) {
  if (typeof url !== "string") return null;
  let u = url.trim();
  if (!u) return null;
  u = u.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").replace(/^[^@/]*@/, "").replace(/\.git\/?$/i, "").replace(/\/+$/, "");
  u = u.replace(/^([^/:]+):(?!\d+\/)/, "$1/"); // scp-style host:path
  const slash = u.indexOf("/");
  const host = (slash < 0 ? u : u.slice(0, slash)).toLowerCase();
  return slash < 0 ? host : host + u.slice(slash);
}

// The origin URL from the common dir's own config file (one process fewer per folder); `git config` answers when the file has no plain origin section.
function originOf(commonDir, dir, run) {
  let text = null;
  try { text = fs.readFileSync(path.join(commonDir, "config"), "utf8"); } catch { /* unreadable: ask git */ }
  if (text !== null) {
    const m = /\[remote "origin"\][^\[]*?^\s*url\s*=\s*(.+)$/m.exec(text);
    if (m) return normaliseRemote(m[1]);
    if (!/^\s*\[include/m.test(text)) return null;
  }
  return normaliseRemote(run(dir, ["config", "--get", "remote.origin.url"]));
}

// R22: the git facts of one folder: {commonDir, origin, root, head, lastCommit}. `cached` (from a previous run) saves the two slower
// calls when HEAD has not moved. A folder that is not a git repo has {}.
export function identityOf(dir, cached = null, run = git) {
  const rp = run(dir, ["rev-parse", "--path-format=absolute", "--git-common-dir", "HEAD"]);
  const lines = rp ? rp.split("\n") : [];
  let common = lines[0] || null, head = lines[1] || null;
  if (!common) {
    const c = run(dir, ["rev-parse", "--path-format=absolute", "--git-common-dir"]); // a repo with no commits has no HEAD
    if (!c) return {};
    common = c.split("\n")[0];
    head = null;
  }
  const out = { commonDir: realOrSame(common), origin: originOf(realOrSame(common), dir, run), head };
  if (head && cached && cached.head === head && cached.root !== undefined) { out.root = cached.root; out.lastCommit = cached.lastCommit ?? 0; return out; }
  out.root = head ? (run(dir, ["rev-list", "--max-parents=0", "HEAD"]) || "").split("\n").filter(Boolean).sort()[0] || null : null;
  const ct = head ? Number(run(dir, ["log", "-1", "--format=%ct"])) : 0;
  out.lastCommit = Number.isFinite(ct) && ct > 0 ? ct * 1000 : 0;
  return out;
}
