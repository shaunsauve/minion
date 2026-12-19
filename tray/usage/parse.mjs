// Turn provider usage payloads into one line of "what is left".
// No credentials in, no credentials out.

function pctLeft(used) {
  if (typeof used !== "number" || Number.isNaN(used)) return null;
  return Math.max(0, Math.round((100 - used) * 10) / 10);
}

function when(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function windowLeft(label, bucket) {
  if (!bucket || typeof bucket.utilization !== "number") return null;
  const left = pctLeft(bucket.utilization);
  const reset = when(bucket.resets_at);
  return reset ? `${label} ${left}% left, resets ${reset}` : `${label} ${left}% left`;
}

export function parseClaude(body) {
  const parts = [
    windowLeft("5h", body?.five_hour),
    windowLeft("week", body?.seven_day),
    windowLeft("week opus", body?.seven_day_opus),
    windowLeft("week sonnet", body?.seven_day_sonnet),
  ].filter(Boolean);
  const windows = {};
  for (const [key, bucket] of [["5h", body?.five_hour], ["week", body?.seven_day], ["week opus", body?.seven_day_opus], ["week sonnet", body?.seven_day_sonnet]]) {
    if (bucket && typeof bucket.utilization === "number") windows[key] = [bucket.utilization, bucket.resets_at ?? null];
  }
  const extra = body?.extra_usage;
  if (extra && typeof extra.monthly_limit === "number" && typeof extra.used_credits === "number") {
    const left = Math.max(0, Math.round((extra.monthly_limit - extra.used_credits) * 100) / 100);
    parts.push(`extra $${left} left`);
  }
  if (!parts.length) return { ok: false, line: "Claude answered, but no usage windows were in the body." };
  return { ok: true, line: parts.join(" · "), windows };
}

function chatWindow(label, w) {
  if (!w || typeof w.used_percent !== "number") return null;
  const left = pctLeft(w.used_percent);
  const secs = w.reset_after_seconds;
  if (typeof secs === "number" && secs > 0) {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const t = h > 0 ? `${h}h ${m}m` : `${m}m`;
    return `${label} ${left}% left, resets in ${t}`;
  }
  return `${label} ${left}% left`;
}

function chatWindowValue(w) {
  if (!w || typeof w.used_percent !== "number") return null;
  const secs = w.reset_after_seconds;
  return [w.used_percent, typeof secs === "number" && secs > 0 ? new Date(Date.now() + secs * 1000).toISOString() : null];
}

export function parseChatgpt(body) {
  const plan = body?.plan_type ? String(body.plan_type) : "plan";
  const parts = [
    chatWindow("5h", body?.rate_limit?.primary_window),
    chatWindow("week", body?.rate_limit?.secondary_window),
  ].filter(Boolean);
  const windows = {};
  const five = chatWindowValue(body?.rate_limit?.primary_window);
  const wk = chatWindowValue(body?.rate_limit?.secondary_window);
  if (five) windows["5h"] = five;
  if (wk) windows.week = wk;
  const credits = body?.credits;
  if (credits && typeof credits.balance === "number") parts.push(`credits ${credits.balance}`);
  else if (credits && credits.has_credits === false) parts.push("no extra credits");
  if (!parts.length) return { ok: false, line: `${plan}: Codex answered, but no rate-limit windows were in the body.` };
  return { ok: true, line: `${plan}: ${parts.join(" · ")}`, windows };
}

function num(v) {
  if (typeof v === "number" && !Number.isNaN(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))) return Number(v);
  return null;
}

// MiniMax reset fields (platform.minimax.io/docs/m-plan/usage-rules): end_time and
// weekly_end_time are epoch ms; remains_time and weekly_remains_time are ms until reset.
function minimaxReset(row, endKey, remainsKey, now) {
  const end = num(row[endKey]);
  if (end !== null && end > 0) return new Date(end < 1e11 ? end * 1000 : end).toISOString();
  if (typeof row[endKey] === "string" && Number.isNaN(Number(row[endKey]))) {
    const t = Date.parse(row[endKey]);
    if (!Number.isNaN(t)) return new Date(t).toISOString();
  }
  const remains = num(row[remainsKey]);
  if (remains !== null && remains > 0) return new Date(now + remains).toISOString();
  return null;
}

