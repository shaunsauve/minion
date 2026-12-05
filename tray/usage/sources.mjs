// Where a plan's credential comes from. Secrets stay in this process.
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
const SERVICE = "iahp-plan";

export const PROVIDERS = [
  { id: "claude", name: "Claude" },
  { id: "grok", name: "Grok" },
  { id: "minimax", name: "MiniMax" },
  { id: "chatgpt", name: "ChatGPT" },
  { id: "gemini", name: "Gemini" },
];

function plansPath() {
  return path.join(os.homedir(), ".config", "iahp-usage", "plans.json");
}

export function readPlans() {
  try {
    const raw = JSON.parse(fs.readFileSync(plansPath(), "utf8"));
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

export function writePlan(id, source) {
  const dir = path.dirname(plansPath());
  fs.mkdirSync(dir, { recursive: true });
  const plans = readPlans();
  if (source) plans[id] = source;
  else delete plans[id];
  fs.writeFileSync(plansPath(), JSON.stringify(plans, null, 2) + "\n", { mode: 0o600 });
  return plans;
}

function keychainGet(service, account) {
  return exec("security", ["find-generic-password", "-s", service, "-a", account, "-w"])
    .then(({ stdout }) => stdout.trim())
    .catch(() => "");
}

// The secret goes to `security -i` on stdin, never into argv where `ps` would show it.
function keychainAdd(id, secret) {
  if (/["\r\n]/.test(secret)) return Promise.reject(new Error("unsupported character in key"));
  return new Promise((resolve, reject) => {
    const child = spawn("security", ["-i"], { stdio: ["pipe", "ignore", "ignore"] });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error("keychain refused"))));
    child.stdin.on("error", () => {});
    child.stdin.end(`add-generic-password -U -s ${SERVICE} -a ${id} -w "${secret}"\n`);
  });
}

export function saveKey(id, secret) {
  const trimmed = String(secret || "").trim();
  if (!trimmed) throw new Error("empty key");
  return keychainAdd(id, trimmed).then(() => writePlan(id, "keychain"));
}

export function forget(id) {
  return exec("security", ["delete-generic-password", "-s", SERVICE, "-a", id])
    .catch(() => {})
    .then(() => writePlan(id, null));
}

// Vendors store expiry as ms, seconds or ISO text. 0 means unknown, which is never "expired".
function expiryMs(value) {
  if (typeof value === "string" && value.trim() && !Number.isNaN(Number(value))) value = Number(value);
  if (typeof value === "number") return value > 0 ? (value < 1e11 ? value * 1000 : value) : 0;
  const parsed = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isNaN(parsed) ? 0 : parsed;
}

function isPast(value) {
  const ms = expiryMs(value);
  return ms > 0 && ms < Date.now();
}

async function claudeLocal() {
  const raw = await keychainGet("Claude Code-credentials", "user");
  if (!raw) return null;
  try {
    const oauth = JSON.parse(raw)?.claudeAiOauth;
    return oauth?.accessToken ? { token: oauth.accessToken, expired: isPast(oauth.expiresAt) } : null;
  } catch {
    return null;
  }
}

function grokLocal() {
  try {
    const bag = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".grok", "auth.json"), "utf8"));
    const rec = Object.values(bag).find((v) => v && typeof v === "object" && v.key);
    if (!rec?.key) return null;
    return { token: rec.key, expiresAt: rec.expires_at || "", expired: isPast(rec.expires_at) };
  } catch {
    return null;
  }
}

async function minimaxLocal() {
  const script = "/Users/user/src/dotfiles/bin/minimax-key";
  if (!fs.existsSync(script)) return null;
  try {
    const { stdout } = await exec(script, [], { timeout: 10000 });
    const token = stdout.trim();
    return token ? { token } : null;
  } catch {
    return null;
  }
}

function codexAuthPath() {
  return path.join(os.homedir(), ".codex", "auth.json");
}

function chatgptLocal() {
  try {
    const bag = JSON.parse(fs.readFileSync(codexAuthPath(), "utf8"));
    const token = bag?.tokens?.access_token;
    const accountId = bag?.tokens?.account_id;
    const refreshToken = bag?.tokens?.refresh_token;
    if (!token) return null;
    return { token, accountId: accountId || "", refreshToken: refreshToken || "", expired: isPast(jwtExpMs(token)) };
  } catch {
    return null;
  }
}

