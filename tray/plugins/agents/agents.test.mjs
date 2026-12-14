// PLUG-2 (AG1, AG2, AG6, P7): the plugin's rounds against a fake `minion`, and its manifest against the real host's permission checks. Plain node.
import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createPluginHost } from "../host.mjs";
import { readPlugin } from "../manifest.mjs";
import { makeClock, makeTree, makeWorld } from "../testkit.mjs";
import { accountRows, createAgents, dutyOf, glanceRows, projectActivity, timeline } from "./index.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const PS_OK = "  7  1 Sat 12 Dec 10:00:00 2026  0.0 claude --x y\n  8  1 Sat 12 Dec 10:00:00 2026  9.0 /bin/zsh\n";

function fake({ ps = PS_OK, lsof = "p7\nfcwd\nn/Users/u/p\n" } = {}) {
  const calls = [], posts = [], glances = [], fills = [], on = {}, handlers = {};
  const f = { ps, lsof, calls, posts, glances, fills, on, handlers, fail: false };
  const minion = {
    on: (e, fn) => { on[e] = fn; },
    handle: (m, fn) => { handlers[m] = fn; },
    ui: { post: async (t, d) => { posts.push([t, d]); }, setGlance: async (v) => { glances.push(v); }, fill: async (slot, subject, rows) => { fills.push([slot, subject, rows]); } },
    prefs: { get: async () => ({ workingSeconds: 30, cpuPercent: 5, showNested: true }) },
    projects: { list: async () => [] },
    accounts: { list: async () => [] },
  };
  const run = async (cmd, args) => { calls.push([cmd, ...args]); if (f.fail) throw new Error("ps did not finish in 5 s"); return { code: 0, out: cmd === "ps" ? f.ps : f.lsof }; };
  return { f, minion, run };
}

test("AG2: one ps, then one lsof naming only the agent pids; the glance gets a row per agent", async () => {
  const { f, minion, run } = fake();
  const a = createAgents(minion, { run, now: () => Date.parse("12 Dec 2026 12:00:00"), rootsOf: () => [], uid: 501, home: "/Users/u" });
  await a.round();
  assert.deepEqual(f.calls.map((c) => c[0]), ["ps", "lsof", "tmux"]);
  assert.deepEqual(f.calls[0], ["ps", "-U", "501", "-o", "pid=,ppid=,tty=,lstart=,pcpu=,args="]);
  assert.deepEqual(f.calls[1], ["lsof", "-a", "-d", "cwd", "-Fn", "-p", "7"]);
  assert.equal(f.glances.at(-1).rows.length, 1);
  assert.equal(f.glances.at(-1).rows[0].label, "~/p");
  assert.equal(f.glances.at(-1).rows[0].icon, "claude");
  assert.equal(f.posts.at(-1)[1].rows[0].pid, 7);
});

test("tmux: a round matches the pane by tty; tmux missing or erroring leaves the round and its rows intact", async () => {
  const ps = "  7  1 ttys008 Sat 12 Dec 10:00:00 2026  0.0 grok --x\n";
  const { f, minion } = fake({ ps });
  let tmuxMode = "ok";
  const run = async (cmd) => {
    if (cmd === "tmux") { if (tmuxMode === "missing") throw new Error("spawn tmux ENOENT"); return { code: tmuxMode === "ok" ? 0 : 1, out: tmuxMode === "ok" ? "/dev/ttys008\tiahp\t0\t1\tapi\t99\n" : "" }; }
    return { code: 0, out: cmd === "ps" ? ps : f.lsof };
  };
  const a = createAgents(minion, { run, rootsOf: () => [], uid: 1, home: "/h" });
  await a.round();
  assert.deepEqual(a.state().rows[0].tmux, { session: "iahp", window: 0, pane: 1, windowName: "api" });
  for (tmuxMode of ["missing", "no server"]) {
    await a.round();
    assert.equal(a.state().stale, false, tmuxMode);
    assert.equal(a.state().rows.length, 1);
    assert.equal("tmux" in a.state().rows[0], false, tmuxMode);
  }
});

test("AG2: a failed round keeps the last list, marked stale with the time it is as of", async () => {
  const { f, minion, run } = fake();
  const a = createAgents(minion, { run, rootsOf: () => [], uid: 1, home: "/h" });
  await a.round();
  const before = a.state();
  f.fail = true;
  await a.round();
  assert.equal(a.state().stale, true);
  assert.equal(a.state().at, before.at);
  assert.deepEqual(a.state().rows, before.rows);
  assert.match(a.state().error, /did not finish/);
  assert.match(f.glances.at(-1).rows[0].value, /(^| · )stale$/);
});

