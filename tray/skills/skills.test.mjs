// E49 (docs/specs/minion-skills.md): pure logic and fixture trees in a scratch dir; HOME is never touched.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { addRoot, cleanSkillsRegistry, ignoreRoot, mergeRoots, removeRoot, restoreRoot } from "./registry.mjs";
import { foundRoots, MODEL_IDS, ROOTS, INSTRUCTIONS } from "./roots.mjs";
import { classify, coverage, parseFrontmatter, scanSkills, summarize } from "./scan.mjs";
import { aggregate, joinNames, mergeTallies, parseTally, projectKeys, readTallyFiles, skillsUsedBy } from "./tally.mjs";
import { fileState, injectFile, installScripts, LINE, MARKER, removeFile, targetsFor } from "./inject.mjs";

const here = path.dirname(new URL(import.meta.url).pathname);
const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mw-skills-")));
let n = 0;
const fresh = () => { const d = path.join(scratch, `t${n++}`); fs.mkdirSync(d, { recursive: true }); return d; };
const skill = (root, name, body = `---\nname: ${name}\ndescription: does ${name}\n---\nbody`, extra = {}) => {
  const d = path.join(root, name); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, "SKILL.md"), body);
  for (const [f, t] of Object.entries(extra)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); }
  return d;
};
const root = (p, models, over = {}) => ({ path: p, models, source: "user", basis: "disk", found: true, dirs: [p], ...over });

test("frontmatter: plain, quoted, folded and literal scalars, CRLF, missing", () => {
  const rows = [
    ["---\nname: coder\ndescription: Execute coding goals.\n---\n", { name: "coder", description: "Execute coding goals." }],
    ['---\nname: "q: x"\ndescription: \'it\'\'s\'\n---', { name: "q: x", description: "it's" }],
    ["---\nname: f\ndescription: >\n  first line\n  second line\nother: 1\n---", { name: "f", description: "first line second line" }],
    ["---\nname: l\ndescription: |-\n  a\n  b\n---", { name: "l", description: "a\nb" }],
    ["---\r\nname: w\r\ndescription: plain\r\n  continued\r\n---\r\n", { name: "w", description: "plain continued" }],
    ["no frontmatter", {}],
  ];
  for (const [text, want] of rows) assert.deepEqual(parseFrontmatter(text), want, text);
});

test("one folder reached through a symlinked root is one skill used by two models; counts are skills, not paths", async () => {
  const d = fresh();
  const lib = path.join(d, "lib"); skill(lib, "alpha", undefined, { "a.txt": "12345", "node_modules/x.js": "zz" });
  fs.symlinkSync(lib, path.join(d, "claude-skills"));
  const r = await scanSkills([root(path.join(d, "claude-skills"), ["claude"]), root(lib, ["chatgpt"])]);
  assert.equal(r.skills.length, 1);
  const s = r.skills[0];
  assert.deepEqual(s.models, ["claude", "chatgpt"]);
  assert.equal(s.locations.length, 2);
  assert.ok(s.locations.some((l) => l.link === path.join(lib, "alpha")), "the symlinked root's path shows its target");
  assert.equal(s.files, 2, "SKILL.md and a.txt; node_modules is skipped");
  assert.deepEqual(classify(s), { shared: true, only: null });
  assert.equal(summarize(r.skills).total, 1);
  assert.deepEqual(r.roots.map((x) => x.count), [1, 1]);
});

test("same name: identical SKILL.md is one skill with copies, different bytes is a variant; coverage shows has / variant / none", async () => {
  const d = fresh();
  const a = path.join(d, "a"), b = path.join(d, "b"), c = path.join(d, "c");
  skill(a, "pdf"); skill(b, "pdf"); skill(c, "pdf", "---\nname: pdf\ndescription: other\n---\n");
  const r = await scanSkills([root(a, ["claude"]), root(b, ["claude"]), root(c, ["gemini"])]);
  assert.equal(r.skills.length, 2);
  const byId = new Map(r.skills.map((s) => [s.id, s]));
  const same = r.skills.find((s) => s.models.includes("claude"));
  assert.equal(same.folders.length, 2, "copies");
  const other = r.skills.find((s) => s.models.includes("gemini"));
  assert.deepEqual(same.variants, [other.id]);
  const cov = coverage(same, byId);
  assert.deepEqual([cov.claude, cov.gemini, cov.grok], ["has", "variant", "none"]);
  assert.equal(summarize(r.skills).total, 2);
});

