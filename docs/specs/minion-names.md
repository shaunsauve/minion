# Minion's own names and folders: retire `iahp`, one app-data home (T-IAHP-SCRUB)

**What this is.** Every name Minion still carries from the monorepo it was carved out of, and the one-time move that retires them: the data folder, the environment variables, the bundle id, the Windows host name, comments, tests and docs. The operator widened it the same day to the folders themselves. Each kind of file goes where macOS keeps that kind, nothing stays in `~/.config`, and there are no dot-folders in HOME.

**Asked.**
- Operator, 2026-12-20: *"we scrubbed iahp term from the project"*.
- Operator, 2026-12-27: *"why in iahp usage? we already decided to irradicated references to iahp for this proj"*.
- Operator, 2026-12-27: *"just get rid of iahp, and also reconsider the directories we're using. a build or dist is typical dir for keeping stuff to run, why is .config beinfg used for non-config stuff"*.

**Decided by the operator and pm, 2026-12-27.**
- Every reference goes, comments, tests and docs included. Old `IAHP_*` names get no alias. The only `iahp` text that may survive is the one-time migration's read of the old data. Anything else that truly cannot go is listed with its reason (§ What keeps the old name).
- (a) The data folder is `~/Library/Application Support/Minion`. `minion-watch` merges into it and that name is retired.
- (b) One company id, `com.snowcreeksoftware`. The appId and the native host name are both `com.snowcreeksoftware.minion`.
- (c) `~/.minion/skill-tally` moves into the same folder.
- (d) The `~/src/iahp/...` tally source is removed.
- (e) Every location is defined once, in one module that `tray/`, `bin/minion` and the plugins import.
- (f) The done-check grep covers `docs/specs` and `website/`.
- The website link `shaunsauve.github.io` is the product's real site and stays. Usage-alert logging is out of scope.

**Root cause** (from `docs/TODO.md` T-IAHP-SCRUB). The 2026-12-20 decision was written as T-KEYCHAIN-NAME, the keychain only, and that task said "do not rename `~/.config/iahp-usage`, `IAHP_*`, or `appId`". `README.md:103`, `docs/release/DEVELOPER-NOTES.md` § Frozen names and minion-appstore S3 then called the names frozen, so new work kept adding to them. The same narrowing let `~/.minion` (a HOME dot-folder, the same class of mistake as `~/.config`) and the `minion-watch` folder name through.

**Status.** Proposed, not built. Architect, 2026-12-27. Measured on this Mac read-only: folder listings by name only, no file contents. The coordinator's audit of leftover names and misplaced folders (pattern 1 and pattern 2) is folded in.

## The promises

1. Minion's code, tests and docs name Minion, never `iahp`. The one exception is the migration module, which must name the old folders to find them.
2. An existing install keeps everything: account logins (files and keychain), usage history, hub records, plugin data, settings, the skill tally, browser pairing. It moves once, at the first start of the new build, and the operator does nothing.
3. Each kind of file lives where macOS keeps that kind:
   - app data in `~/Library/Application Support/Minion`;
   - logs in `~/Library/Logs/Minion`;
   - throwaway caches in `~/Library/Caches/Minion`;
   - build output in the repo.

   Nothing lives in `~/.config`, in a HOME dot-folder or in `/tmp`.
4. Each location and each id is written down once, in `tray/places.mjs`.
5. One environment variable isolates a test or agent launch completely: `MINION_DATA_DIR`.

## Rules that must always hold

- **N1. One home, never two.** At any moment Minion reads one app-data folder. It never merges, falls back or "also checks" an old one. Only the migration module reads an old folder, and only to move it.
- **N2. The move is atomic per step and resumable.** Each step is a single `rename(2)` or an idempotent copy. A crash at any point leaves a state the next start recognises and finishes. Nothing is deleted until its copy is in place.
- **N3. Nothing is overwritten.** A name that exists in both a source and the destination stops the move. The only exception is the stale `extension/` folder (§ Migration step 4). Minion then runs on nothing until the operator acts (§ The move fails partway).
- **N4. An override never migrates.** With `MINION_DATA_DIR` set, Minion uses that folder exactly as given. It does not migrate, register browser hosts (hub H17) or post notifications.
- **N5. A retired variable stops the launch.** If any environment variable whose name starts with `IAHP_` is set, `main.mjs`, `bin/minion` and the hub relay exit non-zero with one line naming the replacement (`IAHP_USAGE_ROOT is retired; use MINION_DATA_DIR`). Dropping the old names without this would make a stale `IAHP_USAGE_ROOT=/tmp/x` launch fall through to the operator's real data.
- **N6. Running agents are not moved out from under.** An agent started with `CLAUDE_CONFIG_DIR`, `CODEX_HOME` or `GEMINI_CLI_HOME` inside the old `homes/` keeps writing there. Claude Code refreshes its token into the keychain item hashed from that path. So the move waits while any such process runs (§ The gate).
- **N7. The tools never create the home.** `bin/minion` (`mcp`, `browser`, `host`, `install`) and the hub relay resolve the home without Electron and never `mkdir` it. Only the app's start creates it. Otherwise a CLI call before the app's first new start would make "both exist".
- **N8. The socket path fits.** `<data dir>/hub.sock` is at most 104 bytes. On this Mac it is 55 (`/Users/user/Library/Application Support/Minion/hub.sock`). The fixed part is 51 bytes, which leaves 53 for the short user name. The existing `checkPath` in `tray/hub/socket.mjs` stays and names `MINION_DATA_DIR`.
- **N9. A path with a space is quoted everywhere.** `Application Support` has a space. Paths under it go into shell text in several places:
  - account homes as `CLAUDE_CONFIG_DIR` (scheduler one-liners, resume commands, host wrappers, `GEMINI_CLI_HOME='…'`);
  - the skill-tally command in injected instruction lines.

  Every place that writes a path into shell text goes through `quote()` or `q()`. That is already true of `tray/plugins/tmux.mjs` `quote`, `tray/plugins/agents/ended.mjs:48`, `tray/hub/register.mjs` `q` and `sources.mjs:306`. A test pins it with a root that has a space.
