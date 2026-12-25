// E80 S6 (docs/specs/agent-proxy.md S6, AP7, A375): the Firefox build offers only what Firefox can do, and the directions say so. No browser: the pack's manifest,
// extension/lib/panel.grant.js in a vm against a fake `browser` with no `debugger`, page functions run against a tiny fake DOM, and Minion's directions and gate.
// A live Firefox leg is UNAVAILABLE (release Firefox drops unsigned add-ons).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { directionsText, FIREFOX_TOOLS } from "./directions.mjs";
import { createPanel } from "./panel.mjs";
import { makeClock } from "../testkit.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const lib = path.join(root, "extension", "lib");
const JSONF = (p) => JSON.parse(fs.readFileSync(path.join(root, p), "utf8"));
const OFFERED = ["tabs", "snapshot", "screenshot", "click", "type", "scroll", "wait", "navigate", "tab_new", "tab_switch", "tab_close"];
const OMITTED = ["key", "console", "evaluate"];

test("A375: the Firefox manifest has sidebar_action -> panel.html, panel.grant.js in the background scripts before background.js, and no debugger; Chromium keeps its debugger", () => {
  const ff = JSONF("extension/apps/firefox/manifest.json");
  assert.equal(ff.sidebar_action.default_panel, "panel.html");
  assert.ok(!ff.permissions.includes("debugger"));
  const s = ff.background.scripts;
  assert.ok(s.includes("panel.grant.js") && s.indexOf("panel.grant.js") < s.indexOf("background.js"));
  assert.ok(JSONF("extension/apps/chromium/manifest.json").permissions.includes("debugger"));
  assert.ok(fs.existsSync(path.join(root, "extension", "apps", "firefox", "panel.html")));
});

// ---- the extension half ----
const FAKE_DOM = `
class El {
  constructor(tag, attrs = {}, text = "") { this.tagName = tag.toUpperCase(); this.attrs = attrs; this.isContentEditable = attrs.contenteditable === "true"; this.readOnly = !!attrs.readonly; this.disabled = !!attrs.disabled; this.openOrClosedShadowRoot = attrs.shadow ? {} : null; this.type = attrs.type || ""; this.value = attrs.value || ""; this.textContent = text; this.events = []; this.isConnected = true; this.form = null; }
  getAttribute(n) { return Object.hasOwn(this.attrs, n) ? this.attrs[n] : null; }
  focus() { document.activeElement = this.attrs.steals ? document.__all.find((e) => e.attrs.id === this.attrs.steals) : this; }
  scrollIntoView() {}
  getBoundingClientRect() { return { width: 20, height: 10, left: 5, top: 5 }; }
  dispatchEvent(e) { this.events.push(e.type); return true; }
  closest() { return null; }
}
class Event { constructor(type) { this.type = type; } }
class MouseEvent extends Event {}
class KeyboardEvent extends Event {}
globalThis.location = { protocol: "http:" };
const document = globalThis.document = { body: { innerText: "Hello fixture" }, activeElement: null, execCommand: () => false, __all: [], querySelectorAll() { return this.__all.filter((e) => !(e.tagName === "INPUT" && /hidden|file/.test(e.attrs.type || ""))); }, elementFromPoint() { return this.__all[0]; } };
document.activeElement = document.body;
const window = globalThis;
`;

