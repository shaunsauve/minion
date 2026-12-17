// The Repos section of a project page (operator 2026-12-15: "repos should be a separate section and allow for multiple, as well as a link to go visit").
// One entry per git copy of the project: its branch, commit count, last commit and its remotes as web links. Read live, never cached:
// remotes and branches change without the code changing. Credentials in a remote URL are never kept.
import { execFileSync } from "node:child_process";

const git = (cwd, args) => {
  try { return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000 }).trim(); } catch { return null; }
};

// A remote URL as an https page to visit, or null. git@host:owner/repo(.git), ssh://git@host/owner/repo, https://[user[:pw]@]host/path(.git).
export function webUrl(remote) {
  const s = String(remote || "").trim();
  let host, p;
  let m = /^[\w.-]+@([\w.-]+):(.+)$/.exec(s);
  if (m) [, host, p] = m;
  else if ((m = /^(?:ssh|git\+ssh):\/\/(?:[^@/]+@)?([\w.-]+)(?::\d+)?\/(.+)$/.exec(s))) [, host, p] = m;
  else if ((m = /^https?:\/\/(?:[^@/]+@)?([\w.-]+(?::\d+)?)\/(.+)$/.exec(s))) [, host, p] = m;
  else return null;
  p = p.replace(/\.git\/?$/, "").replace(/\/+$/, "");
  if (!host || !p || /[\s"'<>]/.test(host + p)) return null;
  return `https://${host}/${p}`;
}

export function repoOf(dir) {
  if (git(dir, ["rev-parse", "--is-inside-work-tree"]) !== "true") return null;
  const remotes = [];
  const seen = new Set();
  for (const line of (git(dir, ["remote", "-v"]) || "").split("\n")) {
    const m = /^(\S+)\s+(\S+)\s+\(fetch\)$/.exec(line);
    const url = m && webUrl(m[2]);
    if (url && !seen.has(url)) { seen.add(url); remotes.push({ name: m[1], url }); }
  }
  const count = Number(git(dir, ["rev-list", "--count", "HEAD"]));
  const last = Number(git(dir, ["log", "-1", "--format=%ct"]));
  const branch = git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]);
  return { branch: branch && branch !== "HEAD" ? branch : null, commits: Number.isFinite(count) ? count : 0, lastCommit: Number.isFinite(last) && last ? last * 1000 : null, remotes };
}
