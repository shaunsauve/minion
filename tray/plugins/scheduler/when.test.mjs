// PLUG-3 (spec test (f), SC5, SC7): next-run arithmetic with TZ=America/Los_Angeles. 2026 DST: forward Sun Mar 8 02:00, back Sun Nov 1 02:00.
process.env.TZ = "America/Los_Angeles";
import assert from "node:assert/strict";
import test from "node:test";
import { checkWhen, decide, formatWhen, nextRun, occurrences, parseLocalDate, toLocalISO } from "./when.mjs";

const at = (y, m, d, h = 0, mi = 0) => new Date(y, m - 1, d, h, mi).getTime();
const iso = (ms) => (ms === null ? null : toLocalISO(ms));

test("interval counts from the previous scheduled time, not from now or the finish (SC5)", () => {
  const w = { kind: "interval", everyMin: 30 };
  const prev = at(2026, 12, 14, 7, 0);
  assert.equal(iso(nextRun(w, prev + 5 * 60_000, prev)), "2026-12-14T07:30:00-08:00");
  assert.equal(iso(nextRun(w, prev + 40 * 60_000, prev)), "2026-12-14T08:00:00-08:00", "a late tick keeps the grid");
  assert.equal(iso(nextRun(w, prev + 3 * 3_600_000 + 1, prev)), "2026-12-14T10:30:00-08:00", "missed steps collapse into one future time");
  assert.equal(iso(nextRun(w, prev)), "2026-12-14T07:30:00-08:00", "no anchor: counts from now");
});

test("weekly 07:30 stays 07:30 across the spring-forward change (SC5)", () => {
  const w = { kind: "weekly", days: ["mon", "tue", "wed", "thu", "fri"], time: "07:30" };
  const fri = at(2026, 3, 6, 7, 30);
  assert.equal(iso(nextRun(w, fri)), "2026-03-09T07:30:00-07:00", "Friday to Monday over the change: PST becomes PDT, clock time unchanged");
  assert.equal(iso(nextRun(w, at(2026, 3, 6, 7, 29))), "2026-03-06T07:30:00-08:00");
  assert.equal(iso(nextRun(w, at(2026, 12, 12, 9))), "2026-12-14T07:30:00-08:00", "Saturday to Monday");
});

test("daily 07:30 stays 07:30 across the fall-back change, and never runs twice on the repeated hour", () => {
  const w = { kind: "daily", time: "07:30" };
  assert.equal(iso(nextRun(w, at(2026, 10, 31, 7, 30))), "2026-11-01T07:30:00-08:00");
  const b = { kind: "daily", time: "01:30" };
  const first = nextRun(b, at(2026, 10, 31, 12));
  const second = nextRun(b, first);
  assert.equal(iso(second), "2026-11-02T01:30:00-08:00", "the repeated 01:30 is not a second run");
});

test("a time inside the spring-forward gap runs at the first minute after the gap (SC5)", () => {
  const w = { kind: "daily", time: "02:30" };
  assert.equal(iso(nextRun(w, at(2026, 3, 7, 12))), "2026-03-08T03:00:00-07:00");
  assert.equal(iso(nextRun(w, at(2026, 3, 8, 3, 0))), "2026-03-09T02:30:00-07:00");
});

test("dates: a future date is next, a past date is none, each is listed once (SC5)", () => {
  const w = { kind: "dates", dates: ["2026-12-20T09:00", "2026-12-01T09:00", "2026-12-25T10:15"] };
  const now = at(2026, 12, 12, 12);
  assert.equal(iso(nextRun(w, now)), "2026-12-20T09:00:00-08:00");
  assert.equal(iso(nextRun(w, at(2026, 12, 20, 9, 0))), "2026-12-25T10:15:00-08:00", "the one that just ran is not next again");
  assert.equal(nextRun(w, at(2026, 12, 26)), null);
  assert.equal(nextRun({ kind: "dates", dates: ["2026-12-01T09:00"] }, now), null, "a one-off in the past never runs");
  const once = { kind: "once", at: "2026-12-20T09:00" };
  assert.equal(iso(nextRun(once, now)), "2026-12-20T09:00:00-08:00");
  assert.equal(nextRun(once, at(2026, 12, 20, 9, 0)), null);
  assert.equal(nextRun({ kind: "trigger", source: "webhook", event: "post" }, now), null);
  assert.equal(formatWhen(once), "2026-12-20 09:00");
  assert.equal(formatWhen({ kind: "trigger", source: "webhook", event: "post" }), "on webhook");
});

