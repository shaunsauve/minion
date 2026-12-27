# Minion's own names and folders: retire `iahp`, two layouts (T-IAHP-SCRUB)

**What this is.** Every name Minion still carries from the monorepo it was carved out of, and the one-time move that retires them: the data folder, the environment variables, the bundle id, the Windows host name, comments, tests and docs. The operator widened it the same day to the folders themselves. Minion keeps its files in one of two places, chosen by how it runs: inside the git checkout's `build/` folder in development, and in Application Support and Logs in an installed release. Nothing stays in `~/.config`, there are no dot-folders in HOME, and caches stay in the data folder of the layout in use.

**Asked.**
- Operator, 2026-12-20: *"we scrubbed iahp term from the project"*.
- Operator, 2026-12-27: *"why in iahp usage? we already decided to irradicated references to iahp for this proj"*.
- Operator, 2026-12-27: *"just get rid of iahp, and also reconsider the directories we're using. a build or dist is typical dir for keeping stuff to run, why is .config beinfg used for non-config stuff"*.
- Operator, 2026-12-27, later: *"i don't like the use of library caches, i don't understand what you're doing. we're in development mode here. the artifacts we create will exist within the dev directory independent of where they go as part of an installed release. So there ar etwo locations to consider here"*.

**Decided by the operator and pm, 2026-12-27.**
- Every reference goes, comments, tests and docs included. Old `IAHP_*` names get no alias. The only `iahp` text that may survive is the one-time migration's read of the old data. Anything else that truly cannot go is listed with its reason (§ What keeps the old name).
- (a) The data folder is `<checkout>/build/data` in development and `~/Library/Application Support/Minion` in a release (§ Two places). `minion-watch` merges into it and that name is retired.
- (b) One company id, `com.snowcreeksoftware`. The appId and the native host name are both `com.snowcreeksoftware.minion`.
- (c) `~/.minion/skill-tally` moves into the same folder.
- (d) The `~/src/iahp/...` tally source is removed.
- (e) Every location is defined once, in one module that `tray/`, `bin/minion` and the plugins import.
- (f) The done-check grep covers `docs/specs` and `website/`.
- The website link `shaunsauve.github.io` is the product's real site and stays. Usage-alert logging is out of scope.

**Decided by pm after the second quote, 2026-12-27.** These replace the single-home layout and are not reopened here.
- Two layouts, chosen by how Minion runs. **Development:** Minion runs from a git checkout (Electron `app.isPackaged === false`; for `bin/minion` and the host, not inside an `.app` bundle), and everything it writes at run time lives under `<checkout>/build/`. **Release:** `~/Library/Application Support/Minion` for data and `~/Library/Logs/Minion` for logs.
- No separate caches folder in either layout. The three caches live in the data folder of the layout in use.
- `MINION_DATA_DIR` stays the explicit override and wins in both layouts.
- This Mac's existing data belongs to the development install (the operator runs Minion from `/Users/user/src/minion`), so the one-time move takes it into `/Users/user/src/minion/build/`. A release that finds the old folders moves them into Application Support.
- Native host manifests stay where the browsers require them. The wrapper they point to lives in the running layout's folder.

**Root cause** (from `docs/TODO.md` T-IAHP-SCRUB). The 2026-12-20 decision was written as T-KEYCHAIN-NAME, the keychain only, and that task said "do not rename `~/.config/iahp-usage`, `IAHP_*`, or `appId`". `README.md:103`, `docs/release/DEVELOPER-NOTES.md` § Frozen names and minion-appstore S3 then called the names frozen, so new work kept adding to them. The same narrowing let `~/.minion` (a HOME dot-folder, the same class of mistake as `~/.config`) and the `minion-watch` folder name through.

**Status.** Slices 1–3 built (places.mjs, names, the unwired engine: 04d6729, bd5cf71). The first slice-4 attempt, which switched to Application Support and Caches, was reverted (b79f116). The two-layout amendment is architect, 2026-12-27, later the same day: development is `<checkout>/build/{data,logs}`, release is Application Support/Minion and Logs/Minion, and the three settled questions (N8 socket length, which checkout owns the browser manifests, how `bin/minion` and agents find the development layout without Electron) are in this spec. Slice 4 is not rebuilt yet. Measured on this Mac read-only against `tray/places.mjs`, `tray/places/migrate.mjs`, `tray/hub/register.mjs` `skipReason`, `tray/bin/minion` and `tray/hub/socket.mjs` `checkPath`.

## The promises

