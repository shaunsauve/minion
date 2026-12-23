// ACT-OV: persisted history, the overview and the agent breakdown, with fixed clocks. Pure functions plus one restart through createAgents and a fake store.
import assert from "node:assert/strict";
import test from "node:test";
import { SLOT_MS as S, agentIdOf, agentView, createHistory, dutyOf, overview, remember, restore, serialize, sinceOf, span } from "./history.mjs";
import { fed } from "./hostfeed.testkit.mjs";

const T0 = Date.parse("12 Dec 2026 12:00:00");
const K = (pid) => agentIdOf({ harness: "claude", pid }); // these rows name no place, so each pid is its own place
const row = (pid, project, state, extra = {}) => ({ pid, started: 1000 + pid, project, projectId: project, provider: "claude", harness: "claude", harnessName: "Claude Code", state, cpu: 30, children: [], ...extra });

test("restart: a serialized history restores slots, identity and ended agents; old slots and a damaged store are dropped", () => {
  const h = createHistory();
  remember(h, [row(1, "a", "working"), row(2, "b", "idle")], T0);
  remember(h, [row(2, "b", "idle")], T0 + 2 * S); // agent 1 is gone: ended
  assert.equal(h.agents.get(K(1)).id.ended, T0 + 2 * S);
  const raw = JSON.parse(JSON.stringify(serialize(h, T0 + 2 * S)));
  const h2 = restore(createHistory(), raw, T0 + 3 * S);
  assert.equal(h2.agents.size, 2);
  assert.equal(h2.agents.get(K(1)).id.project, "a");
  assert.equal(h2.agents.get(K(1)).id.ended, T0 + 2 * S, "ended time kept");
  assert.equal(h2.agents.get(K(2)).slots.size, 2);
  assert.equal(sinceOf(h2), Math.floor(T0 / S) * S);
  const later = restore(createHistory(), raw, T0 + 8 * 24 * 3_600_000);
  assert.equal(later.agents.size, 0, "everything is older than 7 days");
  assert.equal(restore(createHistory(), { v: 1, agents: [{ k: "1@1", id: {}, s: [[1, "x"]] }, null], total: "no" }, T0).agents.size, 0);
  assert.equal(restore(createHistory(), "junk", T0).total.size, 0);
});

test("one agent, two runs: a pid reused with another start time is a second run of the same agent", () => {
  const h = createHistory();
  remember(h, [row(7, "p", "working", { started: 1000 })], T0);
  remember(h, [row(7, "p", "idle", { started: 5000 })], T0 + S);
  assert.equal(h.agents.size, 1);
  const a = h.agents.get(K(7));
  assert.deepEqual(a.runs.map((r) => [r.started, r.ended]), [[5000, null], [1000, T0 + S]], "newest first; the first ended when the second appeared");
  assert.equal(a.slots.get(Math.floor((T0 + S) / S) * S).w, 0);
  assert.equal(a.id.ended, undefined, "it has a live run");
});

test("restore: a v1 store (keyed by pid@started, no place) does not throw and is dropped; one that names its place merges into its agent", () => {
  const old = { v: 1, savedAt: T0, agents: [{ k: "7@1000", id: { pid: 7, started: 1000, harness: "claude", provider: "claude", project: "p" }, s: [[T0 / S | 0, 30, 2, 1]] }], projects: [], total: [] };
  assert.doesNotThrow(() => restore(createHistory(), JSON.parse(JSON.stringify(old)), T0 + S));
  assert.equal(restore(createHistory(), old, T0 + S).agents.size, 0);
  const slot = Math.floor(T0 / S);
  const withPlace = (pid, started, extra) => ({ k: `${pid}@${started}`, id: { pid, started, harness: "claude", provider: "claude", project: "p", place: "/r", ...extra }, s: [[slot, 30, 2, 1]] });
  const h = restore(createHistory(), { v: 1, savedAt: T0, agents: [withPlace(7, 1000), withPlace(8, 2000)], projects: [], total: [] }, T0 + S);
  assert.equal(h.agents.size, 1, "two old runs, one place: one agent");
  const a = [...h.agents.values()][0];
  assert.deepEqual([a.runs.length, a.slots.get(slot * S).n], [2, 4], "both runs and both histories");
  assert.match([...h.agents.keys()][0], /^a-[0-9a-f]{12}$/);
});

