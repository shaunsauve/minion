// E80 S1 (docs/specs/agent-proxy.md AP1, AP2, A348-A350): the Browser plugin's panel half, over a fake exec and over a private tmux server
// (`tmux -L e80s1-<pid>`, killed by that name only; skipped when tmux is absent).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import test from "node:test";
import { agentsFromPanes, parseTmuxPanes, TMUX_PANE_FORMAT } from "../tmux.mjs";
import { createPanel } from "./panel.mjs";
import { spawnProgram } from "../exec.mjs";
import cp from "node:child_process";

const LIST = [
  ["$1", "api", "%1", "/work/api", "claude", "101"],
  ["$1", "api", "%2", "/work/api", "zsh", "102"],
  ["$2", "plain", "%3", "/work/site", "zsh", "103"],
  ["$3", "grk", "%4", "/work/site", "grok", "104"],
].map((r) => r.join("|~|")).join("\n") + "\n";

// A fake exec like the plugin's `minion.exec`: handler(cmd, args) -> {out, code}; every call is logged.
function fakeExec(handler) {
  const log = [];
  const exec = async (cmd, args) => {
    log.push([cmd, ...args]);
    const r = handler(cmd, args);
    if (r instanceof Error) throw r;
    return {
      pid: 1,
      onOutput: (f) => setImmediate(() => f({ stream: "stdout", data: r.out ?? "" })),
      onExit: (f) => setImmediate(() => setImmediate(() => f({ code: r.code === undefined ? 0 : r.code }))),
    };
  };
  return { exec, log };
}

test("A348: sessions is exactly agentsFromPanes over list-panes, with the CLI; a missing tmux says so", async () => {
  const { exec, log } = fakeExec((c, a) => (a[0] === "list-panes" ? { out: LIST } : { out: "" }));
  const panel = createPanel({ exec });
  const res = await panel.request("sessions", {}, "prof");
  const want = agentsFromPanes(parseTmuxPanes(LIST));
  assert.deepEqual(res.sessions.map((s) => ({ id: s.id, name: s.name, project: s.project })), want.map((a) => ({ id: a.sessionId, name: a.sessionName, project: a.cwd })));
  assert.deepEqual(res.sessions.map((s) => s.cli), ["claude", "grok"]);
  assert.equal(res.tmux, true);
  assert.deepEqual(log[0], ["tmux", "list-panes", "-a", "-F", TMUX_PANE_FORMAT]);

  const none = createPanel({ exec: fakeExec(() => Object.assign(new Error("spawn tmux ENOENT"), { code: "ENOENT" })).exec });
  assert.deepEqual(await none.request("sessions", {}, "p"), { tmux: false, sessions: [] });
  const gone = createPanel({ exec: fakeExec(() => ({ out: "", code: -1 })).exec });
  assert.equal((await gone.request("sessions", {}, "p")).sessions.length, 0, "no server running is an empty list");
});

test("A348: two identical captures make one frame; a changed one makes the next; a failed capture says the session ended", async () => {
  let text = "line one\n";
  let fail = false;
  const { exec } = fakeExec((c, a) => (a[0] === "list-panes" ? { out: LIST } : fail ? { out: "", code: 1 } : { out: text }));
  const panel = createPanel({ exec });
  assert.deepEqual(await panel.request("view", { sessionId: "$1", visible: true }, "p"), { intervalMs: 250 });
  const f1 = await panel.request("frame", {}, "p");
  assert.equal(f1.sessionId, "$1");
  assert.equal(f1.text, "line one");
  assert.equal(await panel.request("frame", {}, "p"), null, "identical capture, no frame");
  assert.deepEqual(await panel.request("view", { sessionId: "$1", visible: false }, "p"), { intervalMs: 1000 }, "hidden panels poll slower");
  assert.equal((await panel.request("frame", {}, "p")).text, "line one", "a changed view (hidden) sends the current screen once");
  assert.equal(await panel.request("frame", {}, "p"), null);
  text = "line one\nline two\n";
  assert.equal((await panel.request("frame", {}, "p")).text, "line one\nline two");
  fail = true;
  assert.deepEqual(await panel.request("frame", {}, "p"), { sessionId: "$1", ended: true });
  assert.deepEqual(await panel.request("view", { sessionId: null }, "p"), { intervalMs: null });
  assert.equal(await panel.request("frame", {}, "p"), null);
});

