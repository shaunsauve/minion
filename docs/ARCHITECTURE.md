<!-- Carved from iahp ARCHITECTURE.md at 67033ef0 on 2026-12-08 -->

# Architecture — minion-watch

## minion-watch

<!-- VERIFIED: 2026-12-05 against docs/EPICS.md § E33 (the operator's words, 2026-12-04) and docs/specs/minion-watch.md; the app is not built yet — minion-watch/tray/ holds only .gitkeep on this date, so this section states intent, not code -->

**What it is.** The operator's own app, inside minion-watch (`minion-watch/`, `docs/specs/minion-watch.md`) and separate from the skill library. It has two surfaces and nothing else.

| Surface | Trigger | What it does |
|---|---|---|
| The glance | a single click on the menu-bar icon (macOS) or the system-tray icon (Windows/Linux) | shows the usage quota of every agent registered and logged in through the app |
| The app window | a double click on that icon | holds a settings pane to set up and register each agent |

The five agents are Claude (Anthropic), ChatGPT (OpenAI), Gemini (Google), Grok (xAI) and MiniMax — the five the archived fetchers already cover. The settings pane has one entry per agent, and from it the operator logs in / authorizes that agent so it is registered. An agent that is not registered is not listed in the glance.

**Where the numbers come from.** Each registered agent's usage is fetched from that provider's own API. While the app runs, the fetch repeats every 5 minutes and the glance shows the latest. What is reused from the archive at `minion-watch/icebox/tray.archive/usage/` is functional only: the five fetchers, keychain storage and `snapshot()`. Nothing visual is carried over, and the archived window is not restyled.

**Boundaries.** The app is a process of its own. It does not start the library server (`minion-watch/icebox/server/iahp-server.sh`) and never binds, mutates or stops port 4247; that server stays what it is for the console and the extension, and is neither copied into the app nor deleted. Credentials stay in the app process and are never drawn on screen. The glance is plan remaining: it is not console Usage (E15.24) and it is not session spend (E29).

**Not decided.** How each agent is logged in and authorized — a sign-in flow or a pasted key — is per provider, chosen by what that provider's usage API accepts. That is `/architect`'s call in `docs/EPICS.md` E33.4; this section does not invent one.

**Proposed, not built.** Promote any of these only on the operator's say-so: a Quit item on the icon menu · forgetting or unregistering an agent · showing unregistered agents as `Not registered.` · one-instance-only launch (a second launch starting nothing) · closing the glance and leaving the icon · registering an agent from the glance surface · a manual refresh control · a "last updated" time.



### The server, in one paragraph

A Python HTTP server (`minion-watch/icebox/server/iahp_server.py`) loads route modules from
`minion-watch/icebox/server/server_routes/` — **58 routes across 17 modules** — and serves a TypeScript console from
`minion-watch/icebox/console/dist`. It has no framework and no build step for the console's own code (`tsc`, not a
bundler); the console is plain ES modules with an import map. Runtime state lives in the **git
common dir** (`<common>/iahp-server/`), so every worktree of a repo shares one registry, one
daemon record and one log.

The server is **an enhancement, never a dependency** (`docs/VISION.md`): no skill may quietly stop
working when the server is down. That is the rule that keeps the library honest, and it is why
the server's own pieces live under `_shared/` beside the library's other scripts rather than in a
package of their own.

**The server and the console are documented in `docs/DESIGN.md`** — 970 lines covering the nav,
Setup, Unregistering, Servers, Board, Sessions, Worktrees, Apocrypha, Schedule, Connectors,
Laya and Usage. **What a person is trying to DO is `docs/USER-JOURNEY.md`** — 16 journeys, each
naming what "the story is true" means.