1. Minion's code, tests and docs name Minion, never `iahp`. The one exception is the migration module, which must name the old folders to find them.
2. An existing install keeps everything: account logins (files and keychain), usage history, hub records, plugin data, settings, the skill tally, browser pairing. It moves once, at the first start of the new build, and the operator does nothing. On this Mac it moves into `/Users/user/src/minion/build/`.
3. Minion writes to exactly two kinds of place, chosen by how it runs (§ Two places):
   - **development** (run from a git checkout): `<checkout>/build/data` and `<checkout>/build/logs`, so each checkout and each worktree has its own;
   - **release** (an installed `.app`): `~/Library/Application Support/Minion` and `~/Library/Logs/Minion`.

   Nothing lives in `~/.config`, in a HOME dot-folder, in a separate caches folder, or in `/tmp` by default. `MINION_DATA_DIR` may point at a scratch folder, including under `/tmp`. The one file outside both layouts is each browser's host manifest, which the browser requires in its own folder.
4. Each location and each id is written down once, in `tray/places.mjs`.
5. One environment variable isolates a test or agent launch completely, in either layout: `MINION_DATA_DIR`.

## Rules that must always hold

- **N1. One home, never two.** At any moment a Minion process reads one app-data folder: its checkout's `build/data`, Application Support, or the override. It never merges, falls back or "also checks" an old one. Only the migration module reads an old folder, and only to move it.
- **N2. The move is atomic per step and resumable.** Each step is a single `rename(2)` or an idempotent copy. A crash at any point leaves a state the next start recognises and finishes. Nothing is deleted until its copy is in place.
- **N3. Nothing is overwritten.** A name that exists in both a source and the destination stops the move. The only exception is the stale `extension/` folder (§ Migration step 4). Minion then runs on nothing until the operator acts (§ The move fails partway).
- **N4. An override never migrates.** With `MINION_DATA_DIR` set, Minion uses that folder exactly as given. It does not migrate, register browser hosts (hub H17) or post notifications.
- **N5. A retired variable stops the launch.** If any environment variable whose name starts with `IAHP_` is set, `main.mjs`, `bin/minion` and the hub relay exit non-zero with one line naming the replacement (`IAHP_USAGE_ROOT is retired; use MINION_DATA_DIR`). Dropping the old names without this would make a stale `IAHP_USAGE_ROOT=/tmp/x` launch fall through to the operator's real data.
- **N6. Running agents are not moved out from under.** An agent started with `CLAUDE_CONFIG_DIR`, `CODEX_HOME` or `GEMINI_CLI_HOME` inside the old `homes/` keeps writing there. Claude Code refreshes its token into the keychain item hashed from that path. So the move waits while any such process runs (§ The gate).
- **N7. The tools never create the home.** `bin/minion` (`mcp`, `browser`, `host`, `install`) and the hub relay resolve the home without Electron and never `mkdir` it. Only the app's start creates it. Otherwise a CLI call before the app's first new start would make "both exist".
- **N8. The socket path fits.** `<data dir>/hub.sock` is at most 104 bytes (macOS `sun_path`). Measured:

  | Path | Bytes |
  |---|---|
  | `/Users/user/src/minion/build/data/hub.sock` (this checkout) | 42 |
  | `/Users/user/src/minion/.claude/worktrees/agent-0123456789abcdef/build/data/hub.sock` (a typical worktree) | 83 |
  | `/Users/user/Library/Application Support/Minion/hub.sock` (release) | 55 |

  In development the fixed tail `/build/data/hub.sock` is 20 bytes, so a checkout path of up to 84 bytes fits. Under this repo a worktree name may be up to 43 bytes (`agent-<16 hex>` is 22). A longer path is not moved elsewhere: the existing `checkPath` in `tray/hub/socket.mjs` stays, and the hub refuses to start with one line (`Minion hub socket path is over 104 bytes (…); use a shorter MINION_DATA_DIR.`). No `$TMPDIR` fallback: `TMPDIR` is absent from some launch environments (a browser-started host, `env -i`), where `os.tmpdir()` falls back to `/tmp`, so two processes of one checkout could compute two different sockets. Refusing is visible; a split socket is not.
- **N9. A path with a space is quoted everywhere.** `Application Support` has a space. Paths under it go into shell text in several places:
  - account homes as `CLAUDE_CONFIG_DIR` (scheduler one-liners, resume commands, host wrappers, `GEMINI_CLI_HOME='…'`);
  - the skill-tally command in injected instruction lines.

  Every place that writes a path into shell text goes through `quote()` or `q()`. That is already true of `tray/plugins/tmux.mjs` `quote`, `tray/plugins/agents/ended.mjs:48`, `tray/hub/register.mjs` `q` and `sources.mjs:306`. A test pins it with a root that has a space.
