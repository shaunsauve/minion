# Minion developer notes

Moved here from the old README when the README was rewritten for the public repository.

**Minion tracks your agentic workflow.**

A macOS menu-bar app (Electron) that shows how much of each agent plan is left: Claude, ChatGPT, Gemini, Grok and MiniMax. One click on the icon is a glance at the usage quotas of the logins you registered. A double click opens a settings pane to set up and register each agent. A local hub lets agents (over MCP) and a browser extension report in, and usage history is kept per account.

Specs are in `docs/specs/`. Epics, acceptance criteria, requirements and architecture are in `docs/`.

## Layout

| Path | What it is |
|---|---|
| `tray/` | The app: `main.mjs`, `hub/` (socket, MCP, native messaging host), `history/`, `usage/`, `bin/minion`, its `node:test` suite. |
| `extension/` | The browser extension. Must stay beside `tray/`: the app reads `extension/sites.json` and `manifest.json` through `../extension`. |
| `docs/` | Specs, epics, acceptance, requirements, architecture, TODO. |

## Recipes

`just` lists them.

| Recipe | Does |
|---|---|
| `just run` | Install dependencies if missing, then start the app detached (log `/tmp/minion.log`), restarting a running copy |

Without just: `cd tray && npm ci` (setup), `cd tray && node --test` (tests), `cd tray && npm run build` (unsigned app), `tray/bin/minion install --browser <name>` (browser host files; the operator runs this).

## Packaging

`extraResources` copies `extension/` to `Contents/Resources/extension/`. The app code sits in `app.asar`, so `hub/records.mjs` and `hub/host.mjs` reach `../../extension` and land on the same folder in both layouts. No code change was needed. `bin/minion` (install, MCP, host) runs from a checkout with system node and is not packaged.

## Frozen names

Renaming any of these orphans a login, a key or a browser pairing.

The usage root is `~/.minion` (accounts, plans, history, `hub.sock`, and the skill tally when it is injected). A launch moves an existing `~/.config/iahp-usage` there once and rewrites a native-messaging manifest whose host path still points at the old directory.

- every `IAHP_*` environment variable (`IAHP_USAGE_ROOT`, `IAHP_FAKE_USAGE`, ...)
- the `iahp-plan` keychain service
- the extension `key` in `extension/manifest.json` (fixes the Chromium extension id)
- Electron userData at `~/Library/Application Support/minion-watch`

The native messaging host name (`com.iahp.minion`) and the Firefox extension id (`minion@iahp`) were renamed 2026-12-09, before any install, so they are not frozen.

Test/isolation override, not a frozen name: `MINION_USER_DATA=<dir>` moves Electron's userData there; unset, it stays `~/Library/Application Support/minion-watch`. Pair it with a scratch `IAHP_USAGE_ROOT` for any launch that must not touch the operator's data.

Never run anything against these with a swapped `HOME`; point tests at a scratch `IAHP_USAGE_ROOT` instead.
