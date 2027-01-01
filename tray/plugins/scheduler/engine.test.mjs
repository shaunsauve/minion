// PLUG-3 (SC1, SC4-SC11): the engine against a fake exec and a fake clock. No real agent CLI is ever started.
process.env.TZ = "America/Los_Angeles";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createEngine, sessionsForProject } from "./engine.mjs";
import { makeClock } from "../testkit.mjs";
import { assertMode } from "../../testkit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

const T0 = new Date(2026, 11, 14, 7, 0).getTime(); // Mon 2026-12-14 07:00 local
const MIN = 60_000;
const settle = async (n = 5) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

// A fake exec: each call is recorded and returns a child the test drives. `stubborn` ignores SIGTERM.
function fakeExec(state) {
  const calls = [];
  const exec = async (cmd, args, opts) => {
    const c = { cmd, args, opts, kills: [], out: new Set(), exits: new Set(), stubborn: false, done: false };
    c.emit = (data, stream = "stdout") => c.out.forEach((f) => f({ stream, data }));
    c.exit = (code = 0, signal = null) => { if (c.done) return; c.done = true; c.exits.forEach((f) => f({ code, signal })); };
    calls.push(c);
    if (cmd === "tmux") {
      setImmediate(() => {
        if (c.done) return;
        if (args[0] === "list-panes" || args[0] === "list-sessions") {
          const text = typeof state?.tmuxText === "function" ? state.tmuxText() : (state?.tmuxText ?? "");
          if (text) c.emit(text);
          c.exit(0);
        } else {
          c.exit(0);
        }
      });
    }
    return {
      pid: 1000 + calls.length,
      onOutput: (f) => c.out.add(f), onExit: (f) => c.exits.add(f),
      kill: (sig) => { c.kills.push(sig ?? "SIGTERM"); if (!c.stubborn || sig === "SIGKILL") c.exit(null, sig ?? "SIGTERM"); },
    };
  };
  return { exec, calls };
}

function world({ dir, clock, prefs = {}, projectsList, accountsList, which = (c) => `/usr/local/bin/${c}` } = {}) {
  const dataDir = dir ?? fs.mkdtempSync(path.join(os.tmpdir(), "minion-sched-"));
  const projDir = fs.mkdtempSync(path.join(os.tmpdir(), "minion-proj-"));
  clock ??= makeClock(T0);
  const w = {
    dataDir, clock, projDir, notes: [], prefs, tmuxText: "", workingPids: [],
    projects: projectsList ?? [{ id: "p1", name: "acme", path: projDir }],
    accounts: accountsList ?? [{ id: "a1", provider: "claude", name: "Max", launchEnv: { CLAUDE_CONFIG_DIR: "/h/a1" } }],
  };
  const fx = fakeExec(w);
  w.execs = fx.calls;
  w.make = () => createEngine({
    dataDir, now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, exec: fx.exec,
    projects: async () => w.projects, accounts: async () => w.accounts, notify: (n) => { w.notes.push(n.body); w.notes.last = n; },
    getPrefs: async () => w.prefs, which, workingNow: () => w.workingPids,
  });
  w.eng = w.make();
  return w;
}
const draft = (o = {}) => ({
  name: "nightly-review", project: "p1", agent: { cli: "claude", account: "a1", model: "sonnet", permissionMode: "default" },
  prompt: "Review yesterday's commits", when: { kind: "interval", everyMin: 15 }, timeoutMin: 30, ...o,
});
// SC1: show the command, then enable.
async function enable(eng, d = draft()) {
  const p = await eng.preview(d);
  return eng.save({ ...d, id: p.id, enabled: true });
}
const runsOf = (w, id) => w.eng.runsOf(id);

