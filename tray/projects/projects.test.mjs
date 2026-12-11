// E46 (docs/specs/minion-projects.md): the pure and fixture-tree parts. Real git trees are built in a scratch dir; HOME is never touched.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { cacheKey, countLines, detectFrameworks, languageBar, languageOf, statsFor, isLock } from "./codestats.mjs";
import { addPaths, cleanRegistry, findCandidates, idOf, mergeProjects, removeProject, tagCandidates, unignoreProject } from "./registry.mjs";
import { projectUsage, projectsUsed } from "../history/store.mjs";

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "mw-projects-"));
const mk = (rel, text = "") => { const f = path.join(scratch, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const git = (cwd, ...a) => execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...a], { cwd, stdio: "ignore" });

test("language table by extension; lock files and minified files are not counted", () => {
  for (const [f, name] of [["a/b.mjs", "JavaScript"], ["x.tsx", "TypeScript"], ["m.py", "Python"], ["s.scss", "CSS"], ["R.md", "Markdown"], ["z.json", "JSON"]]) assert.equal(languageOf(f)?.name, name, f);
  assert.equal(languageOf("Makefile"), null);
  assert.equal(languageOf(".gitignore"), null);
  for (const f of ["package-lock.json", "a/yarn.lock", "x.min.js", "c/app.min.css"]) assert.ok(isLock(f), f);
  assert.ok(!isLock("src/min.js"));
});

test("line counting: non-blank lines, CRLF, no final newline, whitespace-only, and a NUL byte means binary", () => {
  assert.deepEqual(countLines(Buffer.from("a\n\n  \nb\r\nc")), { binary: false, lines: 3, blank: 2 });
  assert.deepEqual(countLines(Buffer.from("")), { binary: false, lines: 0, blank: 0 });
  assert.equal(countLines(Buffer.from("ab\0cd\n")).binary, true);
  assert.equal(countLines(Buffer.concat([Buffer.alloc(9000, 97), Buffer.from([0])])).binary, false, "a NUL past the first 8 KB is not sniffed");
});

test("language bar: top 6 plus Other, by code lines; data and prose are out of the shares; major is the first", () => {
  const m = new Map();
  const add = (name, kind, lines) => m.set(name, { name, kind, color: "#000", lines, files: 1 });
  [["A", 70], ["B", 60], ["C", 50], ["D", 40], ["E", 30], ["F", 20], ["G", 7], ["H", 3]].forEach(([n, l]) => add(n, "code", l));
  add("Markdown", "prose", 9999);
  const { langs, major } = languageBar(m);
  assert.deepEqual(langs.map((l) => l.name), ["A", "B", "C", "D", "E", "F", "Other"]);
  assert.equal(langs[6].lines, 10);
  assert.equal(major, "A");
  assert.ok(Math.abs(langs.reduce((n, l) => n + l.share, 0) - 1) < 1e-9);
  assert.deepEqual(languageBar(new Map()), { langs: [], major: null });
});

test("framework detector: manifests of every ecosystem, depth 2 reach, frameworks before tools, each once", () => {
  const files = ["package.json", "tray/package.json", "a/b/c/package.json", "pyproject.toml", "requirements.txt", "Cargo.toml", "go.mod", "Gemfile", "pom.xml", "composer.json", "pubspec.yaml", "Dockerfile", ".github/workflows/ci.yml", "justfile", "Makefile"];
  const texts = {
    "package.json": JSON.stringify({ dependencies: { react: "1", next: "1", express: "4" }, devDependencies: { vite: "5" } }),
    "tray/package.json": JSON.stringify({ devDependencies: { electron: "45" } }),
    "a/b/c/package.json": JSON.stringify({ dependencies: { vue: "3" } }),
    "pyproject.toml": 'dependencies = ["Django>=4", "numpy"]',
    "requirements.txt": "fastapi==0.1\nflask\n# torchvision\n",
    "Cargo.toml": '[package]\nname="x"\n[dependencies]\naxum = "0.7"\ntauri = { version = "2" }\n',
    "go.mod": "require github.com/gin-gonic/gin v1",
    Gemfile: "gem 'rails', '~> 7'\n",
    "pom.xml": "<artifactId>spring-boot-starter</artifactId>",
    "composer.json": JSON.stringify({ require: { "laravel/framework": "^11" } }),
    "pubspec.yaml": "dependencies:\n  flutter:\n    sdk: flutter\n",
  };
  const read = (f) => texts[f] ?? null;
  // the 12-name cap would hide some of the 16 here, so the ecosystems are checked in two calls
  const one = detectFrameworks(files.filter((f) => !/^(go.mod|Gemfile|pom.xml|composer.json|pubspec.yaml)$/.test(f)), read).map((g) => g.name);
  for (const n of ["React", "Next.js", "Express", "Vite", "Electron", "Django", "NumPy", "FastAPI", "Flask", "Axum", "Tauri"]) assert.ok(one.includes(n), `${n} in ${one}`);
  const two = detectFrameworks(["go.mod", "Gemfile", "pom.xml", "composer.json", "pubspec.yaml"], read).map((g) => g.name);
  assert.deepEqual(two.sort(), ["Flutter", "Gin", "Laravel", "Rails", "Spring"]);
  const got = detectFrameworks(files, read);
  const names = got.map((g) => g.name);
  assert.ok(!names.includes("Vue"), "depth 3 manifest is out of reach");
  assert.ok(!names.includes("PyTorch"), "a commented torchvision is not torch");
  assert.equal(new Set(names).size, names.length);
  assert.ok(got.length <= 12);
  assert.deepEqual(got.map((g) => g.kind), [...got.map((g) => g.kind)].sort((a, b) => (a === b ? 0 : a === "framework" ? -1 : 1)));
  const tools = detectFrameworks(["Dockerfile", ".github/workflows/ci.yml", "justfile", "x/Makefile"], () => null).map((g) => g.name);
  assert.deepEqual(tools.sort(), ["Docker", "GitHub Actions", "Make", "just"]);
});

