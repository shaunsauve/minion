// E35.1: the three failures in docs/specs/minion-accounts.md "The test that fails today".
// Stub accounts, stub fetchers, stub keychain: no network and no real login is read.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createRefresher, glanceRows } from "../refresh.mjs";
import { record } from "../history/store.mjs";
import { snapshot } from "./fetch-usage.mjs";
import { combineGrok, parseGrokBot } from "./parse.mjs";
import * as sources from "./sources.mjs";

const A = { id: "aaaa1111", provider: "claude", name: "Claude 1" };
const B = { id: "bbbb2222", provider: "claude", name: "Claude 2" };

// Options the pre-accounts snapshot understood, so the red run never reaches a real login.
const OLD_STUBS = { readPlans: () => ({}), localStatus: async () => "none" };

test("(a) two Claude accounts make two rows with distinct ids", async () => {
  const rows = await snapshot({
    ...OLD_STUBS,
    readAccounts: () => [A, B],
    credential: async (account) => ({ token: `tok-${account.id}` }),
    fetchers: { claude: async (cred) => ({ ok: true, line: `used ${cred.token}` }) },
  });
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => r.id), [A.id, B.id]);
  assert.deepEqual(rows.map((r) => r.provider), ["claude", "claude"]);
  assert.deepEqual(rows.map((r) => r.name), ["Claude 1", "Claude 2"]);
  assert.deepEqual(rows.map((r) => r.line), [`used tok-${A.id}`, `used tok-${B.id}`]);
  for (const row of rows) assert.deepEqual(Object.keys(row).sort(), ["id", "line", "name", "ok", "provider"]);
});

test("(b) a 429 on account A holds A back and not B", async () => {
  let clock = 1_000_000;
  const asked = [];
  const claude = async (cred, account) => {
    asked.push(account.id);
    return account.id === A.id ? { ok: false, error: "HTTP 429", retryAfter: 202_000 } : { ok: true, line: "fine" };
  };
  const refresher = createRefresher({
    now: () => clock,
    fetchers: { claude },
    snapshot: (opts) =>
      snapshot({
        ...OLD_STUBS,
        ...opts,
        readAccounts: () => [A, B],
        credential: async (account) => ({ token: `tok-${account.id}` }),
      }),
  });
  await refresher.refresh(true);
  assert.deepEqual(asked.sort(), [A.id, B.id]);
  asked.length = 0;
  clock += 60_000; // A is held until +202 s
  const rows = await refresher.refresh(true);
  assert.deepEqual(asked, [B.id]);
  assert.equal(rows.find((r) => r.id === A.id).line, "HTTP 429");
  clock += 200_000; // past the hold
  asked.length = 0;
  await refresher.refresh(true);
  assert.deepEqual(asked.sort(), [A.id, B.id]);
});

