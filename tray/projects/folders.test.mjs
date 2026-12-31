// E46b (docs/specs/minion-projects.md R17-R23): registry v2, suggestions, the recursive search, grouping, and exactly-once counting.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { identityOf, normaliseRemote, searchFolder, worktreesOf } from "./finder.mjs";
import { assignUsage, buildProjects, groupCopies, ownerOf } from "./group.mjs";
import { addFolders, addSplit, cleanRegistry, idOf, ignorePaths, ignoreSuggestion, removeFolder, restoreSuggestion, storeFound, suggestFolders } from "./registry.mjs";
import { projectUsage } from "../history/store.mjs";

const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mw-folders-")));
// a relative path for comparison, written with "/" whatever the platform joined it with
const rel = (root, p) => path.relative(root, p).replace(/\\/g, "/");
const mk = (rel, text = "x") => { const f = path.join(scratch, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const git = (cwd, ...a) => execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...a], { cwd, stdio: "ignore" });
const same = (x) => x;

test("registry v1 migrates: scan roots and every registered project become folders, ignores are kept, found starts empty", () => {
  const v1 = { version: 1, projects: [{ path: "/a/proj", added: 5, source: "manual" }, { path: "/b/scanned", source: "scan" }, { path: "rel" }], scanRoots: ["/src", "/a/proj"], ignored: [{ path: "/i", at: 1 }] };
  const r = cleanRegistry(v1);
  assert.equal(r.version, 2);
  assert.deepEqual(r.folders.map((f) => f.path), ["/src", "/a/proj", "/b/scanned"]);
  assert.deepEqual(r.ignored, [{ path: "/i", at: 1 }]);
  assert.deepEqual([r.found, r.splits, r.primary, r.ignoredSuggestions], [{}, [], {}, []]);
  assert.deepEqual(cleanRegistry("junk"), { version: 2, folders: [], ignored: [], ignoredSuggestions: [], primary: {}, splits: [], found: {} });
});

test("registry v2 cleaning keeps known fields, drops relative paths and found for folders not approved, honours the caps", () => {
  const raw = { version: 2, folders: [{ path: "/f", added: 2 }, { path: "x" }], ignored: [{ path: "/i", at: 3 }, 4], ignoredSuggestions: [{ path: "/s", at: 1 }], primary: { k: "/f/a", bad: "rel" }, splits: ["/f/b", "rel"], found: { "/f": { at: 9, partial: true, projects: ["/f/a", "rel"] }, "/nope": { at: 1, projects: ["/n"] } } };
  const r = cleanRegistry(raw);
  assert.deepEqual(r, { version: 2, folders: [{ path: "/f", added: 2 }], ignored: [{ path: "/i", at: 3 }], ignoredSuggestions: [{ path: "/s", at: 1 }], primary: { k: "/f/a" }, splits: ["/f/b"], found: { "/f": { at: 9, partial: true, projects: ["/f/a"] } } });
  const many = cleanRegistry({ version: 2, folders: Array.from({ length: 80 }, (_, i) => ({ path: `/f${i}` })), ignored: Array.from({ length: 600 }, (_, i) => ({ path: `/i${i}` })) });
  assert.deepEqual([many.folders.length, many.ignored.length], [50, 500]);
});

