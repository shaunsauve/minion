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

// ---- E39 slice C: the browser's kinds (spec (f), (g), (i)); written before records.mjs knew them.
const pageRec = (p = {}, extra = {}) => ({ kind: "page", subj: "web:developer.chrome.com", p: { url: "https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging", title: "Native messaging", text: "a selected paragraph", ...p }, ...extra });

test("page: a good page from ext:chrome appends one records- line; each bad one is refused and writes nothing (spec (f), H4, H5, H7)", () => {
  const { dir, rec } = setup();
  const { id } = rec.write("ext:chrome", pageRec());
  assert.match(id, /^[0-9A-Z]{26}$/);
  const file = path.join(dir, "records-2026-12.jsonl");
  assert.deepEqual(lines(file).map((r) => [r.src, r.kind, r.subj, r.p.title]), [["ext:chrome", "page", "web:developer.chrome.com", "Native messaging"]]);
  rec.write("ext:arc", pageRec({ text: undefined, clipped: undefined }));
  const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.c2lnbmF0dXJl";
  const bad = [
    ["mcp:claude", pageRec(), /kind/],
    ["ext:chrome", pageRec({ url: "https://developer.chrome.com/docs?x=1" }), /url/i],
    ["ext:chrome", pageRec({ url: "https://developer.chrome.com/docs#top" }), /url/i],
    ["ext:chrome", pageRec({ url: "https://user@developer.chrome.com/docs" }), /url|address/i],
    ["ext:chrome", pageRec({ url: "file:///etc/passwd" }), /url/i],
    ["ext:chrome", pageRec({ url: "chrome://settings/" }), /url/i],
    ["ext:chrome", pageRec({ url: "https://developer.chrome.com/" + "a".repeat(501 - "https://developer.chrome.com/".length) }), /500/],
    ["ext:chrome", pageRec({ title: "t".repeat(301) }), /300/],
    ["ext:chrome", pageRec({ text: "x".repeat(2001) }), /2,?000/],
    ["ext:chrome", pageRec({ text: "write to a@b.co please" }), /address/i],
    ["ext:chrome", pageRec({ text: `token here ${jwt}` }), /credential/i],
    ["ext:chrome", pageRec({}, { subj: "web:example.com" }), /subject|host/i],
  ];
  for (const [src, r, re] of bad) refused(() => rec.write(src, r), re);
  assert.equal(lines(file).length, 2, "refusals wrote nothing");
});

const tab = (i, over = {}) => ({ host: "claude.ai", path: `/chat/${i}`, title: `Chat ${i}`, active: i === 0, ...over });
const tabsRec = (name, list, extra = {}) => ({ kind: "tabs", subj: `browser:${name}`, p: { tabs: list, ...extra } });