test("SC1: enabling needs the command to have been shown; the preview is exactly what exec receives", async () => {
  const w = world(); await w.eng.start();
  await assert.rejects(() => w.eng.save({ ...draft(), enabled: true }), /show the exact command/);
  const p = await w.eng.preview(draft());
  assert.match(p.text, /^CLAUDE_CONFIG_DIR=\/h\/a1 claude -p /);
  assert.match(p.text, /--permission-prompts none/);
  assert.match(p.text, /--model sonnet in /);
  assert.match(p.args[1], /\.minion\/schedule-results\//);
  const s = await w.eng.save({ ...draft(), id: p.id, enabled: true });
  assert.equal(s.enabled, true);
  // changing a value that is part of the command takes the approval away
  await assert.rejects(() => w.eng.save({ ...draft({ prompt: "something else" }), id: s.id, enabled: true }), /show the exact command/);
  await w.eng.runNow(s.id); await settle();
  assert.equal(w.execs.length, 1);
  assert.deepEqual({ cmd: w.execs[0].cmd, args: w.execs[0].args, env: w.execs[0].opts.env, cwd: w.execs[0].opts.cwd }, { cmd: p.cmd, args: p.args, env: p.env, cwd: p.cwd });
  w.execs[0].exit(0); await settle();
  const file = path.join(w.dataDir, "jobs.json");
  assertMode(assert, file, 0o600);
});

test("SC1: a schedule never shown cannot be run now either", async () => {
  const w = world(); await w.eng.start();
  const s = await w.eng.save(draft());
  await assert.rejects(() => w.eng.runNow(s.id), /show the exact command/);
  assert.equal(w.execs.length, 0);
});

test("unsupported CLI is refused at preview, save and enable (SC2)", async () => {
  const w = world(); await w.eng.start();
  for (const cli of ["codex", "gemini", "minimax"]) {
    const d = draft({ agent: { cli, account: null } });
    await assert.rejects(() => w.eng.preview(d), /unsupported/);
    await assert.rejects(() => w.eng.save({ ...d, enabled: true }), /unsupported/);
  }
  assert.equal(w.execs.length, 0);
});

test("SC4: a run that comes due while the previous one runs is skipped, once-a-day notified, and never overlaps", async () => {
  const w = world(); await w.eng.start();
  const s = await enable(w.eng, draft({ timeoutMin: 240 }));
  await w.eng.runNow(s.id); await settle();
  await w.clock.advance(15 * MIN);          // due, still running
  await w.clock.advance(15 * MIN);          // due again
  assert.equal(w.execs.length, 1);
  const skipped = runsOf(w, s.id).filter((r) => r.result === "skipped");
  assert.equal(skipped.length, 2);
  assert.equal(skipped[0].detail, "skipped: still running");
  assert.equal(w.notes.filter((n) => /skipped/.test(n)).length, 1, "skipped notifies once per day per schedule (SC11)");
  w.execs[0].exit(0); await settle();
  await w.clock.advance(15 * MIN);
  assert.equal(w.execs.length, 2, "once the first finished the next one starts");
  w.execs[1].exit(0); await settle();
});

test("SC4: at most 3 runs at once; a fourth waits for a slot", async () => {
  const w = world(); await w.eng.start();
  for (const n of ["a", "b", "c", "d"]) await enable(w.eng, draft({ name: n }));
  await w.clock.advance(15 * MIN);
  assert.equal(w.execs.length, 3);
  w.execs[0].exit(0); await settle();
  assert.equal(w.execs.length, 4);
  for (const c of w.execs) c.exit(0);
  await settle();
});

test("SC4: four concurrent runNow leave one waiting for a slot (NO-FOLD: engine-cap)", async () => {
  const w = world(); await w.eng.start();
  const saved = [];
  for (const n of ["a", "b", "c", "d"]) saved.push(await enable(w.eng, draft({ name: n })));
  for (const s of saved) await w.eng.runNow(s.id);
  await settle();
  assert.equal(w.execs.length, 3, "four runNow must leave only 3 live");
  assert.equal(w.eng._running.size, 3);
  const waiting = saved.find((s) => !w.eng._running.has(s.id));
  assert.ok(waiting, "fourth schedule is not running");
  const listed = await w.eng.list();
  assert.equal(listed.jobs.find((j) => j.id === waiting.id)?.running, false);
  w.execs[0].exit(0); await settle();
  assert.equal(w.execs.length, 4);
  assert.ok(w.eng._running.has(waiting.id), "queued schedule starts after a slot frees");
  for (const c of w.execs) c.exit(0);
  await settle();
});

test("SC7: Minion starts 40 min after a due time: one run. Several missed steps collapse to one run (SC7)", async () => {
  const w = world({ prefs: { graceHours: 2 } }); await w.eng.start();
  const s = await enable(w.eng, draft({ when: { kind: "daily", time: "07:30" } }));
  await w.eng.stop();
  await w.clock.advance(40 * MIN + 30 * MIN); // 07:00 -> 08:10: no timer runs while stopped (asleep)
  const eng2 = w.make(); await eng2.start(); await settle();
  assert.equal(w.execs.length, 1, "within the 2 h grace it runs once");
  w.execs[0].exit(0); await settle();
  const list = await eng2.list();
  assert.ok(Date.parse(list.schedules[0].nextRun) > w.clock.now(), "nextRun moved to a future time");
  assert.equal(Date.parse(list.schedules[0].nextRun), new Date(2026, 11, 15, 7, 30).getTime());
  assert.equal(eng2.runsOf(s.id).filter((r) => r.result === "missed").length, 0);
});

test("SC7: woken outside the grace window is recorded missed and never runs; a long sleep over many intervals is not a burst", async () => {
  const w = world({ prefs: { graceHours: 2 } }); await w.eng.start();
  const s = await enable(w.eng, draft({ when: { kind: "daily", time: "07:30" } }));
  await w.eng.stop();
  await w.clock.advance(4 * 60 * MIN); // 11:00
  const eng2 = w.make(); await eng2.start(); await settle();
  assert.equal(w.execs.length, 0);
  const missed = eng2.runsOf(s.id).filter((r) => r.result === "missed");
  assert.equal(missed.length, 1);
  assert.match(missed[0].detail, /missed 2026-12-14T07:30/);

  const w2 = world({ prefs: { graceHours: 24 } }); await w2.eng.start();
  await enable(w2.eng, draft({ when: { kind: "interval", everyMin: 15 } }));
  await w2.eng.stop();
  await w2.clock.advance(3 * 60 * MIN);
  const e2 = w2.make(); await e2.start(); await settle();
  assert.equal(w2.execs.length, 1, "twelve missed steps, one run");
  w2.execs[0].exit(0); await settle();
});

test("SC7: the wake event re-checks due schedules", async () => {
  const w = world({ prefs: { graceHours: 2 } }); await w.eng.start();
  await enable(w.eng, draft({ when: { kind: "daily", time: "07:30" } }));
  w.eng._running.clear(); // nothing is running; the timer is replaced by an explicit wake after a long advance of the plain clock
  await w.clock.advance(30 * MIN);
  await settle();
  assert.equal(w.execs.length, 1, "the 07:30 timer ran it");
  w.execs[0].exit(0); await settle();
  await w.eng.wake(); await settle();
  assert.equal(w.execs.length, 1, "wake with nothing due starts nothing");
});

test("SC10: a run is killed at its timeout: SIGTERM, then SIGKILL 10 s later; recorded timed out (SC11 notified)", async () => {
  const w = world(); await w.eng.start();
  const s = await enable(w.eng, draft({ timeoutMin: 1, when: { kind: "dates", dates: ["2030-01-01T00:00"] } }));
  await w.eng.runNow(s.id); await settle();
  w.execs[0].stubborn = true;
  await w.clock.advance(59_000);
  assert.deepEqual(w.execs[0].kills, []);
  await w.clock.advance(1_000);
  assert.deepEqual(w.execs[0].kills, ["SIGTERM"]);
  await w.clock.advance(10_000);
  assert.deepEqual(w.execs[0].kills, ["SIGTERM", "SIGKILL"]);
  await settle();
  const r = w.eng.runsOf(s.id)[0];
  assert.equal(r.result, "timed out");
  assert.ok(w.notes.includes("nightly-review failed: timed out"), w.notes.join("|"));
  assert.equal(w.eng._running.size, 0);
});

test("SC10: cancel kills the run and records cancelled; Minion quit cancels with its reason", async () => {
  const w = world(); await w.eng.start();
  const s = await enable(w.eng, draft({ when: { kind: "dates", dates: ["2030-01-01T00:00"] } }));
  await w.eng.runNow(s.id); await settle();
  assert.equal(w.eng.cancel(s.id), true);
  await settle();
  assert.deepEqual(w.execs[0].kills, ["SIGTERM"]);
  assert.equal(w.eng.runsOf(s.id)[0].result, "cancelled");
  assert.equal(w.eng.cancel(s.id), false, "nothing left to cancel");

  await w.eng.runNow(s.id); await settle();
  await w.eng.stop(); await settle();
  const r = w.eng.runsOf(s.id)[0];
  assert.equal(r.result, "cancelled");
  assert.equal(r.detail, "Minion quit");
});

test("SC9: output is logged 0600 under runs/<schedule>/; the log never repeats the prompt; capped at 5 MB with [truncated]", async () => {
  const w = world(); await w.eng.start();
  const s = await enable(w.eng, draft({ when: { kind: "dates", dates: ["2030-01-01T00:00"] } }));
  await w.eng.runNow(s.id); await settle();
  w.execs[0].emit("hello out\n"); w.execs[0].emit("bad err\n", "stderr");
  w.execs[0].exit(1); await settle();
  const r = w.eng.runsOf(s.id)[0];
  assert.equal(r.result, "failed"); assert.equal(r.detail, "exit 1");
  const text = w.eng.logOf(s.id, r.id);
  assert.match(text, /hello out/); assert.match(text, /bad err/); assert.match(text, /\[failed: exit 1\]/);
  assert.ok(!text.includes("Review yesterday"), "prompts live only in jobs.json");
  assert.match(text, /\/usr\/local\/bin\/claude/, "the resolved absolute path is logged (SC8)");
  const f = path.join(w.dataDir, "runs", s.id, `${r.id}.log`);
  assertMode(assert, f, 0o600);
  assert.ok(w.notes.includes("nightly-review failed: exit 1"));

  await w.eng.runNow(s.id); await settle();
  const big = "x".repeat(1024 * 1024);
  for (let i = 0; i < 7; i++) w.execs[1].emit(big);
  w.execs[1].exit(0); await settle();
  const r2 = w.eng.runsOf(s.id)[0];
  const size = fs.statSync(path.join(w.dataDir, "runs", s.id, `${r2.id}.log`)).size;
  assert.ok(size < 5 * 1024 * 1024 + 1000, `size ${size}`);
  assert.match(w.eng.logOf(s.id, r2.id), /\[truncated\]/);
});

test("SC9: only the last keepRuns logs are kept, and none older than 30 days", async () => {
  const w = world({ prefs: { keepRuns: 2 } }); await w.eng.start();
  const s = await enable(w.eng, draft({ when: { kind: "dates", dates: ["2030-01-01T00:00"] } }));
  for (let i = 0; i < 4; i++) { await w.eng.runNow(s.id); await settle(); w.execs[i].exit(0); await settle(); await w.clock.advance(MIN); }
  const dir = path.join(w.dataDir, "runs", s.id);
  assert.equal(w.eng.runsOf(s.id).length, 2);
  assert.equal(fs.readdirSync(dir).filter((f) => f.endsWith(".log")).length, 2);
  // 31 days later (Minion not running), the survivors are older than 30 days and go on the next recorded run
  await w.eng.stop();
  await w.clock.advance(31 * 24 * 60 * MIN);
  const old = w.eng.runsOf(s.id).map((r) => r.id);
  const e2 = w.make(); await e2.start();
  await e2.runNow(s.id); await settle(); w.execs.at(-1).exit(0); await settle();
  const after = e2.runsOf(s.id);
  assert.equal(after.length, 1);
  for (const id of old) assert.ok(!fs.existsSync(path.join(dir, `${id}.log`)), "old log removed");
});

test("SC8: a missing project, a removed login, a CLI off PATH each record failed, start nothing, and notify", async () => {
  const w = world(); await w.eng.start();
  const s = await enable(w.eng, draft({ when: { kind: "dates", dates: ["2030-01-01T00:00"] } }));
  w.projects = [];
  await w.eng.runNow(s.id); await settle();
  assert.equal(w.eng.runsOf(s.id)[0].detail, "project not found");
  w.projects = [{ id: "p1", name: "acme", path: "/definitely/not/here" }];
  await w.clock.advance(MIN); await w.eng.runNow(s.id); await settle();
  assert.equal(w.eng.runsOf(s.id)[0].detail, "project folder missing");
  w.projects = [{ id: "p1", name: "acme", path: w.projDir }]; w.accounts = [];
  await w.clock.advance(MIN); await w.eng.runNow(s.id); await settle();
  assert.equal(w.eng.runsOf(s.id)[0].detail, "login not found");
  assert.equal(w.execs.length, 0);
  assert.ok(w.notes.includes("nightly-review failed: project folder missing"));
  assert.equal(w.notes.last.why, "login_missing");
  const logged = fs.readFileSync(path.join(w.dataDir, "notify.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
  assert.equal(logged.at(-1).why, "login_missing");
  assert.equal(logged.at(-1).sent, true);

  const nopath = world({ which: () => null }); await nopath.eng.start();
  const s2 = await enable(nopath.eng, draft({ when: { kind: "dates", dates: ["2030-01-01T00:00"] } }));
  await nopath.eng.runNow(s2.id); await settle();
  assert.equal(nopath.eng.runsOf(s2.id)[0].detail, "claude is not on PATH");
  assert.equal(nopath.execs.length, 0);
});

test("SC11: a good run notifies 'finished (N min)'; lastRun and nextRun survive a restart (SC5)", async () => {
  const w = world(); await w.eng.start();
  const s = await enable(w.eng, draft({ when: { kind: "daily", time: "09:00" } }));
  await w.eng.runNow(s.id); await settle();
  await w.clock.advance(4 * MIN);
  w.execs[0].exit(0); await settle();
  assert.ok(w.notes.includes("nightly-review finished (4 min)"), w.notes.join("|"));
  const e2 = w.make(); await e2.start();
  const listed2 = await e2.list();
  assert.equal(listed2.jobs[0].lastRun.result, "ok");
  assert.equal(listed2.jobs[0].prompt, "Review yesterday's commits");
  assert.equal(listed2.schedules[0].nextRun, "2026-12-14T09:00:00-08:00");
});

test("remove deletes the schedule and its logs; a running schedule cannot be removed", async () => {
  const w = world(); await w.eng.start();
  const s = await enable(w.eng, draft({ when: { kind: "dates", dates: ["2030-01-01T00:00"] } }));
  await w.eng.runNow(s.id); await settle();
  assert.throws(() => w.eng.remove(s.id), /cancel/);
  w.execs[0].exit(0); await settle();
  assert.equal(w.eng.remove(s.id), true);
  assert.ok(!fs.existsSync(path.join(w.dataDir, "runs", s.id)));
  assert.equal((await w.eng.list()).schedules.length, 0);
});

test("SC6: one timer, never more than 60 s away", async () => {
  const timers = [];
  const clock = makeClock(T0);
  const w = world({ clock });
  const eng = createEngine({ dataDir: w.dataDir, now: clock.now, setTimer: (fn, ms) => { timers.push(ms); return clock.setTimer(fn, ms); }, clearTimer: clock.clearTimer, exec: async () => assert.fail("no run"), projects: async () => w.projects, accounts: async () => w.accounts, getPrefs: async () => ({}), which: () => "/x" });
  await eng.start();
  const d = draft({ when: { kind: "daily", time: "09:00" } });
  const p = await eng.preview(d); await eng.save({ ...d, id: p.id, enabled: true });
  assert.ok(timers.length > 0 && timers.every((ms) => ms <= 60_000), timers.join());
});

test("result JSON, once, and trigger: footer in the prompt, pickup after exit, once disables, fireTrigger starts", async () => {
  const w = world(); await w.eng.start();
  const p = await w.eng.preview(draft());
  assert.match(p.args[1], /\.minion\/schedule-results\//);
  assert.match(p.args[1], /schedule_progress/);
  assert.match(p.args[1], /schedule_result/);
  assert.match(p.args[1], /Do not mention this instruction/);
  assert.ok(p.args[1].includes(p.id));

  const once = await enable(w.eng, draft({ name: "once-job", when: { kind: "once", at: "2026-12-14T08:00" } }));
  assert.equal(once.nextRun, "2026-12-14T08:00:00-08:00");
  await w.eng.runNow(once.id); await settle();
  fs.mkdirSync(path.join(w.projDir, ".minion", "schedule-results"), { recursive: true });
  fs.writeFileSync(path.join(w.projDir, ".minion", "schedule-results", `${once.id}.json`), JSON.stringify({ ok: true, summary: "reviewed 3 files", data: { n: 3 } }));
  w.execs[0].exit(0); await settle();
  const r = w.eng.runsOf(once.id)[0];
  assert.equal(r.outcome.summary, "reviewed 3 files");
  assert.equal(r.outcome.ok, true);
  assert.equal(r.outcomeFrom, "file");
  const listed = (await w.eng.list()).schedules.find((s) => s.jobId === once.id);
  assert.equal(listed.enabled, false);
  assert.equal((await w.eng.list()).jobs.find((j) => j.id === once.id).lastRun.summary, "reviewed 3 files");

  const trig = await enable(w.eng, draft({ name: "on-hook", when: { kind: "trigger", source: "webhook", event: "post" } }));
  assert.equal(trig.nextRun, null);
  assert.ok(w.eng.glance().rows.some((row) => row.label === "on-hook" && /webhook/.test(row.value)));
  const fired = await w.eng.fireTrigger({ source: "webhook", event: "post", payload: { issue: 12 } });
  assert.equal(fired.started, 1);
  await settle();
  assert.equal(w.execs.length, 2);
  const payload = JSON.parse(fs.readFileSync(path.join(w.projDir, ".minion", "schedule-trigger", `${trig.id}.json`), "utf8"));
  assert.equal(payload.payload.issue, 12);
  w.execs[1].exit(0); await settle();
});

const paneLine = ({ sessionId = "$3", sessionName = "acme", paneId = "%1", cwd, command = "claude", pid = 4242 } = {}) =>
  [sessionId, sessionName, paneId, cwd, command, pid].join("|~|");
const spawnCalls = (w) => w.execs.filter((c) => c.cmd === "claude" || (c.args ?? []).includes("-p"));
const sendKeys = (w) => w.execs.filter((c) => c.cmd === "tmux" && c.args[0] === "send-keys");
const attachOf = (w, extra = {}) => draft({ runHow: { kind: "attach", tmuxSessionId: "$3", cwd: w.projDir }, ...extra });

test("T-SCHED-RUNHOW: stored default + missing runHow stay default and New (SC3)", async () => {
  const w = world(); await w.eng.start();
  const s = await w.eng.save(draft());
  assert.equal(s.agent.permissionMode, "default");
  assert.equal(s.runHow.kind, "new");
  const disk = JSON.parse(fs.readFileSync(path.join(w.dataDir, "jobs.json"), "utf8")).jobs[0];
  assert.equal(disk.agent.permissionMode, "default");
  assert.equal(disk.runHow.kind, "new");
});

test("T-SCHED-RUNHOW: attach preview is inject, not -p; hash includes runHow (SC1, SC17)", async () => {
  const w = world(); await w.eng.start();
  w.tmuxText = paneLine({ cwd: w.projDir, sessionName: "acme" });
  const d = attachOf(w);
  const p = await w.eng.preview(d);
  assert.match(p.text, /inject|send-keys/);
  assert.match(p.text, /\$3/);
  assert.match(p.text, /acme/);
  assert.doesNotMatch(p.text, /(^|\s)-p(\s|$)/);
  const s = await w.eng.save({ ...d, id: p.id, enabled: true });
  assert.equal(s.enabled, true);
  await assert.rejects(() => w.eng.save({ ...d, id: s.id, enabled: true, runHow: { kind: "new" } }), /show the exact command/);
});

test("T-SCHED-RUNHOW: session gone records failed and never spawns -p (SC17)", async () => {
  const w = world(); await w.eng.start();
  w.tmuxText = "";
  const s = await enable(w.eng, attachOf(w));
  await w.eng.runNow(s.id); await settle(); await settle();
  const run = w.eng.runsOf(s.id)[0];
  assert.equal(run.detail, "session gone");
  assert.equal(run.result, "failed");
  assert.equal(spawnCalls(w).length, 0);
  assert.equal(sendKeys(w).length, 0);
});

test("T-SCHED-RUNHOW: pane cwd mismatch does not inject (SC17)", async () => {
  const w = world(); await w.eng.start();
  w.tmuxText = paneLine({ cwd: path.join(os.tmpdir(), "minion-other-cwd"), sessionId: "$3" });
  const s = await enable(w.eng, attachOf(w));
  await w.eng.runNow(s.id); await settle(); await settle();
  const run = w.eng.runsOf(s.id)[0];
  assert.equal(run.detail, "pane cwd mismatch");
  assert.equal(spawnCalls(w).length, 0);
  assert.equal(sendKeys(w).length, 0);
});

test("T-SCHED-RUNHOW: still working after 15s is skipped: session busy, no C-c (SC17)", async () => {
  const w = world(); await w.eng.start();
  w.tmuxText = paneLine({ cwd: w.projDir, command: "claude", pid: 4242 });
  w.workingPids = [4242];
  const s = await enable(w.eng, attachOf(w));
  await w.eng.runNow(s.id); await settle();
  await w.clock.advance(15_000); await settle();
  const run = w.eng.runsOf(s.id)[0];
  assert.equal(run.result, "skipped");
  assert.equal(run.detail, "session busy");
  assert.equal(sendKeys(w).length, 0);
  assert.equal(spawnCalls(w).length, 0);
  assert.ok(!w.execs.some((c) => (c.args ?? []).some((a) => a === "C-c" || a === "C-c")));
});

test("T-SCHED-RUNHOW: idle attach send-keys -l to pane_id, never -p (SC17)", async () => {
  const w = world(); await w.eng.start();
  w.tmuxText = paneLine({ cwd: w.projDir, paneId: "%4", command: "claude", pid: 99 });
  const s = await enable(w.eng, attachOf(w));
  await w.eng.runNow(s.id); await settle(); await w.clock.advance(1000); await settle();
  const keys = sendKeys(w);
  assert.ok(keys.length >= 2, "literal prompt then Enter");
  assert.deepEqual(keys[0].args.slice(0, 4), ["send-keys", "-t", "%4", "-l"]);
  assert.equal(keys[0].args[4], "--");
  assert.match(keys[0].args[5], /Review yesterday/);
  assert.deepEqual(keys[1].args, ["send-keys", "-t", "%4", "Enter"]);
  assert.equal(spawnCalls(w).length, 0);
  assert.ok(!w.execs.some((c) => (c.args ?? []).includes("C-c")));
  assert.equal(w.eng.runsOf(s.id)[0].result, "ok");
});

test("T-SCHED-RUNHOW: picker keeps only sessions whose pane cwd is the project", () => {
  const panes = [
    { sessionId: "$1", sessionName: "here", cwd: "/p", paneId: "%0" },
    { sessionId: "$2", sessionName: "other", cwd: "/q", paneId: "%1" },
  ];
  const got = sessionsForProject(panes, "/p");
  assert.deepEqual(got.map((s) => [s.id, s.name]), [["$1", "here"]]);
});

test("SC18: progress for an idle id is refused; live matching cwd stores summary; wrong project is refused; finish window then idle forge", async () => {
  const w = world(); await w.eng.start();
  const s = await enable(w.eng, draft({ when: { kind: "dates", dates: ["2030-01-01T00:00"] } }));
  assert.throws(() => w.eng.scheduleProgress({ scheduleId: s.id, summary: "forged" }, { cwd: w.projDir }), /not running/);
  assert.equal((await w.eng.list()).jobs[0].progress, null);

  await w.eng.runNow(s.id); await settle();
  assert.equal(w.eng._running.size, 1);
  assert.throws(() => w.eng.scheduleProgress({ scheduleId: s.id, summary: "nope" }, { cwd: "" }), /missing cwd/);
  const other = fs.mkdtempSync(path.join(os.tmpdir(), "minion-other-"));
  assert.throws(() => w.eng.scheduleProgress({ scheduleId: s.id, summary: "nope" }, { cwd: other }), /cwd mismatch/);
  assert.equal((await w.eng.list()).jobs[0].progress, null);
  assert.deepEqual(w.eng.scheduleProgress({ scheduleId: s.id, summary: "reviewed 3 files" }, { cwd: w.projDir }), { ok: true });
  const listed = (await w.eng.list()).jobs[0];
  assert.equal(listed.running, true);
  assert.equal(listed.progress, "reviewed 3 files");
  assert.ok(w.eng.glance().rows.some((row) => row.label === s.name && row.value === "reviewed 3 files"));

  assert.deepEqual(w.eng.scheduleResult({ scheduleId: s.id, ok: true, summary: "done via mcp" }, { cwd: w.projDir }), { ok: true });
  w.execs[0].exit(0); await settle();
  const after = (await w.eng.list()).jobs[0];
  assert.equal(after.running, false);
  assert.equal(after.lastRun.summary, "done via mcp");
  assert.equal(after.lastRun.ok, true);
  assert.equal(w.eng.runsOf(s.id)[0].outcome.summary, "done via mcp");
  assert.equal(w.eng.runsOf(s.id)[0].result, "ok");
  assert.equal(w.eng.runsOf(s.id)[0].progress, "reviewed 3 files");
  assert.equal(w.eng.runsOf(s.id)[0].outcomeFrom, "mcp");
  const listedPrompt = (await w.eng.list()).jobs[0].prompt;
  assert.equal(listedPrompt, "Review yesterday's commits");
  assert.doesNotMatch(listedPrompt, /schedule_progress|Do not mention this instruction/);

  assert.deepEqual(w.eng.scheduleResult({ scheduleId: s.id, ok: false, summary: "late" }, { cwd: w.projDir }), { ok: true }, "finish window still accepts");
  assert.equal(w.eng.runsOf(s.id)[0].outcome.summary, "late");
  await w.clock.advance(60_000); await settle();
  assert.throws(() => w.eng.scheduleResult({ scheduleId: s.id, ok: true, summary: "forge" }, { cwd: w.projDir }), /not running/);
  assert.equal(w.eng.runsOf(s.id)[0].outcome.summary, "late");
  fs.rmSync(other, { recursive: true, force: true });
});

test("SC18: missing MCP result is not a failed run; file fallback still applies", async () => {
  const w = world(); await w.eng.start();
  const s = await enable(w.eng, draft({ name: "no-mcp", when: { kind: "dates", dates: ["2030-01-01T00:00"] } }));
  await w.eng.runNow(s.id); await settle();
  assert.ok(w.eng.glance().rows.some((row) => row.label === "no-mcp" && row.value === "working"));
  w.execs[0].exit(0); await settle();
  const listed = (await w.eng.list()).jobs.find((x) => x.id === s.id);
  assert.equal(listed.lastRun.result, "ok");
  assert.equal(listed.lastRun.summary, null);
  assert.equal(w.eng.runsOf(s.id)[0].result, "ok");
  assert.equal(w.eng.runsOf(s.id)[0].outcomeFrom, undefined);
});

function balancedObject(src, from) {
  const start = src.indexOf("{", from);
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  return "";
}
function propValue(objLit, name) {
  const m = objLit.match(new RegExp(`\\b${name}\\s*:`));
  if (!m) return null;
  let i = m.index + m[0].length;
  while (i < objLit.length && /\s/.test(objLit[i])) i++;
  const begin = i;
  let depth = 0;
  for (; i < objLit.length; i++) {
    const c = objLit[i];
    if ("{[(".includes(c)) depth++;
    else if (")]}".includes(c)) { if (depth === 0) break; depth--; }
    else if (c === "," && depth === 0) break;
  }
  return objLit.slice(begin, i).trim();
}

test("T-SCHED-JOBENT: job entity vs 1:1 clock (ab)", async () => {
  const w = world(); await w.eng.start();
  const jobDraft = {
    name: "nightly-review", project: "p1",
    agent: { cli: "claude", account: "a1", model: "sonnet", permissionMode: "default" },
    prompt: "Review yesterday's commits", timeoutMin: 30,
  };
  const job = await w.eng.save(jobDraft);
  const a = await w.eng.saveSchedule({ jobId: job.id, when: { kind: "daily", time: "07:30" }, enabled: false });
  const b = await w.eng.saveSchedule({ jobId: job.id, when: { kind: "daily", time: "19:00" }, enabled: false });
  const listed = await w.eng.list();
  assert.equal(listed.jobs.length, 1);
  assert.equal(listed.schedules.length, 2);
  assert.equal(listed.schedules[0].jobId, job.id);
  assert.equal(listed.schedules[1].jobId, job.id);
  assert.equal(listed.jobs[0].id, job.id);
  for (const s of listed.schedules) {
    assert.ok(s.when && s.jobId && typeof s.enabled === "boolean");
    assert.equal(s.prompt, undefined);
    assert.equal(s.project, undefined);
    assert.equal(s.agent, undefined);
  }
  const disk = JSON.parse(fs.readFileSync(path.join(w.dataDir, "jobs.json"), "utf8"));
  assert.equal(disk.version, 2);
  assert.equal(disk.jobs.length, 1);
  assert.equal(disk.schedules.length, 2);
  assert.equal((await w.eng.list()).jobs.filter((j) => j.id === job.id).length, 1);
  assert.equal(listed.schedules.filter((s) => s.jobId === job.id).length, 2);
  assert.notEqual(a.id, b.id);
  assert.notEqual(a.id, job.id);

  const lonely = await w.eng.save({ ...jobDraft, name: "unscheduled" });
  const after = await w.eng.list();
  assert.ok(after.jobs.some((j) => j.id === lonely.id));
  assert.equal(after.schedules.filter((s) => s.jobId === lonely.id).length, 0);

  await assert.rejects(() => w.eng.saveSchedule({ when: { kind: "daily", time: "08:00" } }), /job/i);
  await assert.rejects(() => w.eng.saveSchedule({ jobId: "no-such-job", when: { kind: "daily", time: "08:00" } }), /job/i);

  const skipW = world(); await skipW.eng.start();
  const skipJob = await skipW.eng.save({ ...jobDraft, timeoutMin: 240 });
  const pSkip = await skipW.eng.preview(skipJob);
  await skipW.eng.saveSchedule({ jobId: skipJob.id, when: { kind: "interval", everyMin: 15 }, enabled: true, approved: pSkip.hash });
  await skipW.eng.saveSchedule({ jobId: skipJob.id, when: { kind: "interval", everyMin: 15 }, enabled: true, approved: pSkip.hash });
  const other = await skipW.eng.save({ ...jobDraft, name: "other-job", timeoutMin: 240 });
  const pOther = await skipW.eng.preview(other);
  await skipW.eng.saveSchedule({ jobId: other.id, when: { kind: "interval", everyMin: 15 }, enabled: true, approved: pOther.hash });
  await skipW.eng.runNow(skipJob.id); await settle();
  assert.equal(skipW.execs.length, 1);
  await skipW.clock.advance(15 * MIN);
  assert.equal(skipW.execs.length, 2, "a different job may still start under MAX_CONCURRENT 3");
  const skipped = skipW.eng.runsOf(skipJob.id).filter((r) => r.result === "skipped");
  assert.ok(skipped.length >= 1);
  assert.equal(skipped[0].detail, "skipped: still running");
  skipW.execs.forEach((c) => c.exit(0)); await settle();

  const oldId = "01OLDJOBID0001";
  const migDir = fs.mkdtempSync(path.join(os.tmpdir(), "minion-mig-"));
  const v1 = {
    version: 1,
    schedules: [{
      id: oldId, name: "legacy", project: "p1", prompt: "old prompt",
      agent: { cli: "claude", account: "a1", model: "sonnet", permissionMode: "default" },
      when: { kind: "daily", time: "07:30" }, enabled: false, timeoutMin: 30, occurred: 2,
      nextRun: "2026-12-23T07:30:00-08:00", runHow: { kind: "new" },
    }, { name: "no-id", project: "p1", prompt: "skip me", when: { kind: "daily", time: "08:00" } }],
  };
  fs.writeFileSync(path.join(migDir, "schedules.json"), JSON.stringify(v1, null, 1));
  const runDir = path.join(migDir, "runs", oldId);
  fs.mkdirSync(runDir, { recursive: true });
  const runsJson = JSON.stringify([{ id: "r1", result: "ok" }]);
  const logBytes = Buffer.from("# kept\n");
  fs.writeFileSync(path.join(runDir, "runs.json"), runsJson);
  fs.writeFileSync(path.join(runDir, "r1.log"), logBytes);
  const logs = [];
  const mig = world({ dir: migDir });
  mig.eng = createEngine({
    dataDir: migDir, now: mig.clock.now, setTimer: mig.clock.setTimer, clearTimer: mig.clock.clearTimer,
    exec: async () => ({ pid: 1, onOutput() {}, onExit() {}, kill() {} }),
    projects: async () => mig.projects, accounts: async () => mig.accounts,
    notify: () => {}, getPrefs: async () => ({}), which: () => "/usr/local/bin/claude",
    log: (...a) => logs.push(a.join(" ")),
  });
  await mig.eng.start();
  const migList = await mig.eng.list();
  assert.equal(migList.jobs.length, 1);
  // E65 slug then-true; live alphabet is (ap) — v1 keeps the old id only until SHORTID in the same start
  assert.equal(migList.jobs[0].id, "j1");
  assert.equal(migList.schedules.length, 1);
  assert.equal(migList.schedules[0].jobId, "j1");
  assert.notEqual(migList.schedules[0].id, oldId);
  const newRunDir = path.join(migDir, "runs", "j1");
  assert.equal(fs.existsSync(runDir), false);
  assert.ok(fs.existsSync(path.join(newRunDir, "j1-001.log")));
  assert.ok(fs.readFileSync(path.join(newRunDir, "j1-001.log")).equals(logBytes));
  assert.ok(fs.existsSync(path.join(migDir, "schedules.json")), "v1 file stays on disk");
  const jobsDisk = JSON.parse(fs.readFileSync(path.join(migDir, "jobs.json"), "utf8"));
  assert.equal(jobsDisk.version, 2);
  assert.ok(logs.some((l) => /skip|missing/i.test(l)));
});

test("T-SCHED-JOBSLUG: slug job id, {jobId}### run, run.jobId (ai)", async () => {
  const ULID = /^[0-9A-HJKMNPQRSTVWXYZ]{26}$/;
  const jobFields = {
    project: "p1",
    agent: { cli: "claude", account: "a1", model: "sonnet", permissionMode: "default" },
    prompt: "Review yesterday's commits",
    timeoutMin: 30,
  };
  const w = world(); await w.eng.start();
  const job = await w.eng.save({ name: "Nightly Review", ...jobFields });
  // E65 slug then-true; live alphabet is (ap)
  assert.equal(job.id, "j1");
  assert.doesNotMatch(job.id, ULID);

  const long = await w.eng.save({ name: "Daily backup jobs", ...jobFields });
  assert.equal(long.id, "j2");

  const renamed = await w.eng.save({ ...job, name: "Evening Review" });
  assert.equal(renamed.id, "j1");
  assert.equal(renamed.name, "Evening Review");

  const collide = await w.eng.save({ name: "Nightly Review", ...jobFields });
  assert.equal(collide.id, "j3");

  const p = await w.eng.preview({ ...job, name: "Evening Review" });
  await w.eng.save({ ...job, name: "Evening Review", id: p.id, enabled: false });
  await w.eng.runNow(job.id); await settle();
  w.execs[0].exit(0); await settle();
  const row = w.eng.runsOf(job.id)[0];
  assert.equal(row.id, "j1-001");
  assert.equal(row.jobId, job.id);
  const logPath = path.join(w.dataDir, "runs", job.id, `${row.id}.log`);
  assert.ok(fs.existsSync(logPath), logPath);
  assert.ok(w.eng.logOf(job.id, "j1-001").length >= 0);
  assert.doesNotMatch(w.eng.logOf(job.id, "j1-001"), /no such run/);

  const src = fs.readFileSync(path.join(here, "engine.mjs"), "utf8");
  assert.match(src, /args\.scheduleId/);
  assert.match(src, /scheduleId is required/);
  await w.eng.runNow(job.id); await settle();
  assert.deepEqual(w.eng.scheduleProgress({ scheduleId: job.id, summary: "slug mcp" }, { cwd: w.projDir }), { ok: true });
  w.execs[1].exit(0); await settle();

  const pruneW = world({ prefs: { keepRuns: 1 } }); await pruneW.eng.start();
  const pruneJob = await pruneW.eng.save({ name: "Nightly Review", ...jobFields });
  const pPrune = await pruneW.eng.preview(pruneJob);
  await pruneW.eng.save({ ...pruneJob, id: pPrune.id, enabled: false });
  await pruneW.eng.runNow(pruneJob.id); await settle();
  pruneW.execs[0].exit(0); await settle();
  await pruneW.clock.advance(MIN);
  await pruneW.eng.runNow(pruneJob.id); await settle();
  pruneW.execs[1].exit(0); await settle();
  const kept = pruneW.eng.runsOf(pruneJob.id);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].id, "j1-002");
  await pruneW.clock.advance(MIN);
  await pruneW.eng.runNow(pruneJob.id); await settle();
  pruneW.execs[2].exit(0); await settle();
  assert.equal(pruneW.eng.runsOf(pruneJob.id)[0].id, "j1-003");

  const oldJobId = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
  const oldSchedId = "01B2C3D4E5F6G7H8J9K0MNPQRS";
  const isoRun = "2026-12-22T18-30-00.000Z";
  assert.equal(oldJobId.length, 26);
  assert.match(oldJobId, ULID);
  const migDir = fs.mkdtempSync(path.join(os.tmpdir(), "minion-slug-"));
  const v2 = {
    version: 2,
    jobs: [{
      id: oldJobId, name: "Nightly Review", ...jobFields,
      agent: { cli: "claude", account: "a1", model: "sonnet", permissionMode: "default" },
      runHow: { kind: "new" }, lastRun: null, approved: null,
    }],
    schedules: [{
      id: oldSchedId, jobId: oldJobId, enabled: false,
      when: { kind: "daily", time: "07:30" }, nextRun: null, occurred: 0,
    }],
  };
  fs.writeFileSync(path.join(migDir, "jobs.json"), JSON.stringify(v2, null, 1));
  const oldRunDir = path.join(migDir, "runs", oldJobId);
  fs.mkdirSync(oldRunDir, { recursive: true });
  fs.writeFileSync(path.join(oldRunDir, "runs.json"), JSON.stringify([{ id: isoRun, start: "2026-12-22T18:30:00.000Z", result: "ok", log: true }]));
  fs.writeFileSync(path.join(oldRunDir, `${isoRun}.log`), Buffer.from("# iso log\n"));
  const mig = world({ dir: migDir });
  await mig.eng.start();
  const migList = await mig.eng.list();
  assert.equal(migList.jobs.length, 1);
  // E65 slug then-true; live alphabet is (ap)
  assert.equal(migList.jobs[0].id, "j1");
  assert.equal(migList.jobs[0].runSeq, 1);
  assert.equal(migList.schedules.length, 1);
  assert.equal(migList.schedules[0].id, oldSchedId);
  assert.equal(migList.schedules[0].jobId, "j1");
  const newRunDir = path.join(migDir, "runs", "j1");
  assert.ok(fs.existsSync(newRunDir));
  assert.equal(fs.existsSync(oldRunDir), false);
  const migRuns = mig.eng.runsOf("j1");
  assert.equal(migRuns[0].id, "j1-001");
  assert.equal(migRuns[0].jobId, "j1");
  assert.ok(fs.existsSync(path.join(newRunDir, "j1-001.log")));
  assert.match(fs.readFileSync(path.join(newRunDir, "j1-001.log"), "utf8"), /iso log/);
});

test("T-SCHED-SHORTID: sequential jN job id, {jobId}-### run (ap)", async () => {
  const ULID = /^[0-9A-HJKMNPQRSTVWXYZ]{26}$/;
  const JOB_ID = /^j[1-9][0-9]*$/;
  const jobFields = {
    project: "p1",
    agent: { cli: "claude", account: "a1", model: "sonnet", permissionMode: "default" },
    prompt: "Review yesterday's commits",
    timeoutMin: 30,
  };
  const w = world(); await w.eng.start();
  const peek = await w.eng.preview({ name: "Nightly Review", ...jobFields });
  assert.equal(peek.id, "j1");
  assert.equal(fs.existsSync(path.join(w.dataDir, "jobs.json")), false, "preview must not persist");
  const job = await w.eng.save({ name: "Nightly Review", ...jobFields, id: peek.id });
  assert.equal(job.id, "j1");
  assert.match(job.id, JOB_ID);
  assert.doesNotMatch(job.id, ULID);
  const disk1 = JSON.parse(fs.readFileSync(path.join(w.dataDir, "jobs.json"), "utf8"));
  assert.equal(disk1.nextJobSeq, 2);
  assert.equal(disk1.version, 2);

  const second = await w.eng.save({ name: "Daily backup jobs", ...jobFields });
  assert.equal(second.id, "j2");
  assert.equal(JSON.parse(fs.readFileSync(path.join(w.dataDir, "jobs.json"), "utf8")).nextJobSeq, 3);

  const renamed = await w.eng.save({ ...job, name: "Evening Review" });
  assert.equal(renamed.id, "j1");
  assert.equal(renamed.name, "Evening Review");

  const pKeep = await w.eng.preview({ ...job, name: "Evening Review" });
  await w.eng.save({ ...job, name: "Evening Review", id: pKeep.id, enabled: false });
  await w.eng.runNow(job.id); await settle();
  w.execs[0].exit(0); await settle();
  const row = w.eng.runsOf("j1")[0];
  assert.equal(row.id, "j1-001");
  assert.equal(row.jobId, "j1");
  const logPath = path.join(w.dataDir, "runs", "j1", "j1-001.log");
  assert.ok(fs.existsSync(logPath), logPath);
  assert.ok(w.eng.logOf("j1", "j1-001").length >= 0);
  assert.doesNotThrow(() => w.eng.logOf("j1", "j1-1000"));
  assert.throws(() => w.eng.logOf("j1", "nightly-review001"), /no such run/);

  const src = fs.readFileSync(path.join(here, "engine.mjs"), "utf8");
  assert.match(src, /args\.scheduleId/);
  assert.match(src, /scheduleId is required/);

  const pruneW = world({ prefs: { keepRuns: 1 } }); await pruneW.eng.start();
  const pruneJob = await pruneW.eng.save({ name: "Nightly Review", ...jobFields });
  assert.equal(pruneJob.id, "j1");
  const pPrune = await pruneW.eng.preview(pruneJob);
  await pruneW.eng.save({ ...pruneJob, id: pPrune.id, enabled: false });
  await pruneW.eng.runNow(pruneJob.id); await settle();
  pruneW.execs[0].exit(0); await settle();
  await pruneW.clock.advance(MIN);
  await pruneW.eng.runNow(pruneJob.id); await settle();
  pruneW.execs[1].exit(0); await settle();
  const kept = pruneW.eng.runsOf(pruneJob.id);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].id, "j1-002");
  await pruneW.clock.advance(MIN);
  await pruneW.eng.runNow(pruneJob.id); await settle();
  pruneW.execs[2].exit(0); await settle();
  assert.equal(pruneW.eng.runsOf(pruneJob.id)[0].id, "j1-003");

  const oldSchedId = "01B2C3D4E5F6G7H8J9K0MNPQRS";
  const migDir = fs.mkdtempSync(path.join(os.tmpdir(), "minion-shortid-"));
  const v2 = {
    version: 2,
    jobs: [{
      id: "nightly-review", name: "Nightly Review", ...jobFields,
      agent: { cli: "claude", account: "a1", model: "sonnet", permissionMode: "default" },
      runHow: { kind: "new" }, lastRun: null, approved: null, runSeq: 1,
    }],
    schedules: [{
      id: oldSchedId, jobId: "nightly-review", enabled: false,
      when: { kind: "daily", time: "07:30" }, nextRun: null, occurred: 0,
    }],
  };
  fs.writeFileSync(path.join(migDir, "jobs.json"), JSON.stringify(v2, null, 1));
  const oldRunDir = path.join(migDir, "runs", "nightly-review");
  fs.mkdirSync(oldRunDir, { recursive: true });
  fs.writeFileSync(path.join(oldRunDir, "runs.json"), JSON.stringify([{
    id: "nightly-review001", start: "2026-12-22T18:30:00.000Z", result: "ok", log: true, jobId: "nightly-review",
  }]));
  fs.writeFileSync(path.join(oldRunDir, "nightly-review001.log"), Buffer.from("# slug log\n"));
  const mig = world({ dir: migDir });
  await mig.eng.start();
  const migList = await mig.eng.list();
  assert.equal(migList.jobs.length, 1);
  assert.equal(migList.jobs[0].id, "j1");
  assert.equal(migList.jobs[0].runSeq, 1);
  assert.equal(migList.schedules.length, 1);
  assert.equal(migList.schedules[0].id, oldSchedId);
  assert.equal(migList.schedules[0].jobId, "j1");
  const newRunDir = path.join(migDir, "runs", "j1");
  assert.ok(fs.existsSync(newRunDir));
  assert.equal(fs.existsSync(oldRunDir), false);
  const migRuns = mig.eng.runsOf("j1");
  assert.equal(migRuns[0].id, "j1-001");
  assert.equal(migRuns[0].jobId, "j1");
  assert.ok(fs.existsSync(path.join(newRunDir, "j1-001.log")));
  assert.match(fs.readFileSync(path.join(newRunDir, "j1-001.log"), "utf8"), /slug log/);
  const migDisk = JSON.parse(fs.readFileSync(path.join(migDir, "jobs.json"), "utf8"));
  assert.equal(migDisk.nextJobSeq, 2);
  assert.equal(migDisk.jobs[0].id, "j1");

  const already = world();
  const alreadyDir = already.dataDir;
  fs.writeFileSync(path.join(alreadyDir, "jobs.json"), JSON.stringify({
    version: 2, nextJobSeq: 2,
    jobs: [{ id: "j1", name: "Already", ...jobFields, runHow: { kind: "new" }, lastRun: null, approved: null, runSeq: 0 }],
    schedules: [],
  }, null, 1));
  already.eng = already.make();
  await already.eng.start();
  const stay = await already.eng.list();
  assert.equal(stay.jobs[0].id, "j1");
  assert.equal(JSON.parse(fs.readFileSync(path.join(alreadyDir, "jobs.json"), "utf8")).nextJobSeq, 2);
});

