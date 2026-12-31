import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { assertMode } from "../testkit.mjs";
import { createRefresher } from "../refresh.mjs";
import { knownRepoNames, query, record, recordNames, repos, trim, usageOverview, usedRepos } from "./store.mjs";

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "minion-history-"));
let n = 0;
function fresh() {
  process.env.MINION_DATA_DIR = path.join(scratch, `r${n++}`);
  return path.join(process.env.MINION_DATA_DIR, "history");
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
  assertMode(assert, file, 0o600);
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

// E40 (c), replacing "trim deletes only whole months older than 13 months": history is kept for good, so a month
// past 13 becomes one line per UTC day instead of being deleted (R10, R12).
test("E40 (c): trim compacts a month past 13 to day lines, removes only a stale .tmp and its counted list, and is idempotent (R10, R12)", () => {
  const dir = fresh();
  fs.mkdirSync(dir, { recursive: true });
  const jl = (...r) => r.map((x) => JSON.stringify(x)).join("\n") + "\n";
  // 2025-10 is 14 months before 2026-12
  fs.writeFileSync(path.join(dir, "plan-2025-10.jsonl"), jl(
    { t: "2025-10-03T01:00:00.000Z", a: "a1", w: { "5h": [40, "r1"] } },
    { t: "2025-10-03T02:00:00.000Z", a: "a1", w: { "5h": [55, "r2"] } },
    { t: "2025-10-03T03:00:00.000Z", a: "a1", err: "HTTP 429" },
    { t: "2025-10-03T04:00:00.000Z", a: "a1", w: { "5h": [50, "r3"] } },
  ));
  const tl = (h, s, b, l) => ({ h, a: "acc", r: "root", s, b, l, in: 10, out: 1, cw: 2, cr: 5, n: 1 });
  fs.writeFileSync(path.join(dir, "tokens-2025-10.jsonl"), jl(
    tl("2025-10-03T01Z", "s1", "o", "2025-10-03T01:20:00.000Z"),
    tl("2025-10-03T01Z", "s1", "o", "2025-10-03T01:40:00.000Z"),
    tl("2025-10-03T02Z", "s2", "l", "2025-10-03T02:10:00.000Z"),
  ));
  for (const f of ["plan-2025-11.jsonl", "plan-2026-12.jsonl", "names.json", "notes.txt", "counted-2025-10.txt", "counted-2026-12.txt", "tokens-2025-10.jsonl.tmp"]) fs.writeFileSync(path.join(dir, f), "{}\n");
  trim(T("2026-12-06T10:00:00Z"));
  assert.deepEqual(fs.readdirSync(dir).sort(), ["counted-2026-12.txt", "names.json", "notes.txt", "plan-2025-10.jsonl", "plan-2025-11.jsonl", "plan-2026-12.jsonl", "tokens-2025-10.jsonl"]);
  assert.deepEqual(lines(path.join(dir, "plan-2025-10.jsonl")), [{ d: "2025-10-03", a: "a1", n: 3, e: 1, w: { "5h": [40, 55, 50, "r3"] } }]);
  assert.deepEqual(lines(path.join(dir, "tokens-2025-10.jsonl")), [{ d: "2025-10-03", a: "acc", r: "root", b: "l", l: "2025-10-03T02:10:00.000Z", ns: 2, in: 30, out: 3, cw: 6, cr: 15, n: 3 }]);
  const snap = () => Object.fromEntries(fs.readdirSync(dir).sort().map((f) => [f, fs.readFileSync(path.join(dir, f), "utf8")]));
  const once = snap();
  trim(T("2026-12-06T10:00:00Z"));
  assert.deepEqual(snap(), once, "a second trim changes no bytes");
});

// R10: a month's counted list (R13) is the only thing stopping a re-count, so it goes only after both the plan and
// the tokens file of that month compacted. A directory squatting on the plan file's .tmp name makes compactDays throw.
test("trim keeps a month's counted list while its compaction failed (R10)", () => {
  const dir = fresh();
  fs.mkdirSync(path.join(dir, "plan-2025-10.jsonl.tmp"), { recursive: true });
  fs.writeFileSync(path.join(dir, "plan-2025-10.jsonl"), JSON.stringify({ t: "2025-10-03T01:00:00.000Z", a: "a1", w: { "5h": [40, "r1"] } }) + "\n");
  fs.writeFileSync(path.join(dir, "counted-2025-10.txt"), "x\n");
  fs.writeFileSync(path.join(dir, "plan-2025-09.jsonl"), JSON.stringify({ t: "2025-09-03T01:00:00.000Z", a: "a1", w: { "5h": [40, "r1"] } }) + "\n");
  fs.writeFileSync(path.join(dir, "counted-2025-09.txt"), "x\n");
  trim(T("2026-12-06T10:00:00Z"));
  assert.equal(fs.existsSync(path.join(dir, "counted-2025-10.txt")), true, "the failed month keeps its counted list");
  assert.equal(fs.existsSync(path.join(dir, "counted-2025-09.txt")), false, "a month that compacted drops it");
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

// R10 (E40): every closed token month is compacted to one line per key and reads the same, including one missed
// while the app was quit; a 14-month-old one is kept as day lines, no longer deleted.
test("trim compacts every closed tokens month and keeps past 13 months (R10)", () => {
  const dir = fresh();
  fs.mkdirSync(dir, { recursive: true });
  const ln = (h, n) => JSON.stringify({ h, a: "acc", r: "root", s: "s1", b: n === 1 ? "o" : "l", l: `${h.slice(0, 10)}T0${n}:30:00Z`, in: 10, out: 1, cw: 0, cr: 5, n: 1 });
  const file = path.join(dir, "tokens-2026-11.jsonl");
  fs.writeFileSync(file, [ln("2026-11-10T01Z", 1), ln("2026-11-10T01Z", 2), ln("2026-11-10T02Z", 2)].join("\n") + "\n");
  const missed = path.join(dir, "tokens-2026-09.jsonl");
  fs.writeFileSync(missed, [ln("2026-09-10T01Z", 1), ln("2026-09-10T01Z", 2)].join("\n") + "\n");
  fs.writeFileSync(path.join(dir, "repos.json"), JSON.stringify({ repos: { root: { name: "acme", path: "/x/acme" } } }));
  fs.writeFileSync(path.join(dir, "tokens-2025-10.jsonl"), ln("2025-10-10T01Z", 2) + "\n");
  const now = T("2026-12-01T00:10:00Z");
  const before = repos("30d", ["acc"], { now });
  trim(now);
  assert.equal(fs.readFileSync(file, "utf8").trim().split("\n").length, 2);
  assert.equal(fs.readFileSync(missed, "utf8").trim().split("\n").length, 1, "a month missed while the app was quit is compacted too");
  assert.equal(lines(path.join(dir, "tokens-2025-10.jsonl"))[0].d, "2025-10-10");
  const after = repos("30d", ["acc"], { now });
  assert.deepEqual(after.repos, before.repos);
  assert.equal(after.repos[0].tokens.in, 30);
  assert.equal(after.repos[0].basis, "l");
});

// R17: All reaches back to the oldest line, reads day lines, joins day points only on consecutive days, and buckets
// tokens by month with null (not 0) for a month with no line. 13 mo reads only full-detail lines.
test("the All range reads day lines: plan by day with gaps, tokens by month with nulls (R17)", () => {
  const dir = fresh();
  fs.mkdirSync(dir, { recursive: true });
  const jl = (...r) => r.map((x) => JSON.stringify(x)).join("\n") + "\n";
  const dl = (d, max) => ({ d, a: "a1", n: 5, e: 0, w: { "5h": [1, max, 1, null] } });
  fs.writeFileSync(path.join(dir, "plan-2026-03.jsonl"), jl(dl("2026-03-02", 30), dl("2026-03-03", 60), dl("2026-03-05", 20)));
  record("a1", T("2026-12-05T10:00:00Z"), { "5h": [10, null] });
  record("a1", T("2026-12-05T14:00:00Z"), { "5h": [45, null] });
  record("a1", T("2026-12-06T09:00:00Z"), { "5h": [5, null] });
  const now = T("2026-12-06T12:00:00Z");
  const all = query("all", "a1", { now });
  assert.ok(all.from <= T("2026-03-02T00:00:00Z"));
  assert.deepEqual(all.accounts[0].windows["5h"].map((s) => s.map((p) => p[1])), [[30, 60], [20], [45, 5]]);
  const year = query("13mo", "a1", { now }).accounts[0].windows["5h"].flat().map((p) => p[1]);
  assert.ok(!year.includes(60), "13 mo reads only full-detail lines");

  fs.writeFileSync(path.join(dir, "tokens-2026-03.jsonl"), jl({ d: "2026-03-02", a: "acc", r: "root", b: "l", l: "2026-03-02T09:00:00.000Z", ns: 2, in: 10, out: 1, cw: 0, cr: 5, n: 4 }));
  fs.writeFileSync(path.join(dir, "tokens-2026-12.jsonl"), jl({ h: "2026-12-05T10Z", a: "acc", r: "root", s: "s9", b: "l", l: "2026-12-05T10:30:00.000Z", in: 5, out: 1, cw: 0, cr: 0, n: 1 }));
  const r = repos("all", ["acc"], { now });
  assert.equal(r.buckets.length, 10, "one bucket per month, March to December");
  assert.deepEqual(r.repos[0].series, [11, null, null, null, null, null, null, null, null, 6]);
  assert.equal(r.repos[0].sessions, 3);
  assert.equal(r.repos[0].tokens.in, 15);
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

// E39 slice C, H10: a browser-reported sample is a plan line with src "web" under its own key. Its lines interleave
// with fetched ones but never join a fetched gap: each source keeps its own 15-minute gap rule (R2, R3).
test("web samples carry src and never bridge a gap in the fetched windows (hub H10)", () => {
  const dir = fresh();
  const base = T("2026-12-06T10:00:00Z");
  record("a1", base, { "5h": [10, null] });
  for (let i = 1; i <= 5; i++) record("a1", base + i * 300_000, { "web chat": [i, null] }, { src: "web" });
  record("a1", base + 20 * 60_000, { "5h": [12, null] });
  const file = path.join(dir, "plan-2026-12.jsonl");
  assert.equal(lines(file)[1].src, "web");
  assert.equal(lines(file)[0].src, undefined, "a fetched line is unchanged");
  const a = query("24h", "a1", { now: base + 3_600_000 }).accounts[0];
  assert.equal(a.windows["5h"].length, 2, "the fetched 5h line has a gap the web samples did not fill");
  assert.equal(a.windows["web chat"].length, 1);
});

// Which repos each account used: a repo under two accounts appears under both; the window is 30 days; names only.
test("usedRepos: one read, every account's repos by name, last 30 days, a repo under two accounts", () => {
  const dir = fresh();
  fs.mkdirSync(dir, { recursive: true });
  const now = T("2026-12-10T12:00:00Z");
  const ln = (h, a, r, l) => JSON.stringify({ h, a, r, s: "s1", b: "l", l, in: 10, out: 1, cw: 0, cr: 0, n: 1 });
  fs.writeFileSync(path.join(dir, "tokens-2026-12.jsonl"), [
    ln("2026-12-09T10Z", "mm", "w", "2026-12-09T10:30:00Z"),
    ln("2026-12-08T10Z", "cl", "w", "2026-12-08T10:30:00Z"),
    ln("2026-12-01T10Z", "cl", "o", "2026-12-01T10:30:00Z"),
    ln("2026-12-05T10Z", "cl", "gone", "2026-12-05T10:30:00Z"),
  ].join("\n") + "\n");
  fs.writeFileSync(path.join(dir, "tokens-2026-10.jsonl"), ln("2026-10-01T10Z", "mm", "old", "2026-10-01T10:30:00Z") + "\n");
  fs.writeFileSync(path.join(dir, "repos.json"), JSON.stringify({ repos: { w: { name: "webapp", path: "/h/src/webapp" }, o: { name: "other", path: "/h/src/other" }, old: { name: "ancient", path: "/h/ancient" } } }));
  const got = usedRepos({ now, home: "/h" });
  assert.deepEqual(got.get("mm"), [{ name: "webapp", path: "~/src/webapp", last: T("2026-12-09T10:30:00Z") }]);
  assert.deepEqual(got.get("cl").map((r) => r.name).sort(), ["other", "webapp"], "webapp is under both accounts; an unnamed repo and a 70-day-old one are not listed");
  assert.deepEqual(usedRepos({ now: T("2027-06-01T00:00:00Z"), home: "/h" }).size, 0);
});

test("DEDUP-1: Used by lists one real folder once, though two repo records name it under a link and its target", () => {
  const dir = fresh();
  fs.mkdirSync(dir, { recursive: true });
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "minion-used-")));
  fs.mkdirSync(path.join(home, "src", "webapp"), { recursive: true });
  fs.symlinkSync(path.join(home, "src", "webapp"), path.join(home, "webapp-link"));
  const ln = (h, r, l) => JSON.stringify({ h, a: "cl", r, s: "s1", b: "l", l, in: 10, out: 1, cw: 0, cr: 0, n: 1 });
  fs.writeFileSync(path.join(dir, "tokens-2026-12.jsonl"), [ln("2026-12-09T10Z", "w", "2026-12-09T10:30:00Z"), ln("2026-12-08T10Z", "k", "2026-12-08T10:30:00Z")].join("\n") + "\n");
  fs.writeFileSync(path.join(dir, "repos.json"), JSON.stringify({ repos: { w: { name: "webapp", path: path.join(home, "src", "webapp") }, k: { name: "webapp-link", path: path.join(home, "webapp-link") } } }));
  const got = usedRepos({ now: T("2026-12-10T12:00:00Z"), home });
  assert.deepEqual(got.get("cl").map((r) => [r.name, r.path]), [["webapp", "~/src/webapp"]]);
});

test("knownRepoNames: every name repos.json holds, sorted, once, and nothing else", () => {
  const dir = fresh();
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "repos.json"), JSON.stringify({ repos: { a: { name: "zed", path: "/x/zed" }, b: { name: "alpha", path: "/x/alpha" }, c: { name: "zed", path: "/y/zed" }, d: { path: "/nameless" } } }));
  assert.deepEqual(knownRepoNames(), ["alpha", "zed"]);
});

