import { parseChatgpt, parseClaude, parseGemini, parseGrok, parseMinimax } from "./parse.mjs";
import { PROVIDERS, chatgptExpired, credential, localStatus, readPlans, refreshChatgpt } from "./sources.mjs";

// retry-after is seconds or an HTTP date; answer in milliseconds, or undefined.
function retryAfterMs(value) {
  if (value == null || value === "") return undefined;
  const text = String(value).trim();
  if (/^\d+(\.\d+)?$/.test(text)) return Math.round(Number(text) * 1000);
  const at = Date.parse(text);
  return Number.isNaN(at) ? undefined : Math.max(0, at - Date.now());
}

async function getJson(url, headers, init = {}) {
  const res = await fetch(url, { ...init, headers });
  const text = await res.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = null; }
  if (!res.ok) {
    const raw = body?.error?.message || body?.message || body?.detail || "";
    const msg = String(raw).startsWith("<") ? "" : String(raw).replace(/\s+/g, " ").slice(0, 160);
    const out = { error: `HTTP ${res.status}${msg ? ": " + msg : ""}` };
    const retryAfter = retryAfterMs(res.headers?.get?.("retry-after"));
    if (retryAfter !== undefined) out.retryAfter = retryAfter;
    return out;
  }
  return { body };
}

async function claude(cred) {
  const got = await getJson("https://api.anthropic.com/api/oauth/usage", {
    Authorization: `Bearer ${cred.token}`,
    "anthropic-beta": "oauth-2025-04-20",
    Accept: "application/json",
    "User-Agent": "claude-code/2.0.32",
  });
  if (got.error) return got;
  return parseClaude(got.body);
}

async function minimax(cred) {
  const headers = { Authorization: `Bearer ${cred.token}`, Accept: "application/json" };
  let got = await getJson("https://www.minimax.io/v1/token_plan/remains", headers);
  if (got.error) {
    const other = await getJson("https://www.minimax.io/v1/api/openplatform/coding_plan/remains", headers);
    if (!other.error) got = other;
    else if (other.retryAfter !== undefined) got = { ...got, retryAfter: Math.max(got.retryAfter ?? 0, other.retryAfter) };
  }
  if (got.error) return got;
  return parseMinimax(got.body);
}

async function chatgpt(cred) {
  let live = cred;
  if (chatgptExpired(cred)) {
    const refreshed = await refreshChatgpt(cred);
    if (refreshed.error) return refreshed;
    live = refreshed;
  }
  const headers = {
    Authorization: `Bearer ${live.token}`,
    Accept: "application/json",
    originator: "codex_cli_rs",
  };
  if (live.accountId) headers["ChatGPT-Account-ID"] = live.accountId;
  const got = await getJson("https://chatgpt.com/backend-api/wham/usage", headers);
  if (got.error) return got;
  return parseChatgpt(got.body);
}

async function grok(cred) {
  const got = await getJson("https://cli-chat-proxy.grok.com/v1/billing?format=credits", {
    Authorization: `Bearer ${cred.token}`,
    Accept: "application/json",
    "x-grok-client-version": "1.0.70",
  });
  if (got.error) return got;
  return parseGrok(got.body);
}

async function gemini(cred) {
  const got = await getJson("https://cloudcode-pa.googleapis.com/v1internal:retrieveUserQuota", {
    Authorization: `Bearer ${cred.token}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  }, { method: "POST", body: "{}" });
  if (got.error) return got;
  return parseGemini(got.body);
}

export const FETCHERS = { claude, grok, minimax, chatgpt, gemini };

export async function snapshot(opts = {}) {
  const plans = (opts.readPlans ?? readPlans)();
  const statusOf = opts.localStatus ?? localStatus;
  const credOf = opts.credential ?? credential;
  const fetchers = opts.fetchers ?? FETCHERS;
  const rows = [];
  for (const provider of PROVIDERS) {
    const source = plans[provider.id] || "local";
    const login = await statusOf(provider.id);
    if (source === "local" && login === "none" && !plans[provider.id]) {
      rows.push({ id: provider.id, name: provider.name, source: "none", login, ok: false, line: "Not registered." });
      continue;
    }
    const cred = await credOf(provider.id, source === "none" ? "local" : source);
    if (cred.error) {
      rows.push({ id: provider.id, name: provider.name, source, login, ok: false, line: cred.error });
      continue;
    }
    try {
      const usage = await fetchers[provider.id](cred);
      rows.push({ id: provider.id, name: provider.name, source, login, ok: Boolean(usage.ok), line: usage.line || usage.error || "No usage." });
    } catch (err) {
      rows.push({ id: provider.id, name: provider.name, source, login, ok: false, line: err.message || "Request failed." });
    }
  }
  return rows;
}
