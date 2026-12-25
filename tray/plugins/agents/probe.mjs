// T-LIVE-EVENTS (docs/specs/minion-live.md, detector (A)): one probe round, from the process table to the agent rows. One `ps`, one `lsof` naming
// only the agent pids (AG2), and tmux panes when asked; then buildRows decides working by AG5 (a live CLI and its matched log's work within the
// window; CPU only when no log matched). The host (tray/live.mjs) runs it for the one working-now list; it is the only caller
// (the Activity plugin's tests play the host through hostfeed.testkit.mjs).
// See also:
//   tray/live.mjs - the host's list and its one scheduler. tray/plugins/agents/match.mjs - buildRows. parse.mjs - the ps, lsof and tmux readers.
import os from "node:os";
import { lsofArgv, parseLsof, parsePs, parseTmux, psArgv, tmuxArgv } from "./parse.mjs";
import { buildRows, findAgents } from "./match.mjs";
import { logRoots } from "./logs.mjs";

// run(cmd, args) -> {code, out}. Throws when ps lists nothing: a failed probe is unknown, never "no agents" (AG2).
export async function probeAgents({ run, uid, home = os.homedir(), now, accounts = [], projects = [], prefs = {}, tmux = true, rootsOf = logRoots }) {
  const procs = parsePs((await run("ps", psArgv(uid))).out);
  if (!procs.length) throw new Error("ps listed nothing");
  const pids = [...findAgents(procs).keys()];
  let cwds = new Map();
  // lsof exits 1 when a pid ended meanwhile; what it did print is used.
  if (pids.length) cwds = parseLsof((await run("lsof", lsofArgv(pids)).catch(() => ({ out: "" }))).out);
  // tmux is optional: not installed, no server running, not consented, or slow all give no panes, never a failed round.
  const panes = tmux && pids.length ? parseTmux((await run("tmux", tmuxArgv()).catch(() => ({ out: "" }))).out) : new Map();
  const t = typeof now === "function" ? now() : now;
  const rows = buildRows(procs, cwds, {
    now: t, home, projects, tmux: panes, roots: rootsOf({ home, accounts }),
    workingMs: (Number(prefs.workingSeconds) || 30) * 1000, cpuPercent: Number(prefs.cpuPercent) || 5,
  });
  // Isolated launch: the process table is the operator's whole machine, so keep only agents whose log is under the sandbox roots (T-SANDBOX-LEAKS).
  return process.env.MINION_USER_DATA ? rows.filter((r) => r.matched) : rows;
}
