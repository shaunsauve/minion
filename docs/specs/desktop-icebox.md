# iahp desktop icebox — what in `minion-watch/` is not used

> `/architect`, 2026-12-05, for `T-DESKTOP-ICEBOX` (`docs/TODO.md:24`). Read-only audit; this
> spec moves nothing. The move is a separate task.

## The answer

Of **196 tracked files / 57,010 lines** under `minion-watch/`, **22 files / 3,139 lines have no
caller** and go to an icebox. **5 files / 572 lines** leave the archive and join the feature that
imports them. The other **174 files / 53,871 lines** stay, and they are not the E33 app: they are
the operator's own running server, the page that server serves, and the suites the library's own
gates run. The E33 app itself is `minion-watch/tray/` — 7 files, 198 lines.

The cut is small because most of the tree is in use. The lever that would change the big numbers
is one question to the operator, in § What this spec does not decide.

## What was asked, in the operator's words

*"Be ruthless about cutting features or code out of the desktop that is not being used or
directly satisfying the users feature requirements. All cut functionality can be
iceboxed/archived for reference. When new features are being added, go into that icebox to see
if the code is available."*

## How a verdict was decided

| Verdict | Means |
|---|---|
| **KEEP-FEATURE** | Serves a feature in `docs/EPICS.md` § E33 — the glance (E33.3), the app and its settings pane (E33.4), or the 5-minute refresh (E33.5). |
| **KEEP-USED** | Not an E33 feature, but something outside `minion-watch/` uses it today. The caller must be one of: a skill, a hook, a script, `.agents.json`, a launcher, dotfiles, a LaunchAgent, cron, or the operator's running processes. |
| **ICEBOX** | Neither. It moves to `minion-watch/icebox/`. |
| **PROMOTE** | Archive code a current feature imports. It moves out of the archive to the feature. |

Two rules the operator set, applied throughout: **a doc that mentions a thing is not a use**, and
**a test that only tests a thing is not a use**. Tests follow what they test — a test of iceboxed
code is iceboxed with it.

## The verdicts, one per top-level item

| Item | Files | Lines | Verdict | Evidence |
|---|---|---|---|---|
| `tray/` | 7 | 198 | **KEEP-FEATURE** | The E33.3 glance. `tray/main.mjs:87` puts the icon up and `:63` shows the glance on one click. |
| `console/` | 56 | 21,537 | **KEEP-USED** | The operator's server serves it at `/`: `server/server_routes/console.py:61` resolves `<repo>/minion-watch/icebox/console`. The server's own counter records **9,504 page loads, last 2026-12-04**. `.agents.json:67-80` names its drivers as the `console-l0` and `console-contract` harness rungs. |
| `server/` | 39 of 40 | 11,548 | **KEEP-USED** | The operator's own server is running now from `server/iahp_server.py` (pid 27910, listening `127.0.0.1:4247`, started 11:20 today). The library calls it: `_shared/project_asks.py:158` does `GET {marker.server.url}/projects`, and `skills/claim/SKILL.md:208,218` tells an agent to run that tool. `.agents.json:57` names `server/iahp-server.sh` as the harness's `agentServerCommand`; `minion-watch/icebox/tests/test-e26-world.sh:15` starts it. |
| `server/server_routes/browser.py` | 1 | 178 | **ICEBOX** | Its 10 `/browser/*` routes are the extension's only client. The server's counter has **no `E27.1` row at all** — this route module has never served a request since counting began 2026-10-06. |
| `extension/` | 4 | 296 | **ICEBOX** | A Chrome side panel whose only peer is the server. Never called (the row above), and not loaded in any browser profile on this machine: no `Preferences` or `Secure Preferences` under Chrome, Brave, Chromium or Edge contains the string `iahp`. `docs/EPICS.md` § E27 has no `met` line for any of its five parts. |
| `tests/` | 67 of 70 | 20,016 | **KEEP-USED** | The library's own gates run them: `_shared/run-suites.sh:23` discovers every tracked `*test*.sh`, and `skills/skill-manager/scripts/check_refs.py:1390` globs `minion-watch/icebox/tests/test-*.sh` for its source-assertion check. The 3 files that go are listed below. |
| `tray.archive/` | 14 of 19 | 1,451 | **ICEBOX** | The old desktop app. Nothing imports it except `tray/main.mjs:6` and `tray/start.mjs:14`, and both of those references are repointed by this spec. Per-file table below. |

