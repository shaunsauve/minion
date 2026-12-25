// E80 S3a (docs/specs/agent-proxy.md AP6, Decisions "Bind the caller by process ancestry"; A353, A364): the whole Minion side on one private tmux server
// (`tmux -L s3-<random>`, killed by that name only): a real hub socket, the real `minion browser` command run INSIDE a pane of the granted session, a
// second private session, and the test's own shell. The browser is a fake link on the hub socket. Stub programs only; no agent CLI, no browser.
import assert from "node:assert/strict";
import cp, { spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createRecords } from "../../hub/records.mjs";
import { createBrowserLinks, createHub, createOpTable } from "../../hub/server.mjs";
import { claimHub } from "../../hub/socket.mjs";
import { hubAddress } from "../../platform.mjs";
import { usageRoot } from "../../usage/sources.mjs";
import { spawnProgram } from "../exec.mjs";
import { createPanel } from "./panel.mjs";

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "bin", "minion");
const haveTmux = spawnSync("tmux", ["-V"]).status === 0;
const NO_GRANT = "No browser is handed to this session. Ask the operator to open Minion's side panel and hand this session the browser.";
const PROFILE = "d".repeat(26);

test("A353/A364 (private tmux): `minion browser tabs '{}'` run inside the granted session is answered; the same run in another session and from the test's shell gets the refusal and no tool frame goes down", { skip: haveTmux ? false : "tmux is not installed" }, async () => {
  const sock = `s3-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  const tmux = (...a) => spawnSync("tmux", ["-L", sock, ...a], { encoding: "utf8" });
  const dir = fs.realpathSync(fs.mkdtempSync("/tmp/s3d-"));
  const proj = path.join(dir, "proj"), bindir = path.join(dir, "bin");
  fs.mkdirSync(proj); fs.mkdirSync(bindir);
  process.env.IAHP_USAGE_ROOT = dir;
  let claim = null, link = null;
  try {
    fs.writeFileSync(path.join(bindir, "claude"), "#!/bin/sh\nexec sleep 300\n", { mode: 0o755 });
    const run = spawnProgram(cp);
    const exec = async (cmd, args) => { const h = run(cmd, cmd === "tmux" ? ["-L", sock, ...args] : args, { env: { PATH: `${bindir}:${process.env.PATH}` } }); return { onOutput: (f) => h.onOutput((stream, data) => f({ stream, data })), onExit: (f) => h.onExit((code, signal) => f({ code, signal })) }; };
    const links = createBrowserLinks();
    const panel = createPanel({ exec, projects: async () => [{ id: "p", name: "proj", path: proj }], accounts: async () => [], dataDir: path.join(dir, "data"), minionBin: path.join(dir, "none"), ask: (p, m) => links.ask(p, m), push: (p, m) => links.push(p, m) });
    const ops = createOpTable({ call: async (_plugin, name, args, ctx) => (name === "browser_act" ? panel.act(args, ctx) : panel.request(args.req, args.args, args.profile)) });
    ops.register("browser_act", "browser"); ops.register("browser_panel", "browser");
    const hub = createHub({ records: createRecords({ dir: path.join(dir, "hub") }), live: { windows: () => ({}), checkedAt: () => null, notBefore: () => null }, ops, links });
    const hubSock = hubAddress(usageRoot());
    claim = await claimHub(hubSock, hub.handle, { onClose: hub.closed });

    // the fake browser: a linked connection that answers every tool frame and records it
    const toolFrames = [];
    const replies = new Map();
    link = net.connect(hubSock);
    let buf = "";
    link.setEncoding("utf8");
    link.on("data", (d) => {
      buf += d; let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
        if (m.op === "tool") { toolFrames.push(m); link.write(JSON.stringify({ reqId: m.reqId, ok: true, result: { window: { id: 4, focused: true }, grant: { since: 1, session: "x" }, tabs: [{ tabId: 1, title: "Fixture", url: "http://127.0.0.1/", active: true, status: "complete" }] } }) + "\n"); }
        else if (m.id !== undefined) replies.get(m.id)?.(m);
      }
    });
    let n = 0;
    const call = (op, args) => new Promise((resolve) => { const id = ++n; replies.set(id, resolve); link.write(JSON.stringify({ id, op, src: "ext:chrome", args }) + "\n"); });
    assert.equal((await call("link", { profile: PROFILE })).ok, true);

    const started = await call("panel", { req: "start", args: { engine: "chromium", cli: "claude", project: proj } });
    assert.equal(started.ok, true, JSON.stringify(started));
    const session = started.result.session;
    const granted = await call("panel", { req: "attach", args: { engine: "chromium", sessionId: session.id, windowId: 4 } });
    assert.equal(granted.ok, true, JSON.stringify(granted));

    // a command run in a SECOND pane of the granted session, and one in another private session
    const script = (name) => {
      const f = path.join(dir, `${name}.sh`);
      fs.writeFileSync(f, `#!/bin/sh\nIAHP_USAGE_ROOT='${dir}' '${process.execPath}' '${bin}' browser tabs '{}' >'${dir}/${name}.out' 2>'${dir}/${name}.err'\necho $? >'${dir}/${name}.code'\n`, { mode: 0o755 });
      return f;
    };
    const until = async (f) => { for (let i = 0; i < 300 && !fs.existsSync(f); i++) await new Promise((r) => setTimeout(r, 50)); assert.ok(fs.existsSync(f), `${f} appeared`); };
    assert.equal(tmux("split-window", "-d", "-t", session.id, script("inside")).status, 0);
    assert.equal(tmux("new-session", "-d", "-s", "other", script("outside")).status, 0);
    await until(path.join(dir, "inside.code")); await until(path.join(dir, "outside.code"));
    assert.equal(fs.readFileSync(path.join(dir, "inside.code"), "utf8").trim(), "0", fs.readFileSync(path.join(dir, "inside.err"), "utf8"));
    const reply = JSON.parse(fs.readFileSync(path.join(dir, "inside.out"), "utf8"));
    assert.deepEqual([reply.src, reply.kind, reply.untrusted, reply.p.page.tabs[0].title], ["plugin:browser", "browser_act", true, "Fixture"]);
    assert.equal(fs.readFileSync(path.join(dir, "outside.code"), "utf8").trim(), "1");
    assert.equal(fs.readFileSync(path.join(dir, "outside.err"), "utf8").trim(), NO_GRANT);
    assert.equal(toolFrames.length, 1, "only the granted caller reached the browser");

    // async: the hub runs in this process, so a blocking spawnSync would starve it
    const own = await new Promise((resolve) => { let err = ""; const c = cp.spawn(process.execPath, [bin, "browser", "tabs", "{}"], { env: { ...process.env, IAHP_USAGE_ROOT: dir }, stdio: ["ignore", "ignore", "pipe"] }); c.stderr.on("data", (d) => { err += d; }); c.on("close", (code) => resolve({ status: code, stderr: err })); });
    assert.deepEqual([own.status, own.stderr.trim()], [1, NO_GRANT]);
    assert.equal(toolFrames.length, 1);

    // Stop ends it: the same command now gets the refusal, and the session is still there and unresized
    const sizeBefore = tmux("display", "-p", "-t", session.id, "#{window_width}x#{window_height}").stdout;
    const stopped = await call("panel", { req: "stop", args: { grantId: granted.result.grant.id } });
    assert.equal(stopped.ok, true, JSON.stringify(stopped));
    assert.equal(tmux("has-session", "-t", session.id).status, 0, "Stop never kills the session");
    assert.equal(tmux("display", "-p", "-t", session.id, "#{window_width}x#{window_height}").stdout, sizeBefore);
    fs.rmSync(path.join(dir, "inside.code"));
    assert.equal(tmux("split-window", "-d", "-t", session.id, script("inside")).status, 0);
    await until(path.join(dir, "inside.code"));
    assert.equal(fs.readFileSync(path.join(dir, "inside.err"), "utf8").trim(), NO_GRANT);
  } finally {
    link?.destroy();
    await claim?.close();
    tmux("kill-server");
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
