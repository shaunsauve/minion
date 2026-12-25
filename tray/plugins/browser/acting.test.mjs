// E80 S4 (docs/specs/agent-proxy.md AP7, AP12, AP14; A366-A371), Minion's half: the acting tools' arguments, the address rule, the per-grant rate with
// browser_evaluate counted, and Allow scripts (off by default, a per-grant switch that can only go off, never carried to the next grant).
// The extension's half is acting-ext.test.mjs; the real browser leg is live-s4.mjs.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createPanel } from "./panel.mjs";
import { makeClock } from "../testkit.mjs";
import { toolsForCaller } from "../../hub/mcp.mjs";

const SCRIPTS_OFF = "Scripts are off for this grant; the operator can allow them when handing over the browser.";
const NOT_WEB = "Only http and https addresses.";
const TOO_MANY = "Too many calls; wait a moment.";
const JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NSJ9.c2lnbmF0dXJl";
const PROFILE = "p".repeat(26);

function world({ ask } = {}) {
  const L = [];
  const sessions = new Map([["$1", { name: "api", created: "1000", panes: [{ pane: "%1", pid: 700, cmd: "claude" }] }], ["$2", { name: "other", created: "1001", panes: [{ pane: "%2", pid: 710, cmd: "claude" }] }]]);
  const ps = new Map([[900, 700], [700, 1], [910, 710], [710, 1]]);
  const exec = async (cmd, args) => {
    L.push(["exec", cmd, ...args]);
    let out = "";
    if (cmd === "ps") out = [...ps].map(([p, pp]) => `${p} ${pp}`).join("\n");
    else if (args[0] === "list-sessions") out = [...sessions].map(([id, s]) => `${id}|~|${s.name}|~|${s.created}`).join("\n");
    else if (args[0] === "list-panes") out = [...sessions].flatMap(([id, s]) => s.panes.map((p) => `${id}|~|${s.name}|~|${p.pane}|~|/work/api|~|${p.cmd}|~|${p.pid}`)).join("\n");
    return { pid: 1, onOutput: (f) => setImmediate(() => f({ stream: "stdout", data: out })), onExit: (f) => setImmediate(() => setImmediate(() => f({ code: 0 }))) };
  };
  const clock = makeClock();
  const sent = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "s4-data-"));
  const link = {
    ask: async (profile, msg) => { L.push(["ask", profile, msg]); sent.push(msg); return ask ? ask(msg) : { url: "http://a.example/x", title: "T", navigated: false }; },
    push: (profile, msg) => { L.push(["push", profile, msg]); return true; },
  };
  const panel = createPanel({ exec, projects: async () => [], accounts: async () => [], dataDir: dir, ...link, setTimer: clock.setTimer, clearTimer: clock.clearTimer, now: clock.now, log: () => {} });
  const attach = (sessionId = "$1", windowId = 4, extra = {}) => panel.request("attach", { engine: "chromium", sessionId, windowId, ...extra }, PROFILE);
  const act = (tool, args = {}, pid = 900) => panel.act({ tool, args }, { src: "mcp:claude", pid });
  return { L, panel, attach, act, clock, sent, sessions };
}
const logs = (L) => L.filter((l) => l[0] === "push" && l[2].op === "log").map((l) => l[2]);

test("A366: each acting tool's arguments are checked here and sent down as given; a bad argument reaches no browser", async () => {
  const w = world();
  await w.attach();
  const good = [
    ["click", { ref: "e3" }], ["click", { x: 10, y: 20, button: "right", count: 2 }], ["type", { ref: "e2", text: "Ann", clear: true, submit: true }], ["type", { text: "x" }],
    ["key", { key: "Enter", modifiers: ["Shift"] }], ["scroll", { dy: 400 }], ["scroll", { ref: "e9" }], ["navigate", { url: "http://127.0.0.1:8000/two" }], ["navigate", { url: "back" }],
    ["tab_new", {}], ["tab_new", { url: "https://a.example/" }], ["tab_switch", { tabId: 7 }], ["tab_close", { tabId: 7 }],
  ];
  for (const [tool, args] of good) {
    const n = w.sent.length;
    await w.act(`browser_${tool}`, args);
    assert.deepEqual(w.sent.at(-1).args, args, tool);
    assert.equal(w.sent.length, n + 1);
  }
  const before = w.sent.length;
  for (const [tool, args] of [["click", {}], ["click", { x: 1 }], ["click", { ref: "e1", count: 4 }], ["click", { ref: "e1", button: "back" }], ["type", { ref: "e1" }], ["type", { text: "x".repeat(5001) }], ["type", { text: "x", ref: "../1" }],
    ["key", {}], ["key", { key: "Enter", modifiers: ["Super"] }], ["scroll", {}], ["scroll", { dy: "10" }], ["navigate", {}], ["navigate", { url: "x".repeat(2001) }], ["tab_switch", {}], ["tab_close", { tabId: -1 }], ["tab_new", { url: 5 }]]) {
    await assert.rejects(w.act(tool, args), (e) => e.refusal === true, `${tool} ${JSON.stringify(args)}`);
  }
  assert.equal(w.sent.length, before, "nothing went down the link");
});

