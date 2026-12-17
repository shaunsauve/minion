// E42 signals (docs/specs/minion-renewals.md, operator 2026-12-10): Claude estimate and Grok "ends". Shapes are UNVERIFIED LIVE; fetch is stubbed, no network.
process.env.TZ = "America/Toronto";
import assert from "node:assert/strict";
import test from "node:test";
import { createSignals, dayOfInstant, parseProfile, parseSubscriptions, shapeLine } from "./signals.mjs";
import { renewals } from "./renewals.mjs";

const prof = (org) => ({ organization: org });
const acct = (id, provider, name, renewal) => ({ id, provider, name, ...(renewal ? { renewal } : {}) });
const TODAY = "2026-12-09";

test("estimate: local day of subscription_created_at, active only", () => {
  assert.deepEqual(parseProfile(prof({ subscription_created_at: "2025-10-31T12:00:00Z", subscription_status: "active", billing_type: "stripe_subscription" })), { date: "2025-10-31", source: "estimate", at: "2025-10-31T12:00:00.000Z" });
  // 02:00Z is the previous evening in Toronto: the local day wins.
  assert.equal(parseProfile(prof({ subscription_created_at: "2025-10-31T02:00:00Z" })).date, "2025-10-30");
  assert.equal(parseProfile(prof({ subscription_created_at: "2025-10-31T12:00:00Z", subscription_status: "canceled" })), null);
  assert.equal(parseProfile(prof({ subscription_created_at: "2025-10-31T12:00:00Z", subscription_status: "past_due" })), null);
});

test("malformed bodies never throw and give nothing", () => {
  for (const b of [null, undefined, "x", 5, [], {}, { organization: null }, { organization: [] }, prof({}), prof({ subscription_created_at: "not a date" }), prof({ subscription_created_at: {} })]) {
    assert.equal(parseProfile(b), null);
  }
  for (const b of [null, undefined, "x", 5, [], {}, [null, 3, "x"], { subscriptions: "no" }, { cancelAtPeriodEnd: true }, { cancelAtPeriodEnd: true, billingPeriodEnd: "garbage" }]) {
    assert.equal(parseSubscriptions(b), null);
  }
});

test("estimate projects monthly from the stored day and shows only without an operator entry", () => {
  const sig = { c1: { date: "2025-10-31", source: "estimate" } };
  const r = renewals([acct("c1", "claude", "Claude Max")], TODAY, sig);
  assert.deepEqual(r.days["2026-12-31"], [{ id: "c1", provider: "claude", name: "Claude Max", cycle: "monthly", source: "estimate", kind: "estimated" }]);
  assert.deepEqual(r.estimates.c1, { date: "2025-10-31", source: "estimate" });
  assert.deepEqual(r.unset, []);
  assert.deepEqual(r.days["2027-01-31"], undefined); // past the span
  // operator entry wins: its own chip, no estimate chip, no estimate offered
  const w = renewals([acct("c1", "claude", "Claude Max", { date: "2026-12-20", cycle: "yearly" })], TODAY, sig);
  assert.deepEqual(Object.keys(w.days), ["2026-12-20"]);
  assert.equal(w.days["2026-12-20"][0].source, undefined);
  assert.deepEqual(w.estimates, {});
  // inactive account has no signal, so it is simply unset
  assert.deepEqual(renewals([acct("c1", "claude", "Claude Max")], TODAY, {}).unset.map((u) => u.id), ["c1"]);
});

test("R8: only {date, source} of an estimate reaches the answer", () => {
  const p = parseProfile(prof({ subscription_created_at: "2025-10-31T12:00:00Z", subscription_status: "active", billing_type: "stripe_subscription", name: "Secret Org", uuid: "u-1" }));
  // `at` (the start instant) is kept only to line up with the weekly reset; renewals() never passes it to the page.
  assert.deepEqual(Object.keys(p).sort(), ["at", "date", "source"]);
});

