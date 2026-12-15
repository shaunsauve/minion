// ACT-OV: the Activity plugin's history, as pure functions over one plain object, so a restart can keep it and the pages can be fed from it.
// Everything is kept per 5-minute slot for 7 days: per agent {sum, n, w} (CPU-ish sample sum, rounds, rounds working), per project {n, any, sum} (rounds,
// rounds with at least one agent working, agents working summed over rounds) and overall {n, any, sum, peak}. A slot nothing sampled has no entry: it is
// unknown (Minion not running, Mac asleep), never idle, and every view here draws it as a gap.
// See also:
//   tray/plugins/agents/index.mjs - the rounds that call remember(), the store that holds serialize()/restore(), and the handlers that call overview()/agentView().
//   tray/plugins/agents/activity.js, page.js - the pages that draw what overview() and agentView() return.

export const SLOT_MS = 5 * 60_000;
export const RETAIN_MS = 7 * 24 * 3_600_000;
export const MAX_AGENTS = 150; // persisted top-level agents; the oldest ended ones go first
const HOUR = 3_600_000;

// An OS may reuse a pid; the start time (to the second, as ps prints it) tells the agents apart.
export const agentKey = (pid, started) => `${pid}@${started || 0}`;
export const projectKey = (r) => r.projectId ?? r.project;
export const createHistory = () => ({ agents: new Map(), projects: new Map(), total: new Map() });

// Who an agent is, in the form that survives it ending.
export const identity = (r, parent) => ({
  pid: r.pid, provider: r.provider ?? null, harness: r.harness ?? null, harnessName: r.harnessName ?? null, tmux: r.tmux ?? null,
  worktree: r.worktree?.short ?? null, started: r.started || 0, project: r.project ?? parent?.project ?? "", projectId: (r.project === undefined && parent ? parent : r).projectId ?? null, projectKey: String(projectKey(r.project === undefined && parent ? parent : r) ?? ""),
});

const slotOf = (t) => Math.floor(t / SLOT_MS) * SLOT_MS;
const cutoffOf = (t) => slotOf(t) - RETAIN_MS;

// One round's rows (top-level agents with `children`) at time t.
export function remember(h, rows, t) {
  const slot = slotOf(t), live = new Set();
  for (const top of rows) {
    for (const r of [top, ...(top.children ?? [])]) {
      const isTop = r === top, key = agentKey(r.pid, r.started);
      live.add(key);
      const a = h.agents.get(key) ?? { id: null, top: isTop, slots: new Map() };
      a.id = identity(r, isTop ? null : top); // refreshed each round: a tmux pane or worktree can appear later
      a.top = isTop;
      const e = a.slots.get(slot) ?? { sum: 0, n: 0, w: 0 };
      e.sum += r.state === "working" ? Math.max(15, Math.min(100, r.cpu)) : 0;
      e.n += 1;
      e.w += r.state === "working" ? 1 : 0;
      a.slots.set(slot, e);
      h.agents.set(key, a);
    }
  }
  for (const [key, a] of h.agents) {
    if (live.has(key)) delete a.id.ended;
    else if (!a.top) h.agents.delete(key); // a sub-agent's work is its parent's; it is not kept after it ends
    else if (a.id.ended == null) a.id.ended = t;
  }
  // Per project and overall, top-level agents only.
  const by = new Map();
  let working = 0;
  for (const r of rows) {
    const g = by.get(projectKey(r)) ?? { name: r.project, working: 0 };
    if (r.state === "working") { g.working += 1; working += 1; }
    by.set(projectKey(r), g);
  }
  for (const [key, g] of by) {
    const p = h.projects.get(key) ?? { name: g.name, slots: new Map() };
    p.name = g.name;
    const e = p.slots.get(slot) ?? { n: 0, any: 0, sum: 0 };
    e.n += 1; e.sum += g.working; if (g.working) e.any += 1;
    p.slots.set(slot, e);
    h.projects.set(key, p);
  }
  const e = h.total.get(slot) ?? { n: 0, any: 0, sum: 0, peak: 0 };
  e.n += 1; e.sum += working; if (working) e.any += 1; e.peak = Math.max(e.peak, working);
  h.total.set(slot, e);
  prune(h, t);
}

// Drop what is older than 7 days; keep at most MAX_AGENTS top-level agents (live ones first, then the most recently ended).
export function prune(h, t) {
  const cut = cutoffOf(t);
  for (const [k, a] of h.agents) { for (const s of a.slots.keys()) if (s < cut) a.slots.delete(s); if (!a.slots.size) h.agents.delete(k); }
  for (const [k, p] of h.projects) { for (const s of p.slots.keys()) if (s < cut) p.slots.delete(s); if (!p.slots.size) h.projects.delete(k); }
  for (const s of h.total.keys()) if (s < cut) h.total.delete(s);
  const tops = [...h.agents].filter(([, a]) => a.top);
  if (tops.length > MAX_AGENTS) {
    tops.sort((x, y) => (y[1].id.ended ?? Infinity) - (x[1].id.ended ?? Infinity));
    for (const [k] of tops.slice(MAX_AGENTS)) h.agents.delete(k);
  }
}

// The oldest slot anything was sampled in, or 0 with no history: what the pages say history "covers since".
export const sinceOf = (h) => { let m = Infinity; for (const s of h.total.keys()) if (s < m) m = s; return m === Infinity ? 0 : m; };

