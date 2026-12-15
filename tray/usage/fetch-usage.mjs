import { agyUsage } from "./agy.mjs";
import { combineGrok, parseChatgpt, parseClaude, parseGemini, parseGrok, parseGrokBot, parseMinimax } from "./parse.mjs";
import { signals } from "./signals.mjs";
import { credential, needsRenewal, readAccounts, refreshChatgpt, renewClaude, renewGrok } from "./sources.mjs";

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

// Renew first when the token is expired or within 60 s of it; a failed renewal is the row's error.
async function renewed(cred, account, renew) {
  return needsRenewal(cred) ? renew(account) : cred;
}

async function claude(cred, account) {
  const live = await renewed(cred, account, renewClaude);
  if (live.error) return live;
  const got = await getJson("https://api.anthropic.com/api/oauth/usage", {
    Authorization: `Bearer ${live.token}`,
    "anthropic-beta": "oauth-2025-04-20",
    Accept: "application/json",
    "User-Agent": "claude-code/2.0.32",
  });
  if (got.error) return got;
  await signals.claude(account.id, live.token).catch(() => {}); // E42: at most once a day, never fails the round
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

async function chatgpt(cred, account) {
  const live = await renewed(cred, account, refreshChatgpt);
  if (live.error) return live;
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

const BOT_URL = "wss://computer-hub.grok.com/v1/tools?role=bot_client";

// One short-lived socket: hello, ask bot.usage, take the answer, close. Never reconnects, never logs the token.
export function fetchGrokBot(token, { WebSocket: WS = globalThis.WebSocket, timeoutMs = 8000 } = {}) {
  return new Promise((resolve) => {
    let ws = null;
    let timer = null;
    let done = false;
    let asked = false;
    const finish = (out) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { ws?.close(); } catch { /* already closed */ }
      resolve(out);
    };
    try {
      if (!WS) throw new Error("no WebSocket");
      ws = new WS(BOT_URL, { headers: { Authorization: `Bearer ${token}` } });
    } catch {
      finish({ error: "Grok Bot unavailable" });
      return;
    }
    timer = setTimeout(() => finish({ error: "Grok Bot timed out" }), timeoutMs);
    ws.addEventListener("open", () => {
      try { ws.send(JSON.stringify({ protocol_version: "1.0.0", kind: "bot_client" })); } catch { finish({ error: "Grok Bot unavailable" }); }
    });
    ws.addEventListener("message", (ev) => {
      let msg = null;
      try { msg = JSON.parse(String(ev.data)); } catch { return; }
      if (msg?.id === 1) {
        finish(msg.error ? { error: "Grok Bot unavailable", why: `rpc ${msg.error.code ?? ""} ${String(msg.error.message ?? "").slice(0, 80)}`.trim() } : { result: msg.result ?? {} });
      } else if (!asked) {
        asked = true;
        try { ws.send(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "bot.usage", params: {} })); } catch { finish({ error: "Grok Bot unavailable" }); }
      }
    });
    ws.addEventListener("error", () => finish({ error: "Grok Bot unavailable" }));
    ws.addEventListener("close", (ev) => finish({ error: "Grok Bot unavailable", why: `closed ${ev?.code ?? ""} ${String(ev?.reason ?? "").slice(0, 80)}`.trim() }));
  });
}

// What bot.usage answered, logged only when it changes: keys, numbers, booleans and short labels. Never the token.
let botShapeSeen = "";
export function botShapeLine(bot) {
  if (bot?.error) return `grok-bot-shape: ${bot.error}${bot.why ? ` (${bot.why})` : ""}`;
  const out = {};
  for (const [k, v] of Object.entries(bot?.result ?? {}).slice(0, 40)) {
    if (/token|secret|key|email|id$/i.test(k)) { out[k] = "…"; continue; }
    const ok = typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v)) || (typeof v === "string" && v.length <= 40 && /^[\w .:+-]+$/.test(v));
    out[k] = ok ? v : typeof v;
  }
  return `grok-bot-shape: ${JSON.stringify(out)}`;
}

async function grok(cred, account) {
  const live = await renewed(cred, account, renewGrok);
  if (live.error) return live;
  const [got, bot] = await Promise.all([
    getJson("https://cli-chat-proxy.grok.com/v1/billing?format=credits", {
      Authorization: `Bearer ${live.token}`,
      Accept: "application/json",
      "x-grok-client-version": "1.0.70",
    }),
    fetchGrokBot(live.token),
  ]);
  await signals.grok(account.id, live.token).catch(() => {});
  try { const line = botShapeLine(bot); if (line !== botShapeSeen) { botShapeSeen = line; console.log(line); } } catch { /* logging only */ }
  const billing = got.error ? got : parseGrok(got.body);
  return combineGrok(billing, bot.error ? bot : parseGrokBot(bot.result));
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

// Antigravity is read through the official CLI, never a token (agy.mjs); the call is capped at one spawn per 5 minutes.
const antigravity = () => agyUsage();

export const FETCHERS = { claude, grok, minimax, chatgpt, gemini, antigravity };

// One row per account, in the order they were added. Only these five fields leave here.
export async function snapshot(opts = {}) {
  const accounts = (opts.readAccounts ?? readAccounts)();
  const credOf = opts.credential ?? credential;
  const fetchers = opts.fetchers ?? FETCHERS;
  const rows = [];
  for (const account of accounts) {
    const { id, provider, name } = account;
    const cred = await credOf(account);
    if (cred.error) {
      rows.push({ id, provider, name, ok: false, line: cred.error });
      continue;
    }
    try {
      const usage = await fetchers[provider](cred, account);
      rows.push({ id, provider, name, ok: Boolean(usage.ok), line: usage.line || usage.error || "No usage." });
    } catch (err) {
      rows.push({ id, provider, name, ok: false, line: err.message || "Request failed." });
    }
  }
  return rows;
}
