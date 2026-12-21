<!-- Carved from iahp REQUIREMENTS.md at iahp:67033ef0 on 2026-12-08 -->

# Requirements — minion

## minion

These sentences are the requirements behind `docs/ARCHITECTURE.md` (rewritten 2026-12-09). No `A#` covers them. `check: none` until `/qa` writes one. This file does not invent the number.

**The operator's words (2026-12-04), `docs/EPICS.md` E33.** A single click on the menu-bar icon on macOS (the system-tray icon on Windows and Linux) is a quick glance at the usage quotas of the agents that have been registered and logged in through the app. A double click on that icon brings up the app itself. The app does very little at this point: a settings pane to set up and register each agent. The agents are Claude, ChatGPT, Gemini, Grok and MiniMax — all the frontier labs, MiniMax as well. Each registered agent's usage is fetched from that provider's own API and refreshed every 5 minutes while the app runs.

**Where it lives.** minion is its own repo (extracted from iahp 2026-12-08; the pre-move plan is `docs/specs/minion.md`). The app is `tray/`; the fetchers, keychain storage and `snapshot()` are in `tray/usage/`. The previous desktop tree is reference only, at `icebox/tray.archive/`. Nothing visual was carried over from it.

**Constraints, not features.** Credentials are never drawn on screen. The app binds no TCP port: the hub is a unix socket (`hub.sock`, `docs/specs/minion-hub.md`). The glance is plan remaining; it is not session spend.

**Decided (E33.4, E35).** Sign-in is per provider, as built in `tray/usage/signin.mjs` and specified in `docs/specs/desktop-agent-login.md` and `docs/specs/minion-accounts.md`.

**Decided (T-PLAN-CATALOG, operator 2026-12-16).** Provider and plan *characteristics* are data: a bundled JSON catalog read once at boot (`tray/usage/providers.json`). Named logins stay instances in `accounts.json`. Adding a usage window is editing that card (keys, period, class, glance-default, glance template), not hunting parsers and glance code. Parsers, fetchers, sign-in, and OAuth stay code. A missing or invalid catalog is a boot failure. Spec: `docs/specs/minion-plans.md`. This file does not invent an F# for it.

**Decided (T-MAC-FLOOR, operator 2026-12-16).** Two macOS DMGs, same app JS: default Electron 45 / macOS 13+; a second artifact Electron 43 / macOS 12.0. Do not pin the default down to 43. Floor is 12; 11 is already gone. Spec: `docs/specs/minion-packaging.md`. This file does not invent an F# for it.

**Decided (schedule maker, operator 2026-12-21).** One task: name a run, say when it fires, pick a project, write the prompt, Save. Canonical: `docs/specs/minion-schedule-maker.md`. Always: child OS window (not pane, not coverWindow); simple Save writes `enabled: false`; enable only after Show command for the current draft (SC1); one firing; local calendar; project stores id, shows name (SC15); short fields hug; Custom nested in the same window; harness off the first screen. Repeat: Does not repeat / Daily / Weekly on {weekday} / Every weekday / Custom…. Custom: Repeat every N {minutes,day,week,month,year}, Repeat on (week), Ends Never/On/After. More options: agent, login, model, mode, Run in, timeout, trigger, Show command, Enabled. Engine SC1–SC17 and Custom nextRun stay in `docs/specs/minion-plugins.md`. Historical `docs/research/scheduler-*.md` recs are not requirements. This file does not invent an F# for it.

**Decided (T-SCHED-RUNHOW, operator 2026-12-21).** A scheduled run has no one to approve tools; bypass (or that agent's equivalent) is what actually works — anything that would have asked is denied. Surface that caveat on Permission mode (always visible). Create default is `bypassPermissions`; existing records keep their stored `permissionMode` (missing field stays `default`; do not migrate). **Run in:** New session (default) is today's headless `-p` spawn, print and exit — not a new tmux session this pass. Existing session attaches via tmux: pick a live session whose pane cwd realpath is that project; store `#{session_id}` + cwd, show the name. Session gone at fire → `failed: session gone` (no New fallback). Pane still working after a short wait → `skipped: session busy` (no C-c). Agents AG1 stays read-only; scheduler is the tmux writer. Spec: `docs/specs/minion-plugins.md` SC3 / SC17 and the maker More options. This file does not invent an F# for it.

**Decided (E53 / T-SHIP-ARCH, 2026-12-20).** Direct download (website + GitHub) is the ship channel. Mac App Store sandbox cannot keep session-log read, keychain, CLI spawn, `hub.sock`, native-host install, or scheduler spawn — MAS-incompatible-core. **Operator 2026-12-20:** abandon App Store; GitHub releases for now (unsigned DMGs as 0.4.0). Do not implement MAS. Bundle id stays `com.iahp.minion.app`. Spec: `docs/specs/minion-appstore.md`. This file does not invent an F# or N# for it.

**Proposed, not built.** Promote any of these only on the operator's say-so: a Quit item on the icon menu · showing unregistered agents as `Not registered.` · one-instance-only launch (a second launch starting nothing) · registering an agent from the glance surface. Built since E33 on later asks: removing an account (E35), Rescan (E35.12), the card's `Checked` time (E37), the glance closing while the icon stays.