- **N10. One definition per location and id.** `tray/places.mjs` imports nothing but `node:os`, `node:path` and `node:url`, so the sandboxed plugins can import it. Slice 1 routed callers through it; the defaults still name today's folders until slice 4. Shell scripts derive their folder from their own location (`$(dirname "$0")`), never from a path written into them.
- **N11. The layout is decided once, from `places.mjs`'s own path.** A process is in the release layout exactly when `tray/places.mjs` is loaded from inside an `app.asar` (electron-builder's default; `tray/package.json` sets no `asar: false`, and a test pins that). Otherwise it is in development, and the checkout is the folder above `tray/`. The app, `bin/minion`, the native host and the plugins all load the same file, so they always agree. `main.mjs` also checks `app.isPackaged` against it and refuses to start on a mismatch, with one line naming both.
- **N12. A linked worktree never touches the operator's data or browsers.** In a linked worktree (`inLinkedWorktree`, `tray/hub/register.mjs`) Minion uses that worktree's own `build/`. It never migrates the old folders (they would be removed with the worktree) and never registers browser hosts (H17, unchanged).
- **N13. `build/` holds real data in the primary checkout.** `build/` is gitignored (`/build/`), so `git clean -fdx`, or deleting `build/` to "rebuild", deletes the operator's accounts, history and settings. Nothing in Minion runs either. README § Folders says so in one line. Electron output stays in `tray/dist/`, never in `build/`.

## Two places

Minion keeps what it writes in one of two places, depending on how it was started. When you run it from a git checkout (development, which is how this Mac runs it), everything goes inside that checkout's `build/` folder: `build/data` for data and `build/logs` for logs, so each checkout and worktree has its own copy that git ignores. When you install the released app, the same files go where macOS apps keep them: `~/Library/Application Support/Minion` for data and `~/Library/Logs/Minion` for logs.

`MINION_DATA_DIR` overrides either layout: data is that folder and logs are `<MINION_DATA_DIR>/Logs`.

### The folders, by kind

| Kind | Development (`<checkout>` = the git checkout) | Release | Why |
|---|---|---|---|
| App data: accounts, plans, levels, history, hub records, account homes, `skilluses/`. Today `~/.config/iahp-usage/` | `<checkout>/build/data/`, same names inside | `~/Library/Application Support/Minion/` | One folder per running copy. `~/.config` is for hand-edited config and holds none here. |
| Electron userData: settings, plugin state, projects, the extension copy, Chromium session data. Today `~/Library/Application Support/minion-watch/` | the same `build/data/` | the same Application Support folder | userData equals the data dir. The two share no names except a stale `extension/` (§ Migration). |
| Caches: `catalog-cache.json`, `catalog-readmes/`, `plugin-downloads/` | `build/data/`, where they already are (userData) | Application Support, likewise | No separate caches folder (pm). They stay beside the data and are refetched when missing. `cacheDir()` goes. |
| Skill tally: scripts and log. Today `~/.minion/skill-tally/` | `build/data/skill-tally/` | `Application Support/Minion/skill-tally/` | No dot-folders in HOME (c). The scripts find their folder from `$0` / `$PSScriptRoot`. The injected line quotes the path (N9). |
| MiniMax key command. Today `~/.minion/minimax-key` (a symlink) | `build/data/minimax-key` | `Application Support/Minion/minimax-key` | The move takes the symlink itself, so it still points where the operator aimed it. `MINION_MINIMAX_KEY_CMD` still names another. |
| Hub socket. Today `~/.config/iahp-usage/hub.sock` | `build/data/hub.sock` (42 bytes here) | `Application Support/Minion/hub.sock` (55) | Beside the data it guards, so each checkout and `MINION_DATA_DIR` get their own (N8). |
| Host wrappers (`hub/bin/host-<browser>`) | `build/data/hub/bin/` | `Application Support/Minion/hub/bin/` | The browser's manifest points at the running layout's wrapper. |
| Browser host manifests (`com.snowcreeksoftware.minion.json`) | `~/Library/Application Support/<browser>/NativeMessagingHosts/` | the same | The browser's folder, not Minion's. Only one copy owns it (§ Which copy owns the browsers). |
| Logs, including `debug.log`. Today `~/Library/Logs/Minion/` | `<checkout>/build/logs/` | `~/Library/Logs/Minion/` | A checkout's logs stay with the checkout; a release's go where Console.app looks. |
| `just run` output. Today `/tmp/minion.log` (`justfile:4`), `%TEMP%\minion.log` (`platform.mjs:293`) | `build/logs/dev.log` | none (a release has no `just run`) | Not `/tmp`. |
| Build output. `tray/dist/` (electron-builder `directories.output`) | unchanged | n/a | Packaging output, not run-time data. It stays out of `build/` so nothing that cleans a build can reach data. |
| Extension packs. `extension/apps/<pack>`, tracked | loaded from the checkout as today | `Contents/Resources/extension/apps`, copied to `<data dir>/extension/<pack>` | Unchanged. |
| Old app's userData `~/Library/Application Support/iahp-tray/` | not touched | not touched | The pre-carve-out app's. No Minion code reads it (§ Forks). |

