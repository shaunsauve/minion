// ACT-OV: the Activity plugin's history, as pure functions over one plain object, so a restart can keep it and the pages can be fed from it.
// Everything is kept per 5-minute slot for 7 days: per agent {sum, n, w} (CPU-ish sample sum, rounds, rounds working), per project {n, any, sum} (rounds,
// rounds with at least one agent working, agents working summed over rounds) and overall {n, any, sum, peak}. A slot nothing sampled has no entry: it is
// unknown (Minion not running, Mac asleep), never idle, and every view here draws it as a gap.
// See also:
//   tray/plugins/agents/index.mjs - the rounds that call remember(), the store that holds serialize()/restore(), and the handlers that call overview()/agentView().
//   tray/plugins/agents/activity.js, page.js - the pages that draw what overview() and agentView() return.

import crypto from "node:crypto";

export const SLOT_MS = 5 * 60_000;
export const RETAIN_MS = 7 * 24 * 3_600_000;
export const MAX_AGENTS = 150; // persisted agents (harness + place); the oldest ended ones go first
export const MAX_RUNS = 20; // runs kept per agent (the page shows 10)
const HOUR = 3_600_000;

// AG-PLACE (operator, 2026-12-14): an agent is its harness + its place, so it survives its process ending and a restart. `a-` + 12 hex of
// sha256(<harness> NUL <place>) is its public id (open ids, page hashes, the history map key); it fits [A-Za-z0-9_.:-]{1,64}.
export const agentId = (harness, place) => "a-" + crypto.createHash("sha256").update(`${harness}\0${place}`).digest("hex").slice(0, 12);
export const isAgentId = (s) => /^a-[0-9a-f]{12}$/.test(String(s));
// A row's agent id: set by the round (r.aid), else derived from its harness and place; a row with no place falls back to its folder, then its pid.
export const agentIdOf = (r) => r.aid ?? agentId(r.harness ?? r.provider ?? "", r.place ?? r.cwd ?? `pid:${r.pid}`);
// An OS may reuse a pid; the start time (to the second, as ps prints it) tells the runs apart.
export const runKey = (pid, started) => `${pid}@${started || 0}`;
export const projectKey = (r) => r.projectId ?? r.project;
export const createHistory = () => ({ agents: new Map(), projects: new Map(), total: new Map() });

// Who an agent is, in the form that survives it ending (taken from its newest run).
export const identity = (r, aid = agentIdOf(r)) => ({
  aid, pid: r.pid, provider: r.provider ?? null, harness: r.harness ?? null, harnessName: r.harnessName ?? null, tmux: r.tmux ?? null,
  worktree: r.worktree?.short ?? null, place: r.place ?? null, started: r.started || 0, project: r.project ?? "", projectId: r.projectId ?? null, projectKey: String(projectKey(r) ?? ""),
});

// The top-level rows (one per process) grouped by agent: [{aid, runs (newest first), rep (the newest), state, idleMs, lastActive}], in row order.
// An agent works when any run works; unknown when every run is; otherwise it is idle for the least idle time of its runs.
export function groupRuns(rows) {
  const by = new Map();
  for (const r of rows) { const k = agentIdOf(r); by.set(k, [...(by.get(k) ?? []), r]); }
  const newest = (x, y) => (y.started || 0) - (x.started || 0) || y.pid - x.pid;
  const out = [];
  for (const [aid, runs] of by) {
    runs.sort(newest);
    const idle = runs.map((r) => r.idleMs).filter((x) => x != null);
    out.push({
      // "unknown" (the host's round did not run: index.mjs fail) is neither: drawn as a gap, never as idle (A321).
      aid, runs, rep: runs[0], state: runs.some((r) => r.state === "working") ? "working" : runs.every((r) => r.state === "unknown") ? "unknown" : "idle",
      idleMs: runs.some((r) => r.state === "working") ? 0 : runs.every((r) => r.state === "unknown") ? null : idle.length ? Math.min(...idle) : null,
      lastActive: Math.max(0, ...runs.map((r) => r.lastActive || 0)),
    });
  }
  return out; // in the order each agent first appears: rows arrive newest first, so each agent sits at its newest run
}

// A row delegating to MiniMax: at least one of its working in-process sub-agents runs a model named MiniMax-* (match.mjs lists the models of the working ones).
export const delegated = (r) => (r.subagents ?? []).some((m) => /^minimax-/i.test(String(m)));
const slotOf = (t) => Math.floor(t / SLOT_MS) * SLOT_MS;
const cutoffOf = (t) => slotOf(t) - RETAIN_MS;

