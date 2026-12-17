/* Shared snapshot builder for both packs. Classic script (importScripts / background.scripts)
   and a node require() target for tests/snapshot-contract.mjs.
   Field `jar` not `cookies`: hub H7 refuses credential-shaped keys.
   See also:
     lib/background.js — native port, debounce, hello/open/usage/signin/page, glance
     docs/specs/native-report.md — R1–R11 */
"use strict";

var MinionSnapshot = (function () {
  var H7 = /cookie|token|secret|password|authorization|bearer|session|key|debugger/i;
  var CAP = 16384;
  var MAX_TABS = 40;
  var TITLE_N = 120;
  var PATH_N = 200;
  var RISKY = /\S+@\S+\.\S+|eyJ[\w-]+\.[\w-]+\./;

  function utf8Bytes(s) {
    if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(s).length;
    return Buffer.byteLength(s, "utf8");
  }

  function clip(s, n) {
    s = String(s || "");
    return s.length > n ? s.slice(0, n - 1) + "…" : s;
  }

  function walkKeys(obj, acc) {
    if (!obj || typeof obj !== "object") return;
    if (Array.isArray(obj)) {
      obj.forEach(function (x) { walkKeys(x, acc); });
      return;
    }
    Object.keys(obj).forEach(function (k) {
      if (H7.test(k)) acc.push(k);
      walkKeys(obj[k], acc);
    });
  }

  function assertSafeKeys(obj) {
    var bad = [];
    walkKeys(obj, bad);
    if (bad.length) throw new Error("H7 key: " + bad[0]);
  }

  function keysOk(obj) {
    try {
      assertSafeKeys(obj);
      return true;
    } catch (e) {
      return false;
    }
  }

  function cookieBytes(c) {
    if (c == null || c.value == null) return 0;
    return utf8Bytes(String(c.value));
  }

  function jarRow(c) {
    var row = {
      name: String(c.name || ""),
      domain: String(c.domain || ""),
      path: String(c.path == null || c.path === "" ? "/" : c.path),
      secure: Boolean(c.secure),
      httpOnly: Boolean(c.httpOnly),
      bytes: cookieBytes(c)
    };
    // Engine `session` is read, never copied onto the wire (H7).
    if (c.session !== true && typeof c.expirationDate === "number" && isFinite(c.expirationDate)) {
      row.expires = Math.floor(c.expirationDate);
    }
    if (c.sameSite != null && c.sameSite !== "" && c.sameSite !== "unspecified") {
      row.sameSite = String(c.sameSite);
    }
    return row;
  }

  function jarFromCookies(list) {
    var map = Object.create(null);
    var out = [];
    (list || []).forEach(function (c) {
      var row = jarRow(c);
      var k = row.name + "\0" + row.domain + "\0" + row.path;
      if (map[k]) return;
      map[k] = true;
      out.push(row);
    });
    return out;
  }

  function windowMap(windows) {
    var m = Object.create(null);
    (windows || []).forEach(function (w) {
      if (w && w.id != null) m[w.id] = w;
    });
    return m;
  }

  function windowState(w) {
    if (!w) return null;
    var s = w.state;
    if (s === "normal" || s === "minimized" || s === "fullscreen") return s;
    return null;
  }

  function tabRecord(t, wins) {
    if (!t || t.incognito || !t.url) return null;
    var u;
    try { u = new URL(t.url); } catch (e) { return null; }
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (u.username || u.password) return null;
    var title = clip(t.title, TITLE_N);
    var rec = {
      host: u.hostname,
      path: clip(u.pathname || "/", PATH_N),
      title: RISKY.test(title) ? "" : title,
      active: Boolean(t.active),
      audible: Boolean(t.audible),
      muted: Boolean(t.mutedInfo && t.mutedInfo.muted),
      discarded: Boolean(t.discarded),
      pinned: Boolean(t.pinned),
      loading: t.status === "loading",
      windowId: t.windowId,
      tabId: t.id
    };
    if (t.crashed === true) rec.crashed = true;
    if (typeof t.groupId === "number" && t.groupId >= 0) rec.groupId = t.groupId;
    var w = wins[t.windowId];
    if (w) {
      rec.focused = Boolean(w.focused);
      var st = windowState(w);
      if (st) rec.windowState = st;
    }
    return rec;
  }

  function tabsFrom(tabs, windows) {
    var wins = windowMap(windows);
    var mine = [];
    (tabs || []).forEach(function (t) {
      var rec = tabRecord(t, wins);
      if (!rec) return;
      mine.push({ at: t.lastAccessed || 0, tab: rec });
    });
    mine.sort(function (a, b) { return b.at - a.at; });
    var out = { tabs: mine.slice(0, MAX_TABS).map(function (m) { return m.tab; }) };
    if (mine.length > MAX_TABS) out.more = mine.length - MAX_TABS;
    return out;
  }

  function markDebugAttached(tabs, targets) {
    if (!targets || !targets.length || !tabs || !tabs.length) return;
    var on = Object.create(null);
    targets.forEach(function (t) {
      if (!t || t.attached !== true || t.tabId == null) return;
      on[t.tabId] = true;
    });
    tabs.forEach(function (rec) {
      if (on[rec.tabId] === true) rec.debugAttached = true;
    });
  }

  function buildP(input) {
    input = input || {};
    var listed = tabsFrom(input.tabs, input.windows);
    var p = { tabs: listed.tabs };
    if (listed.more) p.more = listed.more;
    markDebugAttached(p.tabs, input.targets);
    if (input.cookiesError) {
      p.jarUnknown = true;
    } else if (input.cookies) {
      p.jar = jarFromCookies(input.cookies);
    } else {
      p.jarUnknown = true;
    }
    return p;
  }

  /* Pocket card (F002 / A6): counts and flags only. Never jar rows, never cookie values.
     attachedCount only when getTargets was sampled and at least one tab was attached. */
  function glanceFromP(p, extra) {
    extra = extra || {};
    p = p || {};
    var g = { at: extra.at || new Date().toISOString() };
    if (p.jarUnknown === true) {
      g.jarUnknown = true;
    } else if (Array.isArray(p.jar)) {
      g.jarCount = p.jar.length;
    } else if (typeof p.jarCount === "number") {
      g.jarCount = p.jarCount;
    } else {
      g.jarUnknown = true;
    }
    if (extra.sampled === true) {
      var n = 0;
      (p.tabs || []).forEach(function (t) {
        if (t && t.debugAttached === true) n++;
      });
      if (n > 0) g.attachedCount = n;
    }
    var signedIn = [];
    (extra.signedIn || []).forEach(function (s) {
      if (!s || !s.host || typeof s.signedIn !== "boolean") return;
      signedIn.push({ host: String(s.host), signedIn: s.signedIn });
    });
    g.signedIn = signedIn;
    var usage = [];
    (extra.usage || []).forEach(function (u) {
      if (!u || !u.host || !u.windows) return;
      usage.push({ host: String(u.host), windows: u.windows });
    });
    g.usage = usage;
    return g;
  }

  function maxExpires(jar) {
    var m = null;
    (jar || []).forEach(function (r) {
      if (typeof r.expires === "number" && (m === null || r.expires > m)) m = r.expires;
    });
    return m;
  }

  function fitRecord(rec) {
    if (!rec) return null;
    var raw = JSON.stringify(rec);
    if (utf8Bytes(raw) <= CAP) return rec;
    var p = rec.p || {};
    var jar = p.jar;
    if (!jar) return null;
    var sum = {
      tabs: p.tabs,
      jarCount: jar.length,
      jarBytes: jar.reduce(function (n, r) { return n + (r.bytes || 0); }, 0)
    };
    if (p.more) sum.more = p.more;
    var mx = maxExpires(jar);
    if (mx != null) sum.jarMaxExpires = mx;
    var rec2 = { kind: rec.kind, subj: rec.subj, p: sum };
    if (utf8Bytes(JSON.stringify(rec2)) <= CAP) return rec2;
    return null;
  }

  return {
    H7: H7,
    CAP: CAP,
    MAX_TABS: MAX_TABS,
    utf8Bytes: utf8Bytes,
    clip: clip,
    assertSafeKeys: assertSafeKeys,
    keysOk: keysOk,
    jarFromCookies: jarFromCookies,
    tabsFrom: tabsFrom,
    buildP: buildP,
    glanceFromP: glanceFromP,
    fitRecord: fitRecord
  };
})();

if (typeof module !== "undefined" && module.exports) module.exports = MinionSnapshot;