function boot({ debuggerApi = false } = {}) {
  const calls = [];
  const tab = { id: 11, windowId: 1, url: "http://127.0.0.1:8000/p?q=x", title: "T", active: true, status: "complete", incognito: false };
  const bg = { id: 12, windowId: 1, url: "http://127.0.0.1:8000/two", title: "Two", active: false, status: "complete", incognito: false };
  const tabs = new Map([[11, tab], [12, bg]]);
  const ev = () => ({ addListener() {} });
  const pageCtx = vm.createContext({ console });
  pageCtx.globalThis = pageCtx;
  vm.runInContext(FAKE_DOM, pageCtx);
  const el = (tag, attrs, text) => { const e = vm.runInContext("(function(t,a,x){return new El(t,a,x)})", pageCtx)(tag, attrs, text); pageCtx.document.__all.push(e); return e; };
  const fields = { email: el("input", { type: "email", id: "email" }), pw: el("input", { type: "password", id: "pw" }), otp: el("input", { type: "text", autocomplete: "one-time-code" }), file: el("input", { type: "file" }), btn: el("button", {}, "Go"), thief: el("input", { type: "text", steals: "pw" }), host: el("input", { type: "text", id: "host", shadow: true }), thief2: el("input", { type: "text", steals: "host" }), ro: el("input", { type: "text", readonly: true }), off: el("input", { type: "text", disabled: true }), ce: el("div", { contenteditable: "false" }, "x") };
  const browser = {
    runtime: { lastError: null },
    tabs: {
      get: async (id) => { if (!tabs.has(id)) throw new Error("no tab"); return { ...tabs.get(id) }; },
      query: async (q = {}) => [...tabs.values()].filter((t) => (q.windowId === undefined || t.windowId === q.windowId) && (q.active === undefined || t.active === q.active)).map((t) => ({ ...t })),
      captureTab: async (id, o) => { calls.push(["captureTab", id, o]); return "data:image/png;base64,AAAA"; },
      update: async (id, p) => { calls.push(["update", id, p]); return {}; }, create: async () => ({ id: 99 }), remove: async () => {}, onRemoved: ev(),
    },
    windows: { get: async () => ({ id: 1, focused: true, type: "normal" }), onRemoved: ev() },
    scripting: {
      // what the browser does: the function's own text runs in the page's world, so a closure over the extension's variables would fail here
      executeScript: async ({ target, func, args = [], world }) => { calls.push(["script", target.tabId, world]); const f = vm.runInContext("(" + func.toString() + ")", pageCtx); return [{ result: await f(...args) }]; },
    },
  };
  if (debuggerApi) browser.debugger = { onDetach: ev(), onEvent: ev(), attach() {}, detach() {}, sendCommand() {} };
  const ctx = vm.createContext({ URL, console, setTimeout, clearTimeout, OffscreenCanvas: undefined });
  ctx.globalThis = ctx;
  vm.runInContext(fs.readFileSync(path.join(lib, "panel.grant.js"), "utf8"), ctx);
  const sent = [];
  const G = ctx.MinionGrants.create({ api: browser, send: (m) => { sent.push(JSON.parse(JSON.stringify(m))); return true; }, stopUp() {}, shrink: async (b, o) => { calls.push(["shrink", o]); return { data: b, width: 10, height: 10 }; }, settleMs: 0, pollMs: 2 });
  G.granted({ postMessage() {} }, 1, { id: "g1", windowId: 1, session: "api" }, { scripts: true });
  let n = 0;
  const askAs = async (grantId, tool, args = {}) => { const reqId = `r${++n}`; await G.tool({ op: "tool", reqId, grantId, tool, args }); return sent.find((m) => m.reqId === reqId); };
  const ask = (tool, args) => askAs("g1", tool, args);
  return { G, ask, askAs, calls, fields, page: pageCtx.document, location: pageCtx.location, grant: (id) => G.granted({ postMessage() {} }, 1, { id, windowId: 1, session: "api" }, {}) };
}

