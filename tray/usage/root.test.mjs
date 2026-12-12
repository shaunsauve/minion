import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { migrateUsage } from "./root.mjs";

test("migrateUsage renames the old directory and drops the stale socket", () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "mw-mig-"));
  const oldRoot = path.join(base, "iahp-usage");
  const next = path.join(base, ".minion");
  fs.mkdirSync(path.join(oldRoot, "history"), { recursive: true });
  fs.writeFileSync(path.join(oldRoot, "accounts.json"), "{}\n");
  fs.writeFileSync(path.join(oldRoot, "hub.sock"), "");
  migrateUsage(oldRoot, next);
  assert.equal(fs.existsSync(oldRoot), false);
  assert.equal(fs.readFileSync(path.join(next, "accounts.json"), "utf8"), "{}\n");
  assert.equal(fs.existsSync(path.join(next, "history")), true);
  assert.equal(fs.existsSync(path.join(next, "hub.sock")), false);
});

test("migrateUsage merges into an existing .minion and keeps the name already there", () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "mw-mig-"));
  const oldRoot = path.join(base, "iahp-usage");
  const next = path.join(base, ".minion");
  fs.mkdirSync(path.join(oldRoot, "history"), { recursive: true });
  fs.writeFileSync(path.join(oldRoot, "accounts.json"), "old\n");
  fs.writeFileSync(path.join(oldRoot, "plans.json"), "{}\n");
  fs.mkdirSync(path.join(next, "skill-tally"), { recursive: true });
  fs.writeFileSync(path.join(next, "accounts.json"), "new\n");
  migrateUsage(oldRoot, next);
  assert.equal(fs.readFileSync(path.join(next, "accounts.json"), "utf8"), "new\n");
  assert.equal(fs.readFileSync(path.join(oldRoot, "accounts.json"), "utf8"), "old\n");
  assert.equal(fs.readFileSync(path.join(next, "plans.json"), "utf8"), "{}\n");
  assert.equal(fs.existsSync(path.join(next, "history")), true);
  assert.equal(fs.existsSync(path.join(next, "skill-tally")), true);
  assert.equal(fs.existsSync(path.join(oldRoot, "plans.json")), false);
});
