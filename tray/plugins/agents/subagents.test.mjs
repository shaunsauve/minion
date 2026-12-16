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
  const line = (model, at = Date.now()) => JSON.stringify({ type: "assistant", cwd, timestamp: new Date(at).toISOString(), message: { model } }) + "\n";
  fs.writeFileSync(path.join(d, "s1.jsonl"), line("claude-opus-5-5", Date.now() - 300_000));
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

// IDLE-1 (operator 2026-12-16: agents idle since last night read "idle 50 min"): Claude Code appends untimestamped bookkeeping to idle logs, so the
// last activity is the newest timestamped record, not the mtime; an away_summary does not count.
import { claudeLastAt } from "./logs.mjs";
test("IDLE-1 last activity ignores bookkeeping records and away_summary", () => {
  const t0 = Date.parse("2026-12-16T05:06:40Z"), mtime = Date.parse("2026-12-16T14:06:17Z");
  const tail = [
    JSON.stringify({ type: "assistant", timestamp: "2026-12-16T05:06:40Z" }),
    JSON.stringify({ type: "system", subtype: "away_summary", timestamp: "2026-12-16T05:09:42Z" }),
    ...["last-prompt", "ai-title", "mode", "permission-mode", "session-owner", "atis-latch"].map((type) => JSON.stringify({ type })),
  ].join("\n");
  assert.equal(claudeLastAt(tail, mtime), t0);
  assert.equal(claudeLastAt('{"type":"mode"}', mtime), mtime, "no timestamp: the mtime");
});
