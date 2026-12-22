// A230–A232: hover-card spark() joins sampling holes with a slightly dotted inferred path.
// NO-FOLD: extract spark() from card.html; no Electron.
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

function svgEl(tag, attrs = {}) {
  const node = { tag: String(tag).toLowerCase(), attrs: { ...attrs }, children: [], className: attrs.class || "" };
  node.append = (...kids) => {
    for (const k of kids) node.children.push(k);
    return node;
  };
  return node;
}

function el(tag, clsName, text) {
  const node = { tag: String(tag).toLowerCase(), className: clsName || "", attrs: clsName ? { class: clsName } : {}, children: [], style: {} };
  node.append = (...kids) => {
    for (const k of kids) {
      if (k == null) continue;
      node.children.push(typeof k === "object" ? k : { tag: "#text", text: String(k), children: [] });
    }
    return node;
  };
  if (text !== undefined) node.append(String(text));
  return node;
}

const LV = { warn: 20, bad: 10 };
const WIN = (cls) => "var(--win-" + (cls === "week" ? "week" : "short") + ")";
const LABEL = (key) => key === "bot" ? "Grok Bot" : key === "included" ? "week" : key.replace(/^week /, "week · ");
const GROUP = { included: ["week", "Grok"], bot: ["week", "Grok Bot"] };
const pad = (n) => String(n).padStart(2, "0");
const hm = (ms) => { const d = new Date(ms); return pad(d.getHours()) + ":" + pad(d.getMinutes()); };
const hoursOf = (ms) => String(Math.round(ms / 360000) / 10).replace(/\.0$/, "");
function futureOf(sp) {
  const lines = (sp.resets || []).map((t) => ({ t, kind: "reset", cls: sp.cls }));
  if (sp.weekAt) lines.push({ t: sp.weekAt, kind: "reset", cls: "week" });
  if (sp.expiresAt) lines.push({ t: sp.expiresAt, kind: "expires" });
  return lines.sort((a, b) => a.t - b.t);
}
const OPA = [1, 0.45];
const GAP_MS = 3_600_000;

function spark() {
  const src = extractFn("spark");
  return new Function("svgEl", "el", "WIN", "LV", "LABEL", "hm", "hoursOf", "futureOf", "OPA", "GAP_MS", `${src}; return spark;`)(
    svgEl, el, WIN, LV, LABEL, hm, hoursOf, futureOf, OPA, GAP_MS,
  );
}

function cls(n, c) {
  return String(n.className || n.attrs?.class || "").split(/\s+/).includes(c);
}

function visible(n) {
  if (!n) return "";
  if (n.tag === "#text") return n.text || "";
  return (n.children || []).map(visible).filter((t) => t !== "").join(" ");
}

function walk(n, acc = []) {
  acc.push(n);
  for (const c of n.children || []) walk(c, acc);
  return acc;
}

function ofTag(svg, tag) {
  return walk(svg).filter((n) => n.tag === tag);
}

function dashOf(n) {
  return n.attrs["stroke-dasharray"];
}

function sleepHole(cls, extra = {}) {
  const now = Date.parse("2026-12-17T08:00:00Z");
  const from = now - 5 * H;
  const to = now + 2.5 * H;
  const a0 = from + 0.5 * H, a1 = Date.parse("2026-12-17T02:10:00Z");
  const b0 = Date.parse("2026-12-17T06:40:00Z"), b1 = now - 0.25 * H;
  return {
    now, from, to, a0, a1, b0, b1,
    win: {
      from, to, now, cls,
      segs: [[[a0, 80], [a1, 8]], [[b0, extra.afterLeft ?? 70], [b1, 55]]],
      resets: extra.resets ?? [],
      weekAt: extra.weekAt ?? null,
      fullAt: extra.fullAt ?? null,
      expiresAt: extra.expiresAt ?? null,
      pace: [],
      refills: extra.refills ?? [],
    },
  };
}

function draw(key, cls, extra = {}) {
  const hole = sleepHole(cls, extra);
  const svg = spark()([{ key, left: 55, level: "ok" }], { windows: { [key]: hole.win } });
  return { ...hole, svg, nodes: walk(svg), paths: ofTag(svg, "path"), rects: ofTag(svg, "rect"), lines: ofTag(svg, "line") };
}

function gapRects(svg) {
  return ofTag(svg, "rect").filter((n) => n.attrs.fill === "var(--gap)");
}

function measured(paths) {
  return paths.filter((p) => !dashOf(p));
}

