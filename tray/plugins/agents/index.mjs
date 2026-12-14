// PLUG-2 (docs/specs/minion-plugins.md "Plugin: agents", AG1-AG7): what agent CLIs are running on this Mac. One `ps` and one `lsof` per round, matched
// to AI session logs by match.mjs, shown as two topics (Activity overview, Agents list) and a glance section. It only reads: the programs it may start are ps, lsof and tmux list-panes (AG1), and the
// host refuses anything else. Rounds never overlap (AG6).
// See also:
//   tray/plugins/agents/parse.mjs, match.mjs, logs.mjs - the pure parts. tray/plugins/agents/page.js - the page.
//   tray/plugins/shim.mjs - the `minion` object this factory is given.
import os from "node:os";
import { lsofArgv, parsePs, parseLsof, parseTmux, psArgv, tmuxArgv } from "./parse.mjs";
import { buildRows, findAgents, summary } from "./match.mjs";
import { logRoots } from "./logs.mjs";
import { scanEnded } from "./ended.mjs";

const FAST_MS = 10_000, SLOW_MS = 60_000, CMD_MS = 5_000;
const SLOT_MS = 5 * 60_000, SLOTS = 24, ENDED_EVERY_MS = 30_000;

export const projectKey = (r) => r.projectId ?? r.project;
// What the Activity page and the account card keep of a top-level agent: who it is, in the form that survives it ending.
const agentIdentity = (r) => ({ pid: r.pid, provider: r.provider, harness: r.harness, harnessName: r.harnessName, tmux: r.tmux ?? null, worktree: r.worktree?.short ?? null, started: r.started });
const windowStart = (at) => Math.floor(at / SLOT_MS) * SLOT_MS - (SLOTS - 1) * SLOT_MS;

// Active: the share of sampled rounds an agent was working, over the last 2 h. pid -> percent (null before any round).
export function dutyOf(history, at) {
  const from = windowStart(at), out = new Map();
  for (const [pid, h] of history) {
    let n = 0, w = 0;
    for (const [k, e] of h) if (k >= from) { n += e.n; w += e.w ?? 0; }
    out.set(pid, n ? Math.round((100 * w) / n) : null);
  }
  return out;
}

// The Activity page's projects: each with its active share (share of rounds with at least one agent working), the average number of agents
// working while it was active, and per agent its active share and, for each of the last 24 slots, the share of the slot it was working
// (null: not running or not sampled). Busiest project first.
export function projectActivity(rows, history, projHistory, at, meta = new Map()) {
  const from = windowStart(at), duty = dutyOf(history, at);
  const slotsOf = (h) => Array.from({ length: SLOTS }, (_, i) => { const e = h?.get(from + i * SLOT_MS); return e && e.n ? (e.w ?? 0) / e.n : null; });
  const out = [];
  for (const [key, ph] of projHistory) {
    let n = 0, any = 0, sum = 0;
    for (const [k, e] of ph.slots) if (k >= from) { n += e.n; any += e.any; sum += e.sum; }
    const live = new Map(rows.filter((r) => projectKey(r) === key).map((r) => [r.pid, { ...agentIdentity(r), state: r.state }]));
    for (const m of meta.values()) if (m.key === key && !live.has(m.pid)) live.set(m.pid, { ...m, state: "ended" });
    const agents = [...live.values()].sort((a, b) => a.started - b.started)
      .map(({ started, key: _key, ...a }) => ({ ...a, duty: duty.get(a.pid) ?? null, slots: slotsOf(history.get(a.pid)) }));
    out.push({ key: String(key), name: ph.name, duty: n ? Math.round((100 * any) / n) : 0, together: any ? Math.round((10 * sum) / any) / 10 : 0, agents });
  }
  return out.sort((a, b) => b.duty - a.duty || b.agents.length - a.agents.length);
}

