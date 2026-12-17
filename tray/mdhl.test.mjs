// The SKILL.md viewer's highlighter (operator 2026-12-16): segments rebuild the text exactly, and each kind gets its class.
import assert from "node:assert/strict";
import test from "node:test";
import { findAll, highlight } from "./mdhl.mjs";

const SRC = ["---", "name: demo", "description: A skill", "---", "# Title", "- item with `code` and **bold**", "> quoted", "```js", "const x = 1; // note", "```", "See https://example.com"].join("\n");

test("MDHL-1: lines rebuild the source exactly", () => {
  assert.equal(highlight(SRC).map((segs) => segs.map((s) => s[1]).join("")).join("\n"), SRC);
});

test("MDHL-2: front matter, headings, bullets, inline code, fences and links are classed", () => {
  const L = highlight(SRC);
  const cls = (n, text) => L[n].find((s) => s[1].includes(text))?.[0];
  assert.equal(cls(1, "name"), "key");
  assert.equal(cls(4, "# "), "h");
  assert.equal(cls(5, "-"), "bullet");
  assert.equal(cls(5, "`code`"), "icode");
  assert.equal(cls(5, "**bold**"), "b");
  assert.equal(cls(6, ">"), "quote");
  assert.equal(L[7][0][0], "fence");
  assert.equal(cls(8, "const"), "kw");
  assert.equal(cls(8, "// note"), "cmt");
  assert.equal(cls(10, "https://example.com"), "url");
});

test("MDHL-3: search is case-insensitive and finds every hit", () => {
  assert.deepEqual(findAll(highlight("Skill skill\nSKILL"), "skill").map((h) => `${h.line}:${h.from}`), ["0:0", "0:6", "1:0"]);
  assert.deepEqual(findAll(highlight("x"), ""), []);
});
