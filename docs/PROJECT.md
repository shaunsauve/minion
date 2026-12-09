# Project Status
<!-- What's in scope and when -->

## Agent-Driven Development

This project uses the AIHP (Iterative Agent-Human Pipeline) multi-agent skill framework. Specialized skills (architect, coder, tester, reviewer, etc.) are discoverable via the skill library — see `AGENTS.md` for the entry point.

**Context Depth Protocol** — defined in `iahp:skills/baseline/SKILL.md` in the skill library. Top-level docs (README.md, this file, ARCHITECTURE.md, VISION.md) are the index layer: they carry working summaries when referencing secondary files, never bare links. Agents load CD1 on startup, CD2 when a task touches that domain, CD3 on request.

**Key files for agents:**
- `ONTOLOGY.md` — the nouns: what each thing is, and what it is not
- `AGENTS.md` — skill library entry point
- `docs/VISION.md` — product direction (managed by `/visionary`)
- `docs/ARCHITECTURE.md` — system design (managed by `/architect`)
- `docs/REQUIREMENTS.md` — F#/N# requirements
- `docs/EPICS.md` — epics carved from iahp (E33 is the app; E39, E40 hub and history)
- `docs/ACCEPTANCE.md` — A# acceptance criteria (managed by `/qa`)
- `docs/PROJECT.md` — milestones, scope, current focus (this file)
- `docs/TODO.md` — current tasks (managed by `/coder`)
- `.agents.json` — per-project skill config

## Milestones
<!-- Convention: E# (Epics, with phases for large ones) > Stories > F#/N# (Requirements) > Tasks/TODOs. M# (Milestones) gate delivery orthogonally. -->
| # | Milestone | Status |
|---|-----------|--------|
| M1 | Extracted from iahp with history; tests pass, `just build` makes an unsigned app | Done (2026-12-08) |
| M2 | Operator live check on real data and a real browser | Pending |

## MVP Scope
[First release scope]

## Current Focus
See `RESUME.md` § Next Up: the operator's live check, then the nas remote (T-REMOTE in `docs/TODO.md`).

## Seats

A seat is a git worktree: a temporal branch with a directory. Fork from the landing branch in `.agents.json`, work, sync both ways with `/sync`, then throw the directory away. The launcher creates seats; nothing in the skill library does.
