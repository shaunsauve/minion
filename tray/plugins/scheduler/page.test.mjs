// T-SCHED-CAL / SC16: New schedule first screen after fillForm, not HTML greps.
// NO-FOLD: runs scheduler editor.js against a DOM; Repeat default once, Custom nested hidden.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { TOKENS_CSS } from "../protocol.mjs";
import { occurrences, parseLocalDate } from "./when.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(here, "editor.html"), "utf8");
const js = fs.readFileSync(path.join(here, "editor.js"), "utf8");
const css = fs.readFileSync(path.join(here, "editor.css"), "utf8");
const sheets = TOKENS_CSS + "\n" + css;

const VOID = new Set(["meta", "link", "input", "img", "br", "hr", "area", "col", "embed", "source", "track", "wbr"]);

function parseAttrs(raw) {
  const a = {};
  for (const m of raw.matchAll(/([:@?a-zA-Z_][\w:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|(\S+)))?/g)) {
    a[m[1]] = m[2] ?? m[3] ?? m[4] ?? "";
  }
  return a;
}

function node(tag, attrs = {}) {
  const n = {
    tagName: String(tag).toUpperCase(),
    nodeName: String(tag).toUpperCase(),
    nodeType: tag === "#text" ? 3 : tag === "#document" ? 9 : 1,
    attrs: { ...attrs },
    childNodes: [],
    parentNode: null,
    style: {},
    className: attrs.class ?? "",
    hidden: Object.prototype.hasOwnProperty.call(attrs, "hidden"),
    disabled: Object.prototype.hasOwnProperty.call(attrs, "disabled"),
    checked: Object.prototype.hasOwnProperty.call(attrs, "checked"),
    value: attrs.value ?? "",
    type: attrs.type ?? "",
    id: attrs.id ?? "",
    text: "",
    open: Object.prototype.hasOwnProperty.call(attrs, "open"),
    isConnected: true,
    inert: false,
    onclick: null,
    oninput: null,
    onchange: null,
    onmousedown: null,
    dataset: {},
    _listeners: {},
    get children() { return this.childNodes.filter((c) => c.nodeType === 1); },
    get textContent() {
      if (this.nodeType === 3) return this.text;
      return this.childNodes.map((c) => c.textContent).join("");
    },
    set textContent(v) {
      this.childNodes = [];
      if (v !== "" && v != null) this.appendChild(textNode(String(v)));
    },
    get classList() {
      const self = this;
      const set = () => new Set(String(self.className || "").split(/\s+/).filter(Boolean));
      return {
        contains: (c) => set().has(c),
        add: (...cs) => { const s = set(); cs.forEach((c) => s.add(c)); self.className = [...s].join(" "); self.attrs.class = self.className; },
        remove: (...cs) => { const s = set(); cs.forEach((c) => s.delete(c)); self.className = [...s].join(" "); self.attrs.class = self.className; },
        toggle: (c, force) => {
          const s = set();
          const on = force === undefined ? !s.has(c) : !!force;
          if (on) s.add(c); else s.delete(c);
          self.className = [...s].join(" ");
          self.attrs.class = self.className;
          return on;
        },
      };
    },
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === "id") this.id = String(v);
      if (k === "class") this.className = String(v);
      if (k === "hidden") this.hidden = true;
      if (k === "value") this.value = String(v);
      if (k === "type") this.type = String(v);
    },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
    removeAttribute(k) {
      delete this.attrs[k];
      if (k === "hidden") this.hidden = false;
      if (k === "aria-activedescendant" || k === "aria-labelledby") return;
    },
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k); },
    appendChild(c) {
      if (c.parentNode) c.parentNode.removeChild(c);
      c.parentNode = this;
      this.childNodes.push(c);
      return c;
    },
    append(...cs) { for (const c of cs) this.appendChild(typeof c === "string" ? textNode(c) : c); },
    removeChild(c) {
      const i = this.childNodes.indexOf(c);
      if (i >= 0) { this.childNodes.splice(i, 1); c.parentNode = null; }
      return c;
    },
    after(c) {
      const p = this.parentNode;
      if (!p) return;
      if (c.parentNode) c.parentNode.removeChild(c);
      const i = p.childNodes.indexOf(this);
      p.childNodes.splice(i + 1, 0, c);
      c.parentNode = p;
    },
    querySelector(sel) { return walk(this).find((x) => match(x, sel)) || null; },
    querySelectorAll(sel) { return walk(this).filter((x) => match(x, sel)); },
    closest(sel) {
      let p = this;
      while (p && p.nodeType === 1) { if (match(p, sel)) return p; p = p.parentNode; }
      return null;
    },
    focus() { if (n.ownerDocument) n.ownerDocument.activeElement = n; },
    scrollIntoView() {},
    addEventListener(type, fn) { (this._listeners[type] ??= []).push(fn); },
    removeEventListener() {},
    dispatchEvent(ev) { for (const fn of this._listeners[ev.type] || []) fn(ev); },
    createElement() {},
  };
  if (attrs["aria-label"]) n.attrs["aria-label"] = attrs["aria-label"];
  return n;
}

function textNode(t) {
  return { nodeType: 3, nodeName: "#text", tagName: "#TEXT", text: t, childNodes: [], parentNode: null, textContent: t, hidden: false };
}

function walk(n) {
  const out = [];
  (function rec(x) {
    if (x.nodeType === 1 && x !== n) out.push(x);
    for (const c of x.childNodes || []) rec(c);
  })(n);
  return out;
}

function match(n, sel) {
  if (n.nodeType !== 1) return false;
  if (sel === "*") return true;
  if (sel.startsWith("#")) return n.id === sel.slice(1);
  for (const part of sel.split(",").map((s) => s.trim()).filter(Boolean)) {
    if (matchOne(n, part)) return true;
  }
  return false;
}

function matchOne(n, sel) {
  if (sel.endsWith(":checked")) return matchOne(n, sel.slice(0, -8)) && n.checked;
  if (sel.endsWith(":disabled")) return matchOne(n, sel.slice(0, -9)) && n.disabled;
  if (sel.endsWith(":not(:disabled)")) return matchOne(n, sel.slice(0, -15)) && !n.disabled;
  if (sel.startsWith(".")) return String(n.className).split(/\s+/).includes(sel.slice(1));
  if (sel.startsWith("[")) {
    const m = sel.match(/^\[([^\]]+)\]$/);
    if (!m) return false;
    const body = m[1];
    if (body.startsWith("role=")) return n.attrs.role === body.slice(6).replace(/"/g, "");
    if (body.startsWith("data-id=")) return n.dataset.id === body.slice(9).replace(/"/g, "");
    return n.hasAttribute(body) || (body === "hidden" && n.hidden);
  }
  const tag = sel.replace(/\.[^[\:]+/g, "").replace(/\[.*|\(.*|:.*$/g, "");
  if (tag && n.tagName !== tag.toUpperCase()) return false;
  if (sel.includes("[role=")) {
    const r = sel.match(/\[role="([^"]+)"\]/);
    if (r && n.attrs.role !== r[1]) return false;
  }
  return true;
}

function parseHtml(src) {
  const bodySrc = src.replace(/<script[\s\S]*?<\/script>/gi, "");
  const doc = node("#document");
  doc.nodeType = 9;
  const htmlEl = node("html");
  const body = node("body", { class: "mp-page" });
  doc.appendChild(htmlEl);
  htmlEl.appendChild(body);
  doc.body = body;
  doc.documentElement = htmlEl;
  const stack = [body];
  const re = /<!--[\s\S]*?-->|<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)\b([^>]*)\/?>|([^<]+)/g;
  let m;
  while ((m = re.exec(bodySrc))) {
    if (m[0].startsWith("<!--") || m[0].startsWith("<!")) continue;
    if (m[1]) {
      const want = m[1].toUpperCase();
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tagName === want) { stack.length = i; break; }
      }
      continue;
    }
    if (m[2]) {
      const tag = m[2].toLowerCase();
      if (tag === "html" || tag === "head" || tag === "body" || tag === "title" || tag === "doctype") continue;
      const attrs = parseAttrs(m[3] || "");
      const el = node(tag, attrs);
      if (attrs.id) el.id = attrs.id;
      stack[stack.length - 1].appendChild(el);
      if (!VOID.has(tag) && !String(m[0]).endsWith("/>")) stack.push(el);
      continue;
    }
    if (m[4] && m[4].trim()) stack[stack.length - 1].appendChild(textNode(m[4]));
  }
  const byId = {};
  for (const el of [body, ...walk(doc)]) {
    el.ownerDocument = doc;
    if (el.id) byId[el.id] = el;
  }
  doc.getElementById = (id) => byId[id] || null;
  doc.createElement = (tag) => {
    const el = node(tag);
    el.ownerDocument = doc;
    return new Proxy(el, {
      set(t, k, v) {
        t[k] = v;
        if (k === "id" && v) byId[v] = t;
        if (k === "className") t.attrs.class = v;
        return true;
      },
    });
  };
  doc.createElementNS = (_ns, tag) => doc.createElement(tag);
  doc.createTextNode = (t) => textNode(t);
  doc.querySelector = (sel) => body.querySelector(sel);
  doc.querySelectorAll = (sel) => body.querySelectorAll(sel);
  doc.activeElement = null;
  // Keep getElementById current after createElement + id assign
  const origCreate = doc.createElement;
  doc.createElement = (tag) => {
    const el = origCreate(tag);
    return el;
  };
  return { doc, byId, body };
}

function cssRuleHidesHidden(selector) {
  for (const block of sheets.matchAll(/([^{}]+)\{([^}]+)\}/g)) {
    const sels = block[1].split(",").map((s) => s.replace(/\s+/g, ""));
    const body = block[2].replace(/\s+/g, "");
    if (!/display:none!important/i.test(body)) continue;
    if (sels.includes("[hidden]") || sels.includes(selector)) return true;
  }
  return false;
}

function ancestorHidden(el) {
  let p = el;
  while (p && p.nodeType === 1) {
    if (p.hidden) return p;
    p = p.parentNode;
  }
  return null;
}

function displayed(el) {
  const hid = ancestorHidden(el);
  if (!hid) return true;
  const idSel = hid.id ? `#${hid.id}[hidden]` : null;
  const classFlex = /\.days\s*\{[^}]*display:\s*flex/.test(sheets) && String(hid.className).split(/\s+/).includes("days");
  const hideWins = cssRuleHidesHidden("[hidden]") || (idSel && cssRuleHidesHidden(idSel));
  if (classFlex && !hideWins) return true;
  if (!hideWins && hid.className && /\.[a-z-]+\s*\{[^}]*display:\s*(flex|block|grid)/.test(sheets)) {
    // a class display on this node without [hidden]!important leaks it
    const cls = String(hid.className).split(/\s+/).filter(Boolean);
    for (const c of cls) {
      const re = new RegExp(`\\.${c}\\s*\\{[^}]*display:\\s*(flex|block|grid)`);
      if (re.test(sheets) && !cssRuleHidesHidden(`#${hid.id}[hidden]`) && !cssRuleHidesHidden("[hidden]")) return true;
    }
  }
  return false;
}

