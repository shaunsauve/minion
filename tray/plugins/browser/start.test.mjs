// E80 S2 (docs/specs/agent-proxy.md Flow 1 steps 1-4 and 7, AP1, AP12; A351, A352): the Browser plugin's `clis` and `start`, over a fake exec and over a
// private tmux server (`tmux -L s2-<random>`, killed by that name only) with a stub CLI named `claude` on a temp PATH. No real agent CLI runs.
// A351's grant and directions sentences belong to S3 and S5 and are not built here.
import assert from "node:assert/strict";
import cp, { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createPanel } from "./panel.mjs";
import { spawnProgram } from "../exec.mjs";
import { agentsFromPanes, parseTmuxPanes, TMUX_PANE_FORMAT, writeMcpMinionJson } from "../tmux.mjs";

const SECRET = "sk-fixture-SECRET-9f8e7d6c";
const PROJECTS = [{ id: "p1", name: "api", path: "/work/api" }, { id: "p2", name: "site", path: "/work/site" }];
const ACCOUNTS = [
  { id: "a1", provider: "claude", name: "Work", launchEnv: { CLAUDE_CONFIG_DIR: "/home/u/.claude-work", ANTHROPIC_API_KEY: SECRET }, token: SECRET },
  { id: "a2", provider: "grok", name: "Grok home", launchEnv: { GROK_HOME: "/home/u/.grok-2", XAI_API_KEY: SECRET } },
];

function fakeExec(handler) {
  const log = [];
  const exec = async (cmd, args) => {
    log.push([cmd, ...args]);
    const r = handler(cmd, args) ?? {};
    return {
      pid: 1,
      onOutput: (f) => setImmediate(() => { if (r.err) f({ stream: "stderr", data: r.err }); f({ stream: "stdout", data: r.out ?? "" }); }),
      onExit: (f) => setImmediate(() => setImmediate(() => f({ code: r.code === undefined ? 0 : r.code }))),
    };
  };
  return { exec, log };
}
const mk = (handler, extra = {}) => {
  const f = fakeExec(handler);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "s2-data-"));
  const bin = path.join(dir, "minion");
  fs.writeFileSync(bin, "#!/bin/sh\n", { mode: 0o755 });
  const panel = createPanel({ exec: f.exec, projects: async () => PROJECTS, accounts: async () => ACCOUNTS, dataDir: dir, minionBin: bin, folderExists: () => true, ...extra });
  return { ...f, panel, dir };
};
const NEW = "$9|~|mx-claude-aaaa|~|1000|~|%9|~|910\n";
const SESS = "$9|~|mx-claude-aaaa|~|1000\n";
const listing = (name) => `$9|~|${name}|~|%9|~|/work/api|~|claude|~|900\n`;

test("A352: clis lists supported CLIs, registered projects and account labels only; nothing secret", async () => {
  const { panel } = mk(() => ({ out: "" }));
  const r = await panel.request("clis", {}, "p");
  assert.deepEqual(r.clis.map((c) => c.cli), ["claude", "grok", "agy"], "codex and the rest stay off");
  assert.deepEqual(r.projects.map((p) => [p.name, p.path]), [["api", "/work/api"], ["site", "/work/site"]]);
  assert.deepEqual(r.accounts.map((a) => [a.id, a.name, a.provider]), [["a1", "Work", "claude"], ["a2", "Grok home", "grok"]]);
  assert.ok(!JSON.stringify(r).includes(SECRET));
  assert.ok(!JSON.stringify(r).includes(".claude-work"), "not even the login folder");
});

test("A352: start refuses an off CLI, an unknown CLI, an unregistered project, a wrong-provider account; no tmux runs; nothing secret is in argv or replies", async () => {
  const { panel, log } = mk(() => ({ out: "" }));
  for (const bad of [{ cli: "codex", project: "/work/api" }, { cli: "sh", project: "/work/api" }, { cli: "claude", project: "/work/elsewhere" }, { cli: "claude", project: "/work/api", account: "a2" }, { cli: "claude", project: "/work/api", account: "nope" }, { cli: "claude" }]) {
    await assert.rejects(panel.request("start", bad, "p"), (e) => e.refusal === true, JSON.stringify(bad));
  }
  assert.equal(log.length, 0, "a refusal runs no tmux");

  const ok = mk((c, a) => (a[0] === "new-session" ? { out: NEW } : a[0] === "list-panes" ? { out: listing("x") } : a[0] === "list-sessions" ? { out: SESS } : { out: "" }));
  const reply = await ok.panel.request("start", { engine: "chromium", cli: "claude", project: "/work/api", account: "a1" }, "p");
  const ns = ok.log.find((l) => l[1] === "new-session");
  assert.ok(ns);
  const everything = JSON.stringify([ok.log, reply]);
  assert.ok(!everything.includes(SECRET), "no fixture secret in argv or reply");
  assert.deepEqual(ns.slice(ns.indexOf("-e") + 1, ns.indexOf("-e") + 2), ["CLAUDE_CONFIG_DIR=/home/u/.claude-work"], "only the login's home is carried, as the one -e");
  assert.equal(ns.filter((x) => x === "-e").length, 1);
});

