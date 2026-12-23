# Live working, idle, and updates (T-LIVE-EVENTS)

**What this is.** One model for “is something working now?” and for when every surface redraws. Design only. It supersedes the split clocks in glance R12 / U16 / AG6 for *working* and *in-use*. It does not replace usage API refresh (`docs/specs/minion-refresh.md`: 5 minutes, `retry-after`, `glanceShown`).

**Asked (operator, 2026-12-18).** Woke the display: menu-bar Minion **green**, Activity glance every row **Zzz** (shaun 1 h 32 min … iahp 60 h). *"I just woke up the display and I see a green minion but no working agents. why is this happening. I keep seeing inconsistencies. Take a step back use architect to make a more holistic approach to events, and updates."*

**Delivery fact, not architecture.** The live Electron main on this Mac at write time is pid 67960, started **2026-12-17 23:18:26**. Git already has later work (including T-GLANCE-LIVE-OPEN `f14a830`). A screenshot of that process is not a verdict on HEAD. Restart with `just run`. Never `pkill`.

<!-- VERIFIED: 2026-12-18 against tray/usage/activity.mjs + tray/main.mjs checkActivity/paintTrayIcon/powerMonitor + tray/plugins/agents/match.mjs AG5 + tray/plugins/agents/logs.mjs claudeLastAt + tray/plugins/host.mjs sleep/wake + tray/node_modules/electron/electron.d.ts PowerMonitor -->

## The one working-now fact

There is **one list**. Each row is:

| Field | Meaning |
|---|---|
| account | Minion account id, or none (login not in Usage yet) |
| harness | `claude` / `codex` / `grok` / `gemini` / `agy` / … (AG3 / AG-AGY) |
| project/place | AG-PLACE: worktree folder, else repo root, else cwd |
| since | when this row last became working (ms) |

The list is empty, or it is not. There is **no second boolean**.

| Surface | Green / working iff |
|---|---|
| Menu-bar icon (U16) | the list is **non-empty** |
| Usage glance row | **that account** is on the list |
| Activity glance / Agents row | **that project + harness** is on the list |
| Hover **working** / **idle** | same membership as the row the pointer is on |

Hover words stay **working** and **idle**. Idle duration is `now − last work on that row`, from the same fact, not a second clock.

**Owner.** The **host** holds the list (core, not a plugin). The Activity plugin is a *view* of it (and of running-but-idle agents). Turning Activity off does not mint a second detector; the icon still reads this list. A probe that did not run is **unknown**, not idle (`~/.claude/skills/_patterns/unknown-is-a-state.md`). The icon has only two paints (green / template): unknown paints template, never a stale green from the last successful probe.

**Window.** A row is working while its last *work* signal is younger than **30 s** (the 2026-12-14 amendment; glance R12’s “60 s” in one paragraph is superseded here). 30 s is latency, not a second definition.

## What counts as working (the product fork)

Do not keep two detectors. Today they disagree:

| | Who is “working”? | Code |
|---|---|---|
| **(A)** | A live agent **CLI process** (`claude` / `codex` / `grok` / `gemini` / `agy` / …) **and** that process’s matched log shows work in the last 30 s. No matched log: CPU above 5% that round only. | Activity AG3 + AG5; `tray/plugins/agents/match.mjs` `buildRows` |
| **(B)** | An attributed session **log mtime** in the last 30 s. No process. | U16 / glance R12; `tray/usage/activity.mjs` `tick()`; `activeIds` in `tray/main.mjs` |
| **(C)** | **(A)** plus GUI apps that have a **real local signal** (not “the app is open”). | `docs/research/desktop-app-signals.md` summary table. Operator 2026-12-18 already expected Claude Desktop / Chat / Cowork to show working. |

**(B) is forbidden.** It is how a green Minion appears with every Activity row Zzz: a log tick (Desktop, Cowork, or Claude Code **wake bookkeeping**) with no matched CLI work.

Claude Code already taught this: `tray/plugins/agents/logs.mjs` `claudeLastAt` ignores untimestamped bookkeeping (`last-prompt`, `ai-title`, `mode`, `permission-mode`, `session-owner`, …) and `away_summary`, because those append on wake to idle sessions. Core `usage/activity.mjs` still stats **file mtime**. Same wake, two answers.

**Recommend (A) for the one fact that closes the screenshot.** Icon, Usage, Activity, and hover cannot disagree. GUI Claude Desktop remains off the list until fork (C) is taken.

**Fork (C) — do not take it silently.** It **amends AG3** (today: CLI `comm` / first script). Research already says Code-tab transcripts are the same files as the CLI (no new detector); Chat/Cowork need session-file mtimes or opt-in hooks, not process-open. Until (C): Desktop is not working-now, even if it writes a log. Do not add a “Desktop working” boolean beside the list.

Rejected: treating “app open” as working (Gemini Mac, Grok Bot cloud tasks — research table: no local work signal).

## One event set

Consumers **subscribe**. They do not each own a `setInterval`. Cadence is derived from this set. (`~/.claude/skills/_patterns/live-updates.md`: arrival is an invalidation; default transport is a poll whose interval can differ by whether a view is open — one scheduler, not four.)

