/* Minion reporter: one classic script as Chromium's service worker and Firefox's event page.
   Native port only (com.snowcreeksoftware.minion). Snapshot shape lives in snapshot.js.
   Kept from 0.4.0: hello, usage windows, signed-in checks, {op:"open"}.
   Toolbar card: persist glance in storage.local; send is {op:"sendPage"} from the popup.
   See also:
     lib/snapshot.js — jar/tabs sanitizers, H7, 16 KB cap, glanceFromP
     lib/signin.js — per-site signed-in parsers
     lib/sites.json — AI hosts for usage/signed-in
     lib/popup.html — toolbar card
     lib/panel.js — the side panel (E80 S1): its port "panel:<windowId>" is relayed to the native port below
     lib/panel.grant.js — E80 S3b: the grants a panel's Hand off makes, the browser tools, the debugger (the only place it is attached) */
"use strict";

var api = globalThis.browser || globalThis.chrome;
var ALARM = "minion";
var TAB_MS = 5000;
var JAR_MS = 20000;

if (typeof importScripts === "function") importScripts("signin.js", "snapshot.js", "panel.grant.js");

var sitesP = fetch(api.runtime.getURL("sites.json")).then(function (r) { return r.json(); });

/* ---- BR1: this install's id, made once. 16 random bytes as lowercase Crockford base32. ---- */
var ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";
function newInstallId() {
  var bytes = crypto.getRandomValues(new Uint8Array(16));
  var out = "";
  var acc = 0, bits = 0;
  for (var i = 0; i < bytes.length; i++) {
    acc = (acc << 8) | bytes[i]; bits += 8;
    while (bits >= 5) { out += ALPHABET[(acc >> (bits - 5)) & 31]; bits -= 5; }
    acc &= (1 << bits) - 1;
  }
  if (bits > 0) out += ALPHABET[(acc << (5 - bits)) & 31];
  return out;
}
var installP = null;
function installId() {
  if (!installP) installP = api.storage.local.get("installId").then(function (got) {
    if (got && /^[0-9a-hjkmnp-tv-z]{26}$/.test(got.installId)) return got.installId;
    var id = newInstallId();
    return api.storage.local.set({ installId: id }).then(function () { return id; });
  });
  return installP;
}

/* ---- native port: opened when the worker starts; reopened on backoff ---- */
var port = null;
var nextId = 1;
var waiting = new Map();
var RECONNECT_MS = [1000, 5000, 30000, 60000];
var reconnects = 0;
var reopenTimer = null;

/* ---- E80 S1: the side panel. The panel page connects with port "panel:<windowId>"; its requests ride the one native port as {op:"panel"} and the
   answers and pane frames come back the same way. Nothing else is opened or run here (AP1). One panel watches at a time per profile (the hub keeps one). ---- */
var panelWaiting = new Map(); /* native id -> {port, id, after?} */
var viewer = null;            /* the panel port that last asked to view a session */

function panelAnswer(entry, o) { try { entry.port.postMessage(Object.assign({ op: "panel", id: entry.id }, o)); } catch (e) { /* panel gone */ } }

/* E80 S3b: the grants (lib/panel.grant.js). Everything they say to Minion goes up the same native port. */
function toNative(obj) {
  try {
    if (!port) port = openPort();
    port.postMessage(obj);
    return true;
  } catch (e) { return false; }
}
/* E80 S6: the engine is what this browser lacks, not a user-agent string; Minion takes it from here and refuses a grant that does not carry it. */
var ENGINE = api.debugger ? "chromium" : "firefox";
var grants = typeof MinionGrants !== "undefined" ? MinionGrants.create({
  api: api,
  send: toNative,
  /* The end is already done here; this is only Minion being told (AP5). The answer is not needed. */
  stopUp: function (grantId, reason) { toNative({ op: "panel", id: nextId++, req: "stop", args: { grantId: grantId, reason: reason } }); }
}) : null;
if (typeof MinionGrants !== "undefined") MinionGrants.sweep(api); /* AP10: grants did not survive this worker's restart; whatever debugger it left on does not outlive it */

