// E80 S4 (docs/specs/agent-proxy.md AP7, AP9, AP14; A366-A371), the extension's half of the acting tools and Allow scripts, with no browser.
// extension/lib/panel.grant.js runs in a vm against a fake `chrome` that logs, in order, every tab and debugger command. The real-browser leg is live-s4.mjs.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const lib = path.join(root, "extension", "lib");
const PASSWORD = "Typing into password fields is not allowed; ask the operator to sign in.";
const NOT_WEB = "Only http and https addresses.";
const SCRIPTS_OFF = "Scripts are off for this grant; the operator can allow them when handing over the browser.";
const UPLOAD = "Uploading files is not allowed.";
const UNCHECKED = "That field cannot be checked for a password; click a plain field first, or ask the operator to type it.";
const NO_GRANT = "No browser is handed to this session. Ask the operator to open Minion's side panel and hand this session the browser.";

// backend node id -> what DOM.describeNode says. 3 name field, 4 password, 6 one-time code, 8 current-password, 9 file input, 10 select, 11 submit button, 12 new-password.
const NODES = {
  3: { nodeName: "INPUT", attributes: ["type", "text", "name", "name"] }, 4: { nodeName: "INPUT", attributes: ["type", "password"] }, 6: { nodeName: "INPUT", attributes: ["type", "text", "autocomplete", "one-time-code"] },
  8: { nodeName: "INPUT", attributes: ["type", "text", "autocomplete", "current-password"] }, 9: { nodeName: "INPUT", attributes: ["type", "file"] }, 10: { nodeName: "SELECT", attributes: ["name", "color"] },
  11: { nodeName: "BUTTON", attributes: ["type", "submit"] }, 12: { nodeName: "INPUT", attributes: ["autocomplete", "new-password"] },
  // focus traps: 13 moves focus to the password field on focus, 14 flips itself to type=password on focus, 15 is a delegatesFocus host whose focus lands on 16 (a password inside a closed shadow root),
  // 17 is an iframe whose focus lands on 18 (a password inside it), 19 is a button that calls input.click() on a file input
  13: { nodeName: "INPUT", attributes: ["type", "text", "name", "trap"] }, 14: { nodeName: "INPUT", attributes: ["type", "text", "name", "flip"] }, 15: { nodeName: "DIV", attributes: ["id", "host"] },
  16: { nodeName: "INPUT", attributes: ["type", "password"] }, 17: { nodeName: "IFRAME", attributes: ["src", "/inner"] }, 18: { nodeName: "INPUT", attributes: ["type", "password"] }, 19: { nodeName: "BUTTON", attributes: ["id", "pick"] },
  1: { nodeName: "BODY", attributes: [] }, // what document.activeElement is when nothing has focus
};
const AX = [
  ["textbox", "Name", 3], ["textbox", "Password", 4], ["textbox", "Code", 6], ["textbox", "Old", 8], ["button", "Choose file", 9], ["combobox", "Color", 10], ["button", "Send", 11], ["textbox", "New", 12],
  ["textbox", "Trap", 13], ["textbox", "Flip", 14], ["textbox", "Host", 15], ["textbox", "Hidden", 16], ["Iframe", "Frame", 17], ["textbox", "Inner", 18], ["button", "Pick", 19],
].map(([role, name, id], i) => ({ nodeId: String(i + 2), parentId: "1", ignored: false, role: { value: role }, name: { value: name }, backendDOMNodeId: id }));

function world() {
  const calls = [];
  const ev = () => { const f = []; return { addListener: (x) => f.push(x), fire: (...a) => f.forEach((x) => x(...a)) }; };
  const wins = new Map([[1, { id: 1, type: "normal", incognito: false, focused: true }], [2, { id: 2, type: "normal", incognito: false, focused: false }]]);
  const tab = (id, windowId, url, extra = {}) => ({ id, windowId, url, title: `T${id}`, active: id === 11 || id === 21, status: "complete", incognito: false, ...extra });
  const tabs = new Map([[11, tab(11, 1, "http://127.0.0.1:8000/form")], [12, tab(12, 1, "http://127.0.0.1:8000/two")], [21, tab(21, 2, "http://127.0.0.1:8000/other")]]);
  const nodes = structuredClone(NODES);
  const attached = new Set();
  const cmds = [];
  // focused: the backend node the browser says has focus (null: it cannot say); onFocus: DOM.focus on key lands focus on the value instead; flip: a node whose attributes change when focused; atPoint: what is under a click's x,y
  const hooks = { focused: 3, onFocus: {}, flip: {}, atPoint: 11, active: 1, insertResult: true, chooserOnClick: false, onAttach: null, evalResult: null, evalHang: false, script: { scrollX: 0, scrollY: 400 }, nextTabId: 40 };
  const E = { tabs: ev(), win: ev() };
  const chrome = {
    runtime: { lastError: null },
    webNavigation: { onCreatedNavigationTarget: ev() },
    tabs: {
      get: async (id) => { if (!tabs.has(id)) throw new Error(`No tab with id: ${id}`); return { ...tabs.get(id) }; },
      query: async (q = {}) => [...tabs.values()].filter((t) => (q.windowId === undefined || t.windowId === q.windowId) && (q.active === undefined || t.active === q.active)).map((t) => ({ ...t })),
      create: async (o) => { calls.push(["create", o]); const id = hooks.nextTabId++; tabs.set(id, tab(id, o.windowId ?? 2, o.url ?? "about:blank", { active: false })); return { ...tabs.get(id) }; },
      update: async (id, o) => { calls.push(["update", id, o]); const t = tabs.get(id); if (o.active) for (const x of tabs.values()) if (x.windowId === t.windowId) x.active = x.id === id; if (o.url) t.url = o.url; return { ...t }; },
      remove: async (id) => { calls.push(["remove", id]); const t = tabs.get(id); tabs.delete(id); E.tabs.fire(id, { windowId: t.windowId }); if (![...tabs.values()].some((x) => x.windowId === t.windowId)) { wins.delete(t.windowId); E.win.fire(t.windowId); } },
      goBack: async (id) => { calls.push(["goBack", id]); }, goForward: async (id) => { calls.push(["goForward", id]); }, reload: async (id) => { calls.push(["reload", id]); },
      onRemoved: E.tabs, onAttached: ev(), onDetached: ev(), onUpdated: ev(),
    },
    windows: { get: async (id) => { if (!wins.has(id)) throw new Error("No window"); return { ...wins.get(id) }; }, onRemoved: E.win },
    scripting: { executeScript: async ({ target }) => { calls.push(["script", target.tabId]); return [{ result: hooks.script }]; } },
    debugger: {
      onDetach: ev(), onEvent: ev(),
      getTargets: (cb) => cb([]),
      attach: (t, _v, cb) => { calls.push(["attach", t.tabId]); attached.add(t.tabId); hooks.onAttach?.(); cb(); },
      detach: (t, cb) => { calls.push(["detach", t.tabId]); attached.delete(t.tabId); cb(); },
      sendCommand: (t, method, params, cb) => {
        calls.push(["cmd", t.tabId, method]);
        cmds.push({ tabId: t.tabId, method, params });
        let r = {};
        if (method === "Accessibility.getFullAXTree") {
          const foc = (id) => (hooks.focused === id ? [{ name: "focused", value: { value: true } }] : undefined);
          r = { nodes: [{ nodeId: "1", ignored: false, role: { value: "RootWebArea" }, name: { value: "F" }, backendDOMNodeId: 1, properties: foc(1) }, ...AX.map((n) => ({ ...n, properties: foc(n.backendDOMNodeId) }))] };
        }
        else if (method === "DOM.focus") { const to = params.backendNodeId in hooks.onFocus ? hooks.onFocus[params.backendNodeId] : params.backendNodeId; hooks.focused = to; if (hooks.flip[params.backendNodeId]) nodes[params.backendNodeId] = hooks.flip[params.backendNodeId]; }
        else if (method === "DOM.getNodeForLocation") r = { backendNodeId: hooks.atPoint };
        else if (method === "Input.dispatchMouseEvent") { if (hooks.chooserOnClick && params.type === "mousePressed") chrome.debugger.onEvent.fire({ tabId: t.tabId }, "Page.fileChooserOpened", { frameId: "f", mode: "selectSingle" }); }
        else if (method === "DOM.describeNode") { const n = nodes[params.objectId === "active" ? hooks.active : params.backendNodeId]; if (!n) { chrome.runtime.lastError = { message: "Could not find node with given id" }; } else r = { node: n }; }
        else if (method === "DOM.getBoxModel") r = { model: { content: [100, 200, 140, 200, 140, 220, 100, 220] } };
        else if (method === "DOM.resolveNode") r = { object: { objectId: `o${params.backendNodeId}` } };
        else if (method === "Runtime.callFunctionOn") r = { result: { value: String(params.functionDeclaration).includes("execCommand") ? hooks.insertResult : true } };
        else if (method === "Runtime.evaluate") {
          if (params.expression === "document.activeElement") r = hooks.active === "none" ? { result: { type: "undefined" } } : { result: { type: "object", objectId: "active" } };
          else if (params.awaitPromise === true) {
            if (hooks.evalHang) return; // never answers
            r = hooks.evalResult ?? { result: { type: "string", value: "Fixture" } };
          }
        }
        cb(r); chrome.runtime.lastError = null;
      },
    },
  };
  return { chrome, calls, tabs, wins, attached, cmds, hooks };
}