function jwtExpMs(token) {
  const parts = String(token).split(".");
  if (parts.length < 2) return 0;
  try {
    const pad = parts[1] + "=".repeat((4 - (parts[1].length % 4)) % 4);
    const payload = JSON.parse(Buffer.from(pad, "base64url").toString());
    return (Number(payload.exp) || 0) * 1000;
  } catch {
    return 0;
  }
}

function jwtClientId(token) {
  const parts = String(token).split(".");
  if (parts.length < 2) return "";
  try {
    const pad = parts[1] + "=".repeat((4 - (parts[1].length % 4)) % 4);
    const payload = JSON.parse(Buffer.from(pad, "base64url").toString());
    return typeof payload.client_id === "string" ? payload.client_id : "";
  } catch {
    return "";
  }
}

// Codex access tokens expire. Refresh and write the new tokens back, because
// OpenAI rotates the refresh token and dropping the new one logs Codex out.
export async function refreshChatgpt(cred) {
  if (!cred?.refreshToken) return { error: "ChatGPT login has no refresh token. Sign in with Codex." };
  const clientId = jwtClientId(cred.token) || "app_EMoamEEZ73f0CkXaXp7hrann";
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: clientId,
    refresh_token: cred.refreshToken,
  });
  const res = await fetch("https://auth.openai.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body,
  });
  const text = await res.text();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { parsed = null; }
  if (!res.ok || !parsed?.access_token) {
    return { error: "ChatGPT login expired. Sign in with Codex, then refresh." };
  }
  const file = codexAuthPath();
  const bag = JSON.parse(fs.readFileSync(file, "utf8"));
  bag.tokens = {
    ...bag.tokens,
    access_token: parsed.access_token,
    refresh_token: parsed.refresh_token || cred.refreshToken,
    id_token: parsed.id_token || bag.tokens.id_token,
  };
  bag.last_refresh = new Date().toISOString();
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(bag, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(tmp, file);
  return { token: parsed.access_token, accountId: cred.accountId || bag.tokens.account_id || "" };
}

export function chatgptExpired(cred) {
  const exp = jwtExpMs(cred?.token);
  return exp > 0 && exp < Date.now() + 60_000;
}

function geminiLocal() {
  try {
    const bag = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".gemini", "oauth_creds.json"), "utf8"));
    if (!bag?.access_token) return null;
    const expiry = Number(bag.expiry_date) || 0;
    return { token: bag.access_token, expired: expiry > 0 && expiry < Date.now() };
  } catch {
    return null;
  }
}

const LOCAL = {
  claude: claudeLocal,
  grok: grokLocal,
  minimax: minimaxLocal,
  chatgpt: chatgptLocal,
  gemini: geminiLocal,
};

export async function localStatus(id) {
  const cred = await LOCAL[id]();
  if (!cred) return "none";
  if (cred.expired) return "expired";
  return "ready";
}

// source is "local", "keychain", or missing. Missing prefers a local login.
export async function credential(id, source) {
  if (source === "keychain") {
    const token = await keychainGet(SERVICE, id);
    if (!token) return { error: "Saved key is missing. Paste it again." };
    return { token };
  }
  const cred = await LOCAL[id]();
  if (!cred) return { error: "No login on this Mac. Paste a key, or sign in with that CLI." };
  // ChatGPT is exempt: its fetcher refreshes an expired token itself (fetch-usage.mjs), so it must be reached.
  if (cred.expired && id !== "chatgpt") return { error: "Login on this Mac is expired. Sign in with that CLI, then refresh." };
  return cred;
}

const SIGN_IN = {
  claude: "Start `claude` and sign in.",
  chatgpt: "Run `codex login`.",
  grok: "Run `grok login`.",
  gemini: "Sign in with the Gemini CLI.",
  minimax: "Paste your MiniMax plan key below.",
};

const STATUS_WORD = { ready: "signed in", expired: "expired", none: "not signed in" };

// One row per agent for the settings pane. Words only: no token, key or expiry date leaves here.
export async function paneStatus() {
  const plans = readPlans();
  return Promise.all(
    PROVIDERS.map(async ({ id, name }) => {
      const status = plans[id] === "keychain" ? "key saved" : STATUS_WORD[await localStatus(id)];
      const live = status === "signed in" || status === "key saved";
      return { id, name, status, signIn: live ? "" : SIGN_IN[id] };
    }),
  );
}
