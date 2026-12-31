// Guard (operator, 2026-12-10: "just want to make sure they use the appearance settings, so globally everything keys off the same
// thresholds and colors"). Every yellow and red decision comes from Appearance (appearance.mjs levelOf and the levels it is handed),
// and every window colour from --win-week / --win-short. This reads the tray's own sources and fails when a level line or a
// window colour is written down anywhere else.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const SKIP_DIRS = new Set(["node_modules", "dist", "brand", "icons", "bin"]);
function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const f = join(dir, n);
    if (statSync(f).isDirectory()) return SKIP_DIRS.has(n) ? [] : walk(f);
    return /\.(mjs|cjs|html)$/.test(n) && !/\.test\.mjs$/.test(n) ? [f] : [];
  });
}
const files = walk(root);

// What counts as a hard-coded level line.
const LEVEL_PATTERNS = [
  [/\b(?:warn|bad)\s*[:=]\s*\d+/, "warn/bad given a number"],
  [/\.(?:warn|bad)\s*(?:!==?|===?|\?\?|\|\|)\s*\d+/, "a level line compared with, or defaulted to, a number"],
  [/\bleft\s*(?:<=?|>=?)\s*\d+/, "a % left compared with a number"],
  [/\b(?:under|below)\s+\d+\s*%?\s*(?:left)?\b/i, "prose naming a line number (under 10, below 20)"],
];
// The one place the defaults live is appearance.mjs. Its marked blocks are copied into the pages (appearance.test.mjs keeps the
// copies identical), and a page may start from the same defaults before main's first payload on a line marked `appearance-default`.
const marked = (src, tag) => {
  const m = src.match(new RegExp(`// <${tag}>[\\s\\S]*?// </${tag}>`, "g")) || [];
  return m.join("\n");
};
const isComment = (l) => /^\s*(\/\/|\*|\/\*)/.test(l);

function offenders(file) {
  const rel = relative(root, file);
  if (rel === "appearance.mjs") return [];
  let src = readFileSync(file, "utf8");
  for (const tag of ["appearance-theme", "appearance-level", "appearance-repos"]) {
    const blk = marked(src, tag);
    if (blk) src = src.replace(blk, "");
  }
  const out = [];
  src.split("\n").forEach((line, i) => {
    if (isComment(line) || /appearance-default/.test(line)) return;
    for (const [re, why] of LEVEL_PATTERNS) if (re.test(line)) out.push(`${rel}:${i + 1}: ${why}: ${line.trim().slice(0, 120)}`);
  });
  return out;
}

test("no source outside appearance.mjs hard-codes a yellow or red line", () => {
  assert.ok(files.length > 10, "the scan found the tray's sources");
  const bad = files.flatMap(offenders);
  assert.deepEqual(bad, [], "level lines come from Appearance (levelOf, the levels passed in); mark a page's pre-payload default `appearance-default`");
});

test("the window colours are only defined as tokens; nothing draws a window with a literal colour", () => {
  // --win-short / --win-week are declared once per page, light and dark, and themeCss overrides them. The class colour of a series
  // or a reset marker must be var(--win-...), never a hex written beside the drawing code.
  for (const f of files.filter((x) => /(app|card|glance)\.html$/.test(x))) {
    const code = readFileSync(f, "utf8").split("\n").filter((l) => !isComment(l));
    const drawing = code.filter((l) => /\b(stroke|fill)["']?\s*[:=]\s*["']?#[0-9a-fA-F]{6}\b/.test(l));
    assert.deepEqual(drawing, [], `${relative(root, f)} draws with a literal colour`);
    const tokens = code.filter((l) => /--win-(short|week)\s*:/.test(l));
    assert.ok(tokens.length === 0 || tokens.length === 2, `${relative(root, f)} declares each window token once per scheme`);
  }
});

test("repo colours are only handed out by assignColors: no page indexes the palette tokens directly", () => {
  const app = readFileSync(join(root, "app.html"), "utf8").split("\n").filter((l) => !isComment(l));
  // var(--s-N) may appear in the palette table (inside the synced block) and in the stylesheet that defines it; the chart and table
  // take colours from assign.colorOf.
  const stray = app.filter((l) => /var\(--s-[1-6]\)/.test(l) && !/^\s*--s-|css:\s*"var/.test(l));
  assert.deepEqual(stray, []);
  const drawn = app.filter((l) => /\.sw\b|sw\.style\.background/.test(l) && /sw\.style\.background/.test(l));
  assert.ok(drawn.every((l) => /assign\.colorOf/.test(l)), "table swatches use the assigned colour");
});