function inferred(paths) {
  return paths.filter((p) => dashOf(p) === "1.6 3.2");
}

function dPoints(d) {
  return [...String(d || "").matchAll(/[ML]\s*([\d.-]+)\s+([\d.-]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
}

test("A230: card sampling holes join slightly dotted; measured stays solid; no --gap on the hole", () => {
  for (const [key, cls, color] of [
    ["5h", "short", "var(--win-short)"],
    ["week", "week", "var(--win-week)"],
    ["week opus", "week", "var(--win-week)"],
  ]) {
    const { svg, paths } = draw(key, cls);
    assert.equal(gapRects(svg).length, 0, `${key}: no --gap rect on the sampling hole`);
    const solid = measured(paths);
    const join = inferred(paths);
    assert.equal(solid.length, 2, `${key}: one solid path per query-seg`);
    for (const p of solid) {
      assert.equal(p.attrs.stroke, color, `${key}: measured in window colour`);
      assert.equal(String(p.attrs["stroke-width"]), "1.5", `${key}: measured 1.5 pt`);
      assert.equal(dashOf(p), undefined, `${key}: measured has no dasharray`);
    }
    assert.equal(join.length, 1, `${key}: one 2-point inferred path`);
    assert.equal(join[0].attrs.stroke, color, `${key}: inferred in window colour`);
    assert.equal(join[0].attrs.opacity, solid[0].attrs.opacity, `${key}: inferred same opacity`);
    assert.equal(String(join[0].attrs["stroke-width"]), "1.5");
    assert.equal(dPoints(join[0].attrs.d).length, 2, `${key}: inferred is two points`);
    assert.equal(ofTag(svg, "title").length, 0, `${key}: no sparkline tooltip`);
  }

  const now = Date.parse("2026-12-17T08:00:00Z");
  const from = now - 5 * H, to = now + 2.5 * H;
  const first = from + 2 * H;
  const svg = spark()([{ key: "5h", left: 40, level: "ok" }], {
    windows: {
      "5h": {
        from, to, now, cls: "short",
        segs: [[[first, 60], [now - H, 40]]],
        resets: [], weekAt: null, fullAt: null, expiresAt: null, pace: [], refills: [],
      },
    },
  });
  assert.equal(gapRects(svg).length, 0, "time before first sample is not a --gap band");
  const W = 264;
  const x = (t) => ((t - from) / (to - from)) * W;
  const startX = x(from).toFixed(1);
  for (const p of ofTag(svg, "path")) {
    const pts = dPoints(p.attrs.d);
    assert.ok(pts.every(([px]) => Math.abs(px - Number(startX)) > 0.05), "no invented start at from");
  }
});

test("A231: a remaining refill in a card sampling hole is still a break", () => {
  const mid = Date.parse("2026-12-17T04:20:00Z");
  const { svg, paths } = draw("5h", "short", { afterLeft: 100, refills: [mid] });
  const join = inferred(paths);
  assert.equal(join.length, 0, "no 2-point 1.6 3.2 diagonal through the refill");
  assert.equal(measured(paths).length, 2, "two unjoined measured paths");
  assert.equal(gapRects(svg).length, 0);

  const sibling = draw("week", "week", { refills: [] });
  assert.equal(inferred(sibling.paths).length, 1, "sibling window with no refill still infers");
});

test("A232: card reset vertical 3 2 and login expiry 0.1 3 stay distinct from inferred dash", () => {
  const now = Date.parse("2026-12-17T08:00:00Z");
  const resetAt = now + H, expAt = now + 1.5 * H;
  const { paths, lines } = draw("5h", "short", { resets: [resetAt], expiresAt: expAt });
  assert.equal(inferred(paths).length, 1, "along-the-line inferred stays 1.6 3.2 on a path");
  const reset = lines.filter((l) => dashOf(l) === "3 2");
  const expiry = lines.filter((l) => dashOf(l) === "0.1 3");
  assert.ok(reset.length >= 1, "reset vertical is 3 2");
  for (const l of reset) {
    assert.equal(l.attrs.x1, l.attrs.x2, "reset is vertical");
    assert.equal(l.attrs.stroke, "var(--win-short)");
    assert.notEqual(dashOf(l), "1.6 3.2");
  }
  assert.equal(expiry.length, 1, "expiry vertical is 0.1 3");
  assert.equal(expiry[0].attrs.x1, expiry[0].attrs.x2, "expiry is vertical");
  assert.equal(expiry[0].attrs.stroke, "var(--lvl-bad)");
  assert.equal(expiry[0].attrs["stroke-linecap"], "round");
  assert.notEqual(dashOf(expiry[0]), "1.6 3.2");
});

const PLOT_H = 30;

function assertNear(got, want, msg) {
  assert.ok(Math.abs(got - want) < 0.15, msg + ` (got ${got}, want ${want})`);
}

function zoomWin(cls, segs, extra = {}) {
  const now = Date.parse("2026-12-17T08:00:00Z");
  const from = now - 5 * H, to = now + 2.5 * H;
  return {
    now, from, to,
    win: {
      from, to, now, cls,
      segs,
      resets: extra.resets ?? [],
      weekAt: extra.weekAt ?? null,
      fullAt: extra.fullAt ?? null,
      expiresAt: extra.expiresAt ?? null,
      pace: [],
      refills: extra.refills ?? [],
    },
  };
}

test("A299: short-class spark() zooms y to [lo, hi] with ylab; week-class stays 0–100", () => {
  const now = Date.parse("2026-12-17T08:00:00Z");
  const from = now - 5 * H;
  const a0 = from + H, a1 = now - H;
  const segs81 = [[[a0, 81], [a1, 79]]];
  const short = spark()([{ key: "5h", left: 79, level: "ok" }], { windows: { "5h": zoomWin("short", segs81).win } });
  const svg = walk(short).find((n) => n.tag === "svg");
  const pts = dPoints(ofTag(svg, "path")[0].attrs.d);
  assert.equal(pts.length, 2);
  assertNear(pts[0][1], 0, "81% left fills plot top, not H-(v/100)*H smear");
  assertNear(pts[1][1], PLOT_H, "79% left fills plot bottom");
  assert.ok(cls(short, "shortplot") || walk(short).some((n) => cls(n, "shortplot")), "wrap .shortplot");
  const ylab = walk(short).find((n) => cls(n, "ylab"));
  assert.ok(ylab, "ylab left of spark");
  assert.equal(visible(ylab).replace(/\s+/g, " ").trim(), "81% 79%");
  const kids = (ylab.children || []).filter((n) => n.tag !== "#text" || String(n.text || "").trim());
  assert.equal(visible(kids[0]).trim(), "81%");
  assert.equal(visible(kids[kids.length - 1]).trim(), "79%");
  assert.equal(ofTag(svg, "rect").filter((n) => n.attrs.fill === "var(--band-warn)").length, 0, "warn off-plot at ~80%");
  assert.equal(ofTag(svg, "rect").filter((n) => n.attrs.fill === "var(--band-bad)").length, 0, "bad off-plot at ~80%");

  const week = spark()([{ key: "week", left: 79, level: "ok" }], { windows: { week: zoomWin("week", segs81).win } });
  assert.equal(walk(week).find((n) => cls(n, "ylab")), undefined, "week-class has no ylab");
  assert.ok(!cls(week, "shortplot"), "week-class stays a bare svg");
  const wpts = dPoints(ofTag(week, "path")[0].attrs.d);
  assertNear(wpts[0][1], PLOT_H - (81 / 100) * PLOT_H, "week 81% still 0–100");
  assertNear(wpts[1][1], PLOT_H - (79 / 100) * PLOT_H, "week 79% still 0–100");
  const wWarn = ofTag(week, "rect").find((n) => n.attrs.fill === "var(--band-warn)");
  const wBad = ofTag(week, "rect").find((n) => n.attrs.fill === "var(--band-bad)");
  assert.equal(Number(wWarn.attrs.y), 24);
  assert.equal(Number(wWarn.attrs.height), 3);
  assert.equal(Number(wBad.attrs.y), 27);
  assert.equal(Number(wBad.attrs.height), 3);

  const dec = spark()([{ key: "5h", left: 79.6, level: "ok" }], {
    windows: { "5h": zoomWin("short", [[[a0, 80.4], [a1, 79.6]]]).win },
  });
  assert.equal(visible(walk(dec).find((n) => cls(n, "ylab"))).replace(/\s+/g, " ").trim(), "80.4% 79.6%");

  const empty = spark()([{ key: "5h" }], { windows: { "5h": zoomWin("short", []).win } });
  assert.equal(walk(empty).find((n) => cls(n, "ylab")), undefined, "empty segs and no present left: no ylab");
  const eWarn = ofTag(empty, "rect").find((n) => n.attrs.fill === "var(--band-warn)");
  assert.equal(Number(eWarn.attrs.y), 24, "empty short stays 0–100 bands");
});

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
      return walk(n).find((x) => (sel.startsWith(".") ? sel.slice(1).split(".").every((c) => cls(x, c)) : x.tag === sel.toLowerCase())) || null;
    },
    addEventListener() {},
  };
  return n;
}

