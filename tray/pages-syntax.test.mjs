// Every inline <script> of the app's own pages must parse. On 2026-12-13 a second `const toMs` in app.html stopped the whole Settings window
// from loading (pages came up empty) while every other test passed, because nothing parsed the page scripts.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const PAGES = ["app.html", "glance.html", "card.html", "viewer.html", ...fs.readdirSync(path.join(here, "plugins")).flatMap((d) => {
  const dir = path.join(here, "plugins", d);
  return fs.statSync(dir).isDirectory() ? fs.readdirSync(dir).filter((f) => f.endsWith(".html")).map((f) => path.join("plugins", d, f)) : [];
})];

for (const page of PAGES) {
  test(`${page}: its inline scripts parse as one page (no duplicate top-level names, no syntax errors)`, () => {
    const html = fs.readFileSync(path.join(here, page), "utf8");
    const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    // One page shares one global scope across its classic scripts, so they are checked together, as the browser runs them.
    assert.doesNotThrow(() => new vm.Script(scripts.join("\n;\n"), { filename: page }));
  });
}