### The three `tests/` files that go

| File | Lines | Why |
|---|---|---|
| `tests/test-server-routes-browser.sh` | 553 | Drives the iceboxed `/browser/*` routes. Its own header names the epic: "E27 — the browser bridge". |
| `tests/test-browser-extension.mjs` | 556 | Drives `extension/panel.js` (`tests/test-browser-extension.mjs:14`). Nothing runs it: `run-suites.sh` discovers `*test*.sh` only. |
| `tests/test-e32-desktop-docs.sh` | 105 | Asserts the superseded E32 desktop wording. **It exits 1 today** (22 passed, 29 failed), so `_shared/run-suites.sh` is red on this row alone. Already logged as `T-E32-DOCS-TEST` (`docs/TODO.md:19`). |

## `tray.archive/`, file by file

`tray/main.mjs:6` imports `../tray.archive/usage/fetch-usage.mjs`, which imports `parse.mjs` and
`sources.mjs` (`usage/fetch-usage.mjs:1-2`). Those three, and the tests of them, are the only
files in the archive a current feature uses.

| File | Lines | Verdict | Evidence |
|---|---|---|---|
| `usage/fetch-usage.mjs` | 105 | **PROMOTE** | Imported by `tray/main.mjs:6`. Holds `snapshot()` — the five fetchers E33.3's glance shows. |
| `usage/parse.mjs` | 133 | **PROMOTE** | Imported by `usage/fetch-usage.mjs:1`. |
| `usage/sources.mjs` | 214 | **PROMOTE** | Imported by `usage/fetch-usage.mjs:2`. Also holds `saveKey` and `writePlan`, which E33.4's registration pane is the natural caller of. |
| `usage/parse.test.mjs` | 50 | **PROMOTE** | Tests `parse.mjs` and nothing else. |
| `usage/snapshot.test.mjs` | 70 | **PROMOTE, minus one test** | Its first test (`:9-55`) tests `snapshot()`. Its second (`:57-70`) asserts the archived `usage/main.mjs` refuses to start and that `../package.json` has no `usage` script — that test belongs to the icebox with the files it names. |
| `main.mjs` | 255 | ICEBOX | The old shell. `tray/main.mjs` is the new one. |
| `cli.mjs` | 124 | ICEBOX | The old `iahp open` command. |
| `iahp` | 4 | ICEBOX | A four-line wrapper around `cli.mjs`. |
| `policy.mjs` | 164 | ICEBOX | The old shell's menu, shortcut and port policy. |
| `instance.mjs` | 85 | ICEBOX | The old shell's single-instance claim. |
| `iconTemplate.png` | 5 | ICEBOX | Byte-identical to `tray/iconTemplate.png` (`cmp` says identical). `tray/` owns its own. |
| `package.json`, `package-lock.json` | 12 + 175 | ICEBOX | The old shell's manifest. `tray/package.json` is the feature's. |
| `usage/index.html`, `usage/main.mjs`, `usage/preload.cjs` | 80 + 14 + 8 | ICEBOX | The old usage window. `tray/glance.html` and `tray/glance-preload.cjs` are the new one. |
| `cli.test.mjs`, `policy.test.mjs`, `live-join.test.mjs` | 14 + 350 + 161 | ICEBOX | Tests of the iceboxed shell. |

## The icebox: where it lives and what it looks like

**One folder: `minion-watch/icebox/`.** `.agents.json:24` already names it — *"search the desktop
icebox (`minion-watch/icebox/`, or `minion-watch/tray.archive/` until the icebox exists) and reuse
what is there; code you reuse moves out of the icebox to the feature."* This spec makes the first
half of that sentence true and retires the second.

