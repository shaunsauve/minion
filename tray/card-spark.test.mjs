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
  const node = { tag: String(tag).toLowerCase(), attrs: { ...attrs }, children: [] };
  node.append = (...kids) => {
    for (const k of kids) node.children.push(k);
    return node;
  };
  return node;
}

const LV = { warn: 20, bad: 10 };
const WIN = (cls) => "var(--win-" + (cls === "week" ? "week" : "short") + ")";
const LABEL = (key) => key === "bot" ? "Grok Bot" : key === "included" ? "week" : key.replace(/^week /, "week · ");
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
  return new Function("svgEl", "WIN", "LV", "LABEL", "hm", "hoursOf", "futureOf", "OPA", "GAP_MS", `${src}; return spark;`)(
    svgEl, WIN, LV, LABEL, hm, hoursOf, futureOf, OPA, GAP_MS,
  );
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
