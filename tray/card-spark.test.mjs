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
  const helpers = ["snapYRange"].filter((n) => html.includes(`function ${n}(`)).map(extractFn).join("\n");
  const src = extractFn("spark");
  return new Function("svgEl", "el", "WIN", "LV", "LABEL", "hm", "hoursOf", "futureOf", "OPA", "GAP_MS", `${helpers}; ${src}; return spark;`)(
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
  const { svg, paths, from, to } = draw("5h", "short", { afterLeft: 100, refills: [mid] });
  const join = inferred(paths);
  // E76: carry, riser and the E75 stretch; no sloped path from A to B.
  const xr = ((mid - from) / (to - from)) * 264;
  assert.equal(join.length, 3, "carry, riser, stretch; no 2-point diagonal through the refill");
  const st = join.filter((p) => { const q = dPoints(p.attrs.d); return q.length === 2 && Math.abs(q[0][0] - xr) < 0.06 && Math.abs(q[1][0] - xr) > 0.06; });
  assert.equal(st.length, 1, "one stretch leaves x(r)");
  assertNear(dPoints(st[0].attrs.d)[0][0], xr, "stretch starts at x(r), not at A's last sample");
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
  // sample min/max ylab and 81/79 fill-the-plot folded into pin (ao)
  assert.ok(cls(short, "shortplot") || walk(short).some((n) => cls(n, "shortplot")), "wrap .shortplot");
  const ylab = walk(short).find((n) => cls(n, "ylab"));
  assert.ok(ylab, "ylab left of spark");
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

  const empty = spark()([{ key: "5h" }], { windows: { "5h": zoomWin("short", []).win } });
  assert.equal(walk(empty).find((n) => cls(n, "ylab")), undefined, "empty segs and no present left: no ylab");
  const eWarn = ofTag(empty, "rect").find((n) => n.attrs.fill === "var(--band-warn)");
  assert.equal(Number(eWarn.attrs.y), 24, "empty short stays 0–100 bands");
});

function snapRange(min, max) {
  min = Math.max(0, Math.min(100, min));
  max = Math.max(0, Math.min(100, max));
  let lo = 20 * Math.floor(min / 20);
  let hi = 20 * Math.ceil(max / 20);
  if (lo === hi) { if (lo === 100) lo = 80; else hi = lo + 20; }
  return { lo, hi, y: (v) => PLOT_H - ((v - lo) / (hi - lo)) * PLOT_H };
}

function ylabOf(root) {
  return visible(walk(root).find((n) => cls(n, "ylab"))).replace(/\s+/g, " ").trim();
}

function shortDraw(lefts) {
  const now = Date.parse("2026-12-17T08:00:00Z");
  const from = now - 5 * H;
  const a0 = from + H, a1 = now - H;
  const pts = lefts.length === 1
    ? [[a0, lefts[0]]]
    : lefts.map((v, i) => [i ? a1 : a0, v]);
  return spark()([{ key: "5h", left: lefts[lefts.length - 1], level: "ok" }], {
    windows: { "5h": zoomWin("short", [pts]).win },
  });
}

