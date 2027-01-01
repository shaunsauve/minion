# Minion

**Minion tracks your agentic workflow.**

A macOS menu-bar app that shows how much of each AI plan you have left: Claude, ChatGPT,
Gemini, Grok, MiniMax and Antigravity (`agy`). One click on the icon is a glance at the usage limits of the logins
you have signed in. Open the window for per-account and per-project history, the skills each
agent has available, and alerts when a plan runs low.

> **Status: early.** Minion is under active development. Expect rough edges, changing file
> formats, and unsigned builds.

<p align="center">
  <img src="website/pages/assets/minion-usage.png" alt="Usage overview: tokens over time, top accounts and projects, plan headroom" width="720">
</p>

| | |
|---|---|
| <img src="website/pages/assets/minion-account.png" alt="One account: plan left over time and the repos using it" width="360"> | <img src="website/pages/assets/minion-project.png" alt="One project: which accounts it used, tokens and code stats" width="360"> |
| <img src="website/pages/assets/minion-skills.png" alt="Skills across models: which are shared and which belong to one" width="360"> | <img src="website/pages/assets/minion-glance.png" alt="The menu-bar glance" width="360"> |

<p align="center">
  <img src="website/pages/assets/minion-workflow.png" alt="Multi-tab iTerm2 and tmux agent workflow across projects and worktrees with Minion tracking live session activity and remaining quotas across Claude, ChatGPT, Grok, Gemini and MiniMax" width="720">
</p>

The screenshots use sample data.

## What it does

- **Glance.** Remaining 5-hour and weekly quota per signed-in agent login, from the menu bar.
- **Accounts.** Plan-left-over-time charts, pace against reset time, and which repos spent the tokens.
- **Projects.** Token use and a code summary for each folder you approve.
- **Skills.** The skills each agent has installed, which are shared across models, and how often each is used.
- **Local hub.** Agents (over MCP) and a browser extension can report in; the hub is a Unix socket on your Mac, not a network service.

## Requirements

- macOS 13 Ventura or later for the default DMG; macOS 12 Monterey via the `macos12` DMG (see Install)
- Node.js, current LTS, to build or run from source
- At least one of these agent CLIs, signed in. Minion reads the login each one already keeps:
  - Claude Code
  - Codex (ChatGPT)
  - Gemini CLI
  - Grok CLI
  - MiniMax (an API key you register in Minion)
  - Antigravity CLI (`agy`)

## Install

