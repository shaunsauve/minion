// E42 signals (docs/specs/minion-renewals.md, operator 2026-12-10): Claude estimate and Grok "ends". Shapes are UNVERIFIED LIVE; fetch is stubbed, no network.
process.env.TZ = "America/Toronto";
import assert from "node:assert/strict";
import test from "node:test";
import { createSignals, parseProfile, parseSubscriptions } from "./signals.mjs";
import { renewals } from "./renewals.mjs";

const prof = (org) => ({ organization: org });
const acct = (id, provider, name, renewal) => ({ id, provider, name, ...(renewal ? { renewal } : {}) });
const TODAY = "2026-12-09";

test("estimate: local day of subscription_created_at, active only", () => {
  assert.deepEqual(parseProfile(prof({ subscription_created_at: "2025-10-31T12:00:00Z", subscription_status: "active", billing_type: "stripe_subscription" })), { date: "2025-10-31", source: "estimate" });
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
  assert.deepEqual(r.days["2026-12-31"], [{ id: "c1", provider: "claude", name: "Claude Max", cycle: "monthly", source: "estimate" }]);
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
  assert.deepEqual(Object.keys(p).sort(), ["date", "source"]);
});

test("Grok ends: only cancelAtPeriodEnd === true, either shape", () => {
  const end = "2026-12-24T15:00:00Z";
  assert.deepEqual(parseSubscriptions({ cancelAtPeriodEnd: true, billingPeriodEnd: end }), { ends: "2026-12-24" });
  assert.deepEqual(parseSubscriptions([{ cancelAtPeriodEnd: false }, { cancelAtPeriodEnd: true, stripe: { currentPeriodEnd: 1798124400 } }]), { ends: "2026-12-24" });
  assert.deepEqual(parseSubscriptions({ subscriptions: [{ stripe: { cancelAtPeriodEnd: true, currentPeriodEnd: end } }] }), { ends: "2026-12-24" });
  assert.equal(parseSubscriptions({ cancelAtPeriodEnd: false, billingPeriodEnd: end }), null);
  assert.equal(parseSubscriptions({ billingPeriodEnd: end }), null); // missing
  assert.equal(parseSubscriptions({ cancelAtPeriodEnd: "true", billingPeriodEnd: end }), null); // not boolean true
  const r = renewals([acct("g1", "grok", "Grok")], TODAY, { g1: { ends: "2026-12-24" } });
  assert.deepEqual(r.days["2026-12-24"], [{ id: "g1", provider: "grok", name: "Grok", cycle: "ends", source: "grok" }]);
  assert.deepEqual(r.unset.map((u) => u.id), ["g1"]); // still no renewal date set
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
  assert.deepEqual(s.view(), { c1: { date: "2025-10-31", source: "estimate" } });
  t += 23 * 3600e3; await s.claude("c1", "tok"); assert.equal(calls, 1);
  t += 2 * 3600e3; mode = "500"; await s.claude("c1", "tok"); assert.equal(calls, 2);
  assert.equal(s.view().c1.date, "2025-10-31"); // a failed ask keeps what was known
  await s.claude("c1", "tok"); assert.equal(calls, 2); // not again within the hour
  t += 61 * 60e3; mode = "throw"; await s.claude("c1", "tok"); assert.equal(calls, 3);
  t += 61 * 60e3; mode = "junk"; await s.claude("c1", "tok"); assert.equal(calls, 4);
  s.forget("c1"); assert.deepEqual(s.view(), {});
});
