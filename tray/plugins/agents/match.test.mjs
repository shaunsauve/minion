// PLUG-2 (docs/specs/minion-plugins.md test (e), AG3-AG5, AG7): fixed ps text, lsof text and fixture log roots give the expected rows. Plain node, no process
// is looked at and no real log folder is read: roots are temp folders built here.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { agentOf, lsofArgv, parseLsof, parsePs, psArgv, redactArgs } from "./parse.mjs";
import { buildRows, findAgents, aiSessionId, shortId, worktreeOf } from "./match.mjs";
import { claudeDirName, logRoots } from "./logs.mjs";

// Captured from `ps -U <uid> -o pid=,ppid=,lstart=,pcpu=,args=` on a Mac (paths and prompts made generic).
const PS = `  686     1 Mon  7 Dec 20:09:45 2026       0.0 /Applications/Google Drive.app/Contents/MacOS/crashpad_handler --database=/x
 4417 74614 Fri 11 Dec 12:15:17 2026       0.0 /bin/zsh -c source /Users/u/snapshot.sh
21586 58446 Sat 12 Dec 16:41:32 2026       0.0 /usr/local/Caskroom/claude-code/2.1.332/claude --chrome-native-host
50020 96938 Sat 12 Dec 13:03:29 2026       0.0 claude bg-pty-host --bg-pty-host /tmp/cc/spare.pty.sock 200 50 -- /usr/local/Caskroom/claude-code/2.1.332/claude --bg-spare
96938 81820 Fri 11 Dec 17:14:11 2026       0.1 /usr/local/Caskroom/claude-code/2.1.332/claude daemon run --origin transient
93789  1686 Wed  9 Dec 20:01:53 2026       0.4 grok --yolo --no-memory
81820  2993 Fri 11 Dec 15:07:12 2026       0.1 claude --settings /Users/u/model-picker.json --permission-mode bypassPermissions -w wiki-1
74614 78098 Wed  9 Dec 11:17:10 2026      10.9 claude --settings /Users/u/model-picker.json --permission-mode bypassPermissions
 9001  9000 Sat 12 Dec 09:00:00 2026       0.0 node /usr/local/lib/node_modules/@openai/codex/bin/codex.js --model gpt-5 write me a poem
 9002  9001 Sat 12 Dec 09:00:02 2026       0.0 /usr/local/lib/node_modules/@openai/codex/vendor/codex --model gpt-5
 9100     1 Sat 12 Dec 09:30:00 2026       0.0 node /opt/homebrew/lib/node_modules/@google/gemini-cli/dist/index.js
 9200     1 Sat 12 Dec 09:31:00 2026       0.0 /Applications/Grok Bot.app/Contents/MacOS/Grok Bot
 9300     1 Sat 12 Dec 09:32:00 2026       0.0 vim claude-notes.md
not a process line`;

const at = (s) => Date.parse(s);

test("parsePs reads every column and skips what is not a process line", () => {
  const ps = parsePs(PS);
  assert.equal(ps.length, 13);
  const p = ps.find((x) => x.pid === 74614);
  assert.equal(p.ppid, 78098);
  assert.equal(p.cpu, 10.9);
  assert.equal(p.started, at("9 Dec 2026 11:17:10"));
  assert.equal(ps.find((x) => x.pid === 686).started, at("7 Dec 2026 20:09:45"), "a one-digit day is padded with a space");
  assert.match(p.args, /^claude --settings/);
  assert.deepEqual(psArgv(501), ["-U", "501", "-o", "pid=,ppid=,tty=,lstart=,pcpu=,args="]);
});

test("parseLsof keeps only each pid's cwd", () => {
  const out = parseLsof("p100\nfcwd\nn/Users/u/src/a\np200\nftxt\nn/usr/bin/x\nfcwd\nn/Users/u/b c\np300\n");
  assert.deepEqual([...out], [[100, "/Users/u/src/a"], [200, "/Users/u/b c"]]);
  assert.deepEqual(lsofArgv([1, 2]), ["-a", "-d", "cwd", "-Fn", "-p", "1,2"]);
});

