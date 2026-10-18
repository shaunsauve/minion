# E24.3 evidence — the skills act on the marker

Run: `bash _shared/test-console-marker-asks.sh` · **exit 0** · 14 assertions-and-red-proofs,
**11.7 s wall clock** · rung **`server-http`** (declared in `.agents.json → harness`; probe
`curl --version`, re-run at point of use) · the operator's own server on 4247 fingerprinted
`pid:started_at` before and after and unchanged.

Re-run it: `bash _shared/test-console-marker-asks.sh`. The guard is
`_shared/marker-asks-check.py`; this directory is one run of it.

## What is in here

| | |
|---|---|
| `clean/` | the clean pass: 8 assertions, all held |
| `<mutation>/` | one pass per mutation, each with its `driver.log` and its `marker-asks.json` |
| `<mutation>-mutation.txt` | the exact edit applied to an overlay, and the file it was applied to |
| `declare.txt` | what the digest-gated `PATCH /config` declared |
| `rescan.json` | the server's own answer to the one `POST /rescan` |
| `server-start.txt`, `rung.txt` | what the fixture server and the rung reported |

## The two layers, and what each proves

**`structural/*` — a check over source text.** It proves the line is in `AGENTS.md` and the act
is in `claim/SKILL.md`, and it proves **nothing** about any agent obeying either. Baseline is
explicit that such a check is not a guard; it is here as the cheap always-running layer, it is
labelled `structural` for that reason, and the weight is not on it.

**Everything else — the behavioural layer.** The commands `claim/SKILL.md § Act on the marker`
carries are read out of that file (not retyped here), run in a project this fixture server really
registered, and settled against instruments that are not the console:

| assertion | instrument |
|---|---|
| `marker/read-off-disk` | `.iahp/marker.json` read with `json.load`, `ledger` resolved to a real file |
| `brief/reads-the-marker-and-prints-the-asks` | the command's own stdout — the ledger path and both asks |
| `ledger/a-second-reader-finds-the-block` | **a separate `python3` process** opening the ledger path taken from the marker, cold |
| `daemon/the-server-discovers-it` | `daemon.json` on disk, then `GET /daemons` on the fixture server — the server's own answer |
| `project/git-status-stays-clean` | `git status --porcelain` **in the project** |
| `honest/an-undeclared-project-is-told-the-truth` | the command's own stdout about a project a scan root merely found |

## The four red-proofs, each on the assertion it names

Each mutation is applied to an **overlay** of `AGENTS.md`, `claim/SKILL.md` and
`_shared/project_asks.py` — the working tree is never edited — and each turns **exactly one**
assertion red:

| mutation | turns red | pass tally |
|---|---|---|
| `entry-point-without-the-line` | `structural/entry-point-carries-the-line` | 7 passed, 1 failed |
| `skill-without-the-act` | `structural/skill-carries-the-act` | 3 passed, 5 failed |
| `daemon-where-the-server-cannot-see` | `daemon/the-server-discovers-it` | 7 passed, 1 failed |
| `post-writes-nothing` | `ledger/a-second-reader-finds-the-block` | 7 passed, 1 failed |

`skill-without-the-act` is the interesting one: removing the section from the skill takes out the
tool the guard runs, so the behavioural leg has nothing to execute and five assertions go red at
once. That is the defect E24.3 names as its likely blocker — a skill that reads the marker and
then does nothing — and the guard cannot be green with it.

## What this evidence does NOT prove

**No configured harness rung can run a language model.** `harness.engineTiers` declares
`console-l0` (playwright pixels), `console-contract` (python, no browser) and `server-http`
(curl plus the server); none starts an agent CLI, and `.agents.json → harness` declares none.
So *"a real agent, told the marker's asks, does them"* is **not** proven by this run and is not
claimed by it. What the run exercises is the instruction itself: the commands the skill carries,
extracted from the skill rather than retyped, executing against a project the server really
registered. A model that reads those instructions and declines to follow them is invisible here.
Closing that needs an agent rung in `.agents.json → harness`, which is a configuration decision
and is reported to `/pm` rather than taken here.

**The structural layer proves presence, not obedience** — restated because it is the most
misreadable thing in this directory.

## Two product facts this run measured, which no assertion fixes

Both are in `docs/DESIGN.md § What a registered project tells its own agents`, and both are
worked around from the agent's side rather than by changing the server, which was out of scope.

1. **A marker can exist where a daemon can never be discovered.** Markers are written for every
   registry row; `server_daemons.discover()` is fed `server.managed`, not the registry. A project
   registered only because a scan root contained it carries a marker whose first ask cannot
   succeed. `project_asks.py` reads the project's own row for its `origin` and says so, naming
   `server.managed` as the fix — measured by `honest/an-undeclared-project-is-told-the-truth`,
   against a real scan-root-only project, reading the tool's own sentence.
2. **A linked worktree has no marker of its own.** The marker is written at the registered path
   and `git rev-parse --git-common-dir` makes every worktree the same registry key, so the
   session the coordination ask exists for would find nothing. `project_asks.py` falls back to
   the primary checkout's marker and reports where it read it from. Verified by hand, outside this
   suite: a linked worktree with no `.iahp/` of its own read the primary's marker, posted a block,
   and the primary checkout saw it in the same ledger, with `git status` clean in the worktree.