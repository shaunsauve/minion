// E39 slice B: H4-H7 and H12's file shape, against a temp dir and a settable clock (spec test (d), part of (c)).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createRecords, queryRecords } from "./records.mjs";

const T0 = Date.parse("2026-12-07T12:00:00Z");
function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mw-rec-"));
  const clock = { t: T0 };
  return { dir, clock, rec: createRecords({ dir, now: () => clock.t }) };
}
const refused = (fn, re) => assert.throws(fn, (e) => e.refusal === true && re.test(e.message));
const note = (text, extra = {}) => ({ kind: "note", subj: "topic:x", p: { text }, ...extra });
const lines = (file) => fs.readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));

test("a note and an event from mcp are stamped, given a ULID, appended 0600, and read back wrapped (H4, H6, H8)", () => {
  const { dir, rec } = setup();
  const a = rec.write("mcp:claude", note("hello", { at: "2026-12-07T11:30:00Z" }));
  const b = rec.write("mcp:claude", { kind: "event", subj: "repo:abc", p: { name: "deploy", data: { n: 3, ok: true, who: "me" } } });
  assert.match(a.id, /^[0-9A-HJKMNP-TV-Z]{26}$/);
  assert.notEqual(a.id, b.id);
  const file = path.join(dir, "records-2026-12.jsonl");
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  const stored = lines(file);
  assert.equal(stored.length, 2);
  assert.equal(stored[0].t, "2026-12-07T12:00:00.000Z", "t is the app's clock");
  assert.equal(stored[0].at, "2026-12-07T11:30:00.000Z", "the caller's at is kept");
  assert.equal(stored[0].src, "mcp:claude");
  const got = rec.query({});
  assert.equal(got.length, 2);
  assert.deepEqual(Object.keys(got[0]).sort(), ["kind", "p", "src", "subj", "t", "untrusted"]);
  assert.equal(got[0].untrusted, true);
  assert.equal(got[0].kind, "event", "newest first");
  assert.deepEqual(rec.query({ kind: "note" }).map((r) => r.p.text), ["hello"]);
  assert.equal(rec.query({ subject: "repo:abc" }).length, 1);
  assert.equal(rec.query({ since: "2026-12-07T12:00:01Z" }).length, 0);
  assert.equal(rec.query({ limit: 1 }).length, 1);
  assert.equal(queryRecords(dir, { kind: "note" }, T0).length, 1, "the disk read the relay falls back on");
});

test("the allow list: usage, page, tabs and unknown kinds are refused from mcp (H4)", () => {
  const { dir, rec } = setup();
  for (const kind of ["usage", "page", "tabs", "bogus"]) {
    refused(() => rec.write("mcp:claude", { kind, subj: "web:grok.com", p: { windows: { chat: [10, "2026-12-08T00:00:00Z"] } } }), /kind/);
  }
  refused(() => rec.write("ext:chrome", note("x")), /kind/, "note is an mcp kind only, for now");
  refused(() => rec.write("who:ever", note("x")), /source/);
  assert.equal(fs.existsSync(dir) && fs.readdirSync(dir).length, 0, "a refusal writes nothing");
});

test("size and shape: 2,000 characters, 4 KB, subject charset, event data (H5)", () => {
  const { dir, rec } = setup();
  rec.write("mcp:a", note("x".repeat(2000)));
  refused(() => rec.write("mcp:a", note("x".repeat(2001))), /2,?000/);
  refused(() => rec.write("mcp:a", { kind: "event", subj: "t", p: { name: "e", data: Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`k${i}`, 1])) } }), /20/);
  refused(() => rec.write("mcp:a", { kind: "event", subj: "t", p: { name: "e", data: { nested: { a: 1 } } } }), /flat|string, number or boolean/);
  const wide = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`k${i}`, "y".repeat(300)]));
  refused(() => rec.write("mcp:a", { kind: "event", subj: "t", p: { name: "e", data: wide } }), /4 ?KB/);
  refused(() => rec.write("mcp:a", note("x", { subj: "Has Spaces" })), /subject/);
  refused(() => rec.write("mcp:a", note("x", { subj: "a".repeat(121) })), /subject/);
  refused(() => rec.write("mcp:a", note("")), /text/);
  assert.equal(lines(path.join(dir, "records-2026-12.jsonl")).length, 1);
});

test("at is kept only inside [t - 1 h, t] (H6)", () => {
  const { rec } = setup();
  rec.write("mcp:a", note("ok", { at: "2026-12-07T11:00:00Z" }));
  rec.write("mcp:a", note("ok", { at: "2026-12-07T12:00:00Z" }));
  refused(() => rec.write("mcp:a", note("old", { at: "2026-12-07T10:59:59Z" })), /at/);
  refused(() => rec.write("mcp:a", note("future", { at: "2026-12-07T12:00:01Z" })), /at/);
  refused(() => rec.write("mcp:a", note("junk", { at: "yesterday" })), /at/);
});

test("secrets: a credential-shaped key or a JWT-shaped value is refused anywhere in the record (H7, spec (d))", () => {
  const { dir, rec } = setup();
  for (const key of ["cookie", "Authorization", "api_key", "sessionId", "myToken", "password", "client_secret", "bearer"]) {
    refused(() => rec.write("mcp:a", { kind: "event", subj: "t", p: { name: "e", data: { [key]: "v" } } }), /secret|credential/i);
  }
  const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.c2lnbmF0dXJl";
  refused(() => rec.write("mcp:a", note(`here: ${jwt}`)), /secret|credential/i);
  refused(() => rec.write("mcp:a", { kind: "event", subj: "t", p: { name: "e", data: { v: jwt } } }), /secret|credential/i);
  rec.write("mcp:a", note("an ordinary note about eyJ and tokens in prose"));
  assert.equal(lines(path.join(dir, "records-2026-12.jsonl")).length, 1);
});

test("rate limits per source: 60 a minute, 5,000 a day; others are unaffected (H5)", () => {
  const { rec, clock } = setup();
  for (let i = 0; i < 60; i++) rec.write("mcp:loop", note(`n${i}`));
  refused(() => rec.write("mcp:loop", note("61st")), /rate|too many/i);
  rec.write("mcp:other", note("fine"));
  clock.t += 60_000;
  rec.write("mcp:loop", note("next minute"));
  // fill the day at 50 a minute, 100 minutes: the 5,001st is refused even in a fresh minute
  let sent = 61;
  while (sent < 5000) { clock.t += 60_000; const n = Math.min(50, 5000 - sent); for (let i = 0; i < n; i++) rec.write("mcp:loop", note("d")); sent += n; }
  clock.t += 60_000;
  refused(() => rec.write("mcp:loop", note("over the day")), /rate|too many|day/i);
  clock.t = Date.parse("2026-12-08T00:01:00Z");
  rec.write("mcp:loop", note("a new day"));
});
