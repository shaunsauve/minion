// E39 slice C, spec (e): the native messaging host, launched as a browser would launch it, relaying to a stub socket.
// The stub stands in for the app: what it leaves unproven is the running app's own validation of the same frame.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const tray = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const bin = path.join(tray, "bin", "minion");
const manifest = JSON.parse(fs.readFileSync(path.join(tray, "..", "extension", "apps", "chromium", "manifest.json"), "utf8"));
const gecko = JSON.parse(fs.readFileSync(path.join(tray, "..", "extension", "apps", "firefox", "manifest.json"), "utf8")).browser_specific_settings.gecko.id;
// The Chromium id, derived here independently of host.mjs: first 32 hex of SHA-256(DER public key), 0-f -> a-p.
const ID = [...crypto.createHash("sha256").update(Buffer.from(manifest.key, "base64")).digest("hex").slice(0, 32)]
  .map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
const ORIGIN = `chrome-extension://${ID}/`;

async function stub() {
  const root = fs.realpathSync(fs.mkdtempSync("/tmp/mwx-"));
  const got = [];
  const server = net.createServer((c) => {
    let buf = "";
    c.on("data", (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const req = JSON.parse(buf.slice(0, i));
        buf = buf.slice(i + 1);
        got.push(req);
        c.write(JSON.stringify({ id: req.id, ok: true, result: { id: "01STUBSTUBSTUBSTUBSTUBSTUB" } }) + "\n");
      }
    });
  });
  await new Promise((r) => server.listen(hubAddress(root), r));
  server.unref(); // a failed assertion must fail the file, not hang it on an open listener
  return { root, got, close: () => new Promise((r) => server.close(r)) };
}

const frame = (obj) => { const b = Buffer.from(JSON.stringify(obj)); const h = Buffer.alloc(4); h.writeUInt32LE(b.length); return Buffer.concat([h, b]); };
function unframe(buf) {
  const out = [];
  while (buf.length >= 4) { const n = buf.readUInt32LE(0); if (buf.length < 4 + n) break; out.push(JSON.parse(buf.subarray(4, 4 + n))); buf = buf.subarray(4 + n); }
  return out;
}

function host(root, args, input, { end = true } = {}) {
  const p = spawn(process.execPath, [bin, "host", ...args], { env: { ...process.env, MINION_DATA_DIR: root }, stdio: ["pipe", "pipe", "pipe"] });
  const out = [];
  p.stdout.on("data", (d) => out.push(d));
  p.stdin.on("error", () => {});
  p.stdin.write(input);
  if (end) p.stdin.end();
  return new Promise((resolve) => {
    const kill = setTimeout(() => p.kill(), 5000);
    p.on("close", (code) => { clearTimeout(kill); resolve({ code, replies: unframe(Buffer.concat(out)) }); });
  });
}

const page = { id: 1, kind: "page", subj: "web:developer.chrome.com", p: { url: "https://developer.chrome.com/docs", title: "Docs" } };

test("a frame from the listed Chromium origin reaches the socket as ext:chrome, set by --browser, not the message (spec (e))", async () => {
  const s = await stub();
  const { code, replies } = await host(s.root, ["--browser", "chrome", ORIGIN], frame({ ...page, src: "mcp:claude" }));
  assert.equal(code, 0);
  assert.equal(s.got.length, 1);
  assert.equal(s.got[0].op, "write");
  assert.equal(s.got[0].src, "ext:chrome");
  assert.equal(s.got[0].args.kind, "page");
  assert.equal(s.got[0].args.src, undefined, "a src in the message is not passed on");
  assert.deepEqual(replies, [{ id: 1, ok: true, result: { id: "01STUBSTUBSTUBSTUBSTUBSTUB" } }]);
  await s.close();
});

test("Firefox: argv[1] is the manifest path and argv[2] the add-on id; it relays as ext:firefox (spec (e))", async () => {
  const s = await stub();
  const { code } = await host(s.root, ["--browser", "firefox", "/Users/x/Library/Application Support/Mozilla/NativeMessagingHosts/com.snowcreeksoftware.minion.json", gecko], frame(page));
  assert.equal(code, 0);
  assert.deepEqual(s.got.map((g) => g.src), ["ext:firefox"]);
  await s.close();
});

