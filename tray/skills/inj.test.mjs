// E49 S55-S58: injection targets are the agents' native global files. Temp HOME only; nothing real is read or written.
// NO-FOLD: file-system resolution logic over a fixture tree.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { injectFile, removeFile } from "./inject.mjs";
import { injectionsState } from "./injections.mjs";
import { CATALOG } from "./injectables.mjs";
import { cleanSkillsRegistry } from "./registry.mjs";

const here = path.dirname(new URL(import.meta.url).pathname);
const assets = path.join(here, "injectables");
const TALLY = CATALOG[0].id;

test("targets: the table drives them; symlinked config folders are one row; a missing file of an installed agent is 'No file yet' and inject creates, remove deletes; an uninstalled agent has no row; project files hide until injected", async () => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "minion-inj-")));
  const w = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
  w(path.join(home, ".claude/CLAUDE.md"), "# mine\n");
  fs.mkdirSync(path.join(home, ".claude-domains/a"), { recursive: true });
  fs.symlinkSync(path.join(home, ".claude/CLAUDE.md"), path.join(home, ".claude-domains/a/CLAUDE.md"));
  w(path.join(home, ".claude-domains/b/CLAUDE.md"), "# separate\n");
  fs.mkdirSync(path.join(home, ".claude-domains/c"), { recursive: true }); // no file: a non-primary folder with none is not listed
  fs.mkdirSync(path.join(home, ".codex"), { recursive: true }); // installed, no AGENTS.md yet; no ~/.grok at all
  w(path.join(home, "proj/CLAUDE.md"), "# project\n"); w(path.join(home, "proj2/CLAUDE.md"), "# project two\n");
  const reg = cleanSkillsRegistry({ version: 1 }); reg.injections = [];
  const roots = [path.join(home, "proj"), path.join(home, "proj2")].map((p) => ({ path: path.join(p, ".claude/skills"), models: ["claude"], source: "project", projectPath: p, dirs: [path.join(p, ".claude/skills")] }));
  const run = () => injectionsState({ home, dataDir: path.join(home, ".minion"), roots, accounts: [], ids: [], logins: [], reg, assetsDir: assets, now: Date.now(), logFiles: (e) => e.logs.map((l) => path.join(home, ".minion", l)), foreignFiles: () => [] });
  let { payload, index } = await run();
  const listed = payload.targets.filter((t) => t.listed);
  assert.deepEqual(listed.map((t) => t.path), ["~/.claude-domains/b/CLAUDE.md", "~/.claude/CLAUDE.md", "~/.codex/AGENTS.md"]);
  const main = payload.targets.find((t) => t.path === "~/.claude/CLAUDE.md");
  assert.deepEqual(main.also, ["~/.claude-domains/a/CLAUDE.md"]); // the symlink is told once, not a row
  assert.deepEqual(main.models, ["claude", "minimax"]);
  assert.equal(payload.targets.find((t) => t.path === "~/.codex/AGENTS.md").marks[TALLY].state, "no-file");
  assert.equal(payload.targets.some((t) => t.path.includes(".grok")), false); // not installed
  assert.deepEqual(payload.targets.filter((t) => !t.listed).map((t) => [t.path, t.scope]).sort(), [["~/proj/CLAUDE.md", "project"], ["~/proj2/CLAUDE.md", "project"]]);
  // inject creates the missing global file with just the block; remove deletes it again
  const codex = index.get(payload.targets.find((t) => t.path === "~/.codex/AGENTS.md").id);
  assert.equal((await injectFile(codex.file, TALLY, { home, assetsDir: assets, dataDir: path.join(home, ".minion") })).result, "written");
  assert.match(fs.readFileSync(codex.file, "utf8"), /minion:skill-tally/);
  assert.equal((await removeFile(codex.file, TALLY)).deleted, true);
  assert.equal(fs.existsSync(codex.file), false);
  // an injected project file always shows
  await injectFile(path.join(home, "proj/CLAUDE.md"), TALLY, { home, assetsDir: assets, dataDir: path.join(home, ".minion") });
  ({ payload } = await run());
  assert.equal(payload.targets.find((t) => t.path === "~/proj/CLAUDE.md").listed, true);
  assert.equal(payload.targets.find((t) => t.path === "~/proj2/CLAUDE.md").listed, false);
});
