# Minion developer notes

**Minion tracks your agentic workflow.**

A macOS menu-bar app (Electron) that shows how much of each agent plan is left: Claude, ChatGPT, Gemini, Grok and MiniMax. One click on the icon is a glance at the usage quotas of the logins you registered. A double click opens a settings pane to set up and register each agent. A local hub lets agents (over MCP) and a browser extension report in, and usage history is kept per account.

Minion was extracted from an earlier desktop project, which is why some names keep an `iahp` spelling (see Frozen names). Specs are in `docs/specs/`; requirements, architecture and design notes are in `docs/`.

## Layout

| Path | What it is |
|---|---|
| `tray/` | The app: `main.mjs`, `hub/` (socket, MCP, native messaging host), `history/`, `usage/`, `bin/minion`, its `node:test` suite. |
| `extension/` | The browser reporter (`lib/` + `apps/chromium` + `apps/firefox`). Must stay beside `tray/`: the app reads `extension/lib/sites.json` and the pack manifests through `../extension`. |
| `docs/` | Specs, requirements, architecture, design notes. |

## Recipes

`just` lists them.

| Recipe | Does |
|---|---|
| `just run` | Install dependencies if missing, then start the app detached (log `/tmp/minion.log`), restarting a running copy |
| `just dist` | Install dependencies if missing, then build the unsigned DMGs (arm64 and x64) into `tray/dist/` |

Without just: `cd tray && npm ci` (setup), `cd tray && node --test` (tests), `cd tray && npm run build` (unsigned .app) or `npm run dist` (DMGs), `tray/bin/minion install --browser <name>` (browser host files; the operator runs this).

## Packaging

`npm run dist` builds `Minion-<version>-arm64.dmg` and `Minion-<version>-x64.dmg` (ad-hoc signed with `identity: "-"` and no hardened runtime, which needs a Developer ID entitlement setup; not notarized). appId `com.iahp.minion.app` is frozen with the other names below.

`extraResources` copies `extension/lib` and `extension/apps` to `Contents/Resources/extension/`. The app code sits in `app.asar`, so `hub/records.mjs` and `hub/host.mjs` reach `../../extension` and land on the same folder in both layouts. `bin/minion` (install, MCP, host) runs from a checkout with system node and is not packaged. `npm run build` / `dist` run `pack.sh` first so packed copies match `lib/`.

## Frozen names

These keep their old `iahp` spelling on purpose. Renaming any of them orphans existing users' logins, history and browser pairing.

- `~/.minion` (accounts, plans, history, `hub.sock`). `~/.config/iahp-usage` is not read, written, or offered on reinstall.
- every `IAHP_*` environment variable (`IAHP_USAGE_ROOT`, `IAHP_FAKE_USAGE`, ...)
- the `iahp-plan` keychain service
- the extension `key` in `extension/apps/chromium/manifest.json` (fixes the Chromium extension id)
- Electron userData at `~/Library/Application Support/minion-watch`

The native messaging host name is `com.snowcreeksoftware.minion`; the Firefox add-on id is `minion@snowcreeksoftware.com`. They are not frozen `iahp` names.

Test/isolation override, not a frozen name: `MINION_USER_DATA=<dir>` moves Electron's userData there; unset, it stays `~/Library/Application Support/minion-watch`. Pair it with a scratch `IAHP_USAGE_ROOT` for any launch that must not touch the operator's data.

Never run anything against these with a swapped `HOME`; point tests at a scratch `IAHP_USAGE_ROOT` instead.

## Uninstall

`Casks/minion.rb` is the clear-slate list. `brew uninstall --zap --cask minion` trashes every path in its `zap` stanza, including `~/.config/iahp-usage` and `~/.minion`. Plain `brew uninstall` removes the app and leaves that data; Homebrew will not run `zap` unless `--zap` is passed.

Dragging the app onto AppCleaner finds `~/Library` folders named with `Minion` or `com.iahp.minion.app`, including `minion-watch` and `Logs/Minion`. It does not look in `~/.config` or `~/.minion`. Those two stay until `--zap`.

A later install that finds those folders, and has no `previous-choice.json` in userData, asks once: keep the data, or move the listed folders to the Trash. Closing that window keeps the files for the session and asks again on the next launch.

The `iahp-plan` keychain items are not in the list. Removing them calls `security`, which waits on a keychain prompt. Fill the cask `sha256` from the release DMGs before anyone installs from this file.