test("an unlisted origin or id writes nothing and exits non-zero; so does a 2 MB frame, without reading it whole (spec (e))", async () => {
  const s = await stub();
  for (const args of [["--browser", "chrome", "chrome-extension://abcdefghijklmnopabcdefghijklmnop/"], ["--browser", "firefox", "/x.json", "evil@example"], ["--browser", "chrome"], ["--browser", "netscape", ORIGIN]]) {
    const { code } = await host(s.root, args, frame(page));
    assert.notEqual(code, 0, args.join(" "));
  }
  const big = Buffer.alloc(4); big.writeUInt32LE(2 * 1024 * 1024);
  const t0 = Date.now();
  const { code } = await host(s.root, ["--browser", "chrome", ORIGIN], Buffer.concat([big, Buffer.from("{\"kind\":")]), { end: false });
  assert.notEqual(code, 0);
  assert.ok(Date.now() - t0 < 4000, "it did not wait for the rest of the frame");
  assert.equal(s.got.length, 0);
  await s.close();
});

test("with no app listening, the host answers the frame with the not-running sentence", async () => {
  const root = fs.realpathSync(fs.mkdtempSync("/tmp/mwx-"));
  const { replies } = await host(root, ["--browser", "chrome", ORIGIN], frame(page));
  assert.equal(replies[0].ok, false);
  assert.match(replies[0].error, /not running/);
});

// ---- E50 (BR9): the standing link, with a fake extension on both pipes and the real hub on a real socket ----
import { PassThrough } from "node:stream";
import { callers, LINK_RETRY_MS, runHost } from "./host.mjs";
import { createRecords } from "./records.mjs";
import { askHub, claimHub } from "./socket.mjs";
import { createBrowserLinks, createHub, createOpTable } from "./server.mjs";
import { hubAddress } from "../platform.mjs";