function setup() {
  const w = world();
  const ctx = vm.createContext({ globalThis: null, URL, console, setTimeout, clearTimeout, OffscreenCanvas: undefined });
  ctx.globalThis = ctx;
  vm.runInContext(fs.readFileSync(path.join(lib, "panel.grant.js"), "utf8"), ctx);
  const port = { name: "panel:1", postMessage: (m) => w.calls.push(["panel", JSON.parse(JSON.stringify(m))]) };
  const G = ctx.MinionGrants.create({
    api: w.chrome,
    send: (m) => { w.calls.push(["native", JSON.parse(JSON.stringify(m))]); return true; },
    stopUp: (grantId, reason) => w.calls.push(["stopUp", grantId, reason]),
    now: () => 1_000_000, pollMs: 5,
  });
  let n = 0;
  const ask = async (tool, args = {}, grantId = "g1") => { const reqId = `r${++n}`; await G.tool({ op: "tool", reqId, grantId, tool, args }); return w.calls.filter((c) => c[0] === "native" && c[1].reqId === reqId).map((c) => c[1])[0]; };
  const grant = (opts, id = "g1", windowId = 1) => G.granted(port, windowId, { id, windowId, sessionId: "$1", session: "api" }, opts);
  const has = (method, pred = () => true) => w.cmds.some((c) => c.method === method && pred(c.params));
  return { ...w, G, ask, grant, port, has };
}
const refOf = async (s, name) => (await s.ask("snapshot", { tabId: 11 })).result.page.nodes.find((x) => x.name === name).ref;