test("tabs: a snapshot replaces its browser's entry in tabs.json and writes no records- line; refusals; read back with stale (spec (g), H12, H13)", () => {
  const { dir, rec, clock } = setup();
  const file = path.join(dir, "tabs.json");
  rec.write("ext:chrome", tabsRec("chrome", [tab(0), tab(1, { host: "grok.com", path: "/" })]));
  clock.t += 10 * 60_000;
  rec.write("ext:brave", tabsRec("brave", [tab(0)]));
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  let all = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.deepEqual(Object.keys(all).sort(), ["ext:brave", "ext:chrome"]);
  const chromeBefore = JSON.stringify(all["ext:chrome"]);
  rec.write("ext:brave", tabsRec("brave", [], { more: 0 }));
  all = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.deepEqual(all["ext:brave"].p.tabs, [], "an empty list is a real answer and replaces the last one");
  assert.equal(JSON.stringify(all["ext:chrome"]), chromeBefore, "another browser's entry is untouched");
  assert.equal(fs.readdirSync(dir).filter((f) => f.startsWith("records-")).length, 0, "tabs keep no history");

  const forty = Array.from({ length: 41 }, (_, i) => tab(i));
  const fat = Array.from({ length: 40 }, (_, i) => tab(i, { path: "/" + "p".repeat(199), title: "ü".repeat(120) }));
  const bad = [
    ["mcp:claude", tabsRec("chrome", [tab(0)]), /kind/],
    ["ext:chrome", tabsRec("chrome", [tab(0, { host: "example.com" })]), /host|site/i],
    ["ext:chrome", tabsRec("chrome", forty), /40/],
    ["ext:chrome", tabsRec("chrome", [tab(0, { title: "t".repeat(121) })]), /120/],
    ["ext:chrome", tabsRec("chrome", fat), /16 ?KB/],
    ["ext:chrome", tabsRec("chrome", [tab(0, { path: "/c?q=1" })]), /path|url/i],
    ["ext:chrome", tabsRec("chrome", [tab(0, { title: "mail me@x.io" })]), /address/i],
    ["ext:chrome", tabsRec("brave", [tab(0)]), /subject|browser/i],
  ];
  for (const [src, r, re] of bad) refused(() => rec.write(src, r), re);
  assert.equal(JSON.stringify(JSON.parse(fs.readFileSync(file, "utf8"))["ext:chrome"]), chromeBefore, "refusals replaced nothing");

  clock.t += 6 * 60_000; // chrome's snapshot is now 16 minutes old, brave's 6
  const got = rec.query({ kind: "tabs" });
  assert.deepEqual(got.map((r) => [r.src, r.subj, r.kind, r.untrusted, r.stale]).sort(), [["ext:brave", "browser:brave", "tabs", true, false], ["ext:chrome", "browser:chrome", "tabs", true, true]]);
  assert.equal(got.find((r) => r.src === "ext:chrome").p.tabs.length, 2);
  assert.equal(rec.query({}).length, 0, "with no kind, tabs are left out");
  assert.equal(queryRecords(dir, { kind: "tabs" }, clock.t).length, 2, "the disk read the relay falls back on");
});

test("usage only from the native host, only for a sites.json usage host, only web keys (spec (i), H4, H10, H13)", () => {
  const seen = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mw-rec-"));
  const rec = createRecords({ dir, now: () => T0, onUsage: (r) => seen.push(r) });
  const usage = (subj, windows, extra = {}) => ({ kind: "usage", subj, p: { windows, ...extra } });
  const ok = usage("web:grok.com", { "web chat": [64, "2026-12-07T14:00:00Z"] }, { acct: "0123456789ab" });
  refused(() => rec.write("mcp:claude", ok), /kind/);
  refused(() => rec.write("ext:chrome", usage("web:example.com", { "web chat": [1, "2026-12-08T00:00:00Z"] })), /host|site/i);
  refused(() => rec.write("ext:chrome", usage("web:gemini.google.com", { "web chat": [1, "2026-12-08T00:00:00Z"] })), /host|site|usage/i);
  refused(() => rec.write("ext:chrome", usage("web:grok.com", { chat: [1, "2026-12-08T00:00:00Z"] })), /web/);
  refused(() => rec.write("ext:chrome", usage("web:grok.com", { "web chat": [101, "2026-12-08T00:00:00Z"] })), /0.100|percent/i);
  refused(() => rec.write("ext:chrome", usage("web:grok.com", { "web chat": [1, "2028-12-08T00:00:00Z"] })), /400 days|reset/i);
  refused(() => rec.write("ext:chrome", usage("web:grok.com", { "web chat": [1, "2026-12-08T00:00:00Z"] }, { acct: "me@x.io" })), /acct|address/i);
  assert.equal(seen.length, 0);
  const { id } = rec.write("ext:chrome", ok);
  assert.equal(seen.length, 1, "an accepted usage record is handed on for linking");
  assert.equal(seen[0].id, id);
  assert.deepEqual(seen[0].p, ok.p);
  assert.equal(lines(path.join(dir, "records-2026-12.jsonl"))[0].kind, "usage", "kept in records- whether or not it is linked");
});

test("E39c fix: an address hidden by percent-encoding or full-width @ is refused (H7)", () => {
  const { rec } = setup();
  refused(() => rec.write("ext:chrome", { kind: "page", subj: "web:mail.example.com", p: { url: "https://mail.example.com/u/jane.doe%40example.com/inbox", title: "Inbox" } }), /email address/);
  refused(() => rec.write("ext:chrome", { kind: "tabs", subj: "browser:chrome", p: { tabs: [{ host: "claude.ai", path: "/x/jane.doe%40example.com", title: "t", active: true }] } }), /email address/);
  refused(() => rec.write("ext:chrome", { kind: "page", subj: "web:a.com", p: { url: "https://a.com/", title: "jane.doe\uFF20example.com" } }), /email address/);
  refused(() => rec.write("ext:chrome", { kind: "page", subj: "web:a.com", p: { url: "https://a.com/%E0%A4%A", title: "t" } }), /percent-encoding/);
});

