// E39 slice A (docs/specs/minion-hub.md "The test that fails today" (a)): read ops over a fixture root.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { makeFixture, NOW } from "./fixture.mjs";
import { call } from "./ops.mjs";

const fx = makeFixture();
process.env.IAHP_USAGE_ROOT = fx.root;
const ctx = { now: NOW, home: fx.base, env: { CLAUDE_CONFIG_DIR: fx.claudeDir }, cwd: fx.base };

test("usage answers the newest plan line per account, with levels, offline", async () => {
  const r = await call("usage", {}, ctx);
  assert.equal(r.live, false);
  assert.equal(r.asOf, "2026-12-07T11:55:00.000Z");
  const max = r.accounts.find((a) => a.id === "a1");
  assert.equal(max.name, "Max");
  assert.equal(max.provider, "claude");
  assert.equal(max.checkedAt, "2026-12-07T11:55:00.000Z");
  assert.deepEqual(max.windows.find((w) => w.key === "5h"), { key: "5h", left: 12, resetsAt: "2026-12-07T15:00:00.000Z", level: "warn" });
  assert.equal(max.windows.find((w) => w.key === "7d").level, "ok");
  assert.equal(r.accounts.find((a) => a.id === "g1").windows[0].left, 25);
});

test("usage filters by account id or name; unknown account is an error", async () => {
  const r = await call("usage", { account: "max" }, ctx);
  assert.deepEqual(r.accounts.map((a) => a.id), ["a1"]);
  await assert.rejects(call("usage", { account: "nobody" }, ctx), /unknown account/i);
});

test("history answers store.query and refuses a bad range", async () => {
  const r = await call("history", { range: "24h" }, ctx);
  assert.equal(r.live, false);
  assert.ok(r.asOf);
  assert.equal(r.accounts.find((a) => a.id === "a1").windows["5h"].flat().length, 2);
  await assert.rejects(call("history", { range: "5y" }, ctx), /range/);
  assert.equal((await call("history", { range: "all" }, ctx)).live, false, "R17: all is a range");
  assert.equal((await call("repos", { range: "all" }, ctx)).live, false, "R17: all is a range");
  await assert.rejects(call("history", {}, ctx), /range/);
});

test("repos answers rows with tilde paths and no series", async () => {
  const r = await call("repos", { range: "7d" }, ctx);
  assert.equal(r.live, false);
  assert.equal(r.repos.length, 1);
  assert.equal(r.repos[0].name, "demo");
  assert.equal(r.repos[0].tokens.in, 10);
  assert.equal(r.repos[0].series, undefined);
  const none = await call("repos", { range: "7d", account: "g1" }, ctx);
  assert.deepEqual(none.repos, []);
});

test("whoami matches CLAUDE_CONFIG_DIR to the account and carries its levels", async () => {
  const r = await call("whoami", {}, ctx);
  assert.equal(r.live, false);
  assert.equal(r.login.provider, "claude");
  assert.equal(r.account.id, "a1");
  assert.equal(r.account.windows.find((w) => w.key === "5h").level, "warn");
  assert.equal(JSON.stringify(r).includes("u-1"), false, "the identity key never leaves");
});

test("whoami with no matching login says so", async () => {
  const r = await call("whoami", {}, { ...ctx, env: {}, home: fx.base });
  assert.equal(r.account, null);
});

test("records is empty until slice B", async () => {
  const r = await call("records", {}, ctx);
  assert.deepEqual(r.records, []);
  assert.equal(r.live, false);
});

test("an unknown tool is an error", async () => {
  await assert.rejects(call("nope", {}, ctx), /unknown tool/i);
});

// E39 slice C, H10: a newer browser-reported line never hides the fetched windows; it is added under its web key.
test("offline usage: a web plan line is added beside the fetched windows, not in place of them (hub H10)", async () => {
  const fx = makeFixture();
  process.env.IAHP_USAGE_ROOT = fx.root;
  fs.appendFileSync(path.join(fx.root, "history", "plan-2026-12.jsonl"), JSON.stringify({ t: "2026-12-07T11:58:00Z", a: "g1", w: { "web chat": [64, "2026-12-07T14:00:00Z"] }, src: "web" }) + "\n");
  const r = await call("usage", { account: "g1" }, { now: NOW });
  const keys = r.accounts[0].windows.map((w) => [w.key, w.left, w.src ?? "fetched"]);
  assert.deepEqual(keys, [["chat", 25, "fetched"], ["web chat", 36, "web"]]);
  assert.equal(r.accounts[0].checkedAt, "2026-12-07T11:00:00.000Z", "checkedAt stays the fetch's time");
});

test("usage and whoami carry the lines in force; offline they come from levels.json, which main keeps in step with Appearance", async () => {
  const file = path.join(process.env.IAHP_USAGE_ROOT, "levels.json");
  try {
    let r = await call("usage", {}, ctx);
    assert.deepEqual(r.levels, { warn: 20, bad: 10 });
    fs.writeFileSync(file, JSON.stringify({ warn: 40, bad: 15 }));
    r = await call("usage", {}, ctx);
    assert.deepEqual(r.levels, { warn: 40, bad: 15 });
    const lvl = async (key) => (await call("usage", {}, ctx)).accounts.find((a) => a.id === "a1").windows.find((w) => w.key === key).level;
    assert.equal(await lvl("5h"), "bad", "12% left is under the red line at 15");
    fs.writeFileSync(file, JSON.stringify({ warn: 40, bad: 10 }));
    assert.deepEqual([await lvl("5h"), await lvl("7d")], ["warn", "ok"]);
    fs.writeFileSync(file, JSON.stringify({ warn: 80, bad: 10 }));
    assert.deepEqual([await lvl("5h"), await lvl("7d")], ["warn", "warn"], "70% left is under a yellow line at 80");
    assert.deepEqual((await call("whoami", {}, ctx)).levels, { warn: 80, bad: 10 });
    // The app hands its own lines in; they win over the file.
    assert.deepEqual((await call("usage", {}, { ...ctx, levels: { warn: 30, bad: 5 } })).levels, { warn: 30, bad: 5 });
    fs.writeFileSync(file, "{broken");
    assert.deepEqual((await call("usage", {}, ctx)).levels, { warn: 20, bad: 10 });
  } finally { fs.rmSync(file, { force: true }); }
});