test("A366: type and click are real input events on the ref's element; select picks by label; key, scroll, navigate and the tab tools do their work in the granted window", async () => {
  const s = setup();
  s.grant();
  const name = await refOf(s, "Name"), send = await refOf(s, "Send"), color = await refOf(s, "Color");
  let r = await s.ask("type", { tabId: 11, ref: name, text: "Ann", clear: true });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(s.cmds.filter((c) => c.method === "Runtime.callFunctionOn" && String(c.params.functionDeclaration).includes("execCommand")).map((c) => c.params.arguments[0].value), ["Ann"], "with a ref the text goes in one task on the checked node");
  assert.equal(s.has("Input.insertText"), false, "not as a separate command that focus could slip between");
  assert.ok(s.has("DOM.focus", (p) => p.backendNodeId === 3), "focused by backend node");
  assert.equal(JSON.stringify(r).includes("Ann"), false, "the typed text is not echoed");
  s.cmds.length = 0;
  r = await s.ask("click", { tabId: 11, ref: send });
  assert.equal(r.ok, true, r.error);
  const mouse = s.cmds.filter((c) => c.method === "Input.dispatchMouseEvent").map((c) => [c.params.type, c.params.x, c.params.y, c.params.button, c.params.clickCount]);
  assert.deepEqual(mouse.map((m) => m[0]), ["mouseMoved", "mousePressed", "mouseReleased"], "real mouse events, not a DOM click()");
  assert.deepEqual(mouse[1].slice(1), [120, 210, "left", 1], "the middle of the element's box");
  assert.equal(s.has("Runtime.evaluate"), false);
  assert.equal(typeof r.result.navigated, "boolean");
  s.cmds.length = 0;
  r = await s.ask("click", { tabId: 11, x: 5, y: 6, button: "right", count: 2 });
  assert.deepEqual(s.cmds.filter((c) => c.method === "Input.dispatchMouseEvent" && c.params.type === "mousePressed").map((c) => [c.params.x, c.params.y, c.params.button, c.params.clickCount]), [[5, 6, "right", 1], [5, 6, "right", 2]], "a double click is two presses, counted");
  s.cmds.length = 0;
  r = await s.ask("type", { tabId: 11, ref: color, text: "Blue" });
  assert.equal(r.ok, true, r.error);
  assert.ok(s.cmds.some((c) => c.method === "Runtime.callFunctionOn" && JSON.stringify(c.params.arguments ?? []).includes("Blue")), "the option is chosen by its label");
  assert.equal(s.has("Input.insertText"), false, "a select is not typed into");
  s.cmds.length = 0;
  r = await s.ask("key", { tabId: 11, key: "Enter" });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(s.cmds.filter((c) => c.method === "Input.dispatchKeyEvent").map((c) => [c.params.type, c.params.key]).slice(0, 1), [["keyDown", "Enter"]]);
  assert.equal((await s.ask("key", { tabId: 11, key: "NoSuchKey" })).ok, false);
  r = await s.ask("scroll", { tabId: 11, dy: 400 });
  assert.deepEqual([r.ok, r.result.scrollX, r.result.scrollY], [true, 0, 400]);
  assert.equal((await s.ask("scroll", { tabId: 11 })).ok, false, "a scroll needs a ref, dy or dx");

  s.calls.length = 0;
  r = await s.ask("navigate", { tabId: 12, url: "http://127.0.0.1:8000/three" });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(JSON.parse(JSON.stringify(s.calls.find((c) => c[0] === "update"))), ["update", 12, { url: "http://127.0.0.1:8000/three" }]);
  await s.ask("navigate", { tabId: 12, url: "back" }); await s.ask("navigate", { tabId: 12, url: "forward" }); await s.ask("navigate", { tabId: 12, url: "reload" });
  assert.deepEqual(s.calls.filter((c) => ["goBack", "goForward", "reload"].includes(c[0])).map((c) => c[0]), ["goBack", "goForward", "reload"]);

  r = await s.ask("tab_new", { url: "http://127.0.0.1:8000/new" });
  assert.equal(r.ok, true, r.error);
  assert.equal(s.calls.find((c) => c[0] === "create")[1].windowId, 1, "opened in the granted window");
  const tid = r.result.tabId;
  assert.ok((await s.ask("tabs")).result.tabs.some((t) => t.tabId === tid), "and listed");
  assert.equal((await s.ask("tab_new", {})).ok, true);
  assert.equal(s.calls.filter((c) => c[0] === "create").at(-1)[1].url, "about:blank");
  assert.equal((await s.ask("tab_switch", { tabId: 12 })).ok, true);
  assert.equal(s.tabs.get(12).active, true);
  assert.equal((await s.ask("tab_switch", { tabId: 21 })).error, "That tab is not in the window you were given.");
  { const cr = await s.ask("tab_close", { tabId: tid }); assert.equal(cr.result?.closed, true, cr.error); }
  assert.equal(s.tabs.has(tid), false);
  assert.equal(s.G.has("g1"), true, "other tabs remain, the grant stays");
  assert.equal((await s.ask("tab_close", { tabId: 21 })).error, "That tab is not in the window you were given.");
});

test("A366: closing the last tab of the window answers, then ends the grant in AP5 order with reason window", async () => {
  const s = setup();
  s.grant();
  for (const id of [40, 41]) s.tabs.set(id, { id, windowId: 1, url: "about:blank", title: "", active: false, status: "complete", incognito: false });
  for (const id of [12, 40, 41]) { const cr = await s.ask("tab_close", { tabId: id }); assert.equal(cr.result?.closed, true, cr.error); }
  s.calls.length = 0;
  const r = await s.ask("tab_close", { tabId: 11 });
  await new Promise((x) => setTimeout(x, 30));
  assert.equal(r.ok, true);
  assert.equal(s.G.has("g1"), false, "the grant ended");
  const at = (pred) => s.calls.findIndex(pred);
  assert.ok(at((c) => c[0] === "native" && c[1].ok === true) < at((c) => c[0] === "stopUp"), "answered before Minion is told");
  assert.deepEqual(s.calls.find((c) => c[0] === "stopUp"), ["stopUp", "g1", "window"]);
  assert.ok(s.calls.some((c) => c[0] === "panel" && c[1].ended === true && c[1].reason === "window"));
});

test("A367: typing into a password, one-time-code, current- or new-password field is refused and nothing is inserted; no upload; a printable key into a secret field is refused", async () => {
  const s = setup();
  s.grant();
  for (const name of ["Password", "Code", "Old", "New"]) {
    const ref = await refOf(s, name);
    const r = await s.ask("type", { tabId: 11, ref, text: "hunter2" });
    assert.deepEqual([r.ok, r.error], [false, PASSWORD], name);
  }
  assert.equal(s.has("Input.insertText"), false, "no text reached any field");
  assert.equal(s.has("Input.dispatchKeyEvent"), false);
  const file = await refOf(s, "Choose file");
  assert.equal((await s.ask("click", { tabId: 11, ref: file })).error, UPLOAD);
  assert.equal((await s.ask("type", { tabId: 11, ref: file, text: "x" })).error, UPLOAD);
  assert.equal(s.has("Input.dispatchMouseEvent"), false);
  // the focused field, no ref
  s.hooks.focused = 4;
  assert.equal((await s.ask("type", { tabId: 11, text: "hunter2" })).error, PASSWORD);
  assert.equal((await s.ask("key", { tabId: 11, key: "a" })).error, PASSWORD);
  assert.equal((await s.ask("key", { tabId: 11, key: "Enter" })).ok, true, "Enter is not a character");
  s.hooks.focused = null; // cannot be checked: nothing is typed
  assert.equal((await s.ask("type", { tabId: 11, text: "x" })).ok, false);
  assert.equal(s.has("Input.insertText"), false);
  assert.equal(new RegExp("setFile" + "InputFiles").test(fs.readFileSync(path.join(lib, "panel.grant.js"), "utf8")), false);
});

// Each of these put the text in a password field on the head that probed only before the focus move (or inside the page): the browser's own idea of "focused" is what is judged, after the move.
test("A367: type is judged by what actually took focus - an onfocus redirect, a type flip, a delegatesFocus host, a frame, a focus nobody can name", async () => {
  const s = setup();
  s.grant();
  const trap = await refOf(s, "Trap"), flip = await refOf(s, "Flip"), host = await refOf(s, "Host"), frame = await refOf(s, "Frame");
  s.hooks.onFocus = { 13: 4, 15: 16, 17: 18 }; // onfocus moves focus to the password field; the host delegates into a closed shadow root; the frame's inner field takes it
  s.hooks.flip = { 14: { nodeName: "INPUT", attributes: ["type", "password"] } };
  for (const [what, ref] of [["onfocus moves focus", trap], ["type flips on focus", flip], ["delegatesFocus host", host], ["iframe ref", frame]]) {
    const r = await s.ask("type", { tabId: 11, ref, text: "hunter2" });
    assert.equal(r.ok, false, what);
    assert.ok([PASSWORD, UNCHECKED].includes(r.error), `${what}: ${r.error}`);
  }
  assert.equal(s.has("Input.insertText"), false, "nothing was inserted anywhere");
  s.hooks.onFocus = { 13: null }; // focus goes nowhere the browser can name: fail closed
  assert.equal((await s.ask("type", { tabId: 11, ref: trap, text: "x" })).error, UNCHECKED);
  assert.equal(s.has("Input.insertText"), false);
  s.hooks.onFocus = {}; s.hooks.focused = 3;
  assert.equal((await s.ask("type", { tabId: 11, ref: await refOf(s, "Name"), text: "Ann" })).ok, true, "a plain field still takes text");
});

