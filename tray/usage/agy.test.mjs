import assert from "node:assert/strict";
import test from "node:test";
import { AGY_UPDATE, agyUsage, agyVersion, versionAtLeast } from "./agy.mjs";
import { parseAgy } from "./parse.mjs";

const bucket = (window, remaining, reset) => ({ id: "x", name: "n", window, remaining_fraction: remaining, reset_time: reset });
const body = (groups, status = "SUCCESS") => ({ status, command: { data: { groups } } });

test("observed output: 100% remaining is 0% used, the reset is kept", () => {
  const r = parseAgy(body([{ name: "Gemini Models", buckets: [bucket("weekly", 1, "2026-12-22T05:00:22Z")] }]));
  assert.equal(r.ok, true);
  assert.deepEqual(r.windows, { week: [0, "2026-12-22T05:00:22Z"] });
  assert.match(r.line, /^week 100% left/);
});

test("two groups with 5h and weekly buckets get one key each, labelled by group", () => {
  const r = parseAgy(body([
    { name: "Gemini Models", buckets: [bucket("5h", 0.75, "2026-12-15T10:00:00Z"), bucket("weekly", 0.4, "2026-12-22T05:00:00Z")] },
    { name: "Claude and GPT", buckets: [bucket("five_hour", 0.5, null), bucket("weekly", 0, "2026-12-22T05:00:00Z")] },
  ]));
  assert.deepEqual(r.windows, {
    "Gemini Models · 5h": [25, "2026-12-15T10:00:00Z"],
    "Gemini Models · week": [60, "2026-12-22T05:00:00Z"],
    "Claude and GPT · 5h": [50, null],
    "Claude and GPT · week": [100, "2026-12-22T05:00:00Z"],
  });
});

test("one group with 5h and weekly uses the plain 5h and week slots; an unknown window keeps its label", () => {
  const r = parseAgy(body([{ name: "G", buckets: [bucket("5h", 0.9, null), bucket("weekly", 0.9, null), bucket("daily", 0.5, null)] }]));
  assert.deepEqual(Object.keys(r.windows), ["5h", "week", "daily"]);
});

test("garbage bodies are not a reading", () => {
  assert.equal(parseAgy(null).ok, false);
  assert.equal(parseAgy({ command: { data: { groups: [] } } }).ok, false);
  assert.equal(parseAgy(body([{ name: "G", buckets: [{ window: "weekly" }] }])).ok, false);
});

test("versionAtLeast", () => {
  assert.equal(versionAtLeast("1.5.3"), false);
  assert.equal(versionAtLeast("1.5.22"), true);
  assert.equal(versionAtLeast("1.5.30\n"), true);
  assert.equal(versionAtLeast("2.0"), true);
  assert.equal(versionAtLeast("garbage"), false);
});

// A fake agy: answers --version and usage --json, counts spawns.
const fake = (version, usage, clock = { t: 1_000_000 }) => {
  const calls = [];
  return {
    calls,
    clock,
    deps: {
      state: { at: 0, good: null, last: null },
      versionState: { at: 0, v: null, file: null },
      now: () => clock.t,
      find: () => "/fake/agy",
      run: async (_file, args) => {
        calls.push(args.join(" "));
        if (args[0] === "--version") return version;
        if (usage instanceof Error) throw usage;
        return usage;
      },
    },
  };
};
const good = JSON.stringify(body([{ name: "Gemini Models", buckets: [bucket("weekly", 1, "2026-12-22T05:00:22Z")] }]));

test("1.5.30 runs usage and reads it; 1.5.3 says to update and never runs usage", async () => {
  const ok = fake("1.5.30\n", good);
  const r = await agyUsage(ok.deps);
  assert.equal(r.ok, true);
  assert.deepEqual(ok.calls, ["--version", "usage --json"]);
  const old = fake("1.5.3\n", good);
  const o = await agyUsage(old.deps);
  assert.equal(o.ok, false);
  assert.equal(o.error, AGY_UPDATE);
  assert.deepEqual(old.calls, ["--version"]);
});

test("status FAIL, bad JSON and a failed spawn are all the couldn't-read state", async () => {
  for (const usage of [JSON.stringify(body([], "FAIL")), "not json", new Error("timeout")]) {
    const r = await agyUsage(fake("1.5.30", usage).deps);
    assert.equal(r.ok, false);
    assert.equal(r.error, "Couldn't read Antigravity usage.");
  }
});

test("agy not on PATH", async () => {
  const f = fake("1.5.30", good);
  f.deps.find = () => null;
  assert.equal((await agyUsage(f.deps)).error, "Antigravity CLI not found.");
  assert.deepEqual(f.calls, []);
});

test("at most one spawn per 5 minutes; the last good result is served in between", async () => {
  const f = fake("1.5.30", good);
  const a = await agyUsage(f.deps);
  f.clock.t += 4 * 60_000;
  const b = await agyUsage(f.deps);
  assert.equal(b, a);
  assert.equal(f.calls.length, 2); // one --version and one usage, once
  f.clock.t += 2 * 60_000;
  await agyUsage(f.deps);
  assert.equal(f.calls.length, 3); // usage re-runs after 5 min; version stays cached for 10 min
  f.clock.t += 11 * 60_000;
  await agyUsage(f.deps);
  assert.equal(f.calls.length, 5); // version cache expired (>10 min): both --version and usage re-run
});

test("the import offer lists Antigravity only when agy is new enough and its folder exists", async () => {
  const { cliLogins } = await import("./sources.mjs");
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-"));
  const roots = (ok, folder) => ({ claudeDefault: path.join(dir, "none.json"), claudeDomains: path.join(dir, "none"), codex: dir, grok: dir, gemini: dir, home: dir, antigravity: folder, agyVersion: async () => ({ ok }) });
  const has = async (r) => (await cliLogins(r)).filter((l) => l.provider === "antigravity");
  assert.equal((await has(roots(true, dir))).length, 1);
  assert.equal((await has(roots(false, dir))).length, 0);
  assert.equal((await has(roots(true, path.join(dir, "missing")))).length, 0);
  assert.equal((await has(roots(true, dir)))[0].dir, dir);
});

test("agyVersion reports found, version and whether it is new enough", async () => {
  const f = fake("1.5.30\n", "");
  assert.deepEqual(await agyVersion({ ...f.deps, versionState: { at: 0, v: null } }), { found: true, version: "1.5.30", ok: true });
  assert.deepEqual(await agyVersion({ ...f.deps, find: () => null, versionState: { at: 0, v: null } }), { found: false, version: "", ok: false });
});
