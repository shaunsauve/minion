// PLUG-2 (docs/specs/minion-plugins.md AG3-AG5, AG7): from the process table and each agent's cwd to the rows the page and the glance show. The process
// list, the cwds and the log lookup are all arguments, so a test gives it fixed text and a fixture log folder and no process is looked at.
// See also:
//   tray/plugins/agents/parse.mjs - the ps and lsof readers. logs.mjs - the log lookup. index.mjs - the rounds that feed this.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { agentOf, harnessById, redactArgs } from "./parse.mjs";
import { candidates } from "./logs.mjs";
import { slash, tilde, under } from "../../tilde.mjs";

const SLACK = 10_000; // AG4: a log's first entry may be up to 10 s before the process start
const realOr = (p) => { try { return fs.realpathSync(p); } catch { return p; } };

// AG3: the agent processes among `procs`, each with its nearest agent ancestor (walking through any process between, such as a wrapper).
export function findAgents(procs) {
  const byPid = new Map(procs.map((p) => [p.pid, p]));
  const agents = new Map();
  for (const p of procs) { const harness = agentOf(p.args); if (harness) agents.set(p.pid, { ...p, harness, family: harness }); } // `family`: the log root family, which is the harness id
  for (const a of agents.values()) {
    let up = byPid.get(a.ppid);
    for (let n = 0; up && up.pid !== a.pid && n < 30; n++, up = byPid.get(up.ppid)) if (agents.has(up.pid)) { a.parent = up.pid; break; }
  }
  return agents;
}

// The project holding `cwd`: the longest project path that is a parent of it (a worktree of a project is under it).
export function projectOf(cwd, projects) {
  const real = realOr(cwd);
  let best = null;
  for (const p of projects) {
    const pp = realOr(p.path);
    if (under(real, pp) && (!best || pp.length > best.len)) best = { p, len: pp.length };
  }
  return best?.p ?? null;
}

