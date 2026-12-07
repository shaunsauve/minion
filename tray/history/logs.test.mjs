// E36 part 2 + E38 (docs/specs/minion-watch-history.md "The test that fails today"): fixture logs in, rows out.
// Fixture git repos and logs live under the OS temp dir; nothing here touches a real log folder.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { scan } from "./logs.mjs";
import { repos } from "./store.mjs";

const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mw-logs-")));
let n = 0;
function fresh() {
  process.env.IAHP_USAGE_ROOT = path.join(scratch, `usage${n++}`);
  return path.join(process.env.IAHP_USAGE_ROOT, "history");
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
  const main = path.join(scratch, "work", "iahp");
  fs.mkdirSync(main, { recursive: true });
  git(main, "init", "-q");
  git(main, "commit", "-q", "--allow-empty", "-m", "root");
  const wt1 = path.join(scratch, "work", "iahp-wt1");
  const wt2 = path.join(scratch, "work", "iahp-wt2");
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
  assert.equal(row.name, "iahp", "named by the main checkout, not the worktree");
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
  const gu = (p, t) => ({ timestamp: Date.parse(t), method: "session/update", params: { update: { prompt_id: p, usage: { inputTokens: 7, outputTokens: 3, cachedReadTokens: 50, cacheCreationTokens: 1 } } } });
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
  for (let r; !(r = await scan(accounts, logins, { now: NOW, budgetMs: -1, ...opts })).done; passes++) assert.ok(passes < 20, JSON.stringify(r));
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
