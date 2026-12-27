// E44: low-usage and reset alerts. Pure module, a settable clock, no Electron.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { DEFAULTS, cleanSettings, decide, inSpan, readJson, writeJson, when } from "./alerts.mjs";

const H = 3_600_000;
const T0 = new Date(2026, 11, 10, 13, 50).getTime(); // local, so the expected clock text holds in any zone
const hhmm = (ms) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const win = (key, left, resetsAt, extra = {}) => ({ key, left, resetsAt, level: left < 10 ? "bad" : left < 20 ? "warn" : "ok", ...extra });
const row = (id, name, windows, extra = {}) => ({ id, name, provider: "claude", ok: true, state: "ok", windows, ...extra });
const run = (state, rows, now, settings = {}, levels) => decide({ state, settings: { ...DEFAULTS, ...settings }, rows, now, levels });
const R5 = T0 + 80 * 60_000; // 15:10, in 1 h 20 m

test("first crossing: one note with the card's wording", () => {
  const { notes, state } = run(null, [row("a", "Claude work", [win("5h", 9, R5)])], T0, { red: false });
  assert.equal(notes.length, 1);
  assert.deepEqual([notes[0].kind, notes[0].id, notes[0].key, notes[0].level, notes[0].threshold], ["low", "a", "5h", "warn", 20]);
  assert.equal(notes[0].title, "Claude work: 5h at 9% left");
  assert.equal(notes[0].body, `Resets ${hhmm(R5)} (in 1 h 20 m)`);
  assert.ok(state.windows["a|5h"]);
});

test("above the first line: nothing; exactly at it: nothing (strict, like the level)", () => {
  assert.equal(run(null, [row("a", "A", [win("5h", 20, R5), win("week", 55, R5)])], T0).notes.length, 0);
});

test("red fires once more after yellow, and a reading past both fires one note", () => {
  const rows = (left) => [row("a", "A", [win("5h", left, R5)])];
  let r = run(null, rows(19), T0);
  assert.deepEqual([r.notes[0].level, r.notes[0].threshold], ["warn", 20]);
  r = run(r.state, rows(15), T0 + 60_000);
  assert.equal(r.notes.length, 0);
  r = run(r.state, rows(9.6), T0 + 120_000);
  assert.equal(r.notes.length, 1);
  assert.deepEqual([r.notes[0].level, r.notes[0].threshold, r.notes[0].title], ["bad", 10, "A: 5h at 9% left"]); // 9.6 is below 10, so it never reads 10
  const jump = run(null, rows(4), T0); // never alerted, already past both: one note, the deeper line
  assert.equal(jump.notes.length, 1);
  assert.deepEqual([jump.notes[0].level, jump.notes[0].threshold], ["bad", 10]);
  assert.equal(run(jump.state, rows(3), T0 + 60_000).notes.length, 0);
});

test("red may be off, and a lone yellow still works", () => {
  let r = run(null, [row("a", "A", [win("5h", 5, R5)])], T0, { red: false });
  assert.deepEqual(r.notes.map((n) => n.level), ["warn"]);
  r = run(r.state, [row("a", "A", [win("5h", 2, R5)])], T0 + 1, { red: false });
  assert.equal(r.notes.length, 0);
});

test("yellow may be off: a bar that turns red still alerts, a bar that is only yellow does not", () => {
  const rows = (left) => [row("a", "A", [win("5h", left, R5)])];
  let r = run(null, rows(15), T0, { yellow: false });
  assert.deepEqual(r.notes, []);
  r = run(r.state, rows(8), T0 + 1, { yellow: false });
  assert.deepEqual(r.notes.map((n) => n.level), ["bad"]);
  assert.deepEqual(run(null, rows(8), T0, { yellow: false, red: false }).notes, []);
});