test("Grok ends: only cancelAtPeriodEnd === true, either shape", () => {
  const end = "2026-12-24T15:00:00Z";
  assert.deepEqual(parseSubscriptions({ cancelAtPeriodEnd: true, billingPeriodEnd: end }), { ends: "2026-12-24" });
  assert.deepEqual(parseSubscriptions([{ cancelAtPeriodEnd: false }, { cancelAtPeriodEnd: true, stripe: { currentPeriodEnd: 1798124400 } }]), { ends: "2026-12-24" });
  assert.deepEqual(parseSubscriptions({ subscriptions: [{ stripe: { cancelAtPeriodEnd: true, currentPeriodEnd: end } }] }), { ends: "2026-12-24" });
  assert.deepEqual(parseSubscriptions({ cancelAtPeriodEnd: false, billingPeriodEnd: end }), { renews: "2026-12-24" }); // active: next renewal, not ends
  assert.equal(parseSubscriptions({ cancelAtPeriodEnd: "true", billingPeriodEnd: end }), null); // not boolean true
  const r = renewals([acct("g1", "grok", "Grok")], TODAY, { g1: { ends: "2026-12-24" } });
  assert.deepEqual(r.days["2026-12-24"], [{ id: "g1", provider: "grok", name: "Grok", cycle: "ends", source: "grok", kind: "ends" }]);
  assert.deepEqual(r.unset.map((u) => u.id), ["g1"]); // no renewal chip: only ends
  assert.deepEqual(renewals([acct("g1", "grok", "Grok")], TODAY, { g1: { ends: "2027-06-01" } }).days, {});
});

test("cache: one request per account per 24 h, failures retried after an hour, nothing throws", async () => {
  let t = 0, calls = 0, mode = "ok";
  const fetch = async (url, init) => {
    calls++;
    assert.match(url, /oauth\/profile$/);
    assert.equal(init.headers["anthropic-beta"], "oauth-2025-04-20");
    if (mode === "throw") throw new Error("down");
    if (mode === "500") return { ok: false, text: async () => "" };
    if (mode === "junk") return { ok: true, text: async () => "<html>" };
    return { ok: true, text: async () => JSON.stringify(prof({ subscription_created_at: "2025-10-31T12:00:00Z", subscription_status: "active" })) };
  };
  const s = createSignals({ fetch, now: () => t });
  await s.claude("c1", "tok");
  await s.claude("c1", "tok");
  assert.equal(calls, 1);
  assert.deepEqual(s.view(), { c1: { date: "2025-10-31", source: "estimate", at: "2025-10-31T12:00:00.000Z" } });
  t += 23 * 3600e3; await s.claude("c1", "tok"); assert.equal(calls, 1);
  t += 2 * 3600e3; mode = "500"; await s.claude("c1", "tok"); assert.equal(calls, 2);
  assert.equal(s.view().c1.date, "2025-10-31"); // a failed ask keeps what was known
  await s.claude("c1", "tok"); assert.equal(calls, 2); // not again within the hour
  t += 61 * 60e3; mode = "throw"; await s.claude("c1", "tok"); assert.equal(calls, 3);
  t += 61 * 60e3; mode = "junk"; await s.claude("c1", "tok"); assert.equal(calls, 4);
  s.forget("c1"); assert.deepEqual(s.view(), {});
});