test("(c) a home with no login is not signed in, even though ~/.claude holds one", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "iahp-usage-test-"));
  const was = process.env.IAHP_USAGE_ROOT;
  process.env.IAHP_USAGE_ROOT = root;
  try {
    const asked = [];
    const login = JSON.stringify({ claudeAiOauth: { accessToken: "cli-token", expiresAt: Date.now() + 3_600_000 } });
    const keychain = {
      get: async (service, account) => {
        asked.push(`${service}/${account}`);
        return service === "Claude Code-credentials" ? login : "";
      },
    };
    const got = await sources.credential(A, { keychain });
    assert.match(got.error ?? "", /not signed in/i);
    assert.equal(got.token, undefined);
    assert.ok(asked.length > 0, "the account's own keychain item was looked up");
    assert.ok(asked.every((s) => /^Claude Code-credentials-[0-9a-f]{8}\//.test(s)), `only the hashed item: ${asked}`);
    assert.equal(await sources.accountStatus(A, { keychain }), "none");
  } finally {
    if (was === undefined) delete process.env.IAHP_USAGE_ROOT;
    else process.env.IAHP_USAGE_ROOT = was;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// The rest of what E35.1 builds: R3, R4, R7, the accounts.json shape, Migration, and R1 for each provider.
async function inScratch(fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "iahp-usage-test-"));
  const was = { root: process.env.IAHP_USAGE_ROOT, trash: process.env.IAHP_USAGE_TRASH };
  process.env.IAHP_USAGE_ROOT = path.join(root, "usage");
  process.env.IAHP_USAGE_TRASH = path.join(root, "trash");
  try {
    await fn(process.env.IAHP_USAGE_ROOT);
  } finally {
    for (const [k, v] of [["IAHP_USAGE_ROOT", was.root], ["IAHP_USAGE_TRASH", was.trash]]) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test("readAccounts creates nothing when there is nothing to migrate", () =>
  inScratch((root) => {
    assert.deepEqual(sources.readAccounts(), []);
    assert.equal(fs.existsSync(path.join(root, "accounts.json")), false);
  }));

test("add, rename: random ids, default names, unique and never empty, mode 0600", () =>
  inScratch((root) => {
    const one = sources.addAccount("claude");
    const two = sources.addAccount("claude");
    assert.deepEqual([one.name, two.name], ["Claude 1", "Claude 2"]);
    assert.match(one.id, /^[0-9a-f]{8}$/);
    assert.notEqual(one.id, two.id);
    assert.ok(fs.statSync(sources.homeOf(one)).isDirectory());
    assert.equal(fs.statSync(path.join(root, "accounts.json")).mode & 0o777, 0o600);
    const file = JSON.parse(fs.readFileSync(path.join(root, "accounts.json"), "utf8"));
    assert.equal(file.version, 2);
    assert.deepEqual(file.accounts.map((a) => a.name), ["Claude 1", "Claude 2"]);

    assert.throws(() => sources.addAccount("claude", "claude 2"), /already/);
    assert.throws(() => sources.addAccount("claude", "   "), /empty/);
    assert.throws(() => sources.renameAccount(one.id, "CLAUDE 2"), /already/);
    const renamed = sources.renameAccount(one.id, "Max");
    assert.equal(renamed.id, one.id); // R3: the id survives a rename
    assert.equal(sources.addAccount("claude").name, "Claude 1"); // lowest free n
    assert.equal(sources.renameAccount(one.id, "max").name, "max"); // its own name, other case
    assert.deepEqual(sources.readAccounts().map((a) => a.id).slice(0, 2), [one.id, two.id]); // glance order
  }));

test("claudeService hashes the home", () => {
  assert.match(sources.claudeService("/some/home"), /^Claude Code-credentials-[0-9a-f]{8}$/);
  assert.notEqual(sources.claudeService("/some/home"), sources.claudeService("/some/other"));
});

test("remove takes the record, the keychain items and the home, and nothing else", () =>
  inScratch(async (root) => {
    const keep = sources.addAccount("claude");
    const gone = sources.addAccount("claude");
    const home = sources.homeOf(gone);
    const deleted = [];
    const real = sources.keychain.del;
    sources.keychain.del = async (service, account) => { deleted.push([service, account]); };
    try {
      await sources.removeAccount(gone.id);
    } finally {
      sources.keychain.del = real;
    }
    assert.deepEqual(sources.readAccounts().map((a) => a.id), [keep.id]);
    assert.equal(fs.existsSync(home), false);
    assert.equal(fs.readdirSync(process.env.IAHP_USAGE_TRASH).length, 1);
    assert.deepEqual(deleted, [[sources.claudeService(home), ""], ["minion-plan", gone.id], ["iahp-plan", gone.id]]);
    assert.ok(fs.existsSync(sources.homeOf(keep)));
  }));

test("re-auth deletes exactly its two keychain items, trashes and remakes its home, keeps id and name, touches nothing else", () =>
  inScratch(async (root) => {
    const other = sources.addAccount("chatgpt");
    const mine = sources.addAccount("chatgpt", "Work");
    const home = sources.homeOf(mine);
    fs.writeFileSync(path.join(home, "auth.json"), "{}");
    const deleted = [];
    const real = sources.keychain.del;
    sources.keychain.del = async (service, account) => { deleted.push([service, account]); };
    try {
      await sources.reauthAccount(mine.id);
    } finally {
      sources.keychain.del = real;
    }
    assert.deepEqual(deleted, [["minion-plan", mine.id], ["iahp-plan", mine.id]]);
    assert.deepEqual(fs.readdirSync(home), ["config.toml"]);
    assert.match(fs.readFileSync(path.join(home, "config.toml"), "utf8"), /cli_auth_credentials_store = "file"/);
    assert.equal(fs.statSync(home).mode & 0o777, 0o700);
    const trashed = fs.readdirSync(process.env.IAHP_USAGE_TRASH);
    assert.equal(trashed.length, 1);
    assert.ok(fs.existsSync(path.join(process.env.IAHP_USAGE_TRASH, trashed[0], "auth.json")));
    assert.deepEqual(sources.readAccounts().map((a) => [a.id, a.name]), [[other.id, other.name], [mine.id, "Work"]]);
    assert.ok(fs.existsSync(path.join(sources.homeOf(other), "config.toml")));

    const claude = sources.addAccount("claude");
    deleted.length = 0;
    sources.keychain.del = async (service, account) => { deleted.push([service, account]); };
    try {
      await sources.reauthAccount(claude.id);
    } finally {
      sources.keychain.del = real;
    }
    assert.deepEqual(deleted, [[sources.claudeService(sources.homeOf(claude)), ""], ["minion-plan", claude.id], ["iahp-plan", claude.id]]);
  }));

test("migration: plans.json keychain entries become accounts, keeping their item; plans.json is untouched", () =>
  inScratch((root) => {
    fs.mkdirSync(root, { recursive: true });
    const plans = JSON.stringify({ minimax: "keychain", claude: "local", grok: "keychain" });
    fs.writeFileSync(path.join(root, "plans.json"), plans);
    const accounts = sources.readAccounts();
    assert.deepEqual(accounts.map((a) => [a.provider, a.name, a.keychainAccount]), [
      ["grok", "Grok", "grok"],
      ["minimax", "MiniMax", "minimax"],
    ]);
    assert.equal(fs.readFileSync(path.join(root, "plans.json"), "utf8"), plans);
    assert.deepEqual(sources.readAccounts().map((a) => a.id), accounts.map((a) => a.id)); // once
  }));

test("migration with only local entries writes no accounts.json", () =>
  inScratch((root) => {
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(path.join(root, "plans.json"), JSON.stringify({ claude: "local" }));
    assert.deepEqual(sources.readAccounts(), []);
    assert.equal(fs.existsSync(path.join(root, "accounts.json")), false);
  }));

test("each provider reads its own home only; a MiniMax key comes from minion-plan under its record", () =>
  inScratch(async () => {
    const grok = sources.addAccount("grok");
    fs.writeFileSync(
      path.join(sources.homeOf(grok), "auth.json"),
      JSON.stringify({ x: { key: "grok-home-token", expires_at: new Date(Date.now() + 1e7).toISOString() } }),
    );
    assert.equal((await sources.credential(grok)).token, "grok-home-token");

    const gemini = sources.addAccount("gemini");
    assert.match((await sources.credential(gemini)).error, /not signed in/i);

    const mm = sources.addAccount("minimax");
    const asked = [];
    const keychain = { get: async (s, a) => { asked.push([s, a]); return s === "minion-plan" ? "" : "mm-key"; } };
    assert.equal((await sources.credential(mm, { keychain })).token, "mm-key");
    assert.deepEqual(asked, [["minion-plan", mm.id], ["iahp-plan", mm.id]]);
    assert.equal(await sources.accountStatus(mm, { keychain: { get: async () => "" } }), "none");
  }));

test("saveKey refuses an unknown account", () =>
  inScratch(async () => {
    await assert.rejects(sources.saveKey("nosuchid", "k"), /No such account/);
  }));

// T-GROK-BARS (A249–A252): last-good Grok week remaining when Bot is unified and billing is down.
const GROK = { id: "grok2490", provider: "grok", name: "Grok" };
const MM = { id: "mmmx2490", provider: "minimax", name: "MiniMax" };
const emptyOkGrok = () => combineGrok({ error: "HTTP 500" }, parseGrokBot({ isUnified: true }));
const mmWindows = { "5h": [0, null], week: [1, null] };

function driveRefresher(accounts, grokAnswer, { onAnswer } = {}) {
  let grok = grokAnswer;
  const refresher = createRefresher({
    fetchers: {
      grok: async () => (typeof grok === "function" ? grok() : grok),
      minimax: async () => ({ ok: true, line: "5h 100% left · week 99% left", windows: mmWindows }),
    },
    snapshot: async ({ fetchers }) => {
      const rows = [];
      for (const a of accounts) {
        const usage = await fetchers[a.provider]({}, a);
        rows.push({ id: a.id, provider: a.provider, name: a.name, ok: Boolean(usage.ok), line: usage.line || usage.error || "No usage." });
      }
      return rows;
    },
    onAnswer,
  });
  return {
    refresher,
    setGrok(next) { grok = next; },
    async round(next) {
      if (next !== undefined) grok = next;
      return refresher.refresh(true);
    },
    glance() {
      return glanceRows(refresher.rows() ?? [], refresher.windows(), () => "");
    },
  };
}

test("A249 empty-ok Grok keeps this process's last-good included", () =>
  inScratch(async () => {
    const good = { ok: true, line: "included 99% left", windows: { included: [1, null] } };
    const { refresher, round, glance } = driveRefresher([GROK, MM], good);
    await round();
    const empty = emptyOkGrok();
    assert.equal(empty.ok, true);
    assert.deepEqual(empty.windows, {});
    await round(empty);
    assert.deepEqual(refresher.windows()[GROK.id].included, [1, null]);
    const row = glance().find((r) => r.id === GROK.id);
    assert.equal(row.state, "ok");
    assert.notEqual(row.state, "held");
    assert.equal("heldSince" in row, false);
    assert.equal(row.windows.length, 1);
    assert.equal(row.windows[0].left, 99);
    assert.match(row.line, /shares this allowance/);
    assert.match(row.line, /billing unavailable/);
    const mm = refresher.windows()[MM.id];
    assert.ok(mm["5h"]);
    assert.ok(mm.week);
    assert.deepEqual(combineGrok({ error: "HTTP 500" }, parseGrokBot({ isUnified: true })).windows, {});
  }));

test("A250 just run still has week remaining from newest fetched plan- included", () =>
  inScratch(async () => {
    const t0 = Date.parse("2026-12-18T10:00:00Z");
    record(GROK.id, t0, { included: [1, null] });
    const seen = [];
    const { refresher, glance } = driveRefresher([GROK], emptyOkGrok(), {
      onAnswer: (id, usage, at) => { seen.push({ id, windows: usage?.windows, at }); record(id, at, usage.windows ?? { err: usage.error }); },
    });
    await refresher.refresh(true);
    assert.deepEqual(refresher.windows()[GROK.id].included, [1, null]);
    const row = glance().find((r) => r.id === GROK.id);
    assert.equal(row.state, "ok");
    assert.equal(row.windows[0].left, 99);
    assert.match(row.line ?? "", /billing unavailable|shares this allowance/);
    assert.equal(seen.length, 1);
    assert.deepEqual(seen[0].windows, {});
    const afterEmpty = Date.parse("2026-12-18T11:00:00Z");
    record(GROK.id, afterEmpty, {});
    const again = driveRefresher([GROK], emptyOkGrok());
    await again.round();
    assert.deepEqual(again.refresher.windows()[GROK.id].included, [1, null], "empty-ok record must not hide older included");
    await inScratch(async () => {
      record(GROK.id, t0, { included: [1, null] }, { src: "web" });
      const webOnly = driveRefresher([GROK], emptyOkGrok());
      await webOnly.round();
      assert.equal(webOnly.refresher.windows()[GROK.id]?.included, undefined, "src web is not this source");
    });
  }));

test("A251 no stored included invents no percent", () =>
  inScratch(async () => {
    const { refresher, round, glance } = driveRefresher([GROK], emptyOkGrok());
    await round();
    assert.equal(refresher.windows()[GROK.id]?.included, undefined);
    assert.deepEqual(Object.keys(refresher.windows()[GROK.id] ?? {}), []);
    const row = glance().find((r) => r.id === GROK.id);
    assert.equal(row.windows.length, 0);
    assert.match(row.line, /shares this allowance/);
    assert.match(row.line, /billing unavailable/);
    assert.equal(row.state, "ok");
  }));

test("A252 a 429 still overwrites last-good; MiniMax and Claude unchanged", () =>
  inScratch(async () => {
    const good = { ok: true, line: "included 99% left", windows: { included: [1, null] } };
    const { refresher, round, glance } = driveRefresher([GROK], good);
    await round();
    await round({ ok: false, error: "HTTP 429", retryAfter: 202_000 });
    assert.notDeepEqual(refresher.windows()[GROK.id]?.included, [1, null]);
    const row = glance().find((r) => r.id === GROK.id);
    assert.equal(row.line, "HTTP 429");
    assert.equal(row.state, "error");
    assert.notEqual(row.state, "held");
  }));