Inside it, **one folder per thing cut, each keeping its own relative layout**, so a file can be
lifted back with one `git mv` and no rewriting of imports:

```
minion-watch/icebox/
  README.md
  tray-shell/            the previous desktop app (tray.archive/ minus the promoted files)
  browser-bridge/
    extension/                        the Chrome side panel
    server/server_routes/browser.py   the ten /browser/* routes only it called
    tests/test-server-routes-browser.sh
    tests/test-browser-extension.mjs
  stale-tests/
    test-e32-desktop-docs.sh
```

**`server/server_browser.py` stays in `server/`.** It is not iceboxed, because three live callers
import it: `server/iahp_server.py:58` and `:654` (`ensure_pair` at startup),
`server/server_routes/sessions.py:50` and `:152` (`browser_holder` in the sessions payload, which
`console/src/panels/sessions.ts:139,168` renders), and `server/server_routes/browser.py:11`. Only
the route module goes. Once it is gone, most of `server_browser.py`'s functions have no entry
point left; cutting them is an edit inside a kept file and a separate task, not a move.

## `icebox/README.md`

> # iahp desktop icebox
>
> Code that was cut from `minion-watch/` because nothing used it, kept for reuse. Nothing here
> runs, and nothing here is tested by the suite. Before you write new desktop code, look here
> first: the previous desktop app is in `tray-shell/` (its shell, its CLI, its old usage window),
> the Chrome side panel and the server routes only it called are in `browser-bridge/`, and a
> retired docs test is in `stale-tests/`. To reuse a file, `git mv` it out to the feature that
> needs it and fix its imports in the same commit — code that is used does not live in the
> icebox. `docs/specs/desktop-icebox.md` records why each item was cut.

## Move order

Each step is one commit, and each commit updates the references it breaks — the table below lists
them. The
gate refuses a commit with a new dangling citation, so a move and its reference updates cannot be
split.

0. **Give `tray/` its own Electron, first.** `tray/start.mjs:14` finds Electron at
   `../tray.archive/node_modules/.bin/electron`; `tray/node_modules` does not exist. Run
   `npm install` in `minion-watch/tray/` (`tray/package.json:10` already declares
   `electron ^45.2.1`, and `.gitignore:83` already ignores `node_modules/`), start the app once,
   and confirm the icon appears. **Until this is done the archive cannot move** — it holds the only
   Electron on disk, and moving it would stop the shipped feature from starting.
1. **Promote the five usage files** to `tray/usage/`; repoint `tray/main.mjs:6` to
   `./usage/fetch-usage.mjs`; drop `snapshot.test.mjs`'s second test. Start the app and click.
2. **Create `icebox/` and its README; fold `tray.archive/` into `icebox/tray-shell/`**; delete the
   archive candidate from `tray/start.mjs:14`; repoint `_shared/shell-l0-probe.py:18`,
   `_shared/shell-l0.test.py:70` and `.gitignore:78`; update the `tray.archive` citations; add the
   two gate exclusions below; re-ratchet.
3. **Move the browser bridge** (`extension/`, `server/server_routes/browser.py`, the two suites).
   Confirm with a fixture server on a scratch port that the server still starts and `/health`
   answers — `discover_routes()` globs `server_routes/`, so a missing module is a missing route.
   Never 4247.
4. **Move `test-e32-desktop-docs.sh`** to `icebox/stale-tests/`; close `T-E32-DOCS-TEST`.
5. **Run the full suite once** (`_shared/run-suites.sh`). It should be green on that row for the
   first time since E33.1 re-encoded the desktop docs.

## Every reference that breaks, and how each is handled

