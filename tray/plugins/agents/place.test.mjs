// AG-PLACE (operator, 2026-12-14): an agent is its harness + place, whatever its process. Rounds against a fake `minion` and real temp folders for the git layouts.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { SLOT_MS as S, agentView } from "./history.mjs";
import { resolveHash } from "./index.mjs";
import { fed } from "./hostfeed.testkit.mjs";

const T0 = Date.parse("12 Dec 2026 12:00:00");
const line = (pid, cmd, cpu = 0) => `${String(pid).padStart(5)}  1 Sat 12 Dec 10:0${pid % 10}:00 2026 ${cpu.toFixed(1).padStart(5)} ${cmd}\n`;

// A repo with a subfolder and a linked worktree, as git lays them out.
function repo() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "place-")));
  const r = path.join(root, "repo"), wt = path.join(r, ".claude", "worktrees", "agent-a7e7df39");
  fs.mkdirSync(path.join(r, ".git", "worktrees", "agent-a7e7df39"), { recursive: true });
  fs.mkdirSync(path.join(r, "sub"), { recursive: true });
  fs.mkdirSync(wt, { recursive: true });
  fs.writeFileSync(path.join(wt, ".git"), `gitdir: ${path.join(r, ".git", "worktrees", "agent-a7e7df39")}\n`);
  return { root, r, wt, sub: path.join(r, "sub") };
}

function world(stored = new Map()) {
  const w = { ps: "", cwds: {}, glances: [], posts: [], handlers: {}, stored };
  w.minion = {
    on: () => {}, handle: (m, fn) => { w.handlers[m] = fn; },
    store: { get: async (k) => stored.get(k) ?? null, set: async (k, v) => { stored.set(k, JSON.parse(JSON.stringify(v))); } },
    ui: { post: async (t, d) => { w.posts.push([t, d]); }, setGlance: async (v) => { w.glances.push(v); }, fill: async () => {}, openTopic: async (x) => { w.posts.push(["open", x]); } },
    prefs: { get: async () => ({ workingSeconds: 30, cpuPercent: 5}) },
    projects: { list: async () => [] }, accounts: { list: async () => [] },
  };
  w.run = async (cmd) => ({ code: 0, out: cmd === "ps" ? w.ps : cmd === "lsof" ? Object.entries(w.cwds).map(([pid, d]) => `p${pid}\nfcwd\nn${d}\n`).join("") : "" });
  return w;
}
const start = (w, t) => fed(w.minion, { run: w.run, now: () => t.v, rootsOf: () => [], uid: 1, home: "/nowhere" });
const aids = (a) => a.state().rows.map((r) => r.aid);

test("(a) pid 100 ends and pid 200 starts with the same harness in the same repo: one agent, one id, history from both runs", async () => {
  const x = repo(), w = world(), t = { v: T0 };
  const a = start(w, t);
  w.ps = line(100, "claude --x", 9); w.cwds = { 100: x.r };
  await a.round();
  const id = aids(a)[0];
  assert.match(id, /^a-[0-9a-f]{12}$/);
  t.v += 2 * S;
  w.ps = line(200, "claude --x", 9); w.cwds = { 200: x.r }; // 100 is gone
  await a.round();
  assert.deepEqual(aids(a), [id], "same id after the restart");
  assert.equal(a.history().agents.size, 1);
  const ag = a.history().agents.get(id);
  assert.equal(ag.slots.size, 2, "a slot from each run");
  assert.deepEqual(ag.runs.map((r) => [r.pid, r.ended === null]), [[200, true], [100, false]]);
  const v = await w.handlers.agent({ key: id, range: "24h" });
  assert.deepEqual([v.found, v.runs.length, v.values.filter((n) => n != null).length], [true, 2, 2]);
  assert.equal(w.glances.at(-1).rows.length, 1);
  assert.equal(w.glances.at(-1).rows[0].open, id);
});

test("(b) a subfolder of the repo is the repo", async () => {
  const x = repo(), w = world(), t = { v: T0 };
  const a = start(w, t);
  w.ps = line(100, "claude --x") + line(200, "claude --y"); w.cwds = { 100: x.sub, 200: x.r };
  await a.round();
  assert.equal(new Set(aids(a)).size, 1);
});

