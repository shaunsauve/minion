# Acceptance — minion

qa-owned. One writer. Verdicts are `UNRUN` until `/qa accept`. `Covers:` points one way, out of the criterion.

## Epic M1 — close the docs/code gap (`docs/EPICS.md`)

**Assumptions QA filled (veto on review).**
- M2's fork (build `providers.json` or retract it) is open, so A1 accepts either outcome and fails only on a doc and code disagreeing.
- "Built" in M1 means the code exists at the cited place. Whether it works live is M3's, not M1's.
- Docs in scope: `README.md`, `ONTOLOGY.md`, `docs/*.md`, `docs/specs/*.md`. `docs/EPICS.md` and this file are excluded.
- A historical sentence ("seen 2026-12-15: no popup") may stay if it is dated and labelled as the past state.

### A1 — The docs and the code agree on where the provider catalog lives
Covers:    M1 · M2 · `docs/REQUIREMENTS.md` "Decided (T-PLAN-CATALOG)" · `docs/specs/minion-plans.md`
Method:    read-back — real file system and real module import
Check:     Run `ls tray/usage/providers.json`. Then run `node -e "import('./tray/usage/sources.mjs')"` once with the file in place and once with it moved aside. Then `rg providers.json docs ONTOLOGY.md README.md`.
Evidence:  EITHER the file exists, `sources.mjs` holds no `PROVIDERS` array literal, and the import throws when the file is moved aside; OR the file is absent and every doc mention of it says "decided, not built" (none says it exists or is a boot failure). The import result is the read-back. The doc grep is not evidence for the code.
Red-proof: Fails on today's tree, which is the real subject: the file is absent, `sources.mjs:18` holds the array, and REQUIREMENTS and ARCHITECTURE describe the catalog as a boot-time fact. Shown red against the real repo, not a fixture.
Ran-on:    not yet run
Verdict:   UNRUN

### A2 — No doc lists the Quit item as unbuilt while the code has it
Covers:    M1 · `docs/REQUIREMENTS.md:20` · `docs/ARCHITECTURE.md:82` · `desktop-agent-login.md` · `minion-accounts.md` · `minion-onboarding.md` · `minion-refresh.md`
Method:    read-back — code, then docs
Check:     Find the tray menu template in `tray/main.mjs` and read its entries. Then `rg -n "Quit" docs README.md ONTOLOGY.md`.
Evidence:  The menu template contains a "Quit Minion" entry. No "Proposed, not built" list in any doc names a Quit item. Where an item was moved out of that list, its text now says built and cites the file.
Red-proof: Fails today: six docs list Quit as unbuilt (`rg` shows them). Shown red against the real docs. This does not prove the menu item works when clicked; that is M3.
Ran-on:    not yet run
Verdict:   UNRUN

### A3 — The hub spec and architecture state the MCP tool list the server really serves
Covers:    M1 · `docs/specs/minion-hub.md:64-66,174` · `docs/ARCHITECTURE.md` (`mcp.mjs`, `server.mjs` bullets)
Method:    read-back — the real MCP server over stdio
Check:     Start `minion mcp` (or `tray/hub/mcp.mjs`) and send a JSON-RPC `tools/list`. Compare the tool names to what the docs list. Also run `tray/hub/mcp.test.mjs`.
Evidence:  The tool names from `tools/list` are all named in the hub spec and architecture. `activity` and `events` are present and described as built, or absent and described as not built. No doc says "not built" about a tool the server lists, and `ARCHITECTURE.md` no longer contradicts itself between its `server.mjs` and `mcp.mjs` bullets. The `tools/list` response is the evidence; `mcp.test.mjs` passing is not.
Red-proof: Fails today if the researcher's grep is right: `mcp.mjs:36,38` define the tools while the spec says "not built". Shown red against the real server output, not a fixture. Unverified until it is run.
Ran-on:    not yet run
Verdict:   UNRUN