test("BR9: a port that says hello gets a link; an open from the hub reaches the extension, its answer reaches the hub caller, and a record on the same port still relays", async () => {
  const root = fs.realpathSync(fs.mkdtempSync("/tmp/mwl-"));
  process.env.MINION_DATA_DIR = root;
  const links = createBrowserLinks();
  const ops = createOpTable({ call: async (_plugin, _name, args) => ({ ...(await links.open(args.profile, args.url)), label: "Work" }) });
  ops.register("browser_open", "browser");
  const records = createRecords({ dir: path.join(root, "hub") });
  const hub = createHub({ records, live: { windows: () => ({}), checkedAt: () => null, notBefore: () => null }, ops, links });
  const sock = hubAddress(root);
  let claim = await claimHub(sock, hub.handle, { onClose: hub.closed });

  const input = new PassThrough();
  const output = new PassThrough();
  const frames = [];
  let raw = Buffer.alloc(0);
  const waiters = [];
  output.on("data", (d) => { raw = Buffer.concat([raw, d]); while (raw.length >= 4 && raw.length >= 4 + raw.readUInt32LE(0)) { const n = raw.readUInt32LE(0); frames.push(JSON.parse(raw.subarray(4, 4 + n))); raw = raw.subarray(4 + n); } waiters.splice(0).forEach((w) => w()); });
  const nextFrame = async () => { while (!frames.length) await new Promise((r) => waiters.push(r)); return frames.shift(); };
  const until = async (fn) => { for (let i = 0; i < 200 && !fn(); i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(fn(), "condition"); };

  const timers = [];
  const exit = runHost({
    args: ["--browser", "chrome", callers().origin], input, output, log: () => {},
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimer: () => {},
  });
  const PROFILE = "k".repeat(26);

  // a hello with a bad id is answered not-ok and links nothing
  input.write(frame({ op: "hello", id: 1, installId: "short" }));
  assert.deepEqual(await nextFrame(), { id: 1, ok: false });
  assert.equal(links.connected("short"), false);

  input.write(frame({ op: "hello", id: 2, installId: PROFILE }));
  assert.deepEqual(await nextFrame(), { id: 2, ok: true, v: 1 });
  await until(() => links.connected(PROFILE));

  const asking = askHub(sock, { op: "browser_open", args: { profile: PROFILE, url: "https://claude.ai/new" }, src: "mcp:claude" });
  const down = await nextFrame();
  assert.equal(down.op, "open");
  assert.equal(down.url, "https://claude.ai/new");
  assert.deepEqual(Object.keys(down).sort(), ["op", "reqId", "url"]);
  input.write(frame({ reqId: down.reqId, ok: true, tabId: 11, windowId: 4 }));
  assert.deepEqual((await asking).p, { tabId: 11, windowId: 4, label: "Work" });

  // the per-message record relay is unchanged on this same port
  input.write(frame({ id: 3, kind: "page", subj: "web:developer.chrome.com", p: { url: "https://developer.chrome.com/docs", title: "Docs" } }));
  const rec = await nextFrame();
  assert.equal(rec.id, 3);
  assert.equal(rec.ok, true, JSON.stringify(rec));

  // the app goes away: the link is retried 1 s, 5 s, 30 s, then every 60 s, and picked up again when the app returns
  await claim.close();
  await until(() => timers.length === 1);
  assert.equal(links.connected(PROFILE), false);
  const fire = async (n) => { const t = timers[n - 1]; t.fn(); await until(() => timers.length === n + 1 || t.done); };
  for (let n = 1; n <= 4; n++) await fire(n); // each attempt finds no app and schedules the next
  assert.deepEqual(timers.map((t) => t.ms), [...LINK_RETRY_MS, 60000], "1 s, 5 s, 30 s, 60 s, 60 s");
  claim = await claimHub(sock, hub.handle, { onClose: hub.closed });
  timers.at(-1).fn();
  await until(() => links.connected(PROFILE));
  const again = askHub(sock, { op: "browser_open", args: { profile: PROFILE, url: "https://claude.ai/" }, src: "mcp:claude" });
  const down2 = await nextFrame();
  input.write(frame({ reqId: down2.reqId, ok: false }));
  await assert.rejects(again, /could not open/);

  input.end();
  assert.equal(await exit, 0);
  await claim.close();
});

// ---- E80 S3a (docs/specs/agent-proxy.md "Where the code differs", A358): the tool call goes down, its answer comes back up at up to 1 MB ----
test("E80 S3a: a tool call and a log line go down with known fields only; a 1 MB tool answer goes up to the hub; a 65 KB record and a 2 MB frame are still refused", async () => {
  const root = fs.realpathSync(fs.mkdtempSync("/tmp/mwt-"));
  process.env.MINION_DATA_DIR = root;
  const upLines = [];
  let linkConn = null;
  const server = net.createServer((c) => {
    linkConn = c;
    let buf = "";
    c.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const req = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); upLines.push(req); if (req.op === "link") c.write(JSON.stringify({ id: req.id, ok: true, result: { linked: true } }) + "\n"); } });
  });
  await new Promise((r) => server.listen(path.join(root, "hub.sock"), r));
  const input = new PassThrough(), output = new PassThrough();
  const frames = [];
  let raw = Buffer.alloc(0);
  const waiters = [];
  output.on("data", (d) => { raw = Buffer.concat([raw, d]); while (raw.length >= 4 && raw.length >= 4 + raw.readUInt32LE(0)) { const n = raw.readUInt32LE(0); frames.push(JSON.parse(raw.subarray(4, 4 + n))); raw = raw.subarray(4 + n); } waiters.splice(0).forEach((w) => w()); });
  const next = async () => { while (!frames.length) await new Promise((r) => waiters.push(r)); return frames.shift(); };
  const until = async (fn) => { for (let i = 0; i < 300 && !fn(); i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(fn(), "condition"); };
  const exit = runHost({ args: ["--browser", "chrome", callers().origin], input, output, log: () => {} });
  input.write(frame({ op: "hello", id: 1, installId: "k".repeat(26) }));
  assert.deepEqual(await next(), { id: 1, ok: true, v: 1 });
  await until(() => linkConn && upLines.some((l) => l.op === "link"));

  linkConn.write(JSON.stringify({ op: "tool", reqId: "r1", grantId: "g1", tool: "tabs", args: { tabId: 2 }, cookies: "x" }) + "\n");
  assert.deepEqual(await next(), { op: "tool", reqId: "r1", grantId: "g1", tool: "tabs", args: { tabId: 2 } });
  linkConn.write(JSON.stringify({ op: "log", grantId: "g1", tool: "click", ok: false, note: "Too many calls; wait a moment.", t: 5, x: 1 }) + "\n");
  assert.deepEqual(await next(), { op: "log", grantId: "g1", tool: "click", ok: false, note: "Too many calls; wait a moment.", t: 5 });
  linkConn.write(JSON.stringify({ op: "grantEnded", grantId: "g1", reason: "stop", more: 1 }) + "\n");
  assert.deepEqual(await next(), { op: "grantEnded", grantId: "g1", reason: "stop" });
  linkConn.write(JSON.stringify({ op: "tool", reqId: 5, grantId: "g1", tool: "tabs", args: {} }) + "\n");
  linkConn.write(JSON.stringify({ op: "tool", reqId: "r2", grantId: "g1", tool: "tabs", args: [] }) + "\n");
  linkConn.write(JSON.stringify({ op: "grantEnded", grantId: "g2", reason: "stop" }) + "\n");
  assert.deepEqual(await next(), { op: "grantEnded", grantId: "g2", reason: "stop" }, "the two malformed tool frames were dropped, not passed");

  // up: a ~1 MB answer is accepted whole; only its known fields continue
  const big = "x".repeat(1_000_000);
  input.write(frame({ reqId: "r1", ok: true, result: { page: { text: big } }, cookies: "no" }));
  await until(() => upLines.some((l) => l.reqId === "r1"));
  const up = upLines.find((l) => l.reqId === "r1");
  assert.deepEqual(Object.keys(up).sort(), ["ok", "reqId", "result"]);
  assert.equal(up.result.page.text.length, 1_000_000);
  input.write(frame({ reqId: "r3", ok: false, error: "That tab is not in the window you were given." }));
  await until(() => upLines.some((l) => l.reqId === "r3"));
  assert.deepEqual(upLines.find((l) => l.reqId === "r3"), { reqId: "r3", ok: false, error: "That tab is not in the window you were given." });
  // an open's answer keeps its shape
  input.write(frame({ reqId: "r4", ok: true, tabId: 1, windowId: 2 }));
  await until(() => upLines.some((l) => l.reqId === "r4"));
  assert.deepEqual(upLines.find((l) => l.reqId === "r4"), { reqId: "r4", ok: true, tabId: 1, windowId: 2 });

  // a record over 64 KB is refused though the same size as an answer is not
  input.write(frame({ kind: "note", p: { text: "y".repeat(65 * 1024) } }));
  const refused = await next();
  assert.equal(refused.ok, false);
  assert.match(refused.error, /64 KB/);
  assert.equal(await exit, 1);
  await new Promise((r) => server.close(r));
  assert.ok(!upLines.some((l) => l.op === "write"), "the oversized record reached nothing");
});