test("history stores the window total only: a product split is never written", () => {
  const dir = fresh();
  record("k3f9a2c1", T("2026-12-10T10:00:00Z"), { included: [6, "2026-12-14T15:12:15Z", { parts: { chat: 4, build: 2, other: 0 } }] });
  const [line] = lines(path.join(dir, "plan-2026-12.jsonl"));
  assert.deepEqual(line.w, { included: [6, "2026-12-14T15:12:15Z"] });
});

// E48 U3-U9: one pass answers totals, the previous equal period, per-account and per-repo series and the per-day top account.
test("usageOverview: totals, previous period, series, busiest day, day top account (U3-U9)", () => {
  const dir = fresh();
  fs.mkdirSync(dir, { recursive: true });
  const now = T("2026-12-10T12:00:00Z");
  const ln = (h, a, r, n, cr = 0) => JSON.stringify({ h, a, r, s: "s1", b: "l", l: h.replace("Z", ":30:00Z"), in: n, out: 0, cw: 0, cr, n: 1 });
  fs.writeFileSync(path.join(dir, "tokens-2026-12.jsonl"), [
    ln("2026-12-09T12Z", "cl", "w", 100, 5000), ln("2026-12-09T13Z", "mm", "w", 50),
    ln("2026-12-03T12Z", "cl", "o", 30),
  ].join("\n") + "\n");
  fs.writeFileSync(path.join(dir, "tokens-2026-11.jsonl"), [ln("2026-11-05T12Z", "cl", "w", 60), ln("2026-10-01T12Z", "cl", "w", 999)].join("\n") + "\n");
  fs.writeFileSync(path.join(dir, "repos.json"), JSON.stringify({ repos: { w: { name: "wiki", path: "/h/wiki" }, o: { name: "other", path: "/h/other" } } }));
  fs.writeFileSync(path.join(dir, "names.json"), JSON.stringify({ cl: { provider: "claude", name: "Max" } }));
  const u = usageOverview("30d", { now, home: "/h" });
  assert.equal(u.total, 180);
  assert.equal(u.prevTotal, 60, "the 30 days before: Nov 5 counts, Oct 1 is older than two periods");
  assert.equal(u.cacheReads, 5000, "cache reads are apart from tokens");
  assert.equal(u.busiest.n, 150);
  assert.equal(u.busiest.unit, "day");
  assert.deepEqual(u.accounts.map((a) => [a.id, a.tokens, a.prev, a.provider]), [["cl", 130, 60, "claude"], ["mm", 50, 0, ""]]);
  assert.deepEqual(u.repos.map((r) => [r.name, r.path, r.tokens]), [["wiki", "~/wiki", 150], ["other", "~/other", 30]]);
  assert.equal(u.accounts[0].series.reduce((n, v) => n + v, 0), 130);
  assert.equal(u.days.length, 30);
  assert.deepEqual(u.days.find((d) => d.n === 150).top, { a: "cl", n: 100 });
  assert.equal(usageOverview("24h", { now: T("2026-12-12T12:00:00Z") }).total, 0);
  assert.equal(usageOverview("24h", { now: T("2026-12-09T14:00:00Z") }).busiest.n, 100);
  assert.equal(usageOverview("13mo", { now }).total, 1239, "13 mo adds the November and October lines");
  const m3 = usageOverview("3mo", { now, home: "/h" });
  assert.equal(m3.days.length, 90, "3 mo is 90 daily buckets, not weeks");
  assert.equal(m3.accounts[0].series.length, 90);
  assert.equal(m3.total, 1239, "3 mo reaches back to Sep 11, so the October line counts");
  assert.equal(m3.prevTotal, 0, "the 90 days before hold no lines");
});