test("the lines are Appearance's: yellow and red cross where the bar changes colour, whatever the settings once said", () => {
  const levels = { warn: 40, bad: 15 };
  const rows = (left) => [row("a", "A", [win("5h", left, R5)])];
  assert.deepEqual(run(null, rows(40), T0, {}, levels).notes, [], "exactly yellow is still ok (strict)");
  let r = run(null, rows(39), T0, {}, levels);
  assert.deepEqual([r.notes[0].level, r.notes[0].threshold, r.notes[0].title], ["warn", 40, "A: 5h at 39% left"]);
  r = run(r.state, rows(14.6), T0 + 1, {}, levels);
  assert.deepEqual([r.notes[0].level, r.notes[0].threshold, r.notes[0].title], ["bad", 15, "A: 5h at 14% left"]);
  assert.deepEqual(run(null, rows(25), T0).notes, [], "25 is ok on the default 20");
});

test("moving a line mid-period repeats nothing already said; state is keyed by level name", () => {
  const rows = (left) => [row("a", "A", [win("5h", left, R5)])];
  let r = run(null, rows(18), T0); // yellow at the default 20
  assert.deepEqual(r.notes.map((n) => n.level), ["warn"]);
  assert.deepEqual(r.state.windows["a|5h"].sent, ["warn"]);
  // The operator moves yellow to 35 and red to 5: the bar is still yellow, and yellow was already said.
  r = run(r.state, rows(18), T0 + 1, {}, { warn: 35, bad: 5 });
  assert.deepEqual(r.notes, []);
  // Red moved to 25: this bar turns red now, which is new.
  r = run(r.state, rows(18), T0 + 2, {}, { warn: 35, bad: 25 });
  assert.deepEqual(r.notes.map((n) => [n.level, n.threshold]), [["bad", 25]]);
  r = run(r.state, rows(18), T0 + 3, {}, { warn: 20, bad: 10 });
  assert.deepEqual(r.notes, []);
});

test("alert state from the numbered version is read as level names, so an upgrade repeats nothing", () => {
  const old = { windows: { "a|5h": { R: R5, left: 8, sent: [20, 10], low: true, seen: T0 } } };
  assert.deepEqual(run(old, [row("a", "A", [win("5h", 8, R5)])], T0 + 1).notes, []);
  const half = { windows: { "a|5h": { R: R5, left: 15, sent: [20], low: true, seen: T0 } } };
  const r = run(half, [row("a", "A", [win("5h", 8, R5)])], T0 + 1);
  assert.deepEqual(r.notes.map((n) => n.level), ["bad"]);
});

test("no repeat in the same period, even when the period end wobbles by seconds", () => {
  let r = run(null, [row("a", "A", [win("5h", 8, R5)])], T0);
  assert.equal(r.notes.length, 1);
  for (let i = 1; i < 5; i++) r = run(r.state, [row("a", "A", [win("5h", 8, R5 + i * 4000)])], T0 + i * 300_000);
  assert.equal(r.notes.length, 0);
});

test("re-arm after reset: the next period alerts again", () => {
  let r = run(null, [row("a", "A", [win("5h", 8, R5)])], T0, { resetShort: "off" });
  assert.equal(r.notes.length, 1);
  const R5b = R5 + 5 * H;
  r = run(r.state, [row("a", "A", [win("5h", 100, R5b)])], R5 + 60_000, { resetShort: "off" });
  assert.equal(r.notes.length, 0);
  r = run(r.state, [row("a", "A", [win("5h", 7, R5b)])], R5b - H, { resetShort: "off" });
  assert.equal(r.notes.length, 1);
  assert.equal(r.notes[0].threshold, 10); // 7% in a fresh period crosses both lines at once: the deeper one speaks
});

test("restart persistence: state through JSON on disk does not re-alert; a never-alerted low window alerts once", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "minion-alerts-"));
  const file = path.join(dir, "alert-state.json");
  const rows = [row("a", "A", [win("5h", 8, R5)]), row("b", "B", [win("5h", 90, R5)])];
  const first = run(null, rows, T0);
  assert.equal(first.notes.length, 1);
  writeJson(file, first.state);
  const loaded = readJson(file, null); // a new launch
  assert.equal(run(loaded, rows, T0 + 600_000).notes.length, 0);
  // B was fine at the last launch and is low now: it alerts, A does not.
  const later = [rows[0], row("b", "B", [win("5h", 12, R5)])];
  const r = run(loaded, later, T0 + 600_000);
  assert.deepEqual(r.notes.map((n) => n.id), ["b"]);
  // No state file at all: a low window alerts once, and a second launch with that state is quiet.
  const none = run(readJson(path.join(dir, "missing.json"), null), rows, T0);
  assert.equal(none.notes.length, 1);
  assert.equal(readJson(path.join(dir, "missing.json"), "x"), "x");
  fs.writeFileSync(file, "{broken");
  assert.equal(readJson(file, null), null);
});