test("E39c fix: an unparseable tabs.json is kept as .bad and one temp symlink is not followed; other browsers survive", () => {
  const { dir, rec } = setup();
  const tabs = (b) => ({ kind: "tabs", subj: `browser:${b}`, p: { tabs: [] } });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "tabs.json"), '{"ext:chrome":{"t":"x"');
  const warn = console.warn; let warned = 0; console.warn = () => { warned++; };
  try { rec.write("ext:brave", tabs("brave")); } finally { console.warn = warn; }
  assert.equal(warned, 1);
  assert.equal(fs.readFileSync(path.join(dir, "tabs.json.bad"), "utf8"), '{"ext:chrome":{"t":"x"');
  const victim = path.join(dir, "victim.txt");
  fs.writeFileSync(victim, "precious\n");
  fs.symlinkSync(victim, path.join(dir, "tabs.json.tmp"));
  rec.write("ext:arc", tabs("arc"));
  assert.equal(fs.readFileSync(victim, "utf8"), "precious\n");
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(dir, "tabs.json"), "utf8"))).sort(), ["ext:arc", "ext:brave"]);
});

// PLUG-1 (docs/specs/minion-plugins.md P12, BR7, spec (d)): a plugin's kind is refused with no owner, handed to its owner under the
// same rules (the @-address check included) without touching the hub's files, and its reads are the plugin's answer within the budget.
test("plugin kinds: no owner is refused; an owner gets the record and no hub file is written; an @ is refused; a read waits 2 s at most", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mw-rec-"));
  const got = [];
  let slow = false;
  const rec = createRecords({
    dir, now: () => T0, answerMs: 40,
    onPluginRecord: (plugin, kind, stored) => got.push([plugin, kind, stored.p]),
    pluginAnswer: async (plugin, kind) => (slow ? new Promise(() => {}) : [{ subj: "profile:x", t: "2026-12-07T12:00:00Z", p: { n: 1 } }, "junk"]),
  });
  const tabs = (p) => ({ kind: "browser.tabs", subj: "profile:abc", p });
  refused(() => rec.write("ext:chrome", tabs({ n: 1 })), /no plugin takes browser\.tabs/);
  assert.throws(() => rec.registerKind("browser.tabs", "scheduler"), /named scheduler\./);
  assert.throws(() => rec.registerKind("tabs", "browser"), /named browser\./);
  rec.registerKind("browser.tabs", "browser");
  refused(() => rec.write("mcp:claude", tabs({ n: 1 })), /not allowed from mcp/);
  refused(() => rec.write("ext:chrome", tabs({ name: "a@b.co" })), /email address/);
  refused(() => rec.write("ext:chrome", tabs({ sessionId: "x" })), /credential/);
  assert.match(rec.write("ext:chrome", tabs({ n: 1 })).id, /^[0-9A-HJKMNP-TV-Z]{26}$/);
  assert.deepEqual(got, [["browser", "browser.tabs", { n: 1 }]]);
  assert.deepEqual(fs.readdirSync(dir), [], "the hub appended nothing");
  const rows = await rec.answer({ kind: "browser.tabs" });
  assert.deepEqual(rows, [{ src: "plugin:browser", kind: "browser.tabs", subj: "profile:x", t: "2026-12-07T12:00:00Z", untrusted: true, p: { n: 1 } }]);
  assert.equal(await rec.answer({ kind: "note" }), null, "a built-in kind is not the plugin's to answer");
  slow = true;
  assert.deepEqual(await rec.answer({ kind: "browser.tabs" }), [], "a slow plugin is nothing, not an error");
  rec.unregisterKind("browser.tabs", "browser");
  refused(() => rec.write("ext:chrome", tabs({ n: 1 })), /no plugin takes/);
});
