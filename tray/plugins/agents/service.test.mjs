// ACT-SERVICE (companion spec test (d), first half): activity.now answers with no cwd, no resume command, no AI session id, no pid, no model, no args; a ~/ project
// becomes its last folder name; ids are opaque 8-hex hashes. The providing side is also registered through the real `minion.services.answer` of a fake minion.
import assert from "node:assert/strict";
import test from "node:test";
import { fed } from "./hostfeed.testkit.mjs";
import { createHistory } from "./history.mjs";
import { activityNow, nameOnly } from "./service.mjs";

const row = (o = {}) => ({ pid: 4242, started: 1_699_990_000_000, provider: "claude", harness: "claude", harnessName: "Claude Code", cwd: "~/src/minion", project: "minion", worktree: { short: "a7e7", name: "agent-a7e7df39", dir: "~/src/minion/.claude/worktrees/agent-a7e7df39" },
  model: "claude-opus-4", state: "working", cmd: "claude --dangerously-skip-permissions", aiSession: "0b9c8e1a-1111-4222-8333-444455556666", login: "default", account: "Evo", children: [], ...o });
const ended = (o = {}) => ({ aiSession: "11111111-2222-4333-8444-555566667777", provider: "claude", project: "minion", worktree: "a7e7", class: "cut short", endedAt: 1_699_999_000_000, cwd: "~/src/minion", resume: "cd ~/src/minion && claude --resume 11111111-2222-4333-8444-555566667777", ...o });

test("the answer is stripped: nothing but the spec's fields, opaque ids, project names only", () => {
  const out = activityNow({ last: { rows: [row(), row({ pid: 99, project: "~/Downloads/tmp", worktree: null, state: "idle" })], ended: [ended(), ended({ aiSession: "x", project: "~/Downloads/tmp", worktree: null, class: "finished" })], at: 1_700_000_000_000, stale: false }, hist: createHistory(), now: 1_700_000_001_000 });
  assert.deepEqual(Object.keys(out).sort(), ["agents", "asOf", "ended", "running", "stale"]);
  assert.deepEqual(Object.keys(out.agents[0]).sort(), ["active", "harness", "id", "project", "provider", "startedAt", "state", "worktree"]);
  assert.deepEqual(Object.keys(out.ended[0]).sort(), ["class", "endedAt", "harness", "id", "project", "provider", "worktree"]);
  assert.match(out.agents[0].id, /^[0-9a-f]{8}$/);
  assert.notEqual(out.agents[0].id, out.agents[1].id);
  assert.deepEqual(out.agents.map((a) => a.project), ["minion", "tmp"], "a ~/ fallback is only its last folder");
  assert.equal(out.agents[0].worktree, "a7e7");
  assert.equal(out.agents[0].active, null, "no history yet: unknown, not 0");
  const text = JSON.stringify(out);
  for (const bad of ["cwd", "resume", "4242", "claude-opus", "0b9c8e1a", "11111111", "dangerously", "~/", "/Users", "Downloads"]) assert.ok(!text.includes(bad), `${bad} must not be in the answer`);
  assert.deepEqual([nameOnly("/a/b/c/"), nameOnly("minion"), nameOnly(""), nameOnly("~")], ["c", "minion", "unknown", "~"]);
});

test("the plugin provides activity.now through minion.services.answer and answers it after one host round", async () => {
  const answers = new Map();
  const minion = {
    services: { answer: (n, fn) => answers.set(n, fn) }, handle() {}, on() {}, prefs: { get: async () => ({}) }, store: { get: async () => null, set: async () => {} },
    projects: { list: async () => [] }, accounts: { list: async () => [] }, ui: { post: async () => {}, setGlance: async () => {}, fill: async () => {} },
    exec: async () => { throw new Error("no ps in a test"); },
  };
  const a = fed(minion, { run: async () => { throw new Error("no ps in a test"); }, now: () => 1_700_000_000_000 });
  assert.ok(answers.has("activity.now"));
  await a.round(); // the host's round failed: unknown
  const out = await answers.get("activity.now")();
  assert.equal(out.running, true);
  assert.deepEqual(out.agents, []);
  assert.equal(out.stale, true, "the host round was unknown: the list is marked stale");
});
