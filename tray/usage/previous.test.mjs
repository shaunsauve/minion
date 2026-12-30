import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { CHOICE_FILE, clearPrevious, listPrevious, needsChoice, writeChoice } from "./previous.mjs";

function scratch() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "minion-prev-"));
}

test("previous data: a folder with files is offered, an empty one is not, and the same path is not listed twice", () => {
  const home = scratch();
  const usage = path.join(home, ".config", "iahp-usage");
  const legacy = path.join(home, ".minion");
  const userData = path.join(home, "support");
  fs.mkdirSync(usage, { recursive: true });
  fs.writeFileSync(path.join(usage, "accounts.json"), "[]");
  fs.mkdirSync(legacy, { recursive: true });
  fs.mkdirSync(userData, { recursive: true });
  const rows = listPrevious({ usage, legacy, userData, home });
  assert.deepEqual(rows.map((r) => r.id), ["usage"]);
  assert.equal(needsChoice(userData, rows), true);
  writeChoice(userData, "keep");
  assert.equal(needsChoice(userData, rows), false);
  assert.equal(fs.existsSync(path.join(userData, CHOICE_FILE)), true);
});

test("previous data: clear moves only the listed folder into the trash", () => {
  const home = scratch();
  const usage = path.join(home, "usage");
  const keep = path.join(home, "keep");
  const trash = path.join(home, "trash");
  fs.mkdirSync(usage, { recursive: true });
  fs.writeFileSync(path.join(usage, "accounts.json"), "[]");
  fs.mkdirSync(keep, { recursive: true });
  fs.writeFileSync(path.join(keep, "stay.txt"), "x");
  const rows = listPrevious({ usage, legacy: path.join(home, "missing"), userData: path.join(home, "empty"), home });
  clearPrevious(rows, trash);
  assert.equal(fs.existsSync(usage), false);
  assert.equal(fs.readFileSync(path.join(keep, "stay.txt"), "utf8"), "x");
  const moved = fs.readdirSync(trash);
  assert.equal(moved.length, 1);
  assert.equal(fs.existsSync(path.join(trash, moved[0], "accounts.json")), true);
  assert.throws(() => clearPrevious([{ id: "no", label: "no", abs: os.homedir(), kind: "dir" }], trash));
  assert.equal(fs.existsSync(keep), true);
});