test("A351: start execs tmux new-session -d -s mx-claude-<4 base32> -c <project> -e K=V -- claude --mcp-config <file>, with no -p, then the session is selectable", async () => {
  const { panel, log, dir } = mk((c, a) => (a[0] === "new-session" ? { out: NEW } : a[0] === "list-panes" ? { out: listing("x") } : a[0] === "list-sessions" ? { out: SESS } : { out: "" }));
  const reply = await panel.request("start", { engine: "chromium", cli: "claude", project: "/work/api", account: "a1" }, "p");
  const ns = log.find((l) => l[1] === "new-session");
  assert.equal(ns[0], "tmux");
  const name = ns[ns.indexOf("-s") + 1];
  assert.match(name, /^mx-claude-[0-9a-hjkmnp-tv-z]{4}$/);
  assert.equal(ns[ns.indexOf("-c") + 1], "/work/api");
  assert.equal(ns[ns.indexOf("-d")], "-d");
  const dd = ns.indexOf("--");
  assert.ok(dd > 0);
  assert.equal(ns[dd + 1], "claude");
  const args = ns.slice(dd + 2);
  assert.ok(!ns.includes("-p"), "no headless flag anywhere");
  assert.equal(args[0], "--mcp-config");
  assert.equal(args[1], path.join(dir, "mcp-minion.json"));
  assert.ok(fs.existsSync(args[1]));
  assert.deepEqual(Object.keys(reply.session).sort(), ["cli", "id", "name", "project"], "the panel gets the session to select");
  assert.equal(reply.session.name, name);
  assert.equal(reply.session.id, "$9");
});

test("A351: grok starts with no extra flags; a duplicate session name is retried with a new name", async () => {
  let tries = 0;
  const { panel, log } = mk((c, a) => {
    if (a[0] === "new-session") return ++tries === 1 ? { out: "", code: 1, err: "duplicate session: mx-grok-aaaa" } : { out: NEW };
    return { out: a[0] === "list-panes" ? "$9|~|n|~|%9|~|/work/site|~|grok|~|900\n" : a[0] === "list-sessions" ? "$9|~|mx-claude-aaaa|~|1000\n" : "" };
  });
  const r = await panel.request("start", { engine: "chromium", cli: "grok", project: "/work/site", account: "a2" }, "p");
  const all = log.filter((l) => l[1] === "new-session");
  assert.equal(all.length, 2);
  assert.notEqual(all[0][all[0].indexOf("-s") + 1], all[1][all[1].indexOf("-s") + 1]);
  assert.deepEqual(all[1].slice(all[1].indexOf("--") + 1), ["grok"]);
  assert.ok(all[1].includes("GROK_HOME=/home/u/.grok-2"));
  assert.equal(r.session.cli, "grok");
});

test("A351: a project folder that is gone is refused before tmux", async () => {
  const { panel, log } = mk(() => ({ out: "" }), { folderExists: () => false });
  await assert.rejects(panel.request("start", { engine: "chromium", cli: "claude", project: "/work/api" }, "p"), /folder/i);
  assert.equal(log.length, 0);
});

const OTHER = "$9|~|x|~|%9|~|/work/api|~|python3|~|900\n"; // a session whose pane runs something not called claude (a wrapper that exec'd on)

test("E80 S2 fix 1: a started session whose pane is not named claude is kept, listed and watchable by id", async () => {
  const { panel, log } = mk((c, a) => (a[0] === "new-session" ? { out: NEW } : a[0] === "list-panes" ? { out: OTHER } : a[0] === "list-sessions" ? { out: SESS } : a[0] === "capture-pane" ? { out: "hello\n" } : { out: "" }));
  const r = await panel.request("start", { engine: "chromium", cli: "claude", project: "/work/api" }, "p");
  assert.equal(r.session.id, "$9");
  assert.ok(!log.some((l) => l[1] === "kill-session"), "nothing killed");
  assert.deepEqual((await panel.request("sessions", {}, "p")).sessions.map((s) => [s.id, s.cli]), [["$9", "claude"]]);
  await panel.request("view", { sessionId: "$9" }, "p");
  assert.equal((await panel.request("frame", {}, "p")).text, "hello");
});

