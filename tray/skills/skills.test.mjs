// E49 (docs/specs/minion-skills.md): pure logic and fixture trees in a scratch dir; HOME is never touched.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { addRoot, cleanInjectOptions, cleanSkillsRegistry, dropInjection, ignoreRoot, mergeRoots, recordInjection, removeRoot, restoreRoot } from "./registry.mjs";
import { foundRoots, MODEL_IDS, ROOTS, INSTRUCTIONS } from "./roots.mjs";
import { classify, coverage, parseFrontmatter, scanSkills, summarize } from "./scan.mjs";
import { aggregate, joinNames, mergeTallies, parseTally, projectKeys, readTallyFiles, skillsUsedBy } from "./tally.mjs";
import { assetStatus, fileState, injectFile, installAssets, placeLine, removeFile, restoreBackup, targetsFor } from "./inject.mjs";
import { CATALOG, filesFor, lineOf, markerOf, optionsFor, validateCatalog } from "./injectables.mjs";
import { injectionsState } from "./injections.mjs";
import { linkAccounts } from "./accounts.mjs";
import { sinceUsage } from "./tally.mjs";

const here = path.dirname(new URL(import.meta.url).pathname);
const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "minion-skills-")));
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
  assert.equal(s.locations.length, 1, "DEDUP-1: one row per real folder, models unioned");
  assert.equal(s.locations[0].also, 1);
  assert.deepEqual(s.locations[0].alsoPaths, [path.join(d, "claude-skills", "alpha")], "the other path that reaches it is listed, not a second row");
  assert.equal(s.files, 2, "SKILL.md and a.txt; node_modules is skipped");
  assert.deepEqual(classify(s), { shared: true, only: null });
  assert.equal(summarize(r.skills).total, 1);
  assert.deepEqual(r.roots.map((x) => x.count), [1, 1]);
});

test("DEDUP-1: roots and glob links that reach one real folder are one row; ignore acts on the real folder", async () => {
  const d = fresh(), home = d;
  const lib = path.join(d, "src", "lib"); fs.mkdirSync(lib, { recursive: true });
  const own = path.join(d, "dom", "b", "skills"); fs.mkdirSync(own, { recursive: true });
  fs.mkdirSync(path.join(d, "dom", "a"), { recursive: true }); fs.symlinkSync(lib, path.join(d, "dom", "a", "skills"));
  fs.mkdirSync(path.join(d, "dom", "c"), { recursive: true }); fs.symlinkSync(lib, path.join(d, "dom", "c", "skills"));
  fs.mkdirSync(path.join(d, ".claude")); fs.symlinkSync(lib, path.join(d, ".claude", "skills"));
  fs.mkdirSync(path.join(d, ".agents")); fs.symlinkSync(lib, path.join(d, ".agents", "skills"));
  const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
  const dirs = (...n) => n.map((x) => path.join(d, x));
  const found = [
    root(path.join(d, ".claude", "skills"), ["claude", "grok"]),
    root(path.join(d, "dom", "*", "skills"), ["claude"], { dirs: dirs("dom/a/skills", "dom/b/skills", "dom/c/skills") }),
    root(path.join(d, ".agents", "skills"), ["chatgpt", "grok"]),
  ];
  const { roots } = mergeRoots(found, { roots: [{ path: lib, models: ["gemini"], added: 1 }], ignoredRoots: [] }, real, real(home));
  assert.equal(roots.length, 2, "the two concrete roots, the added one and two of the glob's three links are one row; the glob keeps its own folder");
  const [one, glob] = roots;
  assert.equal(one.path, real(lib));
  assert.deepEqual(one.models.sort(), ["chatgpt", "claude", "gemini", "grok"]);
  assert.ok(one.added && one.alsoPaths.length >= 4, "the links are listed");
  assert.equal(glob.dirs.length, 1, "distinct real folders, not 3");
  assert.equal(glob.dirs[0], real(own));
  // ignoring the row (every path it carries) hides the folder under every name
  const ig = ignoreRoot(emptyReg(), one.paths[0]);
  const files = targetsFor((await scanSkills(roots, { home })).roots, d).map((t) => t.file);
  assert.ok(files.includes(path.join(d, ".claude", "CLAUDE.md")) && files.includes(path.join(d, "dom", "a", "CLAUDE.md")), "instruction files still follow each link path");
  const r2 = mergeRoots(found, ig, real, real(home));
  assert.equal(r2.roots.length, 1);
  assert.equal(r2.ignored.length, 1);
});
const emptyReg = () => ({ roots: [], ignoredRoots: [], injections: [], injectOptions: {} });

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
  assert.deepEqual(cleanSkillsRegistry(null), { version: 1, roots: [], ignoredRoots: [], injections: [], injectOptions: {} });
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
const assets = path.join(here, "injectables");
const TALLY = "skill-tally", LINE = lineOf(CATALOG[0]), MARKER = markerOf(TALLY);
// A second, made-up injectable: only here, never in the shipped table (S32).
const EXAMPLE = { id: "example-note", name: "Example note", description: "A made-up injectable for the tests.", text: "Say hello once.", files: [{ name: "note.txt" }, { name: "a.sh", kind: "sh" }, { name: "a.ps1", kind: "ps1" }], logs: ["example-note/log"], detectForeign: [/say-hello-elsewhere/] };
const TWO = [...CATALOG, EXAMPLE];
const exampleAssets = () => { const d = fresh(); fs.mkdirSync(path.join(d, EXAMPLE.id)); for (const f of EXAMPLE.files) fs.writeFileSync(path.join(d, EXAMPLE.id, f.name), f.name); return d; };
const mkHome = () => { const d = fresh(), home = path.join(d, "home"); fs.mkdirSync(home); return { d, home }; };

