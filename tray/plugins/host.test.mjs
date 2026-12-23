// PLUG-1: the framework's tests (docs/specs/minion-plugins.md tests (a), (b), (c) and the P-rules they name). Plain node: a fake clock and fake
// processes for supervision; one real forked node child (the shim) for the round trip, because utilityProcess exists only inside Electron.
import assert from "node:assert/strict";
import child_process from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { cleanGlanceRows, createPluginHost } from "./host.mjs";
import { nodeFork } from "./launch.mjs";
import { describePermissions, readPlugin, topicsOf } from "./manifest.mjs";
import { CSP, resolveRequest, responseHeaders, TOKENS_CSS } from "./protocol.mjs";
import { dialogFileRel, dialogUrl } from "./dialog.mjs";
import { makeClock, makeTree, makeWorld, pkg } from "./testkit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const shimPath = path.join(here, "shim.mjs");
const FIXTURES = path.join(here, "__fixtures__");
const mk = (tree, extra = {}) => createPluginHost({ ...tree, shimPath, ...extra });
const settle = () => new Promise((r) => setImmediate(r));
const byId = (host, id) => host.list().find((p) => p.id === id);

test("discovery lists each manifest case with its reason and runs no plugin code (P1-P3, spec (a))", async () => {
  const tree = makeTree({
    good: pkg("good"),
    "Bad_Id": pkg("Bad_Id"),
    other: pkg("mismatch"),
    perm: pkg("perm", { permissions: { sudo: true } }),
    api: pkg("api", { apiVersion: 2 }),
    nomain: { ...pkg("nomain"), main: "missing.mjs" },
    contrib: pkg("contrib", { contributes: { panel: {} } }),
    kinds: pkg("kinds", { contributes: { hubKinds: ["other.thing"] } }),
    shared: pkg("shared"),
  }, { shared: pkg("shared"), mine: pkg("mine") });
  fs.mkdirSync(path.join(tree.bundled ?? tree.bundledDir, "_skipped"), { recursive: true });
  fs.rmSync(path.join(tree.bundledDir, "nomain", "missing.mjs"));
  const host = mk(tree, { fork: () => assert.fail("nothing starts") });
  await host.start();
  const s = (id) => byId(host, id);
  assert.equal(s("good").status, "disabled");
  assert.equal(s("mine").status, "disabled");
  assert.match(s("Bad_Id").reason, /id "Bad_Id"/);
  assert.match(s("Bad_Id").status, /invalid/);
  assert.match(s("other").reason, /not the folder name/);
  assert.match(s("perm").reason, /unknown permission "sudo"/);
  assert.match(s("api").reason, /apiVersion 2/);
  assert.match(s("nomain").reason, /main/);
  assert.match(s("contrib").reason, /unknown contribution "panel"/);
  assert.match(s("kinds").reason, /hubKinds are named kinds\./);
  assert.equal(host.list().filter((p) => p.id === "shared").map((p) => p.status).sort().join(), "disabled,shadowed", "bundled wins, the user copy is shadowed");
  assert.ok(!host.list().some((p) => p.id.startsWith("_")));
  await assert.rejects(host.enable("api", { consent: true }), /cannot enable/);
});

test("consent gate: off until enabled with consent; a changed permission set turns it off again (P7, spec (c))", async () => {
  const world = makeWorld();
  const perms = { exec: ["claude"], notify: true };
  const tree = makeTree({ risky: pkg("risky", { permissions: perms }), builtin: pkg("builtin", { defaultEnabled: true, activation: ["onPageOpen"] }) });
  let host = mk(tree, { fork: world.fork });
  await host.start();
  assert.equal(byId(host, "risky").status, "disabled");
  assert.equal(world.procs.length, 0, "nothing runs before consent");
  assert.equal(byId(host, "builtin").status, "idle", "a bundled default-on plugin is enabled on first run; onPageOpen has not happened");
  await assert.rejects(host.enable("risky"), (e) => e.needsConsent && e.permissions.join("|") === "Run these programs if installed: claude|Show notifications");
  await host.enable("risky", { consent: true });
  await settle();
  assert.equal(byId(host, "risky").status, "running");
  await host.stop();
  host = mk(tree, { fork: world.fork });
  await host.start();
  assert.equal(byId(host, "risky").enabled, true, "consent and enabled survive a restart");
  await host.stop();
  fs.writeFileSync(path.join(tree.bundledDir, "risky", "package.json"), JSON.stringify({ ...pkg("risky", { permissions: { ...perms, exec: ["claude", "codex"] } }), version: "1.1.0" }));
  host = mk(tree, { fork: world.fork });
  const before = world.procs.length;
  await host.start();
  const r = byId(host, "risky");
  assert.equal(r.status, "disabled");
  assert.equal(r.reason, "needs your OK for new permissions");
  assert.equal(world.procs.length, before, "the new version did not start");
  await host.enable("risky", { consent: true });
  await settle();
  assert.equal(byId(host, "risky").status, "running");
  await host.stop();
});

async function running(extra = {}, minion = {}) {
  const clock = makeClock(), world = makeWorld();
  const tree = makeTree({ plug: pkg("plug", { permissions: { notify: true }, contributes: { glance: { title: "P" }, menu: [{ command: "p.go", title: "Go" }], commands: [{ id: "p.go", title: "Go" }], topic: { label: "P" }, hubKinds: ["plug.thing"] }, ...minion }) });
  const notes = [];
  const host = mk(tree, { fork: world.fork, now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, services: { notify: (id, n) => notes.push([id, n]), log: () => {}, ...extra } });
  await host.start();
  await host.enable("plug", { consent: true });
  await settle();
  return { host, world, clock, notes, tree, proc: world.last() };
}

test("a plugin that registers a menu item, glance rows and handlers then exits has all of it removed (P5, spec (b))", async () => {
  const { host, proc, world, tree } = await running();
  await proc.plugin.call("reg", { type: "handle", key: "m", regId: 1 });
  assert.equal(byId(host, "plug").showInPopover, false, "default: not in the popover");
  await proc.plugin.call("ui.setGlance", { rows: Array.from({ length: 60 }, (_, i) => ({ label: `r${i}`, value: i })) });
  await proc.plugin.call("ui.setMenu", [{ command: "p.go", title: "Dynamic" }, { command: "undeclared", title: "No" }]);
  assert.deepEqual(host.sections(), [], "rows exist but the operator has not opted in");
  host.setShowInPopover("plug", true);
  assert.equal(byId(host, "plug").showInPopover, true);
  assert.equal(host.sections()[0].rows.length, 50, "P11: at most 50 rows");
  assert.deepEqual(cleanGlanceRows([{ label: "a", meter: 140 }, { label: "b", meter: -5, level: "warn" }, { label: "c", meter: "60" }, { label: "d", meter: NaN }, { label: "e", meter: 60.5 }]).map((r) => r.meter), [100, 0, undefined, undefined, 60.5], "meter: clamped 0-100, non-numbers dropped");
  assert.equal("spark" in cleanGlanceRows([{ label: "s", spark: [1, 2, 3] }])[0], false, "spark rides only in the card, never on the row");
  assert.equal(cleanGlanceRows([{ label: "s", card: { lines: [], spark: [0, 50, 150, -3, "x", NaN, ...Array(30).fill(10)] } }])[0].card.spark.length, 24, "card spark: at most 24 values, the newest kept");
  assert.deepEqual(cleanGlanceRows([{ label: "a", open: "pid-42" }, { label: "b", open: "<img src=x>" }, { label: "c", open: 5 }, { label: "d", open: "x".repeat(65) }]).map((r) => r.open), ["pid-42", undefined, undefined, undefined], "open: a short plain id or nothing");
  assert.deepEqual(cleanGlanceRows([{ label: "a", icon: "claude" }, { label: "b", icon: "../x" }, { label: "c", icon: "<svg>" }]).map((r) => r.icon), ["claude", undefined, undefined], "icon: a provider id or nothing");
  assert.deepEqual(cleanGlanceRows([{ label: "a", status: "working" }, { label: "b", status: "idle" }, { label: "c", status: "asleep" }]).map((r) => r.status), ["working", "idle", undefined], "status: working, idle or nothing");
  const card = cleanGlanceRows([{ label: "a", card: { lines: Array.from({ length: 10 }, (_, i) => ({ label: "k" + i, value: i })), spark: [5, 500, "x"], sparkLabel: "s", extra: "<b>" } }])[0].card;
  assert.equal(card.lines.length, 8, "card: at most 8 lines");
  assert.deepEqual(card.lines[1], { label: "k1", value: "1" }, "card lines are text");
  assert.deepEqual(card.spark, [5, 100, 0]);
  assert.equal(card.extra, undefined, "card: unknown fields dropped");
  assert.equal(JSON.parse(fs.readFileSync(tree.stateFile, "utf8")).plug.showInPopover, true, "persisted");
  assert.deepEqual(host.menuItems().map((m) => m.title), ["Dynamic"], "only a declared command; the plugin's list replaces the static one");
  assert.equal(host._reg("plug").handles.size, 1);
  proc.exit(1);
  assert.deepEqual(host.sections(), []);
  assert.equal(host._reg("plug").handles.size, 0);
  assert.equal(host.menuItems().length, 0, "restarting: not drawn");
  assert.equal(world.procs.length, 1);
});

test("an exec without the permission is refused; notify bodies are cut at 200 characters (P7, P11, spec (b))", async () => {
  const { host, proc, notes } = await running();
  await assert.rejects(proc.plugin.call("exec", { cmd: "rm", args: ["-rf", "x"] }), /permission denied: exec/);
  await assert.rejects(proc.plugin.call("projects.list"), /permission denied: projects/);
  await assert.rejects(proc.plugin.call("reg", { type: "hubRecord", key: "other.kind", regId: 5 }), /permission denied: hubKinds/);
  await proc.plugin.call("notify", { title: "t", body: "x".repeat(500) });
  assert.equal(notes[0][1].body.length, 200);
  assert.equal(host.list()[0].status, "running");
  const bare = await running({}, { permissions: {} });
  await assert.rejects(bare.proc.plugin.call("notify", { title: "t", body: "b" }), /permission denied: notify/);
  assert.equal(bare.notes.length, 0);
});