// Operator ground truth 2026-12-10: active Grok plan, "Next billing cycle starts on Dec 17, 2026" (R10).
test("grok active and not cancelling: period end is the next renewal, cancelled is ends", () => {
  assert.deepEqual(parseSubscriptions({ billingPeriodEnd: "2026-12-17T15:00:00Z", cancelAtPeriodEnd: false }), { renews: "2026-12-17" });
  assert.deepEqual(parseSubscriptions({ subscriptions: [{ status: "SUBSCRIPTION_STATUS_ACTIVE", stripe: { currentPeriodEnd: "2026-12-17T15:00:00Z" }, billingPeriodEnd: "2026-12-18T15:00:00Z" }] }), { renews: "2026-12-17" });
  assert.deepEqual(parseSubscriptions({ next_recurring_time_ts: 1797523200 }), { renews: dayOfInstant(1797523200) });
  assert.deepEqual(parseSubscriptions({ billingPeriodEnd: "2026-12-17T15:00:00Z", cancelAtPeriodEnd: true }), { ends: "2026-12-17" });
  assert.equal(parseSubscriptions({ status: "canceled", billingPeriodEnd: "2026-12-17T15:00:00Z" }), null);
  const sig = { g: { renews: "2026-12-17" } };
  const r = renewals([acct("g", "grok", "Grok")], TODAY, sig);
  assert.deepEqual(r.days["2026-12-17"], [{ id: "g", provider: "grok", name: "Grok", cycle: "renews", source: "grok", kind: "api" }]);
  assert.deepEqual(r.unset, []);
  const far = renewals([acct("g", "grok", "Grok")], TODAY, { g: { renews: "2027-03-01" } });
  assert.deepEqual([far.days, far.later.map((l) => l.next)], [{}, ["2027-03-01"]]); // nothing projected, nothing in the span
  const e = renewals([acct("g", "grok", "Grok")], TODAY, { g: { ends: "2026-12-17" } });
  assert.equal(e.days["2026-12-17"][0].cycle, "ends");
});

test("grok renewal: the operator's entry wins", () => {
  const r = renewals([acct("g", "grok", "Grok", { date: "2026-12-20", cycle: "monthly" })], TODAY, { g: { renews: "2026-12-17" } });
  assert.deepEqual(Object.keys(r.days), ["2026-12-20", "2027-01-20"].filter((d) => r.days[d]));
  assert.equal(r.days["2026-12-17"], undefined);
});

test("the usage config's weekly period end never becomes a renewal", () => {
  const usage = { config: { currentPeriod: { start: "2026-12-10T00:00:00Z", end: "2026-12-17T00:00:00Z" } } };
  assert.equal(parseSubscriptions(usage), null);
  assert.equal(parseSubscriptions({ currentPeriod: { end: "2026-12-17T00:00:00Z" }, config: { currentPeriod: { end: "2026-12-17T00:00:00Z" } } }), null);
});

test("shape log: key names, redacted values, one line; http status on failure", async () => {
  const body = { id: "sub_123", email: "a@b.co", customerId: "cus_9", stripe: { customerId: "cus_9", cardLast4: "4242", price: { amount: 3000 }, currentPeriodEnd: "2026-12-17T15:00:00Z", status: "active", planId: "plan_x1" }, billingPeriodEnd: 1797523200, cancelAtPeriodEnd: false, tier: "SuperGrokPlus", planName: "Secret Name" };
  const line = shapeLine(body);
  assert.ok(line.startsWith("grok-subscription-shape: {"));
  assert.ok(!line.includes("\n"));
  for (const bad of ["sub_123", "a@b.co", "cus_9", "4242", "3000", "plan_x1", "Secret Name"]) assert.ok(!line.includes(bad), bad);
  const shape = JSON.parse(line.slice("grok-subscription-shape: ".length));
  assert.deepEqual(shape.values, { "stripe.currentPeriodEnd": "2026-12-17T15:00:00Z", "stripe.status": "active", billingPeriodEnd: 1797523200, cancelAtPeriodEnd: false, tier: "SuperGrokPlus" });
  assert.ok(shape.keys.includes("stripe.customerId"));
  const lines = [];
  const bad = createSignals({ fetch: async () => ({ ok: false, status: 403 }), log: (l) => lines.push(l) });
  await bad.grok("g", "t");
  const good = createSignals({ fetch: async () => ({ ok: true, text: async () => JSON.stringify(body) }), log: (l) => lines.push(l) });
  await good.grok("g", "t");
  assert.equal(lines[0], "grok-subscription-shape: http 403");
  assert.ok(lines[1].startsWith("grok-subscription-shape: {"));
  assert.deepEqual(good.view(), { g: { renews: "2026-12-17" } });
});