test("overview: unsampled time is a gap (null), not zero; tiles and ranked projects", () => {
  const h = createHistory();
  const at = T0 + 10 * S;
  remember(h, [row(1, "a", "working"), row(2, "b", "working")], at - 4 * S);
  remember(h, [row(1, "a", "working"), row(2, "b", "idle")], at - 3 * S);
  remember(h, [row(1, "a", "idle"), row(2, "b", "idle")], at - 2 * S);
  // at - S: Minion was not running
  remember(h, [row(1, "a", "idle"), row(2, "b", "idle")], at);
  const o = overview(h, { range: "24h", at, states: new Map([[K(1), "idle"]]) });
  const i = (k) => o.sampled.length - 1 - k;
  assert.equal(o.sampled.length, 288);
  assert.deepEqual([4, 3, 2, 1, 0].map((k) => o.sampled[i(k)]), [true, true, true, false, true]);
  const a = o.groups.find((g) => g.key === "a"), b = o.groups.find((g) => g.key === "b");
  assert.deepEqual([4, 3, 2, 1, 0].map((k) => a.values[i(k)]), [1, 1, 0, null, 0], "the unsampled slot is null, an idle one 0");
  assert.deepEqual([4, 3, 2].map((k) => b.values[i(k)]), [1, 0, 0]);
  assert.equal(o.tiles.peak, 2);
  assert.equal(o.tiles.active, 50, "2 of 4 rounds had someone working");
  assert.equal(o.tiles.hours, round1((3 * S) / 3_600_000), "working agents summed over sampled slots: 2 + 1 slots of 5 min");
  assert.deepEqual(o.projects.map((p) => [p.name, p.active, p.hours]), [["a", 50, 0.2], ["b", 25, 0.1]]);
  assert.deepEqual(o.projects.map((p) => [p.id, p.agents]), [["a", 1], ["b", 1]], "a project seen with a Minion id carries it");
  assert.deepEqual(o.agents.map((x) => [x.project, x.state, x.hours]), [["a", "idle", 0.2], ["b", "ended", 0.1]], "top agents by hours; no live state: ended");
  const bare = createHistory();
  remember(bare, [row(1, "a", "working", { projectId: null })], at - S);
  const ob = overview(bare, { range: "24h", at });
  assert.equal(ob.projects[0].id, null, "no Minion project id: nothing to link");
  const many = createHistory();
  for (let n = 1; n <= 10; n++) remember(many, [row(n, "p" + n, "working")], at);
  const om = overview(many, { range: "24h", at });
  assert.deepEqual([om.agents.length, om.projects.length, om.agentCount, om.projectCount], [8, 8, 10, 10], "top 8 of each, with the totals");
  assert.equal(overview(createHistory(), { at }).tiles.active, null, "nothing sampled: unknown, not 0%");
});

const round1 = (x) => Math.round(x * 10) / 10;

test("overview 7 d: 1-hour buckets average their sampled slots; more than 6 groups fold into Other", () => {
  const h = createHistory();
  const hourStart = Math.floor(T0 / 3_600_000) * 3_600_000;
  const rows = Array.from({ length: 9 }, (_, n) => row(n + 1, "p" + n, "working"));
  remember(h, rows, hourStart);
  remember(h, rows.map((r) => ({ ...r, state: "idle" })), hourStart + S);
  const o = overview(h, { range: "7d", at: hourStart + 2 * S });
  assert.equal(o.bucketMs, 3_600_000);
  assert.equal(o.sampled.length, 168);
  assert.equal(o.groups.length, 7);
  assert.equal(o.groups.at(-1).key, "other");
  assert.equal(o.groups.at(-1).values.at(-1), 1.5, "3 projects, each working half of the sampled slots");
  const k = span("7d", hourStart + 2 * S);
  assert.equal(k.to - k.from, 168 * 3_600_000);
});

test("agent view: its working share per bucket (null where nothing sampled it), Active % and working time", () => {
  const h = createHistory();
  remember(h, [row(1, "a", "working")], T0);
  remember(h, [row(1, "a", "idle")], T0 + 1000);
  remember(h, [row(1, "a", "working")], T0 + 2 * S);
  const v = agentView(h, { key: K(1), range: "24h", at: T0 + 3 * S });
  assert.equal(v.found, true);
  assert.deepEqual(v.values.slice(-4), [0.5, null, 1, null]);
  assert.equal(v.active, 67);
  assert.equal(v.workingMs, 1.5 * S);
  assert.equal(v.runs.length, 1);
  assert.equal(agentView(h, { key: "a-000000000000", at: T0 }).found, false);
  assert.deepEqual([...dutyOf(new Map([[1, h.agents.get(K(1)).slots]]), T0 + 3 * S)], [[1, 67]]);
});

// A fake minion with a store that survives from one createAgents to the next, as minion.store does across Minion restarts.
function world(stored, ps) {
  const posts = [], glances = [], handlers = {}, on = {};
  const minion = {
    on: (e, fn) => { on[e] = fn; }, handle: (m, fn) => { handlers[m] = fn; },
    store: { get: async (k) => stored.get(k) ?? null, set: async (k, v) => { stored.set(k, JSON.parse(JSON.stringify(v))); } },
    ui: { post: async (t, d) => { posts.push([t, d]); }, setGlance: async (v) => { glances.push(v); }, fill: async () => {}, openTopic: async (x) => { posts.push(["open", x]); } },
    prefs: { get: async () => ({ workingSeconds: 30, cpuPercent: 5}) },
    projects: { list: async () => [] }, accounts: { list: async () => [] },
  };
  const run = async (cmd) => ({ code: 0, out: cmd === "ps" ? ps : cmd === "lsof" ? "p7\nfcwd\nn/Users/u/p\n" : "" });
  return { minion, run, posts, glances, handlers, on };
}

