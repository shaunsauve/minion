// Where an account's credential comes from. Secrets stay in this process.
// An account reads only its own home, the keychain item hashed from it, or minion-plan (spec R1).
import { execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { checkRenewal } from "./renewals.mjs";
import { usedRepos } from "../history/store.mjs";
import { AGY_SIGN_IN, agyDir, agyVersion } from "./agy.mjs";

const exec = promisify(execFile);
const SERVICE = "minion-plan";
const LEGACY_SERVICE = "iahp-plan"; // leftover MiniMax items until remove/re-auth

// icons/: claude and googlegemini (as gemini) from simple-icons@14.0.0 (CC0); grok from @lobehub/icons-static-svg@1.107.0 (MIT); minimax from the same @lobehub/icons-static-svg@1.107.0 (MIT); codex (for the chatgpt id) from the same @lobehub/icons-static-svg@1.107.0 (MIT). openai is no longer used.
export const PROVIDERS = [
  { id: "claude", name: "Claude", icon: "claude.svg" },
  { id: "grok", name: "Grok", icon: "grok.svg" },
  { id: "minimax", name: "MiniMax", icon: "minimax.svg" },
  { id: "chatgpt", name: "Codex", icon: "codex.svg" },
  { id: "gemini", name: "Gemini", icon: "gemini.svg" },
  // Antigravity: one account, the `agy` login on this Mac, read through `agy usage --json` (agy.mjs). No home of its own.
  { id: "antigravity", name: "Antigravity", icon: "antigravity.svg" },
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

// A refusal's text is safe for the pane (it names only what the operator typed); other errors are not.
const refusal = (message) => Object.assign(new Error(message), { refusal: true });

// R4: unique (case-insensitive), never empty.
function checkName(accounts, name, exceptId) {
  const trimmed = String(name ?? "").trim();
  if (!trimmed) throw refusal("A name cannot be empty.");
  if (accounts.some((a) => a.id !== exceptId && a.name.toLowerCase() === trimmed.toLowerCase())) {
    throw refusal(`There is already an account named ${trimmed}.`);
  }
  return trimmed;
}

export function defaultName(accounts, provider) {
  const base = PROVIDERS.find((p) => p.id === provider).name;
  for (let n = 1; ; n++) {
    const name = `${base} ${n}`;
    if (!accounts.some((a) => a.name.toLowerCase() === name.toLowerCase())) return name;
  }
}

export function addAccount(provider, name, importedFrom) {
  if (!PROVIDERS.some((p) => p.id === provider)) throw new Error("Unknown provider.");
  const accounts = readAccounts();
  const chosen = name === undefined || name === null ? defaultName(accounts, provider) : checkName(accounts, name);
  // R3: random, and never derived from the provider or the name.
  let id = newId();
  while (accounts.some((a) => a.id === id)) id = newId();
  const account = { id, provider, name: chosen, added: new Date().toISOString() };
  if (importedFrom) account.importedFrom = importedFrom; // E35.6: the offer row id; no secret, never sent to the page
  prepareHome(account);
  writeAccounts([...accounts, account]);
  return account;
}

// E42 R6 R7: the renewal entry is a field of the account record, checked here again whatever the page sent.
export function setRenewal(id, date, cycle) {
  const entry = checkRenewal(date, cycle);
  const accounts = readAccounts();
  const account = accounts.find((a) => a.id === id);
  if (!account) throw new Error("No such account.");
  account.renewal = entry;
  writeAccounts(accounts);
  return account;
}

export function clearRenewal(id) {
  const accounts = readAccounts();
  const account = accounts.find((a) => a.id === id);
  if (!account) throw new Error("No such account.");
  delete account.renewal;
  writeAccounts(accounts);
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

// What a home holds before any sign-in. ChatGPT's login must land in a file, not a keyring entry (spec R-table).
function prepareHome(account) {
  const home = homeOf(account);
  if (account.provider === "antigravity") return; // agy has no home variable: its login is the one in ~/.gemini/antigravity-cli
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  if (account.provider === "chatgpt") fs.writeFileSync(path.join(home, "config.toml"), 'cli_auth_credentials_store = "file"\n');
}

// R7 minus the record: the item hashed from the home, the plan key, and the home (to the Trash). Shared by
// remove and re-auth so the two cannot drift. Never reaches outside homes/<id> (R1).
async function clearAccount(account) {
  const home = homeOf(account);
  if (account.provider === "claude") await keychain.del(claudeService(home), "");
  const name = secretName(account);
  await keychain.del(SERVICE, name);
  await keychain.del(LEGACY_SERVICE, name);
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

export async function removeAccount(id) {
  const accounts = readAccounts();
  const account = accounts.find((a) => a.id === id);
  if (!account) throw new Error("No such account.");
  writeAccounts(accounts.filter((a) => a.id !== id));
  await clearAccount(account);
}

// E35.10: start one account over. The record (id, name, added, importedFrom) stays; its sign-in does not.
export async function reauthAccount(id) {
  const account = readAccounts().find((a) => a.id === id);
  if (!account) throw new Error("No such account.");
  await clearAccount(account);
  prepareHome(account);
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
  add(id, secret) {
    return keychainAdd(id, secret);
  },
  // Renewal write-back. The JSON goes in hex on `security -i` stdin: argv would show the token to `ps`,
  // and keychainAdd refuses the quotes JSON holds. -U updates the item the CLI made in place.
  set(service, json) {
    const acct = os.userInfo().username;
    const hex = Buffer.from(json, "utf8").toString("hex");
    return new Promise((resolve, reject) => {
      const child = spawn("security", ["-i"], { stdio: ["pipe", "ignore", "ignore"] });
      child.on("error", reject);
      child.on("close", (code) => (code === 0 ? resolve() : reject(new Error("keychain refused"))));
      child.stdin.on("error", () => {});
      child.stdin.end(`add-generic-password -U -s "${service}" -a "${acct}" -X ${hex}\n`);
    });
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

// MiniMax: live service first; leftover iahp-plan is copied, not deleted, until remove/re-auth.
async function planKey(kc, account) {
  const name = secretName(account);
  const live = await kc.get(SERVICE, name);
  if (live) return live;
  const legacy = await kc.get(LEGACY_SERVICE, name);
  if (!legacy) return "";
  try {
    if (typeof kc.add === "function") await kc.add(name, legacy);
  } catch {
    /* still return the found key */
  }
  return legacy;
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

// The MiniMax key comes from an optional executable the user supplies that prints the key on stdout:
// $MINION_MINIMAX_KEY_CMD if set, else ~/.minion/minimax-key. Absent means no local MiniMax key, not an error.
export function minimaxKeyScript() {
  return process.env.MINION_MINIMAX_KEY_CMD || path.join(os.homedir(), ".minion", "minimax-key");
}

export async function minimaxLocal() {
  const script = minimaxKeyScript();
  if (!fs.existsSync(script)) return null;
  try {
    const { stdout } = await exec(script, [], { timeout: 10000 });
    const token = stdout.trim();
    return token ? { token } : null;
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

// Renewal (spec R6). One in flight per account: a refresh token is single-use, so a second caller must
// wait for the first and use its result rather than send the old token again.
const renewing = new Map();

// How this home is signed in again, as data (E35.8): minion spawns it, never a shell string, and the only
// environment it adds is the account's own home (R1). `text` is the same command for the "Show command" fallback.
// Grok takes --oauth so it prints a URL instead of asking for a terminal; Gemini has no sign-in command.
export function signInSpec(account) {
  const home = homeOf(account);
  const mk = (envKey, cmd, args) => ({
    cmd,
    args,
    env: { [envKey]: home },
    text: `${envKey}='${home}' ${[cmd, ...args].join(" ")}`,
  });
  switch (account.provider) {
    case "claude": return mk("CLAUDE_CONFIG_DIR", "claude", ["auth", "login"]);
    case "chatgpt": return mk("CODEX_HOME", "codex", ["login"]);
    case "grok": return mk("GROK_HOME", "grok", ["login", "--oauth"]);
    default: return null;
  }
}

// What the row says when a login cannot be renewed: the one command that signs this home in again.
export function signInCommand(account) {
  if (account.provider === "antigravity") return "agy";
  if (account.provider === "gemini") return `GEMINI_CLI_HOME='${homeOf(account)}' gemini`;
  return signInSpec(account)?.text || "";
}

const loginExpired = (account) => ({ error: `Login expired. Run: ${signInCommand(account)}` });

// Within 60 s of expiry counts as expired, so a token never dies between the check and the usage call.
export function needsRenewal(cred) {
  return Boolean(cred) && (cred.expired || (cred.expiresMs > 0 && cred.expiresMs < Date.now() + 60_000));
}

// The in-flight call re-reads the login inside the lock, so a caller holding a stale credential read
// before another's renewal finished gets the renewed one and never sends the spent refresh token.
function renewOnce(account, renew) {
  const inflight = renewing.get(account.id);
  if (inflight) return inflight;
  const p = (async () => {
    try {
      const cred = await readLogin(account);
      if (!cred) return loginExpired(account);
      if (!needsRenewal(cred)) return cred;
      return (await renew(cred)) ?? loginExpired(account);
    } catch {
      return loginExpired(account);
    } finally {
      renewing.delete(account.id);
    }
  })();
  renewing.set(account.id, p);
  return p;
}

async function postToken(url, init) {
  const res = await fetch(url, { method: "POST", ...init });
  if (!res.ok) return null;
  try {
    const parsed = JSON.parse(await res.text());
    return parsed?.access_token ? parsed : null;
  } catch {
    return null;
  }
}

function writeJsonAtomic(file, value) {
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(tmp, file);
}

// Claude Code's public OAuth client id and the token endpoint. Both UNVERIFIED against the live service
// (community reverse-engineering, spec "How minion signs in"): a failure is the "Login expired" row.
const CLAUDE_CLIENT_ID = "9d1c250a-e61b-44d9-88ed-5944d1962f5e";
const CLAUDE_TOKEN_URL = "https://platform.claude.com/v1/oauth/token";

export function renewClaude(account) {
  return renewOnce(account, async (cred) => {
    if (!cred.refreshToken) return null;
    const got = await postToken(CLAUDE_TOKEN_URL, {
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ grant_type: "refresh_token", refresh_token: cred.refreshToken, client_id: CLAUDE_CLIENT_ID }),
    });
    if (!got) return null;
    const expiresMs = Date.now() + (Number(got.expires_in) || 28800) * 1000;
    const blob = {
      ...cred.blob,
      claudeAiOauth: { ...cred.blob.claudeAiOauth, accessToken: got.access_token, refreshToken: got.refresh_token || cred.refreshToken, expiresAt: expiresMs },
    };
    const home = homeOf(account);
    if (cred.source === "keychain") await keychain.set(claudeService(home), JSON.stringify(blob));
    else writeJsonAtomic(path.join(home, ".credentials.json"), blob);
    return { token: got.access_token, refreshToken: blob.claudeAiOauth.refreshToken, expiresMs, expired: false };
  });
}

// OIDC refresh at the token endpoint the entry's own oidc_issuer advertises. UNVERIFIED live.
export function renewGrok(account) {
  return renewOnce(account, async (cred) => {
    if (!cred.refreshToken || !cred.issuer || !cred.clientId) return null;
    const disc = await fetch(`${cred.issuer.replace(/\/$/, "")}/.well-known/openid-configuration`);
    if (!disc.ok) return null;
    const endpoint = JSON.parse(await disc.text())?.token_endpoint;
    if (typeof endpoint !== "string") return null;
    const got = await postToken(endpoint, {
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: cred.refreshToken, client_id: cred.clientId }),
    });
    if (!got) return null;
    const expiresMs = got.expires_in ? Date.now() + Number(got.expires_in) * 1000 : 0;
    const file = path.join(homeOf(account), "auth.json");
    const bag = JSON.parse(fs.readFileSync(file, "utf8"));
    const rec = bag[cred.entry];
    rec.key = got.access_token;
    rec.refresh_token = got.refresh_token || cred.refreshToken;
    if (expiresMs) rec.expires_at = new Date(expiresMs).toISOString();
    writeJsonAtomic(file, bag);
    return { token: got.access_token, refreshToken: rec.refresh_token, expiresMs, expired: false };
  });
}

// Codex rotates the refresh token, so dropping the new one logs the account out. Writes only the
// account's own <home>/auth.json, never the CLI's.
export function refreshChatgpt(account) {
  return renewOnce(account, async (cred) => {
    if (!cred.refreshToken) return null;
    const got = await postToken("https://auth.openai.com/oauth/token", {
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: jwtClientId(cred.token) || "app_EMoamEEZ73f0CkXaXp7hrann",
        refresh_token: cred.refreshToken,
      }),
    });
    if (!got) return null;
    const file = path.join(homeOf(account), "auth.json");
    const bag = JSON.parse(fs.readFileSync(file, "utf8"));
    bag.tokens = {
      ...bag.tokens,
      access_token: got.access_token,
      refresh_token: got.refresh_token || cred.refreshToken,
      id_token: got.id_token || bag.tokens.id_token,
    };
    bag.last_refresh = new Date().toISOString();
    writeJsonAtomic(file, bag);
    return { token: got.access_token, accountId: cred.accountId, refreshToken: bag.tokens.refresh_token, file, expired: false };
  });
}

// R1: an account's login lives in its own home, in the keychain item hashed from that home, or in minion-plan.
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
      let blob = null;
      let source = "keychain";
      const raw = await kc.get(claudeService(home), "");
      if (raw) {
        try { blob = JSON.parse(raw); } catch { blob = null; }
      }
      if (!blob?.claudeAiOauth) { blob = readJson(".credentials.json"); source = "file"; }
      const oauth = blob?.claudeAiOauth;
      return oauth?.accessToken
        ? { token: oauth.accessToken, refreshToken: oauth.refreshToken || "", expiresMs: expiryMs(oauth.expiresAt), expired: isPast(oauth.expiresAt), source, blob }
        : null;
    }
    case "grok": {
      const bag = readJson("auth.json");
      const entry = bag && Object.keys(bag).find((k) => bag[k] && typeof bag[k] === "object" && bag[k].key);
      const rec = entry && bag[entry];
      return rec
        ? { token: rec.key, expiresAt: rec.expires_at || "", expiresMs: expiryMs(rec.expires_at), expired: isPast(rec.expires_at), refreshToken: rec.refresh_token || "", issuer: rec.oidc_issuer || "", clientId: rec.oidc_client_id || "", entry }
        : null;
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
        expiresMs: jwtExpMs(token),
        expired: isPast(jwtExpMs(token)),
      };
    }
    case "gemini": {
      const bag = readJson(".gemini", "oauth_creds.json");
      if (!bag?.access_token) return null;
      const expiry = Number(bag.expiry_date) || 0;
      return { token: bag.access_token, expiresMs: expiryMs(expiry), expired: expiry > 0 && expiry < Date.now() };
    }
    case "antigravity":
      // The login is agy's own, in its folder; its token is never read here (usage comes from `agy usage --json`).
      return fs.existsSync(deps.agyDir ?? agyDir()) ? { token: "", expired: false } : null;
    case "minimax": {
      const token = await planKey(kc, account);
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
  antigravity: AGY_SIGN_IN,
};

export async function credential(account, deps) {
  const cred = await readLogin(account, deps);
  if (!cred) return { error: NOT_SIGNED_IN[account.provider] || "Not signed in." };
  // These three fetchers renew an expired token themselves (fetch-usage.mjs), so they must be reached.
  if (cred.expired && !["chatgpt", "claude", "grok"].includes(account.provider)) return { error: "Login expired." };
  return cred;
}

// E37: what the details card says about a login. Reads the credential in this process and returns a state word
// and a time only (glance spec R9); the token and the refresh token never leave.
export async function loginOf(account, deps) {
  const cred = await readLogin(account, deps);
  if (!cred) return { state: "expired", at: null };
  if (account.provider === "minimax") return { state: "key", at: null };
  const at = cred.expiresMs > 0 ? cred.expiresMs : null;
  if (cred.expired) return { state: "expired", at };
  if (cred.refreshToken) return { state: "renews", at };
  return at ? { state: "expires", at } : { state: "unknown", at: null };
}

// ---- Identity and the "same account as" label (E35.3, spec R2 and R8) ----
// Non-secret fields only: a uuid pair, a JWT claim, or a hash of a static key. Nothing here is sent anywhere.

const readJsonFile = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};