test("grok interval: monthly/yearly projected from the billing date, unknown is one date, cancelled ends, entry wins, 31st clamps", () => {
  const sub = (iv, extra = {}) => ({ subscriptions: [{ status: "SUBSCRIPTION_STATUS_ACTIVE", cancelAtPeriodEnd: false, billingPeriodEnd: "2026-12-17T15:12:09Z", ...(iv ? { billingInterval: iv } : {}), ...extra }] });
  assert.deepEqual(parseSubscriptions(sub("BILLING_INTERVAL_MONTHLY")), { renews: "2026-12-17", interval: "monthly" });
  assert.deepEqual(parseSubscriptions(sub("month")), { renews: "2026-12-17", interval: "monthly" });
  assert.deepEqual(parseSubscriptions(sub("BILLING_INTERVAL_YEARLY")), { renews: "2026-12-17", interval: "yearly" });
  assert.deepEqual(parseSubscriptions(sub("Annual")), { renews: "2026-12-17", interval: "yearly" });
  assert.deepEqual(parseSubscriptions(sub("BILLING_INTERVAL_WEEKLY")), { renews: "2026-12-17" });
  assert.deepEqual(parseSubscriptions(sub(null)), { renews: "2026-12-17" });
  assert.deepEqual(parseSubscriptions(sub("BILLING_INTERVAL_MONTHLY", { cancelAtPeriodEnd: true })), { ends: "2026-12-17" });

  // 2026-12-09 is a Wednesday: the span is 2026-12-07 .. 2027-01-17.
  const m = renewals([acct("g", "grok", "Grok")], TODAY, { g: { renews: "2026-12-17", interval: "monthly" } });
  assert.deepEqual(Object.keys(m.days), ["2026-12-17", "2027-01-17"]);
  assert.equal(m.days["2026-12-17"][0].projected, undefined);
  assert.deepEqual([m.days["2027-01-17"][0].projected, m.days["2027-01-17"][0].from, m.days["2027-01-17"][0].interval], [true, "2026-12-17", "monthly"]);
  const y = renewals([acct("g", "grok", "Grok")], TODAY, { g: { renews: "2026-12-17", interval: "yearly" } });
  assert.deepEqual(Object.keys(y.days), ["2026-12-17"]);
  assert.deepEqual(y.later, []);
  const yl = renewals([acct("g", "grok", "Grok")], TODAY, { g: { renews: "2027-02-10", interval: "yearly" } });
  assert.deepEqual(yl.later.map((l) => [l.next, l.projected]), [["2027-02-10", undefined]]);
  const ml = renewals([acct("g", "grok", "Grok")], TODAY, { g: { renews: "2026-12-17", interval: "yearly" } }); // yearly: nothing more in span
  assert.deepEqual(ml.unset, []);
  const u = renewals([acct("g", "grok", "Grok")], TODAY, { g: { renews: "2026-12-17" } });
  assert.deepEqual(Object.keys(u.days), ["2026-12-17"]);
  const c = renewals([acct("g", "grok", "Grok")], TODAY, { g: { ends: "2026-12-17" } });
  assert.deepEqual(Object.keys(c.days), ["2026-12-17"]);
  const w = renewals([acct("g", "grok", "Grok", { date: "2026-12-20", cycle: "yearly" })], TODAY, { g: { renews: "2026-12-17", interval: "monthly" } });
  assert.equal(w.days["2026-12-17"], undefined);
  const c31 = renewals([acct("g", "grok", "Grok")], "2027-01-20", { g: { renews: "2027-01-31", interval: "monthly" } });
  assert.ok(c31.days["2027-02-28"] && c31.days["2027-01-31"]); // span 2027-01-18..2027-02-28
  const far = renewals([acct("g", "grok", "Grok")], "2027-03-01", { g: { renews: "2027-03-31", interval: "monthly" } });
  assert.ok(far.days["2027-03-31"]);
  const wrap = renewals([acct("g", "grok", "Grok")], "2027-01-20", { g: { renews: "2027-01-31", interval: "monthly" } });
  assert.equal(wrap.days["2027-02-28"][0].projected, true);
  assert.match(shapeLine({ subscriptions: [{ billingInterval: "BILLING_INTERVAL_MONTHLY" }] }), /BILLING_INTERVAL_MONTHLY/);
});
