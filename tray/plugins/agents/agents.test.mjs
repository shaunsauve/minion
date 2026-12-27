// PLUG-2 (AG1, AG2, P7): the plugin as a view of host rounds (hostfeed.testkit.mjs) on a fake `minion`, and its manifest against the real host. AG6 is the host scheduler: tray/live.test.mjs pin (au). Plain node.
import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createPluginHost } from "../host.mjs";
import { readPlugin } from "../manifest.mjs";
import { makeClock, makeTree, makeWorld } from "../testkit.mjs";
import { agentIdOf, timeline } from "./history.mjs";
import { accountRows, createAgents, glanceRows } from "./index.mjs";
import { fed } from "./hostfeed.testkit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const PS_OK = "  7  1 Sat 12 Dec 10:00:00 2026  0.0 claude --x y\n  8  1 Sat 12 Dec 10:00:00 2026  9.0 /bin/zsh\n";

function fake({ ps = PS_OK, lsof = "p7\nfcwd\nn/Users/u/p\n" } = {}) {
  const calls = [], posts = [], glances = [], fills = [], on = {}, handlers = {};
  const f = { ps, lsof, calls, posts, glances, fills, on, handlers, fail: false };
  const minion = {
    on: (e, fn) => { on[e] = fn; },
    handle: (m, fn) => { handlers[m] = fn; },
    ui: { post: async (t, d) => { posts.push([t, d]); }, setGlance: async (v) => { glances.push(v); }, fill: async (slot, subject, rows) => { fills.push([slot, subject, rows]); } },
    prefs: { get: async () => ({ workingSeconds: 30, cpuPercent: 5}) },
    projects: { list: async () => [] },
    accounts: { list: async () => [] },
  };
  const run = async (cmd, args) => { calls.push([cmd, ...args]); if (f.fail) throw new Error("ps did not finish in 5 s"); return { code: 0, out: cmd === "ps" ? f.ps : f.lsof }; };
  return { f, minion, run };
}

test("AG2: one ps, then one lsof naming only the agent pids; the glance gets a row per agent", async () => {
  const { f, minion, run } = fake();
  const a = fed(minion, { run, now: () => Date.parse("12 Dec 2026 12:00:00"), rootsOf: () => [], uid: 501, home: "/Users/u" });
  await a.round();
  assert.deepEqual(f.calls.map((c) => c[0]), ["ps", "lsof", "tmux"]);
  assert.deepEqual(f.calls[0], ["ps", "-U", "501", "-o", "pid=,ppid=,tty=,lstart=,pcpu=,args="]);
  assert.deepEqual(f.calls[1], ["lsof", "-a", "-d", "cwd", "-Fn", "-p", "7"]);
  assert.equal(f.glances.at(-1).rows.length, 1);
  assert.equal(f.glances.at(-1).rows[0].label, "p");
  assert.equal(f.glances.at(-1).rows[0].icon, "claude");
  assert.equal(f.posts.at(-1)[1].agents[0].runs[0].pid, 7);
  assert.match(f.glances.at(-1).rows[0].open, /^a-[0-9a-f]{12}$/);
});

test("tmux: a round matches the pane by tty; tmux missing or erroring leaves the round and its rows intact", async () => {
  const ps = "  7  1 ttys008 Sat 12 Dec 10:00:00 2026  0.0 grok --x\n";
  const { f, minion } = fake({ ps });
  let tmuxMode = "ok";
  const run = async (cmd) => {
    if (cmd === "tmux") { if (tmuxMode === "missing") throw new Error("spawn tmux ENOENT"); return { code: tmuxMode === "ok" ? 0 : 1, out: tmuxMode === "ok" ? "/dev/ttys008|~|0|~|1|~|99|~|acme|~|api\n" : "" }; }
    return { code: 0, out: cmd === "ps" ? ps : f.lsof };
  };
  const a = fed(minion, { run, rootsOf: () => [], uid: 1, home: "/h" });
  await a.round();
  assert.deepEqual(a.state().rows[0].tmux, { session: "acme", window: 0, pane: 1, windowName: "api" });
  for (tmuxMode of ["missing", "no server"]) {
    await a.round();
    assert.equal(a.state().stale, false, tmuxMode);
    assert.equal(a.state().rows.length, 1);
    assert.equal("tmux" in a.state().rows[0], false, tmuxMode);
  }
});