test("A367: navigate and tab_new refuse every address that is not http or https (about:blank is allowed) before the browser hears of it", async () => {
  const w = world();
  await w.attach();
  const bad = ["file:///etc/passwd", "chrome://settings", "chrome-extension://abc/x.html", "devtools://devtools/bundled/x.html", "view-source:http://a.example/", "data:text/html,<p>x", "javascript:alert(1)", "about:config", "FILE:///etc/hosts", " javascript:1", "https://chromewebstore.google.com/detail/x", "https://chrome.google.com/webstore/detail/x", "nonsense", "//a.example/"];
  const n = w.sent.length;
  for (const url of bad) for (const tool of ["navigate", "tab_new"]) await assert.rejects(w.act(tool, { url }), (e) => e.refusal === true && e.message === NOT_WEB, `${tool} ${url}`);
  assert.equal(w.sent.length, n, "no frame for any of them");
  assert.ok(logs(w.L).length >= 1, "a refusal is logged");
  await w.act("tab_new", { url: "about:blank" });
  await w.act("navigate", { url: "about:blank" });
  await w.act("navigate", { url: "reload" });
  assert.equal(w.sent.length, n + 3);
});

test("A368: 120 calls a minute per grant; the 121st sends no frame; evaluate counts; 20 screenshots; a second grant has its own budget; a minute later it answers again", async () => {
  const w = world({ ask: (m) => (m.tool === "screenshot" ? { url: "http://a.example/", width: 1, height: 1, image: { mime: "image/jpeg", data: "AAAA" } } : { url: "http://a.example/", title: "T", page: { value: "1" }, navigated: false, window: {}, grant: {}, tabs: [] }) });
  await w.attach("$1", 4, { allowScripts: true });
  await w.attach("$2", 5);
  const pidB = 910;
  for (let i = 0; i < 100; i++) await w.act("tabs");
  for (let i = 0; i < 20; i++) await w.act("evaluate", { script: "1" });
  const frames = w.sent.length;
  await assert.rejects(w.act("tabs"), (e) => e.message === TOO_MANY, "the 121st");
  await assert.rejects(w.act("evaluate", { script: "1" }), (e) => e.message === TOO_MANY);
  assert.equal(w.sent.length, frames, "no tool frame for it");
  assert.ok(await w.act("tabs", {}, pidB), "the other grant has its own budget");
  await w.clock.advance(61_000);
  assert.ok(await w.act("tabs"), "a minute later");
  let shots = 0;
  for (; shots < 30; shots++) { try { await w.act("screenshot"); } catch (e) { assert.equal(e.message, TOO_MANY); break; } }
  assert.equal(shots, 20);
  assert.ok(await w.act("tabs"), "other tools still answer");
});

test("A369: a grant made without Allow scripts refuses browser_evaluate here, logs it, asks the browser nothing; the tool is not offered to that caller", async () => {
  const w = world();
  const g = await w.attach();
  assert.equal(g.grant.scripts, false, "unticked is the default");
  const n = w.sent.length;
  await assert.rejects(w.act("evaluate", { script: "window.__ran=1" }), (e) => e.refusal === true && e.message === SCRIPTS_OFF);
  assert.equal(w.sent.length, n, "nothing went down the link");
  const line = logs(w.L).at(-1);
  assert.deepEqual([line.tool, line.ok, line.note], ["evaluate", false, SCRIPTS_OFF]);
  const offered = async (pid) => (await toolsForCaller({ ask: async (op, args) => w.act(args.tool, args.args, args.pid).then((p) => ({ p }), () => ({ p: { allowed: false } })), pid })).map((t) => t.name);
  assert.equal((await offered(900)).includes("browser_evaluate"), false);
  assert.equal((await offered(900)).includes("browser_click"), true, "the other tools are");
  for (const v of ["yes", 1, "true", null]) {
    const w2 = world();
    assert.equal((await w2.attach("$1", 4, { allowScripts: v })).grant.scripts, false, `only boolean true ticks it: ${v}`);
  }
});

