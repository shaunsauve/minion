# RESUME

## Next Up
- T-NAMES-DEV-LAYOUT, then T-NAMES-SLICE4 (docs/TODO.md): finish the dev/release layout spec, then rebuild slice 4 of T-IAHP-SCRUB.
- T-EXT-EASY: independent QA of A397–A402; A403 is the operator's live Chrome check.
- T-STYLE-ONE (from the audit).

## WHY NOW
The operator rejected the Library/Caches layout: dev-mode artifacts belong in the checkout (`build/`), release data in ~/Library/Application Support/Minion, so the spec was being rewritten for two locations.

## Notes for Next Session
- Operator's Minion (pid 93728) still runs on the OLD folders; nothing has moved. Back up all three old folders before the restart that triggers the move.
- Unit suites: the operator hasn't answered whether they may run (asked for the migration and for the card-spark/card-short pins).
- `icebox/` and `docs/captures/` leave the tree in slice 7 (pm ruling). The operator should trash `~/Library/Application Support/iahp-tray` by hand.
- The spec amendment agent was stopped mid-edit; 65b3e96 holds its partial text, so read it before trusting it.

## Related
docs/specs/minion-names.md · docs/specs/minion-hub.md (H14–H18) · docs/ACCEPTANCE.md A397–A422
