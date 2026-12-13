/* Minion browser reporter v0.4 (E39 slice C, docs/specs/minion-hub.md; PLUG-4, docs/specs/minion-plugins.md BR1-BR6).
   One classic script, run as Chromium's service worker and as Firefox's event page (manifest "background":
   Chrome 121+ ignores "scripts" in MV3, Firefox 121+ ignores "service_worker"; MDN manifest.json/background).
   It reports four things, all through one native messaging port to `minion host`, and nothing else:
   - usage: every 5 minutes (the alarm), one parser per sites.json host with usage: true. Numbers only (H7).
   - tabs (browser.tabs): a snapshot of open AI-site tabs on change (5 s debounce) and on the alarm as a heartbeat.
   - sign-in (browser.signin): when a tab of a sites.json host finishes loading, signin.js runs that site's check in the page and sends
     signed in or not, and a display name only if the operator turned on "Show names" in the options page. Never a cookie or an address.
   Both carry subject profile:<installId>: 16 random bytes made on first run and kept in storage.local (BR1), so two browser profiles never
   overwrite each other. The label for a profile is set in Minion and never sent here.
   - page: on the operator's click of the toolbar button, and only then; activeTab grants that one tab.
   - open (E50, BR9): one more thing comes IN on the same port: {op:"open", reqId, url}. The port is opened when this worker starts and kept
     (reopened after 1 s, 5 s, 30 s, then every 60 s), so Minion can reach this profile. An https: address is opened with tabs.create({url, active:true})
     and the tab and window ids go back. Nothing about the session leaves the browser; the extension reads no cookie to do this.
   It reads a page's DOM in two cases only: the selection, on the operator's click; and the sign-in check (signin.js), on a sites.json host's tab.
   See also:
     extension/sites.json - the one list of AI sites (H13).
     extension/signin.js - the per-site checks (BR6). extension/options.html - the Show names switch.
     tray/hub/host.mjs - the native host this port talks to.
     tray/hub/records.mjs - the app's checks on everything sent from here. */
"use strict";

var api = globalThis.browser || globalThis.chrome;
var HOST_NAME = "com.iahp.minion";
var ALARM = "minion";
var MAX_TABS = 40;

var sitesP = fetch(api.runtime.getURL("sites.json")).then(function (r) { return r.json(); });
// Chromium loads signin.js here; Firefox lists it before this file in the manifest's "scripts".
if (typeof importScripts === "function") importScripts("signin.js");

/* ---- BR1: this install's id, made once. 16 random bytes as lowercase Crockford base32 (26 characters; the hub's subjects are lowercase). ---- */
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

/* ---- the native port: opened when the worker starts and kept; dropped on disconnect, then reopened on a backoff (or sooner by the next send) ---- */
var port = null;
var nextId = 1;
var waiting = new Map(); // id -> resolve; each reply carries the id it answers
var RECONNECT_MS = [1000, 5000, 30000, 60000];
var reconnects = 0;
var reopenTimer = null;

