// E36 part 2 + E38 (docs/specs/minion-history.md "The test that fails today"): fixture logs in, rows out.
// Fixture git repos and logs live under the OS temp dir; nothing here touches a real log folder.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { scan } from "./logs.mjs";
import { repos } from "./store.mjs";

const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "minion-logs-")));
let n = 0;
function fresh() {
  process.env.MINION_DATA_DIR = path.join(scratch, `usage${n++}`);
  return path.join(process.env.MINION_DATA_DIR, "history");
}
const NOW = Date.parse("2026-12-07T12:00:00Z");
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const jl = (...recs) => recs.map((r) => JSON.stringify(r)).join("\n") + "\n";
const git = (cwd, ...a) => execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...a], { stdio: "pipe" });
const asst = ({ s, cwd, t = "2026-12-05T10:15:00Z", id, model = "claude-opus-4", i = 10, o = 5, cw = 2, cr = 100 }) => ({
  type: "assistant", sessionId: s, cwd, timestamp: t, message: { id, model, usage: { input_tokens: i, output_tokens: o, cache_creation_input_tokens: cw, cache_read_input_tokens: cr } },
});
async function scanAll(accounts, logins, opts) {
  let r;
  for (let k = 0; k < 50; k++) { r = await scan(accounts, logins, { now: NOW, ...opts }); if (r.done) return r; }
  throw new Error("scan never finished");
}

test("one repo, three seats, an owner record, MiniMax: rows by identity (E1-E5, R6, R7)", async () => {
  const dir = fresh();
  const main = path.join(scratch, "work", "acme");
  fs.mkdirSync(main, { recursive: true });
  git(main, "init", "-q");
  git(main, "commit", "-q", "--allow-empty", "-m", "root");
  const wt1 = path.join(scratch, "work", "acme-wt1");
  const wt2 = path.join(scratch, "work", "acme-wt2");
  git(main, "worktree", "add", "-q", wt1, "-b", "w1");
  git(main, "worktree", "add", "-q", wt2, "-b", "w2");
  const cdir = path.join(scratch, "claude-a");
  const proj = (slug, file) => path.join(cdir, "projects", slug, file);
  // s1: two records share message.id "a" (counted once); its subagent file carries the same sessionId (not a 2nd session)
  write(proj("m", "s1.jsonl"), jl(asst({ s: "s1", cwd: main, id: "a" }), asst({ s: "s1", cwd: main, id: "a" }), asst({ s: "s1", cwd: main, id: "b" })));
  write(proj("m", "s1/subagents/agent-1.jsonl"), jl({ ...asst({ s: "s1", cwd: main, id: "c" }), isSidechain: true }));
  write(proj("w1", "s2.jsonl"), jl(asst({ s: "s2", cwd: wt1, id: "d" })));
  write(proj("w2", "s3.jsonl"), jl(asst({ s: "s3", cwd: wt2, id: "e", t: "2026-12-06T08:00:00Z" })));
  // a dir signed in to A whose session says it was B's
  write(proj("m", "s4.jsonl"), jl({ type: "session-owner", accountUuid: "uuidB", organizationUuid: "orgB", sessionId: "s4" }, asst({ s: "s4", cwd: main, id: "f" })));
  // a MiniMax record in a Claude transcript goes to the MiniMax account, never to A
  write(proj("m", "s5.jsonl"), jl(asst({ s: "s5", cwd: main, id: "g", model: "MiniMax-M4" }), asst({ s: "s5", cwd: main, id: "h", model: "<synthetic>" })));

  const accounts = [
    { id: "accA", provider: "claude", name: "Max" },
    { id: "accB", provider: "claude", name: "Pro" },
    { id: "accM", provider: "minimax", name: "MiniMax" },
  ];
  const ids = { accA: "uuidA/orgA", accB: "uuidB/orgB", accM: "" };
  const logins = [{ provider: "claude", label: "a", identity: "uuidA/orgA", dir: cdir }];
  await scanAll(accounts, logins, { roots: { claude: [cdir] }, identityOf: async (a) => ids[a.id] });

  const a = repos("30d", ["accA"], { now: NOW });
  assert.equal(a.repos.length, 1, "worktrees fold into one row");
  const row = a.repos[0];
  assert.equal(row.name, "acme", "named by the main checkout, not the worktree");
  assert.equal(row.sessions, 3);
  assert.deepEqual(row.tokens, { in: 50, out: 25, cw: 10, cr: 500 });
  assert.equal(row.basis, "l");
  assert.equal(row.last, Date.parse("2026-12-06T08:00:00Z"));
  assert.equal(row.series.length, a.buckets.length);
  assert.equal(row.series.reduce((x, y) => x + y, 0), 85);
  assert.ok(!JSON.stringify(a).includes("s1") && !JSON.stringify(a).includes(wt1.slice(0, -1) + "1/"), "no session ids or worktree paths cross (R11)");

  const b = repos("30d", ["accB"], { now: NOW });
  assert.equal(b.repos.length, 1);
  assert.equal(b.repos[0].sessions, 1);
  assert.equal(b.repos[0].basis, "o");
  assert.deepEqual(b.repos[0].tokens, { in: 10, out: 5, cw: 2, cr: 100 });

  const m = repos("30d", ["accM"], { now: NOW });
  assert.deepEqual(m.repos[0].tokens, { in: 10, out: 5, cw: 2, cr: 100 });
  assert.equal(m.repos[0].basis, "k");

  // E1: an account with the same identity shows the same rows, and says who it shares with
  const both = repos("30d", ["accA", "accX"], { now: NOW, group: [{ id: "accX", name: "Max copy" }] });
  assert.deepEqual(both.shared, ["Max copy"]);
  assert.equal(both.repos[0].sessions, 3);
  assert.ok(fs.existsSync(path.join(dir, "repos.json")) && fs.existsSync(path.join(dir, "scan.json")));
});

