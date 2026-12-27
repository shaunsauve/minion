// E37: the level function, the glance row view, and the login summary. Plain node; no Electron.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { glanceRows, levelOf } from "../refresh.mjs";
import * as sources from "./sources.mjs";

test("R1: red below 10, yellow below 20, green otherwise, strict at the edges", () => {
  for (const [left, level] of [[0, "bad"], [9.9, "bad"], [10, "warn"], [19.9, "warn"], [20, "ok"], [100, "ok"]]) {
    assert.equal(levelOf(left), level, `left ${left}`);
  }
});

test("glanceRows adds windows (as % left, with level) and state, and no secret", () => {
  const rows = [
    { id: "a", provider: "claude", name: "Max", ok: true, line: "x" },
    { id: "b", provider: "grok", name: "G", ok: false, line: "Not signed in." },
    { id: "c", provider: "chatgpt", name: "C", ok: false, line: "HTTP 429" },
  ];
  const windows = { a: { "5h": [94, "2026-12-07T15:00:00Z"], week: [59.5, null] } };
  const out = glanceRows(rows, windows, () => "<svg/>");
  assert.deepEqual(out[0].windows, [
    { key: "5h", left: 6, resetsAt: Date.parse("2026-12-07T15:00:00Z"), level: "bad" },
    { key: "week", left: 40.5, resetsAt: null, level: "ok" },
  ]);
  assert.deepEqual(out.map((r) => r.state), ["ok", "signin", "error"]);
  assert.deepEqual(out[1].windows, []);
  assert.equal(out[2].line, "HTTP 429");
});

test("loginOf returns only a state word and a time, never a secret (R9)", async () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "minion-login-"));
  process.env.MINION_DATA_DIR = scratch;
  const soon = Date.now() + 3_600_000;
  const claude = sources.addAccount("claude");
  const kc = (blob) => ({ get: async () => JSON.stringify(blob) });
  const withRefresh = await sources.loginOf(claude, { keychain: kc({ claudeAiOauth: { accessToken: "SECRET-A", refreshToken: "SECRET-R", expiresAt: soon } }) });
  assert.deepEqual(withRefresh, { state: "renews", at: soon });
  assert.deepEqual(Object.keys(withRefresh).sort(), ["at", "state"]);
  assert.doesNotMatch(JSON.stringify(withRefresh), /SECRET/);

  const expired = await sources.loginOf(claude, { keychain: kc({ claudeAiOauth: { accessToken: "SECRET-A", refreshToken: "SECRET-R", expiresAt: Date.now() - 1000 } }) });
  assert.equal(expired.state, "expired");

  assert.equal((await sources.loginOf(claude, { keychain: { get: async () => "" } })).state, "expired"); // not signed in

  const gemini = sources.addAccount("gemini");
  const file = path.join(sources.homeOf(gemini), ".gemini", "oauth_creds.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ access_token: "SECRET-G", expiry_date: soon }));
  assert.deepEqual(await sources.loginOf(gemini, { keychain: { get: async () => "" } }), { state: "expires", at: soon });

  const mm = sources.addAccount("minimax");
  assert.deepEqual(await sources.loginOf(mm, { keychain: { get: async () => "SECRET-K" } }), { state: "key", at: null });
});

test("glanceRows carries a window's product split as numbers, and a plain window has none", () => {
  const rows = [{ id: "g", provider: "grok", name: "Grok", ok: true, line: "x" }];
  const out = glanceRows(rows, { g: { included: [6, "2026-12-14T15:12:15Z", { parts: { chat: 4, build: 2, other: 0 } }], bot: [4, null] } }, () => "");
  assert.deepEqual(out[0].windows[0].parts, { chat: 4, build: 2, other: 0 });
  assert.equal(out[0].windows[0].left, 94);
  assert.equal("parts" in out[0].windows[1], false);
  const junk = glanceRows(rows, { g: { included: [6, null, { parts: { chat: "4", build: 2 } }] } }, () => "");
  assert.equal("parts" in junk[0].windows[0], false);
});

// R13 (operator, 2026-12-13): a 5h window cannot be spent while the week is used up.
test("R13: the week at 0 caps the 5h at 0 and bad, keeping its own number; 0.6% left, no week, or a plain week do not cap", () => {
  const rows = [{ id: "a", provider: "claude", name: "A", ok: true, line: "x" }];
  const at = (windows) => glanceRows(rows, { a: windows }, () => "<svg/>")[0].windows;
  const capped = at({ "5h": [0, null], week: [100, null] });
  assert.deepEqual(capped.map((w) => [w.key, w.left, w.level]), [["5h", 0, "bad"], ["week", 0, "bad"]]);
  assert.equal(capped[0].own, 100);
  assert.equal(capped[0].capped, true);
  assert.equal(capped[1].capped, undefined);
  assert.equal(at({ "5h": [0, null], week: [99.6, null] })[0].left, 0); // week 0.4 left shows 0: capped
  assert.equal(at({ "5h": [0, null], week: [99.4, null] })[0].left, 100); // week 0.6 left shows 1: no cap
  assert.equal(at({ "5h": [0, null] })[0].left, 100); // no week window
  assert.equal(at({ "5h": [0, null], "week opus": [100, null], week: [50, null] })[0].left, 0); // any week-class window
});

test("R13a: while the week is used up, the 5h resets when the week does (its own reset kept); a week with time left leaves it alone", () => {
  const rows = [{ id: "a", provider: "minimax", name: "A", ok: true, line: "x" }];
  const at = (windows) => glanceRows(rows, { a: windows }, () => "<svg/>")[0].windows;
  const h = (ms) => new Date(Date.now() + ms).toISOString();
  const five = Date.parse(h(5 * 3600e3)), week = Date.parse(h(3 * 86400e3));
  const ws = at({ "5h": [100, h(5 * 3600e3)], week: [100, h(3 * 86400e3)] });
  assert.equal(Math.round(ws[0].resetsAt / 1000), Math.round(week / 1000), "already at 0: still bound to the week reset");
  assert.equal(ws[0].weekBound, true);
  assert.equal(Math.round(ws[0].ownResetsAt / 1000), Math.round(five / 1000));
  const fresh = at({ "5h": [10, h(5 * 3600e3)], week: [100, h(3 * 86400e3)] });
  assert.equal(fresh[0].left, 0); assert.equal(fresh[0].capped, true); assert.equal(fresh[0].weekBound, true);
  const open = at({ "5h": [100, h(5 * 3600e3)], week: [40, h(3 * 86400e3)] });
  assert.equal(Math.round(open[0].resetsAt / 1000), Math.round(five / 1000)); assert.equal(open[0].weekBound, undefined);
});