test("restart through createAgents (fed by host rounds): slots from before the restart show in the agent view and the hover card; the gap stays unknown", async () => {
  const stored = new Map();
  const ps = "  7  1 Sat 12 Dec 10:00:00 2026 50.0 claude --x\n";
  let t = Date.parse("12 Dec 2026 12:00:00");
  const w1 = world(stored, ps);
  const a1 = fed(w1.minion, { run: w1.run, now: () => t, rootsOf: () => [], uid: 1, home: "/Users/u" });
  await a1.round();
  assert.ok(stored.has("history"), "the first round is written at once");
  t += 1000;
  await w1.on.stop();
  const key = [...a1.history().agents.keys()][0];
  t += 20 * S; // Minion not running
  const w2 = world(stored, ps);
  const a2 = fed(w2.minion, { run: w2.run, now: () => t, rootsOf: () => [], uid: 1, home: "/Users/u" });
  await a2.round();
  const v = await w2.handlers.agent({ key, range: "24h" });
  assert.equal(v.found, true);
  assert.deepEqual([v.values.at(-21) > 0, v.values.at(-10), v.values.at(-1) > 0], [true, null, true], "before the restart, the gap, after");
  const card = w2.glances.at(-1).rows[0].card;
  assert.match(card.lines.find((l) => l.label === "Duty cycle").value, /^100% over the last/);
  assert.ok(card.spark.some((x) => x > 0), "the spark includes the slot written before the restart");
  const o = await w2.handlers.overview({ range: "24h" });
  assert.equal(o.now.working, 1);
  assert.equal(o.agents[0].state, "working");
  await w2.handlers.openAgent(key);
  assert.deepEqual(w2.posts.at(-1), ["open", { topic: "agent", open: key }]);
});

test("2 h range: 24 five-minute columns ending in the current slot", async () => {
  const { span } = await import("./history.mjs");
  const at = Date.UTC(2026, 11, 15, 12, 7);
  const b = span("2h", at);
  assert.equal(b.bucketMs, 5 * 60_000);
  assert.equal(b.count, 24);
  assert.ok(b.from <= at - 115 * 60_000 && at < b.to && b.to - b.from === 2 * 3_600_000);
});

// DELEG (operator, 2026-12-15): rounds with a working MiniMax-* sub-agent are counted per slot, survive a restart, and old stored data restores with none.
test("delegated to MiniMax: counted per slot, shown in views, restored; data saved before it restores fine", () => {
  const h = createHistory();
  remember(h, [row(1, "a", "working", { subagents: ["MiniMax-M4"] })], T0);
  remember(h, [row(1, "a", "working", { subagents: ["claude-opus"] })], T0 + 60_000); // a Claude sub-agent is not delegation
  remember(h, [row(1, "a", "working", { subagents: ["minimax-m3", "x"] })], T0 + 120_000); // case-insensitive
  remember(h, [row(1, "a", "working")], T0 + S);
  const slot = Math.floor(T0 / S) * S;
  assert.equal(h.agents.get(K(1)).slots.get(slot).d, 2);
  assert.equal(h.total.get(slot).d, 2);
  assert.equal([...h.projects.values()][0].slots.get(slot).d, 2);
  const at = T0 + 2 * S;
  const v = agentView(h, { key: K(1), range: "2h", at });
  assert.equal(v.delegatedMs, Math.round((2 / 3) * S), "2 of the slot's 3 rounds");
  assert.ok(v.delegated.some((x) => x > 0));
  assert.equal(overview(h, { range: "2h", at }).tiles.delegatedMs, Math.round((2 / 3) * S));
  const raw = JSON.parse(JSON.stringify(serialize(h, at)));
  const h2 = restore(createHistory(), raw, at);
  assert.equal(h2.agents.get(K(1)).slots.get(slot).d, 2);
  assert.equal(h2.total.get(slot).d, 2);
  assert.equal(agentView(h2, { key: K(1), range: "2h", at }).delegatedMs, v.delegatedMs);
  // old data: no trailing delegated number anywhere
  for (const a of raw.agents) a.s = a.s.map((r) => r.slice(0, 4));
  for (const p of raw.projects) p.s = p.s.map((r) => r.slice(0, 4));
  raw.total = raw.total.map((r) => r.slice(0, 5));
  const h3 = restore(createHistory(), raw, at);
  assert.equal(h3.agents.get(K(1)).slots.get(slot).n, 3);
  assert.equal(agentView(h3, { key: K(1), range: "2h", at }).delegatedMs, 0);
  assert.equal(overview(h3, { range: "2h", at }).tiles.delegatedMs, 0);
});