test("A349: keys are exactly attachSendKeys argv; only listed sessions and listed keys; the exec log never holds a session-disturbing verb", async () => {
  const { exec, log } = fakeExec((c, a) => ({ out: a[0] === "list-panes" ? LIST : "x" }));
  const panel = createPanel({ exec });
  await panel.request("keys", { sessionId: "$1", text: "do the thing" }, "p");
  assert.deepEqual(log.filter((l) => l[1] === "send-keys"), [
    ["tmux", "send-keys", "-t", "%1", "-l", "--", "do the thing"],
    ["tmux", "send-keys", "-t", "%1", "Enter"],
  ]);
  await panel.request("keys", { sessionId: "$3", key: "Ctrl-C" }, "p");
  assert.deepEqual(log.at(-1), ["tmux", "send-keys", "-t", "%4", "C-c"]);
  await assert.rejects(panel.request("keys", { sessionId: "$2", text: "hi" }, "p"), /not one of the listed/i, "a plain shell session is not offered");
  await assert.rejects(panel.request("keys", { sessionId: "$1", key: "C-d" }, "p"), /key/i);
  await assert.rejects(panel.request("keys", { sessionId: "$1", text: "" }, "p"));
  await panel.request("view", { sessionId: "$1", visible: true }, "p");
  await panel.request("frame", {}, "p");
  const verbs = new Set(log.map((l) => l[1]));
  for (const v of ["attach-session", "attach", "kill-session", "kill-server", "resize-window", "resize-pane", "detach-client", "paste-buffer"]) assert.ok(!verbs.has(v), v);
  assert.ok(log.every((l) => l[0] === "tmux"));
});

const haveTmux = spawnSync("tmux", ["-V"]).status === 0;