function jwtClaims(token) {
  const parts = String(token || "").split(".");
  if (parts.length < 2) return {};
  try {
    return JSON.parse(Buffer.from(parts[1], "base64url").toString());
  } catch {
    return {};
  }
}

const keyHash = (key) => crypto.createHash("sha256").update(key).digest("hex").slice(0, 16);

// Where each provider keeps its identity inside a folder (minion home or CLI dir).
// `file` is the identity file; the same shape serves both, so the two sides cannot disagree.
const IDENTITY_FILE = {
  claude: ".claude.json",
  chatgpt: "auth.json",
  grok: "auth.json",
  gemini: path.join(".gemini", "oauth_creds.json"),
};

// Identity key from one parsed file, per the spec's "Account identity" table. "" when absent.
export function identityFromFile(provider, bag) {
  if (!bag) return "";
  if (provider === "claude") {
    const o = bag.oauthAccount;
    if (o?.accountUuid) return `${o.accountUuid}/${o.organizationUuid || ""}`;
    // No account id in the file: the email and organisation name the same login. Hashed in groupId; never logged.
    return o?.emailAddress ? `mail:${String(o.emailAddress).trim().toLowerCase()}/${o.organizationUuid || ""}` : "";
  }
  if (provider === "chatgpt") {
    const claim = jwtClaims(bag.tokens?.id_token)["https://api.openai.com/auth"];
    return claim?.chatgpt_user_id ? `${claim.chatgpt_user_id}/${claim.chatgpt_account_id || ""}` : "";
  }
  if (provider === "grok") {
    const rec = Object.values(bag).find((v) => v && typeof v === "object" && v.key);
    return rec?.user_id ? `${rec.user_id}/${rec.team_id || ""}` : "";
  }
  if (provider === "gemini") {
    return jwtClaims(bag.id_token).sub || "";
  }
  return "";
}

