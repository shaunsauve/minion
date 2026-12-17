// E45 (docs/specs/minion-appearance.md): the pure Appearance logic, and the copies of it that live inside the pages.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFAULTS, MAX_PINS, PALETTE, assignColors, cleanAppearance, contrast, darkVariant, levelOf, levelsOf, payloadOf, rgbDist, themeCss } from "./appearance.mjs";
import { glanceRows, levelOf as refreshLevelOf } from "./refresh.mjs";

const here = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
const blockOf = (src, tag) => src.match(new RegExp(`// <${tag}>[\\s\\S]*?// </${tag}>`))[0];
const dedent = (t) => t.split("\n").map((l) => l.trim()).join("\n");

// ---- levels ----
test("levelOf defaults to 20 and 10, strict on the unrounded number", () => {
  assert.deepEqual([100, 20, 19.99, 10, 9.99, 0].map((n) => levelOf(n)), ["ok", "ok", "warn", "warn", "bad", "bad"]);
});
test("levelOf follows the operator's lines", () => {
  const t = { warn: 40, bad: 15 };
  assert.deepEqual([60, 40, 39.9, 15, 14.9].map((n) => levelOf(n, t)), ["ok", "ok", "warn", "warn", "bad"]);
});
test("levelOf falls back to 20 and 10 for missing or nonsense lines", () => {
  assert.equal(levelOf(15, {}), "warn");
  assert.equal(levelOf(15, { warn: "x", bad: null }), "warn");
  assert.equal(levelOf(5, undefined), "bad");
});
test("refresh.mjs uses the same function and glanceRows applies the lines to every window, web ones included", () => {
  assert.equal(refreshLevelOf, levelOf);
  const rows = [{ id: "a", provider: "claude", name: "A", ok: true, line: "x" }];
  const out = glanceRows(rows, { a: { "5h": [65, null], week: [97, null] } }, () => "", { a: { t: 1, w: { week: [70, null] } } }, { warn: 40, bad: 10 });
  assert.deepEqual(out[0].windows.map((w) => [w.key, w.level]), [["5h", "warn"], ["week", "bad"], ["week", "warn"]]);
  assert.equal(out[0].windows[0].warnAt, 40, "the glance moves its tick to the yellow line");
  const dflt = glanceRows(rows, { a: { "5h": [65, null] } }, () => "");
  assert.equal(dflt[0].windows[0].level, "ok");
  assert.equal("warnAt" in dflt[0].windows[0], false, "unchanged defaults add nothing to the row");
});

