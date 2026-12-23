// E74 / T-LIVE-EVENTS (docs/specs/minion-live.md, A319-A324): one working-now fact in the host, read by the icon, Usage, Activity and hover.
// NO-FOLD: pins (ar)-(aw); the real tray/live.mjs and the real AG3-AG5 detector against stubbed ps/lsof, temp log roots and a frozen clock. No Electron.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { claudeDirName, logRoots } from "./plugins/agents/logs.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const mainSrc = fs.readFileSync(path.join(here, "main.mjs"), "utf8");
const live = await import("./live.mjs"); // red until the host module exists
const { createLive, iconGreen, activeAccounts, rowWorking } = live;
const { probeAgents } = await import("./plugins/agents/probe.mjs");

const NOW = Date.parse("12 Dec 2026 12:00:00");
const ACC = [{ id: "acc1", provider: "claude", name: "shaun" }];

function world() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "live-"));
  const home = path.join(root, "home");
  const cwd = path.join(home, "src", "proj");
  fs.mkdirSync(cwd, { recursive: true });
  const lines = (...o) => o.map((x) => JSON.stringify(x)).join("\n") + "\n";
  const touch = (f, ms) => fs.utimesSync(f, ms / 1000, ms / 1000);
  // A Claude Code log in ~/.claude (the sole claude account's default folder) whose last recorded work is `last`.
  const log = ({ start = NOW - 3_600_000, last, sid = "s1" }) => {
    const f = path.join(home, ".claude", "projects", claudeDirName(cwd), `${sid}.jsonl`);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, lines(
      { type: "user", timestamp: new Date(start).toISOString(), cwd, sessionId: sid },
      { type: "assistant", timestamp: new Date(last).toISOString(), cwd, message: { model: "claude-opus-5-5" } }));
    touch(f, last);
    return f;
  };
  return { root, home, cwd, log, lines, touch };
}

// The stubbed programs: ps text, lsof answering every agent pid with the world's cwd.
const runner = (x, ps) => async (cmd) => {
  if (cmd === "ps") return { code: 0, out: ps };
  if (cmd === "lsof") return { code: 0, out: ps.split("\n").filter(Boolean).map((l) => `p${l.trim().split(/\s+/)[0]}\nfcwd\nn${x.cwd}\n`).join("") };
  return { code: 1, out: "" };
};
const CLAUDE = (cpu = "0.0") => `  100  1 Sat 12 Dec 10:00:00 2026  ${cpu} claude --permission-mode x\n  101  1 Sat 12 Dec 10:00:00 2026  9.0 /bin/zsh\n`;
const NO_AGENT = "  101  1 Sat 12 Dec 10:00:00 2026  9.0 /bin/zsh\n";

const probeOf = (x, ps, t = () => NOW) => () => probeAgents({
  run: runner(x, ps), uid: 501, home: x.home, now: t(), accounts: ACC, projects: [{ id: "p1", name: "proj", path: x.cwd }],
  rootsOf: ({ home, accounts }) => logRoots({ home, accounts, usageRoot: path.join(x.root, "usage"), env: {} }),
});

// A clock whose timers fire only when told: the scheduler's one timeout is visible.
function fakeTimers() {
  const timers = new Map();
  let id = 0;
  return {
    timers,
    setTimer: (fn, ms) => { timers.set(++id, { fn, ms }); return id; },
    clearTimer: (t) => { timers.delete(t); },
    fire: async () => { const [[k, t]] = [...timers]; timers.delete(k); await t.fn(); },
  };
}
const liveOf = (probe, extra = {}) => {
  const clock = fakeTimers();
  const rounds = [];
  const l = createLive({ probe, now: () => NOW, setTimer: clock.setTimer, clearTimer: clock.clearTimer, onRound: (s) => rounds.push(s), ...extra });
  return { l, clock, rounds };
};