// Identity of one minion account. "" means unknown (not signed in yet).
export async function identityOf(account, deps = {}) {
  if (account.provider === "minimax") {
    const key = await planKey(deps.keychain ?? keychain, account);
    return key ? keyHash(key) : "";
  }
  // Antigravity's identity cannot be read legitimately: the account is "the agy login", so its identity is that login's presence.
  if (account.provider === "antigravity") return fs.existsSync(deps.agyDir ?? agyDir()) ? "agy" : "";
  const file = IDENTITY_FILE[account.provider];
  return file ? identityFromFile(account.provider, readJsonFile(path.join(homeOf(account), file))) : "";
}

// Where the CLI logins live on this Mac. A parameter, so a test points it at a scratch folder.
export function defaultCliRoots() {
  const home = os.homedir();
  return {
    claudeDefault: path.join(home, ".claude.json"), // the default ~/.claude keeps its file beside it, not inside
    claudeDomains: path.join(home, ".claude-domains"),
    codex: path.join(home, ".codex"),
    grok: path.join(home, ".grok"),
    gemini: path.join(home, ".gemini"),
    antigravity: agyDir(home),
    agyVersion: () => agyVersion(),
    minimaxKey: async () => (await minimaxLocal())?.token || "",
  };
}

// "iahp-ce57e1ed" is shown as "iahp" (spec: the folder name without its 8-hex suffix).
const dirLabel = (dir) => dir.replace(/-[0-9a-f]{8}$/, "");

