# Full Antigravity CLI (`agy`) support across Minion (E87 / T-AGY-FULL)

**Asked (operator).** *"I'd like you to augment minion and verify it works with antigravity as well."*

Antigravity CLI (`agy`, verified against `agy 1.5.30`) already has partial quota polling (`agy usage --json`) and process detection in Activity, but real use hits six gaps: multi-group quota windows break pace/class/glance defaults, `agy.mjs` misses login-shell PATH and masks fresh failures with stale good cache, token history records zero Antigravity sessions despite `transcript.jsonl`, Activity can self-detect `agy usage --json` and misses `agy 1.5.30` model lines, Skills excludes Antigravity and misattributes its built-ins to Gemini, and Scheduler / Browser / Hub MCP do not recognize `agy` yet. This spec defines full end-to-end Antigravity support across all six subsystems.

## The promises

1. **Usage, Glance, and Accounts** display Antigravity's multi-group quotas (`Gemini Models` and `Claude and GPT models`, each with `5h` and `week`) with accurate window classes, even-pace guides, headroom rows, and compact glance labels — using only the official `agy` CLI and never reading tokens, keychain entries, or SQLite databases.
2. **History and Projects** record Antigravity token usage and session counts from `transcript.jsonl` into `tokens-YYYY-MM.jsonl`, attributed to the Antigravity account and resolved to the right repo (including subagents), with full sandbox isolation.
3. **Sessions / Activity** detects interactive and ACP `agy` sessions with accurate models from `transcript.jsonl` (falling back to `cli-*.log` / `acp-server-*.log`), never mistakes `agy usage --json` for a live agent, and keeps Antigravity IDE (`Antigravity.app`) out of unverified log parsing.
4. **Skills** treats Antigravity as a first-class model in `MODELS`, credits its built-in skills (`~/.gemini/antigravity-cli/builtin/skills`) and user/project roots (`~/.agents/skills`, `.agents/skills`, `~/.gemini/config/skills`) to Antigravity, links its global instructions file (`~/.gemini/GEMINI.md`), and counts `SKILL.md` reads from `transcript.jsonl`.
5. **Scheduler and Browser Side Panel** list live `agy` tmux sessions (for Attach and Hand Off), start interactive `agy` sessions from the side panel, and run scheduled headless `agy -p` jobs with explicit permission modes and model flags.
6. **Hub / MCP and Docs** print `agy mcp add` setup in `minion install --agents`, identify Antigravity callers in `runtimeOf()` and `whoami`, allow `agy` in `schedule_add` / `schedule_update`, and document Antigravity in `README.md`.

---

## 1. Usage, Glance, and Accounts

- **AGY1. Official CLI only (ToS boundary).** Usage is read exclusively by spawning `agy usage --json` (`tray/usage/agy.mjs`, no shell, 20 s timeout, inherited env, `cwd: os.homedir()`, `maxBuffer: 4 MB`). Minion never reads Antigravity OAuth tokens, macOS Keychain items, account email/IDs, SQLite `.db` files, or the IDE language server. Minimum supported version stays `1.5.22`. The single Antigravity account uses identity `"agy"` whenever `~/.gemini/antigravity-cli` exists (else `""`) and has no `homes/<id>` folder.
- **AGY2. CLI lookup, version cache, throttle, and error surfacing (`tray/usage/agy.mjs`).**
  - *PATH discovery:* `findAgy` checks `/usr/local/bin`, `/opt/homebrew/bin`, and `env.PATH`. When none hits, `agyUsage` and `agyVersion` fall back to `resolveCli("agy")` (`tray/usage/signin.mjs`, login-shell lookup cached on hit) so Finder-launched Minion finds Homebrew or custom-PATH installs. `deps.find` stays injectable for tests.
  - *Version cache reuse:* `agyUsage` calls `agyVersion` (10-minute cache, injectable via `deps.versionState`) instead of spawning `agy --version` before every usage poll. Missing binary returns `{ ok: false, error: AGY_MISSING }`; version present and below `1.5.22` returns `{ ok: false, error: AGY_UPDATE }`; binary found but `--version` empty/unreadable returns `{ ok: false, error: "Antigravity CLI did not answer `agy --version`." }`.
  - *Throttle without stale-success masking:* Keep the 5-minute spawn throttle (`AGY_EVERY_MS = 300_000`). Within the throttle window, return `state.last` directly (remove `state.good ?? state.last`). A failed poll after a previous good poll must surface its error until the next 5-minute retry rather than serving stale green numbers.
  - *Actionable errors:* On non-zero exit or non-`SUCCESS` JSON, inspect `body?.error`, `body?.response`, and stderr for unauthenticated text (`/not signed in|not logged in|unauthenticated|sign in|login required/i`). If matched, return `{ ok: false, error: "Not signed in. Run `agy` in a terminal and sign in." }` — starting with `"Not signed in"` so `refresh.mjs` `SIGNIN_LINE` renders the Glance `signin` state cleanly. Other spawn/JSON/status failures return `{ ok: false, error: "Couldn't read Antigravity usage." }`.