// BR9: an https: address of at most 2,000 characters, opened active in this profile; the answer is the ids, never an error's words.
function handleOpen(p, msg) {
  function answer(o) { try { p.postMessage(Object.assign({ reqId: msg.reqId }, o)); } catch (e) { /* the port is gone; the app times out */ } }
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

function openPort() {
  var p = api.runtime.connectNative(HOST_NAME);
  // Tell the host which profile this is, so it can hold the link that lets Minion open a tab here (BR1, BR9).
  installId().then(function (id) { p.postMessage({ op: "hello", id: nextId++, installId: id }); }, function () {});
  p.onMessage.addListener(function (msg) {
    reconnects = 0; // the host answered: the next loss starts the backoff over
    if (msg && msg.op === "open") { handleOpen(p, msg); return; }
    var done = msg && waiting.get(msg.id);
    if (!done) return;
    waiting.delete(msg.id);
    done(msg);
  });
  p.onDisconnect.addListener(function () {
    var err = (api.runtime.lastError && api.runtime.lastError.message) || "Minion is not installed for this browser.";
    if (port === p) port = null;
    scheduleReopen();
    // The host is gone, so nothing in flight will be answered.
    waiting.forEach(function (done) { done({ ok: false, error: err }); });
    waiting.clear();
  });
  return p;
}

function send(rec) {
  return new Promise(function (resolve) {
    var id = nextId++;
    waiting.set(id, resolve);
    try {
      if (!port) port = openPort();
      port.postMessage(Object.assign({ id: id }, rec));
    } catch (e) {
      waiting.delete(id);
      resolve({ ok: false, error: String((e && e.message) || e) });
    }
  });
}

try { port = openPort(); } catch (e) { scheduleReopen(); }

/* ---- usage ----
   Each parser returns {windows: {"web <name>": [usedPercent, resetsAt ISO | null]}} or null to send nothing.
   Keys carry the "web " prefix so a reported window never shares a key with a fetched one (H10). */
var PARSERS = {
  // UNVERIFIED: request and response shape are from public clients, as collected in
  // docs/specs/minion-accounts.md "The request" (E35.19): POST rest/rate-limits with
  // {requestKind, modelName}; answer remainingTokens/totalTokens or remainingQueries/totalQueries,
  // windowSizeSeconds, waitTimeSeconds. The model spelling "auto" and whether the call needs the site's
  // x-statsig-id header are unverified; a refusal or an unexpected body sends nothing.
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
        if (left === null) return null; // no guessing at new field names
        var used = Math.round(Math.max(0, Math.min(100, 100 - left * 100)) * 10) / 10;
        var now = Date.now();
        var reset = null;
        if (typeof b.waitTimeSeconds === "number" && b.waitTimeSeconds > 0) reset = now + b.waitTimeSeconds * 1000;
        else if (used > 0 && typeof b.windowSizeSeconds === "number") reset = now + b.windowSizeSeconds * 1000; // rolling: an upper bound
        return { windows: { "web chat": [used, reset === null ? null : new Date(reset).toISOString()] } };
      });
    });
  },
  // STUB: no spec names a usage endpoint or shape for claude.ai; it sends nothing until one does.
  "claude.ai": function () { return Promise.resolve(null); },
  // STUB: no spec names a usage endpoint or shape for chatgpt.com; it sends nothing until one does.
  "chatgpt.com": function () { return Promise.resolve(null); }
};

function reportUsage() {
  return sitesP.then(function (sites) {
    return Promise.all(sites.filter(function (s) { return s.usage && PARSERS[s.host]; }).map(function (s) {
      return PARSERS[s.host]().then(function (p) {
        if (p) return send({ kind: "usage", subj: "web:" + s.host, p: p });
      }).catch(function () { /* signed out, offline or blocked: nothing to report this round */ });
    }));
  });
}

/* ---- tabs ---- */
var lastTabs = null;    // the last snapshot sent, as JSON; a restart sends once more, which is harmless
var debounce = null;

function clip(s, n) {
  s = String(s || "");
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}

// A title holding an address or a credential would get the whole snapshot refused (H7); that tab goes without one.
var RISKY = /\S+@\S+\.\S+|eyJ[\w-]+\.[\w-]+\./;

function snapshot() {
  return sitesP.then(function (sites) {
    var hosts = new Set(sites.map(function (s) { return s.host; }));
    return api.tabs.query({}).then(function (tabs) {
      var mine = [];
      tabs.forEach(function (t) {
        if (t.incognito || !t.url) return; // without host permission there is no url, so other sites drop out here
        var u;
        try { u = new URL(t.url); } catch (e) { return; }
        if (u.protocol !== "https:" || !hosts.has(u.hostname)) return;
        var title = clip(t.title, 120);
        mine.push({ at: t.lastAccessed || 0, tab: { host: u.hostname, path: clip(u.pathname, 200), title: RISKY.test(title) ? "" : title, active: Boolean(t.active) } });
      });
      mine.sort(function (a, b) { return b.at - a.at; });
      var p = { tabs: mine.slice(0, MAX_TABS).map(function (m) { return m.tab; }) };
      if (mine.length > MAX_TABS) p.more = mine.length - MAX_TABS;
      return p;
    });
  });
}

function reportTabs(force) {
  return snapshot().then(function (p) {
    var json = JSON.stringify(p);
    if (!force && json === lastTabs) return;
    // The browser itself is not named here: Arc and Brave present as Chrome, so the host sets src ext:<name> from its --browser flag.
    return installId().then(function (id) { return send({ kind: "browser.tabs", subj: "profile:" + id, p: p }); }).then(function (reply) {
      if (reply.ok) lastTabs = json;
    });
  }).catch(function () {});
}

