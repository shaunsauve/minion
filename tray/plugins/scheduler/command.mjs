// PLUG-3 (docs/specs/minion-plugins.md SC1-SC3, SC18): the one place that turns a schedule into {cmd, args, env, cwd}. The preview and the run both
// call buildCommand, so what the operator sees is what exec receives. The prompt is always one argv element; nothing goes through a shell.
// See also:
//   tray/plugins/scheduler/engine.mjs - previews with this and runs with this.
//   tray/usage/sources.mjs signInSpec - the same {cmd, args, env, text} shape, and where a login's home env comes from.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const MODES_CLAUDE = ["default", "acceptEdits", "auto", "bypassPermissions", "manual", "dontAsk", "plan"];
const MODES_GROK = MODES_CLAUDE.filter((m) => m !== "manual");
const SAFE = /^[A-Za-z0-9_\/.:=@%+,-]+$/;
export const quote = (s) => (SAFE.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);

// seen: `--help` on 2026-12-12 (spec SC2). A row is turned on by adding its build after its --help is read.
export const CLIS = {
  claude: { supported: true, provider: "claude", envKey: "CLAUDE_CONFIG_DIR", modes: MODES_CLAUDE },
  grok: { supported: true, provider: "grok", envKey: "GROK_HOME", modes: MODES_GROK },
  codex: { supported: false, reason: "codex is unsupported until its headless command is verified (its native binary was missing when checked)" },
  gemini: { supported: false, reason: "gemini is unsupported until verified (it was not installed when checked)" },
  minimax: { supported: false, reason: "minimax is unsupported in v1 (it would need a stored key handed to a plugin)" },
};

export const cliTable = () => Object.entries(CLIS).map(([cli, c]) => ({ cli, supported: c.supported, reason: c.reason ?? null, modes: c.modes ?? [] }));

const expandHome = (p, home) => (p === "~" ? home : p.startsWith("~/") ? home + p.slice(1) : p);

export function defaultMinionBin() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../bin/minion");
}

// SC18: Claude New session loads Minion MCP from this file. Omit the flag when the binary is not on disk (a DMG).
export function writeMcpMinionJson(dir, command) {
  if (!dir || !command) return null;
  try { if (!fs.existsSync(command) || !fs.statSync(command).isFile()) return null; } catch { return null; }
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, "mcp-minion.json");
  fs.writeFileSync(file, JSON.stringify({ mcpServers: { minion: { command, args: ["mcp"] } } }), { mode: 0o600 });
  try { fs.chmodSync(file, 0o600); } catch { /* windows */ }
  return file;
}

// agent = {cli, account, model, permissionMode}; project = {path}; account = {launchEnv} or null for the default login.
// Throws Error(reason) for anything that must not run. Returns {cmd, args, env, cwd, text, warning}.
export function buildCommand({ agent, prompt, project, account, home = process.env.HOME ?? "", dataDir, minionBin } = {}) {
  const c = CLIS[agent?.cli];
  if (!c) throw new Error(`unknown agent "${String(agent?.cli).slice(0, 30)}"`);
  if (!c.supported) throw new Error(c.reason);
  if (typeof prompt !== "string" || !prompt.trim()) throw new Error("the prompt is empty");
  if (prompt.startsWith("-")) throw new Error("the prompt cannot start with a dash (it would read as an option)");
  if (!project?.path || typeof project.path !== "string") throw new Error("project folder missing");
  const mode = agent.permissionMode || "default";
  if (!c.modes.includes(mode)) throw new Error(`${agent.cli} has no permission mode "${mode}"`);
  const model = agent.model ? String(agent.model) : "";
  if (model && !/^[A-Za-z0-9][A-Za-z0-9._:\/-]*$/.test(model)) throw new Error("the model name has odd characters");
  const cwd = expandHome(project.path, home);
  let args;
  if (agent.cli === "claude") {
    args = ["-p", prompt, "--output-format", "text", "--permission-prompts", "none"];
    const bin = minionBin === undefined ? defaultMinionBin() : minionBin;
    const mcp = writeMcpMinionJson(dataDir, bin);
    if (mcp) args.push("--mcp-config", mcp);
    if (mode !== "default") args.push("--permission-mode", mode);
    if (model) args.push("--model", model);
  } else {
    args = ["-p", prompt, "--cwd", cwd, "--output-format", "plain"];
    if (mode !== "default") args.push("--permission-mode", mode);
    if (model) args.push("-m", model);
  }
  const loginHome = account?.launchEnv?.[c.envKey];
  const env = typeof loginHome === "string" && loginHome ? { [c.envKey]: loginHome } : {};
  const text = `${Object.entries(env).map(([k, v]) => `${k}=${quote(v)} `).join("")}${[agent.cli, ...args].map(quote).join(" ")} in ${cwd}`;
  const warning = mode === "bypassPermissions" ? "this run can change any file and run any command without asking" : null;
  return { cmd: agent.cli, args, env, cwd, text, warning };
}

// SC17 / SC1: attach preview is an inject line (session name shown, #{session_id} stored), never the New-session `-p` argv.
export function attachPreviewText({ sessionName, sessionId, cwd }) {
  const name = sessionName || sessionId || "?";
  const id = sessionId || "?";
  return `tmux send-keys -t ${quote(name)} -l -- <prompt> # inject into ${name} (${id}) in ${cwd}`;
}

export function attachSendKeys(paneId, prompt) {
  return [
    ["send-keys", "-t", paneId, "-l", "--", prompt],
    ["send-keys", "-t", paneId, "Enter"],
  ];
}
