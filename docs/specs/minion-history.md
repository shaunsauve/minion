# minion keeps a usage history: trends per account, and where the usage went (E36)

**What this is.** How minion keeps, on disk, each account's usage over time and how many tokens each repo on this Mac took, and what the app window draws from them. Design only. It builds on `docs/specs/minion-accounts.md` (an account and its never-changing id, its R3; identity, its "Account identity") and `docs/specs/minion-refresh.md` (one chained round every 5 minutes). **seen** means a path and field names read on this Mac on 2026-12-06 (names and timestamps only, no contents), or code in `tray/`. **unverified** means nobody has checked it.

**Today.** Nothing is kept: the refresh holds the last answer in memory and a restart starts clean. The parsers in `usage/parse.mjs` turn each answer into one line of text (`5h 58% left, resets …`), so no number survives to be recorded. Nothing reads session logs.

## The promises
1. While the app runs, every fresh usage answer is saved with its time, per account, and kept for good: full detail for 13 months, then one line per day (E40).
2. The app window shows each account's plan usage over time, and which repos took the tokens over a chosen period.
3. It sends no request of its own. The refresh round's answers are all it records; repo attribution comes only from files already on this Mac.
4. A time when nothing was measured is shown as a gap, never as zero usage.
5. Plan percent and token counts are kept and drawn apart, each labelled with where it came from.