- **N10. One definition per location and id.** `tray/places.mjs` imports nothing but `node:os` and `node:path`, so the sandboxed plugins can import it. Today the data root is defined 5 times, userData twice, the log folder twice and `~/.minion` 3 times, and the agents plugin keeps a "twin". Shell scripts derive their folder from their own location (`$(dirname "$0")`), never from a path written into them.

## The folders, by kind

| Kind | Today | New | Why |
|---|---|---|---|
| App data: accounts, plans, levels, history, hub records, account homes, host wrappers | `~/.config/iahp-usage/`: `accounts.json`, `levels.json`, `history/`, `homes/`, `hub/`, `hub/bin/`, `skilluses/` | `~/Library/Application Support/Minion/`, with the same names inside | macOS keeps an app's own data in Application Support. `~/.config` is for hand-edited config and holds none here. |
| App data: Electron userData (settings, plugin state, projects, the Load-unpacked extension copy, Chromium session data with grok.com sign-ins) | `~/Library/Application Support/minion-watch/` | the same `~/Library/Application Support/Minion/` | One home, one product name on disk. `Minion` is Electron's own default for `productName` `Minion`. The `app.setPath("userData", …minion-watch)` pin (`main.mjs:99`) and the twin in `hub/ops.mjs:121` go, and userData equals the data dir. The two folders share no names except a stale `extension/` (§ Migration). |
| Skill tally: scripts and log | `~/.minion/skill-tally/` (`skills/inject.mjs:10`, `skill-tally.sh:12`, `skill-tally.ps1:30`) | `<data dir>/skill-tally/` | No dot-folders in HOME (c). The scripts find their folder from `$0` / `$PSScriptRoot`. The injected line quotes the path (N9). |
| MiniMax key command | the implicit `~/.minion/minimax-key` (`sources.mjs:241`; on this Mac a symlink the operator made) | `<data dir>/minimax-key`, or `MINION_MINIMAX_KEY_CMD` as today | Same rule. Migration moves the symlink itself, so it still points where the operator aimed it. `~/.minion` is then removed if it is empty. |
| Hub socket | `~/.config/iahp-usage/hub.sock` (39 bytes) | `<data dir>/hub.sock` (55 bytes here) | Under the limit (N8). It stays beside the data it guards, so `MINION_DATA_DIR` isolates the socket too. |
| Logs | `~/Library/Logs/Minion/` (`main.mjs:61`, `boot.mjs:18`; `debug.log` is there now) | unchanged, defined once | Already right. Under an override: `<MINION_DATA_DIR>/Logs`. |
| Dev-run log | `/tmp/minion.log` (`justfile:4`); `%TEMP%\minion.log` (`platform.mjs:293`) | `~/Library/Logs/Minion/dev.log` | Logs go where Console.app looks, not in `/tmp`. |
| Caches | `catalog-cache.json`, `catalog-readmes/`, `plugin-downloads/` in userData (`main.mjs:1546`, `:1570`) | `~/Library/Caches/Minion/`, same names | Each is refetched when missing. Under an override: `<MINION_DATA_DIR>/Caches`. |
| Looks like a cache, is not | Chromium's `Cache/`, `Code Cache/`, `GPUCache/`… in userData; the `extension/<pack>` copy; `skilluses/` | stay in app data | Electron keeps Chromium's caches with `sessionData`, which also holds `Partitions/` (grok.com sign-in cookies) and `Local Storage`. Purging Caches must never sign anyone out. The extension copy is the folder a browser loaded with Load unpacked, so it must not vanish. `skilluses/` is a "durable cache" by its own spec (minion-skills S48); the audit's suggestion to class it as a cache is declined for that reason. |
| True config | `appearance.json`, `alert-state.json` (its settings half), `plugins.json`, `projects.json` in userData; `levels.json` (a mirror of appearance for the relay, `main.mjs:197`) in the data root | stay in app data | These are the operator's settings, written by the app's own UI. On macOS that is Application Support. `~/Library/Preferences` belongs to `cfprefsd` plists, not JSON. Nothing is hand-edited, so nothing belongs in `~/.config`. |
| Windows host stubs | `host-<browser>.exe` and `.json` written beside `scriptPath`, inside `tray/bin` (`platform.mjs:146–147`). That folder is read-only under Program Files. | `%LOCALAPPDATA%\Minion\hub\bin` | Generated binaries go in per-machine app data, as darwin's wrappers go in `<data dir>/hub/bin`. |
| Build output | `tray/dist/` (`just dist` → `npm run dist` → electron-builder `directories.output: "dist"`, gitignored) | unchanged | The repo's build folder is the right home for runnable output. |
| Extension packs | `extension/apps/chromium` and `extension/apps/firefox` (tracked; `extension/scripts/pack.sh` copies `lib/` into both; no build step). Packaged app: `Contents/Resources/extension/apps` (`extraResources`), copied to `<userData>/extension/<pack>`. | checkout unchanged; packaged copy → `<data dir>/extension/<pack>` | A checkout loads `extension/apps/chromium` directly, which is what `refreshPacks` already does. |
| Old app's userData | `~/Library/Application Support/iahp-tray/` (Chromium files only, by name). The audit's `~/.config/iahp-tray` does not exist on this Mac. | not touched by code | The monorepo's tray app made it before the carve-out. No Minion code reads or writes it (§ Forks). |