test("inject: append, idempotent, one backup, remove restores the original bytes; options: top after front matter, no backup, sh-only install", async () => {
  const { d, home } = mkHome();
  const f = path.join(d, "CLAUDE.md");
  const ctx = { home, assetsDir: assets, dataDir: path.join(home, ".minion") };
  for (const orig of ["# rules\nbe kind\n", "no trailing newline", ""]) {
    fs.writeFileSync(f, orig, { mode: 0o640 }); fs.rmSync(f + ".minion-bak", { force: true });
    assert.equal((await injectFile(f, TALLY, ctx)).result, "written");
    const text = fs.readFileSync(f, "utf8");
    assert.ok(text.endsWith(LINE + "\n") && text.startsWith(orig));
    assert.equal(fs.statSync(f).mode & 0o777, 0o640, "mode kept");
    assert.equal(fs.readFileSync(f + ".minion-bak", "utf8"), orig);
    assert.equal((await injectFile(f, TALLY, ctx)).result, "present");
    assert.equal(fs.readFileSync(f, "utf8"), text, "no second line");
    assert.equal((await removeFile(f, TALLY)).result, "removed");
    assert.equal(fs.readFileSync(f, "utf8"), orig, JSON.stringify(orig));
  }
  assert.ok(fs.existsSync(path.join(home, ".minion/skill-tally/skill-tally.sh")) && fs.existsSync(path.join(home, ".minion/skill-tally/skill-tally.ps1")), "installed in the injectable's own folder");
  // top placement goes after front matter and comes out byte for byte; with or without front matter, a final newline or not
  const options = { "*": { placement: "top", backup: false } };
  for (const orig of ["---\nname: x\n---\n# body\n", "---\nname: x\n---", "plain\ntext\n"]) {
    fs.writeFileSync(f, orig); fs.rmSync(f + ".minion-bak", { force: true });
    await injectFile(f, TALLY, { ...ctx, options });
    const text = fs.readFileSync(f, "utf8");
    if (orig.startsWith("---")) assert.ok(text.startsWith("---\nname: x\n---\n" + LINE + "\n"), JSON.stringify(text)); else assert.ok(text.startsWith(LINE + "\n"));
    assert.equal(fs.existsSync(f + ".minion-bak"), false, "backup off: none kept");
    await removeFile(f, TALLY);
    assert.equal(fs.readFileSync(f, "utf8"), orig.endsWith("\n") || !orig.startsWith("---") ? orig : orig + "\n", JSON.stringify(orig));
  }
  assert.equal(placeLine("a\n", "L", "top"), "L\n\na\n"); assert.equal(placeLine("", "L", "top"), "L\n");
  // sh-only: only the sh script is installed; the option is per injectable
  const home2 = mkHome().home;
  await installAssets(home2, CATALOG[0], assets, optionsFor({ [TALLY]: { scripts: "sh" } }, TALLY), path.join(home2, ".minion"));
  assert.deepEqual(fs.readdirSync(path.join(home2, ".minion", TALLY)), ["skill-tally.sh"]);
  assert.deepEqual(filesFor(CATALOG[0], optionsFor({ "*": { scripts: "ps1" } }, TALLY)).map((x) => x.name), ["skill-tally.ps1"]);
  assert.equal((await assetStatus(home2, CATALOG[0], assets, optionsFor(null, TALLY), path.join(home2, ".minion"))).state, "stale", "one of two installed");
  assert.equal((await assetStatus(home2, CATALOG[0], assets, optionsFor({ [TALLY]: { scripts: "sh" } }, TALLY), path.join(home2, ".minion"))).state, "current");
  assert.deepEqual((await installAssets(home2, CATALOG[0], assets, undefined, path.join(home2, ".minion"))).length, 1, "the missing one now");
  assert.deepEqual(await installAssets(home2, CATALOG[0], assets, undefined, path.join(home2, ".minion")), [], "second install changes nothing");
});