// ---- cleaning ----
test("cleanAppearance: defaults for nothing, junk and non-objects", () => {
  for (const raw of [undefined, null, 5, "x", [], {}]) assert.deepEqual(cleanAppearance(raw), DEFAULTS);
});
test("cleanAppearance keeps valid hex colours, lower-cased, and drops the rest", () => {
  assert.equal(cleanAppearance({ week: " #ABCDEF " }).week, "#abcdef");
  for (const bad of ["red", "#abc", "#12345g", "abcdef", 5, null, "url(x)", "#abcdef;}"]) assert.equal(cleanAppearance({ week: bad, short: bad }).week, null);
});
test("cleanAppearance levels: whole numbers 1..99 with red below yellow", () => {
  assert.deepEqual(levelsOf(cleanAppearance({ warn: 40, bad: 15 })), { warn: 40, bad: 15 });
  assert.deepEqual(levelsOf(cleanAppearance({ warn: "35", bad: "5" })), { warn: 35, bad: 5 });
  assert.deepEqual(levelsOf(cleanAppearance({ warn: 99, bad: 1 })), { warn: 99, bad: 1 });
});
test("cleanAppearance levels: an invalid line takes its own default; a pair that is not red < yellow falls back to 20 and 10 together", () => {
  for (const raw of [{ warn: 0, bad: 5 }, { warn: 100, bad: 5 }, { warn: 20.5, bad: 5 }]) assert.deepEqual(levelsOf(cleanAppearance(raw)), { warn: 20, bad: 5 }, JSON.stringify(raw));
  for (const raw of [{ warn: 10, bad: 10 }, { warn: 10, bad: 30 }, { warn: 5 }, { bad: 25 }, { warn: 30, bad: 0 }]) {
    const got = levelsOf(cleanAppearance(raw));
    assert.ok(got.bad < got.warn && got.bad >= 1 && got.warn <= 99, JSON.stringify(raw));
  }
  assert.deepEqual(levelsOf(cleanAppearance({ warn: 10, bad: 30 })), { warn: 20, bad: 10 });
  assert.deepEqual(levelsOf(cleanAppearance({ warn: 5 })), { warn: 20, bad: 10 });
  assert.deepEqual(levelsOf(cleanAppearance({ warn: 50 })), { warn: 50, bad: 10 }, "a missing red keeps its default when that still fits");
});
test("cleanAppearance repos: trimmed names, valid colours, no blanks, no case-insensitive duplicates, capped", () => {
  const r = cleanAppearance({ repos: [
    { name: "  minion ", color: "#FF0000" }, { name: "MINION", color: "#00ff00" }, { name: "", color: "#00ff00" }, { name: "x", color: "nope" },
    null, 7, { name: "iahp", color: "#0000ff", extra: "no" }, { name: 5, color: "#0000ff" },
  ] });
  assert.deepEqual(r.repos, [{ name: "minion", color: "#ff0000" }, { name: "iahp", color: "#0000ff" }]);
  const many = cleanAppearance({ repos: Array.from({ length: MAX_PINS + 20 }, (_, i) => ({ name: `r${i}`, color: "#112233" })) });
  assert.equal(many.repos.length, MAX_PINS);
  assert.equal(cleanAppearance({ repos: "minion" }).repos.length, 0);
  assert.equal(cleanAppearance({ repos: [{ name: "x".repeat(500), color: "#112233" }] }).repos[0].name.length, 120);
});
test("cleanAppearance is idempotent", () => {
  const once = cleanAppearance({ week: "#ABCDEF", warn: 33, bad: 7, repos: [{ name: " a ", color: "#FFFFFF" }] });
  assert.deepEqual(cleanAppearance(once), once);
});

// ---- dark variant ----
test("contrast: black on white is 21, equal colours 1", () => {
  assert.ok(Math.abs(contrast("#000000", "#ffffff") - 21) < 0.01);
  assert.equal(contrast("#123456", "#123456"), 1);
});
test("darkVariant keeps a colour that already reaches 3:1 on the dark surface", () => {
  assert.equal(darkVariant("#bf5af2"), "#bf5af2");
  assert.equal(darkVariant("#ffffff"), "#ffffff");
});
test("darkVariant lightens a colour that fails, until it reaches 3:1, keeping its hue family", () => {
  const out = darkVariant("#1a1a80");
  assert.notEqual(out, "#1a1a80");
  assert.ok(contrast(out, "#2a2a2a") >= 3);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(out.slice(i, i + 2), 16));
  assert.ok(b > r && b > g, "still blue-ish");
  assert.ok(contrast(darkVariant("#000000"), "#2a2a2a") >= 3, "even black gets a readable variant");
});
test("darkVariant is the smallest 4% step that passes", () => {
  const out = darkVariant("#1a1a80");
  const c = [0x1a, 0x1a, 0x80];
  const t = (out.slice(1).match(/../g).map((h) => parseInt(h, 16))[0] - 0x1a) / (255 - 0x1a);
  const prev = c.map((v) => Math.round(v + (255 - v) * (t - 0.04)));
  assert.ok(contrast("#" + prev.map((n) => n.toString(16).padStart(2, "0")).join(""), "#2a2a2a") < 3);
});

