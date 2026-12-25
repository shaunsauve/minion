// E80 S1 (docs/specs/agent-proxy.md, A348-A350): the extension half of the side panel, with no browser. background.js runs in a vm with a fake `chrome`;
// panel.js is loaded without a document, which exposes only its pure functions. The real-browser leg is the sandboxed Chromium run.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ext = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "extension");
const src = (f) => fs.readFileSync(path.join(ext, "lib", f), "utf8");

function boot() {
  const native = [];
  let connectNativeCalls = 0;
  const nativePort = { onMessage: { addListener: (fn) => { nativePort.deliver = fn; } }, onDisconnect: { addListener: (fn) => { nativePort.disconnect = fn; } }, postMessage: (m) => native.push(JSON.parse(JSON.stringify(m))) };
  let onConnect = null;
  const chrome = {
    runtime: { getURL: (p) => `chrome-extension://x/${p}`, lastError: null, onMessage: { addListener() {} }, onConnect: { addListener: (fn) => { onConnect = fn; } }, connectNative: () => { connectNativeCalls++; return nativePort; } },
    tabs: { create: async () => ({}), query: async () => [], onCreated: { addListener() {} }, onRemoved: { addListener() {} }, onActivated: { addListener() {} }, onUpdated: { addListener() {} } },
    alarms: { onAlarm: { addListener() {} }, get: async () => ({}), create() {} },
    action: { onClicked: { addListener() {} }, setBadgeText() {}, setBadgeBackgroundColor() {}, setTitle() {} },
    storage: { local: { get: async (k) => ({ [k]: undefined }), set: async () => {} } },
  };
  const ctx = vm.createContext({ chrome, document: {}, crypto: globalThis.crypto, URL, TextEncoder, console, fetch: async () => ({ ok: true, json: async () => [] }), setTimeout: (fn, ms) => setTimeout(fn, ms >= 1000 ? 100000 : ms), clearTimeout, importScripts: (...fs_) => { for (const f of fs_) vm.runInContext(src(f), ctx); } });
  vm.runInContext(src("background.js"), ctx);
  const panelPort = (name) => {
    const got = [];
    const port = { name, postMessage: (m) => got.push(JSON.parse(JSON.stringify(m))), onMessage: { addListener: (fn) => { port.say = fn; } }, onDisconnect: { addListener: (fn) => { port.close = fn; } } };
    onConnect(port);
    return { port, got };
  };
  return { native, nativePort, panelPort, tick: () => new Promise((r) => setImmediate(r)) };
}

test("A348/A349: a panel port's requests go up the one native port, answers and pane frames come back to that panel, and closing the port stops the view", async () => {
  const b = boot();
  const p = b.panelPort("panel:5");
  p.port.say({ op: "panel", id: 1, req: "sessions", args: {} });
  await b.tick();
  const up = b.native.find((m) => m.op === "panel");
  assert.deepEqual({ req: up.req, args: up.args }, { req: "sessions", args: {} });
  b.nativePort.deliver({ op: "panel", id: up.id, ok: true, result: { tmux: true, sessions: [] } });
  assert.deepEqual(p.got.at(-1), { op: "panel", id: 1, ok: true, result: { tmux: true, sessions: [] } });

  p.port.say({ op: "panel", id: 2, req: "view", args: { sessionId: "$1", visible: true } });
  await b.tick();
  b.nativePort.deliver({ op: "pane", sessionId: "$1", cols: 80, rows: 24, text: "hi" });
  assert.deepEqual(p.got.at(-1), { op: "pane", sessionId: "$1", cols: 80, rows: 24, text: "hi" });
  const other = b.panelPort("panel:6");
  b.nativePort.deliver({ op: "pane", sessionId: "$1", cols: 80, rows: 24, text: "again" });
  assert.equal(other.got.some((m) => m.op === "pane"), false, "only the panel that is viewing gets the frames");

  p.port.close();
  await b.tick();
  const last = b.native.at(-1);
  assert.equal(last.op, "panel");
  assert.deepEqual({ req: last.req, args: last.args }, { req: "view", args: { sessionId: null } });
  // a port that is not a panel is ignored, and the extension never runs a program
  const stray = b.panelPort("something-else");
  assert.equal(stray.port.say, undefined, "no listener is attached to a port that is not a panel");
});