// ---- persistence: arrays of numbers, slot numbers instead of times, top-level agents only (sub-agents are processes of the moment) ----
export function serialize(h, t) {
  const slots = (m, f) => [...m].map(([s, e]) => [s / SLOT_MS, ...f(e)]);
  return {
    v: 1, savedAt: t,
    agents: [...h.agents].filter(([, a]) => a.top).map(([k, a]) => ({ k, id: a.id, s: slots(a.slots, (e) => [Math.round(e.sum), e.n, e.w]) })),
    projects: [...h.projects].map(([k, p]) => ({ k, name: p.name, s: slots(p.slots, (e) => [e.n, e.any, e.sum]) })),
    total: slots(h.total, (e) => [e.n, e.any, e.sum, e.peak]),
  };
}

const nums = (row, n) => Array.isArray(row) && row.length === n && row.every((x) => Number.isFinite(x)) && row[0] > 0;
// Fill `h` from a stored object; whatever is malformed or older than 7 days is skipped, so a damaged store gives less history, not a failed start.
export function restore(h, raw, t) {
  if (!raw || raw.v !== 1) return h;
  const cut = cutoffOf(t);
  const fill = (rows, width, make) => { const m = new Map(); for (const r of Array.isArray(rows) ? rows : []) if (nums(r, width) && r[0] * SLOT_MS >= cut) m.set(r[0] * SLOT_MS, make(r)); return m; };
  for (const a of Array.isArray(raw.agents) ? raw.agents : []) {
    if (typeof a?.k !== "string" || !a.id || typeof a.id !== "object") continue;
    const slots = fill(a.s, 4, (r) => ({ sum: r[1], n: r[2], w: r[3] }));
    if (slots.size) h.agents.set(a.k, { id: { ...a.id, ended: a.id.ended ?? (Number.isFinite(raw.savedAt) ? raw.savedAt : t) }, top: true, slots }); // not seen in a round yet: ended until a round finds it
  }
  for (const p of Array.isArray(raw.projects) ? raw.projects : []) {
    const slots = fill(p?.s, 4, (r) => ({ n: r[1], any: r[2], sum: r[3] }));
    if (typeof p?.k === "string" && slots.size) h.projects.set(p.k, { name: String(p.name ?? p.k), slots });
  }
  for (const [s, e] of fill(raw.total, 5, (r) => ({ n: r[1], any: r[2], sum: r[3], peak: r[4] }))) h.total.set(s, e);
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
  const bucketMs = range === "7d" ? HOUR : SLOT_MS, count = range === "7d" ? 168 : 288;
  const from = Math.floor(at / bucketMs) * bucketMs - (count - 1) * bucketMs;
  return { bucketMs, count, from, to: from + count * bucketMs };
}
const inRange = (b, s) => (s >= b.from && s < b.to ? Math.floor((s - b.from) / b.bucketMs) : -1);
const hours = (agentSlots) => (agentSlots * SLOT_MS) / HOUR;

// The Activity overview, shaped like Usage's: opts: range "24h"|"7d", by "project"|"harness", states (agent key -> live state), at. Returns series by
// bucket (null = unsampled), the tiles, the top 8 agents and the top 8 projects by agent-hours. A project carries `id` (its Minion project id) only when
// an agent was seen in a folder Minion lists as a project; without one the page cannot link it.
export const TOP = 8;
export function overview(h, { range = "24h", by = "project", states = new Map(), at }) {
  const b = span(range, at);
  const sampled = new Array(b.count).fill(0), sumAll = new Array(b.count).fill(0);
  let rounds = 0, any = 0, peak = 0, agentSlots = 0;
  for (const [s, e] of h.total) {
    const i = inRange(b, s);
    if (i < 0 || !e.n) continue;
    sampled[i] += 1; sumAll[i] += e.sum / e.n;
    rounds += e.n; any += e.any; peak = Math.max(peak, e.peak); agentSlots += e.sum / e.n;
  }
  const tops = [...h.agents].filter(([, a]) => a.top);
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
    groups: list.map((g) => ({ key: g.key, name: g.name, hours: round1(g.hours), values: g.values })),
    tiles: { hours: round1(hours(agentSlots)), active: rounds ? Math.round((100 * any) / rounds) : null, peak: rounds ? peak : null, sampledHours: round1(hours(sampled.reduce((x, c) => x + (c > 0 ? 1 : 0), 0))) },
    projects: projects.slice(0, TOP), agents: agentRows.slice(0, TOP), projectCount: projects.length, agentCount: agentRows.length,
  };
}
const round1 = (x) => Math.round(x * 10) / 10;

// One agent's breakdown over the range: its working share per bucket (null: no round sampled it running), Active %, working time.
export function agentView(h, { key, range = "24h", at }) {
  const a = h.agents.get(key);
  if (!a) return { found: false };
  const b = span(range, at), sum = new Array(b.count).fill(0), cnt = new Array(b.count).fill(0);
  let n = 0, w = 0, ws = 0;
  for (const [s, e] of a.slots) {
    const i = inRange(b, s);
    if (i < 0 || !e.n) continue;
    sum[i] += e.w / e.n; cnt[i] += 1; n += e.n; w += e.w; ws += e.w / e.n;
  }
  return {
    found: true, id: a.id, top: a.top, range, from: b.from, to: b.to, bucketMs: b.bucketMs,
    values: sum.map((v, i) => (cnt[i] ? Math.round((1000 * v) / cnt[i]) / 1000 : null)),
    active: n ? Math.round((100 * w) / n) : null, workingMs: Math.round(ws * SLOT_MS),
  };
}