Official site: [snowcreeksoftware.com/minion](https://snowcreeksoftware.com/minion). Source and releases: [snowcreeksoftware/minion](https://github.com/snowcreeksoftware/minion).

**From a release:** download the DMG for your Mac from
[Releases](https://github.com/snowcreeksoftware/minion/releases).

| Mac | Files |
|---|---|
| macOS 13 Ventura or later | `Minion-<version>-arm64.dmg` (Apple silicon) or `Minion-<version>-x64.dmg` (Intel) |
| macOS 12 Monterey | `Minion-<version>-macos12-arm64.dmg` or `Minion-<version>-macos12-x64.dmg` |

The default DMGs will not launch on 12. The `macos12` builds use an older Electron (43) so Monterey still runs; after 2027-01-05 those builds freeze on the last 43 patch (no further Chromium updates). Open the DMG and drag Minion to Applications.

**Homebrew:**

```
brew tap snowcreeksoftware/minion
brew install --cask minion
```

Fully qualified if the short token is refused: `brew install --cask snowcreeksoftware/minion/minion`. Homebrew 6 may ask you to `brew trust` this tap first. The tap is [snowcreeksoftware/homebrew-minion](https://github.com/snowcreeksoftware/homebrew-minion); DMGs come from [snowcreeksoftware/minion](https://github.com/snowcreeksoftware/minion) releases.

This copy is upgraded with `brew upgrade --cask minion`; it does not self-update.

Builds are not yet signed or notarized, so macOS blocks the first launch. Either right-click
Minion in Applications and choose **Open**, then **Open** again in the dialog; or try to open
it once, then go to **System Settings > Privacy & Security** and click **Open Anyway**. You
only need to do this once per downloaded version.

**From source:** last released tree is [snowcreeksoftware/minion](https://github.com/snowcreeksoftware/minion). Development (branches, PRs) is [shaunsauve/minion](https://github.com/shaunsauve/minion).

```
git clone https://github.com/snowcreeksoftware/minion.git
# or, to work on it:
# git clone https://github.com/shaunsauve/minion.git
cd minion/tray
npm ci
npm start          # run the app
npm run build      # or build an unsigned .app into tray/dist/
npm run dist       # Electron 45 DMGs (macOS 13+; arm64 and x64) into tray/dist/
npm run dist:macos12  # Electron 43 DMGs named macos12 (macOS 12; see docs/specs/minion-packaging.md)
node --test        # run the tests
```

With [just](https://github.com/casey/just) installed, `just run` from the repository root does
`npm ci` if needed and starts the app.

## MiniMax key from a script

Besides a key you register in Minion, a MiniMax key can come from an executable of your own
that prints the key on stdout: the path in `MINION_MINIMAX_KEY_CMD`, else `~/.minion/minimax-key`.
If neither exists, Minion simply has no local MiniMax key.

## Privacy

Minion is built so that your data stays on your Mac. There is no Minion server, no account, no
analytics and no telemetry.

**What it reads, on your Mac only:**

- The sign-in files and keychain items your agent CLIs already keep (for example `~/.claude`,
  `~/.claude-domains/*`, `~/.codex/auth.json`, `~/.grok/auth.json`, `~/.gemini/oauth_creds.json`),
  to learn which account each login is and to ask the provider how much quota is left. For
  Antigravity CLI (`agy`), Minion runs `agy usage --json` directly and never reads Antigravity
  OAuth tokens, Keychain items, or SQLite `.db` files.
- The agents' local usage records and skill folders (`~/.claude/skills`, `~/.codex/skills`,
  `~/.gemini/skills`, `~/.grok/skills`, `~/.agents/skills`, `~/.gemini/config/skills`, and
  Antigravity transcripts and built-in skills under `~/.gemini/antigravity-cli`) to count tokens
  per project and list skills.
- Folders you approve as projects, to count files and lines.

**The only network traffic** is each provider's own usage and sign-in-refresh endpoints
(Anthropic, OpenAI, Google, xAI, MiniMax), called with your own credentials, from your Mac.
Tokens are refreshed and used exactly as the CLI would; they are never sent anywhere else.

**What it writes:**

- `~/.minion/`: accounts, plans, per-account usage history, the local hub socket, and the
  skill-use tally's own files and log.
- `~/Library/Application Support/minion-watch/`: the app's own settings.
- macOS Keychain, service `minion-plan`: API keys you register in Minion (for example MiniMax).
- A `.minion-bak` backup beside anything it changes.
- Browser native-messaging manifests, only when you run `tray/bin/minion install --browser <name>`.

Nothing is written to your agents' own login files except the token refreshes the agent itself
would perform.

## Where its data lives, and how to point it elsewhere

Minion keeps its working data — accounts, plans, usage history, the hub socket — in
`~/.minion`. Two command-line arguments change that, and a test or a smoke run uses both:

| Argument | What it does |
|---|---|
| `--data-dir <path>` | Keep the data in another folder, e.g. `/tmp/minion-smoke`. It wins over the `MINION_DATA_DIR` environment variable, and nothing of yours is read or written. |
| `--previous ask\|keep\|clear\|ignore` | What to do when an older data folder is found: `ask` (the default — the app asks once), `keep` (it is moved into `~/.minion`), `clear` (it is trashed), `ignore` (it is left alone). A smoke run says `ignore`. |

```
node tray/start.mjs --data-dir /tmp/minion-smoke --previous ignore
```

## Layout

| Path | What it is |
|---|---|
| `tray/` | The app: main process, local hub (socket, MCP, native-messaging host), history store, usage readers, skills scanner, and the `node:test` suite. |
| `extension/` | Browser reporter: `lib/` plus Chromium and Firefox packs. Load `apps/chromium` or `apps/firefox` unpacked. |
| `website/pages/` | The project page and screenshots. |
| `docs/` | Specs, requirements, architecture and design notes. |

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE), copyright Snow Creek Software. Minion is a [Snow Creek Software](https://snowcreeksoftware.com) project.