test("folders: add refuses home, non-folders and folders inside an approved one; approving restores an ignored suggestion; remove drops its found", () => {
  const home = path.join(scratch, "h1"); fs.mkdirSync(path.join(home, "src/inner"), { recursive: true }); fs.mkdirSync(path.join(home, "other"));
  const start = ignoreSuggestion(cleanRegistry({}), path.join(home, "src"), 1);
  const a = addFolders(start, [path.join(home, "src"), home, path.join(home, "nope"), "rel", path.join(home, "other")], { home, now: 7 });
  assert.deepEqual(a.reg.folders.map((f) => f.path), [path.join(home, "src"), path.join(home, "other")]);
  assert.deepEqual(a.reg.ignoredSuggestions, []);
  assert.equal(a.refused.length, 3);
  const b = addFolders(a.reg, [path.join(home, "src/inner"), path.join(home, "src")], { home });
  assert.deepEqual([b.added, b.refused.length], [[], 1], "inside an approved folder is refused; the same folder again is a no-op");
  const withFound = storeFound(b.reg, { [path.join(home, "src")]: { at: 5, partial: false, projects: [path.join(home, "src/inner")] } });
  assert.equal(withFound.found[path.join(home, "src")].projects.length, 1);
  assert.deepEqual(removeFolder(withFound, path.join(home, "src")).found, {});
  assert.deepEqual(restoreSuggestion(start, path.join(home, "src")).ignoredSuggestions, []);
});

test("suggestions: parent folder of each session repo, grouped with count and 13 mo tokens; home-parent suggests the repo itself; hidden, approved, ignored and ignored suggestions are excluded", () => {
  const home = "/h";
  const used = [
    { path: "/h/src/a", tokens13: 100, tokens30: 10 }, { path: "/h/src/b", tokens13: 50, tokens30: 0 },
    { path: "/h/solo", tokens13: 5, tokens30: 5 },            // parent is home: the repo itself
    { path: "/h/.claude-domains/x", tokens13: 99, tokens30: 9 }, // under a hidden folder of home
    { path: "/h", tokens13: 99, tokens30: 9 },                 // home itself
    { path: "/h/work/c", tokens13: 7, tokens30: 1 },           // approved below
    { path: "/h/play/d", tokens13: 8, tokens30: 1 },           // ignored below
    { path: "/h/src/a/.claude/worktrees/w1", tokens13: 33, tokens30: 3 }, // worktree under a hidden folder: skipped, its repo suggests
    { path: "/h/ign/e", tokens13: 4, tokens30: 0 },            // its folder is an ignored suggestion
    { path: "/o/p", tokens13: 3, tokens30: 0 },                // outside home: never suggested (temp/scratch session dirs)
  ];
  const reg = cleanRegistry({ version: 2, folders: [{ path: "/h/work" }], ignored: [{ path: "/h/play/d", at: 1 }], ignoredSuggestions: [{ path: "/h/ign", at: 2 }] });
  const { suggestions, ignored } = suggestFolders(used, reg, { home, real: same });
  assert.deepEqual(suggestions, [{ path: "/h/src", projects: 2, tokens13: 150 }, { path: "/h/solo", projects: 1, tokens13: 5 }]);
  assert.deepEqual(ignored.map((i) => i.path), ["/h/ign"]);
  assert.ok(!suggestions.some((s) => s.path === "/h" || s.path.includes("/.")));
  assert.deepEqual(suggestFolders(used, ignorePaths(reg, ["/h/src/a"]), { home, real: same }).suggestions[0], { path: "/h/src", projects: 1, tokens13: 50 });
});

test("search: deep nesting is found, node_modules and hidden folders are skipped, it stops at a found project, symlinked folders are not followed, a folder that is a project finds itself", () => {
  for (const rel of ["a/b/c/d/e/deep/package.json", "top/.git/HEAD", "top/inner/package.json", "node_modules/x/package.json", ".hid/y/package.json", "vendor/v/go.mod", "mono/package.json", "mono/pkg1/package.json", "plain/readme.txt", "t/target/Cargo.toml"]) mk(path.join("s1", rel));
  mk("s1/csharp/app.csproj");
  fs.mkdirSync(path.join(scratch, "elsewhere/ext"), { recursive: true }); mk("elsewhere/ext/package.json");
  fs.symlinkSync(path.join(scratch, "elsewhere"), path.join(scratch, "s1/link"));
  const root = path.join(scratch, "s1");
  const r = searchFolder(root);
  assert.deepEqual(r.projects.map((p) => rel(root, p)), ["a/b/c/d/e/deep", "csharp", "mono", "top"]);
  assert.equal(r.partial, false);
  assert.deepEqual(searchFolder(path.join(root, "mono")).projects, [path.join(root, "mono")], "an approved folder that is itself a project is one");
});

