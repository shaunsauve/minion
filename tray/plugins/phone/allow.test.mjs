// PHONE-ALLOW (spec test (d), CP7): a dirty Activity answer comes out without cwd, resume, pid, model or an @-address; every key of a built snapshot is in the spec's
// "Data that crosses" list; H7's checks drop what they find and say so; no field is named so the hub's key filter would match a legitimate one.
import assert from "node:assert/strict";
import test from "node:test";
import { allowEvent, buildEvents, buildState, scrub } from "./allow.mjs";
import { addressesOf } from "./index.mjs";

const SPEC_KEYS = new Set(["seq", "mac", "name", "minion", "addresses", "levels", "warn", "bad", "usage", "asOf", "accounts", "id", "provider", "state", "windows", "window", "label", "left", "resetsAt", "level", "class", "paceLeft", "pace",
  "activity", "stale", "running", "agents", "harness", "project", "worktree", "active", "startedAt", "ended", "endedAt"]);
const keysOf = (v, out = new Set()) => { if (Array.isArray(v)) v.forEach((x) => keysOf(x, out)); else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { out.add(k); keysOf(x, out); } return out; };

test("a snapshot is built field by field: unknown fields do not cross, and every key is one the spec lists", () => {
  const body = buildState({
    mac: { name: "Studio", minion: "0.2.0", addresses: ["192.168.1.20", "studio.local"], levels: { warn: 20, bad: 10 }, hostname: "x", user: "shaun" },
    usage: { asOf: 5, email: "a@b.co", accounts: [{ id: "k1", provider: "claude", name: "Evo", state: "fresh", plan: "max", launchEnv: { A: "/Users/x" }, dirs: ["/Users/x/.claude"], windows: [{ window: "5h", label: "5h", left: 18.25, resetsAt: 9, level: "warn", class: "short", paceLeft: 60, pace: "usingFast", own: 100, parts: { chat: 1 } }] }] },
    activity: { asOf: 6, stale: false, agents: [{ id: "a1b2c3d4", provider: "claude", harness: "Claude Code", project: "minion", worktree: "a7e7", state: "working", active: 41.6, startedAt: 7, cwd: "/Users/x", pid: 4, model: "m", resume: "claude --resume 1" }], ended: [{ id: "e1e1e1e1", provider: "claude", harness: "Claude Code", project: "dev@example.com", worktree: null, class: "cut short", endedAt: 8 }] },
    activityRunning: true, seq: 3,
  });
  assert.deepEqual([...keysOf(body)].filter((k) => !SPEC_KEYS.has(k)), []);
  assert.equal(body.usage.accounts[0].windows[0].left, 18.25, "numbers are unrounded");
  assert.equal(body.activity.agents[0].active, 42);
  assert.equal(body.activity.ended[0].project, undefined, "an @-address is dropped, never sent");
  assert.deepEqual(buildState({ mac: {}, usage: null, activity: null, activityRunning: false, seq: 0 }).activity, { running: false });
  assert.equal(buildState({ mac: {}, usage: null, activity: null, activityRunning: true, seq: 0 }).activity, null);
});

test("H7's checks over the finished answer: credential-named keys, JWTs, addresses, paths and AI session ids are dropped and reported", () => {
  const dropped = [];
  const out = scrub({ ok: "fine", apiKey: "x", nested: { token: "t", name: "Grok", jwt: "eyJhbGciOiJI.eyJzdWIiOiIx.sig", mail: "me@example.com", where: "~/Downloads/tmp", abs: "/Users/x/y", id: "0b9c8e1a-1111-4222-8333-444455556666" }, list: ["a", "b@c.de", "/etc/passwd/x"] }, (p, why) => dropped.push(`${p}:${why}`));
  assert.deepEqual(out, { ok: "fine", nested: { name: "Grok" }, list: ["a"] });
  assert.equal(dropped.length, 9);
  assert.equal(scrub({ n: "ａ@ｂ.com" }).n, undefined, "the NFKC-normalized form is checked too");
});

test("events are built from an allow list too; a seq and the pairing-time cursor are numbers; a field named for a credential would be dropped", () => {
  const e = allowEvent({ seq: 4, at: 9, kind: "usage.level", account: "k1", provider: "claude", accountName: "Evo", window: "5h", label: "5h", level: "warn", left: 18, resetsAt: 1, cwd: "/x", token: "t" });
  assert.deepEqual(e, { seq: 4, at: 9, kind: "usage.level", account: "k1", provider: "claude", accountName: "Evo", window: "5h", label: "5h", level: "warn", left: 18, resetsAt: 1 });
  assert.equal(allowEvent({ seq: 1, kind: "something.else" }), null);
  const b = buildEvents({ events: [{ seq: 1, at: 2, kind: "agent.ended", agent: "a", provider: "claude", harness: "Claude Code", project: "~/x/y", worktree: null, class: "unknown" }], gap: false, seq: 1 });
  assert.equal(b.events[0].class, null, "an unknown class is not a notification class");
  assert.equal(b.events[0].project, "y");
});

test("addresses: numeric IPs first, the .local name last, loopback and IPv6 left out", () => {
  const nets = { lo0: [{ family: "IPv4", address: "127.0.0.1", internal: true }], en0: [{ family: "IPv6", address: "fe80::1", internal: false }, { family: "IPv4", address: "192.168.1.20", internal: false }], utun3: [{ family: "IPv4", address: "100.101.7.3", internal: false }],
    "vEthernet (WSL)": [{ family: "IPv4", address: "172.25.144.1", internal: false }], "VMware Network Adapter VMnet8": [{ family: "IPv4", address: "192.168.71.1", internal: false }] };
  assert.deepEqual(addressesOf({ nets, host: "Studio.local" }), ["192.168.1.20", "100.101.7.3", "Studio.local"]);
  assert.deepEqual(addressesOf({ nets: {}, host: "box" }), ["box.local"]);
});

test("E74 review 2 A321: an agent whose host round is unknown crosses with state null, never coerced to idle or working", () => {
  const agent = (state) => ({ id: "a1b2c3d4", provider: "claude", harness: "Claude Code", project: "minion", worktree: null, state, active: null, startedAt: 7 });
  const body = buildState({ mac: {}, usage: null, activity: { asOf: 6, stale: true, agents: [agent("unknown"), agent("idle"), agent("working")], ended: [] }, activityRunning: true, seq: 1 });
  assert.deepEqual(body.activity.agents.map((a) => a.state), [null, "idle", "working"]);
});
