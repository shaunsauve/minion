// E35.1: the three failures in docs/specs/minion-watch-accounts.md "The test that fails today".
// Stub accounts, stub fetchers, stub keychain: no network and no real login is read.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createRefresher } from "../refresh.mjs";
import { snapshot } from "./fetch-usage.mjs";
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
