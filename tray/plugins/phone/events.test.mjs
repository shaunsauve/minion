// PHONE-EVENTS (spec test (e), CP9 to CP11, CP13): the usage crossings agree with the Mac's own alerts (tray/alerts.mjs) reading for reading; used up fires once per
// period; an ending present at the start is baseline and one that appears later is one event; `after=` returns each event once; the log keeps 48 h or 500.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { DEFAULTS, decide } from "../../alerts.mjs";
import { KEEP_MAX, KEEP_MS, createEventLog, decideEndings, decideUsage } from "./events.mjs";

const T0 = new Date(2026, 11, 10, 13, 50).getTime();
const LEVELS = { warn: 20, bad: 10 };
const lvl = (l) => (l < 10 ? "bad" : l < 20 ? "warn" : "ok");
const acct = (id, windows, state = "fresh") => ({ id, name: `Acct ${id}`, state, windows: windows.map(([window, left, resetsAt]) => ({ window, label: window, left, resetsAt })) });
const asRows = (accounts) => accounts.map((a) => ({ id: a.id, name: a.name, ok: a.state !== "error", state: a.state === "fresh" || a.state === "held" ? "ok" : a.state, held: a.state === "held", windows: a.windows.map((w) => ({ key: w.window, left: w.left, resetsAt: w.resetsAt, level: lvl(w.left) })) }));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "minion-phone-"));

test("the same crossings as the Mac's alerts, reading for reading, through a period and into the next", () => {
  const R1 = T0 + 80 * 60_000, R2 = R1 + 5 * 3_600_000;
  const steps = [
    [T0, [acct("a", [["5h", 25, R1], ["week", 60, R1 + 9e8]])]],
    [T0 + 6e4, [acct("a", [["5h", 19.9, R1], ["week", 60, R1 + 9e8]])]], // yellow
    [T0 + 12e4, [acct("a", [["5h", 15, R1], ["week", 60, R1 + 9e8]])]], // nothing
    [T0 + 18e4, [acct("a", [["5h", 9.6, R1], ["week", 60, R1 + 9e8]])]], // red
    [T0 + 24e4, [acct("a", [["5h", 4, R1], ["week", 60, R1 + 9e8]])]], // nothing
    [T0 + 30e4, [acct("a", [["5h", 4, R1 + 20_000], ["week", 60, R1 + 9e8]])]], // the end wobbles by seconds: same period
    [T0 + 36e4, [acct("b", [["5h", 4, R1]], "held"), acct("c", [["5h", 4, R1]], "signedOut"), acct("d", [["5h", 4, R1]], "error")]], // R4: never
    [R1 + 60_000, [acct("a", [["5h", 90, R2], ["week", 58, R1 + 9e8]])]], // the period turned over
    [R1 + 120_000, [acct("a", [["5h", 17, R2], ["week", 58, R1 + 9e8]])]], // yellow again, new period
    [R1 + 180_000, [acct("e", [["5h", 3, R2]])]], // never seen, already past both: one note, the deeper
    [R1 + 240_000, [acct("f", [["5h", 20, R2]]), acct("g", [["5h", 10, R2]])]], // exactly the yellow line: nothing; exactly the red line: yellow only (strict)
  ];
  let mine = { windows: {} }, theirs = null;
  for (const [now, accounts] of steps) {
    const m = decideUsage({ state: mine, accounts, levels: LEVELS, now });
    const t = decide({ state: theirs, settings: { ...DEFAULTS, resetWeek: "off", resetShort: "off" }, rows: asRows(accounts), now, levels: LEVELS });
    mine = m.state; theirs = t.state;
    const norm = (xs) => xs.map(([a, w, l]) => `${a}|${w}|${l}`).sort();
    assert.deepEqual(norm(m.events.map((e) => [e.account, e.window, e.level])), norm(t.notes.filter((n) => n.kind === "low").map((n) => [n.id, n.key, n.level])), `at +${Math.round((now - T0) / 1000)} s`);
  }
});

