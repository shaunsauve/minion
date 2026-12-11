# Minion developer notes

Moved here from the old README when the README was rewritten for the public repository.

**Minion tracks your agentic workflow.**

A macOS menu-bar app (Electron) that shows how much of each agent plan is left: Claude, ChatGPT, Gemini, Grok and MiniMax. One click on the icon is a glance at the usage quotas of the logins you registered. A double click opens a settings pane to set up and register each agent. A local hub lets agents (over MCP) and a browser extension report in, and usage history is kept per account.

Extracted from the iahp skill library on 2026-12-08, history kept (`git log --follow` reaches back past the E34 move from `iahp-desktop/` to `minion-watch/`; the project was renamed Minion on 2026-12-09). Specs are in `docs/specs/`; epics, acceptance criteria, requirements and architecture carved from iahp are in `docs/` (each carries a "Carved from iahp ..." header). Citations of files that stayed in iahp are written `iahp:_shared/...` or `iahp:skills/...`.

## Layout

| Path | What it is |
|---|---|
| `tray/` | The app: `main.mjs`, `hub/` (socket, MCP, native messaging host), `history/`, `usage/`, `bin/minion`, its `node:test` suite. |
| `extension/` | The browser extension. Must stay beside `tray/`: the app reads `extension/sites.json` and `manifest.json` through `../extension`. |
| `icebox/` | Reference code cut from the old desktop (console, server, archived tray, their tests). **Nobody runs it.** Read it to reuse a function; code you reuse moves out to the feature. See `icebox/README.md`. |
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

These keep their old `iahp` spelling on purpose. Renaming any of them orphans the operator's logins, history and browser pairing.

- `~/.config/iahp-usage` (accounts, plans, history, `hub.sock`)
- every `IAHP_*` environment variable (`IAHP_USAGE_ROOT`, `IAHP_FAKE_USAGE`, ...)
- the `iahp-plan` keychain service
- the extension `key` in `extension/manifest.json` (fixes the Chromium extension id)
- Electron userData at `~/Library/Application Support/minion-watch`

The native messaging host name (`com.iahp.minion`) and the Firefox extension id (`minion@iahp`) were renamed 2026-12-09, before any install, so they are not frozen.

Test/isolation override, not a frozen name: `MINION_USER_DATA=<dir>` moves Electron's userData there; unset, it stays `~/Library/Application Support/minion-watch`. Pair it with a scratch `IAHP_USAGE_ROOT` for any launch that must not touch the operator's data.

Never run anything against these with a swapped `HOME`; point tests at a scratch `IAHP_USAGE_ROOT` instead.
