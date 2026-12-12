// E35.19: the Grok Bot WebSocket call, against a stub socket. No network.
import assert from "node:assert/strict";
import test from "node:test";
import { fetchGrokBot } from "./fetch-usage.mjs";

function stub(script) {
  const made = [];
  class Fake {
    constructor(url, opts) {
      this.url = url; this.opts = opts; this.sent = []; this.closed = false; made.push(this);
      queueMicrotask(() => script(this));
    }
    send(s) { this.sent.push(JSON.parse(s)); this.onsend?.(JSON.parse(s)); }
    close() { this.closed = true; }
    addEventListener(t, f) { (this.l ??= {})[t] = f; }
    emit(t, ev) { this.l?.[t]?.(ev); }
  }
  return { Fake, made };
}

test("hello then bot.usage, answer returned, socket closed, token only in the header", async () => {
  const { Fake, made } = stub((s) => {
    s.onsend = (m) => {
      if (m.kind) s.emit("message", { data: JSON.stringify({ capabilities: ["bot.usage"] }) });
      if (m.method === "bot.usage") s.emit("message", { data: JSON.stringify({ jsonrpc: "2.0", id: 1, result: { usagePercent: 4 } }) });
    };
    s.emit("open", {});
  });
  const out = await fetchGrokBot("TOK", { WebSocket: Fake, timeoutMs: 500 });
  assert.deepEqual(out, { result: { usagePercent: 4 } });
  assert.equal(made.length, 1);
  assert.equal(made[0].closed, true);
  assert.equal(made[0].url, "wss://computer-hub.grok.com/v1/tools?role=bot_client");
  assert.equal(made[0].opts.headers.Authorization, "Bearer TOK");
  assert.deepEqual(made[0].sent[0], { protocol_version: "1.0.0", kind: "bot_client" });
  assert.equal(JSON.stringify(made[0].sent).includes("TOK"), false);
});

test("a timeout is an error and the socket is closed", async () => {
  const { Fake, made } = stub((s) => s.emit("open", {}));
  const out = await fetchGrokBot("TOK", { WebSocket: Fake, timeoutMs: 30 });
  assert.ok(out.error);
  assert.equal(made[0].closed, true);
});

test("a 4xxx close is an error and a throwing constructor is an error", async () => {
  const { Fake, made } = stub((s) => s.emit("close", { code: 4401 }));
  const out = await fetchGrokBot("TOK", { WebSocket: Fake, timeoutMs: 500 });
  assert.ok(out.error);
  assert.equal(made[0].closed, true);
  const boom = await fetchGrokBot("TOK", { WebSocket: class { constructor() { throw new Error("no"); } }, timeoutMs: 500 });
  assert.ok(boom.error);
});
