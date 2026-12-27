// E42 renewals (docs/specs/minion-renewals.md R1-R8): pure projection plus the two account writes, on a scratch root.
// Run under Toronto time so UTC-parsing and 24-hour-addition bugs show; no Electron, no network.
process.env.TZ = "America/Toronto";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { addDays, checkRenewal, occurrences, parseDay, renewals, spanOf } from "./renewals.mjs";

const acct = (id, provider, name, renewal) => ({ id, provider, name, ...(renewal ? { renewal } : {}) });
const TODAY = "2026-12-09";
const flat = (r) => Object.entries(r.days).flatMap(([day, list]) => list.map((e) => `${day} ${e.id} ${e.cycle}`));

test("R1 R2: a day is a local calendar day, and day arithmetic survives DST", () => {
  const d = parseDay("2026-12-16");
  assert.equal([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()].join(), "2026,11,16,0");
  assert.equal(parseDay("2027-02-30"), null);
  assert.equal(parseDay("2026-12-16T00:00"), null);
  // 2027-03-14 is the spring-forward Sunday in Toronto (a 23-hour day); +24h from 03-13 00:00 would land 03-14 01:00 still, from 03-14 00:00 on 03-15 00:00 minus 1h.
  assert.equal(addDays("2027-03-13", 1), "2027-03-14");
  assert.equal(addDays("2027-03-14", 1), "2027-03-15");
  assert.equal(addDays("2026-11-01", 1), "2026-11-02"); // fall-back day is 25 hours
  assert.equal(addDays("2026-11-01", 42), "2026-12-13");
  const s = spanOf("2026-12-09");
  assert.deepEqual(s, { from: "2026-12-07", to: "2027-01-17" });
  assert.deepEqual(spanOf("2026-12-07"), { from: "2026-12-07", to: "2027-01-17" }); // Monday today
  assert.deepEqual(spanOf("2026-12-13"), { from: "2026-12-07", to: "2027-01-17" }); // Sunday today
  // A span that crosses the spring change still has 42 days and ends on a Sunday.
  assert.deepEqual(spanOf("2027-03-01"), { from: "2027-03-01", to: "2027-04-11" });
});

test("R3: monthly clamps to month end without drifting; yearly 29 Feb falls on 28 Feb", () => {
  const m = { date: "2026-01-31", cycle: "monthly" };
  assert.deepEqual(occurrences(m, "2027-01-25", "2027-04-05"), ["2027-01-31", "2027-02-28", "2027-03-31"]);
  assert.deepEqual(occurrences(m, "2028-02-01", "2028-03-01"), ["2028-02-29"]);
  assert.deepEqual(occurrences({ date: "2026-12-31", cycle: "monthly" }, "2026-12-01", "2027-01-05"), ["2026-12-31"]);
  const y = { date: "2024-02-29", cycle: "yearly" };
  assert.deepEqual(occurrences(y, "2027-01-01", "2028-12-31"), ["2027-02-28", "2028-02-29"]);
  // Only on or after the stored date.
  assert.deepEqual(occurrences({ date: "2026-12-20", cycle: "monthly" }, "2026-10-01", "2027-01-31"), ["2026-12-20", "2027-01-20"]);
  assert.deepEqual(occurrences({ date: "2026-12-20", cycle: "yearly" }, "2026-10-01", "2026-12-19"), []);
});

test("spec scenarios (a)(b)(c) in Toronto", () => {
  const a = renewals([acct("a", "claude", "Claude Max", { date: "2026-10-31", cycle: "monthly" })], TODAY);
  assert.deepEqual([a.from, a.to, a.today], ["2026-12-07", "2027-01-17", TODAY]);
  assert.deepEqual(flat(a), ["2026-12-31 a monthly"]);
  const b = renewals([acct("a", "claude", "C", { date: "2026-01-31", cycle: "monthly" })], "2027-02-10");
  assert.deepEqual(flat(b), ["2027-02-28 a monthly"]);
  assert.deepEqual(flat(renewals([acct("a", "claude", "C", { date: "2026-01-31", cycle: "monthly" })], "2027-03-15")), ["2027-03-31 a monthly"]);
  const c = renewals([acct("a", "claude", "C", { date: "2026-12-16", cycle: "yearly" })], TODAY);
  assert.deepEqual(flat(c), ["2026-12-16 a yearly"]);
  // Yearly outside the span is listed with its next date; a stored future date lists as later; no entry is unset.
  const d = renewals([
    acct("y", "chatgpt", "GPT 2", { date: "2026-03-04", cycle: "yearly" }),
    acct("f", "claude", "Future", { date: "2027-06-01", cycle: "monthly" }),
    acct("n", "minimax", "MiniMax"),
  ], TODAY);
  assert.deepEqual(d.later.map((l) => [l.id, l.next, l.cycle]), [["y", "2027-03-04", "yearly"], ["f", "2027-06-01", "monthly"]]);
  assert.deepEqual(d.unset.map((u) => u.id), ["n"]);
});

