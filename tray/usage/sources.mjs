// Where an account's credential comes from. Secrets stay in this process.
// An account reads only its own home, the keychain item hashed from it, or iahp-plan (spec R1).
import { execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
const SERVICE = "iahp-plan";

export const PROVIDERS = [
  { id: "claude", name: "Claude", icon: "claude.svg" },
  { id: "grok", name: "Grok", icon: "grok.svg" },
  { id: "minimax", name: "MiniMax", icon: "minimax.svg" },
  { id: "chatgpt", name: "ChatGPT", icon: "chatgpt.svg" },
  { id: "gemini", name: "Gemini", icon: "gemini.svg" },
];

// Tests and live checks point this at a scratch folder; never swap HOME.
export function usageRoot() {
  return process.env.IAHP_USAGE_ROOT || path.join(os.homedir(), ".config", "iahp-usage");
}

const accountsPath = () => path.join(usageRoot(), "accounts.json");
const plansPath = () => path.join(usageRoot(), "plans.json");

export const homeOf = (account) => path.join(usageRoot(), "homes", account.id);

export function claudeService(home) {
  return "Claude Code-credentials-" + crypto.createHash("sha256").update(home).digest("hex").slice(0, 8);
}

function readPlans() {
  try {
    const raw = JSON.parse(fs.readFileSync(plansPath(), "utf8"));
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

function writeAccounts(accounts) {
  fs.mkdirSync(usageRoot(), { recursive: true });
  const file = accountsPath();
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify({ version: 2, accounts }, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(tmp, file);
}

const newId = () => crypto.randomBytes(4).toString("hex");

// plans.json "keychain" entries become accounts once; their secret stays where it is (spec Migration).
// plans.json is left untouched. Nothing is written unless an entry moved.
function migrate() {
  const plans = readPlans();
  const accounts = [];
  for (const p of PROVIDERS) {
    if (plans[p.id] !== "keychain") continue;
    accounts.push({ id: newId(), provider: p.id, name: p.name, added: new Date().toISOString(), keychainAccount: p.id });
  }
  if (accounts.length) writeAccounts(accounts);
  return accounts;
}

export function readAccounts() {
  let raw;
  try {
    raw = fs.readFileSync(accountsPath(), "utf8");
  } catch {
    return migrate();
  }
  try {
    const list = JSON.parse(raw)?.accounts;
    return Array.isArray(list) ? list.filter((a) => a?.id && PROVIDERS.some((p) => p.id === a.provider)) : [];
  } catch {
    return [];
  }
}

// R4: unique (case-insensitive), never empty.
function checkName(accounts, name, exceptId) {
  const trimmed = String(name ?? "").trim();
  if (!trimmed) throw new Error("A name cannot be empty.");
  if (accounts.some((a) => a.id !== exceptId && a.name.toLowerCase() === trimmed.toLowerCase())) {
    throw new Error(`There is already an account named ${trimmed}.`);
  }
  return trimmed;
}

function defaultName(accounts, provider) {
  const base = PROVIDERS.find((p) => p.id === provider).name;
  for (let n = 1; ; n++) {
    const name = `${base} ${n}`;
    if (!accounts.some((a) => a.name.toLowerCase() === name.toLowerCase())) return name;
  }
}

export function addAccount(provider, name) {
  if (!PROVIDERS.some((p) => p.id === provider)) throw new Error("Unknown provider.");
  const accounts = readAccounts();
  const chosen = name === undefined || name === null ? defaultName(accounts, provider) : checkName(accounts, name);
  // R3: random, and never derived from the provider or the name.
  let id = newId();
  while (accounts.some((a) => a.id === id)) id = newId();
  const account = { id, provider, name: chosen, added: new Date().toISOString() };
  fs.mkdirSync(homeOf(account), { recursive: true, mode: 0o700 });
  writeAccounts([...accounts, account]);
  return account;
}

export function renameAccount(id, name) {
  const accounts = readAccounts();
  const account = accounts.find((a) => a.id === id);
  if (!account) throw new Error("No such account.");
  account.name = checkName(accounts, name, id);
  writeAccounts(accounts);
  return account;
}

const secretName = (account) => account.keychainAccount || account.id;

// R7: only what minion-watch made: the record, the item hashed from its home, its plan key, and the home (to the Trash).
export async function removeAccount(id) {
  const accounts = readAccounts();
  const account = accounts.find((a) => a.id === id);
  if (!account) throw new Error("No such account.");
  writeAccounts(accounts.filter((a) => a.id !== id));
  if (account.provider === "claude") await keychain.del(claudeService(homeOf(account)), "");
  await keychain.del(SERVICE, secretName(account));
  const home = homeOf(account);
  if (fs.existsSync(home)) {
    const trash = process.env.IAHP_USAGE_TRASH || path.join(os.homedir(), ".Trash");
    fs.mkdirSync(trash, { recursive: true });
    const to = path.join(trash, `iahp-usage-${account.id}-${Date.now()}`);
    try {
      fs.renameSync(home, to);
    } catch {
      fs.cpSync(home, to, { recursive: true });
      fs.rmSync(home, { recursive: true, force: true });
    }
  }
}

// The keychain edge. Tests swap these methods; nothing else does.
export const keychain = {
  get(service, account) {
    return exec("security", ["find-generic-password", "-s", service, ...(account ? ["-a", account] : []), "-w"])
      .then(({ stdout }) => stdout.trim())
      .catch(() => "");
  },
  del(service, account) {
    return exec("security", ["delete-generic-password", "-s", service, ...(account ? ["-a", account] : [])]).catch(() => {});
  },
};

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

export function saveKey(accountId, secret) {
  const account = readAccounts().find((a) => a.id === accountId);
  if (!account) return Promise.reject(new Error("No such account."));
  const trimmed = String(secret || "").trim();
  if (!trimmed) return Promise.reject(new Error("empty key"));
  return keychainAdd(secretName(account), trimmed);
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

export async function claudeLocal() {
  const raw = await keychain.get("Claude Code-credentials", "user");
  if (!raw) return null;
  try {
    const oauth = JSON.parse(raw)?.claudeAiOauth;
    return oauth?.accessToken ? { token: oauth.accessToken, expired: isPast(oauth.expiresAt) } : null;
  } catch {
    return null;
  }
}

export function grokLocal() {
  try {
    const bag = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".grok", "auth.json"), "utf8"));
    const rec = Object.values(bag).find((v) => v && typeof v === "object" && v.key);
    if (!rec?.key) return null;
    return { token: rec.key, expiresAt: rec.expires_at || "", expired: isPast(rec.expires_at) };
  } catch {
    return null;
  }
}

export async function minimaxLocal() {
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

export function chatgptLocal() {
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
// It writes to cred.file, the account's own auth.json, never to the CLI's.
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
  const file = cred.file;
  if (!file) return { error: "ChatGPT login has no file to renew." };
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
  return { token: parsed.access_token, accountId: cred.accountId || bag.tokens.account_id || "", file };
}

export function chatgptExpired(cred) {
  const exp = jwtExpMs(cred?.token);
  return exp > 0 && exp < Date.now() + 60_000;
}

export function geminiLocal() {
  try {
    const bag = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".gemini", "oauth_creds.json"), "utf8"));
    if (!bag?.access_token) return null;
    const expiry = Number(bag.expiry_date) || 0;
    return { token: bag.access_token, expired: expiry > 0 && expiry < Date.now() };
  } catch {
    return null;
  }
}

