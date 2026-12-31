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
  assert.deepEqual(offer.map((o) => o.provider).sort(), ["chatgpt", "claude", "claude", "gemini", "grok", "minimax"]);
  assert.equal(by("Claude default").ticked, true);
  assert.equal(by("Claude iahp").live, true);
  assert.equal(by("Claude old"), undefined); // signed out: the snapshot is not an account
  assert.equal(by("Codex").ticked, true);
  assert.equal(by("Grok").live, false); // expired two hours ago
  assert.equal(by("MiniMax").ticked, true);
  assert.equal(by("Gemini").enabled, false);
  assert.equal(by("Gemini").ticked, false);
  // E35.5: Source is where it was found, home shown as "~".
  assert.equal(by("Claude iahp").source, "~/domains/iahp-ce57e1ed");
  assert.equal(by("Claude default").source, "~/.claude");
  assert.equal(by("Codex").source, "~/codex");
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
  assert.equal(sources.importPending(), false);
  assert.ok((await sources.importOffer(a.roots, a.deps)).length > 0); // E35.6: the offer outlives the first launch

  const b = stub();
  await sources.importOffer(b.roots, b.deps);
  assert.deepEqual(await sources.importLogins([], b.roots, b.deps), []);
  assert.deepEqual(sources.readAccounts(), []);
  assert.ok(fs.existsSync(path.join(process.env.IAHP_USAGE_ROOT, "accounts.json")));
  assert.equal(sources.importPending(), false);
});

test("offer: two Claude dirs that share a label propose different names; the later one uses its folder name", async () => {
  const { roots, deps } = stub();
  const acct = (u) => ({ oauthAccount: { accountUuid: u, organizationUuid: "o" } });
  put(path.join(roots.claudeDomains, "webapp", ".claude.json"), acct("u-w1"));
  put(path.join(roots.claudeDomains, "webapp-8e4ea600", ".claude.json"), acct("u-w2"));
  const names = (await sources.importOffer(roots, deps)).filter((o) => o.provider === "claude").map((o) => o.name);
  assert.equal(new Set(names.map((n) => n.toLowerCase())).size, names.length);
  assert.ok(names.includes("Claude webapp"));
  assert.ok(names.includes("Claude webapp-8e4ea600"));
});

test("E35.6 (i): importLogins writes importedFrom, the offer row id, on each new account", async () => {
  const { roots, deps } = stub();
  const offer = await sources.importOffer(roots, deps);
  const ids = offer.filter((o) => ["Claude iahp", "Codex"].includes(o.name)).map((o) => o.id);
  await sources.importLogins(ids, roots, deps);
  const accounts = sources.readAccounts();
  assert.deepEqual(accounts.map((a) => a.importedFrom).sort(), [...ids].sort());
  const raw = JSON.parse(fs.readFileSync(path.join(process.env.IAHP_USAGE_ROOT, "accounts.json"), "utf8")).accounts;
  assert.deepEqual(raw.map((a) => a.importedFrom).sort(), [...ids].sort());
  // an account made by hand has none
  assert.equal("importedFrom" in sources.addAccount("grok", "By hand"), false);
});

test("E35.6 (ii): after the first launch importOffer still returns rows; an imported one reads added and is not enabled", async () => {
  const { roots, deps } = stub();
  const first = await sources.importOffer(roots, deps);
  const id = first.find((o) => o.name === "Claude iahp").id;
  assert.ok(first.every((o) => o.added === false));
  await sources.importLogins([id], roots, deps);
  assert.equal(sources.importPending(), false);
  const again = await sources.importOffer(roots, deps);
  assert.equal(again.length, first.length);
  const row = again.find((o) => o.id === id);
  assert.equal(row.added, true);
  assert.equal(row.enabled, false);
  assert.equal(row.ticked, false);
  assert.equal(again.filter((o) => o.added).length, 1);
  // R9: the page gets the flag, never the field's value as a separate key
  assert.ok(!("importedFrom" in row));
  // and a second import of the same row makes nothing
  assert.deepEqual(await sources.importLogins([id], roots, deps), []);
  assert.equal(sources.readAccounts().length, 1);
});