// SUBONLY (operator, 2026-12-15): an account's tokens in a repo that all came from sub-agent lines mark the row; old lines (no `sub`) never do.
test("sub flag: a repo whose tokens are all sub-agent lines is subOnly, mixed or old lines are not; a day compaction keeps it", () => {
  const dir = fresh();
  fs.mkdirSync(dir, { recursive: true });
  const ln = (r, s, extra = {}) => JSON.stringify({ h: "2026-11-10T01Z", a: "acc", r, s, b: "k", l: "2026-11-10T01:30:00Z", in: 10, out: 1, cw: 0, cr: 5, n: 1, ...extra });
  const file = path.join(dir, "tokens-2026-11.jsonl");
  fs.writeFileSync(file, [ln("only", "s1", { sub: 1 }), ln("mixed", "s2", { sub: 1 }), ln("mixed", "s3"), ln("old", "s4")].join("\n") + "\n");
  fs.writeFileSync(path.join(dir, "repos.json"), JSON.stringify({ repos: { only: { name: "only", path: "/x/only" }, mixed: { name: "mixed", path: "/x/mixed" }, old: { name: "old", path: "/x/old" } } }));
  const now = T("2026-11-20T00:00:00Z");
  const flags = (res) => Object.fromEntries(res.repos.map((p) => [p.name, !!p.subOnly]));
  assert.deepEqual(flags(repos("30d", ["acc"], { now })), { only: true, mixed: false, old: false });
  assert.equal(usedRepos({ now }).get("acc").find((p) => p.name === "only").subOnly, true);
  assert.equal(usedRepos({ now }).get("acc").find((p) => p.name === "mixed").subOnly, undefined);
  trim(T("2028-01-01T00:00:00Z")); // past 13 months: the month becomes day lines
  const days = lines(file);
  assert.ok(days.every((d) => typeof d.d === "string"));
  assert.equal(days.find((d) => d.r === "only").subt, 11);
  assert.equal(days.find((d) => d.r === "mixed").subt, 11);
  assert.equal(days.find((d) => d.r === "old").subt, undefined);
  assert.deepEqual(flags(repos("all", ["acc"], { now: T("2028-01-01T00:00:00Z") })), { only: true, mixed: false, old: false });
});