test("Codex, Grok (updates.jsonl only), Gemini; cursors add nothing twice; the budget resumes (R6, R9)", async () => {
  const dir = fresh();
  const proj = path.join(scratch, "plain", "notes"); // outside git: keyed by path, named by its folder (E3)
  fs.mkdirSync(proj, { recursive: true });
  const roots = { codex: path.join(scratch, "codex"), grok: path.join(scratch, "grok"), gemini: path.join(scratch, "gemini") };
  const tc = (t, last, total) => ({ timestamp: t, type: "event_msg", payload: { type: "token_count", info: { last_token_usage: last, total_token_usage: { total_tokens: total } } } });
  const u1 = { input_tokens: 100, cached_input_tokens: 40, output_tokens: 20, reasoning_output_tokens: 5, total_tokens: 120 };
  const rollout = path.join(roots.codex, "sessions/2026/12/05/rollout-x.jsonl");
  write(rollout, jl({ timestamp: "2026-12-05T09:00:00Z", type: "session_meta", payload: { id: "cx1", cwd: proj } },
    tc("2026-12-05T09:01:00Z", u1, 120), tc("2026-12-05T09:01:00Z", u1, 120), tc("2026-12-05T09:02:00Z", u1, 240)));
  const gs = path.join(roots.grok, "sessions", encodeURIComponent(proj), "g1");
  write(path.join(gs, "summary.json"), JSON.stringify({ info: { id: "g1", cwd: proj }, grok_home: roots.grok }));
  const gu = (p, t) => ({ timestamp: Date.parse(t), method: "session/update", params: { update: { prompt_id: p, usage: { inputTokens: 57, outputTokens: 3, cachedReadTokens: 50, cacheCreationTokens: 1 } } } });
  const upd = path.join(gs, "updates.jsonl");
  write(upd, jl(gu("p1", "2026-12-05T11:00:00Z"), gu("p2", "2026-12-05T11:05:00Z"), gu("p1", "2026-12-05T11:00:00Z")));
  write(path.join(roots.gemini, "projects.json"), JSON.stringify({ projects: { [proj]: "notes" } }));
  const gem = { id: "m", timestamp: "2026-12-05T12:00:00Z", tokens: { input: 30, output: 8, cached: 10, thoughts: 2, tool: 0, total: 40 } };
  write(path.join(roots.gemini, "tmp/notes/chats/session-1.json"), JSON.stringify({ sessionId: "ge1", messages: [gem] }));

  const accounts = [
    { id: "accC", provider: "chatgpt", name: "ChatGPT" }, { id: "accG", provider: "grok", name: "Grok" }, { id: "accE", provider: "gemini", name: "Gemini" },
  ];
  const ids = { accC: "cx", accG: "gk", accE: "gm" };
  const logins = [
    { provider: "chatgpt", label: "codex", identity: "cx" }, { provider: "grok", label: "grok", identity: "gk" }, { provider: "gemini", label: "gemini", identity: "gm" },
  ];
  const opts = { roots, identityOf: async (a) => ids[a.id] };
  // budget -1: each pass reads at most one file, so the backfill takes several passes and loses nothing
  let passes = 0;
  for (let r; !(r = await scan(accounts, logins, { now: NOW, budgetMs: -1, ...opts })).done; passes++) assert.ok(passes < 20);
  assert.ok(passes >= 2);
  const total = (id) => repos("30d", [id], { now: NOW }).repos[0];
  assert.deepEqual(total("accC").tokens, { in: 120, out: 40, cw: 0, cr: 80 });
  assert.equal(total("accC").name, "notes");
  assert.deepEqual(total("accG").tokens, { in: 14, out: 6, cw: 2, cr: 100 });
  assert.deepEqual(total("accE").tokens, { in: 20, out: 10, cw: 0, cr: 10 });

  const lines = () => fs.readFileSync(path.join(dir, "tokens-2026-12.jsonl"), "utf8").trim().split("\n").length;
  const before = lines();
  await scanAll(accounts, logins, opts);
  assert.equal(lines(), before, "a second scan over unchanged logs adds nothing");
  fs.appendFileSync(upd, jl(gu("p3", "2026-12-05T11:10:00Z")));
  fs.appendFileSync(rollout, jl(tc("2026-12-05T09:03:00Z", u1, 360)));
  await scanAll(accounts, logins, opts);
  assert.deepEqual(total("accG").tokens, { in: 21, out: 9, cw: 3, cr: 150 });
  assert.deepEqual(total("accC").tokens, { in: 180, out: 60, cw: 0, cr: 120 });
});

