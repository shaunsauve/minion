// ACT-ENDED: classifying the tail of a Claude Code AI session log, and which logs are candidates. Fixture logs in a temp folder; record text is a placeholder.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { classifyTail, MAX_CANDIDATES, resumeCommand, scanEnded } from "./ended.mjs";

const rec = (o) => JSON.stringify({ cwd: "/w/p", ...o });
const asst = (stop, ...types) => rec({ type: "assistant", message: { model: "claude-x", stop_reason: stop, content: types.map((type) => ({ type })) } });
const user = (...types) => rec({ type: "user", message: { content: types.map((type) => ({ type })) } });
const cls = (...lines) => classifyTail(lines.join("\n")).class;

test("classifyTail: each ending, a partial first line, and a record with no cwd", () => {
  assert.equal(cls(user("text"), asst("end_turn", "text"), rec({ type: "cost-state" })), "finished");
  assert.equal(cls(asst("tool_use", "tool_use"), rec({ type: "continued-in" })), "finished");
  assert.equal(cls(asst("end_turn", "text"), user("text")), "stopped");
  assert.equal(cls(user("text"), asst("tool_use", "text", "tool_use"), rec({ type: "last-prompt" })), "cut short");
  assert.equal(cls(asst("tool_use", "tool_use"), user("tool_result")), "cut short");
  assert.equal(cls(rec({ type: "summary" }), rec({ type: "cost-state" })), "unknown");
  assert.equal(cls(asst(null, "thinking")), "unknown");
  assert.equal(cls('ant":"x"}}', asst("end_turn", "text")), "finished", "a cut first line is ignored");
  assert.deepEqual(classifyTail(asst("end_turn", "text")), { class: "finished", cwd: "/w/p", model: "claude-x" });
  assert.equal(resumeCommand("/w/my dir", "abc"), "cd '/w/my dir' && claude --resume abc");
  assert.equal(resumeCommand("/w/p", "abc"), "cd /w/p && claude --resume abc");
  assert.equal(resumeCommand("/w/p", "abc", "/h/.claude", "/h"), "cd /w/p && claude --resume abc", "the default login folder needs no variable");
  assert.equal(resumeCommand("/w/p", "abc", "/h/.claude-domains/minion-c4cf6a18", "/h"), "cd /w/p && CLAUDE_CONFIG_DIR=/h/.claude-domains/minion-c4cf6a18 claude --resume abc", "another login folder is named, or claude cannot find the AI session");
});

test("scanEnded: a running agent's log, an old log and the 51st newest are left out; a tail is read once per mtime", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ended-"));
  const proj = path.join(dir, "projects", "-w-p");
  fs.mkdirSync(proj, { recursive: true });
  const now = Date.now();
  const put = (id, ageMs, text) => { const f = path.join(proj, id + ".jsonl"); fs.writeFileSync(f, text); fs.utimesSync(f, (now - ageMs) / 1000, (now - ageMs) / 1000); return f; };
  put("running", 1000, asst("end_turn", "text"));
  put("old", 25 * 3_600_000, asst("end_turn", "text"));
  for (let i = 0; i < MAX_CANDIDATES + 5; i++) put(`s${String(i).padStart(2, "0")}`, 60_000 * (i + 1), i === 0 ? asst("tool_use", "tool_use") : asst("end_turn", "text"));
  let reads = 0;
  const read = (f, size, max) => { reads++; assert.equal(max, 64 * 1024); return fs.readFileSync(f, "utf8"); };
  const cache = new Map();
  const args = { roots: [{ family: "claude", dir }, { family: "codex", dir }], now, exclude: new Set(["running"]), cache, home: "/h", wt: () => null, read };
  const out = scanEnded(args);
  assert.equal(out.length, MAX_CANDIDATES);
  assert.equal(reads, MAX_CANDIDATES);
  assert.equal(out[0].aiSession, "s00");
  assert.equal(out[0].class, "cut short");
  assert.equal(out[0].resume, `cd /w/p && CLAUDE_CONFIG_DIR=${dir} claude --resume s00`, "the fixture login folder is not ~/.claude, so it is named");
  assert.ok(!out.some((e) => ["running", "old", "s54"].includes(e.aiSession)));
  scanEnded(args);
  assert.equal(reads, MAX_CANDIDATES, "unchanged mtime: no tail is read again");
  put("s00", 30_000, asst("end_turn", "text"));
  assert.equal(scanEnded(args).find((e) => e.aiSession === "s00").class, "finished");
  assert.equal(reads, MAX_CANDIDATES + 1);
  fs.rmSync(dir, { recursive: true });
});