test("A350: when the native port drops, a waiting panel request is answered native:false with the browser's own reason", async () => {
  const b = boot();
  const p = b.panelPort("panel:1");
  p.port.say({ op: "panel", id: 4, req: "sessions", args: {} });
  await b.tick();
  b.nativePort.disconnect();
  const r = p.got.find((m) => m.id === 4);
  assert.equal(r.ok, false);
  assert.equal(r.native, false);
});

test("A350: the panel says exactly what to do for each not-connected state and nothing else", () => {
  const ctx = vm.createContext({});
  vm.runInContext(src("panel.js"), ctx);
  const P = ctx.MinionPanel;
  assert.equal(P.browserName({ userAgent: "Mozilla/5.0 Chrome/146", brave: undefined }), "chrome");
  assert.equal(P.browserName({ userAgent: "Mozilla/5.0 Chrome/146 Edg/146" }), "edge");
  assert.equal(P.browserName({ userAgent: "Mozilla/5.0 Firefox/130" }), "firefox");
  assert.equal(P.notice({ ok: false, native: false }, "chrome"), "Minion isn't connected to this browser. In Minion, open Browsers and install for chrome, or run `minion install --browser chrome`.");
  assert.equal(P.notice({ ok: false, error: "Minion is not running; nothing was recorded." }, "chrome"), "Open Minion to use the side panel.");
  assert.equal(P.notice({ ok: true, result: { tmux: false, sessions: [] } }, "chrome"), "Minion needs tmux for side-panel sessions (`brew install tmux`).");
  assert.equal(P.notice({ ok: true, result: { tmux: true, sessions: [] } }, "chrome"), null);
  assert.match(P.notice({ ok: false, error: "that session is not one of the listed agent sessions" }, "chrome"), /listed agent sessions/);
});

test("S2: the Start form's project filter shows only with more than 8 projects, and a login is offered only for its own CLI", () => {
  const ctx = vm.createContext({});
  vm.runInContext(src("panel.js"), ctx);
  const P = ctx.MinionPanel;
  const few = [{ name: "api", path: "/a" }, { name: "site", path: "/s" }];
  assert.equal(P.filterProjects(few, "zzz").length, 2, "no filtering with eight or fewer");
  const many = Array.from({ length: 9 }, (_, i) => ({ name: `p${i}`, path: `/w/p${i}` }));
  assert.deepEqual(P.filterProjects(many, "P3").map((p) => p.name), ["p3"]);
  assert.equal(P.filterProjects(many, "").length, 9);
  assert.deepEqual(P.accountsFor([{ id: "1", provider: "claude" }, { id: "2", provider: "grok" }], "grok").map((a) => a.id), ["2"]);
});

