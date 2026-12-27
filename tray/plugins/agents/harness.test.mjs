// ACT-HARNESS-TMUX: harness detection, tty -> tmux pane, and the pi / opencode AI session logs. Plain node; fixed text and temp folders, no process is looked at.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { agentOf, parsePs, parseTmux } from "./parse.mjs";
import { buildRows } from "./match.mjs";
import { logRoots, piDirName } from "./logs.mjs";

const at = (s) => Date.parse(s);
const tree = () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "harness-"));
  const put = (f, text, mtime) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); if (mtime) fs.utimesSync(f, mtime / 1000, mtime / 1000); };
  return { home, put };
};

test("harness: every known harness by program or by launcher; look-alikes and helpers are not agents", () => {
  const want = {
    "claude --x": "claude", "/usr/local/bin/codex": "codex", "gemini": "gemini", "grok --yolo": "grok",
    "pi": "pi", "node /usr/local/bin/pi": "pi", "node /usr/local/lib/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js": "pi",
    "opencode": "opencode", "/usr/local/Cellar/opencode/1.18.20/bin/opencode run": "opencode", "node /x/node_modules/opencode-ai/bin/opencode.js": "opencode",
    "cursor-agent": "cursor-agent", "python3 /usr/local/bin/aider --model x": "aider", "python -m aider": "aider", "amp": "amp",
    "node /x/node_modules/@sourcegraph/amp/dist/main.js": "amp", "goose session": "goose", "node /x/@qwen-code/qwen-code/cli.js": "qwen", "crush": "crush",
    "/Applications/Antigravity.app/Contents/MacOS/Electron": "antigravity",
  };
  for (const [args, id] of Object.entries(want)) assert.equal(agentOf(args), id, args);
  for (const args of ["/usr/bin/pip install x", "opencode-helper --serve", "python3 -m pytest", "node /x/server.js", "vim pi.md",
    "/Applications/Antigravity.app/Contents/Frameworks/Antigravity Helper.app/Contents/MacOS/Antigravity Helper --type=renderer"]) assert.equal(agentOf(args), null, args);
  assert.equal(agentOf("pi mcp"), null, "a helper subcommand is not a session");
});

test("tmux: an agent whose ps tty is a pane's tty gets that pane; without tmux info the rows are intact", () => {
  const ps = parsePs("  10     1 ttys008 Sat 12 Dec 09:00:00 2026 0.0 grok --yolo\n  11     1 ?? Sat 12 Dec 09:00:00 2026 0.0 claude\n  12     1 ttys099 Mon Dec  7 20:09:35 2026 0.0 pi\n");
  assert.deepEqual(ps.map((p) => p.tty), ["ttys008", null, "ttys099"], "a tty, no tty, and the month-first lstart order");
  const panes = parseTmux("/dev/ttys008|~|2|~|1|~|85061|~|acme|~|api server\n/dev/ttys004|~|0|~|0|~|52364|~|mw|~|mw\ngarbage line\n");
  assert.deepEqual(panes.get("ttys008"), { session: "acme", window: 2, pane: 1, windowName: "api server" });
  const base = { now: at("12 Dec 2026 12:00:00"), home: "/h", roots: [] };
  const rows = buildRows(ps, new Map(), { ...base, tmux: panes });
  const row = (pid) => rows.find((r) => r.pid === pid);
  assert.deepEqual(row(10).tmux, { session: "acme", window: 2, pane: 1, windowName: "api server" });
  assert.equal("tmux" in row(11), false);
  assert.equal(buildRows(ps, new Map(), base).length, 3, "no tmux map: every row, none with a pane");
  assert.equal(parseTmux("no server running on /private/tmp/tmux-501/default").size, 0);
  assert.deepEqual([row(10).harnessName, row(12).harnessName, row(12).provider, row(10).provider], ["Grok Build", "pi", null, "grok"]);
});

test("pi and opencode: model and provider from their logs, matched by cwd and start time; a harness with no log reader stays unknown", () => {
  const { home, put } = tree();
  const start = at("12 Dec 2026 10:00:00"), now = at("12 Dec 2026 12:00:00");
  const cwd = path.join(home, "src", "acme"), cwd2 = path.join(home, "src", "other");
  assert.equal(piDirName("/Users/sam/src/proj"), "--Users-sam-src-proj--");
  put(path.join(home, ".pi", "agent", "sessions", piDirName(cwd), "2026-12-12T10-00-05Z_abc.jsonl"),
    [{ type: "session", timestamp: new Date(start + 5000).toISOString(), cwd }, { type: "message", message: { role: "user", content: "SECRET PROMPT" } },
      { type: "message", message: { role: "assistant", model: "claude-opus-5-5", provider: "anthropic", content: "SECRET REPLY" } }].map((o) => JSON.stringify(o)).join("\n") + "\n", now - 60_000);
  const oc = path.join(home, ".local", "share", "opencode", "storage");
  put(path.join(oc, "session", "proj1", "ses_1.json"), JSON.stringify({ id: "ses_1", directory: cwd2, time: { created: start + 5000, updated: now - 30_000 } }));
  put(path.join(oc, "message", "ses_1", "msg_a.json"), JSON.stringify({ role: "assistant", modelID: "gemini-2.5-pro", providerID: "google" }));
  fs.mkdirSync(cwd, { recursive: true }); fs.mkdirSync(cwd2, { recursive: true });
  const roots = logRoots({ home, usageRoot: path.join(home, "usage"), env: {} });
  const procs = parsePs("1 99 Sat 12 Dec 10:00:00 2026 0.0 pi\n2 99 Sat 12 Dec 10:00:00 2026 0.0 opencode\n3 99 Sat 12 Dec 10:00:00 2026 0.0 aider");
  const rows = buildRows(procs, new Map([[1, cwd], [2, cwd2], [3, cwd]]), { now, home, roots });
  const by = Object.fromEntries(rows.map((r) => [r.pid, r]));
  assert.deepEqual([by[1].harness, by[1].provider, by[1].model, by[1].matched, by[1].login], ["pi", "claude", "claude-opus-5-5", true, "pi"]);
  assert.deepEqual([by[2].harness, by[2].provider, by[2].model, by[2].matched], ["opencode", "gemini", "gemini-2.5-pro", true]);
  assert.deepEqual([by[3].provider, by[3].model, by[3].matched], [null, "unknown", false]);
  assert.doesNotMatch(JSON.stringify(rows), /SECRET/, "AG7: no log text in a row");
});