test("A367: key sees a password inside a closed shadow root (the page cannot hide it), and Space or Enter on a focused file input is refused", async () => {
  const s = setup();
  s.grant();
  s.hooks.focused = 16; // password in a closed shadow root: only the browser's tree names it
  assert.equal((await s.ask("key", { tabId: 11, key: "a" })).error, PASSWORD);
  assert.equal((await s.ask("type", { tabId: 11, text: "a" })).error, PASSWORD);
  s.hooks.focused = 18; // inside a frame
  assert.equal((await s.ask("key", { tabId: 11, key: "a" })).error, PASSWORD);
  assert.equal(s.has("Input.dispatchKeyEvent"), false);
  s.hooks.focused = 9; // a file input
  for (const key of [" ", "Enter", "Return"]) assert.equal((await s.ask("key", { tabId: 11, key })).error, UPLOAD, key);
  assert.equal(s.has("Input.dispatchKeyEvent"), false, "no key reached the file input");
  assert.equal((await s.ask("key", { tabId: 11, key: "Tab" })).ok, true, "Tab can leave it");
  assert.equal(s.has("Runtime.evaluate"), false, "focus is never asked of the page's own script");
});

test("A367: a file chooser is never shown: interception is on from the attach, and one that opens answers the call that opened it with the upload refusal", async () => {
  const s = setup();
  s.grant();
  const pick = (await s.ask("snapshot", { tabId: 11 })).result.page.nodes.find((x) => x.name === "Pick").ref;
  assert.ok(s.has("Page.setInterceptFileChooserDialog", (p) => p.enabled === true), "the picker is intercepted");
  s.hooks.chooserOnClick = true; // a button whose handler calls input.click()
  let r = await s.ask("click", { tabId: 11, ref: pick });
  assert.deepEqual([r.ok, r.error], [false, UPLOAD]);
  assert.equal(s.cmds.some((c) => c.method === "DOM.setFile" + "InputFiles"), false, "no file was ever given to it");
  r = await s.ask("click", { tabId: 11, x: 5, y: 6 });
  assert.deepEqual([r.ok, r.error], [false, UPLOAD], "by position too");
  s.hooks.chooserOnClick = false;
  assert.equal((await s.ask("tabs")).ok, true, "the tab still answers");
  s.hooks.atPoint = 9; // a click on the file input itself, by position
  assert.equal((await s.ask("click", { tabId: 11, x: 5, y: 6 })).error, UPLOAD);
});

test("A369: unticking Allow scripts while the debugger is still attaching stops the script", async () => {
  const s = setup();
  s.grant({ scripts: true });
  s.hooks.onAttach = () => s.G.scriptsOff("g1");
  const r = await s.ask("evaluate", { tabId: 11, script: "window.__ran=1" });
  assert.deepEqual([r.ok, r.error], [false, SCRIPTS_OFF]);
  assert.equal(s.cmds.some((c) => c.params?.awaitPromise === true), false, "the script never reached the page");
});

test("A367: an address that is not http or https (about:blank allowed) is refused by navigate and tab_new, and a tab sitting on one refuses every tool", async () => {
  const s = setup();
  s.grant();
  const bad = ["file:///etc/passwd", "chrome://settings", "chrome-extension://abc/x.html", "devtools://devtools/x", "view-source:http://a.example/", "data:text/html,x", "javascript:alert(1)", "about:config", " javascript:1", "https://chromewebstore.google.com/detail/x", "https://chrome.google.com/webstore/x", "x".repeat(2001)];
  for (const url of bad) for (const tool of ["navigate", "tab_new"]) assert.equal((await s.ask(tool, { tabId: 12, url })).error, NOT_WEB, `${tool} ${url.slice(0, 40)}`);
  assert.equal(s.calls.some((c) => c[0] === "create" || c[0] === "update"), false, "the browser was never asked to go there");
  assert.equal(s.tabs.get(12).url, "http://127.0.0.1:8000/two");
  assert.equal((await s.ask("navigate", { tabId: 12, url: "about:blank" })).ok, true);
  s.tabs.get(12).url = "chrome://settings";
  for (const [tool, a] of [["click", { x: 1, y: 1 }], ["type", { text: "a" }], ["key", { key: "Enter" }], ["scroll", { dy: 1 }], ["evaluate", { script: "1" }]]) assert.equal((await s.ask(tool, { tabId: 12, ...a })).error, tool === "evaluate" ? SCRIPTS_OFF : NOT_WEB, tool);
});

test("A369/A370: scripts run only on a grant made with Allow scripts; the script's first 200 characters are logged before it runs; replies are JSON text, errors stay under page", async () => {
  const s = setup();
  s.grant();
  let r = await s.ask("evaluate", { tabId: 11, script: "window.__ran=1" });
  assert.deepEqual([r.ok, r.error], [false, SCRIPTS_OFF]);
  assert.equal(s.calls.some((c) => c[0] === "attach"), false, "no debugger attach for a refused script");
  assert.equal(s.has("Runtime.evaluate"), false, "the extension refuses on its own, whatever Minion said");
  const refused = s.calls.filter((c) => c[0] === "panel" && c[1].op === "log").map((c) => c[1].line);
  assert.deepEqual([refused.at(-1).tool, refused.at(-1).ok], ["evaluate", false]);

  const s2 = setup();
  s2.grant({ scripts: true });
  const script = "(window.__ran=1, document.title) /* " + "z".repeat(400) + " */";
  r = await s2.ask("evaluate", { tabId: 11, script });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual([r.result.url, r.result.page.value], ["http://127.0.0.1:8000/form", '"Fixture"']);
  const runAt = s2.calls.findIndex((c) => c[0] === "cmd" && c[2] === "Runtime.evaluate");
  const logAt = s2.calls.findIndex((c) => c[0] === "panel" && c[1].op === "log" && String(c[1].line.target).includes(script.slice(0, 200)));
  assert.ok(logAt >= 0 && logAt < runAt, "the script's first 200 characters are logged before it runs");
  assert.equal(JSON.stringify(s2.calls.filter((c) => c[0] === "panel")).includes(script.slice(0, 201)), false, "and no more than 200");
  const sent = s2.cmds.find((c) => c.params.awaitPromise === true).params;
  assert.deepEqual([sent.returnByValue, sent.expression], [true, script]);

  s2.hooks.evalResult = { exceptionDetails: { text: "Uncaught", exception: { description: "Error: boom" } } };
  r = await s2.ask("evaluate", { tabId: 11, script: "throw new Error('boom')" });
  assert.deepEqual([r.ok, typeof r.result.page.error, r.result.page.value], [true, "string", undefined]);
  assert.match(r.result.page.error, /boom/);
  assert.equal(s2.G.has("g1"), true, "the grant stays");
  s2.hooks.evalResult = { result: { type: "string", value: "a".repeat(200_000) } };
  r = await s2.ask("evaluate", { tabId: 11, script: "big" });
  assert.deepEqual([r.result.page.value.length <= 60_000, r.result.clipped], [true, true]);
  s2.hooks.evalHang = true;
  r = await s2.ask("evaluate", { tabId: 11, script: "new Promise(()=>{})", timeoutMs: 100 });
  assert.deepEqual([r.ok, r.error], [false, "the script did not finish in time"]);
  // a tab outside the window, and an address that is not web
  assert.equal((await s2.ask("evaluate", { tabId: 21, script: "1" })).error, "That tab is not in the window you were given.");
  assert.equal((await s2.ask("evaluate", { script: 5 })).ok, false);
});

