// Shared by ops.test.mjs and mcp.test.mjs: one fixture MINION_DATA_DIR. Nothing here touches the operator's folders.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const NOW = Date.parse("2026-12-07T12:00:00Z");
const jl = (...recs) => recs.map((r) => JSON.stringify(r)).join("\n") + "\n";
const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };

// short: a /tmp root, so a unix socket path inside it stays under macOS's 104-byte cap.
export function makeFixture({ short = false } = {}) {
  const base = fs.realpathSync(fs.mkdtempSync(short ? "/tmp/minion-" : path.join(os.tmpdir(), "minion-hub-")));
  const root = path.join(base, "usage");
  const h = path.join(root, "history");
  put(path.join(root, "accounts.json"), JSON.stringify({ version: 2, accounts: [
    { id: "a1", provider: "claude", name: "Max" },
    { id: "g1", provider: "grok", name: "Grok 1" },
  ] }));
  put(path.join(root, "homes", "a1", ".claude.json"), JSON.stringify({ oauthAccount: { accountUuid: "u-1", organizationUuid: "o-1" } }));
  put(path.join(h, "names.json"), JSON.stringify({ a1: { provider: "claude", name: "Max" }, g1: { provider: "grok", name: "Grok 1" } }));
  put(path.join(h, "plan-2026-12.jsonl"), jl(
    { t: "2026-12-07T10:00:00Z", a: "a1", w: { "5h": [50, "2026-12-07T15:00:00Z"] } },
    { t: "2026-12-07T11:55:00Z", a: "a1", w: { "5h": [88, "2026-12-07T15:00:00Z"], "7d": [30, "2026-12-10T00:00:00Z"] } },
    { t: "2026-12-07T11:00:00Z", a: "g1", w: { chat: [75, "2026-12-07T18:00:00Z"] } },
  ));
  put(path.join(h, "repos.json"), JSON.stringify({ repos: { r00t: { name: "demo", path: path.join(base, "demo") } } }));
  put(path.join(h, "tokens-2026-12.jsonl"), jl(
    { h: "2026-12-06T10:00:00Z", a: "a1", r: "r00t", s: "s1", l: "2026-12-06T10:30:00Z", b: "o", in: 10, out: 5, cw: 2, cr: 100 },
  ));
  // Claude Code's own config dir, as CLAUDE_CONFIG_DIR would name it: same login as account a1.
  const claudeDir = path.join(base, "claude-config");
  put(path.join(claudeDir, ".claude.json"), JSON.stringify({ oauthAccount: { accountUuid: "u-1", organizationUuid: "o-1" } }));
  return { base, root, claudeDir };
}