test("AG3: what counts as an agent, from real ps shapes", () => {
  const kind = Object.fromEntries(parsePs(PS).map((p) => [p.pid, agentOf(p.args)]));
  assert.equal(kind[81820], "claude");
  assert.equal(kind[93789], "grok");
  assert.equal(kind[9001], "codex", "node-launched script");
  assert.equal(kind[9002], "codex", "native binary");
  assert.equal(kind[9100], "gemini", "node-launched, named by its package path");
  for (const pid of [686, 4417, 21586, 50020, 96938, 9200, 9300]) assert.equal(kind[pid], null, `${pid} is not an agent session`);
});

test("AG3: a child agent is nested under its nearest agent ancestor, through non-agent processes", () => {
  const agents = findAgents(parsePs(PS));
  assert.equal(agents.get(9002).parent, 9001);
  assert.equal(agents.get(9001).parent, undefined);
  const through = findAgents(parsePs("1 0 Sat 12 Dec 09:00:00 2026 0.0 claude\n2 1 Sat 12 Dec 09:00:01 2026 0.0 /bin/zsh -c x\n3 2 Sat 12 Dec 09:00:02 2026 0.0 codex"));
  assert.equal(through.get(3).parent, 1);
});

test("AG7: flags survive, their values do not", () => {
  assert.equal(redactArgs("claude --settings /Users/u/x.json --permission-mode bypass -w wiki-1", "/Users/u"), "claude --settings ~/x.json --permission-mode bypass -w wiki-1");
  assert.equal(redactArgs("node /a/b/codex.js --model gpt-5 write me a poem"), "node codex --model gpt-5 …");
  assert.equal(redactArgs("claude --settings {\"env\":1} -p fix my bug"), "claude --settings … -p …");
  assert.equal(redactArgs("claude --model=opus --api-key=abc"), "claude --model=opus --api-key=…");
  assert.equal(redactArgs("grok --yolo --name=secret"), "grok --yolo --name=…");
  assert.doesNotMatch(redactArgs("claude -p summarise my private notes"), /private|notes/);
});

// ---- fixture log roots ----
function world() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "minion-agents-"));
  const home = path.join(root, "home");
  const w = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
  const lines = (...o) => o.map((x) => JSON.stringify(x)).join("\n") + "\n";
  const touch = (f, ms) => fs.utimesSync(f, ms / 1000, ms / 1000);
  const claudeLog = (cfg, cwd, sid, { start, model = "claude-opus-5-5", last }) => {
    const f = w(path.join(cfg, "projects", claudeDirName(cwd), `${sid}.jsonl`), lines(
      { type: "permission-mode", sessionId: sid },
      { type: "user", timestamp: new Date(start).toISOString(), cwd, sessionId: sid, message: { content: "SECRET PROMPT" } },
      { type: "assistant", timestamp: new Date(start + 1000).toISOString(), cwd, message: { model } },
      { type: "assistant", timestamp: new Date(last).toISOString(), cwd, message: { model } }, // the last work recorded (IDLE-1)
      { type: "mode" }));
    touch(f, last);
    return f;
  };
  return { root, home, w, lines, touch, claudeLog, mkdir: (d) => fs.mkdirSync(d, { recursive: true }) };
}

const opts = (x, now, extra = {}) => ({ now, home: x.home, ...extra });