test("search: caps set partial (projects, folders visited, clock)", () => {
  for (let i = 0; i < 6; i++) mk(`s2/p${i}/package.json`);
  const root = path.join(scratch, "s2");
  const byProjects = searchFolder(root, { caps: { dirs: 1e9, projects: 3, ms: 1e9 } });
  assert.deepEqual([byProjects.projects.length, byProjects.partial], [3, true]);
  assert.equal(searchFolder(root, { caps: { dirs: 2, projects: 99, ms: 1e9 } }).partial, true);
  let t = 0;
  assert.equal(searchFolder(root, { clock: () => (t += 20_000), caps: { dirs: 1e9, projects: 99, ms: 30_000 } }).partial, true);
});

test("search finds git worktrees of a found repo even in hidden folders, via git worktree list, only inside the searched folder", () => {
  const repo = path.join(scratch, "s3/main"); fs.mkdirSync(repo, { recursive: true });
  git(repo, "init", "-q"); mk("s3/main/f.txt"); git(repo, "add", "-A"); git(repo, "commit", "-qm", "1");
  git(repo, "worktree", "add", "-q", path.join(repo, ".claude/worktrees/wt1"), "-b", "wt1");
  git(repo, "worktree", "add", "-q", path.join(scratch, "s3x-outside"), "-b", "wt2");
  const root = path.join(scratch, "s3");
  assert.deepEqual(worktreesOf(path.join(scratch, "s2/p0")), [], "no process for a folder without linked worktrees");
  const r = searchFolder(root);
  assert.deepEqual(r.projects.map((p) => rel(root, p)), ["main", "main/.claude/worktrees/wt1"]);
  git(repo, "remote", "add", "origin", "git@GitHub.com:Org/Repo.git");
  const a = identityOf(repo), b = identityOf(path.join(repo, ".claude/worktrees/wt1"));
  assert.equal(a.commonDir, b.commonDir);
  assert.equal(a.origin, "github.com/Org/Repo", "origin read from the shared git config, normalised (host lowercased)");
  assert.equal(b.origin, a.origin);
  assert.ok(a.root && a.root === b.root && a.lastCommit > 0);
  assert.equal(identityOf(path.join(scratch, "s2/p0")).commonDir, undefined);
  assert.deepEqual(identityOf(repo, { head: a.head, root: "cached", lastCommit: 5 }).root, "cached", "cached by HEAD");
});

test("remote URLs normalise: scheme, user@, .git, host case and scp colon", () => {
  const want = "github.com/org/repo";
  for (const u of ["https://github.com/org/repo.git", "git@github.com:org/repo.git", "ssh://git@GitHub.com/org/repo", "https://user:tok@github.com/org/repo/", "github.com:org/repo"]) assert.equal(normaliseRemote(u), want, u);
  assert.equal(normaliseRemote(""), null);
  assert.notEqual(normaliseRemote("https://github.com/org/other"), want);
});

const copy = (p, git = {}) => ({ path: p, name: path.basename(p), git });
const shape = (groups) => groups.map((g) => g.members.map((m) => `${m.path}:${m.why}`).sort()).sort();

