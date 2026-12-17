# Desktop AI apps: what Minion can observe (research, 2026-12-15)

**Asked (operator, 2026-12-15).** *"can you do deep dive research into the signals we have available for each"* — the frontier labs' desktop apps (Claude, ChatGPT/Codex, Gemini, Grok Bot): can Minion tell when they are open, working, in which folder, as which account, and how much plan is left?

**Rules applied.** Process list, file names / sizes / modification times, documented config, and documented hooks or MCP only. Never conversation text, tokens, cookies or the keychain; no accessibility screen reading. Marks: **[V]** vendor docs, **[R]** reverse-engineered or user reports, **[?]** unverified, **[L]** observed on this Mac (Grok Bot 1.9.0 only; the other apps are not installed here).

## Summary

| App | Open | Working | Folder | Account | Usage |
|---|---|---|---|---|---|
| **Claude** desktop (Chat, Cowork, Code tabs) | process | **Code tab: exact**, via Claude Code hooks shared with the CLI [V]; else transcript mtimes (`~/.claude/projects`, already read by Activity). Cowork/Chat: session-file mtimes [V] | Code tab: its cwd (the transcript's folder) [V]. Cowork: maybe in its session file [?] | account UUID in a folder name (identity only) [V] | already in Usage (same plan) |
| **ChatGPT** app (Chat, Work, Codex modes; Codex merged in 2026-07) | GUI process (`com.openai.chat`); `codex app-server` alone is not proof [R] | **Codex mode: exact**, via Codex hooks (`~/.codex/hooks.json`) — desktop support to confirm [V/?]; else `~/.codex/sessions` mtimes (already read). Chat: nothing | hook `cwd` [V] | not without tokens | already in Usage |
| **Gemini** Mac app (native, 2026-04) | process (`com.google.GeminiMacOS`, not its launcher) [R] | nothing documented | none (no folder mode) | none | already in Usage |
| **Antigravity** (Google's agent IDE / `agy`) | process | `brain/*` and conversation mtimes under `~/.gemini/antigravity*` [R]; `agy` already supported | the IDE's open project: no signal [?] | — | Usage (agy usage) |
| **Grok Bot** (xAI, built on Cursor; bundle `com.anysphere.sand`) [L] | process + heartbeat files in `~/.grokbot` rewritten every 45–120 s [L] | local work only: `local-exec` child processes or the daemon log growing [hypothesis]. **Cloud tasks (the default) leave no local trace** | cwd of the local-exec child [hypothesis] | not without tokens | already in Usage (Grok Bot meter) |

## Recommendation

1. **Folder modes need no new detection.** Claude's Code tab writes Claude Code's own transcripts and Codex mode writes `~/.codex/sessions`, so both already appear in Activity under their repo. Verify on a real install (spec: same as AG4/AG5).
2. **Hooks, opt-in, for exact working state.** Claude Code and Codex both document hooks that fire on prompt submit and on stop, with the session id and `cwd`, and they cover CLI and desktop alike. Minion would offer "Install the Minion hook" (in the Agents settings), add one entry without touching the user's others, drop any message fields on receipt, and remove it cleanly. This replaces the 30-second log-recency guess for those two harnesses.
3. **App agents for chat apps.** Claude, ChatGPT, Gemini and Grok Bot each appear as one agent named after the app, in an **Apps** group (never under a guessed project). State is **working** only from a real signal (Grok Bot local-exec; Claude Cowork session files), otherwise **open** while the process runs.
4. **Grok Bot first**, because it is installed here: process + `~/.grokbot` heartbeats for open; local-exec children / daemon-log growth for working. Its cloud tasks are invisible locally and stay "open".
5. **Not pursued.** Accessibility / screen reading, notification interception, reading `audit.jsonl`, `auth.json`, cookies or any session token (Anthropic's and others' terms forbid token use), reading conversation databases.

## To verify with the operator using each app (Minion watching names and times only)

- Claude: does the Code tab honor `~/.claude/settings.json` hooks and statusLine like the CLI? Which helper process names? Is Cowork's folder in its session file under a usable key?
- ChatGPT: do desktop Codex/Work threads fire user-level Codex hooks? Where do Work-mode sessions land?
- Gemini: does anything under `~/Library/Application Support/com.google.GeminiMacOS` move while it answers?
- Grok Bot: during a local shell task, which of `local-exec-daemon.log`, `local-exec-backend-return.json` and the daemon's children change? During a cloud task, does anything local change? Does the heartbeat stop on quit or sleep?

## Sources

Claude: https://code.claude.com/docs/en/desktop · https://code.claude.com/docs/en/statusline · https://code.claude.com/docs/en/legal-and-compliance · https://claude.com/docs/third-party/claude-desktop/data-storage · https://github.com/anthropics/claude-code/issues/58670 · https://github.com/anthropics/claude-code/issues/105759 · https://pvieito.com/2026/01/inside-claude-cowork
ChatGPT / Codex: https://learn.chatgpt.com/docs/app · https://learn.chatgpt.com/docs/hooks · https://learn.chatgpt.com/docs/config-file/config-advanced · https://learn.chatgpt.com/docs/extend/mcp · https://github.com/openai/codex/issues/31866 · https://github.com/openai/codex/issues/36696
Gemini / Antigravity: https://blog.google/innovation-and-ai/products/gemini-app/gemini-app-now-on-mac-os/ · https://9to5google.com/2026/12/15/gemini-mac-messages-mail/ · https://jazzyalex.github.io/agent-sessions/guides/antigravity-cli-local-history.html
Grok Bot / Grok Build: https://grok.com/news/introducing-grok-bot · https://4geeks.com/en/blog/ai-tools/what-is-grok-bot · https://www.gradually.ai/en/changelogs/grok-bot/ · https://forum.cursor.com/t/grok-bot-macos-local-computer-use-screen-click-in-my-own-chrome-worked-late-oct-now-disabled-local-computer-use-gate-ison-false-while-shell-always-allow-still-works/177041 · https://en.wikipedia.org/wiki/Grok_Build