test("E80 S3a: a 2 MB frame is refused without being read; an answer just over 1 MB is too", async () => {
  const s = await stub();
  const big = Buffer.alloc(4); big.writeUInt32LE(1024 * 1024 + 64 * 1024 + 1);
  const t0 = Date.now();
  const { code } = await host(s.root, ["--browser", "chrome", ORIGIN], Buffer.concat([big, Buffer.from("{\"reqId\":")]), { end: false });
  assert.notEqual(code, 0);
  assert.ok(Date.now() - t0 < 4000, "refused at the header");
  await s.close();
});

// T-HUB-VERSION (docs/specs/minion-hub.md V1-V6): the host checks the wire version before it relays or links.
const NEWER = "This extension is newer than Minion. Update Minion, then try again.";
const OLDER = "This extension is older than Minion. Update the extension, then try again.";
test("T-HUB-VERSION: hello answers with v; a newer frame gets the sentence and writes nothing; no v counts as 1; a v that is not whole is refused", async () => {
  const s = await stub();
  const args = ["--browser", "chrome", ORIGIN];
  const hello = await host(s.root, args, frame({ op: "hello", v: 1, id: 7, installId: "00000000000000000000000000" }));
  assert.equal(hello.replies.length, 1);
  assert.deepEqual(hello.replies[0], { id: 7, ok: true, v: 1 });
  await new Promise((r) => setTimeout(r, 100));
  s.got.length = 0;

  const newer = await host(s.root, args, frame({ ...page, v: 2 }));
  assert.deepEqual(newer.replies, [{ id: 1, ok: false, error: NEWER }]);
  const frac = await host(s.root, args, frame({ ...page, v: 1.5 }));
  assert.deepEqual(frac.replies, [{ id: 1, ok: false, error: "Refused: v is a whole number." }]);
  const text = await host(s.root, args, frame({ ...page, v: "1" }));
  assert.equal(text.replies[0].error, "Refused: v is a whole number.");
  assert.equal(s.got.length, 0, "a refused frame writes nothing to the socket");

  const old = await host(s.root, args, frame(page)); // no v: counts as 1
  assert.equal(old.replies[0].ok, true);
  const one = await host(s.root, args, frame({ ...page, v: 1 }));
  assert.equal(one.replies[0].ok, true);
  assert.equal(s.got.length, 2);

  const newHello = await host(s.root, args, frame({ op: "hello", v: 2, id: 8, installId: "00000000000000000000000000" }));
  assert.deepEqual(newHello.replies, [{ id: 8, ok: false, v: 1, error: NEWER }]);
  await s.close();
});