// E40 (a): a record is counted once by its own id, whatever file it is read from (R13, R14).
test("E40 (a): a resume into a new file, a replaced file and a truncated one count each record once (R13, R14)", async () => {
  fresh();
  const proj = path.join(scratch, "e40a", "p");
  fs.mkdirSync(proj, { recursive: true });
  git(proj, "init", "-q");
  git(proj, "commit", "-q", "--allow-empty", "-m", "root");
  const cdir = path.join(scratch, "claude-e40a");
  const f = (name) => path.join(cdir, "projects", "p", name);
  const pad = "x".repeat(400); // long first records, so the truncated-and-regrown file ends below its old offset
  const rec = (s, id) => ({ ...asst({ s, cwd: proj, id }), pad });
  write(f("s1.jsonl"), jl(rec("s1", "a"), rec("s1", "b"), rec("s1", "c")));
  write(f("s3.jsonl"), jl(rec("s3", "e"), rec("s3", "f"), rec("s3", "g")));
  const accounts = [{ id: "accA", provider: "claude", name: "Max" }];
  const logins = [{ provider: "claude", label: "a", identity: "uuidA/orgA", dir: cdir }];
  const opts = { roots: { claude: [cdir] }, identityOf: async () => "uuidA/orgA" };
  await scanAll(accounts, logins, opts);
  assert.deepEqual(repos("30d", ["accA"], { now: NOW }).repos[0].tokens, { in: 60, out: 30, cw: 12, cr: 600 });

  // claude --resume: session s1's three records copied into a new file, plus one new
  write(f("s2.jsonl"), jl(rec("s1", "a"), rec("s1", "b"), rec("s1", "c"), asst({ s: "s2", cwd: proj, id: "d" })));
  // the original replaced by a byte-identical copy: a new inode at the same size
  const copy = path.join(scratch, "e40a", "s1.copy");
  fs.copyFileSync(f("s1.jsonl"), copy);
  const ino = fs.statSync(f("s1.jsonl")).ino;
  fs.renameSync(copy, f("s1.jsonl"));
  assert.notEqual(fs.statSync(f("s1.jsonl")).ino, ino);
  // a file truncated to its first record and grown by two new ones
  fs.truncateSync(f("s3.jsonl"), JSON.stringify(rec("s3", "e")).length + 1);
  fs.appendFileSync(f("s3.jsonl"), jl(asst({ s: "s3", cwd: proj, id: "h" }), asst({ s: "s3", cwd: proj, id: "i" })));
  await scanAll(accounts, logins, opts);

  const row = repos("30d", ["accA"], { now: NOW }).repos[0];
  assert.deepEqual(row.tokens, { in: 90, out: 45, cw: 18, cr: 900 }, "nine distinct records, each once");
  assert.equal(row.sessions, 3);
});

