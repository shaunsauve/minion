// The tmux helpers two plugins share: the scheduler (attach a prompt to a running agent) and the Browser plugin (the side panel's session list and
// keys, docs/specs/agent-proxy.md AP1, AP2). Moved here from scheduler/engine.mjs and scheduler/command.mjs; the scheduler imports them back.
// A bundled plugin may import this file; a plugin installed from outside the app cannot, so nothing here is a plugin API.
// See also:
//   tray/plugins/scheduler/engine.mjs - lists panes for Attach and injects a prompt with attachSendKeys.
//   tray/plugins/browser/panel.mjs - the side panel's sessions, view and keys.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// tmux 3.7c prints a tab inside a `-F` format as `_`, so the fields are joined with a printable sequence tmux leaves alone (T-TMUX-TABSEP).
// A session name is the one free-text field, and sits between fixed fields: it is read as whatever lies between the head and the tail, so a name
// holding the separator cannot shift another field.
export const TMUX_SEP = "|~|";
const fmt = (...f) => f.join(TMUX_SEP);
export const TMUX_PANE_FORMAT = fmt("#{session_id}", "#{session_name}", "#{pane_id}", "#{pane_current_path}", "#{pane_current_command}", "#{pane_pid}");
export const TMUX_SESSION_FORMAT = fmt("#{session_id}", "#{session_name}", "#{session_created}");
export const TMUX_NEW_FORMAT = fmt("#{session_id}", "#{session_name}", "#{session_created}", "#{pane_id}", "#{pane_pid}");

// One line -> [head fields..., the free text, tail fields...]; null when the line has fewer fields than the head and tail need.
function splitMid(line, head, tail) {
  const f = line.split(TMUX_SEP);
  if (f.length < head + tail + 1) return null;
  return [...f.slice(0, head), f.slice(head, f.length - tail).join(TMUX_SEP), ...f.slice(f.length - tail)];
}

// `list-sessions` with TMUX_SESSION_FORMAT -> Map(id -> {name, created}).
export function parseTmuxSessions(text) {
  const m = new Map();
  for (const line of String(text ?? "").split("\n")) { const f = splitMid(line, 1, 1); if (f && /^\$\d+$/.test(f[0])) m.set(f[0], { name: f[1], created: f[2] }); }
  return m;
}

// `new-session -P` with TMUX_NEW_FORMAT -> {id, name, created, pane, pid}; all null when tmux said something else.
export function parseNewSession(text) {
  const f = splitMid(String(text ?? "").trim(), 1, 3);
  return f ? { id: f[0], name: f[1], created: f[2], pane: f[3], pid: f[4] } : { id: null, name: null, created: null, pane: null, pid: null };
}

const AG3_CMDS = new Set(["claude", "codex", "gemini", "grok", "agy", "antigravity"]);

// Listing helper the editor calls (via tmuxSessions). Two panes, project `/p`: keep the session whose cwd is `/p`.
export function parseTmuxPanes(text) {
  const out = [];
  for (const line of String(text ?? "").split("\n")) {
    if (!line) continue;
    const f = splitMid(line, 1, 4);
    if (!f) continue;
    const [sessionId, sessionName, paneId, cwd, command, pid] = f;
    if (!sessionId || !paneId) continue;
    out.push({
      sessionId: sessionId.trim(),
      sessionName: sessionName ?? "",
      paneId: paneId.trim(),
      cwd: cwd ?? "",
      command: command ?? "",
      pid: Number(pid) || 0,
    });
  }
  return out;
}

// The agent a pane runs (its command's base name), or null when it is not one of the known agent CLIs.
// Homebrew's `agy` symlink resolves to `antigravity`, so tmux may report either; normalize both to "agy" (AGY15).
export function agentCli(command) {
  const base = String(command || "").trim().split(/\s+/)[0].split("/").pop();
  if (!AG3_CMDS.has(base)) return null;
  return base === "antigravity" ? "agy" : base;
}

export function agentsFromPanes(panes, realpath = (p) => p) {
  const seen = new Map();
  for (const p of panes ?? []) {
    if (!agentCli(p.command)) continue;
    if (seen.has(p.sessionId)) continue;
    let cwd;
    try { cwd = realpath(p.cwd); } catch { continue; }
    if (!cwd) continue;
    seen.set(p.sessionId, { sessionId: p.sessionId, sessionName: p.sessionName || p.sessionId, cwd });
  }
  return [...seen.values()];
}

