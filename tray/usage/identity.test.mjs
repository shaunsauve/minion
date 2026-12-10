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
  assert.deepEqual(rows.find((r) => r.id === one.id).labelUsers.map((u) => u.name), ["broootab", "iahp"]); // names and paths only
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
  const dom = (d) => ({ name: d, paths: [`${scratch}/domains/${d}-0000000a`.replace(os.homedir(), "~")] });
  assert.deepEqual(row.labelUsers, [{ name: "global", paths: ["~/.claude"] }, ...["evo", "broootab", "iahp", "minion", "user", "zed"].map(dom)]);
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
  assert.deepEqual(row.labelUsers, [{ name: "global", paths: [path.join(scratch, "grok").replace(os.homedir(), "~")] }]);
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

// Operator, 2026-12-10: a repo used through MiniMax was not recognised, and a repo can use several accounts.
function writeUse(rows) {
  const dir = path.join(process.env.IAHP_USAGE_ROOT, "history");
  fs.mkdirSync(dir, { recursive: true });
  const now = Date.now();
  const h = (ago) => new Date(now - ago * 3_600_000).toISOString().slice(0, 13) + "Z";
  const out = rows.map(([a, r, ago]) => JSON.stringify({ h: h(ago), a, r, s: "s1", b: "l", l: new Date(now - ago * 3_600_000).toISOString(), in: 5, out: 1, cw: 0, cr: 0, n: 1 }));
  fs.writeFileSync(path.join(dir, `tokens-${new Date(now).toISOString().slice(0, 7)}.jsonl`), out.join("\n") + "\n");
  fs.writeFileSync(path.join(dir, "repos.json"), JSON.stringify({ repos: {
    w: { name: "wikinaut", path: path.join(os.homedir(), "src", "wikinaut") }, m: { name: "minion", path: "/elsewhere/minion" }, z: { name: "zed", path: "/elsewhere/zed" },
  } }));
}

test("label: a repo used through MiniMax is named, and one repo can sit under two accounts", async () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "mw-id-"));
  process.env.IAHP_USAGE_ROOT = path.join(scratch, "usage");
  const mm = sources.addAccount("minimax");
  const cl = sources.addAccount("claude", "Claude evo");
  const roots = { claudeDefault: "/nonexistent", claudeDomains: path.join(scratch, "domains"), codex: "/nonexistent", grok: "/nonexistent", gemini: "/nonexistent", minimaxKey: async () => "k-9" };
  put(path.join(roots.claudeDomains, "wikinaut-0000000a", ".claude.json"), claudeJson("u-evo", "o-evo"));
  put(path.join(sources.homeOf(cl), ".claude.json"), claudeJson("u-evo", "o-evo"));
  writeUse([[mm.id, "w", 5], [mm.id, "z", 1], [cl.id, "w", 2], [cl.id, "m", 3]]);
  const rows = await sources.paneRows(roots, { keychain: { get: async () => "k-9" } });
  const mmRow = rows.find((r) => r.id === mm.id);
  assert.equal(mmRow.label, "Used by `zed`, `wikinaut`", "most recent use first; never minimax-key");
  assert.doesNotMatch(mmRow.label, /minimax-key/);
  assert.deepEqual(mmRow.labelUsers, [{ name: "zed", paths: ["/elsewhere/zed"] }, { name: "wikinaut", paths: ["~/src/wikinaut"] }]);
  // The domain folder `wikinaut` (login) and the repo `wikinaut` (use) are one entry; `evo` has no folder, so no match for rank 1.
  const clRow = rows.find((r) => r.id === cl.id);
  assert.equal(clRow.label, "Used by `wikinaut`, `minion`");
  // Operator, 2026-12-10: an entry that is both a domain folder and a repo carries both paths.
  assert.deepEqual(clRow.labelUsers[0], { name: "wikinaut", paths: [path.join(roots.claudeDomains, "wikinaut-0000000a").replace(os.homedir(), "~"), "~/src/wikinaut"] });
});

test("label: global first, then the account's last word, then most recent, then alphabetical; failed history read falls back to identity", async () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "mw-id-"));
  process.env.IAHP_USAGE_ROOT = path.join(scratch, "usage");
  const roots = { claudeDefault: path.join(scratch, "default.claude.json"), claudeDomains: path.join(scratch, "domains"), codex: "/nonexistent", grok: "/nonexistent", gemini: "/nonexistent", minimaxKey: async () => "" };
  put(roots.claudeDefault, claudeJson("u-g", "o-g"));
  put(path.join(roots.claudeDomains, "minion-0000000a", ".claude.json"), claudeJson("u-g", "o-g"));
  const acct = sources.addAccount("claude", "Claude wikinaut");
  put(path.join(sources.homeOf(acct), ".claude.json"), claudeJson("u-g", "o-g"));
  writeUse([[acct.id, "z", 1], [acct.id, "w", 9]]);
  const deps = { keychain: { get: async () => "" } };
  const row = (await sources.paneRows(roots, deps)).find((r) => r.id === acct.id);
  assert.equal(row.label, "Used by `global`, `wikinaut`, `zed` +1 more");
  assert.deepEqual(row.labelUsers, [{ name: "global", paths: ["~/.claude"] }, { name: "wikinaut", paths: ["~/src/wikinaut"] }, { name: "zed", paths: ["/elsewhere/zed"] }, { name: "minion", paths: [path.join(roots.claudeDomains, "minion-0000000a").replace(os.homedir(), "~")] }]);
  const broken = (await sources.paneRows(roots, { ...deps, used: () => { throw new Error("unreadable"); } })).find((r) => r.id === acct.id);
  assert.equal(broken.label, "Used by `global`, `minion`");
});
