// PLUG-3 (docs/specs/minion-plugins.md SC1-SC3, SC18): the one place that turns a schedule into {cmd, args, env, cwd}. The preview and the run both
// call buildCommand, so what the operator sees is what exec receives. The prompt is always one argv element; nothing goes through a shell.
// The CLI table, quote and the MCP file writer moved to tray/plugins/tmux.mjs (the Browser plugin starts the same CLIs interactively) and are re-exported here.
// See also:
//   tray/plugins/tmux.mjs - CLIS, quote, writeMcpMinionJson and buildInteractive, shared with the Browser plugin.
//   tray/plugins/scheduler/engine.mjs - previews with this and runs with this.
//   tray/usage/sources.mjs signInSpec - the same {cmd, args, env, text} shape, and where a login's home env comes from.
import { CLIS, defaultMinionBin, expandHome, quote, writeMcpMinionJson } from "../tmux.mjs";
export { CLIS, defaultMinionBin, quote, writeMcpMinionJson };

export const cliTable = () => Object.entries(CLIS).map(([cli, c]) => ({ cli, provider: c.provider ?? null, supported: c.supported, reason: c.reason ?? null, modes: c.modes ?? [] }));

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
  } else if (agent.cli === "agy") {
    args = ["-p", prompt, "--output-format", "text"];
    if (mode === "bypassPermissions") args.push("--dangerously-skip-permissions");
    else if (mode !== "default") args.push("--mode", mode);
    if (model) args.push("--model", model);
  } else {
    args = ["-p", prompt, "--cwd", cwd, "--output-format", "plain"];
    if (mode !== "default") args.push("--permission-mode", mode);
    if (model) args.push("-m", model);
  }
  const loginHome = c.envKey ? account?.launchEnv?.[c.envKey] : null;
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