test("(ao): sub-week sparks snap y to 20% bands; ylab is 20% ticks", () => {
  const now = Date.parse("2026-12-17T08:00:00Z");
  const from = now - 5 * H;
  const a0 = from + H, a1 = now - H;

  const f12 = shortDraw([12, 18]);
  const svg12 = walk(f12).find((n) => n.tag === "svg");
  assert.equal(Number(String(svg12.attrs.viewBox).trim().split(/\s+/)[3]), 30, "H === 30");
  assert.equal(ylabOf(f12), "20% 0%");
  const y12 = snapRange(12, 18);
  const p12 = dPoints(ofTag(svg12, "path")[0].attrs.d);
  assertNear(p12[0][1], y12.y(12), "12% on 0–20");
  assertNear(p12[1][1], y12.y(18), "18% on 0–20");
  assert.match(String(svg12.attrs["aria-label"] || ""), /0% to 20% left/);

  const f81 = shortDraw([81, 79]);
  const svg81 = walk(f81).find((n) => n.tag === "svg");
  assert.equal(ylabOf(f81), "100% 80% 60%");
  const y81 = snapRange(79, 81);
  assert.equal(y81.lo, 60);
  assert.equal(y81.hi, 100);
  const p81 = dPoints(ofTag(svg81, "path")[0].attrs.d);
  assertNear(p81[0][1], y81.y(81), "81% on 60–100");
  assertNear(p81[1][1], y81.y(79), "79% on 60–100");
  assert.ok(Math.abs(p81[0][1]) > 0.5 && Math.abs(p81[1][1] - PLOT_H) > 0.5, "81/79 path does not fill the plot");
  assert.match(String(svg81.attrs["aria-label"] || ""), /60% to 100% left/);
  assert.equal(ofTag(svg81, "rect").filter((n) => n.attrs.fill === "var(--band-warn)").length, 0, "60–100 omits warn");
  assert.equal(ofTag(svg81, "rect").filter((n) => n.attrs.fill === "var(--band-bad)").length, 0, "60–100 omits bad");

  const f22 = shortDraw([22, 58]);
  assert.equal(ylabOf(f22), "60% 40% 20%");
  const y22 = snapRange(22, 58);
  const p22 = dPoints(ofTag(walk(f22).find((n) => n.tag === "svg"), "path")[0].attrs.d);
  assertNear(p22[0][1], y22.y(22), "22% on 20–60");
  assertNear(p22[1][1], y22.y(58), "58% on 20–60");

  const f5 = shortDraw([5, 95]);
  assert.equal(ylabOf(f5), "100% 40% 0%");
  assert.doesNotMatch(ylabOf(f5), /50%/);

  const fFlat = shortDraw([81]);
  assert.equal(ylabOf(fFlat), "100% 80%");
  const yFlat = snapRange(81, 81);
  assert.equal(yFlat.lo, 80);
  assert.equal(yFlat.hi, 100);

  const week = spark()([{ key: "week", left: 79, level: "ok" }], {
    windows: { week: zoomWin("week", [[[a0, 81], [a1, 79]]]).win },
  });
  assert.equal(walk(week).find((n) => cls(n, "ylab")), undefined, "week-class has no ylab");
  const wpts = dPoints(ofTag(week, "path")[0].attrs.d);
  assertNear(wpts[0][1], PLOT_H - (81 / 100) * PLOT_H, "week 81% still 0–100");
  assertNear(wpts[1][1], PLOT_H - (79 / 100) * PLOT_H, "week 79% still 0–100");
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
  const bits = ["snapYRange", "blocksOf", "futureOf", "spark", "axisOf", "pct"]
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
  const yLeft = snapRange(79, 81).y(79);
  assertNear(Number(dot.attrs.cy), yLeft, "dot at snapped y(left)");
  const ax = walk(block).find((n) => cls(n, "axis"));
  const ticks = walk(ax).filter((n) => n.tag === "span");
  assert.ok(ticks.length >= 5, "five-tick axis");
  assert.ok(ticks.some((t) => visible(t).trim() === "now"));
  assert.doesNotMatch(visible(ax), /5 h ago/);
  const plot = walk(block).find((n) => cls(n, "shortplot"));
  assert.ok(plot, "axis sits in .shortplot column 2");
  assert.ok(walk(plot).includes(ax), "axis under the plot, not under ylab");
  const refill = ofTag(svg, "line").find((l) => l.attrs.stroke === "var(--lvl-ok)");
  assert.ok(refill, "100% refill on-plot when snap includes 100");
});

// E75 pins (az) A327, (ba) A328, (bb) A329 for the card painter. UTC stands in for the operator's -5 h; the week window spans 24 h.
// NO-FOLD: extract spark() from card.html; no Electron.
function sleepWeek(refills, wakeLeft = 100) {
  const Z = (s) => Date.parse("2026-12-" + s + "Z");
  const now = Z("17T09:10:00"), from = now - 12 * H, to = now + 12 * H, r = Z("17T06:00:00"), b0 = Z("17T08:58:37");
  const segs = [[[Z("16T23:00:00"), 40], [Z("16T23:46:00"), 36]], [[Z("17T01:44:00"), 36]], [[Z("17T02:45:00"), 36]], [[b0, wakeLeft], [now, wakeLeft]]];
  const win = { from, to, now, cls: "week", segs, resets: [], weekAt: null, fullAt: null, expiresAt: null, pace: [], refills };
  const svg = spark()([{ key: "week", left: wakeLeft, level: "ok" }], { windows: { week: win } });
  const W = 264, x = (t) => ((t - from) / (to - from)) * W;
  return { svg, r, b0, x, paths: ofTag(svg, "path") };
}

