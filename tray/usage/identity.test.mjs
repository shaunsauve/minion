// E35.3: the "same account as" label, proven on stub folders. CLI roots are passed in; HOME is never swapped.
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
  // E35.6: the other minion-watch account is named first, then "+N more"; the full list is the hover.
  assert.equal(labels.get(one.id), "same account as Claude 2 +2 more");
  assert.equal(labels.get(two.id), "same account as Claude 1 +2 more");
  assert.equal(labels.get(three.id), "");

  // R9: the pane rows carry words only.
  const rows = await sources.paneRows(roots, { keychain: { get: async () => "" } });
  for (const row of rows) assert.deepEqual(Object.keys(row).sort(), ["canSignIn", "id", "label", "labelTitle", "name", "needsKey", "provider", "signIn", "status"]);
  assert.doesNotMatch(JSON.stringify(rows), /example\.test|u-max/);
  assert.equal(rows.find((r) => r.id === one.id).labelTitle, "same account as Claude 2, broootab, iahp");
});

test("E35.6 label: a 10-folder account reads first name +9 more, the whole list is the hover", async () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "mw-id-"));
  process.env.IAHP_USAGE_ROOT = path.join(scratch, "usage");
  const roots = { claudeDefault: path.join(scratch, "default.claude.json"), claudeDomains: path.join(scratch, "domains"), codex: "/nonexistent", grok: "/nonexistent", gemini: "/nonexistent", minimaxKey: async () => "" };
  put(roots.claudeDefault, claudeJson("u-many", "o-many"));
  for (let i = 0; i < 9; i++) put(path.join(roots.claudeDomains, `f${i}-0000000${i}`, ".claude.json"), claudeJson("u-many", "o-many"));
  const acct = sources.addAccount("claude");
  put(path.join(sources.homeOf(acct), ".claude.json"), claudeJson("u-many", "o-many"));
  const rows = await sources.paneRows(roots, { keychain: { get: async () => "" } });
  const row = rows.find((r) => r.id === acct.id);
  assert.equal(row.label, "same account as `default` +9 more"); // 10 CLI folders: first + 9 more
  assert.ok(row.label.length < 40);
  assert.equal(row.labelTitle.split(", ").length, 10);
  assert.match(row.labelTitle, /^same account as default, f0, /);
});

test("label: MiniMax keys match by hash, and an unsigned account has no label", async () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "mw-id-"));
  process.env.IAHP_USAGE_ROOT = path.join(scratch, "usage");
  const mm = sources.addAccount("minimax");
  const none = sources.addAccount("claude");
  const roots = { claudeDefault: "/nonexistent", claudeDomains: "/nonexistent", codex: "/nonexistent", grok: "/nonexistent", gemini: "/nonexistent", minimaxKey: async () => "k-123" };
  const deps = { keychain: { get: async () => "k-123" } };
  const labels = await sources.sameAs(sources.readAccounts(), roots, deps);
  assert.equal(labels.get(mm.id), "same account as `minimax-key`");
  assert.equal(labels.get(none.id), "");
});
