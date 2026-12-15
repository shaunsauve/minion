// AG-AGY (operator, 2026-12-14): the Antigravity CLI (agy) is an agent like the others. Fixture folders only; the prompt text (`display`) must never surface.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { agentOf, parsePs } from "./parse.mjs";
import { aiSessionId, buildRows } from "./match.mjs";
import { logRoots } from "./logs.mjs";

const at = (s) => Date.parse(s);

test("agy: argv shapes are the Antigravity CLI; the IDE app keeps matching and its helpers do not", () => {
  for (const a of ["agy", "agy acp", "/usr/local/bin/agy --model x", "/usr/local/Caskroom/antigravity-cli/1.2.3/antigravity", "/usr/local/Caskroom/antigravity-cli/1.2.3/antigravity acp"]) assert.equal(agentOf(a), "agy", a);
  assert.equal(agentOf("/Applications/Antigravity.app/Contents/MacOS/Electron"), "antigravity");
  assert.equal(agentOf("/Applications/Antigravity.app/Contents/Frameworks/Antigravity Helper.app/Contents/MacOS/Antigravity Helper --type=renderer"), null);
});

const fixture = () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "agy-"));
  const dir = path.join(home, ".gemini", "antigravity-cli");
  const put = (f, text, mtime) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); if (mtime) fs.utimesSync(f, mtime / 1000, mtime / 1000); };
  const cwd = path.join(home, "src", "proj");
  fs.mkdirSync(cwd, { recursive: true });
  const history = (lines) => put(path.join(dir, "history.jsonl"), lines.map((l) => JSON.stringify({ display: "SECRET PROMPT", ...l })).join("\n") + "\n");
  return { home, dir, put, cwd, history, roots: () => logRoots({ home, usageRoot: path.join(home, "usage"), env: {} }) };
};
const pad = (n) => String(n).padStart(2, "0");
const cliLog = (t) => { const d = new Date(t); return `cli-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.log`; };

test("agy: cwd + history picks the conversation; working by its .db mtime; model from the log; no prompt text anywhere", () => {
  const f = fixture();
  const start = at("12 Dec 2026 10:00:00"), now = at("12 Dec 2026 12:00:00");
  const A = "11111111-1111-4111-8111-111111111111", B = "22222222-2222-4222-8222-222222222222", OLD = "33333333-3333-4333-8333-333333333333";
  f.history([
    { timestamp: start - 86_400_000, workspace: f.cwd, conversationId: OLD },
    { timestamp: start + 5000, workspace: f.cwd, conversationId: A },
    { timestamp: start + 9000, workspace: f.cwd, conversationId: A, type: "slash_command" },
    { timestamp: start + 5000, workspace: path.join(f.home, "elsewhere"), conversationId: B },
  ]);
  f.put(path.join(f.dir, "conversations", `${A}.db`), "x", now - 60_000);
  f.put(path.join(f.dir, "conversations", `${A}.db-wal`), "x", now - 5_000); // the wal is the live one
  f.put(path.join(f.dir, "conversations", `${B}.db`), "x", now - 5_000);
  f.put(path.join(f.dir, "conversations", `${OLD}.db`), "x", now - 3 * 3_600_000);
  f.put(path.join(f.dir, "log", cliLog(start - 3_600_000)), "I model gemini-3.5-flash-lite\n", now);
  f.put(path.join(f.dir, "log", cliLog(start - 2000)), "noise SECRET PROMPT\nI1 x model gemini-4-hydrogen-low\nI2 x model gemini-4-hydrogen-high\n", now);
  f.put(path.join(f.dir, "log", cliLog(start + 3_600_000)), "I model gemini-9-later\n", now);
  const procs = parsePs("5 1 ttys001 Sat 12 Dec 10:00:00 2026 0.0 /usr/local/Caskroom/antigravity-cli/1.2.3/antigravity");
  const run = (n) => buildRows(procs, new Map([[5, f.cwd]]), { now: n, home: f.home, roots: f.roots() });
  const [row] = run(now);
  assert.deepEqual([row.harness, row.harnessName, row.provider, row.matched, row.state, row.model, row.aiSession], ["agy", "Antigravity CLI", "antigravity", true, "working", "gemini-4-hydrogen-high", A]);
  assert.equal(row.account, "Antigravity login, not in Usage yet");
  assert.equal(run(now + 10 * 60_000)[0].state, "idle", "idle once the .db and its wal are quiet");
  assert.doesNotMatch(JSON.stringify(run(now)), /SECRET/, "AG7: no prompt text in a row");
  assert.equal(aiSessionId(path.join(f.dir, "conversations", `${A}.db`)), A);
});

test("agy: acp takes its model from the log named by its pid; a resumed conversation is the fallback", () => {
  const f = fixture();
  const start = at("12 Dec 2026 10:00:00"), now = at("12 Dec 2026 12:00:00");
  const R = "44444444-4444-4444-8444-444444444444";
  f.history([{ timestamp: start - 2 * 86_400_000, workspace: f.cwd, conversationId: R }]); // began before the process: resumed
  f.put(path.join(f.dir, "conversations", `${R}.db`), "x", now - 20_000);
  f.put(path.join(f.dir, "log", `acp-server-20261212_100000-77.log`), "x model gemini-3.5-flash-lite\n", now);
  f.put(path.join(f.dir, "log", `acp-server-20261212_100000-78.log`), "x model gemini-other-one\n", now);
  const procs = parsePs("77 1 ?? Sat 12 Dec 10:00:00 2026 0.0 agy acp");
  const [row] = buildRows(procs, new Map([[77, f.cwd]]), { now, home: f.home, roots: f.roots() });
  assert.deepEqual([row.harness, row.matched, row.state, row.model, row.aiSession], ["agy", true, "working", "gemini-3.5-flash-lite", R]);
  assert.doesNotMatch(JSON.stringify(row), /SECRET/);
});

test("agy: no history entry for the cwd is unmatched, never a guess", () => {
  const f = fixture();
  f.history([{ timestamp: at("12 Dec 2026 10:00:05"), workspace: path.join(f.home, "other"), conversationId: "55555555-5555-4555-8555-555555555555" }]);
  const [row] = buildRows(parsePs("9 1 ?? Sat 12 Dec 10:00:00 2026 0.0 agy"), new Map([[9, f.cwd]]), { now: at("12 Dec 2026 12:00:00"), home: f.home, roots: f.roots() });
  assert.deepEqual([row.matched, row.account, row.model], [false, "unknown", "unknown"]);
});