test("(az) A327: card week spark draws the refill stretch dotted 1.6 3.2 round from (r, 100%) to the first wake sample", () => {
  const { paths, r, b0, x } = sleepWeek([Date.parse("2026-12-17T06:00:00Z")]);
  const inf = inferred(paths).filter((p) => dPoints(p.attrs.d).length === 2 && Math.abs(dPoints(p.attrs.d)[0][0] - x(r)) < 0.06 && Math.abs(dPoints(p.attrs.d)[1][0] - x(r)) > 0.06);
  assert.equal(inf.length, 1);
  const pts = dPoints(inf[0].attrs.d);
  assertNear(pts[0][0], x(r), "starts at r"); assertNear(pts[1][0], x(b0), "ends at B");
  assertNear(pts[0][1], 0, "100% left is the plot top"); assertNear(pts[1][1], 0, "flat at 100%");
  assert.equal(inf[0].attrs.stroke, "var(--win-week)");
  assert.equal(inf[0].attrs["stroke-linecap"], "round");
  assert.equal(inf[0].attrs["vector-effect"], "non-scaling-stroke");
  assert.equal(measured(paths).filter((p) => dPoints(p.attrs.d).length === 2).length, 2, "old cycle and tail stay solid");
});

test("(ba) A328 card: no sloped path from the old cycle to or through r (E76 allows the flat carry and the vertical riser); (bb) A329 card: unknown or early refill draws no stretch", () => {
  const { paths, r, x } = sleepWeek([Date.parse("2026-12-17T06:00:00Z")]);
  const xr = x(r), x2145 = x(Date.parse("2026-12-17T02:45:00Z"));
  for (const p of paths) {
    const q = dPoints(p.attrs.d);
    for (let i = 1; i < q.length; i++) {
      const [a, b] = [q[i - 1], q[i]];
      if (a[0] <= x2145 + 0.01 && b[0] >= xr - 0.01) assert.ok(Math.abs(a[1] - b[1]) < 0.06 && Math.abs(b[0] - xr) < 0.06, "from 21:45 to r only the flat carry");
      assert.ok(!(a[0] < xr - 0.06 && b[0] > xr + 0.06), "nothing crosses r");
    }
  }
  const none = sleepWeek([]);
  assert.equal(inferred(none.paths).filter((p) => dPoints(p.attrs.d)[0][0] > x(Date.parse("2026-12-17T03:00:00Z"))).length, 0, "no refill known: a plain join to B is today's, not a stretch at 100%");
  const early = sleepWeek([Date.parse("2026-12-17T08:58:37Z")]);
  const toB = (w) => inferred(w.paths).filter((p) => Math.abs(dPoints(p.attrs.d)[1][0] - w.x(w.b0)) < 0.06);
  assert.equal(toB(early).length, 0, "early jump at B's first sample: no stretch, no join");
});

// E76 pins A330-A334 for the card painter.
const segsOf = (paths) => paths.flatMap((p) => { const q = dPoints(p.attrs.d); return q.slice(1).map((b, i) => ({ p, a: q[i], b })); });

test("(bc) A331 card: flat carry x(A)->x(r) at y(L), vertical riser at x(r) from y(L) to y(100), stretch to B; dotted 1.6 3.2 round, window colour", () => {
  const { paths, r, b0, x } = sleepWeek([Date.parse("2026-12-17T06:00:00Z")]);
  const xa = x(Date.parse("2026-12-17T02:45:00Z")), xr = x(r);
  const inf = segsOf(inferred(paths));
  const carry = inf.filter((s) => Math.abs(s.a[0] - xa) < 0.06 && Math.abs(s.b[0] - xr) < 0.06);
  assert.equal(carry.length, 1, "carry");
  assertNear(carry[0].a[1], carry[0].b[1], "carry is flat");
  const yL = carry[0].a[1];
  assert.ok(yL > 0.5, "L is below the 100% top");
  const riser = inf.filter((s) => Math.abs(s.a[0] - xr) < 0.06 && Math.abs(s.b[0] - xr) < 0.06);
  assert.equal(riser.length, 1, "riser");
  assertNear(riser[0].a[1], yL, "riser starts at L"); assertNear(riser[0].b[1], 0, "riser ends at the 100% top");
  assert.equal(inf.filter((s) => Math.abs(s.a[0] - xr) < 0.06 && Math.abs(s.b[0] - x(b0)) < 0.06).length, 1, "stretch");
  for (const s of inf) {
    assert.equal(s.p.attrs.stroke, "var(--win-week)"); assert.equal(s.p.attrs["stroke-linecap"], "round");
    assert.equal(String(s.p.attrs["stroke-width"]), "1.5"); assert.equal(s.p.attrs["vector-effect"], "non-scaling-stroke");
  }
  assert.equal(measured(paths).filter((p) => dPoints(p.attrs.d).length === 2).length, 2, "old cycle and tail stay solid");
});