test("AG4/AG5: login, model and project come from the matched log; working by log recency, idle with its age", () => {
  const x = world();
  const cfg = path.join(x.home, ".claude-domains", "minion-c4cf6a18");
  const cwd = path.join(x.home, "src", "minion");
  x.mkdir(cwd);
  const now = at("12 Dec 2026 12:00:00");
  const start = at("12 Dec 2026 10:00:00");
  x.claudeLog(cfg, cwd, "old", { start: start - 3_600_000, last: start - 60_000 }); // began before the process: never matched
  x.claudeLog(cfg, cwd, "live", { start: start + 5000, last: now - 12 * 60_000 });
  const procs = parsePs("100 99 Sat 12 Dec 10:00:00 2026 0.0 claude --permission-mode x");
  const roots = logRoots({ home: x.home, usageRoot: path.join(x.root, "usage"), env: {} });
  const rows = buildRows(procs, new Map([[100, cwd]]), opts(x, now, { roots, projects: [{ id: "p1", name: "minion", path: cwd }] }));
  assert.equal(rows.length, 1);
  const r = rows[0];
  assert.deepEqual([r.provider, r.login, r.model, r.project, r.projectId, r.matched], ["claude", "minion", "claude-opus-5-5", "minion", "p1", true]);
  assert.equal(r.state, "idle");
  assert.equal(r.idleMs, 12 * 60_000);
  assert.equal(r.cwd, "~/src/minion");
  assert.doesNotMatch(JSON.stringify(rows), /SECRET PROMPT/, "AG7: no log text in a row");

  // IDLE-1: bookkeeping written 10 s ago (no timestamp, as Claude Code does on wake) leaves it idle at its last work
  const live = path.join(cfg, "projects", claudeDirName(cwd), "live.jsonl");
  fs.appendFileSync(live, x.lines({ type: "ai-title" }, { type: "session-owner" }));
  x.touch(live, now - 10_000);
  assert.deepEqual((({ state, idleMs }) => [state, idleMs])(buildRows(procs, new Map([[100, cwd]]), opts(x, now, { roots }))[0]), ["idle", 12 * 60_000]);
  // work recorded 10 s ago: working
  fs.appendFileSync(live, x.lines({ type: "assistant", timestamp: new Date(now - 10_000).toISOString(), cwd, message: { model: "claude-opus-5-5" } }));
  x.touch(live, now - 10_000);
  assert.equal(buildRows(procs, new Map([[100, cwd]]), opts(x, now, { roots }))[0].state, "working");
  // a matched log decides alone: CPU over the line with a quiet log is still idle (a redraw blip); CPU decides only with no log
  const busy = parsePs("100 99 Sat 12 Dec 10:00:00 2026 7.5 claude");
  fs.appendFileSync(live, x.lines({ type: "assistant", timestamp: new Date(now - 600_000).toISOString(), cwd, message: { model: "claude-opus-5-5" } }));
  x.touch(live, now - 600_000);
  assert.equal(buildRows(busy, new Map([[100, cwd]]), opts(x, now, { roots }))[0].state, "idle");
  assert.equal(buildRows(busy, new Map([[100, "/nowhere"]]), opts(x, now, { roots }))[0].state, "working");
  assert.equal(buildRows(busy, new Map([[100, "/nowhere"]]), opts(x, now, { roots, cpuPercent: 10 }))[0].state, "idle");
});

test("AG4: a resumed AI session (its log began before the process, written since) is matched; a fresh log still wins", () => {
  const x = world();
  const cfg = path.join(x.home, ".claude");
  const cwd = path.join(x.home, "p");
  x.mkdir(cwd);
  const now = at("12 Dec 2026 12:00:00");
  x.claudeLog(cfg, cwd, "resumed", { start: at("9 Dec 2026 08:00:00"), last: now - 1000 });
  const roots = logRoots({ home: x.home, usageRoot: path.join(x.root, "usage"), env: {} });
  const procs = parsePs("100 99 Sat 12 Dec 10:00:00 2026 0.0 claude");
  let [r] = buildRows(procs, new Map([[100, cwd]]), opts(x, now, { roots }));
  assert.deepEqual([r.matched, r.aiSession], [true, "resumed"]);
  x.claudeLog(cfg, cwd, "fresh", { start: at("12 Dec 2026 10:00:02"), last: now - 60_000 });
  [r] = buildRows(procs, new Map([[100, cwd]]), opts(x, now, { roots }));
  assert.equal(r.aiSession, "fresh", "a log that began with the process is preferred");
});