// A linked git worktree holding `cwd`, or null: the nearest folder up whose `.git` is a file ("gitdir: <repo>/.git/worktrees/<name>").
// -> {dir, name, short, repo}. `short` is a few characters that tell sibling worktrees apart: "agent-a7e7df39…" -> "a7e7", "fix-login" -> "fix-login".
export function worktreeOf(cwd, readGit = (f) => fs.readFileSync(f, "utf8")) {
  // The walk and the gitdir line are read with "/" throughout: a cwd from a log line and a `gitdir:` written by git are not
  // guaranteed to carry this platform's separator, and Windows accepts "/" in both fs calls and path.dirname.
  for (let dir = slash(cwd), n = 0; dir && n < 40; n++) {
    let text = null;
    try { text = readGit(`${dir}/.git`); } catch (e) { if (e?.code === "EISDIR") return null; } // a .git folder: the main checkout
    if (text !== null) {
      const m = /^gitdir:\s*(.+?)\s*$/m.exec(text);
      if (!m) return null;
      const gitdir = slash(path.isAbsolute(m[1]) ? m[1] : path.resolve(dir, m[1])); // resolve() would graft a drive letter onto a rooted path
      const i = gitdir.lastIndexOf("/.git/worktrees/");
      const repo = i > 0 ? gitdir.slice(0, i) : null;
      const name = path.basename(dir);
      return { dir, name, short: shortId(name), repo };
    }
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}
// AG-PLACE: where an agent "is", as one real path: its linked worktree's folder when it runs in one, else the root of the git repo holding `cwd`
// (a subfolder is the repo), else `cwd` itself. `tree` is worktreeOf's answer for the same cwd.
// A tmux session or window name worth showing: not empty, not a number (tmux's default session names), not the program it runs (tmux's
// default window name: zsh, node, claude …), at most 40 characters.
const TMUX_DEFAULT = /^(zsh|bash|fish|sh|login|tmux|node|python3?|ruby|deno|bun|npm|npx|claude|codex|grok|gemini|agy|antigravity|pi|opencode|aider|cursor-agent|vim|nvim|ssh|reattach-to-user-namespace)$/i;
export const tmuxName = (n) => { const t = String(n ?? "").trim(); return !!t && t.length <= 40 && !/^\d+$/.test(t) && !TMUX_DEFAULT.test(t); };
export function placeOf(cwd, tree, readGit = (f) => fs.readFileSync(f, "utf8")) {
  if (tree?.dir) return realOr(tree.dir);
  for (let dir = cwd, n = 0; dir && n < 40; n++) {
    try { readGit(path.join(dir, ".git")); return realOr(dir); } catch (e) { if (e?.code === "EISDIR") return realOr(dir); }
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return realOr(cwd);
}
export function shortId(name) {
  const bare = String(name).replace(/^(agent|worktree|wt|claude|grok|pi)[-_]+/i, "").replace(/^(agent|worktree)[-_]+/i, "");
  if (/^[0-9a-f]{6,}$/i.test(bare)) return bare.slice(0, 4).toLowerCase();
  return bare.length > 12 ? bare.slice(0, 12) : bare || String(name).slice(0, 12);
}

// The provider family (the icon) behind a model a harness drove, from what its AI session log recorded; null when the log says nothing known.
export function providerOf(provider, model) {
  const s = `${provider ?? ""} ${model ?? ""}`.toLowerCase();
  if (/minimax/.test(s)) return "minimax";
  if (/anthropic|claude/.test(s)) return "claude";
  if (/openai|codex|\bgpt|\bo\d/.test(s)) return "codex";
  if (/google|gemini/.test(s)) return "gemini";
  if (/xai|grok/.test(s)) return "grok";
  return null;
}

// AG4: the newest log (any root of the process's family) with the process's cwd and a first entry no earlier than start - 10 s, else
// the newest one with that cwd written since the start (a resumed AI session). `claimed` is not
// consulted here: two processes may pick one log, and the older one then keeps it (see buildRows).
export function bestLog(proc, cwd, roots) {
  const since = proc.started - SLACK;
  const cwds = [...new Set([cwd, realOr(cwd)])];
  // A resumed AI session (--resume / --continue) appends to a log that began before this process did (operator, 2026-12-14: the pm
  // session on Claude work showed as unknown). Such a log is taken only when no log began with the process; every candidate was written
  // since the process started.
  let best = null, resumed = null;
  for (const root of roots) {
    if (root.family !== proc.family) continue;
    for (const c of candidates(root, cwds, since, proc)) {
      if (c.startMs < since) { if (!resumed || c.mtime > resumed.mtime) resumed = c; continue; }
      if (!best || c.mtime > best.mtime) best = c;
    }
  }
  return best ?? resumed;
}

// The AI session id a log's path names: <id>.jsonl (claude), rollout-<ts>-<id>.jsonl (codex), sessions/<cwd>/<id>/… (grok).
export function aiSessionId(file) {
  const base = path.basename(file);
  if (base === "summary.json" || base === "updates.jsonl") return path.basename(path.dirname(file));
  const m = /^rollout-.*?-([0-9a-f]{8}-[0-9a-f-]{27})\.jsonl$/i.exec(base);
  return m ? m[1] : base.replace(/\.(jsonl?|db)$/, "");
}

// What the Account line says: the Minion account's name (as Usage names it); for a login folder that is no account's, that login named
// and marked not in Usage, where the Accounts pane offers it to add (operator, 2026-12-14: never "Other CLI login"); "unknown" when no
// AI session log matched.
export const accountText = (log) => (!log ? "unknown" : log.accountId ? log.login : `${log.login} login, not in Usage yet`);

// T-LAST-ACCOUNT (AG-USE): a log folder several accounts share (`log.candidates`, accounts.json order) belongs to the one that last spent tokens on
// this project: the largest `project.lastBy[accountId]` (ms). No data, or a tie: the first candidate, so `account` is still sent.
export function withLastAccount(log, project) {
  if (!log?.candidates?.length) return log;
  const by = project?.lastBy ?? {};
  let pick = log.candidates[0];
  for (const c of log.candidates) if ((by[c.id] ?? 0) > (by[pick.id] ?? 0)) pick = c;
  return { ...log, accountId: pick.id, login: pick.name || log.login };
}

// -> [{pid, provider, cwd, project, projectId, login, model, matched, state, idleMs, started, cpu, cmd, children: [...]}], newest first.
// opts: {now, home, roots, projects, workingMs, cpuPercent, find (log lookup, default bestLog)}
export function buildRows(procs, cwds, opts) {
  const { now, home = os.homedir(), roots = [], projects = [], workingMs = 30_000, cpuPercent = 5, find = bestLog, wt = worktreeOf, place = placeOf, tmux = new Map() } = opts; // tmux: Map(tty -> pane) from parseTmux; empty when tmux is absent
  const agents = findAgents(procs);
  const sorted = [...agents.values()].sort((a, b) => a.started - b.started || a.pid - b.pid); // older first, so the older process keeps a shared log
  const taken = new Set();
  const rows = new Map();
  const listed = new Set(); // pids whose name is a Minion project's: a tmux name never overrides it
  for (const a of sorted) {
    const cwd = cwds.get(a.pid) ?? "";
    let log = !a.parent && cwd ? find(a, cwd, roots) : null;
    if (log && taken.has(log.file)) log = null;
    if (log) taken.add(log.file);
    const tree = cwd ? wt(cwd) : null;
    const proj = cwd ? (projectOf(cwd, projects) ?? (tree?.repo ? projectOf(tree.repo, projects) : null)) : null;
    // AG5: a matched log decides alone. An idle agent's own CPU blips past 5% on a screen redraw or timer (operator, 2026-12-14: idle
    // agents drawn as working), and a long tool call runs in a child process, not the agent's. CPU counts only when no log matched.
    const working = log ? now - log.mtime <= workingMs : a.cpu > cpuPercent;
    const h = harnessById(a.harness);
    const minimax = h?.provider === "claude" && /^minimax-/i.test(log?.model ?? "");
    const pane = a.tty ? tmux.get(a.tty) : null;
    const where = cwd ? place(cwd, tree) : null;
    // A short name, never a path (operator 2026-12-15: "a simple agent name should be inferred, not just the full path"): the Minion project, else
    // the repo the worktree belongs to, else the folder of the repo it runs in (or its own folder), "~" for the home folder itself. The path is in Folder.
    const simple = !cwd ? "unknown" : realOr(cwd) === realOr(home) ? "~" : path.basename(where && realOr(where) !== realOr(home) ? where : cwd) || tilde(cwd, home);
    if (log) log = withLastAccount(log, proj);
    if (proj) listed.add(a.pid);
    rows.set(a.pid, {
      pid: a.pid,
      harness: a.harness,
      harnessName: h?.name ?? a.harness,
      provider: minimax ? "minimax" : (h?.provider ?? providerOf(log?.provider, log?.model)),
      ...(pane ? { tmux: { ...pane } } : {}),
      cwd: cwd ? tilde(cwd, home) : "unknown",
      project: proj?.name ?? (tree?.repo ? path.basename(tree.repo) : simple),
      worktree: tree ? { short: tree.short, name: tree.name, dir: tilde(tree.dir, home) } : null,
      place: where, // full real path: the agent's identity is its harness and this
      projectId: proj?.id ?? null,
      login: log?.login ?? "unknown",
      accountId: log?.accountId ?? null,
      account: accountText(log), // the Minion account id, when the log's folder belongs to exactly one (minion-modules.md subjects)
      model: log?.model || "unknown",
      matched: !!log,
      state: working ? "working" : "idle",
      idleMs: working ? 0 : log ? Math.max(0, now - log.mtime) : null,
      started: a.started,
      cpu: a.cpu,
      cmd: redactArgs(a.args, os.homedir()),
      aiSession: log ? aiSessionId(log.file) : null, // the log's id from its file name; never its content (AG7)
      lastActive: log ? log.mtime : null,
      root: log ? tilde(log.root, home) : null,
      children: [],
      parent: a.parent ?? null,
      // In-process sub-agents writing now: their models only (a MiniMax-* model here is Claude delegating to MiniMax). Never their text.
      subagents: (log?.subagents ?? []).filter((x) => now - x.mtime <= workingMs).map((x) => x.model || "unknown"),
    });
  }
  // A tmux name the operator chose is a better name than a folder (operator 2026-12-15: "if there's a tmux name thats a good hint for a good name").
  // The window's name, else the session's, when it is not tmux's default (a number, or the program the window runs) and every agent under it
  // works in the one place (a session "work" over three repos names none of them). A Minion project's name still wins.
  const byKey = new Map();
  for (const r of rows.values()) {
    if (!r.tmux || !r.place) continue;
    for (const k of [`w\0${r.tmux.session}\0${r.tmux.window}`, `s\0${r.tmux.session}`]) (byKey.get(k) ?? byKey.set(k, new Set()).get(k)).add(r.place);
  }
  for (const r of rows.values()) {
    if (!r.tmux || listed.has(r.pid) || r.parent) continue;
    const one = (k) => byKey.get(k)?.size === 1;
    const name = tmuxName(r.tmux.windowName) && one(`w\0${r.tmux.session}\0${r.tmux.window}`) ? r.tmux.windowName.trim()
      : tmuxName(r.tmux.session) && one(`s\0${r.tmux.session}`) ? r.tmux.session.trim() : null;
    if (name) r.project = name;
  }
  const top = [];
  for (const r of rows.values()) {
    const parent = r.parent && rows.get(r.parent);
    if (!parent) top.push(r);
    else parent.children.push(r); // always under its parent, never a row of its own (AG3; operator 2026-12-15: "this should not be configurable, just always do this")
  }
  const newest = (x, y) => y.started - x.started || y.pid - x.pid;
  for (const r of rows.values()) r.children.sort(newest);
  return top.sort(newest);
}

export const summary = (rows) => {
  const all = rows.flatMap((r) => [r, ...r.children]);
  return { working: all.filter((r) => r.state === "working").length, idle: all.filter((r) => r.state === "idle").length };
};