test("A371: the switch goes off and never on; it belongs to one grant", async () => {
  const s = setup();
  s.grant({ scripts: true });
  assert.equal((await s.ask("evaluate", { tabId: 11, script: "1" })).ok, true);
  assert.equal(s.G.scriptsOff("g1"), true);
  assert.equal((await s.ask("evaluate", { tabId: 11, script: "1" })).error, SCRIPTS_OFF);
  assert.equal(s.G.scriptsOn, undefined, "there is no way to turn it on");
  assert.equal(s.G.scriptsAllowed("g1"), false);
  await s.G.stop("g1");
  s.grant(undefined, "g2");
  assert.equal(s.G.scriptsAllowed("g2"), false, "the next grant starts off");
  assert.equal((await s.ask("evaluate", { tabId: 11, script: "1" }, "g2")).error, SCRIPTS_OFF);
  for (const bad of [{ scripts: "true" }, { scripts: 1 }, {}]) { const x = setup(); x.grant(bad); assert.equal(x.G.scriptsAllowed("g1"), false); }
  assert.equal((await s.ask("evaluate", { script: "1" }, "g1")).error, NO_GRANT, "the old grant id is gone");
});

// ---- background.js: the panel's Hand off and untick requests ----
function boot() {
  const native = [];
  const nativePort = { onMessage: { addListener: (fn) => { nativePort.deliver = fn; } }, onDisconnect: { addListener: (fn) => { nativePort.disconnect = fn; } }, postMessage: (m) => native.push(JSON.parse(JSON.stringify(m))) };
  let onConnect = null;
  const w = world();
  const chrome = {
    ...w.chrome,
    runtime: { getURL: (p) => `chrome-extension://x/${p}`, lastError: null, onMessage: { addListener() {} }, onConnect: { addListener: (fn) => { onConnect = fn; } }, connectNative: () => nativePort },
    tabs: { ...w.chrome.tabs, create: async () => ({}), onCreated: { addListener() {} }, onActivated: { addListener() {} } },
    alarms: { onAlarm: { addListener() {} }, get: async () => ({}), create() {} },
    action: { onClicked: { addListener() {} }, setBadgeText() {}, setBadgeBackgroundColor() {}, setTitle() {} },
    storage: { local: { get: async (k) => ({ [k]: undefined }), set: async () => {} } },
  };
  const ctx = vm.createContext({ chrome, document: {}, crypto: globalThis.crypto, URL, TextEncoder, console, fetch: async () => ({ ok: true, json: async () => [] }), setTimeout: (fn, ms) => setTimeout(fn, ms >= 1000 ? 100000 : ms), clearTimeout, importScripts: (...f) => { for (const x of f) vm.runInContext(fs.readFileSync(path.join(lib, x), "utf8"), ctx); } });
  vm.runInContext(fs.readFileSync(path.join(lib, "background.js"), "utf8"), ctx);
  const got = [];
  const port = { name: "panel:1", postMessage: (m) => got.push(JSON.parse(JSON.stringify(m))), onMessage: { addListener: (fn) => { port.say = fn; } }, onDisconnect: { addListener: (fn) => { port.close = fn; } } };
  onConnect(port);
  return { native, nativePort, port, got, ...w, tick: () => new Promise((r) => setTimeout(r, 20)) };
}

test("A369/A371: Hand off carries Allow scripts only as the panel's own boolean; the extension keeps its own copy; the untick clears it here, then tells Minion; no request turns it on", async () => {
  const b = boot();
  b.port.say({ op: "panel", id: 1, req: "attach", args: { sessionId: "$1", windowId: 99, allowScripts: true } });
  await b.tick();
  const up = b.native.find((m) => m.op === "panel" && m.req === "attach");
  assert.deepEqual(up.args, { sessionId: "$1", windowId: 1, engine: "chromium", allowScripts: true }, "this window's id, the panel's tick");
  b.nativePort.deliver({ op: "panel", id: up.id, ok: true, result: { grant: { id: "g1", windowId: 1, sessionId: "$1", session: "api", scripts: true } } });
  await b.tick();
  const tool = (reqId, args) => b.nativePort.deliver({ op: "tool", reqId, grantId: "g1", tool: "evaluate", args });
  tool("r1", { tabId: 11, script: "1" });
  await b.tick();
  assert.equal(b.native.find((m) => m.reqId === "r1").ok, true, "ticked: runs");
  b.port.say({ op: "panel", id: 2, req: "noscripts", args: { grantId: "g1" } });
  await b.tick();
  tool("r2", { tabId: 11, script: "1" });
  await b.tick();
  assert.equal(b.native.find((m) => m.reqId === "r2").error, SCRIPTS_OFF);
  const off = b.native.find((m) => m.op === "panel" && m.req === "noscripts");
  assert.deepEqual(off.args, { grantId: "g1" }, "Minion is told");
  assert.equal(b.native.some((m) => m.op === "panel" && /^scripts?On$|allow/i.test(m.req)), false);
  b.port.say({ op: "panel", id: 3, req: "scriptsOn", args: { grantId: "g1" } });
  await b.tick();
  tool("r3", { tabId: 11, script: "1" });
  await b.tick();
  assert.equal(b.native.find((m) => m.reqId === "r3").error, SCRIPTS_OFF, "a tick request is not honoured");
  // an attach whose panel did not tick: Minion's echo cannot turn it on
  b.port.say({ op: "panel", id: 4, req: "attach", args: { sessionId: "$2" } });
  await b.tick();
  const up2 = b.native.filter((m) => m.op === "panel" && m.req === "attach").at(-1);
  assert.equal("allowScripts" in up2.args, false);
});