test("E80 S2 fix 1: a session that exists but cannot be confirmed is killed by id before the refusal; one that exited is refused", async () => {
  const unsure = mk((c, a) => (a[0] === "new-session" ? { out: NEW } : a[0] === "has-session" ? { code: null } : a[0] === "list-sessions" ? { out: SESS } : { out: "" }));
  await assert.rejects(unsure.panel.request("start", { engine: "chromium", cli: "claude", project: "/work/api" }, "p"), (e) => e.refusal === true);
  assert.ok(unsure.log.some((l) => l[1] === "kill-session" && l[l.indexOf("-t") + 1] === "$9"), "no orphan left");
  const gone = mk((c, a) => (a[0] === "new-session" ? { out: NEW } : a[0] === "has-session" ? { code: 1 } : { out: "" }));
  await assert.rejects(gone.panel.request("start", { engine: "chromium", cli: "claude", project: "/work/api" }, "p"), /did not stay running/);
});

test("E80 S2 fix 2: a tmux timeout never makes a second session; an existing one is used, a missing one is refused; other errors do not retry", async () => {
  const nameOf = () => "mx-claude-aaaa";
  const fresh = String(Math.floor(Date.now() / 1000) + 5);
  const there = mk((c, a) => (a[0] === "new-session" ? { code: null } : a[0] === "list-sessions" ? { out: `$7|~|mx-claude-aaaa|~|${fresh}\n` } : a[0] === "list-panes" ? { out: "$7|~|mx-claude-aaaa|~|%7|~|/work/api|~|claude|~|9\n" } : { out: "" }), { nameOf });
  assert.equal((await there.panel.request("start", { engine: "chromium", cli: "claude", project: "/work/api" }, "p")).session.id, "$7");
  assert.equal(there.log.filter((l) => l[1] === "new-session").length, 1);
  const none = mk((c, a) => (a[0] === "new-session" ? { code: null } : { out: "" }), { nameOf });
  await assert.rejects(none.panel.request("start", { engine: "chromium", cli: "claude", project: "/work/api" }, "p"), (e) => e.refusal === true);
  assert.equal(none.log.filter((l) => l[1] === "new-session").length, 1);
  const other = mk((c, a) => (a[0] === "new-session" ? { code: 1, err: "no server running" } : { out: "" }), { nameOf });
  await assert.rejects(other.panel.request("start", { engine: "chromium", cli: "claude", project: "/work/api" }, "p"), (e) => e.refusal === true);
  assert.equal(other.log.filter((l) => l[1] === "new-session").length, 1);
});

test("E80 S2 fix 3: the MCP file is written whole to a temp file and renamed in: mode 0600, content right, never truncated, no temp left", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "s2-mcp-"));
  const bin = path.join(dir, "minion");
  fs.writeFileSync(bin, "#!/bin/sh\n", { mode: 0o755 });
  const file = path.join(dir, "mcp-minion.json");
  fs.writeFileSync(file, '{"old":true}', { mode: 0o644 });
  const real = fs.renameSync;
  let seen = 0;
  fs.renameSync = (from, to) => {
    seen++;
    assert.equal(to, file);
    assert.equal(fs.readFileSync(file, "utf8"), '{"old":true}', "the live file is untouched until the rename");
    assert.equal(JSON.parse(fs.readFileSync(from, "utf8")).mcpServers.minion.command, bin, "the temp file is complete before it goes live");
    return real(from, to);
  };
  try { assert.equal(writeMcpMinionJson(dir, bin), file); } finally { fs.renameSync = real; }
  assert.equal(seen, 1);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { mcpServers: { minion: { command: bin, args: ["mcp"] } } });
  assert.deepEqual(fs.readdirSync(dir).sort(), ["mcp-minion.json", "minion"]);
});

