// A233–A234: Grok hover week is graphs only; glance/dashboard split stays.
// NO-FOLD: extract show() window-block painter from card.html; no Electron.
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

function grokCard() {
  const now = Date.parse("2026-12-17T12:00:00Z");
  const from = now - 5 * H, to = now + 2.5 * H;
  const win = (left) => ({
    from, to, now, cls: "week",
    segs: [[[from + H, left + 2], [now, left]]],
    resets: [], weekAt: null, fullAt: null, expiresAt: null, pace: [], refills: [],
  });
  return {
    id: "grok", name: "Grok", icon: "", active: false, now, extras: [],
    windows: [
      { key: "included", left: 96, level: "ok", parts: { chat: 4, build: 53, other: 14 } },
      { key: "bot", left: 80, level: "ok" },
    ],
    spark: { windows: { included: win(96), bot: win(80) } },
  };
}

test("A233: grouped Grok week with parts is header + sparkline + axis; no remaining bar", () => {
  const { show, root } = painter();
  show(grokCard());
  const week = walk(root).find((n) => cls(n, "cw"));
  assert.ok(week, "week .cw block");
  assert.equal(walk(week).filter((n) => cls(n, "sbar")).length, 0, "no .sbar");
  assert.equal(walk(week).filter((n) => cls(n, "parts")).length, 0, "no .parts caption");
  const r1 = walk(week).find((n) => cls(n, "r1"));
  assert.match(visible(r1), /Grok 96% · Grok Bot 80%/);
  const svg = walk(week).find((n) => n.tag === "svg" && cls(n, "spark"));
  assert.ok(svg, "spark() still runs");
  assert.ok(walk(week).some((n) => cls(n, "axis")), "time axis");
});

test("A234: glance partSegs, dashboard partCaption, parseGrok parts stay", () => {
  const glance = fs.readFileSync(path.join(here, "glance.html"), "utf8");
  const app = fs.readFileSync(path.join(here, "app.html"), "utf8");
  const parse = fs.readFileSync(path.join(here, "usage/parse.mjs"), "utf8");
  assert.match(glance, /partSegs\(/);
  assert.match(app, /if \(x\.parts\) row\.append\(el\("div", "parts", partCaption\(x\)\)\)/);
  const grok = parse.slice(parse.indexOf("export function parseGrok"), parse.indexOf("export function parseGemini"));
  assert.match(grok, /parts: split/);
});
