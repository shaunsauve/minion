import assert from "node:assert/strict";
import test from "node:test";
import { parseChatgpt, parseClaude, combineGrok, parseGemini, parseGrok, parseGrokBot, parseMinimax } from "./parse.mjs";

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

// E35.19: Grok Bot usage on the same Grok login.
const BOT = { usagePercent: 4.259036, nextResetAtMs: 1796791166260, includedLimitZero: false, planLabel: "SuperGrok Plus", manageUrl: "https://secret.example/manage" };

test("grok bot reads usagePercent and the reset as ISO, with the plan once", () => {
  const out = parseGrokBot(BOT);
  assert.deepEqual(out.windows, { bot: [4.259036, new Date(1796791166260).toISOString()] });
  assert.match(out.line, /^Grok Bot 95\.7% left, resets /);
  assert.match(out.line, /SuperGrok Plus/);
  assert.doesNotMatch(out.line, /secret|manage/);
});

test("grok bot clamps a used percent over 100 to 100", () => {
  const out = parseGrokBot({ usagePercent: 130, nextResetAtMs: 1796791166260 });
  assert.equal(out.windows.bot[0], 100);
  assert.match(out.line, /Grok Bot 0% left/);
});

test("grok bot: absent usagePercent or includedLimitZero means no window and no error", () => {
  for (const r of [{}, { planLabel: "x" }, { usagePercent: 3, includedLimitZero: true }, null]) {
    const out = parseGrokBot(r);
    assert.deepEqual(out.windows, {});
    assert.equal(out.line, "");
  }
});

test("combineGrok: either half can fail without hiding the other", () => {
  const billing = parseGrok({ config: { creditUsagePercent: 18, currentPeriod: { end: "2026-12-07T15:12:15Z" } } });
  const bot = parseGrokBot(BOT);
  const both = combineGrok(billing, bot);
  assert.equal(both.ok, true);
  assert.deepEqual(Object.keys(both.windows), ["included", "bot"]);
  assert.match(both.line, /included 82% left.*Grok Bot 95\.7% left/);
  const botDown = combineGrok(billing, { error: "timeout" });
  assert.equal(botDown.ok, true);
  assert.deepEqual(Object.keys(botDown.windows), ["included"]);
  assert.match(botDown.line, /Grok Bot unavailable/);
  const billingDown = combineGrok({ error: "HTTP 500" }, bot);
  assert.equal(billingDown.ok, true);
  assert.deepEqual(Object.keys(billingDown.windows), ["bot"]);
  const absent = combineGrok(billing, parseGrokBot({}));
  assert.deepEqual(Object.keys(absent.windows), ["included"]);
  assert.doesNotMatch(absent.line, /Grok Bot/);
  const neither = combineGrok({ error: "HTTP 500" }, { error: "timeout" });
  assert.equal(neither.error, "HTTP 500");
});

// 2026-12-10: the shared pool's per-product split. Field names from CodexBar (config.productUsage[] {product, usagePercent}),
// github.com/steipete/CodexBar Tests/CodexBarTests/GrokProductUsageTests.swift. Fixture only, no live call.
const POOL = { config: { creditUsagePercent: 6, currentPeriod: { end: "2026-12-14T15:12:15Z" }, productUsage: [{ product: "GrokBuild", usagePercent: 2 }, { product: "GrokChat", usagePercent: 4 }] } };

test("grok parts: Chat and Build ride as the third element of included, the total unchanged", () => {
  const out = parseGrok(POOL);
  assert.deepEqual(out.windows.included, [6, "2026-12-14T15:12:15Z", { parts: { chat: 4, build: 2, other: 0 } }]);
  assert.match(out.line, /included 94% left/);
});

test("grok parts: any other product is lumped into other", () => {
  const body = { config: { creditUsagePercent: 10, productUsage: [{ product: "GrokChat", usagePercent: 4 }, { product: "GrokBuild", usagePercent: 2 }, { product: "GrokImagine", usagePercent: 3 }, { product: "GrokVoice", usagePercent: 1 }] } };
  assert.deepEqual(parseGrok(body).windows.included[2], { parts: { chat: 4, build: 2, other: 4 } });
});

test("grok parts: no breakdown, an unreconciled one, a malformed entry or zero usage leave the plain two-element window", () => {
  assert.deepEqual(parseGrok({ config: { creditUsagePercent: 6, currentPeriod: { end: "e" } } }).windows, { included: [6, "e"] });
  const off = { config: { creditUsagePercent: 20, currentPeriod: { end: "e" }, productUsage: POOL.config.productUsage } };
  assert.deepEqual(parseGrok(off).windows, { included: [20, "e"] });
  const bad = { config: { creditUsagePercent: 6, currentPeriod: { end: "e" }, productUsage: [{ product: "GrokChat" }, { product: "GrokBuild", usagePercent: 6 }] } };
  assert.deepEqual(parseGrok(bad).windows, { included: [6, "e"] });
  const zero = { config: { currentPeriod: { end: "e" }, productUsage: [{ product: "GrokChat", usagePercent: 0 }] } };
  assert.deepEqual(parseGrok(zero).windows, { included: [0, "e"] });
});

test("grok parts survive combineGrok with the bot window", () => {
  const both = combineGrok(parseGrok(POOL), parseGrokBot(BOT));
  assert.deepEqual(both.windows.included[2], { parts: { chat: 4, build: 2, other: 0 } });
  assert.deepEqual(Object.keys(both.windows), ["included", "bot"]);
});

test("minimax reset from end_time and weekly_end_time (epoch ms)", () => {
  const out = parseMinimax({
    model_remains: [{
      model_name: "general",
      current_interval_used_percent: "8%", end_time: 1796731215319, remains_time: 1553506,
      current_weekly_used_percent: "19%", weekly_end_time: 1797274352477, weekly_remains_time: 544690664,
    }],
    base_resp: { status_code: 0 },
  }, 1796729661813);
  assert.equal(out.line, "5h 92% left · week 81% left");
  assert.deepEqual(out.windows, {
    "5h": [8, new Date(1796731215319).toISOString()],
    week: [19, new Date(1797274352477).toISOString()],
  });
});

test("minimax reset falls back to remains_time from now, and seconds are scaled", () => {
  const now = 1796729661813;
  const out = parseMinimax({
    model_remains: [{
      current_interval_remaining_percent: 95, remains_time: 1553506,
      current_weekly_remaining_percent: 73, weekly_end_time: 1797274352,
    }],
  }, now);
  assert.deepEqual(out.windows, {
    "5h": [5, new Date(now + 1553506).toISOString()],
    week: [27, new Date(1797274352000).toISOString()],
  });
});

test("minimax reset stays null when no time fields are sent", () => {
  const out = parseMinimax({ model_remains: [{ current_interval_used_percent: "8%", current_weekly_used_percent: "19%" }] });
  assert.deepEqual(out.windows, { "5h": [8, null], week: [19, null] });
});

test("a unified Grok Bot shares the plan allowance: no second meter", () => {
  const bot = parseGrokBot({ isUnified: true, planUsagePercent: 1.04, nextResetAtMs: 1797630422172, includedLimitZero: false, planLabel: "Grok Bot Plan" });
  assert.deepEqual(bot.windows, {});
  assert.match(bot.line, /shares this allowance/);
  const both = combineGrok({ ok: true, line: "included 99% left", windows: { included: [1, null] } }, bot);
  assert.deepEqual(Object.keys(both.windows), ["included"]);
});