test("muted account: no low and no reset notes; unmuting alerts for what is low", () => {
  const rows = [row("a", "A", [win("5h", 5, R5)]), row("b", "B", [win("5h", 5, R5)])];
  let r = run(null, rows, T0, { muted: ["a"] });
  assert.deepEqual(r.notes.map((n) => n.id), ["b"]);
  r = run(r.state, rows, T0 + 1, { muted: [] });
  assert.deepEqual(r.notes.map((n) => n.id), ["a"]);
});

test("master off: nothing, and the state is left alone", () => {
  const rows = [row("a", "A", [win("5h", 5, R5)])];
  const r = run({ windows: {} }, rows, T0, { enabled: false });
  assert.deepEqual(r, { notes: [], state: { windows: {} } });
});

test("held, erroring, checking and signed-out rows never alert; web windows never alert", () => {
  const w = [win("5h", 3, R5)];
  const rows = [
    row("held", "H", w, { held: true }),
    row("err", "E", w, { ok: false, state: "error" }),
    row("sign", "S", w, { ok: false, state: "signin" }),
    row("chk", "C", w, { ok: undefined, state: "checking" }),
    row("web", "W", [win("web chat", 3, R5, { web: true })]),
  ];
  const r = run(null, rows, T0);
  assert.deepEqual(r.notes, []);
  assert.deepEqual(r.state.windows, {});
});

test("Grok's two meters are independent, each with its own name", () => {
  const meters = (inc, bot) => [row("g", "Grok 1", [win("included", inc, R5 * 2), win("bot", bot, R5 * 2)])];
  let r = run(null, meters(50, 18), T0);
  assert.deepEqual(r.notes.map((n) => n.title), ["Grok 1: Grok Bot at 18% left"]);
  r = run(r.state, meters(17, 18), T0 + 1);
  assert.deepEqual(r.notes.map((n) => n.title), ["Grok 1: Grok at 17% left"]);
  r = run(r.state, meters(17, 9), T0 + 2);
  assert.deepEqual(r.notes.map((n) => n.title), ["Grok 1: Grok Bot at 9% left"]);
});

test("week windows are named like the card, and a day away shows its weekday", () => {
  const R = new Date(2026, 11, 12, 9, 5).getTime();
  const { notes } = run(null, [row("a", "A", [win("week sonnet", 12, R)])], T0);
  assert.equal(notes[0].title, "A: week · sonnet at 12% left");
  assert.match(notes[0].body, /^Resets Sat 09:05 \(in 1 d 19 h\)$/);
  assert.equal(when(R, T0), "Sat 09:05");
  assert.equal(inSpan(45 * 60_000), "45 m");
});

// ---- reset alerts ----
const lowThenReset = (settings, key = "5h", left = 8) => {
  const first = run(null, [row("a", "A", [win(key, left, R5)])], T0, settings);
  const R5b = R5 + 5 * H;
  return { first, R5b, after: (windows, now = R5 + 60_000) => run(first.state, [row("a", "A", windows)], now, settings) };
};

test("reset: after a low alert it fires once, when the passed period is confirmed by a later end", () => {
  const { first, R5b, after } = lowThenReset({});
  assert.equal(first.notes[0].kind, "low");
  // Past the end but the reading still carries the old end: not confirmed.
  assert.deepEqual(after([win("5h", 8, R5)], R5 + 1000).notes, []);
  const r = after([win("5h", 100, R5b)]);
  assert.equal(r.notes.length, 1);
  assert.deepEqual([r.notes[0].kind, r.notes[0].title, r.notes[0].body], ["reset", "A: 5h reset — 100% left", `Next reset ${when(R5b, R5 + 60_000)}`]);
  const again = run(r.state, [row("a", "A", [win("5h", 99, R5b)])], R5 + 120_000);
  assert.deepEqual(again.notes, []);
});