test("(bd) A332 card: no sloped segment crosses r; only the riser is vertical; no A-to-B diagonal", () => {
  const { paths, r, b0, x } = sleepWeek([Date.parse("2026-12-17T06:00:00Z")]);
  const xr = x(r), xa = x(Date.parse("2026-12-17T02:45:00Z")), xb = x(b0);
  const all = segsOf(paths);
  for (const s of all) {
    assert.ok(!(s.a[0] < xr - 0.06 && s.b[0] > xr + 0.06), "nothing crosses r");
    assert.ok(!(Math.abs(s.a[0] - xa) < 0.06 && Math.abs(s.b[0] - xb) < 0.06), "no A-to-B diagonal");
  }
  assert.equal(all.filter((s) => Math.abs(s.a[0] - s.b[0]) < 0.06 && Math.abs(s.a[0] - xr) < 0.06).length, 1, "one vertical at r");
});

test("(be) A333 card: no resetsAt or an early jump: no carry, no riser", () => {
  const { x } = sleepWeek([]);
  for (const refills of [[], [Date.parse("2026-12-17T08:58:37Z")]]) {
    const w = sleepWeek(refills);
    const inf = segsOf(inferred(w.paths));
    assert.equal(inf.filter((s) => Math.abs(s.a[0] - s.b[0]) < 0.06).length, 0, "no vertical riser");
    assert.equal(inf.filter((s) => Math.abs(s.b[0] - x(Date.parse("2026-12-17T06:00:00Z"))) < 0.06).length, 0, "nothing drawn to a refill instant");
  }
});

test("E75 zoom: a 5h window at 40-70% with a known refill in a hole zooms to 100% so the stretch starts on-plot", () => {
  const now = Date.parse("2026-12-17T08:00:00Z");
  const from = now - 5 * H;
  const r = from + 3 * H;
  const segs = [[[from + H, 70], [from + 2 * H, 60]], [[from + 4 * H, 50], [now - 0.25 * H, 40]]];
  const svg = spark()([{ key: "5h", left: 40, level: "ok" }], { windows: { "5h": zoomWin("short", segs, { refills: [r] }).win } });
  const plot = walk(svg).find((n) => n.tag === "svg");
  const W = 264, to = now + 2.5 * H;
  const st = inferred(ofTag(plot, "path")).filter((p) => { const q = dPoints(p.attrs.d); return q.length === 2 && Math.abs(q[1][0] - q[0][0]) > 0.06 && q[1][0] > ((r - from) / (to - from)) * W + 0.06; });
  assert.equal(st.length, 1, "one stretch (E76: beside the carry and the riser)");
  const pts = dPoints(st[0].attrs.d);
  assertNear(pts[0][0], ((r - from) / (to - from)) * W, "stretch starts at x(r)");
  assert.ok(pts[0][1] >= 0 && pts[0][1] <= PLOT_H, "stretch start is inside the viewBox (y=" + pts[0][1] + ")");
  assertNear(pts[0][1], 0, "stretch starts at y(100), the top of the band");
  assert.match(ylabOf(svg), /^100%/, "ylab ticks reach 100%");
  // no stretch (no refill): the zoom is unchanged by the 100 rule
  const plain = spark()([{ key: "5h", left: 40, level: "ok" }], { windows: { "5h": zoomWin("short", segs, { refills: [] }).win } });
  assert.equal(ylabOf(plain), "80% 60% 40%", "without a refill the band stays on the samples");
});