test("A375: with no debugger the grant module offers exactly the Firefox tools, refuses every other with a plain sentence, and Allow scripts cannot be turned on", async () => {
  const b = boot();
  assert.deepEqual([...b.G.tools()].sort(), [...OFFERED].sort());
  assert.deepEqual([...OFFERED].sort(), [...FIREFOX_TOOLS.map((t) => t.replace(/^browser_/, ""))].sort(), "the directions list is this table");
  assert.equal(b.G.scriptsAllowed("g1"), false, "a tick that reaches this side is ignored");
  for (const t of OMITTED) {
    const r = await b.ask(t, t === "evaluate" ? { script: "1" } : t === "key" ? { key: "Enter" } : {});
    assert.deepEqual([r.ok, r.error], [false, "That tool is not available in Firefox."], t);
  }
  assert.equal((await b.ask("snapshot", { mode: "ax" })).ok, false, "no ax snapshot");
  assert.equal((await b.ask("screenshot", { tabId: 12 })).ok, false, "no background-tab screenshot");
  assert.equal((await b.ask("wait", { for: "ref", value: "e1" })).ok, false);
  assert.equal(boot({ debuggerApi: true }).G.tools().includes("evaluate"), true, "the Chromium table is unchanged");
});

test("A375: text snapshot lists refs; screenshot is captureTab of the front tab; click and type are DOM events with the AP7 refusals checked in the page", async () => {
  const b = boot();
  const snap = await b.ask("snapshot", {});
  assert.equal(snap.ok, true);
  assert.equal(snap.result.page.text, "Hello fixture");
  const refs = Object.fromEntries(snap.result.page.nodes.map((n) => [n.name || n.role, n.ref]));
  assert.ok(snap.result.page.nodes.length >= 3 && snap.result.page.nodes.every((n) => /^e[0-9]+$/.test(n.ref) && n.value === undefined), "no field value is ever listed");
  assert.ok(!snap.result.page.nodes.some((n) => n.role === "file"), "a file input is not offered");

  const shot = await b.ask("screenshot", {});
  assert.deepEqual([shot.ok, shot.result.image.mime], [true, "image/jpeg"]);
  assert.equal(b.calls.find((c) => c[0] === "captureTab")[1], 11);
  assert.deepEqual({ ...b.calls.find((c) => c[0] === "captureTab")[2] }, { format: "png", scale: 1 }, "lossless capture, then shrunk to the 800 KB jpeg the agent gets");
  assert.equal(b.calls.find((c) => c[0] === "shrink")[1].recode, true, "a png is always re-encoded");

  const { fields } = b;
  const nodes = snap.result.page.nodes;
  const refOf = (el) => nodes[Object.values(fields).filter((f) => !(f.attrs.type === "file") && f !== fields.ce).indexOf(el)]?.ref;
  const ok = await b.ask("type", { ref: refOf(fields.email), text: "ann@example.com", submit: false });
  assert.equal(ok.ok, true);
  assert.equal(fields.email.value, "ann@example.com");
  assert.ok(fields.email.events.includes("input") && fields.email.events.includes("change"));
  for (const [name, f] of [["password", fields.pw], ["one-time code", fields.otp]]) {
    const r = await b.ask("type", { ref: refOf(f), text: "secret" });
    assert.equal(r.ok, false, name);
    assert.equal(f.value, "", `${name} stays empty`);
  }
  assert.match((await b.ask("type", { ref: refOf(fields.pw), text: "x" })).error, /password/i);
  // focus moves to a password field while the target was a plain one: judged where it lands
  const stolen = await b.ask("type", { ref: refOf(fields.thief), text: "abc" });
  assert.equal(stolen.ok, false);
  assert.equal(fields.pw.value, "");
  // no focus, no ref
  b.page.activeElement = b.page.body;
  assert.equal((await b.ask("type", { text: "x" })).ok, false);
  // typing with no ref goes to the focused field, and a focused password field is refused
  b.page.activeElement = fields.pw;
  assert.equal((await b.ask("type", { text: "x" })).ok, false);
  assert.equal(fields.pw.value, "");

  const click = await b.ask("click", { ref: refOf(fields.btn) });
  assert.equal(click.ok, true);
  assert.ok(fields.btn.events.includes("click"));
  assert.equal((await b.ask("click", { ref: "e999" })).ok, false, "a ref the page does not hold is stale");
  const viaPoint = await b.ask("click", { x: 5, y: 5 });
  assert.equal(viaPoint.ok, true);
  b.page.__all.unshift(fields.file);
  assert.equal((await b.ask("click", { x: 1, y: 1 })).ok, false, "a click that lands on a file input is refused");
  assert.equal(fields.file.events.length, 0);
});

