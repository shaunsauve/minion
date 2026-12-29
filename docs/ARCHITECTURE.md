<!-- Carved from iahp ARCHITECTURE.md at iahp:67033ef0 on 2026-12-08 -->
<!-- Rewritten 2026-12-09 against the tree at 7189047 -->

# Architecture — Minion

## What it is

A macOS menu-bar app (Electron) that shows how much of each agent plan is left, for any number of named logins per provider. Provider *types* (windows, periods, glance template) are the bundled catalog `tray/usage/providers.json`, specified in `docs/specs/minion-plans.md`. Named logins are instances in `accounts.json`. The same process is also a local hub: agents reach it over MCP, and a browser extension reports to it through native messaging. The repo root is Minion; the folder map is `README.md` § Layout.

## The process

One Electron main process, `tray/main.mjs`. It starts the refresher, claims the hub socket, sets a 5-minute timer and puts an icon in the menu bar; the Dock icon is hidden, and closing every window does not quit. `tray/start.mjs` is the dev launcher: it hands `tray/` to the Electron that `npm install` put in `tray/node_modules`. Renderers get no Node: each window has `contextIsolation` and a preload (`glance-preload.cjs`, `card-preload.cjs`, `app-preload.cjs`) that exposes named IPC calls only.

## Surfaces

| Surface | Trigger | File | What it shows |
|---|---|---|---|
| The glance | one click on the icon | `tray/glance.html` | one row per account: usage bars (% left, reset, level), or a sign-in or error line |
| The hover card | the pointer resting on a glance row | `tray/card.html` | its own unfocusable window beside the glance: that account's windows, sparklines (sampling holes slightly dotted like the dashboard; glance R6; short-class y zoomed to the span, week 0–100%; week-only last 5 h has no remaining %), the login, when it was last checked, and any hold-back |
| The app window | a double click on the icon, or clicking a row | `tray/app.html` | Accounts (add, rename, remove, sign in, paste a key, Import…, Rescan), the per-account dashboard, and on first launch the wizard. Welcome (step 1) says Minion wants to fit how the operator works and names `feedback@snowcreeksoftware.com`; copy in `docs/specs/minion-onboarding.md` § 1. Welcome |

- `docs/specs/minion-glance.md` — the glance's bars, the hover card and the dashboard (E37), and the IPC table of what may cross into a page.
- `docs/specs/minion-accounts.md` — named logins the app makes itself, any number per provider; it never uses or renews a CLI's own login (E35).
- `docs/specs/minion-onboarding.md` — the Import screen and the first-launch wizard, which runs when `accounts.json` is absent (E35.6). Welcome is not only "own logins": it leads with adaptable/feedback copy and `feedback@snowcreeksoftware.com`.

## Usage fetching and refresh

`tray/usage/` holds the fetchers, promoted out of the icebox: `fetch-usage.mjs` (`FETCHERS`, one per provider, and `snapshot()`, one round over every account), `sources.mjs` (accounts, per-account homes, credentials, CLI-login import; loads the type catalog at boot), `providers.json` (the type cards: windows, periods, glance template), and `parse.mjs` (provider payloads into a line and plan windows). `signin.mjs` runs an account's own CLI sign-in as a child process and passes the page only a status word, one `https` URL and whether a code is wanted. Type catalog: `docs/specs/minion-plans.md`.

`tray/refresh.mjs` decides when a provider is asked: one round at a time on a promise chain, a full round every 5 minutes (`REFRESH_MS`), a click answering with the rows held now and queuing a round behind them, `retry-after` honoured per account, and a new credential forgetting the held answer. It has no Electron, so it runs under plain node.

- `docs/specs/minion-refresh.md` — the refresh rules: held answers, rounds, retry-after (E33.5). Grok Bot unified + billing-down keeps last-good week remaining on today's glance, including across restart from the newest fetched `plan-` `included` (R8, T-GROK-BARS in `docs/specs/minion-glance.md`); a 429 still overwrites (R4). E41 T9 is separate.
- `docs/specs/desktop-agent-login.md` — per provider: the usage endpoint, the credential it takes, and how the app signs in (E33.4).