// E40 (b): a repo whose folder is deleted and that returns at another path months later is one row (R15, R16, R17).
test("E40 (b): delete-and-return keeps one row, renamed only by a newer record, with gaps not zeros (R15, R16, R17)", async () => {
  fresh();
  const base = path.join(scratch, "e40b");
  const A = path.join(base, "A");
  fs.mkdirSync(A, { recursive: true });
  git(A, "init", "-q");
  git(A, "commit", "-q", "--allow-empty", "-m", "root");
  execFileSync("git", ["clone", "-q", "--bare", A, path.join(base, "R.git")], { stdio: "pipe" });
  const cdir = path.join(scratch, "claude-e40b");
  const proj = (slug, file) => path.join(cdir, "projects", slug, file);
  const DAY = 86_400_000;
  const T = Date.parse("2026-07-01T10:00:00Z");
  const iso = (ms) => new Date(ms).toISOString();
  const accounts = [{ id: "accA", provider: "claude", name: "Max" }];
  const logins = [{ provider: "claude", label: "a", identity: "uuidA/orgA", dir: cdir }];
  const opts = { roots: { claude: [cdir] }, identityOf: async () => "uuidA/orgA" };

  write(proj("a", "s1.jsonl"), jl(asst({ s: "s1", cwd: A, id: "r1", t: iso(T) })));
  await scanAll(accounts, logins, opts);
  fs.rmSync(A, { recursive: true, force: true });
  let all = repos("all", ["accA"], { now: NOW });
  assert.equal(all.repos.length, 1, "a deleted folder keeps its row");
  assert.equal(all.repos[0].name, "A");
  assert.ok(all.buckets[0] <= T && all.buckets[0] > T - 32 * DAY, "All starts at the first record");

  const B = path.join(base, "B");
  execFileSync("git", ["clone", "-q", path.join(base, "R.git"), B], { stdio: "pipe" });
  write(proj("b", "s2.jsonl"), jl(asst({ s: "s2", cwd: B, id: "r2", t: iso(T + 120 * DAY) })));
  await scanAll(accounts, logins, opts);
  all = repos("all", ["accA"], { now: NOW });
  assert.equal(all.repos.length, 1, "the same root commit at a new path joins the row");
  const row = all.repos[0];
  assert.equal(row.name, "B");
  assert.equal(row.sessions, 2);
  assert.equal(row.series.filter((v) => v !== null).length, 2, "two months with records");
  assert.ok(!row.series.includes(0), "months without records are gaps, never 0");

  // a log from the gone /A, read late, charges the same row and does not rename it
  write(proj("a", "s3.jsonl"), jl(asst({ s: "s3", cwd: A, id: "r3", t: iso(T + 10 * DAY) })));
  await scanAll(accounts, logins, opts);
  all = repos("all", ["accA"], { now: NOW });
  assert.equal(all.repos.length, 1);
  assert.equal(all.repos[0].name, "B");
  assert.equal(all.repos[0].tokens.in, 30);
  assert.equal(all.repos[0].sessions, 3);
});

