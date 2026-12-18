// A243–A244: glance week bar is % left only; dashboard split and Grok/Bot meters stay.
// NO-FOLD: extract winBar and describe from glance.html; no Electron.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(here, "glance.html"), "utf8");

function extractFn(src, name) {
  const start = src.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`missing function ${name}`);
  const open = src.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error(`unclosed function ${name}`);
}

function extractConst(src, name) {
  const start = src.indexOf(`const ${name} =`);
  if (start < 0) return null;
  const end = src.indexOf(";", start);
  return src.slice(start, end + 1);
}

function extractArrow(src, name) {
  const start = src.indexOf(`const ${name} =`);
  if (start < 0) throw new Error(`missing const ${name}`);
  const open = src.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error(`unclosed const ${name}`);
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
  };
  return n;
}

function cls(n, c) {
  return String(n.className || "").split(/\s+/).includes(c);
}

function walk(n, acc = []) {
  acc.push(n);
  for (const c of n.children || []) walk(c, acc);
  return acc;
}

function visible(n) {
  if (!n) return "";
  if (n.tag === "#text") return n.textContent;
  return (n.children || []).map(visible).filter((t) => t !== "").join(" ");
}

const el = (tag, clsName, text) => {
  const e = node(tag);
  if (clsName) e.className = clsName;
  if (text !== undefined) e.textContent = text;
  return e;
};

function painter() {
  const bits = [];
  for (const name of ["pctWords", "partCaption", "partAria", "LABEL"]) {
    const s = extractConst(html, name);
    if (s) bits.push(s);
  }
  for (const name of ["partList", "partSegs", "winBar", "describe"]) bits.push(extractFn(html, name));
  const document = {
    createElement: (tag) => node(tag),
    createElementNS: (_ns, tag) => node(tag),
  };
  return new Function(
    "el", "document", "glyph", "hm",
    `${bits.join("\n")}\nreturn { winBar, describe };`,
  )(el, document, () => el("svg", "lu"), () => "");
}

const USED = /Chat \d+% used|Build \d+% used|Other \d+% used/;

function windowOf(left, level) {
  return { key: "included", left, level, parts: { chat: 70, build: 4, other: 2 } };
}

function productSegs(bar) {
  return walk(bar).filter((n) => n.tag === "u" && ["c", "b", "o"].includes(n.className));
}

test("A243: glance week bar is one % left fill; no Chat/Build/Other segments", () => {
  const { winBar, describe } = painter();
  const cases = [
    { left: 24, level: "warn", phrase: /getting low/ },
    { left: 6, level: "bad", phrase: /, low/ },
  ];
  for (const { left, level, phrase } of cases) {
    const w = windowOf(left, level);
    const [bar, pct] = winBar(w, "Grok");
    const fills = walk(bar).filter((n) => n.tag === "i");
    assert.equal(fills.length, 1, "one fill");
    assert.equal(fills[0].style.width, left + "%");
    assert.ok(walk(bar).some((n) => n.tag === "b"), "warn tick");
    assert.equal(productSegs(bar).length, 0, "no <u class=c|b|o>");
    assert.ok(cls(bar, "bar") && cls(bar, level), bar.className);
    assert.equal(walk(bar).some((n) => cls(n, "parts")) || walk(pct).some((n) => cls(n, "parts")), false, "no .parts caption");
    const aria = bar.attrs["aria-label"] || "";
    assert.match(aria, /% left/);
    assert.match(aria, phrase);
    assert.doesNotMatch(aria, USED);
    assert.doesNotMatch(visible(pct), /Chat|Build|Other/);
    assert.match(visible(pct), /Grok/);
    assert.match(visible(pct), new RegExp(left + "%"));
    assert.ok(walk(pct).some((n) => n.tag === "svg"), "warn/bad glyph");
    const said = describe({ name: "Grok", state: "ok", active: false, windows: [w] });
    assert.match(said, /% left/);
    assert.match(said, phrase);
    assert.doesNotMatch(said, USED);
  }
});

test("A244: dashboard split, parseGrok parts, and Grok/Bot meters stay", () => {
  const app = fs.readFileSync(path.join(here, "app.html"), "utf8");
  const parse = fs.readFileSync(path.join(here, "usage/parse.mjs"), "utf8");
  const card = fs.readFileSync(path.join(here, "card.html"), "utf8");
  const tileBars = extractArrow(app, "tileBars");
  assert.match(tileBars, /partSegs\(bar, w\)/);
  assert.match(tileBars, /partAria\(w\)/);
  assert.match(app, /if \(x\.parts\) row\.append\(el\("div", "parts", partCaption\(x\)\)\)/);
  assert.match(app, /if \(w\.parts\) t\.append\(el\("div", "parts", partCaption\(w\)\)\)/);
  const grok = parse.slice(parse.indexOf("export function parseGrok"), parse.indexOf("export function parseGemini"));
  assert.match(grok, /parts: split/);
  assert.match(html, /included: \["week", "Grok"\], bot: \["week", "Grok Bot"\]/);
  const show = extractFn(card, "show");
  assert.doesNotMatch(show, /segBar\s*\(/);
  assert.doesNotMatch(show, /partCaption\s*\(/);
});