test("used up fires once per period, in place of the red line it also crosses; a new period fires again", () => {
  const R1 = T0 + 3_600_000, R2 = R1 + 5 * 3_600_000;
  let r = decideUsage({ state: null, accounts: [acct("a", [["5h", 30, R1]])], levels: LEVELS, now: T0 });
  assert.deepEqual(r.events, []);
  r = decideUsage({ state: r.state, accounts: [acct("a", [["5h", 0, R1]])], levels: LEVELS, now: T0 + 6e4 });
  assert.deepEqual(r.events.map((e) => e.kind), ["usage.usedUp"]);
  assert.equal(r.events[0].resetsAt, R1);
  r = decideUsage({ state: r.state, accounts: [acct("a", [["5h", 0, R1]])], levels: LEVELS, now: T0 + 12e4 });
  assert.deepEqual(r.events, [], "once");
  r = decideUsage({ state: r.state, accounts: [acct("a", [["5h", 100, R2]])], levels: LEVELS, now: R1 + 1000 });
  r = decideUsage({ state: r.state, accounts: [acct("a", [["5h", 0, R2]])], levels: LEVELS, now: R1 + 6e4 });
  assert.deepEqual(r.events.map((e) => e.kind), ["usage.usedUp"], "the next period");
});

test("endings: what Recently ended holds when Activity starts answering is baseline; a new cut short is one event; unknown makes none; off then on is a new baseline", () => {
  const e = (id, klass) => ({ id, provider: "claude", harness: "Claude Code", project: "minion", worktree: "a7e7", class: klass, endedAt: 1 });
  let r = decideEndings({ known: null, activity: { ended: [e("11111111", "cut short"), e("22222222", "finished")] } });
  assert.deepEqual(r.events, [], "baseline");
  r = decideEndings({ known: r.known, activity: { ended: [e("11111111", "cut short"), e("22222222", "finished"), e("33333333", "cut short"), e("44444444", "unknown")] } });
  assert.deepEqual(r.events.map((x) => [x.kind, x.agent, x.class]), [["agent.ended", "33333333", "cut short"]]);
  r = decideEndings({ known: r.known, activity: { ended: [e("33333333", "cut short"), e("44444444", "unknown")] } });
  assert.deepEqual(r.events, [], "never twice");
  r = decideEndings({ known: r.known, activity: null });
  assert.equal(r.known, null);
  r = decideEndings({ known: r.known, activity: { ended: [e("55555555", "stopped")] } });
  assert.deepEqual(r.events, [], "Activity came back: its list is a new baseline");
});

test("after=: each event once, in order, at most 100, gap true when the app's cursor is older than the log; the log survives a restart", () => {
  const dir = tmp(), file = path.join(dir, "events.jsonl");
  let t = 1_000_000;
  const log = createEventLog({ file, now: () => t });
  assert.deepEqual(log.after(0), { events: [], gap: false, seq: 0 });
  log.append([{ kind: "agent.ended", agent: "a" }, { kind: "agent.ended", agent: "b" }]);
  t += 1000;
  log.append([{ kind: "agent.ended", agent: "c" }]);
  assert.deepEqual(log.after(0).events.map((x) => x.seq), [1, 2, 3]);
  assert.deepEqual(log.after(2).events.map((x) => x.agent), ["c"]);
  assert.deepEqual(log.after(3).events, [], "nothing repeats");
  const again = createEventLog({ file, now: () => t });
  assert.equal(again.seq, 3, "numbering survives a restart");
  assert.equal(again.append([{ kind: "agent.ended", agent: "d" }])[0].seq, 4);
  // 48 h: the old ones go, the cursor older than what is kept says gap
  t += KEEP_MS + 1;
  again.append([{ kind: "agent.ended", agent: "e" }]);
  const r = again.after(1);
  assert.deepEqual([r.gap, r.events.map((x) => x.agent)], [true, ["e"]]);
  assert.equal(again.after(4).gap, false);
  // 100 per page, and 500 kept
  const big = createEventLog({ file: path.join(dir, "big.jsonl"), now: () => t });
  big.append(Array.from({ length: KEEP_MAX + 20 }, (_, i) => ({ kind: "agent.ended", agent: String(i) })));
  assert.equal(big.after(0).events.length, 100);
  assert.equal(big.after(0).gap, true);
  assert.equal(fs.readFileSync(path.join(dir, "big.jsonl"), "utf8").trim().split("\n").length, KEEP_MAX);
});
