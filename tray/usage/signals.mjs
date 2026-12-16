// E42 (docs/specs/minion-renewals.md, "Two partial signals", operator 2026-12-10). UNVERIFIED LIVE: neither response shape has been seen.
// Claude: GET /api/oauth/profile -> organization.subscription_created_at (an ESTIMATE of the billing day).
// Grok: GET /rest/subscriptions -> cancelAtPeriodEnd true means the plan ends on billingPeriodEnd.
// Everything here tolerates a missing or renamed field: a surprise is "no signal", never a throw. Tokens are used for one request and never kept.
import { localDay } from "./renewals.mjs";

export const SIGNAL_TTL_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 60 * 60 * 1000; // a failed request is tried again after an hour, not on every round
const ACTIVE = new Set(["active", "trialing"]);
const isObj = (x) => x && typeof x === "object" && !Array.isArray(x);

// An instant given as ISO text, epoch seconds or epoch milliseconds, to a local "YYYY-MM-DD" (or null).
export function dayOfInstant(v) {
  let ms = NaN;
  if (typeof v === "number" && Number.isFinite(v)) ms = v < 1e11 ? v * 1000 : v;
  else if (typeof v === "string" && v.trim()) ms = /^\d+$/.test(v.trim()) ? dayMs(Number(v.trim())) : Date.parse(v);
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? null : localDay(d);
}
const dayMs = (n) => (n < 1e11 ? n * 1000 : n);

// Claude profile body -> {date, source:"estimate"} or null. Not active or cancelled means nothing.
export function parseProfile(body) {
  const org = isObj(body) ? body.organization : null;
  if (!isObj(org)) return null;
  const status = org.subscription_status;
  if (status !== undefined && status !== null && !ACTIVE.has(String(status).toLowerCase())) return null;
  const date = dayOfInstant(org.subscription_created_at);
  if (!date) return null;
  // `at`: the start as an instant, so renewals can line it up with the weekly-limit reset (same weekday and hour when the anchor never moved).
  const v = org.subscription_created_at, ms = typeof v === "number" ? dayMs(v) : /^\d+$/.test(String(v).trim()) ? dayMs(Number(String(v).trim())) : Date.parse(v);
  return Number.isFinite(ms) ? { date, source: "estimate", at: new Date(ms).toISOString() } : { date, source: "estimate" };
}

// Grok subscriptions body (an object, an array, or {subscriptions:[...]}) ->
//   {ends:"YYYY-MM-DD"}   when cancelAtPeriodEnd === true (the plan ends that day, R10), or
//   {renews:"YYYY-MM-DD"} when active and not cancelling: the period end is the next renewal (operator's screenshot 2026-12-10, R10), or null.
// Period end is stripe.currentPeriodEnd, then billingPeriodEnd, then nextBillingDate / nextRecurring* style leads. The usage call's config.currentPeriod.end is a weekly reset and never comes through here.
const DEAD = /cancel|expire|inactive|past_?due|unpaid|ended|terminat/i;
const NEXT_KEYS = ["nextBillingDate", "nextBillingTime", "nextRecurringTime", "nextRecurringTimeTs", "next_recurring_time_ts", "nextRecurringDate", "nextBillingCycleStart"];
const periodEnd = (s) => {
  for (const v of [s.stripe?.currentPeriodEnd, s.billingPeriodEnd, ...NEXT_KEYS.map((k) => s[k]), ...NEXT_KEYS.map((k) => s.stripe?.[k])]) {
    const d = dayOfInstant(v);
    if (d) return d;
  }
  return null;
};
// billingInterval (an enum like BILLING_INTERVAL_MONTHLY, or month/year) -> "monthly" | "yearly" | null. Unrecognised means no projection.
const intervalOf = (s) => {
  const v = s.billingInterval ?? s.stripe?.billingInterval ?? s.interval ?? s.stripe?.interval;
  if (typeof v !== "string") return null;
  if (/month/i.test(v)) return "monthly";
  if (/year|annual/i.test(v)) return "yearly";
  return null;
};
export function parseSubscriptions(body) {
  const list = Array.isArray(body) ? body : isObj(body) ? (Array.isArray(body.subscriptions) ? body.subscriptions : [body]) : [];
  let renews = null, interval = null;
  for (const s of list) {
    if (!isObj(s)) continue;
    const cancel = s.cancelAtPeriodEnd ?? s.stripe?.cancelAtPeriodEnd;
    const end = periodEnd(s);
    if (!end) continue;
    if (cancel === true) return { ends: end };
    if (cancel !== undefined && cancel !== null && cancel !== false) continue; // not a boolean: unclear, so no signal
    const status = s.status ?? s.stripe?.status;
    if (typeof status === "string" && DEAD.test(status)) continue;
    if (!renews) { renews = end; interval = intervalOf(s); }
  }
  return renews ? (interval ? { renews, interval } : { renews }) : null;
}