// One round's rows (top-level processes; sub-agents stay on their run's row and are not remembered) at time t.
export function remember(h, rows, t) {
  const slot = slotOf(t), groups = groupRuns(rows), live = new Set();
  for (const g of groups) {
    live.add(g.aid);
    const a = h.agents.get(g.aid) ?? { id: null, top: true, slots: new Map(), runs: [] };
    a.id = identity(g.rep, g.aid); // refreshed each round: a tmux pane or worktree can appear later
    const e = a.slots.get(slot) ?? { sum: 0, n: 0, w: 0, d: 0 };
    const working = g.state === "working";
    e.sum += working ? Math.max(15, Math.min(100, Math.max(...g.runs.map((r) => r.cpu ?? 0)))) : 0;
    e.n += 1;
    e.w += working ? 1 : 0;
    // DELEG (operator, 2026-12-15: "add time delegated to minimax to the activity history"): rounds this agent had a working sub-agent on a MiniMax model.
    e.d = (e.d ?? 0) + (g.runs.some((r) => delegated(r)) ? 1 : 0);
    a.slots.set(slot, e);
    const seen = new Set();
    for (const r of g.runs) {
      const k = runKey(r.pid, r.started);
      seen.add(k);
      const run = a.runs.find((x) => runKey(x.pid, x.started) === k);
      if (run) { run.ended = null; run.aiSession = r.aiSession ?? run.aiSession ?? null; }
      else a.runs.push({ pid: r.pid, started: r.started || 0, ended: null, aiSession: r.aiSession ?? null });
    }
    for (const run of a.runs) if (run.ended == null && !seen.has(runKey(run.pid, run.started))) run.ended = t;
    a.runs.sort((x, y) => y.started - x.started || y.pid - x.pid);
    a.runs.length = Math.min(a.runs.length, MAX_RUNS);
    delete a.id.ended;
    h.agents.set(g.aid, a);
  }
  for (const [key, a] of h.agents) {
    if (live.has(key)) continue;
    for (const run of a.runs) if (run.ended == null) run.ended = t;
    if (a.id.ended == null) a.id.ended = t;
  }
  // Per project and overall, by agent (a restarted or doubled agent counts once).
  const by = new Map();
  let working = 0, deleg = 0;
  for (const g of groups) {
    const r = g.rep, g2 = by.get(projectKey(r)) ?? { name: r.project, working: 0, deleg: 0 };
    if (g.state === "working") { g2.working += 1; working += 1; }
    if (g.runs.some((x) => delegated(x))) { g2.deleg = 1; deleg = 1; }
    by.set(projectKey(r), g2);
  }
  for (const [key, g] of by) {
    const p = h.projects.get(key) ?? { name: g.name, slots: new Map() };
    p.name = g.name;
    const e = p.slots.get(slot) ?? { n: 0, any: 0, sum: 0, d: 0 };
    e.n += 1; e.sum += g.working; if (g.working) e.any += 1; e.d = (e.d ?? 0) + g.deleg;
    p.slots.set(slot, e);
    h.projects.set(key, p);
  }
  const e = h.total.get(slot) ?? { n: 0, any: 0, sum: 0, peak: 0, d: 0 };
  e.n += 1; e.sum += working; if (working) e.any += 1; e.d = (e.d ?? 0) + deleg; e.peak = Math.max(e.peak, working);
  h.total.set(slot, e);
  prune(h, t);
}

// Drop what is older than 7 days; keep at most MAX_AGENTS top-level agents (live ones first, then the most recently ended).
export function prune(h, t) {
  const cut = cutoffOf(t);
  for (const [k, a] of h.agents) { for (const s of a.slots.keys()) if (s < cut) a.slots.delete(s); a.runs = a.runs.filter((r) => r.ended == null || r.ended >= cut); if (!a.slots.size) h.agents.delete(k); }
  for (const [k, p] of h.projects) { for (const s of p.slots.keys()) if (s < cut) p.slots.delete(s); if (!p.slots.size) h.projects.delete(k); }
  for (const s of h.total.keys()) if (s < cut) h.total.delete(s);
  const tops = [...h.agents];
  if (tops.length > MAX_AGENTS) {
    tops.sort((x, y) => (y[1].id.ended ?? Infinity) - (x[1].id.ended ?? Infinity));
    for (const [k] of tops.slice(MAX_AGENTS)) h.agents.delete(k);
  }
}

// The oldest slot anything was sampled in, or 0 with no history: what the pages say history "covers since".
export const sinceOf = (h) => { let m = Infinity; for (const s of h.total.keys()) if (s < m) m = s; return m === Infinity ? 0 : m; };

