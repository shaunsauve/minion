// E39 slice B: the app side of the hub over a real unix socket (spec scenarios (b), (d), the "kind usage over mcp" part of (c),
// and "two copies of the app"). Short /tmp roots: macOS caps a socket path at 104 bytes.
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { makeFixture } from "./fixture.mjs";
import { createRecords } from "./records.mjs";
import { createHub } from "./server.mjs";
import { askHub, claimHub } from "./socket.mjs";

const short = () => fs.realpathSync(fs.mkdtempSync("/tmp/mwh-"));

async function boot() {
  const fx = makeFixture({ short: true });
  process.env.IAHP_USAGE_ROOT = fx.root;
  const dir = path.join(fx.root, "hub");
  const live = {
    windows: () => ({ a1: { "5h": [70, "2026-12-07T15:00:00Z"] } }),
    checkedAt: (id) => (id === "a1" ? Date.parse("2026-12-07T11:59:00Z") : null),
    notBefore: () => null,
  };
  const hub = createHub({ records: createRecords({ dir }), live, env: { CLAUDE_CONFIG_DIR: fx.claudeDir } });
  const sock = path.join(fx.root, "hub.sock");
  const claim = await claimHub(sock, hub.handle);
  return { fx, dir, sock, claim, hub };
}

test("socket is 0600; usage is live from the held answers; note then records round-trips wrapped (spec (b))", async () => {
  const { sock, claim, dir } = await boot();
  assert.equal(claim.role, "primary");
  assert.equal(fs.statSync(sock).mode & 0o777, 0o600);

  const usage = await askHub(sock, { op: "usage", args: {}, src: "mcp:claude" });
  assert.equal(usage.live, true);
  assert.equal(usage.accounts.find((a) => a.id === "a1").windows.find((w) => w.key === "5h").left, 30, "the held answer, not the disk line (12 left)");
  assert.equal(usage.accounts.find((a) => a.id === "a1").checkedAt, "2026-12-07T11:59:00.000Z");

  const w = await askHub(sock, { op: "write", args: { kind: "note", subj: "topic:x", p: { text: "hi" } }, src: "mcp:claude" });
  assert.match(w.id, /^[0-9A-Z]{26}$/);
  const r = await askHub(sock, { op: "records", args: { kind: "note" }, src: "mcp:claude" });
  assert.equal(r.live, true);
  assert.equal(r.records.length, 1);
  assert.equal(r.records[0].untrusted, true);
  assert.equal(r.records[0].p.text, "hi");
  assert.ok(fs.readdirSync(dir).some((f) => /^records-\d{4}-\d{2}\.jsonl$/.test(f)));
  await claim.close();
  assert.equal(fs.existsSync(sock), false, "close unlinks the socket");
});

test("refusals arrive as errors: kind usage over the mcp door, a cookie key, an unknown op, a bad line (spec (c) part, (d))", async () => {
  const { sock, claim } = await boot();
  await assert.rejects(askHub(sock, { op: "write", args: { kind: "usage", subj: "web:grok.com", p: { windows: { chat: [1, "2026-12-08T00:00:00Z"] } } }, src: "mcp:claude" }), /kind/);
  await assert.rejects(askHub(sock, { op: "write", args: { kind: "event", subj: "t", p: { name: "e", data: { cookie: "x" } } }, src: "mcp:claude" }), /secret|credential/i);
  await assert.rejects(askHub(sock, { op: "rm -rf", args: {}, src: "mcp:claude" }), /unknown/);
  await assert.rejects(askHub(sock, { op: "usage", args: {}, src: "nobody" }), /source/);
  // a malformed line gets an error line back and the connection keeps serving
  const conn = net.connect(sock);
  const got = [];
  conn.on("data", (d) => got.push(...String(d).split("\n").filter(Boolean).map((l) => JSON.parse(l))));
  conn.write("not json\n" + JSON.stringify({ id: 7, op: "usage", args: {}, src: "mcp:x" }) + "\n");
  await new Promise((r) => setTimeout(r, 200));
  conn.destroy();
  assert.equal(got[0].ok, false);
  assert.equal(got.find((g) => g.id === 7).ok, true);
  await claim.close();
});

test("two copies: a second claim finds the socket answering and runs without the hub; a stale socket is taken over", async () => {
  const { sock, claim, hub } = await boot();
  const second = await claimHub(sock, hub.handle);
  assert.equal(second.role, "second");
  assert.equal(fs.existsSync(sock), true, "the second copy does not unlink the first's socket");
  await claim.close();
  // a stale file nobody listens on
  fs.writeFileSync(sock, "");
  const third = await claimHub(sock, hub.handle);
  assert.equal(third.role, "primary");
  await third.close();
});

test("a socket path over 104 bytes is refused with a clear message", async () => {
  const long = path.join(short(), "x".repeat(100), "hub.sock");
  await assert.rejects(claimHub(long, async () => ({})), /104/);
});

test("askHub on a dead socket says it is unreachable", async () => {
  await assert.rejects(askHub(path.join(short(), "none.sock"), { op: "usage", args: {}, src: "mcp:x" }), (e) => e.unreachable === true);
});