test("E35.6 (iii): removing that account makes the row enabled again", async () => {
  const { roots, deps, scratch } = stub();
  process.env.IAHP_USAGE_TRASH = path.join(scratch, "trash");
  const id = (await sources.importOffer(roots, deps)).find((o) => o.name === "Claude iahp").id;
  const [account] = await sources.importLogins([id], roots, deps);
  const real = sources.keychain.del;
  sources.keychain.del = async () => {};
  try {
    await sources.removeAccount(account.id);
  } finally {
    sources.keychain.del = real;
    delete process.env.IAHP_USAGE_TRASH;
  }
  const row = (await sources.importOffer(roots, deps)).find((o) => o.id === id);
  assert.equal(row.added, false);
  assert.equal(row.enabled, true);
  assert.equal(row.ticked, true);
});

test("E35.6 (iv): importPending() is false after Skip, yet importOffer still returns rows", async () => {
  const { roots, deps } = stub();
  assert.equal(sources.importPending(), true);
  await sources.skipImport();
  assert.equal(sources.importPending(), false);
  const offer = await sources.importOffer(roots, deps);
  assert.ok(offer.length > 0);
  assert.ok(offer.every((o) => o.added === false));
  const made = await sources.importLogins([offer.find((o) => o.name === "Claude iahp").id], roots, deps);
  assert.equal(made.length, 1);
});

// Operator, 2026-12-06: one Import row per distinct account, not per folder.
function groupStub() {
  const a = stub();
  const acct = (u) => ({ oauthAccount: { accountUuid: u, organizationUuid: "o" } });
  for (const d of ["atlas-3f2a91c0", "atlas-team-9b04e7d2", "lab-2a9fe470"]) put(path.join(a.roots.claudeDomains, d, ".claude.json"), acct("u-one")); // 3 dirs, one account
  for (const d of ["web-c7d21e95", "web-0e6f4ab8"]) put(path.join(a.roots.claudeDomains, d, ".claude.json"), acct("u-two")); // 2 dirs, another
  return a;
}

test("E35.6 groups: 3 dirs of one account and 2 of another make 2 rows, with +2 more / +1 more", async () => {
  const { roots, deps } = groupStub();
  const offer = await sources.importOffer(roots, deps);
  const claude = offer.filter((o) => o.provider === "claude");
  assert.equal(claude.length, 4); // default, iahp, and the two groups; the expired folder is not a row
  const one = claude.find((o) => o.name === "Claude atlas");
  const two = claude.find((o) => o.name === "Claude web-0e6f4ab8" || o.name === "Claude web");
  assert.equal(one.source, "~/domains/atlas-3f2a91c0 +2 more");
  assert.deepEqual(one.sources, ["~/domains/atlas-3f2a91c0", "~/domains/atlas-team-9b04e7d2", "~/domains/lab-2a9fe470"]);
  assert.equal(two.source, "~/domains/web-0e6f4ab8 +1 more");
  assert.equal(two.name, "Claude web"); // first folder (sorted) is web-0e6f4ab8; its label drops the 8-hex suffix
  assert.deepEqual(claude.filter((o) => !o.source.includes("more")).map((o) => o.sources.length), [1, 1]);
  // R9: the id is a hash, never the identity; no duplicate fields remain
  assert.match(one.id, /^claude:[0-9a-f]{12}$/);
  assert.doesNotMatch(JSON.stringify(offer), /u-one|u-two|u-max|SECRET/);
  assert.ok(offer.every((o) => !("dup" in o) && !("sameAs" in o)));
});