test("AG2: a failed host round keeps the last list, marked stale with the time it is as of", async () => {
  const { f, minion, run } = fake();
  const a = fed(minion, { run, rootsOf: () => [], uid: 1, home: "/h" });
  await a.round();
  const before = a.state();
  f.fail = true;
  await a.round();
  assert.equal(a.state().stale, true);
  assert.equal(a.state().at, before.at);
  assert.deepEqual(a.state().rows.map((r) => r.aid), before.rows.map((r) => r.aid), "the same agents stay listed");
  assert.ok(a.state().rows.every((r) => r.state === "unknown"), "A321: as of then, neither working nor idle now");
  assert.match(a.state().error, /did not finish/);
  assert.match(f.glances.at(-1).rows[0].value, /(^| · )stale$/);
});

test("the manifest is valid and asks for read-only grants (AG1)", () => {
  const r = readPlugin(here, "agents");
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.manifest.defaultEnabled, true);
  assert.deepEqual(r.manifest.permissions.exec, ["tmux"], "ps and lsof through `processes`, tmux (list-panes) through exec");
  assert.equal(r.manifest.permissions.processes, "read");
  assert.equal(r.manifest.title, "Activity");
  assert.deepEqual(r.manifest.contributes.topics.map((t) => t.id), ["activity", "agents", "agent"], "Activity, Agents, then the hidden agent page");
  assert.deepEqual(r.manifest.contributes.topics[2], { ...r.manifest.contributes.topics[2], sidebar: false, parent: "agents", header: "own" });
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
  const rows = glanceRows(last, new Map([[agentIdOf(last.rows[0]), [0, 20, 40]]]));
  assert.equal(rows.length, 2, "no summary line");
  const { card, ...row0 } = rows[0];
  assert.deepEqual(row0, { label: "p7", icon: "claude", status: "working", level: "ok", open: agentIdOf(last.rows[0]) }); // no sub-agent count on the popover row (operator 2026-12-16)
  assert.deepEqual(card.spark, [0, 20, 40], "the timeline moved into the hover card");
  assert.equal(card.sparkLabel, "Activity");
  assert.deepEqual(card.lines.map((l) => l.label), ["Harness", "Account", "Model", "Running", "Folder", "Sub-agents"]);
  const withTmux = glanceRows({ rows: [r(4, "idle", { tmux: { session: "acme", window: 2, pane: 1, windowName: "api" }, provider: null })], counts: {}, stale: false })[0];
  assert.deepEqual(withTmux.card.lines.find((l) => l.label === "tmux"), { label: "tmux", value: "acme:2.1 · api" });
  assert.equal("icon" in withTmux, false, "an unknown provider has no icon (the page draws a dot)");
  assert.equal(rows[1].spark, undefined, "no timeline on the row itself");
  assert.equal(rows[1].value, "2 min");
  assert.equal(glanceRows({ rows: [r(5, "idle", { worktree: { short: "a7e7" } })], counts: {}, stale: false })[0].label, "p5 · a7e7", "a worktree adds its short id");
});

test("glance rows: with no agent, one plain line", () => {
  assert.deepEqual(glanceRows({ rows: [], counts: { working: 0, idle: 0 }, stale: false }), [{ label: "None running" }]);
});

test("timeline: one bar per 5-minute slot, the share of rounds working (100 = the whole slot), from the agent's start, at most 24 slots, unsampled slots unknown (null)", () => {
  const S = 5 * 60_000, now = 100 * S;
  const h = new Map([[now, { sum: 60, n: 2, w: 1 }], [now - 2 * S, { sum: 15, n: 1, w: 1 }]]);
  assert.deepEqual(timeline(h, now - 3 * S + 1000, now), [null, 100, null, 50], "started 3 slots ago: 4 bars; working every round of a slot is the top");
  assert.equal(timeline(h, now - 50 * S, now).length, 24, "capped at 2 hours");
  assert.deepEqual(timeline(undefined, now, now), [null]);
  assert.equal(timeline(h, now - 50 * S, now, now - 2 * S).length, 3, "starts when Minion began watching: earlier slots are unknown, not idle");
});

test("glance rows: most recently active first; idle over an hour reads in hours", () => {
  const r = (pid, lastActive, idleMs) => ({ pid, provider: "claude", project: "p" + pid, state: "idle", idleMs, cpu: 0, children: [], started: 1, lastActive });
  const rows = glanceRows({ rows: [r(1, 100, 150 * 60_000), r(2, 300, 60 * 60_000), r(3, 200, 5 * 60_000)], counts: {}, stale: false });
  assert.deepEqual(rows.map((x) => x.label), ["p2", "p3", "p1"]);
  assert.deepEqual(rows.map((x) => x.value), ["1 h", "5 min", "2 h 30 min"]);
});