test("shared / only classification, nested category folders, .system is built-in, hidden bucket folders and dangling links are skipped", async () => {
  const d = fresh();
  const r1 = path.join(d, "r1"); skill(r1, "solo"); skill(path.join(r1, "cat"), "nested"); skill(path.join(r1, ".system"), "sys");
  skill(path.join(r1, ".bucket-x"), "hidden"); fs.symlinkSync(path.join(d, "missing"), path.join(r1, "dangling"));
  const res = await scanSkills([root(r1, ["grok"])]);
  assert.deepEqual(res.skills.map((s) => s.name).sort(), ["nested", "solo", "sys"]);
  assert.equal(res.skills.find((s) => s.name === "sys").locations[0].source, "built-in");
  assert.deepEqual(classify(res.skills[0]), { shared: false, only: "grok" });
  const sum = summarize(res.skills);
  assert.equal(sum.per.grok.only, 3);
});

test("roots table: every model has a root; patterns expand to existing folders; project roots only inside given project paths; instructions per model", async () => {
  for (const m of MODEL_IDS) { assert.ok(ROOTS.some((r) => r.models.includes(m)), m); assert.ok(INSTRUCTIONS[m]); }
  const home = fresh(); const proj = path.join(fresh(), "proj");
  fs.mkdirSync(path.join(home, ".claude/skills"), { recursive: true });
  for (const x of ["a", "b"]) fs.mkdirSync(path.join(home, ".claude-domains", x, "skills"), { recursive: true });
  fs.mkdirSync(path.join(home, ".claude-domains", ".hidden", "skills"), { recursive: true });
  fs.mkdirSync(path.join(proj, ".grok/skills"), { recursive: true });
  const f = await foundRoots({ home, projectPaths: [proj] });
  assert.equal(f.find((r) => r.path.endsWith("*/skills") && r.path.includes("claude-domains")).dirs.length, 2, "dotfolders never match *");
  assert.equal(f.find((r) => r.source === "project").path, path.join(proj, ".grok/skills"));
  assert.equal(f.filter((r) => r.source === "project").length, 1);
});

test("registry: clean and migrate; add / remove / ignore / restore; an added root that is also found is one root", () => {
  assert.deepEqual(cleanSkillsRegistry(null), { version: 1, roots: [], ignoredRoots: [] });
  assert.deepEqual(cleanSkillsRegistry({ version: 2, roots: [{ path: "/a", model: "claude" }] }).roots, [], "unknown version reads empty");
  const c = cleanSkillsRegistry({ version: 1, roots: [{ path: "/a", model: "claude", added: 5 }, { path: "rel", model: "claude" }, { path: "/a", model: "grok" }, { path: "/b", models: ["x", "grok", "grok"] }, { path: "/c", model: "nobody" }], ignoredRoots: ["/i", { path: "/i" }, { path: "no" }], extra: 1 });
  assert.deepEqual(c.roots, [{ path: "/a", models: ["claude"], added: 5 }, { path: "/b", models: ["grok"], added: 0 }]);
  assert.deepEqual(c.ignoredRoots, [{ path: "/i", at: 0 }]);
  let r = addRoot(c, "/d", ["gemini", "chatgpt"], 9);
  assert.deepEqual(r.roots.at(-1), { path: "/d", models: ["gemini", "chatgpt"], added: 9 });
  assert.equal(addRoot(r, "/e", ["nope"]).roots.length, r.roots.length, "no model, no root");
  r = ignoreRoot(r, "/found"); assert.equal(r.ignoredRoots.at(-1).path, "/found");
  assert.equal(restoreRoot(r, "/found").ignoredRoots.some((i) => i.path === "/found"), false);
  assert.equal(removeRoot(r, "/d").roots.some((x) => x.path === "/d"), false);
  const found = [root("/h/.agents/skills", ["chatgpt"]), root("/h/x/*/skills", ["claude"], { dirs: ["/h/x/1/skills"] })];
  const merged = mergeRoots(found, { roots: [{ path: "/h/.agents/skills", models: ["gemini"], added: 1 }, { path: "/h/x/1/skills", models: ["grok"], added: 2 }, { path: "/z", models: ["grok"], added: 3 }], ignoredRoots: [] });
  assert.equal(merged.roots.length, 3, "two added roots merged into the found ones, one stands alone");
  assert.deepEqual(merged.roots[0].models, ["chatgpt", "gemini"]); assert.ok(merged.roots[0].added);
  assert.deepEqual(merged.roots[1].models, ["claude", "grok"]);
});