test("grouping (a) worktree: one git common dir", () => {
  const g = groupCopies([copy("/a/main", { commonDir: "/a/main/.git" }), copy("/a/wt-feature", { commonDir: "/a/main/.git" }), copy("/b/other", { commonDir: "/b/other/.git" })]);
  assert.deepEqual(shape(g), [["/a/main:worktree", "/a/wt-feature:worktree"], ["/b/other:null"]]);
});
test("grouping (b) same remote across spellings; (c) same root commit; reasons recorded in order", () => {
  const g = groupCopies([copy("/p/x", { commonDir: "/p/x/.git", origin: "github.com/o/x", root: "r1" }), copy("/q/y-clone", { commonDir: "/q/y/.git", origin: "github.com/o/x", root: "r1" }), copy("/r/fork", { commonDir: "/r/f/.git", origin: "github.com/me/x", root: "r1" }), copy("/s/lone", { commonDir: "/s/.git", root: "zz" })]);
  assert.deepEqual(shape(g), [["/p/x:same remote", "/q/y-clone:same remote", "/r/fork:same history"], ["/s/lone:null"]]);
  assert.equal(g[0].key.length, 12);
});
test("grouping (d) same name joins when nothing contradicts it; different remotes or different roots keep them apart; no-git copies group by name", () => {
  const g = groupCopies([
    copy("/a/App", { origin: "h/o/app", root: "r1" }), copy("/b/app", {}), copy("/c/app", { origin: "h/o/other", root: "r2" }),
    copy("/d/tool", { root: "t1" }), copy("/e/tool", { root: "t2" }), copy("/f/Docs"), copy("/g/docs"),
  ]);
  const s = shape(g);
  assert.ok(s.some((x) => x.includes("/f/Docs:same name") && x.includes("/g/docs:same name")));
  assert.ok(s.some((x) => x.length === 1 && x[0].startsWith("/d/tool")) && s.some((x) => x.length === 1 && x[0].startsWith("/e/tool")), "different roots stay separate");
  const app = g.filter((x) => x.members.some((m) => m.name.toLowerCase() === "app"));
  assert.equal(app.length, 2, "two different remotes: two projects");
  assert.ok(app.some((x) => x.members.length === 2));
});
test("grouping: a path in splits is never grouped and gets its own key", () => {
  const cs = [copy("/a/main", { commonDir: "/a/.git", origin: "h/o/m" }), copy("/a/wt", { commonDir: "/a/.git", origin: "h/o/m" }), copy("/z/main", { origin: "h/o/m" })];
  assert.equal(groupCopies(cs).length, 1);
  const g = groupCopies(cs, ["/a/wt"]);
  assert.equal(g.length, 2);
  assert.ok(g.find((x) => x.members.length === 1).members[0].path === "/a/wt");
  assert.equal(new Set(g.map((x) => x.key)).size, 2);
  assert.equal(groupCopies(cs, ["/a/wt"])[0].key, g[0].key, "stable");
});

test("counting: each recorded repo path goes to the deepest copy containing it, and a path in no copy counts nowhere", () => {
  const set = new Set(["/s/app", "/s/app/.claude/worktrees/w1", "/t/app", "/s/other"]);
  assert.equal(ownerOf("/s/app", set), "/s/app");
  assert.equal(ownerOf("/s/app/.claude/worktrees/w1", set), "/s/app/.claude/worktrees/w1", "a listed worktree owns its own sessions");
  assert.equal(ownerOf("/s/app/.claude/worktrees/w2", set), "/s/app", "an unlisted worktree belongs to the enclosing copy");
  assert.equal(ownerOf("/s/app/src/deep", set), "/s/app");
  assert.equal(ownerOf("/t/app2", set), null);
  assert.equal(ownerOf("/", set), null);
});