test("cache key: same HEAD and dirty files agree; an edited, added or moved head changes it; non-git keys on directory mtimes", () => {
  const base = { head: "abc", dirty: [{ path: "a", mtimeMs: 1, size: 2 }, { path: "b", mtimeMs: 3, size: 4 }] };
  assert.equal(cacheKey(base), cacheKey({ head: "abc", dirty: [...base.dirty].reverse() }));
  assert.notEqual(cacheKey(base), cacheKey({ ...base, head: "abd" }));
  assert.notEqual(cacheKey(base), cacheKey({ ...base, dirty: [{ path: "a", mtimeMs: 9, size: 2 }, base.dirty[1]] }));
  assert.notEqual(cacheKey(base), cacheKey({ ...base, dirty: base.dirty.slice(0, 1) }));
  assert.match(cacheKey({ dirs: [{ path: ".", mtimeMs: 1 }] }), /^dir:/);
  assert.notEqual(cacheKey({ dirs: [{ path: ".", mtimeMs: 1 }] }), cacheKey({ dirs: [{ path: ".", mtimeMs: 2 }] }));
});

test("statsFor on a git tree: ignored, binary, lock and hidden-by-gitignore files are not read; frameworks, git info, cache hit and re-key on edit", () => {
  const root = path.join(scratch, "g1");
  fs.mkdirSync(root);
  git(root, "init", "-q");
  const w = (rel, t) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
  w(".gitignore", "secret.env\nnode_modules/\n");
  w("secret.env", "TOKEN=1\n".repeat(100));
  w("node_modules/x/index.js", "x\n".repeat(500));
  w("src/a.js", "const a = 1;\n\nconst b = 2;\n");
  w("src/b.py", "print(1)\n");
  w("README.md", "# hi\n");
  w("package-lock.json", "{}\n".repeat(1000));
  w("logo.png", "PNG");
  w("blob.dat", Buffer.from([1, 0, 2]).toString("latin1"));
  w("package.json", JSON.stringify({ devDependencies: { electron: "1" } }));
  git(root, "add", "-A"); git(root, "commit", "-qm", "one");
  const s = statsFor(root);
  assert.equal(s.files, 5, "a.js b.py README package.json .gitignore");
  assert.equal(s.lines, 2 + 1 + 1 + 1 + 2, "non-blank lines only");
  assert.equal(s.skipped.binary, 2, "logo.png by extension and blob.dat by NUL");
  assert.deepEqual(s.langs.map((l) => l.name), ["JavaScript", "Python"]);
  assert.equal(s.major, "JavaScript");
  assert.ok(s.frameworks.some((f) => f.name === "Electron"));
  assert.deepEqual([s.git.isRepo, s.git.commits], [true, 1]);
  assert.ok(Math.abs(s.git.lastCommit - Date.now()) < 120_000);
  assert.deepEqual(statsFor(root, { knownKey: s.key }), { key: s.key, unchanged: true });
  assert.ok(statsFor(root, { knownKey: s.key, force: true }).files === 5, "force scans anyway");
  w("src/a.js", "const a = 1;\nmore\n");
  const s2 = statsFor(root, { knownKey: s.key });
  assert.notEqual(s2.key, s.key);
  assert.equal(s2.unchanged, undefined);
});

