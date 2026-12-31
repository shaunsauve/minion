import assert from "node:assert/strict";
import test from "node:test";
import { fullerPath } from "./envpath.mjs";

test("a Finder-launched PATH gains the usual CLI install folders, once each, after what it had", () => {
  if (process.platform === "win32") {
    const p = fullerPath("C:\\Windows;C:\\Windows\\System32", "C:\\Users\\x");
    assert.ok(p.startsWith("C:\\Windows;C:\\Windows\\System32;"), "a drive letter is not cut in two");
    for (const d of ["C:\\Users\\x\\.local\\bin", "C:\\Users\\x\\.npm-global\\bin"]) assert.ok(p.split(";").includes(d), d);
    assert.equal(fullerPath(p, "C:\\Users\\x"), p, "idempotent");
    return;
  }
  const p = fullerPath("/usr/bin:/bin:/usr/sbin:/sbin", "/Users/x");
  assert.ok(p.startsWith("/usr/bin:/bin:/usr/sbin:/sbin:"));
  for (const d of ["/usr/local/bin", "/opt/homebrew/bin", "/Users/x/.local/bin", "/Users/x/.npm-global/bin"]) assert.ok(p.split(":").includes(d), d);
  assert.equal(fullerPath(p, "/Users/x"), p, "idempotent");
  assert.equal(fullerPath("/usr/local/bin:/usr/bin", "").split(":").filter((d) => d === "/usr/local/bin").length, 1);
});
