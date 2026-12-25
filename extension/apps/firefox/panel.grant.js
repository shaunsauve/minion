/* Minion grants (E80 S3b, docs/specs/agent-proxy.md): the extension's half of "this tmux session may drive this browser window".
   A grant exists here only because the side panel's Hand off made it (AP3, gate 2 of AP6): a tool frame naming any other grant id is refused before a tab is
   looked at. This file holds the grant table, the window scope (AP4), the five read-only tool runners (S3), the panel's live log (AP9) and every end event in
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
  var MAX_TEXT = 60000, MAX_LINES = 200, MAX_LINE = 500, MAX_LOG = 200, MAX_BUF = 500, MAX_JPEG = 800 * 1024, MAX_WIDTH = 1280, CALL_MS = 18000;
  var SKIP_ROLES = { generic: 1, none: 1, presentation: 1, InlineTextBox: 1, LineBreak: 1, RootWebArea: 1, WebArea: 1 };
  var INTERACTIVE = { button: 1, link: 1, textbox: 1, searchbox: 1, checkbox: 1, radio: 1, combobox: 1, listbox: 1, menuitem: 1, tab: 1, "switch": 1, slider: 1, spinbutton: 1, option: 1 };
  var FIELDS = { textbox: 1, searchbox: 1, combobox: 1, spinbutton: 1 };

  function refuse(m) { var e = new Error(m); e.refusal = true; return e; }
  function clip(s, n) { s = String(s == null ? "" : s); return s.length > n ? s.slice(0, n) : s; }
  function webOk(tab) {
    var u = tab.url || tab.pendingUrl || "";
    if (u === "about:blank") return true;
    try { var p = new URL(u).protocol; return p === "http:" || p === "https:"; } catch (e) { return false; }
  }
  /* Origin and path, never query or fragment (AP9, AP11). */
  function safeUrl(u) {
    try { var x = new URL(String(u || "")); return x.protocol === "http:" || x.protocol === "https:" ? x.origin + x.pathname : x.protocol; } catch (e) { return ""; }
  }

  /* The SW's own shrink: decode the capture, scale to at most 1280 wide, re-encode until it is at most 800 KB (AP12). null when this engine cannot. */
  function defaultShrink(b64, o) {
    if (typeof createImageBitmap !== "function" || typeof OffscreenCanvas !== "function") return Promise.resolve(null);
    var bytes = Uint8Array.from(atob(b64), function (c) { return c.charCodeAt(0); });
    return createImageBitmap(new Blob([bytes], { type: "image/jpeg" })).then(function (bmp) {
      /* the decoded bitmap is the big allocation: free it as soon as the last draw is done, on every path */
      var closeBmp = function (v) { try { bmp.close(); } catch (e) { /* engine without close */ } return v; };
      if (bmp.width <= o.maxWidth && bytes.length <= o.maxBytes) return closeBmp({ data: b64, width: bmp.width, height: bmp.height });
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

  function create(deps) {
    var api = deps.api, send = deps.send, stopUp = deps.stopUp || function () {};
    var shrink = deps.shrink || defaultShrink;
    var now = deps.now || Date.now;
    var pollMs = deps.pollMs || 150;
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
          var a = (r && r.node && r.node.attributes) || [], secret = false;
          for (var i = 0; i + 1 < a.length; i += 2) {
            if (a[i] === "type" && String(a[i + 1]).toLowerCase() === "password") secret = true;
            if (a[i] === "autocomplete" && /one-time-code/i.test(a[i + 1])) secret = true;
          }
          if (secret) delete c[0].value;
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
    };

    function describe(tool, a) {
      var parts = [];
      if (a.tabId !== undefined) parts.push("tab " + a.tabId);
      ["mode", "for", "level"].forEach(function (k) { if (typeof a[k] === "string") parts.push(k + "=" + clip(a[k], 20)); });
      if (a.full === true) parts.push("full");
      if (typeof a.value === "string") parts.push("value=" + clip(a.value.replace(/\s+/g, " "), 60));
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
      var work = Object.hasOwn(TOOLS, name) ? Promise.resolve().then(function () { return TOOLS[name](g, call, a); }) : Promise.reject(refuse("That tool is not available in this version."));
      var done = Promise.race([work, gone, timeout]).then(function (res) { return { ok: true, res: res }; }, function (e) {
        return { ok: false, error: e && e.refusal ? e.message : "The browser could not do that." };
      }).then(function (r) {
        clearTimeout(timer);
        g.calls.delete(call);
        var taken = !grants.has(g.id) && !r.ok && r.error === TAKEN_BACK;
        if (!taken) logLine(g, { t: now(), tool: name.replace(/[^a-z_]/g, "").slice(0, 32), title: call.tab ? clip(call.tab.title, 120) : "", url: call.tab ? safeUrl(call.tab.url) : "", target: describe(name, a), ok: r.ok, note: r.ok ? "" : r.error });
        answer(r.ok ? { ok: true, result: r.res } : { ok: false, error: r.error });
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
      granted: function (port, windowId, grant) {
        if (!grant || typeof grant.id !== "string" || grant.windowId !== windowId) return false;
        grants.set(grant.id, { id: grant.id, windowId: windowId, port: port, session: clip(grant.session, 100), since: now(), log: [], calls: new Set(), running: new Set(), attached: new Map(), refs: new Map(), attaching: new Map(), popups: new Map(), ended: false });
        return true;
      },
      tool: tool,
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