test("reset: a window never alerted low stays quiet in the default mode, speaks in always, never in off", () => {
  const rows = (left, R) => [row("a", "A", [win("5h", left, R)])];
  const R5b = R5 + 5 * H;
  for (const [resetShort, count] of [["low", 0], ["always", 1], ["off", 0]]) {
    const first = run(null, rows(60, R5), T0, { resetShort });
    assert.deepEqual(first.notes, []);
    assert.equal(run(first.state, rows(100, R5b), R5 + 60_000, { resetShort }).notes.length, count, resetShort);
  }
});

test("reset: the week setting governs week-class windows, the short one the rest (defaults: week always, short low)", () => {
  assert.deepEqual([DEFAULTS.resetWeek, DEFAULTS.resetShort], ["always", "low"]);
  const Rw = T0 + 3 * 24 * H, Rw2 = Rw + 7 * 24 * H;
  const rows = (left, R) => [row("a", "A", [win("week", left, R)])];
  for (const [resetWeek, count] of [["always", 1], ["low", 0], ["off", 0]]) {
    const first = run(null, rows(60, Rw), T0, { resetWeek });
    assert.equal(run(first.state, rows(100, Rw2), Rw + 60_000, { resetWeek }).notes.length, count, resetWeek);
  }
  // The short setting does not touch a week window, nor the week setting a 5h.
  const first = run(null, rows(60, Rw), T0, { resetShort: "off" });
  assert.equal(run(first.state, rows(100, Rw2), Rw + 60_000, { resetShort: "off" }).notes.length, 1);
  const f5 = run(null, [row("a", "A", [win("5h", 60, R5)])], T0, { resetWeek: "off", resetShort: "always" });
  assert.equal(run(f5.state, [row("a", "A", [win("5h", 100, R5 + 5 * H)])], R5 + 60_000, { resetWeek: "off", resetShort: "always" }).notes.length, 1);
});

test("reset: a day-away next reset carries its weekday", () => {
  const Rw = new Date(2026, 11, 17, 9, 5).getTime();
  const first = run(null, [row("a", "A", [win("week", 6, T0 + H)])], T0);
  const r = run(first.state, [row("a", "A", [win("week", 100, Rw)])], T0 + 2 * H);
  assert.equal(r.notes[0].body, "Next reset Thu 09:05");
});

test("reset: a week reset supersedes a 5h reset at the same time, for that account only", () => {
  const R5b = R5 + 5 * H, Rw = R5 + 7 * 24 * H;
  const first = run(null, [
    row("a", "A", [win("5h", 5, R5), win("week", 6, R5)]),
    row("b", "B", [win("5h", 5, R5)]),
  ], T0);
  assert.equal(first.notes.length, 3);
  const r = run(first.state, [
    row("a", "A", [win("5h", 100, R5b), win("week", 100, Rw)]),
    row("b", "B", [win("5h", 100, R5b)]),
  ], R5 + 60_000);
  assert.deepEqual(r.notes.map((n) => [n.id, n.key]), [["a", "week"], ["b", "5h"]]);
});

test("reset: a 5h that was low still speaks when the week reset was never low", () => {
  const R5b = R5 + 5 * H, Rw = R5 + 7 * 24 * H;
  const st = { resetWeek: "low" };
  const first = run(null, [row("a", "A", [win("5h", 5, R5), win("week", 70, R5)])], T0, st);
  const r = run(first.state, [row("a", "A", [win("5h", 100, R5b), win("week", 100, Rw)])], R5 + 60_000, st);
  assert.deepEqual(r.notes.map((n) => n.key), ["5h"]);
});

test("reset: week off, short on: the 5h reset speaks even in the round the week window reset", () => {
  const R5b = R5 + 5 * H, Rw = R5 + 7 * 24 * H;
  const settings = { resetWeek: "off", resetShort: "always" };
  const first = run(null, [row("a", "A", [win("5h", 5, R5), win("week", 6, R5)])], T0, settings);
  const r = run(first.state, [row("a", "A", [win("5h", 100, R5b), win("week", 100, Rw)])], R5 + 60_000, settings);
  assert.deepEqual(r.notes.map((n) => n.key), ["5h"]);
  // Week on, short off: only the week one, as ever.
  const s2 = { resetWeek: "always", resetShort: "off" };
  const f2 = run(null, [row("a", "A", [win("5h", 5, R5), win("week", 6, R5)])], T0, s2);
  assert.deepEqual(run(f2.state, [row("a", "A", [win("5h", 100, R5b), win("week", 100, Rw)])], R5 + 60_000, s2).notes.map((n) => n.key), ["week"]);
});

