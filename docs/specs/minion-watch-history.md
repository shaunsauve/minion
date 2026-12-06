# minion-watch keeps a usage history: trends per account, and where the usage went (E36)

**What this is.** How minion-watch keeps, on disk, each account's usage over time and how many tokens each repo on this Mac took, and what the app window draws from them. Design only. It builds on `docs/specs/minion-watch-accounts.md` (an account and its never-changing id, its R3; identity, its "Account identity") and `docs/specs/minion-watch-refresh.md` (one chained round every 5 minutes). **seen** means a path and field names read on this Mac on 2026-12-06 (names and timestamps only, no contents), or code in `minion-watch/tray/`. **unverified** means nobody has checked it.

**Today.** Nothing is kept: the refresh holds the last answer in memory and a restart starts clean. The parsers in `usage/parse.mjs` turn each answer into one line of text (`5h 58% left, resets …`), so no number survives to be recorded. Nothing reads session logs.

## The promises
1. While the app runs, every fresh usage answer is saved with its time, per account, and kept for 13 months.
2. The app window shows each account's plan usage over time, and which repos took the tokens over a chosen period.
3. It sends no request of its own. The refresh round's answers are all it records; repo attribution comes only from files already on this Mac.
4. A time when nothing was measured is shown as a gap, never as zero usage.
5. Plan percent and token counts are kept and drawn apart, each labelled with where it came from.