## Live working and updates

<!-- VERIFIED: 2026-12-18 against docs/specs/minion-live.md + tray/usage/activity.mjs + tray/plugins/agents/match.mjs -->

Working-now is **one list** (account, harness, project/place, since). The menu-bar icon, a Usage row, an Activity row, and hover working/idle all read that list — not a second boolean. One event set (tick, Mac sleep/wake, display on/off, glance/page open/close, log-write, process-change) drives probes; cadence is derived, not four timers. Usage API refresh stays 5 minutes (`minion-refresh.md`). Spec: `docs/specs/minion-live.md` (T-LIVE-EVENTS). Today the icon still greens from log mtime alone while Activity needs a CLI process plus that log.

The Activity plugin (`tray/plugins/agents/`, id `agents`) lists agents. User-visible topic **Sessions**, hidden page **Session** (`docs/specs/minion-harness-session.md`, T-SESSIONS-NAME). Glance title stays Activity. When a harness keeps its own session record, that Session page shows **harness extras** (optional bag, keyed by harness). First slice Grok: title, last turn, Grok project grouping, git root, nested subagents. A Claude session has none. History still reads Grok logs for tokens only (`docs/specs/minion-history.md`).

## History

`tray/history/store.mjs` appends a line per real fetch (a held answer is never recorded) and reads them back as per-window series for ranges 24h to all; full detail is kept 13 months, then one line per UTC day. `tray/history/logs.mjs` scans Claude, MiniMax, Codex, Grok and Gemini session logs read-only after each round and keeps token counts per repo and account, never prompts or replies. Both are plain node.

- `docs/specs/minion-history.md` — what is kept, where, for how long, and the scan's rules (E36, E40).
- `docs/specs/minion-harness-session.md` — optional harness extras on an AI session; Grok first slice; Sessions list labels (E81).

## The hub

`tray/hub/` makes the app the one place agents and the browser meet (E39). The app is the only writer.

- `socket.mjs` — one unix socket, `hub.sock` at the `IAHP_USAGE_ROOT`, speaking newline-delimited JSON request and reply. A second copy of the app finds it answering and runs without the hub. No TCP port.
- `server.mjs` — handles each request line: reads through `ops.mjs` (the list in `docs/specs/minion-hub.md` § What is read, including `activity` and `events` once T-MCP-SURFACE is built), the one write through `records.mjs`, refusing any source not `mcp:` or `ext:`.
- `records.mjs` — checks each write by kind and door, rate-limits it, appends it under `<root>/hub/`, and replaces `tabs.json`.
- `mcp.mjs` — a stdio MCP server written by hand. Stdio is the agent door, not a spare (hub H1); it is not a TCP port. With the app running it relays each tool call to the socket; without it, reads answer from disk marked `live: false` and writes (`note`, `event`) fail. The tool list is `TOOLS` in that file — same ops whether the app is up or down. Today it still lacks Phone's activity/events reads (T-MCP-SURFACE).
- `host.mjs` — the native messaging host. It relays the browser's records to the socket as writes with `src` `ext:<browser>`, set by the wrapper rather than the message, and never writes a file or reads for the browser.
- `links.mjs` — joins a browser usage report to an account; with several candidates the operator picks once on the dashboard.

- `docs/specs/minion-hub.md` — the hub's rules H1–H13: the socket, the doors (stdio is required), record kinds and limits, links, retention, and the MCP tool list (T-MCP-SURFACE: `activity` and `events` beside the existing reads).

## The extension

`extension/` is one reporter with two engine packs (`lib/` source, `apps/chromium` and `apps/firefox` loadable roots). Through one native port (`com.snowcreeksoftware.minion`) it reports this profile's tabs, status, jar metadata (never values), plan usage, signed-in flags, and a page only from the toolbar card's Send button. `extension/lib/sites.json` is the one list of AI sites; `tray/hub/records.mjs` reads the same file. The app reaches `extension/` through `../extension`, which is why it must stay beside `tray/`. Load unpacked: `apps/chromium` or `apps/firefox`. After editing `lib/`, `bash extension/scripts/pack.sh`.

## The CLI

