/* Minion side panel (E80 S1, docs/specs/agent-proxy.md): lists the tmux agent sessions, shows one as plain-text snapshots, and types to it.
   Everything goes through one runtime port to the service worker (background.js); this page starts no process and opens no other connection.
   Plain text only: xterm.js is Proposed, not built.
   See also:
     lib/background.js — the panel port and the one native port
     tray/plugins/browser/panel.mjs — what answers these requests */
"use strict";

var api = globalThis.browser || globalThis.chrome;

/* The words for each not-connected state, and nothing else is offered (A350). Pure, so a test runs it without a page. */
function browserName(nav) {
  var ua = (nav && nav.userAgent) || "";
  if (/Firefox\//.test(ua)) return "firefox";
  if (/Edg\//.test(ua)) return "edge";
  if (nav && nav.brave) return "brave";
  return "chrome";
}
function notice(reply, browser) {
  if (!reply) return null;
  if (reply.native === false) return "Minion isn't connected to this browser. In Minion, open Browsers and install for " + browser + ", or run `minion install --browser " + browser + "`.";
  if (reply.ok === false) return /not running/i.test(String(reply.error)) ? "Open Minion to use the side panel." : String(reply.error || "Minion could not do that.");
  if (reply.result && reply.result.tmux === false) return "Minion needs tmux for side-panel sessions (`brew install tmux`).";
  return null;
}
/* The compose box sends one line: line breaks become spaces, other control bytes are dropped, tab stays (the plugin enforces the same). */
function oneLine(text) { return String(text).replace(/\r\n|\r|\n/g, " ").replace(/[\x00-\x08\x0a-\x1f\x7f]/g, ""); }
globalThis.MinionPanel = { browserName: browserName, notice: notice, oneLine: oneLine };

if (typeof document !== "undefined" && document.getElementById) (function () {
  var $ = function (id) { return document.getElementById(id); };
  var browser = browserName(navigator);
  var port = null;
  var pending = new Map();
  var nextId = 1;
  var current = null; /* {id, name} of the session being shown */
  var pollTimer = null;
  var KEYS = [["Enter", "Enter"], ["Esc", "Escape"], ["Ctrl-C", "Ctrl-C"], ["Tab", "Tab"], ["↑", "Up"], ["↓", "Down"], ["←", "Left"], ["→", "Right"]];

  function windowId() {
    var m = location.search.match(/[?&]windowId=(\d+)/);
    if (m) return Promise.resolve(m[1]);
    return Promise.resolve(api.windows.getCurrent()).then(function (w) { return String((w && w.id) || 0); }, function () { return "0"; });
  }

  function request(req, args) {
    return new Promise(function (resolve) {
      if (!port) { resolve({ ok: false, native: false }); return; }
      var id = nextId++;
      pending.set(id, resolve);
      try { port.postMessage({ op: "panel", id: id, req: req, args: args || {} }); } catch (e) { pending.delete(id); resolve({ ok: false, error: "The panel lost its connection to the extension. Reload it." }); }
    });
  }

  function say(text) { $("notice").textContent = text || ""; }
  function show(which) { $("list").hidden = which !== "list"; $("watch").hidden = which !== "watch"; }

  function renderRows(sessions) {
    var ul = $("rows");
    ul.textContent = "";
    sessions.forEach(function (s) {
      var li = document.createElement("li");
      var who = document.createElement("div");
      who.className = "who";
      var name = document.createElement("div");
      name.className = "name";
      name.textContent = s.name;
      var meta = document.createElement("div");
      meta.className = "meta";
      meta.textContent = s.cli + " · " + (String(s.project).split("/").filter(Boolean).pop() || s.project);
      who.appendChild(name);
      who.appendChild(meta);
      var btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = "Just watch";
      btn.addEventListener("click", function () { watch(s); });
      li.appendChild(who);
      li.appendChild(btn);
      ul.appendChild(li);
    });
    $("empty").hidden = sessions.length > 0;
  }

  function refresh() {
    if (current) return Promise.resolve();
    return request("sessions").then(function (r) {
      var n = notice(r, browser);
      say(n);
      if (r.ok && r.result && r.result.tmux !== false) { renderRows(r.result.sessions || []); show("list"); }
      else { $("list").hidden = true; }
    });
  }

  function watch(s) {
    current = { id: s.id, name: s.name };
    $("title").textContent = s.name;
    $("term").textContent = "";
    say("");
    show("watch");
    request("view", { sessionId: s.id, visible: document.visibilityState === "visible" }).then(function (r) { if (r.ok === false) { say(notice(r, browser)); } });
  }
  function back() {
    var had = current;
    current = null;
    $("title").textContent = "Agent sessions";
    $("state").textContent = "";
    if (had) request("view", { sessionId: null });
    refresh();
  }

  /* Every few seconds: the list refreshes, or, with a session open, view is sent again. The watch lives in the hub, so a hub or link that restarted
     has forgotten it; this puts it back, and until it answers the notice stands in for a frame that would be stale. */
  function beat() {
    if (!current) { refresh(); return; }
    var mine = current;
    if (mine.ended) return; // the final frame and "Session ended" stay until another session is picked
    request("view", { sessionId: mine.id, visible: document.visibilityState === "visible" }).then(function (r) {
      if (current !== mine) return;
      if (mine.ended) return;
      if (r.ok === false) {
        say(notice(r, browser));
        if (r.native === false || /not running/i.test(String(r.error))) { $("term").textContent = ""; $("state").textContent = ""; } // link down: the notice replaces a frame that would be stale
      } else say("");
    });
  }

  function sendKeys(args) {
    if (!current) return;
    args.sessionId = current.id;
    request("keys", args).then(function (r) { say(r.ok ? "" : notice(r, browser)); });
  }

  KEYS.forEach(function (k) {
    var b = document.createElement("button");
    b.type = "button";
    b.textContent = k[0];
    b.addEventListener("click", function () { sendKeys({ key: k[1] }); });
    $("keys").appendChild(b);
  });
  $("compose").addEventListener("submit", function (e) {
    e.preventDefault();
    var text = oneLine($("line").value);
    if (!text) return;
    $("line").value = "";
    sendKeys({ text: text });
  });
  $("back").addEventListener("click", back);
  document.addEventListener("visibilitychange", function () {
    if (current) request("view", { sessionId: current.id, visible: document.visibilityState === "visible" });
  });

  function onMessage(msg) {
    if (!msg) return;
    if (msg.op === "panel") {
      var done = pending.get(msg.id);
      if (done) { pending.delete(msg.id); done(msg); }
    } else if (msg.op === "pane" && current && msg.sessionId === current.id) {
      if (msg.ended) { current.ended = true; $("state").textContent = "Session ended"; return; }
      $("state").textContent = "";
      $("term").textContent = msg.text;
    }
  }

  windowId().then(function (wid) {
    try {
      port = api.runtime.connect({ name: "panel:" + wid });
      port.onMessage.addListener(onMessage);
      port.onDisconnect.addListener(function () {
        port = null;
        pending.forEach(function (done) { done({ ok: false, error: "The panel lost its connection to the extension. Reload it." }); });
        pending.clear();
      });
    } catch (e) { port = null; }
    refresh();
    pollTimer = setInterval(beat, 3000);
  });
})();