| Event | When | Electron / source (measured 2026-12-18, Electron 45 `powerMonitor` in `tray/node_modules/electron/electron.d.ts`) |
|---|---|---|
| `tick` | The scheduler’s next due time (below) | Host; **not** `setInterval` across sleep |
| `sleep` | Mac **suspends** | `powerMonitor` `suspend` — already forwarded as plugin `sleep` |
| `wake` | Mac **resumes** | `powerMonitor` `resume` — already plugin `wake` |
| `display-off` / `display-on` | Built-in display sleeps / wakes while the Mac may stay up | **Not in Electron `powerMonitor`.** There is no `display-sleep` / `display-wake` event. `lock-screen` / `unlock-screen` are the lock. `user-did-become-active` / `user-did-resign-active` are **login session** activate/deactivate (darwin), not the panel. `PowerSaveBlocker` `prevent-display-sleep` **blocks** display sleep; it does not observe it. Wrapping AppKit `NSWorkspace` `screensDidSleepNotification` / `screensDidWakeNotification` is **unverified** (no binding in this tree). The events stay in the set: coder measures; if the process cannot hear display-on, that gap is the screenshot and stays named. |
| `glance-open` / `glance-close` | Popover shown / hidden | Host `glanceShown` (T-GLANCE-LIVE-OPEN), **not** `BrowserWindow.isVisible()`. Plugin names stay `glanceOpen` / `glanceClose`. |
| `page-open` / `page-close` | A plugin or app page shown / hidden | Existing `pageOpen` / `pageClose` |
| `log-write` | A watched session log’s **work** signal changed (mtime or `claudeLastAt`) | Host scan / folder watch of the **hot set** already used by `usage/activity.mjs` (files touched in 24 h). Content is still not a product signal (history R5). |
| `process-change` | Agent CLI pids appeared, exited, or changed cwd | Observed on a probe round (one `ps` + `lsof`, AG2). Not a second daemon. |

Also already on the plugin bus, unchanged: `start`, `stop`, `prefs`, `usage.changed`.

**Sleep.** On `sleep` (and on `display-off` once it exists): pause probes; do not paint a new idle. Unsampled time stays **unknown** in Activity history (already AG: a gap, never idle).

**Wake.** On `wake` **and** on `display-on`: **one** working-now round immediately, then re-arm. Usage refresh on wake stays `minion-refresh.md` (do not trust the 5-minute timer; first look / this event starts a full round). Scheduler already re-checks on `wake` (SC6); it subscribes here rather than to a private clock.

**Do not trust `setInterval` across sleep.** Arm **one** `setTimeout` from the last finished round and the current open/closed state; on sleep, clear it; on wake / display-on / glance-open / page-open, run one round and arm again. Wall clock decides due, never “N interval firings.”

### Derived cadence (not four timers)

| Condition | Next working-now probe |
|---|---|
| Glance or Activity/Agents page open (`glanceShown` or `pageOpen`) | 10 s after the last finished round |
| Neither open | 60 s after the last finished round |
| `log-write` or `process-change` | one round now if the last round is not in flight (AG6: rounds never overlap) |
| `wake` / `display-on` / glance-open / page-open | one round now |
| `sleep` / `display-off` | none until wake / display-on |

Usage API remains **5 minutes** (`REFRESH_MS`), plus hidden→shown one full round (`minion-refresh.md` R3/R5). That is plan remaining, not working-now. Do **not** add a 10 s usage poll. Do **not** add a third in-use cadence to glance R12.

In-use scan of log *roots* (the 5-minute full listing into a hot set, `FULL_MS`) stays a cost cap inside the one probe, not a separate product clock.

## Glance send vs visible

T-GLANCE-LIVE-OPEN: usage rows go to the popover while `glanceShown` is true, not while `isVisible()`. Activity glance rows are a **plugin** `ui.setGlance` path (`tray/plugins/agents/index.mjs` `publish` → host `ui.setGlance`), not the usage refresher. They must still follow the same open/close events. `checkActivity` today gates on `glance.isVisible()` (`tray/main.mjs`); that is the same class of bug and dies with the second detector.

## Where the code differs (today)

**After E74 (2026-12-23).** One producer, one clock. What is still not the spec:

1. **display-on: not wired (E74).** Electron 45.6.1 `powerMonitor` (`tray/node_modules/electron/electron.d.ts`) has `suspend` / `resume` / `lock-screen` / `unlock-screen` / `user-did-become-active` / `user-did-resign-active` and no display sleep or wake event; no `NSWorkspace` screens binding exists in this tree and none was added. The process cannot hear display-on, so a display-only wake runs no extra round: the icon follows the next scheduled round (≤ 60 s closed, ≤ 10 s with the glance open; opening the glance runs one now). Nothing aliases lock or login-session events as the display. This is the remaining gap behind the screenshot's timing, not its disagreement: the icon and Activity now read one list, so they cannot disagree, only lag together.
2. **log-write / process-change are not observed.** No folder watch was added (that would be a second watcher). Both are noticed on the next probe round; `live.poke()` (tray/live.mjs) is the entry a future watcher would call.
3. **Activity's local rounds remain for its tests.** Shipped, the plugin is `source: "host"` (fed by the host's `live` event, no `ps` or timer of its own). `createAgents(minion, { run })` without `source` still probes by itself; only the plugin's own test files use that path.
4. **Stale comments outside this change's files:** `tray/refresh.mjs` (activeIds “last 60 s (usage/activity.mjs)”) and `tray/history/logs.mjs` (“shared with usage/activity.mjs”) still name the removed module.