test("ignoring a found root removes only the skills that root alone reached", async () => {
  const d = fresh();
  const a = path.join(d, "a"), b = path.join(d, "b");
  skill(a, "both"); skill(a, "only-a"); fs.mkdirSync(b, { recursive: true });
  fs.symlinkSync(path.join(a, "both"), path.join(b, "both"), "dir");
  const found = [root(a, ["claude"]), root(b, ["gemini"])];
  const run = async (ignored) => scanSkills(mergeRoots(found, { roots: [], ignoredRoots: ignored }).roots);
  const all = await run([]);
  assert.deepEqual(all.skills.map((s) => [s.name, s.models.join()]), [["both", "claude,gemini"], ["only-a", "claude"]]);
  const noA = await run([{ path: a, at: 1 }]);
  assert.deepEqual(noA.skills.map((s) => [s.name, s.models.join()]), [["both", "gemini"]], "'both' stays through b; 'only-a' goes");
});

test("tally: union-merge duplicates take the max count and latest date; malformed lines and aged lines; cap", () => {
  const m = parseTally("pm proj bigmac 3 2026-12-01\npm proj bigmac 5 2026-11-01\npm proj bigmac 4 2026-12-09\ngarbage\npm * bigmac 7 2026-10-01\nx y z notnum 2026-01-01\nbad/name p m 1 2026-01-01\nsolo - m 2 2026-12-02\n");
  assert.deepEqual(m.get("pm proj bigmac"), { skill: "pm", project: "proj", machine: "bigmac", count: 5, date: "2026-12-09" });
  assert.equal(m.size, 3);
  assert.equal(parseTally("a p m 1 2026-01-01\na p m2 1 2026-01-01\n", 1).size, 1, "cap on lines");
  const a = aggregate(m).get("pm");
  assert.deepEqual([a.uses, a.last, a.older.uses, a.projects.get("proj").uses], [12, "2026-12-09", 7, 5]);
});

test("tally: several files dedupe by key (max), a repo reached twice by realpath is read once, unreadable files are skipped", async () => {
  const d = fresh();
  const f1 = path.join(d, "one.log"), f2 = path.join(d, "two.log");
  fs.writeFileSync(f1, "pm p m 4 2026-12-01\ncoder p m 1 2026-12-01\n"); fs.writeFileSync(f2, "pm p m 6 2026-12-05\ncoder q m 2 2026-12-02\n");
  fs.symlinkSync(f1, path.join(d, "link.log"));
  const r = await readTallyFiles([f1, f2, path.join(d, "link.log"), path.join(d, "nope.log")]);
  assert.equal(r.files, 2);
  assert.equal(r.merged.get("pm p m").count, 6);
  assert.equal(aggregate(r.merged).get("coder").uses, 3);
  assert.equal(mergeTallies([parseTally("a p m 1 2026-01-01\n"), parseTally("a p m 1 2026-01-01\n")]).get("a p m").count, 1, "the same key twice is not summed");
});

test("tally: name matching (plugin:skill when exactly one) and project mapping by group name or any copy's folder name", () => {
  const agg = aggregate(parseTally("deep-research p m 2 2026-12-01\nplug:pdf p m 3 2026-12-01\nplug:none p m 1 2026-12-01\nghost p m 4 2026-12-02\nplug:docx p m 1 2026-12-01\ndocx p m 1 2026-12-01\n"));
  const { byName, unmatched } = joinNames(agg, new Map([["deep-research", 1], ["pdf", 1], ["docx", 2]]));
  assert.deepEqual([...byName.keys()].sort(), ["deep-research", "docx", "pdf"]);
  assert.equal(byName.get("pdf").uses, 3);
  assert.equal(byName.get("docx").uses, 2, "docx and plug:docx are one name");
  assert.deepEqual([...unmatched.keys()].sort(), ["ghost", "plug:none"]);
  const group = { name: "Minion", copies: [{ path: "/a/minion-wt" }, { path: "/b/mw" }] };
  assert.ok(projectKeys(group).has("mw"));
  const a2 = aggregate(parseTally("coder minion-wt m 2 2026-12-01\ncoder mw m 3 2026-12-04\npm other m 9 2026-12-01\nghost mw m 1 2026-12-03\n"));
  const j = joinNames(a2, new Map([["coder", 1], ["pm", 1]]));
  assert.deepEqual(skillsUsedBy(group, j.byName, j.unmatched), [{ name: "coder", uses: 5, last: "2026-12-04" }, { name: "ghost", uses: 1, last: "2026-12-03" }]);
});