test("A369: the panel's Hand off request is built from the checkbox and is unticked by default", () => {
  const ctx = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(lib, "panel.js"), "utf8"), ctx);
  const P = ctx.MinionPanel;
  assert.deepEqual(JSON.parse(JSON.stringify(P.handoffArgs("$1", false, false))), { sessionId: "$1" });
  assert.deepEqual(JSON.parse(JSON.stringify(P.handoffArgs("$1", undefined, false))), { sessionId: "$1" });
  assert.deepEqual(JSON.parse(JSON.stringify(P.handoffArgs("$1", true, true))), { sessionId: "$1", allowScripts: true, move: true });
  assert.equal(P.grantLabel("api", true), "Browser handed to api · Scripts allowed");
  assert.equal(P.grantLabel("api", false), "Browser handed to api");
});

// AP14 default: the panel's own page, run over a stub DOM built from panel.html, starts every Hand off offer with Allow scripts unticked - the first, and the one after a grant ends.
test("A369: the Allow scripts box is unticked whenever Hand off is offered, including after a grant ends; a tick is sent only when the operator made it", async () => {
  const html = fs.readFileSync(path.join(lib, "panel.html"), "utf8");
  const els = new Map();
  const mk = (id, tag = "div", attrs = "") => {
    const l = {};
    const e = { id, tag, hidden: /\bhidden\b/.test(attrs), checked: tag === "input" && /\bchecked\b/.test(attrs), value: "", disabled: false, textContent: "", className: "", children: [], parentNode: { scrollTop: 0, scrollHeight: 0 },
      addEventListener: (t, f) => { (l[t] ??= []).push(f); }, fire: (t) => (l[t] ?? []).forEach((f) => f({ preventDefault() {} })), click() { e.fire("click"); },
      appendChild(c) { e.children.push(c); return c; }, removeChild: () => {}, get firstChild() { return e.children[0]; } };
    return e;
  };
  for (const m of html.matchAll(/<(\w+)([^>]*?)\bid="([^"]+)"([^>]*)>/g)) els.set(m[3], mk(m[3], m[1], m[2] + " " + m[4]));
  const document = { getElementById: (id) => els.get(id), createElement: (t) => mk("", t), addEventListener() {}, visibilityState: "visible" };
  const posted = [];
  let onMsg = null;
  const answer = { sessions: { ok: true, result: { tmux: true, sessions: [{ id: "$1", name: "api", cli: "claude", project: "/p" }] } }, clis: { ok: false }, view: { ok: true }, attach: { ok: true, result: { grant: { id: "g1", scripts: true } } }, stop: { ok: true } };
  const port = { postMessage: (m) => { posted.push(m); setTimeout(() => onMsg({ op: "panel", id: m.id, ...(answer[m.req] ?? { ok: true }) }), 0); }, onMessage: { addListener: (f) => { onMsg = f; } }, onDisconnect: { addListener() {} } };
  const ctx = vm.createContext({ document, navigator: { userAgent: "Chrome/146" }, location: { search: "?windowId=7" }, setInterval: () => 0, setTimeout, clearTimeout, chrome: { debugger: {}, runtime: { connect: () => port }, windows: { get: async () => ({ incognito: false }) } } });
  vm.runInContext(fs.readFileSync(path.join(lib, "panel.js"), "utf8"), ctx);
  const tick = () => new Promise((r) => setTimeout(r, 15));
  const offered = () => !els.get("handoff").hidden && !els.get("scriptsask").hidden;
  await tick();
  els.get("rows").children[0].children[1].click(); // "Just watch" on the listed session
  await tick();
  assert.equal(offered(), true, "Hand off and the Allow scripts box are offered");
  assert.equal(els.get("scripts").checked, false, "first offer: unticked");
  els.get("handoff").click();
  await tick();
  assert.equal("allowScripts" in posted.find((m) => m.req === "attach").args, false, "an untouched box sends no tick");
  els.get("stop").click();
  await tick();
  assert.equal(offered(), true, "offered again after the grant ended");
  assert.equal(els.get("scripts").checked, false, "second offer: unticked");
  els.get("scripts").checked = true; // the operator's own tick
  els.get("handoff").click();
  await tick();
  assert.equal(posted.filter((m) => m.req === "attach").at(-1).args.allowScripts, true, "a tick the operator made is sent");
  els.get("stop").click();
  await tick();
  assert.equal(offered() && els.get("scripts").checked === false, true, "and the tick does not survive the grant");
});

// Fail-closed pins: each branch below once had no test (reverting it left the suite green).
test("A367: key with the focus unknown is refused; a click at a point that cannot be described is refused; a focused frame is not looked into", async () => {
  const s = setup();
  s.grant();
  // (a) the browser cannot say what has focus: a character key and Enter are both refused, nothing is dispatched
  s.hooks.focused = null;
  for (const key of ["a", "Enter"]) assert.equal((await s.ask("key", { tabId: 11, key })).error, UNCHECKED, `key ${key}`);
  assert.equal(s.has("Input.dispatchKeyEvent"), false, "no key was sent with the focus unknown");
  // (b) a click at x,y whose target cannot be determined (no node there, or one that cannot be described, or a frame)
  for (const [what, at] of [["no node at the point", null], ["a node that cannot be described", 99], ["a frame", 17]]) {
    s.hooks.atPoint = at;
    const r = await s.ask("click", { tabId: 11, x: 30, y: 40 });
    assert.deepEqual([r.ok, r.error], [false, UNCHECKED], what);
  }
  assert.equal(s.has("Input.dispatchMouseEvent"), false, "no click reached the page");
  // (c) a frame has focus and no inner password is visible to the browser: it is still not looked into, so type and key are refused
  s.hooks.focused = 17;
  assert.equal((await s.ask("key", { tabId: 11, key: "a" })).error, UNCHECKED);
  assert.equal((await s.ask("type", { tabId: 11, text: "a" })).error, UNCHECKED);
  assert.equal(s.has("Input.dispatchKeyEvent") || s.has("Input.insertText"), false, "nothing reached the frame");
});