| # | Reference | Breaks how | Handling |
|---|---|---|---|
| 1 | `tray/main.mjs:6` | Imports `../tray.archive/usage/fetch-usage.mjs` | Repoint to `./usage/fetch-usage.mjs` in the promote commit (step 1). |
| 2 | `tray/start.mjs:14` | Electron candidate `../tray.archive/node_modules/.bin/electron` | Step 0 installs Electron into `tray/`; step 2 deletes the candidate. |
| 3 | `_shared/shell-l0-probe.py:18`, `_shared/shell-l0.test.py:70` | Guard string `minion-watch/tray.archive/cli.mjs` | Repoint both to the icebox path in step 2. The guard's job — refuse to launch the old shell — is unchanged. `skills/_shared` is a symlink to `_shared`, so these are one file, not two. |
| 4 | `.gitignore:78` | `minion-watch/tray.archive/node_modules/` | Update the path, or delete the line: `.gitignore:83` (`node_modules/`) already covers it. |
| 5 | `_shared/run-suites.sh:23-26` | Discovers `git ls-files -- '*test*.sh'`, so it would start running iceboxed suites | Add an icebox exclusion beside `^synced/` and the five forwarders. A gate that runs tests of code nothing ships is a red row nobody owns. |
| 6 | `skills/skill-manager/scripts/check_refs.py:1390` | Its source-assertion population globs `minion-watch/icebox/tests/test-*.sh`; two suites leave it | Widen the glob to the icebox path in the same commit. A gate that quietly stops examining a suite is the failure that check exists to prevent (`docs/specs/minion-watch.md` § 4). |
| 7 | The citation gate | `_shared/git-hooks/pre-commit` runs `check_refs.py` under `_shared/gate-records.sh`; a citation whose target does not exist is a new finding and refuses the commit | Update every citation to a moved path **in the same commit as the move**, then `_shared/gate-records.sh --ratchet` with `_shared/refs-baseline.txt` updated. The citations that name a moved path: `docs/ARCHITECTURE.md:567`, `docs/REQUIREMENTS.md:199`, `docs/VISION.md:112`, `docs/FEATURES.md:30`, `docs/EPICS.md:8420`, `docs/specs/minion-watch.md:47,51,71,312,314` (all `tray.archive/`); `REVIEW.md:27` (`tray.archive/main.mjs:163`); `REVIEW.md:134` and `docs/specs/minion-watch.md:70,76,329` (`extension/`); `docs/EPICS.md:7903` (`extension/`, `server_browser.py`); `docs/specs/minion-watch.md:138` (`server_browser.py` — the file stays, the row's list of importers changes); `minion-watch/icebox/tests/test-server-routes-inject.sh:301` (a comment naming `extension/panel.js`; its assertion at `:339` tests the server's own origin policy and keeps passing); `docs/TODO.md:19` (the row naming the stale test). **Which of these the pointer check actually flags is unmeasured** — the gate takes 15–25 minutes and was not run for this audit. Treat the list as "every citation that names a moved path" and update all of them. |
| 8 | `_shared/test-budget.sh:64` | Its test/product ratio counts all tracked `.py/.sh/.ts`; two suites leave | The reading changes by 658 lines on the test side. Nothing breaks. |
| 9 | `.agents.json:85-87` | The `server-http` rung's driver is `minion-watch/icebox/tests/test-server-*.sh`; one suite leaves that glob | No edit needed — other suites still match. The rung loses one suite. |
| 10 | `justfile:3,26,32,41,45,52` | Names `server/` and `console/` only | Nothing moves; no edit. |

## What this spec does not decide

- **Whether the operator still wants the server and the page it serves.** They are 33,085 lines of
  the 53,871 kept, they are not an E33 feature, and the only reason they stay is that the
  operator's own server is running and the page was loaded 9,504 times, last yesterday. Most of
  the 20,016 lines of kept suites exist to test them. If the dashboard is dead, `server/` +
  `console/` + their suites go to the icebox in one move and the desktop drops to a few hundred
  lines of app plus whatever suites survive. That is a product question, and this spec does not
  answer it — it names the lever.