function tabsChanged() {
  if (debounce) clearTimeout(debounce);
  debounce = setTimeout(function () { debounce = null; reportTabs(false); }, 5000);
}

api.tabs.onCreated.addListener(tabsChanged);
api.tabs.onRemoved.addListener(tabsChanged);
api.tabs.onUpdated.addListener(function (_id, change) { if (change.url || change.title) tabsChanged(); });

/* ---- sign-in (BR4-BR6): run in the page when a tab of a known site finishes loading; never a background fetch, so a closed site keeps its last state ---- */
var lastSignin = {};  // host -> {json, at}: a changed answer is sent at once, an unchanged one at most every 15 minutes
var RESEND_MS = 15 * 60 * 1000;

function checkSignin(tabId, host) {
  return Promise.all([
    api.scripting.executeScript({ target: { tabId: tabId }, func: SIGNIN[host] }),
    api.storage.local.get("showNames")
  ]).then(function (both) {
    var res = both[0] && both[0][0] && both[0][0].result;
    if (!res || typeof res.signedIn !== "boolean") return; // the page gave no clear answer: send nothing
    var p = { host: host, signedIn: res.signedIn };
    var name = res.signedIn && both[1] && both[1].showNames === true ? cleanName(res.name) : "";
    if (name) p.name = name;
    var json = JSON.stringify(p);
    var last = lastSignin[host];
    if (last && last.json === json && Date.now() - last.at < RESEND_MS) return;
    return installId().then(function (id) { return send({ kind: "browser.signin", subj: "profile:" + id, p: p }); }).then(function (reply) {
      if (reply.ok) lastSignin[host] = { json: json, at: Date.now() };
    });
  }).catch(function () { /* a page that will not run a script, or a closed tab: nothing to report */ });
}

// A display name only: at most 60 characters, and dropped whole when it holds an @ (or looks like an address or a token).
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
  // Single-page sites draw their sign-in button after the load event.
  setTimeout(function () { checkSignin(tabId, u.hostname); }, 3000);
});

/* ---- page: only on the operator's click ---- */
function badge(tabId, ok, why) {
  api.action.setBadgeText({ tabId: tabId, text: ok ? "✓" : "!" });
  api.action.setBadgeBackgroundColor({ tabId: tabId, color: ok ? "#2e7d32" : "#c62828" });
  api.action.setTitle({ tabId: tabId, title: ok ? "Sent to Minion" : clip(why || "Not sent.", 200) });
}

function selectionOf(tabId) {
  // A PDF, a store page or a browser page will not run a script: then the page goes without text.
  return api.scripting.executeScript({ target: { tabId: tabId }, func: function () { return String(getSelection()); } })
    .then(function (res) { return (res && res[0] && res[0].result) || ""; }, function () { return ""; });
}

api.action.onClicked.addListener(function (tab) {
  var u;
  try { u = new URL(tab.url || ""); } catch (e) { u = null; }
  if (!u || (u.protocol !== "https:" && u.protocol !== "http:")) { badge(tab.id, false, "Only a web page can be sent."); return; }
  // Origin and path only: queries and fragments carry sign-in codes and signed links (spec "Why strip").
  var url = u.origin + u.pathname;
  if (url.length > 500) { badge(tab.id, false, "This page's address is over 500 characters."); return; }
  selectionOf(tab.id).then(function (sel) {
    var p = { url: url, title: clip(tab.title || u.hostname, 300) };
    if (sel.trim()) {
      if (sel.length > 2000) { p.text = sel.slice(0, 2000); p.clipped = true; } else p.text = sel;
    }
    return send({ kind: "page", subj: "web:" + u.host.toLowerCase(), p: p });
  }).then(function (reply) { badge(tab.id, reply.ok, reply.error); });
});

/* ---- the alarm: usage, and the tabs heartbeat that lets a reader mark a closed browser stale ---- */
api.alarms.onAlarm.addListener(function (a) {
  if (a.name !== ALARM) return;
  reportUsage();
  reportTabs(true);
});
api.alarms.get(ALARM).then(function (a) {
  if (!a) api.alarms.create(ALARM, { periodInMinutes: 5, delayInMinutes: 0.1 });
});
