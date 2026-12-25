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
/* E80 S6: Allow scripts is browser_evaluate, which needs chrome.debugger. An engine without it (Firefox) never shows the box; feature detection, not a user-agent test. */
function scriptsOffered(a) { return !!(a && a.debugger); }
function notice(reply, browser) {
  if (!reply) return null;
  if (reply.native === false) return "Minion isn't connected to this browser. In Minion, open Browsers and install for " + browser + ", or run `minion install --browser " + browser + "`.";
  if (reply.ok === false) return /not running/i.test(String(reply.error)) ? "Open Minion to use the side panel." : String(reply.error || "Minion could not do that.");
  if (reply.result && reply.result.tmux === false) return "Minion needs tmux for side-panel sessions (`brew install tmux`).";
  return null;
}
/* The compose box sends one line: line breaks become spaces, other control bytes are dropped, tab stays (the plugin enforces the same). */
function oneLine(text) { return String(text).replace(/\r\n|\r|\n/g, " ").replace(/[\x00-\x08\x0a-\x1f\x7f]/g, ""); }
/* Start form (E80 S2): the projects shown for what was typed into the filter box (shown only when there are more than 8). Pure, so a test runs it. */
var FILTER_OVER = 8;
function filterProjects(projects, text) {
  var t = String(text || "").trim().toLowerCase();
  if (!t || projects.length <= FILTER_OVER) return projects;
  return projects.filter(function (p) { return (p.name + " " + p.path).toLowerCase().indexOf(t) >= 0; });
}
/* The logins offered for one CLI: those of its provider, by label. */
function accountsFor(accounts, cli) { return accounts.filter(function (a) { return a.provider === cli; }); }
/* One live-log line (AP9, E80 S3b): time, tool, tab title, origin and path, target, and ok or the refusal. Pure, so a test runs it. */
function logText(line) {
  var d = new Date(line.t), two = function (n) { return (n < 10 ? "0" : "") + n; };
  var time = two(d.getHours()) + ":" + two(d.getMinutes()) + ":" + two(d.getSeconds());
  var bits = [time, String(line.tool || "")];
  if (line.title) bits.push(line.title);
  if (line.url) bits.push(line.url);
  if (line.target) bits.push(line.target);
  bits.push(line.ok ? "ok" : "refused: " + (line.note || ""));
  return bits.join(" · ");
}
/* Hand off's request (E80 S4, AP14): the tick is sent only when it is exactly true, so an unticked panel says nothing about scripts. */
function handoffArgs(sessionId, scripts, move) {
  var a = { sessionId: sessionId };
  if (scripts === true) a.allowScripts = true;
  if (move === true) a.move = true;
  return a;
}
function grantLabel(session, scripts) { return "Browser handed to " + session + (scripts ? " · Scripts allowed" : ""); }
var END_WORDS = { stop: "the operator pressed Stop", panel: "the side panel was closed", window: "the window was closed", link: "the browser disconnected from Minion", cancel: "the operator cancelled debugging", moved: "the browser was handed to another session", session: "the session ended" };
globalThis.MinionPanel = { scriptsOffered: scriptsOffered, browserName: browserName, notice: notice, oneLine: oneLine, filterProjects: filterProjects, accountsFor: accountsFor, logText: logText, handoffArgs: handoffArgs, grantLabel: grantLabel, END_WORDS: END_WORDS };