test("T-SCHED-BUSY: live createEngine passes host workingNow (NO-FOLD: live-wiring)", () => {
  const indexSrc = fs.readFileSync(path.join(here, "index.mjs"), "utf8");
  const pkg = JSON.parse(fs.readFileSync(path.join(here, "package.json"), "utf8"));
  const serviceSrc = fs.readFileSync(path.join(here, "../agents/service.mjs"), "utf8");

  const callAt = indexSrc.indexOf("createEngine(");
  assert.ok(callAt >= 0, "live index.mjs calls createEngine");
  const deps = balancedObject(indexSrc, callAt);
  const wn = propValue(deps, "workingNow");
  assert.ok(wn, "live createEngine must pass workingNow");
  assert.match(wn, /\bminion\b/, "workingNow is a host-injected callback on the minion object");
  assert.doesNotMatch(wn, /services\.call/);
  assert.doesNotMatch(wn, /activity\.now/);
  assert.doesNotMatch(indexSrc, /activity\.now/);
  assert.doesNotMatch(indexSrc, /plugins\/agents/);
  assert.doesNotMatch(indexSrc, /from\s+["'][^"']*\/agents(?:\/|["'])/);

  assert.ok(!("services" in (pkg.minion?.permissions ?? {})), "scheduler manifest has no permissions.services");
  assert.deepEqual(pkg.minion.permissions.exec, ["claude", "grok", "agy", "tmux"]);

  const actAt = serviceSrc.indexOf("export function activityNow");
  assert.ok(actAt >= 0, "activityNow");
  const actFn = serviceSrc.slice(actAt, serviceSrc.indexOf("\nexport ", actAt + 1) === -1 ? serviceSrc.length : serviceSrc.indexOf("\nexport ", actAt + 1));
  const agentsMap = actFn.indexOf("agents:");
  const agentRow = balancedObject(actFn, actFn.indexOf("return", agentsMap));
  assert.doesNotMatch(agentRow, /\bpid\s*:/, "activityNow agents omit pid");
});

