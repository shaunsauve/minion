// PLUG-2 (docs/specs/minion-plugins.md "Plugin: agents", AG1-AG7): what agent CLIs are running on this Mac. One `ps` and one `lsof` per round, matched
// to session logs by match.mjs, shown as two topics (Activity overview, Agents list) and a glance section. It only reads: the one program it may start is ps, then lsof (AG1), and the
// host refuses anything else. Rounds never overlap (AG6).
// See also:
//   tray/plugins/agents/parse.mjs, match.mjs, logs.mjs - the pure parts. tray/plugins/agents/page.js - the page.
//   tray/plugins/shim.mjs - the `minion` object this factory is given.
import os from "node:os";
import { lsofArgv, parsePs, parseLsof, psArgv } from "./parse.mjs";
import { buildRows, findAgents, summary } from "./match.mjs";
import { logRoots } from "./logs.mjs";

const FAST_MS = 10_000, SLOW_MS = 60_000, CMD_MS = 5_000;
const SLOT_MS = 5 * 60_000, SLOTS = 24;

// One agent's timeline: an average per 5-minute slot, oldest first, ending at the slot `slot` and starting at the later of the agent's start and
// 24 slots back. A slot no round sampled is 0.
export function timeline(h, started, slot) {
  const first = Math.max(slot - (SLOTS - 1) * SLOT_MS, Math.floor((started || slot) / SLOT_MS) * SLOT_MS);
  const out = [];
  for (let k = first; k <= slot; k += SLOT_MS) { const e = h?.get(k); out.push(e && e.n ? Math.round(e.sum / e.n) : 0); }
  return out;
}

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
const idleFor = (ms) => { const m = Math.max(1, Math.round(ms / 60_000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`; };
const runFor = (r, at) => (r.started && at ? idleFor(Math.max(0, at - r.started)) : "");
const valueOf = (parts) => { const v = parts.filter(Boolean).join(" · "); return v ? { value: v } : {}; };
export function glanceRows(last, history = new Map()) {
  if (!last.rows.length) return [{ label: "None running", ...(last.stale ? { value: "stale" } : {}) }];
  const rows = []; // no summary line (operator, 2026-12-13): the rows say it
  // Most recently active first, the same order as the Activity page.
  const recent = [...last.rows].sort((a, b) => (b.lastActive || b.started || 0) - (a.lastActive || a.started || 0));
  for (const r of recent) {
    rows.push({
      label: r.project + (r.worktree ? ` · ${r.worktree.short}` : ""), // a worktree gets its short id so sibling seats differ
      icon: r.tool, // claude, codex, gemini, grok or minimax: drawn as Minion's provider icon, not named
      status: r.state, // drawn as a pulse (working) or Zzz (idle); the value is only how long idle, sub-agents and staleness
      ...valueOf([r.state === "idle" && r.idleMs !== null ? idleFor(r.idleMs) : "", r.children.length ? `${r.children.length} sub` : "", last.stale ? "stale" : ""]),
      ...(r.state === "working" ? { level: "ok" } : {}),
      card: {
        sparkLabel: "Activity, every 5 minutes",
        spark: history.get(r.pid) ?? [],
        lines: [
          ["Login", r.matched ? r.login : "unknown"],
          ["Model", r.matched ? r.model : "unknown"],
          ["Running", runFor(r, last.at)],
          ...(r.worktree ? [["Worktree", r.worktree.name]] : []),
          ["Folder", r.cwd],
          ...(r.children.length ? [["Sub-agents", String(r.children.length)]] : []),
        ].map(([label, value]) => ({ label, value })),
      },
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

  // Activity per agent as a timeline (operator, 2026-12-13): one bar per 5-minute slot, the slot's average of each round's sample
  // (CPU, at least 15 while working, 0 idle), the last 24 slots (2 h), from the slot the agent started in. A slot with no round is 0.
  const history = new Map(); // pid -> Map(slotStart -> {sum, n})
  const remember = (rows, t) => {
    const live = new Set();
    const slot = Math.floor(t / SLOT_MS) * SLOT_MS;
    for (const r of rows.flatMap((x) => [x, ...x.children])) {
      live.add(r.pid);
      const h = history.get(r.pid) ?? new Map();
      const e = h.get(slot) ?? { sum: 0, n: 0 };
      e.sum += r.state === "working" ? Math.max(15, Math.min(100, r.cpu)) : 0;
      e.n += 1;
      h.set(slot, e);
      for (const k of h.keys()) if (k <= slot - SLOTS * SLOT_MS) h.delete(k);
      history.set(r.pid, h);
    }
    for (const pid of history.keys()) if (!live.has(pid)) history.delete(pid);
  };
  const timelines = () => {
    const out = new Map();
    const at = last.at || now();
    const slot = Math.floor(at / SLOT_MS) * SLOT_MS;
    for (const r of last.rows.flatMap((x) => [x, ...x.children])) out.set(r.pid, timeline(history.get(r.pid), r.started, slot));
    return out;
  };

  // What the pages get: the last round plus each agent's 2 h timeline (pid -> at most 24 slots), which the Activity page draws.
  const snapshot = () => ({ ...last, timelines: Object.fromEntries(timelines()) });
  const publish = () => {
    minion.ui.post("rows", snapshot()).catch(() => {});
    minion.ui.setGlance({ rows: glanceRows(last, timelines()) }).catch(() => {});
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
      remember(rows, t);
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

  minion.handle("rows", snapshot);
  minion.handle("refresh", async () => { await round(); schedule(); return snapshot(); });
  // The Activity page asks for one agent's details, which live on the Agents topic (page.js reads #pid-<pid>).
  minion.handle("openAgent", async (pid) => { if (Number.isInteger(pid) && pid > 0) await minion.ui.openTopic({ topic: "agents", open: `pid-${pid}` }); return null; });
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