- **AGY3. Multi-group windows, base-slot lookup, and Glance / Card / Dashboard rendering.**
  - *Payload shape (`agy 1.5.30`):* `command.data.groups[]` returns two groups: `"Gemini Models"` (`weekly` + `5h`) and `"Claude and GPT models"` (`weekly` + `5h`). `parseAgy` (`tray/usage/parse.mjs`) keeps exact history keys (plans P3): unprefixed `"5h"`, `"week"`, `"daily"` for a single group; `"<group> · <slot>"` (e.g. `"Gemini Models · week"`, `"Gemini Models · 5h"`, `"Claude and GPT models · week"`, `"Claude and GPT models · 5h"`) when `groups.length > 1`.
  - *Base-slot fallback (`tray/sparkspan.mjs` and its byte-identical `<win-class>` block in `tray/app.html`):* `periodOf(key)`, `windowClass(key, resetsAt, now)`, and `paceMs(key)` check exact `WIN_TABLE.get(key)` first; if absent and `key` contains `" · "`, fall back to `WIN_TABLE.get(baseSlot)` where `baseSlot = key.slice(key.lastIndexOf(" · ") + 3)`. This gives `"Gemini Models · 5h"` `periodMs: 18_000_000` / `class: "short"` and `"Gemini Models · week"` `periodMs: 604_800_000` / `class: "week"` even when a weekly reset is less than 24 hours away, restoring sparkline spans, even-pace guides, future resets, and Usage Plan Headroom (U8) at both 24 h and 7 d+.
  - *Group-scoped short-window capping (`tray/refresh.mjs` `capShort` and `tray/sparkspan.mjs` `capShortSeries`):* When a window key has a group prefix (`"<group> · <slot>"`), a used-up weekly window in `<group>` caps only short windows with the same `<group> · ` prefix, never a different model group's short window. Unprefixed keys keep account-wide capping.
  - *Glance row (`tray/glance.html`):* In `shown(windows, card)`, if no window matches an exact key in `card.glanceDefault` (`["5h", "week"]`), match windows whose base slot (text after `" · "`) is in `card.glanceDefault` (showing both `5h` and `week` for each group — 4 bars for `agy 1.5.30` — plus any other warn/bad window). Only if that is also empty fall back to `windows.slice(0, 2)`.
  - *Glance compact label (`tray/glance.html` `LABEL`):* For a prefixed key `"<group> · <slot>"`, shorten the group part for the narrow `.wl` column by stripping a trailing `" models"` (case-insensitive) and replacing `" and "` with `"/"` (`"Gemini Models · 5h"` → `"Gemini · 5h"`, `"Claude and GPT models · week"` → `"Claude/GPT · week"`). `aria-label`, the hover card (`tray/card.html`), and the account dashboard (`tray/app.html`) keep the full key. Checking-state skeleton rows use `card?.glanceDefault ?? ["5h", "week"]`.
- **AGY4. Welcome wizard icon row (`tray/app.html`).** `stepWelcome` renders all bundled providers including `"antigravity"` (`antigravity.svg`) in `.icons-row` (derived from the provider catalog or listing `antigravity` beside the five existing providers).

---

## 2. History, Session Logs, and Projects