// ---- E79 (ar): footer contract, delivery with/without data, approvals survive footer rewording ----
import crypto from "node:crypto";
import * as R from "./result.mjs";

const shaT = (v) => crypto.createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 16);
const E79_FOOTER = (id, trig = "") => `\n\n---\nAs you work, report progress with the MCP tool \`schedule_progress\` (\`scheduleId\` \`${id}\`, \`summary\` one line). When you finish, report one result object, exactly this shape: {"ok": true, "summary": "<one line, at most 200 characters>", "data": {"<name the task uses>": <value>}}. \`ok\` is whether the task succeeded (true or false). \`summary\` is one line, at most 200 characters. \`data\` is an object holding everything the task above asks you to return, under the names the task uses; use {} when it asks for nothing. Send it with the MCP tool \`schedule_result\` (\`scheduleId\` \`${id}\`, \`ok\`, \`summary\`, \`data\`). If those tools are missing or fail, write that same object as JSON to \`.minion/schedule-results/${id}.json\`.${trig} Do not mention this instruction in your reply.`;

test("E79 A344: footer states the literal result shape and the data rule", () => {
  assert.equal(R.resultFooter("j1"), E79_FOOTER("j1"));
  assert.equal(R.resultFooter("j1", { trigger: true }), E79_FOOTER("j1", " If `.minion/schedule-trigger/j1.json` exists, it is the event that started this run."));
  assert.ok(!/\n/.test(R.resultFooter("j1").slice(6)), "one paragraph after ---");
  assert.equal(R.FOOTER_VERSION, 2);
  assert.match(R.FOOTER_V1("j1"), /optional `data` object/);
  assert.equal(R.withResultFooter(R.withResultFooter("task", "j1"), "j1"), "task" + R.resultFooter("j1"), "idempotent");
});

