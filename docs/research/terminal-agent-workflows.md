# Terminal and tmux agent workflows (research, 2026-12-15)

Asked (operator): research which terminal/tmux workflows and tools are popular and working, how they differ from desktop workflows, benefits and trends — for the website's Workflows page (`website/pages/workflows.html`).

## Findings (GitHub stars via API, 2026-12-15)
- Pattern: one agent per pane/window, one git worktree per task. Claude Code `--worktree`/`-w` and `--tmux` (code.claude.com/docs/en/common-workflows, support.claude.com power-user tips); Codex `--worktree` (secondary source); Grok Build worktree-isolated sub-agents.
- Orchestrators on tmux: claude-squad ~9.0k (AGPL, tmux + worktrees, Claude/Codex/opencode/Amp/Aider); dmux ~1.8k; uzi ~0.6k (stale); amux ~0.6k.
- Off-tmux: vibe-kanban ~29k (company shut down Apr 2026, community releases); Conductor (Mac app, status disputed).
- Multiplexers/session: tmux 50.9k, zellij 36.6k, tmuxinator 13.7k, tmuxp 4.6k, tmux-resurrect 13.2k, tmux-continuum 4.1k, mosh 14.7k.
- Headless: `claude -p`, `codex exec`, `gemini -p`, `aider --message`, `opencode run`.
- Phone: Tailscale + mosh/SSH + tmux from Blink/Termius/Termux; ntfy for alerts.
- Desktop has caught up on parallelism (Cursor Agents Window, ChatGPT app's Codex mode, Antigravity Agent Manager). Terminal keeps: persistence, remote, any-CLI mix, scripting, weight. Desktop keeps: diff review UX, who-is-waiting visibility, gentler onboarding.
- Trend: vendor docs (Anthropic, OpenAI, Cursor, xAI) describe worktree-isolated parallel agents; Simon Willison, "Embracing the parallel coding agent lifestyle" (simonwillison.net/2025/Oct/5/parallel-coding-agents/). Cost: losing track of which agent/branch holds what.

## Not used on the page (unverified)
Quotes attributed to Boris Cherny (secondary compilations only); Codex worktree version numbers; Conductor's status; adoption figures (no hard data — stars and blog mentions only); iTerm2/WezTerm/Ghostty split claims.