// ---- persistence: arrays of numbers, slot numbers instead of times; v2 keys agents by `a-<hex>` and keeps their runs (v1 keyed them by pid@started) ----
export function serialize(h, t) {
  const slots = (m, f) => [...m].map(([s, e]) => [s / SLOT_MS, ...f(e)]);
  return {
    v: 2, savedAt: t,
    agents: [...h.agents].map(([k, a]) => ({ k, id: a.id, runs: a.runs, s: slots(a.slots, (e) => [Math.round(e.sum), e.n, e.w, e.d ?? 0]) })),
    projects: [...h.projects].map(([k, p]) => ({ k, name: p.name, s: slots(p.slots, (e) => [e.n, e.any, e.sum, e.d ?? 0]) })),
    total: slots(h.total, (e) => [e.n, e.any, e.sum, e.peak, e.d ?? 0]),
  };
}

// `n` numbers, plus an optional trailing delegated count (stored data from before 2026-12-15 has none).
const nums = (row, n) => Array.isArray(row) && (row.length === n || row.length === n + 1) && row.every((x) => Number.isFinite(x)) && row[0] > 0;
// Put a stored agent into `h` under `key`, merging with one already there (slots add; runs join by pid@started; the newer run's identity wins).
function mergeAgent(h, key, id, slots, runs) {
  const cur = h.agents.get(key);
  if (!cur) { h.agents.set(key, { id, top: true, slots, runs }); return; }
  for (const [s, e] of slots) { const c = cur.slots.get(s); if (c) { c.sum += e.sum; c.n += e.n; c.w += e.w; c.d = (c.d ?? 0) + (e.d ?? 0); } else cur.slots.set(s, e); }
  for (const r of runs) if (!cur.runs.some((x) => runKey(x.pid, x.started) === runKey(r.pid, r.started))) cur.runs.push(r);
  cur.runs.sort((x, y) => y.started - x.started || y.pid - x.pid);
  if ((id.started || 0) >= (cur.id.started || 0)) cur.id = { ...id, ended: Math.max(id.ended ?? 0, cur.id.ended ?? 0) || undefined };
}
// Fill `h` from a stored object; whatever is malformed or older than 7 days is skipped, so a damaged store gives less history, not a failed start.
// A v1 entry (keyed by process) is merged into its agent when its identity names the place; without one it is dropped.
export function restore(h, raw, t) {
  if (!raw || (raw.v !== 1 && raw.v !== 2)) return h;
  const cut = cutoffOf(t), savedAt = Number.isFinite(raw.savedAt) ? raw.savedAt : t;
  const fill = (rows, width, make) => { const m = new Map(); for (const r of Array.isArray(rows) ? rows : []) if (nums(r, width) && r[0] * SLOT_MS >= cut) m.set(r[0] * SLOT_MS, make(r)); return m; };
  for (const a of Array.isArray(raw.agents) ? raw.agents : []) {
    if (typeof a?.k !== "string" || !a.id || typeof a.id !== "object") continue;
    const slots = fill(a.s, 4, (r) => ({ sum: r[1], n: r[2], w: r[3], d: r[4] ?? 0 }));
    if (!slots.size) continue;
    let key = a.k, runs = [];
    if (raw.v === 1) {
      const place = a.id.place, harness = a.id.harness ?? a.id.provider;
      if (typeof place !== "string" || !place || typeof harness !== "string" || !harness) continue; // nothing to derive the place from
      key = agentId(harness, place);
      runs = [{ pid: Number(a.id.pid) || 0, started: Number(a.id.started) || 0, ended: a.id.ended ?? savedAt, aiSession: null }];
    } else {
      if (!isAgentId(key)) continue;
      runs = (Array.isArray(a.runs) ? a.runs : []).filter((r) => r && Number.isFinite(r.pid) && Number.isFinite(r.started))
        .map((r) => ({ pid: r.pid, started: r.started, ended: Number.isFinite(r.ended) ? r.ended : savedAt, aiSession: typeof r.aiSession === "string" ? r.aiSession.slice(0, 80) : null })); // not seen in a round yet: ended until a round finds it
    }
    mergeAgent(h, key, { ...a.id, aid: key, ended: a.id.ended ?? savedAt }, slots, runs);
  }
  for (const p of Array.isArray(raw.projects) ? raw.projects : []) {
    const slots = fill(p?.s, 4, (r) => ({ n: r[1], any: r[2], sum: r[3], d: r[4] ?? 0 }));
    if (typeof p?.k === "string" && slots.size) h.projects.set(p.k, { name: String(p.name ?? p.k), slots });
  }
  for (const [s, e] of fill(raw.total, 5, (r) => ({ n: r[1], any: r[2], sum: r[3], peak: r[4], d: r[5] ?? 0 }))) h.total.set(s, e);
  prune(h, t);
  return h;
}

