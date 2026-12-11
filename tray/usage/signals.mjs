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
  return date ? { date, source: "estimate" } : null;
}

// Grok subscriptions body (an object, an array, or {subscriptions:[...]}) -> {ends:"YYYY-MM-DD"} or null. Only cancelAtPeriodEnd === true counts.
export function parseSubscriptions(body) {
  const list = Array.isArray(body) ? body : isObj(body) ? (Array.isArray(body.subscriptions) ? body.subscriptions : [body]) : [];
  for (const s of list) {
    if (!isObj(s)) continue;
    const cancel = s.cancelAtPeriodEnd ?? s.stripe?.cancelAtPeriodEnd;
    if (cancel !== true) continue;
    const ends = dayOfInstant(s.billingPeriodEnd) ?? dayOfInstant(s.stripe?.currentPeriodEnd);
    if (ends) return { ends };
  }
  return null;
}

async function ask(url, headers, fetchImpl) {
  try {
    const res = await fetchImpl(url, { headers, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return { failed: true };
    return { body: JSON.parse(await res.text()) };
  } catch { return { failed: true }; }
}

// In-memory cache per account id: {at, value}. A restart asks again; that is one request a day at most otherwise.
export function createSignals({ fetch: fetchImpl = (...a) => globalThis.fetch(...a), now = Date.now } = {}) {
  const held = new Map();
  const fresh = (id) => { const h = held.get(id); return h && now() - h.at < h.ttl; };
  async function note(id, url, headers, parse) {
    if (fresh(id)) return;
    const got = await ask(url, headers, fetchImpl);
    if (got.failed) { held.set(id, { at: now(), ttl: RETRY_MS, value: held.get(id)?.value ?? null }); return; }
    let value = null;
    try { value = parse(got.body); } catch { value = null; }
    held.set(id, { at: now(), ttl: SIGNAL_TTL_MS, value });
  }
  return {
    claude: (id, token) => note(id, "https://api.anthropic.com/api/oauth/profile", { Authorization: `Bearer ${token}`, "anthropic-beta": "oauth-2025-04-20", Accept: "application/json" }, parseProfile),
    grok: (id, token) => note(id, "https://grok.com/rest/subscriptions", { Authorization: `Bearer ${token}`, Accept: "application/json" }, parseSubscriptions),
    // {id: {date, source:"estimate"} | {ends}} for renewals(); nothing else about a profile is kept.
    view: () => Object.fromEntries([...held].filter(([, h]) => h.value).map(([id, h]) => [id, h.value])),
    forget: (id) => held.delete(id),
  };
}

export const signals = createSignals();