test("AG4: no log, or a log from before the process not written since, leaves login and model unknown; cwd stands in for a project", () => {
  const x = world();
  const cfg = path.join(x.home, ".claude");
  const cwd = path.join(x.home, "elsewhere");
  x.mkdir(cwd);
  const now = at("12 Dec 2026 12:00:00");
  x.claudeLog(cfg, cwd, "old", { start: at("12 Dec 2026 08:00:00"), last: at("12 Dec 2026 09:00:00") });
  const roots = logRoots({ home: x.home, usageRoot: path.join(x.root, "usage"), env: {} });
  const procs = parsePs("100 99 Sat 12 Dec 10:00:00 2026 0.0 claude\n200 99 Sat 12 Dec 10:00:00 2026 0.0 grok");
  const rows = buildRows(procs, new Map([[100, cwd], [200, "/nowhere"]]), opts(x, now, { roots }));
  for (const r of rows) assert.deepEqual([r.login, r.model, r.matched, r.state, r.idleMs], ["unknown", "unknown", false, "idle", null]);
  assert.equal(rows.find((r) => r.pid === 100).project, "elsewhere");
});

test("AG4: two processes on one log: the older gets it, the other is unknown", () => {
  const x = world();
  const cwd = path.join(x.home, "p");
  x.mkdir(cwd);
  const now = at("12 Dec 2026 12:00:00");
  x.claudeLog(path.join(x.home, ".claude"), cwd, "s", { start: at("12 Dec 2026 10:00:03"), last: now - 90_000 });
  const roots = logRoots({ home: x.home, usageRoot: path.join(x.root, "usage"), env: {} });
  const procs = parsePs("2 99 Sat 12 Dec 10:00:01 2026 0.0 claude\n1 99 Sat 12 Dec 10:00:00 2026 0.0 claude");
  const rows = buildRows(procs, new Map([[1, cwd], [2, cwd]]), opts(x, now, { roots }));
  assert.equal(rows.find((r) => r.pid === 1).matched, true);
  assert.equal(rows.find((r) => r.pid === 2).matched, false);
});

test("AG3/AG4: MiniMax is claude whose log records a MiniMax model; the login is the account that owns the config folder", () => {
  const x = world();
  const cfg = path.join(x.home, "acct-cfg");
  const cwd = path.join(x.home, "p");
  x.mkdir(cwd);
  const now = at("12 Dec 2026 12:00:00");
  x.claudeLog(cfg, cwd, "m", { start: at("12 Dec 2026 10:00:03"), model: "MiniMax-M4", last: now - 5000 });
  const roots = logRoots({ home: x.home, usageRoot: path.join(x.root, "usage"), env: { CLAUDE_CONFIG_DIR: cfg }, accounts: [{ id: "a1", provider: "claude", name: "Work Max", launchEnv: { CLAUDE_CONFIG_DIR: cfg } }] });
  const [r] = buildRows(parsePs("1 99 Sat 12 Dec 10:00:00 2026 0.0 claude"), new Map([[1, cwd]]), opts(x, now, { roots }));
  assert.deepEqual([r.provider, r.model, r.login, r.state], ["minimax", "MiniMax-M4", "Work Max", "working"]);
});

