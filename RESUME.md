# RESUME

## Last session — pm, 2026-12-24

## Last Activity
pm first run. Seeded the backlog and criteria; dispatched M1 (docs/code reconciliation).

## Done This Session
- `docs/EPICS.md`: epics M1–M6 seeded from specs (researcher inventory, 2 findings re-measured by pm).
- `docs/ACCEPTANCE.md`: A1–A8 for M1, all UNRUN.
- Dispatched one `ic-coder` (standard tier) in worktree `.claude/worktrees/agent-a30defee0f23e5ee4` to edit docs only.

## Next Up
1. Check that worktree for the coder's result (it was still running at park; it may have been dropped with the session). Its edits are NOT on main and NOT published. If empty, re-dispatch M1 from `docs/EPICS.md` + A1–A8.
2. Send the result to `/qa accept` (pm does not grade it).
3. Ask the user: M2 fork — build `tray/usage/providers.json` (pm recommends) or retract the decision.

## Notes for Next Session
- `.claude/` is untracked and was deliberately not committed (it holds the coder worktree).
- Session isolation leak was flagged at start (peer registry listed another session). Relaunch via `claudex`.
- No `AGENTS.md`, `.agents.json`, `docs/TODO.md`, `docs/PROJECT.md` exist; pm.init not recorded.

## Related
docs/EPICS.md · docs/ACCEPTANCE.md · docs/specs/minion-plans.md

---

## Earlier parked state — kept for the decisions it records

Superseded by the 2026-12-24 pm session above where the two disagree.

## Next Up
- T-REMOTE: operator's yes to push `main` to `origin` (github.com/shaunsauve/minion, PUBLIC, empty). Not pushed.
- T-E41-BUILD: waits on the operator's look at the E41 mockup (gauge tiles per login).
- Operator live check: `just run`, `tray/bin/minion install --browser <name>`, load `extension/` unpacked.
- T-ACCEPTANCE-TITLE (/qa).

## WHY NOW
Parked holding two operator decisions: the public push and the E41 design go-ahead.

## Notes for Next Session
- Project renamed Minion and moved to ~/src/minion 2026-12-09; launch sessions from there.
- Frozen names (developer notes): userData folder `minion-watch`, `IAHP_*`, keychain `iahp-plan`. Usage data lives in `~/.minion`.
- Library defect: `pm/track.py` resolves ROOT to the skill library, so goals here are untracked.

## Related
docs/EPICS.md E41 · docs/specs/minion-glance.md · docs/TODO.md