// Each CLI login on this Mac with its identity: [{ provider, label, identity }]. Identity only, no liveness.
export async function cliLogins(roots = defaultCliRoots()) {
  const out = [];
  // `source` is where the login was found, `~`-shortened: a path, never a token. roots.home lets a test pick the home.
  const home = roots.home || os.homedir();
  const tilde = (p) => (p === home || p.startsWith(home + path.sep) ? "~" + p.slice(home.length) : p);
  const add = (provider, label, identity, srcDir) => identity && out.push({ provider, label, identity, source: tilde(srcDir) });
  // `dir` is the CLI's config folder: the liveness check, and the join that tells a plugin which login folders are an account's
  // (main.mjs accountsForPlugins); it never crosses to a page.
  const add2 = (provider, label, identity, dir) => identity && out.push({ provider, label, identity, dir, source: tilde(dir) });
  add2("claude", "default", identityFromFile("claude", readJsonFile(roots.claudeDefault)), path.join(path.dirname(roots.claudeDefault), ".claude"));
  let dirs = [];
  try { dirs = fs.readdirSync(roots.claudeDomains).sort(); } catch { /* none */ }
  const realDir = (d) => { try { return fs.realpathSync(d); } catch { return d; } };
  const seenDirs = new Set([realDir(path.join(path.dirname(roots.claudeDefault), ".claude"))]);
  for (const dir of dirs) {
    // DEDUP-1: a config folder that is a link to one already listed is that folder, not a second login folder
    const rd = realDir(path.join(roots.claudeDomains, dir));
    if (seenDirs.has(rd)) continue;
    seenDirs.add(rd);
    add2("claude", dirLabel(dir), identityFromFile("claude", readJsonFile(path.join(roots.claudeDomains, dir, ".claude.json"))), path.join(roots.claudeDomains, dir));
  }
  add2("chatgpt", "codex", identityFromFile("chatgpt", readJsonFile(path.join(roots.codex, "auth.json"))), roots.codex);
  add2("grok", "grok", identityFromFile("grok", readJsonFile(path.join(roots.grok, "auth.json"))), roots.grok);
  add2("gemini", "gemini", identityFromFile("gemini", readJsonFile(path.join(roots.gemini, "oauth_creds.json"))), roots.gemini);
  // Antigravity: offered when agy is new enough to print its usage and its login folder exists. Identity is the login itself.
  try {
    if (roots.antigravity && fs.existsSync(roots.antigravity) && (await roots.agyVersion?.())?.ok) add2("antigravity", "antigravity", "agy", roots.antigravity);
  } catch { /* no agy, no offer */ }
  try {
    const key = await roots.minimaxKey?.();
    if (key) add("minimax", "minimax-key", keyHash(key), minimaxKeyScript());
  } catch { /* no script, no comparison */ }
  return out;
}