function panelUp(p, msg) {
  if (!msg || msg.op !== "panel" || typeof msg.req !== "string") return;
  var entry = { port: p, id: msg.id };
  var args = msg.args && typeof msg.args === "object" ? msg.args : {};
  var wid = Number(p.name.slice(6));
  function forward() {
    var nid = nextId++;
    panelWaiting.set(nid, entry);
    if (msg.req === "view") viewer = args.sessionId ? p : (viewer === p ? null : viewer);
    if (!toNative({ op: "panel", id: nid, req: msg.req, args: args })) {
      panelWaiting.delete(nid);
      panelAnswer(entry, { ok: false, native: false, error: "Minion is not installed for this browser." });
    }
  }
  if (msg.req === "stop" && grants && typeof args.grantId === "string" && grants.has(args.grantId)) {
    /* the operator's Stop: clear here first, then Minion is told (stopUp) and the panel is answered */
    grants.stop(args.grantId, args.reason === "cancel" || args.reason === "window" ? args.reason : "stop").then(function () { panelAnswer(entry, { ok: true, result: { ended: true } }); });
    return;
  }
  if (msg.req === "noscripts" && grants && typeof args.grantId === "string" && grants.has(args.grantId)) {
    /* AP14: the operator's untick. Cleared here first, then Minion is told; nothing is typed, and no request turns scripts on. */
    grants.scriptsOff(args.grantId);
    args = { grantId: args.grantId };
    forward();
    return;
  }
  if ((msg.req === "attach" || msg.req === "start") && !grants) {
    panelAnswer(entry, { ok: false, error: "This browser cannot hand over its window yet." });
    return;
  }
  if (msg.req === "attach" || msg.req === "start") {
    /* Hand off and Start are gestures in this window's own panel: the window is the port's, whatever the page said (AP3). */
    if (msg.req === "attach") args = { sessionId: args.sessionId, windowId: wid, engine: ENGINE };
    else { /* E80 S5: Start makes the same grant, so it carries the same two things and nothing else the page might add */
      var s = { cli: args.cli, project: args.project };
      if (args.account !== undefined && args.account !== null && args.account !== "") s.account = args.account;
      s.windowId = wid;
      s.engine = ENGINE;
      args = s;
    }
    if (msg.args && msg.args.move === true && msg.req === "attach") args.move = true;
    /* AP14: this side's copy of the tick is the panel's own boolean; what Minion answers cannot turn scripts on here (gate 2). */
    if (msg.args && msg.args.allowScripts === true) { args.allowScripts = true; entry.scripts = true; }
    entry.after = function (m) {
      if (m.ok !== true || !m.result || !m.result.grant) return; /* a Start that made a session but no grant is the panel's to explain */
      if (!grants || !grants.granted(p, wid, m.result.grant, { scripts: entry.scripts === true })) {
        toNative({ op: "panel", id: nextId++, req: "stop", args: { grantId: String(m.result.grant.id), reason: "stop" } });
        if (msg.req === "attach") { m.ok = false; m.error = "This browser cannot take the grant."; m.result = undefined; }
        else m.result = { session: m.result.session, grantError: "This browser cannot take the grant." };
      }
    };
    Promise.resolve(api.windows.get(wid)).then(function (w) { return !!(w && w.incognito); }, function () { return false; }).then(function (priv) {
      if (priv) panelAnswer(entry, { ok: false, error: msg.req === "start" ? "Starting a session is not offered in a private window." : "Handing over the browser is not offered in a private window." });
      else forward();
    });
    return;
  }
  forward();
}

api.runtime.onConnect.addListener(function (p) {
  if (!/^panel:[0-9]+$/.test(p.name)) return;
  p.onMessage.addListener(function (msg) { panelUp(p, msg); });
  p.onDisconnect.addListener(function () {
    panelWaiting.forEach(function (entry, nid) { if (entry.port === p) panelWaiting.delete(nid); });
    if (grants) grants.panelClosed(p);
    if (viewer === p) {
      viewer = null;
      try { if (port) port.postMessage({ op: "panel", id: nextId++, req: "view", args: { sessionId: null } }); } catch (e) { /* port gone */ }
    }
  });
});

