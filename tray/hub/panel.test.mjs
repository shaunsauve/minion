// E80 S1 (docs/specs/agent-proxy.md "How the parts talk", A348, A349): the side panel's requests go up the native host and the hub to the Browser
// plugin's op, and pane frames come back down the same link, only when the plugin says the text changed. Real host, real socket, fake plugin.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PassThrough } from "node:stream";
import test from "node:test";
import { callers, runHost } from "./host.mjs";
import { createRecords } from "./records.mjs";
import { createBrowserLinks, createHub, createOpTable } from "./server.mjs";
import { askHub, claimHub } from "./socket.mjs";
import { makeClock } from "../plugins/testkit.mjs";

const frame = (obj) => { const b = Buffer.from(JSON.stringify(obj)); const h = Buffer.alloc(4); h.writeUInt32LE(b.length); return Buffer.concat([h, b]); };
const PROFILE = "p".repeat(26);

async function boot(pluginOp) {
  const root = fs.realpathSync(fs.mkdtempSync("/tmp/mwp-"));
  process.env.MINION_DATA_DIR = root;
  const clock = makeClock();
  const links = createBrowserLinks();
  const seen = [];
  const ops = createOpTable({ call: async (_plugin, name, args, ctx) => { seen.push({ name, args, ctx }); return pluginOp(args); } });
  ops.register("browser_panel", "browser");
  const hub = createHub({ records: createRecords({ dir: path.join(root, "hub") }), live: { windows: () => ({}), checkedAt: () => null, notBefore: () => null }, ops, links, setTimer: clock.setTimer, clearTimer: clock.clearTimer });
  const sock = path.join(root, "hub.sock");
  const claim = await claimHub(sock, hub.handle, { onClose: hub.closed });
  const input = new PassThrough(), output = new PassThrough();
  const frames = [];
  let raw = Buffer.alloc(0);
  const waiters = [];
  output.on("data", (d) => { raw = Buffer.concat([raw, d]); while (raw.length >= 4 && raw.length >= 4 + raw.readUInt32LE(0)) { const n = raw.readUInt32LE(0); frames.push(JSON.parse(raw.subarray(4, 4 + n))); raw = raw.subarray(4 + n); } waiters.splice(0).forEach((w) => w()); });
  const next = async () => { while (!frames.length) await new Promise((r) => waiters.push(r)); return frames.shift(); };
  const exit = runHost({ args: ["--browser", "chrome", callers().origin], input, output, log: () => {} });
  input.write(frame({ op: "hello", id: 1, installId: PROFILE }));
  assert.deepEqual(await next(), { id: 1, ok: true });
  for (let i = 0; i < 200 && !links.connected(PROFILE); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(links.connected(PROFILE));
  return { sock, claim, seen, input, next, frames, clock, exit };
}

test("A348: a panel request goes up and its answer comes back; a pane frame goes down only when the plugin says the text changed", async () => {
  let n = 0;
  const texts = ["$ claude\nhello", null, null, "$ claude\nhello\nworld"];
  const h = await boot((args) => {
    if (args.req === "sessions") return { tmux: true, sessions: [{ id: "$1", name: "api", project: "/p", cli: "claude", grant: null }] };
    if (args.req === "view") return { intervalMs: args.args.sessionId ? 250 : null };
    if (args.req === "frame") { const t = texts[n++]; return t === null || t === undefined ? null : { sessionId: "$1", cols: 80, rows: 24, text: t, secret: "x" }; }
    throw new Error("unexpected");
  });
  h.input.write(frame({ op: "panel", id: 7, req: "sessions", args: {} }));
  const sessions = await h.next();
  assert.deepEqual(sessions, { op: "panel", id: 7, ok: true, result: { tmux: true, sessions: [{ id: "$1", name: "api", project: "/p", cli: "claude", grant: null }] } });
  assert.deepEqual(h.seen[0], { name: "browser_panel", args: { req: "sessions", args: {}, profile: PROFILE }, ctx: { src: "ext:chrome" } });

  h.input.write(frame({ op: "panel", id: 8, req: "view", args: { sessionId: "$1", visible: true } }));
  assert.equal((await h.next()).ok, true);
  await h.clock.advance(250);
  const first = await h.next();
  assert.deepEqual(first, { op: "pane", sessionId: "$1", cols: 80, rows: 24, text: "$ claude\nhello" }, "known fields only");
  await h.clock.advance(500); // two ticks the plugin calls unchanged
  assert.equal(h.frames.length, 0, "no frame for an unchanged pane");
  await h.clock.advance(250);
  assert.equal((await h.next()).text, "$ claude\nhello\nworld");

  // closing the port stops the watch and tells the plugin
  h.input.end();
  assert.equal(await h.exit, 0);
  await new Promise((r) => setTimeout(r, 50));
  const calls = h.seen.length;
  await h.clock.advance(2000);
  assert.equal(h.seen.length, calls, "no more asks after the port closed");
  // E80 S3a: a link that goes away also ends the grants on it (AP5), asked right after the watch is dropped.
  assert.deepEqual(h.seen.slice(-2).map((x) => x.args), [{ req: "view", args: { sessionId: null }, profile: PROFILE }, { req: "linkDown", args: {}, profile: PROFILE }]);
  await h.claim.close();
});

test("A349: only known requests with sane arguments go up; an agent cannot call the panel op; a huge answer is refused", async () => {
  const h = await boot((args) => (args.req === "sessions" ? { tmux: true, sessions: [], pad: "x".repeat(70_000) } : { sent: true }));
  h.input.write(frame({ op: "panel", id: 1, req: "restart", args: { sessionId: "$1" } }));
  const refused = await h.next();
  assert.equal(refused.ok, false);
  assert.match(refused.error, /not available/i);
  h.input.write(frame({ op: "panel", id: 2, req: "keys", args: { sessionId: "$1", text: "y".repeat(5000) } }));
  assert.equal((await h.next()).ok, false, "a line over the bound is refused before the plugin hears it");
  h.input.write(frame({ op: "panel", id: 3, req: "sessions", args: {} }));
  const big = await h.next();
  assert.equal(big.ok, false, "an answer over 60 KB never reaches the extension");
  assert.equal(h.seen.filter((s) => s.args.req === "restart").length, 0);
  h.input.write(frame({ op: "panel", id: 5, req: "start", args: { cli: "claude", project: "/p".repeat(600) } }));
  assert.equal((await h.next()).ok, false, "a start with an absurd project is refused before the plugin hears it");
  h.input.write(frame({ op: "panel", id: 6, req: "start", args: { cli: "claude", project: "/work/api", account: "a1" } }));
  assert.equal((await h.next()).ok, true, "a well formed start and clis go to the plugin");
  for (const bad of [{ windowId: "4" }, { windowId: -1 }, { windowId: 1.5 }, { allowScripts: "true" }]) {
    h.input.write(frame({ op: "panel", id: 20, req: "start", args: { cli: "claude", project: "/work/api", ...bad } }));
    assert.equal((await h.next()).ok, false, `start with ${JSON.stringify(bad)} is refused before the plugin hears it`);
  }
  h.input.write(frame({ op: "panel", id: 21, req: "start", args: { cli: "claude", project: "/work/api", windowId: 4, allowScripts: true } }));
  assert.equal((await h.next()).ok, true, "E80 S5: Start carries the panel's window and the Allow scripts tick");
  assert.deepEqual(h.seen.filter((s) => s.args.req === "start").at(-1).args.args, { cli: "claude", project: "/work/api", windowId: 4, allowScripts: true });
  h.input.write(frame({ op: "panel", id: 7, req: "clis", args: {} }));
  assert.equal((await h.next()).ok, true);
  await assert.rejects(askHub(h.sock, { op: "browser_panel", args: { req: "sessions" }, src: "mcp:claude" }), /extension|agents|refused/i);
  h.input.write(frame({ op: "panel", id: 4, req: "keys", args: { sessionId: "$1", key: "Enter" } }));
  assert.equal((await h.next()).ok, true);
  h.input.end();
  await h.exit;
  await h.claim.close();
});

test("A350: with no app listening a panel request is answered with the not-running sentence", async () => {
  const root = fs.realpathSync(fs.mkdtempSync("/tmp/mwq-"));
  process.env.MINION_DATA_DIR = root;
  const input = new PassThrough(), output = new PassThrough();
  let raw = Buffer.alloc(0);
  const got = new Promise((resolve) => output.on("data", (d) => { raw = Buffer.concat([raw, d]); if (raw.length >= 4 && raw.length >= 4 + raw.readUInt32LE(0)) resolve(JSON.parse(raw.subarray(4, 4 + raw.readUInt32LE(0)))); }));
  const exit = runHost({ args: ["--browser", "chrome", callers().origin], input, output, log: () => {}, setTimer: () => 1, clearTimer: () => {} });
  input.write(frame({ op: "panel", id: 9, req: "sessions", args: {} }));
  const reply = await got;
  assert.equal(reply.op, "panel");
  assert.equal(reply.id, 9);
  assert.equal(reply.ok, false);
  assert.match(reply.error, /Minion is not running/);
  input.end();
  await exit;
});

// ---- E80 S1 review fixes: hub half, driven with fake link connections ----
function fakeHub(pluginOp) {
  const clock = makeClock();
  const links = createBrowserLinks();
  const seen = [];
  const ops = createOpTable({ call: async (_p, name, args, ctx) => { seen.push(args); return pluginOp(args); } });
  ops.register("browser_panel", "browser");
  const root = fs.realpathSync(fs.mkdtempSync("/tmp/mwr-"));
  const hub = createHub({ records: createRecords({ dir: path.join(root, "hub") }), live: { windows: () => ({}), checkedAt: () => null, notBefore: () => null }, ops, links, setTimer: clock.setTimer, clearTimer: clock.clearTimer });
  const conn = () => { const c = { written: [], destroyed: false, write(s) { this.written.push(JSON.parse(s)); }, destroy() { this.destroyed = true; } }; return c; };
  const req = (c, o) => hub.handle({ id: 1, src: "ext:chrome", ...o }, c);
  return { hub, links, seen, clock, conn, req };
}

test("review 1 (T-HUB-LINK): a second link for the same profile is refused and the first keeps its watch; closing the first ends the watch and frees the profile", async () => {
  const h = fakeHub((a) => (a.req === "view" ? { intervalMs: a.args.sessionId ? 250 : null } : a.req === "frame" ? { sessionId: "$1", cols: 1, rows: 1, text: "x" + h.seen.length } : null));
  const c1 = h.conn(), c2 = h.conn();
  await h.req(c1, { op: "link", args: { profile: PROFILE } });
  await h.req(c1, { op: "panel", args: { req: "view", args: { sessionId: "$1" } } });
  const refused = await h.req(c2, { op: "link", args: { profile: PROFILE } });
  assert.equal(refused.ok, false);
  assert.equal(refused.error, "Refused: that browser profile is already linked.");
  h.hub.closed(c2); // the refused conn closes: nothing of the live link is touched
  assert.equal(c1.destroyed, false);
  assert.equal(h.links.connected(PROFILE), true);
  assert.ok(!h.seen.some((a) => a.req === "linkDown"), "no linkDown for a refused link");
  await h.clock.advance(300);
  assert.ok(h.seen.some((a) => a.req === "frame"), "the first link's watch still runs");
  h.hub.closed(c1);
  const before = h.seen.length;
  await h.clock.advance(1000);
  assert.equal(h.seen.slice(before).filter((a) => a.req === "frame").length, 0, "no frame is asked after the link closed");
  assert.ok(h.seen.some((a) => a.req === "view" && a.args.sessionId === null), "the plugin forgets the watch");
  assert.equal((await h.req(c2, { op: "link", args: { profile: PROFILE } })).ok, true, "the profile is free once the old host is gone");
});

test("review 3: a frame the hub drops (a newer view replaced the watch) makes the plugin send the screen again", async () => {
  let release;
  const h = fakeHub((a) => {
    if (a.req === "view") return { intervalMs: 250 };
    if (a.req === "frame") return new Promise((r) => { release = () => r({ sessionId: "$1", cols: 1, rows: 1, text: "s" }); });
    return null;
  });
  const c = h.conn();
  await h.req(c, { op: "link", args: { profile: PROFILE } });
  await h.req(c, { op: "panel", args: { req: "view", args: { sessionId: "$1" } } });
  await h.clock.advance(250); // a beat is now waiting on the plugin
  await h.req(c, { op: "panel", args: { req: "view", args: { sessionId: "$1", visible: false } } }); // replaces the watch
  release();
  await h.clock.advance(10);
  assert.equal(c.written.length, 0, "the stale frame was dropped");
  assert.ok(h.seen.some((a) => a.req === "resend"), "and the plugin was told to send the current screen again");
});

test("review 3: resend is a request the panel may make", async () => {
  const h = fakeHub(() => ({ sent: true }));
  const c = h.conn();
  await h.req(c, { op: "link", args: { profile: PROFILE } });
  assert.equal((await h.req(c, { op: "panel", args: { req: "resend", args: {} } })).ok, true);
});