test("crash backs off 1 s, 5 s, 30 s, 2 min, then stops after 5 exits in 10 minutes (P8, spec (b))", async () => {
  const { host, world, clock } = await running();
  for (const [i, wait] of [[1, 1_000], [2, 5_000], [3, 30_000], [4, 120_000]]) {
    world.last().exit(1);
    assert.equal(byId(host, "plug").status, "restarting");
    await clock.advance(wait - 1);
    assert.equal(world.procs.length, i, `still waiting at ${wait - 1} ms`);
    await clock.advance(1);
    assert.equal(world.procs.length, i + 1);
    await settle();
    assert.equal(byId(host, "plug").status, "running");
  }
  world.last().exit(1);
  const p = byId(host, "plug");
  assert.equal(p.status, "stopped");
  assert.match(p.reason, /Stopped: crashed 5 times in 10 minutes/);
  await clock.advance(3_600_000);
  assert.equal(world.procs.length, 5, "gives up: no sixth start");
  await host.restart("plug");
  assert.equal(world.procs.length, 6, "Restart is the operator's");
});

test("a factory that throws or never returns is killed, and counts as a crash (P8)", async () => {
  const world = makeWorld(), clock = makeClock();
  const tree = makeTree({ plug: pkg("plug", { defaultEnabled: true }) });
  const host = mk(tree, { fork: (a) => { const p = world.fork(a); world.last().failInit = "boom in factory"; return p; }, now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, services: { log: () => {} } });
  await host.start();
  await settle();
  assert.equal(world.procs[0].killed, 1);
  assert.match(byId(host, "plug").reason, /boom in factory; restarting in 1 s/);
  await host.stop();
  const w2 = makeWorld();
  const h2 = mk(makeTree({ plug: pkg("plug", { defaultEnabled: true }) }), { fork: (a) => { const p = w2.fork(a); w2.last().hangInit = true; return p; }, now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, services: { log: () => {} } });
  await h2.start();
  await clock.advance(9_999);
  assert.equal(w2.procs[0].killed, 0);
  await clock.advance(1);
  assert.equal(w2.procs[0].killed, 1, "10 s to start");
});

test("a plugin that stops answering pings is killed once three have gone unanswered; one that ignores stop is killed after 5 s (P8, spec (b))", async () => {
  const { host, world, clock, proc } = await running();
  proc.answerPing = false;
  await clock.advance(59_999); // pings at 15, 30 and 45 s unanswered; the third miss is counted when the 60 s tick finds it still pending
  assert.equal(proc.killed, 0);
  await clock.advance(1);
  assert.equal(proc.killed, 1);
  assert.match(byId(host, "plug").reason, /did not answer 3 pings/);
  await clock.advance(1_000);
  const next = world.last();
  await settle();
  next.answerStop = false;
  let stopped = false;
  const done = host.disable("plug").then(() => { stopped = true; });
  await clock.advance(4_999);
  assert.equal(stopped, false);
  assert.equal(next.killed, 0);
  await clock.advance(1);
  await done;
  assert.equal(next.killed, 1, "killed at the 5 s mark");
  assert.equal(byId(host, "plug").status, "disabled");
});

test("a page call with no answer fails at 10 s and does not block (P9, spec (b))", async () => {
  const { host, proc, clock } = await running({}, {});
  await proc.plugin.call("reg", { type: "handle", key: "slow", regId: 1 });
  proc.onRequest = (m) => (m === "handle" ? new Promise(() => {}) : null);
  let err = null;
  const call = host.callPlugin("plug", "slow", []).catch((e) => { err = e; });
  await clock.advance(9_999);
  assert.equal(err, null);
  await clock.advance(1);
  await call;
  assert.match(err.message, /the plugin did not answer/);
  await assert.rejects(host.callPlugin("plug", "nope", []), /no "nope"/);
});

test("the real round trip: the fixture plugin through the shim in a forked node child (P4, P5, P8, P12, BR7)", async () => {
  const tree = makeTree();
  const kinds = new Map();
  const notes = [];
  const host = createPluginHost({
    bundledDir: FIXTURES, userDir: tree.userDir, dataRoot: tree.dataRoot, stateFile: tree.stateFile, shimPath,
    fork: nodeFork(child_process), timing: { pingMs: 60, missedPings: 3, stopMs: 500, callMs: 1500, startMs: 5000, backoffMs: [20, 20, 20, 20] },
    services: { registerKind: (k, id) => kinds.set(k, id), unregisterKind: (k) => kinds.delete(k), log: (...a) => notes.push(a.join(" ")) },
  });
  const until = async (fn, what) => { for (let i = 0; i < 300; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 20)); } assert.fail(`timed out waiting for ${what}`); };
  try {
    await host.start();
    assert.equal(byId(host, "hello").status, "disabled");
    await host.enable("hello", { consent: true });
    assert.deepEqual([...kinds], [["hello.ping", "hello"]], "kind registered while enabled");
    host.setShowInPopover("hello", true);
    await until(() => host.sections().length === 1, "the glance section");
    assert.deepEqual(host.sections()[0], { plugin: "hello", title: "Hello", rows: [{ label: "hello", value: "hello" }] });
    assert.equal(await host.callPlugin("hello", "greet", []), "hello", "page -> plugin -> page");
    assert.deepEqual(await host.callPlugin("hello", "echo", [{ range: "2h" }, 3]), [{ range: "2h" }, 3], "a page's arguments reach the handler as fn(x, y), not as one list");
    host.setPrefs("hello", { greeting: "hi" });
    assert.equal(await host.callPlugin("hello", "greet", []), "hi", "prefs are stored and read back by the plugin");
    await host.runCommand("hello", "hello.greet");
    assert.deepEqual(host.sections()[0].rows, [{ label: "greeted", value: "hi", level: "ok" }]);
    await host.onRecord("hello", "hello.ping", { p: { n: 1 } });
    assert.deepEqual((await host.answer("hello", "hello.ping", {}))[0].p, { n: 1 }, "hub.onRecord stored it, hub.answer read it");
    assert.equal(fs.statSync(path.join(tree.dataRoot, "hello")).mode & 0o777, 0o700);
    assert.equal(JSON.parse(fs.readFileSync(path.join(tree.dataRoot, "hello", "store.json"), "utf8")).last.n, 1);
    // A busy loop stops the shim answering pings: killed, dispose list run, restarted with backoff.
    host.callPlugin("hello", "hang", []).catch(() => {});
    await until(() => byId(host, "hello").status !== "running", "the hang to be noticed");
    assert.deepEqual(host.sections(), [], "its glance section is gone with the process");
    await until(() => byId(host, "hello").status === "running", "the restart");
    // A crash is the same path.
    await host.callPlugin("hello", "crash", []);
    await until(() => byId(host, "hello").status !== "running" || host.sections().length === 0, "the crash");
    await until(() => byId(host, "hello").status === "running" && host.sections().length === 1, "the second restart");
    await host.disable("hello");
    assert.equal(byId(host, "hello").status, "disabled");
    assert.equal(kinds.size, 0, "a disabled plugin takes no kind");
    assert.deepEqual(host.menuItems(), []);
  } finally {
    await host.stop();
  }
});

test("the plugin scheme serves only the plugin's own folder (P10)", () => {
  const dirOf = (id) => (id === "hello" ? path.join(FIXTURES, "hello") : null);
  const get = (u) => resolveRequest(u, dirOf);
  assert.equal(get("minion-plugin://hello/").file, fs.realpathSync(path.join(FIXTURES, "hello", "page.html")));
  assert.equal(get("minion-plugin://hello/page.js").type, "text/javascript");
  assert.equal(get("minion-plugin://hello/%2e%2e/%2e%2e/host.mjs").status, 404);
  assert.equal(get("minion-plugin://hello/..%2fpackage.json").status, 404);
  assert.equal(get("minion-plugin://other/page.html").status, 404, "a plugin that is not enabled");
  assert.equal(get("minion-plugin://minion.host/tokens.css").status, 200);
  assert.equal(get("minion-plugin://_host/tokens.css").status, 200, "the old name still answers");
  // a topic's sidebar icon, served for a page that draws its own title row
  const icon = (id, t) => (id === "hello" && t === "main" ? { color: "#34c759", shapes: '<path d="M3 12h18"/>' } : null);
  const ti = resolveRequest("minion-plugin://hello/_topic/main.svg", dirOf, icon);
  assert.equal(ti.type, "image/svg+xml");
  assert.match(ti.body, /fill="#34c759"/);
  assert.match(ti.body, /<path d="M3 12h18"\/>/);
  assert.equal(resolveRequest("minion-plugin://hello/_topic/nope.svg", dirOf, icon).status, 404);
  assert.equal(resolveRequest("minion-plugin://other/_topic/main.svg", dirOf, icon).status, 404, "a plugin that is not enabled");
  assert.match(CSP, /style-src 'self' minion-plugin:\/\/minion\.host;/, "the CSP names a host Chromium accepts (no underscore)");
  assert.equal(get("minion-plugin://_host/secret").status, 404);
});

