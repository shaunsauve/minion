// The tmux helpers two plugins share: the scheduler (attach a prompt to a running agent) and the Browser plugin (the side panel's session list and
// keys, docs/specs/agent-proxy.md AP1, AP2). Moved here from scheduler/engine.mjs and scheduler/command.mjs; the scheduler imports them back.
// A bundled plugin may import this file; a plugin installed from outside the app cannot, so nothing here is a plugin API.
// See also:
//   tray/plugins/scheduler/engine.mjs - lists panes for Attach and injects a prompt with attachSendKeys.
//   tray/plugins/browser/panel.mjs - the side panel's sessions, view and keys.
export const TMUX_PANE_FORMAT = "#{session_id}\t#{session_name}\t#{pane_id}\t#{pane_current_path}\t#{pane_current_command}\t#{pane_pid}";

const AG3_CMDS = new Set(["claude", "codex", "gemini", "grok"]);

// Listing helper the editor calls (via tmuxSessions). Two panes, project `/p`: keep the session whose cwd is `/p`.
export function parseTmuxPanes(text) {
  const out = [];
  for (const line of String(text ?? "").split("\n")) {
    if (!line) continue;
    const [sessionId, sessionName, paneId, cwd, command, pid] = line.split("\t");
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

// The agent a pane runs (its command's base name), or null when it is not one of the four the sessions list offers.
export function agentCli(command) {
  const base = String(command || "").trim().split(/\s+/)[0].split("/").pop();
  return AG3_CMDS.has(base) ? base : null;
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