test("account.card: each account gets its agents' rows (no hover card); agents with no account id are left out", () => {
  const rows = [{ pid: 7, accountId: "k3f9a2c1" }, { pid: 8, accountId: null }, { pid: 9, accountId: "k3f9a2c1" }];
  const id = (p) => agentIdOf({ pid: p });
  const glance = [7, 8, 9].map((p) => ({ label: "p" + p, status: "idle", open: id(p), card: { lines: [] } }));
  assert.deepEqual([...accountRows(rows, glance)], [["k3f9a2c1", [{ label: "p7", status: "idle", open: id(7) }, { label: "p9", status: "idle", open: id(9) }]]]);
});

test("project.page: a project's agents are filled from rounds (running, then ended within 24 h), and cleared when none are left", async () => {
  const { f, minion, run } = fake();
  minion.projects = { list: async () => [{ id: "proj1", name: "p", path: "/Users/u/p" }] };
  let t = Date.parse("12 Dec 2026 12:00:00");
  const a = fed(minion, { run, now: () => t, rootsOf: () => [], uid: 501, home: "/Users/u" });
  const filled = (id) => f.fills.filter((x) => x[0] === "project.page" && x[1] === id).at(-1)?.[2];
  await a.round();
  assert.equal(filled("proj1")?.length, 1);
  assert.deepEqual([filled("proj1")[0].status, filled("proj1")[0].icon, filled("proj1")[0].open], ["idle", "claude", a.state().rows[0].aid]);
  f.ps = "  8  1 Sat 12 Dec 10:00:00 2026  9.0 /bin/zsh\n"; // the agent ended
  t += 60_000;
  await a.round();
  assert.deepEqual(filled("proj1").map((r) => r.value), ["ended"], "ended agents stay for 24 h");
  t += 25 * 3_600_000;
  await a.round();
  assert.deepEqual(filled("proj1"), [], "none left: the subject is cleared");
});

test("glance rows: working agents keep their order, longest-working on top; a new one joins at the bottom of them; idle follow", () => {
  const r = (pid, state, lastActive) => ({ pid, provider: "claude", project: "p" + pid, place: "/x/p" + pid, harness: "claude", state, idleMs: state === "idle" ? 60_000 : null, cpu: 0, children: [], started: 1, lastActive });
  const rows = [r(1, "working", 900), r(2, "working", 999), r(3, "idle", 500), r(4, "working", 950)];
  const last = { rows: rows.map((x) => ({ ...x, aid: agentIdOf(x) })), counts: {}, stale: false };
  const since = new Map([[agentIdOf(rows[1]), 100], [agentIdOf(rows[0]), 200], [agentIdOf(rows[3]), 300]]);
  assert.deepEqual(glanceRows(last, new Map(), new Map(), 0, since).map((x) => x.label), ["p2", "p1", "p4", "p3"], "by when each started working, not by its last log write");
});