const haveTmux = spawnSync("tmux", ["-V"]).status === 0;
const haveCc = spawnSync("cc", ["--version"]).status === 0;
test("A351 (private tmux): the session exists, runs in the project, the stub got --mcp-config and no -p, and it appears in sessions and agentsFromPanes", { skip: haveTmux && haveCc ? false : "tmux or cc is not installed" }, async () => {
  const sock = `s2-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  const tmux = (...a) => spawnSync("tmux", ["-L", sock, ...a], { encoding: "utf8" });
  const dir = fs.realpathSync(fs.mkdtempSync("/tmp/e80s2-"));
  const proj = path.join(dir, "proj");
  const bindir = path.join(dir, "bin");
  fs.mkdirSync(proj); fs.mkdirSync(bindir);
  try {
    // The stub CLI named claude: a native program (tmux reports a script's interpreter as the pane command, so a script would not be listed as an agent)
    // that writes its argv, one per line, to $STUB_OUT and then reads stdin until it ends.
    fs.writeFileSync(path.join(dir, "stub.c"), `#include <stdio.h>\n#include <stdlib.h>\n#include <unistd.h>\nint main(int c,char**v){FILE*f=fopen(getenv("STUB_OUT"),"w");for(int i=1;i<c;i++)fprintf(f,"%s\\n",v[i]);fclose(f);puts("stub-ready");char b[256];while(read(0,b,sizeof b)>0);return 0;}\n`);
    assert.equal(spawnSync("cc", ["-o", path.join(bindir, "claude"), path.join(dir, "stub.c")]).status, 0);
    const out = path.join(dir, "argv.txt");
    const run = spawnProgram(cp);
    const env = { PATH: `${bindir}:${process.env.PATH}`, STUB_OUT: out };
    const exec = async (cmd, args) => { const h = run(cmd, ["-L", sock, ...args], { env }); return { onOutput: (f) => h.onOutput((stream, data) => f({ stream, data })), onExit: (f) => h.onExit((code, signal) => f({ code, signal })) }; };
    const data = path.join(dir, "data");
    const bin = path.join(dir, "minion");
    fs.writeFileSync(bin, "#!/bin/sh\n", { mode: 0o755 });
    const panel = createPanel({ exec, projects: async () => [{ id: "p", name: "proj", path: proj }], accounts: async () => [], dataDir: data, minionBin: bin });
    const r = await panel.request("start", { engine: "chromium", cli: "claude", project: proj }, "p");
    assert.match(r.session.name, /^mx-claude-/);
    assert.equal(tmux("has-session", "-t", r.session.name).status, 0, "the session exists");
    assert.equal(fs.realpathSync(tmux("display", "-p", "-t", r.session.name, "#{pane_current_path}").stdout.trim()), proj);
    let argv = null;
    for (let i = 0; i < 50 && !argv; i++) { try { argv = fs.readFileSync(out, "utf8").split("\n").filter(Boolean); } catch { await new Promise((x) => setTimeout(x, 100)); } }
    assert.ok(argv, "the stub ran");
    assert.ok(!argv.includes("-p"));
    assert.equal(argv[argv.indexOf("--mcp-config") + 1], path.join(data, "mcp-minion.json"));
    const listed = (await panel.request("sessions", {}, "p")).sessions.find((s) => s.name === r.session.name);
    assert.ok(listed, "in sessions");
    assert.equal(listed.id, r.session.id);
    const panes = parseTmuxPanes(tmux("list-panes", "-a", "-F", TMUX_PANE_FORMAT).stdout);
    assert.ok(agentsFromPanes(panes).some((a) => a.sessionName === r.session.name), "in agentsFromPanes");
  } finally {
    tmux("kill-server");
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("E80 S2 restart: a final has-session that times out kills the session only if id, name and created still match ours; then refuses", async () => {
  const run = (sessions) => mk((c, a) => (a[0] === "new-session" ? { out: NEW } : a[0] === "has-session" ? { code: null } : a[0] === "list-sessions" ? { out: sessions } : { out: "" }));
  const same = run(SESS);
  await assert.rejects(same.panel.request("start", { engine: "chromium", cli: "claude", project: "/work/api" }, "p"), (e) => e.refusal === true);
  assert.ok(same.log.some((l) => l[1] === "kill-session" && l[l.indexOf("-t") + 1] === "$9"), "ours: killed");
  const other = run("$9|~|plain|~|2000\n");
  await assert.rejects(other.panel.request("start", { engine: "chromium", cli: "claude", project: "/work/api" }, "p"), (e) => e.refusal === true);
  assert.ok(!other.log.some((l) => l[1] === "kill-session"), "a different session under the same id is never killed");
  // the "up?" path: the listing never shows it, has-session says yes once and then times out twice
  let n = 0;
  const late = mk((c, a) => (a[0] === "new-session" ? { out: NEW } : a[0] === "has-session" ? (++n === 1 ? { code: 0 } : { code: null }) : a[0] === "list-sessions" ? { out: SESS } : { out: "" }));
  await assert.rejects(late.panel.request("start", { engine: "chromium", cli: "claude", project: "/work/api" }, "p"), (e) => e.refusal === true);
  assert.ok(late.log.filter((l) => l[1] === "has-session").length >= 3, "retried once");
  assert.ok(late.log.some((l) => l[1] === "kill-session"), "not left running untracked");
});

test("E80 S2 restart: after a new-session timeout a session of that name made before this call is not adopted", async () => {
  const nameOf = () => "mx-claude-aaaa";
  const old = mk((c, a) => (a[0] === "new-session" ? { code: null } : a[0] === "list-sessions" ? { out: "$7|~|mx-claude-aaaa|~|100\n" } : { out: "" }), { nameOf });
  await assert.rejects(old.panel.request("start", { engine: "chromium", cli: "claude", project: "/work/api" }, "p"), (e) => e.refusal === true);
  assert.ok(!old.log.some((l) => l[1] === "kill-session"));
});

test("E80 S2 restart: a remembered session whose id is reused by a different session after a tmux restart is dropped (fake tmux)", async () => {
  let live = SESS;
  const { panel, log } = mk((c, a) => (a[0] === "new-session" ? { out: NEW } : a[0] === "list-sessions" ? { out: live } : a[0] === "list-panes" ? { out: OTHER } : { out: "" }));
  await panel.request("start", { engine: "chromium", cli: "claude", project: "/work/api" }, "p");
  live = "$9|~|plain|~|2000\n";
  assert.deepEqual((await panel.request("sessions", {}, "p")).sessions, []);
  await assert.rejects(panel.request("keys", { sessionId: "$9", text: "hi" }, "p"), (e) => e.refusal === true);
  await assert.rejects(panel.request("view", { sessionId: "$9" }, "p"), (e) => e.refusal === true);
  assert.ok(!log.some((l) => l[1] === "send-keys"));
});

test("E80 S2 restart (private tmux): after kill-server a plain session that gets the same $0 is not ours; keys is refused", { skip: haveTmux ? false : "tmux is not installed" }, async () => {
  const sock = `id-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  const tmux = (...a) => spawnSync("tmux", ["-L", sock, ...a], { encoding: "utf8" });
  const dir = fs.realpathSync(fs.mkdtempSync("/tmp/e80s2r-"));
  const proj = path.join(dir, "proj");
  const bindir = path.join(dir, "bin");
  fs.mkdirSync(proj); fs.mkdirSync(bindir);
  try {
    fs.writeFileSync(path.join(bindir, "claude"), "#!/bin/sh\nexec sleep 300\n", { mode: 0o755 });
    const run = spawnProgram(cp);
    const env = { PATH: `${bindir}:${process.env.PATH}` };
    const exec = async (cmd, args) => { const h = run(cmd, ["-L", sock, ...args], { env }); return { onOutput: (f) => h.onOutput((stream, data) => f({ stream, data })), onExit: (f) => h.onExit((code, signal) => f({ code, signal })) }; };
    const bin = path.join(dir, "minion");
    fs.writeFileSync(bin, "#!/bin/sh\n", { mode: 0o755 });
    const panel = createPanel({ exec, projects: async () => [{ id: "p", name: "proj", path: proj }], accounts: async () => [], dataDir: path.join(dir, "data"), minionBin: bin });
    const r = await panel.request("start", { engine: "chromium", cli: "claude", project: proj }, "p");
    assert.equal(r.session.id, "$0");
    tmux("kill-server");
    await new Promise((x) => setTimeout(x, 1100)); // session_created has one-second resolution
    assert.equal(tmux("new-session", "-d", "-s", "plain", "-c", proj, "sleep", "300").status, 0);
    assert.equal(tmux("display", "-p", "-t", "plain", "#{session_id}").stdout.trim(), "$0");
    assert.deepEqual((await panel.request("sessions", {}, "p")).sessions, [], "plain is not listed as ours");
    await assert.rejects(panel.request("keys", { sessionId: "$0", text: "oops" }, "p"), (e) => e.refusal === true);
  } finally {
    tmux("kill-server");
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