// ---- Minion's half ----
const PROFILE = "p".repeat(26);
function world(browserName, { projects = false } = {}) {
  const L = [];
  const clock = makeClock();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "s6-"));
  const bin = path.join(dir, "minion");
  fs.writeFileSync(bin, "#!/bin/sh\n", { mode: 0o755 });
  const exec = async (cmd, args) => {
    L.push([cmd, ...args]);
    let out = "";
    if (cmd === "ps") out = "900 800\n800 700\n700 1";
    else if (args[0] === "list-sessions") out = "$1|~|api|~|1000";
    else if (args[0] === "list-panes") out = "$1|~|api|~|%1|~|/work/api|~|claude|~|700";
    return { pid: 1, onOutput: (f) => setImmediate(() => f({ stream: "stdout", data: out })), onExit: (f) => setImmediate(() => setImmediate(() => f({ code: 0 }))) };
  };
  const asked = [];
  const panel = createPanel({ exec, projects: async () => (projects ? [{ id: "p1", name: "api", path: "/work/api" }] : []), accounts: async () => [], dataDir: dir, minionBin: bin, folderExists: () => true, profileInfo: async () => ({ browser: browserName, label: "Work" }),
    ask: async (p, m) => { asked.push(m); return { tabs: [], window: { id: 4 }, grant: {} }; }, push: () => true, setTimer: clock.setTimer, clearTimer: clock.clearTimer, now: clock.now, log() {} });
  const typed = () => L.filter((l) => l[1] === "set-buffer").map((l) => l.at(-1));
  return { panel, L, typed, asked, bin };
}

test("A375: the directions built for Firefox list exactly the Firefox tools and no scripts; Chromium's list is unchanged", () => {
  const ff = directionsText({ bin: "/b/minion", browser: "Firefox", label: "Work", engine: "firefox", scripts: true, binExists: () => true });
  const tools = ff.split("\n").find((l) => l.startsWith("Tools"));
  assert.deepEqual(tools.match(/browser_[a-z_]+/g), FIREFOX_TOOLS);
  for (const t of OMITTED) assert.ok(!ff.includes(`browser_${t}`), t);
  assert.ok(!ff.includes("browser_evaluate") && !ff.includes("Scripts you run"), "Allow scripts is not a Firefox thing");
  const cr = directionsText({ bin: "/b/minion", browser: "Chrome", label: "Work", binExists: () => true });
  assert.ok(cr.includes("browser_console") && cr.includes("browser_key"));
  assert.notEqual(ff, cr);
});

test("A375: on a Firefox profile Hand off types the Firefox directions, drops the scripts tick, and Minion refuses a Chromium-only tool before the browser hears of it", async () => {
  const w = world("Firefox");
  const g = await w.panel.request("attach", { sessionId: "$1", windowId: 4, allowScripts: true, engine: "firefox" }, PROFILE);
  assert.equal(g.grant.scripts, false);
  const [text] = w.typed();
  assert.deepEqual(text.split("\n").find((l) => l.startsWith("Tools")).match(/browser_[a-z_]+/g), FIREFOX_TOOLS);
  for (const tool of ["key", "console", "evaluate"]) {
    await assert.rejects(w.panel.act({ tool, args: tool === "key" ? { key: "a" } : tool === "evaluate" ? { script: "1" } : {} }, { src: "mcp:claude", pid: 900 }), (e) => e.refusal === true && /not available in Firefox/.test(e.message));
  }
  assert.equal(w.asked.length, 0, "nothing reached the browser");
  await w.panel.act({ tool: "tabs", args: {} }, { src: "mcp:claude", pid: 900 });
  assert.equal(w.asked.length, 1);
  const c = world("Chrome");
  await c.panel.request("attach", { sessionId: "$1", windowId: 4, engine: "chromium" }, PROFILE);
  assert.ok(c.typed()[0].includes("browser_console"));
  await c.panel.act({ tool: "console", args: {} }, { src: "mcp:claude", pid: 900 });
  assert.equal(c.asked.length, 1, "Chromium still asks the browser");
});