// ---- payload ----
test("payloadOf: hex pairs, numbers and pinned names only", () => {
  const p = payloadOf(cleanAppearance({ week: "#1a1a80", warn: 30, bad: 8, repos: [{ name: "minion", color: "#ff0000" }] }));
  assert.deepEqual(Object.keys(p).sort(), ["bad", "repos", "short", "warn", "week"]);
  assert.equal(p.week.l, "#1a1a80");
  assert.ok(contrast(p.week.d, "#2a2a2a") >= 3);
  assert.equal(p.short, null);
  assert.deepEqual(p.repos, [{ name: "minion", color: "#ff0000" }]);
  assert.deepEqual(JSON.parse(JSON.stringify(p)), p);
});
test("payloadOf of the defaults changes nothing on the pages", () => {
  const p = payloadOf(cleanAppearance({}));
  assert.deepEqual(p, { week: null, short: null, warn: 20, bad: 10, repos: [] });
  assert.equal(themeCss(p), ":root{}@media (prefers-color-scheme:dark){:root{}}");
});

// ---- themeCss ----
test("themeCss: light colours on :root, dark ones under the dark media query", () => {
  const css = themeCss({ week: { l: "#112233", d: "#aabbcc" }, short: { l: "#445566", d: "#ddeeff" } });
  assert.equal(css, ":root{--win-week:#112233;--win-short:#445566;}@media (prefers-color-scheme:dark){:root{--win-week:#aabbcc;--win-short:#ddeeff;}}");
});
test("themeCss ignores anything that is not lower-case hex, so a bad push cannot inject CSS", () => {
  const css = themeCss({ week: { l: "red;}body{display:none", d: "#aabbcc" }, short: { l: "#445566", d: "#DDEEFF" } });
  assert.equal(css, ":root{}@media (prefers-color-scheme:dark){:root{}}");
  assert.equal(themeCss(null), ":root{}@media (prefers-color-scheme:dark){:root{}}");
});

// ---- colour assignment ----
const names = ["a", "b", "c", "d", "e", "f", "g", "h"];
test("no pins: palette in rank order for the top 6, the rest are Other", () => {
  const { colorOf, shown } = assignColors(names, []);
  assert.deepEqual(names.slice(0, 6).map((n) => colorOf.get(n)), PALETTE.map((c) => c.css));
  assert.deepEqual([...shown], names.slice(0, 6));
  assert.equal(colorOf.has("g"), false);
});
test("a pinned repo always gets its pinned colour", () => {
  const { colorOf } = assignColors(names, [{ name: "c", color: "#123456" }]);
  assert.equal(colorOf.get("c"), "#123456");
});
test("unpinned repos skip a palette colour equal to a pinned one", () => {
  const { colorOf } = assignColors(names, [{ name: "x", color: "#007aff" }]); // x is not in this range
  assert.deepEqual(names.slice(0, 5).map((n) => colorOf.get(n)), PALETTE.slice(1).map((c) => c.css));
  assert.equal(colorOf.has("f"), false, "five colours left, so the sixth-ranked repo goes to Other");
});
test("a pinned colour near a palette colour (either mode) reserves it", () => {
  const near = "#0a84ff"; // the dark --s-1
  assert.ok(rgbDist(near, PALETTE[0].light) < 48);
  const { colorOf } = assignColors(["a"], [{ name: "z", color: near }]);
  assert.equal(colorOf.get("a"), PALETTE[1].css);
  const far = assignColors(["a"], [{ name: "z", color: "#000000" }]);
  assert.equal(far.colorOf.get("a"), PALETTE[0].css, "a far colour reserves nothing");
});
test("the pinned colour is reserved even when its repo is absent from this range", () => {
  const { colorOf, shown } = assignColors(["a", "b"], [{ name: "gone", color: PALETTE[0].light }]);
  assert.equal(shown.has("gone"), false);
  assert.deepEqual(["a", "b"].map((n) => colorOf.get(n)), [PALETTE[1].css, PALETTE[2].css]);
});
test("pin names match case-insensitively but colour the name as the range spells it", () => {
  const { colorOf } = assignColors(["Minion"], [{ name: "minion", color: "#ff0000" }]);
  assert.equal(colorOf.get("Minion"), "#ff0000");
});
test("a pinned repo is never folded into Other, at any rank", () => {
  const { colorOf, shown } = assignColors(names, [{ name: "h", color: "#ff00ff" }]);
  assert.equal(shown.has("h"), true);
  assert.equal(colorOf.get("h"), "#ff00ff");
  assert.equal(shown.has("g"), false, "an unpinned repo past rank 6 still is");
});
test("a pinned repo in the top ranks takes its rank slot: the palette colours the other top repos only", () => {
  const { colorOf, shown } = assignColors(names, [{ name: "a", color: "#ff00ff" }]);
  assert.equal(colorOf.get("a"), "#ff00ff");
  assert.deepEqual(["b", "c", "d", "e", "f"].map((n) => colorOf.get(n)), PALETTE.slice(0, 5).map((c) => c.css));
  assert.equal(shown.has("g"), false);
});
test("pinning every palette colour sends unpinned repos to Other; pinned ones still show", () => {
  const pins = PALETTE.map((c, i) => ({ name: `p${i}`, color: c.light }));
  const { colorOf, shown } = assignColors(["a", "p0", "b", "p3"], pins);
  assert.deepEqual([...shown], ["p0", "p3"]);
  assert.equal(colorOf.get("p0"), PALETTE[0].light);
});
test("two pins may share a colour; no pins list or undefined pins is fine", () => {
  const { colorOf } = assignColors(["a", "b"], [{ name: "a", color: "#ff0000" }, { name: "b", color: "#ff0000" }]);
  assert.equal(colorOf.get("a"), colorOf.get("b"));
  assert.doesNotThrow(() => assignColors(["a"], undefined));
  assert.equal(assignColors([], [{ name: "a", color: "#ff0000" }]).shown.size, 0);
});
test("assignColors is deterministic and does not touch the palette", () => {
  const before = JSON.stringify(PALETTE);
  const a = assignColors(names, [{ name: "c", color: "#ff0000" }]), b = assignColors(names, [{ name: "c", color: "#ff0000" }]);
  assert.deepEqual([...a.colorOf], [...b.colorOf]);
  assert.equal(JSON.stringify(PALETTE), before);
});