test("A370: ticked, evaluate is forwarded; the reply is H8-shaped, redacted, clipped to 60,000, and an error stays under page", async () => {
  let reply = { url: "http://a.example/x", title: "Fixture", page: { value: '"Fixture"' }, clipped: false };
  const w = world({ ask: () => reply });
  const g = await w.attach("$1", 4, { allowScripts: true });
  assert.equal(g.grant.scripts, true);
  let p = await w.act("browser_evaluate", { script: "(window.__ran=1, document.title)" });
  assert.deepEqual(w.sent.at(-1), { op: "tool", grantId: g.grant.id, tool: "evaluate", args: { script: "(window.__ran=1, document.title)" } });
  assert.deepEqual([p.url, p.page.value, p.page.title, p.clipped], ["http://a.example/x", '"Fixture"', "Fixture", false]);
  reply = { url: "http://a.example/", title: "t", page: { value: JSON.stringify(JWT) } };
  p = await w.act("evaluate", { script: "tok" });
  assert.equal(JSON.stringify(p).includes("eyJ"), false);
  assert.match(p.page.value, /\[redacted\]/);
  reply = { url: "http://a.example/", title: "t", page: { value: JSON.stringify("a".repeat(200_000)) } };
  p = await w.act("evaluate", { script: "big" });
  assert.equal(p.page.value.length, 60_000);
  assert.equal(p.clipped, true);
  reply = { url: "http://a.example/", title: "t", page: { error: `boom ${JWT}` } };
  p = await w.act("evaluate", { script: "throw 1" });
  assert.deepEqual(Object.keys(p.page).sort(), ["error", "title"]);
  assert.equal(p.page.error.includes("eyJ"), false);
  for (const bad of [{}, { script: "" }, { script: "x".repeat(10_001) }, { script: "1", timeoutMs: 10_001 }, { script: 5 }]) await assert.rejects(w.act("evaluate", bad), (e) => e.refusal === true, JSON.stringify(bad));
  // a second window's grant, made unticked for another session, refuses
  const g2 = await w.attach("$2", 5);
  assert.equal(g2.grant.scripts, false);
  await assert.rejects(w.act("evaluate", { script: "1" }, 910), (e) => e.message === SCRIPTS_OFF);
  const offered = async (pid) => (await toolsForCaller({ ask: async (_op, args) => w.act(args.tool, args.args, args.pid).then((r) => ({ p: r }), () => ({ p: { allowed: false } })), pid })).map((t) => t.name).includes("browser_evaluate");
  assert.deepEqual([await offered(900), await offered(910)], [true, false], "offered only to the caller whose grant has it");
});

test("A371: untick mid-grant refuses the next evaluate and types nothing; ticking mid-grant is not possible; the next grant starts unticked after Stop and after every end event", async () => {
  const w = world();
  const g = await w.attach("$1", 4, { allowScripts: true });
  await w.act("evaluate", { script: "1" });
  const typed = () => w.L.filter((l) => l[0] === "exec" && ["set-buffer", "paste-buffer", "send-keys"].includes(l[2])).length;
  const t0 = typed();
  assert.deepEqual(await w.panel.request("noscripts", { grantId: g.grant.id }, PROFILE), { scripts: false });
  await assert.rejects(w.act("evaluate", { script: "1" }), (e) => e.message === SCRIPTS_OFF);
  assert.equal(typed(), t0, "nothing typed into the session");
  assert.equal(w.L.filter((l) => l[0] === "push" && l[2].op === "grantEnded").length, 0, "the grant stays");
  // there is no request that turns it on
  for (const req of ["scriptsOn", "scripts", "allowScripts"]) await assert.rejects(w.panel.request(req, { grantId: g.grant.id, allow: true }, PROFILE), (e) => e.refusal === true);
  await assert.rejects(w.panel.request("noscripts", { grantId: "g99" }, PROFILE), (e) => e.refusal === true);
  await assert.rejects(w.panel.request("noscripts", { grantId: g.grant.id }, "q".repeat(26)), (e) => e.refusal === true, "another profile's grant");
  // each end event, then the same session handed off again unticked
  for (const end of ["stop", "session", "moved", "stopAll"]) {
    const x = world();
    const a = await x.attach("$1", 4, { allowScripts: true });
    if (end === "stop") await x.panel.request("stop", { grantId: a.grant.id }, PROFILE);
    else if (end === "session") { x.sessions.delete("$1"); await x.panel.stopAll(); x.sessions.set("$1", { name: "api", created: "1000", panes: [{ pane: "%1", pid: 700, cmd: "claude" }] }); }
    else if (end === "moved") { const mv = await x.attach("$1", 6, { move: true, allowScripts: false }); await x.panel.request("stop", { grantId: mv.grant.id }, PROFILE); }
    else await x.panel.stopAll();
    const b = await x.attach("$1", 4);
    assert.equal(b.grant.scripts, false, `after ${end}`);
    await assert.rejects(x.act("evaluate", { script: "1" }), (e) => e.message === SCRIPTS_OFF, `after ${end}`);
  }
});
