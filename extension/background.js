/* Minion Watch browser reporter (E39 slice C, docs/specs/minion-watch-hub.md).
   One classic script, run as Chromium's service worker and as Firefox's event page (manifest "background":
   Chrome 121+ ignores "scripts" in MV3, Firefox 121+ ignores "service_worker"; MDN manifest.json/background).
   It reports three things, all through one native messaging port to `minion-watch host`, and nothing else:
   - usage: every 5 minutes (the alarm), one parser per sites.json host with usage: true. Numbers only (H7).
   - tabs: a snapshot of open AI-site tabs on change (5 s debounce) and on the alarm as a heartbeat.
   - page: on the operator's click of the toolbar button, and only then; activeTab grants that one tab.
   It never reads a page's DOM except the selection, on that click.
   See also:
     minion-watch/extension/sites.json - the one list of AI sites (H13).
     minion-watch/tray/hub/host.mjs - the native host this port talks to.
     minion-watch/tray/hub/records.mjs - the app's checks on everything sent from here. */
"use strict";

var api = globalThis.browser || globalThis.chrome;
var HOST_NAME = "com.iahp.minion_watch";
var ALARM = "minion-watch";
var MAX_TABS = 40;

var sitesP = fetch(api.runtime.getURL("sites.json")).then(function (r) { return r.json(); });

/* ---- the native port: opened on first use, dropped on disconnect, reopened by the next send ---- */
var port = null;
var nextId = 1;
var waiting = new Map(); // id -> resolve; each reply carries the id it answers

function openPort() {
  var p = api.runtime.connectNative(HOST_NAME);
  p.onMessage.addListener(function (msg) {
    var done = msg && waiting.get(msg.id);
    if (!done) return;
    waiting.delete(msg.id);
    done(msg);
  });
  p.onDisconnect.addListener(function () {
    var err = (api.runtime.lastError && api.runtime.lastError.message) || "Minion Watch is not installed for this browser.";
    port = null;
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

/* ---- usage ----
   Each parser returns {windows: {"web <name>": [usedPercent, resetsAt ISO | null]}} or null to send nothing.
   Keys carry the "web " prefix so a reported window never shares a key with a fetched one (H10). */
var PARSERS = {
  // UNVERIFIED: request and response shape are from public clients, as collected in
  // docs/specs/minion-watch-accounts.md "The request" (E35.19): POST rest/rate-limits with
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
    // No subject: Arc and Brave present as Chrome, so the host sets browser:<name> from its --browser flag.
    return send({ kind: "tabs", p: p }).then(function (reply) {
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

/* ---- page: only on the operator's click ---- */
function badge(tabId, ok, why) {
  api.action.setBadgeText({ tabId: tabId, text: ok ? "✓" : "!" });
  api.action.setBadgeBackgroundColor({ tabId: tabId, color: ok ? "#2e7d32" : "#c62828" });
  api.action.setTitle({ tabId: tabId, title: ok ? "Sent to Minion Watch" : clip(why || "Not sent.", 200) });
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
