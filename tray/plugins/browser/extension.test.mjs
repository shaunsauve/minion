// PLUG-4 (docs/specs/minion-plugins.md BR1, BR3, BR4, BR6): the extension's own scripts run in a vm with a fake `chrome` and a fake page, no browser.
// background.js is the real file: install ids, the profile subject on browser.tabs, and when browser.signin is (and is not) sent. signin.js is the
// real file run against fixture DOM, one signed-in and one signed-out page per site.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ext = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "extension", "lib");
const src = (f) => fs.readFileSync(path.join(ext, f), "utf8");
const SITES = JSON.parse(src("sites.json"));
const ID = /^[0-9a-hjkmnp-tv-z]{26}$/;

// ---- a page with just enough DOM: nodes {tag, attrs, text}; selectors "tag", "[a]", "[a=v]", "[a^=v]", "[a*=v]", joined by commas ----
const node = (tag, text = "", attrs = {}) => ({ tag, text, attrs, textContent: text });
function matches(n, part) {
  const m = /^([a-z]*)((?:\[[^\]]+\])*)$/.exec(part.trim());
  if (!m) throw new Error(`fake dom does not support ${part}`);
  if (m[1] && n.tag !== m[1]) return false;
  for (const [, a, op, v] of m[2].matchAll(/\[([\w-]+)(?:([\^*]?=)"?([^"\]]*)"?)?\]/g)) {
    const have = n.attrs[a];
    if (have === undefined) return false;
    if (op === "=" && have !== v) return false;
    if (op === "^=" && !have.startsWith(v)) return false;
    if (op === "*=" && !have.includes(v)) return false;
  }
  return true;
}
const page = (nodes) => ({
  querySelectorAll: (sel) => nodes.filter((n) => sel.split(",").some((p) => matches(n, p))),
  querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; },
});

const FIXTURES = {
  "claude.ai": {
    in: page([node("button", "SM Sam", { "data-testid": "user-menu-button" }), node("a", "Chats")]),
    out: page([node("a", "Log in"), node("button", "Continue with Google")]),
  },
  "chatgpt.com": {
    in: page([node("button", "Sam", { "data-testid": "profile-button" })]),
    out: page([node("button", "Log in", { "data-testid": "login-button" })]),
  },
  "grok.com": {
    in: page([node("button", "Sam", { "aria-label": "Account" })]),
    out: page([node("a", "Sign in"), node("a", "Sign up")]),
  },
  "gemini.google.com": {
    in: page([node("a", "", { href: "https://accounts.google.com/SignOutOptions?hl=en", "aria-label": "Google Account: Sam (sam@example.com)" })]),
    out: page([node("a", "Sign in")]),
  },
};
const blank = page([node("div", "Just a moment...")]);

function runCheck(host, doc) {
  const ctx = vm.createContext({ document: doc });
  vm.runInContext(src("signin.js"), ctx);
  return vm.runInContext(`SIGNIN[${JSON.stringify(host)}]()`, ctx);
}

test("signin.js: each sites.json host has a check; signed in, signed out and unclear pages give true, false and null (BR4, BR6)", () => {
  for (const { host } of SITES) {
    const f = FIXTURES[host];
    assert.ok(f, `a fixture for ${host}`);
    assert.equal(runCheck(host, f.in).signedIn, true, `${host} signed in`);
    assert.equal(runCheck(host, f.out).signedIn, false, `${host} signed out`);
    assert.equal(runCheck(host, blank), null, `${host} unclear sends nothing`);
  }
  assert.equal(runCheck("claude.ai", FIXTURES["claude.ai"].in).name, "SM Sam");
  // Gemini's account chip names an address in its label: the check never reads it.
  assert.deepEqual(JSON.parse(JSON.stringify(runCheck("gemini.google.com", FIXTURES["gemini.google.com"].in))), { signedIn: true });
});

test("signin.js reads no cookies, storage or tokens (BR4)", () => {
  const code = src("signin.js").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(code, /cookie|localStorage|sessionStorage|fetch|XMLHttpRequest|indexedDB|\.href\b/i);
});