test("glance rows: idle longer than 24 h is omitted; at most 15, working never dropped for idle", () => {
  const H = 3_600_000;
  const row = (pid, extra) => ({
    pid, provider: "claude", harness: "claude", project: "p" + pid, place: "/x/p" + pid, state: extra.state,
    idleMs: extra.idleMs, cpu: 0, children: [], started: 1, lastActive: extra.lastActive ?? pid, ...extra,
  });
  const lastOf = (rows, extra = {}) => ({ rows: rows.map((x) => ({ ...x, aid: agentIdOf(x) })), counts: {}, stale: false, ...extra });
  const labelsOf = (...a) => glanceRows(...a).map((x) => x.label);

  const sixty = glanceRows(lastOf([row(1, { state: "idle", idleMs: 60 * H })]));
  assert.deepEqual(sixty, [{ label: "None running" }]);
  assert.equal(JSON.stringify(sixty).includes("60 h"), false);

  const day = glanceRows(lastOf([row(2, { state: "idle", idleMs: 24 * H })]));
  assert.equal(day.length, 1);
  assert.equal(day[0].label, "p2");
  assert.equal(day[0].status, "idle");
  assert.equal(day[0].value, "24 h");

  assert.equal(glanceRows(lastOf([row(3, { state: "idle", idleMs: null })]))[0].label, "p3");
  const workingOld = glanceRows(lastOf([row(4, { state: "working", idleMs: 0, lastActive: 1 })]));
  assert.equal(workingOld[0].status, "working");
  assert.equal(workingOld[0].label, "p4");

  assert.deepEqual(glanceRows(lastOf([row(5, { state: "idle", idleMs: 60 * H })], { stale: true })), [{ label: "None running", value: "stale" }]);
  assert.deepEqual(glanceRows({ rows: [], counts: {}, stale: false }), [{ label: "None running" }]);

  const idle16 = Array.from({ length: 16 }, (_, i) => row(100 + i, { state: "idle", idleMs: (i + 1) * 60_000, lastActive: 1000 + i }));
  const idleRows = glanceRows(lastOf(idle16));
  assert.equal(idleRows.length, 15);
  assert.deepEqual(idleRows.map((x) => x.label), Array.from({ length: 15 }, (_, i) => "p" + (115 - i)));
  assert.equal(idleRows.some((x) => x.label === "p100"), false, "least-recent lastActive is dropped");

  const work16 = Array.from({ length: 16 }, (_, i) => row(200 + i, { state: "working", idleMs: 0, lastActive: 1 }));
  const since = new Map(work16.map((r, i) => [agentIdOf(r), i]));
  const workRows = glanceRows(lastOf(work16), new Map(), new Map(), 0, since);
  assert.equal(workRows.length, 15);
  assert.ok(workRows.every((x) => x.status === "working"));
  assert.deepEqual(workRows.map((x) => x.label), work16.slice(0, 15).map((r) => r.project));
  assert.equal(workRows.some((x) => x.label === "p215"), false, "newest-working (bottom of working) is dropped");

  const tenW = Array.from({ length: 10 }, (_, i) => row(300 + i, { state: "working", idleMs: 0, lastActive: 1 }));
  const tenI = Array.from({ length: 10 }, (_, i) => row(400 + i, { state: "idle", idleMs: 60_000, lastActive: 5000 + i }));
  const mixSince = new Map(tenW.map((r, i) => [agentIdOf(r), i]));
  const mix = glanceRows(lastOf([...tenI, ...tenW]), new Map(), new Map(), 0, mixSince);
  assert.equal(mix.length, 15);
  assert.deepEqual(mix.slice(0, 10).map((x) => x.status), Array(10).fill("working"));
  assert.deepEqual(mix.slice(0, 10).map((x) => x.label), tenW.map((r) => r.project));
  assert.deepEqual(mix.slice(10).map((x) => x.label), ["p409", "p408", "p407", "p406", "p405"]);
  assert.ok(mix.slice(10).every((x) => x.status === "idle"));

  const w = row(500, { state: "working", idleMs: 0, lastActive: 1 });
  const idleNew = row(501, { state: "idle", idleMs: 60_000, lastActive: 9999 });
  assert.deepEqual(labelsOf(lastOf([idleNew, w])), ["p500", "p501"], "idle lastActive newer than a working streak still sits after working");
});

test("ACTIVE-1: a working agent's card says how long it has worked without a break, above the duty cycle", () => {
  const r = (pid, state) => ({ pid, provider: "claude", harnessName: "Claude Code", project: "p" + pid, state, idleMs: state === "working" ? 0 : 120_000, cpu: 0, children: [] });
  const at = Date.parse("16 Dec 2026 12:00:00");
  const last = { rows: [r(7, "working"), r(8, "idle")], counts: { working: 1, idle: 1 }, stale: false, at };
  const a7 = agentIdOf(last.rows[0]), a8 = agentIdOf(last.rows[1]);
  const rows = glanceRows(last, new Map(), new Map([[a7, 40]]), 0, new Map([[a7, at - 75 * 60_000]]));
  const labels = rows[0].card.lines.map((l) => l.label);
  assert.equal(rows[0].card.lines.find((l) => l.label === "Active").value, "1 h 15 min");
  assert.ok(labels.indexOf("Active") < labels.indexOf("Duty cycle"));
  assert.equal(rows[1].card.lines.some((l) => l.label === "Active"), false, "an idle agent has none");
  void a8;
});

