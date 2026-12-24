# Epics — minion

pm-owned. Seeded 2026-12-23 from `docs/specs/*.md`, `docs/REQUIREMENTS.md`, `docs/ARCHITECTURE.md`.
The pre-extraction E-numbers (E33–E41) lived in iahp and are not recoverable here; new ids are `M#`.

**Done-means is a pointer to `A#` criteria in `docs/ACCEPTANCE.md`. None exist yet** (`/qa criteria` has not run), so every epic below is **not drivable** until its criteria land. Status "built" = code exists at the cited place; not run or verified live.

## Freshman statement
Minion shows how much of each AI plan you have left, from the menu bar, so you stop running out mid-task.

## Epics

### M1 — Close the docs/code gap (priority 1, stream: docs)
**Intent:** the specs say things the code contradicts, and agents read the specs. Reconcile them.
**Why:** a wrong spec sends the next agent to rebuild what exists or trust what doesn't.
**Known divergences (researcher-found, 2 re-measured by pm):**
- `tray/usage/providers.json` is promised by REQUIREMENTS, ARCHITECTURE and `minion-plans.md` as a boot-critical catalog. **Not found anywhere; `sources.mjs:18` still holds a JS `PROVIDERS` array** (pm-measured). Either build it (M2) or retract the "Decided" text.
- Quit item is built (`tray/main.mjs:1584`) but listed "Proposed, not built" in 6 docs.
- T-MCP-SURFACE `activity`/`events` built (`tray/hub/mcp.mjs:36,38`) but marked not built in `minion-hub.md:174`, `ARCHITECTURE.md`.
- `toolbar-glance.md` says no `default_popup`; both extension manifests set it.
- Manual refresh / "last updated" listed unbuilt in 4 specs; `Checked` time is built (`tray/main.mjs:341`); manual refresh button unverified.
- ARCHITECTURE/README say macOS-only; `minion-platform.md` and `tray/dist/win-unpacked` say Windows exists.
**Readiness:** drivable once criteria exist; docs-only, low risk. **Tier:** standard.

### M2 — Plan catalog as data (priority 2, stream: usage)
**Intent:** provider/plan characteristics live in a JSON card, not in parsers (operator decision T-PLAN-CATALOG, 2026-12-16).
**Status:** decided, **not built**. Spec `docs/specs/minion-plans.md`.
**Fork for user:** build it, or retract the decision. pm recommends build (it was an explicit operator decision). `ONTOLOGY.md` already lists Antigravity as a provider, so the catalog and ontology also disagree on provider count.
**Readiness:** blocked on the above and on criteria.

### M3 — Verify live what is only claimed (priority 3, stream: quality)
**Intent:** several shipped features were never seen against a real provider or device.
**Items:** renewals calendar (`minion-renewals.md:32`, UNVERIFIED LIVE); phone companion QR scan, firewall prompt, Tailscale (`minion-companion.md:167`); Grok Bot meter (`minion-accounts.md:197`).
**Done-means:** per-item `A#` via `/qa criteria`, proven by `/qa accept` against the running app.
**Readiness:** needs real accounts/hardware — user-supplied; flag when reached.

### M4 — Small proposed features (priority 4, stream: tray)
Promote only on the operator's say-so (REQUIREMENTS): "Not registered." for unregistered agents, one-instance-only launch (no `requestSingleInstanceLock` found), registering an agent from the glance, manual refresh button (if unbuilt). **Not ready:** none are chosen.

### M5 — Hub/MCP currency (priority 4, stream: hub)
MCP is spoken at `2025-06-18`; current revision `2026-07-28`; extension wire carries no version (`minion-hub.md:176-177`). **Readiness:** needs an `/architect` look at the version-negotiation approach first.

### M6 — Backlog parked in specs (priority 5, unscheduled)
Each spec's "Proposed, not built" list: glance (`:534`), history (`:184`), plugins (`:302`), skills (`:93`), platform incl. Linux installer (`:141`), companion non-goals and open questions (`:134-150`), onboarding questions (`:293`). Not epics until the user picks one.

## Assumptions pm filled (veto on review)
- M1 ranked first because it is cheap and de-risks every later dispatch.
- Priorities 2–5 are pm's ordering, not the operator's.
