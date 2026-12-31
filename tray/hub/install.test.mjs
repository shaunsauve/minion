// E39c fix round: `install` never writes through a symlink (manifest, wrapper) and refuses from a linked worktree.
// Scratch HOME and MINION_DATA_DIR; the worktree case runs a copy of bin/minion inside a scratch git repo.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { assertMode } from "../testkit.mjs";

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "bin", "minion");
const scratch = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "minion-inst-")));

test("install --browser replaces a symlink at the manifest and at the wrapper instead of writing through it", { skip: process.platform === "win32" && "the manifest and wrapper this asserts are the darwin ones; Windows registers under HKCU (docs/specs/minion-platform.md P6)" }, () => {
  const home = scratch(), root = path.join(scratch(), "usage"), victim = path.join(scratch(), "victim.txt");
  fs.writeFileSync(victim, "precious\n", { mode: 0o644 });
  const mdir = path.join(home, "Library", "Application Support", "Google", "Chrome", "NativeMessagingHosts");
  const bdir = path.join(root, "hub", "bin");
  fs.mkdirSync(mdir, { recursive: true }); fs.mkdirSync(bdir, { recursive: true });
  fs.symlinkSync(victim, path.join(mdir, "com.snowcreeksoftware.minion.json"));
  fs.symlinkSync(victim, path.join(bdir, "host-chrome"));
  const r = spawnSync(process.execPath, [bin, "install", "--browser", "chrome"], { env: { ...process.env, HOME: home, MINION_DATA_DIR: root }, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.readFileSync(victim, "utf8"), "precious\n");
  assertMode(assert, victim, 0o644, "the target was not chmodded");
  for (const f of [path.join(mdir, "com.snowcreeksoftware.minion.json"), path.join(bdir, "host-chrome")]) assert.equal(fs.lstatSync(f).isSymbolicLink(), false, f);
  assertMode(assert, path.join(bdir, "host-chrome"), 0o700);
  assert.equal(JSON.parse(fs.readFileSync(path.join(mdir, "com.snowcreeksoftware.minion.json"), "utf8")).path, path.join(bdir, "host-chrome"));
});

test("install --agents and --browser refuse from a linked worktree, naming the primary checkout", () => {
  const repo = scratch(), wt = path.join(scratch(), "wt");
  const git = (...a) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { stdio: "pipe" });
  git("init", "-q");
  fs.mkdirSync(path.join(repo, "bin"));
  fs.copyFileSync(bin, path.join(repo, "bin", "minion"));
  git("add", "."); git("commit", "-qm", "x"); git("worktree", "add", "-q", "-b", "seat", wt);
  const run = (dir, ...a) => spawnSync(process.execPath, [path.join(dir, "bin", "minion"), "install", ...a], { encoding: "utf8", env: { ...process.env, HOME: scratch() } });
  for (const a of [["--agents"], ["--browser", "chrome"]]) {
    const r = run(wt, ...a);
    assert.equal(r.status, 1, `${a} from the worktree`);
    assert.ok(r.stderr.includes(repo), r.stderr);
  }
  assert.equal(run(repo, "--agents").status, 0, "the primary checkout still installs");
});