test("A367: a focused ignored (aria-hidden) password field cannot read as the page body: the root hit is confirmed against the active element, and refused when that cannot be resolved", async () => {
  const s = setup();
  s.grant();
  s.hooks.focused = 1; // the tree names only the root (the hidden field is an ignored node)
  s.hooks.active = 4;  // but the active element is the password input
  assert.equal((await s.ask("key", { tabId: 11, key: "a" })).error, PASSWORD);
  assert.equal((await s.ask("type", { tabId: 11, text: "a" })).error, PASSWORD);
  s.hooks.active = 9;
  assert.equal((await s.ask("key", { tabId: 11, key: "Enter" })).error, UPLOAD, "any element the tree skipped is judged like any other");
  s.hooks.active = 99; // cannot be described
  assert.equal((await s.ask("key", { tabId: 11, key: "a" })).error, UNCHECKED);
  assert.equal((await s.ask("type", { tabId: 11, text: "a" })).error, UNCHECKED);
  assert.equal(s.has("Input.dispatchKeyEvent") || s.has("Input.insertText"), false, "nothing was sent");
  s.hooks.active = "none"; // the page gave no element at all
  assert.equal((await s.ask("key", { tabId: 11, key: "a" })).error, UNCHECKED);
  assert.equal((await s.ask("type", { tabId: 11, text: "a" })).error, UNCHECKED);
  s.hooks.active = 1; // really the body
  { const r = await s.ask("key", { tabId: 11, key: "a" }); assert.equal(r.ok, true, r.error); }
  assert.equal((await s.ask("type", { tabId: 11, text: "a" })).error, "No field is focused; give a ref.");
});

test("A367: type with a ref inserts in one task that re-checks focus and the field; a failed check refuses and the in-page check itself holds", async () => {
  const s = setup();
  s.grant();
  const name = await refOf(s, "Name");
  for (const [v, err] of [["focus", UNCHECKED], ["secret", PASSWORD], ["file", UPLOAD], ["insert", "The browser could not type into that field."]]) {
    s.hooks.insertResult = v;
    const r = await s.ask("type", { tabId: 11, ref: name, text: "x" });
    assert.deepEqual([r.ok, r.error], [false, err], v);
  }
  s.hooks.insertResult = true;
  assert.equal(s.has("Input.insertText"), false);
  // the function the page runs, executed here against stand-in elements
  const fn = s.cmds.find((c) => String(c.params.functionDeclaration ?? "").includes("execCommand")).params.functionDeclaration;
  const run = (el, doc) => vm.runInNewContext(`(${fn})`, { Event: class { constructor(t) { this.type = t; } } }).call(Object.assign(el, { ownerDocument: doc }), "hello");
  const mk = (attrs, over = {}) => { const el = { getAttribute: (k) => attrs[k] ?? null, type: attrs.type ?? "text", value: "", events: [], selectionStart: 0, selectionEnd: 0, dispatchEvent(e) { this.events.push(e.type); }, setRangeText(t) { this.value += t; }, ...over }; el.getRootNode = () => el.ownerDocument; return el; };
  const doc = (active) => ({ activeElement: active, inserted: [], execCommand(c, _s, t) { this.inserted.push(t); return true; } });
  let el = mk({}); let d = doc(el);
  assert.equal(run(el, d), true); assert.deepEqual(d.inserted, ["hello"]);
  el = mk({}); d = doc({}); assert.equal(run(el, d), "focus"); assert.deepEqual(d.inserted, [], "focus moved: nothing inserted");
  el = mk({ type: "password" }); d = doc(el); assert.equal(run(el, d), "secret"); assert.deepEqual(d.inserted, []);
  el = mk({ autocomplete: "one-time-code" }); d = doc(el); assert.equal(run(el, d), "secret");
  el = mk({ type: "file" }); d = doc(el); assert.equal(run(el, d), "file");
  el = mk({}); d = doc(null); el.getRootNode = () => ({ activeElement: el }); assert.equal(run(el, d), true, "a node inside a shadow root is focused within its own root");
  el = mk({}); d = doc(el); d.execCommand = () => false; assert.equal(run(el, d), true, "execCommand refused: value set and input event dispatched"); assert.equal(el.value, "hello"); assert.deepEqual(el.events, ["input"]);
});

// ---- E80 S5: Start makes the grant, with its own Allow scripts box ----
test("A351/A369: Start carries this window's id (the port's, not the page's) and the tick only as a boolean; the extension makes the grant from Minion's answer and keeps its own copy of the tick", async () => {
  const b = boot();
  b.port.say({ op: "panel", id: 1, req: "start", args: { cli: "claude", project: "/p", account: "a1", windowId: 99, allowScripts: true } });
  await b.tick();
  const up = b.native.find((m) => m.op === "panel" && m.req === "start");
  assert.deepEqual(up.args, { cli: "claude", project: "/p", account: "a1", windowId: 1, engine: "chromium", allowScripts: true }, "the window is the port's");
  b.nativePort.deliver({ op: "panel", id: up.id, ok: true, result: { session: { id: "$9", name: "mx-claude-aaaa" }, grant: { id: "g1", windowId: 1, sessionId: "$9", session: "mx-claude-aaaa", scripts: true } } });
  await b.tick();
  assert.deepEqual(b.got.at(-1).result.grant.id, "g1");
  b.nativePort.deliver({ op: "tool", reqId: "r1", grantId: "g1", tool: "evaluate", args: { tabId: 11, script: "1" } });
  await b.tick();
  assert.equal(b.native.find((m) => m.reqId === "r1").ok, true, "the extension holds the grant Start made");
  // unticked: no key at all, and Minion's echo cannot tick it here
  b.port.say({ op: "panel", id: 2, req: "start", args: { cli: "grok", project: "/q", allowScripts: "yes" } });
  await b.tick();
  const up2 = b.native.filter((m) => m.op === "panel" && m.req === "start").at(-1);
  assert.deepEqual(up2.args, { cli: "grok", project: "/q", windowId: 1, engine: "chromium" });
  b.nativePort.deliver({ op: "panel", id: up2.id, ok: true, result: { session: { id: "$8", name: "mx-grok-bbbb" }, grant: { id: "g2", windowId: 1, sessionId: "$8", session: "mx-grok-bbbb", scripts: true } } });
  await b.tick();
  b.nativePort.deliver({ op: "tool", reqId: "r2", grantId: "g2", tool: "evaluate", args: { tabId: 11, script: "1" } });
  await b.tick();
  assert.equal(b.native.find((m) => m.reqId === "r2").error, SCRIPTS_OFF);
  // a start Minion answered without a grant (a session made, the window busy) is passed on as it is
  b.port.say({ op: "panel", id: 3, req: "start", args: { cli: "grok", project: "/q" } });
  await b.tick();
  const up3 = b.native.filter((m) => m.op === "panel" && m.req === "start").at(-1);
  b.nativePort.deliver({ op: "panel", id: up3.id, ok: true, result: { session: { id: "$7", name: "mx-grok-cccc" } } });
  await b.tick();
  assert.equal(b.got.at(-1).ok, true);
});