test("statsFor on a plain folder walks it, skipping node_modules, hidden and vendor folders and files over 2 MB; a cap marks partial", () => {
  const root = path.join(scratch, "p1");
  for (const [rel, t] of [["a.go", "package x\n"], ["node_modules/z.js", "z\n"], [".hid/h.js", "h\n"], ["vendor/v.go", "v\n"], ["sub/c.rs", "fn main(){}\n"]]) { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); }
  fs.writeFileSync(path.join(root, "big.js"), Buffer.alloc(2 * 1024 * 1024 + 1, 97));
  const s = statsFor(root);
  assert.deepEqual([s.files, s.lines, s.skipped.large, s.git.isRepo, s.partial], [2, 2, 1, false, false]);
  assert.match(s.key, /^dir:/);
  const capped = statsFor(root, { maxFiles: 1 });
  assert.deepEqual([capped.files, capped.partial], [1, true]);
});

test("registry: cleaning, add (refusals, dedupe, unignore), remove by source, unignore", () => {
  const dirA = path.join(scratch, "ra"), dirB = path.join(scratch, "rb");
  fs.mkdirSync(dirA); fs.mkdirSync(dirB);
  assert.deepEqual(cleanRegistry("junk"), { version: 1, projects: [], scanRoots: [], ignored: [] });
  const dirty = cleanRegistry({ projects: [{ path: "rel" }, { path: "/a", source: "scan", added: 5 }, { path: "/a" }, 7], scanRoots: ["/r", "/r", "x"], ignored: [{ path: "/i", at: 1 }, { path: 3 }] });
  assert.deepEqual(dirty, { version: 1, projects: [{ path: "/a", added: 5, source: "scan" }], scanRoots: ["/r"], ignored: [{ path: "/i", at: 1 }] });
  const home = path.join(scratch, "home"); fs.mkdirSync(home);
  let { reg, refused } = addPaths(cleanRegistry({ ignored: [{ path: fs.realpathSync(dirA), at: 1 }] }), [dirA, dirA, path.join(scratch, "nope"), home, "rel"], "manual", { home, now: 9 });
  assert.deepEqual(reg.projects, [{ path: fs.realpathSync(dirA), added: 9, source: "manual" }]);
  assert.deepEqual(reg.ignored, [], "adding an ignored path stops ignoring it");
  assert.equal(refused.length, 3);
  // remove: registered only -> removed; discovered only -> ignored; both -> registration removed, still discovered
  const p = fs.realpathSync(dirA);
  assert.equal(removeProject(reg, p, { discovered: false }).did, "removed");
  const both = removeProject(reg, p, { discovered: true });
  assert.deepEqual([both.did, both.reg.projects.length, both.reg.ignored.length], ["removed-still-discovered", 0, 0]);
  const ign = removeProject(cleanRegistry({}), "/x/y", { discovered: true, now: 4 });
  assert.deepEqual([ign.did, ign.reg.ignored], ["ignored", [{ path: "/x/y", at: 4 }]]);
  assert.deepEqual(unignoreProject(ign.reg, "/x/y").ignored, []);
});

test("merge: discovered and registered are one project by real path (a symlink too); home, login folders and ignored paths are not listed; sorted by 30 d tokens", () => {
  const home = path.join(scratch, "mh"); fs.mkdirSync(path.join(home, "src/alpha"), { recursive: true }); fs.mkdirSync(path.join(home, "src/beta"), { recursive: true }); fs.mkdirSync(path.join(home, "src/zero"), { recursive: true });
  fs.mkdirSync(path.join(home, ".claude-domains/x"), { recursive: true });
  fs.symlinkSync(path.join(home, "src/alpha"), path.join(home, "alias"));
  const used = [
    { path: path.join(home, "src/alpha"), name: "alpha", tokens30: 100, accounts: { a1: 100 }, last: 5 },
    { path: path.join(home, "src/beta"), name: "beta", tokens30: 500, accounts: { a1: 200, a2: 300 }, last: 9 },
    { path: home, name: "~", tokens30: 9e9, accounts: {}, last: 1 },
    { path: path.join(home, ".claude-domains/x"), name: "x", tokens30: 9e9, accounts: {}, last: 1 },
    { path: path.join(home, "gone"), name: "gone", tokens30: 7, accounts: {}, last: 1 },
  ];
  const reg = cleanRegistry({ projects: [{ path: path.join(home, "alias"), source: "manual" }, { path: path.join(home, "src/zero"), source: "scan" }], ignored: [{ path: path.join(home, "gone"), at: 1 }] });
  const { projects, ignored } = mergeProjects(used, reg, { home });
  assert.deepEqual(projects.map((p) => [p.name, p.source, p.tokens30]), [["beta", "discovered", 500], ["alpha", "added", 100], ["zero", "scanned", 0]]);
  assert.equal(projects[1].discovered, true);
  assert.deepEqual(ignored.map((i) => i.name), ["gone"]);
  assert.equal(projects[0].id, idOf(fs.realpathSync(path.join(home, "src/beta"))));
  assert.equal(projects.find((p) => p.name === "gone"), undefined);
  // two folders, one name: the parent is added
  const dup = mergeProjects([{ path: "/p/one/app", name: "app", tokens30: 1, accounts: {}, last: 1 }, { path: "/p/two/app", name: "app", tokens30: 2, accounts: {}, last: 1 }], cleanRegistry({}), { home: "/h", real: (x) => x, exists: () => true });
  assert.deepEqual(dup.projects.map((p) => p.name), ["two/app", "one/app"]);
});

