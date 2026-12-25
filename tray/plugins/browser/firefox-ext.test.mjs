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
  constructor(tag, attrs = {}, text = "") { this.tagName = tag.toUpperCase(); this.attrs = attrs; this.type = attrs.type || ""; this.value = attrs.value || ""; this.textContent = text; this.events = []; this.isConnected = true; this.form = null; }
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
const document = globalThis.document = { body: { innerText: "Hello fixture" }, activeElement: null, __all: [], querySelectorAll() { return this.__all.filter((e) => !(e.tagName === "INPUT" && /hidden|file/.test(e.attrs.type || ""))); }, elementFromPoint() { return this.__all[0]; } };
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
  const fields = { email: el("input", { type: "email", id: "email" }), pw: el("input", { type: "password", id: "pw" }), otp: el("input", { type: "text", autocomplete: "one-time-code" }), file: el("input", { type: "file" }), btn: el("button", {}, "Go"), thief: el("input", { type: "text", steals: "pw" }) };
  const browser = {
    runtime: { lastError: null },
    tabs: {
      get: async (id) => { if (!tabs.has(id)) throw new Error("no tab"); return { ...tabs.get(id) }; },
      query: async (q = {}) => [...tabs.values()].filter((t) => (q.windowId === undefined || t.windowId === q.windowId) && (q.active === undefined || t.active === q.active)).map((t) => ({ ...t })),
      captureTab: async (id, o) => { calls.push(["captureTab", id, o]); return "data:image/jpeg;base64,AAAA"; },
      update: async (id, p) => { calls.push(["update", id, p]); return {}; }, create: async () => ({ id: 99 }), remove: async () => {}, onRemoved: ev(),
    },
    windows: { get: async () => ({ id: 1, focused: true, type: "normal" }), onRemoved: ev() },
    scripting: {
      // what the browser does: the function's own text runs in the page's world, so a closure over the extension's variables would fail here
      executeScript: async ({ target, func, args = [] }) => { calls.push(["script", target.tabId]); const f = vm.runInContext("(" + func.toString() + ")", pageCtx); return [{ result: await f(...args) }]; },
    },
  };
  if (debuggerApi) browser.debugger = { onDetach: ev(), onEvent: ev(), attach() {}, detach() {}, sendCommand() {} };
  const ctx = vm.createContext({ URL, console, setTimeout, clearTimeout, OffscreenCanvas: undefined });
  ctx.globalThis = ctx;
  vm.runInContext(fs.readFileSync(path.join(lib, "panel.grant.js"), "utf8"), ctx);
  const sent = [];
  const G = ctx.MinionGrants.create({ api: browser, send: (m) => { sent.push(JSON.parse(JSON.stringify(m))); return true; }, stopUp() {}, shrink: async (b) => ({ data: b, width: 10, height: 10 }), settleMs: 0, pollMs: 2 });
  G.granted({ postMessage() {} }, 1, { id: "g1", windowId: 1, session: "api" }, { scripts: true });
  let n = 0;
  const ask = async (tool, args = {}) => { const reqId = `r${++n}`; await G.tool({ op: "tool", reqId, grantId: "g1", tool, args }); return sent.find((m) => m.reqId === reqId); };
  return { G, ask, calls, fields, page: pageCtx.document };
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

  const { fields } = b;
  const nodes = snap.result.page.nodes;
  const refOf = (el) => nodes[Object.values(fields).filter((f) => !(f.attrs.type === "file")).indexOf(el)]?.ref;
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
function world(browserName) {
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
  const panel = createPanel({ exec, projects: async () => [], accounts: async () => [], dataDir: dir, minionBin: bin, folderExists: () => true, profileInfo: async () => ({ browser: browserName, label: "Work" }),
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
  const g = await w.panel.request("attach", { sessionId: "$1", windowId: 4, allowScripts: true }, PROFILE);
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
  await c.panel.request("attach", { sessionId: "$1", windowId: 4 }, PROFILE);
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