- **AGY5. Log root and sandbox isolation (`tray/history/logs.mjs`, `tray/plugins/agents/logs.mjs`).**
  - Add `agy: "antigravity"` to `KIND_PROVIDER` in `tray/history/logs.mjs`.
  - Add `agy: path.join(home, ".gemini", "antigravity-cli")` to `defaultRoots(home, env)`.
  - `sandboxedEnv(env)` in `tray/plugins/agents/logs.mjs` strips `ANTIGRAVITY_APP_DATA_DIR` alongside `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, and `XDG_DATA_HOME` when `MINION_DATA_DIR` is set.
  - `scan()` includes `agy: ""` in the `opts.roots` default mask (`{ claude: [], codex: "", grok: "", gemini: "", agy: "", ...opts.roots }`) and respects `MINION_LOG_ROOTS`, so isolated runs and tests never scan the operator's `~/.gemini/antigravity-cli`.
- **AGY6. Transcript scanner (`agyJob` in `tray/history/logs.mjs`).**
  - *File pattern:* `<roots.agy>/brain/<convId>/.system_generated/logs/transcript.jsonl` (`rewrite: false`, append-only line reader with byte-offset + inode cursor).
  - *Entry filter:* Prefilter raw lines on `"PLANNER_RESPONSE"`, parse JSON, keep `r?.type === "PLANNER_RESPONSE"` with finite `Date.parse(r.created_at)` and at least one finite token field (`input_tokens`, `output_tokens`, `cache_read_tokens`). Never store prompt, reply, thinking, or tool output text (history R5).
  - *Idempotence key:* `a:<convId>:<step_index>` when `Number.isInteger(r.step_index)`, else `a:<convId>:t:<created_at>:<output_tokens>`. (Observed across 432 real `PLANNER_RESPONSE` rows: `step_index` is strictly unique within each transcript.)
  - *Token mapping:* Live `agy 1.5.30` transcripts report `cache_read_tokens` **separately** from `input_tokens` (observed: `cache_read_tokens > input_tokens` in 392 of 399 cached steps). Charge `i = num(r.input_tokens)`, `o = num(r.output_tokens)`, `cw = 0`, `cr = num(r.cache_read_tokens)`.
  - *Account attribution:* `ident = roots.agy && fs.existsSync(roots.agy) ? "agy" : ""`; `a = accountFor("antigravity", ident) ?? "cli:antigravity"`, basis `b = "l"`.
- **AGY7. Workspace (`cwd`) resolution and subagents without opening `.db`.**
  - Once per scan pass, read `<roots.agy>/history.jsonl` (metadata only: `conversationId` and `workspace`; `display` is dropped). Never open `conversations/<id>.db` or `conversation_summaries.db`.
  - Resolve `<convId>` in three ordered steps:
    1. *Direct match:* `history.jsonl` has a row for `<convId>` with an absolute `workspace` → charge with `cwd = workspace`, `s = convId`, `sub = 0`.
    2. *Subagent parent match:* `<convId>` is absent from `history.jsonl`, and an early `SYSTEM_MESSAGE` line in the transcript carries `sender=<parentUuid>` where `<parentUuid>` is in `history.jsonl` → charge with `cwd = parentWorkspace`, `s = parentUuid`, `sub = 1` (same semantics as Claude `subagents/*.jsonl`: attributes tokens to the parent's repo and session without inflating session count).
    3. *Headless / unattributed fallback:* Neither matches (e.g. `agy -p`, `agy acp`, or pruned `history.jsonl`) → charge with `cwd = home`, `s = convId`, `sub = 0`. This preserves Usage totals, By provider, By account, and heatmap, displays as `global` on Accounts (`sources.mjs`), folds into `Other` in By project (U7), and is excluded from Projects folder suggestions (`tray/projects/registry.mjs` `suggestFolders` skips `home`).

---

## 3. Sessions / Activity Plugin

- **AGY8. Exclude `agy usage` from live agents (`tray/plugins/agents/parse.mjs`).**
  - Add `"usage"` to `HELPER_WORDS` so `agy usage --json` (spawned by Minion itself or by the operator) never registers as a running agent. `--version` and `-v` remain in `HELPER_FLAGS`.
  - Add `"--mode"`, `"--conversation"`, `"--project"`, and `"--effort"` to `SAFE_FLAGS` in `redactArgs` so Antigravity session flags display cleanly while prompts stay redacted as `…`.
- **AGY9. Model and activity extraction for `agy 1.5.30` (`tray/plugins/agents/logs.mjs`).**
  - When `candidates()` matches an `agy` conversation `<id>`:
    1. *Primary model source:* Read the tail of `<root>/brain/<id>/.system_generated/logs/transcript.jsonl` and take the newest non-empty `model` string from a `PLANNER_RESPONSE` line (e.g. `"gemini-4-neon-high"`).
    2. *Fallback model source:* If the transcript has no `PLANNER_RESPONSE.model` yet (newly started session or older `agy`), fall back to `agyModel(root.dir, proc)` reading `log/cli-*.log` (or `log/acp-server-*-<pid>.log` for `acp`), matching both the existing `/\bmodel ([A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9.]+)+)/` pattern and the `agy 1.5.30` line `/Propagating selected model override to backend:\s*label="([^"]+)"/` (e.g. `"Gemini Neon (High)"`), keeping the last match in the tail.
  - Compute candidate `mtime` as `Math.max(dbMtime, walMtime, transcriptMtime)` (never opening `.db`), so active streaming writes to `transcript.jsonl` register as working immediately.
- **AGY10. Antigravity IDE and Recently Ended scope (`tray/plugins/agents/parse.mjs`).**
  - Recently Ended stays Claude-only (unchanged).
  - The Antigravity IDE harness (`id: "antigravity"`, `app: "/Applications/Antigravity.app/Contents/MacOS/"`) stays out of unverified log parsing (no log root, CPU fallback only), and sets `provider: "antigravity"` so it renders the Antigravity icon instead of a blank icon when detected.

---

## 4. Skills

- **AGY11. Include `antigravity` in Skills `MODELS` (`tray/skills/roots.mjs`).**
  - Remove `p.id !== "antigravity"` from `MODELS` in `tray/skills/roots.mjs` and add `"antigravity"` to `SKILL_ORDER`: `["claude", "chatgpt", "gemini", "grok", "minimax", "antigravity"]`. (Amends `minion-plans.md` P7 and `minion-skills.md` S1, S11.)
  - Because Skills is adaptive to `MODELS` (S51) and hides inactive models (S52), no hardcoded 5-model assumption is added to `tray/app.html`.
- **AGY12. Antigravity skill roots (`tray/skills/roots.mjs`).**
  - Reassign `~/.gemini/antigravity-cli/builtin/skills` from `models: ["gemini"]` to `models: ["antigravity"]` (`source: "built-in"`, `basis: "disk"`). (Observed on disk: 20 Antigravity CLI built-in skills.)
  - Add `"antigravity"` to `~/.agents/skills` (`models: ["chatgpt", "grok", "antigravity"]`, `source: "user"`, `basis: "disk"`) and `PROJECT_ROOTS` `.agents/skills` (`models: ["chatgpt", "grok", "antigravity"]`).
  - Add `~/.gemini/config/skills` (`models: ["antigravity"]`, `source: "user"`, `basis: "documented"`), per Antigravity's customization docs (`agy-customizations/SKILL.md`).
- **AGY13. Antigravity instructions file (`tray/skills/roots.mjs`, `tray/skills/accounts.mjs`).**
  - Add an `AGENTS` entry for Antigravity CLI targeting `~/.gemini/GEMINI.md` (`id: "antigravity"`, `name: "Antigravity CLI"`, `models: ["antigravity"]`, `file: "GEMINI.md"`, `dirs: (home) => [path.join(home, ".gemini")]`), gated on `~/.gemini/antigravity-cli` existing (`present: (home) => isDir(path.join(home, ".gemini", "antigravity-cli"))` so a Gemini-only machine without Antigravity does not list Antigravity as installed).
  - When both Gemini CLI and Antigravity CLI are installed, `injections.mjs` dedupes `~/.gemini/GEMINI.md` by realpath (S56) and unions `models: ["gemini", "antigravity"]`, grouping them cleanly under S57.
  - Project instructions file via `INSTRUCTIONS.antigravity`: `<project>/GEMINI.md`.
  - `tray/skills/accounts.mjs` `linkAccounts` automatically links an Antigravity account (`identity: "agy"`) to `globalFile("antigravity", home)` (`~/.gemini/GEMINI.md`).
- **AGY14. Antigravity skill-use ledger (`tray/skills/ledger.mjs`).**
  - Scan `<roots.agy>/brain/*/.system_generated/logs/transcript.jsonl` with offset cursors in `state.files[file]` and stamp `note("antigravity", s.mtimeMs)` in `state.activity` so S52 active-model detection stays current.
  - Reading ledger (same class as Codex and Grok — first read per conversation and skill):
    - Prefilter line on `"SKILL.md"`.
    - Parse `PLANNER_RESPONSE` lines; inspect `tool_calls[]` where `tc.name === "read_file"` and `typeof tc.args?.Path === "string"`.
    - **Unwrap JSON-quoted path:** `agy 1.5.30` stores `tc.args.Path` as a JSON-encoded string literal (`'"/path/to/<skill>/SKILL.md"'`). When the value starts and ends with `'"'`, unwrap via `JSON.parse` (falling back to stripping outer quotes) before matching `/\/([^/]+)\/SKILL\.md$/i`.
    - Timestamp: `Date.parse(d.created_at)`. Workspace `cwd`: resolved from `<roots.agy>/history.jsonl` (with `sender=<parentUuid>` fallback, else `""` → project `"-"`).
    - Emit `{ id: "a:<convId>:<skill>", ms, skill, cwd, model: "antigravity" }`. Per-conversation idempotence prevents paginated `StartLine`/`EndLine` reads of the same `SKILL.md` from double-counting.

---

## 5. Scheduler and Browser Side Panel

- **AGY15. Live `agy` sessions in tmux (`tray/plugins/tmux.mjs`).**
  - Add `"agy"` and `"antigravity"` to `AG3_CMDS` (Homebrew's `agy` symlink resolves to `antigravity`, so tmux `pane_current_command` may report either).
  - Normalize `agentCli(command)`: map `"antigravity"` → `"agy"`, returning `"agy"` for both names so Scheduler ("Existing session" / Agents source) and Browser side panel (`sessions`, `view`, `keys`, Hand Off) display and address them consistently.
- **AGY16. Headless and interactive `agy` CLI launch (`tray/plugins/tmux.mjs`, `tray/plugins/scheduler/*`, `tray/hub/mcp.mjs`).**
  - Add `agy` to `CLIS` in `tray/plugins/tmux.mjs`:
    ```js
    agy: { supported: true, provider: "antigravity", envKey: null, modes: ["default", "plan", "accept-edits", "auto", "bypassPermissions"] }
    ```
  - Verified against `agy --help` (`agy 1.5.30`):
    - Headless (`buildCommand` in `tray/plugins/scheduler/command.mjs`):
      - Base argv: `["-p", prompt, "--output-format", "text"]` (prompt is one argv element; no shell).
      - Permission mode: `"default"` adds no flag; `"plan"`, `"accept-edits"`, `"auto"` add `["--mode", mode]`; `"bypassPermissions"` adds `["--dangerously-skip-permissions"]` and triggers the SC3 warning (`"this run can change any file and run any command without asking"`).
      - Model: when non-empty, add `["--model", model]`.
      - Environment: `envKey` is `null` (`agy` uses `~/.gemini/antigravity-cli` with no per-account home var), so `env` is `{}`.
      - MCP in scheduled runs: `agy` has no `--mcp-config` flag; runs inherit global `~/.gemini/config/mcp_config.json` when configured and otherwise fall back to the SC12 result file (same fork as Grok in SC2).
    - Interactive (`buildInteractive` in `tray/plugins/tmux.mjs` for Browser side panel Start): `{ cmd: "agy", args: [], env: {}, cwd }`.
  - Add `"agy"` to `tray/plugins/scheduler/package.json` `minion.permissions.exec`: `["claude", "grok", "agy", "tmux"]`. (Per plugin P7, this updates `permsHash` and triggers one re-consent prompt for existing Scheduler installs.)
  - Include `provider` in `cliTable()` (`tray/plugins/scheduler/command.mjs`) and use `cli?.provider` in `fillAccounts()` (`tray/plugins/scheduler/editor.js`) so selecting `agy` filters the Account picker to `antigravity` accounts (plus `"default login"`).
  - Add `"agy"` to `agentArg.properties.cli.enum` (`["claude", "grok", "agy"]`) in `tray/hub/mcp.mjs` for `schedule_add`, `schedule_update`, and `schedule_preview`.

---

## 6. Hub / MCP and Documentation

- **AGY17. `minion install --agents` (`tray/bin/minion`).** Append an Antigravity CLI block to the printed setup instructions (still print-only, writes nothing):
  ```text
  Antigravity CLI (run once, or add to "mcpServers" in ~/.gemini/config/mcp_config.json):
    agy mcp add minion -- <invoke> mcp
  ```
  (Verified against `agy mcp add --help`: default `--type stdio`, `--` separates command/args, writes `~/.gemini/config/mcp_config.json`.)
- **AGY18. MCP runtime detection (`tray/hub/mcp.mjs`).**
  - In `runtimeOf(env = process.env)`, detect `env.ANTIGRAVITY_AGENT || env.ANTIGRAVITY_APP_DATA_DIR || env.ANTIGRAVITY_CONVERSATION_ID` and return `"antigravity"`. Evaluate Antigravity **before** `GEMINI_CLI` / `GEMINI_API_KEY` so an Antigravity session with `GEMINI_API_KEY` in its shell still reports `src: "mcp:antigravity"`.
  - In `viaHub()` for `whoami`, forward `"ANTIGRAVITY_AGENT"`, `"ANTIGRAVITY_APP_DATA_DIR"`, and `"ANTIGRAVITY_CONVERSATION_ID"` in the `env` allowlist alongside `"CLAUDE_CONFIG_DIR"` and `"CODEX_HOME"`.
- **AGY19. `whoami` Antigravity identification (`tray/hub/ops.mjs`).**
  - When any Antigravity env var (`ANTIGRAVITY_AGENT`, `ANTIGRAVITY_APP_DATA_DIR`, `ANTIGRAVITY_CONVERSATION_ID`) is set, check Antigravity **first** using `dir = env.ANTIGRAVITY_APP_DATA_DIR || path.join(home, ".gemini", "antigravity-cli")`. If `fs.existsSync(dir)`, identity is `"agy"`, matching any Minion account with `provider === "antigravity"` and `identityOf(a) === "agy"`, returning `login: { provider: "antigravity", source: tilde(dir, home) }` plus that account's usage levels.
  - When no Antigravity env var is set, check `~/.gemini/antigravity-cli` last (after Claude, Codex, Grok, Gemini) so it never overrides another CLI's active login. Never reads tokens or `.db` files.
- **AGY20. `README.md` update (deferred to coder).** List Antigravity CLI (`agy`) alongside Claude, ChatGPT (Codex), Gemini, Grok, and MiniMax in the intro, Requirements, and Privacy sections, noting that Minion runs `agy usage --json` and reads local transcripts/skills under `~/.gemini/antigravity-cli`, `~/.agents/skills`, and `~/.gemini/config/skills` without reading OAuth tokens or SQLite databases.

---

## Scenarios

- **Good: 2-group Antigravity quota at 23 h before weekly reset.** `agy usage --json` returns `Gemini Models` (`weekly` 60% left resetting in 20 h, `5h` 80% left) and `Claude and GPT models` (`weekly` 90% left, `5h` 100% left). Glance shows four rows: `Gemini · week`, `Gemini · 5h`, `Claude/GPT · week`, `Claude/GPT · 5h`. Both `· week` keys classify as `"week"` (`periodMs: 604_800_000`) despite resetting in < 24 h; Plan Headroom shows an even-pace tick; if `Gemini Models · week` hits 0%, only `Gemini Models · 5h` is capped to 0%, leaving `Claude and GPT models · 5h` at 100%.
- **Good: `agy` fails after a previously good poll.** Poll 1 succeeds; 6 minutes later the user signs out and Poll 2 returns unauthenticated. Poll 3 (1 minute later, within throttle) returns `{ ok: false, error: "Not signed in. Run `agy` in a terminal and sign in." }` (Glance shows `signin`), not Poll 1's stale green numbers.
- **Good: Antigravity main + subagent transcripts.** Main conversation `82d8...` is in `history.jsonl` with workspace `/Users/u/src/minion`; subagent `8c3c...` is absent from `history.jsonl` but its `SYSTEM_MESSAGE` has `sender=82d8...`. `agyJob` charges both to the `minion` repo and the Antigravity account (`sub: 0` for main, `sub: 1` and `s: "82d8..."` for subagent), counting `input_tokens` and `cache_read_tokens` separately.
- **Good: Antigravity skill read in `transcript.jsonl`.** A `PLANNER_RESPONSE` calls `read_file` with `args.Path = '"/Users/u/.agents/skills/architect/SKILL.md"'` twice (lines 1–200 and 201–248). `scanLedger` unwraps the JSON quotes, records one use of `architect` for `antigravity` in `minion`, and ignores the second read via `a:<convId>:architect`.
- **Good: Scheduled `agy` job and Browser Hand Off.** Operator creates a job with `cli: "agy"`, `permissionMode: "bypassPermissions"`, `model: "gemini-4-neon-high"`. Preview shows `agy -p '<prompt>' --output-format text --dangerously-skip-permissions --model gemini-4-neon-high in <cwd>` with the SC3 bypass warning. Separately, a live tmux pane running `antigravity` appears in Browser Side Panel as `agy` and accepts Hand Off.
- **Bad: `agy usage --json` during Activity poll.** Minion's own usage fetcher spawns `agy usage --json` while Activity runs `ps`. Because `"usage"` is in `HELPER_WORDS`, `agentOf` returns `null` and no phantom Antigravity agent flashes in Activity.
- **Bad: Sandbox leak via `ANTIGRAVITY_APP_DATA_DIR`.** A test launches with `MINION_DATA_DIR=/tmp/test` from inside an Antigravity shell that exports `ANTIGRAVITY_APP_DATA_DIR=~/.gemini/antigravity-cli`. `sandboxedEnv` strips it and `defaultRoots` uses the test `home`, reading zero operator transcripts.
- **Bad: Reading `.db` or OAuth token.** Any implementation that opens `conversations/*.db`, `conversation_summaries.db`, or reads Antigravity keychain/OAuth tokens violates AGY1 and AGY7.

---

## Where the code differs (today)

| Area | File | Today | After |
|---|---|---|---|
| `agy` lookup & cache | `tray/usage/agy.mjs` | Fixed 2 dirs + `PATH`; spawns `--version` every poll; `state.good ?? state.last` masks errors; generic error on sign-out | `resolveCli` fallback; reuses `agyVersion` cache; returns `state.last`; `"Not signed in. Run \`agy\`..."` |
| Multi-group windows | `tray/sparkspan.mjs`, `tray/app.html`, `tray/refresh.mjs`, `tray/glance.html` | Prefixed keys miss `WIN_TABLE`, misclassify week < 24 h, drop pace, show only 2 bars, cross-group cap | Base-slot fallback, group-scoped `capShort`, Glance shows all default-slot group bars with short labels |
| Welcome wizard | `tray/app.html:2387` | 5 icons (missing `antigravity`) | 6 icons including `antigravity` |
| Token history | `tray/history/logs.mjs`, `tray/plugins/agents/logs.mjs` | No `agy` root, no `agyJob`, `ANTIGRAVITY_APP_DATA_DIR` not stripped | `agyJob` scans `brain/*/transcript.jsonl`, resolves `history.jsonl` + `sender=` + `home` fallback, strips env var |
| Activity plugin | `tray/plugins/agents/parse.mjs`, `logs.mjs` | `usage` not in `HELPER_WORDS`; `agyModel` misses `label="..."` and `transcript.jsonl`; IDE `provider: null` | `usage` in `HELPER_WORDS`; `PLANNER_RESPONSE.model` then `label="..."` / `model <id>`; IDE `provider: "antigravity"` |
| Skills | `tray/skills/roots.mjs`, `ledger.mjs` | `antigravity` filtered from `MODELS`; `builtin/skills` on `gemini`; no `~/.gemini/config/skills` or `GEMINI.md` agent; no `agy` ledger | `antigravity` in `MODELS`; roots reassigned/added; `AGENTS` row gated on `antigravity-cli`; `transcript.jsonl` `read_file` ledger |
| Scheduler / Browser | `tray/plugins/tmux.mjs`, `scheduler/package.json`, `command.mjs`, `editor.js`, `hub/mcp.mjs` | `AG3_CMDS` & `CLIS` omit `agy`; `exec` & MCP `cli` enum omit `agy`; `editor.js` hardcodes `claude`/`grok` | `agy` / `antigravity` in `AG3_CMDS`; `agy` in `CLIS`, `exec`, `buildCommand`, `editor.js`, MCP enum |
| Hub / MCP / CLI | `tray/bin/minion`, `tray/hub/mcp.mjs`, `tray/hub/ops.mjs`, `README.md` | No Antigravity in `install --agents`, `runtimeOf`, `whoami`, `README.md` | All four recognize and document Antigravity |

---

## The test that fails today / passes after

1. **Multi-group class/pace/glance (red today):** `windowClass("Gemini Models · week", now + 12 * 3600e3, now)` returns `"short"` today (`periodOf` is `null`); after AGY3 it returns `"week"` and `paceMs` returns `604_800_000`. `shown()` on 4 prefixed windows returns 2 today; after AGY3 it returns all 4 with `"Gemini · …"` / `"Claude/GPT · …"` labels.
2. **`agyUsage` stale-good & sign-in error (red today):** In `tray/usage/agy.test.mjs`, a failed poll after a good poll followed by a call within 5 min returns `ok: true` (stale `state.good`) today; after AGY2 it returns `{ ok: false, error }` and maps unauthenticated stderr/body to `"Not signed in. Run \`agy\` in a terminal and sign in."`.
3. **Antigravity history scan (red today):** Feeding a fixture `brain/<id>/.system_generated/logs/transcript.jsonl` (`PLANNER_RESPONSE` with `input_tokens: 100, output_tokens: 50, cache_read_tokens: 500`) + `history.jsonl` to `scan()` writes 0 lines today; after AGY5–AGY7 it writes `{ in: 100, out: 50, cw: 0, cr: 500 }` attributed to the Antigravity account and repo, plus subagent `sub: 1` via `sender=`.
4. **Activity self-detection & model (red today):** `agentOf("agy usage --json")` returns `"agy"` today; after AGY8 it returns `null`. `candidates()` on a fixture `agy 1.5.30` conversation with `PLANNER_RESPONSE.model = "gemini-4-neon-high"` or `cli-*.log` `label="Gemini Neon (High)"` returns `model: ""` today; after AGY9 it returns the model.
5. **Skills roots & ledger (red today):** `MODEL_IDS.includes("antigravity")` is `false` and `builtin/skills` lists `["gemini"]` today; after AGY11–AGY14 `antigravity` is in `MODEL_IDS`, owns `builtin/skills`, shares `~/.agents/skills`, and `scanLedger` counts JSON-quoted `read_file` `Path` reads of `SKILL.md`.
6. **Scheduler / Browser / MCP (red today):** `agentCli("antigravity")` is `null`, `buildCommand({ agent: { cli: "agy", ... } })` throws `unknown agent "agy"`, `runtimeOf({ ANTIGRAVITY_AGENT: "1" })` returns `"agent"`, and `whoami` returns `login: null` when only `ANTIGRAVITY_APP_DATA_DIR` is present; after AGY15–AGY19 all pass.

---

## Design decisions

| Decision | Why | Alternative |
|---|---|---|
| Base-slot fallback on `" · "` in `sparkspan.mjs` | Fixes class, period, pace, and headroom for any multi-group provider without hardcoding dynamic Google group names into `providers.json` | Hardcode `"Gemini Models · week"` etc. in `providers.json` (breaks whenever Google renames or adds a model group) |
| Charge unattributed `transcript.jsonl` to `home` (`~`) | Captures `agy -p` (scheduled runs) and `agy acp` tokens in Usage without inventing fake projects or opening `.db` | Skip transcripts missing from `history.jsonl` (loses all scheduled and ACP tokens) |
| Unwrap JSON-quoted `args.Path` in `ledger.mjs` | Observed in real `agy 1.5.30` transcripts (`'"/.../SKILL.md"'`); naive suffix check matches zero reads | Plain `.endsWith("/SKILL.md")` (silently records 0 uses) |
| Map `permissionMode: "bypassPermissions"` → `--dangerously-skip-permissions` | Matches Scheduler SC3 create-form default and warning copy across Claude, Grok, and Antigravity | Require a separate mode name for Antigravity (breaks `editor.js` default and warning logic) |
| Gate Antigravity `GEMINI.md` global target on `~/.gemini/antigravity-cli` | Avoids showing Antigravity as installed on Gemini-CLI-only machines that share `~/.gemini` | Check only `~/.gemini` (false positive for Antigravity) |

## Proposed, not built

- Multi-account Antigravity homes (blocked until `agy` supports an isolated login-home env var).
- In-app Antigravity OAuth sign-in or token renewal (prohibited by U-AGY ToS rule).
- Antigravity renewal-date signals or billing scraping.
- Recently Ended classification and resume commands for Antigravity conversations (stays Claude-only).
- Opening `conversations/<id>.db` or `conversation_summaries.db` (SQLite stays off-limits).
- Antigravity IDE (`Antigravity.app`) log parsing (unverified on disk).