test("inject: a missing file is created and removing it deletes it; a foreign tally mention is present and never removable; a symlink writes to its target", async () => {
  const { d, home } = mkHome();
  const ctx = { home, assetsDir: assets, dataDir: path.join(home, ".minion") };
  const created = path.join(d, "AGENTS.md");
  const none = await fileState(created, undefined, home, path.join(home, ".minion"));
  assert.deepEqual([none.exists, none.real, none.link, none.backup], [false, created, null, false]);
  assert.equal((await injectFile(created, TALLY, ctx)).created, true);
  assert.equal(fs.readFileSync(created, "utf8"), LINE + "\n");
  await removeFile(created, TALLY); assert.equal(fs.existsSync(created), false);
  const mention = path.join(d, "GEMINI.md"), text = "run ~/src/acme/_shared/skill-tally.sh x\n"; fs.writeFileSync(mention, text);
  assert.deepEqual((await fileState(mention, undefined, home, path.join(home, ".minion"))).marks[TALLY], { injected: false, foreign: true, stale: false });
  assert.equal((await injectFile(mention, TALLY, ctx)).result, "present");
  assert.equal((await removeFile(mention, TALLY)).result, "absent", "not Minion's line: nothing to remove");
  assert.equal(fs.readFileSync(mention, "utf8"), text);
  const target = path.join(d, "shared.md"), link = path.join(d, "domain.md"); fs.writeFileSync(target, "x\n"); fs.symlinkSync(target, link);
  assert.equal((await fileState(link, undefined, home, path.join(home, ".minion"))).link, target);
  const res = await injectFile(link, TALLY, ctx);
  assert.equal(res.target, target); assert.ok(fs.lstatSync(link).isSymbolicLink()); assert.ok(fs.readFileSync(target, "utf8").includes(MARKER));
  assert.equal((await injectFile(path.join(d, "nofolder", "A.md"), TALLY, ctx)).result, "failed");
  assert.equal((await injectFile(path.join(d, "x"), TALLY, { home, assetsDir: path.join(d, "no-assets"), dataDir: path.join(home, ".minion") })).result, "failed", "no files to install, no write");
  assert.equal(fs.existsSync(path.join(d, "x")), false);
  assert.equal((await injectFile(link, "nope", ctx)).result, "failed");
});

