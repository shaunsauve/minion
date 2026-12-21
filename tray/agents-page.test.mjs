// A247–A248: heading "?" chrome (U15) and Agents list clip inside #plpSlot.
// NO-FOLD: parse host/plugin CSS; no Electron.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { TOKENS_CSS } from "./plugins/protocol.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const appHtml = fs.readFileSync(path.join(here, "app.html"), "utf8");
const pageCss = fs.readFileSync(path.join(here, "plugins/agents/page.css"), "utf8");
const pageHtml = fs.readFileSync(path.join(here, "plugins/agents/page.html"), "utf8");

function rule(css, selector) {
  const needle = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(?:^|[}\\s])${needle}\\s*\\{([^}]*)\\}`);
  const m = css.match(re);
  assert.ok(m, `missing ${selector}`);
  return m[1].replace(/\s+/g, " ").trim();
}

function killsUaChrome(body) {
  return /(?:^|;|\s)all\s*:\s*unset\s*(?:;|$)/.test(body);
}

function qbtnRules(css) {
  return [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)]
    .filter((m) => /(^|,)\s*\.qbtn(?=$|[^\w-])/.test(m[1]))
    .map((m) => ({ sel: m[1].replace(/\s+/g, " ").trim(), body: m[2].replace(/\s+/g, " ").trim() }));
}

test("A247 heading ? kills UA chrome on host and TOKENS; no accent on click or focus", () => {
  const host = rule(appHtml, ".qbtn");
  const plugin = rule(TOKENS_CSS, ".qbtn");
  assert.ok(killsUaChrome(host), `host .qbtn must all:unset (appearance:none still paints orange): ${host}`);
  assert.ok(killsUaChrome(plugin), `TOKENS .qbtn must all:unset: ${plugin}`);
  for (const body of [host, plugin]) {
    assert.match(body, /color\s*:\s*var\(--text-2\)/);
    assert.match(body, /(?:--text-3|#aeaeb2)/);
    assert.match(body, /cursor\s*:\s*help/);
  }
  for (const { sel, body } of [...qbtnRules(appHtml), ...qbtnRules(TOKENS_CSS)]) {
    assert.doesNotMatch(body, /--accent|#007aff|#0a84ff|Highlight|orange|-apple-system-control/, `${sel} paints accent/system highlight`);
    if (/:(?:focus|active)(?!-visible)/.test(sel) && !/:focus-visible/.test(sel)) {
      assert.doesNotMatch(body, /var\(--text\)(?!-)/, `${sel} must not gray-darken on :focus/:active`);
    }
  }
  const hoverHost = rule(appHtml, ".qbtn:hover, .qbtn:focus-visible");
  const hoverPlugin = rule(TOKENS_CSS, ".qbtn:hover, .qbtn:focus-visible");
  for (const body of [hoverHost, hoverPlugin]) {
    assert.match(body, /color\s*:\s*var\(--text\)/);
    assert.match(body, /border-color\s*:\s*var\(--text-2\)/);
  }
  assert.match(appHtml, /el\("button", "qbtn"/);
  assert.match(appHtml, /q\.type = "button"/);
});

test("A248 body.mp-page fills the plugin view and the Agents list card scrolls", () => {
  const mp = rule(TOKENS_CSS, "body.mp-page");
  assert.match(mp, /height\s*:\s*100%/);
  assert.match(mp, /overflow\s*:\s*(?:auto|hidden)/);
  assert.match(pageHtml, /id="sub"/);
  assert.match(pageHtml, /class="mp-box tbl"/);
  const card = [...pageCss.matchAll(/([^{}]*)\{([^{}]*)\}/g)]
    .map((m) => ({ sel: m[1].replace(/\s+/g, " ").trim(), body: m[2].replace(/\s+/g, " ").trim() }))
    .find((r) => /tbl/.test(r.sel) && /overflow-y\s*:\s*auto/.test(r.body));
  assert.ok(card, "Agents list card must overflow-y:auto (plugin pages do not inherit app.html .tbl)");
});
