/* Minion grants (E80 S3b, docs/specs/agent-proxy.md): the extension's half of "this tmux session may drive this browser window".
   A grant exists here only because the side panel's Hand off made it (AP3, gate 2 of AP6): a tool frame naming any other grant id is refused before a tab is
   looked at. This file holds the grant table, the window scope (AP4), the read-only (S3) and acting (S4) tool runners, and the Allow scripts switch (AP14), the panel's live log (AP9) and every end event in
   one order (AP5): clear, detach the debugger, answer calls in flight, and only then tell Minion. It is the only place that attaches the debugger (AP10),
   and only to a tab inside a live grant on the first tool that needs it; lib/snapshot.js (passive reporting) never does.
   Classic script: importScripts in Chromium's service worker, and `MinionGrants.create({api, send, stopUp, ...})` is how a test or background.js uses it.
   Nothing a tool returns is written anywhere (AP11): replies go to `send` and the log keeps origin and path only.
   See also:
     lib/background.js - wires the panel port, the native frames {op:"tool"|"grantEnded"|"log"} and the debugger/tab/window events to this
     lib/panel.js - draws the log and the Stop control from the messages this posts to the panel port
     tray/plugins/browser/grants.mjs - Minion's half: binding, rate, redaction, the reply's shape
     tray/plugins/browser/grant-ext.test.mjs - this file against a fake chrome */
