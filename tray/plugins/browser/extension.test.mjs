// PLUG-4 (docs/specs/minion-plugins.md BR1, BR3, BR4, BR6): the extension's own scripts run in a vm with a fake `chrome` and a fake page, no browser.
// background.js is the real file: install ids, the profile subject on browser.tabs, and when browser.signin is (and is not) sent. signin.js is the
// real file run against fixture DOM, one signed-in and one signed-out page per site.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ext = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "extension");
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
    in: page([node("button", "SM Shaun", { "data-testid": "user-menu-button" }), node("a", "Chats")]),
    out: page([node("a", "Log in"), node("button", "Continue with Google")]),
  },
  "chatgpt.com": {
    in: page([node("button", "Shaun", { "data-testid": "profile-button" })]),
    out: page([node("button", "Log in", { "data-testid": "login-button" })]),
  },
  "grok.com": {
    in: page([node("button", "Shaun", { "aria-label": "Account" })]),
    out: page([node("a", "Sign in"), node("a", "Sign up")]),
  },
  "gemini.google.com": {
    in: page([node("a", "", { href: "https://accounts.google.com/SignOutOptions?hl=en", "aria-label": "Google Account: Shaun (shaun@example.com)" })]),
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
  assert.equal(runCheck("claude.ai", FIXTURES["claude.ai"].in).name, "SM Shaun");
  // Gemini's account chip names an address in its label: the check never reads it.
  assert.deepEqual(JSON.parse(JSON.stringify(runCheck("gemini.google.com", FIXTURES["gemini.google.com"].in))), { signedIn: true });
});

test("signin.js reads no cookies, storage or tokens (BR4)", () => {
  const code = src("signin.js").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(code, /cookie|localStorage|sessionStorage|fetch|XMLHttpRequest|indexedDB|\.href\b/i);
});

// ---- background.js in a vm ----
function boot({ tabs = [], storage = {}, doc = blank, tabsReply = { ok: true } } = {}) {
  const sent = [];
  let alarm = null;
  const updated = [];
  const chrome = {
    runtime: {
      getURL: (p) => `chrome-extension://x/${p}`, lastError: null,
      connectNative: () => {
        const port = { onMessage: { addListener: (fn) => { port.deliver = fn; } }, onDisconnect: { addListener() {} },
          postMessage: (m) => { sent.push(JSON.parse(JSON.stringify(m))); setImmediate(() => port.deliver({ id: m.id, ...tabsReply })); } };
        return port;
      },
    },
    tabs: { query: async () => tabs, onCreated: { addListener() {} }, onRemoved: { addListener() {} }, onUpdated: { addListener: (fn) => updated.push(fn) } },
    alarms: { onAlarm: { addListener: (fn) => { alarm = fn; } }, get: async () => ({}), create() {} },
    action: { onClicked: { addListener() {} } },
    storage: { local: { get: async (k) => ({ [k]: storage[k] }), set: async (o) => { Object.assign(storage, o); } } },
    scripting: { executeScript: async ({ func }) => [{ result: func() }] },
  };
  const ctx = vm.createContext({
    chrome, document: doc, crypto: globalThis.crypto, URL, console,
    fetch: async (u) => (String(u).endsWith("sites.json") ? { ok: true, json: async () => SITES } : { ok: false }),
    setTimeout: (fn, ms) => setTimeout(fn, ms >= 1000 ? 0 : ms), clearTimeout,
    importScripts: (f) => vm.runInContext(src(f), ctx),
  });
  vm.runInContext(src("background.js"), ctx);
  const until = async (fn) => { for (let i = 0; i < 200 && !fn(); i++) await new Promise((r) => setTimeout(r, 5)); };
  return {
    sent, storage, until,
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
  assert.deepEqual(ta.p.tabs, [{ host: "claude.ai", path: "/chat/1", title: "A chat", active: true }]);
  assert.match(a.storage.installId, ID);
  const again = boot({ tabs: [aiTab("claude.ai")], storage: a.storage });
  await again.heartbeat(); await again.until(() => again.sent.length > 0);
  assert.equal(again.sent.find((m) => m.kind === "browser.tabs").subj, ta.subj, "the id survives a restart");
});

test("BR4: signed in is sent when a known site finishes loading; a name only with Show names on, never an address; incognito and unclear send nothing", async () => {
  const x = boot({ doc: FIXTURES["claude.ai"].in });
  x.loaded({ url: "https://claude.ai/new" });
  await x.until(() => x.sent.length > 0);
  assert.deepEqual(x.sent[0].p, { host: "claude.ai", signedIn: true }, "no name unless asked for");
  assert.equal(x.sent[0].kind, "browser.signin");
  assert.match(x.sent[0].subj, /^profile:[0-9a-hjkmnp-tv-z]{26}$/);

  const named = boot({ doc: FIXTURES["claude.ai"].in, storage: { showNames: true } });
  named.loaded({ url: "https://claude.ai/new" });
  await named.until(() => named.sent.length > 0);
  assert.deepEqual(named.sent[0].p, { host: "claude.ai", signedIn: true, name: "SM Shaun" });

  const mail = boot({ doc: page([node("button", "shaun@example.com", { "data-testid": "user-menu-button" })]), storage: { showNames: true } });
  mail.loaded({ url: "https://claude.ai/new" });
  await mail.until(() => mail.sent.length > 0);
  assert.deepEqual(mail.sent[0].p, { host: "claude.ai", signedIn: true }, "a name with an @ is dropped, the boolean stays");

  const out = boot({ doc: FIXTURES["chatgpt.com"].out, storage: { showNames: true } });
  out.loaded({ url: "https://chatgpt.com/" });
  await out.until(() => out.sent.length > 0);
  assert.deepEqual(out.sent[0].p, { host: "chatgpt.com", signedIn: false });

  const quiet = boot({ doc: FIXTURES["claude.ai"].in });
  quiet.loaded({ url: "https://claude.ai/new", incognito: true });
  quiet.loaded({ url: "https://example.com/" });
  quiet.loaded({ url: "http://claude.ai/" });
  const unclear = boot({ doc: blank });
  unclear.loaded({ url: "https://claude.ai/new" });
  await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual(quiet.sent, []);
  assert.deepEqual(unclear.sent, [], "an unclear page sends nothing");
});
