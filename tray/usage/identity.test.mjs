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
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "minion-id-"));
  const roots = {
    claudeDefault: path.join(scratch, "default.claude.json"),
    claudeDomains: path.join(scratch, "domains"),
    codex: path.join(scratch, "codex"),
    grok: path.join(scratch, "grok"),
    gemini: path.join(scratch, "gemini"),
    minimaxKey: async () => "",
  };
  put(roots.claudeDefault, claudeJson("u-other", "o-1"));
  put(path.join(roots.claudeDomains, "acme-ce57e1ed", ".claude.json"), claudeJson("u-max", "o-max"));
  put(path.join(roots.claudeDomains, "aside-88275187", ".claude.json"), claudeJson("u-max", "o-max"));

  process.env.MINION_DATA_DIR = path.join(scratch, "usage");
  const one = sources.addAccount("claude");
  const two = sources.addAccount("claude");
  const three = sources.addAccount("claude");
  put(path.join(sources.homeOf(one), ".claude.json"), claudeJson("u-max", "o-max"));
  put(path.join(sources.homeOf(two), ".claude.json"), claudeJson("u-max", "o-max"));
  put(path.join(sources.homeOf(three), ".claude.json"), claudeJson("u-max", "o-team")); // same person, other org

  const labels = await sources.sameAs(sources.readAccounts(), roots);
  // The CLI sessions are "Used by" (alphabetical); another minion account is the duplicate, "Same login as".
  assert.equal(labels.get(one.id), "Same login as Claude 2"); // login folders are not users (operator, 2026-12-11: "just repos, and global")
  assert.equal(labels.get(two.id), "Same login as Claude 1");
  assert.equal(labels.get(three.id), "");

  // R9: the pane rows carry words only.
  const rows = await sources.paneRows(roots, { keychain: { get: async () => "" } });
  for (const row of rows) assert.deepEqual(Object.keys(row).sort(), ["canSignIn", "id", "label", "labelUsers", "name", "needsKey", "provider", "signIn", "status"]);
  assert.doesNotMatch(JSON.stringify(rows), /example\.test|u-max/);
  assert.deepEqual(rows.find((r) => r.id === one.id).labelUsers, []); // no repo use recorded, no global login: nobody listed
});

test("label: global first, the folder matching the account's last word second, then alphabetical; 3 shown, popover lists all", async () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "minion-id-"));
  process.env.MINION_DATA_DIR = path.join(scratch, "usage");
  const roots = { claudeDefault: path.join(scratch, "default.claude.json"), claudeDomains: path.join(scratch, "domains"), codex: "/nonexistent", grok: "/nonexistent", gemini: "/nonexistent", minimaxKey: async () => "" };
  put(roots.claudeDefault, claudeJson("u-many", "o-many"));
  for (const d of ["aside", "work", "acme", "minion", "user", "zed"]) put(path.join(roots.claudeDomains, `${d}-0000000a`, ".claude.json"), claudeJson("u-many", "o-many"));
  const acct = sources.addAccount("claude", "Claude work");
  put(path.join(sources.homeOf(acct), ".claude.json"), claudeJson("u-many", "o-many"));
  const row = (await sources.paneRows(roots, { keychain: { get: async () => "" } })).find((r) => r.id === acct.id);
  assert.equal(row.label, "Used by `global`"); // six login folders, no repo use: only global
  assert.deepEqual(row.labelUsers, [{ name: "global", paths: ["~/.claude"] }]);
  assert.doesNotMatch(JSON.stringify(row), /u-many|example\.test/);
});

test("label: a non-Claude CLI is just `global`, popover names its folder", async () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "minion-id-"));
  process.env.MINION_DATA_DIR = path.join(scratch, "usage");
  const roots = { claudeDefault: "/nonexistent", claudeDomains: "/nonexistent", codex: "/nonexistent", grok: path.join(scratch, "grok"), gemini: "/nonexistent", minimaxKey: async () => "" };
  put(path.join(roots.grok, "auth.json"), { k: { key: "x", user_id: "g-1", team_id: "t" } });
  const acct = sources.addAccount("grok");
  put(path.join(sources.homeOf(acct), "auth.json"), { k: { key: "x", user_id: "g-1", team_id: "t" } });
  const row = (await sources.paneRows(roots, { keychain: { get: async () => "" } })).find((r) => r.id === acct.id);
  assert.equal(row.label, "Used by `global`");
  assert.deepEqual(row.labelUsers, [{ name: "global", paths: [path.join(scratch, "grok").replace(os.homedir(), "~").replace(/\\/g, "/")] }]);
});

test("label: MiniMax keys match by hash; minimax-key is a script, never a Used-by session; an unsigned account has no label", async () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "minion-id-"));
  process.env.MINION_DATA_DIR = path.join(scratch, "usage");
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

