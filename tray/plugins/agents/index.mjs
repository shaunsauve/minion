// PLUG-2 (docs/specs/minion-plugins.md "Plugin: agents", AG1-AG7): what agent CLIs are running on this Mac. Shipped, it is a view of the host's one
// working-now round (docs/specs/minion-live.md; tray/live.mjs runs probe.mjs and sends the rows as `live`). One `ps` and one `lsof` per round, matched
// to AI session logs by match.mjs, shown as two topics (Activity overview, Agents list) and a glance section. It only reads: the programs it may start are ps, lsof and tmux list-panes (AG1), and the
// host refuses anything else. Rounds never overlap (AG6).
// See also:
//   tray/plugins/agents/parse.mjs, match.mjs, logs.mjs - the pure parts. tray/plugins/agents/page.js - the page.
//   tray/plugins/shim.mjs - the `minion` object this factory is given.
import os from "node:os";
import { probeAgents } from "./probe.mjs";
import { logRoots } from "./logs.mjs";
import { scanEnded } from "./ended.mjs";
import { activityNow } from "./service.mjs";
import { SLOT_MS, agentIdOf, agentView, createHistory, dutyOf, groupRuns, isAgentId, overview, remember, restore, serialize, sinceOf, timeline } from "./history.mjs";
export { dutyOf, timeline };

const FAST_MS = 10_000, SLOW_MS = 60_000, CMD_MS = 5_000;
const SLOTS = 24, ENDED_EVERY_MS = 30_000;
const ENDED_SHOWN_MS = 24 * 3_600_000, PROJECT_ROWS = 10, GLANCE_MAX = 15;

export { projectKey } from "./history.mjs";
const SAVE_EVERY_MS = 60_000;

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
const tmuxText = (t) => `${t.session}:${t.window}.${t.pane}` + (t.windowName && t.windowName !== t.session ? ` · ${t.windowName}` : ""); // the window name only when it says something the session name does not
const valueOf = (parts) => { const v = parts.filter(Boolean).join(" · "); return v ? { value: v } : {}; };
const runningText = (g) => (g.runs.length > 1 ? `${g.runs.length} running` : "");
// "(n)" on the popover row (operator, 2026-12-15): how many sub-agents are active now, in-process ones writing and child processes; nothing at 0.
const subCount = (g) => g.runs.reduce((n, r) => n + r.children.length + (r.subagents?.length ?? 0), 0);
// "2 working · MiniMax-M4 ×2": the in-process sub-agents writing now, by model, then any child-process agents.
const subText = (g) => {
  const models = g.runs.flatMap((r) => r.subagents ?? []), kids = g.runs.reduce((n, r) => n + r.children.length, 0);
  const by = new Map();
  for (const m of models) by.set(m, (by.get(m) ?? 0) + 1);
  const parts = [];
  if (models.length) parts.push(`${models.length} working · ${[...by].map(([m, n]) => n > 1 ? `${m} ×${n}` : m).join(", ")}`);
  if (kids) parts.push(`${kids} process${kids === 1 ? "" : "es"}`);
  return parts.join("; ");
};
const emptyGlance = (last) => [{ label: "None running", ...(last.stale ? { value: "stale" } : {}) }];
// Working first, longest-working on top; then idle, most recently active. Ties keep a stable order by agent id.
function glanceGroups(last, workingSince) {
  const streak = (g) => workingSince.get(g.aid) ?? Infinity;
  return groupRuns(last.rows).sort((a, b) =>
    a.state === "working" && b.state === "working" ? streak(a) - streak(b) || String(a.aid).localeCompare(String(b.aid))
      : a.state === "working" ? -1 : b.state === "working" ? 1
        : (b.lastActive || b.rep.started || 0) - (a.lastActive || a.rep.started || 0) || String(a.aid).localeCompare(String(b.aid)));
}
function renderGlance(last, groups, history, duty, since, workingSince) {
  const rows = []; // no summary line (operator, 2026-12-13): the rows say it
  for (const g of groups) {
    const r = g.rep, subs = subCount(g);
    rows.push({
      label: r.project + (r.worktree ? ` · ${r.worktree.short}` : ""), // a worktree gets its short id so sibling seats differ
      ...(r.provider ? { icon: r.provider } : {}), // claude, codex, gemini, grok or minimax: drawn as Minion's provider icon, not named; none when the provider is unknown
      ...(r.accountId ? { account: r.accountId } : {}), // the account it runs as (log folder belongs to exactly one): main draws that account's usage at the bottom of the card
      status: g.state, // drawn as a pulse (working) or Zzz (idle); the value is only how long idle, runs, sub-agents and staleness
      ...valueOf([g.state === "idle" && g.idleMs !== null ? idleFor(g.idleMs) : "", runningText(g), last.stale ? "stale" : ""]),
      ...(g.state === "working" ? { level: "ok" } : {}),
      card: {
        sparkLabel: "Activity",
        spark: history.get(g.aid) ?? [],
        lines: [
          ["Harness", r.harnessName],
          ...(r.tmux ? [["tmux", tmuxText(r.tmux)]] : []),
          ["Account", !r.matched ? "unknown" : r.account],
          ["Model", r.matched ? r.model : "unknown"],
          ["Running", runFor(r, last.at)],
          // How long it has been working without a break, apart from the duty cycle (operator 2026-12-16: "Active: <last x minutes/hours>").
          ...(g.state === "working" && workingSince.has(g.aid) ? [["Active", idleFor(Math.max(0, (last.at || 0) - workingSince.get(g.aid)))]] : []),
          ...(duty.get(g.aid) != null ? [["Duty cycle", `${duty.get(g.aid)}% over the last ${dutySpan(r, last.at, since)}`]] : []),
          ...(r.worktree ? [["Worktree", r.worktree.name]] : []),
          ["Folder", r.cwd],
          ...(subs ? [["Sub-agents", subText(g)]] : []),
        ].map(([label, value]) => ({ label, value })),
      },
      open: g.aid,
    });
  }
  return rows;
}
// Unfiltered live list for account.card fills: hide/cap is glance-only (T-GLANCE-IDLE).
function glanceRowsLive(last, history = new Map(), duty = new Map(), since = 0, workingSince = new Map()) {
  if (!last.rows.length) return emptyGlance(last);
  return renderGlance(last, glanceGroups(last, workingSince), history, duty, since, workingSince);
}
// `history`/`duty`: agent id -> its timeline / duty cycle. One row per agent (harness + place), not per process: a restarted or doubled agent is one row.
export function glanceRows(last, history = new Map(), duty = new Map(), since = 0, workingSince = new Map()) {
  if (!last.rows.length) return emptyGlance(last);
  // Idle longer than 24 h (ENDED_SHOWN_MS) is omitted; working and idleMs null stay. Then at most 15: working first, idle never displaces working.
  const shown = glanceGroups(last, workingSince).filter((g) => g.state === "working" || g.idleMs == null || g.idleMs <= ENDED_SHOWN_MS);
  if (!shown.length) return emptyGlance(last);
  return renderGlance(last, shown.slice(0, GLANCE_MAX), history, duty, since, workingSince);
}