test("AG4: codex and grok logs match by cwd and start time", () => {
  const x = world();
  const cwd = path.join(x.home, "p");
  x.mkdir(cwd);
  const now = at("12 Dec 2026 12:00:00");
  const day = path.join(x.home, ".codex", "sessions", "2026", "12", "12");
  const cf = x.w(path.join(day, "rollout-2026-12-12T10-00-05-abc.jsonl"), x.lines(
    { timestamp: "2026-12-12T10:00:05Z", type: "session_meta", payload: { id: "abc", timestamp: new Date(at("12 Dec 2026 10:00:05")).toISOString(), cwd, base_instructions: { text: "x".repeat(70000) } } },
    { timestamp: "2026-12-12T10:00:06Z", type: "turn_context", payload: { model: "gpt-5.3-codex" } }));
  x.touch(cf, now - 120_000);
  const gdir = path.join(x.home, ".grok", "sessions", encodeURIComponent(cwd), "sid1");
  x.w(path.join(gdir, "summary.json"), JSON.stringify({ info: { id: "sid1", cwd }, session_summary: "SECRET TITLE", created_at: new Date(at("12 Dec 2026 10:00:09")).toISOString(), current_model_id: "grok-4.6" }));
  x.touch(path.join(gdir, "summary.json"), now - 30 * 60_000);
  const roots = logRoots({ home: x.home, usageRoot: path.join(x.root, "usage"), env: {} });
  const procs = parsePs("1 99 Sat 12 Dec 10:00:00 2026 0.0 codex --model x\n2 99 Sat 12 Dec 10:00:00 2026 0.0 grok");
  const rows = buildRows(procs, new Map([[1, cwd], [2, cwd]]), opts(x, now, { roots }));
  const c = rows.find((r) => r.provider === "codex"), g = rows.find((r) => r.provider === "grok");
  assert.deepEqual([c.model, c.login, c.idleMs], ["gpt-5.3-codex", "codex", 120_000]);
  assert.deepEqual([g.model, g.login, g.idleMs], ["grok-4.6", "grok", 30 * 60_000]);
  assert.doesNotMatch(JSON.stringify(rows), /SECRET/);
});

test("AG3: sub-agents nest under their parent and count in the totals; the preference can hide them", () => {
  const procs = parsePs(PS);
  const now = at("12 Dec 2026 12:00:00");
  const rows = buildRows(procs, new Map(), { now, home: "/h", roots: [] });
  const codex = rows.find((r) => r.pid === 9001);
  assert.deepEqual(codex.children.map((c) => c.pid), [9002]);
  assert.equal(rows.some((r) => r.pid === 9002), false, "not a row of its own");
  assert.deepEqual(rows.map((r) => r.started), rows.map((r) => r.started).sort((a, b) => b - a), "newest first");
});

test("parsePs reads lstart month-first as well as day-first (the order follows the Mac's region)", () => {
  const a = parsePs("  390     1 Mon Dec  7 20:09:35 2026       0.1 /usr/sbin/distnoted agent\n");
  const b = parsePs("  390     1 Mon  7 Dec 20:09:35 2026       0.1 /usr/sbin/distnoted agent\n");
  assert.equal(a.length, 1);
  assert.deepEqual(a, b);
  assert.equal(a[0].started, Date.parse("7 Dec 2026 20:09:35"));
  assert.equal(a[0].cpu, 0.1);
  assert.equal(a[0].args, "/usr/sbin/distnoted agent");
});

test("aiSessionId takes the id from each family's log path, never from the log's content", () => {
  assert.equal(aiSessionId("/h/.claude/projects/-x/0b1c2d3e-aaaa-bbbb-cccc-111122223333.jsonl"), "0b1c2d3e-aaaa-bbbb-cccc-111122223333");
  assert.equal(aiSessionId("/h/.codex/sessions/2026/12/13/rollout-2026-12-13T10-00-00-0b1c2d3e-aaaa-bbbb-cccc-111122223333.jsonl"), "0b1c2d3e-aaaa-bbbb-cccc-111122223333");
  assert.equal(aiSessionId("/h/.grok/sessions/%2Fx/abc123/summary.json"), "abc123");
});

