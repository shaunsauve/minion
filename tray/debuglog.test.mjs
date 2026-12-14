import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createDebugLog, line, redact } from "./debuglog.mjs";

const at = new Date("2026-12-13T18:00:00.000Z");

test("a line: time, level, area, event, key=value; secret-looking keys redacted; long strings cut", () => {
  assert.equal(line("info", "ipc", "glance-tabs", { ms: 3, ok: true }, at), "2026-12-13T18:00:00.000Z INFO  ipc glance-tabs ms=3 ok=true\n");
  const l = line("debug", "hub", "op", { token: "abc", apiKey: "k", cookie: "c", msg: "has spaces", big: "x".repeat(400) }, at);
  assert.match(l, /token=\[redacted\] apiKey=\[redacted\] cookie=\[redacted\] msg="has spaces"/);
  assert.ok(!l.includes("abc"));
  assert.match(l, /big=x{300}…/);
  assert.deepEqual(redact({ a: 1, nested: { password: "p", ok: 2 } }), { a: 1, nested: { password: "[redacted]", ok: 2 } });
});

test("rotation: past the size limit debug.log moves to debug.1.log, then debug.2.log; at most two old files", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlog-"));
  const log = createDebugLog({ dir, maxBytes: 200, setTimer: () => 0, now: () => at });
  for (let i = 0; i < 30; i++) { log.info("t", "event", { i, pad: "y".repeat(40) }); log.flush(); }
  const files = fs.readdirSync(dir).sort();
  assert.deepEqual(files, ["debug.1.log", "debug.2.log", "debug.log"]);
  for (const f of files) assert.ok(fs.statSync(path.join(dir, f)).size <= 400, `${f} stays small`);
  assert.match(fs.readFileSync(path.join(dir, "debug.log"), "utf8"), /i=29/, "the newest line is in debug.log");
});

test("span: a .start breadcrumb, then .done with ms (or .failed with the error); errors flush at once", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlog-"));
  const log = createDebugLog({ dir, setTimer: () => 0, now: () => at });
  const s = log.span("card", "payload", { id: "20800842" });
  s.end({ ok: true });
  log.span("card", "payload", { id: "x" }).fail(new Error("boom"));
  log.error("process", "uncaughtException", { err: new Error("bad") });
  const text = fs.readFileSync(path.join(dir, "debug.log"), "utf8");
  assert.match(text, /DEBUG card payload\.start id=20800842\n.*DEBUG card payload\.done id=20800842 ok=true ms=\d+/);
  assert.match(text, /WARN  card payload\.failed id=x ms=\d+ err="Error: boom"/);
  assert.match(text, /ERROR process uncaughtException err="Error: bad"/);
});

test("a log that cannot write never throws", () => {
  const bad = { mkdirSync() { throw new Error("no"); }, statSync() { throw new Error("no"); }, appendFileSync() { throw new Error("no"); }, renameSync() {} };
  const log = createDebugLog({ dir: "/nope", fsImpl: bad, setTimer: () => 0 });
  log.error("a", "b", {});
  log.flush();
});

test("info level by default keeps start, warnings and errors; setLevel debug turns the breadcrumbs on", () => {
  const files = new Map();
  const fsImpl = { mkdirSync() {}, statSync() { throw new Error("none"); }, renameSync() {}, appendFileSync(f, t) { files.set(f, (files.get(f) ?? "") + t); } };
  const log = createDebugLog({ dir: "/d", fsImpl, level: "info", setTimer: () => 0 });
  log.debug("ipc", "x"); log.span("a", "b").end(); log.info("app", "start"); log.span("a", "c").fail(new Error("boom")); log.flush();
  const text = files.get("/d/debug.log");
  assert.ok(!/ipc x|b\.start|b\.done/.test(text), "no debug lines at info");
  assert.match(text, /app start/); assert.match(text, /c\.failed/);
  assert.equal(log.debugOn(), false);
  log.setLevel("debug"); log.debug("ipc", "y"); log.flush();
  assert.match(files.get("/d/debug.log"), /ipc y/);
});