"use strict";
(function (root) {
  var NO_GRANT = "No browser is handed to this session. Ask the operator to open Minion's side panel and hand this session the browser.";
  var OUT = "That tab is not in the window you were given.";
  var NOT_WEB = "Only http and https addresses.";
  var DEBUGGED = "This tab is being debugged by something else (DevTools or another extension). Pick another tab or ask the operator.";
  var TAKEN_BACK = "The browser was taken back.";
  var TAB_CLOSED = "The tab closed.";
  var STALE = "that ref is stale; take a new snapshot";
  var TOO_BIG = "page too large to capture; try full: false";
  var NO_ANSWER = "The browser did not answer.";
  var PASSWORD = "Typing into password fields is not allowed; ask the operator to sign in.";
  var UPLOAD = "Uploading files is not allowed.";
  var UNCHECKED = "That field cannot be checked for a password; click a plain field first, or ask the operator to type it.";
  var SCRIPTS_OFF = "Scripts are off for this grant; the operator can allow them when handing over the browser.";
  var NO_FINISH = "the script did not finish in time";
  var MAX_TEXT = 60000, MAX_LINES = 200, MAX_LINE = 500, MAX_LOG = 200, MAX_BUF = 500, MAX_JPEG = 800 * 1024, MAX_WIDTH = 1280, CALL_MS = 18000;
  var SKIP_ROLES = { generic: 1, none: 1, presentation: 1, InlineTextBox: 1, LineBreak: 1, RootWebArea: 1, WebArea: 1 };
  var INTERACTIVE = { button: 1, link: 1, textbox: 1, searchbox: 1, checkbox: 1, radio: 1, combobox: 1, listbox: 1, menuitem: 1, tab: 1, "switch": 1, slider: 1, spinbutton: 1, option: 1 };
  var FIELDS = { textbox: 1, searchbox: 1, combobox: 1, spinbutton: 1 };

  function refuse(m) { var e = new Error(m); e.refusal = true; return e; }
  function clip(s, n) { s = String(s == null ? "" : s); return s.length > n ? s.slice(0, n) : s; }
  /* AP7: http(s) only (about:blank too), never the Chrome Web Store. The Minion side judges the same rule before a frame is sent (two gates). */
  function webUrl(u) {
    if (u === "about:blank") return true;
    try {
      var x = new URL(u);
      if (x.protocol !== "http:" && x.protocol !== "https:") return false;
      return !(x.hostname === "chromewebstore.google.com" || (x.hostname === "chrome.google.com" && x.pathname.indexOf("/webstore") === 0));
    } catch (e) { return false; }
  }
  function webOk(tab) { return webUrl(tab.url || tab.pendingUrl || ""); }
  function addressOk(u) { return typeof u === "string" && u.length <= 2000 && u === u.trim() && webUrl(u); }
  /* AP7: what makes a field one the agent may never type into. type=password, and any autocomplete token that names a credential or a code. */
  var SECRET_AC = /one-time-code|current-password|new-password/i;
  function attrsOf(a) {
    var o = {};
    for (var i = 0; a && i + 1 < a.length; i += 2) o[String(a[i]).toLowerCase()] = String(a[i + 1]);
    return o;
  }
  function isSecret(o) { return String(o.type || "").toLowerCase() === "password" || SECRET_AC.test(o.autocomplete || ""); }
  var KEYS = { Enter: [13, "Enter", "\r"], Tab: [9, "Tab"], Escape: [27, "Escape"], Backspace: [8, "Backspace"], Delete: [46, "Delete"], ArrowUp: [38, "ArrowUp"], ArrowDown: [40, "ArrowDown"], ArrowLeft: [37, "ArrowLeft"], ArrowRight: [39, "ArrowRight"], PageDown: [34, "PageDown"], PageUp: [33, "PageUp"], Home: [36, "Home"], End: [35, "End"] };
  var KEY_ALIAS = { Up: "ArrowUp", Down: "ArrowDown", Left: "ArrowLeft", Right: "ArrowRight", Esc: "Escape", Return: "Enter" };
  var MODBITS = { Alt: 1, Control: 2, Meta: 4, Shift: 8 };
  /* Origin and path, never query or fragment (AP9, AP11). */
  function safeUrl(u) {
    try { var x = new URL(String(u || "")); return x.protocol === "http:" || x.protocol === "https:" ? x.origin + x.pathname : x.protocol; } catch (e) { return ""; }
  }

  /* The SW's own shrink: decode the capture, scale to at most 1280 wide, re-encode until it is at most 800 KB (AP12). null when this engine cannot. */
  function defaultShrink(b64, o) {
    if (typeof createImageBitmap !== "function" || typeof OffscreenCanvas !== "function") return Promise.resolve(null);
    var bytes = Uint8Array.from(atob(b64), function (c) { return c.charCodeAt(0); });
    return createImageBitmap(new Blob([bytes], { type: o.recode ? "image/png" : "image/jpeg" })).then(function (bmp) {
      /* the decoded bitmap is the big allocation: free it as soon as the last draw is done, on every path */
      var closeBmp = function (v) { try { bmp.close(); } catch (e) { /* engine without close */ } return v; };
      if (!o.recode && bmp.width <= o.maxWidth && bytes.length <= o.maxBytes) return closeBmp({ data: b64, width: bmp.width, height: bmp.height });
      var scale = Math.min(1, o.maxWidth / bmp.width), q = 0.8, last = null;
      function attempt(i) {
        var w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
        var cv = new OffscreenCanvas(w, h);
        cv.getContext("2d").drawImage(bmp, 0, 0, w, h);
        return cv.convertToBlob({ type: "image/jpeg", quality: q }).then(function (blob) { return blob.arrayBuffer().then(function (buf) {
          var u8 = new Uint8Array(buf), s = "";
          for (var j = 0; j < u8.length; j += 8192) s += String.fromCharCode.apply(null, u8.subarray(j, j + 8192));
          last = { data: btoa(s), width: w, height: h };
          if (u8.length <= o.maxBytes || i >= 5) return last;
          q = Math.max(0.3, q - 0.12); scale *= 0.85;
          return attempt(i + 1);
        }); });
      }
      return attempt(0).then(closeBmp, function (e) { closeBmp(); throw e; });
    });
  }


  /* ---- Firefox page functions (E80 S6). scripting.executeScript serialises each one into the page's own world, so none may close over anything in this file.
     Refs live in the page (globalThis.__minionRefs = {grant, map}, one per document, in the extension's isolated world) because there is no ax tree to hold them; a navigation drops them, and a ref made under another grant is stale (AP5).
     AP7 is judged here, in the page, on the element that really holds focus after focus() ran, not on what the ref was taken to be. ---- */
  function ffSnapshotPage(grantId) {
    if (!/^https?:$/.test(location.protocol)) return null; /* the same web-only rule as click and type */
    var SEL = "a[href],button,input,textarea,select,summary,[role=button],[role=link],[role=checkbox],[role=textbox],[role=tab],[role=menuitem],[contenteditable='']";
    var map = new Map(), out = [], list = document.querySelectorAll(SEL);
    globalThis.__minionRefs = { grant: grantId, map: map };
    for (var i = 0; i < list.length && out.length < 300; i++) {
      var el = list[i], tag = String(el.tagName).toLowerCase(), type = String(el.getAttribute("type") || "").toLowerCase();
      if (tag === "input" && (type === "hidden" || type === "file")) continue;
      var r = el.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      /* hidden the way the accessibility tree hides it: visibility, or aria-hidden on it or any ancestor (display:none and the hidden attribute have no box, above) */
      var cs = getComputedStyle(el);
      if (cs.visibility === "hidden" || cs.visibility === "collapse" || (el.closest && el.closest("[aria-hidden='true']"))) continue;
      var role = el.getAttribute("role") || (tag === "a" ? "link" : tag === "button" || tag === "summary" ? "button" : tag === "select" ? "combobox" : tag === "textarea" ? "textbox" :
        tag === "input" ? (type === "checkbox" ? "checkbox" : type === "radio" ? "radio" : /^(submit|button|reset|image)$/.test(type) ? "button" : "textbox") : "generic");
      var field = tag === "input" || tag === "textarea" || tag === "select";
      /* a field is named by its label, never by its value */
      var name = el.getAttribute("aria-label") || (field ? (el.getAttribute("placeholder") || el.getAttribute("name") || "") : String(el.textContent || ""));
      if (tag === "input" && role === "button") name = el.getAttribute("aria-label") || el.getAttribute("value") || "";
      var node = { ref: "e" + (out.length + 1), role: role, name: String(name).replace(/\s+/g, " ").trim().slice(0, 200) };
      if ((type === "checkbox" || type === "radio") && el.checked) node.checked = true;
      if (el.disabled) node.disabled = true;
      map.set(node.ref, el);
      out.push(node);
    }
    return { text: document.body ? String(document.body.innerText || "") : "", nodes: out };
  }
  function ffClickPage(grantId, ref, x, y, count) {
    var el;
    if (!/^https?:$/.test(location.protocol)) return { unchecked: true }; /* fail closed on anything that is not a web page */
    if (ref !== null) { var m = globalThis.__minionRefs; el = m && m.grant === grantId ? m.map.get(ref) : null; if (!el || !el.isConnected) return { stale: true }; }
    else { el = document.elementFromPoint(x, y); if (!el) return { unchecked: true }; }
    function isFile(n) { return !!n && String(n.tagName).toLowerCase() === "input" && String(n.getAttribute("type") || n.type || "").toLowerCase() === "file"; }
    var lab = el.closest ? el.closest("label") : null;
    if (isFile(el) || isFile(lab && lab.control)) return { file: true };
    if (el.scrollIntoView) el.scrollIntoView({ block: "center", inline: "center" });
    if (el.focus) el.focus({ preventScroll: true }); /* a real click focuses what it lands on (a no-op on what cannot take focus) */
    var rect = el.getBoundingClientRect(), cx = ref !== null ? rect.left + rect.width / 2 : x, cy = ref !== null ? rect.top + rect.height / 2 : y;
    function fire(type, n) { el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window, detail: n, clientX: cx, clientY: cy, button: 0 })); }
    for (var n = 1; n <= count; n++) { fire("mousedown", n); fire("mouseup", n); fire("click", n); }
    if (count === 2) fire("dblclick", 2);
    return { ok: true };
  }
  function ffTypePage(grantId, ref, text, clear, submit) {
    var el;
    if (!/^https?:$/.test(location.protocol)) return { unchecked: true };
    if (ref !== null) { var m = globalThis.__minionRefs; el = m && m.grant === grantId ? m.map.get(ref) : null; if (!el || !el.isConnected) return { stale: true }; }
    else { el = document.activeElement; if (!el || el === document.body || el === document.documentElement) return { nofocus: true }; }
    var SECRET = /one-time-code|current-password|new-password/i, TEXTY = /^(|text|search|email|url|tel|number)$/;
    function judge(n) {
      var tag = String(n.tagName).toLowerCase(), type = String(n.getAttribute("type") || "").toLowerCase();
      if (tag === "iframe" || tag === "frame" || tag === "object" || n.openOrClosedShadowRoot || n.shadowRoot) return "unchecked"; /* a shadow host, open or closed, hides where focus really lands */
      if (SECRET.test(String(n.getAttribute("autocomplete") || "")) || (tag === "input" && type === "password")) return "password";
      if (tag === "input" && type === "file") return "file";
      if (tag === "input" && !TEXTY.test(type)) return "notext";
      if (tag === "input" || tag === "textarea") return n.readOnly || n.disabled ? "readonly" : null;
      if (tag === "select") return n.disabled ? "readonly" : null;
      if (n.isContentEditable === true) return null;
      return "notext";
    }
    var why = judge(el);
    if (why) return { why: why };
    if (el.focus) el.focus();
    /* focus can be refused or handed to another element by the page; what holds it now is what gets checked */
    if (document.activeElement !== el) return { why: "unchecked" };
    why = judge(document.activeElement);
    if (why) return { why: why };
    var tag = String(el.tagName).toLowerCase();
    function note(t) { el.dispatchEvent(new Event(t, { bubbles: true })); }
    if (tag === "select") {
      var o = el.options || [], hit = -1;
      for (var i = 0; i < o.length; i++) if (o[i].label === text || o[i].text === text) { hit = i; break; }
      if (hit < 0) return { why: "option" };
      el.selectedIndex = hit; note("input"); note("change");
    } else if (tag === "input" || tag === "textarea") {
      var proto = tag === "input" ? globalThis.HTMLInputElement : globalThis.HTMLTextAreaElement;
      var desc = proto && Object.getOwnPropertyDescriptor(proto.prototype, "value");
      var next = (clear === true ? "" : String(el.value || "")) + text;
      if (desc && desc.set) desc.set.call(el, next); else el.value = next;
      note("input"); note("change");
    } else {
      if (clear === true && document.execCommand) { document.execCommand("selectAll", false); document.execCommand("delete", false); }
      if (!(document.execCommand && document.execCommand("insertText", false, text))) return { why: "insert" }; /* no fallback that writes the text another way */
    }
    if (submit === true) {
      if (el.form && el.form.requestSubmit) el.form.requestSubmit(); /* one path: a synthetic Enter does not submit a form, so with a form this is the submit */
      else ["keydown", "keypress", "keyup"].forEach(function (t) { el.dispatchEvent(new KeyboardEvent(t, { key: "Enter", code: "Enter", bubbles: true, cancelable: true })); });
    }
    return { ok: true };
  }

  function create(deps) {
    var api = deps.api, send = deps.send, stopUp = deps.stopUp || function () {};
    var shrink = deps.shrink || defaultShrink;
    var now = deps.now || Date.now;
    var pollMs = deps.pollMs || 150;
    /* E80 S6: an engine without chrome.debugger is Firefox. Detected by the missing feature, never by a user-agent string. */
    var FIREFOX = !api.debugger;
    var grants = new Map(); /* id -> {id, windowId, port, session, since, log, calls, running, attached, refs, attaching} */

    function dcall(method, target) {
      var rest = Array.prototype.slice.call(arguments, 2);
      return new Promise(function (resolve, reject) {
        rest.push(function (r) { var e = api.runtime && api.runtime.lastError; if (e) reject(new Error(e.message || "debugger error")); else resolve(r); });
        api.debugger[method].apply(api.debugger, [target].concat(rest));
      });
    }
    function post(port, m) { try { port.postMessage(m); } catch (e) { /* panel gone */ } }

    /* ---- the log (AP9): in memory only, 200 lines, posted to the panel ---- */
    function logLine(g, line) {
      g.log.push(line);
      if (g.log.length > MAX_LOG) g.log.shift();
      post(g.port, { op: "log", grantId: g.id, line: line });
    }

    /* ---- scope (AP4): the grant's window, plus popup windows a granted tab opened ---- */
    function inScope(g, tab, depth) {
      if (!tab || tab.incognito) return Promise.resolve(false);
      if (tab.windowId === g.windowId) return Promise.resolve(true);
      /* A window.open popup carries no openerTabId on this Chrome: webNavigation named its source, and it stays in only while that source is */
      if (g.popups.has(tab.id)) {
        if (depth > 4) return Promise.resolve(false);
        return Promise.resolve(api.tabs.get(g.popups.get(tab.id))).catch(function () { return null; }).then(function (src) { return src ? inScope(g, src, depth + 1) : false; });
      }
      if (depth > 4 || tab.openerTabId == null) return Promise.resolve(false);
      return Promise.resolve(api.windows.get(tab.windowId)).catch(function () { return null; }).then(function (w) {
        if (!w || w.type !== "popup" || w.incognito) return false;
        return Promise.resolve(api.tabs.get(tab.openerTabId)).catch(function () { return null; }).then(function (op) { return op ? inScope(g, op, depth + 1) : false; });
      });
    }
    function tabFor(g, call, tabId) {
      var p;
      if (tabId === undefined) {
        p = Promise.resolve(api.tabs.query({ windowId: g.windowId, active: true })).then(function (l) {
          if (!l || !l[0]) throw refuse("There is no active tab in the window you were given.");
          return l[0];
        });
      } else {
        p = Promise.resolve(api.tabs.get(tabId)).catch(function () { return null; }).then(function (t) {
          if (!t) throw refuse(OUT);
          return inScope(g, t, 0).then(function (ok) { if (!ok) throw refuse(OUT); return t; });
        });
      }
      return p.then(function (t) { call.tabId = t.id; call.tab = t; return t; });
    }
    function webTab(g, call, tabId) {
      return tabFor(g, call, tabId).then(function (t) { if (!webOk(t)) throw refuse(NOT_WEB); return t; });
    }

    /* ---- the debugger (AP10): only here, only for a tab in a live grant, on first need ---- */
    /* Scope and address are judged again whenever time has passed since the call began (an attach, a poll step): a tab can move or navigate under a running call. */
    function recheck(g, call, tabId) {
      if (call.dead || g.ended) return Promise.reject(refuse(TAKEN_BACK));
      return Promise.resolve(api.tabs.get(tabId)).then(null, function () { throw refuse(TAB_CLOSED); }).then(function (t) {
        return inScope(g, t, 0).then(function (ok) {
          if (!ok) throw refuse(OUT);
          if (!webOk(t)) throw refuse(NOT_WEB);
          call.tab = t;
        });
      });
    }
    function ensureDebugger(g, call, tabId) {
      return attachDebugger(g, call, tabId).then(function (st) {
        return recheck(g, call, tabId).then(function () { return st; }, function (e) {
          if (e.message === OUT) dropTab(g, tabId, true);
          throw e;
        });
      });
    }
    function attachDebugger(g, call, tabId) {
      if (g.ended) return Promise.reject(refuse(TAKEN_BACK));
      if (g.attached.has(tabId)) return Promise.resolve(g.attached.get(tabId));
      var p = g.attaching.get(tabId);
      if (!p) {
        p = dcall("attach", { tabId: tabId }, "1.3").then(function () {
          /* AP7: no file picker ever opens under a grant. Interception means Chrome shows no dialog and tells us instead (see onEvent); failing to set it up is failing to attach. */
          return send_(tabId, "Page.enable").then(function () { return send_(tabId, "Page.setInterceptFileChooserDialog", { enabled: true }); }).then(null, function (e) {
            dcall("detach", { tabId: tabId }).catch(function () {});
            throw e;
          });
        }).then(function () {
          var st = { at: now(), lines: [], listening: false };
          if (g.ended || !grants.has(g.id)) { dcall("detach", { tabId: tabId }).catch(function () {}); throw refuse(TAKEN_BACK); }
          g.attached.set(tabId, st);
          return st;
        }, function (e) {
          throw refuse(/another debugger|already attached/i.test(e.message) ? DEBUGGED : "The browser could not attach to that tab.");
        });
        g.attaching.set(tabId, p);
        var clear = function () { g.attaching.delete(tabId); };
        p.then(clear, clear);
      }
      return p;
    }
    function dropTab(g, tabId, detach) {
      var had = g.attached.delete(tabId);
      g.refs.delete(tabId);
      return had && detach ? dcall("detach", { tabId: tabId }).catch(function () {}) : Promise.resolve();
    }
    function send_(tabId, method, params) { return dcall("sendCommand", { tabId: tabId }, method, params || {}); }

    /* ---- the tools ---- */
    function underField(byId, n) {
      for (var p = byId[n.parentId], i = 0; p && i < 50; p = byId[p.parentId], i++) {
        var r = p.role && p.role.value;
        if (FIELDS[r]) return true;
      }
      return false;
    }
    function axNodes(g, tabId, nodes) {
      var byId = {};
      nodes.forEach(function (n) { byId[n.nodeId] = n; });
      var refs = new Map(), out = [], seq = 0, checks = [];
      nodes.forEach(function (n) {
        if (n.ignored || n.backendDOMNodeId == null) return;
        var role = n.role && n.role.value;
        if (typeof role !== "string" || SKIP_ROLES[role]) return;
        var name = n.name && n.name.value != null ? String(n.name.value) : "";
        var val = n.value && n.value.value != null ? String(n.value.value) : "";
        if ((role === "StaticText" || role === "InlineTextBox") && underField(byId, n)) return; /* AP7: a field's typed text can surface as its child; the field's own value is the only copy, and it is checked */
        if (role === "StaticText") {
          var par = byId[n.parentId], pr = par && par.role && par.role.value;
          if (par && par.name && par.name.value && pr && (INTERACTIVE[pr] || pr === "heading")) return;
        }
        if (!name && !val && !INTERACTIVE[role]) return;
        var node = { ref: "e" + (++seq), role: role, name: clip(name, 500) };
        if (val) node.value = clip(val, 500);
        (n.properties || []).forEach(function (p) {
          var v = p.value && p.value.value;
          if (p.name === "level" && typeof v === "number") node.level = v;
          else if (p.name === "checked" && v !== undefined && v !== "false" && v !== false) node.checked = v === "mixed" ? "mixed" : true;
          else if (p.name === "disabled" && v === true) node.disabled = true;
        });
        refs.set(node.ref, n.backendDOMNodeId);
        out.push(node);
        if (node.value !== undefined && FIELDS[role]) checks.push([node, n.backendDOMNodeId]);
      });
      /* AP7: a field's value is never sent when it is a password or a one-time code, and never when that cannot be checked. */
      return Promise.all(checks.slice(0, 100).map(function (c) {
        return send_(tabId, "DOM.describeNode", { backendNodeId: c[1] }).then(function (r) {
          if (isSecret(attrsOf(r && r.node && r.node.attributes))) delete c[0].value;
        }, function () { delete c[0].value; });
      })).then(function () {
        checks.slice(100).forEach(function (c) { delete c[0].value; });
        g.refs.set(tabId, refs); /* only the latest snapshot's refs are good */
        return out;
      });
    }

    function textOf(tabId) {
      return Promise.resolve(api.scripting.executeScript({ target: { tabId: tabId }, func: function () { return document.body ? document.body.innerText : ""; } })).then(function (r) {
        var t = r && r[0] && r[0].result;
        return typeof t === "string" ? t : "";
      }, function () {
        /* a tab that closed under the call is "The tab closed.", not a page that could not be read */
        return Promise.resolve(api.tabs.get(tabId)).then(function () { throw refuse("The browser could not read that page."); }, function () { throw refuse(TAB_CLOSED); });
      });
    }

    function refAlive(tabId, backend) {
      return send_(tabId, "DOM.describeNode", { backendNodeId: backend }).then(function () { return true; }, function () { return false; });
    }

    function pollUntil(g, call, tabId, ms, test) {
      var t0 = Date.now();
      function step() {
        if (call.dead) return Promise.reject(refuse(TAKEN_BACK));
        return recheck(g, call, tabId).then(test).then(function (met) {
          if (met) return { met: true, waitedMs: Date.now() - t0 };
          if (Date.now() - t0 >= ms) return { met: false, waitedMs: Date.now() - t0 };
          return new Promise(function (r) { setTimeout(r, pollMs); }).then(step);
        });
      }
      return step();
    }


    function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    /* A ref names a node of the latest snapshot; its attributes say whether it may be typed into or clicked (AP7). */
    function nodeOf(g, tabId, ref) {
      var map = g.refs.get(tabId), backend = map && map.get(ref);
      if (backend === undefined) return Promise.reject(refuse(STALE));
      return send_(tabId, "DOM.describeNode", { backendNodeId: backend }).then(function (r) {
        var o = attrsOf(r && r.node && r.node.attributes);
        return Object.assign({ backend: backend }, fieldOf(r && r.node));
      }, function () { throw refuse(STALE); });
    }
    /* A node judged from the browser's own description of it (DOM.describeNode), never from page script: the page cannot lie about itself here and closed shadow roots are visible. */
    var FRAMES = /^(IFRAME|FRAME|OBJECT|EMBED)$/;
    function fieldOf(node) {
      var o = attrsOf(node && node.attributes), name = String((node && node.nodeName) || "").toUpperCase();
      if (FRAMES.test(name)) return { name: name, unknown: true }; /* a frame's inside is another document: not looked into */
      var ce = o.contenteditable !== undefined && o.contenteditable.toLowerCase() !== "false";
      return { name: name, secret: isSecret(o), file: String(o.type || "").toLowerCase() === "file", editable: /^(INPUT|TEXTAREA|SELECT)$/.test(name) || ce };
    }
    /* What actually has focus now, asked of the browser's accessibility tree (it sees into open, nested and closed shadow roots and delegatesFocus hosts).
       null when no focused node can be found or described: every caller treats that as "cannot check" and refuses (fail closed).
       The tree skips ignored nodes, so an aria-hidden or otherwise ignored focused password field can leave only the root focused: a root hit is therefore
       confirmed against document.activeElement (the element, never its text or value, is fetched as an object and described by the browser). */
    function activeElementField(tabId) {
      return send_(tabId, "Runtime.evaluate", { expression: "document.activeElement", returnByValue: false }).then(function (e) {
        var id = e && e.result && e.result.objectId;
        if (!id) return null;
        return send_(tabId, "DOM.describeNode", { objectId: id }).then(function (d) { return d && d.node ? fieldOf(d.node) : null; });
      });
    }
    function focusedField(tabId) {
      return send_(tabId, "Accessibility.getFullAXTree").then(function (r) {
        var hit = null, root = false;
        ((r && r.nodes) || []).forEach(function (n) {
          if (n.ignored || n.backendDOMNodeId == null) return;
          var focused = (n.properties || []).some(function (q) { return q && q.name === "focused" && q.value && q.value.value === true; });
          if (!focused) return;
          var role = n.role && n.role.value, isRoot = role === "RootWebArea" || role === "WebArea";
          if (!hit || !isRoot) { hit = n; root = isRoot; }
        });
        if (!hit) return null;
        if (root) return activeElementField(tabId).then(function (f) {
          if (!f) return null; /* cannot be resolved: refuse */
          return /^(BODY|HTML)$/.test(f.name) ? { name: "BODY", secret: false, file: false, editable: false } : f; /* nothing in particular has focus, or the element the tree skipped, judged like any other */
        });
        return send_(tabId, "DOM.describeNode", { backendNodeId: hit.backendDOMNodeId }).then(function (d) { return d && d.node ? fieldOf(d.node) : null; });
      }).then(null, function () { return null; });
    }
    /* The element under a point, for a click: null when it cannot be described. */
    function fieldAt(tabId, x, y) {
      return send_(tabId, "DOM.getNodeForLocation", { x: Math.round(x), y: Math.round(y) }).then(function (l) {
        if (!l || l.backendNodeId == null) return null;
        return send_(tabId, "DOM.describeNode", { backendNodeId: l.backendNodeId }).then(function (d) { return d && d.node ? fieldOf(d.node) : null; });
      }).then(null, function () { return null; });
    }
    function checkField(f) {
      if (!f || f.unknown) throw refuse(UNCHECKED);
      if (f.secret) throw refuse(PASSWORD);
      if (f.file) throw refuse(UPLOAD);
    }
    function centre(m) {
      var q = m && m.model && (m.model.content || m.model.border);
      if (!q || q.length < 8) throw refuse("That element cannot be clicked; it is not on the page.");
      return { x: Math.round((q[0] + q[2] + q[4] + q[6]) / 4), y: Math.round((q[1] + q[3] + q[5] + q[7]) / 4) };
    }
    /* After an action: give the page a beat, wait out a load it started, and say whether the address changed. */
    function settle(g, call, tabId, before) {
      var t0 = Date.now();
      function look() {
        if (call.dead) return Promise.reject(refuse(TAKEN_BACK));
        return Promise.resolve(api.tabs.get(tabId)).then(function (t) {
          if (t.status === "loading" && Date.now() - t0 < 10000) return sleep(pollMs).then(look);
          return { url: safeUrl(t.url), title: clip(t.title, 300), navigated: t.url !== before };
        }, function () { throw refuse(TAB_CLOSED); });
      }
      return sleep(deps.settleMs === undefined ? 250 : deps.settleMs).then(look);
    }
    function pressKey(tabId, name, mods) {
      var bits = 0;
      (mods || []).forEach(function (m) { bits |= MODBITS[m] || 0; });
      var k = KEYS[name], text = null, code = name, vk;
      if (k) { vk = k[0]; code = k[1]; if (k[2] && !(bits & 6)) text = k[2]; }
      else { vk = name.toUpperCase().charCodeAt(0); if (!(bits & 6)) text = name; }
      var base = { modifiers: bits, key: name, code: code, windowsVirtualKeyCode: vk };
      return send_(tabId, "Input.dispatchKeyEvent", Object.assign({ type: text ? "keyDown" : "rawKeyDown" }, base, text ? { text: text } : {})).then(function () {
        return send_(tabId, "Input.dispatchKeyEvent", Object.assign({ type: "keyUp" }, base));
      });
    }
    function mouse(tabId, pos, button, count) {
      var base = { x: pos.x, y: pos.y, button: button, buttons: button === "left" ? 1 : button === "right" ? 2 : 4 };
      var p = send_(tabId, "Input.dispatchMouseEvent", { type: "mouseMoved", x: pos.x, y: pos.y });
      for (var i = 1; i <= count; i++) (function (n) {
        p = p.then(function () { return send_(tabId, "Input.dispatchMouseEvent", Object.assign({ type: "mousePressed", clickCount: n }, base)); })
          .then(function () { return send_(tabId, "Input.dispatchMouseEvent", Object.assign({ type: "mouseReleased", clickCount: n }, base)); });
      })(i);
      return p;
    }
    function inFunction(tabId, backend, fn, args) {
      return send_(tabId, "DOM.resolveNode", { backendNodeId: backend }).then(function (r) {
        return send_(tabId, "Runtime.callFunctionOn", { objectId: r.object.objectId, functionDeclaration: fn, arguments: (args || []).map(function (v) { return { value: v }; }), returnByValue: true });
      });
    }
    /* Runs in the page, on the node the extension checked: true once the text is in, else why not. Judged in the same task as the insert, so nothing can move focus between them. */
    var INSERT_FN = "function(t){var el=this,d=el.ownerDocument;var rn=el.getRootNode?el.getRootNode():d;if(!(d.activeElement===el||rn.activeElement===el))return 'focus';"
      + "var ty=String(el.getAttribute('type')||'').toLowerCase(),ty2=String(el.type||'').toLowerCase(),ac=String(el.getAttribute('autocomplete')||'');"
      + "if(ty==='password'||ty2==='password'||/one-time-code|current-password|new-password/i.test(ac))return 'secret';if(ty==='file'||ty2==='file')return 'file';"
      + "var ok=false;try{ok=d.execCommand('insertText',false,t)}catch(e){}"
      + "if(!ok&&typeof el.value==='string'){try{el.setRangeText(t,el.selectionStart,el.selectionEnd,'end')}catch(e){el.value+=t}el.dispatchEvent(new Event('input',{bubbles:true}));ok=true}"
      + "return ok?true:'insert'}";
    function webTabUp(g, call, a) { return webTab(g, call, a.tabId).then(function (tab) { return ensureDebugger(g, call, tab.id).then(function () { return tab; }); }); }

    var TOOLS = {
      tabs: function (g, call) {
        return Promise.resolve(api.tabs.query({})).then(function (all) {
          var rows = [];
          return all.reduce(function (p, t) {
            return p.then(function () { return inScope(g, t, 0).then(function (ok) {
              if (ok) rows.push({ tabId: t.id, title: clip(t.title, 300), url: safeUrl(t.url), active: !!t.active, status: t.status });
            }); });
          }, Promise.resolve()).then(function () { return rows; });
        }).then(function (rows) {
          return Promise.resolve(api.windows.get(g.windowId)).catch(function () { return {}; }).then(function (w) {
            return { window: { id: g.windowId, focused: !!w.focused }, grant: { since: new Date(g.since).toISOString(), session: g.session }, tabs: rows };
          });
        });
      },
      snapshot: function (g, call, a) {
        return webTab(g, call, a.tabId).then(function (tab) {
          if (a.mode === "text") {
            return textOf(tab.id).then(function (text) {
              var max = a.maxChars || MAX_TEXT, clipped = text.length > max;
              return { url: safeUrl(tab.url), title: clip(tab.title, 300), page: { text: clipped ? text.slice(0, max) : text }, clipped: clipped };
            });
          }
          return ensureDebugger(g, call, tab.id).then(function () { return send_(tab.id, "Accessibility.getFullAXTree"); }).then(function (r) {
            return axNodes(g, tab.id, (r && r.nodes) || []);
          }).then(function (nodes) {
            return { url: safeUrl(tab.url), title: clip(tab.title, 300), page: { nodes: nodes }, clipped: false };
          });
        });
      },
      screenshot: function (g, call, a) {
        return webTab(g, call, a.tabId).then(function (tab) {
          return ensureDebugger(g, call, tab.id).then(function () {
            if (a.full !== true) return send_(tab.id, "Page.captureScreenshot", { format: "jpeg", quality: 85 });
            return send_(tab.id, "Page.getLayoutMetrics").then(function (m) {
              var cs = (m && (m.cssContentSize || m.contentSize)) || { width: 1280, height: 800 };
              return send_(tab.id, "Page.captureScreenshot", { format: "jpeg", quality: 85, captureBeyondViewport: true, clip: { x: 0, y: 0, width: Math.min(cs.width, 16000), height: Math.min(cs.height, 16000), scale: 1 } });
            });
          }).then(function (shot) {
            if (!shot || typeof shot.data !== "string") throw refuse("The browser did not send a screenshot.");
            return Promise.resolve(shrink(shot.data, { maxWidth: MAX_WIDTH, maxBytes: MAX_JPEG })).then(function (s) {
              if (!s || typeof s.data !== "string" || s.data.length * 0.75 > MAX_JPEG) throw refuse(TOO_BIG);
              return { url: safeUrl(tab.url), title: clip(tab.title, 300), width: s.width, height: s.height, image: { mime: "image/jpeg", data: s.data } };
            });
          });
        });
      },
      console: function (g, call, a) {
        return webTab(g, call, a.tabId).then(function (tab) {
          return ensureDebugger(g, call, tab.id).then(function (st) {
            var first = !st.listening;
            var on = first ? send_(tab.id, "Runtime.enable").then(function () { return send_(tab.id, "Log.enable"); }).then(function () { st.listening = true; st.listenFrom = now(); }) : Promise.resolve();
            return on.then(function () {
              var since = typeof a.since === "number" ? a.since : 0, level = a.level || "all";
              var lines = st.lines.filter(function (l) {
                if (l.t < since) return false;
                if (level === "error") return l.level === "error";
                if (level === "warning") return l.level === "error" || l.level === "warning";
                return true;
              }).slice(-MAX_LINES).map(function (l) { return { t: l.t, level: l.level, text: clip(l.text, MAX_LINE) }; });
              return { title: clip(tab.title, 300), page: { lines: lines }, since: now(), startedListening: first };
            });
          });
        });
      },
      wait: function (g, call, a) {
        return webTab(g, call, a.tabId).then(function (tab) {
          var ms = a.timeoutMs || 10000, id = tab.id;
          if (["load", "text", "ref", "gone"].indexOf(a.for) < 0) throw refuse("browser_wait `for` is one of load, text, ref or gone.");
          if (a.for !== "load" && typeof a.value !== "string") throw refuse("browser_wait needs a `value` for " + a.for + ".");
          if (a.for === "load") return pollUntil(g, call, id, ms, function () { return Promise.resolve(api.tabs.get(id)).then(function (t) { return t.status === "complete"; }, function () { throw refuse(TAB_CLOSED); }); });
          if (a.for === "text") return pollUntil(g, call, id, ms, function () { return textOf(id).then(function (t) { return t.indexOf(a.value) >= 0; }); });
          var map = g.refs.get(id), backend = map && map.get(a.value);
          if (backend === undefined) throw refuse(STALE);
          return ensureDebugger(g, call, id).then(function () {
            return pollUntil(g, call, id, ms, function () { return refAlive(id, backend).then(function (alive) { return a.for === "ref" ? alive : !alive; }); });
          });
        });
      },

      click: function (g, call, a) {
        return webTabUp(g, call, a).then(function (tab) {
          var id = tab.id, before = tab.url;
          var pos;
          if (a.ref !== undefined) {
            pos = nodeOf(g, id, a.ref).then(function (n) {
              if (n.file) throw refuse(UPLOAD);
              return send_(id, "DOM.scrollIntoViewIfNeeded", { backendNodeId: n.backend }).then(function () { return send_(id, "DOM.getBoxModel", { backendNodeId: n.backend }); }).then(centre);
            });
          } else if (typeof a.x === "number" && typeof a.y === "number") {
            pos = fieldAt(id, a.x, a.y).then(function (f) { if (!f || f.unknown || f.file) throw refuse(f && f.file ? UPLOAD : UNCHECKED); return { x: a.x, y: a.y }; });
          } else throw refuse("browser_click needs a ref, or x and y.");
          return pos.then(function (p) { return recheck(g, call, id).then(function () { return mouse(id, p, a.button || "left", a.count || 1); }); }).then(function () { return settle(g, call, id, before); });
        });
      },
      type: function (g, call, a) {
        if (typeof a.text !== "string" || a.text.length > 5000) throw refuse("browser_type needs `text` of at most 5,000 characters.");
        return webTabUp(g, call, a).then(function (tab) {
          var id = tab.id, before = tab.url;
          var target = a.ref !== undefined ? nodeOf(g, id, a.ref) : focusedField(id).then(function (f) { checkField(f); if (!f.editable) throw refuse("No field is focused; give a ref."); return null; });
          return target.then(function (n) {
            if (n) { if (n.secret) throw refuse(PASSWORD); if (n.file) throw refuse(UPLOAD); }
            if (n && n.name === "SELECT") {
              return inFunction(id, n.backend, "function(l){var o=this.options;for(var i=0;i<o.length;i++){if(o[i].label===l||o[i].text===l){this.selectedIndex=i;this.dispatchEvent(new Event('input',{bubbles:true}));this.dispatchEvent(new Event('change',{bubbles:true}));return true}}return false}", [a.text]).then(function (r) {
                if (!(r && r.result && r.result.value === true)) throw refuse("That list has no option with that label.");
              });
            }
            var focus = n ? send_(id, "DOM.focus", { backendNodeId: n.backend }).then(function () {
              return inFunction(id, n.backend, a.clear === true ? "function(){if(typeof this.select==='function')this.select();else{var s=getSelection();s.selectAllChildren(this)}}" : "function(){try{if(typeof this.value==='string')this.setSelectionRange(this.value.length,this.value.length)}catch(e){}}");
            }, function () { throw refuse("That element cannot take typed text."); }) : Promise.resolve();
            /* AP7: what took focus is judged now, after the focus move: an onfocus handler, a type flip, a delegating shadow host or a frame can all have put it somewhere else. */
            var landed = n ? focus.then(function () { return focusedField(id); }).then(checkField) : focus;
            return landed.then(function () {
              /* With a ref the insert is one task on the checked node: it is still the focused element and still not a secret or a file field when the text goes in, so a page that moves focus
                 in the gap cannot take the text. Without a ref the focused field was judged just now and Input.insertText follows. */
              if (a.text && n) return inFunction(id, n.backend, INSERT_FN, [a.text]).then(function (r) {
                var v = r && r.result && r.result.value;
                if (v === true) return;
                throw refuse(v === "secret" ? PASSWORD : v === "file" ? UPLOAD : v === "focus" ? UNCHECKED : "The browser could not type into that field.");
              });
              if (a.text) return send_(id, "Input.insertText", { text: a.text });
              return a.clear === true ? pressKey(id, "Backspace", []) : undefined;
            }).then(function () { return a.submit === true ? pressKey(id, "Enter", []) : undefined; });
          }).then(function () { return settle(g, call, id, before); });
        });
      },
      key: function (g, call, a) {
        var name = KEY_ALIAS[a.key] || a.key;
        if (typeof name !== "string" || !(KEYS[name] || name.length === 1)) throw refuse("That key is not one browser_key presses.");
        return webTabUp(g, call, a).then(function (tab) {
          var before = tab.url;
          /* A character can land in whatever has focus: a password field never takes one, whichever tool brought it there. */
          /* Residual (AP7): a key is a real input event with no node to check it against, so focus can still move between this look and the key. No cheap in-task equivalent exists; type with a ref closes it. */
          /* Space and Enter open a file picker on a focused file input, so they are judged too. */
          var check = name.length === 1 || name === "Enter" ? focusedField(tab.id).then(function (f) {
            if (!f || f.unknown) throw refuse(UNCHECKED);
            if (f.secret && name.length === 1) throw refuse(PASSWORD);
            if (f.file && (name === " " || name === "Enter")) throw refuse(UPLOAD);
          }) : Promise.resolve();
          return check.then(function () { return pressKey(tab.id, name, a.modifiers); }).then(function () { return settle(g, call, tab.id, before); });
        });
      },
      scroll: function (g, call, a) {
        if (a.ref === undefined && a.dx === undefined && a.dy === undefined) throw refuse("browser_scroll needs a ref, dx or dy.");
        return webTab(g, call, a.tabId).then(function (tab) {
          var into = a.ref === undefined ? Promise.resolve() : ensureDebugger(g, call, tab.id).then(function () { return nodeOf(g, tab.id, a.ref); }).then(function (n) { return send_(tab.id, "DOM.scrollIntoViewIfNeeded", { backendNodeId: n.backend }); });
          return into.then(function () {
            return api.scripting.executeScript({ target: { tabId: tab.id }, func: function (dx, dy) { if (dx || dy) window.scrollBy(dx, dy); return { scrollX: Math.round(window.scrollX), scrollY: Math.round(window.scrollY) }; }, args: [a.dx || 0, a.dy || 0] });
          }).then(function (r) {
            var v = r && r[0] && r[0].result;
            if (!v || typeof v.scrollX !== "number") throw refuse("The browser could not scroll that page.");
            return { scrollX: v.scrollX, scrollY: v.scrollY };
          });
        });
      },
      navigate: function (g, call, a) {
        var u = a.url;
        if (typeof u !== "string") throw refuse("browser_navigate needs `url`.");
        var rel = u === "back" || u === "forward" || u === "reload";
        if (!rel && !addressOk(u)) throw refuse(NOT_WEB);
        return webTab(g, call, a.tabId).then(function (tab) {
          var id = tab.id;
          var go = u === "back" ? api.tabs.goBack(id) : u === "forward" ? api.tabs.goForward(id) : u === "reload" ? api.tabs.reload(id) : api.tabs.update(id, { url: u });
          return Promise.resolve(go).then(function () { return settle(g, call, id, tab.url); }, function () { throw refuse("The browser could not go there."); }).then(function (s) {
            return Promise.resolve(api.tabs.get(id)).then(function (t) { return { tabId: id, url: s.url, title: s.title, status: t.status }; });
          });
        });
      },
      tab_new: function (g, call, a) {
        var u = a.url === undefined ? "about:blank" : a.url;
        if (!addressOk(u)) throw refuse(NOT_WEB);
        /* windowId is the grant's, so the new tab is in the window and in the grant (AP4); without it Chrome would use the focused window. */
        return Promise.resolve(api.tabs.create({ windowId: g.windowId, url: u, active: true })).then(function (t) { return { tabId: t.id }; }, function () { throw refuse("The browser could not open a tab in your window."); });
      },
      tab_switch: function (g, call, a) {
        return tabFor(g, call, a.tabId).then(function (t) { return Promise.resolve(api.tabs.update(t.id, { active: true })).then(function () { return { tabId: t.id }; }); });
      },
      tab_close: function (g, call, a) {
        if (a.tabId === undefined) throw refuse("browser_tab_close needs `tabId`.");
        return tabFor(g, call, a.tabId).then(function (t) {
          return Promise.resolve(api.tabs.query({ windowId: g.windowId })).then(function (all) {
            if (t.windowId === g.windowId && all.length <= 1) {
              /* The last tab: Chrome closes the window, which ends the grant. The answer goes out first (see tool()), then the tab closes. */
              call.after = function () { Promise.resolve(api.tabs.remove(t.id)).catch(function () {}); };
              return { closed: true };
            }
            call.tabId = null; /* its own removal is not "the tab closed" under this call */
            return Promise.resolve(api.tabs.remove(t.id)).then(function () { return { closed: true }; }, function () { throw refuse("The browser could not close that tab."); });
          });
        });
      },
      evaluate: function (g, call, a) {
        if (!g.scripts) throw refuse(SCRIPTS_OFF); /* AP14, on this side too: whatever Minion said, nothing runs on a grant made without it */
        if (typeof a.script !== "string" || !a.script || a.script.length > 10000) throw refuse("browser_evaluate needs a `script` of at most 10,000 characters.");
        var ms = Number.isInteger(a.timeoutMs) && a.timeoutMs >= 1 && a.timeoutMs <= 10000 ? a.timeoutMs : 10000;
        return webTab(g, call, a.tabId).then(function (tab) {
          /* AP14: the script's first 200 characters are in the panel's log before it runs */
          logLine(g, { t: now(), tool: "evaluate", title: clip(tab.title, 120), url: safeUrl(tab.url), target: "script: " + clip(a.script, 200).replace(/[\r\n]/g, " "), ok: true, note: "" });
          return ensureDebugger(g, call, tab.id).then(function () {
            /* AP14: the operator's untick during the attach wins; this is the last look before the script goes */
            if (!g.scripts || g.ended) throw refuse(g.ended ? TAKEN_BACK : SCRIPTS_OFF);
            var timer = null;
            var late = new Promise(function (_, rej) { timer = setTimeout(function () { rej(refuse(NO_FINISH)); }, ms); });
            late.catch(function () {});
            return Promise.race([send_(tab.id, "Runtime.evaluate", { expression: a.script, returnByValue: true, awaitPromise: true }), late]).then(function (r) { clearTimeout(timer); return r; }, function (e) { clearTimeout(timer); throw e; });
          }).then(function (r) {
            var out = { url: safeUrl(tab.url), title: clip(tab.title, 300), clipped: false };
            var d = r && r.exceptionDetails;
            if (d) { out.page = { error: clip((d.exception && d.exception.description) || d.text || "The script threw.", 500) }; return out; }
            var v = r && r.result ? r.result.value : undefined;
            var text = v === undefined ? "undefined" : JSON.stringify(v);
            if (typeof text !== "string") text = "undefined";
            if (text.length > MAX_TEXT) { text = text.slice(0, MAX_TEXT); out.clipped = true; }
            out.page = { value: text };
            return out;
          });
        });
      },
    };

    /* ---- Firefox (E80 S6): the same tools minus everything that needs the debugger. No ax snapshot, background-tab screenshot, console, real input or evaluate; the rest is
       tabs, scripting and tabs.captureTab. AP7 and the scope rules are the ones above: the same webTab, recheck and refusals. ---- */
    var NOT_FIREFOX = "That tool is not available in Firefox.";
    function pageCall(g, call, tab, fn, args) {
      return recheck(g, call, tab.id).then(function () {
        return Promise.resolve(api.scripting.executeScript({ target: { tabId: tab.id }, func: fn, args: [g.id].concat(args), world: "ISOLATED" }));
      }).then(function (r) { return r && r[0] && r[0].result; }, function (e) { if (e && e.refusal) throw e; throw refuse("The browser could not use that page."); });
    }
    function ffVerdict(r, tab) {
      if (!r) throw refuse("The browser could not use that page.");
      if (r.stale) throw refuse(STALE);
      if (r.unchecked || r.why === "unchecked") throw refuse(UNCHECKED);
      if (r.file || r.why === "file") throw refuse(UPLOAD);
      if (r.why === "password") throw refuse(PASSWORD);
      if (r.nofocus) throw refuse("No field is focused; give a ref.");
      if (r.why === "notext") throw refuse("That element cannot take typed text.");
      if (r.why === "option") throw refuse("That select has no such option.");
      if (r.why === "readonly") throw refuse("That field is read-only or disabled.");
      if (r.why === "insert") throw refuse("The browser could not type into that element.");
      return r;
    }
    var FF = {
      tabs: TOOLS.tabs,
      snapshot: function (g, call, a) {
        if (a.mode !== undefined && a.mode !== "text") throw refuse("Firefox gives page text with refs; leave mode out.");
        return webTab(g, call, a.tabId).then(function (tab) {
          return pageCall(g, call, tab, ffSnapshotPage, []).then(function (r) {
            if (!r || typeof r.text !== "string") throw refuse("The browser could not read that page.");
            var max = a.maxChars || MAX_TEXT, clipped = r.text.length > max;
            return { url: safeUrl(tab.url), title: clip(tab.title, 300), page: { text: clipped ? r.text.slice(0, max) : r.text, nodes: r.nodes || [] }, clipped: clipped };
          });
        });
      },
      screenshot: function (g, call, a) {
        if (a.full === true) throw refuse("Firefox captures the visible part of the front tab only.");
        return webTab(g, call, a.tabId).then(function (tab) {
          if (!tab.active) throw refuse("Firefox can only capture the tab in front; switch to it first.");
          return recheck(g, call, tab.id).then(function () { return api.tabs.captureTab(tab.id, { format: "png", scale: 1 }); }).then(function (url) {
            var m = /^data:image\/png;base64,([A-Za-z0-9+\/=]+)$/.exec(String(url));
            if (!m) throw refuse("The browser did not send a screenshot.");
            return Promise.resolve(shrink(m[1], { maxWidth: MAX_WIDTH, maxBytes: MAX_JPEG, recode: true })).then(function (s) {
              if (!s || typeof s.data !== "string" || s.data.length * 0.75 > MAX_JPEG) throw refuse(TOO_BIG);
              return { url: safeUrl(tab.url), title: clip(tab.title, 300), width: s.width, height: s.height, image: { mime: "image/jpeg", data: s.data } };
            });
          }, function (e) { if (e && e.refusal) throw e; throw refuse("The browser could not capture that tab."); });
        });
      },
      click: function (g, call, a) {
        var hasPoint = typeof a.x === "number" && typeof a.y === "number";
        if (a.ref === undefined && !hasPoint) throw refuse("browser_click needs a ref, or x and y.");
        if (a.button && a.button !== "left") throw refuse("Firefox clicks are left clicks.");
        return webTab(g, call, a.tabId).then(function (tab) {
          return pageCall(g, call, tab, ffClickPage, [a.ref === undefined ? null : a.ref, hasPoint ? a.x : 0, hasPoint ? a.y : 0, a.count || 1]).then(function (r) { ffVerdict(r); return settle(g, call, tab.id, tab.url); });
        });
      },
      type: function (g, call, a) {
        if (typeof a.text !== "string" || a.text.length > 5000) throw refuse("browser_type needs `text` of at most 5,000 characters.");
        return webTab(g, call, a.tabId).then(function (tab) {
          return pageCall(g, call, tab, ffTypePage, [a.ref === undefined ? null : a.ref, a.text, a.clear === true, a.submit === true]).then(function (r) { ffVerdict(r); return settle(g, call, tab.id, tab.url); });
        });
      },
      scroll: function (g, call, a) {
        if (a.ref !== undefined) throw refuse("Firefox scrolls by dx and dy.");
        return TOOLS.scroll(g, call, a);
      },
      wait: function (g, call, a) {
        if (a.for === "ref" || a.for === "gone") throw refuse("Firefox waits for load or text.");
        return TOOLS.wait(g, call, a);
      },
      navigate: TOOLS.navigate, tab_new: TOOLS.tab_new, tab_switch: TOOLS.tab_switch, tab_close: TOOLS.tab_close,
    };
    var TABLE = FIREFOX ? FF : TOOLS;

    function describe(tool, a) {
      var parts = [];
      if (a.tabId !== undefined) parts.push("tab " + a.tabId);
      ["mode", "for", "level"].forEach(function (k) { if (typeof a[k] === "string") parts.push(k + "=" + clip(a[k], 20)); });
      if (a.full === true) parts.push("full");
      if (typeof a.value === "string") parts.push("value=" + clip(a.value.replace(/\s+/g, " "), 60));
      if (typeof a.ref === "string") parts.push("ref=" + clip(a.ref, 12));
      if (typeof a.x === "number" && typeof a.y === "number") parts.push("at " + Math.round(a.x) + "," + Math.round(a.y));
      if (typeof a.text === "string") parts.push("text " + a.text.length + " chars"); /* never the text: it may be anything the operator would not want in a log */
      if (typeof a.key === "string") parts.push("key=" + clip(a.key, 20));
      if (typeof a.dy === "number" || typeof a.dx === "number") parts.push("by " + (a.dx || 0) + "," + (a.dy || 0));
      if (typeof a.url === "string") parts.push("url=" + (/^(back|forward|reload)$/.test(a.url) ? a.url : (safeUrl(a.url) || "(refused)")));
      return parts.join(" ");
    }

    /* ---- one tool call from Minion (gate 2, then the tool, then the log, then the reply) ---- */
    function tool(msg) {
      var reqId = msg && msg.reqId;
      var answer = function (o) { send(Object.assign({ reqId: reqId }, o)); };
      var g = msg && typeof msg.grantId === "string" ? grants.get(msg.grantId) : undefined;
      if (!g) { answer({ ok: false, error: NO_GRANT }); return Promise.resolve(); }
      var name = typeof msg.tool === "string" ? msg.tool : "";
      var a = msg.args && typeof msg.args === "object" && !Array.isArray(msg.args) ? msg.args : {};
      var call = { tabId: null, tab: null, dead: false, reject: null };
      var timer = null;
      var gone = new Promise(function (_, rej) { call.reject = function (e) { call.dead = true; rej(e); }; });
      gone.catch(function () {});
      var timeout = new Promise(function (_, rej) { timer = setTimeout(function () { call.dead = true; rej(refuse(NO_ANSWER)); }, deps.callMs || CALL_MS); });
      timeout.catch(function () {});
      g.calls.add(call);
      var work = Object.hasOwn(TABLE, name) ? Promise.resolve().then(function () { return TABLE[name](g, call, a); }) : Promise.reject(refuse(Object.hasOwn(TOOLS, name) ? NOT_FIREFOX : "That tool is not available in this version."));
      var done = Promise.race([work, gone, timeout]).then(function (res) { return { ok: true, res: res }; }, function (e) {
        return { ok: false, error: e && e.refusal ? e.message : "The browser could not do that." };
      }).then(function (r) {
        clearTimeout(timer);
        g.calls.delete(call);
        var taken = !grants.has(g.id) && !r.ok && r.error === TAKEN_BACK;
        if (!taken) logLine(g, { t: now(), tool: name.replace(/[^a-z_]/g, "").slice(0, 32), title: call.tab ? clip(call.tab.title, 120) : "", url: call.tab ? safeUrl(call.tab.url) : "", target: describe(name, a), ok: r.ok, note: r.ok ? "" : r.error });
        answer(r.ok ? { ok: true, result: r.res } : { ok: false, error: r.error });
        if (call.after) call.after();
      });
      g.running.add(done);
      done.then(function () { g.running.delete(done); });
      return done;
    }

    /* ---- the end, in one order (AP5) ---- */
    function endGrant(g, reason, o) {
      if (!grants.delete(g.id)) return Promise.resolve();
      g.ended = true;
      var detach = Array.from(g.attached.keys()).map(function (t) { return dropTab(g, t, true); });
      return Promise.all(detach).then(function () {
        g.calls.forEach(function (c) { c.reject(refuse(TAKEN_BACK)); });
        return Promise.allSettled(Array.from(g.running));
      }).then(function () {
        post(g.port, { op: "grant", grantId: g.id, ended: true, reason: reason });
        if (!o || o.tell !== false) stopUp(g.id, reason);
      });
    }
    function endWhere(pred, reason, o) { return Promise.all(Array.from(grants.values()).filter(pred).map(function (g) { return endGrant(g, reason, o); })); }

    /* A tab that left the grant (moved to another window, or its opener is gone) loses the debugger. */
    function reconcile() {
      grants.forEach(function (g) {
        g.attached.forEach(function (_st, tabId) {
          Promise.resolve(api.tabs.get(tabId)).catch(function () { return null; }).then(function (t) { return inScope(g, t, 0); }).then(function (ok) {
            if (!ok && grants.get(g.id) === g) dropTab(g, tabId, true);
          });
        });
      });
    }
    function tabGone(tabId, reason) {
      grants.forEach(function (g) {
        g.popups.delete(tabId);
        g.calls.forEach(function (c) { if (c.tabId === tabId) c.reject(refuse(reason)); });
        dropTab(g, tabId, false);
      });
    }

    function listen(ev, fn) { try { if (ev && ev.addListener) ev.addListener(fn); } catch (e) { /* engine without it */ } }
    listen(api.tabs && api.tabs.onRemoved, function (id) { tabGone(id, TAB_CLOSED); reconcile(); }); /* a popup whose opener just closed is out too */
    listen(api.webNavigation && api.webNavigation.onCreatedNavigationTarget, function (d) {
      if (!d || d.sourceTabId == null || d.tabId == null) return;
      grants.forEach(function (g) {
        Promise.resolve(api.tabs.get(d.sourceTabId)).catch(function () { return null; }).then(function (src) { return inScope(g, src, 0); }).then(function (ok) {
          if (ok && grants.get(g.id) === g) g.popups.set(d.tabId, d.sourceTabId);
        });
      });
    });
    listen(api.tabs && api.tabs.onAttached, reconcile);
    listen(api.tabs && api.tabs.onDetached, reconcile);
    listen(api.windows && api.windows.onRemoved, function (id) { endWhere(function (g) { return g.windowId === id; }, "window"); });
    listen(api.debugger && api.debugger.onDetach, function (src, reason) {
      if (!src || src.tabId == null) return;
      var mine = Array.from(grants.values()).some(function (g) { return g.attached.has(src.tabId); });
      if (!mine) return;
      if (reason === "canceled_by_user") { endWhere(function () { return true; }, "cancel"); return; } /* the operator's Cancel on Chrome's bar: every grant in this profile, no re-attach */
      tabGone(src.tabId, reason === "target_closed" ? TAB_CLOSED : DEBUGGED);
    });
    listen(api.debugger && api.debugger.onEvent, function (src, method, p) {
      if (!src || !p) return;
      if (method === "Page.fileChooserOpened") { /* AP7: the picker was held back by Chrome; whatever call opened it is told no */
        grants.forEach(function (g) { if (g.attached.has(src.tabId)) g.calls.forEach(function (c) { if (c.tabId === src.tabId) c.reject(refuse(UPLOAD)); }); });
        return;
      }
      var t, level, text;
      if (method === "Runtime.consoleAPICalled") {
        t = p.timestamp; level = p.type === "error" || p.type === "assert" ? "error" : p.type === "warning" ? "warning" : "info";
        text = (p.args || []).map(function (x) { return x.value !== undefined ? (typeof x.value === "string" ? x.value : JSON.stringify(x.value)) : (x.description || x.type || ""); }).join(" ");
      } else if (method === "Runtime.exceptionThrown" && p.exceptionDetails) {
        t = p.timestamp; level = "error";
        text = (p.exceptionDetails.exception && p.exceptionDetails.exception.description) || p.exceptionDetails.text || "";
      } else if (method === "Log.entryAdded" && p.entry) {
        t = p.entry.timestamp; level = p.entry.level === "error" ? "error" : p.entry.level === "warning" ? "warning" : "info"; text = p.entry.text || "";
      } else return;
      grants.forEach(function (g) {
        var st = g.attached.get(src.tabId);
        if (!st || !st.listening || typeof t !== "number" || t < st.listenFrom) return; /* Runtime.enable replays older lines: not "since attached" */
        st.lines.push({ t: Math.round(t), level: level, text: clip(text, MAX_LINE) });
        if (st.lines.length > MAX_BUF) st.lines.shift();
      });
    });

    return {
      /* The panel's Hand off was accepted by Minion: the grant exists here from this gesture and no other. */
      granted: function (port, windowId, grant, opts) {
        if (!grant || typeof grant.id !== "string" || grant.windowId !== windowId) return false;
        grants.set(grant.id, { id: grant.id, windowId: windowId, port: port, session: clip(grant.session, 100), since: now(), log: [], calls: new Set(), running: new Set(), attached: new Map(), refs: new Map(), attaching: new Map(), popups: new Map(), ended: false, scripts: !FIREFOX && !!opts && opts.scripts === true });
        return true;
      },
      tool: tool,
      /* the names this browser offers (A375) */
      tools: function () { return Object.keys(TABLE); },
      /* Minion ended it (session over, moved, stopped): clear here; there is nothing to tell Minion. */
      ended: function (msg) { var g = msg && grants.get(msg.grantId); return g ? endGrant(g, String(msg.reason), { tell: false }) : Promise.resolve(); },
      /* A line Minion refused before the browser heard of it. */
      log: function (msg) {
        var g = msg && grants.get(msg.grantId);
        if (g) logLine(g, { t: Number.isFinite(msg.t) ? msg.t : now(), tool: clip(msg.tool, 32), title: "", url: "", target: "", ok: msg.ok === true, note: clip(msg.note, 200) });
      },
      stop: function (grantId, reason) { var g = grants.get(grantId); return g ? endGrant(g, reason || "stop") : Promise.resolve(); },
      panelClosed: function (port) { return endWhere(function (g) { return g.port === port; }, "panel"); },
      nativeDown: function () { return endWhere(function () { return true; }, "link", { tell: false }); },
      /* AP14: off only. There is no function that turns it on; a new grant is how it comes back. */
      scriptsOff: function (id) { var g = grants.get(id); if (!g) return false; g.scripts = false; return true; },
      scriptsAllowed: function (id) { var g = grants.get(id); return !!g && g.scripts === true; },
      has: function (id) { return grants.has(id); },
      logOf: function (id) { var g = grants.get(id); return g ? g.log.slice() : []; },
      ofWindow: function (windowId) { for (var g of grants.values()) if (g.windowId === windowId) return g.id; return null; },
    };
  }

  /* A restarted service worker has no grants, but the debugger it attached is still on: detach every attached page target. detach on one this extension does not hold
     (DevTools, another extension) simply fails and is ignored. */
  function sweep(api) {
    if (!api || !api.debugger || typeof api.debugger.getTargets !== "function") return Promise.resolve();
    return new Promise(function (resolve) {
      try { api.debugger.getTargets(function (list) { resolve(api.runtime && api.runtime.lastError ? [] : Array.isArray(list) ? list : []); }); } catch (e) { resolve([]); }
    }).then(function (list) {
      return Promise.all(list.filter(function (t) { return t && t.attached && t.tabId != null; }).map(function (t) {
        return new Promise(function (resolve) {
          try { api.debugger.detach({ tabId: t.tabId }, function () { void (api.runtime && api.runtime.lastError); resolve(); }); } catch (e) { resolve(); }
        });
      }));
    });
  }

  root.MinionGrants = { create: create, sweep: sweep };
})(globalThis);