test("reset: Grok's meters follow the week setting", () => {
  const Rn = R5 * 2, Rb = Rn + 30 * 24 * H;
  for (const [resetWeek, count] of [["always", 1], ["off", 0]]) {
    const first = run(null, [row("g", "G", [win("bot", 60, Rn)])], T0, { resetWeek });
    assert.equal(run(first.state, [row("g", "G", [win("bot", 100, Rb)])], Rn + 1000, { resetWeek }).notes.length, count, resetWeek);
  }
});

test("reset: Grok's meters reset independently", () => {
  const Rn = R5 * 2, Rb = Rn + 30 * 24 * H;
  const first = run(null, [row("g", "G", [win("included", 8, Rn), win("bot", 9, Rn)])], T0);
  assert.equal(first.notes.length, 2);
  const r = run(first.state, [row("g", "G", [win("included", 8, Rn), win("bot", 100, Rb)])], Rn + 1000);
  assert.deepEqual(r.notes.map((n) => [n.key, n.kind]), [["bot", "reset"]]);
  assert.equal(r.notes[0].title, "G: Grok Bot reset — 100% left");
});

test("reset: the window gone while it was away, back with a later end, still announces once", () => {
  const { after, R5b } = lowThenReset({});
  const gone = after([]); // 5h vanishes from the row between the end and the next use
  assert.deepEqual(gone.notes, []);
  const back = run(gone.state, [row("a", "A", [win("5h", 100, R5b)])], R5 + 3 * H);
  assert.deepEqual(back.notes.map((n) => n.kind), ["reset"]);
});

test("reset: a muted account or master off never announces a reset", () => {
  const { first, R5b } = lowThenReset({});
  const rows = [row("a", "A", [win("5h", 100, R5b)])];
  assert.deepEqual(run(first.state, rows, R5 + 60_000, { muted: ["a"] }).notes, []);
  assert.deepEqual(run(first.state, rows, R5 + 60_000, { enabled: false }).notes, []);
});

test("reset: a new period that is already low alerts low again, and announces the reset first", () => {
  const { first, R5b } = lowThenReset({});
  const r = run(first.state, [row("a", "A", [win("5h", 5, R5b)])], R5 + 60_000);
  assert.deepEqual(r.notes.map((n) => n.kind), ["reset"]);
  assert.ok(r.state.windows["a|5h"].sent.includes("warn") && r.state.windows["a|5h"].sent.includes("bad"));
  assert.equal(r.state.windows["a|5h"].low, false);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "minion-alerts-"));
  const file = path.join(dir, "alert-state.json");
  writeJson(file, r.state);
  assert.deepEqual(readJson(file, null).windows["a|5h"].sent, r.state.windows["a|5h"].sent);
  const R5c = R5b + 5 * H;
  const r2 = run(r.state, [row("a", "A", [win("5h", 5, R5c)])], R5b + 60_000);
  assert.equal(r2.notes.filter((n) => n.kind === "low" || n.kind === "reset").length, 0);
  const always = { resetShort: "always" };
  const a0 = run(null, [row("a", "A", [win("5h", 5, R5)])], T0, always);
  const a1 = run(a0.state, [row("a", "A", [win("5h", 5, R5b)])], R5 + 60_000, always);
  assert.equal(a1.notes.filter((n) => n.kind === "reset").length, 1);
  assert.equal(a1.notes.filter((n) => n.kind === "low").length, 0);
  assert.equal(a1.state.windows["a|5h"].low, false);
  const a2 = run(a1.state, [row("a", "A", [win("5h", 5, R5c)])], R5b + 60_000, always);
  assert.equal(a2.notes.filter((n) => n.kind === "reset").length, 1);
  assert.equal(a2.notes.filter((n) => n.kind === "low").length, 0);
  const unknown = run(first.state, [row("a", "A", [win("5h", 50, null)])], R5 + 60_000);
  assert.equal(unknown.notes.filter((n) => n.kind === "reset").length, 0);
  assert.equal(unknown.notes.some((n) => n.body === "No reset time known yet"), false);
});