test("two injectables in one file: each has its own marker, one removes alone, one backup, restore only when none is left", async () => {
  const { d, home } = mkHome();
  const ctx = { home, assetsDir: assets, dataDir: path.join(home, ".minion"), catalog: TWO }, f = path.join(d, "CLAUDE.md"), orig = "# rules\n";
  const ex = exampleAssets(); fs.writeFileSync(f, orig);
  assert.equal((await injectFile(f, TALLY, ctx)).result, "written");
  assert.equal((await injectFile(f, EXAMPLE.id, { ...ctx, assetsDir: ex })).result, "written");
  const both = fs.readFileSync(f, "utf8");
  assert.equal(both, `${orig}\n${LINE}\n\n${lineOf(EXAMPLE)}\n`);
  assert.equal(fs.readFileSync(f + ".minion-bak", "utf8"), orig, "one backup: before Minion's first change of any kind, not after the first injectable");
  assert.deepEqual(fs.readdirSync(path.join(home, ".minion/example-note")).sort(), ["a.ps1", "a.sh", "note.txt"]);
  assert.equal((await restoreBackup(f, { catalog: TWO })).result, "failed", "still injected");
  assert.equal((await removeFile(f, TALLY, { catalog: TWO })).result, "removed");
  assert.equal(fs.readFileSync(f, "utf8"), `${orig}\n${lineOf(EXAMPLE)}\n`, "the other line is untouched");
  assert.deepEqual(Object.entries((await fileState(f, TWO)).marks).map(([k, v]) => [k, v.injected]), [[TALLY, false], [EXAMPLE.id, true]]);
  assert.equal((await removeFile(f, EXAMPLE.id, { catalog: TWO })).result, "removed");
  assert.equal(fs.readFileSync(f, "utf8"), orig);
  // restore: edits made since are lost, the backup is used up
  await injectFile(f, TALLY, ctx); fs.appendFileSync(f, "my later edit\n"); await removeFile(f, TALLY);
  assert.equal(fs.readFileSync(f, "utf8"), orig + "my later edit\n");
  assert.equal((await restoreBackup(f)).result, "restored");
  assert.equal(fs.readFileSync(f, "utf8"), orig); assert.equal(fs.existsSync(f + ".minion-bak"), false);
  assert.equal((await restoreBackup(f)).result, "failed", "no backup left");
  // top and end lines in one file come out independently
  fs.writeFileSync(f, "a\nb\n");
  await injectFile(f, TALLY, { ...ctx, options: { [TALLY]: { placement: "top" } } }); await injectFile(f, EXAMPLE.id, { ...ctx, assetsDir: ex });
  await removeFile(f, TALLY, { catalog: TWO }); assert.equal(fs.readFileSync(f, "utf8"), `a\nb\n\n${lineOf(EXAMPLE)}\n`);
  await removeFile(f, EXAMPLE.id, { catalog: TWO }); assert.equal(fs.readFileSync(f, "utf8"), "a\nb\n");
  // a file Minion created and two lines in it: removing both deletes it; no backup of a file that did not exist
  const c = path.join(d, "NEW.md");
  await injectFile(c, TALLY, ctx); await injectFile(c, EXAMPLE.id, { ...ctx, assetsDir: ex });
  assert.equal(fs.existsSync(c + ".minion-bak"), false);
  await removeFile(c, TALLY, { catalog: TWO }); assert.equal(fs.readFileSync(c, "utf8"), lineOf(EXAMPLE) + "\n");
  assert.equal((await removeFile(c, EXAMPLE.id, { catalog: TWO })).deleted, true);
});

test("catalog: the shipped table is sound and each entry's assets exist; a bad table is reported; adding one is one entry", () => {
  assert.deepEqual(validateCatalog(CATALOG), []);
  for (const e of TWO) assert.match(markerOf(e.id), /^<!-- minion:[a-z][a-z0-9-]* -->$/);
  for (const f of CATALOG[0].files) assert.ok(fs.existsSync(path.join(assets, CATALOG[0].id, f.name)), f.name);
  assert.deepEqual(validateCatalog(TWO), []);
  const bad = validateCatalog([CATALOG[0], { ...CATALOG[0] }, { id: "Bad Id", name: "x", description: "y", text: "a\nb" }, { id: "has-marker", name: "x", description: "y", text: "<!-- minion:x --> hi" }]);
  assert.equal(bad.length, 4); assert.ok(bad.some((b) => /duplicate/.test(b)) && bad.some((b) => /id must match/.test(b)) && bad.some((b) => /one line/.test(b)) && bad.some((b) => /marker/.test(b)));
});