test("A375: the popup's Open side panel opens Firefox's sidebar inside the click, and Chromium still uses sidePanel with the window id", () => {
  const run = (api) => {
    const els = new Map();
    const el = (id) => els.get(id) ?? els.set(id, { id, hidden: true, textContent: "", classList: { toggle() {} }, handlers: {}, addEventListener(t, f) { this.handlers[t] = f; } }).get(id);
    const ctx = vm.createContext({ document: { getElementById: el }, window: { close() { ctx.closed = true; } }, Promise, browser: api, chrome: undefined });
    vm.runInContext(fs.readFileSync(path.join(lib, "popup.js"), "utf8"), ctx);
    return { btn: el("panel"), ctx };
  };
  const base = { runtime: { sendMessage() {}, lastError: null } };
  const calls = [];
  const ff = run({ ...base, sidebarAction: { open: () => { calls.push("sidebar"); return Promise.resolve(); } } });
  assert.equal(ff.btn.hidden, false);
  assert.deepEqual(calls, [], "nothing opens until the click");
  ff.btn.handlers.click();
  assert.deepEqual(calls, ["sidebar"], "called synchronously in the handler, which is the gesture Firefox needs");
  const none = run(base);
  assert.equal(none.btn.hidden, true, "no sidebar and no sidePanel: no button");
  const opened = [];
  const cr = run({ ...base, sidePanel: { open: (o) => { opened.push(o.windowId); return Promise.resolve(); } }, sidebarAction: { open() { calls.push("wrong"); } }, windows: { getCurrent: (cb) => cb({ id: 7 }) } });
  cr.btn.handlers.click();
  assert.deepEqual([opened, calls.includes("wrong")], [[7], false], "sidePanel wins where it exists");
});

// ---- review fixes (E80 S6 fix round) ----
test("F1: a ref belongs to the grant that took the snapshot; a second grant on the same tab gets stale on the old ref", async () => {
  const b = boot();
  const snap = await b.ask("snapshot", {});
  const ref = snap.result.page.nodes[0].ref;
  await b.G.stop("g1");
  b.grant("g2");
  const r = await b.askAs("g2", "click", { ref });
  assert.deepEqual([r.ok, r.error], [false, "that ref is stale; take a new snapshot"]);
  assert.equal((await b.askAs("g2", "type", { ref, text: "x" })).ok, false);
  assert.equal(b.fields.email.events.length, 0, "nothing was touched");
  const own = await b.askAs("g2", "snapshot", {});
  assert.equal((await b.askAs("g2", "click", { ref: own.result.page.nodes[0].ref })).ok, true, "its own snapshot works");
});

test("F2: every page script runs in the isolated world, and Firefox 128 (ESR) is the floor", async () => {
  const b = boot();
  await b.ask("snapshot", {});
  await b.ask("click", { ref: "e1" });
  await b.ask("type", { ref: "e1", text: "a" });
  const scripts = b.calls.filter((c) => c[0] === "script");
  assert.ok(scripts.length >= 3 && scripts.every((c) => c[2] === "ISOLATED"), JSON.stringify(scripts));
  assert.equal(JSONF("extension/apps/firefox/manifest.json").browser_specific_settings.gecko.strict_min_version, "128.0");
});

