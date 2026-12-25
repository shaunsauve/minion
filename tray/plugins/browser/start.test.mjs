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
import { agentsFromPanes, parseTmuxPanes } from "../tmux.mjs";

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
      onOutput: (f) => setImmediate(() => f({ stream: "stdout", data: r.out ?? "" })),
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
const listing = (name) => `$9\t${name}\t%9\t/work/api\tclaude\t900\n`;

test("A352: clis lists supported CLIs, registered projects and account labels only; nothing secret", async () => {
  const { panel } = mk(() => ({ out: "" }));
  const r = await panel.request("clis", {}, "p");
  assert.deepEqual(r.clis.map((c) => c.cli), ["claude", "grok"], "codex and the rest stay off");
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

  const ok = mk((c, a) => (a[0] === "new-session" ? { out: "$9\n" } : a[0] === "list-panes" ? { out: listing("x") } : { out: "" }));
  const reply = await ok.panel.request("start", { cli: "claude", project: "/work/api", account: "a1" }, "p");
  const ns = ok.log.find((l) => l[1] === "new-session");
  assert.ok(ns);
  const everything = JSON.stringify([ok.log, reply]);
  assert.ok(!everything.includes(SECRET), "no fixture secret in argv or reply");
  assert.deepEqual(ns.slice(ns.indexOf("-e") + 1, ns.indexOf("-e") + 2), ["CLAUDE_CONFIG_DIR=/home/u/.claude-work"], "only the login's home is carried, as the one -e");
  assert.equal(ns.filter((x) => x === "-e").length, 1);
});

test("A351: start execs tmux new-session -d -s mx-claude-<4 base32> -c <project> -e K=V -- claude --mcp-config <file>, with no -p, then the session is selectable", async () => {
  const { panel, log, dir } = mk((c, a) => (a[0] === "new-session" ? { out: "$9\n" } : a[0] === "list-panes" ? { out: listing("x") } : { out: "" }));
  const reply = await panel.request("start", { cli: "claude", project: "/work/api", account: "a1" }, "p");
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
    if (a[0] === "new-session") return ++tries === 1 ? { out: "", code: 1 } : { out: "$9\n" };
    return { out: a[0] === "list-panes" ? "$9\tn\t%9\t/work/site\tgrok\t900\n" : "" };
  });
  const r = await panel.request("start", { cli: "grok", project: "/work/site", account: "a2" }, "p");
  const all = log.filter((l) => l[1] === "new-session");
  assert.equal(all.length, 2);
  assert.notEqual(all[0][all[0].indexOf("-s") + 1], all[1][all[1].indexOf("-s") + 1]);
  assert.deepEqual(all[1].slice(all[1].indexOf("--") + 1), ["grok"]);
  assert.ok(all[1].includes("GROK_HOME=/home/u/.grok-2"));
  assert.equal(r.session.cli, "grok");
});

test("A351: a project folder that is gone is refused before tmux", async () => {
  const { panel, log } = mk(() => ({ out: "" }), { folderExists: () => false });
  await assert.rejects(panel.request("start", { cli: "claude", project: "/work/api" }, "p"), /folder/i);
  assert.equal(log.length, 0);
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
    const r = await panel.request("start", { cli: "claude", project: proj }, "p");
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
    const panes = parseTmuxPanes(tmux("list-panes", "-a", "-F", "#{session_id}\t#{session_name}\t#{pane_id}\t#{pane_current_path}\t#{pane_current_command}\t#{pane_pid}").stdout);
    assert.ok(agentsFromPanes(panes).some((a) => a.sessionName === r.session.name), "in agentsFromPanes");
  } finally {
    tmux("kill-server");
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
