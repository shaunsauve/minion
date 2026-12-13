import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createActivity } from "./activity.mjs";
import { glanceRows } from "../refresh.mjs";

const NOW = Date.UTC(2026, 11, 13, 12, 0, 0);

function setup() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "act-"));
  const proj = path.join(base, "projects", "-p");
  fs.mkdirSync(proj, { recursive: true });
  let clock = NOW;
  const calls = { stat: [], readdir: [] };
  const counting = {
    ...fs,
    statSync: (f, ...r) => { calls.stat.push(f); return fs.statSync(f, ...r); },
    readdirSync: (d, ...r) => { calls.readdir.push(d); return fs.readdirSync(d, ...r); },
  };
  const write = (name, agoMs, text = "{}\n") => {
    const f = path.join(proj, name);
    fs.writeFileSync(f, text);
    const t = new Date(NOW - agoMs);
    fs.utimesSync(f, t, t);
    return f;
  };
  const accounts = [{ id: "a1", provider: "claude" }, { id: "mm", provider: "minimax" }];
  const act = createActivity({
    accounts: () => accounts,
    logins: () => [{ provider: "claude", dir: base, identity: "me@x", label: "me" }],
    roots: { claude: [base] },
    identityOf: (a) => (a.id === "a1" ? "me@x" : ""),
    fs: counting,
    now: () => clock,
  });
  return { base, proj, calls, write, act, advance: (ms) => { clock += ms; }, accounts };
}

test("a log written 10 s ago makes its account active; 2 min ago does not", async () => {
  const s = setup();
  s.write("a.jsonl", 10_000);
  assert.deepEqual([...(await s.act.tick())], ["a1"]);
  const s2 = setup();
  s2.write("a.jsonl", 120_000);
  assert.equal((await s2.act.tick()).size, 0);
});

test("a new session file in a hot project folder is seen on the next tick without a full listing", async () => {
  const s = setup();
  s.write("a.jsonl", 10_000);
  await s.act.tick();
  s.advance(10_000);
  s.write("b.jsonl", 0, '{"message":{"model":"MiniMax-M4"}}\n'); // the new session belongs to the other account
  s.calls.readdir.length = 0;
  const active = await s.act.tick();
  assert.deepEqual([...active].sort(), ["a1", "mm"]);
  assert.ok(s.calls.readdir.every((d) => d === s.proj), "no recursive listing on a tick");
});

test("a tick stats only the hot set, never old files", async () => {
  const s = setup();
  s.write("hot.jsonl", 10_000);
  for (let i = 0; i < 20; i++) s.write(`old${i}.jsonl`, 3 * 24 * 3_600_000);
  await s.act.tick(); // full listing stats everything once
  s.advance(10_000);
  s.calls.stat.length = 0;
  await s.act.tick();
  assert.deepEqual(s.calls.stat.map((f) => path.basename(f)), ["hot.jsonl"]);
});

test("a MiniMax model in the tail of an active log attributes it to the MiniMax account", async () => {
  const s = setup();
  s.write("m.jsonl", 5_000, '{"message":{"model":"MiniMax-M4"}}\n');
  assert.deepEqual([...(await s.act.tick())], ["mm"]);
});

test("glanceRows marks only active accounts, with a boolean and nothing else", () => {
  const rows = [{ id: "a1", provider: "claude", name: "A", ok: true }, { id: "b", provider: "claude", name: "B", ok: true }];
  const out = glanceRows(rows, {}, () => "", {}, undefined, new Set(["a1"]));
  assert.equal(out[0].active, true);
  assert.equal("active" in out[1], false);
});