// R8: computed on every call, never stored. Map of account id -> label text ("" when none applies).
// CLI names are in backticks so the pane draws them as <code>; other accounts are plain names.
export async function sameAs(accounts, roots = defaultCliRoots(), deps = {}) {
  const detail = await sameAsDetail(accounts, roots, deps);
  return new Map([...detail].map(([id, d]) => [id, d.text]));
}

// Same as sameAs, but each value is { text, users }. text: "Used by `global`, `evo`, `x` +N more" (the repos and
// the global login that use the account), then "Same login as Claude X" (another minion account: a real duplicate), then the
// E35.6 clause. users: every user as { name, paths: [~-shortened] }, in the same order, for the name hovers and the "+N more" popover.
// minimax-key is a script that hands out a key, not a user of the account, so it never feeds the label.
const SHOWN = 3;
// One entry per display name (case-insensitive): a domain folder `webapp` and the repo `webapp` are one.
// Order: global, the name matching the account's last word, then the most recently used, then alphabetical.
const userOrder = (entries, accountName) => {
  const last = String(accountName).trim().split(/\s+/).pop().toLowerCase();
  const rank = (e) => (e.global ? 0 : e.name.toLowerCase() === last ? 1 : 2);
  return [...entries].sort((a, b) => rank(a) - rank(b) || (rank(a) === 2 ? b.last - a.last : 0) || a.name.localeCompare(b.name));
};
// The repos each account's tokens were charged to in the last 30 days: one history read for the whole pane.
// A failed read is the identity-only label, never an error.
const readUsed = (deps) => {
  try { return (deps.used ?? usedRepos)(); } catch { return new Map(); }
};
export async function sameAsDetail(accounts, roots = defaultCliRoots(), deps = {}) {
  const [logins, ids] = await Promise.all([cliLogins(roots), Promise.all(accounts.map((a) => identityOf(a, deps)))]);
  const used = readUsed(deps);
  const labels = new Map();
  accounts.forEach((account, i) => {
    const identity = ids[i];
    const others = identity ? accounts.filter((b, j) => j !== i && b.provider === account.provider && ids[j] === identity).map((b) => b.name) : [];
    const byName = new Map();
    const put = (name, patch) => {
      const key = name.toLowerCase();
      const cur = byName.get(key);
      const { path: p, ...rest } = patch;
      // paths: every place this name lives (a login folder and a repo can share a name), `~`-shortened, no duplicates.
      byName.set(key, { name, last: 0, global: false, ...cur, ...rest, paths: [...new Set([...(cur?.paths ?? []), ...(p ? [p] : [])])], last: Math.max(cur?.last ?? 0, patch.last ?? 0) });
    };
    // Login identity: the CLI config folders signed in as this account. minimax-key is a script, never a login.
    if (identity && account.provider !== "minimax") {
      const mine = logins.filter((l) => l.provider === account.provider && l.identity === identity);
      if (account.provider === "claude") {
        // Operator, 2026-12-11: "Don't count individual sessions, just repos, and global". A login folder in ~/.claude-domains is not a
        // user of its own: the repos it ran in are listed below. Only the default folder (~/.claude) stands for global.
        if (mine.some((l) => l.label === "default")) put("global", { global: true, path: "~/.claude" });
      } else if (mine.length) {
        // codex, grok and gemini each have one login: their global login. The popover says where it lives.
        put("global", { global: true, path: mine[0].source });
      }
    }
    // Real use: the repos whose AI sessions were charged to this account.
    for (const r of used.get(account.id) ?? []) {
      if (r.name.toLowerCase() === "global") continue;
      if (r.name === "~" || r.path === "~") { put("global", { global: true, last: r.last }); continue; } // AI sessions run in the home folder are global use, not a repo
      put(r.name, { last: r.last, ...(r.path ? { path: r.path } : {}) });
    }
    const ordered = userOrder([...byName.values()], account.name);
    const parts = [];
    let users = [];
    if (ordered.length) {
      const shown = ordered.slice(0, SHOWN).map((e) => `\`${e.name}\``);
      const more = ordered.length - SHOWN;
      parts.push(`Used by ${shown.join(", ")}${more > 0 ? ` +${more} more` : ""}`);
      // Every entry with its paths: the page puts them on each name's hover and in the "+N more" list. Words only (R9).
      users = ordered.map((e) => ({ name: e.name, paths: e.paths }));
    }
    if (others.length) parts.push(`Same login as ${others.join(", ")}`);
    // E35.6 (accounts spec, Import at first launch): signed in, but as someone other than the login it was imported from.
    const origin = identity && account.importedFrom && groupLogins(logins).find((g) => g.id === account.importedFrom);
    if (origin && origin.members[0].identity !== identity) parts.push(`signed in as a different account than \`${origin.members[0].label}\``);
    labels.set(account.id, { text: parts.join("; "), users });
  });
  return labels;
}