test("AG6: rounds never overlap; 10 s while the page or glance is open, 60 s otherwise; sleep pauses; wake runs one at once", async () => {
  const clock = makeClock();
  const { f, minion } = fake();
  let running = 0, peak = 0, rounds = 0;
  const run = async (cmd) => { if (cmd === "ps") { rounds++; running++; peak = Math.max(peak, running); await new Promise((r) => setImmediate(r)); running--; return { code: 0, out: PS_OK }; } return { code: 0, out: f.lsof }; };
  createAgents(minion, { run, setTimer: clock.setTimer, clearTimer: clock.clearTimer, now: clock.now, rootsOf: () => [] });
  await Promise.all([f.on.start(), f.on.start(), f.handlers.refresh()]);
  assert.equal(peak, 1, "three triggers at once share one round");
  assert.equal(rounds, 1);
  await clock.advance(59_000);
  assert.equal(rounds, 1, "closed: not yet at 60 s");
  await clock.advance(2_000);
  assert.equal(rounds, 2);
  f.on.pageOpen();
  await clock.advance(1);
  const afterOpen = rounds;
  await clock.advance(10_000);
  assert.equal(rounds, afterOpen + 1, "open: every 10 s");
  await f.on.pageClose();
  f.on.sleep();
  const asleep = rounds;
  await clock.advance(300_000);
  assert.equal(rounds, asleep, "paused while asleep");
  await f.on.wake();
  assert.equal(rounds, asleep + 1, "one round at once on wake");
  await f.on.stop();
  await clock.advance(300_000);
  assert.equal(rounds, asleep + 1, "nothing after stop");
});

test("the manifest is valid and asks for read-only grants (AG1)", () => {
  const r = readPlugin(here, "agents");
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.manifest.defaultEnabled, true);
  assert.deepEqual(r.manifest.permissions.exec, ["tmux"], "ps and lsof through `processes`, tmux (list-panes) through exec");
  assert.equal(r.manifest.permissions.processes, "read");
  assert.equal(r.manifest.title, "Activity");
  assert.deepEqual(r.manifest.contributes.topics.map((t) => t.id), ["activity", "agents"], "Activity first, then Agents");
  assert.equal(r.manifest.contributes.glance.topic, "agents", "popover rows open the Agents topic");
  assert.ok(r.manifest.contributes.preferences.length >= 1);
});

test("AG1: through the real host, the plugin may run ps and lsof and nothing else", async () => {
  const world = makeWorld();
  const tree = makeTree();
  const spawned = [];
  const spawn = (cmd, args) => { spawned.push([cmd, ...args]); return { pid: 1, onOutput() {}, onExit() {}, kill() {} }; };
  const host = createPluginHost({ ...tree, bundledDir: path.dirname(here), shimPath: path.join(path.dirname(here), "shim.mjs"), fork: world.fork, services: { spawn, log() {} } });
  await host.start();
  try {
    assert.notEqual(host.list().find((p) => p.id === "agents").status, "disabled", "ships on (defaultEnabled)");
    const proc = world.procs.find((p) => p.id === "agents");
    await proc.plugin.call("exec", { cmd: "ps", args: ["-U", "1"] });
    await proc.plugin.call("exec", { cmd: "lsof", args: ["-a", "-p", "1"] });
    for (const cmd of ["kill", "rm", "sh", "claude", "git"]) await assert.rejects(proc.plugin.call("exec", { cmd, args: ["1"] }), /permission denied: exec/);
    await proc.plugin.call("exec", { cmd: "tmux", args: ["list-panes", "-a"] });
    assert.deepEqual(spawned.map((s) => s[0]), ["ps", "lsof", "tmux"]);
    await assert.rejects(proc.plugin.call("notify", { title: "t", body: "b" }), /permission denied: notify/);
  } finally { await host.stop(); }
});

test("glance rows: one compact row per agent, an open id for its details, and a hover card with its timeline and facts", () => {
  const r = (pid, state, extra = {}) => ({ pid, provider: "claude", harnessName: "Claude Code", project: "p" + pid, state, idleMs: state === "working" ? 0 : 120_000, cpu: 0, children: [], ...extra });
  const last = { rows: [r(7, "working", { children: [r(9, "idle")] }), r(8, "idle")], counts: { working: 1, idle: 2 }, stale: false };
  const rows = glanceRows(last, new Map([[7, [0, 20, 40]]]));
  assert.equal(rows.length, 2, "no summary line");
  const { card, ...row0 } = rows[0];
  assert.deepEqual(row0, { label: "p7", icon: "claude", status: "working", value: "1 sub", level: "ok", open: "pid-7" });
  assert.deepEqual(card.spark, [0, 20, 40], "the timeline moved into the hover card");
  assert.equal(card.sparkLabel, "Activity, every 5 minutes");
  assert.deepEqual(card.lines.map((l) => l.label), ["Harness", "Account", "Model", "Running", "Folder", "Sub-agents"]);
  const withTmux = glanceRows({ rows: [r(4, "idle", { tmux: { session: "iahp", window: 2, pane: 1, windowName: "api" }, provider: null })], counts: {}, stale: false })[0];
  assert.deepEqual(withTmux.card.lines.find((l) => l.label === "tmux"), { label: "tmux", value: "iahp:2.1 · api" });
  assert.equal("icon" in withTmux, false, "an unknown provider has no icon (the page draws a dot)");
  assert.equal(rows[1].spark, undefined, "no timeline on the row itself");
  assert.equal(rows[1].value, "2 min");
  assert.equal(glanceRows({ rows: [r(5, "idle", { worktree: { short: "a7e7" } })], counts: {}, stale: false })[0].label, "p5 · a7e7", "a worktree adds its short id");
});