// account id -> its agents' popover rows without their hover card (the card is the account's own). Agents with no account id (on their newest run) are left out.
export function accountRows(rows, glance) {
  const out = new Map();
  for (const g of groupRuns(rows)) {
    if (!g.rep.accountId) continue;
    const row = glance.find((x) => x.open === g.aid);
    if (!row) continue;
    const { card, account, ...plain } = row;
    out.set(g.rep.accountId, [...(out.get(g.rep.accountId) ?? []), plain]);
  }
  return out;
}

// The project.page slot (docs/specs/minion-modules.md): project id -> that project's agents, running ones first and then those that ended in the last
// 24 h (most recent first), at most 10. Only agents in a folder Minion lists as a project have an id to be shown under.
export function projectRows(last, hist, at) {
  const out = new Map(), add = (id, row) => out.set(id, [...(out.get(id) ?? []), row]);
  const label = (worktree, r) => worktree ?? r.harnessName ?? r.provider ?? "agent";
  const groups = groupRuns(last.rows);
  for (const g of groups) {
    const r = g.rep;
    if (!r.projectId) continue;
    add(r.projectId, {
      label: label(r.worktree?.short, r), ...(r.provider ? { icon: r.provider } : {}), status: g.state,
      value: (g.state === "working" ? "working" : g.idleMs === null ? "idle" : `idle ${idleFor(g.idleMs)}`) + (g.runs.length > 1 ? ` · ${runningText(g)}` : ""), open: g.aid,
    });
  }
  const live = new Set(groups.map((g) => g.aid));
  const gone = [...hist.agents].filter(([k, a]) => !live.has(k) && a.id.projectId && a.id.ended != null && at - a.id.ended <= ENDED_SHOWN_MS).sort((x, y) => y[1].id.ended - x[1].id.ended);
  for (const [k, a] of gone) add(String(a.id.projectId), { label: label(a.id.worktree, a.id), ...(a.id.provider ? { icon: a.id.provider } : {}), value: "ended", open: k });
  for (const [id, rows] of out) out.set(id, rows.slice(0, PROJECT_ROWS));
  return out;
}

