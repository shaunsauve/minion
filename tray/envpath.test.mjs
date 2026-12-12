import assert from "node:assert/strict";
import test from "node:test";
import { fullerPath } from "./envpath.mjs";

test("a Finder-launched PATH gains the usual CLI install folders, once each, after what it had", () => {
  const p = fullerPath("/usr/bin:/bin:/usr/sbin:/sbin", "/Users/x");
  assert.ok(p.startsWith("/usr/bin:/bin:/usr/sbin:/sbin:"));
  for (const d of ["/usr/local/bin", "/opt/homebrew/bin", "/Users/x/.local/bin", "/Users/x/.npm-global/bin"]) assert.ok(p.split(":").includes(d), d);
  assert.equal(fullerPath(p, "/Users/x"), p, "idempotent");
  assert.equal(fullerPath("/usr/local/bin:/usr/bin", "").split(":").filter((d) => d === "/usr/local/bin").length, 1);
});