test("E42 amended 2026-12-10: Grok supplies no renewal date; its login is unset until the operator enters one", () => {
  const grok = acct("g", "grok", "Grok");
  const r = renewals([grok], TODAY);
  assert.deepEqual([flat(r), r.unset.map((u) => u.id), "grok" in r, "grokPending" in r.unset[0]], [[], ["g"], false, false]);
  const own = renewals([{ ...grok, renewal: { date: "2026-12-05", cycle: "monthly" } }], TODAY);
  assert.deepEqual(flat(own), ["2027-01-05 g monthly"]);
  // Chips keep accounts.json order within a day.
  const two = renewals([acct("b", "claude", "B", { date: "2026-12-20", cycle: "monthly" }), acct("a", "claude", "A", { date: "2026-12-20", cycle: "monthly" })], TODAY);
  assert.deepEqual(two.days["2026-12-20"].map((e) => e.id), ["b", "a"]);
});

test("R7: only a valid entry passes", () => {
  assert.deepEqual(checkRenewal("2026-12-16", "monthly"), { date: "2026-12-16", cycle: "monthly" });
  assert.deepEqual(checkRenewal("2020-01-01", "yearly"), { date: "2020-01-01", cycle: "yearly" });
  const bad = (date, cycle, msg) => assert.throws(() => checkRenewal(date, cycle), (e) => e.refusal === true && e.message === msg);
  bad("2027-02-30", "monthly", "That date does not exist.");
  bad("", "monthly", "That date does not exist.");
  bad("12/16/2026", "monthly", "That date does not exist.");
  bad("1999-12-31", "monthly", "Choose a year from 2000 to 2099.");
  bad("2100-01-01", "yearly", "Choose a year from 2000 to 2099.");
  bad("2026-12-16", "weekly", "Choose monthly or yearly.");
  bad("2026-12-16", undefined, "Choose monthly or yearly.");
});

test("R6 R7: setRenewal and clearRenewal write the account; rename keeps, remove deletes, bad input writes nothing", async () => {
  process.env.MINION_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "minion-rn-"));
  const sources = await import("./sources.mjs");
  const file = path.join(process.env.MINION_DATA_DIR, "accounts.json");
  fs.writeFileSync(file, JSON.stringify({ version: 2, accounts: [{ id: "k1", provider: "claude", name: "Claude Max", added: "x" }, { id: "k2", provider: "grok", name: "Grok" }] }));
  const read = () => JSON.parse(fs.readFileSync(file, "utf8"));
  const before = fs.readFileSync(file, "utf8");
  assert.throws(() => sources.setRenewal("k1", "2027-02-30", "monthly"), /does not exist/);
  assert.equal(fs.readFileSync(file, "utf8"), before);
  assert.throws(() => sources.setRenewal("nope", "2027-02-28", "monthly"), /No such account/);
  sources.setRenewal("k1", "2026-10-31", "monthly");
  assert.deepEqual(read().accounts[0].renewal, { date: "2026-10-31", cycle: "monthly" });
  assert.equal(read().version, 2);
  sources.renameAccount("k1", "Claude Pro");
  assert.deepEqual(read().accounts[0].renewal, { date: "2026-10-31", cycle: "monthly" });
  sources.clearRenewal("k1");
  assert.equal("renewal" in read().accounts[0], false);
  sources.setRenewal("k2", "2026-12-05", "yearly");
  // The keychain edge is swapped so remove never reaches the real `security`.
  const real = sources.keychain.del;
  sources.keychain.del = async () => {};
  process.env.MINION_TRASH = fs.mkdtempSync(path.join(os.tmpdir(), "minion-rn-trash-"));
  try { await sources.removeAccount("k2"); } finally { sources.keychain.del = real; }
  assert.deepEqual(read().accounts.map((a) => a.id), ["k1"]);
});