// E74 review round (b159aca findings 3, 5). NO-FOLD: the plugin as a view of the host's list.
test("E74 fix 3: the plugin is a view only; it runs no program and arms no timer of its own, whatever it is given", async () => {
  const clock = makeClock();
  const { f, minion, run } = fake();
  createAgents(minion, { run, setTimer: clock.setTimer, clearTimer: clock.clearTimer, now: clock.now, rootsOf: () => [] });
  for (const e of ["start", "pageOpen", "glanceOpen", "wake"]) await f.on[e]?.(); // whichever lifecycle events it still listens to
  await f.handlers.refresh();
  await clock.advance(120_000);
  assert.deepEqual(f.calls, [], "no ps, lsof or tmux from the plugin");
});

test("E74 fix 5 A321: after an unknown host round no row is drawn working (nor idle): a gap", async () => {
  const T = Date.parse("12 Dec 2026 12:00:00");
  const { f, minion, run } = fake({ ps: "  7  1 Sat 12 Dec 10:00:00 2026  9.0 claude --x y\n" });
  const { probeAgents } = await import("./probe.mjs");
  const rows = await probeAgents({ run, uid: 1, home: "/Users/u", now: T, prefs: { workingSeconds: 30, cpuPercent: 5 }, rootsOf: () => [] });
  createAgents(minion, { now: () => T, rootsOf: () => [], home: "/Users/u" });
  await f.on.live({ status: "ok", rows, list: [], at: T });
  assert.equal(f.glances.at(-1).rows[0].status, "working", "fixture: a working row first");
  await f.on.live({ status: "unknown", rows, list: [], at: T + 1, error: "asleep" });
  const g = f.glances.at(-1).rows[0];
  assert.ok(g.status !== "working" && g.status !== "idle", `glance status ${g.status}`);
  assert.equal(g.level, undefined, "no green level");
  assert.match(g.value, /stale/);
  const snap = f.posts.at(-1)[1];
  assert.equal(snap.counts.working, 0);
  assert.ok(snap.agents.every((a) => a.state !== "working" && a.state !== "idle"), "page rows: unknown");
  assert.ok(f.fills.filter((x) => x[0] === "account.card").every((x) => x[2].every((r) => r.status !== "working")));
});

test("E74 review 1 A321: the agent's own page shows unknown for a row the host could not measure: no working or idle text, no class that paints green", async () => {
  const T = Date.parse("12 Dec 2026 12:00:00");
  const { f, minion, run } = fake({ ps: "  7  1 Sat 12 Dec 10:00:00 2026  9.0 claude --x y\n" });
  const { probeAgents } = await import("./probe.mjs");
  const rows = await probeAgents({ run, uid: 1, home: "/Users/u", now: T, prefs: { workingSeconds: 30, cpuPercent: 5 }, rootsOf: () => [] });
  createAgents(minion, { now: () => T, rootsOf: () => [], home: "/Users/u" });
  await f.on.live({ status: "ok", rows, list: [], at: T });
  await f.on.live({ status: "unknown", rows, list: [], at: T + 1, error: "asleep" });
  const snap = f.posts.at(-1)[1];
  const aid = snap.agents[0].aid;
  // The page script on a stub DOM: every element records textContent/className; the plugin's answers are the real snapshot.
  const els = new Map();
  const stub = (id) => { const e = { id, textContent: "", className: "", hidden: false, children: [], append(...c) { this.children.push(...c); }, addEventListener() {}, focus() {}, setAttribute() {}, dataset: {}, style: {}, lastChild: null }; return e; };
  const $ = (id) => { if (!els.has(id)) els.set(id, stub(id)); return els.get(id); };
  const win = {
    mkEl: (t, c, text) => ({ ...stub(t), className: c ?? "", textContent: text ?? "" }), clock: () => "", keepFocus: (fn) => fn(), providerIcon: () => stub("icon"), RANGE_WORDS: { "24h": ["24 h"] },
    minion: { call: async (m) => (m === "refresh" ? snap : { found: false }), on() {} }, addEventListener() {},
    rangeControl: () => stub("r"), stackChart: () => stub("c"), setNote() {}, fmtSpan: String,
  };
  const ctx = { window: win, document: { getElementById: $, createElement: () => stub("x"), addEventListener() {} }, location: { hash: `#a-${aid.replace(/^a-/, "")}` }, Date, Math, String, Promise, Map, Set, RegExp, console };
  const src = (await import("node:fs")).readFileSync(path.join(here, "agent.js"), "utf8");
  (await import("node:vm")).runInContext(src, (await import("node:vm")).createContext({ ...ctx, fmtSpan: String }));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal($("state").textContent, "unknown");
  assert.doesNotMatch($("state").className, /working|idle/);
});