test("no period end: a low alert re-arms only after recovery above the line", () => {
  let r = run(null, [row("a", "A", [win("5h", 10, null)])], T0, { red: false });
  assert.equal(r.notes.length, 1);
  assert.equal(r.notes[0].body, "No reset time known");
  r = run(r.state, [row("a", "A", [win("5h", 15, null)])], T0 + 1, { red: false });
  assert.equal(r.notes.length, 0);
  r = run(r.state, [row("a", "A", [win("5h", 50, null)])], T0 + 2, { red: false });
  r = run(r.state, [row("a", "A", [win("5h", 15, null)])], T0 + 3, { red: false });
  assert.equal(r.notes.length, 1);
  // Same recover-then-drop with a known period end: re-arm is not gated on R === null.
  let k = run(null, [row("a", "A", [win("5h", 15, R5)])], T0, { red: false });
  assert.equal(k.notes.length, 1);
  assert.ok(k.state.windows["a|5h"].sent.includes("warn"));
  k = run(k.state, [row("a", "A", [win("5h", 50, R5)])], T0 + 1, { red: false });
  assert.equal(k.notes.length, 0);
  assert.ok(!k.state.windows["a|5h"].sent.includes("warn"));
  k = run(k.state, [row("a", "A", [win("5h", 15, R5)])], T0 + 2, { red: false });
  assert.equal(k.notes.length, 1);
  assert.equal(k.notes[0].kind, "low");
});

test("cleanSettings: only known fields; the two alert switches default on", () => {
  assert.deepEqual(cleanSettings(undefined), DEFAULTS);
  assert.deepEqual([DEFAULTS.yellow, DEFAULTS.red], [true, true]);
  const s = cleanSettings({ enabled: false, yellow: false, red: "yes", resetWeek: "low", resetShort: "off", muted: ["x", "x", 5], junk: 1 });
  assert.deepEqual(s, { enabled: false, yellow: false, red: true, resetWeek: "low", resetShort: "off", muted: ["x", "5"] });
  assert.equal(cleanSettings({ resetWeek: "loud" }).resetWeek, "always");
});

test("cleanSettings migration: the old numbers are dropped; a first alert that was off becomes yellow off", () => {
  const kept = cleanSettings({ first: 30, second: null, enabled: true });
  assert.deepEqual([kept.yellow, kept.red, "first" in kept, "second" in kept], [true, true, false, false]);
  for (const off of [null, "", "off"]) assert.equal(cleanSettings({ first: off, second: 10 }).yellow, false, JSON.stringify(off));
  assert.equal(cleanSettings({ first: 20, second: 5 }).red, true);
  assert.equal(cleanSettings({ first: null, yellow: true }).yellow, true, "an explicit new switch wins");
});

test("cleanSettings: a saved single reset mode seeds both new settings, except the old default", () => {
  for (const mode of ["always", "off"]) {
    const s = cleanSettings({ reset: mode });
    assert.deepEqual([s.resetWeek, s.resetShort], [mode, mode], mode);
  }
  const d = cleanSettings({ reset: "low" });
  assert.deepEqual([d.resetWeek, d.resetShort], ["always", "low"]);
  assert.equal("reset" in d, false);
  // An explicit new setting wins over the old one; a stray old value is ignored.
  const m = cleanSettings({ reset: "off", resetWeek: "always" });
  assert.deepEqual([m.resetWeek, m.resetShort], ["always", "off"]);
  assert.deepEqual([cleanSettings({ reset: "loud" }).resetWeek, cleanSettings({ resetMode: "off" }).resetShort], ["always", "off"]);
});

test("old state is forgotten after a month", () => {
  const first = run(null, [row("a", "A", [win("5h", 5, R5)])], T0);
  const r = run(first.state, [], T0 + 31 * 24 * H);
  assert.deepEqual(r.state.windows, {});
});