// ---- views ----
// Active: an agent's share of sampled rounds working over the last 2 h. slotsByKey: key -> Map(slot -> {n, w}); null when no round sampled it.
export function dutyOf(slotsByKey, at) {
  const from = slotOf(at) - 23 * SLOT_MS, out = new Map();
  for (const [k, h] of slotsByKey) {
    let n = 0, w = 0;
    for (const [s, e] of h) if (s >= from) { n += e.n; w += e.w ?? 0; }
    out.set(k, n ? Math.round((100 * w) / n) : null);
  }
  return out;
}

// One agent's popover timeline: per 5-minute slot, the share of its rounds it was working, 0-100 (operator, 2026-12-14: "100% over that 5 min
// window should show the timeline at the top of the graph"; it was a CPU-weighted average, so a fully working slot drew at 15-30), oldest first, ending at `slot` and starting at the latest of the agent's start and 24
// slots back. A slot no round sampled is null (unknown), never 0.
export function timeline(h, started, slot, since = 0) {
  const first = Math.max(slot - 23 * SLOT_MS, slotOf(started || slot), slotOf(since));
  const out = [];
  for (let k = first; k <= slot; k += SLOT_MS) { const e = h?.get(k); out.push(e && e.n ? Math.round((100 * (e.w ?? 0)) / e.n) : null); }
  return out;
}

export function span(range, at) {
  const bucketMs = range === "7d" ? HOUR : SLOT_MS, count = range === "7d" ? 168 : range === "2h" ? 24 : 288; // 2 h: 24 five-minute columns (operator 2026-12-15)
  const from = Math.floor(at / bucketMs) * bucketMs - (count - 1) * bucketMs;
  return { bucketMs, count, from, to: from + count * bucketMs };
}
const inRange = (b, s) => (s >= b.from && s < b.to ? Math.floor((s - b.from) / b.bucketMs) : -1);
const hours = (agentSlots) => (agentSlots * SLOT_MS) / HOUR;