test("registry: injections and per-injectable options clean, and the first shapes migrate", () => {
  const r = cleanSkillsRegistry({ version: 1, injections: [{ path: "/a/CLAUDE.md", at: 5 }, { id: "example-note", path: "/a/CLAUDE.md", at: 7 }, { id: "BAD", path: "/b", at: 1 }, { id: TALLY, path: "rel", at: 1 }, { id: TALLY, path: "/a/CLAUDE.md", at: 9 }],
    injectOptions: { scripts: "sh", placement: "top", backup: false } });
  assert.deepEqual(r.injections, [{ id: TALLY, path: "/a/CLAUDE.md", at: 5 }, { id: "example-note", path: "/a/CLAUDE.md", at: 7 }], "an id-less record was the tally; a duplicate and bad rows drop");
  assert.deepEqual(r.injectOptions, { "*": { placement: "top", backup: false }, [TALLY]: { scripts: "sh" } }, "the flat first shape: placement and backup became the defaults, scripts the tally's");
  assert.deepEqual(cleanInjectOptions({ "*": { placement: "middle", backup: "yes" }, [TALLY]: { scripts: "ps1", junk: 1 }, "Bad Id": { backup: true } }), { [TALLY]: { scripts: "ps1" } });
  assert.deepEqual(cleanSkillsRegistry({ version: 1 }).injections, []);
  const rec = recordInjection(r, TALLY, "/a/CLAUDE.md", 11); assert.equal(rec.injections.find((x) => x.id === TALLY).at, 11); assert.equal(rec.injections.length, 2);
  assert.equal(dropInjection(rec, TALLY, "/a/CLAUDE.md").injections.length, 1);
  assert.deepEqual(optionsFor({ "*": { placement: "top" }, [TALLY]: { backup: false } }, TALLY), { placement: "top", backup: false, scripts: "both" });
});

