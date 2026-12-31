# RESUME

## Next Up
- T-WIN-APP-VERIFY — build and launch the tray on Windows, drive it, write a verdict per surface.
- T-WIN-AGENTS-CWD — Windows has no `lsof`, so the Agents plugin gets no working directories.
- T-WIN-RESUME-COMMAND — the resume command the app prints is POSIX-shaped.
- T-RELEASE-0-5-CHOCO — zip target, `packaging/choco`, 0.5.0, GitHub release. Blocked on `gh auth login` and a chocolatey.org API key.

## WHY NOW
The Windows suite went green and is pushed; what is left is proving the app runs there, then cutting 0.5 with a Chocolatey package.

## Notes for Next Session
- `cd tray && node --test` is green on Windows: 634 tests, 2 skipped (the darwin browser-host install and the `/bin/sh` tally lock).
- This session ran in the primary checkout on `main`; no worktree, no background process.

## Related
docs/TODO.md · tray/platform.mjs · docs/specs/minion-platform.md