// E40 upgrade: the first launch of the E40 build starts from a scan.json written before it (no inode, per-file ids,
// Grok np, Gemini n, no counted lists). Records counted then must not count again when a CLI later copies or
// rewrites them (R13, R14; the spec's "Good: a resumed Claude session").
test("E40 upgrade: a pre-E40 scan.json counts nothing twice after a resume, a new usage.json or a replaced file (R13, R14)", async () => {
  const dir = fresh();
  const proj = path.join(scratch, "e40u", "notes"); // outside git: keyed path:<proj>
  fs.mkdirSync(proj, { recursive: true });
  const roots = { claude: [path.join(scratch, "claude-e40u")], codex: path.join(scratch, "codex-e40u"), grok: path.join(scratch, "grok-e40u"), gemini: path.join(scratch, "gemini-e40u") };
  const T = "2026-12-05T10:00:00Z";
  const cf = (n) => path.join(roots.claude[0], "projects/p", n);
  const as = (s, id) => asst({ s, cwd: proj, id, t: T, i: 10, o: 1, cw: 0, cr: 0 });
  write(cf("s1.jsonl"), jl(as("s1", "a"), as("s1", "b"), as("s1", "c")));
  const tc = (t, total) => ({ timestamp: t, type: "event_msg", payload: { type: "token_count", info: { last_token_usage: { input_tokens: 10, output_tokens: 1 }, total_token_usage: { total_tokens: total } } } });
  const meta = { timestamp: T, type: "session_meta", payload: { id: "cx1", cwd: proj } };
  const rollout = (n) => path.join(roots.codex, "sessions/2026/12/05", n);
  write(rollout("rollout-1.jsonl"), jl(meta, tc(T, 11)));
  const gsess = (id) => path.join(roots.grok, "sessions", encodeURIComponent(proj), id);
  const gu = (p, t) => ({ timestamp: Date.parse(t), params: { update: { prompt_id: p, usage: { inputTokens: 10, outputTokens: 1 } } } });
  const turns = (n) => JSON.stringify({ turns: Array.from({ length: n }, (_, j) => ({ turnNumber: j + 1, endedAt: Date.parse(`2026-12-05T11:0${j + 1}:00Z`), inputTokens: 10, outputTokens: 1 })) });
  for (const id of ["g1", "g2"]) {
    write(path.join(gsess(id), "summary.json"), JSON.stringify({ info: { id, cwd: proj } }));
    write(path.join(gsess(id), "updates.jsonl"), jl(gu("p1", "2026-12-05T11:01:00Z"), gu("p2", "2026-12-05T11:02:00Z")));
  }
  write(path.join(gsess("g2"), "usage.json"), turns(3)); // appeared between the last pre-E40 run and the upgrade
  write(path.join(roots.gemini, "projects.json"), JSON.stringify({ projects: { [proj]: "notes" } }));
  const gfile = path.join(roots.gemini, "tmp/notes/chats/session-1.json");
  const gm = (id, t) => ({ id, timestamp: t, tokens: { input: 10, output: 1 } });
  write(gfile, JSON.stringify({ sessionId: "ge1", messages: [gm("m1", "2026-12-05T12:00:00Z")] }));

  // What the pre-E40 build left: token lines for every record above, cursors at the end of each file, no counted lists.
  const size = (f) => fs.statSync(f).size;
  const line = (a, s, n) => ({ h: "2026-12-05T10Z", a, r: `path:${proj}`, s, b: "l", l: T, in: 10 * n, out: n, cw: 0, cr: 0, n });
  write(path.join(dir, "tokens-2026-12.jsonl"), jl(line("accA", "s1", 3), line("accC", "cx1", 1), line("accG", "g1", 2), line("accG", "g2", 2), line("accE", "ge1", 1)));
  const gst = fs.statSync(gfile);
  write(path.join(dir, "scan.json"), JSON.stringify({ files: {
    [cf("s1.jsonl")]: { off: size(cf("s1.jsonl")), ids: ["a", "b", "c"] },
    [rollout("rollout-1.jsonl")]: { off: size(rollout("rollout-1.jsonl")), lt: 11, cwd: proj, sid: "cx1" },
    [path.join(gsess("g1"), "updates.jsonl")]: { off: size(path.join(gsess("g1"), "updates.jsonl")), np: 2, ids: ["p1", "p2"] },
    [path.join(gsess("g2"), "updates.jsonl")]: { off: size(path.join(gsess("g2"), "updates.jsonl")), np: 2, ids: ["p1", "p2"] },
    [gfile]: { off: 0, size: gst.size, mt: gst.mtimeMs, n: 1 },
  } }));

  const accounts = [{ id: "accA", provider: "claude", name: "A" }, { id: "accC", provider: "chatgpt", name: "C" }, { id: "accG", provider: "grok", name: "G" }, { id: "accE", provider: "gemini", name: "E" }];
  const ids = { accA: "ua", accC: "cx", accG: "gk", accE: "gm" };
  const logins = [{ provider: "claude", label: "a", identity: "ua", dir: roots.claude[0] }, { provider: "chatgpt", label: "codex", identity: "cx" }, { provider: "grok", label: "grok", identity: "gk" }, { provider: "gemini", label: "gemini", identity: "gm" }];
  const opts = { roots, identityOf: async (a) => ids[a.id] };
  const tokens = () => Object.fromEntries(accounts.map((a) => [a.id, repos("30d", [a.id], { now: NOW }).repos[0]?.tokens.in ?? 0]));

  await scanAll(accounts, logins, opts); // the upgrade launch: only g2's turn 3 is new
  assert.deepEqual(tokens(), { accA: 30, accC: 10, accG: 50, accE: 10 }, "upgrade pass");

  write(cf("s2.jsonl"), jl(as("s1", "a"), as("s1", "b"), as("s1", "c"), as("s2", "d"))); // claude --resume
  write(rollout("rollout-2.jsonl"), jl(meta, tc(T, 11), tc("2026-12-05T10:05:00Z", 22))); // codex resume
  write(path.join(gsess("g1"), "usage.json"), turns(3)); // Grok starts writing usage.json for g1
  const tmp = `${gfile}.new`; // Gemini rewrites by temp + rename: a new inode
  fs.writeFileSync(tmp, JSON.stringify({ sessionId: "ge1", messages: [gm("m1", "2026-12-05T12:00:00Z"), gm("m2", "2026-12-05T12:05:00Z")] }));
  fs.renameSync(tmp, gfile);
  await scanAll(accounts, logins, opts);
  assert.deepEqual(tokens(), { accA: 40, accC: 20, accG: 60, accE: 20 }, "each copied or rewritten record once, each new one added");
});

