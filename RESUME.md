# RESUME

## Next Up
- Operator live check: `just setup`, then `just start` (runs the E40 history upgrade on real data), then `just install-browser <chrome|arc|brave|edge|firefox>` (re-run is required: it writes this checkout's path into the host manifest) and load `extension/` unpacked; click on a page, open a grok.com tab, ask an agent for `records {kind:"page"}` / `{kind:"tabs"}`.
- T-REMOTE: create the nas remote and push (docs/TODO.md).

## WHY NOW
Extracted from iahp 2026-12-08 with history; tests 123/123 and `just build` produce an unsigned Minion Watch.app. Only the live app on real data and a real browser remain unseen.

## Notes for Next Session
- grok.com web usage parser is unverified; claude.ai/chatgpt.com usage are stubs (no endpoint known).
- Frozen names (README): `~/.config/iahp-usage`, `IAHP_*`, keychain `iahp-plan`, `com.iahp.minion_watch` — never rename.
- `icebox/` and the server-era docs (e15-server-design, console-audit, DESIGN, USER-JOURNEY, FEATURES, captures) are reference only.

- Screenshots/video were stripped from history 2026-12-08 (media under docs/captures). The last copies are in `.git/iahp-evidence/legacy-docs-captures/` (local only, never pushed); iahp's history still holds every version. New media goes to the evidence store (`iahp:_shared/evidence-dir.sh`), never into git.

## Related
docs/EPICS.md (E39, E40) · docs/specs/minion-watch-hub.md · docs/specs/minion-watch-history.md
