// E35.2: renewal (docs/specs/minion-watch-accounts.md R6). Stub fetch, stub keychain, scratch usage root:
// no network, no real login, no real keychain write.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { snapshot } from "./fetch-usage.mjs";
import * as sources from "./sources.mjs";

const SCRATCH = "/private/tmp/claude-501/-Users-user-src-iahp/62953f6d-1813-493e-a2df-1f8d1c9cad62/scratchpad/e35-2";
const CLAUDE = { id: "c1c1c1c1", provider: "claude", name: "Claude 1" };
const GROK = { id: "9r9r9r9r", provider: "grok", name: "Grok 1" };
const GPT = { id: "g9g9g9g9", provider: "chatgpt", name: "ChatGPT 1" };
const jwt = (exp) => `h.${Buffer.from(JSON.stringify({ exp })).toString("base64url")}.s`;
const PAST = () => Date.now() - 60_000;

// One world per test: scratch root, stub keychain, stub fetch, spies on every fs and keychain write.
async function world(fn) {
  const root = fs.mkdtempSync(path.join(SCRATCH, "w-"));
  const was = { root: process.env.IAHP_USAGE_ROOT, fetch: globalThis.fetch, kc: { ...sources.keychain }, fs: {} };
  process.env.IAHP_USAGE_ROOT = root;
  const w = { root, store: new Map(), kcWrites: [], fsWrites: [], calls: [], tokenReply: null };
  sources.keychain.get = async (service) => w.store.get(service) ?? "";
  sources.keychain.set = async (service, json) => { w.kcWrites.push(service); w.store.set(service, json); };
  for (const name of ["writeFileSync", "renameSync", "mkdirSync", "appendFileSync", "copyFileSync"]) {
    was.fs[name] = fs[name];
    fs[name] = (...args) => { w.fsWrites.push(String(args[0])); return was.fs[name](...args); };
  }
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    const isToken = /oauth\/token|openid|\/token$/.test(u);
    w.calls.push({ url: u, auth: init.headers?.Authorization, body: init.body && String(init.body) });
    const reply = isToken ? w.tokenReply(u, init) : { status: 200, json: { ok: true } };
    return {
      ok: reply.status >= 200 && reply.status < 300,
      status: reply.status,
      headers: new Headers(),
      text: async () => (reply.raw ?? JSON.stringify(reply.json)),
    };
  };
  try { await fn(w); } finally {
    Object.assign(sources.keychain, was.kc);
    for (const [k, v] of Object.entries(was.fs)) fs[k] = v;
    globalThis.fetch = was.fetch;
    if (was.root === undefined) delete process.env.IAHP_USAGE_ROOT; else process.env.IAHP_USAGE_ROOT = was.root;
  }
}

const claudeBlob = (exp) => JSON.stringify({ claudeAiOauth: { accessToken: "old-a", refreshToken: "old-r", expiresAt: exp, scopes: ["user:profile"] } });
const rowOf = async (account) => (await snapshot({ readAccounts: () => [account] }))[0];
const tokenCalls = (w) => w.calls.filter((c) => /oauth\/token|\/token$/.test(c.url));

test("(a) an expired Claude account renews once, then fetches usage with the NEW token; both tokens written back", async () => {
  await world(async (w) => {
    const svc = sources.claudeService(sources.homeOf(CLAUDE));
    w.store.set(svc, claudeBlob(PAST()));
    w.tokenReply = () => ({ status: 200, json: { access_token: "new-a", refresh_token: "new-r", expires_in: 28800 } });
    await rowOf(CLAUDE);
    assert.equal(tokenCalls(w).length, 1);
    assert.match(tokenCalls(w)[0].body, /old-r/);
    const usage = w.calls.filter((c) => /oauth\/usage/.test(c.url));
    assert.equal(usage.length, 1);
    assert.equal(usage[0].auth, "Bearer new-a");
    const saved = JSON.parse(w.store.get(svc)).claudeAiOauth;
    assert.equal(saved.accessToken, "new-a");
    assert.equal(saved.refreshToken, "new-r");
    assert.deepEqual(saved.scopes, ["user:profile"]);
    assert.ok(saved.expiresAt > Date.now());
  });
});

test("(b) two concurrent fetches of one expired account make exactly one token call (R6)", async () => {
  await world(async (w) => {
    const svc = sources.claudeService(sources.homeOf(CLAUDE));
    w.store.set(svc, claudeBlob(PAST()));
    w.tokenReply = () => ({ status: 200, json: { access_token: "new-a", refresh_token: "new-r", expires_in: 28800 } });
    const rows = await Promise.all([rowOf(CLAUDE), rowOf(CLAUDE)]);
    assert.equal(tokenCalls(w).length, 1);
    assert.equal(w.calls.filter((c) => /oauth\/usage/.test(c.url) && c.auth === "Bearer new-a").length, 2);
    assert.equal(rows.length, 2);
  });
});