if (typeof document !== "undefined" && document.getElementById) (function () {
  var $ = function (id) { return document.getElementById(id); };
  var browser = browserName(navigator);
  var port = null;
  var pending = new Map();
  var nextId = 1;
  var current = null; /* {id, name} of the session being shown */
  var pollTimer = null;
  var wid = 0;
  var priv = false;    /* this window is a private one: no Hand off, no Start */
  var granted = null;  /* {id, session}: the grant this panel made */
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

  /* ---- Start (E80 S2): the CLI, project and login the plugin offered; Start asks the plugin to run it and the new session is then watched like any other. ---- */
  var offer = null; /* the last clis answer: {clis, projects, accounts} */
  function fill(sel, rows, text, value) {
    sel.textContent = "";
    rows.forEach(function (r) { var o = document.createElement("option"); o.value = value(r); o.textContent = text(r); sel.appendChild(o); });
  }
  function drawProjects() {
    var keep = $("s-project").value;
    var shown = filterProjects(offer.projects, $("s-find").value);
    fill($("s-project"), shown, function (p) { return p.name || p.path; }, function (p) { return p.path; });
    if (shown.some(function (p) { return p.path === keep; })) $("s-project").value = keep;
    $("s-find-l").hidden = offer.projects.length <= FILTER_OVER;
    $("s-go").disabled = shown.length === 0;
  }
  function drawAccounts() {
    var rows = accountsFor(offer.accounts, $("s-cli").value);
    var keep = $("s-account").value;
    fill($("s-account"), [{ id: "", name: "Default login" }].concat(rows), function (a) { return a.name; }, function (a) { return a.id; });
    if (rows.some(function (a) { return a.id === keep; })) $("s-account").value = keep;
    $("s-account-l").hidden = rows.length === 0;
  }
  function loadOffer() {
    return request("clis").then(function (r) {
      if (!(r.ok && r.result && r.result.clis)) { $("start").hidden = true; return; }
      var first = !offer;
      offer = r.result;
      var cli = $("s-cli").value;
      fill($("s-cli"), offer.clis, function (c) { return c.cli; }, function (c) { return c.cli; });
      if (!first && offer.clis.some(function (c) { return c.cli === cli; })) $("s-cli").value = cli;
      drawProjects();
      drawAccounts();
      $("s-scripts").checked = false;
      $("start").hidden = priv;
    });
  }
  $("s-cli").addEventListener("change", function () { if (offer) drawAccounts(); });
  $("s-find").addEventListener("input", function () { if (offer) drawProjects(); });
  $("start").addEventListener("submit", function (e) {
    e.preventDefault();
    if (!offer || !$("s-project").value || $("s-go").disabled) return;
    var args = { cli: $("s-cli").value, project: $("s-project").value };
    if ($("s-account").value) args.account = $("s-account").value;
    /* AP14: Start makes a grant too, so it has its own Allow scripts box; the tick is sent only when exactly true and never carried to the next Start */
    var ticked = $("s-scripts").checked === true;
    if (ticked) args.allowScripts = true;
    $("s-scripts").checked = false;
    $("s-go").disabled = true;
    say("Starting " + args.cli + "…");
    request("start", args).then(function (r) {
      $("s-go").disabled = false;
      if (r.ok && r.result && r.result.session) {
        var made = r.result.grant;
        if (made && !granted) granted = { id: made.id, session: r.result.session.name, scripts: ticked && made.scripts === true };
        watch(r.result.session);
        if (r.result.grantError) say(r.result.grantError + " Use Hand off browser when ready.");
        return;
      }
      say(notice(r, browser) || "Minion could not start it.");
    });
  });

  function refresh() {
    if (current) return Promise.resolve();
    return request("sessions").then(function (r) {
      var n = notice(r, browser);
      say(n);
      if (r.ok && r.result && r.result.tmux !== false) { renderRows(r.result.sessions || []); show("list"); if (!offer) loadOffer(); }
      else { $("list").hidden = true; }
    });
  }

  function watch(s) {
    current = { id: s.id, name: s.name };
    $("title").textContent = s.name;
    $("term").textContent = "";
    say("");
    show("watch");
    $("movehere").hidden = true;
    $("scripts").checked = false;
    drawGrant();
    request("view", { sessionId: s.id, visible: document.visibilityState === "visible" }).then(function (r) { if (r.ok === false) { say(notice(r, browser)); } });
  }
  /* ---- Hand off (E80 S3b): the grant is made from this button and no other; its green dot, Stop and live log stay up while it lives ---- */
  function addLog(line) {
    var ol = $("log"), li = document.createElement("li");
    li.textContent = logText(line);
    if (!line.ok) li.className = "refused";
    ol.appendChild(li);
    while (ol.children.length > 200) ol.removeChild(ol.firstChild);
    ol.parentNode.scrollTop = ol.parentNode.scrollHeight;
  }
  function drawGrant() {
    $("live").hidden = !granted;
    $("livetext").textContent = granted ? grantLabel(granted.session, granted.scripts) : "";
    $("scriptsoff").hidden = !(granted && granted.scripts);
    if (!granted) $("scripts").checked = false; /* AP14: every new offer starts unticked */
    $("scriptsask").hidden = !(!!current && !granted && !priv && scriptsOffered(api));
    $("logwrap").hidden = !granted;
    if (!granted) $("log").textContent = "";
    var can = !!current && !granted && !priv;
    $("handoff").hidden = !can;
    if (!can) $("movehere").hidden = true;
    $("start").hidden = priv || !offer;
  }
  function handoff(move) {
    if (!current || granted || priv) return;
    var s = current;
    var ticked = $("scripts").checked === true;
    request("attach", handoffArgs(s.id, ticked, move)).then(function (r) {
      if (r.ok && r.result && r.result.grant) { granted = { id: r.result.grant.id, session: s.name, scripts: ticked && r.result.grant.scripts === true }; $("movehere").hidden = true; say(""); drawGrant(); return; }
      say(notice(r, browser) || "Minion could not hand over the browser.");
      $("movehere").hidden = !/already handed to window/.test(String(r.error));
    });
  }
  $("handoff").addEventListener("click", function () { handoff(false); });
  $("movehere").addEventListener("click", function () { handoff(true); });
  $("scriptsoff").addEventListener("click", function () {
    var g = granted;
    if (!g || !g.scripts) return;
    g.scripts = false;
    drawGrant();
    request("noscripts", { grantId: g.id });
  });
  $("stop").addEventListener("click", function () {
    var g = granted;
    if (!g) return;
    request("stop", { grantId: g.id }).then(function () { if (granted === g) { granted = null; drawGrant(); say("The browser was taken back (the operator pressed Stop)."); } });
  });

  function back() {
    var had = current;
    current = null;
    $("title").textContent = "Agent sessions";
    $("state").textContent = "";
    if (had) request("view", { sessionId: null });
    $("s-scripts").checked = false; /* the Start form is shown again: unticked */
    drawGrant();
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
    } else if (msg.op === "log") {
      if (granted && msg.grantId === granted.id && msg.line) addLog(msg.line);
    } else if (msg.op === "grant" && msg.ended) {
      if (granted && msg.grantId === granted.id) { granted = null; drawGrant(); say("The browser was taken back (" + (END_WORDS[msg.reason] || String(msg.reason)) + ")."); }
    } else if (msg.op === "pane" && current && msg.sessionId === current.id) {
      if (msg.ended) { current.ended = true; $("state").textContent = "Session ended"; return; }
      $("state").textContent = "";
      $("term").textContent = msg.text;
    }
  }

  $("s-scripts-l").hidden = !scriptsOffered(api);
  windowId().then(function (w) {
    wid = Number(w) || 0;
    return Promise.resolve(api.windows && api.windows.get ? api.windows.get(wid) : null).then(function (win) { priv = !!(win && win.incognito); }, function () {});
  }).then(function () {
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