// The old page hashes name a process: `#pid-<pid>` (a glance row) and `#agent-<pid>-<started>` (a project row). The agent a live run of that process (or one of its
// sub-agents) belongs to is the page to show; null when that process is gone. `#a-<hex>` is its own id.
export function resolveHash(hash, rows) {
  const h = String(hash ?? "");
  if (/^#a-[0-9a-f]{12}$/.test(h)) return h.slice(1);
  const m = /^#pid-(\d+)$/.exec(h) ?? /^#agent-(\d+)-\d+$/.exec(h);
  if (!m) return null;
  const pid = Number(m[1]);
  const top = rows.find((r) => r.pid === pid || r.children.some((c) => c.pid === pid));
  return top ? agentIdOf(top) : null;
}

// The Agents page's list: one entry per agent with a live run (its runs are the rows, sub-agents inside them).
export const listAgents = (rows) => groupRuns(rows).map((g) => ({ aid: g.aid, state: g.state, idleMs: g.idleMs, running: g.runs.length, runs: g.runs }));
// Recently ended: agents with no live run whose last run ended in the last 24 h, newest first. `ended` (ended.mjs, Claude Code logs) adds the class and the
// resume command when the agent's last run owned that AI session; otherwise the class is "ended".
export function endedAgents(rows, hist, ended, at) {
  const live = new Set(rows.map(agentIdOf));
  // An agent started in the same place (folder or worktree) after this one ended, under any harness, is that work running again: the ended
  // entry goes (operator 2026-12-16: "remove recently ended items that are running again"). One that was already running beside it does not.
  const again = new Map();
  for (const r of rows) if (r.place) again.set(r.place, Math.max(again.get(r.place) ?? 0, r.started || 0));
  const bySession = new Map((ended ?? []).map((e) => [e.aiSession, e]));
  return [...hist.agents].filter(([k, a]) => !live.has(k) && !(a.id.place && (again.get(a.id.place) ?? 0) >= a.id.ended) && a.id.ended != null && at - a.id.ended <= ENDED_SHOWN_MS)
    .sort((x, y) => y[1].id.ended - x[1].id.ended).slice(0, 30)
    .map(([k, a]) => {
      const e = bySession.get(a.runs[0]?.aiSession);
      return { aid: k, provider: a.id.provider, project: a.id.project, worktree: a.id.worktree, endedAt: a.id.ended, class: e?.class ?? "ended", resume: e?.resume ?? null };
    });
}

export function createAgents(minion, deps = {}) {
  const { source = "local", now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, run = (c, a) => runOnce(minion, c, a, setTimer, clearTimer), uid = process.getuid?.() ?? 0, home = os.homedir(), rootsOf = logRoots } = deps;
  const host = source === "host";
  let pageOpen = false, glanceOpen = false, asleep = false, stopped = false;
  let inFlight = null, timer = null;
  let last = { rows: [], at: 0, stale: false, error: "", counts: { working: 0, idle: 0 }, ended: [] };
  const tailCache = new Map(); // ended AI sessions: log path -> {mtime, info}
  let endedAt = -Infinity;

  // History (history.mjs): per 5-minute slot for 7 days, per agent, project and overall; kept in minion.store so a restart does not wipe it.
  // Unsampled time (Minion not running, Mac asleep) has no slot: it is unknown, never idle.
  const hist = createHistory();
  let savedAt = -Infinity, loaded = null;
  const load = () => (loaded ??= (async () => {
    try { restore(hist, await minion.store?.get("history"), now()); } catch { /* a store that cannot be read is no history, not a failed round */ }
  })());
  const save = async (t) => {
    savedAt = t;
    try { await minion.store?.set("history", serialize(hist, t)); } catch { /* the next minute tries again */ }
  };
  const sinceNow = () => sinceOf(hist);
  const groups = () => groupRuns(last.rows);
  const dutyNow = () => dutyOf(new Map(groups().filter((g) => hist.agents.has(g.aid)).map((g) => [g.aid, hist.agents.get(g.aid).slots])), last.at || now());
  // The popover's spark is host-drawn numbers: an unsampled slot is 0 there. It starts at the agent's oldest run, so a restart continues the same series.
  const timelines = () => {
    const out = new Map();
    const slot = Math.floor((last.at || now()) / SLOT_MS) * SLOT_MS;
    for (const g of groups()) {
      const a = hist.agents.get(g.aid);
      out.set(g.aid, timeline(a?.slots, Math.min(...g.runs.map((r) => r.started || slot), ...(a?.runs ?? []).map((r) => r.started || slot)), slot, sinceNow()).map((v) => v ?? 0));
    }
    return out;
  };
  const states = () => new Map(groups().map((g) => [g.aid, g.state]));

  // What the pages get on every round: the agents (one per harness + place, with their live runs), counts and recently ended agents. The overview and agent
  // breakdowns are asked for (handlers below).
  const snapshot = () => {
    const { rows, ended, ...rest } = last;
    const g = groups();
    return { ...rest, agents: listAgents(rows).map((a) => (workingSince.has(a.aid) ? { ...a, activeSince: workingSince.get(a.aid) } : a)), counts: { working: g.filter((x) => x.state === "working").length, idle: g.filter((x) => x.state !== "working").length }, ended: endedAgents(rows, hist, ended, last.at || now()), since: sinceNow() };
  };
  // The Usage hover card's account.card slot (docs/specs/minion-modules.md): this account's agents, working or idle, each opening its
  // details. Only agents whose AI session log folder belongs to exactly one account; a subject no longer shown is cleared.
  let filledIds = new Set();
  const fillAccounts = (glance) => {
    const byAccount = accountRows(last.rows, glance);
    for (const [id, rows] of byAccount) minion.ui.fill("account.card", id, rows).catch(() => {});
    for (const id of filledIds) if (!byAccount.has(id)) minion.ui.fill("account.card", id, []).catch(() => {});
    filledIds = new Set(byAccount.keys());
  };
  let filledProjects = new Set();
  const fillProjects = () => {
    const byProject = projectRows(last, hist, last.at || now());
    for (const [id, rows] of byProject) minion.ui.fill("project.page", id, rows).catch(() => {});
    for (const id of filledProjects) if (!byProject.has(id)) minion.ui.fill("project.page", id, []).catch(() => {});
    filledProjects = new Set(byProject.keys());
  };
  // When each agent's current working streak began (agent id -> ms); cleared when it goes idle or ends.
  const workingSince = new Map();
  const markStreaks = () => {
    const live = new Set();
    for (const g of groupRuns(last.rows)) {
      if (g.state !== "working") continue;
      live.add(g.aid);
      if (!workingSince.has(g.aid)) workingSince.set(g.aid, last.at || now());
    }
    for (const k of [...workingSince.keys()]) if (!live.has(k)) workingSince.delete(k);
  };
  const publish = () => {
    markStreaks(); // before the snapshot, so its activeSince is this round's
    minion.ui.post("rows", snapshot()).catch(() => {});
    const history = timelines(), duty = dutyNow(), since = sinceNow();
    minion.ui.setGlance({ rows: glanceRows(last, history, duty, since, workingSince) }).catch(() => {});
    fillAccounts(glanceRowsLive(last, history, duty, since, workingSince));
    fillProjects();
  };

  // What every round does after the probe: ended AI sessions, history, the snapshot. `rows` are probe.mjs's (the host's in host mode).
  async function ingest(rows, t, lists = null) {
    const [projects, accounts] = lists ?? await Promise.all([minion.projects.list().catch(() => []), minion.accounts.list().catch(() => [])]);
    // Ended AI sessions: a directory scan at most every 30 s, since rounds run every 10 s while a page is open.
    let ended = last.ended;
    if (t - endedAt >= ENDED_EVERY_MS) {
      endedAt = t;
      const owned = new Set(rows.flatMap((r) => [r, ...r.children]).map((r) => r.aiSession).filter(Boolean));
      ended = scanEnded({ roots: rootsOf({ home, accounts }), now: t, exclude: owned, cache: tailCache, projects, home });
    }
    last = { rows: rows.map((r) => ({ ...r, aid: agentIdOf(r) })), at: t, stale: false, error: "", counts: { working: 0, idle: 0 }, ended };
    await load();
    remember(hist, last.rows, t);
    if (t - savedAt >= SAVE_EVERY_MS) save(t);
  }
  const fail = (e) => { last = { ...last, stale: true, error: String(e?.message ?? e).slice(0, 120) }; }; // AG2: the last list stays, marked "as of"
  async function doRound() {
    try {
      const prefs = await minion.prefs.get().catch(() => ({}));
      const [projects, accounts] = await Promise.all([minion.projects.list().catch(() => []), minion.accounts.list().catch(() => [])]);
      let t = 0;
      const rows = await probeAgents({ run, uid, home, now: () => (t = now()), accounts, projects, prefs, rootsOf });
      await ingest(rows, t, [projects, accounts]);
    } catch (e) { fail(e); }
    publish();
  }
  // Host mode (docs/specs/minion-live.md): the host's one working-now round (tray/live.mjs) arrives as `live`; this plugin is a view of it and runs
  // no program or timer of its own, so a row is working iff the host's list has it. An unknown round (probe failed, Mac asleep) is stale, never idle.
  async function fromHost(s) {
    try {
      if (s?.status !== "ok" || !Array.isArray(s.rows)) throw new Error(s?.error || "not sampled");
      await ingest(s.rows, Number(s.at) || now());
    } catch (e) { fail(e); }
    publish();
  }
  let hostQueue = Promise.resolve();
  const round = () => (host ? hostQueue : (inFlight ??= doRound().finally(() => { inFlight = null; })));

  function schedule() {
    clearTimer(timer);
    timer = null;
    if (host || stopped || asleep) return;
    timer = setTimer(async () => { await round(); schedule(); }, pageOpen || glanceOpen ? FAST_MS : SLOW_MS);
  }
  const wake = async () => { asleep = false; if (host) return; await round(); schedule(); };
  // Rounds never overlap (AG6): each host round is taken after the one before it.
  minion.on("live", (s) => (hostQueue = hostQueue.then(() => fromHost(s))));

  minion.handle("rows", snapshot);
  minion.handle("refresh", async () => { await round(); schedule(); return snapshot(); });
  // The Activity page opens one agent's page on the Agents topic (the hidden `agent` topic, agent.js reads #a-<hex>). `key` is the agent's id.
  minion.handle("openAgent", async (key) => { if (isAgentId(key)) await minion.ui.openTopic({ topic: "agent", open: String(key) }); return null; });
  // Activity's "All agents ›", "All projects ›" and a project row: the owning topic, as Usage's links do. A project id is the core's, checked by the host.
  minion.handle("openAgents", async () => { await minion.ui.openTopic({ topic: "agents" }); return null; });
  minion.handle("openProjects", async () => { await minion.ui.openProject(null); return null; });
  minion.handle("openProject", async (id) => { if (typeof id === "string" && id) await minion.ui.openProject(id); return null; });
  minion.handle("resolve", async (a) => resolveHash(a?.hash, last.rows));
  const rangeOf = (a) => (a?.range === "7d" || a?.range === "2h" ? a.range : "24h");
  minion.handle("overview", async (a) => {
    await load();
    return {
      ...overview(hist, { range: rangeOf(a), by: a?.by === "harness" ? "harness" : "project", states: states(), at: last.at || now() }),
      now: (() => { const c = snapshot().counts; return { working: c.working, running: c.working + c.idle }; })(),
      cutShort: last.ended.filter((e) => e.class === "cut short").length, // the last 24 h: all that ended.mjs reads
    };
  });
  // `key` is an agent id (a-<hex>); the old page hashes #pid-<pid> / #agent-<pid>-<started> are resolved by the `resolve` handler below.
  minion.handle("agent", async (a) => { await load(); return { ...agentView(hist, { key: String(a?.key), range: rangeOf(a), at: last.at || now() }), at: last.at || now() }; });
  // docs/specs/minion-companion.md: the stripped answer another plugin may ask for (service.mjs). Before the first round it runs one, within the caller's 2 s.
  minion.services?.answer("activity.now", async () => { await load(); if (!last.at) await round(); return activityNow({ last, hist, now: now() }); });
  minion.on("start", wake);
  minion.on("pageOpen", () => { pageOpen = true; wake(); });
  minion.on("pageClose", () => { pageOpen = false; schedule(); });
  minion.on("glanceOpen", () => { glanceOpen = true; wake(); });
  minion.on("glanceClose", () => { glanceOpen = false; schedule(); });
  minion.on("sleep", () => { asleep = true; clearTimer(timer); timer = null; });
  minion.on("wake", wake);
  minion.on("stop", async () => { stopped = true; clearTimer(timer); await load(); await save(now()); });
  return { round, state: () => last, history: () => hist };
}

// Shipped: fed by the host's one list (tray/live.mjs). The local rounds remain for a fake `minion` with a stubbed `run` (this folder's tests).
export default async function (minion) { createAgents(minion, { source: "host" }); }