const STATUS_WORD = { ready: "signed in", expired: "expired", none: "not signed in" };

// One row per account for the pane. Words only (R9): the id, provider, name, status, sign-in line and
// label. The sign-in line holds the command in backticks; no token, key, email or expiry date is here.
export async function paneRows(roots, deps) {
  const accounts = readAccounts();
  const labels = await sameAsDetail(accounts, roots, deps);
  return Promise.all(
    accounts.map(async (account) => {
      const word = STATUS_WORD[await accountStatus(account, deps)];
      const isKey = account.provider === "minimax";
      const status = isKey && word === "signed in" ? "key saved" : word;
      const live = status === "signed in" || status === "key saved";
      const command = signInCommand(account);
      return {
        id: account.id,
        provider: account.provider,
        name: account.name,
        status,
        needsKey: isKey,
        signIn: live || isKey ? "" : account.provider === "antigravity" ? AGY_SIGN_IN : `Run \`${command}\` in a terminal.`,
        canSignIn: !live && !isKey && Boolean(signInSpec(account)),
        label: labels.get(account.id)?.text || "",
        labelUsers: labels.get(account.id)?.users || [],
      };
    }),
  );
}

// ---- Import at first launch (E35.4, spec R10 and R11) ----
// Liveness comes from the CLI's own status command or an expiry field, never a network call from here (R2).
// An import makes a NEW home for Claude, ChatGPT, Grok and Gemini and copies no token (R10); only the static
// MiniMax key is copied, through saveKey.