test("A369/A351: the Start form has its own Allow scripts box, unticked each time the form is shown; a tick is sent only when made; a grant in the answer shows the green dot", async () => {
  const html = fs.readFileSync(path.join(lib, "panel.html"), "utf8");
  assert.ok(/id="s-scripts"/.test(html), "the box is on the Start form");
  const els = new Map();
  const mk = (id, tag = "div", attrs = "") => {
    const l = {};
    const e = { id, tag, hidden: /\bhidden\b/.test(attrs), checked: tag === "input" && /\bchecked\b/.test(attrs), value: "", disabled: false, textContent: "", className: "", children: [], parentNode: { scrollTop: 0, scrollHeight: 0 },
      addEventListener: (t, f) => { (l[t] ??= []).push(f); }, fire: (t) => (l[t] ?? []).forEach((f) => f({ preventDefault() {} })), click() { e.fire("click"); },
      appendChild(c) { e.children.push(c); return c; }, removeChild: () => {}, get firstChild() { return e.children[0]; } };
    return e;
  };
  for (const m of html.matchAll(/<(\w+)([^>]*?)\bid="([^"]+)"([^>]*)>/g)) els.set(m[3], mk(m[3], m[1], m[2] + " " + m[4]));
  const document = { getElementById: (id) => els.get(id), createElement: (t) => mk("", t), addEventListener() {}, visibilityState: "visible" };
  const posted = [];
  let onMsg = null;
  const answer = {
    sessions: { ok: true, result: { tmux: true, sessions: [] } },
    clis: { ok: true, result: { tmux: true, clis: [{ cli: "claude" }], projects: [{ id: "p", name: "api", path: "/work/api" }], accounts: [] } },
    start: { ok: true, result: { session: { id: "$9", name: "mx-claude-aaaa", project: "/work/api", cli: "claude" }, grant: { id: "g1", scripts: true } } },
    view: { ok: true }, stop: { ok: true },
  };
  const port = { postMessage: (m) => { posted.push(m); setTimeout(() => onMsg({ op: "panel", id: m.id, ...(answer[m.req] ?? { ok: true }) }), 0); }, onMessage: { addListener: (f) => { onMsg = f; } }, onDisconnect: { addListener() {} } };
  const ctx = vm.createContext({ document, navigator: { userAgent: "Chrome/146" }, location: { search: "?windowId=7" }, setInterval: () => 0, setTimeout, clearTimeout, chrome: { debugger: {}, runtime: { connect: () => port }, windows: { get: async () => ({ incognito: false }) } } });
  vm.runInContext(fs.readFileSync(path.join(lib, "panel.js"), "utf8"), ctx);
  const tick = () => new Promise((r) => setTimeout(r, 15));
  await tick();
  assert.equal(els.get("s-scripts").checked, false, "first showing: unticked");
  els.get("s-cli").value = "claude"; els.get("s-project").value = "/work/api"; // a stub select does not pick its first option
  els.get("start").fire("submit");
  await tick();
  assert.equal("allowScripts" in posted.find((m) => m.req === "start").args, false, "an untouched box sends no tick");
  assert.equal(els.get("livetext").textContent, "Browser handed to mx-claude-aaaa", "Start's grant is shown at once (the answer said scripts, the panel's own box did not)");
  els.get("stop").click();
  await tick();
  els.get("back").click();
  await tick();
  assert.equal(els.get("s-scripts").checked, false, "shown again after the grant: unticked");
  els.get("s-scripts").checked = true;
  els.get("start").fire("submit");
  await tick();
  assert.equal(posted.filter((m) => m.req === "start").at(-1).args.allowScripts, true);
  assert.equal(els.get("livetext").textContent, "Browser handed to mx-claude-aaaa · Scripts allowed");
  els.get("stop").click();
  await tick();
  els.get("back").click();
  await tick();
  assert.equal(els.get("s-scripts").checked, false, "the tick does not survive the grant");
});

// A375: Allow scripts is browser_evaluate, which needs chrome.debugger. A Firefox-shaped api (no debugger) hides the box on Hand off and on the Start form; a Chromium-shaped one shows both.
test("A375: Allow scripts is hidden on a Firefox-shaped api (Hand off and Start form) and shown on a Chromium-shaped one", async () => {
  const html = fs.readFileSync(path.join(lib, "panel.html"), "utf8");
  const run = async (apiShape) => {
    const els = new Map();
    const mk = (id, tag = "div", attrs = "") => {
      const l = {};
      const e = { id, tag, hidden: /\bhidden\b/.test(attrs), checked: false, value: "", disabled: false, textContent: "", className: "", children: [], parentNode: { scrollTop: 0, scrollHeight: 0 },
        addEventListener: (t, f) => { (l[t] ??= []).push(f); }, fire: (t) => (l[t] ?? []).forEach((f) => f({ preventDefault() {} })), click() { e.fire("click"); },
        appendChild(c) { e.children.push(c); return c; }, removeChild: () => {}, get firstChild() { return e.children[0]; } };
      return e;
    };
    for (const m of html.matchAll(/<(\w+)([^>]*?)\bid="([^"]+)"([^>]*)>/g)) els.set(m[3], mk(m[3], m[1], m[2] + " " + m[4]));
    const document = { getElementById: (id) => els.get(id), createElement: (t) => mk("", t), addEventListener() {}, visibilityState: "visible" };
    let onMsg = null;
    const answer = { sessions: { ok: true, result: { tmux: true, sessions: [{ id: "$1", name: "api", cli: "claude", project: "/p" }] } }, clis: { ok: false }, view: { ok: true } };
    const port = { postMessage: (m) => { setTimeout(() => onMsg({ op: "panel", id: m.id, ...(answer[m.req] ?? { ok: true }) }), 0); }, onMessage: { addListener: (f) => { onMsg = f; } }, onDisconnect: { addListener() {} } };
    const ctx = vm.createContext({ document, navigator: { userAgent: "x" }, location: { search: "?windowId=7" }, setInterval: () => 0, setTimeout, clearTimeout, chrome: { ...apiShape, runtime: { connect: () => port }, windows: { get: async () => ({ incognito: false }) } } });
    vm.runInContext(fs.readFileSync(path.join(lib, "panel.js"), "utf8"), ctx);
    const tick = () => new Promise((r) => setTimeout(r, 15));
    await tick();
    els.get("rows").children[0].children[1].click();
    await tick();
    return { handoff: !els.get("handoff").hidden, ask: !els.get("scriptsask").hidden, start: !els.get("s-scripts-l").hidden };
  };
  assert.deepEqual(await run({}), { handoff: true, ask: false, start: false }, "Firefox-shaped: Hand off offered, no Allow scripts anywhere");
  assert.deepEqual(await run({ debugger: {} }), { handoff: true, ask: true, start: true }, "Chromium-shaped: both boxes shown");
});