// ---- background.js in a vm ----
function boot({ tabs = [], storage = {}, doc = blank, tabsReply = { ok: true }, create } = {}) {
  const sent = [];
  const hellos = [];   // E50: what the port says about itself, kept apart from the records so those assertions stay as they were
  const toHost = [];   // E50: replies to an open request (they carry a reqId)
  const ports = [];
  const delays = [];   // every timer the worker asked for, in ms, before the fake shortens it
  let alarm = null;
  const updated = [];
  const chrome = {
    runtime: {
      getURL: (p) => `chrome-extension://x/${p}`, lastError: null,
      onMessage: { addListener() {} }, onConnect: { addListener() {} },
      connectNative: () => {
        const port = { onMessage: { addListener: (fn) => { port.deliver = fn; } }, onDisconnect: { addListener: (fn) => { port.disconnect = fn; } },
          postMessage: (m) => {
            const copy = JSON.parse(JSON.stringify(m));
            if (copy.op === "hello") { hellos.push(copy); return; }
            if (copy.reqId !== undefined) { toHost.push(copy); return; }
            sent.push(copy); setImmediate(() => port.deliver({ id: m.id, ...tabsReply }));
          } };
        ports.push(port);
        return port;
      },
    },
    tabs: { create: create ?? (async (o) => ({ id: 41, windowId: 9, ...o })), query: async () => tabs, onCreated: { addListener() {} }, onRemoved: { addListener() {} }, onActivated: { addListener() {} }, onUpdated: { addListener: (fn) => updated.push(fn) } },
    alarms: { onAlarm: { addListener: (fn) => { alarm = fn; } }, get: async () => ({}), create() {} },
    action: { onClicked: { addListener() {} }, setBadgeText() {}, setBadgeBackgroundColor() {}, setTitle() {} },
    storage: { local: { get: async (k) => ({ [k]: storage[k] }), set: async (o) => { Object.assign(storage, o); } } },
    scripting: { executeScript: async ({ func }) => [{ result: func() }] },
  };
  const ctx = vm.createContext({
    chrome, document: doc, crypto: globalThis.crypto, URL, TextEncoder, console,
    fetch: async (u) => (String(u).endsWith("sites.json") ? { ok: true, json: async () => SITES } : { ok: false }),
    setTimeout: (fn, ms) => { delays.push(ms); return setTimeout(fn, ms >= 1000 ? 0 : ms); }, clearTimeout,
    importScripts: (...files) => { for (const f of files) vm.runInContext(src(f), ctx); },
  });
  vm.runInContext(src("background.js"), ctx);
  const until = async (fn) => { for (let i = 0; i < 200 && !fn(); i++) await new Promise((r) => setTimeout(r, 5)); };
  return {
    sent, storage, until, hellos, toHost, ports, delays,
    heartbeat: () => alarm({ name: "minion" }),
    loaded: (tab, tabId = 7) => updated.forEach((fn) => fn(tabId, { status: "complete" }, { incognito: false, ...tab })),
    setDoc: (d) => { ctx.document = d; },
  };
}
const aiTab = (host, over = {}) => ({ url: `https://${host}/chat/1`, title: "A chat", active: true, incognito: false, lastAccessed: 1, ...over });