`tray/bin/minion` is what agents and browsers launch, with system node from a checkout: `mcp`, `host --browser <name>`, `install --agents` (prints MCP config) and `install --browser <name>` (writes the host wrapper and manifest; refused from a linked worktree, whose path dies when it is reaped). It is not packaged.

## Packaging

<!-- VERIFIED: 2026-12-28 against tray/package.json + tray/main.mjs + docs/specs/minion-packaging.md + docs/specs/minion-app-update.md + docs/specs/minion-brew-cask.md -->

`electron-builder` from `tray/package.json`: still unsigned today (`identity: "-"`, `hardenedRuntime: false`). Tests, `bin/`, `start.mjs` and the lockfile are excluded; `extraResources` copies `extension/lib` and `extension/apps` to `Contents/Resources/extension/`. Recipes: `justfile`. Families: `docs/specs/minion-packaging.md`. **Ship path:** `docs/specs/minion-appstore.md` — notarize Developer ID DMGs first; Mac App Store is incompatible with glance/accounts/scheduler/hub as built. E53 closed: stay unsigned; T-SHIP-SIGN cancelled.

Two DMGs, same app JS (T-MAC-FLOOR). Default `just dist` / `npm run dist` is Electron 45, macOS 13+, names `Minion-<ver>-<arch>.dmg`. A second recipe (`just dist-macos12`) is Electron 43.10.x from a side install `tray/packaging/macos12/` (never replacing `tray/node_modules` electron 45), macOS 12.0, names `Minion-<ver>-macos12-<arch>.dmg`. Floor is 12.0; 11 is off maintained Electron. After 2027-01-05 the 12 artifact is a freeze on the last 43 patch. `just run` stays Electron 45. CI does not run 12.x. Website and GitHub stay a channel. `appId` is `com.snowcreeksoftware.minion`; userData is `minion-watch`. Dist is `--publish never`, dmg only; no `electron-updater`, no `latest.yml`.

**In-app update (E82, specified not built):** packaged app that Homebrew did not install checks GitHub Releases when **Check for updates** is on (default on), offers each newer tag once in the glance footer and Settings → General, installs only on Install — matching family, fail closed, never `just run`, never a Caskroom `minion` receipt (`/opt/homebrew/Caskroom` and `/usr/local/Caskroom`, not `brew` on PATH). Spec: `docs/specs/minion-app-update.md`. Plugin catalog CT9 is plugin updates, not the app.

**GitHub.** Advertised public repo is `snowcreeksoftware/minion` (last release, site, brew DMGs). Working GitHub is `shaunsauve/minion` (branches, PRs). `shaunsauve/minion-dev` is **retired** (archived): it was a private GitHub copy of this full tree. Private notes live only on this machine in gitignored `docs/internal/` and `docs/unversioned/`. This checkout’s `public` remote is `shaunsauve/minion`. Do **not** `git push` this `main` onto `shaunsauve/minion` — histories differ (this tree still has icebox, EPICS, export-omit paths; public is a scrubbed export via `scripts/export-public.sh`). Org `main` is reset to the latest `shaunsauve` release tag; do not land WIP there.

**Homebrew cask (E83):** Phase 1 org tap `snowcreeksoftware/homebrew-minion` (`brew tap snowcreeksoftware/minion`), source recipe `Casks/minion.rb` here, unsigned GitHub 13+ arm64/x64 DMGs from `snowcreeksoftware/minion` releases (copied from `shaunsauve/minion`), `auto_updates` omitted (brew upgrade; E82 off), `depends_on macos: :ventura`, no macos12. Phase 2 official `homebrew/cask` PR only after notarized default DMGs pass Gatekeeper. Spec: `docs/specs/minion-brew-cask.md`.

## Frozen names

The config root `~/.config/iahp-usage`, the `IAHP_*` variables, the native host name, the extension ids and Electron's userData path keep their old spelling: renaming one orphans the operator's logins, history or browser pairing. The list is `README.md` § Frozen names. The keychain service is `minion-plan` (leftover `iahp-plan` items are copied on MiniMax read, then deleted on remove/re-auth). Tests point `IAHP_USAGE_ROOT` (and `MINION_USER_DATA`) at a scratch folder and never swap `HOME`.

