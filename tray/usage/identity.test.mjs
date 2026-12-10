// E35.3: the "Used by" and "Same login as" labels, proven on stub folders. CLI roots are passed in; HOME is never swapped.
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
const claudeJson = (uuid, org) => ({ oauthAccount: { accountUuid: uuid, organizationUuid: org, emailAddress: "x@example.test" } });

test("label: a CLI dir and a sibling account with the same identity are named; others are not", async () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "mw-id-"));
  const roots = {
    claudeDefault: path.join(scratch, "default.claude.json"),
    claudeDomains: path.join(scratch, "domains"),
    codex: path.join(scratch, "codex"),
    grok: path.join(scratch, "grok"),
    gemini: path.join(scratch, "gemini"),
    minimaxKey: async () => "",
  };
  put(roots.claudeDefault, claudeJson("u-other", "o-1"));
  put(path.join(roots.claudeDomains, "iahp-ce57e1ed", ".claude.json"), claudeJson("u-max", "o-max"));
  put(path.join(roots.claudeDomains, "broootab-88275187", ".claude.json"), claudeJson("u-max", "o-max"));

  process.env.IAHP_USAGE_ROOT = path.join(scratch, "usage");
  const one = sources.addAccount("claude");
  const two = sources.addAccount("claude");
  const three = sources.addAccount("claude");
  put(path.join(sources.homeOf(one), ".claude.json"), claudeJson("u-max", "o-max"));
  put(path.join(sources.homeOf(two), ".claude.json"), claudeJson("u-max", "o-max"));
  put(path.join(sources.homeOf(three), ".claude.json"), claudeJson("u-max", "o-team")); // same person, other org

  const labels = await sources.sameAs(sources.readAccounts(), roots);
  // The CLI sessions are "Used by" (alphabetical); another minion account is the duplicate, "Same login as".
  assert.equal(labels.get(one.id), "Used by `broootab`, `iahp`; Same login as Claude 2");
  assert.equal(labels.get(two.id), "Used by `broootab`, `iahp`; Same login as Claude 1");
  assert.equal(labels.get(three.id), "");

  // R9: the pane rows carry words only.
  const rows = await sources.paneRows(roots, { keychain: { get: async () => "" } });
  for (const row of rows) assert.deepEqual(Object.keys(row).sort(), ["canSignIn", "id", "label", "labelUsers", "name", "needsKey", "provider", "signIn", "status"]);
  assert.doesNotMatch(JSON.stringify(rows), /example\.test|u-max/);
  assert.deepEqual(rows.find((r) => r.id === one.id).labelUsers, []); // nothing hidden, no popover
});

test("label: global first, the folder matching the account's last word second, then alphabetical; 3 shown, popover lists all", async () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "mw-id-"));
  process.env.IAHP_USAGE_ROOT = path.join(scratch, "usage");
  const roots = { claudeDefault: path.join(scratch, "default.claude.json"), claudeDomains: path.join(scratch, "domains"), codex: "/nonexistent", grok: "/nonexistent", gemini: "/nonexistent", minimaxKey: async () => "" };
  put(roots.claudeDefault, claudeJson("u-many", "o-many"));
  for (const d of ["broootab", "evo", "iahp", "minion", "user", "zed"]) put(path.join(roots.claudeDomains, `${d}-0000000a`, ".claude.json"), claudeJson("u-many", "o-many"));
  const acct = sources.addAccount("claude", "Claude evo");
  put(path.join(sources.homeOf(acct), ".claude.json"), claudeJson("u-many", "o-many"));
  const row = (await sources.paneRows(roots, { keychain: { get: async () => "" } })).find((r) => r.id === acct.id);
  assert.equal(row.label, "Used by `global`, `evo`, `broootab` +4 more");
  assert.deepEqual(row.labelUsers, ["global (~/.claude)", "evo", "broootab", "iahp", "minion", "user", "zed"]);
  assert.doesNotMatch(JSON.stringify(row), /u-many|example\.test/);
});

test("label: a non-Claude CLI is just `global`, popover names its folder", async () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "mw-id-"));
  process.env.IAHP_USAGE_ROOT = path.join(scratch, "usage");
  const roots = { claudeDefault: "/nonexistent", claudeDomains: "/nonexistent", codex: "/nonexistent", grok: path.join(scratch, "grok"), gemini: "/nonexistent", minimaxKey: async () => "" };
  put(path.join(roots.grok, "auth.json"), { k: { key: "x", user_id: "g-1", team_id: "t" } });
  const acct = sources.addAccount("grok");
  put(path.join(sources.homeOf(acct), "auth.json"), { k: { key: "x", user_id: "g-1", team_id: "t" } });
  const row = (await sources.paneRows(roots, { keychain: { get: async () => "" } })).find((r) => r.id === acct.id);
  assert.equal(row.label, "Used by `global`");
  assert.deepEqual(row.labelUsers, [`global (${path.join(scratch, "grok").replace(os.homedir(), "~")})`]);
});

test("label: MiniMax keys match by hash; minimax-key is a script, never a Used-by session; an unsigned account has no label", async () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "mw-id-"));
  process.env.IAHP_USAGE_ROOT = path.join(scratch, "usage");
  const mm = sources.addAccount("minimax");
  const none = sources.addAccount("claude");
  const roots = { claudeDefault: "/nonexistent", claudeDomains: "/nonexistent", codex: "/nonexistent", grok: "/nonexistent", gemini: "/nonexistent", minimaxKey: async () => "k-123" };
  const deps = { keychain: { get: async () => "k-123" } };
  const labels = await sources.sameAs(sources.readAccounts(), roots, deps);
  assert.equal(labels.get(mm.id), "");
  const mm2 = sources.addAccount("minimax");
  assert.equal((await sources.sameAs(sources.readAccounts(), roots, deps)).get(mm.id), `Same login as ${mm2.name}`);
  assert.equal(labels.get(none.id), "");
});