test("F3/F5/F6: shadow hosts, non-web pages, read-only, disabled and contenteditable=false are refused; no fallback writes the text; one submit path", async () => {
  const b = boot();
  const snap = await b.ask("snapshot", {});
  const ref = (el) => snap.result.page.nodes[b.page.__all.filter((f) => f.attrs.type !== "file" && f !== b.fields.ce).indexOf(el)].ref;
  for (const [name, el] of [["closed shadow host", b.fields.host], ["focus handed to a shadow host", b.fields.thief2], ["readonly", b.fields.ro], ["disabled", b.fields.off]]) {
    const r = await b.ask("type", { ref: ref(el), text: "abc" });
    assert.equal(r.ok, false, name);
    assert.equal(el.value, "", name);
  }
  assert.equal(b.fields.host.value, "");
  // contenteditable="false" is not editable: refused as a non-text element
  b.page.activeElement = b.fields.ce;
  assert.equal((await b.ask("type", { text: "x" })).ok, false);
  assert.equal(b.fields.ce.textContent, "x");
  // execCommand fails: refused, and textContent is not written
  b.fields.ce.isContentEditable = true; b.fields.ce.attrs.contenteditable = "true";
  b.page.activeElement = b.fields.ce;
  assert.equal((await b.ask("type", { text: "y" })).ok, false);
  assert.equal(b.fields.ce.textContent, "x", "no textContent fallback");
  // F5: a page that is not http(s) is judged unchecked before anything is touched
  b.location.protocol = "moz-extension:";
  assert.equal((await b.ask("snapshot", {})).ok, false, "a page that is not http(s) is not read either");
  for (const [tool, args] of [["click", { ref: ref(b.fields.btn) }], ["type", { ref: ref(b.fields.email), text: "z" }]]) assert.equal((await b.ask(tool, args)).ok, false, tool);
  assert.equal(b.fields.btn.events.length + b.fields.email.events.length, 0);
  b.location.protocol = "https:";
  // submit: with a form, requestSubmit only; without, the Enter events only
  const sent = [];
  b.fields.email.form = { requestSubmit: () => sent.push("requestSubmit") };
  assert.equal((await b.ask("type", { ref: ref(b.fields.email), text: "q", submit: true })).ok, true);
  assert.deepEqual([sent, [...b.fields.email.events].filter((e) => e.startsWith("key"))], [["requestSubmit"], []]);
  b.fields.email.form = null; b.fields.email.events.length = 0;
  assert.equal((await b.ask("type", { ref: ref(b.fields.email), text: "q", submit: true })).ok, true);
  assert.deepEqual([...b.fields.email.events].filter((e) => e.startsWith("key")), ["keydown", "keypress", "keyup"]);
});

test("F6: the Firefox manifest asks for webNavigation", () => {
  assert.ok(JSONF("extension/apps/firefox/manifest.json").permissions.includes("webNavigation"));
});