test("A349 (private tmux): a typed line lands; pid, size and client count are the same before, during and after; closing the port leaves the session", { skip: haveTmux ? false : "tmux is not installed" }, async () => {
  const sock = `e80s1-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  const tmux = (...a) => spawnSync("tmux", ["-L", sock, ...a], { encoding: "utf8" });
  const dir = fs.realpathSync(fs.mkdtempSync("/tmp/e80s1-"));
  try {
    // A stub "agent": a copy of node named claude, so tmux reports pane_current_command=claude (a script would report its interpreter).
    fs.copyFileSync(process.execPath, `${dir}/claude`);
    fs.chmodSync(`${dir}/claude`, 0o755);
    fs.writeFileSync(`${dir}/stub.js`, 'console.log("stub-ready");process.stdin.on("data",(d)=>process.stdout.write("got:"+d));');
    assert.equal(tmux("new-session", "-d", "-s", "stub", "-x", "100", "-y", "30", "-c", dir, `${dir}/claude ${dir}/stub.js`).status, 0);
    const tuple = () => tmux("display", "-p", "-t", "stub", "#{pane_pid} #{window_width}x#{window_height}").stdout.trim() + " clients=" + tmux("list-clients", "-t", "stub").stdout.trim().split("\n").filter(Boolean).length;
    const before = tuple();
    const run = spawnProgram(cp);
    // the real shape of `exec`: a handle whose onOutput/onExit are registered after the call returns, aimed at the private server
    const panel = createPanel({ exec: async (cmd, args) => { const h = run(cmd, ["-L", sock, ...args]); return { onOutput: (f) => h.onOutput((stream, data) => f({ stream, data })), onExit: (f) => h.onExit((code, signal) => f({ code, signal })) }; } });
    let listed = null;
    for (let i = 0; i < 60 && !listed; i++) { listed = (await panel.request("sessions", {}, "p")).sessions.find((s) => s.name === "stub"); if (!listed) await new Promise((r) => setTimeout(r, 100)); }
    assert.ok(listed, "the stub session is listed as an agent session");
    assert.equal(listed.cli, "claude");
    await panel.request("view", { sessionId: listed.id, visible: true }, "p");
    let frame = null;
    for (let i = 0; i < 40 && !(frame?.text ?? "").includes("stub-ready"); i++) { frame = (await panel.request("frame", {}, "p")) ?? frame; await new Promise((r) => setTimeout(r, 100)); }
    assert.match(frame.text, /stub-ready/);
    const during = tuple();
    await panel.request("keys", { sessionId: listed.id, text: "hello e80" }, "p");
    let seen = "";
    for (let i = 0; i < 40 && !seen.includes("got:hello e80"); i++) { seen = tmux("capture-pane", "-p", "-t", "stub").stdout; await new Promise((r) => setTimeout(r, 100)); }
    assert.match(seen, /got:hello e80/, "the typed line landed in the pane");
    await panel.request("view", { sessionId: null }, "p");
    assert.equal(tmux("has-session", "-t", "stub").status, 0, "closing the view leaves the session");
    assert.equal(tuple(), before);
    assert.equal(during, before);
  } finally {
    tmux("kill-server");
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---- E80 S1 review fixes ----
test("review 3: a new view of a changed kind resets the hash; resend does too", async () => {
  const { exec } = fakeExec((c, a) => (a[0] === "list-panes" ? { out: LIST } : { out: "same\n" }));
  const panel = createPanel({ exec });
  await panel.request("view", { sessionId: "$1", visible: true }, "p");
  assert.ok(await panel.request("frame", {}, "p"));
  assert.equal(await panel.request("frame", {}, "p"), null);
  await panel.request("resend", {}, "p");
  assert.equal((await panel.request("frame", {}, "p")).text, "same", "resend: the same screen goes out again");
  assert.equal(await panel.request("frame", {}, "p"), null);
  await panel.request("view", { sessionId: "$1", visible: false }, "p");
  assert.equal((await panel.request("frame", {}, "p")).text, "same", "a changed view starts from no hash");
  await panel.request("view", { sessionId: "$1", visible: false }, "p");
  assert.equal(await panel.request("frame", {}, "p"), null, "an identical repeat view (the panel's heartbeat) costs nothing");
});

test("review 4: a tmux timeout skips the beat; only a real failure ends the watch", async () => {
  let mode = "ok";
  const { exec } = fakeExec((c, a) => {
    if (a[0] === "list-panes") return { out: LIST };
    return mode === "ok" ? { out: "a\n" } : { out: "", code: null };
  });
  const panel = createPanel({ exec });
  await panel.request("view", { sessionId: "$1", visible: true }, "p");
  mode = "timeout";
  assert.equal(await panel.request("frame", {}, "p"), null, "no ended on a null exit");
  mode = "ok";
  assert.equal((await panel.request("frame", {}, "p")).text, "a", "the watch is still there");
});

test("review 5: typed text is one line: newlines become spaces, control bytes are dropped, tab stays", async () => {
  const { exec, log } = fakeExec((c, a) => ({ out: a[0] === "list-panes" ? LIST : "" }));
  const panel = createPanel({ exec });
  await panel.request("keys", { sessionId: "$1", text: "a\nb\r\nc\rd\x03e\x1bf\x7fg\th" }, "p");
  assert.deepEqual(log.filter((l) => l[1] === "send-keys")[0], ["tmux", "send-keys", "-t", "%1", "-l", "--", "a b c defg\th"]);
  await assert.rejects(panel.request("keys", { sessionId: "$1", text: "\x03\x04" }, "p"), /line/i, "nothing left after dropping control bytes");
});

test("review 6: the pane is resolved again every frame; a restarted tmux that moved the session is followed, and a vanished one ends the watch", async () => {
  let list = LIST;
  const { exec, log } = fakeExec((c, a) => (a[0] === "list-panes" ? { out: list } : { out: "x\n" }));
  const panel = createPanel({ exec });
  await panel.request("view", { sessionId: "$1", visible: true }, "p");
  list = LIST.replace("%1", "%9");
  await panel.request("frame", {}, "p");
  assert.deepEqual(log.filter((l) => l[1] === "capture-pane").at(-1), ["tmux", "capture-pane", "-p", "-t", "%9"]);
  list = LIST.split("\n").filter((l) => !l.startsWith("$1")).join("\n") + "\n";
  assert.deepEqual(await panel.request("frame", {}, "p"), { sessionId: "$1", ended: true });
});

test("review 7: a view during a tmux timeout is answered ok, keeps the watch, and the next good frame is sent in full", async () => {
  let mode = "ok";
  const { exec } = fakeExec((c, a) => {
    if (a[0] === "list-panes") return mode === "ok" ? { out: LIST } : { out: "", code: null };
    return { out: "same\n" };
  });
  const panel = createPanel({ exec });
  await panel.request("view", { sessionId: "$1", visible: true }, "p");
  assert.equal((await panel.request("frame", {}, "p")).text, "same");
  mode = "timeout";
  assert.deepEqual(await panel.request("view", { sessionId: "$1", visible: true }, "p"), { intervalMs: 250 }, "not a refusal");
  assert.equal(await panel.request("frame", {}, "p"), null, "the slow beat is skipped, the watch stays");
  mode = "ok";
  assert.equal((await panel.request("frame", {}, "p")).text, "same", "recovered: the current screen is sent again");
  assert.equal(await panel.request("frame", {}, "p"), null);
});
