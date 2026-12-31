// ACT-ENDED: Claude Code AI sessions written in the last 24 h that no running agent owns, each classed by the tail of its log: finished, stopped,
// cut short or unknown. Only record types, message.stop_reason, content item types and the cwd are read from the last 64 KB; message text is
// never kept (AG7). Codex and the other families are left out: only Claude Code's last-record shape was measured.
// See also:
//   tray/plugins/agents/logs.mjs - the log roots and readTail. tray/plugins/agents/match.mjs - aiSessionId, projectOf, worktreeOf, which this names rows with.
//   tray/plugins/agents/index.mjs - the round that calls scanEnded. tray/plugins/agents/activity.js - the Recently ended section.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readTail } from "./logs.mjs";
import { aiSessionId, projectOf, shortId, worktreeOf } from "./match.mjs";
import { tilde } from "../../tilde.mjs";

export const TAIL_BYTES = 64 * 1024;
export const WINDOW_MS = 24 * 3_600_000;
export const MAX_CANDIDATES = 50;
const RANK = { "cut short": 0, stopped: 1, unknown: 2, finished: 3 };
const dirs = (p) => { try { return fs.readdirSync(p); } catch { return []; } };
const stat = (p) => { try { return fs.statSync(p); } catch { return null; } };
const parse = (l) => { try { return JSON.parse(l); } catch { return null; } };

// Tail text (its cut first line already dropped) -> {class, cwd, model}. A `continued-in` record anywhere means the work moved on (finished). Otherwise
// the last assistant/user record decides: an end_turn is finished; a tool_use with no result after it, or a tool_result with no reply after it, is cut
// short; a user prompt nobody answered is stopped (this includes Claude's own "[Request interrupted by user]"); anything else is unknown.
export function classifyTail(text) {
  let continued = false, last = null, cwd = "", model = "";
  for (const l of text.split("\n")) {
    if (!l) continue;
    const r = parse(l);
    if (!r || typeof r !== "object") continue;
    if (r.type === "continued-in") continued = true;
    if (typeof r.cwd === "string" && r.cwd) cwd = r.cwd;
    if (r.type === "assistant" || r.type === "user") {
      last = r;
      if (r.type === "assistant" && typeof r.message?.model === "string" && r.message.model && r.message.model !== "<synthetic>") model = r.message.model;
    }
  }
  const items = Array.isArray(last?.message?.content) ? last.message.content.map((c) => c?.type) : [];
  let klass = "unknown";
  if (last?.type === "assistant") klass = items.includes("tool_use") ? "cut short" : last.message?.stop_reason === "end_turn" ? "finished" : "unknown";
  else if (last?.type === "user") klass = items.includes("tool_result") ? "cut short" : "stopped";
  if (continued) klass = "finished";
  return { class: klass, cwd, model };
}

// A backslash is an escape in a POSIX shell and a path separator on Windows, so it is only quoted where it escapes.
const SAFE = process.platform === "win32" ? /^[A-Za-z0-9_\-./:@%+=,~\\]+$/ : /^[A-Za-z0-9_\-./:@%+=,~]+$/;
const quote = (s) => (SAFE.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);
// The AI session lives in its login folder; Claude Code only finds it there, so a folder other than ~/.claude is named in the command.
export const resumeCommand = (cwd, id, configDir = null, home = os.homedir()) =>
  `cd ${quote(cwd)} && ${configDir && path.resolve(configDir) !== path.resolve(home, ".claude") ? `CLAUDE_CONFIG_DIR=${quote(configDir)} ` : ""}claude --resume ${id}`; // both sides resolved: a rooted "/h/.claude" and path.join(home, ".claude") differ on Windows


// A seat removed after its AI session ended still names its project: <repo>/.claude/worktrees/<name>.
function whereIs(cwd, projects, home, wt) {
  const tree = wt(cwd), m = /^(.*)\/\.claude\/worktrees\/([^/]+)/.exec(cwd);
  const repo = tree?.repo ?? m?.[1] ?? null, short = tree?.short ?? (m ? shortId(m[2]) : null);
  const proj = projectOf(cwd, projects) ?? (repo ? projectOf(repo, projects) : null);
  return { project: proj?.name ?? (repo ? path.basename(repo) : tilde(cwd, home)), projectId: proj?.id ?? null, worktree: short };
}

// -> [{aiSession, provider, project, projectId, worktree, class, endedAt, cwd, resume}] cut short first, then stopped, unknown, finished; newest first
// within a class. `cache` (Map path -> {mtime, info}) is the caller's, so a tail is read once per file per mtime. `exclude` holds the AI session ids a
// running agent owns.
export function scanEnded({ roots, now, exclude = new Set(), cache = new Map(), projects = [], home = os.homedir(), wt = worktreeOf, read = readTail }) {
  const since = now - WINDOW_MS, found = [];
  for (const root of roots) {
    if (root.family !== "claude") continue;
    const base = path.join(root.dir, "projects");
    for (const d of dirs(base)) {
      for (const n of dirs(path.join(base, d))) {
        if (!n.endsWith(".jsonl")) continue;
        const file = path.join(base, d, n), st = stat(file);
        if (!st?.isFile() || st.mtimeMs < since) continue;
        if (exclude.has(aiSessionId(file))) continue;
        found.push({ file, mtime: st.mtimeMs, size: st.size, configDir: root.dir });
      }
    }
  }
  found.sort((a, b) => b.mtime - a.mtime);
  const seen = new Set(), out = [];
  for (const c of found.slice(0, MAX_CANDIDATES)) {
    seen.add(c.file);
    let hit = cache.get(c.file);
    if (!hit || hit.mtime !== c.mtime) { hit = { mtime: c.mtime, info: classifyTail(read(c.file, c.size, TAIL_BYTES)) }; cache.set(c.file, hit); }
    const { info } = hit, id = aiSessionId(c.file);
    if (!info.cwd) continue; // no record with a cwd: nothing to name or resume it by
    out.push({
      aiSession: id, provider: /^minimax-/i.test(info.model) ? "minimax" : "claude", ...whereIs(info.cwd, projects, home, wt),
      class: info.class, endedAt: c.mtime, cwd: tilde(info.cwd, home), resume: resumeCommand(info.cwd, id, c.configDir, home),
    });
  }
  for (const k of cache.keys()) if (!seen.has(k)) cache.delete(k);
  return out.sort((a, b) => RANK[a.class] - RANK[b.class] || b.endedAt - a.endedAt);
}
