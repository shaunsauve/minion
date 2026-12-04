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

test("gemini reads remaining fraction", () => {
  const out = parseGemini({ buckets: [{ modelId: "gemini-flash", remainingFraction: 0.5 }] });
  assert.equal(out.ok, true);
  assert.match(out.line, /gemini-flash 50% left/);
});