// "8%" or 8 -> 8
function minimaxPercent(v) {
  return num(typeof v === "string" ? v.replace(/%\s*$/, "") : v);
}

export function parseMinimax(body, now = Date.now()) {
  const rows = body?.model_remains || body?.data?.model_remains;
  if (Array.isArray(rows) && rows[0]) {
    const row = rows[0];
    const parts = [];
    const windows = {};
    const usedOf = (remainingKey, usedKey) => {
      const rem = minimaxPercent(row[remainingKey]);
      if (rem !== null) return Math.round((100 - rem) * 10) / 10;
      const used = minimaxPercent(row[usedKey]);
      return used === null ? null : Math.round(used * 10) / 10;
    };
    const five = usedOf("current_interval_remaining_percent", "current_interval_used_percent");
    if (five !== null) {
      parts.push(`5h ${Math.round((100 - five) * 10) / 10}% left`);
      windows["5h"] = [five, minimaxReset(row, "end_time", "remains_time", now)];
    }
    const wk = usedOf("current_weekly_remaining_percent", "current_weekly_used_percent");
    if (wk !== null) {
      parts.push(`week ${Math.round((100 - wk) * 10) / 10}% left`);
      windows.week = [wk, minimaxReset(row, "weekly_end_time", "weekly_remains_time", now)];
    }
    if (parts.length) return { ok: true, line: parts.join(" · "), windows };
  }
  const found = [];
  const walk = (node, path) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      node.forEach((item, i) => walk(item, `${path}[${i}]`));
      return;
    }
    for (const [k, v] of Object.entries(node)) {
      const n = num(v);
      const name = k.toLowerCase();
      if (n !== null && /remain|left|used|total|percent|quota|limit|balance/.test(name)) {
        found.push(`${path ? path + "." : ""}${k}=${n}`);
      } else if (v && typeof v === "object") {
        walk(v, path ? `${path}.${k}` : k);
      }
    }
  };
  walk(body, "");
  if (!found.length) return { ok: false, line: "MiniMax answered, but no remain/used/total fields were in the body." };
  return { ok: true, line: found.slice(0, 8).join(" · ") };
}

// The per-product split of the shared credit pool (CodexBar: config.productUsage = [{product: "GrokChat"|"GrokBuild", usagePercent}]).
// Chat and Build are named, anything else is "other". Numbers only. Like CodexBar, a split that does not add up to
// creditUsagePercent (within 1 point) or has any malformed entry is dropped, so a bad payload never draws a wrong bar.
function grokParts(list, used) {
  if (!Array.isArray(list) || !list.length || used === null || !(used > 0)) return null;
  const parts = { chat: 0, build: 0, other: 0 };
  let sum = 0;
  for (const e of list) {
    const pct = num(e?.usagePercent);
    const name = typeof e?.product === "string" ? e.product.trim().toLowerCase() : "";
    if (!name || pct === null || pct < 0) return null;
    parts[name.includes("build") ? "build" : name.includes("chat") ? "chat" : "other"] += pct;
    sum += pct;
  }
  if (Math.abs(sum - used) > 1) return null;
  return parts;
}

export function parseGrok(body) {
  const cfg = body?.config && typeof body.config === "object" ? body.config : body;
  const end = cfg?.currentPeriod?.end || cfg?.billingPeriodEnd;
  // Protobuf JSON drops zero-valued fields: a period with no percent means nothing used yet.
  const used = num(cfg?.creditUsagePercent) ?? (cfg?.currentPeriod || cfg?.billingPeriodEnd ? 0 : null);
  const prepaid = num(cfg?.prepaidBalance?.val ?? cfg?.prepaidBalance);
  const parts = [];
  if (used !== null) {
    const reset = when(end);
    parts.push(reset ? `included ${pctLeft(used)}% left, resets ${reset}` : `included ${pctLeft(used)}% left`);
  }
  if (prepaid) parts.push(`prepaid ${prepaid}`);
  const split = grokParts(cfg?.productUsage, num(cfg?.creditUsagePercent));
  const windows = used !== null ? { included: split ? [used, end || null, { parts: split }] : [used, end || null] } : {};
  if (!parts.length) return { ok: false, line: "Grok answered, but no allowance fields were in the body." };
  return { ok: true, line: parts.join(" · "), windows };
}