test("pin (ar) A319: a log-only tick (no agent CLI) never greens the icon, a Usage row or Activity; nor does wake bookkeeping on an idle CLI", async () => {
  const x = world();
  x.log({ last: NOW - 5_000 }); // work 5 s ago, but no claude process
  const { l } = liveOf(probeOf(x, NO_AGENT));
  const s = await l.round();
  assert.equal(s.status, "ok");
  assert.deepEqual(s.list, []);
  assert.equal(iconGreen(s), false);
  assert.equal(activeAccounts(s).size, 0);
  assert.equal(s.rows.length, 0);

  // A live claude whose last recorded work is hours old; Claude Code appended untimestamped bookkeeping on wake, so the file mtime is fresh.
  const f = x.log({ last: NOW - 3 * 3_600_000, start: NOW - 7_000_000 + 10_000 });
  for (const type of ["last-prompt", "ai-title", "mode", "permission-mode", "session-owner"]) fs.appendFileSync(f, x.lines({ type }));
  fs.appendFileSync(f, x.lines({ type: "system", subtype: "away_summary", timestamp: new Date(NOW - 2_000).toISOString() }));
  x.touch(f, NOW - 2_000);
  const ps = "  100  1 Sat 12 Dec 10:00:00 2026  0.0 claude --permission-mode x\n";
  const s2 = await liveOf(probeOf(x, ps)).l.round();
  assert.equal(s2.rows.length, 1, "the CLI is listed (running)");
  assert.equal(s2.rows[0].state, "idle");
  assert.deepEqual(s2.list, []);
  assert.equal(iconGreen(s2), false);
  assert.equal(activeAccounts(s2).size, 0);
  // usage/activity.mjs (file mtime, no ps) is no longer a product signal anywhere in main.
  assert.doesNotMatch(mainSrc, /createActivity|usage\/activity\.mjs/);
});

test("pin (as) A320: a live claude with matched log work within 30 s is working on every surface; 29 s working, 31 s not; CPU only with no log", async () => {
  const x = world();
  x.log({ last: NOW - 5_000, start: NOW - 7_200_000 + 5_000 });
  const s = await liveOf(probeOf(x, CLAUDE())).l.round();
  assert.equal(s.list.length, 1);
  const w = s.list[0];
  assert.deepEqual([w.account, w.harness, w.place, w.pid], ["acc1", "claude", fs.realpathSync(x.cwd), 100]);
  assert.equal(w.since, NOW);
  assert.equal(iconGreen(s), true);
  assert.deepEqual([...activeAccounts(s)], ["acc1"]);
  const row = s.rows.find((r) => r.pid === 100);
  assert.equal(row.state, "working");
  assert.equal(rowWorking(s, row), true, "hover: working on that row");
  assert.equal(rowWorking(s, s.rows.find((r) => r.pid !== 100) ?? { pid: 999, harness: "claude", place: "/x" }), false);

  for (const [age, want] of [[29_000, true], [31_000, false]]) {
    const y = world();
    y.log({ last: NOW - age, start: NOW - 7_200_000 + 5_000 });
    const t = await liveOf(probeOf(y, CLAUDE())).l.round();
    assert.equal(iconGreen(t), want, `work ${age / 1000} s ago`);
    if (!want) assert.equal(t.rows[0].idleMs, age, "idle duration is now - last work, from the same fact");
  }

  // AG5: no matched log -> CPU above 5% that round only.
  const z = world();
  assert.equal(iconGreen(await liveOf(probeOf(z, CLAUDE("9.0"))).l.round()), true);
  assert.equal(iconGreen(await liveOf(probeOf(z, CLAUDE("1.0"))).l.round()), false);
});