// R1: an account's login lives in its own home, in the keychain item hashed from that home, or in iahp-plan.
// Nothing here reads a CLI's own login. A deps.keychain lets a test stand in for the keychain.
async function readLogin(account, deps = {}) {
  const kc = deps.keychain ?? keychain;
  const home = homeOf(account);
  const readJson = (...parts) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(home, ...parts), "utf8"));
    } catch {
      return null;
    }
  };
  switch (account.provider) {
    case "claude": {
      let oauth = null;
      const raw = await kc.get(claudeService(home), "");
      if (raw) {
        try { oauth = JSON.parse(raw)?.claudeAiOauth; } catch { oauth = null; }
      }
      oauth ??= readJson(".credentials.json")?.claudeAiOauth;
      return oauth?.accessToken ? { token: oauth.accessToken, expired: isPast(oauth.expiresAt) } : null;
    }
    case "grok": {
      const bag = readJson("auth.json");
      const rec = bag && Object.values(bag).find((v) => v && typeof v === "object" && v.key);
      return rec?.key ? { token: rec.key, expiresAt: rec.expires_at || "", expired: isPast(rec.expires_at) } : null;
    }
    case "chatgpt": {
      const bag = readJson("auth.json");
      const token = bag?.tokens?.access_token;
      if (!token) return null;
      return {
        token,
        accountId: bag.tokens.account_id || "",
        refreshToken: bag.tokens.refresh_token || "",
        file: path.join(home, "auth.json"),
        expired: isPast(jwtExpMs(token)),
      };
    }
    case "gemini": {
      const bag = readJson(".gemini", "oauth_creds.json");
      if (!bag?.access_token) return null;
      const expiry = Number(bag.expiry_date) || 0;
      return { token: bag.access_token, expired: expiry > 0 && expiry < Date.now() };
    }
    case "minimax": {
      const token = await kc.get(SERVICE, secretName(account));
      return token ? { token } : null;
    }
    default:
      return null;
  }
}

export async function accountStatus(account, deps) {
  const cred = await readLogin(account, deps);
  if (!cred) return "none";
  return cred.expired ? "expired" : "ready";
}

const NOT_SIGNED_IN = {
  minimax: "Not signed in. Paste your MiniMax plan key in the pane.",
};

export async function credential(account, deps) {
  const cred = await readLogin(account, deps);
  if (!cred) return { error: NOT_SIGNED_IN[account.provider] || "Not signed in." };
  // ChatGPT is exempt: its fetcher renews an expired token itself (fetch-usage.mjs), so it must be reached.
  if (cred.expired && account.provider !== "chatgpt") return { error: "Login expired." };
  return cred;
}

const SIGN_IN = {
  claude: "Sign in with Claude Code.",
  chatgpt: "Sign in with Codex.",
  grok: "Sign in with Grok.",
  gemini: "Sign in with the Gemini CLI.",
  minimax: "Paste your MiniMax plan key below.",
};

const STATUS_WORD = { ready: "signed in", expired: "expired", none: "not signed in" };

// One row per provider for the pane (E35.3 rewrites the pane to one row per account). It reports the
// provider's first account, in words only: no token, key or expiry date leaves here.
export async function paneStatus() {
  const accounts = readAccounts();
  return Promise.all(
    PROVIDERS.map(async ({ id, name }) => {
      const account = accounts.find((a) => a.provider === id);
      const word = account ? STATUS_WORD[await accountStatus(account)] : STATUS_WORD.none;
      const status = id === "minimax" && word === "signed in" ? "key saved" : word;
      const live = status === "signed in" || status === "key saved";
      return { id, name, status, signIn: live ? "" : SIGN_IN[id] };
    }),
  );
}