test("worktreeOf: a linked worktree (its .git is a file) gives its folder, a short id and the main repo; a main checkout gives null", () => {
  const files = { "/r/.claude/worktrees/agent-a7e7df393827b8c54/.git": "gitdir: /r/.git/worktrees/agent-a7e7df393827b8c54\n" };
  const read = (f) => { if (f in files) return files[f]; if (f === "/r/.git") { const e = new Error("dir"); e.code = "EISDIR"; throw e; } const e = new Error("no"); e.code = "ENOENT"; throw e; };
  assert.deepEqual(worktreeOf("/r/.claude/worktrees/agent-a7e7df393827b8c54/tray", read), { dir: "/r/.claude/worktrees/agent-a7e7df393827b8c54", name: "agent-a7e7df393827b8c54", short: "a7e7", repo: "/r" });
  assert.equal(worktreeOf("/r/tray", read), null);
  assert.equal(shortId("fix-login"), "fix-login");
  assert.equal(shortId("worktree-very-long-branch-name"), "very-long-br");
});

test("Account line: the Minion account's name, the login marked not in Usage for one that is no account's, 'unknown' with no AI session log", async () => {
  const { accountText } = await import("./match.mjs");
  assert.equal(accountText({ accountId: "k3f9a2c1", login: "Max (work)" }), "Max (work)");
  assert.equal(accountText({ accountId: null, login: "grok" }), "grok login, not in Usage yet");
  assert.equal(accountText(null), "unknown");
});

test("logRoots: a folder that belongs to one account carries that account's id and name", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "lr-"));
  fs.mkdirSync(path.join(home, ".claude"));
  fs.mkdirSync(path.join(home, ".grok"));
  const roots = logRoots({ home, env: {}, usageRoot: path.join(home, "u"), accounts: [{ id: "k3f9a2c1", provider: "claude", name: "Max (work)" }, { id: "g1", provider: "grok", name: "Grok A" }, { id: "g2", provider: "grok", name: "Grok B" }] });
  assert.deepEqual(roots.find((r) => r.family === "claude"), { family: "claude", dir: path.join(home, ".claude"), login: "Max (work)", accountId: "k3f9a2c1" });
  assert.deepEqual(roots.find((r) => r.family === "grok"), { family: "grok", dir: path.join(home, ".grok"), login: "Grok A", accountId: "g1", candidates: [{ id: "g1", name: "Grok A" }, { id: "g2", name: "Grok B" }] }, "T-LAST-ACCOUNT: two grok accounts share the default folder: both are candidates, the first in accounts order by default");
});

test("logRoots: a login folder Minion matched to an account by identity (accounts[].dirs) carries that account, whatever its folder is called", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "lr2-"));
  const dom = path.join(home, ".claude-domains", "minion-c4cf6a18");
  fs.mkdirSync(dom, { recursive: true });
  const roots = logRoots({ home, env: {}, usageRoot: path.join(home, "u"), accounts: [{ id: "6ab32e65", provider: "claude", name: "Claude work", dirs: [dom] }, { id: "e6d01c43", provider: "claude", name: "Claude default", dirs: [] }] });
  assert.deepEqual(roots.find((r) => r.dir === dom), { family: "claude", dir: dom, login: "Claude work", accountId: "6ab32e65" });
});

test("logRoots: ~/.grok is the Grok account whose login folder it is, even when that account has a home; the home itself is that account's root", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "ag-roots-"));
  const usageRoot = path.join(home, "usage");
  fs.mkdirSync(path.join(home, ".grok"), { recursive: true });
  fs.mkdirSync(path.join(usageRoot, "homes", "g1"), { recursive: true });
  const accounts = [{ id: "g1", provider: "grok", name: "Grok default", dirs: [path.join(home, ".grok")] }];
  const roots = logRoots({ home, usageRoot, accounts, env: {} });
  const grok = roots.filter((r) => r.family === "grok");
  assert.deepEqual(grok.map((r) => [r.dir, r.accountId, r.login]), [
    [path.join(home, ".grok"), "g1", "Grok default"],
    [path.join(usageRoot, "homes", "g1"), "g1", "Grok default"],
  ]);
  assert.ok(!roots.some((r) => r.family === "codex" && r.dir === path.join(usageRoot, "homes", "g1")), "a Grok home is not searched as a Codex one");
  fs.rmSync(home, { recursive: true, force: true });
});