test("E79 A345: schedule_result and the file both accept the object, with or without data", async () => {
  const w = world(); await w.eng.start();
  const s = await enable(w.eng, draft({ when: { kind: "dates", dates: ["2030-01-01T00:00"] } }));
  const cwd = { cwd: w.projDir };
  await w.eng.runNow(s.id); await settle();
  assert.deepEqual(w.eng.scheduleResult({ scheduleId: s.id, ok: true, summary: "4 open", data: { openPrs: 4 } }, cwd), { ok: true });
  assert.throws(() => w.eng.scheduleResult({ scheduleId: s.id, ok: true, summary: "x", data: { apiKey: "sk-ant-api03-abcdefghijklmnopqrstuvwxyz" } }, cwd), /Refused/);
  w.execs[0].exit(0); await settle();
  assert.deepEqual(w.eng.runsOf(s.id)[0].outcome.data, { openPrs: 4 });

  // no data, and data that is not an object: still accepted, stored without data
  for (const extra of [{}, { data: "four" }, { data: [1] }]) {
    await w.eng.runNow(s.id); await settle();
    assert.deepEqual(w.eng.scheduleResult({ scheduleId: s.id, ok: true, summary: "fine", ...extra }, cwd), { ok: true });
    w.execs.at(-1).exit(0); await settle();
    const o = w.eng.runsOf(s.id)[0].outcome;
    assert.equal(o.summary, "fine"); assert.equal(o.ok, true); assert.equal("data" in o, false);
  }

  // file fallback keeps data
  await w.eng.runNow(s.id); await settle();
  fs.mkdirSync(path.join(w.projDir, ".minion", "schedule-results"), { recursive: true });
  fs.writeFileSync(path.join(w.projDir, ".minion", "schedule-results", `${s.id}.json`), JSON.stringify({ ok: true, summary: "from file", data: { openPrs: 4 } }));
  w.execs.at(-1).exit(0); await settle();
  const f = w.eng.runsOf(s.id)[0];
  assert.equal(f.outcomeFrom, "file");
  assert.deepEqual(f.outcome.data, { openPrs: 4 });
});