export function parseGemini(body) {
  const buckets = Array.isArray(body?.buckets) ? body.buckets : [];
  const windows = {};
  const parts = buckets.slice(0, 6).map((b) => {
    const name = b.modelId || b.tokenType || "quota";
    const frac = num(b.remainingFraction);
    if (frac !== null) windows[name] = [Math.round((1 - frac) * 1000) / 10, b.resetTime || null];
    if (frac !== null) return `${name} ${Math.round(frac * 1000) / 10}% left`;
    const amt = num(b.remainingAmount);
    if (amt !== null) return `${name} ${amt} left`;
    return null;
  }).filter(Boolean);
  if (!parts.length) return { ok: false, line: "Gemini answered, but no quota buckets were in the body." };
  return { ok: true, line: parts.join(" · "), windows };
}

// Grok Bot meter (bot.usage on the computer hub). Absent usagePercent or a zero included limit: no window, no error.
// isUnified (seen 2026-12-11 on SuperGrok Plus): Bot draws on the plan's own allowance, so there is no second meter.
export function parseGrokBot(result) {
  if (result?.isUnified === true) return { windows: {}, line: "Grok Bot shares this allowance" };
  const used = num(result?.usagePercent);
  if (used === null || result?.includedLimitZero === true) return { windows: {}, line: "" };
  const clamped = Math.max(0, Math.min(100, used));
  const ms = num(result?.nextResetAtMs);
  const reset = ms === null ? null : new Date(ms).toISOString();
  const at = when(reset);
  let line = `Grok Bot ${pctLeft(clamped)}% left${at ? `, resets ${at}` : ""}`;
  if (typeof result?.planLabel === "string" && result.planLabel.trim()) line += ` (${result.planLabel.trim().slice(0, 40)})`;
  return { windows: { bot: [clamped, reset] }, line };
}

// Billing and bot are independent: either half can fail without hiding the other *meter*.
// When Bot shares the allowance there is no Bot meter, so billing-down + unified still
// returns empty windows (do not invent included here). Last-good week remaining on the
// glance is refresh R8 (`gate`), not this combine.
// billing is parseGrok's answer or {error}; bot is parseGrokBot's answer or {error}.
export function combineGrok(billing, bot) {
  const botOk = !bot?.error;
  const hasBot = botOk && bot?.line;
  if (billing?.error || billing?.ok === false) {
    if (!hasBot) return billing;
    return { ok: true, line: `${bot.line} · billing unavailable`, windows: { ...bot.windows } };
  }
  const parts = [billing.line];
  const windows = { ...billing.windows };
  if (hasBot) {
    parts.push(bot.line);
    Object.assign(windows, bot.windows);
  } else if (!botOk) parts.push("Grok Bot unavailable");
  return { ok: true, line: parts.join(" · "), windows };
}

// Antigravity: the output of `agy usage --json` (agy 1.5.22+). Groups of models each carry buckets with a window and the fraction
// remaining. Weekly is the "week" slot and a 5-hour window the "5h" slot, like the other providers; anything else keeps its own label.
// With more than one group each key is "<group> · <window>", so two groups never share a key.
export function parseAgy(body) {
  const groups = body?.command?.data?.groups;
  if (!Array.isArray(groups)) return { ok: false, line: "Antigravity answered, but not with usage groups." };
  const several = groups.length > 1;
  const windows = {};
  const parts = [];
  for (const g of groups) {
    for (const b of Array.isArray(g?.buckets) ? g.buckets : []) {
      const frac = num(b?.remaining_fraction);
      if (frac === null) continue;
      const used = Math.max(0, Math.min(100, Math.round(100 * (1 - frac))));
      const label = String(b.window ?? b.name ?? "").trim();
      const w = label.toLowerCase();
      const slot = w === "weekly" || w === "week" ? "week" : /5|five/.test(w) ? "5h" : label || "usage";
      const key = several ? `${String(g.name ?? "Models").trim()} · ${slot}` : slot;
      const reset = typeof b.reset_time === "string" && b.reset_time ? b.reset_time : null;
      windows[key] = [used, reset];
      const at = when(reset);
      parts.push(`${key} ${100 - used}% left${at ? `, resets ${at}` : ""}`);
    }
  }
  if (!parts.length) return { ok: false, line: "Antigravity answered, but no usage buckets were in the body." };
  return { ok: true, line: parts.join(" · "), windows };
}