test("missed runs: within grace runs once, outside grace is missed, early waits (SC7)", () => {
  const due = at(2026, 12, 14, 7, 30), grace = 2 * 3_600_000;
  assert.equal(decide(due, due - 1, grace), "wait");
  assert.equal(decide(due, due + 40 * 60_000, grace), "run", "woke at 08:10");
  assert.equal(decide(due, due + 3.5 * 3_600_000, grace), "missed", "woke at 11:00");
  assert.equal(decide(due, due + 2000, 0), "run", "grace 0 still runs an on-time tick");
  assert.equal(decide(NaN, due, grace), "wait");
});

test("validation: interval floor, time shape, days, impossible dates", () => {
  assert.match(checkWhen({ kind: "interval", everyMin: 10 }), /15/);
  assert.equal(checkWhen({ kind: "interval", everyMin: 15 }), null);
  assert.ok(checkWhen({ kind: "daily", time: "7:30" }));
  assert.ok(checkWhen({ kind: "weekly", time: "07:30", days: [] }));
  assert.ok(checkWhen({ kind: "weekly", time: "07:30", days: ["funday"] }));
  assert.equal(parseLocalDate("2026-02-30T09:00"), null);
  assert.ok(checkWhen({ kind: "dates", dates: ["2026-13-01T09:00"] }));
  assert.ok(checkWhen({ kind: "yearly" }));
  assert.equal(checkWhen({ kind: "once", at: "2026-12-20T09:00" }), null);
  assert.ok(checkWhen({ kind: "once", at: "2026-02-30T09:00" }));
  assert.equal(checkWhen({ kind: "trigger", source: "webhook", event: "post" }), null);
  assert.match(checkWhen({ kind: "trigger", source: "github", event: "push" }), /source/);
});

test("custom: yearly, until inclusive, count vs occurred (T-SCHED-CUSTOM)", () => {
  const y = { kind: "yearly", time: "07:30", from: "2026-12-20" };
  assert.equal(checkWhen(y), null);
  assert.equal(iso(nextRun(y, at(2026, 12, 12, 12))), "2026-12-20T07:30:00-08:00");
  assert.equal(iso(nextRun(y, at(2026, 12, 20, 7, 30))), "2027-12-20T07:30:00-08:00");
  const until = { kind: "daily", time: "07:30", until: "2026-12-14" };
  assert.equal(iso(nextRun(until, at(2026, 12, 14, 7, 30))), null);
  const counted = { kind: "daily", time: "07:30", count: 2 };
  assert.equal(iso(nextRun(counted, at(2026, 12, 13, 12), undefined, 0)), "2026-12-14T07:30:00-08:00");
  assert.equal(nextRun(counted, at(2026, 12, 14, 7, 30), undefined, 2), null);
  const m = { kind: "monthly", time: "07:30", from: "2026-01-31" };
  assert.equal(iso(nextRun(m, at(2026, 1, 31, 7, 30))), "2026-02-28T07:30:00-08:00");
  const d3 = { kind: "daily", time: "07:30", every: 3, from: "2026-12-14" };
  assert.equal(iso(nextRun(d3, at(2026, 12, 14, 7, 30))), "2026-12-17T07:30:00-08:00");
  assert.ok(checkWhen({ kind: "daily", time: "07:30", until: "2026-12-14", count: 2 }));
  assert.ok(checkWhen({ kind: "once", at: "2026-12-20T09:00", until: "2026-12-21" }));
  assert.ok(checkWhen({ kind: "dates", dates: ["2026-12-20T09:00"], count: 1 }));
  assert.ok(checkWhen({ kind: "trigger", source: "webhook", event: "post", until: "2026-12-21" }));
});

test("occurrences walks nextRun over [from, to); trigger is []; interval month is capped (x)", () => {
  const w = { kind: "daily", time: "07:30" };
  const from = at(2026, 12, 14); // Mon local midnight
  const to = at(2026, 12, 21);
  const got = occurrences(w, from, to);
  assert.equal(got.length, 7);
  assert.equal(iso(got[0]), "2026-12-14T07:30:00-08:00");
  assert.equal(iso(got[6]), "2026-12-20T07:30:00-08:00");
  assert.deepEqual(occurrences({ kind: "trigger", source: "webhook", event: "post" }, from, to), []);
  const monthFrom = at(2026, 1, 1);
  const monthTo = at(2026, 2, 1);
  const many = occurrences({ kind: "interval", everyMin: 15 }, monthFrom, monthTo);
  const cap = Math.ceil((monthTo - monthFrom) / (15 * 60_000));
  assert.ok(many.length <= cap);
  assert.ok(many.length > 0);
});