function handleOpen(p, msg) {
  function answer(o) { try { p.postMessage(Object.assign({ reqId: msg.reqId }, o)); } catch (e) { /* port gone */ } }
  var u = null;
  try { u = new URL(String(msg.url)); } catch (e) { /* refused below */ }
  if (!u || u.protocol !== "https:" || String(msg.url).length > 2000) { answer({ ok: false }); return; }
  Promise.resolve(api.tabs.create({ url: u.href, active: true })).then(function (t) {
    answer({ ok: true, tabId: t.id, windowId: t.windowId });
  }, function () { answer({ ok: false }); });
}

function scheduleReopen() {
  if (reopenTimer) return;
  var wait = RECONNECT_MS[Math.min(reconnects, RECONNECT_MS.length - 1)];
  reconnects++;
  reopenTimer = setTimeout(function () {
    reopenTimer = null;
    if (port) return;
    try { port = openPort(); } catch (e) { scheduleReopen(); }
  }, wait);
}

/* T-HUB-VERSION (docs/specs/minion-hub.md V1-V6): the version of the extension-to-host wire, a whole number. It goes up by one only when a message changes
   shape so the other side cannot read it. The host decides; this side makes no version decision of its own, it only says its number and shows the host's sentence. */
var WIRE = 1;

/* The host's refusal of a hello (older or newer than the app) is shown where refusals already are: the button's "!" and its tooltip. */
function showWireError(text) {
  try {
    api.action.setBadgeText({ text: "!" });
    api.action.setBadgeBackgroundColor({ color: "#c62828" });
    api.action.setTitle({ title: clip(text || "Minion refused this extension.", 200) });
  } catch (e) { /* no action button here */ }
}

function openPort() {
  var p = api.runtime.connectNative("com.snowcreeksoftware.minion");
  installId().then(function (id) {
    var helloId = nextId++;
    waiting.set(helloId, function (reply) { if (reply && reply.ok === false && typeof reply.v === "number") showWireError(reply.error); });
    p.postMessage({ op: "hello", v: WIRE, id: helloId, installId: id });
  }, function () {});
  p.onMessage.addListener(function (msg) {
    reconnects = 0;
    if (msg && msg.op === "open") { handleOpen(p, msg); return; }
    if (msg && grants && msg.op === "tool") { grants.tool(msg); return; }
    if (msg && grants && msg.op === "grantEnded") { grants.ended(msg); return; }
    if (msg && grants && msg.op === "log") { grants.log(msg); return; }
    if (msg && msg.op === "panel") {
      var entry = panelWaiting.get(msg.id);
      if (!entry) return;
      panelWaiting.delete(msg.id);
      if (entry.after) entry.after(msg);
      panelAnswer(entry, { ok: msg.ok === true, result: msg.result, error: msg.error });
      return;
    }
    if (msg && msg.op === "pane") { if (viewer) { try { viewer.postMessage(msg); } catch (e) { /* panel gone */ } } return; }
    var done = msg && waiting.get(msg.id);
    if (!done) return;
    waiting.delete(msg.id);
    done(msg);
  });
  p.onDisconnect.addListener(function () {
    var err = (api.runtime.lastError && api.runtime.lastError.message) || "Minion is not installed for this browser.";
    if (port === p) port = null;
    if (grants) grants.nativeDown(); /* the link to Minion is gone: nothing can be told, every grant ends here */
    scheduleReopen();
    waiting.forEach(function (done) { done({ ok: false, error: err }); });
    waiting.clear();
    panelWaiting.forEach(function (entry) { panelAnswer(entry, { ok: false, native: false, error: err }); });
    panelWaiting.clear();
  });
  return p;
}

function send(rec) {
  return new Promise(function (resolve) {
    var id = nextId++;
    waiting.set(id, resolve);
    try {
      if (!port) port = openPort();
      port.postMessage(Object.assign({ id: id, v: WIRE }, rec));
    } catch (e) {
      waiting.delete(id);
      resolve({ ok: false, error: String((e && e.message) || e) });
    }
  });
}

try { port = openPort(); } catch (e) { scheduleReopen(); }

