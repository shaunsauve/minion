import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { usageRoot } from "./root.mjs";

test("usageRoot is ~/.minion and does not touch a leftover iahp-usage directory", () => {
  const prev = process.env.IAHP_USAGE_ROOT;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "mw-root-"));
  const leftover = path.join(home, ".config", "iahp-usage");
  fs.mkdirSync(leftover, { recursive: true });
  fs.writeFileSync(path.join(leftover, "accounts.json"), "stay\n");
  try {
    delete process.env.IAHP_USAGE_ROOT;
    assert.equal(usageRoot(home), path.join(home, ".minion"));
    assert.equal(fs.readFileSync(path.join(leftover, "accounts.json"), "utf8"), "stay\n");
    assert.equal(fs.existsSync(path.join(home, ".minion")), false);
    process.env.IAHP_USAGE_ROOT = path.join(home, "scratch");
    assert.equal(usageRoot(home), path.join(home, "scratch"));
  } finally {
    if (prev === undefined) delete process.env.IAHP_USAGE_ROOT;
    else process.env.IAHP_USAGE_ROOT = prev;
  }
});
