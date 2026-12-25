// H13: sites.json is the one list of AI sites. Manifests cannot import it, so this test holds
// each pack's host_permissions include those hosts, and pack copies match lib/.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ext = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "extension");
const read = (f) => JSON.parse(fs.readFileSync(path.join(ext, f), "utf8"));

test("lib/sites.json is the AI-site list; both packs include those hosts and stay packed from lib (H13)", () => {
  const sites = read("lib/sites.json");
  assert.ok(sites.length > 0 && sites.every((s) => typeof s.host === "string" && typeof s.usage === "boolean"));
  const sitePerms = sites.map((s) => `https://${s.host}/*`);
  const chromium = read("apps/chromium/manifest.json");
  const firefox = read("apps/firefox/manifest.json");
  for (const m of [chromium, firefox]) {
    assert.equal(m.version, "0.6.0");
    for (const p of sitePerms) assert.ok(m.host_permissions.includes(p), p);
    assert.ok(m.host_permissions.includes("http://*/*") && m.host_permissions.includes("https://*/*"));
  }
  assert.match(chromium.key, /^[A-Za-z0-9+/=]{200,}$/, "a fixed key, so an unpacked load keeps one id");
  assert.equal(chromium.background.service_worker, "background.js");
  assert.deepEqual(firefox.background.scripts, ["signin.js", "snapshot.js", "panel.grant.js", "background.js"]);
  assert.equal(firefox.browser_specific_settings?.gecko?.id, "minion@snowcreeksoftware.com");
  assert.ok(chromium.permissions.includes("debugger"));
  assert.ok(!firefox.permissions.includes("debugger"));
  execFileSync("bash", [path.join(ext, "scripts", "pack.sh"), "--check"], { stdio: "pipe" });
});