**Before E74 (2026-12-18), kept for the record.** Two producers, several clocks, incomplete wake:

1. **Icon + Usage green:** `createActivity` in `tray/usage/activity.mjs` — file mtime ≤ 30 s (`ACTIVE_MS`). `paintTrayIcon` greens if `activeIds` has any truthy account id. **No `ps`.**
2. **Activity working:** `buildRows` — live AG3 process **and** matched log work (`claudeLastAt` for Claude, else mtime) ≤ `workingSeconds` (default 30). Glance rows: `ui.setGlance`.
3. **Clocks:** icon `setInterval` 10 s with a 9 s / 14 s gate (U16 wanted 10 s open / 15 s hidden). In-use comment in `main.mjs` still says 10 s / 60 s in one place. Activity AG6: 10 s open / 60 s closed, pause `sleep`, one round `wake`. Usage API: 5 min. Working window: 30 s in code and the 2026-12-14 amendment; R12 still says 60 s in its first paragraph.
4. **Wake:** `powerMonitor.on("suspend"|"resume")` → `plugins.sleep()` / `wake()` only. Display-only sleep (operator: woke the display) may emit **neither**. Icon can keep last green paint; Activity can rebuild idle on the next round that actually runs.
5. **Open flag:** usage send uses `glanceShown`; in-use still uses `isVisible()`.

## The test that fails today

**Screenshot (green tray + all Activity Zzz after display wake).** After **display-only** sleep (screens off, Mac not `suspend`), wake the display, open the glance Activity tab (or look at an already-open one). **Today:** menu-bar icon green, every Activity row Zzz with long idle (operator 2026-12-18: shaun 1 h 32 min … iahp 60 h). **After:** icon green **iff** working-now is non-empty; an Activity row is working **iff** that project/harness is on the same list. Same fact, same 30 s work signal. A coded stand-in: freeze the clock, emit `display-on` without `resume`, hold a log-mtime tick with **no** matching CLI (or a CLI whose `claudeLastAt` is hours old): icon must not stay green while Activity is all idle.

**Log-only tick vs CLI working (the red that proves (B) is gone).** Write (or age) an attributed session log in the last 30 s with **no** matching `claude`/`codex`/`grok`/`gemini`/`agy` process. **Today:** `activity.tick()` includes that account → icon green; Activity unchanged (Zzz / not listed). **After (A):** list empty → icon template, Usage row not green, Activity not working. A second fixture: live `claude` + matched log work within 30 s → icon green, that account green, that Activity row **working**. Do not `pkill`; stub `ps` / temp log roots.

## Pointers (this file is the live spec)

| Was | Now |
|---|---|
| glance R12 in-use cadence and 60 s window | UX only (green icon, “active now”); membership and clocks → here |
| usage U16 icon cadence | green iff list non-empty; clocks → here |
| plugins AG5 / AG6 | AG5 membership = this list; AG6 cadence = derived table |
| plugins Events `sleep`/`wake` | subset of this set; display-on/off when the platform emits them |
| refresh R5 “10 s is in-use/activity” | still not a usage poll; in-use lives here |

## Coder (after this spec)

Not this dispatch. Order: (1) one host list, detector **(A)**, tests above red then green; (2) icon, Usage `activeIds`, Activity `state`, hover words all read it — delete the second boolean in `usage/activity.mjs` *as a product signal* (hot-set listing may remain as the log half of **(A)**); (3) one scheduler from the event set, `glanceShown` for in-use, pause on `sleep`, one round on `wake`; (4) `display-on` if a measured API exists, else leave the gap named; (5) do not take fork **(C)** in the same change.

## Design decisions

| Decision | Rationale | Alternatives |
|---|---|---|
| One list in the host | Icon is core; a plugin-off must not invent a second detector | Activity owns the list (icon dies when the plugin is off) |
| Recommend (A); (C) is a named AG3 fork | Operator asked for consistency *and* Desktop; Desktop contradicts AG3. Quiet (C) would ship a second meaning of “agent” | (B) (screenshot); (C) now (no measured Chat/Cowork signal in-tree except log mtime, which is (B)) |
| One timeout, re-armed | `setInterval` across display sleep is how last-green and last-Zzz diverge | Keep four intervals and “also listen for wake” (a third cadence) |
| Display-on in the set even if Electron has no API | The screenshot is display wake, not `resume` | Pretend `user-did-become-active` is display (it is not) |
)