test("minion-plugin 200 responses are Cache-Control no-store (P10 am)", () => {
  for (const type of ["text/javascript", "text/html", "text/css", "image/svg+xml"]) {
    const h = responseHeaders(type);
    assert.equal(h["cache-control"], "no-store");
    assert.equal(h["content-type"], type);
    assert.equal(h["content-security-policy"], CSP);
  }
  const main = fs.readFileSync(path.join(here, "../main.mjs"), "utf8");
  const handle = main.match(/protocol\.handle\("minion-plugin"[\s\S]*?\n  \}\);/)?.[0] ?? "";
  assert.match(handle, /new Response\(body, \{ headers: responseHeaders\(r\.type\) \}\)/);
  assert.match(handle, /new Response\("not found"/);
  assert.doesNotMatch(handle, /"cache-control"/);
});

test("Add plugin from a folder: validated before copying, copied beside the others, recorded as a folder source, off until consent (Install)", async () => {
  const tree = makeTree({ builtin: pkg("builtin") });
  const src = makeTree({ mine: pkg("mine", { permissions: { notify: true } }), bad: pkg("bad", { apiVersion: 9 }), builtin: pkg("builtin") });
  const host = mk(tree, { fork: () => assert.fail("installing never starts it") });
  await host.start();
  await assert.rejects(host.install(path.join(src.bundledDir, "bad")), /not a plugin: apiVersion 9/);
  await assert.rejects(host.install(path.join(src.bundledDir, "builtin")), /built-in plugin already has the id "builtin"/);
  assert.equal(fs.existsSync(path.join(tree.userDir, "bad")), false, "a refusal copies nothing");
  assert.equal(await host.install(path.join(src.bundledDir, "mine")), "mine");
  assert.equal(byId(host, "mine").status, "disabled");
  assert.equal(JSON.parse(fs.readFileSync(tree.stateFile, "utf8")).mine.source.kind, "folder");
  await assert.rejects(host.enable("mine"), (e) => e.needsConsent);
});