// E42-fix1: R7 R8 hold for data already on disk. A stored entry that fails checkRenewal is no entry at all.
const BAD = [
  ["garbage date", { date: "garbage", cycle: "monthly" }],
  ["month 13", { date: "2026-13-45", cycle: "monthly" }],
  ["30 Feb", { date: "2026-02-30", cycle: "monthly" }],
  ["null date", { date: null, cycle: "monthly" }],
  ["empty object", {}],
  ["string", "oops"],
  ["number", 7],
  ["year 1999", { date: "1999-12-31", cycle: "monthly" }],
  ["year 2100", { date: "2100-01-01", cycle: "yearly" }],
  ["weekly cycle", { date: "2026-12-05", cycle: "weekly" }],
  ["missing cycle", { date: "2026-12-05" }],
];
for (const [label, bad] of BAD) {
  test(`E42-fix1: stored renewal ${label} is no entry`, () => {
    const g = acct("g", "grok", "Grok", bad);
    const r = renewals([acct("a", "claude", "x", bad), g], TODAY);
    assert.deepEqual(r.unset.map((u) => u.id), ["a", "g"]);
    assert.deepEqual([flat(r), r.later, r.entries], [[], [], {}]);
    assert.equal(JSON.stringify(r).includes("weekly") || JSON.stringify(r).includes("garbage"), false);
  });
}

test("E42-fix1: Set... over a malformed stored entry succeeds and the next renewals() draws it", async () => {
  process.env.MINION_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "minion-rn-fix-"));
  const sources = await import("./sources.mjs");
  const file = path.join(process.env.MINION_DATA_DIR, "accounts.json");
  fs.writeFileSync(file, JSON.stringify({ version: 2, accounts: [{ id: "k1", provider: "claude", name: "C", renewal: { date: "garbage", cycle: "weekly" } }] }));
  sources.setRenewal("k1", "2026-12-20", "monthly");
  const accounts = JSON.parse(fs.readFileSync(file, "utf8")).accounts;
  assert.deepEqual(flat(renewals(accounts, TODAY)), ["2026-12-20 k1 monthly"]);
});

// Operator 2026-12-10 (day popover): every entry says where its date came from, in one fixed vocabulary.
test("source labelling: set, api, inferred, estimated, ends", () => {
  const accts = [
    acct("s", "claude", "Set", { date: "2026-10-17", cycle: "monthly" }),
    acct("e", "claude", "Est"),
    acct("g", "grok", "Grok"),
    acct("y", "grok", "Yearly", { date: "2027-06-01", cycle: "yearly" }),
    acct("c", "grok", "Cancelled"),
  ];
  const r = renewals(accts, TODAY, {
    e: { date: "2025-10-17", source: "estimate" },
    g: { renews: "2026-12-17", interval: "monthly" },
    c: { ends: "2026-12-30" },
  });
  assert.deepEqual(r.days["2026-12-17"].map((e) => e.kind), ["set", "estimated", "api"]);
  assert.equal(r.days["2027-01-17"].find((e) => e.id === "g").kind, "inferred");
  assert.equal(r.days["2026-12-30"][0].kind, "ends");
  // The account page reads Grok's own date from fromApi, so it never says "Not set" while the calendar shows it.
  assert.deepEqual(r.fromApi.g, { date: "2026-12-17", interval: "monthly", source: "grok" });
  assert.equal(r.fromApi.s, undefined);
  assert.equal(r.later.find((l) => l.id === "y").kind, "set");
  // Later list: a Grok date past the span is api; its projected next is inferred.
  const l1 = renewals([acct("g", "grok", "G")], TODAY, { g: { renews: "2027-03-02" } });
  assert.equal(l1.later[0].kind, "api");
  const l3 = renewals([acct("g", "grok", "G")], "2026-12-18", { g: { renews: "2026-12-18", interval: "yearly" } });
  assert.equal(l3.days["2026-12-18"][0].kind, "api");
  // A yearly Grok date drawn on its day is api; the span after it holds no repeat, so nothing is inferred there.
  // Fixed words only (R8).
  const words = new Set(["set", "api", "inferred", "estimated", "ends"]);
  for (const e of Object.values(r.days).flat()) assert.ok(words.has(e.kind));
});

test("WEEK-1: the estimate is checked against the weekly reset's weekday and hour", async () => {
  const { weekCheck } = await import("./renewals.mjs");
  // Start Fri 2025-10-17 14:00Z; a reset some whole weeks later at the same hour agrees, one a day later differs.
  assert.equal(weekCheck("2025-10-17T14:00:00Z", "2026-12-18T14:30:00Z").week, "agrees");
  assert.equal(weekCheck("2025-10-17T14:00:00Z", "2026-12-19T14:00:00Z").week, "differs");
  assert.equal(weekCheck("nope", "2026-12-19T14:00:00Z"), null);
  const sig = { c: { date: "2025-10-17", source: "estimate", at: "2025-10-17T14:00:00Z" } };
  const r = renewals([acct("c", "claude", "Claude")], TODAY, sig, [{ id: "c", at: "2026-12-19T14:00:00Z" }]);
  assert.equal(r.estimates.c.week, "differs");
  assert.equal(r.days["2026-12-17"][0].week, "differs");
  const plain = renewals([acct("c", "claude", "Claude")], TODAY, sig);
  assert.equal(plain.estimates.c.week, undefined);
});
