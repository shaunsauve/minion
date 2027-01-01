// PLUG-3: the bundled scheduler's manifest validates, ships off, and asks for exactly the permissions the spec's consent sheet lists.
import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { describePermissions, readPlugin } from "../manifest.mjs";

const dir = path.dirname(fileURLToPath(import.meta.url));

test("scheduler manifest is valid, off by default, and its consent sheet matches the spec", () => {
  const r = readPlugin(dir, "scheduler");
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.manifest.defaultEnabled, false);
  assert.deepEqual(describePermissions(r.manifest.permissions), [
    "Run these programs if installed: claude, grok, agy, tmux", "Read and add to your projects list", "Read your logins (names and folders, never keys)", "Show notifications",
  ]);
  assert.deepEqual(r.manifest.permissions.exec, ["claude", "grok", "agy", "tmux"], "codex, gemini and minimax are not runnable (SC2); tmux is attach (SC17)");
});