test("E35.6 groups: the group is live when any folder in it is live, expired when none is", async () => {
  const { roots, deps } = stub();
  const acct = (u) => ({ oauthAccount: { accountUuid: u, organizationUuid: "o" } });
  put(path.join(roots.claudeDomains, "mix-aaaaaaaa", ".claude.json"), acct("u-mix"));
  put(path.join(roots.claudeDomains, "old-22222222", ".claude.json"), acct("u-mix")); // "old-" dirs report expired in the stub
  put(path.join(roots.claudeDomains, "gone-33333333", ".claude.json"), acct("u-gone"));
  put(path.join(roots.claudeDomains, "old-44444444", ".claude.json"), acct("u-gone"));
  const offer = await sources.importOffer(roots, deps);
  assert.equal(offer.find((o) => o.name === "Claude mix").live, true);
  assert.equal(offer.find((o) => o.name === "Claude mix").ticked, true);
  const gone = offer.find((o) => o.name === "Claude gone");
  assert.equal(gone.live, true); // gone-33333333 is live; the all-expired identity is not a row
  assert.equal(offer.find((o) => o.name === "Claude old"), undefined);
  put(path.join(roots.claudeDomains, "old-55555555", ".claude.json"), acct("u-old")); // joins the stub's old group
  const again = await sources.importOffer(roots, deps);
  assert.equal(again.find((o) => o.name === "Claude old"), undefined);
});

test("import: two folders signed in as one account are one row, and a logged-out snapshot is not", async () => {
  const { roots, deps } = stub();
  const acct = (u, org) => ({ oauthAccount: { accountUuid: u, organizationUuid: org } });
  put(path.join(roots.claudeDomains, "dotfiles-07b05592", ".claude.json"), acct("u-other", "org-max"));
  put(path.join(roots.claudeDomains, "same-aaaaaaaa", ".claude.json"), acct("u-stale", "org-other"));
  deps.claudeStatus = async (dir) => {
    if (dir.includes("dotfiles-") || dir.includes("old-")) return { loggedIn: false };
    if (dir.endsWith(`${path.sep}.claude`) || dir.includes("same-")) return { loggedIn: true, email: "A@x.test", orgId: "org-live" };
    return { loggedIn: true, loginExpiresAt: new Date(FUTURE).toISOString() };
  };
  const offer = await sources.importOffer(roots, deps);
  const claude = offer.filter((o) => o.provider === "claude");
  assert.equal(claude.some((o) => /dotfiles|old/.test(o.name)), false);
  const joined = claude.filter((o) => o.sources.some((s) => s.endsWith("/.claude") || s.includes("same-")));
  assert.equal(joined.length, 1);
  assert.equal(joined[0].ticked, true);
  assert.equal(joined[0].sources.filter((s) => s.endsWith("/.claude") || s.includes("same-")).length, 2);
  assert.doesNotMatch(JSON.stringify(offer), /A@x\.test|a@x\.test|org-live|u-other|u-stale/);
});

test("E35.6 groups: a login with no identity is a group of its own", () => {
  const mk = (label, identity) => ({ provider: "claude", label, identity, dir: "/h/" + label, source: "~/" + label });
  const groups = sources.groupLogins([mk("a", "x"), mk("b", ""), mk("c", ""), mk("d", "x")]);
  assert.deepEqual(groups.map((g) => g.members.map((m) => m.label)), [["a", "d"], ["b"], ["c"]]);
  assert.equal(new Set(groups.map((g) => g.id)).size, 3);
});

test("E35.6 groups: importing a group makes exactly one account, and the row then reads added", async () => {
  const { roots, deps } = groupStub();
  const one = (await sources.importOffer(roots, deps)).find((o) => o.name === "Claude atlas");
  const made = await sources.importLogins([one.id], roots, deps);
  assert.equal(made.length, 1);
  assert.equal(made[0].importedFrom, one.id);
  assert.equal(sources.readAccounts().length, 1);
  assert.equal(fs.readdirSync(sources.homeOf(made[0])).length, 0); // a new home; no token copied (R10)
  const row = (await sources.importOffer(roots, deps)).find((o) => o.id === one.id);
  assert.equal(row.added, true);
  assert.equal(row.enabled, false);
  assert.equal(row.ticked, false);
  assert.deepEqual(await sources.importLogins([one.id], roots, deps), []);
});