/* ---- usage (0.4.0 parsers; numbers only) ---- */
var PARSERS = {
  "grok.com": function () {
    return fetch("https://grok.com/rest/rate-limits", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ requestKind: "DEFAULT", modelName: "auto" })
    }).then(function (r) {
      if (!r.ok) return null;
      return r.json().then(function (b) {
        var left = null;
        if (typeof b.remainingTokens === "number" && b.totalTokens > 0) left = b.remainingTokens / b.totalTokens;
        else if (typeof b.remainingQueries === "number" && b.totalQueries > 0) left = b.remainingQueries / b.totalQueries;
        if (left === null) return null;
        var used = Math.round(Math.max(0, Math.min(100, 100 - left * 100)) * 10) / 10;
        var now = Date.now();
        var wait = (typeof b.waitTimeSeconds === "number" && b.waitTimeSeconds > 0) ? b.waitTimeSeconds : 0;
        var size = (typeof b.windowSizeSeconds === "number" && b.windowSizeSeconds > 0) ? b.windowSizeSeconds : 0;
        var iso = function (ms) { return new Date(ms).toISOString(); };
        /* Always 5h + week. 5h reset is a quota point only when waitTimeSeconds says so — never invent one from windowSizeSeconds. */
        var windows = { "5h": [null, null], "week": [null, null] };
        var fiveH = 5 * 3600;
        if (size > 0 && size <= fiveH * 1.5) {
          windows["5h"] = [used, wait ? iso(now + wait * 1000) : null];
        } else if (size >= 5 * 86400) {
          windows["week"] = [used, iso(now + size * 1000)];
        } else {
          windows["week"] = [used, wait ? iso(now + wait * 1000) : (size ? iso(now + size * 1000) : null)];
        }
        return { windows: windows };
      });
    });
  },
  "claude.ai": function () { return Promise.resolve(null); },
  "chatgpt.com": function () { return Promise.resolve(null); }
};

function reportUsage() {
  return sitesP.then(function (sites) {
    var rows = [];
    return Promise.all(sites.filter(function (s) { return s.usage && PARSERS[s.host]; }).map(function (s) {
      return PARSERS[s.host]().then(function (p) {
        if (!p || !p.windows) return;
        rows.push({ host: s.host, windows: p.windows });
        return send({ kind: "usage", subj: "web:" + s.host, p: p });
      }).catch(function () {});
    })).then(function () {
      if (!rows.length) return;
      return persistGlance(function (prev) {
        var byHost = Object.create(null);
        (prev.usage || []).forEach(function (u) { if (u && u.host) byHost[u.host] = u; });
        rows.forEach(function (u) { byHost[u.host] = u; });
        prev.usage = Object.keys(byHost).map(function (h) { return byHost[h]; });
        return prev;
      });
    });
  });
}

/* ---- profile jar: one getAll, not per tab, not on the heartbeat ---- */
var jarCache = null;
var jarP = null;

function refreshJar() {
  if (!api.cookies || typeof api.cookies.getAll !== "function") {
    jarCache = { cookiesError: true };
    jarP = Promise.resolve(jarCache);
    return jarP;
  }
  jarP = Promise.resolve(api.cookies.getAll({})).then(function (list) {
    jarCache = { cookies: list };
    return jarCache;
  }, function () {
    jarCache = { cookiesError: true };
    return jarCache;
  });
  return jarP;
}

function ensureJar() {
  if (jarCache) return Promise.resolve(jarCache);
  if (jarP) return jarP;
  return refreshJar();
}

function collectWindows() {
  if (!api.windows || typeof api.windows.getAll !== "function") return Promise.resolve([]);
  return Promise.resolve(api.windows.getAll()).catch(function () { return []; });
}

/* Occupancy only: sample getTargets on this tick. Never take the tab. */
function collectTargets() {
  if (!api.debugger || typeof api.debugger.getTargets !== "function") return Promise.resolve();
  try {
    var ret = api.debugger.getTargets();
    if (ret && typeof ret.then === "function") {
      return ret.then(function (list) {
        return Array.isArray(list) ? list : undefined;
      }, function () { return undefined; });
    }
  } catch (e) { /* callback-only engines */ }
  return new Promise(function (resolve) {
    try {
      api.debugger.getTargets(function (list) {
        if (api.runtime && api.runtime.lastError) resolve(undefined);
        else resolve(Array.isArray(list) ? list : undefined);
      });
    } catch (e) {
      resolve(undefined);
    }
  });
}