test("several topics per plugin: the manifest rules, the singular topic as `main`, and ui.openTopic (spec topics)", async () => {
  const T = (id, extra = {}) => ({ id, label: id.toUpperCase(), page: `${id}.html`, ...extra });
  const tree = makeTree({
    two: pkg("two", { contributes: { topics: [T("a", { header: "own" }), T("b", { prefs: true, header: "own" })], glance: { title: "T", topic: "b" } } }),
    hdr: pkg("hdr", { contributes: { topics: [T("a", { header: "mine" })] } }),
    one: pkg("one", { contributes: { topic: { label: "One" } } }),
    sched: pkg("sched", { contributes: { topic: { label: "Scheduler", header: "own" }, preferences: [{ id: "graceHours", type: "number", title: "Grace", default: 2 }] } }),
    four: pkg("four", { contributes: { topics: [T("a"), T("b"), T("c"), T("d")] } }),
    dup: pkg("dup", { contributes: { topics: [T("a"), T("a")] } }),
    out: pkg("out", { contributes: { topics: [{ id: "a", label: "A", page: "../x.html" }] } }),
    gl: pkg("gl", { contributes: { topics: [T("a")], glance: { title: "T", topic: "zzz" } } }),
  });
  for (const f of ["two", "four", "dup", "gl", "hdr"]) for (const t of ["a", "b", "c", "d"]) fs.writeFileSync(path.join(tree.bundledDir, f, `${t}.html`), "<!doctype html>");
  const world = makeWorld();
  const opened = [];
  const host = mk(tree, { fork: world.fork, services: { openTopic: (v) => opened.push(v), log: () => {} } });
  await host.start();
  const s = (id) => byId(host, id);
  assert.deepEqual(s("two").topics.map((t) => [t.id, t.prefs]), [["a", false], ["b", true]]);
  assert.equal(s("sched").topics[0].ownHeader, true, "one-topic + preferences: ownHeader follows header own");
  assert.equal(s("sched").topics[0].prefs, true, "topicsOf still stamps prefs on the first sidebar topic");
  assert.deepEqual(s("two").topics.map((t) => t.ownHeader), [true, true], "header own is the page's row, including the prefs topic");
  assert.match(s("hdr").reason, /header is "own"/);
  {
    const html = fs.readFileSync(path.join(here, "scheduler/page.html"), "utf8");
    const js = fs.readFileSync(path.join(here, "scheduler/page.js"), "utf8");
    const css = fs.readFileSync(path.join(here, "scheduler/page.css"), "utf8");
    const i = html.indexOf('class="mp-head"');
    const head = html.slice(i, html.indexOf('class="mp-sub"'));
    assert.ok(i >= 0, "scheduler draws .mp-head");
    assert.match(head, /<h1>[\s\S]*Scheduler<\/h1>/);
    assert.match(head, /class="mp-ico"/);
    assert.match(head, /id="new"[^>]*>New schedule</);
    assert.match(head, /id="cog"/);
    assert.ok(head.indexOf('id="new"') < head.indexOf('id="cog"'), "New schedule then cog");
    assert.equal([...html.matchAll(/<h1\b[\s\S]*?Scheduler/g)].length, 1, "one Scheduler h1");
    assert.match(html, /id="empty"[^>]*>No schedules yet\./);
    assert.match(html, /class="mp-sub"[^>]*>One prompt, one project, one harness/);
    assert.match(js, /window\.minion\.ui\.openSettings\(\)/);
    assert.doesNotMatch(css, /\.mp-page\s*\{[^}]*padding/, "inset is tokens body.mp-page, not a third pad");
    assert.match(TOKENS_CSS, /body\.mp-page\{[^}]*padding:0 0 20px/);
    assert.match(TOKENS_CSS, /\.qbtn[^{]*\{[^}]*all:\s*unset/);
    assert.match(TOKENS_CSS, /\.qbtn[^{]*\{[^}]*width:\s*15px/);
    assert.match(TOKENS_CSS, /\.qbtn[^{]*\{[^}]*cursor:\s*help/);
    assert.match(TOKENS_CSS, /\.hint[^{]*\{[^}]*position:\s*fixed/);
    assert.match(TOKENS_CSS, /\.hint[^{]*\{[^}]*z-index:\s*1100/);
    assert.match(TOKENS_CSS, /\.hint[^{]*\{[^}]*max-width:\s*260px/);
    assert.match(TOKENS_CSS, /\.hint[^{]*\{[^}]*font:\s*11px\/15px/);
    assert.match(css, /\.mp-cog\s*\{[^}]*width:\s*28px/, "page cog 28 like host .plcog");
    assert.match(css, /\.mp-cog\s*\{[^}]*height:\s*28px/);
    assert.match(js, /width:\s*17,\s*height:\s*17/, "cog svg 17 like host .plcog svg");
  }
  assert.deepEqual(s("one").topics.map((t) => t.id), ["main"], "singular topic is id main");
  assert.deepEqual(host.glanceTopic("two"), null, "disabled: nothing");
  assert.match(s("four").reason, /1 to 3/);
  assert.match(s("dup").reason, /unique id/);
  assert.match(s("out").reason, /not in the folder/);
  assert.match(s("gl").reason, /glance\.topic/);
  await host.enable("two", { consent: true });
  await settle();
  assert.equal(host.glanceTopic("two"), "b");
  assert.deepEqual(host.topicsOf("two").map((t) => t.id), ["a", "b"]);
  const proc = world.last();
  await assert.rejects(proc.plugin.call("ui.openTopic", { topic: "nope" }), /unknown topic/);
  await assert.rejects(proc.plugin.call("ui.openTopic", { topic: "b", open: "<x>" }), /open is/);
  await proc.plugin.call("ui.openTopic", { topic: "b", open: "pid-7" });
  assert.deepEqual(opened, [{ id: "two", topic: "b", open: "pid-7" }]);
  await host.stop();
});

test("scheduler New/Edit is a plugin sheet over the list and project is a combobox (spec n)", () => {
  const html = fs.readFileSync(path.join(here, "scheduler/page.html"), "utf8");
  const js = fs.readFileSync(path.join(here, "scheduler/page.js"), "utf8");
  const editorHtml = fs.readFileSync(path.join(here, "scheduler/editor.html"), "utf8");
  const editorJs = fs.readFileSync(path.join(here, "scheduler/editor.js"), "utf8");
  const form = editorHtml + editorJs;
  // A266 — not #editor card; form is the child window (T-SCHED-WIN), not an in-page second card
  assert.doesNotMatch(html, /<section id="editor" class="mp-box"/);
  assert.doesNotMatch(js, /\$\("editor"\)\.hidden = false/);
  assert.doesNotMatch(js + editorJs, /window\.confirm/);
  assert.doesNotMatch(js + editorJs, /minion\.ui\.openSheet|parkPluginPage/);
  assert.match(editorHtml, /class="mp-sheet"/);
  assert.match(editorHtml, /role="dialog"/);
  assert.match(editorHtml, /aria-modal="true"/);
  assert.match(TOKENS_CSS, /\.mp-backdrop\s*\{/);
  assert.match(TOKENS_CSS, /\.mp-sheet\s*\{/);
  assert.match(html, /id="new"[^>]*>New schedule</);
  assert.match(js + editorJs, /Edit schedule/);
  assert.match(editorHtml, />Save</);
  assert.match(editorHtml, />Cancel</);
  assert.match(js, /window\.minion\.ui\.openSettings\(\)/);
  // A267 — combobox over name and path
  assert.doesNotMatch(editorHtml, /<select id="project">/);
  assert.doesNotMatch(editorJs, /fill\(\$\("project"\),\s*data\.projects\.map\(\(p\) => \[p\.id, p\.name\]\)\)/);
  assert.match(editorHtml, /role="combobox"/);
  assert.match(editorHtml, /aria-expanded/);
  assert.match(editorHtml, /aria-controls/);
  assert.match(editorHtml, /aria-activedescendant/);
  assert.match(editorHtml, /role="listbox"/);
  assert.match(editorHtml, /Filter by name or path/);
  assert.match(form, /No matching project/);
  assert.match(form, /No projects yet\. New or Folder, or add one in Projects\./);
  assert.match(editorHtml, /for="project">Project</);
  assert.doesNotMatch(editorHtml, /Repo \/ folder/);
  assert.match(editorJs, /localeCompare/);
  assert.match(editorJs, /p\.path|p\?\.path|\.path/);
  // SC19 — run history is the Jobs topic, not a list card
  assert.doesNotMatch(html, /id=["']history["']/);
  assert.doesNotMatch(html, /class="mp-sheet"/);
  assert.doesNotMatch(js, /showRuns/);
  assert.match(js, /openJob/);
});

test("scheduler sheet first screen is simple; well is SC1; hug-then-grow (spec o)", () => {
  const html = fs.readFileSync(path.join(here, "scheduler/editor.html"), "utf8");
  const js = fs.readFileSync(path.join(here, "scheduler/editor.js"), "utf8");
  const css = fs.readFileSync(path.join(here, "scheduler/editor.css"), "utf8");
  const sheetStart = html.indexOf('class="mp-sheet"');
  const footAt = html.indexOf('class="mp-sheet-foot"');
  const headAt = html.indexOf('class="mp-sheet-head"');
  const detailsAt = html.indexOf("<details");
  assert.ok(sheetStart >= 0 && footAt > sheetStart && headAt > sheetStart, "sheet chrome");
  const head = html.slice(headAt, html.indexOf("mp-sheet-body"));
  const foot = html.slice(footAt, html.indexOf("<script"));
  const detailsEnd = html.indexOf("</details>");
  assert.ok(detailsAt > sheetStart && detailsEnd > detailsAt, "extras well is details/summary");
  const first = html.slice(html.indexOf("mp-sheet-body"), detailsAt);
  const well = html.slice(detailsAt, detailsEnd);

  // A271 — first screen closed: Name, Project, Prompt, Save-only foot. Cadence chrome is (r).
  assert.match(html, /<details(?![^>]*\sopen\b)[^>]*>/);
  assert.doesNotMatch(html, /<details[^>]*\sopen\b/);
  assert.match(first, /for="name">Name</);
  assert.match(html, /id="time"[^>]*type="time"|type="time"[^>]*id="time"/);
  assert.match(html, /id="time"[^>]*value="07:30"|value="07:30"[^>]*id="time"/);
  assert.match(first, /for="project">Project</);
  assert.match(first, /role="combobox"/);
  assert.match(first, /for="prompt">Prompt/);
  assert.match(html, /id="promptAbout"[^>]*class="qbtn"|class="qbtn"[^>]*id="promptAbout"/);
  assert.match(html, /aria-label="Every step of the run goes here\."/);
  assert.doesNotMatch(html, /helpbtn|promptHelp|About Prompt/);
  assert.doesNotMatch(head, /id="cancelEdit"/);
  assert.match(foot, /id="cancelEdit"/);
  assert.match(foot, />Cancel</);
  assert.match(foot, /id="save"/);
  assert.match(foot, />Save</);
  assert.doesNotMatch(foot, /id="show"/);
  assert.doesNotMatch(foot, /id="enabled"/);
  assert.doesNotMatch(foot, /id="cmdState"/);
  assert.equal([...first.matchAll(/for="project">Project</g)].length, 1, "one Project label");
  assert.doesNotMatch(first, /class="mp-bh"[^>]*>[\s\S]*Project/);
  assert.doesNotMatch(first, /class="mp-bh"[^>]*>[\s\S]*Agent/);
  assert.doesNotMatch(first, /id="cli"/);
  assert.doesNotMatch(first, /id="account"/);
  assert.doesNotMatch(first, /id="model"/);
  assert.doesNotMatch(first, /id="show"/);
  assert.doesNotMatch(html, /Show the command first/);
  assert.doesNotMatch(js, /Show the command first/);

  // A272 — well is Agent|Login, SC1 (cadence densify superseded by (r))
  assert.doesNotMatch(well, /<select id="kind">/);
  assert.match(well, /id="cli"/);
  assert.match(well, /id="account"/);
  assert.match(well, /id="model"/);
  assert.match(well, /id="mode"/);
  assert.match(well, /id="timeout"/);
  assert.match(well, /A scheduled run has no one to approve tools/);
  assert.match(well, /id="runHow"/);
  assert.match(well, /New session/);
  assert.match(well, /Existing session/);
  assert.match(well, /No tmux session in this project/);
  assert.match(well, /id="show"/);
  assert.match(well, />Show command</);
  assert.match(well, /id="cmdState"/);
  assert.match(html + js, /show the command to enable/);
  assert.match(well, /id="enabled"/);
  assert.match(well, /id="cmd"/);
  const cliAt = well.indexOf('id="cli"');
  const accAt = well.indexOf('id="account"');
  const modelAt = well.indexOf('id="model"');
  assert.ok(cliAt >= 0 && accAt > cliAt && modelAt > accAt, "Agent, Login, then Model");
  assert.match(js, /enabled:\s*\$\("[^"]+"\)\.open\s*\?\s*\$\("enabled"\)\.checked\s*:\s*false/);

  // A273 — hug-then-grow; body scrolls; listbox in flow
  const sheetRule = TOKENS_CSS.match(/\.mp-sheet\{[^}]+\}/)?.[0] ?? "";
  assert.match(sheetRule, /bottom:\s*auto/);
  assert.match(sheetRule, /max-height:\s*calc\(100%\s*-\s*48px\)/);
  assert.doesNotMatch(sheetRule, /bottom:\s*12px/);
  assert.doesNotMatch(TOKENS_CSS, /\.mp-sheet\.grow\{[^}]*bottom:\s*12px/);
  const bodyRule = TOKENS_CSS.match(/\.mp-sheet-body\{[^}]+\}/)?.[0] ?? "";
  assert.match(bodyRule, /flex:\s*1/);
  assert.match(bodyRule, /min-height:\s*0/);
  assert.match(bodyRule, /overflow-y:\s*auto/);
  assert.match(bodyRule, /scroll-padding:\s*12px/);
  const chrome = TOKENS_CSS.match(/\.mp-sheet-head,\s*\.mp-sheet-foot\{[^}]+\}/)?.[0] ?? "";
  assert.match(chrome, /flex:\s*none/);
  assert.doesNotMatch(css, /\[role="listbox"\]\s*\{[^}]*position:\s*absolute/);
  assert.doesNotMatch(TOKENS_CSS, /\[role="listbox"\]\s*\{[^}]*position:\s*absolute/);
  assert.match(js, /classList\.(add|toggle)\(\s*["']grow["']/);
});

test("scheduler New/Edit covers the window with a centered card, not the pane slot (spec p)", async () => {
  const preload = fs.readFileSync(path.join(here, "page-preload.cjs"), "utf8");
  const api = fs.readFileSync(path.join(here, "../../docs/plugins/page-api.md"), "utf8");
  const html = fs.readFileSync(path.join(here, "scheduler/editor.html"), "utf8");
  const js = fs.readFileSync(path.join(here, "scheduler/page.js"), "utf8");
  const css = fs.readFileSync(path.join(here, "scheduler/editor.css"), "utf8");
  const main = fs.readFileSync(path.join(here, "../main.mjs"), "utf8");
  const sheetRule = TOKENS_CSS.match(/\.mp-sheet\{[^}]+\}/)?.[0] ?? "";

  // A275 — coverWindow stays in the API for other in-window modals; Scheduler New/Edit is openDialog (q)
  assert.match(preload, /coverWindow:\s*\([^)]*\)\s*=>\s*ipcRenderer\.invoke\(\s*["']plugin-cover-window["']/);
  assert.match(api, /window\.minion\.ui\.coverWindow/);
  assert.doesNotMatch(js, /coverWindow\(\s*true\s*\)/);
  assert.match(js, /openSettings\(\)/);
  assert.doesNotMatch(js, /minion\.ui\.openSheet|parkPluginPage/);
  assert.match(main, /plugin-cover-window/);
  assert.match(main, /getContentSize/);
  assert.match(main, /pluginPageCover/);
  assert.match(main, /hidePluginPage[\s\S]*pluginPageCover\s*=\s*false|pluginPageCover\s*=\s*false[\s\S]*hidePluginPage/);
  assert.match(main, /showPluginPage[\s\S]*pluginPageCover/);
  assert.doesNotMatch(main.match(/ipcMain\.handle\("plugin-cover-window"[\s\S]*?\n\}\);/)?.[0] ?? "", /new BrowserWindow/);

  const { pluginViewBounds } = await import("./cover.mjs");
  const slot = { x: 200, y: 38, width: 520, height: 700 };
  const content = { width: 840, height: 738 };
  assert.deepEqual(pluginViewBounds(true, slot, content), { x: 0, y: 0, width: 840, height: 738 }, "covering uses BrowserWindow content, sidebar included");
  assert.deepEqual(pluginViewBounds(false, slot, content), slot, "false restores #plpSlot");
  assert.ok(pluginViewBounds(true, slot, content).width > slot.width, "sheet width is not #plpSlot width");
  assert.match(main, /pluginViewBounds/);

  // A276 — centered ~640 card; When | Project
  assert.doesNotMatch(sheetRule, /left:\s*12px/);
  assert.doesNotMatch(sheetRule, /right:\s*12px/);
  assert.match(sheetRule, /width:\s*640px/);
  assert.match(sheetRule, /max-width:\s*calc\(100%\s*-\s*48px\)/);
  assert.match(sheetRule, /max-height:\s*calc\(100%\s*-\s*48px\)/);
  assert.match(sheetRule, /padding:\s*24px/);
  assert.match(sheetRule, /border-radius:\s*var\(--r-box\)/);
  assert.doesNotMatch(sheetRule, /border-radius:\s*0\s+0/);
  assert.match(sheetRule, /bottom:\s*auto|height:\s*(fit-content|max-content)|top:\s*50%/);
  assert.doesNotMatch(TOKENS_CSS, /\.mp-sheet\.grow\{[^}]*bottom:\s*12px/, "grow is a taller centered card, not pane fill");
  assert.match(html, /class="clock"/);
  const clockAt = html.indexOf('class="clock"');
  const clock = html.slice(clockAt, html.indexOf('for="repeat"') >= 0 ? html.indexOf('for="repeat"') : html.indexOf('for="project"'));
  assert.match(clock, /for="date">Date</);
  assert.match(clock, /id="time"/);
  assert.doesNotMatch(clock, /for="project">Project</);
  assert.match(css, /\.clock\s*\{[^}]*display:\s*flex/);
  assert.match(css, /@media\s*\(max-width:\s*320px\)[^{]*\{[^}]*\.clock[^}]*flex-direction:\s*column/);
  assert.match(css, /textarea[^}]*min-height:\s*96px/);
});

test("scheduler New/Edit is a child dialog window, not coverWindow (spec q)", () => {
  const preload = fs.readFileSync(path.join(here, "page-preload.cjs"), "utf8");
  const api = fs.readFileSync(path.join(here, "../../docs/plugins/page-api.md"), "utf8");
  const pageHtml = fs.readFileSync(path.join(here, "scheduler/page.html"), "utf8");
  const pageJs = fs.readFileSync(path.join(here, "scheduler/page.js"), "utf8");
  const editorHtml = fs.readFileSync(path.join(here, "scheduler/editor.html"), "utf8");
  const editorJs = fs.readFileSync(path.join(here, "scheduler/editor.js"), "utf8");
  const main = fs.readFileSync(path.join(here, "../main.mjs"), "utf8");

  // A277 — child BrowserWindow via openDialog; New/Edit must not coverWindow
  assert.match(preload, /openDialog:\s*\([^)]*\)\s*=>\s*ipcRenderer\.invoke\(\s*["']plugin-open-dialog["']/);
  assert.match(api, /window\.minion\.ui\.openDialog/);
  assert.match(pageJs, /minion\.ui\.openDialog/);
  assert.match(pageJs, /file:\s*["']editor\.html["']/);
  assert.match(pageJs, /title:\s*s\s*\?\s*["']Edit schedule["']\s*:\s*["']New schedule["']/);
  assert.match(pageJs, /width:\s*400/);
  assert.match(pageJs, /minHeight:\s*400/);
  assert.doesNotMatch(pageJs, /coverWindow\(\s*true\s*\)/);
  assert.doesNotMatch(pageJs, /function showEdSheet/);
  const editFn = pageJs.match(/function edit[\s\S]*?\n\}/)?.[0] ?? "";
  assert.match(editFn, /openDialog/, "New/Edit opens the child dialog");
  assert.doesNotMatch(editFn, /coverWindow/);
  assert.doesNotMatch(pageJs, /minion\.ui\.openSheet|parkPluginPage|window\.open\s*\(/);

  assert.match(main, /plugin-open-dialog/);
  const openAt = main.indexOf("function openPluginDialog");
  assert.ok(openAt >= 0, "openPluginDialog exists");
  const openFn = main.slice(openAt, openAt + 2200);
  assert.match(openFn, /new BrowserWindow/);
  assert.match(openFn, /parent:\s*appWindow/);
  assert.match(openFn, /modal:\s*true/);
  assert.match(openFn, /minion-plugin:\/\//);
  assert.match(openFn, /pluginViews\.set/);
  assert.match(openFn, /\.focus\(\)/, "second open focuses the existing child");
  assert.doesNotMatch(openFn, /loadURL[\s\S]*focus/, "focus path does not reload");
  assert.match(editorHtml, /minion-plugin:\/\/scheduler\/editor\.html|editor\.js/);
  assert.match(main, /minHeight:\s*.*560|DIALOG_MIN_HEIGHT|minHeight:\s*560/);

  // A278 — list stays in the app window; dismiss is the child
  assert.match(pageHtml, /id="new"[^>]*>New schedule</);
  assert.doesNotMatch(pageHtml, /id=["']history["']/);
  assert.doesNotMatch(pageHtml, /id="edSheet"|class="mp-sheet"|id="edBackdrop"/);
  assert.doesNotMatch(pageJs, /coverWindow\(/);
  assert.match(editorHtml, /id="cancelEdit"/);
  assert.match(editorJs, /window\.close\s*\(/);
  assert.match(editorJs, /Escape/);
  assert.match(editorJs, /save/);
  assert.match(main, /hidePluginPage[\s\S]{0,400}closePluginDialog|closePluginDialog[\s\S]{0,200}hidePluginPage/);
  assert.equal(dialogFileRel("editor.html"), "editor.html");
  assert.equal(dialogFileRel("../secret.html"), null);
  assert.equal(dialogFileRel("foo/../../etc/passwd"), null);
  assert.equal(dialogUrl("scheduler", "editor.html", { id: "s1" }), "minion-plugin://scheduler/editor.html?id=s1");
});

test("openPluginDialog child sender closes then creates; topic page still focuses (an)", () => {
  const main = fs.readFileSync(path.join(here, "../main.mjs"), "utf8");
  const ipc = main.match(/ipcMain\.handle\("plugin-open-dialog"[\s\S]*?\n\}\);/)?.[0] ?? "";
  assert.match(ipc, /openPluginDialog\([\s\S]*event\.sender/, "plugin-open-dialog passes event.sender");
  const openAt = main.indexOf("function openPluginDialog");
  assert.ok(openAt >= 0);
  const openFn = main.slice(openAt, openAt + 2800);
  assert.match(openFn, /existing\.webContents/, "existing branch names the child's webContents");
  assert.match(openFn, /sender/, "openPluginDialog distinguishes the sender");
  const childClose = openFn.search(/sender[\s\S]{0,240}\.close\s*\(/);
  assert.ok(childClose >= 0, "child sender closes the live dialog");
  assert.match(openFn, /\.show\(\)\s*;\s*existing\.focus\(\)|existing\.show\(\)[\s\S]{0,80}existing\.focus\(\)/, "topic-page second open still show+focus");
  assert.doesNotMatch(openFn, /loadURL[\s\S]*focus/, "focus path does not reload");
  assert.match(openFn, /new BrowserWindow/, "after close, host still creates");
  assert.match(openFn, /pluginDialogs\.set/, "new window is the one stored");
});

test("scheduler first screen is Calendar Repeat; Custom nested; More options well (spec r)", () => {
  const html = fs.readFileSync(path.join(here, "scheduler/editor.html"), "utf8");
  const js = fs.readFileSync(path.join(here, "scheduler/editor.js"), "utf8");
  const pageJs = fs.readFileSync(path.join(here, "scheduler/page.js"), "utf8");
  const detailsAt = html.indexOf("<details");
  const detailsEnd = html.indexOf("</details>");
  const footAt = html.indexOf('class="mp-sheet-foot"');
  const headAt = html.indexOf('class="mp-sheet-head"');
  assert.ok(detailsAt > 0 && detailsEnd > detailsAt && footAt > detailsAt && headAt > 0, "sheet chrome + well");
  const first = html.slice(html.indexOf("mp-sheet-body"), detailsAt);
  const well = html.slice(detailsAt, detailsEnd);
  const head = html.slice(headAt, html.indexOf("mp-sheet-body"));
  const foot = html.slice(footAt, html.indexOf("<script"));
  const repeatBlock = html.match(/<select[^>]*id="repeat"[^>]*>[\s\S]*?<\/select>/)?.[0]
    ?? html.match(/id="repeat"[\s\S]*?(Custom…|Custom\.\.\.)/)?.[0]
    ?? "";

  // A279 — first screen (More options closed)
  assert.match(html, /<details(?![^>]*\sopen\b)[^>]*>/);
  assert.doesNotMatch(html, /<details[^>]*\sopen\b/);
  assert.match(html, /<summary[^>]*>\s*More options\s*<\/summary>/);
  assert.doesNotMatch(html, /<summary[^>]*>\s*Advanced\s*<\/summary>/);
  assert.match(first, /for="name">Name</);
  assert.match(first, /for="date">Date</);
  assert.match(html, /id="date"[^>]*type="date"|type="date"[^>]*id="date"/);
  assert.match(first, /for="time"|id="time"/);
  assert.match(html, /id="time"[^>]*type="time"|type="time"[^>]*id="time"/);
  assert.match(html, /id="time"[^>]*value="07:30"|value="07:30"[^>]*id="time"/);
  assert.match(first, /for="repeat">Repeat</);
  assert.match(repeatBlock, /Does not repeat/);
  assert.match(repeatBlock, />Daily</);
  assert.match(repeatBlock, /Weekly on /);
  assert.match(repeatBlock, /Every weekday/);
  assert.match(repeatBlock, /Custom…|Custom\.\.\./);
  assert.doesNotMatch(repeatBlock, /value="trigger"/);
  assert.doesNotMatch(first, /<select id="kind">/);
  assert.doesNotMatch(first, /Every day at/);
  assert.doesNotMatch(first, /id="cli"/);
  assert.doesNotMatch(first, /id="account"/);
  assert.doesNotMatch(first, /id="model"/);
  assert.doesNotMatch(first, /id="runHow"/);
  assert.doesNotMatch(first, /id="show"/);
  assert.doesNotMatch(first, /id="enabled"/);
  assert.match(first, /for="project">Project</);
  assert.match(first, /role="combobox"/);
  assert.match(first, /for="prompt">Prompt/);
  assert.match(html, /id="promptAbout"[^>]*class="qbtn"|class="qbtn"[^>]*id="promptAbout"/);
  assert.match(html, /aria-label="Every step of the run goes here\."/);
  assert.doesNotMatch(html, /helpbtn|promptHelp|About Prompt/);
  assert.doesNotMatch(js, /helpbtn|promptHelp|\$\("promptAbout"\)\.onclick/);
  assert.doesNotMatch(head, /id="cancelEdit"/);
  assert.match(foot, /id="cancelEdit"/);
  assert.match(foot, />Cancel</);
  assert.match(foot, /id="save"/);
  assert.match(foot, />Save</);
  assert.doesNotMatch(foot, /id="show"/);
  assert.doesNotMatch(foot, /id="enabled"/);
  assert.doesNotMatch(foot, /id="cmdState"/);
  assert.equal([...first.matchAll(/for="project">Project</g)].length, 1, "one Project label");
  assert.match(js, /kind:\s*["']once["']/);
  assert.match(js, /kind:\s*["']daily["']/);
  assert.match(js, /\["mon",\s*"tue",\s*"wed",\s*"thu",\s*"fri"\]/);
  assert.match(js, /kind:\s*["']weekly["']/);
  assert.doesNotMatch(js, /kind:\s*["']daily["'],\s*time:\s*["']07:30["']/);
  assert.match(pageJs, /width:\s*400/);
  assert.match(pageJs, /minHeight:\s*400/);

  // A280 — Custom nested in this window (spec: Custom recurrence, Ends until/count)
  assert.match(html, />Custom recurrence</);
  assert.match(html, /id="customDlg"/);
  assert.match(html, /Repeat every/);
  assert.match(html, /<option value="minutes">minutes</);
  assert.match(html, /at least 15/);
  assert.match(html, /Repeat on/);
  assert.match(html, />\s*Never\s*</);
  assert.match(html, /occurrences/);
  assert.doesNotMatch(html, /On these dates/);
  assert.match(js, /On these dates/);
  assert.match(html, /id="customDone"/);
  assert.match(html, />Done</);
  assert.match(js, /kind:\s*["']interval["']/);
  assert.match(js, /kind:\s*["']monthly["']/);
  assert.match(js, /kind:\s*["']yearly["']/);
  assert.match(js, /kind:\s*["']dates["']/);
  assert.match(js, /everyMin/);
  assert.match(js, /\buntil:\s*/);
  assert.match(js, /\bcount:\s*/);
  const withoutJobNew = js.replace(/\$\("jobNew"\)\.onclick[\s\S]*?\n\};\n/, "");
  assert.doesNotMatch(withoutJobNew, /minion\.ui\.openDialog|ui\.openDialog/, "Custom stays nested; only #jobNew jumps");
  assert.match(js, /customCancel|customDlg/);

  // A281 — More options well: harness, trigger, SC1; no cadence
  assert.doesNotMatch(well, /<select id="kind">/);
  assert.doesNotMatch(well, /id="repeat"/);
  assert.doesNotMatch(well, /Every day at/);
  assert.match(well, /id="cli"/);
  assert.match(well, /id="account"/);
  assert.match(well, /id="model"/);
  assert.match(well, /id="mode"/);
  assert.match(well, /id="timeout"/);
  assert.match(well, /A scheduled run has no one to approve tools/);
  assert.doesNotMatch(well, /id="modeCaveat"[^>]*\bhidden\b/);
  assert.match(well, /id="runHow"/);
  assert.match(well, />New session</);
  assert.match(well, />Existing session</);
  assert.match(well, /No tmux session in this project/);
  assert.match(well, /id="source"/);
  assert.match(well, /id="event"/);
  assert.match(html + js, /\(none\)/);
  assert.match(html + js, /Runs only when you start it/);
  assert.match(well, /id="show"/);
  assert.match(well, />Show command</);
  assert.match(well, /id="cmdState"/);
  assert.match(html + js, /show the command to enable/);
  assert.match(well, /id="enabled"/);
  assert.match(well, /id="cmd"/);
  const cliAt = well.indexOf('id="cli"');
  const accAt = well.indexOf('id="account"');
  const modelAt = well.indexOf('id="model"');
  const srcAt = well.indexOf('id="source"');
  const showAt = well.indexOf('id="show"');
  const runAt = well.indexOf('id="runHow"');
  const modeAt = well.indexOf('id="mode"');
  const timeoutAt = well.indexOf('id="timeout"');
  assert.ok(cliAt >= 0 && accAt > cliAt && modelAt > accAt, "Agent, Login, then Model");
  assert.ok(modeAt > modelAt && timeoutAt > modeAt, "Permission mode then Timeout");
  assert.ok(runAt > timeoutAt, "Run in after Timeout");
  assert.ok(srcAt > runAt, "Trigger Source is in the well after Run in");
  assert.ok(showAt > srcAt, "Show command after Trigger");
  assert.match(js, /enabled:\s*\$\("[^"]+"\)\.open\s*\?\s*\$\("enabled"\)\.checked\s*:\s*false/);
  assert.match(js, /kind:\s*["']trigger["']/);
  assert.match(js, /On a trigger/);
});

test("a hidden topic (sidebar false, parent): a fourth topic reached by ui.openTopic, not listed in the sidebar; the rules around it", async () => {
  const T = (id, extra = {}) => ({ id, label: id.toUpperCase(), page: `${id}.html`, ...extra });
  const tree = makeTree({
    hid: pkg("hid", { contributes: { topics: [T("a"), T("b"), T("c"), T("d", { sidebar: false, parent: "b" })] } }),
    four: pkg("four", { contributes: { topics: [T("a"), T("b"), T("c"), T("d")] } }),
    five: pkg("five", { contributes: { topics: [T("a"), T("b"), T("c"), T("d", { sidebar: false }), T("e", { sidebar: false })] } }),
    noparent: pkg("noparent", { contributes: { topics: [T("a"), T("d", { sidebar: false, parent: "zzz" })] } }),
    chain: pkg("chain", { contributes: { topics: [T("a"), T("d", { sidebar: false }), T("e", { sidebar: false, parent: "d" })] } }),
    self: pkg("self", { contributes: { topics: [T("a", { parent: "a" })] } }),
    alone: pkg("alone", { contributes: { topics: [T("a", { sidebar: false })] } }),
    bad: pkg("bad", { contributes: { topics: [T("a", { sidebar: "no" })] } }),
  });
  for (const f of ["hid", "four", "five", "noparent", "chain", "self", "alone", "bad"]) for (const t of ["a", "b", "c", "d", "e"]) fs.writeFileSync(path.join(tree.bundledDir, f, `${t}.html`), "<!doctype html>");
  const world = makeWorld();
  const opened = [];
  const host = mk(tree, { fork: world.fork, services: { openTopic: (v) => opened.push(v), log: () => {} } });
  await host.start();
  const s = (id) => byId(host, id);
  assert.notEqual(s("hid").status, "invalid", s("hid").reason);
  assert.deepEqual(s("hid").topics.map((t) => [t.id, t.sidebar, t.parent ?? null]), [["a", true, null], ["b", true, null], ["c", true, null], ["d", false, "b"]]);
  assert.match(s("four").reason, /1 to 3/, "four sidebar topics are still too many");
  assert.match(s("five").reason, /1 to 3/, "at most one more than the sidebar's three");
  assert.match(s("noparent").reason, /parent/);
  assert.match(s("chain").reason, /parent/, "a parent is itself in the sidebar");
  assert.match(s("self").reason, /parent/);
  assert.match(s("alone").reason, /sidebar/);
  assert.match(s("bad").reason, /sidebar/);
  await host.enable("hid", { consent: true });
  await settle();
  await world.last().plugin.call("ui.openTopic", { topic: "d", open: "a-0123456789ab" });
  assert.deepEqual(opened, [{ id: "hid", topic: "d", open: "a-0123456789ab" }]);
  await host.stop();
});

// ---- E50 (BR9, BR11): contributes.hubOps, hub.op and hub.open ----
test("hubOps: plain names, at most 8, distinct; a declared op creates no record kind and no hubKinds are needed (BR11)", async () => {
  const tree = makeTree({
    good: pkg("good", { contributes: { hubOps: ["browser_open", "a", "x9_y"] } }),
    upper: pkg("upper", { contributes: { hubOps: ["Browser_open"] } }),
    dash: pkg("dash", { contributes: { hubOps: ["browser-open"] } }),
    digit: pkg("digit", { contributes: { hubOps: ["9lives"] } }),
    long: pkg("long", { contributes: { hubOps: ["a".repeat(33)] } }),
    nine: pkg("nine", { contributes: { hubOps: Array.from({ length: 9 }, (_, i) => `op${i}`) } }),
    dupe: pkg("dupe", { contributes: { hubOps: ["same", "same"] } }),
    notlist: pkg("notlist", { contributes: { hubOps: "browser_open" } }),
  });
  const kinds = [];
  const ops = [];
  const host = mk(tree, { fork: () => assert.fail("nothing starts"), services: { registerKind: (k) => kinds.push(k), registerOp: (n, id) => ops.push([n, id]), unregisterOp() {} } });
  await host.start();
  assert.equal(byId(host, "good").status, "disabled", "valid");
  for (const id of ["upper", "dash", "digit", "long", "nine", "dupe", "notlist"]) assert.match(byId(host, id).reason, /hubOps is a list of at most 8/, id);
  const eight = makeTree({ eight: pkg("eight", { contributes: { hubOps: Array.from({ length: 8 }, (_, i) => `op${i}`) } }) });
  const h8 = mk(eight, { fork: () => assert.fail("nothing starts") });
  await h8.start();
  assert.equal(byId(h8, "eight").status, "disabled", "8 is allowed");
  // enabling registers the op names with the hub and no kind
  const world = makeWorld();
  const t2 = makeTree({ good: pkg("good", { contributes: { hubOps: ["browser_open", "a"] } }) });
  const h2 = mk(t2, { fork: world.fork, services: { registerKind: (k) => kinds.push(k), registerOp: (n, id) => ops.push([n, id]), unregisterOp: () => {}, log() {} } });
  await h2.start();
  await h2.enable("good", { consent: true });
  assert.deepEqual(ops, [["browser_open", "good"], ["a", "good"]]);
  assert.deepEqual(kinds, [], "H4's allow-lists are untouched: an op is not a record kind");
  await h2.stop();
});

test("hub.op: refused for a name the manifest did not declare; allowed for one it did; the host calls it with an 8 s budget and wants an object back", async () => {
  const dropped = [];
  const { host, proc, clock } = await running({ registerOp() {}, unregisterOp: (n) => dropped.push(n) }, { contributes: { topic: { label: "P" }, hubOps: ["do_it", "slow"] } });
  await assert.rejects(proc.plugin.call("reg", { type: "hubOp", key: "other_op", regId: 1 }), /permission denied: hubOps/);
  await proc.plugin.call("reg", { type: "hubOp", key: "do_it", regId: 2 });
  await proc.plugin.call("reg", { type: "hubOp", key: "slow", regId: 3 });
  assert.deepEqual([...host._reg("plug").opNames].sort(), ["do_it", "slow"]);

  proc.onRequest = (m) => (m === "op" ? { tabId: 1 } : null);
  assert.deepEqual(await host.op("plug", "do_it", { a: 1 }, { src: "mcp:claude" }), { tabId: 1 });
  proc.onRequest = () => [1, 2];
  await assert.rejects(host.op("plug", "do_it", {}, {}), /gave no answer/, "an array is not an object reply");
  proc.onRequest = () => "text";
  await assert.rejects(host.op("plug", "do_it", {}, {}), /gave no answer/);
  await assert.rejects(host.op("plug", "other_op", {}, {}), /not running/, "an op the plugin never registered is not served");
  proc.onRequest = () => new Promise(() => {});
  let verdict = "pending";
  host.op("plug", "slow", {}, {}).then(() => { verdict = "ok"; }, (e) => { verdict = e.message; });
  await clock.advance(7999);
  assert.equal(verdict, "pending");
  await clock.advance(1);
  assert.match(verdict, /did not answer in time/);
  await proc.plugin.call("unreg", { regId: 2 });
  assert.deepEqual([...host._reg("plug").opNames], ["slow"]);
});

test("hub.open: only a plugin granted tabs: \"open\" may ask for a tab (declaring hubOps is not enough), and what it asks is handed to the hub's link", async () => {
  const asked = [];
  const { proc } = await running({ linkOpen: async (profile, url) => { asked.push([profile, url]); return { tabId: 1, windowId: 2 }; }, registerOp() {}, unregisterOp() {} }, { permissions: { tabs: "open" }, contributes: { topic: { label: "P" }, hubOps: ["browser_open"] } });
  assert.deepEqual(await proc.plugin.call("hub.open", { profile: "p".repeat(26), url: "https://claude.ai/" }), { tabId: 1, windowId: 2 });
  assert.deepEqual(asked, [["p".repeat(26), "https://claude.ai/"]]);
  await assert.rejects(proc.plugin.call("hub.open", { profile: 5, url: "x" }), /needs a profile and an address/);
  const none = await running({ linkOpen: async () => assert.fail("not asked") });
  await assert.rejects(none.proc.plugin.call("hub.open", { profile: "p", url: "https://claude.ai/" }), /permission denied: tabs/);
  const opsOnly = await running({ linkOpen: async () => assert.fail("not asked") }, { contributes: { topic: { label: "P" }, hubOps: ["browser_open"] } });
  await assert.rejects(opsOnly.proc.plugin.call("hub.open", { profile: "p", url: "https://claude.ai/" }), /permission denied: tabs/, "a third-party plugin declaring hub ops cannot open tabs without the consented permission");
});

test("the real shim: a forked plugin answers a declared op with the asking runtime, and its hub.open goes to the host's link", async () => {
  const tree = makeTree();
  const dir = path.join(tree.bundledDir, "opsy");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(pkg("opsy", { defaultEnabled: true, permissions: { tabs: "open" }, contributes: { hubOps: ["echo_op"] } })));
  fs.writeFileSync(path.join(dir, "index.mjs"), 'export default async (minion) => { minion.hub.op("echo_op", async (args, ctx) => ({ got: args, from: ctx.src, opened: await minion.hub.open("p".repeat(26), "https://claude.ai/x") })); };\n');
  const ops = new Map();
  const host = createPluginHost({
    ...tree, shimPath, fork: nodeFork(child_process), timing: { pingMs: 5000, stopMs: 500, callMs: 3000, startMs: 5000 },
    services: { registerOp: (n, id) => ops.set(n, id), unregisterOp: (n) => ops.delete(n), linkOpen: async (profile, url) => ({ tabId: 3, windowId: 4, profile, url }), log() {} },
  });
  try {
    await host.start();
    for (let i = 0; i < 300 && !(host._reg("opsy")?.opNames.has("echo_op")); i++) await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual([...ops], [["echo_op", "opsy"]]);
    assert.deepEqual(await host.op("opsy", "echo_op", { n: 1 }, { src: "mcp:codex" }), { got: { n: 1 }, from: "mcp:codex", opened: { tabId: 3, windowId: 4, profile: "p".repeat(26), url: "https://claude.ai/x" } });
  } finally {
    await host.stop();
  }
});

// ---- docs/specs/minion-modules.md: slots ----
test("slots: a plugin fills only slots it declared, per subject, cleaned; owners read running plugins' fills only; a stop clears them", async () => {
  const { host, proc } = await running({}, { permissions: { accounts: "read" }, contributes: { glance: { title: "Activity" }, topic: { label: "P" }, fills: ["account.card"] } });
  await proc.plugin.call("ui.fill", { slot: "account.card", subject: "k3f9a2c1", rows: [{ label: "minion", status: "working", open: "pid-7", junk: "<b>" }] });
  assert.deepEqual(host.filled("account.card", "k3f9a2c1"), [{ plugin: "plug", title: "Activity", rows: [{ label: "minion", status: "working", open: "pid-7" }] }]);
  assert.deepEqual(host.filled("account.card", "other"), [], "another subject: nothing");
  await assert.rejects(proc.plugin.call("ui.fill", { slot: "project.page", subject: "x", rows: [] }), /permission denied: fills/);
  await assert.rejects(proc.plugin.call("ui.fill", { slot: "account.card", subject: "../x", rows: [] }), /subject id/);
  await proc.plugin.call("ui.fill", { slot: "account.card", subject: "k3f9a2c1", rows: [] });
  assert.deepEqual(host.filled("account.card", "k3f9a2c1"), [], "empty rows clear it");
  // project.page: filler needs projects:"read"; rows come back for that project id only, and a stop clears them.
  const pp = await running({}, { permissions: { projects: "read" }, contributes: { glance: { title: "Activity" }, topic: { label: "P" }, fills: ["project.page"] } });
  await pp.proc.plugin.call("ui.fill", { slot: "project.page", subject: "p1", rows: [{ label: "claude", status: "working", value: "working", open: "agent-7-1000" }] });
  assert.deepEqual(pp.host.filled("project.page", "p1"), [{ plugin: "plug", title: "Activity", rows: [{ label: "claude", status: "working", value: "working", open: "agent-7-1000" }] }]);
  assert.deepEqual(pp.host.filled("project.page", "p2"), []);
  await pp.host.disable("plug");
  assert.deepEqual(pp.host.filled("project.page", "p1"), [], "a stopped plugin leaves nothing behind");
  const noProj = await running({}, { contributes: { topic: { label: "P" }, fills: ["project.page"] } });
  await assert.rejects(noProj.proc.plugin.call("ui.fill", { slot: "project.page", subject: "p1", rows: [{ label: "x" }] }), /permission denied: projects/);
  // openProject: the Projects list (null) or one project by id, projects:"read" only, ids shaped like other subjects.
  const opened = [];
  const op = await running({ openProject: (id) => opened.push(id) }, { permissions: { projects: "read" } });
  await op.proc.plugin.call("ui.openProject", { id: "p1" });
  await op.proc.plugin.call("ui.openProject", { id: null });
  await assert.rejects(op.proc.plugin.call("ui.openProject", { id: "../x" }), /project id/);
  assert.deepEqual(opened, ["p1", null]);
  const noOp = await running({ openProject: () => assert.fail("denied") }, {});
  await assert.rejects(noOp.proc.plugin.call("ui.openProject", { id: "p1" }), /permission denied: projects/);
  await proc.plugin.call("ui.fill", { slot: "account.card", subject: "k3f9a2c1", rows: [{ label: "again" }] });
  await host.disable("plug");
  assert.deepEqual(host.filled("account.card", "k3f9a2c1"), [], "a stopped plugin leaves nothing behind");
  const noAcc = await running({}, { contributes: { topic: { label: "P" }, fills: ["account.card"] } });
  await assert.rejects(noAcc.proc.plugin.call("ui.fill", { slot: "account.card", subject: "k", rows: [{ label: "x" }] }), /permission denied: accounts/);
});
test("slots: a manifest may only fill known slots", () => {
  const tree = makeTree({ bad: pkg("bad", { contributes: { fills: ["nowhere"] } }) });
  const r = readPlugin(path.join(tree.bundledDir, "bad"), "bad");
  assert.match(r.error ?? r.reason ?? JSON.stringify(r), /fills lists known slots/);
});

test("a page sets its own plugin's preferences through the form's cleaning; a bad value or an unknown id is refused (2026-12-15)", async () => {
  const seen = [];
  const prefs = [{ id: "secs", type: "number", title: "Seconds", default: 30, min: 5, max: 600 }, { id: "on", type: "boolean", title: "On", default: false }, { id: "mode", type: "choice", title: "Mode", options: ["a", "b"], default: "a" }];
  const { host } = await running({ prefsChanged: (id, v) => seen.push([id, v]) }, { contributes: { topic: { label: "P", prefs: "page" }, preferences: prefs } });
  const got = host.pagePrefs("plug");
  assert.deepEqual(got.values, { secs: 30, on: false, mode: "a" });
  assert.equal(got.preferences.length, 3);
  assert.equal(host.pageSetPref("plug", "secs", 9999).secs, 600, "clamped like the host form");
  assert.equal(host.pageSetPref("plug", "on", true).on, true);
  assert.equal(seen.at(-1)[0], "plug", "the page is told");
  for (const [id, v] of [["secs", "lots"], ["on", "yes"], ["mode", "c"], ["secs", null]]) assert.throws(() => host.pageSetPref("plug", id, v), /not a valid value/, id);
  assert.throws(() => host.pageSetPref("plug", "nope", 1), /no preference/);
  assert.throws(() => host.pageSetPref("other", "secs", 1), /is off/);
  assert.throws(() => host.pagePrefs("other"), /is off/);
  assert.equal(host.pagePrefs("plug").values.secs, 600, "a refused call changed nothing");
});

test("glance row account: a valid id kept only with accounts:read, garbage dropped", () => {
  const rows = [{ label: "a", account: "k3f9a2c1" }, { label: "b", account: "<x>" }, { label: "c", account: 5 }, { label: "d", account: "x".repeat(65) }];
  assert.deepEqual(cleanGlanceRows(rows, { accounts: true }).map((r) => r.account), ["k3f9a2c1", undefined, undefined, undefined]);
  assert.deepEqual(cleanGlanceRows(rows).map((r) => r.account), [undefined, undefined, undefined, undefined], "no accounts:read, no account");
});

test("T-SCHED-WHERE: projects.add / ui.pickFolder; write includes list (v)", async () => {
  const hostSrc = fs.readFileSync(path.join(here, "host.mjs"), "utf8");
  const shimSrc = fs.readFileSync(path.join(here, "shim.mjs"), "utf8");
  const manSrc = fs.readFileSync(path.join(here, "manifest.mjs"), "utf8");
  const schedPkg = JSON.parse(fs.readFileSync(path.join(here, "scheduler/package.json"), "utf8"));
  const editorHtml = fs.readFileSync(path.join(here, "scheduler/editor.html"), "utf8");
  const editorJs = fs.readFileSync(path.join(here, "scheduler/editor.js"), "utf8");
  assert.match(hostSrc, /case "projects\.add"/);
  assert.match(hostSrc, /case "ui\.pickFolder"/);
  assert.match(shimSrc, /add:\s*\(/);
  assert.match(shimSrc, /pickFolder/);
  assert.match(manSrc, /"write"/);
  assert.equal(schedPkg.minion.permissions.projects, "write");
  assert.deepEqual(describePermissions({ projects: "write" }), ["Read and add to your projects list"]);
  assert.deepEqual(describePermissions({ projects: "read" }), ["Read your projects list"]);
  assert.match(editorHtml, />Agents</);
  assert.match(editorHtml, />Projects</);
  assert.match(editorHtml, />New</);
  assert.match(editorHtml, />Folder</);
  assert.match(editorJs, /tmuxAgents/);
  assert.doesNotMatch(editorJs, /fs\.mkdir|mkdirSync/);
  assert.match(editorJs, /No projects yet\. New or Folder, or add one in Projects\./);
  assert.match(editorJs, /No live agents in tmux\./);
  assert.match(editorJs, /pointerdown/);
  const listed = [{ id: "p1", name: "iahp", path: "/src/iahp" }];
  const added = [];
  const picked = [];
  const write = await running({
    projects: () => listed,
    projectsAdd: (a) => {
      if (String(a?.path) === process.env.HOME) throw new Error("the home folder is too big to search; pick a folder inside it");
      added.push(a);
      return { id: "p2", name: path.basename(a.path), path: a.path };
    },
    pickFolder: (a) => { picked.push(a); return a?.create ? "/tmp/new-proj" : "/tmp/exist-proj"; },
  }, { permissions: { projects: "write" } });
  assert.deepEqual(await write.proc.plugin.call("projects.list"), listed, "write still lists");
  assert.deepEqual(await write.proc.plugin.call("projects.add", { path: "/tmp/exist-proj" }), { id: "p2", name: "exist-proj", path: "/tmp/exist-proj" });
  assert.equal(await write.proc.plugin.call("ui.pickFolder", { create: true }), "/tmp/new-proj");
  await assert.rejects(write.proc.plugin.call("projects.add", { path: process.env.HOME }), /the home folder is too big to search; pick a folder inside it/);
  const read = await running({
    projects: () => listed,
    projectsAdd: () => assert.fail("read must not add"),
    pickFolder: () => assert.fail("read must not pick"),
  }, { permissions: { projects: "read" } });
  assert.deepEqual(await read.proc.plugin.call("projects.list"), listed, "read still lists");
  await assert.rejects(read.proc.plugin.call("projects.add", { path: "/x" }), /permission denied: projects/);
  await assert.rejects(read.proc.plugin.call("ui.pickFolder", {}), /permission denied: projects/);
  const none = await running({ projects: () => listed }, { permissions: { notify: true } });
  await assert.rejects(none.proc.plugin.call("projects.list"), /permission denied: projects/);
});

test("T-SCHED-WHERE: R28 addProject lists an unmarked dir and refuses home", async () => {
  const { addProject } = await import("../projects/registry.mjs");
  const home = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "mw-r28-home-"));
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "mw-r28-"));
  const unmarked = path.join(dir, "plain");
  fs.mkdirSync(unmarked);
  const r = addProject({ version: 2, folders: [], ignored: [], ignoredSuggestions: [], primary: {}, splits: [], found: {} }, unmarked, { home });
  assert.equal(r.ok, true, r.why);
  assert.deepEqual(r.reg.found[unmarked].projects, [unmarked]);
  const homeHit = addProject(r.reg, home, { home });
  assert.equal(homeHit.ok, false);
  assert.match(homeHit.why, /the home folder is too big to search; pick a folder inside it/);
  const missing = path.join(dir, "new-one");
  const made = addProject(r.reg, missing, { home, create: true, mkdir: (p) => fs.mkdirSync(p) });
  assert.equal(made.ok, true, made.why);
  assert.equal(fs.statSync(missing).isDirectory(), true);
  const deep = path.join(dir, "nope", "nested");
  const deepHit = addProject(r.reg, deep, { home, create: true, mkdir: (p) => fs.mkdirSync(p) });
  assert.equal(deepHit.ok, false);
});

test("T-SCHED-JOBS: bundled scheduler is 2 sidebar topics + hidden job (w)", () => {
  const schedPkg = JSON.parse(fs.readFileSync(path.join(here, "scheduler/package.json"), "utf8"));
  const c = schedPkg.minion.contributes;
  assert.equal(c.topic, undefined, "no singular topic");
  assert.ok(Array.isArray(c.topics), "contributes.topics");
  assert.deepEqual(c.topics.map((t) => t.id), ["scheduler", "jobs", "job"]);
  assert.notEqual(c.topics[0].sidebar, false);
  assert.equal(c.topics[0].header, "own");
  assert.equal(c.topics[0].prefs, true);
  assert.notEqual(c.topics[1].sidebar, false);
  assert.equal(c.topics[1].header, "own");
  assert.equal(c.topics[1].page, "jobs.html");
  assert.equal(c.topics[2].sidebar, false);
  assert.equal(c.topics[2].parent, "jobs");
  assert.equal(c.topics[2].header, "own");
  assert.equal(c.topics[2].page, "job.html");
  assert.equal(c.glance.topic, "jobs");
  assert.equal(c.glance.title, "Scheduled");
  assert.equal(schedPkg.minion.permissions.projects, "write");
  assert.deepEqual(schedPkg.minion.permissions.exec, ["claude", "grok", "tmux"]);
  const r = readPlugin(path.join(here, "scheduler"), "scheduler");
  assert.equal(r.ok, true, r.reason);
  const ts = topicsOf(r.manifest.contributes);
  const side = ts.filter((t) => t.sidebar !== false);
  const hid = ts.filter((t) => t.sidebar === false);
  assert.deepEqual(side.map((t) => t.id), ["scheduler", "jobs"]);
  assert.deepEqual(hid.map((t) => [t.id, t.parent]), [["job", "jobs"]]);
});

// E74 review round (b159aca finding 4). NO-FOLD: a page's refresh of a process-reading plugin runs the host's one round (live.poke) before the handler.
test("E74 fix 4: refresh on a plugin that reads processes pokes the host's round, and the round's live event reaches it before the call", async () => {
  const seen = [];
  let host;
  const livePoke = async () => { seen.push("poke"); host.liveChanged({ status: "ok", rows: [], list: [], at: 1 }); };
  const r = await running({ livePoke }, { permissions: { processes: "read" } });
  host = r.host;
  await r.proc.plugin.call("reg", { type: "on", key: "live", regId: 1 });
  await r.proc.plugin.call("reg", { type: "handle", key: "refresh", regId: 2 });
  await r.proc.plugin.call("reg", { type: "handle", key: "other", regId: 3 });
  r.proc.onRequest = (m) => { seen.push(m); return "ok"; };
  r.proc.plugin.onNotify = (e) => seen.push(e);
  await host.callPlugin("plug", "refresh", []);
  assert.deepEqual(seen.filter((x) => x !== "live"), ["poke", "handle"]);
  await host.callPlugin("plug", "other", []);
  assert.equal(seen.filter((x) => x === "poke").length, 1, "only refresh pokes");
});