function loadPage(handlers = {}, opts = {}) {
  const { doc, byId } = parseHtml(html);
  const calls = [];
  const cover = [];
  const dialogs = [];
  const search = opts.search ?? "";
  const minion = {
    call: async (m, a) => {
      calls.push(m);
      if (typeof handlers[m] === "function") return handlers[m](a);
      if (m === "list") {
        return {
          schedules: [],
          projects: [{ id: "p1", name: "wikinaut", path: "~/src/wikinaut" }],
          accounts: [],
          clis: [{ cli: "claude", supported: true, modes: ["default", "bypassPermissions"] }],
          sources: [{ id: "webhook", label: "Webhook", events: [{ id: "post", label: "POST" }] }],
        };
      }
      if (m === "tmuxSessions") return [];
      if (m === "tmuxAgents") return [];
      return {};
    },
    on() {},
    ui: {
      openSettings() { calls.push("openSettings"); },
      coverWindow(on) { cover.push(on === true); },
      openDialog(o) { calls.push("openDialog"); dialogs.push(o); },
    },
    prefs: { get: async () => ({ preferences: [] }) },
  };
  const ctx = {
    document: doc,
    location: { search },
    window: { minion, matchMedia: () => ({ matches: true }), close() { calls.push("close"); }, location: { search } },
    matchMedia: () => ({ matches: true }),
    CSS: { escape: (s) => String(s).replace(/[^a-zA-Z0-9_-]/g, "\\$&") },
    setTimeout: (fn) => fn(),
    alert: () => {},
    console,
    Object,
    Array,
    Number,
    String,
    Boolean,
    JSON,
    Math,
    Date: opts.now ? frozenDate(opts.now) : Date,
    Error,
    Map,
    Set,
    Promise,
    Symbol,
    URLSearchParams,
  };
  ctx.window.minion = minion;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(js, ctx, { filename: "editor.js" });
  return { ctx, doc, byId, minion, cover, calls, dialogs };
}

function frozenDate(ms) {
  function FrozenDate(...args) {
    if (new.target) {
      if (args.length === 0) return Reflect.construct(Date, [ms]);
      return Reflect.construct(Date, args);
    }
    return args.length === 0 ? Date(ms) : Date(...args);
  }
  FrozenDate.now = () => ms;
  FrozenDate.parse = Date.parse;
  FrozenDate.UTC = Date.UTC;
  Object.defineProperty(FrozenDate, "prototype", { value: Date.prototype });
  return FrozenDate;
}

function cssSubject(src, subject) {
  const bodies = [];
  for (const m of src.matchAll(/([^{}@]+)\{([^{}]+)\}/g)) {
    const sels = m[1].split(",").map((s) => s.trim()).filter(Boolean);
    if (sels.some((s) => s === subject)) bodies.push(m[2]);
  }
  return bodies.join("\n");
}

function classed(root, cls) {
  return (root.querySelectorAll("." + cls.split(/\s+/)[0]) || []).filter((n) =>
    cls.split(/\s+/).every((c) => n.classList.contains(c)),
  );
}