var lastSent = null;

function readGlance() {
  return api.storage.local.get("glance").then(function (got) {
    var g = got && got.glance;
    return g && typeof g === "object" ? g : {};
  }, function () { return {}; });
}

function writeGlance(g) {
  if (!g || !MinionSnapshot.keysOk(g)) return Promise.resolve();
  return api.storage.local.set({ glance: g });
}

function persistGlance(patchFn) {
  return readGlance().then(function (prev) {
    var g = patchFn(prev) || prev;
    g.at = new Date().toISOString();
    return writeGlance(g);
  }).catch(function () {});
}

function reportSnapshot(force) {
  return Promise.all([installId(), api.tabs.query({}), collectWindows(), ensureJar(), collectTargets()]).then(function (bits) {
    var id = bits[0];
    var input = {
      tabs: bits[1],
      windows: bits[2],
      cookies: bits[3].cookies,
      cookiesError: bits[3].cookiesError
    };
    if (bits[4]) input.targets = bits[4];
    var p = MinionSnapshot.buildP(input);
    persistGlance(function (prev) {
      return MinionSnapshot.glanceFromP(p, {
        sampled: bits[4] !== undefined,
        signedIn: prev.signedIn,
        usage: prev.usage
      });
    });
    var rec = { kind: "browser.tabs", subj: "profile:" + id, p: p };
    if (!MinionSnapshot.keysOk(rec)) return;
    rec = MinionSnapshot.fitRecord(rec);
    if (!rec) return;
    var json = JSON.stringify(rec.p);
    if (!force && json === lastSent) return;
    return send(rec).then(function (reply) {
      if (reply.ok) lastSent = json;
    });
  }).catch(function () {});
}

var tabDebounce = null;
function tabsChanged() {
  if (tabDebounce) clearTimeout(tabDebounce);
  tabDebounce = setTimeout(function () { tabDebounce = null; reportSnapshot(false); }, TAB_MS);
}

var jarDebounce = null;
function jarChanged() {
  if (jarDebounce) clearTimeout(jarDebounce);
  jarDebounce = setTimeout(function () {
    jarDebounce = null;
    refreshJar().then(function () { reportSnapshot(false); });
  }, JAR_MS);
}

api.tabs.onCreated.addListener(tabsChanged);
api.tabs.onRemoved.addListener(tabsChanged);
api.tabs.onActivated.addListener(tabsChanged);
api.tabs.onUpdated.addListener(function (_id, change) {
  if (change.url || change.title || change.status || change.audible != null || change.discarded != null || change.pinned != null || change.mutedInfo || change.groupId != null) tabsChanged();
});
if (api.windows) {
  if (api.windows.onFocusChanged) api.windows.onFocusChanged.addListener(tabsChanged);
  if (api.windows.onCreated) api.windows.onCreated.addListener(tabsChanged);
  if (api.windows.onRemoved) api.windows.onRemoved.addListener(tabsChanged);
}
try {
  if (api.cookies && api.cookies.onChanged) api.cookies.onChanged.addListener(jarChanged);
} catch (e) {
  jarCache = { cookiesError: true };
}

reportSnapshot(false);

/* ---- sign-in (BR4-BR6) ---- */
var lastSignin = {};
var RESEND_MS = 15 * 60 * 1000;
var RISKY = /\S+@\S+\.\S+|eyJ[\w-]+\.[\w-]+\./;

function clip(s, n) {
  s = String(s || "");
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}

function checkSignin(tabId, host) {
  return Promise.all([
    api.scripting.executeScript({ target: { tabId: tabId }, func: SIGNIN[host] }),
    api.storage.local.get("showNames")
  ]).then(function (both) {
    var res = both[0] && both[0][0] && both[0][0].result;
    if (!res || typeof res.signedIn !== "boolean") return;
    var p = { host: host, signedIn: res.signedIn };
    var name = res.signedIn && both[1] && both[1].showNames === true ? cleanName(res.name) : "";
    if (name) p.name = name;
    var json = JSON.stringify(p);
    var last = lastSignin[host];
    persistGlance(function (prev) {
      var list = [];
      var seen = false;
      (prev.signedIn || []).forEach(function (s) {
        if (!s || !s.host) return;
        if (s.host === host) {
          list.push({ host: host, signedIn: res.signedIn });
          seen = true;
        } else list.push({ host: s.host, signedIn: s.signedIn });
      });
      if (!seen) list.push({ host: host, signedIn: res.signedIn });
      prev.signedIn = list;
      return prev;
    });
    if (last && last.json === json && Date.now() - last.at < RESEND_MS) return;
    return installId().then(function (id) { return send({ kind: "browser.signin", subj: "profile:" + id, p: p }); }).then(function (reply) {
      if (reply.ok) lastSignin[host] = { json: json, at: Date.now() };
    });
  }).catch(function () {});
}