test("glance rows: with no agent, one plain line", () => {
  assert.deepEqual(glanceRows({ rows: [], counts: { working: 0, idle: 0 }, stale: false }), [{ label: "None running" }]);
});

test("timeline: one bar per 5-minute slot, the slot's average, from the agent's start, at most 24 slots, unsampled slots 0", () => {
  const S = 5 * 60_000, now = 100 * S;
  const h = new Map([[now, { sum: 60, n: 2 }], [now - 2 * S, { sum: 15, n: 1 }]]);
  assert.deepEqual(timeline(h, now - 3 * S + 1000, now), [0, 15, 0, 30], "started 3 slots ago: 4 bars");
  assert.equal(timeline(h, now - 50 * S, now).length, 24, "capped at 2 hours");
  assert.deepEqual(timeline(undefined, now, now), [0]);
  assert.equal(timeline(h, now - 50 * S, now, now - 2 * S).length, 3, "starts when Minion began watching: earlier slots are unknown, not idle");
});

test("glance rows: most recently active first; idle over an hour reads in hours", () => {
  const r = (pid, lastActive, idleMs) => ({ pid, provider: "claude", project: "p" + pid, state: "idle", idleMs, cpu: 0, children: [], started: 1, lastActive });
  const rows = glanceRows({ rows: [r(1, 100, 150 * 60_000), r(2, 300, 60 * 60_000), r(3, 200, 5 * 60_000)], counts: {}, stale: false });
  assert.deepEqual(rows.map((x) => x.label), ["p2", "p3", "p1"]);
  assert.deepEqual(rows.map((x) => x.value), ["1 h", "5 min", "2 h 30 min"]);
});

test("active: an agent's share of sampled rounds working over 2 h; a project's share with at least one working, and agents at once", () => {
  const S = 5 * 60_000, at = 100 * S;
  const h = (slots) => new Map(slots.map(([i, n, w]) => [at - i * S, { n, w, sum: 0 }]));
  const history = new Map([[1, h([[0, 5, 5], [1, 5, 0]])], [2, h([[0, 5, 5], [1, 5, 5]])], [3, h([[30, 5, 5]])]]);
  const duty = dutyOf(history, at);
  assert.equal(duty.get(1), 50);
  assert.equal(duty.get(2), 100);
  assert.equal(duty.get(3), null, "outside the 2 h window: no rounds");
  const proj = new Map([["p", { name: "minion", slots: new Map([[at, { n: 5, any: 5, sum: 10 }], [at - S, { n: 5, any: 5, sum: 5 }], [at - 2 * S, { n: 10, any: 0, sum: 0 }]]) }]]);
  const rows = [{ pid: 1, project: "minion", projectId: "p", provider: "claude", started: 1, state: "working", worktree: { short: "a7e7" } }, { pid: 2, project: "minion", projectId: "p", provider: "grok", started: 2, state: "working" }];
  const [p] = projectActivity(rows, history, proj, at);
  assert.equal(p.duty, 50, "10 of 20 rounds had someone working");
  assert.equal(p.together, 1.5, "15 agent-rounds over 10 active rounds");
  assert.deepEqual(p.agents.map((a) => [a.pid, a.worktree, a.duty]), [[1, "a7e7", 50], [2, null, 100]]);
  assert.equal(p.agents[0].slots.length, 24);
  assert.deepEqual(p.agents[0].slots.slice(-2), [0, 1], "per slot: the share of it the agent was working");
  const ended = projectActivity([rows[1]], history, proj, at, new Map([[1, { pid: 1, provider: "claude", worktree: "a7e7", key: "p", started: 1 }]]))[0];
  assert.equal(ended.agents.find((a) => a.pid === 1).state, "ended", "an agent that ended keeps its place until it ages out");
});

test("account.card: each account gets its agents' rows (no hover card); agents with no account id are left out", () => {
  const rows = [{ pid: 7, accountId: "k3f9a2c1" }, { pid: 8, accountId: null }, { pid: 9, accountId: "k3f9a2c1" }];
  const glance = [7, 8, 9].map((p) => ({ label: "p" + p, status: "idle", open: `pid-${p}`, card: { lines: [] } }));
  assert.deepEqual([...accountRows(rows, glance)], [["k3f9a2c1", [{ label: "p7", status: "idle", open: "pid-7" }, { label: "p9", status: "idle", open: "pid-9" }]]]);
});
