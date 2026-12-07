import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createRefresher } from "../refresh.mjs";
import { query, record, recordNames, repos, trim } from "./store.mjs";

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "mw-history-"));
let n = 0;
function fresh() {
  process.env.IAHP_USAGE_ROOT = path.join(scratch, `r${n++}`);
  return path.join(process.env.IAHP_USAGE_ROOT, "history");
}
const T = (s) => Date.parse(s);
const lines = (file) => fs.readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));

// (a) a real fetch is recorded, a held answer is not
test("a stub round records one plan line; a held round records none (R1)", async () => {
  const dir = fresh();
  const clock = { t: T("2026-12-06T10:00:00Z") };
  const rows = [{ id: "k3f9a2c1", provider: "claude", name: "Max" }];
  const refresher = createRefresher({
    now: () => clock.t,
    fetchers: { claude: async () => ({ ok: true, line: "x", windows: { "5h": [42, "2026-12-06T15:00:00Z"] } }) },
    snapshot: async ({ fetchers }) => {
      for (const r of rows) await fetchers.claude({}, r);
      return rows;
    },
    onAnswer: (id, usage, at) => record(id, at, usage.windows ?? { err: usage.error }),
  });
  await refresher.refresh(true);
  const file = path.join(dir, "plan-2026-12.jsonl");
  const got = lines(file);
  assert.equal(got.length, 1);
  assert.equal(got[0].a, "k3f9a2c1");
  assert.equal(got[0].t, "2026-12-06T10:00:00.000Z");
  assert.deepEqual(got[0].w, { "5h": [42, "2026-12-06T15:00:00Z"] });
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  // not due: a click-sized round holds the answer
  clock.t += 60_000;
  await refresher.refresh(false);
  assert.equal(lines(file).length, 1);
  assert.deepEqual(refresher.windows(), { k3f9a2c1: { "5h": [42, "2026-12-06T15:00:00Z"] } });
});

test("an error answer is recorded as err", async () => {
  const dir = fresh();
  record("a1", T("2026-12-06T10:00:00Z"), { err: "HTTP 429" });
  assert.deepEqual(lines(path.join(dir, "plan-2026-12.jsonl"))[0].err, "HTTP 429");
});

// (c) a six-hour sleep is two segments
test("samples at 22:00 and 04:00 give two segments, not one line (R2)", () => {
  fresh();
  record("a1", T("2026-12-05T22:00:00Z"), { "5h": [10, null] });
  record("a1", T("2026-12-06T04:00:00Z"), { "5h": [12, null] });
  const out = query("24h", "a1", { now: T("2026-12-06T05:00:00Z") });
  const segs = out.accounts[0].windows["5h"];
  assert.equal(segs.length, 2);
  assert.deepEqual(segs.map((s) => s.length), [1, 1]);
  assert.equal(segs[1][0][1], 12);
});

test("samples 5 minutes apart stay one segment; an err sample breaks it", () => {
  fresh();
  const base = T("2026-12-06T10:00:00Z");
  record("a1", base, { "5h": [1, null] });
  record("a1", base + 300_000, { "5h": [2, null] });
  record("a1", base + 600_000, { err: "HTTP 500" });
  record("a1", base + 900_000, { "5h": [3, null] });
  const segs = query("24h", "a1", { now: base + 1_000_000 }).accounts[0].windows["5h"];
  assert.deepEqual(segs.map((s) => s.map((p) => p[1])), [[1, 2], [3]]);
});

test("a corrupt line is skipped, a corrupt file is absent", () => {
  const dir = fresh();
  record("a1", T("2026-12-06T10:00:00Z"), { "5h": [1, null] });
  fs.appendFileSync(path.join(dir, "plan-2026-12.jsonl"), "{not json\n");
  fs.writeFileSync(path.join(dir, "plan-2026-11.jsonl"), "\u0000\u0001garbage");
  record("a1", T("2026-12-06T10:05:00Z"), { "5h": [2, null] });
  const segs = query("24h", "a1", { now: T("2026-12-06T11:00:00Z") }).accounts[0].windows["5h"];
  assert.deepEqual(segs.map((s) => s.map((p) => p[1])), [[1, 2]]);
});

test("no history dir reads as empty", () => {
  fresh();
  assert.deepEqual(query("24h", undefined, { now: T("2026-12-06T11:00:00Z") }).accounts, []);
});

test("a long range is bucketed to about 300 points per line", () => {
  fresh();
  const start = T("2026-12-01T00:00:00Z");
  for (let i = 0; i < 2000; i++) record("a1", start + i * 300_000, { "5h": [i % 100, null] });
  const segs = query("7d", "a1", { now: start + 2000 * 300_000 }).accounts[0].windows["5h"];
  const points = segs.reduce((s, seg) => s + seg.length, 0);
  assert.ok(points <= 310, `points ${points}`);
  assert.ok(points > 100);
});