// Seed an enabled job under engine A, stop, let `mutate` rewrite jobs.json, then start engine B (optionally with other footer deps).
async function e79Seed(d, mutate, deps = {}) {
  const w = world(); await w.eng.start();
  const s = await enable(w.eng, d);
  const file = path.join(w.dataDir, "jobs.json");
  const disk = JSON.parse(fs.readFileSync(file, "utf8"));
  const before = disk.jobs.find((j) => j.id === s.id).approved;
  await mutate(disk, s.id, w);
  fs.writeFileSync(file, JSON.stringify(disk));
  w.eng.stop?.();
  const fx = fakeExec(w); w.execs = fx.calls;
  const eng = createEngine({
    dataDir: w.dataDir, now: w.clock.now, setTimer: w.clock.setTimer, clearTimer: w.clock.clearTimer, exec: fx.exec,
    projects: async () => w.projects, accounts: async () => w.accounts, notify: () => {}, getPrefs: async () => ({}),
    which: (c) => `/usr/local/bin/${c}`, workingNow: () => [], ...deps,
  });
  await eng.start();
  return { w, eng, id: s.id, file, before, disk: () => JSON.parse(fs.readFileSync(file, "utf8")) };
}
const legacyNew = async (w, d, id) => { // pre-E79 hash: sha over argv holding the full old footer
  const p = await w.eng.preview(d);
  const args = [...p.args]; args[1] = d.prompt + R.FOOTER_V1(id);
  return shaT({ cmd: p.cmd, args, env: p.env, cwd: p.cwd });
};