// E40 upgrade phase (R18): while any cursor is pre-E40 a pass only marks what the old cursors counted, oldest file
// first, within the 1 s budget (R9), and charges nothing; a resume, a replaced file or a new usage.json seen during
// the upgrade is charged only after it, past the marked keys. Rows A-D are review 2 of E40's fix round.
test("E40 upgrade phase: nothing is charged until every pre-E40 cursor is marked, within the budget (R9, R13, R14, R18)", async () => {
  const proj = path.join(scratch, "e40p", "notes");
  fs.mkdirSync(proj, { recursive: true });
  const T = "2026-12-05T10:00:00Z";
  const as = (s, id) => asst({ s, cwd: proj, id, t: T, i: 10, o: 1, cw: 0, cr: 0 });
  const pad = jl(...Array.from({ length: 5 * 1024 }, () => ({ type: "user", pad: "x".repeat(1000) }))); // > one 4 MB read
  const gu = (p, t) => ({ timestamp: Date.parse(t), params: { update: { prompt_id: p, usage: { inputTokens: 10, outputTokens: 1 } } } });
  const accounts = [{ id: "accA", provider: "claude", name: "A" }, { id: "accG", provider: "grok", name: "G" }];
  const ids = { accA: "ua", accG: "gk" };
  const tokens = (id) => repos("30d", [id], { now: NOW }).repos[0]?.tokens.in ?? 0;
  const replace = (f, text) => { fs.writeFileSync(`${f}.new`, text); fs.renameSync(`${f}.new`, f); };
  // What the pre-E40 build left: its token lines and one inode-less cursor at the end of each file, no counted lists.
  const setup = (row, files, lines) => {
    const dir = fresh();
    const roots = { claude: [path.join(scratch, `claude-e40p-${row}`)], grok: path.join(scratch, `grok-e40p-${row}`) };
    const cursors = {};
    for (const [rel, text, extra] of files(roots)) { write(rel, text); cursors[rel] = { off: fs.statSync(rel).size, ...extra }; }
    write(path.join(dir, "tokens-2026-12.jsonl"), jl(...lines.map(([a, s, n]) => ({ h: "2026-12-05T10Z", a, r: `path:${proj}`, s, b: "l", l: T, in: 10 * n, out: n, cw: 0, cr: 0, n }))));
    write(path.join(dir, "scan.json"), JSON.stringify({ files: cursors }));
    const logins = [{ provider: "claude", label: "a", identity: "ua", dir: roots.claude[0] }, { provider: "grok", label: "grok", identity: "gk" }];
    return { roots, logins, opts: { roots, identityOf: async (a) => ids[a.id] } };
  };
  const cf = (roots, n) => path.join(roots.claude[0], "projects/p", n);
  const one = (s, o, budgetMs = -1) => scan(accounts, s.logins, { now: NOW, budgetMs, ...o });

  // A: a resume written while the app was closed has no cursor and the newest mtime; it is charged after the old file is marked
  {
    const s = setup("A", (r) => [[cf(r, "s1.jsonl"), jl(as("s1", "a"), as("s1", "b"), as("s1", "c"))]], [["accA", "s1", 3]]);
    write(cf(s.roots, "s2.jsonl"), jl(as("s1", "a"), as("s1", "b"), as("s1", "c"), as("s2", "d")));
    fs.utimesSync(cf(s.roots, "s2.jsonl"), new Date(), new Date(Date.now() + 60_000));
    await scanAll(accounts, s.logins, s.opts);
    assert.equal(tokens("accA"), 40, "A: the resume's copies of s1 count once");
  }
  // B: an upgrade re-read stopped by the budget, then the file replaced (new inode): its old offset still marks
  {
    const body = jl(as("s1", "a")) + pad + jl(as("s1", "b"), as("s1", "c"));
    const s = setup("B", (r) => [[cf(r, "s1.jsonl"), body]], [["accA", "s1", 3]]);
    assert.equal((await one(s, s.opts)).done, false, "B: the 5 MB re-read does not fit one pass");
    replace(cf(s.roots, "s1.jsonl"), body + jl(as("s1", "d")));
    await scanAll(accounts, s.logins, s.opts);
    assert.equal(tokens("accA"), 40, "B: only d is new");
  }
  // C: a Grok updates.jsonl re-read stopped by the budget, then usage.json appears: the old np prompts stay counted
  {
    const s = setup("C", (r) => {
      const gs = path.join(r.grok, "sessions", encodeURIComponent(proj), "g1");
      write(path.join(gs, "summary.json"), JSON.stringify({ info: { id: "g1", cwd: proj } }));
      return [[path.join(gs, "updates.jsonl"), jl(gu("p1", "2026-12-05T11:01:00Z")) + pad + jl(gu("p2", "2026-12-05T11:02:00Z")), { np: 2, ids: ["p1", "p2"] }]];
    }, [["accG", "g1", 2]]);
    assert.equal((await one(s, s.opts)).done, false);
    const gs = path.join(s.roots.grok, "sessions", encodeURIComponent(proj), "g1");
    write(path.join(gs, "usage.json"), JSON.stringify({ turns: [1, 2, 3].map((n) => ({ turnNumber: n, endedAt: Date.parse(`2026-12-05T11:0${n}:00Z`), inputTokens: 10, outputTokens: 1 })) }));
    await scanAll(accounts, s.logins, s.opts);
    assert.equal(tokens("accG"), 30, "C: turns 1 and 2 were counted before E40, turn 3 is new");
  }
  // D: marking is work (R9): a pass with no budget left marks one file, says it is not done, and charges nothing
  {
    const s = setup("D", (r) => Array.from({ length: 4 }, (_, i) => [cf(r, `d${i}.jsonl`), jl(as(`d${i}`, `m${i}`))]), [0, 1, 2, 3].map((i) => ["accA", `d${i}`, 1]));
    const r = await one(s, s.opts);
    assert.deepEqual([r.done, r.files], [false, 1], "D: one file per pass");
    assert.equal(tokens("accA"), 40, "D: nothing charged by an upgrade pass");
    let passes = 1;
    while (!(await one(s, s.opts)).done) assert.ok(++passes < 20);
    assert.ok(passes >= 4);
    assert.equal(tokens("accA"), 40, "D: nothing charged by the whole upgrade");
    write(cf(s.roots, "d9.jsonl"), jl(as("d0", "m0"), as("d1", "m1"), as("d9", "m9")));
    await scanAll(accounts, s.logins, s.opts);
    assert.equal(tokens("accA"), 50, "D: every old record was marked");
  }
  // E-G (review of 9af258fa): a file that cannot be read during its upgrade pass. The phase always ends, and nothing an
  // old cursor counted is charged again.
  const gemini = (r, tag) => {
    r.gemini = path.join(scratch, `gemini-e40p-${tag}`);
    write(path.join(r.gemini, "projects.json"), JSON.stringify({ projects: { [proj]: "notes" } }));
    return path.join(r.gemini, "tmp/notes/chats/session-1.json");
  };
  const gdoc = (n) => JSON.stringify({ sessionId: "ge1", messages: Array.from({ length: n }, (_, j) => ({ id: `m${j}`, timestamp: T, tokens: { input: 10, output: 1 } })) });
  const gaccounts = [...accounts, { id: "accE", provider: "gemini", name: "E" }];
  ids.accE = "gm";
  // E: a Gemini file caught mid-rewrite on its upgrade pass is tried again; one still broken after the bound leaves the
  // phase, and its old n messages are still not charged when it is readable again
  for (const broken of [1, 5]) {
    let gf;
    const s = setup(`E${broken}`, (r) => { gf = gemini(r, `E${broken}`); write(gf, gdoc(3)); return [[gf, gdoc(3), { n: 3, size: fs.statSync(gf).size, mt: fs.statSync(gf).mtimeMs }]]; }, [["accE", "ge1", 3]]);
    s.opts.roots = s.roots;
    s.logins.push({ provider: "gemini", label: "gemini", identity: "gm" });
    fs.writeFileSync(gf, gdoc(3).slice(0, 40));
    for (let k = 0; k < broken; k++) await scan(gaccounts, s.logins, { now: NOW, ...s.opts });
    if (broken > 3) await scanAll(gaccounts, s.logins, s.opts); // past the bound the phase ends with the file still broken
    fs.writeFileSync(gf, gdoc(4));
    await scanAll(gaccounts, s.logins, s.opts);
    assert.equal(repos("30d", ["accE"], { now: NOW }).repos[0].tokens.in, 40, `E${broken}: m0-m2 were counted before E40, m3 is new`);
  }
  // F: a Grok updates.jsonl whose cwd cannot be found ends its upgrade, so new work is charged again
  {
    const s = setup("F", (r) => {
      const gs = path.join(r.grok, "sessions", "%E0%A4%A", "g1"); // a malformed escape and no summary.json: no cwd
      return [[path.join(gs, "updates.jsonl"), jl(gu("p1", "2026-12-05T11:01:00Z")), { np: 1, ids: ["p1"] }]];
    }, [["accG", "g1", 1]]);
    write(cf(s.roots, "s2.jsonl"), jl(as("s2", "b")));
    await scanAll(accounts, s.logins, s.opts);
    assert.equal(tokens("accA"), 10, "F: the phase ended and s2 is charged");
    assert.equal(tokens("accG"), 10, "F: the Grok prompt is not charged again");
  }
  // G: a Claude log that cannot be opened on its upgrade pass leaves the phase at its old offset
  {
    const s = setup("G", (r) => [[cf(r, "s1.jsonl"), jl(as("s1", "a"), as("s1", "b"))]], [["accA", "s1", 2]]);
    fs.chmodSync(cf(s.roots, "s1.jsonl"), 0);
    await one(s, s.opts);
    fs.chmodSync(cf(s.roots, "s1.jsonl"), 0o600);
    fs.appendFileSync(cf(s.roots, "s1.jsonl"), jl(as("s1", "c")));
    await scanAll(accounts, s.logins, s.opts);
    assert.equal(tokens("accA"), 30, "G: a and b once, c new");
  }
});