test("a token line is never counted twice: nested paths, a worktree under its main checkout, two copies with one name (per-repo totals and the chart totals agree with the lines)", () => {
  const dir = path.join(scratch, "usage2", "history");
  process.env.IAHP_USAGE_ROOT = path.join(scratch, "usage2");
  fs.mkdirSync(dir, { recursive: true });
  const now = Date.parse("2026-12-10T12:00:00Z");
  const ln = (h, a, r, s, i) => JSON.stringify({ h, a, r, s, b: "l", l: h.replace("Z", ":30:00Z"), in: i, out: 0, cw: 0, cr: 0, n: 1 });
  const repos = { k1: "/w/app", k2: "/w/app/.claude/worktrees/w1", k3: "/w/app/.claude/worktrees/w9", k4: "/z/app", k5: "/w/app/pkg/inner", k6: "/elsewhere/x", k7: "/w/app" };
  const keys = Object.keys(repos);
  fs.writeFileSync(path.join(dir, "tokens-2026-12.jsonl"), keys.map((r, i) => ln("2026-12-10T09Z", i % 2 ? "a1" : "a2", r, "s" + i, 10 ** i)).join("\n") + "\n");
  fs.writeFileSync(path.join(dir, "repos.json"), JSON.stringify({ repos: Object.fromEntries(keys.map((k) => [k, { name: path.basename(repos[k]), path: repos[k] }])) }));
  const amount = (k) => 10 ** keys.indexOf(k);
  const total = (ks) => ks.reduce((n, k) => n + amount(k), 0);
  const set = new Set(["/w/app", "/w/app/.claude/worktrees/w1", "/z/app"]);
  const used = [];
  for (const k of keys) {
    const p = repos[k], e = used.find((u) => u.path === p);
    if (e) { e.tokens30 += amount(k); e.tokens13 += amount(k); } else used.push({ path: p, tokens30: amount(k), tokens13: amount(k), accounts: {}, last: 1 });
  }
  const per = assignUsage(used, set, same);
  const sum = [...per.values()].reduce((n, u) => n + u.tokens30, 0);
  assert.equal(sum, total(["k1", "k2", "k3", "k4", "k5", "k7"]), "k6 is in no copy; every other line is in exactly one");
  assert.equal(per.get("/w/app").tokens30, total(["k1", "k3", "k5", "k7"]));
  assert.equal(per.get("/w/app/.claude/worktrees/w1").tokens30, total(["k2"]));
  assert.equal(per.get("/z/app").tokens30, total(["k4"]));
  const owns = (members) => (rp) => { const o = ownerOf(rp, set); return !!o && members.includes(o); };
  const g1 = projectUsage(null, "7d", { now, owns: owns(["/w/app", "/w/app/.claude/worktrees/w1"]) });
  const g2 = projectUsage(null, "7d", { now, owns: owns(["/z/app"]) });
  assert.equal(g1.totals["30d"], total(["k1", "k2", "k3", "k5", "k7"]));
  assert.equal(g2.totals["30d"], total(["k4"]));
  assert.equal(g1.totals["30d"] + g2.totals["30d"], sum, "the two groups together equal the lines in copies, no overlap");
});