test("injections: one file two accounts is one target counted once; accounts without a file say why; uses since the injection", async () => {
  const { d, home } = mkHome();
  const claude = path.join(home, ".claude"), dom = path.join(home, ".claude-domains", "x"), gem = path.join(home, ".gemini");
  for (const p of [path.join(claude, "skills"), path.join(dom, "skills"), gem]) fs.mkdirSync(p, { recursive: true });
  fs.writeFileSync(path.join(claude, "CLAUDE.md"), "# mine\n"); fs.symlinkSync(path.join(claude, "CLAUDE.md"), path.join(dom, "CLAUDE.md"));
  fs.writeFileSync(path.join(gem, "GEMINI.md"), "see ~/src/acme/_shared/skill-tally.sh\n");
  const logs = [{ provider: "claude", identity: "u1", dir: claude }, { provider: "claude", identity: "u1", dir: dom }, { provider: "gemini", identity: "g1" }];
  const accounts = [{ id: "a1", provider: "claude", name: "Work" }, { id: "a2", provider: "claude", name: "Home" }, { id: "a3", provider: "minimax", name: "Key" }, { id: "a4", provider: "gemini", name: "G" }, { id: "a5", provider: "grok", name: "Lost" }];
  const ids = ["u1", "u1", "", "g1", "nobody"];
  const links = linkAccounts(accounts, ids, logs, home);
  assert.deepEqual(links.map((l) => l.files.length), [2, 2, 0, 1, 0]);
  assert.match(links[2].why, /MiniMax/); assert.match(links[4].why, /No login folder/);
  const reg = cleanSkillsRegistry({ version: 1 }); reg.injections = [];
  const at = new Date(2026, 11, 5, 10).getTime(), now = new Date(2026, 11, 11, 12).getTime();
  // the tally's own log: the new path and the old one (before the move), one key counted once
  const lf = path.join(home, ".minion/skill-tally/skill-tally.log"), old = path.join(home, ".minion/skill-tally.log");
  fs.mkdirSync(path.dirname(lf), { recursive: true });
  fs.writeFileSync(lf, "coder p1 mac 3 2026-12-08\npm p1 mac 2 2026-12-06\nold p1 mac 9 2026-11-01\n"); fs.writeFileSync(old, "coder p1 mac 2 2026-12-07\nqa p2 mac 1 2026-12-09\n");
  const run = (reg2) => injectionsState({ home, dataDir: path.join(home, ".minion"), roots: [{ path: path.join(claude, "skills"), models: ["claude", "minimax"], source: "user", dirs: [path.join(claude, "skills")] }], accounts, ids, logins: logs, reg: reg2, assetsDir: assets, now,
    logFiles: (e) => e.logs.map((l) => path.join(home, ".minion", l)), foreignFiles: () => [] });
  let { payload, index } = await run(reg);
  const cl = payload.targets.filter((t) => t.path === "~/.claude/CLAUDE.md");
  assert.equal(cl.length, 1, "the symlinked domain file and ~/.claude/CLAUDE.md are one target");
  assert.deepEqual(cl[0].accounts.sort(), ["a1", "a2"]); assert.deepEqual(cl[0].models, ["claude", "minimax"]);
  assert.deepEqual(payload.targets.map((t) => t.path), ["~/.claude/CLAUDE.md", "~/.gemini/GEMINI.md"], "a library and account files, deduped");
  assert.deepEqual(payload.accounts.map((a) => a.targets.length), [1, 1, 0, 1, 0]);
  assert.equal(payload.catalog[0].counts.total, 2); assert.equal(payload.catalog[0].counts.injected, 0);
  assert.equal(payload.targets[1].marks[TALLY].state, "foreign", "the acme mention: tallying via another, never removable");
  assert.equal(payload.targets[0].marks[TALLY].state, "not-injected");
  // inject for real into the temp tree, record it, and the since-injection numbers follow
  const t0 = index.get(cl[0].id);
  assert.equal((await injectFile(t0.file, TALLY, { home, assetsDir: assets })).result, "written");
  ({ payload } = await run(recordInjection(reg, TALLY, t0.real, at)));
  const c0 = payload.catalog[0], tr = payload.track[TALLY];
  assert.equal(c0.counts.injected, 1); assert.equal(payload.targets[0].marks[TALLY].atKnown, true);
  assert.equal(tr.total, 15, "coder 3 (the larger of the two paths) + pm 2 + old 9 + qa 1: every key once");
  const s = tr.perTarget[cl[0].id];
  assert.deepEqual([s.uses, s.last, s.since, s.quiet], [6, "2026-12-09", "2026-12-05", false], "only keys last used on or after the injection day");
  assert.deepEqual(s.top.map((x) => [x.name, x.uses]), [["coder", 3], ["pm", 2], ["qa", 1]]);
  assert.deepEqual(tr.groups[`account:a1`], s); assert.deepEqual(tr.groups[`account:a2`], s); assert.deepEqual(tr.groups["model:minimax"], s); assert.equal(tr.groups["all"].uses, 6, "one set, counted once");
  assert.equal(tr.groups["model:gemini"], undefined);
  // injected a week ago and nothing recorded since: the quiet note
  fs.rmSync(path.dirname(lf), { recursive: true }); fs.rmSync(old);
  ({ payload } = await run(recordInjection(reg, TALLY, t0.real, now - 8 * 86_400_000)));
  assert.deepEqual([payload.track[TALLY].perTarget[cl[0].id].uses, payload.track[TALLY].perTarget[cl[0].id].quiet], [0, true]);
  assert.deepEqual(sinceUsage([], "2026-12-01"), { uses: 0, last: "", top: [], projects: 0, machines: 0 });
});