test("GEMINI-NAME-1: a Gemini folder named sha256(cwd) is charged to that folder's repo; an unmatched one gets a short label, never the hash", async () => {
  fresh();
  const { createHash } = await import("node:crypto");
  const sha = (s) => createHash("sha256").update(s).digest("hex");
  const known = path.join(scratch, "gn-plain", "billing"); // outside git: named by its folder
  const sibling = path.join(scratch, "gn-plain", "atlas"); // never seen by any harness, found as a sibling
  fs.mkdirSync(known, { recursive: true }); fs.mkdirSync(sibling, { recursive: true });
  const roots = { gemini: path.join(scratch, "gn-gemini") };
  write(path.join(roots.gemini, "projects.json"), JSON.stringify({ projects: {} }));
  write(path.join(roots.gemini, "trustedFolders.json"), JSON.stringify({ [known]: "TRUST_FOLDER" }));
  const gem = (id) => ({ sessionId: id, messages: [{ id: "m", timestamp: "2026-12-05T12:00:00Z", tokens: { input: 30, output: 8, cached: 10, thoughts: 2, tool: 0, total: 40 } }] });
  const lost = "f".repeat(64);
  write(path.join(roots.gemini, `tmp/${sha(sibling)}/chats/session-1.json`), JSON.stringify(gem("g1")));
  write(path.join(roots.gemini, `tmp/${lost}/chats/session-1.json`), JSON.stringify(gem("g2")));
  const accounts = [{ id: "accE", provider: "gemini", name: "E" }];
  const logins = [{ provider: "gemini", label: "gemini", identity: "gm" }];
  await scanAll(accounts, logins, { roots, identityOf: async () => "gm" });
  const names = repos("30d", ["accE"], { now: NOW }).repos.map((r) => r.name).sort();
  assert.deepEqual(names, ["Gemini folder ffffff", "atlas"]);
});

