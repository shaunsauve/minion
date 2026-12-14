// E39 slice C, spec (h) and H13: sites.json is the one list of AI sites; a manifest cannot import it, so this test holds
// manifest.json host_permissions equal to it.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ext = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "extension");
const read = (f) => JSON.parse(fs.readFileSync(path.join(ext, f), "utf8"));

test("manifest host_permissions equal sites.json, and the manifest asks for nothing else (spec (h), H13)", () => {
  const sites = read("sites.json");
  assert.ok(sites.length > 0 && sites.every((s) => typeof s.host === "string" && typeof s.usage === "boolean"));
  const m = read("manifest.json");
  assert.deepEqual(m.host_permissions, sites.map((s) => `https://${s.host}/*`));
  assert.deepEqual([...m.permissions].sort(), ["activeTab", "alarms", "nativeMessaging", "scripting", "storage"], "no tabs, no cookies, no sidePanel; storage holds only the install id and Show names (BR1)");
  assert.equal(m.version, "0.4.0"); // E50: the standing port and the open handler
  assert.deepEqual(m.background.scripts, ["signin.js", "background.js"], "Firefox loads the checks before the worker; Chromium importScripts them");
  assert.equal(m.browser_specific_settings?.gecko?.id, "minion@iahp");
  assert.match(m.key, /^[A-Za-z0-9+/=]{200,}$/, "a fixed key, so an unpacked load keeps one id");
});