test("inject targets: one file per model rule, deduped; built-in and plugin libraries are not instructed", () => {
  const t = targetsFor([
    root("/h/.claude/skills", ["claude", "minimax", "grok"]), root("/h/.claude-domains/*/skills", ["claude", "minimax"], { dirs: ["/h/.claude-domains/a/skills", "/h/.claude-domains/b/skills"] }),
    root("/h/.agents/skills", ["chatgpt", "grok"]), root("/h/.grok/bundled/skills", ["grok"], { source: "built-in" }),
    root("/p/.claude/skills", ["claude"], { source: "project", projectPath: "/p" }),
  ], "/h");
  assert.deepEqual(t.map((x) => x.file).sort(), ["/h/.claude-domains/a/CLAUDE.md", "/h/.claude-domains/b/CLAUDE.md", "/h/.claude/CLAUDE.md", "/h/.codex/AGENTS.md", "/h/.grok/AGENTS.md", "/p/CLAUDE.md"]);
  assert.deepEqual(t.find((x) => x.file === "/h/.grok/AGENTS.md").models, ["grok"]);
});

// ---- the portable scripts ----
const scripts = path.join(assets, TALLY);
const shells = ["/bin/dash", "/bin/sh"].filter((s) => fs.existsSync(s));
const tree = (dir) => fs.readdirSync(dir, { recursive: true }).sort();
test("skill-tally.sh: dash -n clean; increments and creates only its log; bad name and git-less dir exit 0 silently", () => {
  if (fs.existsSync("/bin/dash")) execFileSync("/bin/dash", ["-n", path.join(scripts, "skill-tally.sh")]);
  for (const sh of shells) {
    const home = fresh(), cwd = fresh();
    const run = (...a) => spawnSync(sh, [path.join(scripts, "skill-tally.sh"), ...a], { env: { PATH: process.env.PATH, HOME: home }, cwd, encoding: "utf8" });
    for (const r of [run("coder"), run("coder"), run("bad name!"), run("../x"), run("")]) { assert.equal(r.status, 0); assert.equal(r.stdout + r.stderr, ""); }
    const lines = fs.readFileSync(path.join(home, ".minion/skill-tally/skill-tally.log"), "utf8").trim().split("\n");
    assert.equal(lines.length, 1, sh);
    assert.match(lines[0], new RegExp(`^coder ${path.basename(cwd)} [a-z0-9_.-]+ 2 \\d{4}-\\d\\d-\\d\\d$`));
    assert.deepEqual(tree(home), [".minion", ".minion/skill-tally", ".minion/skill-tally/skill-tally.log"], "nothing else written: no lock or temp left");
    assert.ok(parseTally(fs.readFileSync(path.join(home, ".minion/skill-tally/skill-tally.log"), "utf8")).size === 1, "the app's parser reads it");
    run("pm", "weird project name"); assert.ok(/^pm - /m.test(fs.readFileSync(path.join(home, ".minion/skill-tally/skill-tally.log"), "utf8")), "invalid project becomes -");
  }
});

test("skill-tally.sh: a held lock skips fast and exits 0; a read-only folder exits 0; the cap skips the write", () => {
  const home = fresh(), run = (h, ...a) => { const t = Date.now(); const r = spawnSync("/bin/sh", [path.join(scripts, "skill-tally.sh"), ...a], { env: { PATH: process.env.PATH, HOME: h }, encoding: "utf8" }); return { r, ms: Date.now() - t }; };
  fs.mkdirSync(path.join(home, ".minion/skill-tally/.skill-tally.lock"), { recursive: true });
  const held = run(home, "coder", "p");
  assert.equal(held.r.status, 0); assert.ok(held.ms < 1000, `${held.ms} ms`);
  assert.equal(fs.existsSync(path.join(home, ".minion/skill-tally/skill-tally.log")), false);
  fs.chmodSync(path.join(home, ".minion/skill-tally"), 0o500);
  assert.equal(run(home, "coder", "p").r.status, 0);
  fs.chmodSync(path.join(home, ".minion/skill-tally"), 0o700);
  fs.rmdirSync(path.join(home, ".minion/skill-tally/.skill-tally.lock"));
  fs.writeFileSync(path.join(home, ".minion/skill-tally/skill-tally.log"), Array.from({ length: 5000 }, (_, i) => `s${i} p m 1 2026-01-01`).join("\n") + "\n");
  run(home, "coder", "p");
  assert.equal(fs.readFileSync(path.join(home, ".minion/skill-tally/skill-tally.log"), "utf8").includes("coder"), false, "over the cap nothing is written");
});

