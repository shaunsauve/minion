// E35.8: the pane runs an account's own sign-in. A fake CLI (a node script) stands in; no real login runs.
// JOURNEY: minion-accounts (sign-in step)
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createSignIn, resolveCli, SIGNIN_ERRORS } from "./signin.mjs";
import * as sources from "./sources.mjs";

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "minion-signin-"));
process.env.MINION_DATA_DIR = path.join(scratch, "usage");
const fake = path.join(scratch, "fake-cli.mjs");
fs.writeFileSync(fake, `
const mode = process.argv[2];
if (mode === "ok") process.exit(0);
if (mode === "fail") { console.error("boom a@b.test"); setTimeout(() => process.exit(1), 50); }
if (mode === "url") { process.stdout.write("http://insecure.test/x\\nOpen:\\n\\x1b]8;;https://example.test/auth?x=1\\x1b\\\\link\\x1b]8;;\\x1b\\\\\\n"); setInterval(() => {}, 1000); }
if (mode === "code") { process.stdout.write("Paste code here if prompted > "); process.stdin.on("data", (d) => { process.stdout.write("got\\n"); process.exit(d.toString().trim() === "abc" ? 0 : 3); }); }
if (mode === "hang") setInterval(() => {}, 1000);
`);
const A = { id: "aaaa1111", provider: "claude", name: "Claude 1" };
const until = async (fn) => { for (let i = 0; i < 200 && !fn(); i++) await new Promise((r) => setTimeout(r, 25)); assert.ok(fn(), "timed out"); };
const rig = (mode, status = async () => "ready", over = {}) => {
  const changes = [];
  const s = createSignIn({
    specOf: () => ({ cmd: process.execPath, args: [fake, mode], env: { FAKE_HOME: "h" } }),
    status,
    onChange: (id) => changes.push(id),
    ...over,
  });
  return { s, changes };
};

test("sign-in: exit 0 re-reads the status; exit 1 shows a fixed line; the output never reaches the view", async () => {
  const ok = rig("ok");
  ok.s.start(A);
  await until(() => ok.s.view(A.id).state === "idle");
  assert.equal(ok.s.view(A.id).error, "");
  assert.ok(ok.changes.length >= 1);

  const bad = rig("fail", async () => "none", { now: (() => { let t = 0; return () => (t += 10_000); })() });
  bad.s.start(A);
  await until(() => bad.s.view(A.id).state === "idle");
  assert.equal(bad.s.view(A.id).error, SIGNIN_ERRORS.failed());
  assert.doesNotMatch(JSON.stringify(bad.s.view(A.id)), /a@b\.test|boom/);
});

test("sign-in: only an https URL becomes the button; a pasted-code prompt shows the code field and writes stdin; once at a time", async () => {
  const u = rig("url");
  u.s.start(A);
  u.s.start(A); // ignored
  await until(() => u.s.view(A.id).url);
  assert.equal(u.s.view(A.id).url, "https://example.test/auth?x=1");
  assert.equal(u.s.view(A.id).state, "waiting");
  u.s.cancel(A.id); // Cancel kills the child
  await until(() => u.s.view(A.id).state === "idle");
  assert.equal(u.s.view(A.id).error, "");

  const c = rig("code");
  c.s.start(A);
  await until(() => c.s.view(A.id).needsCode);
  c.s.sendCode(A.id, "abc");
  await until(() => c.s.view(A.id).state === "idle");
  assert.equal(c.s.view(A.id).error, "");
});

test("sign-in: a binary that cannot start says so; the spec adds only the account's home (R1)", async () => {
  const missing = createSignIn({ specOf: () => ({ cmd: path.join(scratch, "nope"), args: [], env: {} }), status: async () => "none" });
  missing.start(A);
  await until(() => missing.view(A.id).state === "idle");
  assert.equal(missing.view(A.id).error, SIGNIN_ERRORS.notstarted(path.join(scratch, "nope")));

  for (const [provider, key] of [["claude", "CLAUDE_CONFIG_DIR"], ["chatgpt", "CODEX_HOME"], ["grok", "GROK_HOME"]]) {
    const spec = sources.signInSpec({ ...A, provider });
    assert.deepEqual(spec.env, { [key]: sources.homeOf({ ...A, provider }) });
    assert.match(spec.text, /^[A-Z_]+='/);
  }
  assert.deepEqual(sources.signInSpec({ ...A, provider: "grok" }).args, ["login", "--oauth"]);
  assert.equal(sources.signInSpec({ ...A, provider: "minimax" }), null);
});

test("sign-in: a quick non-zero exit of a binary that exists is its own line, not 'not installed'", async () => {
  const quick = rig("fail", async () => "none");
  quick.s.start(A);
  await until(() => quick.s.view(A.id).state === "idle");
  assert.equal(quick.s.view(A.id).error, SIGNIN_ERRORS.exited(process.execPath));
  assert.notEqual(quick.s.view(A.id).error, SIGNIN_ERRORS.notstarted(process.execPath));
  assert.doesNotMatch(JSON.stringify(quick.s.view(A.id)), /a@b\.test|boom/);
});

test("sign-in: a CLI missing from PATH is looked up once through a login shell and cached", async () => {
  let asked = 0;
  const lookup = async () => { asked++; return process.execPath; };
  const name = "no-such-cli-" + process.pid;
  assert.equal(await resolveCli(name, { PATH: "/nonexistent" }, lookup), process.execPath);
  assert.equal(await resolveCli(name, { PATH: "/nonexistent" }, lookup), process.execPath);
  assert.equal(asked, 1);
  assert.equal(await resolveCli("also-missing-" + process.pid, { PATH: "/nonexistent" }, async () => ""), "");
  assert.equal(await resolveCli(path.basename(process.execPath), { PATH: path.dirname(process.execPath) }, lookup), process.execPath);
});