test("(c) a linked worktree and the main checkout are two agents; a subfolder of the worktree is the worktree", async () => {
  const x = repo(), w = world(), t = { v: T0 };
  const a = start(w, t);
  w.ps = line(100, "claude --x") + line(200, "claude --y") + line(300, "claude --z"); w.cwds = { 100: x.r, 200: x.wt, 300: x.wt };
  await a.round();
  const [r100, r200, r300] = ["100", "200", "300"].map((p) => a.state().rows.find((r) => r.pid === Number(p)).aid);
  assert.notEqual(r100, r200);
  assert.equal(r200, r300);
  assert.equal(w.posts.at(-1)[1].agents.length, 2);
});

test("(d) Claude and Grok on the same repo are two agents", async () => {
  const x = repo(), w = world(), t = { v: T0 };
  const a = start(w, t);
  w.ps = line(100, "claude --x") + line(200, "grok --y"); w.cwds = { 100: x.r, 200: x.r };
  await a.round();
  assert.equal(new Set(aids(a)).size, 2);
  assert.equal(a.history().agents.size, 2);
});

test("(e) two live runs of one agent: one list entry saying 2 running, working when either works; counts count agents", async () => {
  const x = repo(), w = world(), t = { v: T0 };
  const a = start(w, t);
  w.ps = line(100, "claude --x", 0) + line(200, "claude --y", 40); w.cwds = { 100: x.r, 200: x.r };
  await a.round();
  const snap = w.posts.at(-1)[1];
  assert.equal(snap.agents.length, 1);
  assert.deepEqual([snap.agents[0].running, snap.agents[0].state, snap.agents[0].runs.length], [2, "working", 2]);
  assert.deepEqual(snap.counts, { working: 1, idle: 0 });
  const g = w.glances.at(-1).rows;
  assert.equal(g.length, 1);
  assert.match(g[0].value, /2 running/);
  assert.equal(g[0].status, "working");
  w.ps = line(100, "claude --x", 0) + line(200, "claude --y", 0);
  await a.round();
  assert.deepEqual([w.posts.at(-1)[1].agents[0].state, w.posts.at(-1)[1].counts], ["idle", { working: 0, idle: 1 }]);
  const o = await w.handlers.overview({ range: "24h" });
  assert.equal(o.agentCount, 1, "the overview counts agents, not runs");
});

test("recently ended: an agent with no live run, whose last run ended within 24 h, newest first; gone after 24 h", async () => {
  const x = repo(), w = world(), t = { v: T0 };
  const a = start(w, t);
  w.ps = line(100, "claude --x") + line(200, "grok --y"); w.cwds = { 100: x.r, 200: x.r };
  await a.round();
  t.v += S;
  w.ps = line(200, "grok --y");
  await a.round();
  const ended = w.posts.at(-1)[1].ended;
  assert.deepEqual(ended.map((e) => [e.provider, e.endedAt]), [["claude", t.v]]);
  t.v += 25 * 3_600_000;
  await a.round();
  assert.deepEqual(w.posts.at(-1)[1].ended, []);
});

test("restart of Minion: the stored history comes back under the same agent id, and the agent page keeps its runs", async () => {
  const x = repo(), stored = new Map(), t = { v: T0 };
  const w1 = world(stored), a1 = start(w1, t);
  w1.ps = line(100, "claude --x", 9); w1.cwds = { 100: x.r };
  await a1.round();
  await a1.round();
  const id = aids(a1)[0];
  t.v += 6 * S;
  const w2 = world(stored), a2 = start(w2, t);
  w2.ps = line(300, "claude --x", 9); w2.cwds = { 300: x.r };
  await a2.round();
  assert.deepEqual(aids(a2), [id]);
  const v = agentView(a2.history(), { key: id, range: "24h", at: t.v });
  assert.deepEqual(v.runs.map((r) => r.pid), [300, 100]);
});

test("(g) the old hashes resolve to the agent a live process belongs to; a gone process resolves to nothing", async () => {
  const x = repo(), w = world(), t = { v: T0 };
  const a = start(w, t);
  w.ps = line(100, "claude --x") + line(150, "claude --child"); w.cwds = { 100: x.r, 150: x.sub };
  await a.round();
  const rows = a.state().rows, id = rows[0].aid;
  assert.equal(resolveHash("#pid-100", rows), id);
  assert.equal(resolveHash(`#agent-100-${rows[0].started}`, rows), id);
  assert.equal(resolveHash("#pid-999", rows), null);
  assert.equal(resolveHash(`#${id}`, rows), id);
  assert.equal(resolveHash("#junk", rows), null);
  assert.equal(await w.handlers.resolve({ hash: "#pid-100" }), id);
});