// SC17 / SC1: attach preview is an inject line (session name shown, #{session_id} stored), never the New-session `-p` argv.
export function attachSendKeys(paneId, prompt) {
  return [
    ["send-keys", "-t", paneId, "-l", "--", prompt],
    ["send-keys", "-t", paneId, "Enter"],
  ];
}

// ---- the agent CLIs and how each is started (moved from scheduler/command.mjs; E80 S2 adds the interactive start) ----
const MODES_CLAUDE = ["default", "acceptEdits", "auto", "bypassPermissions", "manual", "dontAsk", "plan"];
const MODES_GROK = MODES_CLAUDE.filter((m) => m !== "manual");
const MODES_AGY = ["default", "plan", "accept-edits", "auto", "bypassPermissions"];
const SAFE = /^[A-Za-z0-9_\/.:=@%+,-]+$/;
export const quote = (s) => (SAFE.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);

// seen: `--help` on 2026-12-12 (spec SC2) and `agy --help` (1.5.30, spec AGY16). A row is turned on by adding its build after its --help is read.
export const CLIS = {
  claude: { supported: true, provider: "claude", envKey: "CLAUDE_CONFIG_DIR", modes: MODES_CLAUDE },
  grok: { supported: true, provider: "grok", envKey: "GROK_HOME", modes: MODES_GROK },
  agy: { supported: true, provider: "antigravity", envKey: null, modes: MODES_AGY },
  codex: { supported: false, reason: "codex is unsupported until its headless command is verified (its native binary was missing when checked)" },
  gemini: { supported: false, reason: "gemini is unsupported until verified (it was not installed when checked)" },
  minimax: { supported: false, reason: "minimax is unsupported in v1 (it would need a stored key handed to a plugin)" },
};

export const expandHome = (p, home) => (p === "~" ? home : p.startsWith("~/") ? home + p.slice(1) : p);

export function defaultMinionBin() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../bin/minion");
}

// SC18: Claude New session loads Minion MCP from this file. Omit the flag when the binary is not on disk (a DMG).
export function writeMcpMinionJson(dir, command) {
  if (!dir || !command) return null;
  try { if (!fs.existsSync(command) || !fs.statSync(command).isFile()) return null; } catch { return null; }
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, "mcp-minion.json");
  // Written beside the file and renamed over it, so a concurrent reader (the scheduler, a starting agent) sees the old file or the new one, never a half-written one.
  const tmp = path.join(dir, `.mcp-minion.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`);
  try {
    fs.writeFileSync(tmp, JSON.stringify({ mcpServers: { minion: { command, args: ["mcp"] } } }), { mode: 0o600 });
    try { fs.chmodSync(tmp, 0o600); } catch { /* windows */ }
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* gone */ }
    throw e;
  }
  return file;
}

// E80 S2: the interactive start the side panel makes (no -p: the agent stays open in a tmux pane). The same CLIS row, MCP file and login home as
// scheduler/command.mjs buildCommand, but only the login's home folder crosses into the environment (its envKey and nothing else), never a key.
// Returns {cmd, args, env, cwd}; throws Error(reason) for a CLI that is off or unknown.
export function buildInteractive({ cli, project, account, home = process.env.HOME ?? "", dataDir, minionBin } = {}) {
  const c = Object.hasOwn(CLIS, cli) ? CLIS[cli] : null;
  if (!c) throw new Error(`unknown agent "${String(cli).slice(0, 30)}"`);
  if (!c.supported) throw new Error(c.reason);
  if (!project?.path || typeof project.path !== "string") throw new Error("project folder missing");
  const args = [];
  if (cli === "claude") {
    const mcp = writeMcpMinionJson(dataDir, minionBin === undefined ? defaultMinionBin() : minionBin);
    if (mcp) args.push("--mcp-config", mcp);
  }
  const loginHome = c.envKey ? account?.launchEnv?.[c.envKey] : null;
  const env = typeof loginHome === "string" && loginHome ? { [c.envKey]: loginHome } : {};
  return { cmd: cli, args, env, cwd: expandHome(project.path, home) };
}

// `mx-<cli>-<4 base32>`, in the lowercase Crockford alphabet the hub's other ids use.
const B32 = "0123456789abcdefghjkmnpqrstvwxyz";
export function sessionName(cli, bytes = crypto.randomBytes(4)) {
  return `mx-${cli}-${[...bytes.subarray(0, 4)].map((b) => B32[b & 31]).join("")}`;
}