function painter() {
  const root = node("div");
  const document = {
    createElement: (tag) => node(tag),
    createElementNS: (_ns, tag) => node(tag),
    importNode: (n) => n,
  };
  const elN = (tag, clsName, text) => {
    const e = node(tag);
    if (clsName) e.className = clsName;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const svgN = (tag, attrs = {}) => {
    const e = node(tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  };
  const bits = ["blocksOf", "futureOf", "spark", "axisOf", "pct"]
    .filter((name) => html.includes(`function ${name}(`))
    .map(extractFn);
  return new Function(
    "el", "svgEl", "LABEL", "GROUP", "WIN", "hm", "hoursOf", "OPA", "root", "document", "window", "glyph", "when", "inSpan",
    `let LV = { warn: 20, bad: 10 }; let LAST = null;
     class DOMParser { parseFromString() { return { documentElement: { nodeName: "x" } }; } }
     ${bits.join("\n")}
     ${extractFn("show")}
     return { show, root };`,
  )(elN, svgN, LABEL, GROUP, WIN, hm, hoursOf, OPA, root, document, { card: { signIn() {} } }, () => elN("svg", "lu"), hm, () => "1 h");
}

test("A300: real 5h spark keeps remaining %, now-line, present-value, future third, reset dashes", () => {
  const now = Date.parse("2026-12-17T08:00:00Z");
  const from = now - 5 * H, to = now + 2.5 * H;
  const resetAt = now + H;
  const a0 = from + H, a1 = now - H;
  const { show, root } = painter();
  show({
    id: "claude", name: "Claude", icon: "", active: false, now, extras: [],
    windows: [{ key: "5h", left: 79, level: "ok", resetsAt: resetAt }],
    spark: {
      windows: {
        "5h": {
          from, to, now, cls: "short",
          segs: [[[a0, 81], [a1, 79]]],
          resets: [resetAt], weekAt: null, fullAt: resetAt, expiresAt: null, pace: [], refills: [],
        },
      },
    },
  });
  const block = walk(root).find((n) => cls(n, "cw"));
  const r1 = walk(block).find((n) => cls(n, "r1"));
  assert.match(visible(r1), /5h/);
  assert.match(visible(r1), /79%/);
  assert.ok(walk(r1).some((n) => cls(n, "pct")), "header remaining % is pct, not ylab");
  assert.equal(root.spark?.short, undefined);
  const svg = walk(block).find((n) => n.tag === "svg");
  const W = 264;
  const nx = ((now - from) / (to - from)) * W;
  const nowLine = ofTag(svg, "line").find((l) => l.attrs.stroke === "var(--text-2)" && l.attrs.x1 === l.attrs.x2);
  assert.ok(nowLine, "now-vertical");
  assertNear(Number(nowLine.attrs.x1), nx, "now at two thirds");
  assert.ok(to > now, "future third in to");
  const reset = ofTag(svg, "line").filter((l) => l.attrs["stroke-dasharray"] === "3 2");
  assert.ok(reset.length >= 1, "in-range reset 3 2");
  const dot = ofTag(svg, "ellipse")[0];
  assert.ok(dot, "present-value on the now line");
  assertNear(Number(dot.attrs.cx), nx, "dot on now");
  assertNear(Number(dot.attrs.cy), PLOT_H, "dot at zoomed y(left)");
  const ax = walk(block).find((n) => cls(n, "axis"));
  const ticks = walk(ax).filter((n) => n.tag === "span");
  assert.ok(ticks.length >= 5, "five-tick axis");
  assert.ok(ticks.some((t) => visible(t).trim() === "now"));
  assert.doesNotMatch(visible(ax), /5 h ago/);
  const plot = walk(block).find((n) => cls(n, "shortplot"));
  assert.ok(plot, "axis sits in .shortplot column 2");
  assert.ok(walk(plot).includes(ax), "axis under the plot, not under ylab");
  const refill = ofTag(svg, "line").find((l) => l.attrs.stroke === "var(--lvl-ok)");
  assert.equal(refill, undefined, "100% refill omitted when 100 is off-plot");
});