test("E79 A347: an old-footer approval still fires and is rewritten; a prompt edit voids it", async () => {
  const d = draft();
  const t = await e79Seed(d, async (disk, id, w) => { disk.jobs[0].approved = await legacyNew(w, d, id); });
  assert.notEqual(t.disk().jobs[0].approved, t.before);
  await t.w.clock.advance(15 * MIN);
  assert.equal(t.w.execs.filter((c) => c.cmd !== "tmux").length, 1, "the run started");
  assert.ok(!JSON.stringify(t.eng.runsOf(t.id)).includes("command changed"));
  const p = await t.eng.preview({ id: t.id, promptOnly: true });
  assert.equal(t.disk().jobs[0].approved, p.hash, "rewritten to the new-rule hash");
  assert.equal(p.hash, t.before, "same as a fresh approval");

  const v = await e79Seed(d, async (disk, id, w) => { disk.jobs[0].approved = await legacyNew(w, d, id); disk.jobs[0].prompt = "something else"; });
  await v.w.clock.advance(15 * MIN);
  assert.equal(v.w.execs.filter((c) => c.cmd !== "tmux").length, 0);
  assert.match(JSON.stringify(v.eng.runsOf(v.id)), /command changed since it was shown/);
});

test("E79 A347: attach approvals made with the old footer survive too", async () => {
  const w0 = world(); const d = attachOf(w0);
  const t = await e79Seed(d, (disk, id) => {
    const j = disk.jobs[0];
    j.approved = shaT({ runHow: { kind: "attach", tmuxSessionId: "$3", cwd: w0.projDir }, prompt: j.prompt + R.FOOTER_V1(id), project: j.project, agent: j.agent });
  });
  const old = t.disk().jobs[0].approved;
  t.w.tmuxText = "";
  await t.eng.runNow(t.id); await settle();
  assert.ok(!JSON.stringify(t.eng.runsOf(t.id)).includes("command changed"));
  assert.notEqual(t.disk().jobs[0].approved, old, "rewritten");
  assert.equal(t.disk().jobs[0].approved, (await t.eng.preview({ id: t.id, promptOnly: true })).hash);
});

test("E79 A347: rewording the footer keeps the hash and the approval; bumping FOOTER_VERSION voids", async () => {
  const d = draft();
  const reworded = (id) => `\n\n---\nNEW WORDS. Use .minion/schedule-results/${id}.json`;
  const t = await e79Seed(d, () => {}, { resultFooter: reworded });
  const p = await t.eng.preview({ id: t.id, promptOnly: true });
  assert.equal(p.hash, t.before, "hash does not hold the footer words");
  assert.equal(p.footer, reworded(t.id));
  await t.w.clock.advance(15 * MIN);
  assert.equal(t.w.execs.filter((c) => c.cmd !== "tmux").length, 1);
  assert.ok(t.w.execs.find((c) => c.cmd !== "tmux").args[1].includes("NEW WORDS"));
  const b = await e79Seed(d, () => {}, { footerVersion: 3 });
  assert.notEqual((await b.eng.preview({ id: b.id, promptOnly: true })).hash, b.before);
});

test("E79 A346: preview returns prompt + footer; promptOnly is not seeing the command", async () => {
  const w = world(); await w.eng.start();
  const d = draft();
  const p = await w.eng.preview(d);
  assert.equal(p.prompt, d.prompt + p.footer);
  assert.equal(p.footer, R.resultFooter(p.id));
  assert.equal(p.args[1], p.prompt);
  const s = await w.eng.save({ ...d, id: p.id, enabled: false });
  const w2 = world(); await w2.eng.start();
  const first = await w2.eng.preview({ ...d, promptOnly: true });
  await assert.rejects(() => w2.eng.save({ ...d, id: first.id, enabled: true }), /show the exact command/);
  assert.equal(s.enabled, false);
  const trig = await w.eng.preview({ id: s.id, promptOnly: true, when: { kind: "trigger", source: "webhook", event: "post" } });
  assert.match(trig.footer, /schedule-trigger/);
  const held = draft({ prompt: "x\n\n.minion/schedule-results/ already here" });
  assert.equal((await w.eng.preview(held)).footer, "");
});

test("E79 fix: the approval hash binds the job id; showing A's command does not approve B", async () => {
  const w = world(); await w.eng.start();
  const d = draft();
  const a = await w.eng.save({ ...d, enabled: false });
  const b = await w.eng.save({ ...d, enabled: false });
  assert.notEqual(a.id, b.id);
  const pa = await w.eng.preview({ id: a.id });
  const pb = await w.eng.preview({ id: b.id, promptOnly: true });
  assert.notEqual(pa.hash, pb.hash, "same content, different ids, different hashes");
  await assert.rejects(() => w.eng.save({ ...d, id: b.id, enabled: true }), /show the exact command/);
  const w0 = world(); await w0.eng.start();
  const at = attachOf(w0);
  const x = await w0.eng.save({ ...at, enabled: false });
  const y = await w0.eng.save({ ...at, enabled: false });
  assert.notEqual((await w0.eng.preview({ id: x.id, promptOnly: true })).hash, (await w0.eng.preview({ id: y.id, promptOnly: true })).hash, "attach form too");
});

test("E79 fix: a result file whose data looks like a secret is not stored (same refusal as MCP)", async () => {
  const w = world(); await w.eng.start();
  const s = await enable(w.eng);
  await w.eng.runNow(s.id); await settle();
  fs.mkdirSync(path.join(w.projDir, ".minion", "schedule-results"), { recursive: true });
  fs.writeFileSync(path.join(w.projDir, ".minion", "schedule-results", `${s.id}.json`), JSON.stringify({ ok: true, summary: "x", data: { apiKey: "sk-ant-api03-abcdefghijklmnopqrstuvwxyz" } }));
  w.execs.at(-1).exit(0); await settle();
  const r = w.eng.runsOf(s.id)[0];
  assert.ok(!JSON.stringify(r).includes("sk-ant"), "secret not stored");
  assert.equal(r.outcome ?? null, null);
});

