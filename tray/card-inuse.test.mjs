// A245–A246: extras .xh is "In use on this Mac" on darwin, "In use on this computer" otherwise.
// NO-FOLD: extract show() extras heading from card.html; no Electron.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(here, "card.html"), "utf8");
const preload = fs.readFileSync(path.join(here, "card-preload.cjs"), "utf8");

function extractFn(name) {
  const start = html.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`missing function ${name}`);
  const open = html.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < html.length; i++) {
    if (html[i] === "{") depth++;
    else if (html[i] === "}") {
      depth--;
      if (depth === 0) return html.slice(start, i + 1);
    }
  }
  throw new Error(`unclosed function ${name}`);
}

function node(tag) {
  const n = {
    tag: String(tag).toLowerCase(),
    nodeName: String(tag),
    className: "",
    children: [],
    attrs: {},
    style: {},
    get textContent() {
      if (n.tag === "#text") return n.text || "";
      return n.children.map((c) => c.textContent).join("");
    },
    set textContent(v) {
      n.children = [{ tag: "#text", text: String(v), children: [], get textContent() { return this.text; } }];
    },
    setAttribute(k, v) {
      n.attrs[k] = String(v);
      if (k === "class") n.className = String(v);
    },
    append(...kids) {
      for (const k of kids) {
        if (k == null) continue;
        n.children.push(typeof k === "object" ? k : { tag: "#text", text: String(k), children: [], get textContent() { return this.text; } });
      }
      return n;
    },
    prepend(...kids) {
      const items = kids.map((k) => typeof k === "object" ? k : { tag: "#text", text: String(k), children: [], get textContent() { return this.text; } });
      n.children.unshift(...items);
      return n;
    },
    replaceChildren(...kids) {
      n.children = [];
      return n.append(...kids);
    },
    querySelector(sel) {
      return walk(n).find((x) => match(x, sel)) || null;
    },
    addEventListener() {},
  };
  return n;
}

function match(n, sel) {
  if (sel.startsWith(".")) return sel.slice(1).split(".").every((c) => cls(n, c));
  return n.tag === sel.toLowerCase();
}

function cls(n, c) {
  return String(n.className || "").split(/\s+/).includes(c);
}

function walk(n, acc = []) {
  acc.push(n);
  for (const c of n.children || []) walk(c, acc);
  return acc;
}

const el = (tag, clsName, text) => {
  const e = node(tag);
  if (clsName) e.className = clsName;
  if (text !== undefined) e.textContent = text;
  return e;
};

function painter(platform) {
  const root = node("div");
  const document = {
    createElement: (tag) => node(tag),
    createElementNS: (_ns, tag) => node(tag),
    importNode: (n) => n,
  };
  const window = { card: { platform, signIn() {}, openPlugin() {}, pointer() {} } };
  return new Function(
    "el", "root", "document", "window", "glyph",
    `let LV = { warn: 20, bad: 10 }; let LAST = null;
     class DOMParser { parseFromString() { return { documentElement: { nodeName: "x" } }; } }
     const blocksOf = () => [];
     ${extractFn("show")}
     return { show, root };`,
  )(el, root, document, window, () => el("svg", "lu"));
}

function section(label) {
  return {
    plugin: "activity",
    heading: "From payload",
    title: "On this Mac",
    label: "On this Mac",
    rows: [{ label, status: "idle", icon: "" }],
  };
}

// extras omitted when called with no args (missing). Pass [] or a section list to set it.
function card(extras) {
  const c = {
    id: "acct", name: "Acct", icon: "", active: false,
    now: Date.parse("2026-12-18T12:00:00Z"),
    windows: [],
    heading: "From payload",
    title: "On this Mac",
    xh: "On this Mac",
  };
  if (arguments.length) c.extras = extras;
  return c;
}

function headings(root) {
  return walk(root).filter((n) => cls(n, "xh")).map((n) => n.textContent);
}

function sections(root) {
  return walk(root).filter((n) => cls(n, "xs"));
}

const MAC = "In use on this Mac";
const COMPUTER = "In use on this computer";

test("A245: darwin extras heading is In use on this Mac", () => {
  const drawn = painter("darwin");
  drawn.show(card([section("one"), section("two")]));
  assert.deepEqual(headings(drawn.root), [MAC, MAC]);
  assert.equal(sections(drawn.root).length, 2);

  for (const [name, payload] of [["extras missing", card()], ["extras []", card([])]]) {
    const painted = painter("darwin");
    painted.show(payload);
    assert.deepEqual(headings(painted.root), [], name);
    assert.equal(sections(painted.root).length, 0, name);
  }
});

test("A246: other platforms say In use on this computer from window.card.platform", () => {
  for (const platform of ["win32", "linux", "freebsd"]) {
    const { show, root } = painter(platform);
    show(card([section("one"), section("two")]));
    assert.deepEqual(headings(root), [COMPUTER, COMPUTER], platform);
  }

  const showSrc = extractFn("show");
  assert.equal(showSrc.includes("navigator.platform"), false);
  const xhLine = showSrc.split("\n").find((l) => l.includes("el(") && l.includes('"xh"'));
  assert.ok(xhLine, "show() appends .xh");
  assert.match(xhLine, /window\.card\.platform\s*===\s*"darwin"\s*\?\s*"In use on this Mac"\s*:\s*"In use on this computer"/);
  assert.doesNotMatch(xhLine, /\b(?:c|x|payload)\s*[.\[]/);
  assert.match(preload, /exposeInMainWorld\(\s*"card"\s*,/);
  assert.match(preload, /platform\s*:\s*process\.platform\b/);
});