test("skill-tally.ps1 (not executed here): no dynamic code or network, whole body in try/catch, exits 0", () => {
  const ps = fs.readFileSync(path.join(scripts, "skill-tally.ps1"), "utf8");
  for (const bad of [/Invoke-Expression/i, /\biex\b/i, /Invoke-WebRequest|Invoke-RestMethod|Net\.WebClient|curl|wget|Start-BitsTransfer/i, /Start-Process/i, /Remove-Item\s+-Recurse/i]) assert.ok(!bad.test(ps), String(bad));
  assert.match(ps, /^try \{/m); assert.match(ps, /\} catch \{ \}\s*\nexit 0\s*$/);
  assert.match(ps, /\$ErrorActionPreference = 'SilentlyContinue'/);
});

// T-SKILLS-MANAGED (operator 2026-12-16): claude.ai-synced skills are one skill per name, provided by the sync, loaded only by Claude Code and
// MiniMax whatever link reaches them; two account buckets with different versions are copies that differ, not variants.
test("SYNC-1: skills/synced/<org>_<account>/ is provided, folded across buckets, Claude and MiniMax only", async () => {
  const d = fresh();
  const lib = path.join(d, "lib"), b1 = "0487fbca-f71c-4ce8-8e52-2e26ebe67eb0_6a00a251-f8ce-45e2-a541-44271ba4ebd5", b2 = "bb1d62fa-5206-48e9-8d88-4c99b6a948e0_b124fb2e-5ba8-41de-ad6a-928b0dca680b";
  skill(path.join(lib, "synced", b1), "pdf"); skill(path.join(lib, "synced", b2), "pdf", "---\nname: pdf\ndescription: newer\n---\n");
  skill(lib, "mine");
  const agents = path.join(d, "agents"); fs.symlinkSync(lib, agents);
  const r = await scanSkills([root(lib, ["claude", "minimax", "grok"]), root(agents, ["chatgpt", "grok"])]);
  const pdf = r.skills.filter((s) => s.name === "pdf");
  assert.equal(pdf.length, 1, "one skill, not two variants");
  assert.deepEqual([pdf[0].provided, pdf[0].differs, pdf[0].variants.length, pdf[0].folders.length], [true, true, 0, 2]);
  assert.deepEqual(pdf[0].models, ["claude", "minimax"]);
  assert.ok(pdf[0].locations.every((l) => l.source === "provided" && l.sourceName === "claude.ai"));
  const mine = r.skills.find((s) => s.name === "mine");
  assert.equal(mine.provided, undefined);
  assert.deepEqual(mine.models.sort(), ["chatgpt", "claude", "grok", "minimax"]);
});

test("SYNC-2: plugins/cache keeps one version per plugin: orphaned versions dropped, newest of the rest", async () => {
  const { latestVersions } = await import("./roots.mjs");
  const d = fresh(), base = path.join(d, "cache", "mkt");
  const mk = (plugin, ver, ageS, orphan = false) => { const v = path.join(base, plugin, ver); fs.mkdirSync(path.join(v, "skills"), { recursive: true }); if (orphan) fs.writeFileSync(path.join(v, ".orphaned_at"), "1"); const t = Date.now() / 1000 - ageS; fs.utimesSync(v, t, t); return path.join(v, "skills"); };
  const old = mk("stripe", "0.15.0", 900), cur = mk("stripe", "0.16.9", 600), orph = mk("stripe", "0.17.0", 60, true), other = mk("other", "1.0.0", 3000);
  assert.deepEqual(latestVersions([old, cur, orph, other]).sort(), [cur, other].sort());
});