// The Activity overview, shaped like Usage's: opts: range "2h"|"24h"|"7d", by "project"|"harness", states (agent key -> live state), at. Returns series by
// bucket (null = unsampled), the tiles, the top 8 agents and the top 8 projects by agent-hours. A project carries `id` (its Minion project id) only when
// an agent was seen in a folder Minion lists as a project; without one the page cannot link it.
export const TOP = 8, RUNS_SHOWN = 10;
export function overview(h, { range = "24h", by = "project", states = new Map(), at }) {
  const b = span(range, at);
  const sampled = new Array(b.count).fill(0), sumAll = new Array(b.count).fill(0);
  let rounds = 0, any = 0, peak = 0, agentSlots = 0, delegSlots = 0;
  const delegAll = new Array(b.count).fill(0);
  for (const [s, e] of h.total) {
    const i = inRange(b, s);
    if (i < 0 || !e.n) continue;
    sampled[i] += 1; sumAll[i] += e.sum / e.n;
    delegAll[i] += (e.d ?? 0) / e.n; delegSlots += (e.d ?? 0) / e.n;
    rounds += e.n; any += e.any; peak = Math.max(peak, e.peak); agentSlots += e.sum / e.n;
  }
  const tops = [...h.agents];
  const groupOf = (a) => (by === "harness" ? { key: String(a.id.harness ?? a.id.provider ?? "unknown"), name: a.id.harnessName ?? a.id.provider ?? "unknown" }
    : { key: a.id.projectKey, name: h.projects.get(a.id.projectKey)?.name ?? a.id.project });
  const groups = new Map();
  const perAgent = new Map(); // agent key -> {n, w, slots} in range
  for (const [k, a] of tops) {
    let n = 0, w = 0, ws = 0;
    const vals = new Array(b.count).fill(0);
    for (const [s, e] of a.slots) {
      const i = inRange(b, s);
      if (i < 0 || !e.n) continue;
      n += e.n; w += e.w; ws += e.w / e.n;
      if (vals && sampled[i]) vals[i] += e.w / e.n;
    }
    if (n) perAgent.set(k, { n, w, ws });
    if (!vals || !ws) continue;
    const g = groupOf(a), cur = groups.get(g.key) ?? { ...g, hours: 0, values: new Array(b.count).fill(0) };
    cur.hours += hours(ws);
    for (let i = 0; i < b.count; i++) cur.values[i] += vals[i];
    groups.set(g.key, cur);
  }
  let list = [...groups.values()].sort((x, y) => y.hours - x.hours || x.name.localeCompare(y.name));
  if (list.length > 7) {
    const rest = list.slice(6), other = { key: "other", name: "Other", hours: 0, values: new Array(b.count).fill(0) };
    for (const g of rest) { other.hours += g.hours; for (let i = 0; i < b.count; i++) other.values[i] += g.values[i]; }
    list = [...list.slice(0, 6), other];
  }
  // A bucket's value is the average over its sampled slots; unsampled buckets are null for every series.
  for (const g of list) g.values = g.values.map((v, i) => (sampled[i] ? Math.round((1000 * v) / sampled[i]) / 1000 : null));
  const projects = [];
  const agentRows = tops.filter(([k]) => perAgent.has(k)).map(([k, a]) => ({
    key: k, pid: a.id.pid, started: a.id.started, provider: a.id.provider, harnessName: a.id.harnessName, worktree: a.id.worktree, tmux: a.id.tmux, projectKey: a.id.projectKey,
    project: h.projects.get(a.id.projectKey)?.name ?? a.id.project,
    state: states.get(k) ?? "ended", active: Math.round((100 * perAgent.get(k).w) / perAgent.get(k).n), hours: round1(hours(perAgent.get(k).ws)),
  })).sort((x, y) => y.hours - x.hours || x.started - y.started);
  for (const [key, p] of h.projects) {
    let n = 0, pany = 0, psum = 0;
    for (const [s, e] of p.slots) if (inRange(b, s) >= 0 && e.n) { n += e.n; pany += e.any; psum += e.sum / e.n; }
    if (!n) continue;
    const withId = tops.some(([, a]) => a.id.projectKey === key && a.id.projectId);
    projects.push({ key: String(key), id: withId ? String(key) : null, name: p.name, active: Math.round((100 * pany) / n), hours: round1(hours(psum)), agents: agentRows.filter((x) => x.projectKey === key).length });
  }
  projects.sort((x, y) => y.hours - x.hours || y.active - x.active || x.name.localeCompare(y.name));
  return {
    range, by, from: b.from, to: b.to, bucketMs: b.bucketMs, sampled: sampled.map((c) => c > 0),
    delegated: delegAll.map((v, i) => (sampled[i] && v ? Math.round((1000 * v) / sampled[i]) / 1000 : sampled[i] ? 0 : null)),
    groups: list.map((g) => ({ key: g.key, name: g.name, hours: round1(g.hours), values: g.values })),
    tiles: { hours: round1(hours(agentSlots)), active: rounds ? Math.round((100 * any) / rounds) : null, peak: rounds ? peak : null, delegatedMs: Math.round(delegSlots * SLOT_MS), sampledHours: round1(hours(sampled.reduce((x, c) => x + (c > 0 ? 1 : 0), 0))) },
    projects: projects.slice(0, TOP), agents: agentRows.slice(0, TOP), projectCount: projects.length, agentCount: agentRows.length,
  };
}
const round1 = (x) => Math.round(x * 10) / 10;

// One agent's breakdown over the range: its working share per bucket (null: no round sampled it running), Active %, working time.
export function agentView(h, { key, range = "24h", at }) {
  const a = h.agents.get(key);
  if (!a) return { found: false };
  const b = span(range, at), sum = new Array(b.count).fill(0), cnt = new Array(b.count).fill(0);
  const dl = new Array(b.count).fill(0);
  let n = 0, w = 0, ws = 0, ds = 0;
  for (const [s, e] of a.slots) {
    const i = inRange(b, s);
    if (i < 0 || !e.n) continue;
    dl[i] += (e.d ?? 0) / e.n; ds += (e.d ?? 0) / e.n;
    sum[i] += e.w / e.n; cnt[i] += 1; n += e.n; w += e.w; ws += e.w / e.n;
  }
  return {
    found: true, id: a.id, top: a.top, range, from: b.from, to: b.to, bucketMs: b.bucketMs,
    values: sum.map((v, i) => (cnt[i] ? Math.round((1000 * v) / cnt[i]) / 1000 : null)),
    active: n ? Math.round((100 * w) / n) : null, workingMs: Math.round(ws * SLOT_MS), delegatedMs: Math.round(ds * SLOT_MS),
    delegated: dl.map((v, i) => (cnt[i] ? Math.round((1000 * v) / cnt[i]) / 1000 : null)), // share of each bucket with a MiniMax sub-agent working
    duty: dutyOf(new Map([[key, a.slots]]), at).get(key), // the last 2 h
    runs: a.runs.slice(0, RUNS_SHOWN).map((r) => ({ ...r })), // newest first
  };
}
