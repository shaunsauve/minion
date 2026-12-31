# TODO — minion

## Queued Work

- [x] **T-SPEC-HELD-429 — A held HTTP 429 keeps the last good windows.** The glance spec and `tray/refresh.mjs` agree: an error answer does not wipe a good reading. Keeping those windows is part of the E41 build.
- [x] **T-JOURNEY-E35-BEATS — J1 and J2 name removing an account, Rescan, and the card's Checked line.**
- [ ] **T-E41-BUILD — Glance tiles, only after the operator approves the mockup (`docs/specs/minion-glance.md` § The glance, as tiles).** Criteria: A187–A209 (A208 stays open until refresh R4 is restated). Bring the glance spec's hover-card width up to 400. `tray/refresh.mjs` keeps the last good windows on an error answer. Done = the spec rules hold in an isolated launch, judged by an agent that did not build it.
- [x] **T-ACCEPTANCE-TITLE — `docs/ACCEPTANCE.md` is titled Minion.**