test("query without an account returns all, with one returns only it", () => {
  fresh();
  const t = T("2026-12-06T10:00:00Z");
  record("a1", t, { "5h": [1, null] });
  record("b2", t, { "5h": [2, null] });
  assert.equal(query("24h", undefined, { now: t + 1000 }).accounts.length, 2);
  assert.deepEqual(query("24h", "b2", { now: t + 1000 }).accounts.map((a) => a.id), ["b2"]);
});

test("names: last seen name, and a vanished account is marked removed (R4)", () => {
  const dir = fresh();
  const t = T("2026-12-06T10:00:00Z");
  record("a1", t, { "5h": [1, null] });
  record("b2", t, { "5h": [2, null] });
  recordNames([{ id: "a1", provider: "claude", name: "Max" }, { id: "b2", provider: "grok", name: "G" }]);
  recordNames([{ id: "a1", provider: "claude", name: "Max 2" }]);
  const names = JSON.parse(fs.readFileSync(path.join(dir, "names.json"), "utf8"));
  assert.equal(names.a1.name, "Max 2");
  assert.equal(names.b2.removed, true);
  const out = query("24h", undefined, { now: t + 1000 }).accounts;
  assert.deepEqual(out.map((a) => [a.id, a.name, a.provider, Boolean(a.removed)]), [["a1", "Max 2", "claude", false], ["b2", "G", "grok", true]]);
  assert.equal(JSON.stringify(out).includes("token"), false);
});

test("trim deletes only whole months older than 13 months", () => {
  const dir = fresh();
  fs.mkdirSync(dir, { recursive: true });
  const names = ["plan-2025-10.jsonl", "plan-2025-11.jsonl", "plan-2025-12.jsonl", "plan-2026-12.jsonl", "names.json", "notes.txt"];
  for (const f of names) fs.writeFileSync(path.join(dir, f), "{}\n");
  trim(T("2026-12-06T10:00:00Z"));
  assert.deepEqual(fs.readdirSync(dir).sort(), ["names.json", "notes.txt", "plan-2025-11.jsonl", "plan-2025-12.jsonl", "plan-2026-12.jsonl"]);
});

// E37 R7: a bucket keeps its lowest % left (highest % used), not the mean
test("a bucket keeps the highest used percent, not the mean (E37 R7)", () => {
  fresh();
  const start = T("2026-12-01T00:00:00Z");
  // 7 d / 300 points = 33.6 min buckets: 5-minute samples put ~7 in each; one spike of 97 in the first
  for (let i = 0; i < 7; i++) record("a1", start + i * 300_000, { "5h": [i === 3 ? 97 : 10, null] });
  const segs = query("7d", "a1", { now: start + 7 * 86_400_000 }).accounts[0].windows["5h"];
  assert.equal(Math.max(...segs.flat().map((p) => p[1])), 97);
  assert.equal(segs.flat().length < 7, true, "samples were bucketed");
});

// R10: last month's token file is compacted to one line per key and reads the same; a 14-month-old one is deleted.
test("trim compacts last month's tokens and deletes past 13 months (R10)", () => {
  const dir = fresh();
  fs.mkdirSync(dir, { recursive: true });
  const ln = (h, n) => JSON.stringify({ h, a: "acc", r: "root", s: "s1", b: n === 1 ? "o" : "l", l: `2026-11-10T0${n}:30:00Z`, in: 10, out: 1, cw: 0, cr: 5, n: 1 });
  const file = path.join(dir, "tokens-2026-11.jsonl");
  fs.writeFileSync(file, [ln("2026-11-10T01Z", 1), ln("2026-11-10T01Z", 2), ln("2026-11-10T02Z", 2)].join("\n") + "\n");
  fs.writeFileSync(path.join(dir, "repos.json"), JSON.stringify({ repos: { root: { name: "iahp", path: "/x/iahp" } } }));
  fs.writeFileSync(path.join(dir, "tokens-2025-10.jsonl"), "{}\n");
  const now = T("2026-12-01T00:10:00Z");
  const before = repos("30d", ["acc"], { now });
  trim(now);
  assert.equal(fs.readFileSync(file, "utf8").trim().split("\n").length, 2);
  assert.ok(!fs.existsSync(path.join(dir, "tokens-2025-10.jsonl")));
  const after = repos("30d", ["acc"], { now });
  assert.deepEqual(after.repos, before.repos);
  assert.equal(after.repos[0].tokens.in, 30);
  assert.equal(after.repos[0].basis, "l");
});

// E39 H12: hub record months older than 3 are deleted with the same trim; other hub files stay.
test("trim deletes hub records- months older than 3 and nothing else in hub/", () => {
  const dir = fresh();
  const hub = path.join(path.dirname(dir), "hub");
  fs.mkdirSync(hub, { recursive: true });
  for (const f of ["records-2026-07.jsonl", "records-2026-08.jsonl", "records-2026-09.jsonl", "records-2026-12.jsonl", "links.json"]) fs.writeFileSync(path.join(hub, f), "{}\n");
  trim(T("2026-12-06T10:00:00Z"));
  assert.deepEqual(fs.readdirSync(hub).sort(), ["links.json", "records-2026-09.jsonl", "records-2026-12.jsonl"]);
});