### A4 — No doc says the extension manifests lack `default_popup`, except as a dated past state
Covers:    M1 · `docs/specs/toolbar-glance.md` (line 5 against G1, line 17)
Method:    read-back — manifests, then docs
Check:     `rg default_popup extension/apps/*/manifest.json`. Then read `toolbar-glance.md` for any present-tense claim about the popup or `onClicked` that contradicts the manifests.
Evidence:  Both manifests set `default_popup`. Every present-tense statement in the spec agrees. Line 5 is either removed or labelled as the 2026-12-15 observation that preceded the change. Note: line 17 (G1) already says both packs declare it, so the spec contradicts itself rather than the code alone.
Red-proof: Fails today if line 5 reads as current. Shown against the real spec text.
Ran-on:    not yet run
Verdict:   UNRUN

### A5 — Manual refresh and "last updated" are documented as they are in code
Covers:    M1 · `desktop-agent-login.md:244` · `minion-refresh.md:77` · `minion-accounts.md` · `minion-onboarding.md` · `docs/REQUIREMENTS.md:20` (E37 `Checked` time)
Method:    read-back — code, then docs
Check:     Read `tray/main.mjs` (around `checkedAt`) and `tray/app.html` for a user-reachable manual refresh control and a last-checked display. Then `rg -n "manual refresh|last updated|Checked" docs`.
Evidence:  For each of the two features, the code either has it, with the file and line cited, or does not. Every doc's "proposed, not built" lists match that answer. The coder records the answer for the manual refresh button, which the researcher left unverified.
Red-proof: Fails today for the `Checked` time at least: REQUIREMENTS says built (E37) while four specs list it as proposed. Shown against the real docs.
Ran-on:    not yet run
Verdict:   UNRUN

### A6 — The platform claims name every platform the repo builds for
Covers:    M1 · `README.md` · `docs/ARCHITECTURE.md:7` · `docs/specs/minion-platform.md`
Method:    inspection — read-only judgment; there is no runtime surface for a prose claim
Check:     Compare the platform statements in `README.md` and `ARCHITECTURE.md` with `minion-platform.md`, the `justfile` targets, and `tray/dist/` contents.
Evidence:  Either all three docs state the same set of platforms, or `README.md` and `ARCHITECTURE.md` explicitly scope themselves ("macOS is the supported build; see minion-platform.md for Windows"). The `justfile` targets are cited as the evidence of what is built.
Red-proof: Fails today: `ARCHITECTURE.md:7` says macOS menu-bar app while `minion-platform.md` specifies Windows and `tray/dist/win-unpacked` exists. Shown against the real docs.
Ran-on:    not yet run
Verdict:   UNRUN

### A7 — Every item still listed "proposed, not built" is absent from the code
Covers:    M1 · every "Proposed, not built" section (`REQUIREMENTS.md:20`, `ARCHITECTURE.md:80`, and the 12 spec lists named in `docs/EPICS.md` M6)
Method:    read-back — one code search per listed item
Check:     For each item that remains in any such list after A2 and A5, search the code for it by name or behaviour. For example `rg requestSingleInstanceLock tray/main.mjs` for one-instance launch, and `rg "Not registered" tray`.
Evidence:  Per item: the search that came back empty, quoted. An item that has a hit is removed from the list or moved to built. A count with no list of items does not pass.
Red-proof: Catches the class that A2 and A5 are instances of. Shown red by A2 and A5 on today's tree.
Ran-on:    not yet run
Verdict:   UNRUN

### A8 — The reconciliation changed documentation only
Covers:    M1 (scope)
Method:    read-back — git
Check:     `git diff --stat` after the work.
Evidence:  Every changed path is in `README.md`, `ONTOLOGY.md`, `docs/`. Nothing under `tray/`, `extension/`, `website/` or the `justfile`. If a doc was made to match a bug in the code, that is a finding for a separate task, not a doc edit.
Red-proof: Fails if a stray code edit lands. Shown red only by a seeded edit, which is synthetic; this leaves unproven that a real mistaken edit is caught, but `git diff --stat` cannot miss one.
Ran-on:    not yet run
Verdict:   UNRUN