test("S1: the manifests carry the side panel, the popup offers it, and the extension source starts no process (AP1)", () => {
  const chromium = JSON.parse(fs.readFileSync(path.join(ext, "apps", "chromium", "manifest.json"), "utf8"));
  assert.ok(chromium.permissions.includes("sidePanel"));
  assert.equal(chromium.side_panel.default_path, "panel.html");
  assert.match(src("popup.html"), /Open side panel/);
  const code = ["background.js", "panel.js", "popup.js"].map(src).join("\n").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  assert.deepEqual([...code.matchAll(/connectNative|child_process|\bspawn\b|\bexec\(/g)].map((m) => m[0]), ["connectNative"], "the one native port and nothing that runs a program");
});

// ---- E80 S1 review fixes: the panel page itself, with a fake document ----
function bootPage() {
  const els = new Map();
  const mk = (id) => ({ id, textContent: "", hidden: false, value: "", handlers: {}, children: [], addEventListener(t, f) { this.handlers[t] = f; }, appendChild(c) { this.children.push(c); } });
  const el = (id) => { if (!els.has(id)) els.set(id, mk(id)); return els.get(id); };
  const sent = [];
  const port = { onMessage: { addListener: (f) => { port.deliver = f; } }, onDisconnect: { addListener: (f) => { port.drop = f; } }, postMessage: (m) => sent.push(JSON.parse(JSON.stringify(m))) };
  const timers = [];
  const document = { getElementById: el, createElement: () => mk("x"), addEventListener() {}, visibilityState: "visible" };
  const chrome = { runtime: { connect: () => port }, windows: { getCurrent: async () => ({ id: 1 }) } };
  const ctx = vm.createContext({ document, chrome, navigator: { userAgent: "Chrome/1" }, location: { search: "?windowId=1" }, setInterval: (f) => { timers.push(f); return 1; }, clearInterval() {}, console, Promise });
  vm.runInContext(src("panel.js"), ctx);
  const tick = () => new Promise((r) => setImmediate(r));
  const answer = (ok, extra = {}) => { const m = sent.filter((x) => x.op === "panel").at(-1); port.deliver({ op: "panel", id: m.id, ok, ...extra }); return m; };
  return { el, sent, port, timers, tick, answer };
}

test("review 2: while a session is open the panel re-sends view each beat; when the link was down it shows the notice, not the stale frame, and the frame comes back after", async () => {
  const p = bootPage();
  await p.tick(); await p.tick();
  p.answer(true, { result: { tmux: true, sessions: [{ id: "$1", name: "api", cli: "claude", project: "/p" }] } });
  await p.tick();
  p.el("rows").children[0].children[1].handlers.click();
  p.answer(true, { result: { intervalMs: 250 } });
  p.port.deliver({ op: "pane", sessionId: "$1", cols: 1, rows: 1, text: "SCREEN" });
  assert.equal(p.el("term").textContent, "SCREEN");

  const views = () => p.sent.filter((m) => m.req === "view" && m.args.sessionId === "$1").length;
  const v0 = views();
  p.timers[0]();                       // the beat while all is well
  assert.equal(views(), v0 + 1, "view is sent again for the open session");
  p.answer(false, { error: "Minion is not running; nothing was recorded." });
  await p.tick();
  assert.equal(p.el("notice").textContent, "Open Minion to use the side panel.");
  assert.equal(p.el("term").textContent, "", "no stale frame under the notice");

  p.timers[0]();                       // the link is back
  p.answer(true, { result: { intervalMs: 250 } });
  await p.tick();
  assert.equal(p.el("notice").textContent, "");
  p.port.deliver({ op: "pane", sessionId: "$1", cols: 1, rows: 1, text: "NEW" });
  assert.equal(p.el("term").textContent, "NEW");
});

test("review 5: the compose box sends one line: newlines become spaces and control bytes are dropped", async () => {
  const p = bootPage();
  await p.tick(); await p.tick();
  p.answer(true, { result: { tmux: true, sessions: [{ id: "$1", name: "api", cli: "claude", project: "/p" }] } });
  await p.tick();
  p.el("rows").children[0].children[1].handlers.click();
  p.el("line").value = "a\nb\x03c";
  p.el("compose").handlers.submit({ preventDefault() {} });
  assert.equal(p.sent.filter((m) => m.req === "keys").at(-1).args.text, "a bc");
});

async function openWatch(p) {
  await p.tick(); await p.tick();
  p.answer(true, { result: { tmux: true, sessions: [{ id: "$1", name: "api", cli: "claude", project: "/p" }] } });
  await p.tick();
  p.el("rows").children[0].children[1].handlers.click();
  p.answer(true, { result: { intervalMs: 250 } });
  p.port.deliver({ op: "pane", sessionId: "$1", cols: 1, rows: 1, text: "SCREEN" });
}

test("review 7: after the session ended the heartbeat stops and the final frame and label stay", async () => {
  const p = bootPage();
  await openWatch(p);
  p.port.deliver({ op: "pane", sessionId: "$1", ended: true });
  assert.equal(p.el("state").textContent, "Session ended");
  const before = p.sent.length;
  p.timers[0]();
  assert.equal(p.sent.length, before, "no view is sent for an ended session");
  assert.equal(p.el("term").textContent, "SCREEN");
  assert.equal(p.el("state").textContent, "Session ended");
});

test("review 7: a refused heartbeat view keeps the screen; only a link-down error clears it", async () => {
  const p = bootPage();
  await openWatch(p);
  p.timers[0]();
  p.answer(false, { error: "that session is not one of the listed agent sessions" });
  await p.tick();
  assert.equal(p.el("term").textContent, "SCREEN", "a refusal does not wipe the screen");
  p.timers[0]();
  p.answer(false, { error: "Minion is not running; nothing was recorded." });
  await p.tick();
  assert.equal(p.el("term").textContent, "", "link down shows the notice instead");
  assert.equal(p.el("notice").textContent, "Open Minion to use the side panel.");
});
