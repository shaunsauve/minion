// Operator 2026-12-15: "how do we account for situations where claude is delegating to minimax. also how do we account for subagent activity?"
// An in-process sub-agent's log (<session>/subagents/*.jsonl) moves the agent's last write and names its model; finished ones are not read.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { candidates, claudeDirName } from "./logs.mjs";

test("SUB-1: a sub-agent writing now keeps its parent working and names its model", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "minion-sub-"));
  const cwd = "/work/proj";
  const d = path.join(root, "projects", claudeDirName(cwd));
  fs.mkdirSync(path.join(d, "s1", "subagents"), { recursive: true });
  const line = (model) => JSON.stringify({ type: "assistant", cwd, timestamp: "2026-12-15T10:00:00Z", message: { model } }) + "\n";
  fs.writeFileSync(path.join(d, "s1.jsonl"), line("claude-opus-5-5"));
  const old = Date.now() / 1000 - 300;
  fs.utimesSync(path.join(d, "s1.jsonl"), old, old);
  fs.writeFileSync(path.join(d, "s1", "subagents", "a.jsonl"), line("MiniMax-M4"));
  const done = path.join(d, "s1", "subagents", "b.jsonl");
  fs.writeFileSync(done, line("claude-sonnet-5-5"));
  fs.utimesSync(done, old - 3600, old - 3600);
  const [c] = candidates({ dir: root, family: "claude", login: "x" }, new Set([cwd]), Date.now() - 86_400_000);
  assert.equal(c.model, "claude-opus-5-5");
  assert.ok(Date.now() - c.mtime < 10_000, "the sub-agent's write is the agent's newest");
  assert.deepEqual(c.subagents.map((s) => s.model), ["MiniMax-M4"]);
  fs.rmSync(root, { recursive: true, force: true });
});