// ---- inject (temp dirs only) ----
const scripts = path.join(here, "tally");
test("inject: append to an existing file, idempotent second inject, backup kept once, remove restores the original bytes", async () => {
  const d = fresh(); const home = path.join(d, "home"); fs.mkdirSync(home);
  const f = path.join(d, "CLAUDE.md");
  for (const orig of ["# rules\nbe kind\n", "no trailing newline", ""]) {
    fs.writeFileSync(f, orig, { mode: 0o640 }); fs.rmSync(f + ".minion-bak", { force: true });
    const a = await injectFile(f, { home, scriptsDir: scripts });
    assert.equal(a.result, "written");
    const text = fs.readFileSync(f, "utf8");
    assert.ok(text.endsWith(LINE + "\n") && text.startsWith(orig));
    assert.equal(fs.statSync(f).mode & 0o777, 0o640, "mode kept");
    assert.equal(fs.readFileSync(f + ".minion-bak", "utf8"), orig);
    assert.equal((await injectFile(f, { home, scriptsDir: scripts })).result, "present");
    assert.equal(fs.readFileSync(f, "utf8"), text, "no second line");
    assert.equal((await removeFile(f)).result, "removed");
    assert.equal(fs.readFileSync(f, "utf8"), orig, JSON.stringify(orig));
  }
  assert.ok(fs.existsSync(path.join(home, ".minion/skill-tally.sh")) && fs.existsSync(path.join(home, ".minion/skill-tally.ps1")));
});

test("inject: a missing file is created and removing it deletes it; a pre-existing skill-tally mention counts as tallying; a symlink writes to its target", async () => {
  const d = fresh(); const home = path.join(d, "home"); fs.mkdirSync(home);
  const created = path.join(d, "AGENTS.md");
  assert.deepEqual(await fileState(created), { exists: false, real: created, link: null, tallying: false });
  assert.equal((await injectFile(created, { home, scriptsDir: scripts })).created, true);
  assert.equal(fs.readFileSync(created, "utf8"), LINE + "\n");
  await removeFile(created); assert.equal(fs.existsSync(created), false);
  const mention = path.join(d, "GEMINI.md"); fs.writeFileSync(mention, "run ~/src/iahp/_shared/skill-tally.sh x\n");
  assert.equal((await fileState(mention)).tallying, true);
  assert.equal((await injectFile(mention, { home, scriptsDir: scripts })).result, "present");
  assert.equal(fs.readFileSync(mention, "utf8"), "run ~/src/iahp/_shared/skill-tally.sh x\n");
  const target = path.join(d, "shared.md"), link = path.join(d, "domain.md"); fs.writeFileSync(target, "x\n"); fs.symlinkSync(target, link);
  const st = await fileState(link); assert.equal(st.link, target);
  const res = await injectFile(link, { home, scriptsDir: scripts });
  assert.equal(res.target, target); assert.ok(fs.lstatSync(link).isSymbolicLink()); assert.ok(fs.readFileSync(target, "utf8").includes(MARKER));
  assert.equal((await injectFile(path.join(d, "nofolder", "A.md"), { home, scriptsDir: scripts })).result, "failed");
  assert.equal((await injectFile(path.join(d, "x"), { home, scriptsDir: path.join(d, "no-scripts") })).result, "failed", "no scripts to install, no write");
  assert.equal(fs.existsSync(path.join(d, "x")), false);
});

test("inject targets: one file per model rule, deduped; built-in and plugin libraries are not instructed; install is idempotent", async () => {
  const home = "/h";
  const t = targetsFor([
    root("/h/.claude/skills", ["claude", "minimax", "grok"]), root("/h/.claude-domains/*/skills", ["claude", "minimax"], { dirs: ["/h/.claude-domains/a/skills", "/h/.claude-domains/b/skills"] }),
    root("/h/.agents/skills", ["chatgpt", "grok"]), root("/h/.grok/bundled/skills", ["grok"], { source: "built-in" }),
    root("/p/.claude/skills", ["claude"], { source: "project", projectPath: "/p" }),
  ], home);
  assert.deepEqual(t.map((x) => x.file).sort(), ["/h/.claude-domains/a/CLAUDE.md", "/h/.claude-domains/b/CLAUDE.md", "/h/.claude/CLAUDE.md", "/h/.codex/AGENTS.md", "/h/.grok/AGENTS.md", "/p/CLAUDE.md"]);
  assert.deepEqual(t.find((x) => x.file === "/h/.grok/AGENTS.md").models, ["grok"]);
  const d = fresh();
  assert.deepEqual((await installScripts(d, scripts)).length, 2);
  assert.deepEqual(await installScripts(d, scripts), [], "second install changes nothing");
});

