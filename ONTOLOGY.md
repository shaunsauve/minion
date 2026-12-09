# Ontology

The nouns of this project. What each thing is, what it is not, and how they relate.

Status lives in `RESUME.md` and `docs/TODO.md`. How to run it lives in the README. How it is built lives in `docs/ARCHITECTURE.md`. The deeper domain essays in `docs/` must not contradict this file.

## Minion Watch

**Is.** The macOS menu-bar app in `tray/` (Electron), plus its browser extension in `extension/`.

**Is not.** The iahp skill library it was extracted from, or the library's HTTP server and console (those survive only as reference code in `icebox/`).

## Agent

**Is.** An AI provider whose plan the app watches: Claude, ChatGPT, Gemini, Grok, MiniMax.

**Is not.** A running agent session. The app reports what is left on a plan, not what a session is doing.

## Account

**Is.** One registered login for an agent, set up in the settings pane. Credentials stay in the app process and the `iahp-plan` keychain service.

**Is not.** Shown in the glance until it is registered.

## Usage

**Is.** How much of an account's plan is left, fetched from that provider and refreshed while the app runs.

**Is not.** Session spend, or the old console's Usage view.

## Glance

**Is.** What one click on the menu-bar icon shows: usage for every registered account.

**Is not.** The app window. A double click opens that, and it holds the settings pane.

## Hub

**Is.** The app's local endpoint (`tray/hub/`, socket at `~/.config/iahp-usage/hub.sock`) through which agents (over MCP) and the browser extension (over native messaging) report in.

**Is not.** A network server. Nothing binds a port.

## History

**Is.** Usage kept over time, per account (`tray/history/`).

**Is not.** A log of agent activity.

## Icebox

**Is.** Code cut from the old desktop, kept to read and reuse. Code reused from it moves out to the feature.

**Is not.** Run, tested, or shipped.