- **The seven route modules the server has not served since 2026-10-20** (`sendlog`, `candidates`,
  `usage`, `questions`, `laya`, `inject`, `decisions`). They are loaded by the running process and
  reachable from the page it serves, so they are KEEP-USED here. The measurement is in § Evidence
  for whoever cuts them later.
- **`server_browser.py`'s unreachable functions** once its route module leaves.
- **Anything about E33.4's login design** (`docs/specs/desktop-agent-login.md`, another agent's
  file) beyond the note that `usage/sources.mjs` already holds `saveKey` and `writePlan`.

## Evidence

Every number below was measured on 2026-12-05 in this checkout.

**Population.** `git ls-files minion-watch` → 196 files; lines counted per file, so a binary such
as `iconTemplate.png` contributes a few lines. Totals: `tray/` 7/198, `console/` 56/21,537,
`server/` 40/11,726, `tests/` 70/21,230, `extension/` 4/296, `tray.archive/` 19/2,023.

**The operator's server is running.** `ps aux` shows
`…/Python … /Users/user/src/iahp/minion-watch/icebox/server/iahp_server.py` (pid 27910); `lsof -nP
-iTCP:4247 -sTCP:LISTEN` shows that pid listening on `127.0.0.1:4247`. Port 4247 was read, never
bound, called or stopped. Two further `iahp_server.py` processes are another agent's fixture
servers.

**What the server has actually served.** The server counts every request it serves, by route
module, in `.git/iahp-server/usage-counts.json` (`server/iahp_server.py:402` calls
`server_usage.record_request`; the source is the `X-Iahp-Source` header or the module's default).
Counting began 2026-10-06. Fixture servers write to their own runtime directory, so this file is
the operator's server.

| Part | Route module | Requests | Last served | Source |
|---|---|---|---|---|
| E15.25 | `console.py` (the page) | 9,504 | 2026-12-04 | page load |
| E15.1 | `config.py`, `projects.py` | 4,313 | **2026-12-05** | console, server start, harness |
| E15.16 | `daemons.py` | 274 | 2026-12-03 | console |
| E15.6 | `reap.py` | 590 | 2026-12-03 | console |
| E15.4 | `sessions.py` | 247 | 2026-12-03 | console |
| E15.2 | `board.py` | 129 | 2026-12-03 | console |
| E15.18 | `schedule.py` | 96 | 2026-12-03 | console |
| E15.7 | `apocrypha.py` | 54 | 2026-12-03 | console |
| E15.20 | `connectors.py` | 44 | 2026-12-03 | console |
| E15.10, E15.19, E15.22, E15.24, E15.26, E15.29, E24.1 | `decisions`, `inject`, `laya`, `usage`, `sendlog`, `questions`, `candidates` | 4–29 each | 2026-10-20 | mixed |
| **E27.1** | **`browser.py`** | **absent — never served** | — | — |

**No request from source `skill` was ever recorded**, so `_shared/project_asks.py`'s HTTP call
(`:158`) has never run against this server. Its `ask` verb writes a file the server settles on its
own loop (`server/server_daemons.py:1102-1232`), which is not an HTTP request and so is not
counted. The KEEP-USED verdict for `server/` rests on the running process, the harness command and
the skill's instruction — not on that counter.

**The extension is not installed.** No `Preferences` or `Secure Preferences` file under
`~/Library/Application Support/{Google/Chrome,BraveSoftware/Brave-Browser,Chromium,Microsoft Edge}`
contains the string `iahp`.

**The stale test is red.** `bash minion-watch/icebox/tests/test-e32-desktop-docs.sh` → 22 passed, 29
failed, exit 1.

**No LaunchAgent or cron starts anything in `minion-watch/`.** `~/Library/LaunchAgents` holds eight
plists, none of them iahp; `crontab -l` reports no crontab.

**No skill tells an agent to use the console or the extension.** `rg` over `skills/` and `claude/`
finds no instruction to open either. `skills/claim/SKILL.md:208,218` instructs an agent to run
`_shared/project_asks.py`, which talks to the server — that is the server, not the console.