// Operator, 2026-12-10: a repo used through MiniMax was not recognised, and a repo can use several accounts.
function writeUse(rows) {
  const dir = path.join(process.env.MINION_DATA_DIR, "history");
  fs.mkdirSync(dir, { recursive: true });
  const now = Date.now();
  const h = (ago) => new Date(now - ago * 3_600_000).toISOString().slice(0, 13) + "Z";
  const out = rows.map(([a, r, ago]) => JSON.stringify({ h: h(ago), a, r, s: "s1", b: "l", l: new Date(now - ago * 3_600_000).toISOString(), in: 5, out: 1, cw: 0, cr: 0, n: 1 }));
  fs.writeFileSync(path.join(dir, `tokens-${new Date(now).toISOString().slice(0, 7)}.jsonl`), out.join("\n") + "\n");
  fs.writeFileSync(path.join(dir, "repos.json"), JSON.stringify({ repos: {
    w: { name: "webapp", path: path.join(os.homedir(), "src", "webapp") }, m: { name: "minion", path: "/elsewhere/minion" }, z: { name: "zed", path: "/elsewhere/zed" }, h: { name: path.basename(os.homedir()), path: os.homedir() },
  } }));
}

test("label: a repo used through MiniMax is named, and one repo can sit under two accounts", async () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "minion-id-"));
  process.env.MINION_DATA_DIR = path.join(scratch, "usage");
  const mm = sources.addAccount("minimax");
  const cl = sources.addAccount("claude", "Claude work");
  const roots = { claudeDefault: "/nonexistent", claudeDomains: path.join(scratch, "domains"), codex: "/nonexistent", grok: "/nonexistent", gemini: "/nonexistent", minimaxKey: async () => "k-9" };
  put(path.join(roots.claudeDomains, "webapp-0000000a", ".claude.json"), claudeJson("u-work", "o-work"));
  put(path.join(sources.homeOf(cl), ".claude.json"), claudeJson("u-work", "o-work"));
  writeUse([[mm.id, "w", 5], [mm.id, "z", 1], [cl.id, "w", 2], [cl.id, "m", 3]]);
  const rows = await sources.paneRows(roots, { keychain: { get: async () => "k-9" } });
  const mmRow = rows.find((r) => r.id === mm.id);
  assert.equal(mmRow.label, "Used by `zed`, `webapp`", "most recent use first; never minimax-key");
  assert.doesNotMatch(mmRow.label, /minimax-key/);
  assert.deepEqual(mmRow.labelUsers, [{ name: "zed", paths: ["/elsewhere/zed"] }, { name: "webapp", paths: ["~/src/webapp"] }]);
  // The domain folder `webapp` (login) and the repo `webapp` (use) are one entry; `work` has no folder, so no match for rank 1.
  const clRow = rows.find((r) => r.id === cl.id);
  assert.equal(clRow.label, "Used by `webapp`, `minion`");
  // Operator, 2026-12-11: a repo is listed by its repo path only; its login folder is not a second place.
  assert.deepEqual(clRow.labelUsers[0], { name: "webapp", paths: ["~/src/webapp"] });
});

test("label: global first, then the account's last word, then most recent, then alphabetical; failed history read falls back to identity", async () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "minion-id-"));
  process.env.MINION_DATA_DIR = path.join(scratch, "usage");
  const roots = { claudeDefault: path.join(scratch, "default.claude.json"), claudeDomains: path.join(scratch, "domains"), codex: "/nonexistent", grok: "/nonexistent", gemini: "/nonexistent", minimaxKey: async () => "" };
  put(roots.claudeDefault, claudeJson("u-g", "o-g"));
  put(path.join(roots.claudeDomains, "minion-0000000a", ".claude.json"), claudeJson("u-g", "o-g"));
  const acct = sources.addAccount("claude", "Claude webapp");
  put(path.join(sources.homeOf(acct), ".claude.json"), claudeJson("u-g", "o-g"));
  writeUse([[acct.id, "z", 1], [acct.id, "w", 9]]);
  const deps = { keychain: { get: async () => "" } };
  const row = (await sources.paneRows(roots, deps)).find((r) => r.id === acct.id);
  assert.equal(row.label, "Used by `global`, `webapp`, `zed`");
  assert.deepEqual(row.labelUsers, [{ name: "global", paths: ["~/.claude"] }, { name: "webapp", paths: ["~/src/webapp"] }, { name: "zed", paths: ["/elsewhere/zed"] }]);
  const broken = (await sources.paneRows(roots, { ...deps, used: () => { throw new Error("unreadable"); } })).find((r) => r.id === acct.id);
  assert.equal(broken.label, "Used by `global`");
});

test("label: sessions run in the home folder count as global, never as a repo named after it", async () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "minion-id-"));
  process.env.MINION_DATA_DIR = path.join(scratch, "usage");
  const roots = { claudeDefault: "/nonexistent", claudeDomains: path.join(scratch, "domains"), codex: "/nonexistent", grok: "/nonexistent", gemini: "/nonexistent", minimaxKey: async () => "" };
  const acct = sources.addAccount("claude", "Claude home");
  writeUse([[acct.id, "h", 1], [acct.id, "w", 2]]);
  const row = (await sources.paneRows(roots, { keychain: { get: async () => "" } })).find((r) => r.id === acct.id);
  assert.equal(row.label, "Used by `global`, `webapp`");
});
