import assert from "node:assert/strict";
import test from "node:test";
import { parseChatgpt, parseClaude, parseGemini, parseGrok, parseMinimax } from "./parse.mjs";

test("claude turns utilization into percent left", () => {
  const out = parseClaude({
    five_hour: { utilization: 6, resets_at: "2026-12-01T18:00:00Z" },
    seven_day: { utilization: 35, resets_at: "2026-12-08T18:00:00Z" },
    seven_day_opus: null,
  });
  assert.equal(out.ok, true);
  assert.match(out.line, /5h 94% left/);
  assert.match(out.line, /week 65% left/);
});

test("chatgpt reads both windows", () => {
  const out = parseChatgpt({
    plan_type: "plus",
    rate_limit: {
      primary_window: { used_percent: 20, reset_after_seconds: 5400 },
      secondary_window: { used_percent: 40, reset_after_seconds: 86400 },
    },
  });
  assert.equal(out.ok, true);
  assert.match(out.line, /^plus: 5h 80% left/);
  assert.match(out.line, /week 60% left/);
});

test("minimax reads the 5h and weekly percents", () => {
  const out = parseMinimax({
    model_remains: [{ current_interval_remaining_percent: 95, current_weekly_remaining_percent: 73 }],
  });
  assert.equal(out.ok, true);
  assert.equal(out.line, "5h 95% left · week 73% left");
});

test("grok reads the weekly pool under config", () => {
  const out = parseGrok({
    config: { creditUsagePercent: 18, currentPeriod: { end: "2026-12-07T15:12:15Z" }, prepaidBalance: { val: 0 } },
  });
  assert.equal(out.ok, true);
  assert.match(out.line, /included 82% left/);
  assert.doesNotMatch(out.line, /prepaid/);
});

test("grok with a period but no creditUsagePercent means nothing used yet", () => {
  const out = parseGrok({
    config: {
      currentPeriod: { type: "USAGE_PERIOD_TYPE_WEEKLY", start: "2026-12-07T15:12:15.286917+00:00", end: "2026-12-14T15:12:15.286917+00:00" },
      onDemandCap: { val: 0 }, onDemandUsed: { val: 0 }, prepaidBalance: { val: 0 },
      isUnifiedBillingUser: true, topUpMethod: "",
      billingPeriodStart: "2026-12-07T15:12:15.286917+00:00", billingPeriodEnd: "2026-12-14T15:12:15.286917+00:00",
    },
  });
  assert.equal(out.ok, true);
  assert.match(out.line, /included 100% left/);
  assert.equal(out.windows.included[0], 0);
  assert.equal(out.windows.included[1], "2026-12-14T15:12:15.286917+00:00");
});

test("grok with neither percent nor period is still not ok", () => {
  assert.equal(parseGrok({ config: { isUnifiedBillingUser: true } }).ok, false);
});

test("gemini reads remaining fraction", () => {
  const out = parseGemini({ buckets: [{ modelId: "gemini-flash", remainingFraction: 0.5 }] });
  assert.equal(out.ok, true);
  assert.match(out.line, /gemini-flash 50% left/);
});

test("claude windows carry used percent and reset, null windows left out", () => {
  const out = parseClaude({
    five_hour: { utilization: 6, resets_at: "2026-12-01T18:00:00Z" },
    seven_day: { utilization: 35, resets_at: "2026-12-08T18:00:00Z" },
    seven_day_opus: null,
    seven_day_sonnet: { utilization: 12.5, resets_at: null },
  });
  assert.deepEqual(out.windows, {
    "5h": [6, "2026-12-01T18:00:00Z"],
    week: [35, "2026-12-08T18:00:00Z"],
    "week sonnet": [12.5, null],
  });
});

test("chatgpt windows carry used percent and a reset time from reset_after_seconds", () => {
  const before = Date.now();
  const out = parseChatgpt({
    plan_type: "plus",
    rate_limit: {
      primary_window: { used_percent: 20, reset_after_seconds: 5400 },
      secondary_window: { used_percent: 40 },
    },
  });
  assert.deepEqual(Object.keys(out.windows), ["5h", "week"]);
  assert.equal(out.windows["5h"][0], 20);
  const at = Date.parse(out.windows["5h"][1]);
  assert.ok(at >= before + 5400_000 && at <= Date.now() + 5400_000);
  assert.deepEqual(out.windows.week, [40, null]);
});

test("minimax windows turn remaining into used", () => {
  const out = parseMinimax({
    model_remains: [{ current_interval_remaining_percent: 95, current_weekly_remaining_percent: 73 }],
  });
  assert.deepEqual(out.windows, { "5h": [5, null], week: [27, null] });
});

test("grok windows: included used percent and period end", () => {
  const out = parseGrok({ config: { creditUsagePercent: 18, currentPeriod: { end: "2026-12-07T15:12:15Z" } } });
  assert.deepEqual(out.windows, { included: [18, "2026-12-07T15:12:15Z"] });
});

test("gemini windows are keyed by model id, used from remaining fraction", () => {
  const out = parseGemini({ buckets: [{ modelId: "gemini-flash", remainingFraction: 0.5, resetTime: "2026-12-02T00:00:00Z" }] });
  assert.deepEqual(out.windows, { "gemini-flash": [50, "2026-12-02T00:00:00Z"] });
});

test("a failed parse has no windows", () => {
  assert.equal(parseClaude({}).windows, undefined);
});
