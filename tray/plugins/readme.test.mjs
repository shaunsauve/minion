// PLUG-5 test (j) (docs/specs/minion-plugins.md CT11): hostile README text becomes text nodes and allowed tags only.
import assert from "node:assert/strict";
import test from "node:test";
import { ALLOWED, parseReadme } from "./readme.mjs";

const walk = (nodes, f) => { for (const n of nodes) { f(n); if (typeof n !== "string" && n.children) walk(n.children, f); } };

test("script, img onerror, remote images and javascript links never become elements or hrefs (CT11)", () => {
  const md = [
    "# Title", "", "<script>alert(1)</script>", "", '<img src=x onerror="alert(1)">', "", "![pixel](https://evil.example/p.png)", "",
    "[ok](https://example.com/a) and [bad](javascript:alert(1)) and [data](data:text/html,x)", "",
    "- one **bold** `code`", "- two *em*", "", "```", "<b>not html</b>", "```",
  ].join("\n");
  const tree = parseReadme(md);
  const tags = new Set(), hrefs = [], strings = [];
  walk(tree, (n) => { if (typeof n === "string") strings.push(n); else { tags.add(n.tag); if (n.href) hrefs.push(n.href); } });
  for (const t of tags) assert.ok(ALLOWED.includes(t), `tag ${t} is not allowed`);
  assert.deepEqual(hrefs, ["https://example.com/a"]);
  const all = strings.join("\n");
  assert.match(all, /<script>alert\(1\)<\/script>/);
  assert.match(all, /<img src=x onerror="alert\(1\)">/);
  assert.match(all, /\[image: pixel\]/);
  assert.match(all, /<b>not html<\/b>/);
  assert.equal(all.includes("evil.example"), false, "the remote image URL is not even shown");
  for (const t of ["h1", "p", "ul", "li", "strong", "code", "em", "pre"]) assert.ok(tags.has(t), t);
});
