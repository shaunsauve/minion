# from-iahp (frozen reference)

Source: iahp repo (/Users/user/src/iahp) at commit c7a44389, copied 2026-12-10. Nothing here is run, tested or maintained.

Files (same relative paths as in iahp):
- `_shared/e205-tasks.mjs` - E205 task helper script for the old console/server work.
- `_shared/fleet-probe.mjs` - fleet probe used to inspect running sessions.
- `_shared/png-ink.mjs` - PNG ink measurement for screenshot checks.
- `_shared/test-tmux-isolation.sh` - tmux isolation test.
- `_shared/kb_core.py`, `_shared/kb_edit.py`, `_shared/test-edit.sh` - kanban-board core, editor and its test.
- `_shared/server_marker.py`, `_shared/marker-asks-check.py`, `_shared/project_asks.py` - `.iahp/marker.json` reader and asks check.
- `_shared/shell-l0-capture.py`, `_shared/shell-l0-probe.py`, `_shared/shell_l0.py`, `_shared/shell-l0.test.py` - shell L0 capture/probe tooling and its test.
- `docs/marker-protocol.md` - the "Act on the marker" section of iahp skills/claim/SKILL.md.
- `docs/notable-bug-sessions-panel.md` - the 2026-10-20 Sessions-panel entry of iahp docs/NOTABLE_BUG_RESOLUTIONS.md.

Not copied, because icebox/tests already has a (diverged) copy: `_shared/harness-rung.mjs`, `_shared/harness-rung.sh`, `_shared/tmux-guard.sh`. iahp's versions stay in iahp history at c7a44389.

Deliberately not copied (media stays out of git; in iahp history at c7a44389): the 7 `_shared/shell-l0/*.png` evidence images.

- `docs/VERIFICATION-ALLOCATION-PROPOSAL.md` — an unadopted proposal from the E15 console drive; it was untracked (gitignored `docs/internal/`) in iahp, copied from disk 2026-12-10.