## Rules that must always hold
- **R1. Only a fresh answer is recorded.** `refresh.mjs` `gate` reports an answer to the history only when it actually called the fetcher. A held answer is not recorded again. The history module makes no network call.
- **R2. A gap is not a zero.** A sample exists only when an answer arrived. The view breaks a plan line where two samples of one account are more than 15 minutes apart. It never interpolates or draws a zero there.
- **R3. Two measures, never one axis.** Plan percent (the provider's usage API, all devices) and tokens (session logs, this Mac only) are stored in different files and drawn on different charts. Neither is ever converted into the other.
- **R4. History is keyed by account id.** Renaming touches no history. Removing an account leaves its history, shown as "<last name> (removed)" until it ages out (R10).
- **R5. Session logs are read, never written, and only these fields are kept:** time, working directory, model, a message or turn id, and the token counters. Prompts and replies are parsed past and never stored, logged or sent to a page.
- **R6. Each token record is counted once.** Claude and MiniMax: dedupe on `message.id` (the icebox measured a naive sum 41% high; `server_agentstate.py`). Codex: each `token_count` event's `last_token_usage`, never `total_token_usage`, which is cumulative. Grok: each turn by `turnNumber`. Gemini: each message by `id`.
- **R7. A record is charged to an account when it is first read.** The log's home (config dir, `CODEX_HOME`, `grok_home`) gives a CLI login; that login's identity (accounts spec) matches a minion-watch account. Reading happens each round, so this reflects who was signed in within ~5 minutes of use. No match is charged to `cli:<label>` and shown as "not a minion-watch account". Several matches go to the earliest-added one.
- **R8. A repo is its root commit.** Its key is the first `git rev-list --max-parents=0 HEAD` of the record's directory, so worktrees, renames and moves fold into one repo. Its shown name is the newest path seen. A directory outside git is keyed by its path.
- **R9. One scan at a time, after the round, within a budget.** The log scan runs after each round finishes, chained on its own promise, and stops after 1 s of reading. Cursors let the next round go on from there. It never delays a round or the glance.
- **R10. Trimming is by whole month.** At the first round of a month, files older than 13 months are deleted, and last month's token file is compacted. Nothing else deletes history.
- **R11. A page gets only** account id, name and provider, the repo's name and path, times and numbers (accounts R9 still holds).

## What is recorded, and where
All under `~/.config/iahp-usage/history/`, mode 0600. Unreadable or corrupt files count as absent, never fatal (the rule from the icebox's `server_usage.py`). Each line is appended whole, so a crash loses at most one line.

| File | One line is | Size |
|---|---|---|
| `plan-YYYY-MM.jsonl` | one fresh answer: `{"t":"…Z","a":"k3f9a2c1","w":{"5h":[42.5,"<resets>"],"week":[18,"<resets>"]}}`, or `{"t","a","err":"HTTP 429"}` | ≈110 B × 12/h ≈ 11.5 MB per account per year |
| `tokens-YYYY-MM.jsonl` | what one scan added to one hour × account × repo: `{"h":"2026-12-06T14Z","a":"k3f9a2c1","r":"<root sha>","in","out","cw","cr","n"}`. The reader sums lines with the same key; compaction rewrites a closed month with one line per key (temp file, then rename). | ≈1 MB a busy month, ≈50 KB compacted |
| `repos.json` | root sha → `{name, path, lastSeen}`, and cwd → root sha, so git runs once per directory | small |
| `scan.json` | per log file: byte offset (to the last full line), size, last turn or message counted, and the last 200 message ids | small |
| `names.json` | account id → `{provider, name}` as last seen, for R4 | small |

To record numbers, each parser in `parse.mjs` also returns `windows: {key: [usedPercent, resetsAt]}` beside `line`. Keys are `5h`, `week`, `week opus`, `week sonnet` (Claude), `5h`, `week` (ChatGPT, MiniMax), `included` (Grok), and the model id (Gemini).

## Repo attribution, per provider
| Provider | Where, on this Mac | Fields | Tied to an account by |
|---|---|---|---|
| Claude | **seen** `<config dir>/projects/<slug>/<session>.jsonl`, and `…/<session>/subagents/*.jsonl` (`isSidechain` true, counted too); 15 dirs, 307 files. The oldest is 32 days old, matching Claude Code's 30-day cleanup. | `type:"assistant"` records: `cwd`, `timestamp`, `gitBranch`, `sessionId`, `message.id`, `message.model`, `message.usage.{input_tokens,output_tokens,cache_creation_input_tokens,cache_read_input_tokens}` | the dir's `.claude.json` `oauthAccount` (accounts spec). Dirs come from the icebox's `_config_roots`: `~/.claude` and `~/.claude-domains/*`. |
| MiniMax | **seen** in the same Claude files: `message.model` is `MiniMax-M4`, `MiniMax-M3.1-Flash`, `MiniMax-M3` (claudex routes through ccmix-router). | as Claude | `MiniMax-*` records go to MiniMax, not to the dir's Claude account. With one MiniMax account, it gets them; with several, the one whose key hash matches `minimaxLocal()`'s key (**unverified** that the router uses that key). `<synthetic>` records are skipped. |
| Codex | **seen** `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl`, 37 files, newest 2026-02-24. | `session_meta.payload.{cwd,id,timestamp}`; `event_msg` `token_count` `payload.info.last_token_usage.{input_tokens,cached_input_tokens,output_tokens,reasoning_output_tokens,total_tokens}`, record `timestamp` | `<CODEX_HOME>/auth.json` identity |
| Grok | **seen** `~/.grok/sessions/<url-encoded cwd>/<id>/usage.json` (rewritten whole) and `summary.json`; 307 sessions. | `usage.json` `turns[].{turnNumber,endedAt,inputTokens,outputTokens,cachedReadTokens,cacheCreationTokens,primaryModelId}`; `summary.json` `git_root_dir`, `grok_home`, `head_branch` | `<grok_home>/auth.json` `user_id`+`team_id` |
| Gemini | **seen** `~/.gemini/tmp/<project>/chats/session-*.json` (rewritten whole), 125 files, newest 2026-02-25; `~/.gemini/projects.json` `projects` maps path → folder name. `gemini` is not installed. | `sessionId`, `startTime`, `lastUpdated`, `messages[].{id,timestamp,tokens.{input,output,cached,thoughts,tool,total}}` | `~/.gemini/oauth_creds.json` id_token `sub` (**unverified**) |

minion-watch's own homes never run sessions, so every attributed token comes through a CLI login's identity (R7). A log's cwd that no longer exists is resolved by `repos.json` if it was seen before; otherwise known worktree tails (`/.claude/worktrees/<x>`, `~/.grok/worktrees/src-<repo>/<x>`) are stripped, and failing that it is keyed by path.

## How the two series relate
**Plan used, %** is the provider's own count for an account across every device and client, per window, and it drops at each reset. **Tokens on this Mac** is the sum of `in + out + cw` from this Mac's logs (cache reads, `cr`, are shown in the table only, because they dwarf the rest and cost the plan little). A rising plan line over a flat token bar means use elsewhere (another machine, the web app). The view puts them on separate charts with their own axis titles and never computes "% per repo". Tokens are added within one provider only; "All accounts" shows bars grouped by provider.

## The view
A **History** section in `app.html`, below the account rows. Controls: range (24 h · 7 d · 30 d · 13 mo) and account (All, or one).
1. **Plan used over time.** One small chart per account: y is 0–100% used, x is time, one line per window, broken at gaps (R2) and at `err` samples. Hover shows the value, time and reset.
2. **Tokens by repo over time.** Stacked bars per hour (24 h), day (7 d, 30 d) or week (13 mo), coloured by the top 6 repos plus "other". Under it, a table: repo, tokens, share, cache reads, accounts. This pair answers "where did it go, and when".
Drawn as plain inline SVG. `tray/node_modules` holds only Electron and its helpers, and the icebox has no chart code, so there is no library to reuse and none is added.

**What changes.** `usage/parse.mjs` adds `windows`. `refresh.mjs` `createRefresher` takes `onAnswer(id, usage, at)`, called from `gate` after a real fetch (R1). New `history/store.mjs`: `record`, `trim`, `query(range, account)` (bucketed on the main side so the page gets at most ~300 points per line). New `history/logs.mjs`: `scan(accounts, cliLogins)` with one reader per provider, the cursors and the repo key (R5–R9). It ports from `minion-watch/icebox/server/server_agentstate.py` `_config_roots`, `USAGE_KEYS` and `_dedup_key`. `main.mjs` wires `onAnswer`, queues `scan` after each round and adds IPC `app-history(range, account)`. `app-preload.cjs` exposes it. `app.html` draws it.

## Scenarios
- **The laptop sleeps six hours.** No round runs, so no plan sample is written. The line stops at 23:10 and restarts at 05:12 (R2). On wake, the scan goes on from its cursors. Any session that ran in between (none, here) is still counted at its own timestamps.
- **An account is removed.** Its record, home and keychain item go (accounts R7). Its history stays as "Claude 2 (removed)" and ages out after 13 months. Logs from its CLI dir that come later are charged to `cli:<label>`.
- **A repo is renamed or moved.** `~/src/onyx` becomes `~/src/onyx-tasks`. The root commit is unchanged, so it is one repo, now shown under its new name. A fresh clone of the same project also joins it, by design.
- **Two accounts use the same repo.** "Max" and MiniMax both work in `iahp`. The repo has two bar segments, one per account, and the table's accounts column lists both. Each plan chart shows only its own account.
- **Bad: first launch.** Thirty days of Claude logs (the log folders hold 660 MB on this Mac, tool output included) are backfilled 1 s per round, so the token chart fills in over a few hours. Older usage is gone (the 30-day cleanup). Plan history starts at the first round.

**The test that fails today.** (a) A stub round whose Claude fetch answers `five_hour.utilization 42` appends a `plan-` line with `"5h":[42,…]`. A second round where Claude is held appends nothing. Today nothing is written. (b) A fixture Claude transcript with three assistant records, two sharing `message.id`, adds the tokens of two records to the cwd's root commit. (c) Plan samples at 22:00 and 04:00 give `query` two separate segments, not one line.

## Decisions
| Decision | Why | The alternative |
|---|---|---|
| Keep every 5-minute answer for 13 months, about 11.5 MB per account per year | It is simple and exact, a year of trends needs no reprocessing, and a month file is cheap to delete | Downsample older months, which is more code for a few MB |
| A removed account's history stays | It is the operator's record of what was spent, and the id is never reused | Delete it with the account, losing the past to tidy a list |
| Repo = root commit | Worktrees, renames and moves fold together with no rules to keep up | Key by path, which splits every worktree and every move |
| Attribute when first read, not at view time | A CLI dir can switch accounts. Reading each round binds use to who was signed in then. | Re-attribute on view, which charges past use to today's login |
| Tokens exclude cache reads in the bars | Cache reads are most of the raw count and would bury what was spent | Total tokens, which mostly measures context length |
| Port three helpers from `server_agentstate.py`, leave the file in the icebox | It is Python and the app is Node, and the rest of it (pane join, prompts, branch) is not asked for | Move the file, which nothing could run |
| Plain SVG, no library | No chart library is installed or in the icebox, and two charts do not need one | A new npm dependency |

## Proposed, not built
Carried over verbatim from `docs/EPICS.md` § E36. Promote any of these only on the operator's say-so.
- Money estimates · exporting the history · alerts or notifications on a trend.
- Added by this spec: filling past plan percent from Codex logs (`token_count` events carry `rate_limits.primary.used_percent`) · a breakdown by branch (`gitBranch` is in Claude records) · merging two repos by hand.
