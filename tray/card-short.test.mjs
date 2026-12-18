// A235: week-only last 5 h uses week 0–100% y, H=30, and LV bands.
// NO-FOLD: extract show() last-5-h painter from card.html; no Electron.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(here, "card.html"), "utf8");
const H = 3_600_000;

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

function extractConst(name) {
  const start = html.indexOf(`const ${name} =`);
  if (start < 0) return null;
  const end = html.indexOf(";", start);
  return html.slice(start, end + 1);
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

function svgEl(tag, attrs = {}) {
  const e = node(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

const pad = (n) => String(n).padStart(2, "0");
const hm = (ms) => { const d = new Date(ms); return pad(d.getHours()) + ":" + pad(d.getMinutes()); };
const hoursOf = (ms) => String(Math.round(ms / 360000) / 10).replace(/\.0$/, "");
const LABEL = (key) => key === "bot" ? "Grok Bot" : key === "included" ? "week" : key.replace(/^week /, "week · ");
const GROUP = { included: ["week", "Grok"], bot: ["week", "Grok Bot"] };
const WIN = (clsName) => "var(--win-" + (clsName === "week" ? "week" : "short") + ")";
const OPA = [1, 0.45];
const glyph = () => el("svg", "lu");
const when = (ms, now) => hm(ms);
const inSpan = () => "1 h";

function painter() {
  const root = node("div");
  const document = {
    createElement: (tag) => node(tag),
    createElementNS: (_ns, tag) => node(tag),
    importNode: (n) => n,
  };
  const bits = ["blocksOf", "futureOf", "spark", "axisOf", "pct", "partList", "partSegs", "segBar"]
    .filter((name) => html.includes(`function ${name}(`))
    .map(extractFn);
  for (const name of ["pctWords", "partCaption", "partAria"]) {
    const s = extractConst(name);
    if (s) bits.unshift(s);
  }
  return new Function(
    "el", "svgEl", "LABEL", "GROUP", "WIN", "hm", "hoursOf", "OPA", "root", "document", "window", "glyph", "when", "inSpan",
    `let LV = { warn: 20, bad: 10 }; let LAST = null;
     class DOMParser { parseFromString() { return { documentElement: { nodeName: "x" } }; } }
     ${bits.join("\n")}
     ${extractFn("show")}
     return { show, root };`,
  )(el, svgEl, LABEL, GROUP, WIN, hm, hoursOf, OPA, root, document, { card: { signIn() {} } }, glyph, when, inSpan);
}

function dPoints(d) {
  return [...String(d || "").matchAll(/[ML]\s*([\d.-]+)\s+([\d.-]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
}

function shortBlock(root) {
  return walk(root).find((n) => cls(n, "cw") && cls(n, "first"));
}

function grokShort(rise) {
  const now = Date.parse("2026-12-17T12:00:00Z");
  const from = now - 5 * H;
  return {
    id: "grok", name: "Grok", icon: "", active: false, now,
    windows: [],
    spark: {
      short: {
        from, to: now,
        points: [[from, 19], [now, 21]],
        rise,
      },
    },
  };
}

test("A235: last 5 h uses week 0–100% y, H=30, LV bands; header has no remaining %", () => {
  const { show, root } = painter();
  show(grokShort(2));
  const b = shortBlock(root);
  assert.ok(b, "last-5-h .cw.first");
  const r1 = walk(b).find((n) => cls(n, "r1"));
  const k = walk(r1).find((n) => cls(n, "k"));
  assert.equal(k && k.textContent, "last 5 h");
  assert.doesNotMatch(visible(r1), /\d+\s*%/, "no remaining % on last 5 h");
  const svg = walk(b).find((n) => n.tag === "svg");
  assert.ok(svg, "last-5-h svg");
  const vb = String(svg.attrs.viewBox || "").trim().split(/\s+/);
  assert.equal(Number(vb[3]), 30, "viewBox H === 30");
  const plotH = 30;
  const y = (v) => plotH - (v / 100) * plotH;
  const warn = walk(svg).find((n) => n.tag === "rect" && n.attrs.fill === "var(--band-warn)");
  const bad = walk(svg).find((n) => n.tag === "rect" && n.attrs.fill === "var(--band-bad)");
  assert.ok(warn, "--band-warn");
  assert.ok(bad, "--band-bad");
  assert.equal(Number(warn.attrs.y), y(20));
  assert.equal(Number(warn.attrs.height), y(10) - y(20));
  assert.equal(Number(bad.attrs.y), y(10));
  assert.equal(Number(bad.attrs.height), plotH - y(10));
  const path = walk(svg).find((n) => n.tag === "path");
  const pts = dPoints(path && path.attrs.d);
  assert.equal(pts.length, 2);
  const lefts = [81, 79];
  pts.forEach(([ , py], i) => {
    assert.ok(Math.abs(py - y(lefts[i])) < 0.15, `y is 0–100% left, not span zoom (got ${py}, want ${y(lefts[i])})`);
  });
  const aria = String(svg.attrs["aria-label"] || "");
  assert.match(aria, /no 5-hour limit/i);
  assert.doesNotMatch(aria, /zoomed/i);
  const ax = walk(b).find((n) => cls(n, "axis"));
  assert.match(visible(ax), /5 h ago/);
  assert.match(visible(ax), /now/);

  show(grokShort(0));
  const none = shortBlock(root);
  const nr1 = walk(none).find((n) => cls(n, "r1"));
  assert.equal(walk(nr1).find((n) => cls(n, "k")).textContent, "last 5 h");
  assert.match(visible(nr1), /\bnone\b/);
  assert.doesNotMatch(visible(nr1), /\d+\s*%/);

  const shortCss = html.match(/\.spark\.short\s*\{([^}]*)\}/);
  if (shortCss) assert.match(shortCss[1], /height:\s*30px/, ".spark.short is 30px");
  else assert.match(html, /\.spark\s*\{[^}]*height:\s*30px/, ".spark.short gone; .spark is 30px");
});