**Windows**, one line each:
- App data: `%APPDATA%\Minion` (Electron's `appData` + `productName`), including `secrets\` (the DPAPI files, `platform.mjs:401`).
- Generated binaries: `%LOCALAPPDATA%\Minion\hub\bin`.
- Caches: `%LOCALAPPDATA%\Minion\Cache`.
- Logs: `%LOCALAPPDATA%\Minion\Logs`.
- Hub: the named pipe `\\.\pipe\minion-<16 hex>` (`platform.mjs` `hubAddress`), unchanged.

Windows is not shipped, so it has no installs to migrate.

**`tray/places.mjs`, the one module (e).** It finds the home without Electron.
- `dataDir()` returns `MINION_DATA_DIR` when set. Otherwise it returns `path.join(os.homedir(), "Library", "Application Support", "Minion")` on darwin and `path.join(process.env.APPDATA, "Minion")` on win32.
- `logsDir()`, `cacheDir()`, `binDir()` (generated host wrappers and stubs), `tallyDir()`, `hubSocket()` and `homesDir()` follow the table.
- `HOST_NAME` and `APP_ID` (`com.snowcreeksoftware.minion`, read from `tray/package.json` `build.appId`, which electron-builder needs and which stays the one literal).
- `retiredEnv(env)` (N5).

Callers:
- `main.mjs` sets userData from it.
- `boot.mjs`, `sources.mjs`, `history/store.mjs`, `skills/uses.mjs`, `skills/inject.mjs`, `hub/register.mjs`, `hub/ops.mjs`, `hub/mcp.mjs`, `hub/host.mjs`, `hub/socket.mjs`, `platform.mjs` and `bin/minion` import it.
- The agents plugin imports it in place of its twin (`plugins/agents/logs.mjs:70–72`; the twin existed only to avoid pulling in the usage module).
- The plugin manifest's declared read path (`plugins/agents/package.json:43`) becomes `~/Library/Application Support/Minion/homes`. It is a declaration the plugin host checks, so it stays a literal and a test asserts it equals `homesDir()` with `~` folded.

## Migration

It runs in `main.mjs` first: before `claimHub`, history, accounts, plugins and registration, and right after userData is set. It lives in one module, `tray/places/migrate.mjs`, the only file in `tray/` that names an old folder. Its test builds the old paths from the module's exported constants, so the test file names none.

**Sources**, on darwin, default home only:
- `OLD_DATA` = `~/.config/iahp-usage`
- `OLD_USERDATA` = `~/Library/Application Support/minion-watch`
- `OLD_DOT` = `~/.minion` (only `skill-tally/` and `minimax-key` are Minion's)

**Destination:** `NEW` = `~/Library/Application Support/Minion`, plus `~/Library/Caches/Minion` for the three caches.

### States at start

| Seen | Meaning | Action |
|---|---|---|
| `MINION_DATA_DIR` set | test or agent launch | none (N4) |
| `NEW` absent, no source present | fresh install | create `NEW` (0700); done |
| `NEW` absent, any source present | not yet moved | gate, then steps 1–7 |
| `NEW` present with `NEW/.incoming/` | crashed while draining | resume at step 4 |
| `NEW` present, `NEW/.migration.json` says `step < 7` | crashed after a rename | resume at the recorded step |
| `NEW` present, a source present, no journal | something else made `NEW` | If `NEW` holds no regular file (empty folders only), remove those folders and migrate. Otherwise it is a conflict: stop (§ Both homes exist). |
| `NEW` present, no source, journal done or absent | moved | none |

### The gate (N6)

Before step 1, two checks.

- **Old app running.** Ping `OLD_DATA/hub.sock` with the existing `askHub` `ping`. If it answers, an older Minion is running. This start logs `migration: an older Minion is running; quit it and open Minion again` and quits. The old one keeps working, so the operator is never left with nothing.
- **Agents using old homes.** Look for the user's own processes whose environment names a path under `OLD_DATA/homes/`, using `ps -E -ww -o pid=,command= -U <uid>`. macOS shows the environment of the user's own processes. If any exist, the move is deferred:
  - Minion runs this session on the old layout, the two folders it uses today. That is one home.
  - The resolver reports `pending` with the pids.
  - The Accounts page shows one line: "Minion will move its data the next time it starts with no agents using Minion accounts (N running)."
  - Each start checks again. No timer runs, and nothing moves mid-session.

### Steps

The journal is `NEW/.migration.json` (0600): `{from: [...], step, keychain: {...}}`. It is written with `writeFileAtomic` before each step.

1. **Re-key logins (copy only).**
   - For each `claude` account in `OLD_DATA/accounts.json`:
     - read keychain service `claudeService(OLD_DATA/homes/<id>)` (`sources.mjs:34`, `"Claude Code-credentials-" + sha256(home)[0:8]`);
     - write the same secret to `claudeService(NEW/homes/<id>)`;
     - read it back and compare.
   - For each account with a leftover `iahp-plan` item, copy it to `minion-plan` if that is empty.

   A failure aborts with nothing moved. The new items are harmless orphans until the next try overwrites them. This step exists because Claude Code finds its login by hashing `CLAUDE_CONFIG_DIR`. Moving `homes/` without it would sign out every Claude account.
2. **`rename(OLD_USERDATA, NEW)`.** It is atomic on one volume. If `OLD_USERDATA` is absent, `mkdir NEW`.
3. **`rename(OLD_DATA, NEW/.incoming)`.** It is atomic. From here the old data path no longer exists, everything is under one folder, and N1 holds even mid-move.
4. **Drain.** `rename` each entry of `.incoming` to `NEW/<entry>`.
   - `hub.sock` is unlinked, never moved. It is a dead socket, and the app binds a new one.
   - `extension/` is the one allowed collision. It is a stale pack copy from an earlier T-EXT-EASY build and is refreshed from the bundle anyway. If `NEW/extension` exists, the `.incoming` one goes to `~/.Trash`.
   - Any other existing name stops the move (N3).
   - When `.incoming` is empty, `rmdir` it.

   Then the same per-entry rename runs for two more moves:
   - the three caches from `NEW` to `~/Library/Caches/Minion`;
   - `OLD_DOT/skill-tally` to `NEW/skill-tally` and `OLD_DOT/minimax-key` to `NEW/minimax-key`. The rename moves the symlink itself, not its target. `OLD_DOT` is removed only if it is then empty; anything else the operator put there is left.
5. **Browser hosts.** Nothing is rewritten by hand.
   - `hub/bin/host-<browser>` moved with the drain, and its text names `execPath` and the entry, not the root (`register.mjs` `wrapperText`).
   - `registerBrowserHosts` runs right after migration at the same start. Its manifest `path` is `<NEW>/hub/bin/host-<browser>`. The bytes differ, so it rewrites `com.snowcreeksoftware.minion.json` in each installed browser (H14).
   - A browser that tried the host in the moment between the move and the rewrite retries (L5 behaviour).
   - In each `…/NativeMessagingHosts/`, a `com.iahp.minion.json` is removed only if it parses, its `name` is `com.iahp.minion`, and its `path` is under `OLD_DATA/hub/bin/` or is a `host-<browser>` wrapper Minion wrote. Anything else under that name is left. This replaces hub spec row 84 and § Proposed, not built line 345.
6. **Skill tally line.** The injected instruction lines in the operator's `CLAUDE.md`, `AGENTS.md` and `GEMINI.md` files still name `~/.minion/skill-tally/skill-tally.sh`. Minion writes those files only on confirm (minion-skills: "Nothing is written until you confirm"). So migration does not edit them. The Skills page shows each such target as **Update** (the existing confirm flow), which rewrites the line under its marker to the new, quoted path. Until then the old line finds no script and is ignored, as its own text says ("If the file is missing … ignore it"). The log already moved, so no count is lost; only counts between the move and the update are missed.
7. **Clean up.** Delete the old keychain items copied in step 1 (`claudeService(old home)` and `iahp-plan`). A leftover is harmless, and the next start retries. Write `step: 7` and log one line: `migration: moved the old data folders into Application Support/Minion`.

### Both homes exist

`NEW` holds files and a source still exists, with no journal. The migration itself cannot cause this; it takes a hand copy or a build that wrote `NEW` before this spec. Minion does not merge and does not pick a winner silently. It opens the app window on one card:

> Minion found data in two places and has not moved either. [Show both in Finder] [Use Application Support/Minion]

The second button moves the source to `~/.Trash/minion-<name>-<time>` (`moveIntoFolder`, `platform.mjs`) and continues. No data is deleted.

### The move fails partway

Each step is one rename or an idempotent copy, so "partway" means between steps. The journal plus the state table resumes at the next start.

A step that fails with an error leaves the journal at that step. Minion shows the same single card with the error (`homes: EACCES`) and the folders involved. It does not start the hub, refresh or plugins until a retry succeeds.

`EXDEV` (the home folder is on another volume than `~/.config`) replaces steps 2–4 for that source with a copy:
1. Copy the source to `NEW/.incoming.copy`.
2. Check the copy by file count and byte total.
3. Rename it into place.
4. Send the source to `~/.Trash`. It is never deleted.

### What the tools do before the move

`bin/minion` and the relay call `layoutState()` from `migrate.mjs`, a read-only `stat`, and never move anything (N7).
- `mcp` and `browser` answer `Open Minion once so it can finish moving its data` when `NEW` is missing and `OLD_DATA` exists.
- `install --browser` refuses with the same line.
- `host` exits non-zero, and the browser retries.

### Agent configs and MCP entries

None in the repo names the data folder:
- `tray/bin/minion` prints `claude mcp add minion -- <bin> mcp` and `[mcp_servers.minion]` with the bin path only.
- `tray/plugins/tmux.mjs` `writeMcpMinionJson` writes the bin path.
- A search of `~/src/dotfiles` and `~/src/iahp` for `iahp-usage|IAHP_USAGE_ROOT` finds nothing.
- Account paths are computed at run time from `homeOf()` (`sources.mjs:32`), never stored in `accounts.json`; `launchEnv` is built per call (`main.mjs:941`). No stored record needs rewriting.

What does name it:
- `.agents.json` `harness.isolatedLaunch`, `isolatedLaunchNote` and the isolation proof (`IAHP_USAGE_ROOT`, `IAHP_CLI_HOME`, `IAHP_LOG_ROOTS`, `IAHP_FAKE_USAGE`, `IAHP_USAGE_TRASH`) become `MINION_*`. `.agents.json` is pm's file; slice 2 hands pm the exact lines.
- `tray/plugins/agents/package.json:43`, covered above.

## Environment variables

Renamed, with no alias. N5 trips on any leftover.

| Old | New | Set by |
|---|---|---|
| `IAHP_USAGE_ROOT` and `MINION_USER_DATA` | `MINION_DATA_DIR`: the whole app-data folder; logs and caches go under it too | 30 test files, `tray/hub/fixture.mjs`, `live-s3b/s4/s5.mjs`, `.agents.json` harness, `hub/ops.mjs:121`, `boot.mjs:18` |
| `IAHP_USAGE_TRASH` | `MINION_TRASH`. Not `MINION_TRASH_DIR`, which `platform.mjs` already passes to its PowerShell child. | `accounts.test`, `import.test`, `renewals.test` |
| `IAHP_LOG_ROOTS` | `MINION_LOG_ROOTS` | `history/logs.mjs:68`, harness |
| `IAHP_FAKE_USAGE` | `MINION_FAKE_USAGE` | `main.mjs:125`, harness |
| `IAHP_SKILL_TALLY` | removed along with the foreign tally source (d); `MINION_SKILL_TALLY` only if a test needs it | `main.mjs:907`, `:963` |
| `IAHP_SHOW_USERDATA` | `MINION_SHOW_DATA_DIR` | `main.mjs:101` |
| `IAHP_CLI_HOME` | `MINION_CLI_HOME` | `sources.mjs:598`, `:608`, harness |
| `IAHP_GROKWEB_PROBE`, `IAHP_FAKE_GROKWEB` (spec text only, `minion-accounts.md`) | `MINION_GROKWEB_PROBE`, `MINION_FAKE_GROKWEB` | docs |

The icebox's own `IAHP_SERVER_*`, `IAHP_CONSOLE_DIR` and the rest belong to the icebox server (§ Forks).

## Ids

- **appId `com.iahp.minion.app` → `com.snowcreeksoftware.minion`** (b).
  - **Where.** `tray/package.json:32`, the one literal. `platform.mjs:685` `APP_USER_MODEL_ID` reads `APP_ID` from `places.mjs`.
  - **The host name.** It is now the same string as the native host name. They live in different namespaces, a bundle id and a NativeMessagingHosts name, so they do not collide. minion-appstore's worry (row 62) is answered by "one company id".
  - **Notifications.** Notification Center keys permission and alert style by bundle id. The new id is a new app there: the first alert may ask again, the operator's style resets, and an old "Minion" row stays in System Settings until macOS prunes it.
  - **TCC.** Any Automation or Accessibility grant keyed to the bundle is asked again.
  - **Keychain.** No effect. Minion writes through `/usr/bin/security` (`platform.mjs` `securityStdin`), whose items trust the tool, not the app. The build is ad-hoc signed (`identity: "-"`), so no ACL names the bundle anyway.
  - **userData.** No effect. It is set from `places.mjs`.
  - **Order.** It must land before any Developer ID, notarized or Store build, because once a signed id ships every user's grants hang on it. T-SHIP-SIGN is cancelled (2026-12-20), so now is the cheapest moment. Superseded in minion-appstore: §5, S3, row 62, the Bad at 73 and decision row 115.
- **Windows `HOST_NAME` `com.iahp.minion` → `com.snowcreeksoftware.minion`** (`platform.mjs:77`, used at `:151` and `:158`). It is read from `places.mjs`, so one constant names the host on every platform; `register.mjs:18` and `bin/minion:89` read it too. This is a functional bug today, not only a name: the extension connects to `com.snowcreeksoftware.minion` (`extension/lib/background.js:188`), so a Windows install registers a host the extension never asks for. No Windows install exists (minion-platform P6 found no hive holding it), so the registry needs no cleanup. minion-platform P6 (lines 44–50) is amended to the snowcreek name and four registry keys.
- **Firefox gecko id.** The code is already right. `extension/apps/firefox/manifest.json:7` declares `minion@snowcreeksoftware.com`, and `tray/hub/host.mjs:79` reads it from there. Only the docs are wrong: minion-hub H16 (line 33), (e) at line 177 and slice C at 221. They become `minion@snowcreeksoftware.com`. Line 224's `com.iahp.minion.json` becomes the snowcreek name, and the line-243 caveat goes.
- **Stale `com.iahp.minion.json` manifests:** removed by migration step 5, under its proof-of-ownership test.
- **`iahp-plan` keychain service** (`sources.mjs:17` `LEGACY_SERVICE`): emptied by migration steps 1 and 7. The read path at `sources.mjs:210–215` and the delete at `:166` go; only `migrate.mjs` names it.

## Other leftover names (audit pattern 1)

These are not `iahp` but the same class: names from before the product or from the operator's private setup, shipped in product code or public docs.

| Where | Fix |
|---|---|
| `tray/skills/injectables.mjs:28,30`; `main.mjs:906–907,963` | Remove the `~/src/iahp/_shared/skill-tally.log` source, its `foreignName: "iahp"` and `IAHP_SKILL_TALLY` (d). The tally reads Minion's own log, plus any library `_shared/skill-tally.log` found by the existing project and `~/.claude/skills` roots. |
| `tray/skills/roots.mjs:25,110`, `skills/ledger.mjs:28`, `skills/accounts.mjs:20` (comments naming `claudex`) | Say "a Claude Code launch with `CLAUDE_CONFIG_DIR`". |
| `docs/specs/minion.md:123–149`, `minion-skills.md:14,29,108`, `minion-history.md:54` (`claudex`, `ccmix-router`, `~/src/dotfiles/bin/claudex`) | Make them generic. |
| `~/src/iahp` and `/Users/user/src/iahp` as example repos: `minion-skills.md:13,20`, `desktop-icebox.md:190`, `minion-history.md:106`, `minion-hub.md:158`, `minion-plugins.md:462–473`; 64 test lines | Use the neutral example `acme` (`~/src/acme`, tmux session `acme`, `~/.claude-domains/acme-ce57e1ed`). |
| The operator's real account and repo names (`Claude evo`, `evo`, `broootab`, `wikinaut`, `Evo`): `minion-alerts.md:18`, `minion-accounts.md:12,57,63`, `minion-companion.md:115`, `minion-live.md:5`, `sources.mjs:658`, `plugins/agents/match.mjs:99`, `live.test.mjs:18`, `plugins/browser/core.test.mjs:63` | Use neutral fixture names (`Claude work`, `acme`, `widgets`). `evo` and `broootab` are missing from `scripts/export-public.sh:14` LEAK; adding them there is pm's call. |
| Temp prefixes `mw-`/`mwf-` (short for minion-watch): `hub/fixture.mjs:12`, `plugins/testkit.mjs:52`, `plugins/phone/testkit.mjs:8` and the tests' `mkdtemp` prefixes | `minion-`. |
| `minion-watch` called frozen: `README.md:104`, `minion-plugins.md:26`, `minion-alerts.md:52`, `minion-platform.md:41`, `minion-appstore.md:28,34,62,73,79,115` | Rewritten to the folders table. |
| `tray/app.html:786` Website button → `shaunsauve.github.io/minion/` | Left: the product's real site (pm, 2026-12-27). |
| `website/PUBLISHING.md:3–11` names `freeloadr` | Left: omitted from the export (`scripts/public-omit.txt:22`). |

## `.git/iahp-*` (minion.md:104): not in scope

`docs/specs/minion.md:104` is about the monorepo's own `.git/iahp-server/` and `.git/iahp-shell/`, not this repo's. This repo's `.git` holds `iahp-claims/`, `iahp-evidence/` and `iahp-pm-coord.md`. The skill library's tools (`claim.sh`, `evidence-dir.sh`, pm) write them, and the library writes the same names into every repo it works in. No Minion code names them, and they are not tracked content, so `git grep` never sees them. Renaming them is a change to the skill library, not to Minion. The minion.md line itself is rewritten in slice 6.

## Inventory

`git grep -n -i iahp -- tray extension README.md DEVELOPER-NOTES.md docs/specs website` on 487e1a2 gives **382 lines**. `extension/` and `website/` give 0. There is no root `DEVELOPER-NOTES.md`; the file is `docs/release/DEVELOPER-NOTES.md`, which adds 8 more and is covered in slice 6.

| Group | Lines | Where |
|---|---|---|
| User-visible paths and data | 8 | `history/store.mjs:17`, `hub/register.mjs:31`, `usage/sources.mjs:26` (the data root); `plugins/agents/logs.mjs:72`, `plugins/agents/package.json:43` (homes); `usage/sources.mjs:17` (`iahp-plan` keychain service); `main.mjs:906`, `skills/injectables.mjs:30` (the foreign tally log) |
| User-visible label | 1 | `skills/injectables.mjs:28` `foreignName: "iahp"` |
| Env vars in code | 10 | `history/logs.mjs:68`, `hub/socket.mjs:28`, `main.mjs:101,125,126,907,963`, `platform.mjs:672`, `usage/sources.mjs:598,608` |
| Ids | 3 | `package.json:32` appId, `platform.mjs:77` Windows host, `platform.mjs:685` AppUserModelID. The gecko id is already clean in code. |
| Code comments | 10 | `history/logs.mjs:50`, `hub/ops.mjs:119`, `main.mjs:122,903`, `platform.mjs:623`, `plugins/agents/logs.mjs:70,71`, `skills/tally.mjs:1`, `usage/sources.mjs:210,612` |
| Tests: env vars | 75 | 30 `*.test.mjs` plus `hub/fixture.mjs` (`IAHP_USAGE_ROOT`, `IAHP_USAGE_TRASH`) |
| Tests: live checks | 15 | `plugins/browser/live-s3b.mjs`, `live-s4.mjs`, `live-s5.mjs` (5 each) |
| Tests: sample data | 64 | `"iahp"` as a project, tmux session, `~/.claude-domains/iahp-ce57e1ed` folder or repo name in 17 test files. Includes 4 `iahp-plan` delete assertions in `accounts.test.mjs` and 2 `iahp-usage-test-` tmp prefixes. |
| Docs: README | 2 | `README.md:102–103` |
| Docs: living specs | 88 | hub 18, platform 19, skills 12, accounts 10, appstore 10, plugins 7, history 5, live 2; agent-proxy, desktop-agent-login, glance, onboarding and plans 1 each |
| Docs: historical specs | 106 | `minion.md` 82, `desktop-icebox.md` 24: the carve-out plans, naming the monorepo's paths |
| **Total** | **382** | |

**Outside that command, for scale.** The whole repo has 7,054 lines in 1,811 files:
- `docs/captures/`: 5,016 lines in 1,607 files (monorepo-era evidence).
- `icebox/`: 1,002.
- Other `docs/`: 638 (`EPICS.md` 244, `ACCEPTANCE.md` 190, `DESIGN.md` 28, `TODO.md` 26, …).
- `.agents.json` 10, `docs/release/` 11, `scripts/public-*.txt` 2, `.gitignore` 1, `RESUME.md` 1.

**On this Mac** (names only):
- `~/.config/iahp-usage` holds `accounts.json`, `levels.json`, `hub.sock`, `history/`, `homes/` (5 account homes), `hub/bin/` and `skilluses/`.
- `~/Library/Application Support/minion-watch` holds 30 entries: Chromium's, plus `appearance.json`, `alert-state.json`, `plugins.json`, `plugin-data/`, `projects.json`, `project-identity.json` and `project-stats.json`.
- `~/.minion` holds only `minimax-key`, a symlink.
- No name is in both data folders. An `extension/` folder was in `~/.config/iahp-usage` at the first listing and gone at the second, because another agent is working on T-EXT-EASY now.

## What keeps the old name, and why

| Survives | Reason |
|---|---|
| `tray/places/migrate.mjs`: `.config/iahp-usage`, `iahp-plan`, `com.iahp.minion.json` (and the non-`iahp` `minion-watch`, `.minion`) | The move has to find the old folder, the old keychain service and the stale manifests. It is the only file in `tray/` that names them, and its test imports them rather than spelling them. It is deleted in a later release (Proposed, not built). |
| The N5 tripwire, `/^IAHP_/` in `tray/places.mjs` | Without it, a stale `IAHP_USAGE_ROOT=/tmp/x` launch silently uses the operator's real data. Agents have read these names for weeks. It is deleted with the migration module. |
| This spec's § Migration, § Ids, § Inventory and this table | They are the record of what moved and from where. Slice 6 trims the rest. |
| `.git/iahp-*` in this repo | Written by the skill library, not Minion (§ `.git/iahp-*`). |
| `icebox/` (1,002 lines) and `docs/captures/` (5,016 lines) | Operator fork, below. |

## Scenarios

- **Good: the operator's next restart.** No agent is on a Minion account home, and the old app is quit (the restart recipe kills it).
  - The gate is clear, and steps 1–7 run in under a second: 5 homes, 5 keychain items, renames on one volume.
  - The log has one migration line.
  - The glance shows every Claude account live, and browsers reconnect after the manifest rewrite.
  - Afterwards `~/.config` has no `iahp-usage`, `~/.minion` is gone, and Application Support has `Minion` and no `minion-watch`.
  - The Skills page offers **Update** on each target with the old tally line.
- **Good: agents still running.** Three `claude` processes run in tmux with `CLAUDE_CONFIG_DIR=~/.config/iahp-usage/homes/0b256a69`. The start defers: Minion runs on the old layout, and the Accounts page says 3 running. The operator ends those sessions and restarts Minion, and the move runs.
- **Good: a test launch.** `MINION_DATA_DIR=/tmp/mx`: no migration, no registration, no notifications, logs in `/tmp/mx/Logs`, caches in `/tmp/mx/Caches` and a 15-byte socket path.
- **Bad, refused: a stale override.** `IAHP_USAGE_ROOT=/tmp/x npm test`: every process exits 1 with `IAHP_USAGE_ROOT is retired; use MINION_DATA_DIR`. Nothing touches the real home.
- **Bad, recovered: power lost after step 3.** The next start sees `NEW/.incoming/` and drains it. The keychain items exist under both hashes until step 7.
- **Bad, recovered: `homes/` cannot be renamed** because it is on another volume (`EXDEV`). The copy path runs, the source goes to the Trash, and nothing is deleted.
- **Bad, held: `NEW` already has files and `~/.config/iahp-usage` exists.** The two-places card appears. The hub, refresh and plugins do not start until the operator picks.
- **Bad, held: an old Minion is running** (its socket answers ping). The new start quits, and the old one keeps the menu bar.
- **Bad, would have broken, now pinned: `homes/` moved without re-keying.** Every Claude account would read `expired`, because Claude Code looks up `Claude Code-credentials-<hash of the new path>`. Step 1's test asserts that the new service holds the old secret before any rename.

## The test that fails today

Each fails on 487e1a2.
1. `tray/places.test.mjs`:
   - `dataDir()` with no override is `~/Library/Application Support/Minion`;
   - `APP_ID === HOST_NAME === "com.snowcreeksoftware.minion"`;
   - a source scan finds no second definition of any path `places.mjs` exports (`rg` for `"iahp-usage"`, `"minion-watch"`, `".minion"`, `"Logs", "Minion"` outside `places.mjs` and `migrate.mjs`).
2. `IAHP_USAGE_ROOT=/tmp/x node tray/bin/minion mcp` exits non-zero naming `MINION_DATA_DIR`. Today it serves.
3. `tray/places/migrate.test.mjs` on a fixture home (an injected `home`, never a swapped `HOME`):
   - all three old folders → one `NEW` with the union of names, caches in the fixture's `Caches/Minion`, no `.incoming`, no old folders;
   - kill after step 3, run again → finishes;
   - `NEW` with a file plus `OLD_DATA` → returns `conflict` and moves nothing;
   - an injected keychain holds `claudeService(new home)` equal to the old secret;
   - `minimax-key` arrives as a symlink with the same target.
4. A scheduler or resume command built for a home whose path has a space parses back to the same `CLAUDE_CONFIG_DIR` with `sh -c 'printf %s "$CLAUDE_CONFIG_DIR"'`. The injected tally line, run by `sh -c`, reaches the script.
5. On Windows (`platform.test.mjs`, stubbed `reg`/`csc`): `installBrowserHost` registers `com.snowcreeksoftware.minion` and writes its stub under `%LOCALAPPDATA%\Minion\hub\bin`. Today it registers `com.iahp.minion` beside `scriptPath`.
6. `git grep -n -i iahp -- tray extension README.md docs/specs website` prints only `tray/places/migrate.mjs`, the tripwire line in `tray/places.mjs` and this spec.

## Where the code differs today

- The data root is `~/.config/iahp-usage`, defined in 5 places: `sources.mjs:26`, `store.mjs:17`, `register.mjs:31`, `plugins/agents/logs.mjs:72` and `plugins/agents/package.json:43`.
- userData is pinned to `minion-watch` in 2 places (`main.mjs:97–99`, `hub/ops.mjs:121`), with a second override, `MINION_USER_DATA`.
- The log folder is defined twice (`main.mjs:61`, `boot.mjs:18`). The dev log is in `/tmp`.
- `~/.minion` is a HOME dot-folder for the tally (`skills/inject.mjs:10` and both scripts) and the MiniMax key command (`sources.mjs:241`).
- Caches sit in userData (`main.mjs:1546`, `:1570`).
- Seven `IAHP_*` variables are read in `tray/`, and nothing refuses a retired one.
- appId and AppUserModelID are `com.iahp.minion.app`, defined twice.
- Windows registers `com.iahp.minion`, which the extension never asks for, and writes its stub into the app folder.
- `iahp-plan` is still read as a fallback (`sources.mjs:210–215`).
- The skill tally reads `~/src/iahp/_shared/skill-tally.log` by name and labels it `iahp`.
- In the docs:
  - README:103, DEVELOPER-NOTES § Frozen names, minion-appstore S3 and minion-platform P5/P6 call the old names frozen;
  - minion-platform P5 says `usageRoot()` is `~/.minion`;
  - minion-hub H16 names a gecko id the extension does not declare.

## Build slices, in order

Each slice is one agent and lands green (`cd tray && npm test`). Each ends with its grep. The done-check covers `docs/specs` and `website/` (f), so `git grep -n -i iahp -- tray extension README.md docs/specs website` is written below as **G**.

1. **`tray/places.mjs`, ids and env rename. No data moves.**
   - The module, with every caller from § `tray/places.mjs` routed through it, still defaulting to today's three folders.
   - `APP_ID` and `HOST_NAME` → `com.snowcreeksoftware.minion`. `platform.mjs` reads both from it, which fixes the Windows host.
   - `IAHP_*` → `MINION_*` per the table, with `MINION_USER_DATA` and `IAHP_USAGE_ROOT` merged into `MINION_DATA_DIR`. The N5 tripwire.
   - Tests, fixture and the three live scripts.
   - Hand pm the `.agents.json` harness lines.

   *Check:* tests 1 (minus the default-path assertion), 2 and 5 pass. **G** restricted to `tray extension` prints only the old default paths in `places.mjs`, `iahp-plan` in `sources.mjs`, the tripwire, the foreign tally (slice 2) and test sample names.
2. **Names hygiene.**
   - Remove the foreign tally source (d).
   - The 10 comments.
   - `claudex` comments.
   - Sample names `iahp` and the operator's real names → `acme` and the fixtures in § Other leftover names.
   - `mw-` prefixes → `minion-`.

   *Check:* **G** restricted to `tray extension` prints only `places.mjs` (old defaults, tripwire) and `iahp-plan` in `sources.mjs`. `rg -n 'claudex|broootab|wikinaut|\bevo\b|"mwf?-' tray` prints nothing.
3. **The migration engine.** `tray/places/migrate.mjs` and its test, with injected paths, keychain, gate probes and clock; not wired. Covers all of test 3, plus EXDEV, the conflict decision, the stale-manifest ownership test, the old-socket gate and the `~/.minion` moves.

   *Check:* tests pass. **G** restricted to `tray` adds only `migrate.mjs` to the slice-2 remainder.
4. **Wire it and switch the layout.**
   - `main.mjs` runs migration first, and userData comes from `dataDir()`.
   - `places.mjs` defaults switch to Application Support, Caches and Logs. The dev log moves (`justfile:4`, `platform.mjs:293`).
   - `skipReason` compares with `dataDir()`.
   - `bin/minion` and the relay use `layoutState()`.
   - The `iahp-plan` fallback in `sources.mjs` goes.
   - The tally scripts derive their folder from `$0` / `$PSScriptRoot`. The injectable text carries the quoted new path, and the Skills page marks old lines **Update**.
   - Test 4.
   - Live check, by the operator once. Before it, the agent re-checks that no `claude` holds an old home. Then: restart Minion; `ls ~/.config`; `ls -a ~ | rg '^\.minion'`; `ls ~/Library/Application\ Support | rg -i minion`; glance accounts live; a browser connected; Skills → Update on one target, then one tally line appears in `<data dir>/skill-tally/skill-tally.log`.

   *Check:* **G** restricted to `tray extension` prints only `tray/places/migrate.mjs` and the tripwire line.
5. **README and living specs.**
   - `README.md:100–107`: the folders table, `~/Library/Logs/Minion`, start-time host registration, no "historical and kept".
   - `docs/release/DEVELOPER-NOTES.md`: delete § Frozen names.
   - minion-hub: H1, H16, 84, 141, 158, 173, 174, 177, 221, 224, 243, 345.
   - minion-accounts: R1, R7, 77, 85, T5.
   - minion-appstore: §5, S3, 28–34, 48, 62, 70–79, 115, 120.
   - minion-platform: P3, P5, P6, P7 and its table rows.
   - minion-plugins 26 and 462–474, minion-alerts 18 and 52, minion-companion 115.
   - history, plans, skills (S15, S29, S48, 13, 20), onboarding, glance, live, desktop-agent-login, agent-proxy.

   *Check:* **G** prints only `migrate.mjs`, the tripwire line, this spec, and `docs/specs/minion.md` and `desktop-icebox.md`.
6. **Historical specs and the rest of the repo's docs.**
   - `minion.md` and `desktop-icebox.md`: "iahp" → "the source monorepo", and `iahp:` → `library:`.
   - `.gitignore:13`, `scripts/public-scrub.txt`, `public-omit.txt`.
   - `docs/ARCHITECTURE.md`, `REQUIREMENTS.md`, `DESIGN.md`, `VISION.md`, `USER-JOURNEY.md`.
   - Hand pm and qa the exact lines for `TODO.md`, `EPICS.md`, `ACCEPTANCE.md`, `PROJECT.md` and `.agents.json`.
   - Trim this spec to the record.

   *Check:* **G** prints only `tray/places/migrate.mjs`, the tripwire line and this spec's record sections. `git grep -n -i iahp -- . ':!icebox' ':!docs/captures'` adds nothing more.
7. **Icebox and captures,** after the operator answers the fork below. *Check:* `git grep -n -i iahp`, whole repo, prints only `migrate.mjs`, the tripwire and this spec.

## Forks for the operator

1. **`icebox/` (1,002 lines) and `docs/captures/` (5,016 lines in 1,607 files).**
   - The icebox server and console are the monorepo's server, named for it throughout (`iahp_server.py`, `IAHP_SERVER_PORT`). Per desktop-icebox.md line 43 (2026-12-05), the skill library called that server by name.
   - The captures are evidence. Editing names inside them makes them record something that did not happen.
   - Recommendation: remove both from the tree; git history keeps them. Return `icebox/server`, `icebox/console` and their suites to the skill library if it still calls them.
   - The alternative is a mechanical rename. It rewrites evidence and may break the library's calls.
2. **`~/Library/Application Support/iahp-tray`.** The pre-carve-out tray app's Chromium folder. No Minion code reads it. Recommendation: the operator drags it to the Trash. Minion's code does not delete a folder it never wrote under this product.

## Proposed, not built

- Delete `tray/places/migrate.mjs` and the N5 tripwire in the first release after every known install has started once (at 1.0 at the latest). After that, **G** prints only this spec.
- Move Chromium's HTTP disk cache to `~/Library/Caches/Minion` with `--disk-cache-dir`, leaving `sessionData` (cookies, Local Storage) in app data.
- Let the relay read `appearance.json` directly and retire the `levels.json` mirror, now that both share one folder.
- A Settings field for the MiniMax key command, in place of the `minimax-key` file.
- Rename the skill library's `.git/iahp-*` state, in the library.
