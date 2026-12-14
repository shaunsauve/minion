// PLUG-USAGE: what a plugin with usage: "read" is given: states, levels from the operator's lines, window class, and U8's pace words, with no web windows and nothing but the listed fields.
import assert from "node:assert/strict";
import test from "node:test";
import { paceWord, usageForPlugins } from "./usage.mjs";

const H = 3_600_000, NOW = 1_700_000_000_000;
const row = (id, state, windows, o = {}) => ({ id, provider: "claude", name: `Acct ${id}`, ok: state === "ok", line: "", icon: "<svg/>", state, windows, ...o });

test("pace words follow U8: more than 5 points past an even pace is using fast, within 5 on track, more than 5 short room to spare, none left used up, unknown length no word", () => {
  const R = NOW + 2.5 * H; // half of a 5 h window left: an even pace has 50% left
  assert.deepEqual([paceWord(40, "5h", R, NOW).pace, paceWord(46, "5h", R, NOW).pace, paceWord(50, "5h", R, NOW).pace, paceWord(56, "5h", R, NOW).pace, paceWord(0, "5h", R, NOW).pace], ["usingFast", "onTrack", "onTrack", "roomToSpare", "usedUp"]);
  assert.equal(paceWord(40, "5h", R, NOW).paceLeft, 50);
  assert.deepEqual(paceWord(40, "mystery", null, NOW), { paceLeft: null, pace: null });
});

test("rows become accounts: held and signed-out say so, web windows never cross, levels use the operator's lines, and only the listed fields are present", () => {
  const w = (key, left, resetsAt, o = {}) => ({ key, left, resetsAt, level: left < 10 ? "bad" : left < 20 ? "warn" : "ok", ...o });
  const rows = [
    row("a", "ok", [w("5h", 18, NOW + 2.5 * H), w("week", 61.5, NOW + 3 * 24 * H), w("week", 5, null, { web: true }), w("bot", 90, NOW + 30 * H, { parts: { chat: 1, build: 2, other: 3 } })]),
    row("b", "ok", [w("5h", 50, NOW + H)]), row("c", "signin", []), row("d", "error", []), row("e", "checking", []),
  ];
  const out = usageForPlugins({ rows, held: new Set(["b"]), levels: { warn: 25, bad: 10 }, now: NOW, asOf: NOW - 5000, minion: "0.2.0" });
  assert.deepEqual(out.levels, { warn: 25, bad: 10 });
  assert.equal(out.asOf, NOW - 5000);
  assert.deepEqual(out.accounts.map((a) => [a.id, a.state]), [["a", "fresh"], ["b", "held"], ["c", "signedOut"], ["d", "error"], ["e", "checking"]]);
  const a = out.accounts[0];
  assert.deepEqual(a.windows.map((x) => x.window), ["5h", "week", "bot"], "the web window is left out");
  assert.deepEqual(Object.keys(a.windows[0]).sort(), ["class", "label", "left", "level", "pace", "paceLeft", "resetsAt", "window"]);
  assert.deepEqual(Object.keys(a).sort(), ["id", "name", "provider", "state", "windows"]);
  assert.equal(a.windows[0].class, "short");
  assert.equal(a.windows[1].class, "week");
  assert.equal(a.windows[1].left, 61.5, "unrounded");
  assert.equal(a.windows[2].label, "Grok Bot");
  assert.ok(!JSON.stringify(out).includes("svg"));
});