## Rules that must always hold
- **R1. Only a fresh answer is recorded.** `refresh.mjs` `gate` reports an answer to the history only when it actually called the fetcher. A held answer is not recorded again. The history module makes no network call.
- **R2. A gap is not a zero.** A sample exists only when an answer arrived. The view breaks a plan line where two samples of one account are more than 15 minutes apart. It never interpolates or draws a zero there.
- **R3. Two measures, never one axis.** Plan percent (the provider's usage API, all devices) and tokens (session logs, this Mac only) are stored in different files and drawn on different charts. Neither is ever converted into the other.
- **R4. History is keyed by account id.** Renaming touches no history. Removing an account leaves its history, shown as "<last name> (removed)" for good (R10).
- **R5. Session logs are read, never written, and only these fields are kept:** time, working directory, model, a message or turn id, and the token counters. Prompts and replies are parsed past and never stored, logged or sent to a page.
- **R6. Each token record is counted once.** Claude and MiniMax: dedupe on `message.id` (the icebox measured a naive sum 41% high; `server_agentstate.py`). Codex: each `token_count` event's `last_token_usage`, never `total_token_usage`, which is cumulative. Grok: each turn by `turnNumber`. Grok's `inputTokens` and Codex's `input_tokens` include cached reads (Grok ≈93% cached on this Mac), so `in` = input − cached read (found in E38 build A; a raw count read Grok ~15× high). Gemini: each message by `id`.
- **R7. A record is charged to an account when it is first read.** The log's home (config dir, `CODEX_HOME`, `grok_home`) gives a CLI login; that login's identity (accounts spec) matches a minion account. Reading happens each round, so this reflects who was signed in within ~5 minutes of use. An identity the log itself records beats the home's login (E38, "Which login a session used"). No match is charged to `cli:<label>` and shown as "not a minion account". Several matches go to the earliest-added one.
- **R8. A repo is its root commit.** Its key is the first `git rev-list --max-parents=0 HEAD` of the record's directory, so worktrees, renames and moves fold into one repo. Its shown name is the newest path seen. A directory outside git is keyed by its path.
- **R9. One scan at a time, after the round, within a budget.** The log scan runs after each round finishes, chained on its own promise, and stops after 1 s of reading. Cursors let the next round go on from there. It never delays a round or the glance.
- **R10. Nothing in history is deleted; old months are compacted.** *(Changed by E40; it used to delete files older than 13 months.)* At the first round after each launch and of each month, every closed `tokens-` month not yet compacted becomes one line per `h`+`a`+`r`+`s`, and every `plan-` and `tokens-` month older than 13 months becomes one line per UTC day (R12), oldest first. A leftover `<file>.tmp` is deleted first. The only file removed is the `counted-` list of a day-compacted month (R13). Hub `records-` files follow the hub spec's H12, not this rule.
- **R11. A page gets only** account id, name and provider, the repo's name and path, times and numbers (accounts R9 still holds).
- **R12. What a day line keeps (E40).** Plan, one per day × account: `{"d":"2025-10-03","a","n":288,"e":3,"w":{"5h":[min,max,last,"<last resetsAt>"]}}`, the day's lowest, highest and last used % per window key, `n` answers and `e` error answers (the error text is dropped). Tokens, one per day × account × repo: `{"d","a","r","b","l","ns","in","out","cw","cr","n"}`, the counters summed, `b` the weakest, `l` the newest, `ns` the distinct sessions that day. Hours, session ids and single samples are dropped. A day line merged with day lines gives the same line, so running compaction twice changes nothing. It writes `<file>.tmp`, then renames it over the month file.
- **R13. A record is counted once, by its own id, whatever file it is read from (E40).** The scan keeps `counted-YYYY-MM.txt`, for the month of the record's own time, one key per line: Claude and MiniMax `c:<message.id>` (with no id, `c:<sessionId>:<timestamp>:<output_tokens>`); Codex `x:<session id>:<total_token_usage.total_tokens>`; Grok `g:<session id>:<turn>` (in `updates.jsonl` the nth distinct `prompt_id` is turn n); Gemini `m:<sessionId>:<message id>`. A listed key is skipped: a resumed session's copied records, a file re-read from 0, a restored backup. This replaces `scan.json`'s last 200 ids per file. The scan writes token lines, then keys, then `scan.json`. A crash between them can count one pass (at most 1 s of reading) twice, never lose one.
- **R14. A log that shrinks or is replaced is read again from the start (E40).** `scan.json` keeps each file's inode beside its offset. When the inode changes or the size drops below the offset, the offset goes to 0 and the whole file is read; R13 lets only uncounted records add. What was recorded stays, even when the new file no longer holds it. A record in a day-compacted month is not added: that month's counted list is gone, so it takes no new lines.
- **R15. A source that disappears takes nothing with it (E40).** A deleted log file loses only its cursor in `scan.json`. A deleted repo directory or project changes no `tokens-` line and no `repos.json` entry. Its rows stay in every range that covers them, under the last name seen. Nothing shown is read from a log at view time.
- **R16. A repo that returns continues (E40).** A new cwd is resolved by git (R8), so the same root commit joins the old key at any path. A `repos.json` entry's name, path and `main` change only for a record newer than its `lastSeen`, so reading an old log late never renames a repo. A cached cwd → root is checked again once per launch while the directory exists, so a different repo cloned into an old path gets its own key. The months without records are a gap (R2): no plan point and no bar, never a bar of 0.
- **R17. The view reaches back to the first record (E40).** Ranges: 24 h · 7 d · 30 d · 13 mo · All. 13 mo stays weekly and reads only full-detail months. All starts at the oldest line in any month file; tokens are bucketed by month, plan by day (each day at its highest used %, E37 R7) and then by week once there are more than ~300 days. Day points join only on consecutive days; a missing day is a gap.
- **R18. Upgrading a pre-E40 scan.json is a phase (E40).** A cursor written before E40 has no inode, and the records it counted are in no counted list. While any such cursor is left, or one still has its upgrade marker (`seed`), a pass only visits those cursors, oldest file first, and marks the keys of what each had counted: an appended log's records before its old offset (the whole file if it shrank), a Gemini file's first old `n` messages, a Grok `usage.json`'s first old `turn` turns, a Grok `updates.jsonl`'s prompts before its old offset (even once `usage.json` leads the session; the keys are the same). It charges nothing and makes no cursor for a new file. Marking is reading, so it stops on R9's budget and continues next pass.
  The phase always ends and never charges what an old cursor counted; where the two conflict for one file, that file loses its dedupe instead. An appended log that cannot be opened on its upgrade pass leaves the phase at its old offset, its old records unmarked. A Gemini file or Grok `usage.json` that cannot be read or parsed keeps its old `n`/`turn` and stays upgrading, counting failed passes in `fails`; after 3 it leaves the phase still holding `n`/`turn`, and its first successful normal read marks those messages or turns and charges only the rest. A Grok session with no resolvable cwd can never be charged, so it leaves the phase at once (an `updates.jsonl` at its old offset).
- The marker and the old counts survive a budget stop, a new inode and a shrink until that cursor is marked; a file replaced mid-upgrade is marked from what is there, up to `min(seed, size)`. A cursor whose file is gone is dropped. The pass after the last old cursor is a normal scan (R13, R14), so a resume written while the app was quit is charged only past the keys already marked.

## What is recorded, and where
All under `~/.config/iahp-usage/history/`, mode 0600. Unreadable or corrupt files count as absent, never fatal (the rule from the icebox's `server_usage.py`). Each line is appended whole, so a crash loses at most one line.

| File | One line is | Size |
|---|---|---|
| `plan-YYYY-MM.jsonl` | one fresh answer: `{"t":"…Z","a":"k3f9a2c1","w":{"5h":[42.5,"<resets>"],"week":[18,"<resets>"]}}`, or `{"t","a","err":"HTTP 429"}` | ≈110 B × 12/h ≈ 11.5 MB per account per year |
| `tokens-YYYY-MM.jsonl` | what one scan added to one hour × account × repo: `{"h":"2026-12-06T14Z","a":"k3f9a2c1","r":"<root sha>","s":"<session id>","b":"o","l":"…Z","in","out","cw","cr","n"}`. `s`, `b` (how the account was known) and `l` (newest record time in the line) are E38's. The key is `h`+`a`+`r`+`s`; `b` keeps the weakest seen (`k` < `l` < `o`), `l` the newest. The reader sums lines with the same key; compaction rewrites a closed month with one line per key (temp file, then rename). | ≈1 MB a busy month, ≈50 KB compacted |
| `repos.json` | root sha → `{name, path, lastSeen}`, and cwd → root sha, so git runs once per directory | small |
| `scan.json` | per log file: inode, byte offset (to the last full line), size, last turn or message counted (E40: no message ids, R13) | small |
| `counted-YYYY-MM.txt` | one record key per line (R13), by the record's month; deleted when that month is day-compacted | ≈1.5 MB a busy month |
| `names.json` | account id → `{provider, name}` as last seen, for R4 | small |

To record numbers, each parser in `parse.mjs` also returns `windows: {key: [usedPercent, resetsAt]}` beside `line`. Keys are `5h`, `week`, `week opus`, `week sonnet` (Claude), `5h`, `week` (ChatGPT, MiniMax), `included` (Grok), and the model id (Gemini).

## Repo attribution, per provider
| Provider | Where, on this Mac | Fields | Tied to an account by |
|---|---|---|---|
| Claude | **seen** `<config dir>/projects/<slug>/<session>.jsonl`, and `…/<session>/subagents/*.jsonl` (`isSidechain` true, counted too); 15 dirs, 307 files. The oldest is 32 days old, matching Claude Code's 30-day cleanup. | `type:"assistant"` records: `cwd`, `timestamp`, `gitBranch`, `sessionId`, `message.id`, `message.model`, `message.usage.{input_tokens,output_tokens,cache_creation_input_tokens,cache_read_input_tokens}` | the dir's `.claude.json` `oauthAccount` (accounts spec). Dirs come from the icebox's `_config_roots`: `~/.claude` and `~/.claude-domains/*`. |
| MiniMax | **seen** in the same Claude files: `message.model` is `MiniMax-M4`, `MiniMax-M3.1-Flash`, `MiniMax-M3` (claudex routes through ccmix-router). | as Claude | `MiniMax-*` records go to MiniMax, not to the dir's Claude account. With one MiniMax account, it gets them; with several, the one whose key hash matches `minimaxLocal()`'s key (**unverified** that the router uses that key). `<synthetic>` records are skipped. |
| Codex | **seen** `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl`, 37 files, newest 2026-02-24. | `session_meta.payload.{cwd,id,timestamp}`; `event_msg` `token_count` `payload.info.last_token_usage.{input_tokens,cached_input_tokens,output_tokens,reasoning_output_tokens,total_tokens}`, record `timestamp` | `<CODEX_HOME>/auth.json` identity |
| Grok | **seen** `~/.grok/sessions/<url-encoded cwd>/<id>/usage.json` (rewritten whole) and `summary.json`; 307 sessions. | `usage.json` `turns[].{turnNumber,endedAt,inputTokens,outputTokens,cachedReadTokens,cacheCreationTokens,primaryModelId}`; `summary.json` `info.cwd` (in all 319 on 2026-12-07; `git_root_dir` is missing from 22, so it is not used), `grok_home` (all 319). With no `usage.json` (4 sessions), `updates.jsonl` lines with `params.update.usage.{inputTokens,outputTokens,cachedReadTokens,cacheCreationTokens}`, one per turn and equal to `usage.json`'s turn (**seen**, one session), deduped on `params.update.prompt_id` | `<grok_home>/auth.json` `user_id`+`team_id` |
| Gemini | **seen** `~/.gemini/tmp/<project>/chats/session-*.json` (rewritten whole), 125 files, newest 2026-02-25; `~/.gemini/projects.json` `projects` maps path → folder name. `gemini` is not installed. | `sessionId`, `startTime`, `lastUpdated`, `messages[].{id,timestamp,tokens.{input,output,cached,thoughts,tool,total}}` | `~/.gemini/oauth_creds.json` id_token `sub` (**unverified**) |

minion's own homes never run sessions, so every attributed token comes through a CLI login's identity (R7). A log's cwd that no longer exists is resolved by `repos.json` if it was seen before; otherwise known worktree tails (`/.claude/worktrees/<x>`, `~/.grok/worktrees/src-<repo>/<x>`) are stripped, and failing that it is keyed by path.

## Repos using this login (E38)
Asked 2026-12-07: *"in the details accounts section, i'd like the repos and projects that are using that same agent auth to be identified"*. It answers "which repos are burning this plan", on the account dashboard (`#accountView`).

**The promise.** The dashboard lists every repo or project on this Mac whose sessions were charged to this account in the chosen range. Each row shows the repo's name, when it was last used, how many sessions used it, and its tokens. It says how far back it can see. The section reads only what the E36 scan has already recorded. It never opens a log on its own.

**One section, not two.** E36's "Tokens by repo" box and this list both come from the same `tokens-` lines, so they are one box, titled **Repos using this login**. The stacked bars stay on top, and the table under them gains two columns. The columns are: repo · last used · sessions · tokens (`in + out + cw`) · cache reads. The box follows the dashboard's range control. Recommended: two boxes would read the same lines twice and could disagree about what counts as a session.

### Rules
- **E1. A row is one repo, for this account's login.** The rows cover this account's id and any other minion account that has the same identity now (`sameAsDetail`'s grouping). Two accounts on one login show the same rows, and the header says "shared with <name>". Lines charged to `cli:<label>` appear in no account's dashboard.
- **E2. Worktrees fold into their repo.** The key stays R8's root commit, which already joins git linked worktrees, `<repo>/.claude/worktrees/<x>` and `~/.grok/worktrees/src-<repo>/<x>` (a separate clone with the same root). The **shown name** is the folder of the repo's main checkout, the parent of `git rev-parse --path-format=absolute --git-common-dir`. It is not the cwd's own folder, so a worktree never names the row `iahp-g1`. This replaces R8's "newest path seen" for the name. When the cwd is gone and `repos.json` has never seen it, the known tails are stripped. `src-<repo>` gives the name `<repo>` and the path `~/src/<repo>` if that path exists.
- **E3. Outside git, the project is the folder.** It is keyed `path:<abs cwd>` and named by its basename. The home folder is named `~`. A repo with no commits is treated the same way. A subfolder of a repo is the repo, because git answers from any depth.
- **E4. Two rows with one name get the parent folder.** For example `src/foo` and `work/foo`.
- **E5. Sessions are distinct `s` values.** Claude: `sessionId`, so `subagents/*.jsonl` (same `sessionId` as its parent, **seen**) is not a second session. Codex: `session_meta.payload.id`. Grok: the session folder's id. Gemini: `sessionId`. A session counts once it has one charged record. A session that changes repo or account counts once in each.
- **E6. Last used is the newest `l` for the row.** It is shown as "14:05", "Tue 09:12" or a date (the dashboard's `fmtAt`), never rounded to the hour bucket.
- **E7. The page sees names, times and numbers only (R11).** It gets the folder name, the `~`-shortened path as hover text, last used, sessions, tokens and the basis marks. Session ids, cwds outside the row's path, branches, models and message text never reach the page. Recommended: show the name and put the path on hover. The name alone is ambiguous across clones, and the path alone is too wide for the table.
- **E8. It says how far back it sees.** Under the table it shows "From this Mac's session logs since <date>". The date is the later of the range start and `scan.json` `from`, the oldest record time any scan has read. Claude Code deletes transcripts after 30 days, so on the first day `from` is about 30 days back. After that the history keeps what it read for good (R10), past the logs' own cleanup.

### Focusing a repo
The operator, 2026-12-10: *"in the repos using this login, can the glossary items be focused if toggled (i.e. toggle foobar project, and the rest go dim and only foobar usage appears optimized on the graph)"*. The table's rows are the toggles.
- **F1. A row is a toggle.** Click, or Enter/Space on the focused row (each row is focusable and carries `aria-pressed`). The other rows dim to about 40%. The chart redraws with only that repo's bars, in its colour, and the y-axis rescales to that repo's max. Clicking the focused row again, or Esc, clears the focus.
- **F2. Several at once.** Cmd/Ctrl/Shift-click adds or removes a repo. The chart stacks only the focused repos and rescales to their stacked max.
- **F3. A repo in "Other" stands alone.** Focusing a repo past the sixth draws it as its own series in Other's grey. It never draws the whole Other group.
- **F4. Focus survives a range change** when the repo is still in the new answer. One that is absent is dropped silently. Opening another account clears it.
- **F5. Hover shows only the focused repos** while a focus is on.
- **F6. The header says so.** While focused, the section title carries "Showing <names> · Show all"; "Show all" clears the focus.

### Which login a session used
Identity comes before path. A record is charged by the strongest source it has, and the source is stored as `b`:

| Provider | Strongest first | `b` |
|---|---|---|
| Claude | The newest `{"type":"session-owner","accountUuid","organizationUuid","sessionId"}` record above it in the same file (**seen**: 27 of 339 transcripts, all from 2026-12-04 on, repeated on resume, 14 in one file). It gives `accountUuid/organizationUuid`, the same key `identityFromFile` builds (`usage/sources.mjs:542`). Without one, the config dir's `.claude.json` `oauthAccount` as read now (`cliLogins`, `:589`). In one session on this Mac, the owner differs from its dir's login, so this order matters. | `o` (owner record) or `l` (login now) |
| MiniMax | Records whose `message.model` is `MiniMax-*` in Claude transcripts. These are never charged to the Claude identity, even under a session-owner record. The router's key is not in the log, so the record goes to the only MiniMax account. With several, it goes to the one matching `minimaxLocal()`'s key hash. Neither can be checked. | `k` (unverified key) |
| Codex | No identity in the rollout. It is charged to whoever is signed in to that `CODEX_HOME` when read. The newest rollout here is 2026-02-24, so on first launch all of it is charged to today's login. | `l` |
| Grok | `summary.json` `grok_home`, then `<grok_home>/auth.json` as read now | `l` |
| Gemini | `~/.gemini/oauth_creds.json` as read now (**unverified**) | `l` |

Rows carry no per-row mark. The operator, 2026-12-10: *"I don't think we need the repeated note"*; the same sentence on every row said nothing. When any row is mostly `k`, the footer adds "some MiniMax sessions did not record which key they used". `l` rows (charged to whoever was signed in when Minion read the log) are the common case and are not called out. Dropping `l` rows would empty Codex and every Claude transcript older than 2026-12-04.

### Cost and state
- **No new scan.** The rows come from the E36 scan (R9: after each round, chained, 1 s budget, cursors), which now also writes `s`, `b` and `l`. Opening the dashboard runs one `repos(range, ids)` over the month files. That is at most 13 compacted files of about 50 KB plus the current month's ~1 MB, and nothing is cached.
- **Every round is cheap enough.** The steady-state scan is a stat walk plus the tails that grew. Measured 2026-12-07: listing 2,290 candidate files under the Claude, Grok and Codex roots took 65 ms, and one `git rev-list --max-parents=0 HEAD` took 60 ms. `repos.json` holds cwd → root, so git runs once per new directory. No slower cadence is needed. The 660 MB first-launch backfill is what the 1 s budget is for.
- **New state, all on existing files:** `s`/`b`/`l` on `tokens-` lines (the session key roughly triples the compacted month to ~150 KB). Also `from` in `scan.json` (E8), and `main` (main checkout path) on each `repos.json` entry (E2). No new file. The alternative, a separate `sessions.jsonl`, would need its own trim and compaction, and could disagree with the token lines about which sessions exist.

### Scenarios
- **Good: one repo, four seats.** `iahp` is worked from `~/src/iahp`, `~/src/iahp/.claude/worktrees/iahp-3`, `~/.grok/worktrees/src-iahp/iahp-g1`, and a git linked worktree. All four give one root commit, so it is one row named `iahp` with the sessions of all four.
- **Good: two config dirs, one login.** `~/.claude-domains/iahp-…` and `~/.claude-domains/onyx-…` are both signed in to "Max". Both dirs' repos appear on Max's dashboard, because matching is by identity, not by which dir.
- **Good: the owner record wins.** A session in a dir now signed in to "Pro" carries a session-owner record for "Max". Its tokens go to Max with `b:"o"`, and Pro's dashboard does not list that repo.
- **Bad, marked: old Codex logs.** February rollouts are charged to whoever is in `~/.codex` today. They are charged to today's login without a mark.
- **Bad, marked: MiniMax with two accounts.** The key is not in the log, so the footer says some MiniMax sessions did not record their key.
- **Bad, accepted: shared root commit.** Two repos made from one template commit fold into one row. That is R8 by design. "Merging two repos by hand" is already proposed, and splitting is not offered.
- **Bad: a deleted worktree of a deleted repo.** The cwd is gone and was never seen. The tail is stripped, and if that path is gone too, the row is keyed by path and named by E2's tail rule.
- **Bad: first launch.** Only about 30 days are visible. The footer says "since <date>", and the rows fill in over a few rounds while the backfill runs.

**The test that fails today.** A fixture git repo with two linked worktrees, plus fixture transcripts in all three cwds signed in to identity A, gives `repos("30d", [A])` one row. Its name is the main checkout's folder, its sessions count is 3, and its tokens are the deduped sum. A fourth transcript in a dir signed in to A, with a session-owner record for B, adds nothing to A's row and one session to B's with `b:"o"`. A Grok fixture with only `updates.jsonl` gives that session's tokens. Today `history/logs.mjs` and `repos` do not exist.

### Where the code differs
Built 2026-12-07 (E38 met): `history/logs.mjs` `scan`, `store.mjs` `repos`, `app-repos`, the box. What still differs is E40's, below.

## How the two series relate
**Plan used, %** is the provider's own count for an account across every device and client, per window, and it drops at each reset. **Tokens on this Mac** is the sum of `in + out + cw` from this Mac's logs (cache reads, `cr`, are shown in the table only, because they dwarf the rest and cost the plan little). A rising plan line over a flat token bar means use elsewhere (another machine, the web app). The view puts them on separate charts with their own axis titles and never computes "% per repo". Tokens are added within one provider only; "All accounts" shows bars grouped by provider.

## The view
A **History** section in `app.html`, below the account rows. Controls: range (24 h · 7 d · 30 d · 13 mo · All, R17) and account (All, or one).
1. **Plan used over time.** One small chart per account: y is 0–100% used, x is time, one line per window, broken at gaps (R2) and at `err` samples. Hover shows the value, time and reset.
2. **Tokens by repo over time.** Stacked bars per hour (24 h), day (7 d, 30 d) or week (13 mo), coloured by the top 6 repos plus "other". Under it, a table: repo, tokens, share, cache reads, accounts. This pair answers "where did it go, and when".
Drawn as plain inline SVG. `tray/node_modules` holds only Electron and its helpers, and the icebox has no chart code, so there is no library to reuse and none is added.

**What changes.** `usage/parse.mjs` adds `windows`. `refresh.mjs` `createRefresher` takes `onAnswer(id, usage, at)`, called from `gate` after a real fetch (R1). New `history/store.mjs`: `record`, `trim`, `query(range, account)` (bucketed on the main side so the page gets at most ~300 points per line). New `history/logs.mjs`: `scan(accounts, cliLogins)` with one reader per provider, the cursors and the repo key (R5–R9). It ports from `icebox/server/server_agentstate.py` `_config_roots`, `USAGE_KEYS` and `_dedup_key`. `main.mjs` wires `onAnswer`, queues `scan` after each round and adds IPC `app-history(range, account)`. `app-preload.cjs` exposes it. `app.html` draws it.

## Scenarios
- **The laptop sleeps six hours.** No round runs, so no plan sample is written. The line stops at 23:10 and restarts at 05:12 (R2). On wake, the scan goes on from its cursors. Any session that ran in between (none, here) is still counted at its own timestamps.
- **An account is removed.** Its record, home and keychain item go (accounts R7). Its history stays as "Claude 2 (removed)" for good. Logs from its CLI dir that come later are charged to `cli:<label>`.
- **A repo is renamed or moved.** `~/src/onyx` becomes `~/src/onyx-tasks`. The root commit is unchanged, so it is one repo, now shown under its new name. A fresh clone of the same project also joins it, by design.
- **Two accounts use the same repo.** "Max" and MiniMax both work in `iahp`. The repo has two bar segments, one per account, and the table's accounts column lists both. Each plan chart shows only its own account.
- **Bad: first launch.** Thirty days of Claude logs (the log folders hold 660 MB on this Mac, tool output included) are backfilled 1 s per round, so the token chart fills in over a few hours. Older usage is gone (the 30-day cleanup). Plan history starts at the first round.

**The test that fails today.** (a) A stub round whose Claude fetch answers `five_hour.utilization 42` appends a `plan-` line with `"5h":[42,…]`. A second round where Claude is held appends nothing. Today nothing is written. (b) A fixture Claude transcript with three assistant records, two sharing `message.id`, adds the tokens of two records to the cwd's root commit. (c) Plan samples at 22:00 and 04:00 give `query` two separate segments, not one line.

## Kept for good (E40)
Asked 2026-12-07: *"I wan mw to retain its own cached copy of records so that trend histories can be analyzed and visualized even if the originating projects dissapear"*. **Operator chose:** keep forever, compacted (full detail 13 months, then one line per day per repo and account). Rules R10 (changed), R12–R17.

### Scenarios
- **Good: a resumed Claude session.** `claude --resume` copies session X's 40 records into a new file and adds 3, or the old file is replaced (new inode) and read from 0. The 40 keys are in `counted-2026-12.txt`, so only the 3 add (R13, R14).
- **Good: a log file is deleted.** Claude's 30-day cleanup removes a transcript. The next full pass drops its cursor. Its `tokens-` lines, its `repos.json` entry and the dashboard rows are unchanged (R15).
- **Good: a repo deleted, re-cloned four months later.** `~/src/onyx` is deleted in August and cloned to `~/work/onyx` in December. Same root commit, so one row. The name and path become `~/work/onyx` at the first December record. August to December draw no bars and no zeros. A September log read late still charges the same row and does not rename it (R16).
- **Good: catch-up after the app was quit.** The app is quit from 2026-11-20 to 2027-01-04. At the first round, trim compacts `tokens-2026-11` and `tokens-2026-12` to hour lines, then `plan-2025-11` and `tokens-2025-11` (now past 13 months) to day lines (R10).
- **Bad, handled: a crash mid-compaction.** The month file is untouched until the rename. The next trim deletes the stale `.tmp` and compacts again, with the same result (R12).
- **Bad, handled: a log rewritten shorter.** A Grok `usage.json` rewritten with fewer turns subtracts nothing. Only turns with new keys add (R14).
- **Bad, accepted: midnight sessions.** In day-compacted months a session that crosses midnight counts in `ns` of both days, so All may show one extra session per midnight crossed.
- **Bad, accepted: a log first read after its month is day-compacted** (an old Codex rollout copied in) is not added (R14).

**The test that fails today.** (a) No double count on re-read: a fixture Claude transcript with 3 records is scanned. Then a new file holds the same 3 plus 1, the original is replaced by a copy with a new inode, and a third file is truncated to 1 record and grown by 2 new ones. After a scan, the tokens are the sum of the distinct records, each once. Today `seenOf` is per file, so the new file and the truncated one count again. (b) Delete-and-return: fixture repo R in `/A` with a transcript at T is scanned, then `/A` is deleted and `repos("all")` still lists one row named `A`. R is cloned to `/B` with a transcript at T+120 days: one row named `B`, 2 sessions, no bucket in between holding 0 tokens. A transcript at T+10 days in the gone `/A`, scanned last, adds to that row and leaves it named `B`. (c) Compaction: `plan-` for the month 14 back with samples 40, 55, 50 and one err on one day, and `tokens-` with two sessions in two hours of one day for one account and repo. `trim` leaves one plan line `5h:[40,55,50,…]` `n:3` `e:1`, one token line summed with `ns:2`, deletes a planted `.tmp`, and removes nothing else. A second `trim` leaves the files byte-identical. Today `trim` deletes both files.

### Build list
- `tray/history/store.mjs`: `trim` stops deleting history, deletes stale `.tmp`, compacts every closed `tokens-` month, and calls a new `compactDays(file)` for months past 13 (then deletes that month's `counted-`). `samplesSince`, `tokenLines`, `query` and `repos` read `d` lines. `RANGES` and `bucketsFor` gain `all` (R17). A `repos` series holds `null`, not 0, for a bucket with no line (R16).
- `tray/history/logs.mjs`: the counted list (R13), loaded per month on demand and held between scans. Per-provider keys replace `seenOf`, `keepIds`, `KEEP_IDS`, `FRESH_MS`, `st.lt` and Gemini's `st.n`. `entry` keeps `ino` (R14). `makeResolver` `put` only when newer than `lastSeen`, and rechecks existing cwds once per launch (R16).
- `tray/app.html`: `RANGES` and `ticksFor` gain All. `main.mjs`: `app-history` and `app-repos` pass `all` through.
- Tests: `history/store.test.mjs` (the two trim tests that expect deletion become (c), plus All), `history/logs.test.mjs` ((a) and (b)).

### Where the code differs
- `store.mjs` `trim` deletes `plan-` and `tokens-` months older than 13 (`fs.rmSync`) and compacts only `thisMonth - 1`, so a month missed while the app was quit is never compacted. There are no day lines, and `RANGES` has no `all`.
- `logs.mjs` dedupes per file: `seenOf`/`keepIds` keep the last 200 ids, and only for files touched within 2 days (`FRESH_MS`). A resume into a new file counts again. `claudeJob` resets `ids` to `[]` when `st.off > job.size` and re-counts the whole file. No inode is kept, so a file replaced at the same or larger size keeps its old offset. `codexJob` skips only a repeat of the previous total (`st.lt`). `geminiJob` counts by position (`st.n`), not by message `id` as R6 says.
- `makeResolver` `put` overwrites name and path whatever the record's time, and a cached `cwds` entry is never checked again.
- R18: a pass checks the budget between files and between 4 MB reads, so it can overrun by one of them; the real-data upgrade (844 cursors, 6 passes) peaked at 1190 ms.

## Decisions
| Decision | Why | The alternative |
|---|---|---|
| Keep history for good: every answer and hour line for 13 months, then one line per UTC day (E40, operator's choice) | It is the operator's record and must outlive the logs and the repos; a day of plan is ≈200 B, so years cost KBs | Delete after 13 months (the old rule), which loses the record; or keep every sample forever, ≈11.5 MB per account per year and slower reads |
| Count a record by its own id, in a per-month list (R13) | A CLI resumes, copies, truncates and rewrites its logs; only the record's id survives all of that | The last 200 ids per file, which misses a resume into a new file and a file re-read after a shrink |
| A day-compacted month takes no new records (R14) | Its counted list is deleted with its detail; without it a re-read could count twice | Keep every counted list forever, ≈1.5 MB per busy month for records the CLIs deleted long ago |
| UTC days in compacted months | Month files and hour keys are already UTC | Local days, which move with travel and DST |
| An All range, by month (R17) | The operator asked for trends visualized after the projects are gone | Stop the view at 13 months, which hides what was kept |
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
- Considered for E40 and left out: session ids and hours past 13 months · moving a repo's old `path:` lines to its root commit when the folder later becomes a git repo · the error text of plan answers past 13 months (only the count is kept) · a separate archive file beside the month files.