test("(c) a token endpoint 400 writes nothing and the row says Login expired. Run: <command>; other accounts go on", async () => {
  await world(async (w) => {
    const svc = sources.claudeService(sources.homeOf(CLAUDE));
    w.store.set(svc, claudeBlob(PAST()));
    w.tokenReply = () => ({ status: 400, json: { error: "invalid_grant" } });
    const home = sources.homeOf(CLAUDE);
    const rows = await snapshot({ readAccounts: () => [CLAUDE, { id: "mm", provider: "minimax", name: "MiniMax 1" }] });
    assert.equal(w.kcWrites.length, 0);
    assert.equal(w.fsWrites.length, 0);
    assert.equal(JSON.parse(w.store.get(svc)).claudeAiOauth.refreshToken, "old-r");
    assert.equal(rows[0].ok, false);
    assert.equal(rows[0].line, `Login expired. Run: CLAUDE_CONFIG_DIR='${home}' claude auth login`);
    assert.match(rows[1].line, /not signed in/i);
  });
});

test("(d) Grok and ChatGPT renew the same way, writing only their own auth.json", async () => {
  await world(async (w) => {
    const gh = sources.homeOf(GROK);
    fs.mkdirSync(gh, { recursive: true });
    fs.writeFileSync(path.join(gh, "auth.json"), JSON.stringify({ x: { key: "old-k", refresh_token: "old-r", expires_at: PAST(), oidc_issuer: "https://idp.example", oidc_client_id: "cid", email: "a@b" } }));
    const ph = sources.homeOf(GPT);
    fs.mkdirSync(ph, { recursive: true });
    fs.writeFileSync(path.join(ph, "auth.json"), JSON.stringify({ tokens: { access_token: jwt(Math.floor(Date.now() / 1000) - 60), refresh_token: "old-gr", account_id: "acc" } }));
    w.fsWrites.length = 0;
    w.tokenReply = (u) => (/openai/.test(u)
      ? { status: 200, json: { access_token: jwt(Math.floor(Date.now() / 1000) + 3600), refresh_token: "new-gr" } }
      : { status: 200, json: { access_token: "new-k", refresh_token: "new-r", expires_in: 3600 } });
    // discovery document
    const real = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      if (String(url) === "https://idp.example/.well-known/openid-configuration") {
        return { ok: true, status: 200, headers: new Headers(), text: async () => JSON.stringify({ token_endpoint: "https://idp.example/oauth/token" }) };
      }
      return real(url, init);
    };
    await snapshot({ readAccounts: () => [GROK, GPT] });
    const grokUsage = w.calls.find((c) => /grok\.com/.test(c.url));
    assert.equal(grokUsage.auth, "Bearer new-k");
    const gpt = w.calls.find((c) => /wham\/usage/.test(c.url));
    assert.match(gpt.auth, /^Bearer h\./);
    const g = Object.values(JSON.parse(fs.readFileSync(path.join(gh, "auth.json"), "utf8")))[0];
    assert.equal(g.key, "new-k");
    assert.equal(g.refresh_token, "new-r");
    assert.equal(g.email, "a@b");
    assert.equal(JSON.parse(fs.readFileSync(path.join(ph, "auth.json"), "utf8")).tokens.refresh_token, "new-gr");
  });
});

test("(e) every write lands under the account's own home or in its own hashed keychain service", async () => {
  await world(async (w) => {
    const svc = sources.claudeService(sources.homeOf(CLAUDE));
    w.store.set(svc, claudeBlob(PAST()));
    w.tokenReply = () => ({ status: 200, json: { access_token: "new-a", refresh_token: "new-r", expires_in: 28800 } });
    const fh = sources.homeOf({ id: "f1f1f1f1" });
    fs.mkdirSync(fh, { recursive: true });
    fs.writeFileSync(path.join(fh, ".credentials.json"), claudeBlob(PAST()));
    w.fsWrites.length = 0;
    await snapshot({ readAccounts: () => [CLAUDE, { id: "f1f1f1f1", provider: "claude", name: "File" }] });
    assert.ok(w.kcWrites.length >= 1);
    assert.ok(w.kcWrites.every((s) => s === svc || s === sources.claudeService(fh)));
    assert.ok(w.fsWrites.length >= 1, "the file-backed account was written");
    for (const p of w.fsWrites) assert.ok(p.startsWith(fh + path.sep), `${p} is outside the account's home`);
  });
});