function cleanName(n) {
  n = typeof n === "string" ? n.replace(/\s+/g, " ").trim() : "";
  if (!n || n.length > 60 || /[@\uFF20]/.test(n.normalize("NFKC")) || RISKY.test(n)) return "";
  return n;
}

api.tabs.onUpdated.addListener(function (tabId, change, tab) {
  if (change.status !== "complete" || tab.incognito || !tab.url) return;
  var u;
  try { u = new URL(tab.url); } catch (e) { return; }
  if (u.protocol !== "https:" || typeof SIGNIN === "undefined" || !SIGNIN[u.hostname]) return;
  setTimeout(function () { checkSignin(tabId, u.hostname); }, 3000);
});

/* ---- page: only from the popup Send button ({op:"sendPage"}) ---- */
function badge(tabId, ok, why) {
  api.action.setBadgeText({ tabId: tabId, text: ok ? "✓" : "!" });
  api.action.setBadgeBackgroundColor({ tabId: tabId, color: ok ? "#2e7d32" : "#c62828" });
  api.action.setTitle({ tabId: tabId, title: ok ? "Sent to Minion" : clip(why || "Not sent.", 200) });
}

function selectionOf(tabId) {
  return api.scripting.executeScript({ target: { tabId: tabId }, func: function () { return String(getSelection()); } })
    .then(function (res) { return (res && res[0] && res[0].result) || ""; }, function () { return ""; });
}

function sendPage(tab) {
  if (!tab || tab.id == null) return Promise.resolve({ ok: false, error: "No tab." });
  var u;
  try { u = new URL(tab.url || ""); } catch (e) { u = null; }
  if (!u || (u.protocol !== "https:" && u.protocol !== "http:")) {
    badge(tab.id, false, "Only a web page can be sent.");
    return Promise.resolve({ ok: false, error: "Only a web page can be sent." });
  }
  var url = u.origin + u.pathname;
  if (url.length > 500) {
    badge(tab.id, false, "This page's address is over 500 characters.");
    return Promise.resolve({ ok: false, error: "This page's address is over 500 characters." });
  }
  return selectionOf(tab.id).then(function (sel) {
    var p = { url: url, title: clip(tab.title || u.hostname, 300) };
    if (sel.trim()) {
      if (sel.length > 2000) { p.text = sel.slice(0, 2000); p.clipped = true; } else p.text = sel;
    }
    return send({ kind: "page", subj: "web:" + u.host.toLowerCase(), p: p });
  }).then(function (reply) {
    badge(tab.id, reply.ok, reply.error);
    return reply;
  });
}

api.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
  if (!msg || typeof msg.op !== "string") return;
  if (msg.op === "glance") {
    readGlance().then(function (g) {
      sendResponse(g && MinionSnapshot.keysOk(g) ? g : {});
    }, function () { sendResponse({}); });
    return true;
  }
  if (msg.op === "sendPage") {
    Promise.resolve(api.tabs.query({ active: true, currentWindow: true })).then(function (tabs) {
      return sendPage(tabs && tabs[0]);
    }, function () { return { ok: false, error: "No tab." }; }).then(sendResponse);
    return true;
  }
});

/* ---- alarm: usage + heartbeat (force send; do not getAll the jar) ---- */
api.alarms.onAlarm.addListener(function (a) {
  if (a.name !== ALARM) return;
  reportUsage();
  reportSnapshot(true);
});
api.alarms.get(ALARM).then(function (a) {
  if (!a) api.alarms.create(ALARM, { periodInMinutes: 5, delayInMinutes: 0.1 });
});