test("BR1: each install makes its own 26-character id, keeps it across restarts, and sends browser.tabs (never tabs) under profile:<id>", async () => {
  const a = boot({ tabs: [aiTab("claude.ai")] });
  const b = boot({ tabs: [aiTab("claude.ai")] });
  await a.heartbeat(); await b.heartbeat();
  await a.until(() => a.sent.some((m) => m.kind === "browser.tabs")); await b.until(() => b.sent.some((m) => m.kind === "browser.tabs"));
  const ta = a.sent.find((m) => m.kind === "browser.tabs"), tb = b.sent.find((m) => m.kind === "browser.tabs");
  assert.match(ta.subj, /^profile:[0-9a-hjkmnp-tv-z]{26}$/);
  assert.notEqual(ta.subj, tb.subj, "two profiles are two installs");
  assert.ok(!a.sent.some((m) => m.kind === "tabs"), "the retired kind is never sent");
  assert.equal(ta.p.tabs[0].host, "claude.ai");
  assert.equal(ta.p.tabs[0].path, "/chat/1");
  assert.equal(ta.p.tabs[0].title, "A chat");
  assert.equal(ta.p.tabs[0].active, true);
  assert.equal(ta.p.jarUnknown, true, "no cookies API in this fake → unknown, not empty");
  assert.match(a.storage.installId, ID);
  const again = boot({ tabs: [aiTab("claude.ai")], storage: a.storage });
  await again.heartbeat(); await again.until(() => again.sent.length > 0);
  assert.equal(again.sent.find((m) => m.kind === "browser.tabs").subj, ta.subj, "the id survives a restart");
});

test("BR4: signed in is sent when a known site finishes loading; a name only with Show names on, never an address; incognito and unclear send nothing", async () => {
  const signinOf = (x) => x.sent.find((m) => m.kind === "browser.signin");
  const x = boot({ doc: FIXTURES["claude.ai"].in });
  x.loaded({ url: "https://claude.ai/new" });
  await x.until(() => signinOf(x));
  assert.deepEqual(signinOf(x).p, { host: "claude.ai", signedIn: true }, "no name unless asked for");
  assert.match(signinOf(x).subj, /^profile:[0-9a-hjkmnp-tv-z]{26}$/);

  const named = boot({ doc: FIXTURES["claude.ai"].in, storage: { showNames: true } });
  named.loaded({ url: "https://claude.ai/new" });
  await named.until(() => signinOf(named));
  assert.deepEqual(signinOf(named).p, { host: "claude.ai", signedIn: true, name: "SM Sam" });

  const mail = boot({ doc: page([node("button", "sam@example.com", { "data-testid": "user-menu-button" })]), storage: { showNames: true } });
  mail.loaded({ url: "https://claude.ai/new" });
  await mail.until(() => signinOf(mail));
  assert.deepEqual(signinOf(mail).p, { host: "claude.ai", signedIn: true }, "a name with an @ is dropped, the boolean stays");

  const out = boot({ doc: FIXTURES["chatgpt.com"].out, storage: { showNames: true } });
  out.loaded({ url: "https://chatgpt.com/" });
  await out.until(() => signinOf(out));
  assert.deepEqual(signinOf(out).p, { host: "chatgpt.com", signedIn: false });

  const quiet = boot({ doc: FIXTURES["claude.ai"].in });
  quiet.loaded({ url: "https://claude.ai/new", incognito: true });
  quiet.loaded({ url: "https://example.com/" });
  quiet.loaded({ url: "http://claude.ai/" });
  const unclear = boot({ doc: blank });
  unclear.loaded({ url: "https://claude.ai/new" });
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(signinOf(quiet), undefined);
  assert.equal(signinOf(unclear), undefined, "an unclear page sends nothing");
});

// ---- E50 (BR9): the standing port and the open handler ----
test("BR9: the port opens when the worker starts, says hello with the install id, and a record sent later still goes up the same port", async () => {
  const x = boot({ tabs: [aiTab("claude.ai")] });
  await x.until(() => x.hellos.length > 0);
  assert.equal(x.ports.length, 1, "opened without any record to send");
  assert.equal(x.hellos[0].op, "hello");
  assert.match(x.hellos[0].installId, ID);
  await x.heartbeat();
  await x.until(() => x.sent.some((m) => m.kind === "browser.tabs"));
  assert.equal(x.ports.length, 1, "the record used the standing port");
  assert.equal(x.sent.find((m) => m.kind === "browser.tabs").subj, `profile:${x.hellos[0].installId}`, "the hello names the profile the records name");
});

