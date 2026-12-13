// PLUG-2 (docs/specs/minion-plugins.md "Plugin: agents", AG1-AG7): what agent CLIs are running on this Mac. One `ps` and one `lsof` per round, matched
// to session logs by match.mjs, shown as one page and a glance section. It only reads: the one program it may start is ps, then lsof (AG1), and the
// host refuses anything else. Rounds never overlap (AG6).
// See also:
//   tray/plugins/agents/parse.mjs, match.mjs, logs.mjs - the pure parts. tray/plugins/agents/page.js - the page.
//   tray/plugins/shim.mjs - the `minion` object this factory is given.
import os from "node:os";
import { lsofArgv, parsePs, parseLsof, psArgv } from "./parse.mjs";
import { buildRows, findAgents, summary } from "./match.mjs";
import { logRoots } from "./logs.mjs";

const FAST_MS = 10_000, SLOW_MS = 60_000, CMD_MS = 5_000;

// Run one program to its end: {code, out}. Rejects after the timeout, so a stuck ps cannot hold a round.
function runOnce(minion, cmd, args, setTimer, clearTimer) {
  return new Promise((resolve, reject) => {
    let out = "", done = false;
    const end = (f, v) => { if (!done) { done = true; clearTimer(t); f(v); } };
    const t = setTimer(() => end(reject, new Error(`${cmd} did not finish in ${CMD_MS / 1000} s`)), CMD_MS);
    minion.exec(cmd, args, { timeoutMs: CMD_MS }).then((h) => {
      h.onOutput((d) => { if (d.stream === "stdout") out += d.data; });
      h.onExit((e) => end(resolve, { code: e?.code ?? null, out }));
    }, (e) => end(reject, e));
  });
}


// The popover rows: one row per agent with its activity strip; a row opens that agent's details on the page.
const valueOf = (parts) => { const v = parts.filter(Boolean).join(" · "); return v ? { value: v } : {}; };
export function glanceRows(last, history = new Map()) {
  if (!last.rows.length) return [{ label: "None running", ...(last.stale ? { value: "stale" } : {}) }];
  const rows = []; // no summary line (operator, 2026-12-13): the rows say it
  for (const r of last.rows) {
    rows.push({
      label: r.project + (r.worktree ? ` · ${r.worktree.short}` : ""), // a worktree gets its short id so sibling seats differ
      icon: r.tool, // claude, codex, gemini, grok or minimax: drawn as Minion's provider icon, not named
      status: r.state, // drawn as a pulse (working) or Zzz (idle); the value is only how long idle, sub-agents and staleness
      ...valueOf([r.state === "idle" && r.idleMs !== null ? `${Math.max(1, Math.round(r.idleMs / 60_000))} min` : "", r.children.length ? `${r.children.length} sub` : "", last.stale ? "stale" : ""]),
      ...(r.state === "working" ? { level: "ok" } : {}),
      spark: history.get(r.pid) ?? [],
      open: `pid-${r.pid}`,
    });
  }
  return rows;
}

export function createAgents(minion, deps = {}) {
  const { now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, run = (c, a) => runOnce(minion, c, a, setTimer, clearTimer), uid = process.getuid?.() ?? 0, home = os.homedir(), rootsOf = logRoots } = deps;
  let pageOpen = false, glanceOpen = false, asleep = false, stopped = false;
  let inFlight = null, timer = null;
  let last = { rows: [], at: 0, stale: false, error: "", counts: { working: 0, idle: 0 } };

  // Activity per agent over its last rounds (newest last), for the popover's tiny bar strip: CPU, at least a sliver while it is working.
  const SPARK = 24;
  const history = new Map();
  const remember = (rows) => {
    const live = new Set();
    for (const r of rows.flatMap((x) => [x, ...x.children])) {
      live.add(r.pid);
      const h = history.get(r.pid) ?? [];
      h.push(r.state === "working" ? Math.max(15, Math.min(100, r.cpu)) : 0);
      history.set(r.pid, h.slice(-SPARK));
    }
    for (const pid of history.keys()) if (!live.has(pid)) history.delete(pid);
  };

  const publish = () => {
    minion.ui.post("rows", last).catch(() => {});
    minion.ui.setGlance({ rows: glanceRows(last, history) }).catch(() => {});
  };

  async function doRound() {
    try {
      const prefs = await minion.prefs.get().catch(() => ({}));
      const ps = await run("ps", psArgv(uid));
      const procs = parsePs(ps.out);
      if (!procs.length) throw new Error("ps listed nothing");
      const pids = [...findAgents(procs).keys()];
      let cwds = new Map();
      if (pids.length) {
        const ls = await run("lsof", lsofArgv(pids)).catch(() => ({ out: "" })); // lsof exits 1 when a pid ended meanwhile; what it did print is used
        cwds = parseLsof(ls.out);
      }
      const [projects, accounts] = await Promise.all([minion.projects.list().catch(() => []), minion.accounts.list().catch(() => [])]);
      const t = now();
      const rows = buildRows(procs, cwds, {
        now: t, home, projects, roots: rootsOf({ home, accounts }),
        workingMs: (Number(prefs.workingSeconds) || 30) * 1000, cpuPercent: Number(prefs.cpuPercent) || 5, showNested: prefs.showNested !== false,
      });
      last = { rows, at: t, stale: false, error: "", counts: summary(rows) };
      remember(rows);
    } catch (e) {
      last = { ...last, stale: true, error: String(e?.message ?? e).slice(0, 120) }; // AG2: the last list stays, marked "as of"
    }
    publish();
  }
  const round = () => (inFlight ??= doRound().finally(() => { inFlight = null; }));

  function schedule() {
    clearTimer(timer);
    timer = null;
    if (stopped || asleep) return;
    timer = setTimer(async () => { await round(); schedule(); }, pageOpen || glanceOpen ? FAST_MS : SLOW_MS);
  }
  const wake = async () => { asleep = false; await round(); schedule(); };

  minion.handle("rows", () => last);
  minion.handle("refresh", async () => { await round(); schedule(); return last; });
  minion.on("start", wake);
  minion.on("pageOpen", () => { pageOpen = true; wake(); });
  minion.on("pageClose", () => { pageOpen = false; schedule(); });
  minion.on("glanceOpen", () => { glanceOpen = true; wake(); });
  minion.on("glanceClose", () => { glanceOpen = false; schedule(); });
  minion.on("sleep", () => { asleep = true; clearTimer(timer); timer = null; });
  minion.on("wake", wake);
  minion.on("stop", () => { stopped = true; clearTimer(timer); });
  return { round, state: () => last };
}

export default async function (minion) { createAgents(minion); }