// SUBONLY (operator, 2026-12-15): tokens read from <session>/subagents/*.jsonl are charged with sub: 1, and a repo only sub-agents used reads subOnly.
test("claudeJob marks sub-agent log records: a repo used only by sub-agents is subOnly, one the main session also used is not", async () => {
  fresh();
  const cdir = path.join(scratch, "claude-sub");
  const proj = (slug, file) => path.join(cdir, "projects", slug, file);
  const mk = (name) => { const d = path.join(scratch, "work", name); fs.mkdirSync(d, { recursive: true }); git(d, "init", "-q"); git(d, "commit", "-q", "--allow-empty", "-m", `root ${name}`); return d; }; // distinct messages: one second apart or less, two roots would hash alike
  const onlySub = mk("subonly"), both = mk("both");
  write(proj("a", "s1.jsonl"), jl(asst({ s: "s1", cwd: path.join(scratch, "work", "elsewhere"), id: "x0" })));
  write(proj("a", "s1/subagents/agent-1.jsonl"), jl({ ...asst({ s: "s1", cwd: onlySub, id: "x1", model: "MiniMax-M4" }), isSidechain: true }));
  write(proj("b", "s2.jsonl"), jl(asst({ s: "s2", cwd: both, id: "x2" })));
  write(proj("b", "s2/subagents/agent-1.jsonl"), jl({ ...asst({ s: "s2", cwd: both, id: "x3" }), isSidechain: true }));
  const accounts = [{ id: "accM", provider: "minimax", name: "MiniMax" }, { id: "accA", provider: "claude", name: "Max" }];
  await scanAll(accounts, [{ provider: "claude", label: "a", identity: "uuidA/orgA", dir: cdir }], { roots: { claude: [cdir] }, identityOf: async (a) => (a.id === "accA" ? "uuidA/orgA" : "") });
  const m = repos("30d", ["accM"], { now: NOW });
  assert.deepEqual(m.repos.map((p) => [p.name, !!p.subOnly]), [["subonly", true]]);
  const a = repos("30d", ["accA"], { now: NOW });
  assert.equal(a.repos.find((p) => p.name === "both").subOnly, undefined, "main session tokens too");
});