The Chromium folders in userData (`Cache/`, `Code Cache/`, `GPUCache/`) are not "the caches": Electron keeps them with `sessionData`, which also holds `Partitions/` (grok.com sign-ins) and `Local Storage`. They stay with the data in both layouts. `skilluses/` is a durable cache by its own spec (minion-skills S48) and is data.

**Why `build/data` and `build/logs`, not flat.** userData alone puts about 30 Chromium entries in the data folder. Keeping logs in their own folder lets `tail build/logs/*.log` work and mirrors the release split, so one set of names describes both layouts.

**`.gitignore`:** add `/build/`, anchored to the repo root. An unanchored `build/` would also hide `tray/build/`, electron-builder's default `buildResources` folder, if one is ever added.

**Windows**, one line each:
- Development: `<checkout>\build\data` and `<checkout>\build\logs`; host stubs in `<checkout>\build\data\hub\bin`.
- Release app data: `%APPDATA%\Minion`, including `secrets\` (the DPAPI files, `platform.mjs:401`).
- Release generated binaries: `%LOCALAPPDATA%\Minion\hub\bin`.
- Release logs: `%LOCALAPPDATA%\Minion\Logs`.
- Hub: the named pipe `\\.\pipe\minion-<16 hex>` (`platform.mjs` `hubAddress`), unchanged, so N8 does not apply.

Windows is not shipped, so it has no installs to migrate.

### Which copy owns the browsers

Several development checkouts may run at once, and a release may run beside them. A browser has one manifest per host name, so one copy owns it.
- **Registration is unchanged:** only a copy that bound its hub socket registers (H14), and never one that runs from a linked worktree, from a test root, or from `/Volumes/` or App Translocation (H17).
- **So on this Mac the primary checkout `/Users/user/src/minion` owns the browsers.** Its manifest points at `/Users/user/src/minion/build/data/hub/bin/host-<browser>`, whose wrapper runs that checkout's Electron and `tray/hub/host-main.mjs`, which resolves that checkout's socket by N11.
- **A worktree never re-points them.** `skipReason` returns `worktree` before anything is written, and the worktree has its own `build/data`, so its hub does not collide either.
- **"Test root" becomes "not this layout's default".** `skipReason` compares the root with `dataDir()` with no override, which is the checkout's `build/data` or Application Support. `MINION_DATA_DIR` set still means no registration (N4).
- **A second primary checkout or a release running at the same time** also registers. The manifest's bytes differ, so the copy that started last owns the browsers. That is the existing "last start wins" rule of H14, now across layouts. The other copy's Browsers page shows the browser as not connected, and starting it again takes the browsers back.

### Tools that read Minion data without Electron

`bin/minion` (`mcp`, `browser`, `host`, `install`), the native host (`tray/hub/host-main.mjs`), the agents plugin and the skill tally scripts all find the layout the same way, without Electron:
- `bin/minion` already imports `../places.mjs` from its own real path (symlinks resolved), so `bin/minion` in a checkout serves that checkout's `build/data`. A `minion` on `PATH` that links to `/Users/user/src/minion/tray/bin/minion` serves this checkout. The release ships no `bin/` (`build.files` excludes it), so the CLI is always a development tool.
- The native host runs `host-main.mjs` from the path in its wrapper, so it resolves the layout of the copy that wrote the wrapper.
- The agents plugin imports `places.mjs` (`plugins/agents/logs.mjs:11`), so it reads `<data dir>/homes` of the copy that runs it.
- The tally scripts live in `<data dir>/skill-tally/` and find their folder from `$0`, so they need no lookup.
- An agent launched by Minion into an account home has `CLAUDE_CONFIG_DIR=<data dir>/homes/<id>`, which already names the layout.

### `tray/places.mjs`, the one module (e)

It finds the layout and the home without Electron.
- `layout(o)` returns `{ kind, checkout }`. `kind` is `"override"` when `MINION_DATA_DIR` is set, `"release"` when its own path (injectable as `o.self` for tests; default `fileURLToPath(import.meta.url)`) has an `app.asar` segment, and `"development"` otherwise, with `checkout = path.resolve(path.dirname(self), "..")` (N11).
- `dataDir()`: the override; `<checkout>/build/data`; or on darwin `~/Library/Application Support/Minion` and on win32 `%APPDATA%\Minion`.
- `logsDir()`: `<override>/Logs`; `<checkout>/build/logs`; or `~/Library/Logs/Minion` / `%LOCALAPPDATA%\Minion\Logs`.
- `userDataDir()` equals `dataDir()`. `injectablesDir()` is `dataDir()`, so `tallyDir()` and `minimaxKeyFile()` follow. `cacheDir()` is removed.
- `binDir()`: `<data dir>/hub/bin`, except a win32 release, which uses `%LOCALAPPDATA%\Minion\hub\bin`.
- `hubSocket()`: `<data dir>/hub.sock`. `devLog()`: `<logs dir>/dev.log`.
- `HOST_NAME`, `APP_ID` and `retiredEnv(env)` as built in slice 1.

Callers:
- `main.mjs` sets userData from it and checks `app.isPackaged` against `layout().kind` (N11).
- `boot.mjs`, `sources.mjs`, `history/store.mjs`, `skills/uses.mjs`, `skills/inject.mjs`, `hub/register.mjs`, `hub/ops.mjs`, `hub/mcp.mjs`, `hub/host.mjs`, `hub/socket.mjs`, `platform.mjs` and `bin/minion` import it.
- The agents plugin imports it in place of its twin.
- The plugin manifest's declared read path (`plugins/agents/package.json:43`) can no longer be a fixed literal, because the development path depends on the checkout. It becomes the token `<minion data>/homes`, which `plugins/manifest.mjs:214` renders as `homesDir()` with `~` folded. A test pins that token and its rendering. The declaration changes, so the agents plugin's permission hash changes and it asks for consent once.

## Migration

It runs in `main.mjs` first, in both layouts: before `claimHub`, history, accounts, plugins and registration, and right after userData is set. It lives in one module, `tray/places/migrate.mjs`, the only file in `tray/` that names an old folder. Its test builds the old paths from the module's exported constants, so the test file names none.

**Sources**, on darwin, default home only:
- `OLD_DATA` = `~/.config/iahp-usage`
- `OLD_USERDATA` = `~/Library/Application Support/minion-watch`
- `OLD_DOT` = `~/.minion` (only `skill-tally/` and `minimax-key` are Minion's)

**Destination:** `NEW` = `dataDir()` of the running layout, passed in by the caller. The engine names no destination of its own.
- Development: `<checkout>/build/data`. On this Mac, `/Users/user/src/minion/build/data`.
- Release: `~/Library/Application Support/Minion`.
- The caches need no step: they are already in `OLD_USERDATA`, and step 2 carries them into `NEW` with everything else.

**Who migrates.** Only a copy whose layout is development in the primary checkout, or release. A linked worktree never migrates (N12), and `layoutState` reports it as `fresh` whatever old folders exist. Whichever eligible copy starts first after this build lands takes the old folders; on this Mac that is the primary checkout, because no release is installed (`~/Library/Application Support/Minion` does not exist). A release installed later starts empty: the old folders are already gone, and Minion does not copy a checkout's `build/data` into Application Support. The two layouts stay independent.

### States at start

| Seen | Meaning | Action |
|---|---|---|
| `MINION_DATA_DIR` set | test or agent launch | none (N4) |
| running from a linked worktree | a worktree's own `build/` | create `NEW` if absent; never migrate (N12) |
| `NEW` absent, no source present | fresh install | create `NEW` (0700) and, in development, its parent `build/`; done |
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
2. **`rename(OLD_USERDATA, NEW)`.** `mkdir -p` the parent first (`<checkout>/build` in development). The rename is atomic on one volume; a checkout on another volume takes the EXDEV path. If `OLD_USERDATA` is absent, `mkdir NEW`.
3. **`rename(OLD_DATA, NEW/.incoming)`.** It is atomic. From here the old data path no longer exists, everything is under one folder, and N1 holds even mid-move.
4. **Drain.** `rename` each entry of `.incoming` to `NEW/<entry>`.
   - `hub.sock` is unlinked, never moved. It is a dead socket, and the app binds a new one.
   - `extension/` is the one allowed collision. It is a stale pack copy from an earlier T-EXT-EASY build and is refreshed from the bundle anyway. If `NEW/extension` exists, the `.incoming` one goes to `~/.Trash`.
   - Any other existing name stops the move (N3).
   - When `.incoming` is empty, `rmdir` it.

   Then the same per-entry rename runs once more:
   - `OLD_DOT/skill-tally` to `NEW/skill-tally` and `OLD_DOT/minimax-key` to `NEW/minimax-key`. The rename moves the symlink itself, not its target. `OLD_DOT` is removed only if it is then empty; anything else the operator put there is left.
5. **Browser hosts.** Nothing is rewritten by hand.
   - `hub/bin/host-<browser>` moved with the drain, and its text names `execPath` and the entry, not the root (`register.mjs` `wrapperText`).
   - `registerBrowserHosts` runs right after migration at the same start. Its manifest `path` is `<NEW>/hub/bin/host-<browser>`. The bytes differ, so it rewrites `com.snowcreeksoftware.minion.json` in each installed browser (H14).
   - A browser that tried the host in the moment between the move and the rewrite retries (L5 behaviour).
   - In each `…/NativeMessagingHosts/`, a `com.iahp.minion.json` is removed only if it parses, its `name` is `com.iahp.minion`, and its `path` is under `OLD_DATA/hub/bin/` or is a `host-<browser>` wrapper Minion wrote. Anything else under that name is left. This replaces hub spec row 84 and § Proposed, not built line 345.
6. **Skill tally line.** The injected instruction lines in the operator's `CLAUDE.md`, `AGENTS.md` and `GEMINI.md` files still name `~/.minion/skill-tally/skill-tally.sh`. Minion writes those files only on confirm (minion-skills: "Nothing is written until you confirm"). So migration does not edit them. The Skills page shows each such target as **Update** (the existing confirm flow), which rewrites the line under its marker to the new, quoted path. Until then the old line finds no script and is ignored, as its own text says ("If the file is missing … ignore it"). The log already moved, so no count is lost; only counts between the move and the update are missed.
7. **Clean up.** Delete the old keychain items copied in step 1 (`claudeService(old home)` and `iahp-plan`). A leftover is harmless, and the next start retries. Write `step: 7` and log one line: `migration: moved the old data folders into <NEW>`, with the real path.

### Both homes exist

`NEW` holds files and a source still exists, with no journal. The migration itself cannot cause this; it takes a hand copy or a build that wrote `NEW` before this spec. Minion does not merge and does not pick a winner silently. It opens the app window on one card:

> Minion found data in two places and has not moved either. [Show both in Finder] [Use <NEW>]

`<NEW>` is the path with `~` folded (`~/src/minion/build/data` here). The second button moves the source to `~/.Trash/minion-<name>-<time>` (`moveIntoFolder`, `platform.mjs`) and continues. No data is deleted.

### The move fails partway

Each step is one rename or an idempotent copy, so "partway" means between steps. The journal plus the state table resumes at the next start.

A step that fails with an error leaves the journal at that step. Minion shows the same single card with the error (`homes: EACCES`) and the folders involved. It does not start the hub, refresh or plugins until a retry succeeds.

`EXDEV` (`NEW` is on another volume than a source, for example a checkout on an external disk) replaces steps 2–4 for that source with a copy:
1. Copy the source to `NEW/.incoming.copy`.
2. Check the copy by file count and byte total.
3. Rename it into place.
4. Send the source to `~/.Trash`. It is never deleted.

### What the tools do before the move

`bin/minion` and the relay call `layoutState()` from `migrate.mjs`, a read-only `stat`, and never move anything (N7).
- `mcp` and `browser` answer `Open Minion once so it can finish moving its data` when `NEW` is missing and `OLD_DATA` exists, and the layout would migrate (not a worktree, no override).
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
| `IAHP_USAGE_ROOT` and `MINION_USER_DATA` | `MINION_DATA_DIR`: the whole app-data folder; logs go in `<MINION_DATA_DIR>/Logs`; the three caches stay in the data folder | 30 test files, `tray/hub/fixture.mjs`, `live-s3b/s4/s5.mjs`, `.agents.json` harness, `hub/ops.mjs:121`, `boot.mjs:18` |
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
  - Afterwards `~/.config` has no `iahp-usage`, `~/.minion` is gone, Application Support has no `minion-watch`, and on this Mac the data is in `/Users/user/src/minion/build/data` (a release install would put it in Application Support/`Minion`).
  - The Skills page offers **Update** on each target with the old tally line.
- **Good: agents still running.** Three `claude` processes run in tmux with `CLAUDE_CONFIG_DIR=~/.config/iahp-usage/homes/0b256a69`. The start defers: Minion runs on the old layout, and the Accounts page says 3 running. The operator ends those sessions and restarts Minion, and the move runs.
- **Good: a test launch.** `MINION_DATA_DIR=/tmp/mx`: no migration, no registration, no notifications, logs in `/tmp/mx/Logs`, the three caches in `/tmp/mx` beside the data, and a 16-byte socket path (`/tmp/mx/hub.sock`).
- **Bad, refused: a stale override.** `IAHP_USAGE_ROOT=/tmp/x npm test`: every process exits 1 with `IAHP_USAGE_ROOT is retired; use MINION_DATA_DIR`. Nothing touches the real home.
- **Bad, recovered: power lost after step 3.** The next start sees `NEW/.incoming/` and drains it. The keychain items exist under both hashes until step 7.
- **Bad, recovered: `homes/` cannot be renamed** because it is on another volume (`EXDEV`). The copy path runs, the source goes to the Trash, and nothing is deleted.
- **Bad, held: `NEW` already has files and `~/.config/iahp-usage` exists.** The two-places card appears. The hub, refresh and plugins do not start until the operator picks.
- **Bad, held: an old Minion is running** (its socket answers ping). The new start quits, and the old one keeps the menu bar.
- **Bad, would have broken, now pinned: `homes/` moved without re-keying.** Every Claude account would read `expired`, because Claude Code looks up `Claude Code-credentials-<hash of the new path>`. Step 1's test asserts that the new service holds the old secret before any rename.

## The test that fails today

Each fails on 487e1a2.
1. `tray/places.test.mjs`:
   - `dataDir()` with no override is this checkout's `build/data` (development; a packaged asar load would be Application Support/`Minion`);
   - `logsDir()` with no override is this checkout's `build/logs`;
   - `userDataDir()` equals `dataDir()`;
   - `APP_ID === HOST_NAME === "com.snowcreeksoftware.minion"`;
   - a source scan finds no second definition of any path `places.mjs` exports (`rg` for `"iahp-usage"`, `"minion-watch"`, `".minion"`, `"Logs", "Minion"` outside `places.mjs` and `migrate.mjs`).
2. `IAHP_USAGE_ROOT=/tmp/x node tray/bin/minion mcp` exits non-zero naming `MINION_DATA_DIR`. Today it serves.
3. `tray/places/migrate.test.mjs` on a fixture home (an injected `home`, never a swapped `HOME`):
   - all three old folders → one `NEW` with the union of names, the three caches still in `NEW`, no `.incoming`, no old folders;
   - kill after step 3, run again → finishes;
   - `NEW` with a file plus `OLD_DATA` → returns `conflict` and moves nothing;
   - an injected keychain holds `claudeService(new home)` equal to the old secret;
   - `minimax-key` arrives as a symlink with the same target.
4. A scheduler or resume command built for a home whose path has a space parses back to the same `CLAUDE_CONFIG_DIR` with `sh -c 'printf %s "$CLAUDE_CONFIG_DIR"'`. The injected tally line, run by `sh -c`, reaches the script.
5. On Windows (`platform.test.mjs`, stubbed `reg`/`csc`): `installBrowserHost` registers `com.snowcreeksoftware.minion` and writes its stub under `%LOCALAPPDATA%\Minion\hub\bin`. Today it registers `com.iahp.minion` beside `scriptPath`.
6. `git grep -n -i iahp -- tray extension README.md docs/specs website` prints only `tray/places/migrate.mjs`, the tripwire line in `tray/places.mjs` and this spec.

## Where the code differs today

Measured 2026-12-27 after slices 1–3. Callers already go through `tray/places.mjs`; the defaults have not moved.

- `dataDir()` still defaults to `~/.config/iahp-usage`. `userDataDir()` still defaults to `~/Library/Application Support/minion-watch`. `logsDir()` still defaults to `~/Library/Logs/Minion` even when Minion runs from the checkout. `injectablesDir()` is still `~/.minion`. `cacheDir()` still exists: userData by default, `<MINION_DATA_DIR>/Caches` under the override. `layout()` is not built.
- `tray/places/migrate.mjs` is unwired. Its destination is hardcoded `Library/Application Support/Minion`, and it still moves the three cache entries into a separate Caches/`Minion` folder. `layoutState` does not know about a linked worktree.
- `skipReason` already compares the root with `dataDir()` and no override, and already returns `worktree` for a linked worktree. Once `dataDir()` switches, registration follows the layout in use.
- `bin/minion` already imports `../places.mjs` from its own real path. The native host (`host.mjs`) already reads `dataDir()`. The agents plugin (`plugins/agents/logs.mjs`) already imports `dataDir()`. `plugins/agents/package.json:43` still declares `~/.config/iahp-usage/homes`.
- `checkPath` in `tray/hub/socket.mjs` already refuses a socket path over 104 bytes. Measured: this checkout's `build/data/hub.sock` is 42 bytes; a typical `.claude/worktrees/agent-<16 hex>` path is 83; release Application Support is 55.
- `.gitignore` does not yet ignore `/build/`. `justfile:4` still writes `/tmp/minion.log`; `platform.mjs:293` still writes `%TEMP%\minion.log`.
- `iahp-plan` is still read as a fallback (`sources.mjs:210–215`).
- In the docs: README still names `~/.config/iahp-usage` as the data folder; living specs still describe the old homes.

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
3. **The migration engine.** `tray/places/migrate.mjs` and its test, with injected paths, keychain, gate probes and clock; not wired. Built against the previous destination (Application Support, with the three caches split out). Slice 4 retargets `NEW` to `dataDir()` of the running layout and drops the cache split. The engine still covers EXDEV, the conflict decision, the stale-manifest ownership test, the old-socket gate and the `~/.minion` moves.

   *Check:* tests pass. **G** restricted to `tray` adds only `migrate.mjs` to the slice-2 remainder.
4. **Wire it and switch to the two layouts.**
   - `places.mjs` grows `layout()`. Development defaults: `dataDir()` is `<checkout>/build/data`, `logsDir()` is `<checkout>/build/logs`. Release defaults: Application Support/`Minion` and Logs/`Minion`. `userDataDir()` equals `dataDir()`. `cacheDir()` goes; the three caches stay in the data folder. `injectablesDir()` is `dataDir()`. `MINION_DATA_DIR` still wins.
   - `main.mjs` sets userData from `dataDir()`, checks `app.isPackaged` against `layout().kind` (N11), and runs migration first. A linked worktree never migrates (N12).
   - `migrate.mjs` takes `NEW` from the caller (`dataDir()` of the running layout). On this Mac that is `/Users/user/src/minion/build/data`. The cache-split step goes: the three cache entries stay in `NEW`. `MOVED_LINE` names the real path. `layoutState` reports a linked worktree as `fresh`.
   - `skipReason` keeps comparing with `dataDir()` and no override (now the checkout's `build/data` or Application Support). A worktree still skips.
   - `bin/minion` and the relay use `layoutState()`. They resolve the layout from `places.mjs`'s path (N11) and never `mkdir` the home (N7).
   - The `iahp-plan` fallback in `sources.mjs` goes.
   - The tally scripts derive their folder from `$0` / `$PSScriptRoot`. The injectable text carries the quoted new path, and the Skills page marks old lines **Update**.
   - The plugin manifest's homes path becomes the token `<minion data>/homes`.
   - `.gitignore` gains `/build/`. The dev log moves to `build/logs/dev.log` (`justfile:4`, `platform.mjs:293`).
   - Tests 1 (default paths), 3 (caches stay in `NEW`; destination is the injected `NEW`) and 4. The slice-1 override assertion that `cacheDir` is `<MINION_DATA_DIR>/Caches` goes.
   - Live check, by the operator once, on this Mac. Before it, the agent re-checks that no `claude` holds an old home. Then: restart Minion from `/Users/user/src/minion`; `ls ~/.config`; `ls -a ~ | rg '^\.minion'`; `ls ~/Library/Application\ Support | rg -i minion` shows no `minion-watch` and no `Minion`; `ls /Users/user/src/minion/build/data` shows `accounts.json`; glance accounts live; a browser connected; Skills → Update on one target, then one tally line appears in `build/data/skill-tally/skill-tally.log`.

   *Check:* **G** restricted to `tray extension` prints only `tray/places/migrate.mjs` and the tripwire line. Test 1's default-path assertion is this checkout's `build/data`.
5. **README and living specs.**
   - `README.md:100–107`: the two-layout folders table (development `build/data` and `build/logs`; release Application Support/`Minion` and Logs/`Minion`), start-time host registration, no "historical and kept".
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
   - `docs/ARCHITECTURE.md` (the Frozen names section and the `IAHP_USAGE_ROOT` socket line), `REQUIREMENTS.md`, `DESIGN.md`, `VISION.md`, `USER-JOURNEY.md`.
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