// One agent's timeline: an average per 5-minute slot, oldest first, ending at the slot `slot` and starting at the latest of the agent's start,
// when Minion began watching (`since`: history is in memory, so a restart starts it again) and 24 slots back. A slot no round sampled is 0.
export function timeline(h, started, slot, since = 0) {
  const first = Math.max(slot - (SLOTS - 1) * SLOT_MS, Math.floor((started || slot) / SLOT_MS) * SLOT_MS, Math.floor(since / SLOT_MS) * SLOT_MS);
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
// What the Active figure covers: the last 2 h, or less when the agent started, or Minion began watching, more recently than that.
const dutySpan = (r, at, since = 0) => { const from = Math.max(r.started || 0, since); return from && at && at - from < SLOTS * SLOT_MS ? idleFor(at - from) : "2 h"; };
const runFor = (r, at) => (r.started && at ? idleFor(Math.max(0, at - r.started)) : "");
const tmuxText = (t) => `${t.session}:${t.window}.${t.pane}` + (t.windowName ? ` · ${t.windowName}` : "");
const valueOf =(parts) => { const v = parts.filter(Boolean).join(" · "); return v ? { value: v } : {}; };
export function glanceRows(last, history = new Map(), duty = new Map(), since = 0) {
  if (!last.rows.length) return [{ label: "None running", ...(last.stale ? { value: "stale" } : {}) }];
  const rows = []; // no summary line (operator, 2026-12-13): the rows say it
  // Most recently active first, the same order as the Activity page.
  const recent = [...last.rows].sort((a, b) => (b.lastActive || b.started || 0) - (a.lastActive || a.started || 0));
  for (const r of recent) {
    rows.push({
      label: r.project + (r.worktree ? ` · ${r.worktree.short}` : ""), // a worktree gets its short id so sibling seats differ
      ...(r.provider ? { icon: r.provider } : {}), // claude, codex, gemini, grok or minimax: drawn as Minion's provider icon, not named; none when the provider is unknown
      status: r.state, // drawn as a pulse (working) or Zzz (idle); the value is only how long idle, sub-agents and staleness
      ...valueOf([r.state === "idle" && r.idleMs !== null ? idleFor(r.idleMs) : "", r.children.length ? `${r.children.length} sub` : "", last.stale ? "stale" : ""]),
      ...(r.state === "working" ? { level: "ok" } : {}),
      card: {
        sparkLabel: "Activity, every 5 minutes",
        spark: history.get(r.pid) ?? [],
        lines: [
          ["Harness", r.harnessName],
          ...(r.tmux ? [["tmux", tmuxText(r.tmux)]] : []),
          ["Account", !r.matched ? "unknown" : r.accountId ? r.account : `Other CLI login (${r.login})`],
          ["Model", r.matched ? r.model : "unknown"],
          ["Running", runFor(r, last.at)],
          ...(duty.get(r.pid) != null ? [["Active", `${duty.get(r.pid)}% of the last ${dutySpan(r, last.at, since)}`]] : []),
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

// account id -> its agents' popover rows without their hover card (the card is the account's own). Agents with no account id are left out.
export function accountRows(rows, glance) {
  const out = new Map();
  for (const r of rows) {
    if (!r.accountId) continue;
    const row = glance.find((x) => x.open === `pid-${r.pid}`);
    if (!row) continue;
    const { card, ...plain } = row;
    out.set(r.accountId, [...(out.get(r.accountId) ?? []), plain]);
  }
  return out;
}

export function createAgents(minion, deps = {}) {
  const { now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, run = (c, a) => runOnce(minion, c, a, setTimer, clearTimer), uid = process.getuid?.() ?? 0, home = os.homedir(), rootsOf = logRoots } = deps;
  let pageOpen = false, glanceOpen = false, asleep = false, stopped = false;
  let inFlight = null, timer = null;
  let last = { rows: [], at: 0, stale: false, error: "", counts: { working: 0, idle: 0 }, ended: [] };
  const tailCache = new Map(); // ended AI sessions: log path -> {mtime, info}
  let endedAt = -Infinity;

  // Activity per agent as a timeline (operator, 2026-12-13): one bar per 5-minute slot, the slot's average of each round's sample
  // (CPU, at least 15 while working, 0 idle), the last 24 slots (2 h), from the slot the agent started in. A slot with no round is 0.
  const history = new Map(); // pid -> Map(slotStart -> {sum, n, w})
  let since = 0; // the first round: history is in memory, so before this nothing is known (not idle)
  const meta = new Map(); // pid -> {pid, provider, worktree, key, started}: top-level agents, kept while they have slots
  const projHistory = new Map(); // project key -> {name, slots: Map(slotStart -> {n, any, sum})}
  const remember = (rows, t) => {
    if (!since) since = t;
    const live = new Set();
    const slot = Math.floor(t / SLOT_MS) * SLOT_MS;
    for (const r of rows.flatMap((x) => [x, ...x.children])) {
      live.add(r.pid);
      const h = history.get(r.pid) ?? new Map();
      const e = h.get(slot) ?? { sum: 0, n: 0, w: 0 };
      e.sum += r.state === "working" ? Math.max(15, Math.min(100, r.cpu)) : 0;
      e.n += 1;
      e.w += r.state === "working" ? 1 : 0; // rounds it was working: its active share
      h.set(slot, e);
      history.set(r.pid, h);
      if (!r.parent) meta.set(r.pid, { ...agentIdentity(r), key: projectKey(r) });
    }
    // An agent that ended keeps its slots (and its place in its project's chart) until they age out of the 2 h window.
    for (const [pid, h] of history) { for (const k of h.keys()) if (k <= slot - SLOTS * SLOT_MS) h.delete(k); if (!h.size && !live.has(pid)) { history.delete(pid); meta.delete(pid); } }
    // Per project, per slot: rounds, rounds with at least one of its agents working, and agents working summed over rounds. Top-level agents
    // only: a sub-agent's work is its parent's. Kept after a project's agents end, until it ages out of the 2 h window.
    const byProject = new Map();
    for (const r of rows) { const g = byProject.get(projectKey(r)) ?? { name: r.project, working: 0 }; if (r.state === "working") g.working += 1; byProject.set(projectKey(r), g); }
    for (const [key, g] of byProject) {
      const h = projHistory.get(key) ?? { name: g.name, slots: new Map() };
      h.name = g.name;
      const e = h.slots.get(slot) ?? { n: 0, any: 0, sum: 0 };
      e.n += 1; e.sum += g.working; if (g.working) e.any += 1;
      h.slots.set(slot, e);
      projHistory.set(key, h);
    }
    for (const [key, h] of projHistory) { for (const k of h.slots.keys()) if (k <= slot - SLOTS * SLOT_MS) h.slots.delete(k); if (!h.slots.size) projHistory.delete(key); }
  };
  const timelines = () => {
    const out = new Map();
    const at = last.at || now();
    const slot = Math.floor(at / SLOT_MS) * SLOT_MS;
    for (const r of last.rows.flatMap((x) => [x, ...x.children])) out.set(r.pid, timeline(history.get(r.pid), r.started, slot, since));
    return out;
  };

  // What the pages get: the last round plus each agent's 2 h timeline (pid -> at most 24 slots), which the Activity page draws.
  const snapshot = () => ({ ...last, since, timelines: Object.fromEntries(timelines()), projects: projectActivity(last.rows, history, projHistory, last.at || now(), meta) });
  // The Usage hover card's account.card slot (docs/specs/minion-modules.md): this account's agents, working or idle, each opening its
  // details. Only agents whose AI session log folder belongs to exactly one account; a subject no longer shown is cleared.
  let filledIds = new Set();
  const fillAccounts = (glance) => {
    const byAccount = accountRows(last.rows, glance);
    for (const [id, rows] of byAccount) minion.ui.fill("account.card", id, rows).catch(() => {});
    for (const id of filledIds) if (!byAccount.has(id)) minion.ui.fill("account.card", id, []).catch(() => {});
    filledIds = new Set(byAccount.keys());
  };
  const publish = () => {
    minion.ui.post("rows", snapshot()).catch(() => {});
    const glance = glanceRows(last, timelines(), dutyOf(history, last.at || now()), since);
    minion.ui.setGlance({ rows: glance }).catch(() => {});
    fillAccounts(glance);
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
      // tmux is optional: not installed, no server running, not consented, or slow all give no panes, never a failed round.
      const tmux = pids.length ? parseTmux((await run("tmux", tmuxArgv()).catch(() => ({ out: "" }))).out) : new Map();
      const [projects, accounts] = await Promise.all([minion.projects.list().catch(() => []), minion.accounts.list().catch(() => [])]);
      const t = now();
      const rows = buildRows(procs, cwds, {
        now: t, home, projects, tmux, roots: rootsOf({ home, accounts }),
        workingMs: (Number(prefs.workingSeconds) || 30) * 1000, cpuPercent: Number(prefs.cpuPercent) || 5, showNested: prefs.showNested !== false,
      });
      // Ended AI sessions: a directory scan at most every 30 s, since rounds run every 10 s while a page is open.
      let ended = last.ended;
      if (t - endedAt >= ENDED_EVERY_MS) {
        endedAt = t;
        const owned = new Set(rows.flatMap((r) => [r, ...r.children]).map((r) => r.aiSession).filter(Boolean));
        ended = scanEnded({ roots: rootsOf({ home, accounts }), now: t, exclude: owned, cache: tailCache, projects, home });
      }
      last = { rows, at: t, stale: false, error: "", counts: summary(rows), ended };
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
