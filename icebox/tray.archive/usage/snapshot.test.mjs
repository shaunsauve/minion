import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { snapshot } from "./fetch-usage.mjs";
import { PROVIDERS } from "./sources.mjs";

test("an unregistered plan is not fetched and a credential never appears in a row", async () => {
  const fetched = [];
  const fetchers = Object.fromEntries(
    PROVIDERS.map((p) => [
      p.id,
      async (cred) => {
        fetched.push({ id: p.id, token: cred.token });
        return { ok: true, line: `${p.name} remaining` };
      },
    ]),
  );

  const unregistered = await snapshot({
    readPlans: () => ({}),
    localStatus: async () => "none",
    fetchers,
  });
  assert.equal(fetched.length, 0);
  assert.deepEqual(
    unregistered.map((row) => row.name),
    PROVIDERS.map((p) => p.name),
  );
  for (const row of unregistered) {
    assert.equal(row.line, "Not registered.");
    assert.equal(Object.hasOwn(row, "token"), false);
    assert.equal(Object.hasOwn(row, "secret"), false);
  }

  const secret = "SUPERSECRET-TOKEN";
  const registered = await snapshot({
    readPlans: () => ({ claude: "keychain" }),
    localStatus: async (id) => (id === "claude" ? "none" : "none"),
    credential: async (id) => {
      if (id === "claude") return { token: secret };
      return { error: "none" };
    },
    fetchers,
  });
  assert.equal(fetched.length, 1);
  assert.equal(fetched[0].id, "claude");
  assert.equal(fetched[0].token, secret);
  const text = JSON.stringify(registered);
  assert.equal(text.includes(secret), false);
  const claude = registered.find((row) => row.id === "claude");
  assert.equal(claude.line, "Claude remaining");
  assert.equal(Object.hasOwn(claude, "token"), false);
  const others = registered.filter((row) => row.id !== "claude");
  assert.ok(others.every((row) => row.line === "Not registered."));
});

test("the usage entry is gone and usage/main.mjs does not start a process", () => {
  const here = fileURLToPath(new URL(".", import.meta.url));
  const pkg = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(pkg.scripts?.usage, undefined);
  const result = spawnSync(process.execPath, [fileURLToPath(new URL("./main.mjs", import.meta.url))], {
    encoding: "utf8",
    cwd: here,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /usage lives in the desktop shell/);
  assert.equal(result.stdout, "");
});