test("BR9: an open request makes an active tab for an https address and answers its ids; anything else, or a refusal, answers not-ok with no words", async () => {
  const made = [];
  const x = boot({ create: async (o) => { made.push(o); if (o.url.includes("boom")) throw new Error("secret detail"); return { id: 41, windowId: 9 }; } });
  await x.until(() => x.ports.length > 0);
  const ask = async (m) => { const n = x.toHost.length; x.ports[0].deliver(m); await x.until(() => x.toHost.length > n); return x.toHost.at(-1); };
  assert.deepEqual(await ask({ op: "open", reqId: "r1", url: "https://claude.ai/new" }), { reqId: "r1", ok: true, tabId: 41, windowId: 9 });
  assert.deepEqual(JSON.parse(JSON.stringify(made)), [{ url: "https://claude.ai/new", active: true }]);
  for (const url of ["http://claude.ai/", "file:///etc/passwd", "javascript:alert(1)", "data:text/html,x", "chrome://settings", "not a url", `https://claude.ai/${"a".repeat(2000)}`]) {
    assert.deepEqual(await ask({ op: "open", reqId: "r2", url }), { reqId: "r2", ok: false }, url.slice(0, 30));
  }
  assert.equal(made.length, 1, "none of those reached tabs.create");
  assert.deepEqual(await ask({ op: "open", reqId: "r3", url: "https://boom.example/" }), { reqId: "r3", ok: false }, "the browser's own error text is not passed on");
});

test("BR9: when the port drops, it is reopened after 1 s, 5 s, 30 s, then every 60 s, and a host that answers starts the backoff over", async () => {
  const x = boot();
  await x.until(() => x.ports.length === 1);
  await x.until(() => x.sent.some((m) => m.kind === "browser.tabs")); // boot snapshot reply resets backoff; wait it out before dropping
  const drop = async (n) => { x.ports.at(-1).disconnect(); await x.until(() => x.ports.length === n); };
  await drop(2); await drop(3); await drop(4); await drop(5); await drop(6);
  assert.deepEqual(x.delays.filter((d) => d >= 1000), [1000, 5000, 30000, 60000, 60000]);
  x.ports.at(-1).deliver({ id: 99, ok: true }); // the host spoke
  x.delays.length = 0;
  await drop(7);
  assert.deepEqual(x.delays.filter((d) => d >= 1000), [1000], "heard from the host: the next loss starts at 1 s again");
});

test("BR9: opening a tab needs no cookie value; packs are 0.7.0", () => {
  const chromium = JSON.parse(fs.readFileSync(path.join(ext, "..", "apps", "chromium", "manifest.json"), "utf8"));
  const firefox = JSON.parse(fs.readFileSync(path.join(ext, "..", "apps", "firefox", "manifest.json"), "utf8"));
  assert.equal(chromium.version, "0.7.0");
  assert.equal(firefox.version, "0.7.0");
  assert.equal(chromium.action.default_popup, "popup.html");
  assert.doesNotMatch(src("background.js").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, ""), /cookies\.getAll\(\{url/i);
});

test("review 7: pack.sh --check fails when a packed panel.js drifts from lib/", async () => {
  const os = await import("node:os");
  const cp = await import("node:child_process");
  const pth = await import("node:path");
  const fsm = await import("node:fs");
  const real = pth.join(pth.dirname(new URL(import.meta.url).pathname), "..", "..", "..", "extension");
  const tmp = fsm.mkdtempSync(pth.join(os.tmpdir(), "pack-"));
  try {
    fsm.cpSync(real, tmp, { recursive: true, filter: (s) => !s.includes("node_modules") });
    const run = () => cp.spawnSync("bash", [pth.join(tmp, "scripts", "pack.sh"), "--check"], { encoding: "utf8" });
    assert.equal(run().status, 0, "a copy that matches passes");
    fsm.appendFileSync(pth.join(tmp, "apps", "chromium", "panel.js"), "\n// drift\n");
    const r = run();
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /drift: lib\/panel\.js/);
  } finally { fsm.rmSync(tmp, { recursive: true, force: true }); }
});