## Scheduler (plugin)

<!-- VERIFIED: 2026-12-22 against docs/specs/minion-jobs.md + docs/specs/minion-plugins.md SC4 SC9 SC14 SC19 SC20 + docs/specs/minion-schedule-maker.md Always 1 + docs/specs/minion-schedule-views.md Always 8 Grid + tray/plugins/scheduler/engine.mjs persist/list/running + tray/plugins/scheduler/page.html + tray/plugins/scheduler/page.js week today class + tray/plugins/scheduler/page.css .day-head.today + tray/plugins/scheduler/jobs.js + tray/main.mjs openPluginDialog -->

Unattended runs live in `tray/plugins/scheduler/`. A **job** is the work (name, project, agent, prompt, history); a **schedule** is only `when` + enabled + next (`docs/specs/minion-jobs.md`). 0..N schedules per job; no schedule without a job; at most one live run per job (`skipped: still running`); global MAX_CONCURRENT 3 unchanged. **New session** is headless `-p` (print and exit). **Existing session** injects into a live tmux pane whose cwd realpath is the **job's** project; the agents plugin (AG1) stays read-only. A running job reports progress/result over stdio MCP (`schedule_progress`, `schedule_result`) when the spawn can reach `minion mcp` (Claude: `--mcp-config`; Grok `-p` has no flag); the SC12 file is fallback. Hub accepts those ops only for a live (or just-finishing) run of that **job**; the MCP argument name stays `scheduleId` and the value is the job id. **Jobs** (same plugin, second sidebar topic + hidden job page) reviews that history from `runs/<jobId>/`; the Jobs **list** is one row per job, Name | Last run | Status (SC19), not the MCP/progress sentence. Job page: Prompt, **Schedules**, History (Start | Duration | Result | Summary | Progress — no Log column) plus one **Log** button. Create is Jobs **New job**; Scheduler heading is **Schedule…** (not isolated New schedule). Schedule… Job row can jump to New job: close the child then `openDialog` `{ mode: "job" }` (`docs/specs/minion-schedule-maker.md` Always 1). **Scheduler** is the Day / Week / Month calendar of planned occurrences (`docs/specs/minion-schedule-views.md`); chips are time + job name; click → jobId; Week/Month outline today’s column/cell (2 CSS px `--accent` inset); Day view has no today box; firing still uses one `nextRun` per schedule. Contract: `docs/specs/minion-jobs.md`, `docs/specs/minion-plugins.md` SC3 / SC17 / SC18 / SC19 / SC20, `docs/specs/minion-schedule-maker.md`. Engine on disk at this SHA is still 1:1 `schedules.json` — pin (ab).

## Boundaries

- **Credentials stay in the app process and the keychain.** They are never drawn on screen and never cross into a page: the IPC answers with ids, names, numbers, times and fixed sentences, and a failed key save says "Could not save the key." rather than an error that could carry it.
- **Hub data is data.** Everything read through `records` is wrapped `untrusted: true`; the extension sends numbers only for usage.
- **The glance is plan remaining.** It is not session spend.
- **The app is its own process.** It starts no other server.
- **tmux write is the scheduler's.** Agents lists panes; it does not `send-keys`. Icebox session servers are not the engine.
- **A scheduled job reports in over stdio MCP, not a port.** Tools `schedule_progress` / `schedule_result` are live-run-gated hubOps (no token in the prompt). Plugin hubOps are not auto-listed as MCP tools (`TOOLS` is static). SC12 file is fallback. Spec: `docs/specs/minion-plugins.md` SC18.

## The icebox

`icebox/` holds the old Python server, the browser console and the previous desktop tray, with their tests, as reference only; nothing runs it. A feature that reuses something there `git mv`s it out. `icebox/README.md` lists what each folder holds; `docs/specs/desktop-icebox.md` is the audit of why each item was cut.

## Proposed, not built

Promote any of these only on the operator's say-so: a Quit item on the icon menu · one-instance-only launch (a second launch starting nothing; today it starts and runs without the hub) · registering an agent from the glance itself.