test("F4: the extension says its engine on Hand off and Start; Minion uses it, even over the profile's display name, and refuses a grant that does not say", async () => {
  // extension side: background.js adds engine from the missing feature, never the page's word
  const side = async (withDebugger) => {
    const native = [];
    const nativePort = { onMessage: { addListener: (fn) => { nativePort.deliver = fn; } }, onDisconnect: { addListener() {} }, postMessage: (m) => native.push(JSON.parse(JSON.stringify(m))) };
    let onConnect;
    const chrome = {
      runtime: { getURL: (p) => p, lastError: null, onMessage: { addListener() {} }, onConnect: { addListener: (fn) => { onConnect = fn; } }, connectNative: () => nativePort },
      tabs: { create: async () => ({}), query: async () => [], get: async () => ({}), onCreated: { addListener() {} }, onRemoved: { addListener() {} }, onActivated: { addListener() {} }, onUpdated: { addListener() {} } },
      windows: { get: async () => ({ incognito: false }), onRemoved: { addListener() {} } },
      alarms: { onAlarm: { addListener() {} }, get: async () => ({}), create() {} },
      action: { onClicked: { addListener() {} }, setBadgeText() {}, setBadgeBackgroundColor() {}, setTitle() {} },
      storage: { local: { get: async (k) => ({ [k]: undefined }), set: async () => {} } },
      ...(withDebugger ? { debugger: { onDetach: { addListener() {} }, onEvent: { addListener() {} }, getTargets: (cb) => cb([]) } } : {}),
    };
    const ctx = vm.createContext({ chrome, document: {}, crypto: globalThis.crypto, URL, TextEncoder, console, fetch: async () => ({ ok: true, json: async () => [] }), setTimeout: (fn, ms) => setTimeout(fn, ms >= 1000 ? 100000 : ms), clearTimeout });
    ctx.globalThis = ctx;
    vm.runInContext(fs.readFileSync(path.join(lib, "panel.grant.js"), "utf8"), ctx);
    vm.runInContext(fs.readFileSync(path.join(lib, "background.js"), "utf8"), ctx);
    const port = { name: "panel:1", postMessage() {}, onMessage: { addListener: (fn) => { port.say = fn; } }, onDisconnect: { addListener() {} } };
    onConnect(port);
    port.say({ op: "panel", id: 1, req: "attach", args: { sessionId: "$1", windowId: 1, engine: "chromium" } });
    port.say({ op: "panel", id: 2, req: "start", args: { cli: "claude", project: "/p", engine: "chromium" } });
    await new Promise((r) => setTimeout(r, 30));
    return native.filter((m) => m.op === "panel" && (m.req === "attach" || m.req === "start")).map((m) => m.args.engine);
  };
  assert.deepEqual(await side(false), ["firefox", "firefox"], "no debugger: Firefox, whatever the panel page claimed");
  assert.deepEqual(await side(true), ["chromium", "chromium"]);
  // Minion side
  const w = world("Chrome"); // the profile's display name says Chrome
  const g = await w.panel.request("attach", { sessionId: "$1", windowId: 4, engine: "firefox" }, PROFILE);
  assert.deepEqual(w.typed()[0].split("\n").find((l) => l.startsWith("Tools")).match(/browser_[a-z_]+/g), FIREFOX_TOOLS);
  await assert.rejects(w.panel.act({ tool: "key", args: { key: "a" } }, { src: "mcp:claude", pid: 900 }), (e) => /not available in Firefox/.test(e.message));
  assert.equal(g.grant.scripts, false);
  for (const bad of [undefined, "gecko", "", 1]) {
    const x = world("Firefox");
    await assert.rejects(x.panel.request("attach", { sessionId: "$1", windowId: 4, ...(bad === undefined ? {} : { engine: bad }) }, PROFILE), (e) => e.refusal === true && /engine/.test(e.message), String(bad));
    assert.deepEqual(x.typed(), [], "no grant, nothing typed");
  }
});

test("R1: grant ids differ across Minion restarts, so a new grant never matches the page's old refs", async () => {
  const ids = [];
  for (let i = 0; i < 2; i++) { const w = world("Firefox"); ids.push((await w.panel.request("attach", { sessionId: "$1", windowId: 4, engine: "firefox" }, PROFILE)).grant.id); }
  assert.match(ids[0], /^g1-[0-9a-f]{8}$/);
  assert.notEqual(ids[0], ids[1]);
});

test("R2: a missing or unknown engine is refused with the way to fix it, and a Start that cannot make its grant makes no session", async () => {
  for (const bad of [undefined, "gecko"]) {
    const w = world("Firefox");
    await assert.rejects(w.panel.request("attach", { sessionId: "$1", windowId: 4, ...(bad ? { engine: bad } : {}) }, PROFILE), (e) => e.refusal === true && e.message.includes("Reload the Minion extension (about:addons → Minion → reload, or restart the browser) so it matches this Minion.") && !e.message.includes("chrome://"));
  }
  const w = world("Firefox", { projects: true });
  for (const bad of [undefined, "gecko"]) {
    await assert.rejects(w.panel.request("start", { cli: "claude", project: "/work/api", windowId: 4, ...(bad ? { engine: bad } : {}) }, PROFILE), (e) => e.refusal === true && /Reload the Minion extension/.test(e.message));
  }
  assert.equal(w.L.some((l) => l.includes("new-session")), false, "no tmux session was made");
});