// importPending() governs only the wizard's auto-open (E35.6): the launch that finds accounts.json absent. The
// answer is fixed on first ask (per root), so a migration that writes the file mid-launch does not take the
// wizard away, and a finished import or skip does. The offer itself is available at any time.
const pending = new Map();
export function importPending() {
  const root = usageRoot();
  if (!pending.has(root)) pending.set(root, !fs.existsSync(accountsPath()));
  return pending.get(root);
}

// Reads only loggedIn and loginExpiresAt: the rest of the output carries the email. Never logged.
async function claudeStatus(dir) {
  let stdout = "";
  try {
    ({ stdout } = await exec("claude", ["auth", "status", "--json"], { env: { ...process.env, CLAUDE_CONFIG_DIR: dir }, timeout: 10000 }));
  } catch (e) {
    stdout = e?.stdout || ""; // a logged-out CLI exits nonzero but still prints its JSON
  }
  try {
    const parsed = JSON.parse(stdout);
    return { loggedIn: parsed.loggedIn, loginExpiresAt: parsed.loginExpiresAt };
  } catch {
    return { loggedIn: false };
  }
}

function onPath(command) {
  return String(process.env.PATH || "").split(path.delimiter).some((d) => {
    try { fs.accessSync(path.join(d, command), fs.constants.X_OK); return true; } catch { return false; }
  });
}

const isFuture = (value) => expiryMs(value) > Date.now();

// ChatGPT: `codex login status` hung past 20 s on this Mac, so it is not used. Live is an access token whose
// exp is in the future, or a refresh token present (the CLI renews it itself on its next run).
async function cliLiveness(login, roots, deps = {}) {
  switch (login.provider) {
    case "claude": {
      const st = await (deps.claudeStatus ?? claudeStatus)(login.dir);
      return st?.loggedIn === true && isFuture(st.loginExpiresAt);
    }
    case "chatgpt": {
      const t = readJsonFile(path.join(roots.codex, "auth.json"))?.tokens;
      return Boolean(t) && (isFuture(jwtExpMs(t.access_token)) || Boolean(t.refresh_token));
    }
    case "grok": {
      const bag = readJsonFile(path.join(roots.grok, "auth.json"));
      const rec = bag && Object.values(bag).find((v) => v && typeof v === "object" && v.key);
      return Boolean(rec) && isFuture(rec.expires_at);
    }
    case "gemini":
      return isFuture(readJsonFile(path.join(roots.gemini, "oauth_creds.json"))?.expiry_date);
    default:
      return true; // MiniMax: a key does not expire
  }
}

