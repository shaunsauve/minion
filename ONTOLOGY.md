# Ontology

The nouns of this project. What each thing is, what it is not, and how they relate.

Status lives in `RESUME.md` and `docs/TODO.md`. How to run it lives in the README. How it is built lives in `docs/ARCHITECTURE.md`. The deeper domain essays in `docs/` must not contradict this file.

## Minion

**Is.** The macOS menu-bar app in `tray/` (Electron), plus its browser reporter in `extension/` (Chromium and Firefox packs).

**Is not.** The iahp skill library it was extracted from, or the library's HTTP server and console (those survive only as reference code in `icebox/`).

## Provider

**Is.** An AI company whose plan the app watches: Claude, ChatGPT, Gemini, Grok, MiniMax, Antigravity. Usage groups "by provider". Each provider is one type card in the bundled catalog (`docs/specs/minion-plans.md`).

**Is not.** A program running on this Mac (that is an agent). Not a named login (that is an account). Until 2026-12-13 this entry was called "Agent".

## Agent

**Is.** An AI coding program running on this Mac: a harness (Claude Code, Codex, Grok, Gemini, pi, opencode, …) driving a provider's model. Each agent is running one AI session. The Activity plugin's list of them is labelled **Sessions** (T-SESSIONS-NAME); the plugin id stays `agents`.

**Is not.** The provider (Claude is a provider; `claude` running in `~/src/minion` is an agent), or the account it signs in with.

## AI session

**Is.** One run of an agent: its conversation, recorded in that harness's AI session log (`~/.claude*/projects/…/<id>.jsonl`, `~/.codex/sessions/…`, …). Usage, Projects and Activity count tokens and time per AI session. Write **AI session** when distinguishing a tmux session or a browser login. The Sessions list and Session page are the UI labels for that list (T-SESSIONS-NAME); the old "never bare session" line is superseded for those labels.

**Is not.** A browser login, a terminal (tmux) session, or a plan's 5-hour window. A Grok session-folder grouping is not this noun and not Minion Project (`docs/specs/minion-harness-session.md`).

## Harness extras

**Is.** An optional bag of facts one harness recorded about one AI session, keyed by harness id. First slice: Grok (`generated_title`, `last_turn_summary` when present, Grok project grouping, `git_root_dir`, nested subagents). Shown on that Session page when the bag exists. Spec: `docs/specs/minion-harness-session.md`.

**Is not.** Required fields on every AI session. A Claude session has no Grok bag and no empty Grok rows. Not Minion Project. Not a second Minion agent (subagents stay nested, AG3).

## Browser login

**Is.** A website a browser profile is signed in to, as the extension last saw it (signed in or not, and at most a display name). The browser plugin uses it to send an agent's work to the profile that has the login.

**Is not.** An AI session, and never a cookie or token: those never leave the browser. Not written "browser session" in the app. The Sessions list is the Activity plugin's label for agents (T-SESSIONS-NAME).

## Account

**Is.** One registered login for a provider, set up in the settings pane. Credentials stay in the app process and the `minion-plan` keychain service. An instance of a provider type (`accounts.json`).

**Is not.** Shown in the glance until it is registered. Not the provider type card (that is the plan catalog).

## Plan window

**Is.** One usage limit on a provider's plan, with its own key, reset, and % left: `5h`, `week`, Grok `included` / `bot` / `chat *`, a Gemini model id. Known windows live on the provider card; extras from a payload still count.

**Is not.** An account, a billing tier (Max/Pro), or session spend.

## Glance template

**Is.** The named layout that draws one account's windows in the glance: `standard-bars`, `grok-split`, or `gemini-models`. The provider card names which one.

**Is not.** A new visual system, and not a fourth layout. The hover card and the dashboard show every window regardless of template.

## Usage

**Is.** How much of an account's plan is left, fetched from that provider and refreshed while the app runs.

**Is not.** Session spend, or the old console's Usage view.

## Glance

**Is.** What one click on the menu-bar icon shows: usage for every registered account.

**Is not.** The app window. A double click opens that, and it holds the settings pane.

## Hub

**Is.** The app's local endpoint (`tray/hub/`, socket at `~/.config/iahp-usage/hub.sock`) through which agents (over MCP) and the browser extension (over native messaging) report in.

**Is not.** A network service: the hub listens on a Unix socket only. A separate, opt-in plugin, **Phone**, listens on one TCP port for the operator's own paired phones (`docs/specs/minion-companion.md`).

## History

**Is.** Usage kept over time, per account (`tray/history/`).

**Is not.** A log of agent activity. Not scheduler job-run History (that is the job page).

## Job

**Is.** The work the scheduler runs: name, project, agent, login, prompt, model, permission mode, Run in, timeout, and the history of every run of that work. Jobs is the sidebar topic that lists them (one row per job). You create a job and may attach times to it.

**Is not.** A clock. Two times of day are not two jobs. Not an AI session (one job run is one AI session). Not the Scheduler calendar.

## Schedule

**Is.** *When* a job fires: `when` + enabled + next / occurred, always with a `jobId`. Zero or more per job; several may be enabled together. The calendar chips occurrences of enabled schedules.

**Is not.** A prompt, a project, or a history. You do not create a schedule in isolation. MCP `scheduleId` is a compatibility name for the **job** id of the live run.

## Icebox

**Is.** Code cut from the old desktop, kept to read and reuse. Code reused from it moves out to the feature.

**Is not.** Run, tested, or shipped.
