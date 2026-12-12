import assert from "node:assert/strict";
import test from "node:test";
import { snapshot } from "./fetch-usage.mjs";
import { PROVIDERS } from "./sources.mjs";

const stubFetchers = (fetched) =>
  Object.fromEntries(
    PROVIDERS.map((p) => [
      p.id,
      async (cred, account) => {
        fetched.push({ id: account.id, token: cred.token });
        return { ok: true, line: `${p.name} remaining` };
      },
    ]),
  );

test("no accounts means no rows and no fetches", async () => {
  const fetched = [];
  const rows = await snapshot({ readAccounts: () => [], fetchers: stubFetchers(fetched) });
  assert.deepEqual(rows, []);
  assert.equal(fetched.length, 0);
});

test("an account without a login is not fetched, and a credential never appears in a row", async () => {
  const fetched = [];
  const secret = "SUPERSECRET-TOKEN";
  const accounts = [
    { id: "c1", provider: "claude", name: "Claude 1" },
    { id: "g1", provider: "grok", name: "Grok 1" },
  ];
  const rows = await snapshot({
    readAccounts: () => accounts,
    credential: async (account) => (account.id === "c1" ? { token: secret } : { error: "Not signed in." }),
    fetchers: stubFetchers(fetched),
  });
  assert.deepEqual(fetched, [{ id: "c1", token: secret }]);
  assert.equal(JSON.stringify(rows).includes(secret), false);
  assert.deepEqual(rows, [
    { id: "c1", provider: "claude", name: "Claude 1", ok: true, line: "Claude remaining" },
    { id: "g1", provider: "grok", name: "Grok 1", ok: false, line: "Not signed in." },
  ]);
});