// ---- the portable scripts ----
const shells = ["/bin/dash", "/bin/sh"].filter((s) => fs.existsSync(s));
const tree = (dir) => fs.readdirSync(dir, { recursive: true }).sort();
test("skill-tally.sh: dash -n clean; increments and creates only its log; bad name and git-less dir exit 0 silently", () => {
  if (fs.existsSync("/bin/dash")) execFileSync("/bin/dash", ["-n", path.join(scripts, "skill-tally.sh")]);
  for (const sh of shells) {
    const home = fresh(), cwd = fresh();
    const run = (...a) => spawnSync(sh, [path.join(scripts, "skill-tally.sh"), ...a], { env: { PATH: process.env.PATH, HOME: home }, cwd, encoding: "utf8" });
    for (const r of [run("coder"), run("coder"), run("bad name!"), run("../x"), run("")]) { assert.equal(r.status, 0); assert.equal(r.stdout + r.stderr, ""); }
    const lines = fs.readFileSync(path.join(home, ".minion/skill-tally.log"), "utf8").trim().split("\n");
    assert.equal(lines.length, 1, sh);
    assert.match(lines[0], new RegExp(`^coder ${path.basename(cwd)} [a-z0-9_.-]+ 2 \\d{4}-\\d\\d-\\d\\d$`));
    assert.deepEqual(tree(home), [".minion", ".minion/skill-tally.log"], "nothing else written: no lock or temp left");
    assert.ok(parseTally(fs.readFileSync(path.join(home, ".minion/skill-tally.log"), "utf8")).size === 1, "the app's parser reads it");
    run("pm", "weird project name"); assert.ok(/^pm - /m.test(fs.readFileSync(path.join(home, ".minion/skill-tally.log"), "utf8")), "invalid project becomes -");
  }
});

test("skill-tally.sh: a held lock skips fast and exits 0; a read-only folder exits 0; the cap skips the write", () => {
  const home = fresh(), run = (h, ...a) => { const t = Date.now(); const r = spawnSync("/bin/sh", [path.join(scripts, "skill-tally.sh"), ...a], { env: { PATH: process.env.PATH, HOME: h }, encoding: "utf8" }); return { r, ms: Date.now() - t }; };
  fs.mkdirSync(path.join(home, ".minion/.skill-tally.lock"), { recursive: true });
  const held = run(home, "coder", "p");
  assert.equal(held.r.status, 0); assert.ok(held.ms < 1000, `${held.ms} ms`);
  assert.equal(fs.existsSync(path.join(home, ".minion/skill-tally.log")), false);
  fs.chmodSync(path.join(home, ".minion"), 0o500);
  assert.equal(run(home, "coder", "p").r.status, 0);
  fs.chmodSync(path.join(home, ".minion"), 0o700);
  fs.rmdirSync(path.join(home, ".minion/.skill-tally.lock"));
  fs.writeFileSync(path.join(home, ".minion/skill-tally.log"), Array.from({ length: 5000 }, (_, i) => `s${i} p m 1 2026-01-01`).join("\n") + "\n");
  run(home, "coder", "p");
  assert.equal(fs.readFileSync(path.join(home, ".minion/skill-tally.log"), "utf8").includes("coder"), false, "over the cap nothing is written");
});

test("skill-tally.ps1 (not executed here): no dynamic code or network, whole body in try/catch, exits 0", () => {
  const ps = fs.readFileSync(path.join(scripts, "skill-tally.ps1"), "utf8");
  for (const bad of [/Invoke-Expression/i, /\biex\b/i, /Invoke-WebRequest|Invoke-RestMethod|Net\.WebClient|curl|wget|Start-BitsTransfer/i, /Start-Process/i, /Remove-Item\s+-Recurse/i]) assert.ok(!bad.test(ps), String(bad));
  assert.match(ps, /^try \{/m); assert.match(ps, /\} catch \{ \}\s*\nexit 0\s*$/);
  assert.match(ps, /\$ErrorActionPreference = 'SilentlyContinue'/);
});
