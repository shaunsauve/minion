<!-- Carved from iahp REQUIREMENTS.md at 67033ef0 on 2026-12-08 -->

# Requirements — minion-watch

## minion-watch

These sentences cite `docs/ARCHITECTURE.md` § minion-watch. No `A#` covers them. `check: none` until `/qa` writes one. This file does not invent the number.

**The operator's words (2026-12-04), `docs/EPICS.md` E33.** A single click on the menu-bar icon on macOS (the system-tray icon on Windows and Linux) is a quick glance at the usage quotas of the agents that have been registered and logged in through the app. A double click on that icon brings up the app itself. The app does very little at this point: a settings pane to set up and register each agent. The agents are Claude, ChatGPT, Gemini, Grok and MiniMax — all the frontier labs, MiniMax as well. Each registered agent's usage is fetched from that provider's own API and refreshed every 5 minutes while the app runs.

**Where it lives.** minion-watch is `minion-watch/`, its own initiative inside iahp and separate from the skill library (`docs/specs/minion-watch.md`). The new app is built in `minion-watch/tray/`. The previous desktop tree is archived at `minion-watch/icebox/tray.archive/`, kept for function reuse only: the five usage fetchers, keychain storage and `snapshot()`. Nothing visual is carried over from it.

**Constraints, not features.** Credentials are never drawn on screen. The app does not start the library server (`minion-watch/icebox/server/iahp-server.sh`) and never binds, mutates or stops port 4247. The glance is plan remaining; it is not console Usage and it is not session spend.

**Not decided.** How each agent is logged in and authorized — a sign-in flow or a pasted key — is per provider, and is `/architect`'s call in `docs/EPICS.md` E33.4. Nothing in this file invents one.

**Proposed, not built.** Promote any of these only on the operator's say-so: a Quit item on the icon menu · forgetting or unregistering an agent · showing unregistered agents as `Not registered.` · one-instance-only launch (a second launch starting nothing) · closing the glance and leaving the icon · registering an agent from the glance surface · a manual refresh control · a "last updated" time.