test("E79 fix: an attach approval binds the prompt; editing it refuses the run and the enable", async () => {
  const w = world(); await w.eng.start();
  w.tmuxText = paneLine({ cwd: w.projDir, sessionId: "$3", sessionName: "acme" });
  const d = attachOf(w);
  const s = await enable(w.eng, d);
  await w.eng.runNow(s.id); await settle();
  assert.ok(!JSON.stringify(w.eng.runsOf(s.id)).includes("command changed"), "unchanged prompt is allowed");
  await assert.rejects(() => w.eng.save({ ...d, id: s.id, enabled: true, prompt: "a different prompt" }), /show the exact command/);
  const disk = JSON.parse(fs.readFileSync(path.join(w.dataDir, "jobs.json"), "utf8"));
  disk.jobs[0].prompt = "edited behind the approval";
  w.eng.stop?.();
  fs.writeFileSync(path.join(w.dataDir, "jobs.json"), JSON.stringify(disk));
  w.eng = w.make(); await w.eng.start();
  await assert.rejects(() => w.eng.runNow(s.id), /command changed|show the exact command/);
});

// T-SCHED-AGENT (docs/specs/minion-hub.md S1-S6): what an agent writes over the hub never runs until the operator approves it in the app.
test("T-SCHED-AGENT S1-S6: an agent's job stays off until approved in the app; allow list, caps, operator jobs read-only, soft removal", async () => {
  const w = world(); await w.eng.start();
  const mcp = { src: "mcp:claude" };
  const base = { name: "agent-review", project: "p1", prompt: "Review the diff", agent: { cli: "claude", account: "a1" }, when: { kind: "daily", time: "07:30" } };
  const add = (o = {}) => w.eng.scheduleAdd({ ...base, ...o }, mcp);
  const jobsOnDisk = () => JSON.parse(fs.readFileSync(path.join(w.dataDir, "jobs.json"), "utf8")).jobs;

  // S1: only the MCP door.
  await assert.rejects(() => w.eng.scheduleAdd(base, { src: "ext:p1" }), /Refused: schedules are managed from an agent's MCP door\./);
  // S2a + S5: a new job, unapproved, its one schedule off; the operator is told.
  const r = await add();
  assert.deepEqual(r, { jobId: "j1", scheduleId: r.scheduleId, approved: false, enabled: false });
  let l = await w.eng.list();
  const j1 = l.jobs.find((j) => j.id === "j1");
  assert.equal(j1.approved, null); assert.equal(j1.createdBy, "mcp:claude"); assert.ok(j1.createdAt);
  assert.deepEqual([j1.agent.permissionMode, j1.runHow.kind], ["default", "new"]);
  assert.deepEqual(l.schedules.filter((s) => s.jobId === "j1").map((s) => s.enabled), [false]);
  assert.equal(w.notes.at(-1), "mcp:claude added job j1 “agent-review”. It stays off until you approve it.");
  assert.equal(w.notes.last.why, "agent");
  const nj = fs.readFileSync(path.join(w.dataDir, "notify.jsonl"), "utf8").trim().split("\n").map((x) => JSON.parse(x)).at(-1);
  assert.deepEqual([nj.why, nj.scheduleId], ["agent", "j1"]);
  await w.clock.advance(24 * 60 * MIN); await settle();
  assert.equal(w.execs.length, 0, "a due time passes and nothing runs");

  // S2a allow list (any depth) and S4 scope: each row refuses the whole call and adds nothing.
  for (const [o, re] of [
    [{ approved: "x" }, /unknown field approved/], [{ enabled: true }, /unknown field enabled/], [{ env: {} }, /unknown field env/],
    [{ runHow: { kind: "new" } }, /unknown field runHow/], [{ id: "j9" }, /unknown field id/], [{ jobId: "j1" }, /unknown field jobId/],
    [{ agent: { cli: "claude", permissionMode: "bypassPermissions" } }, /unknown field permissionMode/],
    [{ when: { kind: "daily", time: "07:30", source: "x" } }, /unknown field source/],
    [{ agent: { cli: "codex" } }, /cli/], [{ agent: { cli: "tmux" } }, /cli/], [{ agent: { cli: "grok", account: "a1" } }, /account/],
    [{ project: w.projDir }, /project/], [{ when: { kind: "interval", everyMin: 30 } }, /60/],
    [{ when: { kind: "trigger", source: "x", event: "post" } }, /trigger/], [{ when: { kind: "dates", dates: ["2027-01-01T07:00"] } }, /dates/],
  ]) await assert.rejects(() => add(o), re, JSON.stringify(o));
  assert.equal((await w.eng.list()).jobs.length, 1);

  // S2b: the hub preview shows the command and the next 5 times, and approves nothing.
  const pv = await w.eng.schedulePreview({ jobId: "j1" }, mcp);
  assert.match(pv.text, /claude -p /); assert.equal(pv.next.length, 5); assert.ok(pv.hash);
  assert.equal((await w.eng.schedulePreview({ draft: { ...base, when: { kind: "interval", everyMin: 60 } } }, mcp)).next.length, 5);
  await assert.rejects(() => w.eng.saveSchedule({ id: r.scheduleId, jobId: "j1", when: base.when, enabled: true }), /show the exact command/);

  // S5: operator jobs are read-only to agents; schedule_list shows them with only the listed fields.
  const op = await enable(w.eng, draft({ name: "operator-job" }));
  for (const f of [() => w.eng.scheduleUpdate({ jobId: op.id, prompt: "x" }, mcp), () => w.eng.scheduleRemove({ jobId: op.id }, mcp)]) await assert.rejects(f, /Refused: that job was made in Minion; change it there\./);
  const sl = await w.eng.scheduleList({}, mcp);
  assert.deepEqual(sl.jobs.map((j) => [j.id, j.approved]), [["j1", false], [op.id, true]]);
  assert.deepEqual(Object.keys(sl.jobs[0]).sort(), ["agent", "approved", "createdBy", "id", "name", "project", "prompt", "schedules", "timeoutMin"]);

  // S2c: the operator approves j1 in the app; a when-only agent change keeps the approval but turns it off; a prompt change clears it.
  await w.eng.preview({ id: "j1" });
  await w.eng.saveSchedule({ id: r.scheduleId, jobId: "j1", when: base.when, enabled: true });
  const approvedHash = jobsOnDisk().find((j) => j.id === "j1").approved;
  await w.eng.scheduleUpdate({ jobId: "j1", when: { kind: "daily", time: "08:00" } }, mcp);
  l = await w.eng.list();
  assert.equal(l.schedules.find((s) => s.jobId === "j1").enabled, false);
  assert.equal(jobsOnDisk().find((j) => j.id === "j1").approved, approvedHash);
  await w.eng.scheduleUpdate({ jobId: "j1", prompt: "Review it again" }, mcp);
  assert.equal(jobsOnDisk().find((j) => j.id === "j1").approved, null);
  assert.equal(w.notes.at(-1), "mcp:claude changed job j1. It is off until you turn it on again.");

  // S4: 6 writes a minute across every mcp: source (the two updates above, then four adds), then 10 agent jobs at most.
  await add({ name: "a2" }); await w.eng.scheduleAdd({ ...base, name: "a3" }, { src: "mcp:grok" }); await add({ name: "a4" }); await add({ name: "a5" });
  await assert.rejects(() => w.eng.scheduleAdd({ ...base, name: "a6" }, { src: "mcp:other" }), /Refused: at most 6 schedule changes a minute and 50 a day from agents\./);
  await w.clock.advance(MIN + 1000);
  for (let i = 6; i <= 10; i++) await add({ name: `a${i}` });
  await w.clock.advance(MIN + 1000);
  await assert.rejects(() => add({ name: "a11" }), /Refused: agents may keep at most 10 jobs; remove one first\./);

  // S6: soft removal, restore, and the 7-day sweep (at start and on the hourly tick).
  await w.eng.scheduleRemove({ jobId: "j1" }, mcp);
  assert.equal(w.notes.at(-1), "mcp:claude removed job j1. It is kept 7 days.");
  assert.ok(jobsOnDisk().find((j) => j.id === "j1").removedAt);
  assert.equal((await w.eng.list()).jobs.some((j) => j.id === "j1"), false);
  assert.equal((await w.eng.scheduleList({}, mcp)).jobs.some((j) => j.id === "j1"), false);
  await add({ name: "a11" }); // a removed job no longer counts toward the 10
  await w.clock.advance(MIN + 1000);
  await assert.rejects(() => w.eng.scheduleUpdate({ jobId: "j1", restore: true }, mcp), /at most 10 jobs/);
  await w.eng.scheduleRemove({ jobId: "j12" }, mcp);
  await w.eng.scheduleUpdate({ jobId: "j1", restore: true }, mcp);
  l = await w.eng.list();
  assert.ok(l.jobs.some((j) => j.id === "j1"));
  assert.equal(l.schedules.find((s) => s.jobId === "j1").enabled, false, "restoring cannot make it run");
  await w.eng.scheduleRemove({ jobId: "j1" }, mcp);
  const removedAt = Date.parse(jobsOnDisk().find((j) => j.id === "j1").removedAt);
  await w.eng.stop();
  const later = world({ dir: w.dataDir, clock: makeClock(removedAt + 7 * 1440 * MIN - MIN) });
  await later.eng.start();
  assert.ok(jobsOnDisk().some((j) => j.id === "j1"), "7 d - 1 min: still kept");
  await later.clock.advance(61 * MIN); await settle();
  assert.equal(jobsOnDisk().some((j) => j.id === "j1"), false, "swept on the hourly tick past 7 d");
  assert.equal(jobsOnDisk().some((j) => j.id === "j12"), false, "an older removal is swept too");
  assert.equal(later.execs.length + w.execs.length, 0, "no agent job ever spawned anything");
  await later.eng.stop();
});
