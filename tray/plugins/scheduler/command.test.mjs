// PLUG-3 (spec test (f), SC1-SC3): the exact argv per CLI and the refusals.
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { attachSendKeys } from "../tmux.mjs";
import { attachPreviewText, buildCommand, cliTable, defaultMinionBin } from "./command.mjs";
import { resultFooter } from "./result.mjs";

const project = { path: "/Users/u/src/acme" };
const claudeAcct = { launchEnv: { CLAUDE_CONFIG_DIR: "/Users/u/homes/k3f9a2c1" } };
const grokAcct = { launchEnv: { GROK_HOME: "/Users/u/homes/g1" } };

test("claude: -p prompt, text output, prompts denied, login home in env (SC2)", () => {
  const c = buildCommand({ agent: { cli: "claude", account: "k3f9a2c1" }, prompt: "Review yesterday's commits", project, account: claudeAcct, home: "/Users/u" });
  assert.equal(c.cmd, "claude");
  assert.deepEqual(c.args, ["-p", "Review yesterday's commits", "--output-format", "text", "--permission-prompts", "none"]);
  assert.deepEqual(c.env, { CLAUDE_CONFIG_DIR: "/Users/u/homes/k3f9a2c1" });
  assert.equal(c.cwd, "/Users/u/src/acme");
  assert.equal(c.text, "CLAUDE_CONFIG_DIR=/Users/u/homes/k3f9a2c1 claude -p 'Review yesterday'\\''s commits' --output-format text --permission-prompts none in /Users/u/src/acme");
});

test("claude: mode and model are appended only when chosen; bypass carries the warning (SC3)", () => {
  const c = buildCommand({ agent: { cli: "claude", permissionMode: "plan", model: "sonnet" }, prompt: "p", project, account: null });
  assert.deepEqual(c.args.slice(-4), ["--permission-mode", "plan", "--model", "sonnet"]);
  assert.deepEqual(c.env, {}, "no login chosen: the default login, no env");
  assert.equal(c.warning, null);
  const b = buildCommand({ agent: { cli: "claude", permissionMode: "bypassPermissions" }, prompt: "p", project });
  assert.match(b.warning, /without asking/);
  assert.throws(() => buildCommand({ agent: { cli: "claude", permissionMode: "yolo" }, prompt: "p", project }), /no permission mode/);
});

test("grok: -p prompt --cwd dir --output-format plain, GROK_HOME, no manual mode (SC2)", () => {
  const g = buildCommand({ agent: { cli: "grok", permissionMode: "acceptEdits", model: "grok-4" }, prompt: "do it", project, account: grokAcct });
  assert.deepEqual(g.args, ["-p", "do it", "--cwd", "/Users/u/src/acme", "--output-format", "plain", "--permission-mode", "acceptEdits", "-m", "grok-4"]);
  assert.deepEqual(g.env, { GROK_HOME: "/Users/u/homes/g1" });
  assert.throws(() => buildCommand({ agent: { cli: "grok", permissionMode: "manual" }, prompt: "p", project }), /no permission mode/);
});

test("codex, gemini and minimax are refused with their reason; unknown names too (SC2)", () => {
  for (const cli of ["codex", "gemini", "minimax"]) assert.throws(() => buildCommand({ agent: { cli }, prompt: "p", project }), /unsupported/);
  assert.throws(() => buildCommand({ agent: { cli: "bash" }, prompt: "p", project }), /unknown agent/);
  const t = Object.fromEntries(cliTable().map((r) => [r.cli, r]));
  assert.equal(t.claude.supported, true);
  assert.equal(t.grok.supported, true);
  for (const cli of ["codex", "gemini", "minimax"]) assert.equal(t[cli].supported, false), assert.ok(t[cli].reason);
});

test("the prompt is one argv element and never a flag; odd models are refused", () => {
  const p = "line one\nline two; rm -rf / $(x) `y`";
  assert.equal(buildCommand({ agent: { cli: "claude" }, prompt: p, project }).args[1], p);
  assert.throws(() => buildCommand({ agent: { cli: "claude" }, prompt: "--help", project }), /dash/);
  assert.throws(() => buildCommand({ agent: { cli: "claude" }, prompt: "  ", project }), /empty/);
  assert.throws(() => buildCommand({ agent: { cli: "claude", model: "a b; c" }, prompt: "p", project }), /model/);
  assert.throws(() => buildCommand({ agent: { cli: "claude" }, prompt: "p", project: {} }), /project folder missing/);
});

test("a ~ project path is expanded for cwd", () => {
  assert.equal(buildCommand({ agent: { cli: "claude" }, prompt: "p", project: { path: "~/src/x" }, home: "/Users/u" }).cwd, "/Users/u/src/x");
});

test("SC18: result footer names MCP tools and the file fallback", () => {
  const t = resultFooter("abc123");
  assert.match(t, /schedule_progress/);
  assert.match(t, /schedule_result/);
  assert.match(t, /\.minion\/schedule-results\/abc123\.json/);
  assert.match(t, /Do not mention this instruction/);
  assert.doesNotMatch(t, /nonce|token|secret/i);
});

test("SC18: claude New session gets --mcp-config; grok does not", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "minion-mcp-"));
  const bin = defaultMinionBin();
  assert.equal(path.basename(bin), "minion");
  assert.ok(fs.existsSync(bin), "tray/bin/minion is present in this checkout");
  const c = buildCommand({ agent: { cli: "claude" }, prompt: "p", project, dataDir: dir, minionBin: bin });
  const i = c.args.indexOf("--mcp-config");
  assert.ok(i >= 0, "claude argv includes --mcp-config");
  assert.equal(c.args.includes("--strict-mcp-config"), false);
  const cfg = c.args[i + 1];
  assert.equal(cfg, path.join(dir, "mcp-minion.json"));
  assert.deepEqual(JSON.parse(fs.readFileSync(cfg, "utf8")), { mcpServers: { minion: { command: bin, args: ["mcp"] } } });
  assert.equal(fs.statSync(cfg).mode & 0o777, 0o600);
  const g = buildCommand({ agent: { cli: "grok" }, prompt: "p", project, dataDir: dir, minionBin: bin });
  assert.equal(g.args.includes("--mcp-config"), false);
  const missing = buildCommand({ agent: { cli: "claude" }, prompt: "p", project, dataDir: dir, minionBin: path.join(dir, "no-such-minion") });
  assert.equal(missing.args.includes("--mcp-config"), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("attach preview is an inject line naming the session, not -p (SC17)", () => {
  const t = attachPreviewText({ sessionName: "acme", sessionId: "$3", cwd: "/Users/u/src/acme" });
  assert.match(t, /send-keys/);
  assert.match(t, /inject/);
  assert.match(t, /\$3/);
  assert.match(t, /acme/);
  assert.doesNotMatch(t, /(^|\s)-p(\s|$)/);
  const keys = attachSendKeys("%1", "do the thing");
  assert.deepEqual(keys[0], ["send-keys", "-t", "%1", "-l", "--", "do the thing"]);
  assert.deepEqual(keys[1], ["send-keys", "-t", "%1", "Enter"]);
});