// Verification aid: one redacted line describing the shape of the body. Key names everywhere (arrays as []), values only for keys that
// look like dates/status/plan and only when the value is a boolean, a number, an ISO date or a short plain-word status. Never ids, emails, customers, cards, prices.
const WANT = /(end|until|start|renew|recurr|period|cancel|status|tier|plan|interval)/i;
const NEVER = /(email|customer|card|price|amount|token|secret|name|url)|(^|_)id$|[a-z]Id$/i;
const ISO = /^\d{4}-\d{2}-\d{2}([T ][\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/;
export function shapeLine(body) {
  const keys = new Set(), values = {};
  const walk = (v, path, depth) => {
    if (depth > 5) return;
    if (Array.isArray(v)) { v.slice(0, 5).forEach((x) => walk(x, `${path}[]`, depth + 1)); return; }
    if (!isObj(v)) return;
    for (const [k, x] of Object.entries(v).slice(0, 60)) {
      const p = path ? `${path}.${k}` : k;
      keys.add(p.slice(0, 80));
      if (isObj(x) || Array.isArray(x)) { walk(x, p, depth + 1); continue; }
      if (!WANT.test(k) || NEVER.test(k)) continue;
      const ok = typeof x === "boolean" || (typeof x === "number" && Number.isFinite(x)) || (typeof x === "string" && (ISO.test(x) || (x.length <= 40 && /^[A-Za-z_ .-]+$/.test(x))));
      if (ok) values[p.slice(0, 80)] = x;
    }
  };
  walk(body, "", 0);
  return `grok-subscription-shape: ${JSON.stringify({ keys: [...keys].slice(0, 80), values })}`;
}

async function ask(url, headers, fetchImpl) {
  try {
    const res = await fetchImpl(url, { headers, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return { failed: true, status: res.status };
    return { body: JSON.parse(await res.text()) };
  } catch { return { failed: true }; }
}

// In-memory cache per account id: {at, value}. A restart asks again; that is one request a day at most otherwise.
export function createSignals({ fetch: fetchImpl = (...a) => globalThis.fetch(...a), now = Date.now, log = (line) => console.log(line) } = {}) {
  const held = new Map();
  const fresh = (id) => { const h = held.get(id); return h && now() - h.at < h.ttl; };
  async function note(id, url, headers, parse, shape) {
    if (fresh(id)) return;
    const got = await ask(url, headers, fetchImpl);
    if (got.failed) { if (shape) try { log(`grok-subscription-shape: http ${got.status ?? "error"}`); } catch {}
      held.set(id, { at: now(), ttl: RETRY_MS, value: held.get(id)?.value ?? null }); return; }
    if (shape) try { log(shape(got.body)); } catch {}
    let value = null;
    try { value = parse(got.body); } catch { value = null; }
    held.set(id, { at: now(), ttl: SIGNAL_TTL_MS, value });
  }
  return {
    claude: (id, token) => note(id, "https://api.anthropic.com/api/oauth/profile", { Authorization: `Bearer ${token}`, "anthropic-beta": "oauth-2025-04-20", Accept: "application/json" }, parseProfile),
    grok: (id, token) => note(id, "https://grok.com/rest/subscriptions", { Authorization: `Bearer ${token}`, Accept: "application/json" }, parseSubscriptions, shapeLine),
    // {id: {date, source:"estimate", at} | {ends}} for renewals(); nothing else about a profile is kept.
    view: () => Object.fromEntries([...held].filter(([, h]) => h.value).map(([id, h]) => [id, h.value])),
    forget: (id) => held.delete(id),
  };
}

export const signals = createSignals();