async function pooled(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
  }));
  return out;
}

const providerName = (id) => PROVIDERS.find((p) => p.id === id).name;

// One Import row per distinct account, not per folder (operator, 2026-12-06): logins of one provider with the same
// identity are one group. A login with no identity stays a group of its own. Pure, so it is tested on its own.
// The id is "<provider>:<12 hex of a hash>": the raw identity never leaves this file (R2, R9).
const groupId = (l) => `${l.provider}:${crypto.createHash("sha256").update(l.identity ? `id\0${l.identity}` : `dir\0${l.dir || l.label}`).digest("hex").slice(0, 12)}`;
export function groupLogins(logins) {
  const groups = new Map();
  logins.forEach((l, index) => {
    const id = groupId(l);
    if (!groups.has(id)) groups.set(id, { id, provider: l.provider, members: [] });
    groups.get(id).members.push({ ...l, index });
  });
  for (const g of groups.values()) g.members.sort((x, y) => (x.source < y.source ? -1 : x.source > y.source ? 1 : 0));
  return [...groups.values()]; // in order of first appearance
}

// Rows for the Import list: words only (R9). `id` is the group id, enough to find the account again.
export async function importOffer(roots = defaultCliRoots(), deps = {}) {
  const logins = await cliLogins(roots);
  const lives = await pooled(logins, 4, (l) => cliLiveness(l, roots, deps).catch(() => false));
  const hasGemini = deps.hasGemini ?? onPath("gemini");
  const imported = new Set(readAccounts().map((a) => a.importedFrom).filter(Boolean));
  const taken = new Set(); // R4: two rows may not propose one name (case-insensitive); the later one uses its folder name
  return groupLogins(logins).map((g) => {
    const first = g.members[0];
    const noCli = g.provider === "gemini" && !hasGemini;
    const live = g.members.some((m) => lives[m.index]); // live if any folder in the group is live
    let name = g.provider === "claude" ? `Claude ${first.label}` : providerName(g.provider);
    if (taken.has(name.toLowerCase()) && g.provider === "claude" && first.dir) name = `Claude ${path.basename(first.dir)}`;
    taken.add(name.toLowerCase());
    const added = imported.has(g.id);
    return {
      id: g.id,
      provider: g.provider,
      name,
      source: g.members.length > 1 ? `${first.source} +${g.members.length - 1} more` : first.source,
      folder: first.source, // the folder alone and "+N more" alone, so the page can truncate only the folder (E35.6)
      more: g.members.length > 1 ? `+${g.members.length - 1} more` : "",
      sources: g.members.map((m) => m.source), // every folder, `~`-shortened, for the hover (a path, never a token)
      live,
      ticked: live && !noCli && !added,
      enabled: !noCli && !added,
      added, // an account was made from this row and still exists (E35.6)
      note: noCli ? "No gemini command on this Mac, so it cannot sign in." : "",
    };
  });
}

// An empty file is the "already asked" mark. Anything migrated is kept.
export async function skipImport() {
  writeAccounts(readAccounts());
  pending.set(usageRoot(), false);
}

// Exactly one account per ticked row (R11); nothing ticked creates nothing. A row already imported is skipped.
export async function importLogins(tickedIds, roots = defaultCliRoots(), deps = {}) {
  const offer = await importOffer(roots, deps);
  const made = [];
  try {
    for (const id of new Set(tickedIds)) {
      const row = offer.find((o) => o.id === id);
      if (!row?.enabled) continue;
      let account;
      try {
        account = addAccount(row.provider, row.name, row.id);
      } catch (e) {
        if (!e.refusal) throw e;
        account = addAccount(row.provider, undefined, row.id); // R4 refused the proposed name: take the default
      }
      made.push(account);
      if (row.provider === "minimax") {
        const key = await roots.minimaxKey?.();
        try {
          await (deps.saveKey ?? saveKey)(account.id, key);
        } catch (e) {
          await removeAccount(account.id); // no empty MiniMax row that can never sign in
          made.pop();
          throw e;
        }
      }
    }
  } catch (e) {
    if (e && typeof e === "object") e.made = [...made]; // so the wizard still knows which accounts exist
    throw e;
  } finally {
    writeAccounts(readAccounts());
    pending.set(usageRoot(), false); // the wizard has done its one auto-open
  }
  return made;
}
