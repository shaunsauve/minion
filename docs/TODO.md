# TODO — minion

## Queued Work

- [x] **T-SPEC-HELD-429 — A held HTTP 429 keeps the last good windows.** The glance spec and `tray/refresh.mjs` agree: an error answer does not wipe a good reading. Keeping those windows is part of the E41 build.
- [x] **T-JOURNEY-E35-BEATS — J1 and J2 name removing an account, Rescan, and the card's Checked line.**
- [ ] **T-E41-BUILD — Glance tiles, only after the operator approves the mockup (`docs/specs/minion-glance.md` § The glance, as tiles).** Criteria: A187–A209 (A208 stays open until refresh R4 is restated). Bring the glance spec's hover-card width up to 400. `tray/refresh.mjs` keeps the last good windows on an error answer. Done = the spec rules hold in an isolated launch, judged by an agent that did not build it.
- [x] **T-ACCEPTANCE-TITLE — `docs/ACCEPTANCE.md` is titled Minion.**

### Parked 2026-12-31
- [ ] **T-WIN-AGENTS-CWD — Give tray/plugins/agents a working-directory source on Windows: there is no lsof, so buildRows receives no cwds and every agent resolves to one place; done = two agents in different repos get different aids on Windows — repo ~/src/minion, branch main, pushed**
- [ ] **T-WIN-RESUME-COMMAND — Make resumeCommand in tray/plugins/agents/ended.mjs runnable on Windows: it emits a POSIX `cd … && CLAUDE_CONFIG_DIR=… claude --resume`, which cmd and PowerShell cannot run; done = the string a Windows operator copies runs there — repo ~/src/minion, branch main, pushed**
- [ ] **T-WIN-APP-VERIFY — Build and launch the tray on Windows (npm run build, then tray/dist/win-unpacked/Minion.exe) against a scratch profile and drive the tray gestures, glance, accounts and alerts; done = a written verdict per surface — repo ~/src/minion, branch main, pushed**
- [ ] **T-RELEASE-0-5-CHOCO — Cut 0.5 and make it installable with Chocolatey: add a portable zip target to the tray/package.json build block, write packaging/choco (nuspec plus chocolateyinstall.ps1 with a checksum), bump tray/package.json to 0.5.0, tag v0.5.0 and publish a GitHub release; blocked on `gh auth login` and a chocolatey.org API key — repo ~/src/minion, branch main, pushed**