// ---- the page copies match the module ----
test("app.html carries the same theme and repo-colour code as appearance.mjs", () => {
  const mod = here("./appearance.mjs"), app = here("./app.html");
  for (const tag of ["appearance-theme", "appearance-repos", "appearance-level"]) assert.equal(dedent(blockOf(app, tag)), dedent(blockOf(mod, tag)), tag);
});
test("glance.html carries the same levelOf as appearance.mjs", () => {
  assert.equal(dedent(blockOf(here("./glance.html"), "appearance-level")), dedent(blockOf(here("./appearance.mjs"), "appearance-level")));
});
test("every window that draws a level has Appearance's broadcast wired: glance, card and the app all subscribe", () => {
  for (const f of ["./glance.html", "./card.html", "./app.html"]) assert.match(here(f), /onAppearance\(/, f);
  for (const f of ["./glance-preload.cjs", "./card-preload.cjs", "./app-preload.cjs"]) assert.match(here(f), /onAppearance:/, f);
  assert.match(here("./main.mjs"), /\[glance, card, appWindow, settingsWindow\]\) if \(w && !w\.isDestroyed\(\)\) w\.webContents\.send\("appearance"/, "main sends it to every window that draws a level, the Settings window included");
});
test("card.html carries the same theme code as appearance.mjs", () => {
  for (const tag of ["appearance-theme", "appearance-level"]) assert.equal(dedent(blockOf(here("./card.html"), tag)), dedent(blockOf(here("./appearance.mjs"), tag)), tag);
});
test("the page copy of assignColors behaves like the module's", () => {
  const block = blockOf(here("./app.html"), "appearance-repos");
  const { assignColors: page } = new Function(`${block}\n; return { assignColors };`)();
  const pins = [{ name: "c", color: "#0a84ff" }, { name: "zz", color: "#e8590c" }];
  const a = page(names, pins), b = assignColors(names, pins);
  assert.deepEqual([...a.colorOf], [...b.colorOf]);
  assert.deepEqual([...a.shown], [...b.shown]);
});