test("scan: finds repos and manifests to depth 3, stops at a found project, skips node_modules and hidden, tags new / known / ignored", () => {
  const root = path.join(scratch, "sr");
  for (const rel of ["a/.git/HEAD", "b/package.json", "c/inner/Cargo.toml", "d/e/f/g/go.mod", "node_modules/x/package.json", ".hid/y/package.json", "a/deep/package.json", "n/readme.txt", "h/x.csproj", "k/l/m/pyproject.toml"]) mk(path.join("sr", rel), "x");
  const { candidates, partial } = findCandidates(root);
  const rel = candidates.map((c) => path.relative(root, c.path)).sort();
  assert.deepEqual(rel, ["a", "b", "c/inner", "h", "k/l/m"]);
  assert.equal(partial, false);
  assert.equal(findCandidates(root, { limit: 2 }).partial, true);
  const reg = cleanRegistry({ ignored: [{ path: path.join(root, "b"), at: 1 }] });
  const tagged = tagCandidates(candidates, reg, [path.join(root, "a")], (x) => x);
  assert.deepEqual(Object.fromEntries(tagged.map((t) => [path.relative(root, t.path), t.state])), { a: "known", b: "ignored", "c/inner": "new", h: "new", "k/l/m": "new" });
});

// ---- token side (store.mjs) ----
test("projectsUsed and projectUsage: two repo keys on one folder add up; accounts split; totals by window; cache reads apart; no tokens is empty", () => {
  const dir = path.join(scratch, "usage", "history");
  process.env.IAHP_USAGE_ROOT = path.join(scratch, "usage");
  fs.mkdirSync(dir, { recursive: true });
  const now = Date.parse("2026-12-10T12:00:00Z");
  const ln = (h, a, r, s, i, cr = 0) => JSON.stringify({ h, a, r, s, b: "l", l: h.replace("Z", ":30:00Z"), in: i, out: 0, cw: 0, cr, n: 1 });
  fs.writeFileSync(path.join(dir, "tokens-2026-12.jsonl"), [
    ln("2026-12-10T09Z", "a1", "k1", "s1", 100, 7), ln("2026-12-09T09Z", "a2", "k2", "s2", 50), ln("2026-12-01T09Z", "a1", "k1", "s3", 10), ln("2026-12-10T09Z", "a1", "other", "s4", 999),
  ].join("\n") + "\n");
  fs.writeFileSync(path.join(dir, "tokens-2026-06.jsonl"), ln("2026-06-01T09Z", "a1", "k1", "s5", 1000) + "\n");
  fs.writeFileSync(path.join(dir, "repos.json"), JSON.stringify({ repos: { k1: { name: "app", path: "/p/app", main: "/p/app" }, k2: { name: "app", path: "/p/app" }, other: { name: "o", path: "/p/o" } } }));
  const used = projectsUsed({ now });
  const app = used.find((u) => u.path === "/p/app");
  assert.deepEqual([app.tokens30, app.accounts], [160, { a1: 110, a2: 50 }]);
  assert.equal(used.length, 2);
  const u = projectUsage("/p/app", "7d", { now, real: (x) => x });
  assert.deepEqual(u.totals, { "24h": 100, "7d": 150, "30d": 160, "13mo": 1160 });
  assert.deepEqual(u.accounts.map((a) => [a.id, a.tokens]), [["a1", 100], ["a2", 50]]);
  assert.equal(u.buckets.length, 7);
  assert.equal(u.accounts[0].series.reduce((n, v) => n + v, 0), 100);
  assert.equal(u.cacheReads, 7);
  const empty = projectUsage("/nowhere", "24h", { now, real: (x) => x });
  assert.deepEqual([empty.hasTokens, empty.accounts.length, empty.buckets.length], [false, 0, 24]);
});