async function loadCal(opts = {}) {
  const pageHtml = fs.readFileSync(path.join(here, "page.html"), "utf8");
  const pageJs = fs.readFileSync(path.join(here, "page.js"), "utf8")
    .replace(/^import \{ occurrences, parseLocalDate \} from "\.\/when\.mjs";\s*/m, "");
  const { doc, byId } = parseHtml(pageHtml);
  const now = opts.now ?? Date.now();
  const FrozenDate = frozenDate(now);
  const calls = [];
  const callArgs = [];
  const minion = {
    call: async (m, a) => {
      calls.push(m);
      callArgs.push([m, a]);
      if (m === "list") {
        return {
          schedules: opts.schedules ?? [{
            id: "s1",
            jobId: "j1",
            name: "nightly",
            enabled: true,
            when: { kind: "once", at: "2026-01-01T07:30" },
          }],
          projects: [],
          accounts: [],
          clis: [],
          sources: [],
        };
      }
      return {};
    },
    on() {},
    ui: {
      openSettings() {},
      coverWindow() {},
      openDialog() {},
    },
    prefs: { get: async () => ({ preferences: [] }) },
  };
  const win = { minion, matchMedia: () => ({ matches: true }), close() {}, location: { search: "" }, document: doc, Date: FrozenDate, navigator: { language: "en-US" }, Intl };
  const ctx = {
    document: doc,
    window: win,
    location: { search: "" },
    navigator: { language: "en-US" },
    matchMedia: () => ({ matches: true }),
    Date: FrozenDate,
    Intl,
    occurrences,
    parseLocalDate,
    setTimeout: (fn) => fn(),
    alert: () => {},
    console,
    Object,
    Array,
    Number,
    String,
    Boolean,
    JSON,
    Math,
    Error,
    Map,
    Set,
    Promise,
    Symbol,
    URLSearchParams,
    CSS: { escape: (s) => String(s).replace(/[^a-zA-Z0-9_-]/g, "\\$&") },
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(pageJs, ctx, { filename: "page.js" });
  for (let i = 0; i < 12; i++) await Promise.resolve();
  return { doc, byId, ctx, calls, callArgs };
}

test("scheduler create: Repeat default is Does not repeat; Custom nested hidden (T-SCHED-CAL SC16)", async () => {
  const { byId, cover, calls, doc } = loadPage();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();

  const more = byId.details;
  const wDays = byId.wDays;
  const prompt = byId.prompt;
  const save = byId.save;
  const show = byId.show;

  assert.equal(more.open, false, "More options closed on create");
  assert.equal(byId.customDlg.hidden, true, "Custom nested is closed");
  assert.equal(byId.repeat.value, "once");
  assert.match(byId.repeat.textContent, /Does not repeat/);
  assert.equal(byId.time.value, "07:30");
  assert.match(byId.date.value, /^\d{4}-\d{2}-\d{2}$/);

  assert.equal(displayed(byId.customDlg), false);
  assert.equal(displayed(prompt), true, "hug includes Prompt");
  assert.equal(displayed(more), true, "hug includes More options summary");
  assert.equal(displayed(save), true);
  assert.equal(show.closest(".mp-sheet-foot"), null);

  // T-QBTN-ONE — Prompt ? is Usage .qbtn (15px), not a 24px filled control; overlay is TOKENS .hint
  const about = byId.promptAbout;
  assert.ok(about.classList.contains("qbtn"), "Prompt ? is class qbtn");
  assert.equal(about.getAttribute("aria-label"), "Every step of the run goes here.");
  assert.doesNotMatch(html, /promptHelp/);
  assert.doesNotMatch(css, /#promptHelp/);
  assert.doesNotMatch(css, /\.qbtn[^{]*\{[^}]*width:\s*24px/);
  assert.match(TOKENS_CSS, /\.qbtn[^{]*\{[^}]*width:\s*15px/);
  assert.match(TOKENS_CSS, /\.qbtn[^{]*\{[^}]*all:\s*unset/);
  assert.match(TOKENS_CSS, /\.qbtn[^{]*\{[^}]*cursor:\s*help/);
  assert.match(TOKENS_CSS, /\.hint[^{]*\{[^}]*position:\s*fixed/);
  assert.match(TOKENS_CSS, /\.hint[^{]*\{[^}]*background:\s*rgba\(40,\s*40,\s*40,\s*\.92\)/);
  const help = doc.querySelector('[role="tooltip"]');
  assert.ok(help, "shared hint popup exists");
  assert.ok(String(help.className).split(/\s+/).includes("hint"));
  assert.equal(help.hidden, true);
  if (typeof about.onclick === "function") about.onclick();
  assert.equal(help.hidden, true, "click does not unhide in-flow help");
  for (const fn of about._listeners.mouseenter || []) fn({ type: "mouseenter", relatedTarget: null, preventDefault() {} });
  assert.equal(help.hidden, false, "hover shows overlay");
  assert.match(help.textContent, /Every step of the run goes here/);
  for (const fn of about._listeners.mouseleave || []) fn({ type: "mouseleave", relatedTarget: null, preventDefault() {} });
  assert.equal(help.hidden, true, "leave hides overlay");
  for (const fn of about._listeners.focus || []) fn({ type: "focus", preventDefault() {} });
  assert.equal(help.hidden, false, "keyboard focus shows overlay");
  const closeBeforeEsc = calls.filter((c) => c === "close").length;
  for (const fn of byId.edSheet._listeners.keydown || []) {
    fn({ key: "Escape", preventDefault() {}, stopPropagation() {} });
  }
  assert.equal(help.hidden, true, "Escape dismisses overlay");
  assert.equal(calls.filter((c) => c === "close").length, closeBeforeEsc, "Escape on help does not close the window");

  assert.ok(cssRuleHidesHidden("[hidden]") || cssRuleHidesHidden("#customDlg[hidden]"), "[hidden] covers Custom");
  assert.ok(cssRuleHidesHidden("[hidden]") || cssRuleHidesHidden("#wDays[hidden]"), "[hidden] covers #wDays");

  assert.match(css, /border:\s*\.5px\s+solid\s+var\(--text-2\)/);
  assert.match(css, /border-radius:\s*var\(--r-ctl\)/);
  assert.match(css, /#cancelEdit/);
  assert.match(sheets, /\.mp-sheet:not\(\.grow\)[\s\S]*?\.mp-sheet-body\{[^}]*flex:\s*none|\.mp-sheet-body\{[^}]*flex:\s*1\s+1\s+auto/);

  more.open = true;
  for (const fn of more._listeners.toggle || []) fn();
  assert.equal(byId.edSheet.classList.contains("grow"), true);
  assert.ok(byId.cli.closest("#details"));
  assert.ok(byId.show.closest(".more-body"));
  assert.ok(byId.enabled.closest(".more-body"));
  assert.ok(byId.source.closest(".more-body"));

  // T-SCHED-RUNHOW — caveat always visible; create default bypass; Run in New session
  assert.match(html, /A scheduled run has no one to approve tools/);
  assert.ok(byId.modeCaveat, "caveat sits next to Permission mode");
  assert.equal(byId.modeCaveat.hidden, false, "caveat is not hidden with #modeWarn");
  assert.doesNotMatch(html, /id="modeCaveat"[^>]*hidden/);
  assert.match(html, /id="modeWarn"[^>]*hidden|hidden[^>]*id="modeWarn"/);
  assert.equal(byId.mode.value, "bypassPermissions", "create draft default is bypassPermissions");
  assert.equal(byId.modeWarn.hidden, false, "#modeWarn still for bypass");
  assert.equal(byId.runHow.value, "new");
  assert.match(byId.runHow.textContent, /New session/);
  assert.match(byId.runHow.textContent, /Existing session/);
  assert.match(html, /No tmux session in this project/);
  assert.equal(byId.attachPick.hidden, true);
  assert.doesNotMatch(html, /helpbtn|promptHelp|About Prompt/);

  assert.deepEqual(cover, [], "editor does not coverWindow");
  const clock = byId.date.closest(".clock");
  assert.ok(clock, "Date + Time hug on one row");
  assert.equal(byId.time.closest(".clock"), clock);
  assert.equal(byId.project.closest(".clock"), null, "Project is not in the Date+Time row");
  assert.equal(byId.name.closest(".clock"), null, "Name stays full width");
  assert.equal(byId.prompt.closest(".clock"), null, "Prompt stays full width");
  assert.match(css, /min-height:\s*96px/);
  assert.match(css, /@media\s*\(max-width:\s*320px\)/);
  assert.ok(wDays.closest("#customDlg"), "weekday chips live in the Custom nested dialog");

  // T-SCHED-COMBO — pointerdown outside #project / #projectList collapses without committing
  for (const fn of byId.project._listeners.focus || []) fn({ type: "focus" });
  assert.equal(byId.projectList.hidden, false, "focus opens project list");
  const beforePick = byId.project.value;
  doc.dispatchEvent({ type: "pointerdown", target: byId.name, preventDefault() {}, stopPropagation() {} });
  assert.equal(byId.projectList.hidden, true, "click-away collapses combo");
  assert.equal(byId.project.value, beforePick, "click-away does not commit a pick");
  for (const fn of byId.project._listeners.focus || []) fn({ type: "focus" });
  assert.equal(byId.projectList.hidden, false);
  doc.dispatchEvent({ type: "pointerdown", target: byId.project, preventDefault() {}, stopPropagation() {} });
  assert.equal(byId.projectList.hidden, false, "pointerdown on #project does not collapse");
  const opt = byId.projectList.querySelector('[role="option"]');
  assert.ok(opt, "open list has an option");
  doc.dispatchEvent({ type: "pointerdown", target: opt, preventDefault() {}, stopPropagation() {} });
  assert.equal(byId.projectList.hidden, false, "pointerdown inside #projectList does not collapse");

  doc.dispatchEvent({ type: "pointerdown", target: byId.projectSource, preventDefault() {}, stopPropagation() {} });
  assert.equal(byId.projectList.hidden, false, "pointerdown on source switch does not collapse");

  byId.cancelEdit.onclick();
  assert.ok(calls.includes("close"), "Cancel closes the child window");
});

test("T-SCHED-WHERE: four Project sources; Agents sets attach; New/Folder register; cancel unchanged (v)", async () => {
  const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
  const added = [];
  const picked = [];
  let pickResult = "/Users/me/src/newone";
  const { byId, doc } = loadPage({
    tmuxAgents: () => [{ sessionId: "$3", sessionName: "iahp", cwd: "/Users/me/src/iahp" }],
    pickFolder: (a) => { picked.push(a ?? {}); return pickResult; },
    projectsAdd: (a) => {
      added.push(a);
      if (a.path === process.env.HOME) throw new Error("the home folder is too big to search; pick a folder inside it");
      return { id: "id-" + path.basename(a.path), name: path.basename(a.path), path: a.path };
    },
  });
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();

  assert.ok(byId.srcAgents && byId.srcProjects && byId.srcNew && byId.srcFolder, "four-way source switch");
  assert.equal(byId.srcProjects.getAttribute("aria-checked"), "true", "load defaults to Projects");
  assert.equal(byId.runHow.value, "new");

  for (const fn of byId.srcAgents._listeners.click || []) fn({ type: "click", preventDefault() {} });
  await flush();
  const agentOpt = byId.projectList.querySelector('[role="option"]');
  assert.ok(agentOpt, "Agents list is tmux rows, not only data.projects");
  assert.match(byId.projectList.textContent, /iahp/);
  agentOpt.onmousedown({ preventDefault() {} });
  await flush();
  assert.equal(byId.runHow.value, "attach", "Agents pick sets Run in Existing");
  assert.ok(added.some((a) => a.path === "/Users/me/src/iahp"), "Agents cwd is registered if needed");

  for (const fn of byId.srcProjects._listeners.click || []) fn({ type: "click", preventDefault() {} });
  await flush();
  byId.project.value = "";
  for (const fn of byId.project._listeners.input || []) fn({ type: "input" });
  await flush();
  for (const fn of byId.project._listeners.focus || []) fn({ type: "focus" });
  await flush();
  const projOpt = [...byId.projectList.querySelectorAll('[role="option"]')].find((o) => /wikinaut/.test(o.textContent));
  assert.ok(projOpt, "Projects list still includes registered names");
  const runHowBeforeProject = byId.runHow.value;
  projOpt.onmousedown({ preventDefault() {} });
  assert.equal(byId.runHow.value, runHowBeforeProject, "Projects pick does not write runHow");
  assert.equal(byId.project.value, "wikinaut");

  const runHowBeforeNew = byId.runHow.value;
  const pickBeforeNew = byId.project.value;
  for (const fn of byId.srcNew._listeners.click || []) fn({ type: "click", preventDefault() {} });
  await flush();
  assert.ok(picked.some((p) => p && p.create === true), "New uses pickFolder({ create: true })");
  assert.equal(byId.runHow.value, runHowBeforeNew, "New does not write runHow");
  assert.equal(byId.project.value, "newone");
  assert.ok(added.some((a) => a.path === "/Users/me/src/newone"));
  assert.doesNotMatch(byId.project.value, /^\//, "SC8: field shows name, not a raw path");

  pickResult = null;
  const pickBeforeCancel = byId.project.value;
  const runHowBeforeCancel = byId.runHow.value;
  const addedLen = added.length;
  for (const fn of byId.srcFolder._listeners.click || []) fn({ type: "click", preventDefault() {} });
  await flush();
  assert.equal(byId.project.value, pickBeforeCancel, "picker Cancel leaves the pick unchanged");
  assert.equal(byId.runHow.value, runHowBeforeCancel);
  assert.equal(added.length, addedLen);

  pickResult = process.env.HOME;
  for (const fn of byId.srcFolder._listeners.click || []) fn({ type: "click", preventDefault() {} });
  await flush();
  assert.match(byId.projectStatus.textContent, /the home folder is too big to search; pick a folder inside it/);
  assert.equal(byId.project.value, pickBeforeCancel, "home refused leaves pick unchanged");

  for (const fn of byId.srcAgents._listeners.click || []) fn({ type: "click", preventDefault() {} });
  await flush();
  assert.equal(byId.projectList.hidden, false);
  doc.dispatchEvent({ type: "pointerdown", target: byId.name, preventDefault() {}, stopPropagation() {} });
  assert.equal(byId.projectList.hidden, true, "click-away collapses Agents list");
  assert.doesNotMatch(js, /from ["'].*plugins\/agents/);
});

test("T-SCHED-JOBS: Jobs pages; Scheduler list has no #history (w)", () => {
  const pageHtml = fs.readFileSync(path.join(here, "page.html"), "utf8");
  const pageJs = fs.readFileSync(path.join(here, "page.js"), "utf8");
  assert.doesNotMatch(pageHtml, /id=["']history["']/);
  assert.doesNotMatch(pageJs, /showRuns/);
  assert.doesNotMatch(pageJs, /\$\(["']history["']\)/);
  assert.ok(fs.existsSync(path.join(here, "jobs.html")), "jobs.html exists");
  assert.ok(fs.existsSync(path.join(here, "job.html")), "job.html exists");
  const jobsHtml = fs.readFileSync(path.join(here, "jobs.html"), "utf8");
  const jobHtml = fs.readFileSync(path.join(here, "job.html"), "utf8");
  const jobJs = fs.existsSync(path.join(here, "job.js")) ? fs.readFileSync(path.join(here, "job.js"), "utf8") : "";
  const jobsJs = fs.existsSync(path.join(here, "jobs.js")) ? fs.readFileSync(path.join(here, "jobs.js"), "utf8") : "";
  assert.match(jobsHtml, /<h1>[\s\S]*Jobs<\/h1>/);
  assert.match(jobsHtml, /No jobs yet\./);
  assert.doesNotMatch(jobsHtml + jobsJs, /New schedule|#cog|showRuns/);
  const hist = jobHtml + jobJs;
  assert.match(hist, /Prompt/);
  for (const col of ["Start", "Duration", "Result", "Summary", "Progress"]) {
    assert.match(hist, new RegExp(col));
  }
  assert.match(hist, /No runs yet\./);
  assert.match(pageJs + jobsJs + jobJs, /topic:\s*["']job["']/);
  assert.doesNotMatch(jobsHtml + jobsJs + jobHtml + jobJs, /schedule_add/);
});

test("T-SCHED-JOBLIST: Jobs list Name | Last run | Status (y)", () => {
  const jobsHtml = fs.readFileSync(path.join(here, "jobs.html"), "utf8");
  const jobsJs = fs.readFileSync(path.join(here, "jobs.js"), "utf8");
  const jobHtml = fs.readFileSync(path.join(here, "job.html"), "utf8");
  const thead = jobsHtml.match(/<thead><tr>([\s\S]*?)<\/tr><\/thead>/)?.[1] ?? "";
  assert.match(thead, /<th>Last run<\/th>/);
  assert.match(thead, /<th>Status<\/th>/);
  assert.doesNotMatch(jobsHtml, /<th>Project<\/th>/);
  assert.doesNotMatch(jobsHtml, /<th>Summary<\/th>/);
  assert.doesNotMatch(jobsHtml, /<th>Last<\/th>/);
  assert.match(jobsJs, /iso\.replace\("T", " "\)\.slice\(0, 16\)/);
  assert.match(jobsJs, /lastRun\?\.at|lastRun\.at/);
  assert.match(jobsJs, /"—"/);
  assert.match(jobsJs, /function lastOf/);
  assert.doesNotMatch(jobsJs, /summaryOf/);
  assert.doesNotMatch(jobsJs, /lastRun\.summary/);
  assert.doesNotMatch(jobsJs, /\.progress/);
  assert.match(jobHtml, /<th>Summary<\/th>/);
});

test("T-SCHED-HIDEJOBID: Jobs list Name | Last run | Status, id only on job page (aj)", () => {
  const jobsHtml = fs.readFileSync(path.join(here, "jobs.html"), "utf8");
  const jobsJs = fs.readFileSync(path.join(here, "jobs.js"), "utf8");
  const jobJs = fs.readFileSync(path.join(here, "job.js"), "utf8");
  const thead = jobsHtml.match(/<thead><tr>([\s\S]*?)<\/tr><\/thead>/)?.[1] ?? "";
  assert.equal(thead, "<th>Name</th><th>Last run</th><th>Status</th>");
  assert.doesNotMatch(jobsHtml, /<th>(Job Id|Project|Summary)<\/th>/);
  assert.doesNotMatch(jobsJs, /el\("td", s\.id\)/);
  assert.doesNotMatch(jobsJs, /idTd/);
  assert.match(jobsJs, /tr\.append\(nameTd, atTd, lastTd\)/);
  assert.doesNotMatch(jobsJs, /const label = `[^`]*s\.id/);
  assert.match(jobJs, /\$\("jobId"\)\.textContent = s\.id/);
});

test("T-SCHED-LASTREL: Jobs Last run appends relAgo (ag)", () => {
  const jobsJs = fs.readFileSync(path.join(here, "jobs.js"), "utf8");
  const jobJs = fs.readFileSync(path.join(here, "job.js"), "utf8");
  const foldersHtml = fs.readFileSync(path.join(here, "../../folders.html"), "utf8");
  const appHtml = fs.readFileSync(path.join(here, "../../app.html"), "utf8");
  assert.match(jobsJs, /const relAgo = \(ms\) => \{/);
  for (const b of ["just now", "min ago", "h ago", "yesterday", "d ago", "mo ago", "y ago"]) {
    assert.match(jobsJs, new RegExp(b.replace(/ /g, "\\s+")));
  }
  assert.match(jobsJs, /s < 90/);
  assert.match(jobsJs, /s < 3600/);
  assert.match(jobsJs, /s < 86400/);
  assert.doesNotMatch(jobsJs, /mins ago|hrs ago/);
  assert.match(jobsJs, /fmt\(at\) \+ " \(" \+ relAgo\(Date\.parse\(at\)\) \+ "\)"/);
  const atAssign = jobsJs.match(/const atText =[^\n]+/)?.[0] ?? "";
  assert.match(atAssign, /fmt\(at\) \+ " \(" \+ relAgo\(Date\.parse\(at\)\) \+ "\)"/);
  assert.match(atAssign, /"—"|: "—"/);
  assert.match(jobsJs, /at \? fmt\(at\) \+ " \(" \+ relAgo\(Date\.parse\(at\)\) \+ "\)" : "—"/);
  assert.doesNotMatch(jobsJs, /app\.html|folders\.html|from ["'].*relAgo/);
  const relSrc = (src) => {
    const i = src.indexOf("const relAgo = (ms) => {");
    if (i < 0) return "";
    let n = 0;
    for (let j = i; j < src.length; j++) {
      if (src[j] === "{") n++;
      else if (src[j] === "}") {
        n--;
        if (n === 0) return src.slice(i, j + 1).replace(/\s+/g, " ").trim();
      }
    }
    return "";
  };
  const copied = relSrc(jobsJs);
  assert.equal(copied, relSrc(foldersHtml), "jobs.js relAgo matches folders.html");
  assert.equal(copied, relSrc(appHtml), "jobs.js relAgo matches app.html");
  assert.match(jobJs, /const fmt = \(iso\) => \(iso \? iso\.replace\("T", " "\)\.slice\(0, 16\) : ""\);/);
  assert.doesNotMatch(jobJs, /relAgo/);
});

test("T-SCHED-NOLOG: Job page History has no Log (z)", () => {
  const jobHtml = fs.readFileSync(path.join(here, "job.html"), "utf8");
  const jobJs = fs.readFileSync(path.join(here, "job.js"), "utf8");
  const thead = jobHtml.match(/<thead><tr>([\s\S]*?)<\/tr><\/thead>/)?.[1] ?? "";
  assert.equal(thead, "<th>Run</th><th>Start</th><th>Duration</th><th>Result</th><th>Summary</th><th>Progress</th>");
  assert.doesNotMatch(jobHtml, /<th>Log<\/th>/);
  assert.match(jobHtml, /Prompt/);
  assert.match(jobHtml, /id="ops"/);
  assert.match(jobHtml, /<th>Summary<\/th>/);
  assert.match(jobHtml, /<th>Progress<\/th>/);
});

test("T-SCHED-LOGBTN: Job page History Log button (aa)", () => {
  const jobHtml = fs.readFileSync(path.join(here, "job.html"), "utf8");
  const jobJs = fs.readFileSync(path.join(here, "job.js"), "utf8");
  const thead = jobHtml.match(/<thead><tr>([\s\S]*?)<\/tr><\/thead>/)?.[1] ?? "";
  assert.equal(thead, "<th>Run</th><th>Start</th><th>Duration</th><th>Result</th><th>Summary</th><th>Progress</th>");
  assert.doesNotMatch(jobHtml, /<th>Log<\/th>/);
  assert.match(jobHtml, /id=["']log["']/);
  assert.match(jobHtml, /<pre id="log"/);
  assert.match(jobJs, /el\("button", "Log"\)/);
  assert.match(jobJs, /call\(["']log["']/);
  assert.doesNotMatch(jobJs, /logTd/);
  assert.match(jobHtml, /id="ops"/);
  assert.match(jobJs, /ibtn\("Edit job"/);
});

test("T-SCHED-JOBSLUG: History Run column; muted job slug (A310)", () => {
  const jobHtml = fs.readFileSync(path.join(here, "job.html"), "utf8");
  const jobJs = fs.readFileSync(path.join(here, "job.js"), "utf8");
  const jobCss = fs.readFileSync(path.join(here, "job.css"), "utf8");
  const thead = jobHtml.match(/<thead><tr>([\s\S]*?)<\/tr><\/thead>/)?.[1] ?? "";
  assert.equal(thead, "<th>Run</th><th>Start</th><th>Duration</th><th>Result</th><th>Summary</th><th>Progress</th>");
  assert.doesNotMatch(jobHtml, /<th>Log<\/th>/);
  const head = jobHtml.match(/<div class="mp-head">([\s\S]*?)<\/div>/)?.[1] ?? "";
  assert.match(head, /<h1 id="title"><\/h1>\s*<span id="jobId"><\/span>/);
  assert.doesNotMatch(jobHtml, /id="jobId"[^>]*aria-hidden/);
  assert.match(jobJs, /\$\("jobId"\)\.textContent = s\.id/);
  assert.match(jobJs, /const runTd = el\("td", r\.id \|\| "—"\)/);
  assert.match(jobJs, /tr\.append\(runTd, el\("td", fmt\(r\.start\)\)/);
  assert.match(jobCss, /#jobId\s*\{[^}]*--text-2/);
  assert.doesNotMatch(jobCss, /#jobId[^}]*chip/);
});

test("T-SCHED-CALVIEW: calendar not record table; job heading ops (x)", () => {
  const pageHtml = fs.readFileSync(path.join(here, "page.html"), "utf8");
  const pageJs = fs.readFileSync(path.join(here, "page.js"), "utf8");
  const jobHtml = fs.readFileSync(path.join(here, "job.html"), "utf8");
  const jobJs = fs.readFileSync(path.join(here, "job.js"), "utf8");
  assert.doesNotMatch(pageHtml, /<th>Name<\/th>\s*<th>When<\/th>/);
  assert.doesNotMatch(pageHtml, /<th>Name<\/th><th>When<\/th>/);
  assert.match(pageHtml, />Day</);
  assert.match(pageHtml, />Week</);
  assert.match(pageHtml, />Month</);
  assert.match(pageHtml, />Today</);
  assert.match(pageHtml, /aria-pressed="true">Week</);
  assert.doesNotMatch(pageJs, /ibtn\('Job'/);
  assert.match(pageJs, /occurrences/);
  assert.match(jobHtml, /id="ops"/);
  assert.match(jobJs, /function ibtn/);
  assert.match(jobJs, /openDialog/);
  assert.match(jobJs, /runNow/);
  assert.match(jobJs, /remove/);
  assert.match(jobJs, /danger-ico/);
});

test("T-SCHED-JOBENT: New job / Schedule… / chip is jobId (ab)", async () => {
  const pageHtml = fs.readFileSync(path.join(here, "page.html"), "utf8");
  const pageJs = fs.readFileSync(path.join(here, "page.js"), "utf8");
  const jobsHtml = fs.readFileSync(path.join(here, "jobs.html"), "utf8");
  const jobsJs = fs.readFileSync(path.join(here, "jobs.js"), "utf8");
  const jobHtml = fs.readFileSync(path.join(here, "job.html"), "utf8");
  const jobJs = fs.readFileSync(path.join(here, "job.js"), "utf8");
  const editorHtml = fs.readFileSync(path.join(here, "editor.html"), "utf8");
  const editorJs = fs.readFileSync(path.join(here, "editor.js"), "utf8");
  assert.doesNotMatch(pageHtml, />New schedule</);
  assert.match(jobsHtml, />New job</);
  assert.match(jobsJs, /data\.jobs/);
  assert.doesNotMatch(jobsJs, /const list = data\.schedules/);
  assert.match(jobHtml, /Schedules/);
  assert.match(jobHtml, /Add schedule/);
  assert.match(jobHtml, /No schedules\./);
  assert.match(pageJs, /jobId/);
  assert.match(pageJs, /openJob[\s\S]{0,120}jobId/);
  assert.doesNotMatch(pageJs, /openJob", \{ id: s\.id \}/);
  assert.match(jobJs, /data\.jobs/);
  assert.match(editorHtml + editorJs, /Schedule…/);
  assert.match(editorHtml + editorJs, /New job/);
  assert.match(editorHtml + editorJs, /Add schedule/);

  const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
  const jobFields = ["cli", "account", "model", "timeout", "runHow"];
  const job = loadPage();
  await flush();
  job.byId.details.open = true;
  for (const fn of job.byId.details._listeners.toggle || []) fn();
  assert.equal(job.byId.nameField.hidden, false, "job mode keeps Name");
  assert.equal(job.byId.projectField.hidden, false, "job mode keeps Project");
  assert.equal(job.byId.prompt.closest(".field").hidden, false, "job mode keeps Prompt");
  for (const id of jobFields) {
    assert.equal(displayed(job.byId[id]), true, `job mode shows ${id}`);
  }
  assert.equal(displayed(job.byId.enabled), true);
  assert.equal(displayed(job.byId.show), true);

  const sched = loadPage({
    list: () => ({
      jobs: [{ id: "j1", name: "nightly", project: "p1", prompt: "p", agent: { cli: "claude" } }],
      schedules: [],
      projects: [{ id: "p1", name: "wikinaut", path: "~/src/wikinaut" }],
      accounts: [],
      clis: [{ cli: "claude", supported: true, modes: ["default", "bypassPermissions"] }],
      sources: [],
    }),
  }, { search: "?mode=schedule" });
  await flush();
  sched.byId.details.open = true;
  for (const fn of sched.byId.details._listeners.toggle || []) fn();
  assert.equal(sched.byId.jobPick.hidden, false, "Schedule… keeps job picker");
  assert.equal(sched.byId.dateTime.hidden, false, "schedule mode keeps when");
  assert.equal(sched.byId.repeat.closest(".field").hidden, false, "schedule mode keeps Repeat");
  assert.equal(sched.byId.nameField.hidden, true, "schedule mode hides Name");
  assert.equal(sched.byId.projectField.hidden, true, "schedule mode hides Project");
  assert.equal(sched.byId.prompt.closest(".field").hidden, true, "schedule mode hides Prompt");
  for (const id of jobFields) {
    assert.equal(displayed(sched.byId[id]), false, `schedule mode hides ${id}`);
  }
  assert.equal(displayed(sched.byId.enabled), true, "schedule mode keeps Enabled");
  assert.equal(displayed(sched.byId.show), true, "schedule mode keeps Show command");
});

test("T-SCHED-SCHEDJOBNEW: Schedule… Job field New job jumps to New job (an)", async () => {
  const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
  const jobPick = html.match(/<div class="field" id="jobPick"[\s\S]*?(?=<div class="field" id="nameField")/)?.[0] ?? "";
  const jobSelBlock = html.match(/<select[^>]*id="jobSel"[^>]*>[\s\S]*?<\/select>/)?.[0] ?? "";
  assert.match(jobPick, /for="jobSel">Job</);
  assert.match(html, /id="jobNew"[^>]*>New job</);
  assert.doesNotMatch(jobSelBlock, /New job/);
  assert.match(html, /id="jobPickEmpty"[^>]*>No jobs yet\.</);
  assert.doesNotMatch(html, /Create one with New job on the Jobs page/);
  assert.doesNotMatch(js, /Create one with New job on the Jobs page/);
  assert.match(html, /id="jobPickErr"/);

  const pageHtml = fs.readFileSync(path.join(here, "page.html"), "utf8");
  assert.match(pageHtml, /id="new"[^>]*class="ibtn"|class="ibtn"[^>]*id="new"/);
  assert.doesNotMatch(pageHtml, /id="new"[^>]*>New schedule</);

  const list = () => ({
    jobs: [{ id: "j1", name: "nightly", project: "p1", prompt: "p", agent: { cli: "claude" } }],
    schedules: [{ id: "s1", jobId: "j1", when: { kind: "once", at: "2026-12-22T07:30:00" }, enabled: false }],
    projects: [{ id: "p1", name: "wikinaut", path: "~/src/wikinaut" }],
    accounts: [],
    clis: [{ cli: "claude", supported: true, modes: ["default", "bypassPermissions"] }],
    sources: [],
  });

  const sched = loadPage({ list }, { search: "?mode=schedule" });
  await flush();
  assert.equal(sched.byId.jobPick.hidden, false, "Schedule… shows job picker");
  assert.equal(sched.byId.jobSel.hidden, false, "select stays visible with jobs");
  assert.equal(sched.byId.jobSel.disabled, false);
  assert.equal(sched.byId.jobPickEmpty.hidden, true);
  assert.equal(sched.byId.jobNew.disabled, false);
  const closesBefore = sched.calls.filter((c) => c === "close").length;
  sched.byId.jobNew.onclick();
  assert.ok(sched.calls.includes("openDialog"));
  const opts = sched.dialogs[0];
  assert.equal(opts.file, "editor.html");
  assert.equal(opts.title, "New job");
  assert.equal(opts.query.mode, "job");
  for (const k of ["date", "time", "repeat", "when", "jobId", "id"]) {
    assert.equal(opts.query[k], undefined, `jump query has no ${k}`);
  }
  assert.equal(sched.calls.filter((c) => c === "close").length, closesBefore, "child does not window.close on jump");

  const empty = loadPage({}, { search: "?mode=schedule" });
  await flush();
  assert.equal(empty.byId.jobPick.hidden, false);
  assert.equal(empty.byId.jobSel.hidden, false, "empty select stays visible");
  assert.equal(empty.byId.jobSel.disabled, true, "empty select is disabled");
  assert.equal(empty.byId.jobNew.disabled, false);
  assert.equal(empty.byId.save.disabled, true);
  assert.equal(empty.byId.jobPickEmpty.hidden, false);
  assert.equal(empty.byId.jobPickEmpty.textContent.trim(), "No jobs yet.");
  await empty.byId.save.onclick();
  await flush();
  assert.equal(empty.byId.jobPickErr.hidden, false);
  assert.equal(empty.byId.jobPickErr.textContent, "Job is required.");
  assert.equal(empty.doc.activeElement, empty.byId.jobNew);
  assert.doesNotMatch(empty.byId.msg.textContent, /Jobs page/);

  const add = loadPage({ list }, { search: "?mode=schedule&jobId=j1" });
  await flush();
  assert.equal(add.byId.jobPick.hidden, true, "Add schedule hides job picker");

  const editSched = loadPage({ list }, { search: "?mode=schedule&id=s1&jobId=j1" });
  await flush();
  assert.equal(editSched.byId.jobPick.hidden, true, "Edit schedule hides job picker");

  const editJob = loadPage({ list }, { search: "?id=j1" });
  await flush();
  assert.equal(editJob.byId.jobPick.hidden, true, "Edit job hides job picker");
});

test("T-SCHED-CALICON: Scheduler calendar vs Jobs clock (ac)", () => {
  const calPath = path.join(here, "calendar.svg");
  assert.equal(fs.existsSync(calPath), true, "calendar.svg exists");
  const cal = fs.readFileSync(calPath, "utf8");
  assert.match(cal, /viewBox="0 0 24 24"/);
  assert.match(cal, /M8 2v4/);
  assert.match(cal, /M16 2v4/);
  assert.match(cal, /width="18"/);
  assert.match(cal, /height="18"/);
  assert.match(cal, /x="3"/);
  assert.match(cal, /y="4"/);
  assert.match(cal, /rx="2"/);
  assert.match(cal, /M3 10h18/);

  const clock = fs.readFileSync(path.join(here, "icon.svg"), "utf8");
  assert.match(clock, /<circle/);
  assert.match(clock, /<polyline points="12 7 12 12 15 14"/);

  const pageHtml = fs.readFileSync(path.join(here, "page.html"), "utf8");
  assert.match(pageHtml, /class="mp-ico"[^>]*src="_topic\/scheduler\.svg"/);
  assert.doesNotMatch(pageHtml, /src="_topic\/main\.svg"/);
});

test("T-SCHED-JOBMARK: Jobs briefcase #af52de vs Scheduler calendar (ad)", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(here, "package.json"), "utf8"));
  const byId = Object.fromEntries(pkg.minion.contributes.topics.map((t) => [t.id, t]));
  assert.equal(byId.jobs.icon, "briefcase.svg");
  assert.equal(byId.jobs.color, "#af52de");
  assert.equal(byId.job.icon, "briefcase.svg");
  assert.equal(byId.job.color, "#af52de");
  assert.equal(byId.scheduler.color, "#5856d6");

  const briefPath = path.join(here, "briefcase.svg");
  assert.equal(fs.existsSync(briefPath), true, "briefcase.svg exists");
  const brief = fs.readFileSync(briefPath, "utf8");
  assert.match(brief, /viewBox="0 0 24 24"/);
  assert.match(brief, /fill="none"/);
  assert.match(brief, /stroke-width="2"/);
  assert.match(brief, /stroke-linecap="round"/);
  assert.match(brief, /stroke-linejoin="round"/);
  assert.match(brief, /M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16/);
  assert.match(brief, /width="20"/);
  assert.match(brief, /height="14"/);
  assert.match(brief, /x="2"/);
  assert.match(brief, /y="6"/);
  assert.match(brief, /rx="2"/);
  assert.match(brief, /stroke="currentColor"/);

  const clock = fs.readFileSync(path.join(here, "icon.svg"), "utf8");
  assert.match(clock, /<circle/);
  assert.match(clock, /<polyline points="12 7 12 12 15 14"/);
});

test("T-SCHED-CLOCKBACK: Scheduler clock vs Jobs briefcase (ae)", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(here, "package.json"), "utf8"));
  const byId = Object.fromEntries(pkg.minion.contributes.topics.map((t) => [t.id, t]));
  assert.equal(byId.scheduler.icon, "icon.svg");
  assert.equal(byId.scheduler.color, "#5856d6");
  assert.equal(byId.jobs.icon, "briefcase.svg");
  assert.equal(byId.jobs.color, "#af52de");
  assert.equal(byId.job.icon, "briefcase.svg");
  assert.equal(byId.job.color, "#af52de");

  const clock = fs.readFileSync(path.join(here, "icon.svg"), "utf8");
  assert.match(clock, /<circle[^>]*\br="9"/);
  assert.match(clock, /<polyline points="12 7 12 12 15 14"/);

  assert.equal(fs.existsSync(path.join(here, "calendar.svg")), true, "calendar.svg still exists");
});

test("T-SCHED-COGRIGHT: Scheduler #cog last direct child of .mp-head (af)", () => {
  const pageHtml = fs.readFileSync(path.join(here, "page.html"), "utf8");
  const pageCss = fs.readFileSync(path.join(here, "page.css"), "utf8");
  const { doc } = parseHtml(pageHtml);
  const head = doc.querySelector(".mp-head");
  const cog = doc.getElementById("cog");
  const tools = doc.querySelector(".mp-tools");
  assert.ok(head && cog, ".mp-head, #cog exist");
  const last = head.children[head.children.length - 1];
  assert.equal(last && last.id, "cog", "last direct child of .mp-head is #cog");
  assert.equal(cog.parentNode, head, "cog.parent is .mp-head");
  assert.equal(cog.closest(".mp-tools"), null, "#cog is not inside .mp-tools");
  if (tools) assert.notEqual(cog.parentNode, tools, "cog.parent is not .mp-tools");
  assert.equal(head.querySelector(".mp-tools"), null, ".mp-tools is not a child of .mp-head");
  assert.doesNotMatch(pageCss, /\.mp-head\s*\{[^}]*flex-wrap:\s*wrap/, ".mp-head does not flex-wrap: wrap");
});

test("T-SCHED-CALCHROME: Scheduler view chrome on #card; Schedule… sibling of .mp-seg (ah)", () => {
  const pageHtml = fs.readFileSync(path.join(here, "page.html"), "utf8");
  const pageJs = fs.readFileSync(path.join(here, "page.js"), "utf8");
  const { doc } = parseHtml(pageHtml);
  const head = doc.querySelector(".mp-head");
  const card = doc.getElementById("card");
  const cog = doc.getElementById("cog");
  const neu = doc.getElementById("new");
  const sub = doc.getElementById("sub");
  assert.ok(head && card && cog && neu && sub, ".mp-head, #card, #cog, #new, #sub exist");
  const last = head.children[head.children.length - 1];
  assert.equal(last && last.id, "cog", "last direct child of .mp-head is #cog");
  for (const id of ["viewDay", "viewWeek", "viewMonth", "prev", "next", "today", "new"]) {
    const el = doc.getElementById(id);
    assert.ok(el, `#${id} exists`);
    assert.equal(el.closest("#card")?.id ?? null, "card", `#${id} is inside #card`);
  }
  assert.equal(neu.closest(".mp-seg")?.id ?? neu.closest(".mp-seg")?.className ?? null, null, "#new is not a descendant of .mp-seg");
  for (const id of ["viewDay", "today", "new"]) {
    assert.equal(doc.getElementById(id).closest(".mp-head")?.className ?? null, null, `#${id} is not in .mp-head`);
  }
  const kids = [...head.parentNode.children].map((el) => el.id || el.className);
  const iHead = kids.indexOf("mp-head");
  const iSub = kids.indexOf("sub");
  const iCard = kids.indexOf("card");
  assert.ok(iHead >= 0 && iSub >= 0 && iCard >= 0 && iHead < iSub && iSub < iCard, ".mp-sub sits between .mp-head and #card");
  assert.match(sub.className, /\bmp-sub\b/, "#sub is .mp-sub");
  assert.match(pageJs, /\$\("viewDay"\)/);
  assert.match(pageJs, /\$\("new"\)/);
  assert.match(pageJs, /\$\("cog"\)/);
});

test("T-SCHED-NEWPLUS: #new is plus ibtn; Create new schedule (ak)", () => {
  const pageHtml = fs.readFileSync(path.join(here, "page.html"), "utf8");
  const pageJs = fs.readFileSync(path.join(here, "page.js"), "utf8");
  const { doc } = parseHtml(pageHtml);
  const neu = doc.getElementById("new");
  const card = doc.getElementById("card");
  assert.ok(neu && card, "#new and #card exist");
  assert.equal(neu.id, "new");
  assert.ok(neu.classList.contains("ibtn"), "#new is class ibtn");
  assert.equal(neu.getAttribute("aria-label"), "Create new schedule");
  assert.equal(neu.getAttribute("title"), "Create new schedule");
  assert.doesNotMatch(pageHtml, /id="new"[^>]*>Schedule…</);
  assert.equal(neu.closest("#card")?.id ?? null, "card", "#new is inside #card");
  assert.equal(neu.closest(".mp-seg")?.id ?? neu.closest(".mp-seg")?.className ?? null, null, "#new is not a descendant of .mp-seg");
  assert.match(pageJs, /ICONS\.plus/);
  assert.match(pageJs, /d:\s*"M5 12h14"/);
  assert.match(pageJs, /d:\s*"M12 5v14"/);
  assert.match(pageJs, /\$\("new"\)\.append\(ICONS\.plus\(\)\)/);
  assert.match(pageJs, /\$\("new"\)\.onclick\s*=\s*\(\)\s*=>\s*edit\(null\)/);
});

test("T-SCHED-RANGECOPY: #sub Week of x–y; n pending of y total (al)", () => {
  const pageJs = fs.readFileSync(path.join(here, "page.js"), "utf8");
  const rangeFn = pageJs.match(/function rangeCopy\(from, to\) \{[\s\S]*?\n\}/);
  assert.ok(rangeFn, "rangeCopy exists");
  assert.match(rangeFn[0], /Week of /, "week rangeCopy prefixes Week of");
  assert.match(rangeFn[0], /Day of /, "day rangeCopy prefixes Day of");
  assert.match(rangeFn[0], /Month of /, "month rangeCopy prefixes Month of");
  assert.doesNotMatch(pageJs, / on · /, "#sub does not concatenate on ·");
  assert.doesNotMatch(pageJs, /nOn = clock\.length \+ triggers\.length/, "n/y do not add triggers.length");
  assert.doesNotMatch(pageJs, /\$\{nOn\} on · \$\{list\.length\} total/, "total is not list.length schedule rows");
  assert.match(pageJs, /y = clock\.length/, "y is clock occurrence count");
  assert.match(pageJs, /clock\.filter\(c => c\.s\.enabled !== false && c\.t >= now\)/, "n is enabled clock ticks >= now");
  assert.match(pageJs, /1 job invocation/, "singular job invocation");
  assert.match(pageJs, /" job invocations"\} pending of/, "plural job invocations pending of");
  assert.match(
    pageJs,
    /\$\("sub"\)\.textContent = list\.length \? `\$\{rangeCopy\(from, to\)\}\. \$\{n === 1 \? "1 job invocation" : n \+ " job invocations"\} pending of \$\{y\} total\.` : rangeCopy\(from, to\)/,
    "pending clause only when schedules exist; period after range",
  );
});

test("T-SCHED-TODAYBOX: Week column / Month cell 2px --accent inset; Day and .other unboxed (aq)", async () => {
  // Fail today HEAD 0408dd6: week `.today` on `.day-head`; CSS `.num` colour only — no box on `.day-col.today` / `.month-cell.today`.
  const pageJs = fs.readFileSync(path.join(here, "page.js"), "utf8");
  const pageCss = fs.readFileSync(path.join(here, "page.css"), "utf8");
  const pageHtml = fs.readFileSync(path.join(here, "page.html"), "utf8");

  assert.match(pageHtml, /id="today"[^>]*>Today</, "#today still labeled Today");
  assert.doesNotMatch(pageCss, /#today\s*\{/, "#today is not restyled");

  assert.match(pageJs, /col\.className = "day-col"/, "week column class starts day-col");
  assert.match(pageJs, /col\.className = "day-col".*today/, "week .today is on .day-col");
  assert.doesNotMatch(pageJs, /head\.className = "day-head" \+ \(ymd\(day\) === ymd\(today\) \? " today" : ""\)/, "week .today is not on .day-head");
  assert.match(pageJs, /!other && ymd\(t\) === ymd\(today\)|other \? " other"[^;]*today|if \(other\).*month-cell other/, ".other never takes .today");

  const colBox = cssSubject(pageCss, ".day-col.today");
  const cellBox = cssSubject(pageCss, ".month-cell.today");
  assert.ok(colBox, ".day-col.today has a rule");
  assert.ok(cellBox, ".month-cell.today has a rule");
  for (const [name, body] of [[".day-col.today", colBox], [".month-cell.today", cellBox]]) {
    assert.match(body, /box-shadow/, `${name} uses inset box-shadow not outline`);
    assert.match(body, /inset/, `${name} ring is inset`);
    assert.match(body, /2px/, `${name} stroke is 2 CSS px`);
    assert.match(body, /1px/, `${name} inset 1 px inside --sep`);
    assert.match(body, /var\(--accent\)/, `${name} stroke is --accent`);
    assert.match(body, /var\(--r-ctl\)/, `${name} radius --r-ctl`);
    assert.doesNotMatch(body, /outline\s*:/, `${name} does not use outline`);
    assert.doesNotMatch(body, /color-mix/, `${name} does not reuse focus color-mix`);
    assert.doesNotMatch(body, /background\s*:/, `${name} fill none`);
  }

  const numCol = cssSubject(pageCss, ".day-col.today .num") || pageCss;
  const numCell = cssSubject(pageCss, ".month-cell.today .num");
  assert.match(pageCss, /\.day-col\.today \.num/, ".day-col.today .num keeps 600 + --accent");
  assert.match(numCol, /font-weight:\s*600/);
  assert.match(numCol, /var\(--accent\)/);
  assert.match(numCell, /font-weight:\s*600/);
  assert.match(numCell, /var\(--accent\)/);
  assert.doesNotMatch(pageCss, /\.day-head\.today/, "product CSS has no .day-head.today");
  assert.doesNotMatch(pageCss, /\.day-agenda\.today|\.day-agenda[^{]*today/, "Day agenda has no today ring");
  assert.match(pageCss, /@media \(max-width:\s*320px\)[\s\S]*\.day-col \{[^}]*flex-direction:\s*row/, "320 stacks .day-col as a row — same .today class");

  const now = new Date(2026, 0, 1, 12, 0, 0).getTime();
  const { doc, byId } = await loadCal({ now });
  const weekToday = classed(doc, "day-col").filter((n) => n.classList.contains("today"));
  assert.equal(weekToday.length, 1, "Week paints one .day-col.today");
  assert.equal(classed(weekToday[0], "day-head").some((h) => h.classList.contains("today")), false, "Week .today is not on .day-head");
  const weekNum = classed(weekToday[0], "num")[0];
  assert.ok(weekNum, "Week today has .num");

  byId.viewMonth.onclick();
  const monthToday = classed(doc, "month-cell").filter((n) => n.classList.contains("today"));
  assert.equal(monthToday.length, 1, "Month paints one .month-cell.today");
  assert.equal(monthToday[0].classList.contains("other"), false, "in-month today is not .other");

  byId.prev.onclick();
  const others = classed(doc, "month-cell").filter((n) => n.classList.contains("other"));
  assert.ok(others.length > 0, "prev month has .other cells");
  assert.equal(others.filter((n) => n.classList.contains("today")).length, 0, ".other has no .today");

  byId.viewDay.onclick();
  byId.today.onclick();
  assert.ok(doc.querySelector(".day-agenda"), "Day paints .day-agenda");
  assert.equal(classed(doc, "day-col").length, 0, "Day has no week columns");
  const agendaToday = classed(doc, "day-agenda").filter((n) => n.classList.contains("today"));
  assert.equal(agendaToday.length, 0, "Day view has no today box class");
  const gridToday = (byId.grid.querySelectorAll("*") || []).filter((n) => String(n.className || "").split(/\s+/).includes("today"));
  assert.equal(gridToday.length, 0, "Day grid has no .today");
});

test("T-JOB-HEADSTYLE: job page header matches the agent page", () => {
  const jobJs = fs.readFileSync(path.join(here, "job.js"), "utf8");
  const jobCss = fs.readFileSync(path.join(here, "job.css"), "utf8");
  assert.match(jobJs, /\$\("back"\)\.focus\(\{[^}]*focusVisible:\s*false[^}]*\}\)/);
  const h1 = jobCss.match(/\.jobpage \.mp-head h1\s*\{([^}]*)\}/);
  assert.ok(h1, "h1 rule exists");
  assert.match(h1[1], /font-size:\s*15px/);
  assert.match(h1[1], /line-height:\s*20px/);
  assert.match(jobCss, /#sub\.mp-sub\s*\{[^}]*margin-top:\s*-8px/);
});

test("T-SCHED-DLGCLIP: New job dialog footer never clipped", () => {
  const rule = css.match(/#edSheet\s+\.mp-sheet-body[^{]*\{([^}]*)\}/);
  assert.ok(rule, "#edSheet body rule exists (out-specifies .mp-sheet:not(.grow) .mp-sheet-body)");
  assert.match(rule[1], /overflow-y:\s*auto/);
  assert.match(rule[1], /flex:\s*1 1 auto/);
  const rd = (f) => fs.readFileSync(path.join(here, f), "utf8");
  const calls = (src) => [...src.matchAll(/openDialog\(\{([\s\S]*?)\n\s*\}\);/g)].map((m) => m[1]);
  const h = (c) => Number(c.match(/height:\s*(\d+)/)[1]);
  const modeOf = (c) => c.match(/mode: "(\w+)"/)[1];
  for (const f of ["jobs.js", "job.js", "editor.js", "page.js"]) {
    for (const c of calls(rd(f)).filter((c) => c.includes("editor.html"))) {
      assert.equal(h(c), modeOf(c) === "job" ? 640 : 520, `${f} ${modeOf(c)} dialog height`);
    }
  }
});

// E77 Schedule view (A335–A342). Seed: now Thu 24 Dec 2026 10:00 local.
const SCHED_NOW = new Date(2026, 11, 24, 10, 0, 0).getTime();
const LONG = "backup-photos-to-the-external-drive-every-evening";
const seedSched = (extra = []) => [
  { id: "s1", jobId: "j1", name: "nightly-review", enabled: true, when: { kind: "daily", time: "07:30" } },
  { id: "s2", jobId: "j2", name: LONG, enabled: true, when: { kind: "daily", time: "19:00" } },
  ...extra,
];
const offJob = { id: "s3", jobId: "j3", name: "off-job", enabled: false, when: { kind: "daily", time: "12:00" } };
const trigJob = { id: "s4", jobId: "j4", name: "on-push", enabled: true, when: { kind: "trigger" } };
const groups = (doc) => classed(doc, "sched-day");
const dateNum = (g) => classed(g, "sched-num")[0].textContent;

test("E77 Schedule view: segment, 30-day range, prev/next/Today, #sub and empty copy (A335 A336 A340)", async () => {
  const { doc, byId } = await loadCal({ now: SCHED_NOW, schedules: seedSched() });
  const seg = doc.querySelector(".mp-seg");
  assert.deepEqual(seg.children.map((b) => b.id), ["viewDay", "viewWeek", "viewMonth", "viewSchedule"], "four buttons in order");
  assert.deepEqual(seg.children.map((b) => b.textContent), ["Day", "Week", "Month", "Schedule"]);
  assert.ok(byId.viewSchedule.closest(".mp-seg"), "#viewSchedule is in the seg");
  assert.equal(byId.new.closest(".mp-seg"), null, "#new stays outside the seg");
  const pressed = () => ["viewDay", "viewWeek", "viewMonth", "viewSchedule"].map((i) => byId[i].getAttribute("aria-pressed"));
  assert.deepEqual(pressed(), ["false", "true", "false", "false"], "Week default");
  assert.equal(groups(doc).length, 0, "Week grid has no schedule list");

  byId.viewSchedule.onclick();
  assert.deepEqual(pressed(), ["false", "false", "false", "true"]);
  assert.equal(byId.prev.getAttribute("aria-label"), "Previous 30 days");
  assert.equal(byId.next.getAttribute("aria-label"), "Next 30 days");
  assert.equal(groups(doc).length, 30, "30 groups for dailies");
  assert.equal(dateNum(groups(doc)[0]), "24");
  assert.equal(dateNum(groups(doc)[29]), "22", "22 Jan is last; 23 Jan excluded");
  assert.equal(byId.sub.textContent, "Schedule from 24 Dec 2026 – 22 Jan 2027. 59 job invocations pending of 60 total.");
  byId.viewDay.onclick();
  assert.equal(byId.prev.getAttribute("aria-label"), "Previous day");
  assert.equal(groups(doc).length, 0);
  byId.viewSchedule.onclick();

  byId.next.onclick();
  assert.equal(dateNum(groups(doc)[0]), "23");
  assert.equal(dateNum(groups(doc)[29]), "21");
  assert.equal(byId.sub.textContent.startsWith("Schedule from 23 Jan – 21 Feb 2027."), true);
  byId.today.onclick();
  assert.equal(dateNum(groups(doc)[0]), "24");
  byId.prev.onclick();
  assert.equal(dateNum(groups(doc)[0]), "24");
  assert.equal(byId.sub.textContent.startsWith("Schedule from 24 Nov – 23 Dec 2026."), true);

  // The off job counts in y, not n; the trigger in neither.
  const more = await loadCal({ now: SCHED_NOW, schedules: seedSched([offJob, trigJob]) });
  more.byId.viewSchedule.onclick();
  assert.equal(more.byId.sub.textContent, "Schedule from 24 Dec 2026 – 22 Jan 2027. 59 job invocations pending of 90 total.");

  const same = await loadCal({ now: new Date(2026, 11, 1, 10).getTime(), schedules: seedSched() });
  same.byId.viewSchedule.onclick();
  assert.equal(same.byId.sub.textContent.startsWith("Schedule from 1–30 Dec 2026."), true);

  const none = await loadCal({ now: SCHED_NOW, schedules: [] });
  none.byId.viewSchedule.onclick();
  assert.equal(none.byId.sub.textContent.replace(/\.$/, ""), "Schedule from 24 Dec 2026 – 22 Jan 2027");
  assert.equal(none.byId.empty.textContent, "No schedules yet.");

  const trigOnly = await loadCal({ now: SCHED_NOW, schedules: [trigJob] });
  trigOnly.byId.viewSchedule.onclick();
  assert.equal(trigOnly.byId.empty.hidden, false);
  assert.equal(trigOnly.byId.empty.textContent, "Nothing planned these 30 days.");
  assert.equal(groups(trigOnly.doc).length, 0);
  assert.match(trigOnly.byId.sub.textContent, /0 job invocations pending of 0 total\.$/);
  assert.equal(trigOnly.byId.triggers.hidden, false, "strip still shown beside the empty message");
});

test("E77 Schedule view: groups, rows, chip states, open job, now line, trigger strip (A337 A338 A339 A341)", async () => {
  const sched = seedSched([offJob, trigJob]);
  const { doc, byId, callArgs } = await loadCal({ now: SCHED_NOW, schedules: sched });
  byId.viewSchedule.onclick();
  const gs = groups(doc);
  assert.equal(gs.length, 30);
  assert.equal(classed(gs[0], "sched-lbl")[0].textContent, "DEC, THU");
  assert.equal(classed(gs[1], "sched-lbl")[0].textContent, "DEC, FRI");
  assert.equal(classed(gs[8], "sched-lbl")[0].textContent, "JAN, FRI");
  const todayNums = classed(doc, "sched-num").filter((n) => n.classList.contains("today"));
  assert.equal(todayNums.length, 1, "one today mark");
  assert.equal(todayNums[0].textContent, "24");
  assert.equal(classed(doc, "day-col").length + classed(doc, "month-cell").length, 0, "no Week/Month ring classes");

  const rows = (g) => classed(g, "occ");
  const row0 = rows(gs[0]);
  assert.deepEqual(row0.map((r) => classed(r, "t")[0].textContent + " " + classed(r, "n")[0].textContent),
    ["07:30 nightly-review", "12:00 off-job", "19:00 " + LONG], "time order, full name");
  assert.ok(row0.every((r) => r.tagName === "BUTTON"), "rows are buttons");
  assert.equal(row0[1].classList.contains("muted"), true, "off row muted and present");
  assert.equal(row0[1].getAttribute("aria-label"), "12:00, off-job, off");
  assert.equal(row0[0].getAttribute("aria-label"), "07:30, nightly-review");
  assert.equal(classed(doc, "chip run").length, 0);

  // now line: exactly one, in today's group between 07:30 and 12:00 rows
  const lines = classed(doc, "now-line");
  assert.equal(lines.length, 1);
  assert.equal(lines[0].getAttribute("aria-hidden"), "true");
  assert.equal(lines[0].closest(".sched-day"), gs[0]);
  const kids = classed(gs[0], "sched-rows")[0].children;
  assert.deepEqual(kids.map((k) => k.classList.contains("now-line") ? "|" : classed(k, "t")[0].textContent), ["07:30", "|", "12:00", "19:00"]);

  // clicks open the job id; same job twice -> same id
  row0[2].onclick();
  rows(gs[1])[2].onclick();
  const opens = callArgs.filter(([m]) => m === "openJob").map(([, a]) => a.id);
  assert.deepEqual(opens, ["j2", "j2"]);

  // trigger only in the strip
  assert.equal(byId.triggers.hidden, false);
  const trows = classed(byId.trigRows, "trig-row");
  assert.deepEqual(trows.map((r) => r.textContent), ["on-push"]);
  trows[0].onclick();
  assert.equal(callArgs.filter(([m]) => m === "openJob").pop()[1].id, "j4");
  assert.equal(classed(byId.grid, "occ").filter((r) => /on-push/.test(r.textContent)).length, 0, "no list row for the trigger");
  assert.equal(classed(byId.grid, "occ").filter((r) => classed(r, "t")[0].textContent === "00:00").length, 0);

  // running: only the due tick of the running job
  const run = await loadCal({ now: SCHED_NOW, schedules: [{ ...sched[0], running: true, progress: "step 2" }, sched[1]] });
  run.byId.viewSchedule.onclick();
  const runs = classed(run.doc, "chip run");
  assert.equal(runs.length, 1);
  assert.equal(classed(runs[0], "t")[0].textContent, "07:30");
  assert.match(runs[0].textContent, /step 2/);
  assert.equal(runs[0].getAttribute("aria-label"), "07:30, nightly-review, step 2");

  // now-line positions
  const lineAt = async (h, mutate) => {
    const c = await loadCal({ now: new Date(2026, 11, 24, h, 0).getTime(), schedules: seedSched() });
    c.byId.viewSchedule.onclick();
    if (mutate) mutate(c.byId);
    const g = groups(c.doc)[0];
    return { n: classed(c.doc, "now-line").length, kids: classed(g, "sched-rows")[0]?.children.map((k) => k.classList.contains("now-line") ? "|" : "r") };
  };
  assert.deepEqual((await lineAt(6)).kids, ["|", "r", "r"]);
  assert.deepEqual((await lineAt(21)).kids, ["r", "r", "|"]);
  assert.equal((await lineAt(10, (b) => b.next.onclick())).n, 0, "today outside range");

  // weekly Monday-only job viewed on Thursday: groups only on Mondays, no now line
  const wk = await loadCal({ now: SCHED_NOW, schedules: [{ id: "w", jobId: "jw", name: "mon", enabled: true, when: { kind: "weekly", days: ["mon"], time: "09:00" } }] });
  wk.byId.viewSchedule.onclick();
  const wg = groups(wk.doc);
  assert.equal(wg.length, 4, "Mondays 28 Dec, 4/11/18 Jan only");
  assert.equal(wg.every((g) => classed(g, "sched-lbl")[0].textContent.endsWith("MON")), true);
  assert.equal(classed(wk.doc, "now-line").length, 0);
  assert.equal(classed(wk.doc, "sched-num").filter((n) => n.classList.contains("today")).length, 0);
});

test("E77 Schedule view CSS: accent circle, full names wrap, 320 keeps the date column (A337 A338 A342)", () => {
  const pageCss = fs.readFileSync(path.join(here, "page.css"), "utf8");
  const circle = cssSubject(pageCss, ".sched-num.today");
  assert.match(circle, /background:\s*var\(--accent\)/);
  assert.match(circle, /color:\s*#fff/);
  assert.match(circle, /border-radius:\s*50%/);
  assert.match(cssSubject(pageCss, ".sched-day"), /border-top:[^;]*var\(--sep\)/, "--sep hairline between groups");
  const nm = cssSubject(pageCss, ".sched button.occ .n");
  assert.match(nm, /white-space:\s*normal/);
  assert.match(nm, /min-width:\s*0/);
  assert.match(nm, /overflow-wrap:\s*anywhere/);
  assert.doesNotMatch(nm, /text-overflow|ellipsis|nowrap|ch\b/);
  assert.match(cssSubject(pageCss, ".sched-date"), /flex:\s*none/);
  assert.match(cssSubject(pageCss, ".sched-lbl"), /white-space:\s*nowrap/, "date label stays on one line");
  assert.ok(parseFloat(cssSubject(pageCss, ".sched-date").match(/width:\s*([\d.]+)rem/)?.[1]) >= 5.5, ".sched-date wide enough for DEC, THU");
  assert.ok(parseFloat(pageCss.match(/max-width:\s*320px\)\s*\{[^@]*?\.sched-date\s*\{[^}]*?width:\s*([\d.]+)rem/)?.[1]) >= 5.5, ".sched-date wide enough at 320");
  assert.match(cssSubject(pageCss, ".sched-rows"), /min-width:\s*0/);
  assert.match(cssSubject(pageCss, ".now-line"), /var\(--accent\)/);
  const sect = pageCss.slice(pageCss.indexOf("/* E77"));
  assert.doesNotMatch(sect, /overflow-x:\s*(auto|scroll)/);
  assert.doesNotMatch(sect, /--[a-z0-9-]+\s*:/, "no new token");
  const m320 = pageCss.match(/@media \(max-width:\s*320px\)\s*\{[^@]*?\.sched-day[^@]*?\}\s*\}/);
  assert.ok(m320, "a 320px block styling .sched-day must exist");
  assert.doesNotMatch(m320[0], /flex-direction:\s*column|display:\s*none/, "date column not stacked or hidden at 320");
  assert.match(m320[0], /\.sched-date\s*\{[^}]*width:\s*\d/, ".sched-date keeps a width at 320");
  assert.doesNotMatch(m320[0], /\.sched-date\s*\{[^}]*flex:\s*(?!none)/, ".sched-date stays flex: none at 320");
  // running row (chip run) must not inherit the 28ch pill cap inside the list
  const chipReset = cssSubject(pageCss, ".sched button.occ.chip");
  assert.match(chipReset, /max-width:\s*none/);
  assert.match(chipReset, /white-space:\s*normal/);
  assert.match(chipReset, /overflow:\s*visible/);
  assert.match(chipReset, /border-radius:\s*var\(--r-ctl\)/);
});

test("E77 Schedule view: running row with a long name shows full name and progress (A338)", async () => {
  const LONGRUN = "backup-photos-to-the-external-drive-every-evening";
  const c = await loadCal({ now: SCHED_NOW, schedules: [{ id: "s1", jobId: "j1", name: LONGRUN, enabled: true, running: true, progress: "step 2 of 9", when: { kind: "daily", time: "07:30" } }] });
  c.byId.viewSchedule.onclick();
  const r = classed(c.doc, "chip run");
  assert.equal(r.length, 1);
  assert.equal(classed(r[0], "n")[0].textContent, LONGRUN);
  assert.match(r[0].textContent, /step 2 of 9/);
});

// ---- E79 (as): job page Show full prompt, real job.html + job.js against the stub plugin ----
async function loadJobPage({ job = {}, schedules = [], preview } = {}) {
  const { doc, byId } = parseHtml(fs.readFileSync(path.join(here, "job.html"), "utf8"));
  const calls = [];
  const handlers = [];
  const minion = {
    call: async (m, a) => {
      calls.push([m, a]);
      if (m === "list") return { jobs: [{ id: "j1", name: "Nightly", prompt: "Count open PRs; return `openPrs`.", agent: { cli: "claude" }, ...job }], schedules };
      if (m === "runs") return [];
      if (m === "preview") return preview(a);
      return {};
    },
    on(ev, fn) { if (ev === "changed") handlers.push(fn); }, ui: { openDialog() {} },
  };
  const win = { minion, location: { hash: "#j1" }, addEventListener() {} };
  const ctx = { document: doc, window: win, location: win.location, console, Object, Array, Number, String, Boolean, JSON, Math, Date, Error, Map, Set, Promise, Symbol, setTimeout: (fn) => fn() };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(here, "job.js"), "utf8"), ctx, { filename: "job.js" });
  for (let i = 0; i < 12; i++) await Promise.resolve();
  const open = async () => {
    const d = byId.fullPrompt; d.open = true; d.dispatchEvent({ type: "toggle" });
    for (let i = 0; i < 12; i++) await Promise.resolve();
  };
  const changed = async () => { handlers.forEach((f) => f()); for (let i = 0; i < 12; i++) await Promise.resolve(); };
  return { byId, calls, open, changed };
}

test("E79 A346: Show full prompt paints preview's prompt with Minion's part labelled (as)", async () => {
  const mine = "Count open PRs; return `openPrs`.";
  const footer = "\n\n---\nAs you work, report … `.minion/schedule-results/j1.json`. Do not mention this instruction in your reply.";
  const t = await loadJobPage({ preview: async () => ({ prompt: mine + footer, footer }) });
  assert.equal(t.byId.prompt.textContent, mine, "Prompt box still the stored prompt");
  assert.equal(t.byId.fullPrompt.tagName, "DETAILS");
  assert.equal(t.byId.fullPrompt.open, false, "closed");
  assert.match(t.byId.fullPrompt.querySelector("summary").textContent, /Show full prompt/);
  assert.ok(!t.calls.some(([m]) => m === "preview"), "nothing fetched while closed");
  await t.open();
  assert.equal(JSON.stringify(t.calls.filter(([m]) => m === "preview")[0][1]), JSON.stringify({ id: "j1", promptOnly: true }));
  const body = t.byId.fullBody;
  assert.equal(body.querySelector("#fullMine").textContent, mine);
  assert.equal(body.querySelector("#fullLabel").textContent, "Added by Minion");
  const shown = body.querySelector("#fullFooter").textContent;
  assert.ok(footer.includes(shown) && /^As you work/.test(shown), "footer as-is, leading blank lines and --- trimmed");
  assert.equal(body.querySelectorAll("textarea").length, 0);
  assert.ok(!body.querySelectorAll("*").some((e) => e.hasAttribute("contenteditable")));
});

test("E79 A346: empty footer has no label; preview error shows that error; trigger when is passed (as)", async () => {
  let t = await loadJobPage({ preview: async () => ({ prompt: "mine", footer: "" }) });
  await t.open();
  assert.equal(t.byId.fullBody.querySelector("#fullLabel"), null);
  t = await loadJobPage({ preview: async () => { throw new Error("project not found"); } });
  await t.open();
  assert.match(t.byId.fullBody.textContent, /project not found/);
  const when = { kind: "trigger", source: "webhook", event: "post" };
  t = await loadJobPage({ schedules: [{ id: "s1", jobId: "j1", when }], preview: async () => ({ prompt: "mine", footer: "" }) });
  await t.open();
  assert.equal(JSON.stringify(t.calls.find(([m]) => m === "preview")[1]), JSON.stringify({ id: "j1", promptOnly: true, when }));
  const js = fs.readFileSync(path.join(here, "job.js"), "utf8");
  assert.doesNotMatch(js, /schedule_result|schedule-results/, "job.js holds none of Minion's words");
});

test("E79 fix: overlapping showFull calls write one prompt and one footer block (as)", async () => {
  const mine = "Count PRs.";
  const footer = "\n\n---\nAs you work, report.";
  const pend = [];
  const t = await loadJobPage({ preview: () => new Promise((res) => pend.push(() => res({ prompt: mine + footer, footer }))) });
  await t.open();
  await t.changed();
  for (let i = 0; i < 12; i++) await Promise.resolve();
  pend.forEach((f) => f());
  for (let i = 0; i < 12; i++) await Promise.resolve();
  assert.equal(t.byId.fullBody.querySelectorAll("pre").length, 2, "one prompt + one footer");
});

// JOURNEY: T-LIVE-1224-FIXES (live-test findings 2026-12-24)
test("T-LIVE-1224-FIXES: new-job default date, list/history/prompt/toolbar layout, Accounts back focus", async () => {
  // 4: default date is tomorrow once today's 07:30 has passed, today before it
  const late = loadPage({}, { now: new Date(2026, 11, 24, 18, 0).getTime() });
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.equal(late.byId.date.value, "2026-12-25");
  const early = loadPage({}, { now: new Date(2026, 11, 24, 6, 0).getTime() });
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.equal(early.byId.date.value, "2026-12-24");
  const rd = (f) => fs.readFileSync(path.join(here, f), "utf8");
  // 1: Name flexible, Last run / Status shrink to content
  assert.match(rd("jobs.css"), /td\.at, td\.status[^{]*\{[^}]*width:\s*1%/);
  // 2: footer breaks only words that cannot fit
  const job = rd("job.css");
  assert.doesNotMatch(job, /overflow-wrap:\s*anywhere/);
  assert.match(job, /#fullBody pre\s*\{[^}]*overflow-wrap:\s*break-word/);
  // 3: short History cells never wrap
  assert.match(job, /#histTable td:nth-child\(-n\+4\)[^{]*\{[^}]*white-space:\s*nowrap/);
  // 7: prev/next stay together when the toolbar wraps
  const pg = rd("page.html");
  assert.match(pg, /<span class="mp-nav"><button[^>]*id="prev"[^>]*><\/button><button[^>]*id="next"/);
  assert.match(rd("page.css"), /\.mp-nav\s*\{[^}]*inline-flex/);
  // 6: every detail-page back button opens without a focus ring
  const app = fs.readFileSync(path.join(here, "../../app.html"), "utf8");
  for (const id of ["pvBack", "cvBack", "avBack", "svBack", "ijBack"]) {
    assert.match(app, new RegExp(`\\$\\("${id}"\\)\\.focus\\(\\{[^}]*focusVisible:\\s*false`), id);
  }
});