test("names: the folder's name, not its path; a tmux name chosen by the operator wins over it, a Minion project's name over both", async () => {
  const { tmuxName } = await import("./match.mjs");
  assert.equal(tmuxName("me"), true);
  assert.equal(tmuxName("0"), false);
  assert.equal(tmuxName("zsh"), false);
  assert.equal(tmuxName("claude"), false);
  assert.equal(tmuxName(""), false);
  const procs = parsePs([
    "  10  1 ttys001 Sat 12 Dec 10:00:00 2026  0.0 grok",
    "  11  1 ttys002 Sat 12 Dec 10:00:00 2026  0.0 grok",
    "  12  1 ttys003 Sat 12 Dec 10:00:00 2026  0.0 grok",
    "  13  1 ttys004 Sat 12 Dec 10:00:00 2026  0.0 grok",
  ].join("\n") + "\n");
  const cwds = new Map([[10, "/h/src/minion-chrome-extension"], [11, "/h/src/a"], [12, "/h/src/b"], [13, "/h/src/c"]]);
  const tmux = new Map([
    ["ttys001", { session: "me", window: 0, pane: 0, windowName: "grok" }],
    ["ttys002", { session: "work", window: 0, pane: 0, windowName: "zsh" }],
    ["ttys003", { session: "work", window: 1, pane: 0, windowName: "zsh" }],
    ["ttys004", { session: "3", window: 0, pane: 0, windowName: "api" }],
  ]);
  const rows = buildRows(procs, cwds, { now: Date.parse("12 Dec 2026 12:00:00"), home: "/h", roots: [], tmux, wt: () => null, place: (c) => c, projects: [{ id: "p1", name: "Wiki", path: "/h/src/c" }] });
  const name = (pid) => rows.find((r) => r.pid === pid).project;
  assert.equal(name(10), "me", "the session name, chosen and over one place");
  assert.equal(name(11), "a", "session 'work' spans two repos and its windows are default names: the folder's name");
  assert.equal(name(12), "b");
  assert.equal(name(13), "Wiki", "a Minion project's name wins over the window name 'api'");
});

test("T-LAST-ACCOUNT (AG-USE): a shared log folder's row names the account with the newest lastBy on that project; no data is the first candidate", () => {
  const x = world();
  const cwd = path.join(x.home, "src", "acme");
  x.mkdir(cwd);
  const now = at("12 Dec 2026 12:00:00");
  x.claudeLog(path.join(x.home, ".claude"), cwd, "live", { start: at("12 Dec 2026 10:00:05"), last: now - 60_000 });
  const accounts = [{ id: "A", provider: "claude", name: "Claude A" }, { id: "B", provider: "claude", name: "Claude B" }];
  const roots = logRoots({ home: x.home, usageRoot: path.join(x.root, "usage"), accounts, env: {} });
  const procs = parsePs("100 99 Sat 12 Dec 10:00:00 2026 0.0 claude");
  const row = (lastBy) => buildRows(procs, new Map([[100, cwd]]), opts(x, now, { roots, projects: [{ id: "p1", name: "acme", path: cwd, ...(lastBy ? { lastBy } : {}) }] }))[0];
  assert.deepEqual([row({ A: 2, B: 9 }).accountId, row({ A: 2, B: 9 }).account], ["B", "Claude B"]);
  assert.equal(row({ A: 9, B: 2 }).accountId, "A");
  assert.equal(row({}).accountId, "A", "no data: first candidate, account still sent");
  assert.equal(row(null).accountId, "A");
});