test("T-HUB-VERSION: with MIN_WIRE at 2 a frame with no v, or v 1, gets the older sentence and a hello opens no link", async () => {
  const s = await stub();
  const { PassThrough } = await import("node:stream");
  const { runHost } = await import("./host.mjs");
  const before = process.env.MINION_DATA_DIR;
  process.env.MINION_DATA_DIR = s.root;
  try {
    const input = new PassThrough();
    const output = new PassThrough();
    const out = [];
    output.on("data", (d) => out.push(d));
    const connects = [];
    const done = runHost({ args: ["--browser", "chrome", ORIGIN], input, output, log: () => {}, minWire: 2, connect: (a) => { connects.push(a); return net.connect(a); } });
    input.write(Buffer.concat([frame(page), frame({ ...page, id: 2, v: 1 }), frame({ ...page, id: 3, v: 2 }), frame({ op: "hello", id: 4, installId: "00000000000000000000000000" })]));
    input.end();
    await done;
    const replies = unframe(Buffer.concat(out));
    assert.equal(replies.find((r) => r.id === 1).error, OLDER);
    assert.equal(replies.find((r) => r.id === 2).error, OLDER);
    assert.equal(replies.find((r) => r.id === 3).error, NEWER, "v 2 is above this app's WIRE of 1");
    assert.equal(replies.find((r) => r.id === 4).ok, false);
    assert.equal(replies.find((r) => r.id === 4).error, OLDER);
    assert.equal(connects.length, 0, "a refused hello opens no link");
  } finally {
    if (before === undefined) delete process.env.MINION_DATA_DIR; else process.env.MINION_DATA_DIR = before;
  }
  assert.equal(s.got.length, 0, "nothing was relayed");
  await s.close();
});

// NO-FOLD: contract. T-EXT-EASY H16: the allow list is the unpacked id plus the store id when one exists; a null store id adds nothing.
test("T-EXT-EASY H16: with a store id the store origin is relayed and the manifest lists two origins; with null it lists one", async () => {
  const STORE = "abcdefghijklmnopabcdefghijklmnop";
  const s = await stub();
  const { PassThrough } = await import("node:stream");
  const { runHost } = await import("./host.mjs");
  const { hostManifest } = await import("./register.mjs");
  const before = process.env.MINION_DATA_DIR;
  process.env.MINION_DATA_DIR = s.root;
  try {
    const run = (origin, storeId) => {
      const input = new PassThrough(), output = new PassThrough();
      const done = runHost({ args: ["--browser", "chrome", origin], input, output, log: () => {}, storeId });
      input.end(frame(page));
      return done;
    };
    assert.equal(await run(`chrome-extension://${STORE}/`, STORE), 0);
    assert.equal(s.got.length, 1, "the store origin's frame reached the socket");
    assert.equal(await run(`chrome-extension://${STORE}/`, null), 1, "with no store id the same origin is refused");
    assert.equal(s.got.length, 1);
  } finally {
    if (before === undefined) delete process.env.MINION_DATA_DIR; else process.env.MINION_DATA_DIR = before;
  }
  assert.deepEqual(hostManifest("chrome", "/w", { storeId: STORE }).allowed_origins, [ORIGIN, `chrome-extension://${STORE}/`]);
  assert.deepEqual(hostManifest("chrome", "/w", { storeId: null }).allowed_origins, [ORIGIN]);
  await s.close();
});