test("pin (at) A321: one host list; unknown (probe failed) paints template, never the last green; Activity is a view of the host list", async () => {
  const x = world();
  x.log({ last: NOW - 5_000, start: NOW - 7_200_000 + 5_000 });
  let fail = false;
  const ok = probeOf(x, CLAUDE());
  const { l } = liveOf(async () => { if (fail) throw new Error("ps did not finish"); return ok(); });
  assert.equal(l.snapshot().status, "unknown", "before the first round");
  assert.equal(iconGreen(l.snapshot()), false);
  assert.equal(iconGreen(await l.round()), true);
  fail = true;
  const u = await l.round();
  assert.equal(u.status, "unknown");
  assert.equal(iconGreen(u), false, "unknown is template, not the last green");
  assert.equal(activeAccounts(u).size, 0);

  // The icon, Usage and hover in main read the list through these helpers; nothing else writes the working flag.
  assert.match(mainSrc, /function paintTrayIcon\(\) \{\s*const green = iconGreen\(liveNow\)/);
  assert.match(mainSrc, /activeIds = activeAccounts\(/);
  assert.equal((mainSrc.match(/(?<!let )activeIds = /g) ?? []).length, 1, "one writer of activeIds");

  // Activity (host mode): rows come from the host's "live" event; no ps of its own; a row's state is the list's membership; unknown is stale.
  const { createAgents } = await import("./plugins/agents/index.mjs");
  const on = {}, glances = [], calls = [];
  const minion = {
    on: (e, fn) => { on[e] = fn; }, handle: () => {},
    ui: { post: async () => {}, setGlance: async (v) => { glances.push(v); }, fill: async () => {} },
    prefs: { get: async () => ({}) }, projects: { list: async () => [] }, accounts: { list: async () => [] },
    exec: async (c) => { calls.push(c); throw new Error("no exec in host mode"); },
  };
  createAgents(minion, { now: () => NOW, rootsOf: () => [], home: x.home });
  await on.start?.();
  await on.live((fail = false, await l.round()));
  const g = glances.at(-1).rows;
  assert.equal(g.length, 1);
  assert.equal(g[0].status, "working");
  await on.live(await (fail = true, l.round()));
  assert.equal(glances.at(-1).rows[0].value, "stale");
  assert.deepEqual(calls, [], "Activity ran no program of its own");
});

test("pin (au) A322: one re-armed setTimeout from the last finished round; 10 s open, 60 s closed; sleep pauses; wake/open run one round; no overlap", async () => {
  const x = world();
  let n = 0, release;
  const inner = probeOf(x, NO_AGENT);
  let hold = false;
  const { l, clock } = liveOf(async () => { n++; if (hold) await new Promise((r) => { release = r; }); return inner(); });
  await l.start();
  assert.equal(n, 1);
  assert.deepEqual([...clock.timers.values()].map((t) => t.ms), [60_000], "closed: 60 s");
  await l.setOpen("glance", true);
  assert.equal(n, 2, "glance-open: one round now");
  assert.deepEqual([...clock.timers.values()].map((t) => t.ms), [10_000], "open: 10 s, one timer");
  await l.setOpen("glance", false);
  assert.deepEqual([...clock.timers.values()].map((t) => t.ms), [60_000]);
  await l.setOpen("page", true);
  assert.equal(n, 3, "page-open: one round now");
  assert.deepEqual([...clock.timers.values()].map((t) => t.ms), [10_000]);
  await clock.fire();
  assert.equal(n, 4);
  assert.equal(clock.timers.size, 1, "re-armed once");
  l.sleep();
  assert.equal(clock.timers.size, 0, "sleep: no timer");
  assert.equal(l.snapshot().status, "unknown", "asleep is unknown, not idle");
  await l.wake();
  assert.equal(n, 5, "wake: exactly one round");
  assert.equal(clock.timers.size, 1);
  hold = true;
  const a = l.poke(), b = l.poke(); // log-write / process-change while a round is in flight
  assert.equal(a, b, "rounds never overlap");
  release(); await a;
  assert.equal(n, 6);
  assert.equal(clock.timers.size, 1);

  // main: no interval and no isVisible() gate for working-now; the glance open flag is glanceShown.
  assert.doesNotMatch(mainSrc, /checkActivity/);
  assert.doesNotMatch(mainSrc, /setInterval\([^\n]*(activity|live|paintTrayIcon)/i);
  assert.match(mainSrc, /live\.setOpen\("glance", true\)/);
  assert.match(mainSrc, /live\.setOpen\("glance", false\)/);
  assert.match(mainSrc, /setInterval\(\(\) => refresher\.refresh\(true\), REFRESH_MS\)/, "usage API stays 5 min");
});

test("pin (av) A323: display-on has no Electron source; the gap is named and nothing aliases lock or session-active as the display", () => {
  const dts = fs.readFileSync(path.join(here, "node_modules", "electron", "electron.d.ts"), "utf8");
  assert.doesNotMatch(dts, /on\(event: 'display-(sleep|wake|on|off)'/);
  assert.doesNotMatch(mainSrc, /user-did-become-active|unlock-screen/);
  const spec = fs.readFileSync(path.join(here, "..", "docs", "specs", "minion-live.md"), "utf8");
  assert.match(spec, /display-on: not wired \(E74\)/);
  assert.doesNotMatch(fs.readFileSync(path.join(here, "live.mjs"), "utf8"), /user-did-become-active|unlock-screen/);
});

test("pin (aw) A324: fork (C) not taken: Claude Desktop with fresh Chat/Cowork-style logs is never on the list", async () => {
  const x = world();
  x.log({ last: NOW - 3_000 });
  const ps = "  200  1 Sat 12 Dec 10:00:00 2026  12.0 /Applications/Claude.app/Contents/MacOS/Claude\n  201  200 Sat 12 Dec 10:00:00 2026  8.0 /Applications/Claude.app/Contents/Frameworks/Claude Helper.app/Contents/MacOS/Claude Helper\n";
  const s = await liveOf(probeOf(x, ps)).l.round();
  assert.deepEqual(s.list, []);
  assert.equal(s.rows.length, 0);
  assert.equal(iconGreen(s), false);
  assert.doesNotMatch(fs.readFileSync(path.join(here, "live.mjs"), "utf8"), /desktop/i);
});

// E74 review round (b159aca findings 1, 2, 6). NO-FOLD: scheduler edge cases of tray/live.mjs with a probe that answers on demand and fake timers.
const settle = () => new Promise((r) => setImmediate(r));

test("E74 fix 1 A322: a round in flight across sleep is never published after wake; wake runs a fresh round", async () => {
  const x = world();
  x.log({ last: NOW - 5_000, start: NOW - 7_200_000 + 5_000 });
  const inner = probeOf(x, CLAUDE());
  const answer = [];
  const { l, rounds } = liveOf(() => new Promise((r) => answer.push(r)));
  const old = l.round();
  l.sleep();
  const fresh = l.wake();
  answer[0](await inner()); // the pre-sleep round answers after wake: a working claude as of before the sleep
  await old;
  await settle();
  assert.ok(!rounds.some((s) => s.status === "ok"), "the pre-sleep rows were never published");
  assert.equal(answer.length, 2, "wake ran a round of its own");
  answer[1]([]);
  await fresh;
  assert.equal(l.snapshot().status, "ok");
  assert.deepEqual(l.snapshot().list, [], "the fresh round's answer, not the pre-sleep one");
});

test("E74 fix 2 A321/A322: a round that never answers goes unknown at the deadline, the scheduler re-arms, and its late answer is discarded", async () => {
  const x = world();
  x.log({ last: NOW - 5_000, start: NOW - 7_200_000 + 5_000 });
  const inner = probeOf(x, CLAUDE());
  let n = 0, late;
  const { l, clock, rounds } = liveOf(() => (++n === 1 ? inner() : new Promise((r) => { late = r; })));
  assert.equal(iconGreen(await l.start()), true);
  clock.fire(); // the 60 s timer: round 2 starts and hangs (ps that never exits, accounts that never answer)
  await settle();
  assert.deepEqual([...clock.timers.values()].map((t) => t.ms), [15_000], "the hung round has a deadline");
  await clock.fire();
  await settle();
  assert.equal(l.snapshot().status, "unknown");
  assert.equal(iconGreen(rounds.at(-1)), false, "template at the deadline, not the last green");
  assert.deepEqual([...clock.timers.values()].map((t) => t.ms), [60_000], "a next round is scheduled");
  const published = rounds.length;
  late(await inner());
  await settle();
  assert.equal(rounds.length, published, "the timed-out round's late answer is never published");
  assert.equal(l.snapshot().status, "unknown");
});

test("E74 fix 6: a working row with no place keeps its since across rounds", () => {
  const r = { harness: "claude", cwd: "/x", pid: 7, state: "working", children: [] };
  const a = live.workingList([r], 1_000);
  assert.equal(live.workingList([r], 5_000, a)[0].since, 1_000);
});

test("E74 review 3 A322: a probe still pending after its deadline is never joined by a second one; the round reports unknown and re-arms", async () => {
  let n = 0, release;
  const { l, clock } = liveOf(() => { n++; return new Promise((r) => { release = r; }); });
  l.round();
  await settle();
  await clock.fire(); // the 15 s deadline: unknown, probe 1 still running
  await settle();
  assert.equal(l.snapshot().status, "unknown");
  clock.fire(); // the 60 s timer
  await settle();
  assert.equal(n, 1, "no second probe while the first is pending");
  assert.equal(l.snapshot().status, "unknown");
  assert.deepEqual([...clock.timers.values()].map((t) => t.ms), [60_000], "re-armed");
  release([]);
  await settle();
  l.round();
  await settle();
  assert.equal(n, 2, "once the pending probe settled a round probes again");
});

test("E74 review 4 A322: a round queued behind a settling one does not probe if the Mac slept or the host stopped meanwhile", async () => {
  for (const halt of ["sleep", "stop"]) {
    let n = 0, answer;
    const { l } = liveOf(() => { n++; return new Promise((r) => { answer = r; }); });
    l.round();
    l.sleep();
    l.wake(); // queued behind the in-flight round
    l[halt]();
    answer([]);
    await settle();
    await settle();
    assert.equal(n, 1, `${halt}: no probe after the halt`);
  }
});
