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
const bin = path.join(tray, "bin", "minion-watch");
const manifest = JSON.parse(fs.readFileSync(path.join(tray, "..", "extension", "manifest.json"), "utf8"));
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
  await new Promise((r) => server.listen(path.join(root, "hub.sock"), r));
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
  const p = spawn(process.execPath, [bin, "host", ...args], { env: { ...process.env, IAHP_USAGE_ROOT: root }, stdio: ["pipe", "pipe", "pipe"] });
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
  const { code } = await host(s.root, ["--browser", "firefox", "/Users/x/Library/Application Support/Mozilla/NativeMessagingHosts/com.iahp.minion_watch.json", "minion-watch@iahp"], frame(page));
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