test("buildProjects: found folders only, ignored paths dropped, copies grouped, tokens summed once, primary rule, names disambiguated, accounts union, splits", () => {
  const exists = () => true;
  const reg = cleanRegistry({ version: 2, folders: [{ path: "/s" }], ignored: [{ path: "/s/gone", at: 1 }], found: { "/s": { at: 1, partial: false, projects: ["/s/app", "/s/app/.claude/worktrees/w1", "/s/gone", "/s/solo", "/s/n1/dup", "/s/n2/dup"] } } });
  const ids = { "/s/app": { commonDir: "/s/app/.git", origin: "h/o/app", root: "r", lastCommit: 100 }, "/s/app/.claude/worktrees/w1": { commonDir: "/s/app/.git", origin: "h/o/app", root: "r", lastCommit: 900 }, "/s/n1/dup": { origin: "h/a/dup" }, "/s/n2/dup": { origin: "h/b/dup" } };
  const used = [
    { path: "/s/app", tokens30: 100, tokens13: 500, accounts: { a1: 100 }, last: 50 }, { path: "/s/app/.claude/worktrees/w1", tokens30: 20, tokens13: 20, accounts: { a2: 20 }, last: 80 },
    { path: "/s/app/sub", tokens30: 5, tokens13: 5, accounts: { a1: 5 }, last: 10 }, { path: "/not/listed", tokens30: 999, tokens13: 999, accounts: { a1: 999 }, last: 99 }, { path: "/s/gone", tokens30: 7, tokens13: 7, accounts: {}, last: 1 },
  ];
  const opts = { home: "/h", real: same, exists };
  const { projects, ignored } = buildProjects(reg, used, ids, opts);
  const app = projects.find((p) => p.name === "app");
  assert.deepEqual([app.copies.length, app.tokens30, app.tokens13, app.accounts], [2, 125, 525, { a1: 105, a2: 20 }]);
  assert.equal(app.path, "/s/app/.claude/worktrees/w1", "the copy with the most recent token use is primary");
  assert.deepEqual(app.copies.map((c) => [c.path.split("/").pop(), c.why, c.primary]), [["w1", "worktree", true], ["app", "worktree", false]]);
  assert.deepEqual(projects.map((p) => p.name).sort(), ["app", "n1/dup", "n2/dup", "solo"], "two dups with different remotes stay apart and are named by parent; /s/gone is ignored");
  assert.deepEqual(ignored.map((i) => i.path), ["/s/gone"]);
  assert.equal(buildProjects(cleanRegistry({ ...reg, primary: { [app.id]: "/s/app" } }), used, ids, opts).projects.find((p) => p.name === "app").path, "/s/app", "primary[groupKey] wins");
  const split = buildProjects(addSplit(reg, "/s/app/.claude/worktrees/w1"), used, ids, opts).projects;
  assert.equal(split.length, 5, "a split copy lists on its own");
  assert.equal(split.reduce((n, p) => n + p.tokens30, 0), projects.reduce((n, p) => n + p.tokens30, 0), "splitting moves tokens between entries, never duplicates them");
  const two = (ident) => buildProjects(cleanRegistry({ version: 2, folders: [{ path: "/s" }], found: { "/s": { at: 1, projects: ["/s/a/x", "/s/bb/x"] } } }), [], ident, { real: same, exists }).projects;
  assert.equal(two({ "/s/a/x": { lastCommit: 1 }, "/s/bb/x": { lastCommit: 5 } })[0].path, "/s/bb/x", "no token use: most recent commit is primary");
  assert.equal(two({})[0].path, "/s/a/x", "else shortest path");
  assert.equal(idOf("/x").length, 12);
});

// DEDUP-1 (minion-projects.md R30): one real folder, one project, whatever it is called.
test("DEDUP-1: a repo reached through a symlinked parent is one project; a link to a registered folder is not a second folder", async () => {
  const fs = await import("node:fs"), os = await import("node:os"), pth = await import("node:path");
  const { buildProjects } = await import("./group.mjs");
  const { addFolders, cleanRegistry } = await import("./registry.mjs");
  const d = fs.realpathSync(fs.mkdtempSync(pth.join(os.tmpdir(), "dedup-")));
  fs.mkdirSync(pth.join(d, "work", "app"), { recursive: true }); fs.mkdirSync(pth.join(d, "work", "gone"));
  fs.symlinkSync(pth.join(d, "work"), pth.join(d, "link"));
  const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
  const reg = cleanRegistry({ version: 2, folders: [{ path: pth.join(d, "work") }, { path: pth.join(d, "link") }], found: { [pth.join(d, "work")]: { projects: [pth.join(d, "work", "app")] }, [pth.join(d, "link")]: { projects: [pth.join(d, "link", "app")] } }, ignored: [{ path: pth.join(d, "link", "gone") }, { path: pth.join(d, "work", "gone") }] });
  const out = buildProjects(reg, [], {}, { home: "/nope", real });
  assert.equal(out.projects.length, 1);
  assert.equal(out.projects[0].copies.length, 1);
  assert.equal(out.projects[0].path, pth.join(d, "work", "app"));
  assert.equal(out.ignored.length, 1, "the same ignored folder under two names is one row");
  assert.equal(out.ignored[0].paths.length, 2, "Restore reaches both spellings");
  const r = addFolders(reg, [pth.join(d, "link")], { real });
  assert.deepEqual(r.added, [], "a link to an approved folder adds nothing");
});