test("E35.6: an imported account that signs in as someone else is labelled so; one that signs in as the same account is not", async () => {
  const { roots, deps } = groupStub();
  const one = (await sources.importOffer(roots, deps)).find((o) => o.name === "Claude atlas");
  const [account] = await sources.importLogins([one.id], roots, deps);
  const acct = (u) => ({ oauthAccount: { accountUuid: u, organizationUuid: "o" } });
  put(path.join(sources.homeOf(account), ".claude.json"), acct("u-other"));
  assert.equal((await sources.sameAs(sources.readAccounts(), roots)).get(account.id), "signed in as a different account than `atlas`");
  put(path.join(sources.homeOf(account), ".claude.json"), acct("u-one"));
  const same = (await sources.sameAs(sources.readAccounts(), roots)).get(account.id);
  assert.equal(same, ""); // same account: no "different account" clause, and login folders are not users
});

test("E35.6: a failed import reports which accounts it had made", async () => {
  const { roots, deps, scratch } = stub();
  process.env.IAHP_USAGE_TRASH = path.join(scratch, "trash");
  const realDel = sources.keychain.del;
  sources.keychain.del = async () => {}; // the failed MiniMax account is removed again; no real keychain call
  try {
    const offer = await sources.importOffer(roots, deps);
    const ids = [offer.find((o) => o.name === "Claude iahp").id, offer.find((o) => o.provider === "minimax").id];
    await assert.rejects(
      sources.importLogins(ids, roots, { ...deps, saveKey: async () => { throw new Error("keychain refused"); } }),
      (e) => Array.isArray(e.made) && e.made.length === 1 && e.made[0].importedFrom === ids[0],
    );
  } finally {
    sources.keychain.del = realDel;
    delete process.env.IAHP_USAGE_TRASH;
  }
});

test("DEDUP-1: a config folder that is a link to one already listed is not a second login folder", async () => {
  const { roots } = stub();
  fs.symlinkSync(path.join(roots.claudeDomains, "iahp-ce57e1ed"), path.join(roots.claudeDomains, "zz-alias"));
  const logins = await sources.cliLogins(roots);
  assert.equal(logins.filter((l) => l.provider === "claude").length, 3, "default, iahp and old; the alias is iahp");
});

test("import: Claude folders with no account id are grouped by email and organisation; other emails stay apart", () => {
  const f = (email, org) => sources.identityFromFile("claude", { oauthAccount: { emailAddress: email, organizationUuid: org } });
  assert.equal(f("A@x.test", "o1"), f("a@x.test", "o1"));
  assert.notEqual(f("a@x.test", "o1"), f("b@x.test", "o1"));
  assert.notEqual(f("a@x.test", "o1"), f("a@x.test", "o2"));
  assert.equal(f("", "o1"), "");
  const l = (dir, email, org) => ({ provider: "claude", label: dir, dir, source: dir, identity: f(email, org) });
  const groups = sources.groupLogins([l("a", "a@x.test", "o1"), l("b", "A@x.test", "o1"), l("c", "b@x.test", "o1")]);
  assert.deepEqual(groups.map((g) => g.members.length), [2, 1]);
});

test("cliLogins: every provider's login carries its config folder, so a plugin can tell which folder is an account's", async () => {
  const { roots } = stub();
  const logins = await sources.cliLogins(roots);
  const dirOf = (p) => logins.find((l) => l.provider === p)?.dir;
  assert.equal(dirOf("chatgpt"), roots.codex);
  assert.equal(dirOf("grok"), roots.grok);
  assert.equal(dirOf("gemini"), roots.gemini);
});
