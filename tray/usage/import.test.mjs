// E35.4: import at first launch, on stub CLI folders. HOME is never swapped; no keychain, no CLI is run.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import * as sources from "./sources.mjs";

const put = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
};
const jwt = (claims) => "h." + Buffer.from(JSON.stringify(claims)).toString("base64url") + ".s";
const FUTURE = Date.now() + 3600_000;

function stub() {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "mw-imp-"));
  process.env.IAHP_USAGE_ROOT = path.join(scratch, "usage");
  const roots = {
    claudeDefault: path.join(scratch, ".claude.json"),
    claudeDomains: path.join(scratch, "domains"),
    codex: path.join(scratch, "codex"),
    grok: path.join(scratch, "grok"),
    gemini: path.join(scratch, "gemini"),
    minimaxKey: async () => "stub-minimax-key",
    home: scratch, // so "~" shortening is testable without swapping HOME
  };
  const acct = (u) => ({ oauthAccount: { accountUuid: u, organizationUuid: "o" } });
  put(roots.claudeDefault, acct("u-def"));
  put(path.join(roots.claudeDomains, "iahp-ce57e1ed", ".claude.json"), acct("u-max"));
  put(path.join(roots.claudeDomains, "iahp-ce57e1ed", ".credentials.json"), { claudeAiOauth: { accessToken: "SECRET", refreshToken: "SECRET2" } });
  put(path.join(roots.claudeDomains, "old-11111111", ".claude.json"), acct("u-old"));
  put(path.join(roots.codex, "auth.json"), { tokens: { access_token: jwt({ exp: Math.floor(FUTURE / 1000) }), refresh_token: "r", id_token: jwt({ "https://api.openai.com/auth": { chatgpt_user_id: "cu", chatgpt_account_id: "ca" } }) } });
  put(path.join(roots.grok, "auth.json"), { e: { key: "k", user_id: "gu", team_id: "gt", expires_at: new Date(FUTURE - 7200_000).toISOString() } });
  put(path.join(roots.gemini, "oauth_creds.json"), { access_token: "a", expiry_date: FUTURE, id_token: jwt({ sub: "s" }) });
  const status = [];
  const deps = {
    hasGemini: false,
    claudeStatus: async (dir) => {
      status.push(dir);
      return dir.includes("old-") ? { loggedIn: true, loginExpiresAt: new Date(FUTURE - 7200_000).toISOString() } : { loggedIn: true, loginExpiresAt: new Date(FUTURE).toISOString() };
    },
  };
  return { scratch, roots, deps, status };
}

test("offer: absent accounts.json lists the logins found, live ones ticked, gemini without a CLI disabled", async () => {
  const { roots, deps } = stub();
  const offer = await sources.importOffer(roots, deps);
  const by = (name) => offer.find((o) => o.name === name);
  assert.deepEqual(offer.map((o) => o.provider).sort(), ["chatgpt", "claude", "claude", "claude", "gemini", "grok", "minimax"]);
  assert.equal(by("Claude default").ticked, true);
  assert.equal(by("Claude iahp").live, true);
  assert.equal(by("Claude old").live, false);
  assert.equal(by("Claude old").ticked, false);
  assert.equal(by("ChatGPT").ticked, true);
  assert.equal(by("Grok").live, false); // expired two hours ago
  assert.equal(by("MiniMax").ticked, true);
  assert.equal(by("Gemini").enabled, false);
  assert.equal(by("Gemini").ticked, false);
  // E35.5: Source is where it was found, home shown as "~".
  assert.equal(by("Claude iahp").source, "~/domains/iahp-ce57e1ed");
  assert.equal(by("Claude default").source, "~/.claude");
  assert.equal(by("ChatGPT").source, "~/codex");
  assert.ok(offer.every((o) => typeof o.source === "string" && o.source.length > 0));
  // R9: words only.
  assert.doesNotMatch(JSON.stringify(offer), /SECRET|stub-minimax-key|u-max/);
});

test("import: a ticked Claude row makes one account in a NEW home and touches nothing of the CLI's", async () => {
  const { roots, deps, scratch } = stub();
  const dir = path.join(roots.claudeDomains, "iahp-ce57e1ed");
  const before = fs.readFileSync(path.join(dir, ".credentials.json"), "utf8");
  const reads = [];
  const real = fs.readFileSync;
  fs.readFileSync = (p, ...rest) => { reads.push(String(p)); return real(p, ...rest); };
  let made;
  try {
    const offer = await sources.importOffer(roots, deps);
    made = await sources.importLogins([offer.find((o) => o.name === "Claude iahp").id], roots, deps);
  } finally {
    fs.readFileSync = real;
  }
  assert.equal(made.length, 1);
  const accounts = sources.readAccounts();
  assert.equal(accounts.length, 1);
  assert.equal(accounts[0].name, "Claude iahp");
  assert.ok(sources.homeOf(accounts[0]).startsWith(path.join(scratch, "usage", "homes")));
  assert.equal(fs.readdirSync(sources.homeOf(accounts[0])).length, 0);
  assert.equal(reads.filter((p) => p.startsWith(dir) && !p.endsWith(".claude.json")).length, 0);
  assert.equal(real(path.join(dir, ".credentials.json"), "utf8"), before);
});

test("import: MiniMax copies its key through saveKey", async () => {
  const { roots, deps } = stub();
  const saved = [];
  const kc = sources.keychain;
  const realSet = kc.set;
  const offer = await sources.importOffer(roots, deps);
  const made = await sources.importLogins([offer.find((o) => o.provider === "minimax").id], roots, { ...deps, saveKey: async (id, key) => saved.push([id, key]) });
  assert.equal(made.length, 1);
  assert.deepEqual(saved, [[made[0].id, "stub-minimax-key"]]);
  assert.equal(kc.set, realSet);
});

test("skip writes an empty accounts.json and the offer is gone; nothing ticked creates nothing", async () => {
  const a = stub();
  assert.ok((await sources.importOffer(a.roots, a.deps)).length > 0);
  await sources.skipImport();
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(process.env.IAHP_USAGE_ROOT, "accounts.json"), "utf8")).accounts, []);
  assert.deepEqual(await sources.importOffer(a.roots, a.deps), []);

  const b = stub();
  await sources.importOffer(b.roots, b.deps);
  assert.deepEqual(await sources.importLogins([], b.roots, b.deps), []);
  assert.deepEqual(sources.readAccounts(), []);
  assert.ok(fs.existsSync(path.join(process.env.IAHP_USAGE_ROOT, "accounts.json")));
  assert.deepEqual(await sources.importOffer(b.roots, b.deps), []);
});

test("offer: two Claude dirs that share a label propose different names; the later one uses its folder name", async () => {
  const { roots, deps } = stub();
  const acct = (u) => ({ oauthAccount: { accountUuid: u, organizationUuid: "o" } });
  put(path.join(roots.claudeDomains, "wikinaut", ".claude.json"), acct("u-w1"));
  put(path.join(roots.claudeDomains, "wikinaut-8e4ea600", ".claude.json"), acct("u-w2"));
  const names = (await sources.importOffer(roots, deps)).filter((o) => o.provider === "claude").map((o) => o.name);
  assert.equal(new Set(names.map((n) => n.toLowerCase())).size, names.length);
  assert.ok(names.includes("Claude wikinaut"));
  assert.ok(names.includes("Claude wikinaut-8e4ea600"));
});
