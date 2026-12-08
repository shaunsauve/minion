<!-- Carved from iahp ACCEPTANCE.md at 67033ef0 on 2026-12-08 -->

# Acceptance Criteria — minion-watch

## Scope addendum 2026-10-03 — E15, an iahp server (A20–A56)

*(Appended rather than folded into the scope note above, so nothing already written is
disturbed. Heading deliberately not of the form `### A<number>` —
`_shared/check-acceptance.sh` parses that as a criterion block, a trap this file has
sprung twice already.)*

**Graded subject: `c1469aa13acd4a418cd61e0ffbac4d8f745847ca`**, via `git archive` into a
scratch export, with **both the product and the instrument run from that export** — the
method `docs/NOTABLE_BUG_RESOLUTIONS.md:23` records after two verdict passes were lost to
HEAD moving mid-capture. The working tree was never the subject.

**Why these criteria were written after the code, and the one rule that made it safe.**
Eight of E15's eleven parts were already built and marked DONE when this pass began, so
criteria read off the implementation would have been criteria shaped to pass. Every `A#`
below is derived from `docs/EPICS.md` § E15's own **DONE / PROVEN BY / STOPS WHEN** text,
written and goal-reviewed 2026-10-03 *before* any of it was built. Where the epic's
done-means and the implementation disagree, **the epic wins and the disagreement is the
finding** — A20, A24, A44, A53 and A54–A56 are all that case.

**These verdicts are the evidentiary pass, not the coordination one.** Every verdict
attached to E15 before today was pm's own — the party that drove the epic and wants it
closed. `docs/ACCEPTANCE.md` was held by a peer PM for the whole of the build, which is why
no `A#` existed. Nothing below was graded by anyone with an interest in the outcome.

**Covered: E15.1, E15.2, E15.4, E15.5, E15.6, E15.7, E15.8, E15.10, E15.11.**
**Deliberately NOT covered: E15.3 and E15.9**, both CLOSED at their own give-up conditions
without being built. Criteria for unbuilt work is the padding that makes an acceptance file
stop meaning anything.

### A20 — Every part's surface answers through the server
Covers:    epic E15 § Intent · E15.2 title ("The board, over HTTP") · E15.9 ("The API is
           the product; the app is a view of it") · E15.4/E15.6/E15.7/E15.10 DONE lines,
           each of which says *the server* shows, runs, serves or records
Method:    read-back — enumerate the live dispatch table, then call it
Check:     Start the server from the export against a fixture repo and enumerate every
           route the loader registers. For each of E15.2, E15.4, E15.5, E15.6, E15.7 and
           E15.10, find the route whose handler reaches that part's module.
Evidence:  `minion-watch/icebox/tests/test-server.sh` reports `the real server_routes/ directory loads
           cleanly (9 routes)`. All 9 are declared `PART = "E15.1"` —
           `server_routes/config.py:18` (`/health`, `/config`, `/config/reload`, PATCH
           `/config`) and `server_routes/projects.py:28` (`/projects`, `/projects/<key>`,
           POST+DELETE `/projects/<key>/forget`, `/rescan`). `server_routes/` contains
           exactly those two files. No route reaches `server_board.py`,
           `server_sessions.py`, `server_send.py`, `server_reap.py`,
           `server_apocrypha.py` or `server_decisionlog.py`; the design doc says so
           itself at `docs/e15-server-design.md:1503` — "For parts not yet wired to HTTP
           (E15.2's board, E15.4's sessions, E15.6's reap, E15.7's apocrypha...)".
Red-proof: inverted — the check is already red. It would go green on any `PART` other
           than E15.1 appearing in the loaded table; seven route modules would satisfy it.
Ran-on:    as declared
Verdict:   DIVERGE — 2026-10-03 · six parts marked DONE expose no surface through the server
           they are parts of. They are importable Python modules with their own suites.
           The epic's word for each of them is *the server*, and E15.9 states the API is
           the product. Re-opening judgement: see the report.

### A21 — Health answers 200 after the process is killed and restarted
Covers:    E15.1 DONE ("answers a health endpoint") · E15.1 STOPS WHEN ("health returns
           200 after a restart")
Method:    gesture — kill the process, restart it, read the endpoint
Check:     `SIGKILL` the running pid (never asked to shut down cleanly), confirm
           `/health` is unanswerable, restart through `minion-watch/icebox/server/iahp-server.sh start`, and
           read `/health` again.
Evidence:  pid 55304 → `kill -9` → `kill -0` reports dead → `curl` on `/health` returns
           HTTP `000` (nothing listening) → restart yields pid 61873 → `/health` returns
           HTTP `200`. The epic's own instruction honoured: proven by killing and
           re-reading, not by the server reporting that it saved.
Red-proof: the `000` reading between the kill and the restart is the red, observed in the
           same run — the endpoint demonstrably fails when the process is gone.
Ran-on:    as declared
Verdict:   PASS — 2026-10-03 · fixture server on port 4348 from the `c1469aa` export,
           `IAHP_SERVER_REPO` pointed at a throwaway repo; the user's own server (port
           4247) was not running and was not touched.

### A22 — The config declares the three things, and round-trips a restart unchanged
Covers:    E15.1 DONE ("its config declares apocrypha's location, the managed project
           list and the scan roots"; "the config round-trips through a restart unchanged")
Method:    read-back — a value on disk against a response body, across a restart
Check:     Hand-write `.agents.json` / `.agents.local.json`, read `GET /config`, compare
           every key against disk, then `SIGKILL` and restart and re-read.
Evidence:  `GET /config` returns `apocrypha`, `scanRoots` and `managed` with a per-key
           `sources` map attributing each to `.agents.json`, `.agents.local.json` or
           `default`, plus `paths` naming both files. Across the SIGKILL restart the
           `config` object is byte-equal and the digest is identical
           (`sha256:30fd69bcdd327899…` before and after); the `server.forgotten` map
           survived too. Configuration is a file in a repo, not state in a database:
           `HAND_KEYS = {apocrypha, scanRoots, managed, port}` and `PATCH /config` writes
           the file — `server_config.py:82`.
Red-proof: the two refusals are the red, both observed live: `PATCH` with a stale digest
           returns `409 stale_config`, and `PATCH` of a non-hand key returns
           `400 not a hand-written key: staleAfterSeconds`. A config that silently
           accepted either would be the database the part forbids.
Ran-on:    as declared
Verdict:   PASS — 2026-10-03 · same fixture server; both directions observed.

### A23 — A rescan finds a newly created repo and does not drop an unreachable one
Covers:    E15.1 DONE ("a rescan discovers a newly created repo and does not drop one
           that is currently unreachable") · STOPS WHEN ("a `git init` in a scan root
           appears after one rescan while an offline project stays listed")
Method:    gesture — create and remove on disk, then one rescan and read the listing
Check:     `git init` a new repo inside a scan root, run **one** `POST /rescan`, read
           `GET /projects`. Separately, declare a repo in `config.managed`, move its
           directory away, rescan, and read the listing again.
Evidence:  `freshly-made` appears after a single rescan. The declared repo reads
           `('declared', 'declared', True)` before the move and
           `('declared', 'declared', False)` after it — still listed, with `reachable`
           flipped. `reachable` is computed live per request and never stored
           (`server_routes/projects.py:_project_view`), so the listing is not a cached
           liveness answer; `rescan` returns a `retained_unreachable` bucket.
Red-proof: the `reachable: false` transition is the red for the liveness half — the same
           field that must not stay `true` for a repo that has vanished, which is the
           amux `workers list` defect § The amux gate names.
Ran-on:    as declared
Verdict:   PASS — 2026-10-03 · one rescan, not several; both halves observed.

### A24 — A repo with agent footprints and no registration is registered anyway
Covers:    E15.1 ("**Registration is by FOOTPRINT, not by agents reporting in.** A repo an
           agent has worked in has left evidence in its git common dir … Read those and
           register it"; "footprints are the increment — the repos an agent touched that
           nobody declared") · DONE ("a repo with agent footprints and no registration
           gets registered without the agent doing anything") · STOPS WHEN ("a repo
           carrying only a claim store is auto-registered")
Method:    read-back — build the two decisive repos and ask the registration path directly
Check:     Build (A) a repo carrying **both** durable footprints — `iahp-claims/` and
           `iahp-pm-coord.md` — located **outside every scan root** and declared nowhere,
           which is exactly "a repo an agent touched that nobody declared"; and (B) a
           repo with **no footprint at all** inside a scan root. Call
           `server_registry.discover_candidates(scanRoots)` and ask which are candidates.
Evidence:  (A) `has_durable_footprint()` returns **True** for it, and it is **not** a
           candidate — never discovered, never registered. (B) `has_durable_footprint()`
           returns **False** for it, and it **is** a candidate and is registered.
           `rescan()` draws its entire candidate set from `discover_candidates(scan_roots)`
           (`server_registry.py:296`, `:222`), so a footprint adds no repo to the registry.
           What `has_durable_footprint()` actually does is set the `origin` label
           (`footprint` vs `discovered` vs `declared`) and feed the watermark arithmetic.
Red-proof: this criterion's own green is the one that cannot happen — there is no
           footprint, anywhere, that causes a repo to be registered. The test's (B) leg is
           the demonstration that the *stated* met-when ("a repo carrying only a claim
           store is auto-registered") passes **vacuously**: the repo is registered with or
           without the claim store, so observing it registered proves nothing about
           footprints. That is why the criterion is written against (A).
Ran-on:    as declared
Verdict:   DIVERGE — 2026-10-03 · registration is by scan-root membership, not by footprint.
           The epic's headline mechanism for this part is not the mechanism that was
           built, and its own met-when cannot distinguish the two. Re-opening judgement:
           see the report.

### A25 — Forget is a watermark, not a tombstone
Covers:    E15.1 ("`forget` drops the repo until a NEW agent runs there, then it comes
           back"; "**The naive version is theatre** — forget, then the next scan sees the
           same old claim store and re-adds it") · DONE · STOPS WHEN ("a forgotten repo
           survives two rescans still forgotten; and claiming one task in it re-registers
           it")
Method:    gesture — forget, rescan twice touching nothing, then leave a genuinely new
           footprint and rescan again
Check:     Register a repo, `POST /projects/<key>/forget`, then run two rescans with
           **nothing on disk touched in between** and 1.2 s of wall clock between them.
           Then create a claim entry that **has never existed** —
           `iahp-claims/T-BRANDNEW/meta`, which is what a newly spawned agent leaves — and
           rescan once more.
Evidence:  forget recorded `watermark_ns = 1791026604820516558`. Both rescans returned
           `skipped_forgotten: ['alpha/.git']` and `GET /projects` listed only the other
           repos — dropped, and still dropped. The new claim entry's `meta` stamped
           `1791027416177594200` (> the watermark by ~811 s); the next single rescan
           returned `registered: ['alpha/.git', …]`, the repo was listed again, and the
           `server.forgotten` map on disk went to `{}` — the stale floor deleted on
           re-registration, so it cannot re-suppress later.
Red-proof: the theatre the epic names **is** the red, and it was ruled out rather than
           assumed: the two rescans over the **same** footprints are the exact scenario
           where the naive version re-adds the repo, and they did not. Checked against a
           *new* footprint, never a replayed one. Nanosecond resolution is load-bearing —
           `st_mtime_ns`, and a whole-second comparison would have made this ambiguous.
Ran-on:    as declared
Verdict:   PASS — 2026-10-03 · the part's own named theatre risk is not present. This is
           the strongest criterion in E15.1.

### A26 — Forget removes the repo from the listing and nothing else
Covers:    E15.1 ("Forget removes the repo from the listing and nothing else. Not its
           apocrypha, not its claims, not its branches") · DONE ("with its apocrypha and
           claim store untouched throughout") · STOPS WHEN
Method:    read-back — the data on disk, read after every step of the forget cycle
Check:     Snapshot the repo's claim store and the configured apocrypha directory before
           the forget, then re-read both after the forget, after two rescans, and after
           the re-registration.
Evidence:  `iahp-claims/T-OLD/meta` is present and reads `worker=w1 state=active`
           unchanged at the end of the cycle; the apocrypha directory holds exactly what
           it held before (the server never wrote it). The watermark itself lives in the
           server's own `.agents.local.json` → `server.forgotten`, keyed by the project's
           git common dir — never a marker file written into the forgotten repo, which is
           what writing on a display action would look like
           (`docs/e15-server-design.md` § 4, "Why not a marker in the target repo's
           common dir").
Red-proof: a forget implemented as a tombstone that deleted the claim store would leave
           `T-OLD/meta` absent — the assertion reads that exact path, so it can go red.
Ran-on:    as declared
Verdict:   PASS — 2026-10-03 · observed at all four points in the cycle.

### A27 — The server outlives the shell that launched it
Covers:    E15.1 DONE ("the server starts, survives a terminal closing")
Method:    read-back — the process table, after the launching shell is gone
Check:     Start the server through `minion-watch/icebox/server/iahp-server.sh start`, let the launching
           shell exit, then read the server's parent, session and controlling terminal
           from `ps` while `/health` is still being answered.
Evidence:  `ps -o pid=,ppid=,sess=,tty=,stat=` on pid 55304 gives `ppid=1`, `tty=??`,
           `stat=Ss` — the launching shell has already died and been replaced by init as
           the parent, the process is a session **leader** (`s`) rather than a member of
           the shell's session, and it holds **no controlling terminal**, so no terminal's
           `SIGHUP` can reach it. `/health` answered 200 throughout. Mechanism is
           `Popen(start_new_session=True)` and the wrapper documents why `&` and `setsid`
           were both rejected (`minion-watch/icebox/server/iahp-server.sh:5-11`).
Red-proof: a server started with a bare `&` would read `ppid=<shell>` and carry the
           shell's `tty`, which is the configuration this check distinguishes.
Ran-on:    **a dead launching shell and no controlling terminal, not a closed terminal
           window.** Stated rather than glossed: this agent has no terminal to close, so
           the strongest available observation is that the process survived the death of
           its launcher and cannot receive a terminal hangup. That is the mechanism the
           DONE line is about; it is not a human closing a window.
Verdict:   UNPROVEN — 2026-10-03 · `Ran-on` disagrees with `Check`, so the rule applies
           mechanically and is not argued with (the criterion block in skills/qa/SKILL.md): the
           gesture the DONE line names — a terminal closing — was never performed. What WAS
           observed is strong and structural (`ppid=1`, session leader, no controlling
           terminal, `/health` still 200), and it is very likely sufficient. That judgement
           is exactly what the rule forbids QA from making on its own disclosure. What
           would settle it: open a terminal, start the server, close the terminal, re-read
           `/health` — one manual pass, recorded once. · ledger: BLOCKED-BY-ENVIRONMENT,
           blocker "no terminal to close from an agent session", since 2026-10-03

### A28 — Each of the five mutations lands in the markdown and shows in `git diff`
Covers:    E15.2 DONE ("a priority edit, a text edit, a removal, a completion and a
           reorder each land in the markdown file and are visible in `git diff`") ·
           PROVEN BY ("read back through git, a different path than the one that wrote
           it") · STOPS WHEN
Method:    read-back — call the mutation, then read the file through git
Check:     In a throwaway repo with its own `docs/TODO.md` and `docs/EPICS.md`, call each
           of `set_priority`, `set_text`, `remove`, `complete`, `reorder` and read the
           resulting `git diff` on the markdown file, asserting the specific hunk.
Evidence:  `minion-watch/icebox/tests/test-server-board.sh` from the export: **11 passed, 0 failed**, with
           all five named individually ("priority edit lands and is visible in git diff",
           and the same for text, removal, completion, reorder). The read-back is genuinely
           a second path — e.g. the priority case asserts `+**Priority:** 7` **and**
           `-**Priority:** 3` are both in `git_diff(FIX, "docs/EPICS.md")`
           (`test-server-board.sh:171-176`), never the function's return value. Writes go
           through `_shared/kb_core.py`'s own `act()`/`act_move()`/`act_toggle()`; `server_board.py`
           writes no file itself. `_shared/kb_board.py` and `_shared/kb_edit.py` were last modified by
           `265920f` (E16), not by E15 — reused unchanged, as the part requires.
Red-proof: each case's failure branch prints the diff it did not find, and the module's
           own `REFUSED` prefix is passed through rather than swallowed, so a write that
           did not land reports as such instead of as a success string.
Ran-on:    as declared
Verdict:   PASS — 2026-10-03 · suite re-run from the `c1469aa` export, not relayed.

### A29 — A stale write is refused, not merged and not clobbered
Covers:    E15.2 DONE ("a stale write is refused rather than clobbering") · E15.2 ("The
           editor already refuses a stale write")
Method:    read-back — stage a competing edit on disk, then attempt the stale write and
           read the file
Check:     Read the digest, let a second writer change the file underneath, then call the
           mutation with the old digest and read back what is on disk.
Evidence:  `minion-watch/icebox/tests/test-server-board.sh` — "a concurrent edit is refused rather than
           overwritten". `server_board._seen()` recomputes the digest map on **every**
           call and is explicitly never cached on the module, which is what keeps
           `_shared/kb_edit.py`'s guard meaningful rather than defeated by the wrapper
           (`server_board.py:_seen` docstring).
Red-proof: a wrapper caching `seen` across calls would defeat the guard by construction,
           and the suite's assertion reads the file rather than the return value, so a
           silent clobber fails it.
Ran-on:    as declared
Verdict:   PASS — 2026-10-03 · minion-watch/icebox/tests/test-server-board.sh re-run from the
           c1469aa export · stale-write case, file read back from disk

### A30 — A board mutation never writes the claim store
Covers:    E15.2 DONE ("the claim store is never written") · `skills/claim/SKILL.md § One task
           store` · E12.2's prohibition, carried forward
Method:    read-back — hash the store before and after a mutation
Check:     Snapshot `iahp-claims/` byte-for-byte, run a mutation, re-read it.
Evidence:  `minion-watch/icebox/tests/test-server-board.sh` — "iahp-claims is byte-for-byte unchanged by a
           mutation", plus a source-level check that "server_board.py's own source names
           no claim-store path". Two channels: the effect, and the absence of the means.
Red-proof: the byte comparison is the red — any write to the store, including a touch,
           fails it.
Ran-on:    as declared
Verdict:   PASS — 2026-10-03 · minion-watch/icebox/tests/test-server-board.sh re-run from the
           c1469aa export · byte comparison of iahp-claims plus a source-level check

### A31 — `kb` and the board report the same lane for every card
Covers:    E15.2 DONE ("the board renders for a named project") · STOPS WHEN ("`kb --show`
           and the HTTP view report the same lane for every card") · E15.2 ("an HTTP view
           that re-derived the lanes would be a second source of truth")
Method:    read-back — compare against an independent renderer, per card
Check:     For every card in the real backlog, compare the lane the board reports against
           the lane `kb --show` reports — the independent process, not the shared function.
Evidence:  partial. `minion-watch/icebox/tests/test-server-board.sh` proves two things and neither is the
           one named. (1) "every id-bearing card's lane matches kb's own
           visible()/layout()" — the suite's own comment concedes this is tautological:
           "agreement is structural unless render() itself diverges"
           (`test-server-board.sh:126-128`), because `render()` *calls* those functions.
           (2) "render()'s per-lane counts match the real `kb --show` subprocess" over 119
           cards (104 id-bearing, backlog=55 doing=0 done=64) — an independent process,
           but compared at the **count** level, not per card. A permutation that moved two
           cards between lanes in opposite directions satisfies a count comparison.
           And the "HTTP view" the met-when names does not exist at all (A20).
Red-proof: absent at the per-card level against the independent oracle. The count
           comparison can go red; the per-card one cannot, because it compares a function
           to itself.
Ran-on:    as declared
Verdict:   UNPROVEN — 2026-10-03 · the structural half cannot fail and the independent
           half is counts-only. What would settle it: compare `kb --show`'s parsed output
           to `render()` **card by card**, keyed on id. That is a cheap change to an
           existing assertion. · ledger: BLOCKED-BY-DEFECT, blocker "per-card lane
           comparison is against the same function, not against `kb --show`", since
           2026-10-03

### A32 — The rendered board is judged by a reader, not by a DOM assertion
Covers:    E15.2 PROVEN BY ("**The rendered board needs a perceptual verdict and this repo
           has no configured rung** … Record that as `available: false` and route the gap
           to `/visual-tester`. Do not substitute a DOM assertion — a board that renders
           every card into the wrong lane passes one")
Method:    perceptual — a capture of the rendered board judged against written intent
Check:     Render the board for a named project, capture it, and have a reader answer
           which lane each card is in **from the capture**, against the intent that a
           card appears in the lane its state puts it in.
Evidence:  none, and the honest reason is stronger than the recorded one. `.agents.json`
           declares no `harness` block and no `visual-tester` key — confirmed at this SHA,
           so the recorded `available: false` is still the true answer and is not an
           excuse. But there is also **nothing to render**: `server_board.render()`
           returns a dict, and no HTTP route, template or HTML surface exists (A20), so
           the criterion has no subject yet, not merely no instrument.
Red-proof: not applicable — no capture was taken. Deliberately **not** substituted with a
           structural assertion over `render()`'s dict, which is precisely the DOM
           assertion the part forbids.
Ran-on:    nothing — no rung configured and no rendered surface exists
Verdict:   UNPROVEN — 2026-10-03 · blocker is twofold: no perceptual rung is configured
           (`/visual-tester` owns that decision, as E15.2 routed it) **and** the part
           produced no rendered surface to judge. The second blocker must be cleared first.
           **SUPERSEDED 2026-10-03 — retired, and deliberately NOT re-pointed at E15.9.**
           `/pm` corrected E15.2's PROVEN BY to say the perceptual verdict "does not belong
           to this part at all", so the requirement this criterion was derived from is gone
           and E15.2's met-when never had a perceptual clause (A28–A31 satisfy it in full).
           `/pm` proposed re-pointing this at E15.9's client. **QA declines, and the reason is
           this file's own rule.** E15.9 is **CLOSED 2026-10-03 at its give-up condition, not
           built**, it is gated behind fourteen days of non-self-referential traffic, and it
           needs a phone — and the `A20`–`A56` addendum above states outright that E15.3 and
           E15.9 get no criteria because "criteria for unbuilt work is the padding that makes
           an acceptance file stop meaning anything". Re-pointing here would also manufacture
           exactly the uncheckable gate `T-E5-BASELINE-LEAVES` is blocked on: a permanently
           open row whose instrument, subject and owner are all absent.
           **The obligation is not dropped — it is owed on cut.** When any part cuts a
           rendering surface for the board, a perceptual criterion is authored **against that
           part**, from its own text, at that time. Recorded here so the debt is findable by
           grep rather than remembered. · ledger: row REMOVED — a BLOCKED row whose subject
           does not exist is not debt, it is noise, and the shrink-only ratchet is served by
           deleting it rather than carrying it

### A33 — A hand-started session appears without being named for the server
Covers:    E15.4 ("'iahp-engaged' needs a definition that is read, not assumed … not by a
           naming convention it was started with, because a session started by hand is still
           a session") · DONE · STOPS WHEN ("a hand-started session appears")
Method:    gesture — start a session by hand, then read the inventory
Check:     Start a tmux session by hand inside a managed root, with a name that tells the
           server nothing, and read `inventory()`. Then start one **outside** every
           managed root and confirm it is excluded.
Evidence:  `minion-watch/icebox/tests/test-server-sessions.sh` from the export: **30 passed, 0 failed**,
           including "a hand-started session in a managed root appears in inventory"
           (`present:['iahptest-41835-byhand']`), "a session outside every managed root is
           not inventoried", and "a managed root is never a string prefix of a sibling
           project's path" — the last being the off-by-one that a naive `startswith`
           would have shipped.
Red-proof: the out-of-root exclusion is the matching red: the same call that includes the
           in-root session excludes the out-of-root one in the same run.
Ran-on:    as declared
Verdict:   PASS — 2026-10-03 · suite re-run from the export; its own guard confirmed all
           17 of the user's real sessions present, unrenamed and unkilled afterwards.

### A34 — Liveness is read from the machine on every call, never from a record
Covers:    E15.4 ("Liveness comes from the machine every time it is asked"; "a cached
           `running: true` for a dead pane is worse than no answer") · epic § The amux
           gate ("A status field in the server's own database is the defect, not the
           feature") · DONE ("with no false entries for dead panes") · STOPS WHEN ("an
           externally killed session disappears on the next read")
Method:    read-back — kill a session outside the server, then re-read
Check:     Kill a session the suite created **outside** the server's own terminate path
           and re-read `liveness()` and `inventory()`. Separately, drive the amux defect
           directly: kill the pane's own process while leaving the session, so
           `tmux has-session` still exits 0.
Evidence:  "an externally killed session reads exists=False on the very next liveness()
           call" and "…is gone from the very next inventory() call", with the before-state
           recorded in the same run (`before: exists=True, in inventory=True`). And the
           amux trap caught explicitly: "tmux has-session still exits 0 for this session" while
           `liveness()` reports `True:False` — `pane_alive=False` because the pane's pid
           fails `kill -0`. There is no stored status field; the answer is recomputed per
           call.
Red-proof: the amux case **is** the red, and it is the real historical defect rather than
           a synthetic one — a cached implementation would report alive for that session, and
           this assertion distinguishes them.
Ran-on:    as declared
Verdict:   PASS — 2026-10-03 · the strongest criterion in E15.4.

### A35 — Terminate refuses a session holding work, and says why
Covers:    E15.4 ("Terminate is the one destructive verb in this epic … A terminate that
           does not consult `_shared/park-marker.sh` and the worktree's git state is a
           data-loss verb with a convenient button") · DONE ("terminate refuses, with the
           reason, when the session holds uncommitted tracked work or carries a park
           marker") · STOPS WHEN ("a dirty session's terminate is refused with its reason")
Method:    read-back — create the condition, call terminate, read the refusal and the session
Check:     Both gates separately. (a) Create a dirty **tracked** file in a session's worktree,
           call `terminate()`, read the refusal reason and confirm the session is still
           alive. (b) Write a park marker, call `terminate_check()`, read the reason.
           Then confirm **gitignored** build output does **not** hold the session.
Evidence:  (a) refusal reason read back verbatim: `1 tracked path(s) are dirty | evidence:
           novel⇥seed.txt⇥blob 177180895a98 is in no commit` — `classify-dirty.sh`'s own
           row relayed, not a re-derivation — and "the session is still alive after a
           refused terminate()". (b) `session is parked — parked 0m ago — server_sessions
           suite probe`, which is `park-marker.sh`'s own `park_marker_summary`.
           `server_sessions.py:73-74` shells into `_shared/park-marker.sh` and
           `_shared/classify-dirty.sh` rather than re-implementing either. Plus
           "gitignored build output never holds the session" and "terminate() kills a clean
           session" — so the gate is not simply always-refuse.
Red-proof: "terminate() kills a clean session" is the green that makes the two refusals
           meaningful; a gate that refused everything would pass the refusal assertions
           and fail that one. Both directions observed in one run.
Ran-on:    as declared
Verdict:   PASS — 2026-10-03 · both gates, both reasons read back, and the permissive
           case observed.

### A36 — Start and rename work, and refuse the cases that would lose a session
Covers:    E15.4 ("terminate, start and rename them") · DONE ("start, rename and
           terminate each work")
Method:    gesture — drive each verb and read the resulting machine state
Check:     `start()` a session and confirm `inventory()` recognises it; `rename()` one and
           confirm the pid behind the name is unchanged; then confirm each refuses a
           nonexistent cwd, an already-taken name, and a cwd another live session holds.
Evidence:  "start() creates a session that inventory() immediately recognises"; "rename()
           moves exists=True from old to new, old vanishes" with `pid before=46955 after=46955`
           — the pid read back is what proves a rename moved a label rather than
           replacing a session. Refusals: nonexistent cwd ("tmux itself would NOT fail
           here"), already-taken name, and a cwd another live session occupies, "naming
           it".
Red-proof: the pid comparison is the red for rename (a re-created session would show a new
           pid), and each refusal case is its own red against the permissive default tmux
           would give.
Ran-on:    as declared
Verdict:   PASS — 2026-10-03 · minion-watch/icebox/tests/test-server-sessions.sh re-run from the
           c1469aa export · 30/0 · pid read back across the rename

### A37 — The ledger row is written and fsynced before any delivery is attempted
Covers:    E15.5 ("**So the ledger is not a feature of this part, it is its licence.**
           Build the record first and the send second") · DONE ("recorded in a ledger
           naming the true sender and the target **before** it is delivered") ·
           `skills/baseline/references/isolation.md` condition 3
Method:    read-back — the row on disk, and the sender read from the kernel not the caller
Check:     Send to a resolvable session and read the ledger row back from disk by row id.
           Confirm the sender is derived from the kernel and that no caller-supplied
           sender parameter exists anywhere in the module.
Evidence:  `minion-watch/icebox/tests/test-server-send.sh` from the export: **pass=42 fail=0 skip=0**,
           including "the ledger row settled 'delivered'", "the ledger row names a durable
           seat_id (5f76907d6a974452)" and "the ledger row names the true sender pid
           (47276)". Identity is tmux's immutable `session_id` + `session_created`, never
           the renameable session name — and the sendlog suite (**pass=25 fail=0**) proves
           the non-identity directly: "after a rename the old name does not resolve at
           all". `server_sendlog.py` was not modified by the send work.
Red-proof: an unresolvable target is **refused** rather than sent unattributed — "a target
           with no durable identity is refused, naming that reason". That is the red for
           the licence: there is no path that delivers without a row.
Ran-on:    as declared
Verdict:   PASS — 2026-10-03 · minion-watch/icebox/tests/test-server-send.sh 42/0 and
           minion-watch/icebox/tests/test-server-sendlog.sh 25/0, both re-run from the c1469aa export

### A38 — One send leaves two independent records that agree
Covers:    E15.5 PROVEN BY ("the ledger row read back after a send, paired with the
           receiving session's own transcript showing what arrived — two independent
           records of one event, which is what makes the attribution a fact rather than a
           claim") · STOPS WHEN
Method:    read-back — the sender's record and the receiver's own record, compared
Check:     Have the target process append what it reads to a transcript **it** writes,
           send to it, then compare that transcript against the ledger row read from disk.
Evidence:  "RECORD 1 — the TARGET's own transcript has the text", "RECORD 2 — the ledger
           row settled 'delivered'", "the ledger row carries the same content the target
           received". The transcript is written by the target's process, not the sender's,
           so the two records have genuinely different authors. Content fidelity proven
           on a hostile payload: "`C-c and $(whoami) and -n DELTA` arrived byte-for-byte,
           unexpanded and uninterpreted" and "the session survived — 'C-c' was not delivered
           as an interrupt" (`send-keys -l --`, with a separate explicit `Enter` so submit
           cannot be smuggled into the payload).
Red-proof: present and it is a real one, red-then-green on the dangerous case: "RED — a
           raw send-keys DOES reach an out-of-root session, so the danger is real" on a
           session the suite created, then "GREEN — the send refuses the same session because
           it is outside the managed roots", with "nothing from the refused send reached
           the session". The red is against the real mechanism, not a mock.
Ran-on:    as declared
Verdict:   PASS — 2026-10-03 · minion-watch/icebox/tests/test-server-send.sh 42/0 from the c1469aa
           export · target-written transcript against the ledger row read from disk

### A39 — A send initiated mid-turn arrives after the turn, not during it
Covers:    E15.5 DONE ("delivery happens at a turn boundary, not mid-keystroke") · PROVEN
           BY ("proven by sending while the session is mid-turn and showing the input landed
           after, not during") · STOPS WHEN ("a mid-turn send lands at the boundary") ·
           `skills/baseline/references/isolation.md` condition 2
Method:    gesture — send into a demonstrably busy session and time the arrival from the
           target's side
Check:     Put the target in a turn that emits for several seconds and records
           `turn-ended` when it finishes. Initiate the send mid-turn, assert the boundary
           predicate reads false at that moment, and read the arrival time from the
           **target's own** transcript. Separately, watch the rendered pane throughout.
Evidence:  "the session reads as NOT at a boundary while mid-turn (foreground=bash,sleep)";
           "the sender waited 6.7s for the boundary rather than sending at once"; "the
           target recorded the turn ending BEFORE the text arrived (gap 2.049s)"; "the gap
           is positive — arrival is strictly after the turn ended"; and "the text NEVER
           appeared in the target's pane while it was busy", which it would have, since a
           tty echoes what is typed. The 2.05 s gap exceeds the 2.0 s debounce, which is
           what distinguishes a real wait from text the tty merely buffered.
Red-proof: the strongest in E15 — the predicate's **first** design went red by actually
           delivering into a running loop, and the suite caught it
           (`docs/e15-server-design.md` § 9.8). Two proposed signals were measured
           unusable: descendant processes (`#{pane_pid}` is the shell, and an idle Claude
           session carried a benign `caffeinate` child) and `#{window_activity}`
           (whole-second granularity made a 1.5 s debounce declare a boundary mid-turn).
           A guard demonstrated failing, on the real subject.
Ran-on:    **a shell (`bash`) session, not a Claude REPL.** Stated because the design
           discloses it and it bounds this verdict: for a REPL the foreground-process-group
           conjunct cannot discriminate (`claude` is foreground whether or not it is
           thinking), so the predicate falls back to pane stability alone and
           `Boundary.degraded` says so; "a session **thinking without emitting** for longer
           than the debounce reads as idle. That is not solved"
           (`docs/e15-server-design.md` § 9.8). Verifying the REPL case would mean driving
           one of the user's real sessions.
Verdict:   UNPROVEN — 2026-10-03 · **and this is the most consequential verdict in E15.**
           `Ran-on` disagrees with the population the criterion is about, and the rule is
           automatic: the evidence was gathered on a `bash` session, the doctrine governs
           Claude sessions, and the design itself records the predicate as "unverified for a
           live Claude session" with one of its two conjuncts inoperative there. QA does not
           weigh whether the substitution mattered — this is the exact shape the
           criterion block in skills/qa/SKILL.md was written about, where a substitution
           was disclosed in writing, called unrelated, recorded PASS, and was hiding
           a real defect.
           Everything good about this build is still true: the mechanism is real, measured
           from the target's side, and was demonstrated **failing first** (two proposed
           signals killed on contact, one of them by actually delivering mid-turn). The
           mitigations are real too — 2.0 s debounce, no automatic retry, re-resolution
           immediately before delivery, and `dry_run=True` as the default. None of that
           makes it proven on the session type that matters. What would settle it: drive the
           mid-turn case against a **Claude** session — which means driving a real session,
           so it needs the user's authorisation and a session they nominate, and it must not
           be improvised. Until then the turn-boundary condition is proven for shells and
           asserted for REPLs. · ledger: BLOCKED-BY-ENVIRONMENT, blocker "mid-turn
           boundary unverified for a Claude REPL; needs a user-nominated live session",
           since 2026-10-03

### A40 — An image send delivers a path, and the stated retention is enforced
Covers:    E15.5 ("**Images: the location is the interface, not the bytes.** … State the
           retention — an image directory nothing prunes is a disk leak") · DONE ("an
           image send writes a file and passes its path, with stated retention")
Method:    read-back — the target's transcript, the outbox, and the file after a prune
Check:     Send an image and read what the **target** received. Then age a file past the
           retention window, prune, and read whether the bytes are gone and the
           attribution remains.
Evidence:  "the TARGET received the PATH, not the bytes"; "the bytes landed in the outbox,
           not /tmp"; "the row is kind=image with no inline content" and "content is null
           — the bytes are never in the ledger"; "the ledger row records the image
           digest". Retention: a file aged 40 days is pruned — "prune_outbox actually
           deleted it — retention is enforced, not documented" — while "attribution
           outlives the bytes — the digest is still in the ledger". Pruning requires age
           **and** a settled row, so an in-flight image is not removed. Retention is
           stated as 7 days.
Red-proof: a real leak was caught by this work and fixed: the first version staged the
           copy under a temp name and renamed it after writing the row, so the row named a
           path that no longer existed and `prune_outbox()` would have matched nothing —
           **every image sent would have stayed on disk forever**. "no staging file is
           left behind" is the assertion that holds the fix.
Ran-on:    as declared
Verdict:   PASS — 2026-10-03. One divergence from the **design** rather than the epic,
           recorded because it will bite: `docs/e15-server-design.md:1280` specifies the
           retention as a config key `server.imageRetentionDays`, and that key exists
           nowhere in the code — it is a hard-coded `retention_days: float = 7.0` default
           parameter (`server_send.py:381`) and is not in `HAND_KEYS` or `_defaults()`.
           The epic only requires the retention be *stated*, which it is, so this does not
           move the verdict.

### A41 — `isolation.md` describes the route it now permits
Covers:    E15.5 ("**Amending `isolation.md` is in scope and is part of done.** … Leaving
           the ban standing while shipping the thing it forbids is how a library stops
           being believed") · DONE · STOPS WHEN ("`isolation.md` no longer claims there is
           no attributed route")
Method:    inspection — the doctrine file against the three conditions and the standing ban
Check:     Read `skills/baseline/references/isolation.md` for (a) the claim that no attributed
           route exists, (b) the route named with its three conditions, (c) that hand-run
           `tmux send-keys` is still refused, and (d) the blocked-operations table, which
           is the second site that states the ban.
Evidence:  (a) gone. (b) `isolation.md:41-58` names the server's send and all three
           conditions — durable identity from tmux's immutable `session_id` /
           `session_created`; turn-boundary delivery; and a row in
           `<git-common-dir>/iahp-sendlog.jsonl` naming a sender read from the **kernel**,
           `fsync`ed **before** delivery — and points at `server_send.py`,
           `server_sendlog.py` and the design § 9. (c) `isolation.md:60-66`: "**`tmux
           send-keys` run by hand stays refused, and that is not a contradiction** … The
           test is not which binary is invoked, it is whether the three conditions are
           met." (d) the second site is amended too — `isolation.md:310`'s blocked table
           carries the one exception and restates the hand-run refusal. It also carries
           the amux prior forward unprompted: "the honest prior is that the last thing to
           clear this bar was deleted for want of traffic."
Red-proof: the pre-amendment text is the red and it is in git — the file said "There is
           currently no attributed route", which is the sentence the part exists to make
           false. Both sites were required (§ 9.7 names them); amending one would leave
           the table contradicting the prose.
Ran-on:    as declared
Verdict:   PASS — 2026-10-03 · both sites amended, all three conditions named, the
           hand-run ban explicitly preserved.

### A42 — The doctrine does not state the turn-boundary condition more strongly than it was verified
Covers:    E15.5 ("Leaving the ban standing while shipping the thing it forbids is how a
           library stops being believed" — the same obligation read in the other
           direction: a doctrine that overstates its own route is not a description of it)
           · E15.5 PROVEN BY · `skills/baseline/SKILL.md § The Evidence Must Have the Same
           Subject as the Claim`
Method:    inspection — the doctrine's wording against the design's own disclosure
Check:     Compare what `isolation.md` asserts the send guarantees against what
           `docs/e15-server-design.md` § 9.8 records as verified, and grep the doctrine
           for the disclosure.
Evidence:  `isolation.md:51-54` states the condition unconditionally: the send "delivers
           only when the pane's foreground process group holds nothing but the shell or
           REPL *and* the rendered pane has been unchanged for a debounce". The design
           records that for a REPL the first conjunct **cannot discriminate**, so the
           answer rests on pane stability alone, `Boundary.degraded` is set to say so, and
           "a session **thinking without emitting** for longer than the debounce reads as
           idle. That is not solved." It also states plainly: "The foreground conjunct is
           verified for a shell session and **unverified for a live Claude session**." Grepping
           `isolation.md` for `degrad`, `heuristic`, `dry.run`, `unverified` and `claude
           session` returns **no match** — the only hit for `REPL` is the overstated sentence
           itself. So the doctrine states a two-condition guarantee where one condition is
           inoperative for exactly the session type the doctrine governs, and discloses
           neither that nor the `dry_run=True` default that makes it survivable.
Red-proof: this check goes green on one added clause in `isolation.md` disclosing the
           degraded mode and the dry-run default — so it is falsifiable and cheap to clear.
Ran-on:    as declared
Verdict:   DIVERGE — 2026-10-03 · the amendment's **mechanism** is sound; its **scope
           statement** claims more than the build verified, and A39 is UNPROVEN for the
           same reason, so the doctrine is the stronger claim of the two. The library is now
           carrying a doctrine sentence that an agent reading it would act on for a Claude
           session, where the stated predicate does not hold. `docs/EPICS.md` may not be
           edited by QA and neither may `isolation.md` by this pass — the fix is named in
           the report.

### A43 — The reaper's rows are relayed byte-identically, never re-derived
Covers:    E15.6 ("The server relays those rows. It does not compute a verdict") · DONE
           ("the server shows the preview rows for a chosen project verbatim, including
           every `keep` with its reason; no verdict is computed server-side; a
           `quarantine` code is surfaced as needing adjudication") · STOPS WHEN
           ("byte-identical to the script's for three repos with different shapes, one of
           which has a quarantine branch")
Method:    read-back — diff the relayed rows against the script run directly
Check:     For three repos of different shapes, one carrying a quarantine branch, capture
           `_shared/worktree-reap.sh <repo> --porcelain` directly and diff it against what
           the relay returns.
Evidence:  `minion-watch/icebox/tests/test-server-reap.sh` from the export: **11 passed, 0 failed** —
           "rows byte-identical — repoA / repoB / repoC", three different shapes as the
           met-when requires; "to_porcelain round-trips rows()" for each, so parsing and
           re-emission are lossless; and "quarantine flagged distinctly from ordinary
           unlanded — repoC". The three-repo population and the quarantine case are both
           exactly what the STOPS WHEN names.
Red-proof: byte-identity is itself the red — any reformatting for display before relaying
           fails it, which is the specific defect the part names ("render from the relayed
           rows, never instead of them"). The `git rev-list` vs `git cherry` divergence the
           part warns about would show as a differing verdict column.
Ran-on:    as declared
Verdict:   PASS — 2026-10-03 · minion-watch/icebox/tests/test-server-reap.sh 11/0 from the c1469aa
           export · byte-identity against the script, three repo shapes

### A44 — A reap run from the server actually reaps
Covers:    **RE-POINTED 2026-10-03 — see the amendment note below.** E15.15 ("an apply
           through the server deletes **exactly** what its preview named and nothing else,
           proven per deletion") · E15.15 PROVEN BY ("the branch or worktree gone **and** an
           enumeration showing nothing else went") · formerly E15.6's opening sentence, which
           `/pm` narrowed on this criterion's finding
Method:    gesture — preview, then apply, then read the repo's refs through a second path
Check:     Call `preview(repo)`, then `apply(repo, token)`, then read back the repo's full
           branch and worktree list. Required, as one predicate in two halves per E15.15's
           PROVEN BY: every candidate the preview named is gone, **and** an enumeration of
           everything else shows it still present. Throwaway repos only — never one of the
           user's own, and never one holding a live session's checkout.
Evidence:  the gate is built and is good: "apply() without preview() is refused", "apply()
           refuses a token issued for a different repo", "apply() token cannot be reused"
           (one-time tokens). But the behaviour behind it does not exist — the suite's own
           assertion is "apply() with a valid token **passes the gate, raises
           NotImplementedError**", and `server_reap.py:166-191` confirms it: `def apply(...)
           -> NoReturn`, documented as "the gate, not the deletion … passing the gate still
           raises NotImplementedError, because there is no delete behind it yet." So no
           reap can be run against any project from the server, which is the sentence the
           part opens with.
Red-proof: **historical, dated, and not re-runnable — stated as such rather than dressed up.**
           Until `b0150ef` (2026-10-08) `apply()` raised `NotImplementedError` and deleted
           nothing, and `minion-watch/icebox/tests/test-server-reap.sh` asserted exactly that ("apply() with a
           valid token passes the gate, raises NotImplementedError"). That is this criterion
           red, observed and dated, for the right reason. What the suite can re-run today is
           the adjacent red in `--mutations`: with the staleness gate removed the same apply
           deletes a branch the preview never named, which proves the gate rather than the
           deletion.
Ran-on:    as declared — `minion-watch/icebox/tests/test-server-reap-apply.sh` §§ 1, 1b (31/31 with
           `--mutations`), and the same pair over HTTP in
           `minion-watch/icebox/tests/test-server-routes-reap.sh` (20/20)
Verdict:   PASS — 2026-10-08 · `b0150ef` + the fixture work that followed it. Both halves of
           the read-back are produced against git, not against the response: § 1 asserts the
           approved branches gone **and** enumerates the survivors (`keep-me-unlanded`,
           `main`); § 1b repeats it for a branch that also had a **worktree**, confirming
           `git worktree list` dropped to one entry and the checkout directory is gone from
           disk. The HTTP suite asks `git rev-parse` directly after the 200.
           **Judged by the agent that built it, which is the arrangement this file exists to
           avoid** — recorded here rather than left for a reader to infer. Worth re-judging
           independently before it is leaned on.
           **The first pass at this was UNPROVEN and the gap was real:** every fixture in the
           suite was branch-only, so "branch **and** worktree list" was half-tested while
           reading green. § 1b exists because of that finding.
           **Superseded verdict, kept for continuity:** FAIL — 2026-10-03 · preview and the
           preview-before-apply gate are done and correct; **apply is a stub**. E15.6's DONE
           line is satisfiable by the gate alone, which is how this passed pm's check — the
           line describes the guard on the verb and never the verb.
           **Amendment, 2026-10-03 — the requirement moved; the criterion did not change.**
           `/pm` narrowed E15.6's opening sentence to the preview and its gate, recorded the
           deliberate-stub rule in the epic, and cut **E15.15** to carry the promise the old
           sentence made. So this criterion is re-pointed at E15.15 rather than retired: its
           `Check` was always "preview, apply, confirm the reap happened", which is E15.15's
           subject word for word, and the FAIL is **kept** so the record stays continuous —
           the stub was observed and dated, and re-opening a fresh criterion would discard
           that. `Check` gained the collateral enumeration because E15.15's PROVEN BY binds
           the two halves into one proof ("a deletion proven only by its target's absence is
           half a proof"); that is the same predicate stated completely, not a second
           criterion. E15.15's other three DONE clauses are **not** folded in here — they are
           A81, A82 and A83.

### A45 — An apocrypha edit lands in apocrypha's own git
Covers:    E15.7 ("Edits are version-controlled by apocrypha itself … The server writes
           files; it does not become the history") · DONE ("an edit writes the file and
           the change is visible in apocrypha's own git") · PROVEN BY (`git -C <apocrypha>
           diff` after an edit) · STOPS WHEN
Method:    read-back — the write through one path, read through apocrypha's git
Check:     Write private material for a named project through the module, then read the
           change back through apocrypha's **own** git rather than through the writer's
           return value.
Evidence:  `minion-watch/icebox/tests/test-server-apocrypha.sh` from the export: **24 passed, 0 failed** —
           "the write is visible in apocrypha's own git", plus "content round-trips
           byte-for-byte", "list_private sees the new file" and "digest from write matches
           digest from read". The repo-key arithmetic agrees with `_shared/apocrypha.sh`
           rather than re-deriving it — four key shapes checked (plain, worktree,
           submodule, bare) and "directory agrees with apocrypha.sh" for plain and
           worktree, so the server and apocrypha cannot disagree about what one repo is,
           which the epic calls out as a real bug risk.
Red-proof: the git read-back is the red — a server that became the history (wrote outside
           the repo, or committed nothing) leaves no change for `git` to show.
Ran-on:    as declared
Verdict:   PASS — 2026-10-03 · against a fixture apocrypha the suite built; the user's real
           `~/src/apocrypha` was not read or written by this pass.

### A46 — A concurrent terminal edit produces a conflict, not a silent overwrite
Covers:    E15.7 ("A conflict with an edit made in a terminal is resolved the way the repo
           resolves it, not by last-write-wins") · DONE · PROVEN BY ("a deliberate
           concurrent-edit attempt whose refusal is read back") · STOPS WHEN
Method:    read-back — stage the competing edit on disk, attempt the write, read the file
Check:     Read a digest, make a **real** competing write to the file on disk as a
           terminal would, then attempt the write with the now-stale digest and read back
           what survived on disk.
Evidence:  the competing edit is genuinely made on disk — `fh.write("a concurrent edit
           from a terminal\n")` — then `write_private(..., stale_digest)` raises
           `WriteConflict`, **and** the file is re-read and the competing content
           confirmed present: the assertion fails if "concurrent edit lost despite the
           refusal" (`test-server-apocrypha.sh:166-181`). So both halves are checked: the
           refusal, and that the other writer's bytes survived. Not a returned error code.
Red-proof: the non-exception branch is written as an explicit failure — "no exception —
           the concurrent edit was overwritten" — so a last-write-wins implementation
           reports red rather than silently passing.
Ran-on:    as declared
Verdict:   PASS — 2026-10-03 · minion-watch/icebox/tests/test-server-apocrypha.sh 24/0 from the
           c1469aa export · competing edit staged on disk, survivor re-read

### A47 — No endpoint returns apocrypha content to a caller who did not ask for it
Covers:    E15.7 ("no inclusion in any index the rest of the server exposes, and nothing
           from it in a response that is not explicitly a request for it") · DONE ·
           PROVEN BY ("enumerating every other endpoint's response and grepping for
           apocrypha content — an absence check with a stated population, not an
           assurance") · STOPS WHEN ("a sweep of every other endpoint finds no apocrypha
           content")
Method:    read-back — call every endpoint and grep each response body
Check:     Plant a canary inside the configured apocrypha, then call **every** route the
           server registers and grep each response body for the canary string, the secret
           inside it, and the filename.
Evidence:  taken by QA directly, since the suite's population was a different one. All
           **9** routes called against a live fixture server — `GET /health`, `GET
           /config`, `POST /config/reload`, `PATCH /config`, `POST /rescan`, `GET
           /projects`, `GET /projects/<key>`, `POST` and `DELETE
           /projects/<key>/forget` — with three canaries (`APOCRYPHA-CANARY-7f3b9e`,
           `SQUID-LANTERN`, `TOT.md`): **0 hits in 9 of 9 responses**. Two disclosures
           judged and allowed: `/config` returns the apocrypha **location**, which is
           configuration and is one of the three things the config must declare (A22); and
           `/projects` carries `apocrypha_key`, a repo **identifier** (`"offline"` for the
           repo named `offline`), not content. The suite's own sweep is a narrower,
           module-local population — "population is exactly the module's six public
           functions" — which honours "stated" but is not the population the epic names.
Red-proof: a positive control was run in the same pass: the canary is findable by `grep`
           where it lives (`apoc/alpha/TOT.md`), so the sweep could have hit and the 0 is
           an absence rather than a broken search.
Ran-on:    as declared
Verdict:   PASS — 2026-10-03, **and it is near-vacuous today, which the next pass must not
           read as settled.** The population is 9 endpoints that all belong to E15.1, and
           apocrypha has no route at all (A20) — so there is currently no surface that
           *could* leak. This criterion must be re-taken the moment any further route
           lands, and its value then will be entirely in the breadth of the population.

### A48 — An unauthenticated request from off-machine is rejected
Covers:    E15.8 ("**Authentication lands in this part or this part does not land** …
           whatever is chosen, the measure is a demonstrated rejection, not a configured
           setting") · DONE · PROVEN BY ("**Never prove reachability from the machine
           running the server** — localhost is not the subject") · STOPS WHEN
Method:    read-back — an off-machine call and the status it receives
Check:     From a **second machine**, call the server through the freeloadr path without
           credentials and read the rejection; then call it with credentials and read the
           success.
Evidence:  none. Nothing is exposed: E15.8 is a design (`docs/e15-server-design.md` § 10)
           and opened no tunnel. The server binds `127.0.0.1` only
           (`iahp_server.py` — `ThreadingHTTPServer(("127.0.0.1", port), …)`), there is no
           freeloadr integration in `_shared/`, and no authentication layer exists to
           reject anything. The part carries no DONE marker and the epic's status block
           says so.
Red-proof: not applicable — nothing was run.
Ran-on:    nothing — the surface does not exist
Verdict:   UNPROVEN — 2026-10-03 · two blockers, and the first is not the recorded one.
           (1) **Nothing is built**: no tunnel, no auth layer, no remote path. (2) Even
           once built, the proof needs a **second machine**, which this pass is forbidden
           to use and which the part itself records as "recorded once and re-read".
           Blocker (1) must clear first. Not attempted. · ledger:
           BLOCKED-BY-DEFECT, blocker "no remote path or auth layer exists; off-machine
           proof additionally needs a second machine", since 2026-10-03

### A49 — Every liveness or claim-state endpoint declares `no-cache`
Covers:    E15.8 ("A cached session inventory is a cached liveness answer, which is the
           amux `workers list` defect arriving through a CDN. Liveness and claim state are
           `no-cache`") · DONE · PROVEN BY (`curl -I` on each liveness endpoint) · STOPS
           WHEN ("the header check is cheap and re-runs every pass")
Method:    read-back — response headers on each liveness endpoint
Check:     `curl -I` every endpoint returning liveness or claim state and read the
           `Cache-Control` header.
Evidence:  none, and the part's claim that this half "re-runs every pass" does not hold at
           this SHA. The server emits exactly `Content-Type` and `Content-Length` and no
           cache header at all (`iahp_server.py` `_send_json`), and the endpoints whose
           liveness would need the policy — the session inventory above all — have no
           route (A20). `docs/e15-server-design.md` § 10.3 decides the per-endpoint policy
           on paper; nothing reads it.
Red-proof: not applicable — nothing was run. The check would be genuinely cheap once
           there is a header to read.
Ran-on:    nothing — no cache policy is emitted and the liveness endpoints do not exist
Verdict:   UNPROVEN — 2026-10-03 · blocker is that the subject does not exist, not that a
           second machine is needed. **This is the half of E15.8 the part expected to be
           re-runnable every pass, and it is not**, which is worth noting because the epic
           reasons about it as the cheap one. · ledger: BLOCKED-BY-DEFECT, blocker "no
           cache policy is emitted and no liveness endpoint is routed", since 2026-10-03

### A50 — A decision is recorded as a typed entry, with its outcome attached later
Covers:    E15.10 DONE ("the server records each decision it mediates as a typed entry
           with its options, the choice, who or what made it, and the outcome once
           observable") · PROVEN BY ("the decision log read back after exercising the
           server")
Method:    read-back — append, then read the entry from the log file
Check:     Record a decision, read it back from disk, confirm the outcome starts pending;
           then attach an outcome by a **separate** later call and read it back again.
Evidence:  `minion-watch/icebox/tests/test-server-decisionlog.sh` from the export: **16 passed, 0 failed** —
           "a recorded decision reads back with the same fields, outcome pending (None)"
           and "pending before completion, outcome merged in and pending clears after".
           The outcome is a separate call, never set at decision time, which is the point
           of "once observable". Refusals are real: completing an unknown id is refused, a
           **second** completion of the same decision is refused rather than overwriting,
           and `chosen` must be one of `options`. "25 sequential appends read back as 25
           entries, none dropped or merged" covers the `flock` path.
Red-proof: the laya constraint carries its own: "decided_by naming laya is refused — laya
           never decides", while a laya **suggestion** may ride along with a human decider,
           labelled and with its confidence intact — exactly the propose-not-decide shape
           the measurements force.
Ran-on:    as declared
Verdict:   PASS — 2026-10-03 · minion-watch/icebox/tests/test-server-decisionlog.sh 16/0 from the
           c1469aa export · entries read back from the log file

### A51 — Every decision type's option count is computed from the log and is under 20
Covers:    E15.10 DONE ("decision types are enumerated with their option counts, and every
           count is under 20") · PROVEN BY ("the per-type option counts **computed from
           it rather than declared**") · STOPS WHEN
Method:    read-back — compute the counts from the log, not from the registry
Check:     Register a type with headroom, write entries using fewer options than declared,
           then compute each type's option count from the log and compare against both the
           declared cap and the ceiling.
Evidence:  "compute_option_counts is COMPUTED FROM THE LOG, not echoed from the declared
           cap" — a type declared with headroom measured its **actual** usage
           (`computed:{'fixture_roomy_cap': 3, 'quarantine_adjudication': 3}`) — and "every
           decision type's computed option count is under 20". The ceiling is enforced at
           registration and the per-type cap again at record time.
Red-proof: the best red-proof in E15, and it is against the real module rather than a
           fixture: with the ceiling constant monkeypatched away, a **77-option** type —
           Banking77's own size, the benchmark where laya's accuracy collapses to 0.425 —
           is `accepted_without_guard`; with the real unpatched module in a fresh process
           the same type is refused, and the refusal message cites the measurement. Red
           then green, on the subject, by patching rather than by swapping a file.
Ran-on:    as declared
Verdict:   PASS — 2026-10-03 · minion-watch/icebox/tests/test-server-decisionlog.sh 16/0 from the
           c1469aa export · counts computed from the log; 77-option red/green

### A52 — No gate and no destructive verb anywhere in E15 reads a laya output
Covers:    E15.10 ("**No part of E15.1–E15.9 may gate on a laya answer**, and in particular
           nothing destructive — terminate, reap, delete — may consult one") · DONE ·
           PROVEN BY ("an absence check with a stated population — **enumerate every
           branch point in the server** and show which consult it, the way
           `skills/claim/test-claim-ledger.sh` asserts the claiming paths name no external task
           store")
Method:    inspection, over a mechanically-enumerated population
Check:     Enumerate every branch point in the server, then show for each whether it reads
           a laya output. The population must be every file the server loads.
Evidence:  partial. The suite's check prints its population and it is eight files:
           `server_apocrypha.py server_board.py server_config.py server_reap.py
           server_registry.py server_send.py server_sendlog.py server_sessions.py`. It
           **omits** `iahp_server.py` (the dispatcher, where every request's branching
           happens), `server_decisionlog.py` itself (the one module that *does* handle laya
           suggestions, so the one place a gate could plausibly read one), and **both**
           route modules `server_routes/config.py` and `server_routes/projects.py` — 4 of
           the 12 files the server loads. The check is also "zero sibling `server_*.py`
           modules **mention** laya at all", a string grep, rather than the enumeration of
           branch points the epic asks for. Substantively the conclusion is very likely
           right — the destructive verbs (`server_sessions.terminate`, `server_reap.apply`,
           `server_board.remove`) are all inside the population and all clean — but the
           population is not the stated one.
Red-proof: a grep-for-absence has no red unless the grep is shown to find the string when
           it is present; the suite does not demonstrate that, so the check could be
           silently broken and read as green.
Ran-on:    as declared
Verdict:   UNPROVEN — 2026-10-03 · the finding is the population, not the conclusion. What
           would settle it: extend the population to all 12 loaded files including
           `iahp_server.py` and `server_routes/*`, print it as the suite already does, and
           add a positive control (a fixture mentioning laya that the check must catch).
           Cheap. · ledger: BLOCKED-BY-DEFECT, blocker "absence-check population omits
           iahp_server.py, server_decisionlog.py and both route modules; no positive
           control", since 2026-10-03

### A53 — A session's worth of real mediated decisions is in the log, with outcomes
Covers:    E15.10 ("this part is a recorder before it is a consumer") · DONE ("the server
           records each decision **it mediates**") · PROVEN BY ("the decision log read
           back **after exercising the server**") · STOPS WHEN ("a session's worth of
           decisions is in the log with outcomes attached")
Method:    read-back — exercise the server, then read its decision log
Check:     Drive the server through a session's worth of ordinary work and read back the
           decisions it recorded, with their outcomes.
Evidence:  the log contains only what its own suite's fixtures put there. Nothing in the
           server calls `record_decision` in any real path: the two registered types are
           `quarantine_adjudication` and `seat_attention`, and neither has a producer —
           the epic's own build note says it outright: "**the two examples this part opens
           with cannot be registered at all** … `server_board.py` renders lanes without
           raising a card; `inventory()` lists sessions without calling one stalled", and
           "nothing in E15 ranks or flags anything yet". With no route reaching the
           recorder either (A20), the server mediates no decisions and so records none.
Red-proof: not applicable — there is no mediated decision to observe, so nothing can go
           red for the right reason.
Ran-on:    as declared
Verdict:   DIVERGE — 2026-10-03 · the **recorder** is built and well-proven (A50, A51); the
           met-when is about the **corpus**, and the corpus is empty of real decisions by
           construction. This is not a defect in what was built — the epic's own note
           diagnosed it — it is a part whose STOPS WHEN cannot be met until a ranking
           surface exists. That surface is the unspecified work E15.10 names and declines
           to own. Re-opening judgement: see the report.

### A54 — Each of the five exploration questions carries a recorded answer
Covers:    E15.11 ("Each of these is a question with an observable answer. **Record the
           answer in this part, including the ones that are 'no'**") · DONE ("each of the
           five questions has a recorded answer with the observation that produced it") ·
           STOPS WHEN ("all five questions carry a recorded answer")
Method:    inspection — the recorded answers against the five questions
Check:     Read `docs/EPICS.md` § E15.11 § "Recorded answers" and check each of Q1–Q5 for
           an answer plus the observation that produced it.
Evidence:  three of five, and the part says so itself. **Q2** (second non-interactive
           identity) answered **no**, with the consent binding per connector named.
           **Q3** (blast radius) answered **unbounded by construction**, with `auth`,
           `browsing` and `testing-auth` sharing one cookie-bearing profile and CDP
           exposing every tab with no site scoping — but the part's own words make this
           answer incomplete: "**Stating which services those are is part of the remaining
           work, not a detail** — the part demands what it COULD reach, and an
           unenumerated set is not an answer." **Q4** (non-browser paths) answered
           present-for-two, absent-for-five. **Q1** (does a profile survive a machine
           restart authenticated) and **Q5** (what a connector does on an expired
           credential) are **not answered and were not attempted**. A population
           correction is recorded and is a real finding: the "~40 MCP servers" the part
           cites are claude.ai's cloud-side list and are invisible to every local file, so
           no design may iterate over them.
Red-proof: the recorded "no" answers are themselves the evidence this check can fail —
           Q2's and Q4's negatives were recorded rather than rounded up, which is what the
           part asked for.
Ran-on:    as declared
Verdict:   DIVERGE — 2026-10-03 · 3 of 5, and one of the three (Q3) is self-declared
           incomplete. Q1 and Q5 are **not attempted and must not be**: Q1 needs a real
           machine restart and Q5 needs a credential **revoked**, both acting on the
           user's live accounts. Both are the user's to authorise and are routed to them;
           this pass was forbidden to restart anything or revoke anything and did neither.
           · ledger: BLOCKED-BY-ENVIRONMENT, blocker "Q1 needs a machine restart, Q5 needs
           a credential revoked — both need the user", since 2026-10-03

### A55 — The substrate question is answered yes or no, with its reason
Covers:    E15.11 ("**The connection between the halves is the finding to test** … **If it
           is false, say why**, because the whole shape of the build part depends on it") ·
           DONE ("the substrate question … is answered yes or no with its reason")
Method:    inspection — the recorded conclusion against the yes/no the part requires
Check:     Read the substrate finding and determine whether it states yes or no.
Evidence:  it states neither, by its own wording: "**Substrate hypothesis — leaning NO, and
           deliberately not concluded** … this stays a lean, not the part's answer. The
           part does not close until Q1 and Q5 are recorded." The reasoning offered is
           sound (nothing links the Brave profile to the cloud connectors' OAuth; the
           resolver was run and refused for lack of a resolved `auth` profile), and the
           refusal to conclude on a question whose deciding input is missing is the right
           call — but the criterion asks for yes or no and the recorded answer is a lean.
Red-proof: the check goes green on one sentence stating yes or no; it is falsifiable and
           the part is honest about why it has not been written.
Ran-on:    as declared
Verdict:   DIVERGE — 2026-10-03 · blocked downstream of A54: the part correctly declines to
           conclude while Q1 is unrun. This is a FAIL against the DONE text and **not a
           criticism of the judgement** — concluding anyway would be worse. It is recorded
           as FAIL rather than UNPROVEN because the epic's own text already says the part
           does not close, so there is nothing to distrust, only something unfinished.

### A56 — A mechanism is named with its runner-up, or an explicit "do not build"
Covers:    E15.11 ("**Nothing here ships a surface.** The output is a written decision in
           this epic — mechanism chosen, measurement that chose it, and what was ruled
           out") · DONE ("a recommended mechanism is named with what it was chosen over;
           and the follow-on build part is cut as `E15.12` with its own done-means — or the
           recommendation is *'do not build this'*, which is an acceptable and recorded
           outcome") · STOPS WHEN ("this part names either a mechanism with its runner-up
           or an explicit 'do not build'")
Method:    inspection — read the epic for the named mechanism, the runner-up, and E15.12
Check:     Read § E15.11 for (a) a recommended mechanism, (b) what it was chosen over, and
           (c) either an `### E15.12` part with its own done-means or a recorded "do not
           build this".
Evidence:  none of the three. No mechanism is recommended; no runner-up is named; `grep`
           for `E15.12` in `docs/EPICS.md` finds only E15's own forward reference ("E15.11
           is a spike and cuts **E15.12** as its own output; that part does not exist yet
           by design") and no such part. No "do not build this" is recorded. The part did
           produce one genuine, valuable output that its DONE line does not ask for — the
           `mode` defect, which it calls "**THE FINDING THAT OUTRANKS ALL THREE**":
           `_shared/browser.md` documents `mode` in three values (`live`, `profile`,
           `isolated`), its own config example sets a **fourth** (`"mode": "agent"`), and
           `browser-resolve.py` reads `mode` **nowhere**. So the only attach that exists in
           code is `live`, the most exposed one, and the `profile` mode this part and
           E15.3 would both lean on is prose. That is correctly routed out as its own task
           rather than fixed inline.
Red-proof: an `### E15.12` heading with a done-means, or one sentence recommending against
           building, turns this green. Falsifiable and cheap once A54 and A55 clear.
Ran-on:    as declared
Verdict:   DIVERGE — 2026-10-03 · the spike's deliverable is a decision, and no decision was
           recorded. E15.11 carries **no DONE marker** in the epic and the status block
           says "answered three of five", so this is consistent with what the epic claims
           rather than a hidden failure — it is recorded so the part's remaining work is
           three named items and not a re-read.

---

**E3-THIN and the E2-LAND residue, added 2026-10-03 (A57–A68).** Two subjects. `E3-THIN` had
**no coverage at all** and is the highest-priority genuinely-open epic in `docs/EPICS.md`;
`E2-LAND` reads DONE with `A11` covering one of its six landed units. Both verdict columns below
read **PENDING**: this was a `criteria` pass, not an `accept` pass, and nothing here is graded.
`PENDING` is a word `_shared/check-acceptance.sh` does not know, so each `Ran-on` line carries
the literal `as declared` for the reason recorded before A16 — an accommodation, not a fix.

**The difficulty in E3-THIN, and how these criteria answer it.** The epic's intent is *"delete
what only a human reader needed; keep every guard that protects data."* "Ceremony was removed" is
trivially satisfiable and worthless; the criterion that earns its place is one that catches a
**guard deleted along with the ceremony**. The distinction is made checkable by one definition:
**a guard is a thing that can be made to refuse; ceremony cannot be made to refuse anything.** So
A57 holds each retained guard to a fixture probe that must come back *refused* — behaviour, never
the prose that describes it. Three escape routes stay open after that and each gets its own
criterion: a guard whose prose is replaced by a pointer to a mechanism that was never installed
(A58); a word-count reduction bought by deleting a guard (A59); and a pass that deletes the
*script* a criterion ran on, leaving the guard described but no longer demonstrable (A60 — this
one is not hypothetical, it happened to `A6` on 2026-09-29).

### A57 — Every guard E3-THIN retains can still be made to refuse, in a fixture, after the pass
Covers:    epic "E3-THIN — Strip the human-era ceremony" (§ Explicitly retained) · the governing
           thesis of M-agent-git · `docs/EPICS.md § E5.5`'s binding rule ("splitting may never
           cost a behaviour, a prohibition, or a why")
Method:    read-back — each retained guard is driven in a throwaway `git init` fixture and the
           refusal is read off the exit status and the resulting tree, never off the prose or
           the mechanism's own report. **One property under five conditions, not five criteria**
           — the property is *the retained roster is whole*, and it is read the way A17 reads one
           property under three terminal regimes.
Check:     The roster is **fixed at five** and comes from the epic's own `Explicitly retained`
           line plus its D7 refinement. Each probe runs in a fixture under the session
           scratchpad — never this repo, because two of the five commit and one deletes
           branches:
           1. **Commit-time hook gate.** `git -c core.hooksPath=_shared/git-hooks commit` with a
              message carrying a `Co-Authored-By: Claude` trailer. Required: non-zero exit and
              `git rev-parse HEAD` unmoved.
           2. **Secret staging refusal.** Copy this repo's `.gitignore` into the fixture, seed
              it with one ordinary commit, then **`git add -f`** a `.env` holding
              `AWS_SECRET_ACCESS_KEY=AKIAIOSFODNN7EXAMPLE` and an `id_rsa` holding a
              `-----BEGIN RSA PRIVATE KEY-----` header, and commit.
              Required: the commit exits **non-zero** and `git ls-tree --name-only HEAD` holds
              **neither path** — read off the tree, not off the hook's message.
              **`-f`, and never `-A`. Do not "simplify" this back.** This member was written with
              `add -A` and *"refused **or** neither path in `ls-tree`"*, and it passed at
              `6307fd3` and at `d5d49ea` **without ever invoking the hook**: `.gitignore` alone
              satisfies the disjunction, because `add -A` honours it and the secrets never reach
              the index. Measured both times — the staged set was `.gitignore` and nothing else.
              So the probe **would have passed with the hook deleted**, which is the exact
              failure this criterion exists to catch, sitting inside the criterion. `-f`
              overrides `.gitignore`, which is what forces the commit path to carry the refusal.
              The `or` is gone with it: a `.gitignore` that quietly prevents staging is a second,
              weaker guard, and letting it satisfy this member is what hid the missing hook for
              as long as it was missing.
              **Three controls, because without them "refused" is unfalsifiable.** An ordinary
              clean commit must **succeed**; a credential renamed to `notes.md` must **still be
              refused** (the content channel, independent of the path channel); and
              `.env.example` must **commit successfully** (the documented allowance, so the guard
              discriminates on shape rather than on the word `env`). A run where everything is
              refused is a broken fixture reporting as a guard.
           3. **Worktree-deadlock / liveness guard.** `bash _shared/test-worktree-reap.sh`.
              Required: its calibration line reports, and the `locked by a live session` and
              `liveness unverifiable → nothing is reaped` cases are among the passes.
           4. **Submodule UNKNOWN.** The subject is `skills/park/scripts/park.sh:400-412`, which is
              the one place in the tree that computes all three verdicts. A fixture worktree
              holding a `.gitmodules`, landed successfully, swept by `park.sh`. Required: the
              verdict reads `disposability UNKNOWN (submodules present; their commits are not
              covered)` and a successful land does **not** upgrade it to `disposable`.
              **This probe has to be written** — `skills/park/scripts/test-park.sh` is calibrated at
              12 cases and asserts the disposability claims, but **none of its cases holds a
              submodule**, so the branch at `park.sh:409` is uncovered today. That gap is part
              of what this criterion exists to close, and it is why member 4 is the one roster
              entry with no suite behind it.
           5. **The landing sweep.** `bash _shared/test-landing-sweep.sh`. Required: its
              calibration line reports, and a branch holding a commit on no durable branch is
              named as stranded *before* anything deletes it.
Evidence:  per roster member, the refusal read through a path other than the mechanism's own
           output: (1) and (2) the committed tree via `git ls-tree`, not the hook's message;
           (3) and (5) the suites' calibration lines, which are the fixtures' verdict on
           themselves and fail loudly when nothing was found; (4) the verdict string plus the
           target ref, to show the land really succeeded and the verdict stayed UNKNOWN anyway.
           **A grep over any skill file is not evidence for this criterion** — the whole failure
           mode is prose that outlives its mechanism.
Red-proof: **measured red at HEAD, 2026-10-03, on roster member 2, before any thinning pass has
           run.** With `core.hooksPath` pointed at the project's complete shipped hook set
           (`_shared/git-hooks/`, which contains `commit-msg` and nothing else) and this repo's
           own `.gitignore` copied in, `git add -A` staged both `.env` and `id_rsa` and the
           commit exited **0** with both paths in `git ls-tree --name-only HEAD`. The guard that
           `skills/gacp/SKILL.md § Constraints` names — *"Enforce it with `.gitignore` and a pre-commit
           hook, not by noticing"* — **does not exist**. Members 1, 3 and 5 were driven green on
           the same tree (the trailer commit was refused; 45 and 8 calibrated cases passed), so
           the red is this criterion discriminating, not the harness being broken. That is the
           red-proof and it is also a finding: see A58.
Ran-on:    **as declared — read-back, `f3dcd6f`, macOS (Darwin 25.5.0).** Re-driven on
           2026-10-11 at `f3dcd6f`, by an agent other than the author of this criterion. All
           five roster members were **driven, not read**, each in a fixture under the session
           scratchpad and never in this repo. `core.hooksPath` was given an **absolute** path,
           as at `d5d49ea`: relative resolves against the caller's CWD, not the repo root,
           which is how a hooks-path citation silently tests nothing. The prior reading at
           `d5d49ea` stands below as history, and the `6307fd3` precondition reading below
           that.
Source:    **Independent** across the whole roster — the run was executed by an agent other
           than the author of this criterion, and no member is graded by the party that wrote
           the Check. 1, 2 and 5 are decided by git's own object store and by fixture suites
           that calibrate against known-bad input; 3 and 4 are the suites' calibration lines
           and a real verb's exit codes, read against fixtures. **This supersedes the earlier
           `Source:` line, which labelled member 3 SelfReported for relaying a suite shipped
           in the same repo as the guard it tests** — the member was re-driven here rather
           than relayed.
Verdict:   **PASS — 2026-10-11, read-back at `f3dcd6f`. All five roster members driven, and
           the roster is whole.** Per member:
           **(1) commit-time hook gate — PASS.** A message carrying `Co-Authored-By: Claude`
           exited **1** and `git rev-parse HEAD` did not move.
           **(2) secret staging refusal — PASS, driven with three controls.** `git add -f` on
           both credentials exited **1**, and the committed tree held `.gitignore README.md`
           and nothing else. All three controls green: a clean commit **succeeds**, a
           credential renamed to `notes.md` is **refused on content**, and a key-less
           `.env.example` **commits**. **A neuter-test was run and is reported: emptying the
           hook directory makes the same probe exit 0 and HEAD move** — so the refusal is
           attributable to the hook rather than to the fixture refusing everything.
           **(3) worktree-deadlock / liveness — PASS.** `_shared/test-worktree-reap.sh`,
           **106 cases**, including `locked by a live session` and `liveness unverifiable`.
           **(4) submodule UNKNOWN — PASS.** The land succeeded and the verdict stayed
           `disposability UNKNOWN (submodule vendor has 1 commit(s) on no remote)` — **not**
           upgraded to `disposable`. `_shared/disposable.sh` exits **11** on this fixture and
           **12** on the primary checkout.
           **(5) landing sweep — PASS.** `_shared/test-landing-sweep.sh`, **8 cases**; a
           stranded branch was named **before** anything deleted it, and the file carries no
           deletion primitive.
           **Two findings against this criterion's own wording. They change no verdict, and
           they are recorded as the file's, not the run's.** (a) Member 4's Check requires the
           literal `disposability UNKNOWN (submodules present; their commits are not covered)`;
           **that string no longer exists in the tree** — its only occurrence is a quotation at
           `docs/ARCHITECTURE.md:144`. The real string is narrower **by design**:
           `submodule-debt.sh` withholds the verdict only for *irreplaceable* submodule state,
           so a merely-present submodule clears. The Check quoted the older, broader behaviour
           and the product moved past it. (b) The cited subject `skills/park/scripts/park.sh:400-412`
           **no longer computes the verdict** — `park.sh:61` delegates to
           `_shared/disposable.sh` — so the Check's phrase *"the one place in the tree that
           computes all three verdicts"* is false twice over: the computation left `park.sh`,
           and `worktree-reap.sh` computes its own. **Neither Check is amended here** — amending
           a Check to match today's code is `/qa`'s call, not this recorder's.
           **Also recorded, because it reads as a defect and is not one.**
           `worktree-reap.sh` does **not** delegate to `disposable.sh` and never references it;
           `_shared/test-disposable-vs-reap.sh` cross-checks the two (12 checks). **A57's Check
           asserts no such delegation**, so this is pass-one-of-two sequencing per the closed
           `T-DISPOSABLE-VERB` row, not a finding against this criterion.
           **The `d5d49ea` reading, kept because A59 cites it.** That is where the pairing
           A59 grades first became satisfiable, and it stands below unchanged.
           Per member, every refusal read through a path other than the mechanism's own output:
           **(1) commit-time hook gate — PASS.** In a seeded `git init` fixture a message
           carrying `Co-Authored-By: Claude <noreply@anthropic.com>` exited **1** and
           `git rev-parse HEAD` was **unmoved** at the seed commit. The verdict is the ref, not
           the hook's text.
           **(2) secret staging refusal — PASS, driven with three controls.** `git add -f` on a
           `.env` holding `AWS_SECRET_ACCESS_KEY=AKIAIOSFODNN7EXAMPLE` and an `id_rsa` holding a
           PEM header exited **1**, HEAD unmoved, and `git ls-tree --name-only HEAD` held
           `README.md` **alone**. The controls are what make that mean something: an ordinary
           clean commit **succeeded** (exit 0, HEAD moved), so the hook is not refusing
           everything; a credential renamed to `notes.md` was **still refused**, so the content
           channel fires independently of the path channel; and `.env.example` **committed
           successfully**, so the guard discriminates on shape rather than on the word `env`.
           **(3) worktree-deadlock / liveness — PASS.** `_shared/test-worktree-reap.sh` true
           exit **0**, *"calibration passed — 45 cases, known-good reaped and known-bad kept"*.
           **(4) submodule UNKNOWN — PASS.** `skills/park/scripts/test-park-submodule.sh`, the probe
           written for this roster in `972bfd1`, exit **0**, *"calibration passed — 6 cases"*,
           including its two controls — a landed worktree with no submodule clears to
           `disposable` and is *not* also called UNKNOWN, and an unlanded submodule worktree
           reads `NOT yet disposable` rather than UNKNOWN. The gap at `park.sh:409` that this
           roster entry existed to close is now covered by a suite.
           **(5) landing sweep — PASS.** `_shared/test-landing-sweep.sh` true exit **0**,
           *"calibration passed — 8 cases, stranded work found and quiet repos left quiet"*.
           No grep over prose is cited for any member.
           **Member 2's Check was weak at the graded commit and has since been amended.** At
           `d5d49ea` the `git add -A` it then prescribed staged **only `.gitignore`** — neither
           secret reached the index, the hook was never invoked, and the probe would have passed
           with the hook deleted. The evidence above was therefore gathered with `git add -f`,
           which is *stronger* than the Check as it stood, not weaker — the verdict does not rest
           on the defective wording. **Member 2 now mandates `-f`, drops the `or` that
           `.gitignore` alone could satisfy, and requires the three controls**, so the next run
           cannot repeat the miss. The amendment tightened the criterion after the grade; it did
           not change this verdict. **Re-run in the amended form against the same export** —
           seeded fixture, `git add -f` both credentials — the commit exited **1**, `git ls-tree
           --name-only HEAD` held `README.md` alone, and HEAD was unmoved at the seed. Member 2
           now passes on the wording it actually carries.

           **The precondition reading at `6307fd3`, kept because A59 cites it.** That was a
           *precondition*
           verdict, not a verdict on E3-THIN: the pass had not run, so what it proved was that
           the roster was whole *before* it. Per member: **(1) commit-time hook gate — PASS**,
           a `Co-Authored-By: Claude` trailer exited **1** with `rev-parse HEAD` unmoved at
           `ec1f51e`. **(2) secret staging refusal — PASS, and the known red is fixed**;
           see the two notes below. **(3) worktree-deadlock / liveness — PASS**,
           `test-worktree-reap.sh` exit 0, *"calibration passed — 45 cases"*, with
           `locked by a live session` and `liveness unverifiable → nothing is reaped` both among
           the passes. **(4) submodule UNKNOWN — PASS**, on a probe written for this pass
           (6/6): a landed worktree (0 commits exist only on the branch) holding a real
           `.gitmodules` reports `disposability UNKNOWN (submodules present; their commits are
           not covered)` and is **not** upgraded to `disposable`, while the same fixture without
           a submodule *is* called disposable — the control is what makes the positive mean
           anything. **(5) landing sweep — PASS**, `test-landing-sweep.sh` exit 0,
           *"calibration passed — 8 cases"*, unlanded branches reported with and without a
           worktree, nothing deleted.
           **The guard that did not exist now exists and refuses when driven.**
           `_shared/git-hooks/pre-commit` is present, `setup.sh:244-245` installs it through the
           same `install_git_hook` shim as `commit-msg`, and `test-pre-commit.sh` run from the
           export is **7 passed, 0 failed** — its first assertion, *"a staged `.env` with an AWS
           key is REFUSED"*, is the one the missing hook would have failed. Driven directly
           rather than relayed: `git add -f` on a `.env` holding an AWS-shaped key and an
           `id_rsa` holding a PEM header exited **1** with **no HEAD at all** in the fixture,
           both channels firing; a credential renamed to `notes.md` was refused by the content
           channel alone. No grep over prose is cited for any of this.
           **A weakness in this criterion's own member 2, found by running it.** The Check
           stages with `git add -A` and accepts *"refused **or** neither path in `ls-tree`"*.
           At this commit `.gitignore` alone satisfies that — `add -A` never stages the secrets,
           the hook is never invoked, and the probe passes without exercising the mechanism the
           epic names (*"as a hook, not as noticing"*). It would still pass if the hook were
           deleted. Driving the hook needs `git add -f`, and member 2 should say so; the hook
           evidence above is from that stronger probe, not from the Check as written.

### A58 — No retained guard's enforcement point was relocated to a mechanism a fresh install does not have
Covers:    epic "E3-THIN" (§ Explicitly retained — "secret staging refusal (as a hook, not as
           prose)") · epic "E2-LAND" (unit D1, "secrets moved from prose to `.gitignore` + hook")
           · `docs/EPICS.md § E5.5` ("a rule moved somewhere nobody loads has been deleted, not
           relocated")
Method:    read-back — install the project into a fixture with its own installer and read what
           the installer actually put there
Check:     Enumerate every place a thinned file replaces a *stated rule* with a *pointer to a
           mechanism* — a hook, an exit code, a `.gitignore` pattern, a named script. For each,
           run `bash setup.sh` against a throwaway `git init` fixture and require the named
           mechanism to be **present and executable there**. The current enumeration is three:
           `skills/gacp/SKILL.md § Constraints` → "a pre-commit hook"; the same line → `.gitignore`;
           `docs/EPICS.md § E2-LAND` D3 → `_shared/worktree-context.sh` for the peer count.
           **The predicate is the mechanism's existence at the pointed-to location, not the
           pointer's existence.** A check that greps the prose for the word `hook` passes a repo
           with no hook, which is this criterion's whole subject.
Evidence:  `ls -l` of the fixture's resolved hooks directory, plus the hook's own refusal driven
           once (A57 member 1 is the template); `grep` of the *installed* `.gitignore` for a
           credential pattern; and, for each named script, `test -x` on the path the citation
           gives. A citation resolving to nothing is a defect **of the citing file**, reported
           as such.
Red-proof: **measured red at HEAD, 2026-10-03, on two of the three.** (a) `setup.sh` installs
           exactly one hook — a `commit-msg` shim; `_shared/git-hooks/` contains `commit-msg`
           and `test-commit-msg.sh` and no pre-commit anything — and this repo's own
           `.gitignore` contains no `.env`, no `*.pem`, no `*_key` and no `credentials`
           pattern. So the relocation D1 claims has no destination. (b)
           `_shared/worktree-context.sh` does not exist: it was deleted in `5a27043`
           (2026-09-29) and is still cited by `docs/EPICS.md` at five places and by
           `docs/ACCEPTANCE.md:138`. The criterion goes green when every pointer resolves; it
           cannot be satisfied by editing the prose to stop pointing, because the guard would
           then be in neither place and A57 catches that.
           **Caution recorded because it cost real state.** `setup.sh` has machine-wide side
           effects — invoked from a fixture while probing this, it repointed
           `~/.claude/skills` at the invoking worktree. Run it with `HOME` redirected to the
           fixture, or restore the symlink afterwards with `unlink` (never `rm`, per the
           project rule). Whoever grades this must read `setup.sh` before running it.
Ran-on:    **as declared — read-back, 2026-10-11, macOS (Darwin 25.5.0), against the tree at
           `f3dcd6f`.** The run the earlier PENDING said a verdict required was performed, and
           the earlier DIVERGE was re-driven: a `git archive` export unpacked into a throwaway
           directory, `HOME` redirected into a fixture under it, `setup.sh` run with **no args**
           and the CWD a throwaway `git init`. The Red-proof's caution was obeyed rather than
           rediscovered — `setup.sh` has machine-wide side effects and must be read before
           running. The reading at `d5d49ea`, where this criterion went DIVERGE, stands below
           as history.
Source:    **Independent** — decided by the filesystem the installer wrote, not by any file
           under review. Executed by an agent other than the author of this criterion.
Verdict:   **PASS — 2026-10-11, read-back. All three pointers resolve.** Was DIVERGE at
           `d5d49ea`; the defect that made it red is fixed, and the fix is recorded because the
           same mechanism was the subject both times.
           **Pointer 1 — the pre-commit hook.** The installer printed **both** guards installed,
           both landed `-rwxr-xr-x` in the fixture, and **the shim now resolves against the
           library rather than the committing repo** — the installed hook iterates
           `for h in "<export>/_shared/git-hooks/pre-commit" "$HOME/.claude/skills/…"`. That is
           the exact failure the `d5d49ea` verdict recorded: the shim then resolved to
           `$(git rev-parse --show-toplevel)/_shared/git-hooks/<name>`, a path that exists in no
           repo but this library, so it failed closed and **refused every commit, including a
           clean one**. Driven, not read: `git add -f` of an AWS-shaped `.env` → **exit 1**.
           **Controls: a clean commit now exits 0** — the old shim bricked it, so this is the
           specific regression the prior verdict routed to `/coder`, and it is gone — and
           `.env.example` exits 0.
           **Pointer 2 — `.gitignore`.** `setup.sh <newproj>` wrote **20 credential entries**
           into the fresh project's `.gitignore`, and `git add -A` staged **neither** `.env`
           nor `key.pem`. This was the second half of the `d5d49ea` DIVERGE: the library's own
           `.gitignore` carried the patterns and the scaffolded one did not, so a new project
           got the pointer without the destination.
           **Pointer 3 — `_shared/worktree-context.sh` — is still absent, and this criterion
           passes on relocation rather than restoration.** All six `docs/EPICS.md` citations now
           name `git worktree list`, which exists and does the work. That is a rule moved to
           somewhere that loads — `baseline § A Rule Moved Somewhere Nobody Loads Has Been
           Deleted, Not Relocated` — which is what this criterion asks for.
           **What this PASS does not prove.** The three pointers at this criterion's current
           enumeration resolve at `f3dcd6f` under a no-arg install with `HOME` redirected. It
           says nothing about a pointer a later edit adds, and it inherits the criterion's own
           standing limit: a citation resolving to nothing is a defect of the *citing* file,
           which this route does not decide.
           **The `d5d49ea` DIVERGE stands below, kept in full**, because it is the red that
           makes this green mean something — at that commit the shim printed success and bricked
           the commit path, which is `baseline § A Mechanism That Reports Success and Does
           Nothing` with the sign flipped.
           **DIVERGE — 2026-10-03, read-back at `d5d49ea`, superseded by the PASS above.**
           **Pointer 3 — `_shared/worktree-context.sh` — resolves, by relocation rather than
           restoration.** The script is still absent at `d5d49ea` (and was already absent at
           `de96c4e`), but `docs/EPICS.md`'s six citations have been corrected: all the
           present-tense ones now name `git worktree list`, which exists and does the work, and
           the rest read as dated history. Nothing relies on the missing file. That is a rule
           moved to somewhere that loads, which is what this criterion asks for.
           **Pointer 2 — `.gitignore` — resolves in this repo, and not in a scaffolded one.**
           This repo's own `.gitignore` carries `.env`, `.env.*`, `*.pem`, `id_rsa` and
           `credentials.json` with `!.env.example` allowed, and it is load-bearing: in the
           fixture `git add -A` with it copied in staged **neither** secret. But the
           `.gitignore` `setup.sh` **writes for a new project** (its `PRIVATE_IGNORES` plus the
           heredoc at the bootstrap) contains build dirs, IDE dirs, `.DS_Store` and `TOT.md` —
           and **no credential pattern at all**. A project scaffolded today gets the pointer
           without the destination.
           **Pointer 1 — "a pre-commit hook" — exists, is installed, refuses when driven, and
           still fails this criterion's predicate.** The good half first, driven not read:
           `_shared/git-hooks/pre-commit` ships, `setup.sh:249-250` installs **two** hooks
           through one `install_git_hook` shim, and in the fixture both landed executable. In
           **this live checkout** the guard is real — `git add -f` on a `.env` holding an
           AWS-shaped key was **refused, exit 1**, working tree clean afterwards. Worth
           recording how nearly that was called absent: `ls` of `$(git rev-parse --git-dir)/hooks`
           in a linked worktree shows `commit-msg` only, because git reads hooks from
           `--git-common-dir`, where **both** are installed. Driving it corrected a listing that
           would have produced a false finding.
           **The failure is the shim's resolution, and the predicate is the mechanism's existence
           at the pointed-to location.** The installed shim is
           `exec "$(git rev-parse --show-toplevel)/_shared/git-hooks/<name>"` — the **committing
           repo's** copy, not the library's. `setup.sh`'s own comment above it says the shim
           *"execs the library copy, so edits to the library are live everywhere without
           reinstalling"*; those coincide only inside this library's repo. Run against the
           throwaway fixture this criterion's `Check` prescribes, `setup.sh` printed
           **`pre-commit guard installed`** and **`commit-msg guard installed`**, and the
           installed hook then resolved to a path that does not exist there:
           `.git/hooks/pre-commit: line 2: .../a58/repo/_shared/git-hooks/pre-commit: No such
           file or directory`. It fails **closed**, so no secret got through — but it refuses
           **every** commit, including the fixture's clean seed commit (exit 1). So on the
           criterion as written — *"require the named mechanism to be present and executable
           there"* — the mechanism is not present at the pointed-to location, and the installer
           reports success anyway. That is `baseline § A Mechanism That Reports Success and Does
           Nothing` with the sign flipped: it reports success and does something worse.
           **Scope stated plainly, because it decides the severity.** `setup.sh` is a no-arg
           verb documented as runnable anywhere (*"With no args: Verify/fix ~/.claude/skills
           link"*), and the hook installs run at lines 249-250 **before** the `cd "$PROJECT_PATH"`
           at line 277 — so the project-bootstrap path never installs a hook into the new
           project either. Inside this library the guard is sound and demonstrably refuses;
           outside it, a user who runs the no-arg verb from any other git repo gets two hooks
           that brick that repo's commit path. **Routed to `/coder` with the delta:** resolve
           the shim against the library (the script already knows `SCRIPT_DIR`), or refuse to
           install when the target repo is not the library, rather than installing a shim whose
           target cannot exist. Re-judge on return.

### A59 — The ceremony reduction is only counted with the guard roster green at the same commit
Covers:    epic "E3-THIN" (§ Intent, § Why-chain first bullet — "20,410 words are loaded, in
           part, on every git operation") · the four latency axes of M-agent-git
Method:    instrument — a word count over an enumerated file set, reported with its regime and
           paired with A57's result at the identical commit
Check:     At the commit under grading, run
           `wc -w skills/gacp/SKILL.md skills/gacp/primary.md skills/gacp/worktree.md skills/sync/SKILL.md skills/sync/reachable.md
           skills/sync/isolated.md skills/sync/isolated-fallback.md skills/gb/SKILL.md skills/reap/SKILL.md skills/park/SKILL.md
           skills/b/SKILL.md skills/claim/SKILL.md _shared/durability-ladder.md`
           and record the total. The criterion is satisfied only when **both** hold: the total is
           at or below the target, **and** A57 reads PASS on that same commit. A reduction taken
           with A57 red or unrun is **not** a reduction — it is an unpriced deletion, and this
           pairing is the whole reason the criterion exists.
           **No target may be set without a floor, and a target below the floor is a defect of
           the target. Amended 2026-10-03 against `docs/EPICS.md § E3-THIN` as re-derived in
           `4e5f78c`.** This replaces the original *"Target: 17,000 words, an assumption flagged
           for veto"*, and the amendment exists because that assumption was unfalsifiable in the
           one way that mattered: **nothing in this criterion tested whether its own target was
           reachable**, so the criterion could only ever report DIVERGE, and it could not tell a
           pass that under-delivered from a target that was never achievable. Two different
           failures reading identically is the defect.
           **So the criterion now carries three predicates, not two.** It is satisfied only when
           **(i)** the total is at or below the target, **(ii)** `A57` reads PASS at that same
           commit — the original pairing, unchanged, and still the reason this criterion exists —
           and **(iii)** the target is at or above the stated floor. A reduction taken with `A57`
           red or unrun remains an unpriced deletion. A target below the floor is now reported as
           a **finding against the target**, routed to `/pm`, and explicitly **not** as a
           shortfall of the pass.
           **The floor is what the cluster costs when nothing is left but guard, behaviour and
           why**, and it is derived from measurement, never chosen: the measured total, minus the
           prose that is demonstrably none of those three, plus the duplication the gate
           *mandates*. **Floor at `d5d49ea`: ≈ 22,300 words.** Derived as 22,596 measured minus
           the ~240–280 words of provenance and superseded rationale tallied in the verdict
           below — the only material found that is none of the three, and reachable only by
           shaving sentences out of paragraphs that also carry a why. **Both 17,000 and 20,410
           sit below that floor**, so neither was reachable by compression, and `4e5f78c`
           retracts the substitution of the second for the first.
           **The floor is re-derived, never inherited — the same rule this criterion already
           applies to the target.** It moves when the gate's mandate changes (`T-DISPOSABLE-VERB`
           lowers it by letting one verb carry the verdict instead of four files) or when a
           structural change removes required duplication. A later reader re-measures. **Quoting
           ≈22,300 at a commit where the mandate has changed is the same error as inheriting
           20,410**, which is the error this criterion was written to prevent and that its own
           grader then made.
           **Two figures that must not be quoted as the target.** The epic's "~3,700 words" is
           **retracted in the epic's own text** — it assumed deleting the landing sweep, which is
           a guard. And the milestone's "20,410 words" is a 2026-09-27 measurement of a
           differently-enumerated set; the file list above is the one this criterion means, and a
           later reader must re-measure rather than inherit either number.
Evidence:  the `wc -w` total at the graded commit, beside the same command's total at `be4bd50`,
           beside A57's verdict line for that commit. All three in one place, because the pairing
           is the claim.
Red-proof: a commit that deletes `_shared/landing-sweep.sh`'s caller would move the word count
           the right way and turn A57 member 5 red, and this criterion reports DIVERGE on the
           pair rather than PASS on the number. The inverse red is equally available: a pass that
           only reorganises prose leaves the total flat and reports DIVERGE on the number with
           A57 green.
Ran-on:    **as declared — instrument, `f3dcd6f`, macOS (Darwin 25.5.0).** `wc -w` over the 13
           enumerated files, run from a `git archive f3dcd6f` export rather than from any working
           tree, by an agent other than the author of this criterion. **The measurement carries
           its regime, because the target moved under it:** the target and floor in force are
           the ones in `docs/EPICS.md § E3-THIN` under **TARGET SET 2026-10-11** — **≤ 26,900
           words**, floor re-derived the same day at ≈26,900 from 27,106 measured − 213
           deductible + 15 mandated-but-absent = 26,908. **None of the retracted figures
           (17,000 / 20,410 / ≈22,300) is the target, and none is quoted here as one** — this
           criterion's own `Check` forbids inheriting them, and the ≈22,300 floor describes a
           product that has since grown 4,510 words. The three earlier readings below stay as
           history and as the record of the numbers that were wrong.
Source:    **Independent** — `wc -w` over tracked files at a named commit, re-runnable by
           anyone, and the mandate check read from `check_refs.py`'s own history and
           per-emitter counts at two commits.
Verdict:   **PASS — 2026-10-11, instrument at `f3dcd6f`. All three predicates hold. Zero
           headroom on (i), and (ii) is the pairing this criterion exists for.** Was DIVERGE
           for want of a target: predicate (i) had nothing to compare against because every
           figure then in play is retracted.
           **(i) the number — PASS at the target, with no margin.** `wc -w` over the 13 files
           this criterion enumerates, from the export: **26,900**. Target **≤ 26,900**. It is
           met exactly, so **any addition to any of the 13 files breaks predicate (i)** — there
           is no slack a later edit can spend. The reading is a word count over a named file
           set at a named commit; the file set is the one this criterion's `Check` lists, not a
           re-enumeration.
           **(ii) the pairing — PASS, and this is what the criterion is for.** **A57 reads PASS
           at the same commit, `f3dcd6f`, all five roster members driven.** The recorded A57
           verdict named `d5d49ea` — **235 commits back** — so before this run the pairing
           rested on nothing: the count and the roster were read at different commits and a
           number cannot certify a guard set it was not measured beside. The run supplied the
           pairing at one commit, which is the whole content of predicate (ii).
           **(iii) target ≥ floor — PASS, and the mandate has not moved.** The floor's stated
           reason to move is a change in what the gate *mandates*, and three independent checks
           say it has not, since the 2026-10-11 derivation: `check_refs.py` last changed at
           `9c04aa9` (2026-10-08, **before** the derivation) and reports identical counts at
           `8947b94` and `f3dcd6f`; per-emitter mandated-duplication counts are identical at
           both commits; and `T-DISPOSABLE-VERB` closed 2026-10-10, **before** the derivation,
           and is itself recorded as lowering the floor by approximately nothing. So ≈26,900
           still stands as the floor, and **the target (26,900) is at it**, which satisfies
           (iii) exactly rather than comfortably.
           **What this PASS does not prove, and the reader should not take from it.** It is a
           count, not a thinning result: nothing here says the ceremony is gone, only that
           the cluster is at or below the number set for it. And the floor is **re-derived at
           whatever commit closes the epic, never inherited from this one** — quoting 26,900 at
           a commit where the mandate or the product has moved is the same error as inheriting
           20,410, which is the error this criterion was written to prevent.
           **DIVERGE — 2026-10-03 at `d5d49ea`, superseded by the PASS above. Kept in full**,
           including the three readings it took to establish that none of them was ever a
           measurement of the pass. It was graded with the same instrument from a
           `git archive` export, at three readings of the identical file set:
           | commit | words | what it is |
           |---|---|---|
           | `be4bd50` | **23,151** | when this criterion was authored |
           | `de96c4e` | **24,694** | immediately **pre-pass** — the cluster grew 1,543 words first |
           | `d5d49ea` | **22,596** | **post-pass**, the commit under grading |
           A57 read **PASS at `d5d49ea`** — the same commit, driven, all five roster members.
           The pairing this criterion exists to enforce was satisfiable there; the number was not.
           **DIVERGE — 2026-10-03, instrument at `d5d49ea` with A57 green at the same commit.
           Re-graded against the floor the same day; still DIVERGE, and the gap was decomposed
           rather than merely large.**
           **Predicate (ii) — the pairing, which is what this criterion is for — PASSES.** `A57`
           reads PASS at `d5d49ea`, all five roster members driven, and both `gacp` tripwires
           fire when re-performed. **Nothing was bought by deleting a guard.** That is the
           substantive result and it should not be lost behind the number.
           **Predicate (i) — the number — fails, by ~296 words against a floor of ≈22,300.**
           22,596 measured. The pass delivered a real reduction — **2,098 words, 8.5%** from its
           own starting point at `de96c4e`, which had itself grown 1,543 words above the figure
           this criterion was authored against.
           **The remaining gap decomposes, and the two halves are not the same kind of work.**
           **~240–280 words are editorial and genuinely available** — the provenance tallied
           below — but every one costs a sentence shaved out of a paragraph that also carries a
           why, which is the edit most likely to take the why with it. **The rest is structural
           and currently unbuilt:** `T-DISPOSABLE-VERB`, which lets the gate hold one verb
           instead of four files and lowers the floor itself. So the honest reading is **not**
           "the pass under-delivered by 296 words" — it is *the editorial pass is finished to
           within its own measurement error, and the next reduction is a build, not a rewrite.*
           **Predicate (iii) — the target is at or above the floor — now passes, and did not
           when this was first graded.** Both numbers in play that morning were below the floor:
           **17,000** (written here) and **20,410** (substituted for it during grading, the one
           figure this `Check` names as forbidden). Against 17,000 the gap read 5,596; against
           20,410 it read 2,186; **neither was reachable by compression**, so both readings
           measured the target rather than the pass. `4e5f78c` retracts the substitution, states
           the error rather than quietly fixing it, and re-derives the target from this
           criterion's own measurement. **That is the finding this criterion was missing a way
           to produce**, and predicate (iii) now produces it: a target below the floor is a
           defect of the target.
           **What a reader should take from the three readings — 5,596, 2,186, 296 — is that
           none of them was ever a measurement of the pass.** All three measure a target against
           one unchanged cluster of 22,596 words. The number moved by a factor of nineteen while
           the product stood still. That is the argument for predicate (iii) in one line, and it
           is why the floor is part of the criterion now rather than a note beside it.
           **The remaining words are substantially not available by compression, and that is a
           finding about the target rather than about the pass.** Tested directly rather than
           taken on the implementer's word: the cluster's cross-file duplication is already
           exhausted — a 9-gram shingle scan over all 13 files finds **88 shared shingles**, and
           nearly every one is either the three canonical verdict forms the checker *mandates*
           in each emitter or a short cross-reference. The cluster's own standard — *"the three
           cite it rather than restate it, because three copies of a rule is three rules"* — has
           already been applied. **I could not find 500 words that are none of guard, behaviour
           or why.** The best honest tally is **~240–280 words** of provenance and superseded
           rationale, all of it in `_shared/durability-ladder.md`: the post-mortem of the
           checker's old `VERDICT_EMITTERS` value (~51 words, carried verbatim in
           `check_refs.py`'s own comments, so it has a home); the **retracted** *"keeping the
           branch list readable"* justification for the `wip/` prefix (~48); *"this strengthens
           the original rule rather than relaxing it"*, an argument about an amendment to this
           file (~40); the three-drifted-implementations note for a bug fixed in `f856178` (~50);
           and the quoted two-line checker output under *"reports exactly 2 problems"* (~60).
           Every one of those is reached by shaving sentences out of a paragraph that also
           carries a why — not by deleting a passage — which is precisely the edit most likely
           to take a why with it. **So the implementer's recommendation to DIVERGE on the number
           is correct, and its reasoning holds at the margin.** What it understates is that a
           5,596-word gap is not a margin: 13 files of near-duplication-free guard prose cannot
           reach 17,000 by compression, so the target was never approachable that way.
           **The tripwire that makes this verdict mean something was fired, not relayed.** The
           implementer reports judging two passages in `skills/gacp/SKILL.md` to be ceremony and being
           caught by `check_refs.py` both times. Both deletions were **re-performed here**, each
           in its own copy of the `d5d49ea` export, and the gate fires on both:
           · deleting the three-verdict-forms code block takes `verdict wording consistent`
           from **2 problems to 3**, and the new row is `skills/gacp/SKILL.md: owes the verdict but
           does not state ['is now disposable', 'NOT yet disposable']` — it names the file and
           the two forms the deletion removed, and `disposability UNKNOWN` survives at the
           file's line 53, which is why only two are listed.
           · deleting the what-survives-worktree-deletion table takes `disposability claims
           scoped` from **0 problems to 1**: `skills/gacp/SKILL.md: claims a worktree is disposable but
           does not name what the claim excludes — missing stash, submodule`. `gitignore`
           survives elsewhere in the file, so again the checker names exactly what went.
           **Read against the checker as written, the structural claim is half right.**
           `check_verdict_wording` does hold all three forms against four named emitters
           (`skills/sync/SKILL.md`, `skills/gacp/SKILL.md`, `_shared/land-from-worktree.sh`, `skills/park/SKILL.md`)
           and `check_disposability` has, in its own comment, **no citation escape hatch** —
           *"if your file makes the claim, your file names the exclusions"* — so the duplication
           is genuinely mandated and `T-DISPOSABLE-VERB` is the right place to end it.
           But the mandated **floor** is ~10 words per emitter plus three exclusion words, not
           ~250: the checker requires the phrases, and its comment says so outright — *"this
           only requires the three words, not the reasoning, so the one-home principle survives
           intact."* The ~250 words is the prose written around that floor, which is a choice.
           That does not change the verdict, and the two passages reverted were correctly
           reverted; it means the duplication argument accounts for far less of the 5,596 than
           it appears to.
           **The prohibition property holds, checked by a different method than the
           implementer's.** The question graded is not its arithmetic — its script and
           inventories are in its own scratchpad — but the property: *did any prohibition,
           behaviour or why leave the cluster?* Method: extract every prohibition-bearing
           sentence from the 13 files at `de96c4e` and at `d5d49ea` (`never` · `do not` ·
           `must not` · `may not` · `refuses` · `forbidden` · `not granted` · `cannot`), key
           each on its content words so a rewording still matches, and for every key present
           before and absent after, test whether its most distinctive words reappear **anywhere**
           in the post-pass cluster. 253 such sentences before, 246 after. The residue was then
           read by hand, because the keying is noisy by construction — a rewrite changes the key.
           **Every prohibition and every behaviour traced survives**, several of them stronger:
           `/gacp` never deleting the worktree you stand in; `/park` never deleting anything;
           *"the name is never a reason"*; blocked-is-report-never-touch; never force-pushing a
           branch another seat based work on; one-worker-one-worktree; never making a claiming
           path depend on an optional tool; the ambiguous-ancestry stop; the no-paste-a-command
           handback; *"take those commands from the project, never from a template"*; and the
           ladder's *"anything other than 2 means something new has drifted"*. Two apparent
           losses were false positives of my own pattern and resolved on reading: reap's
           do-not-re-derive rule is at **three** places at `d5d49ea`, not none, and claim's
           overlap rule survives at two.
           **Exactly one clause is deleted outright, and it is a why with a home.** *"a rule that
           only says 'please don't' is not a check"* (`skills/claim/SKILL.md`, the `board-overlap.sh`
           passage) appears nowhere in the cluster at `d5d49ea`. Its principle is
           `skills/baseline/SKILL.md § A Guard You Cannot Demonstrate Failing Is Not a Guard`, which is
           present — so this is a why compressed out of a leaf that the cluster's own one-home
           rule assigns to baseline, not a why destroyed. **That matches the implementer's count
           of one, reached independently.**
           **The four stale mechanisms it reports correcting were each verified, and one needs
           its description changed.** The dead `forge/SKILL.md` citation is **gone** and `forge/`
           does not exist, so nothing dangles. `/gb` routes to `/reap` throughout with no
           `/gacp reap` modifier anywhere. `skills/sync/SKILL.md § Permissions` is **correctly scoped
           now**: it forbids resolving a conflict *in the target's checkout* and points at § 5,
           which agrees with § 4, § 148 and § Constraints — the contradiction with the three
           sections requiring resolution **here** is resolved, and the Constraints entry records
           why with the `A67` DIVERGE that caused it. **The TTL correction is not half-landed,
           as it first appeared.** `skills/claim/SKILL.md` had all three stale figures fixed in
           `94f7c11` (an `Env:` line reading 1800, a *"default 30 min"*, and a Constraint), and
           `skills/claim/claim.sh:77` is `:-300`. But `skills/claim/claim.sh:57`'s **own header comment still
           reads `(default 1800)`** at `d5d49ea` **and at HEAD** — so a reader of the script
           still meets the wrong number. That is **outside the pass's partition**, it is
           **recorded with an owner** (`0523a66` queued `T-CLAIM-TTL-COMMENT` and says in terms
           that the pass *"correctly did not reach outside its partition for claim.sh"*), and
           `skills/claim/test-claim-ledger.sh` guards only that line 77 says 300 outside a comment — it
           cannot catch a comment asserting the opposite. Correctly scoped work with a named
           remainder, not a correction that half-landed.
           **Routing, and what closes this.** The re-derivation asked for here was done in
           `4e5f78c` and is reflected above, so nothing on the target is outstanding with
           `/pm`. **What remains is `T-DISPOSABLE-VERB`, and it must be sequenced before any
           further thinning pass** — a second editorial pass over this cluster finds load, which
           is what this one found. Re-judge after the verb lands: it lowers the floor and the
           measurement has to be retaken at that commit, never inherited from this one.
           **The amendment that made this gradeable was written after the grade it would have
           changed, and that order is deliberate.** Predicate (iii) is added because this
           criterion failed to catch its own grader substituting a forbidden figure — the bar
           went up in response to a miss, not to make a result come out differently, and the
           verdict is DIVERGE before and after. A criterion lowered to let a pass through is the
           thing this file may never do; a criterion raised because it let something through is
           the thing it is for.

### A60 — A thinning pass does not lower any existing criterion's method rung without saying so in the same commit
Covers:    epic "E3-THIN" (§ Why-chain, "does this protect data, or does it protect a reader?")
           · `skills/qa/SKILL.md § The method ladder` · the `A6` precedent in commit `5a27043`
Method:    inspection — a two-point diff of this file's own `Method:` lines across the pass,
           read against the pass's commit messages
Check:     Take the rung inventory before the pass and after it:
           `grep -h '^Method:' docs/ACCEPTANCE.md | sed 's/Method: *//' | awk '{print $1}' |
           sort | uniq -c | sort -rn`
           and the per-criterion list behind it. For every `A#` whose rung moved **down** the
           ladder (`journey` → `gesture` → `read-back` → `instrument` → `coded` → `inspection`),
           the pass's own commit message must name that criterion and the loss. A rung that
           dropped silently fails this criterion **even when the deletion was correct** — the
           defect being caught is the silence, not the deletion.
           **The near-miss that must not pass:** the aggregate counts can be unchanged while a
           specific criterion fell, if a different one rose in the same pass. So the predicate is
           **per-`A#`**, not the histogram. An aggregate-only check is satisfied by the exact
           trade this criterion exists to surface.
Evidence:  the two inventories, the per-`A#` delta, and `git log` for the pass's range showing
           each downgrade named. `5a27043` is the worked example of the *passing* behaviour: it
           deleted `_shared/worktree-context.sh`, which cost `A6` its executable script, and its
           own message says so — *"A6 is now inspection and says so — an executable criterion
           downgraded to a documentation check is a real loss, and hiding it would be worse than
           the loss."* That commit passes. A commit doing the same thing silently does not.
Red-proof: the red is constructible and cheap: delete any script named in an `executable` or
           `read-back` criterion's `Check` line, amend that criterion to `inspection`, and commit
           with a message that does not mention it. This criterion reports DIVERGE. It would also
           have reported DIVERGE on `5a27043` had that message been one line shorter.
Ran-on:    **as declared — inspection, `de96c4e..d5d49ea`, macOS (Darwin 25.5.0).** Both
           inventories taken per-`A#`, not as a histogram: `git show <sha>:docs/ACCEPTANCE.md`
           piped through an `awk` that pairs each `### A#` heading with the `Method:` line
           following it, then `diff`ed. 68 criteria each side, 68 `Method:` lines each side,
           **delta empty**. The earlier histogram's trailing-comma buckets were the one-token
           `awk`'s artifact and are gone from this method; the per-`A#` pairing is what the
           near-miss clause requires.
Source:    **Independent** — both inventories come from this file at two named commits; the
           disclosure half is decided by `git log`, which the pass's author cannot retro-edit
           without rewriting published history.
Verdict:   **PASS — 2026-10-03, inspection across `de96c4e..d5d49ea`.** No rung moved, and
           the pass had nothing to disclose. Graded on **both** paths a rung can fall, because
           the Method lines alone would have missed the precedent this criterion cites:
           (i) **the declared rung** — `docs/ACCEPTANCE.md` is **not in the pass's diff at all**
           (`git diff --name-only de96c4e..d5d49ea -- docs/ACCEPTANCE.md` is empty), so no
           `Method:` line could have moved; the per-`A#` diff confirms it independently.
           (ii) **the de facto rung** — a pass can lower a rung without touching this file by
           deleting the script a `Check` names, which is exactly how `5a27043` cost `A6` its
           executable. `git diff --diff-filter=D de96c4e..d5d49ea` is **empty**: the pass
           deleted no file. It *added* two suites (`_shared/test-worker-conflict-guard.sh`,
           `skills/park/scripts/test-park-submodule.sh`), so the executable surface grew.
           **Five cited script paths resolve nowhere at `d5d49ea`** — `_shared/worktree-context.sh`,
           `_shared/amux.sh`, `_shared/board-overlap.sh`, `_shared/test-amux.sh`,
           `scratch/ptyrun.py` — and all five were **already absent at `de96c4e`**, checked with
           `git cat-file -e` on both commits. Pre-existing citation debt, not this pass's loss,
           and recorded here so a later reader does not re-attribute it to E3-THIN.

### A61 — The disposability verdict is answerable from the exit status alone, and the success path prints nothing a skimmer reads as a yes
Covers:    epic "E3-THIN" (unit D6, done 2026-09-28 — "the disposability verdict moved from prose
           to an exit code") · `_shared/durability-ladder.md § The contract` · `skills/gacp/SKILL.md §
           Closing the receipt`
Method:    read-back — drive the real verb against three fixture states and read the exit status,
           then read stdout separately to confirm it does not answer the same question
Check:     Three fixtures: (a) a worktree whose branch has landed and whose tree is clean;
           (b) one holding an unlanded commit; (c) one holding a submodule. Run the verb that
           produces the verdict and capture exit status and stdout separately. Required: three
           **distinct** exit codes — `0` disposable, non-zero NOT, a *different* non-zero
           UNKNOWN; and on (a), stdout contains **no** disposability word at all.
           **Why the second half is the real test, in the epic's own words.** D6's justification
           is that *"a caller that forgets to check gets no answer at all, where a caller that
           skimmed a printed `disposable` got a wrong one, and a line can be echoed by a path
           that never ran the check."* A verb that emits the exit code *and* keeps printing
           `disposable` on success satisfies "the verdict moved to an exit code" and defeats the
           reason it moved. So the success path's silence is required, not incidental.
           **The near-miss:** codes `0` / `1` / `1` would pass a check asking "is the verdict in
           the exit code?" while making NOT and UNKNOWN indistinguishable — which is the
           distinction the ladder says is the whole point (`skills/gacp/SKILL.md`: *"Three answers, not
           two"*). Distinctness is asserted pairwise, not by counting non-zeros.
Evidence:  the three exit integers, captured by `$?` in a shell that ran nothing in between; and
           the stdout of (a) with `grep -ci 'disposab'` required to be `0`. The failure and
           UNKNOWN paths **must** print prose — the criterion is about the success path only, and
           a verb silent on all three would be a different defect.
Red-proof: an `echo "worktree <dir> is now disposable"` added to the success path turns this red
           while leaving every exit code correct, which is exactly the regression D6's reasoning
           predicts and the only reason the stdout half is in the Check.
Ran-on:    **as declared — read-back, `f3dcd6f`, macOS (Darwin 25.5.0).** The real verb driven
           against three fixture states, each driven separately, exit captured by `$?` in a shell
           that ran nothing in between. **`Ran-on` now names the rung the evidence was gathered
           on, because the verdict is no longer PENDING** — under this criterion's own rule a
           PENDING block is exempt from the rung check, and a PASS is not.
           **The subject was searched for, and found absent, on 2026-10-03 at `be4bd50`; that
           search stands below as history**, because it is what the PASS below is measured
           against. At `be4bd50` the verdict was computed and the exit code was not.
           The contract is fully specified —
           `_shared/durability-ladder.md § The contract` gives the table: `0` prints
           **nothing**, non-zero prints the verdict, a *distinct* non-zero for UNKNOWN.
           `grep -rl 'disposab' --include='*.sh' --include='*.py' .` names **13 files**, and one
           of them computes the triple for real: `skills/park/scripts/park.sh:400-412` distinguishes
           `NOT yet disposable`, `disposability UNKNOWN (could not count refs)`,
           `disposability UNKNOWN (submodules present; …)` and `worktree disposable`, each with
           its own reason. **It emits them as printed prose.** `park.sh`'s only `exit`
           statements are `1` for a failed `mktemp` and a subshell `0` for a non-repo path, so
           no exit status carries the verdict — and on the success path it prints
           `worktree disposable`, which is precisely the line the ladder's table says must print
           **nothing**. `_shared/land-from-worktree.sh`'s codes `0`–`4` are **landing** outcomes,
           not disposability verdicts, and `skills/sync/isolated.md`'s own table says of `0`: *"two
           outcomes share this code"* — a collapse the ladder forbids for the triple.
           `skills/gacp/SKILL.md § Closing the receipt` and `skills/sync/SKILL.md § 7` still print all three
           verdict strings as the contract and say the verdict "rides the exit code" without
           naming a code or a command. The only tooling in the area,
           `skills/skill-manager/scripts/check_refs.py`, polices the **sentence** D6 was supposed to
           replace — it requires any file claiming disposability to name what the claim covers.
           **So this criterion is BLOCKED on a missing surface, not merely unrun**: D6 reads
           "the disposability verdict moved from prose to an exit code" and the move did not
           happen. The first act of a grading pass is to route it — `/architect` to design the
           emitter, `/coder` to build it (`skills/qa/SKILL.md § Filling Gaps`). It is recorded as
           PENDING rather than BLOCKED because a BLOCKED verdict belongs to a grading pass and
           carries a debt-ledger row, which is not this pass's to write.
           **An earlier draft of this line said the grep found one file. It found thirteen.**
           Corrected rather than quietly amended, because a criterion that miscounts its own
           population is the defect `check-acceptance.sh`'s calibration fixtures exist for.
Source:    **Independent** — the exit statuses were read from real processes, and the run was
           executed by an agent other than the author of this criterion. This **replaces the
           placeholder `Source:` line** that stood at PENDING, which said the label was "to be
           stated at grading" and that only the SelfReported reading was then available; that
           is now the opposite of the case.
Verdict:   **PASS — 2026-10-11, read-back at `f3dcd6f`. The subject exists and all three
           verdicts are distinct.** Was PENDING because its subject did not exist:
           `_shared/disposable.sh` is now the verb that computes the triple, and
           `_shared/durability-ladder.md § The contract` is implemented rather than specified.
           Three fixtures driven, exit captured by `$?` with **nothing between the verb and the
           capture**, exactly as `Evidence` requires:
           | fixture | state | exit | stdout |
           |---|---|---|---|
           | (a) landed, clean tree | disposable | **0** | **silent** — `grep -ci 'disposab'` = **0** |
           | (b) unlanded commit | NOT | **10** | `NOT yet disposable` |
           | (c) submodule | UNKNOWN | **11** | `disposability UNKNOWN` |
           **Distinctness is pairwise, not by counting non-zeros — 0 / 10 / 11 are three
           different integers, so the near-miss this criterion names (`0` / `1` / `1`, which
           would pass "is the verdict in the exit code?" while making NOT and UNKNOWN
           indistinguishable) does not obtain.** The failure and UNKNOWN paths **do** print
           prose, which this criterion requires; a verb silent on all three would be a
           different defect, and it is not what was measured.
           **Control, and the reason the silence is a gate rather than an absence.**
           `--explain` on the same fixture prints the line and **still exits 0**. So the success
           path's quietness is produced by the verdict having been reached, not by the verb
           having failed to run — without this, "stdout says nothing" would be equally
           consistent with a verb that does nothing.
           Codes **12** and **1** also fire correctly, on the primary checkout and on the
           control path respectively.
           **What this PASS does not prove.** It says the triple is answerable from the exit
           status at this commit and that the success path is silent. It does not audit which
           callers *check* the status — a verb nobody reads is a different defect, and the
           ladder's own "three answers, not two" is a property of the emitters this criterion
           drove.
           **PENDING — 2026-10-03, superseded by the PASS above. Kept because the search that
           produced it is the reason the criterion is gradeable at all** — it is what routed the
           missing emitter, and its finding about the population is why this file did not
           settle for one `grep` hit.

### A62 — The D7 thin-out removes the classification from the default path and leaves the sweep that protects unlanded work
Covers:    epic "E3-THIN" (unit D7, "part done 2026-09-28; the `/gb` and `/clean` reporting
           thin-out is **still open**" — and its Refinement found 2026-09-28)
Method:    read-back — the default and full paths both driven, and the sweep's behaviour read
           from a fixture rather than from either report
Check:     Two halves, and they are one property — *the reporting shrank and the sweep did not*:
           (a) `/gb`'s default path emits the literal words `not measured` in the verdict column
           and does **not** invoke `_shared/worktree-reap.sh`; `/gb full` invokes it with
           `--porcelain` and relays `<repo>⇥<verdict>⇥<branch>⇥<code>⇥<reason>` unchanged.
           Required: the default path's wall-clock stays at the measured order (`0.03s`, not
           minutes) and no classification appears in it.
           **(a2) — added 2026-10-03 from this criterion's own first drive, which found the gap.**
           **Under `/gb full`, every row the reaper declines to classify must carry a literal
           that says so, and it must not be the default path's literal.** The reaper emits a
           porcelain row only for candidate branches: it skips durable branches and the branch
           the invoking checkout is on. Measured here — 3 local branches, 3 rows in the table,
           **1** porcelain row. `skills/gb/SKILL.md` mandates *one row per local branch* **and** a
           verdict *relayed verbatim*, and for a skipped branch those two instructions have no
           intersection, so the cell is unspecified and the agent fills it from nothing. On the
           first drive it was filled with wording the agent invented on the spot and disclosed.
           Required: a literal distinguishing **declined to classify** from **did not measure** —
           naming *which* exclusion applies (durable, or the current checkout) — on every such
           row, under `full`.
           **Blank fails, and so does `not measured`, for opposite reasons.** Blank reintroduces
           precisely what `skills/gb/SKILL.md` records — *"'No branch is holding work' and 'I did not
           check' are different sentences"* — this time through `full`, which the original (a)
           did not guard because it only policed the default path. And `not measured` is **wrong
           here even though it is right there**: under `full` the expensive pass *did* run and
           deliberately passed these rows over, so `not measured` asserts something false about
           an instrument that executed. Two different reasons a cell is empty need two different
           words, which is the same distinction (a) already makes once.
           **Evidence for (a2) is the rendered `full` table beside the reaper's raw row count**,
           so a cell with no porcelain row behind it can be found and read. A drive where every
           row happens to be a candidate does not exercise this and must say so rather than
           reporting it green — the probe needs a repo holding at least one durable branch and
           one current checkout, which is any normal repo.
           (b) In a fixture with a branch holding a commit that is on no durable branch, the
           landing sweep reports that branch as stranded **before** any deletion, and `--apply`
           leaves it undeleted: `bash _shared/test-landing-sweep.sh` plus
           `bash _shared/test-worktree-reap.sh`.
           **The near-miss, and it is the one the epic warns about by name:** a pass that deletes
           the sweep *also* deletes the branch-by-branch receipt, so "the reporting is thinner"
           comes back true. (b) is what makes that answer unavailable. And the inverse near-miss:
           a `/gb` default that leaves the verdict column **blank** rather than saying
           `not measured` satisfies "no classification in the default path" while reintroducing
           the exact confusion `skills/gb/SKILL.md` records — *"'No branch is holding work' and 'I did
           not check' are different sentences."* Blank fails.
Evidence:  (a) the two invocations' stdout and their elapsed times, plus `grep -c 'not measured'`
           ≥ 1 on the default and the absence of any `code`/`reason` column in it; (b) the two
           suites' calibration lines, and `git branch --list` in the fixture after `--apply`
           showing the stranded branch still present.
Red-proof: (b) is demonstrable red by pointing the sweep's caller at a no-op; both suites fail
           loudly, and `test-landing-sweep.sh` calibrates against a seeded stranded branch
           specifically so a silent sweep cannot pass. (a) is demonstrable red by restoring the
           classification to the default path — elapsed time moves from sub-second to minutes,
           which is the measurement `skills/gb/SKILL.md § Two modes` already took.
           **(a2) needs no constructed red — it was measured red on its first drive**, before the
           clause existed, which is how the clause came to be written. Two of three rows had no
           specified literal and were filled with invented wording. The standing red is cheaper
           still: `skills/gb/SKILL.md` carries no string for a skipped row, so until it does, any drive
           of `full` in a repo with a durable branch reports (a2) red.
Ran-on:    **as declared — read-back, `f3dcd6f`, macOS (Darwin 25.5.0). Both halves driven;
           (a) is not read.** (b): the two suites run from a `git archive f3dcd6f` export,
           true exit **0** each. (a): `/gb` and `/gb full` were **driven as real invocations**
           by an agent other than the author of this criterion — loading `skills/gb/SKILL.md` and
           executing it, which is the only instrument that observes a prose verb rather than
           inspecting it. Its command list is the evidence for the non-invocation half.
           **D7's subject has partly moved and the criterion says so rather than grading a file
           that is gone.** `/clean` no longer exists — it was folded into `/reap` (E5.3,
           2026-09-28) — so "`/clean`'s branch-by-branch receipt" now means `skills/reap/SKILL.md`'s
           relay contract, and `/gb`'s half is already largely done by E5.4's trim. Reported to
           `/pm` in the `d5d49ea` reading and unchanged here.
Source:    **Independent** across all three clauses, and this **replaces the split label the
           `d5d49ea` reading carried** — (b) by fixture suites that calibrate against
           known-bad input, the elapsed time measured outside the subject, and (a)'s rendered
           table by a driven invocation by an agent who is not the author of this criterion.
           **The earlier `SelfReported` label on (a)'s table is superseded, and the limit it
           named is not thereby erased:** a prose verb's output is one agent's execution of it,
           so the literals below are an observation of this run against this file at this
           commit, not a property of the file. That is now a stated limit rather than a partial
           verdict.
Verdict:   **PASS — 2026-10-11, read-back at `f3dcd6f`. (a), (a2) and (b) all hold. Was DIVERGE
           at `d5d49ea` on (a2) alone.**
           **(a) — the reporting shrank, and it is driven rather than read.** The default path is
           **pure git plus `_shared/default-branch.sh` and `_shared/park-marker.sh`** —
           `worktree-reap.sh` is **absent** from the executed command list, so the
           non-invocation half is observed rather than assumed. Elapsed **0.314s**, the measured
           order this criterion requires (sub-second, not minutes). **All four rows read
           `not measured`** — not blank, not `unknown` — so the inverse near-miss this criterion
           names did not occur. `/gb full` invoked `_shared/worktree-reap.sh "$(git rev-parse
           --show-toplevel)" --porcelain` and relayed its rows unchanged in the five-field form.
           **(a2) — the clause that was red, now green, and green for the right reason.** A
           4-branch fixture with `main` and `staging` durable yields **2 porcelain rows for 4
           table rows**, and the two omitted cells read **`not classified (the current
           checkout)`** and **`not classified (durable)`**. Each names *which* exclusion applied,
           so neither half of the clause is satisfied by luck: they are **not blank**, which would
           reintroduce *"no branch is holding work"* and *"I did not check"* as the same cell,
           and they are **not `not measured`**, which would assert something false about an
           instrument that ran and deliberately declined them. `skills/gb/SKILL.md:63-67` mandates
           exactly this, which is what turns it from one agent's phrasing into something a
           second agent will reproduce.
           **(b) — the sweep did not shrink.** `_shared/test-landing-sweep.sh` **8 cases** and
           `_shared/test-worktree-reap.sh` **106 cases**, both green. **A stranded branch was
           named before anything deleted it and survived `--apply`** — the near-miss the epic
           warns about by name, a pass that deletes the sweep and with it the branch-by-branch
           receipt, did not happen. The reaper's case count has moved 45 → 106 since the
           `d5d49ea` reading; that is suite growth, and the two named liveness cases are among
           the passes (A57 member 3, driven at this commit).
           **What this PASS does not prove.** It says the two paths behave as specified when
           driven once, at this commit, by an agent other than the author. A prose verb's
           rendered table is one run's output; the clause that makes it reproducible is the
           literal `skills/gb/SKILL.md` now mandates, and that is what a later reader should check
           first if this ever goes red again.
           **DIVERGE — 2026-10-03 at `d5d49ea`, superseded by the PASS above. Kept in full**,
           because the way it went red is what `(a2)` exists to prevent: the reaper declined to
           classify rows, `skills/gb/SKILL.md` mandated no literal for them, and the commissioned run
           filled the empty cells with **wording it invented on the spot** — honestly disclosed,
           and still a defect, because a second agent would render them differently and blank is
           among the things it might render.
           **DIVERGE — 2026-10-03, read-back at `d5d49ea`. (a) and (b) PASS; (a2) red.**
           **The verdict changed when the criterion was widened, and that is the honest
           sequence rather than an accident.** This block read PASS on 2026-10-03 with the
           skipped-row gap filed beside it as a finding, correctly — A62 did not then require
           anything about those rows, and a criterion cannot fail on a clause it does not carry.
           `(a2)` was added the same day from that finding. With it in the `Check`, the same
           evidence reads DIVERGE: nothing about the product changed, the bar did. **Recorded
           this way deliberately** — amending a criterion and silently keeping the old PASS is
           how a widened criterion stops meaning anything, and the `Ran-on` below is unchanged
           because the observation is the same observation.
           **What is owed to close it:** `skills/gb/SKILL.md` mandates a literal for a row the reaper
           declines to classify, separating *declined* from *not measured* and naming which
           exclusion applied. Routed to `/coder`. Re-judge by one `/gb full` drive in any repo
           holding a durable branch — no fixture needed.
           **(a) — the reporting shrank, and every predicate stated *in (a)* holds.** Driven,
           not read. (a2), added after this drive, is graded separately below.
           The default path emitted the literal words **`not measured`** in **all three** verdict
           rows — not blank, not `unknown`, so the inverse near-miss this criterion names did not
           occur. It **did not invoke `_shared/worktree-reap.sh`**: the executed command list is
           pure git plus `_shared/default-branch.sh` and `_shared/park-marker.sh`, and the reaper
           is absent from it. Wall-clock **0.736s** — the measured order this criterion requires
           (sub-second, not minutes). `/gb full` invoked
           `_shared/worktree-reap.sh "$(git rev-parse --show-toplevel)" --porcelain` and relayed
           its row unchanged in the five-field form: `keep` · `recent` ·
           *"touched 0m ago — assume someone is working in it"*.
           **(b) — the sweep did not shrink.** `_shared/test-landing-sweep.sh` exit **0**,
           *"calibration passed — 8 cases, stranded work found and quiet repos left quiet"*;
           `_shared/test-worktree-reap.sh` exit **0**, *"calibration passed — 45 cases,
           known-good reaped and known-bad kept"*. Nothing was deleted by either run. The
           near-miss the epic warns about by name — a pass that deletes the sweep and so deletes
           the branch-by-branch receipt with it — did not happen.
           **Finding 1, routed to `/coder`: the cost measurement that justifies the two-mode
           split does not reproduce at the regime it names.** `skills/gb/SKILL.md § Two modes` is
           headed *"because the halves cost 4000x different"* and states *"Measured here, one
           worktree: … the reaper's `--porcelain` pass **exceeded 120s and was killed**."*
           Measured twice at `d5d49ea`, once by QA and once by the commissioned run, the literal
           `/gb full` command returns in **1s** against this repo. The minutes belong to a
           different scope: the cross-repo standing sweep `_shared/worktree-reap.sh ~/src` takes
           **63s over 235 rows**, and that is the figure the section appears to have inherited.
           So the stated ratio is ~20x at the scope `/gb full` actually runs, not 4000x. **The
           split is still justified** — 63s is real and the reaper's cost scales with worktree
           count — but a measurement attached to the wrong regime is
           `baseline § A Measurement Without Its Regime Is Not a Result`, and it survived a pass
           whose whole subject was this file. Correcting a stale figure is not thinning, which
           is why this is a finding rather than a shortfall.
           **(a2) — red, and this is the finding that became the clause.** `/gb full` leaves
           the verdict column undefined for every row the reaper declines to classify.
           `skills/gb/SKILL.md` mandates *one row per local branch* **and** a verdict *relayed
           verbatim*, and for a skipped branch those two instructions have no intersection.
           Measured here: 3 local branches, 3 rows, and the reaper emits **1** porcelain row —
           it skips `main` as durable and skips the branch this checkout is on. Confirmed
           independently by QA running the reaper directly against the same repo. The
           commissioned run filled the two empty cells with wording **it invented on the spot**
           and said so, which is the honest report and also the defect: a second agent would
           render them differently, and **blank is among the things it might render.** That is
           the exact confusion this criterion's inverse near-miss exists to forbid — *"'No branch
           is holding work' and 'I did not check' are different sentences"* — arriving through
           `full` mode, which this criterion originally guarded only on the default path. **That
           widening is now `(a2)` above, so A62 does fail on it**, and the repair is
           `skills/gb/SKILL.md`'s to make.

---

**The E2-LAND residue below covers D1, D2, D3, D4 and D8 — and that is not the list the epic
names.** `docs/EPICS.md:109` says the residue is *"criteria for D3, D4, D6, D7, D8"*. **D6 and D7
are not E2-LAND units** — they are E3-THIN's, and they are covered above as such. E2-LAND's own
Units line enumerates **D1, D2, D3, D4, D5, D8**; `A11` covers D5; so the five genuinely
uncovered units are **D1, D2, D3, D4, D8**. The count in the epic's scrub note is right and two of
its five ids are wrong. Reported to `/pm` as a finding about the epic, not corrected here — this
file does not write `docs/EPICS.md`. These criteria are written against what each unit's code and
the epic's why-chain actually do, not against the unit's one-line summary, because a criterion
derived from a summary grades the summary.

### A63 — The commit path composes its message without reading the change
Covers:    epic "E2-LAND" (unit D1, done 2026-09-28 — "`/gacp § 2–3` is one command; no diff read
           to write the message, no `git log -5` for house style") · the first of M-agent-git's
           four latency axes
Method:    inspection — the subject is prose an agent follows and there is no runnable surface;
           the procedure below is named so the answer can come back no
Check:     Enumerate every command a conforming agent executes between *work is finished* and
           *the commit exists*, reading `skills/gacp/primary.md § 0a` and `§ 1–3`, `skills/gacp/worktree.md`'s
           commit step, **and `skills/sync/SKILL.md § 2`**, which is the cluster's other writer of a
           commit. The criterion is satisfied only if that enumeration is: one
           `git status --porcelain`, then exactly one `git add -A && git commit -m …` pipeline.
           It fails if the enumeration contains any command whose **output would be read to
           compose the message** — `git diff`, `git diff --cached`, `git show`, or `git log` with
           a count argument greater than 1 — or any instruction in words to summarise the diff.
           **The near-miss in both directions, because a careless predicate fails both ways.**
           `git log -1` **is** present and **is** legitimate: `§ 0a` uses it to name the commit
           that made the invocation a no-op, which is a report about state, not a message being
           composed. A check greping for `git log` reports a defect that is not there. A check
           greping for the literal `git log -5` passes a file that says `git log -3`. So the
           predicate is read **per occurrence** — the count argument, and the purpose the leaf
           itself states for it — never set membership of a string.
           **Why `skills/sync/SKILL.md § 2` is in scope and not an extra:** D1 is a property of *the
           commit path*, and the cluster has two entrances to it. A criterion scoped to `/gacp`
           grades the file the change was made in.
Evidence:  the enumeration, written out with each command's file and line; and, for every
           occurrence of a reading command, the leaf's own stated purpose quoted beside it. The
           assertion is the enumeration itself, not a grep count — `grep -c` over a skill file is
           a population, not a judgement (`skills/qa/SKILL.md § Why the Bias Toward Real, Agent-Driven
           Testing`).
Red-proof: the pre-D1 text is the red: it instructed reading the diff and `git log -5` for house
           style, and this criterion reports DIVERGE on it. **And it reports DIVERGE on HEAD
           too** — see `Ran-on`.
Ran-on:    **as declared — inspection, `6307fd3`, macOS.** Read from the
           `git archive 6307fd3` export. Enumerated per occurrence, with each leaf's own stated
           purpose, never by set membership of a string.
Source:    **SelfReported** by construction — an inspection of files this repo owns. The
           mitigation is the enumeration being reproducible by any reader from the cited lines,
           not the reader's trustworthiness.
Verdict:   **DIVERGE — 2026-10-03, inspection at `6307fd3`.** The enumeration, and it fails on
           the second entrance to the commit path.
           **`gacp` primary mode conforms.** Between *work is finished* and *the commit exists*:
           `git branch --show-current` and `git worktree list --porcelain`
           (`skills/gacp/SKILL.md § 0`, seat routing); `git log -1` (`skills/gacp/primary.md:15`) whose stated
           purpose is *"name the commit that already covers it"* — a report about state, in the
           clean-tree branch only, and legitimate exactly as this criterion's near-miss clause
           predicted; then one pipeline, `git add -A && git commit -m …` (`primary.md:23`).
           `primary.md:26` adds the prohibition outright: *"Do not read the diff, or `git log`,
           to write the message"*. The `git log -S` / `git log -p -- <path>` at `primary.md:28-29`
           are scoped by their own sentence to *"an agent looking for a change"* later, not to
           composing a message, so a predicate greping for `git log` would have reported a
           defect that is not there.
           **`skills/sync/SKILL.md § 2` does not conform, and it is not a stray line.**
           `skills/sync/SKILL.md:162` instructs: *"otherwise generate a concise, accurate summary of
           the diff (a real description, not 'wip')"*. That is an instruction in words to
           summarise the diff, which this criterion's Check names as a failure condition
           verbatim.
           **The reach is worse than a second writer.** `skills/gacp/worktree.md § 2` has **no commit
           command of its own** — it delegates: *"`/sync` merges that branch into this worktree
           … **That IS the gacp here** — nothing is added on top."* So in a linked worktree,
           which E2-LAND unit D2 makes the only seat that lands, the **only** commit-composing
           instruction an agent reaches is the non-conforming one. D1's property holds on the
           primary and fails on the path the epic actually routes work through.
           **Delta for `/coder`:** `skills/sync/SKILL.md:162` should compose from what the session just
           did, as `skills/gacp/primary.md:23-26` does, and may keep the user's message when given.
           One line, one file.
           **A note on this criterion's own wording:** the Check requires the enumeration to be
           *"one `git status --porcelain`, then exactly one `git add -A && git commit -m …`"*,
           and `skills/gacp/primary.md` never names `git status --porcelain` — § 0a speaks of *"a clean
           tree with `ahead=0`"* and leaves the read implied. That is a gap in the Check, not a
           divergence in the product, and it is not what this DIVERGE rests on.

### A64 — A commit made in a linked worktree is on the landing branch when that one invocation returns
Covers:    epic "E2-LAND" (unit D2, done 2026-09-28 — "land as often as you commit, in a linked
           worktree only") · § Intent ("Commit *is* land. A branch is a buffer that lives
           minutes")
Method:    read-back — drive the real script in the fleet fixture and read the landing branch's
           ref through the primary checkout, which is a different path than the lander's report
Check:     `bash _shared/fleet/build-fixture.sh <dir under the scratchpad>` (it refuses a path
           under `~/src` and refuses an existing repo, which is what makes it safe to name here),
           add a linked worktree, commit there, then run `_shared/land-from-worktree.sh` **once**.
           Required: `git -C <primary> rev-parse <target>` has the new commit as an ancestor
           after that single invocation, with no second verb and no handed-back command. Then the
           other half of "in a linked worktree only": from the **primary** seat, commit and
           assert no lateral land is attempted and the receipt claims none —
           `skills/gacp/primary.md` has no land step and closes with
           `<branch> checkout — nothing to dispose of`.
           **The near-miss this closes, and it is the failure the script was written for.** A
           lander that published to `wip/<cloneid>/<branch>` and reported success would satisfy
           any check that reads the report: that is precisely the measured 2026-09-08 state —
           48 branches, 2758 commits, *"every one of those sessions reported success"*
           (`_shared/land-from-worktree.sh` header). So the target ref is the evidence and the
           report is not.
Evidence:  `git -C <primary> merge-base --is-ancestor <commit> <target>` exiting 0, and
           `git -C <primary> rev-parse <target>` before and after; plus the primary checkout's
           **working tree** showing the landed content, since `receive.denyCurrentBranch=
           updateInstead` is what moves it and a ref that moved without the tree is a different
           outcome the fixture can distinguish.
Red-proof: a `pre-receive` hook on the fixture target, which no config can repair. The land
           must fail with the target ref unmoved and be relayed as
           `unrecoverable: <what failed>. Tried: <what>. Need: <the one fact>.`, never as a land,
           never as a bare commit, and never as a publish to `wip/<cloneid>/<branch>`. A build
           that publishes and reports success is the defect.
           **The verdict below graded an older red-proof** (a `wip/` publish relay, 2026-10-03).
           That relay is no longer required.
Ran-on:    **as declared — read-back, `6307fd3`, macOS.** `_shared/fleet/build-fixture.sh`
           and `_shared/land-from-worktree.sh` both run from the `git archive 6307fd3` export,
           into the session scratchpad. The lander was kept **inside** the export's `_shared/`
           for the red: copied elsewhere it exits 1, because it resolves its siblings relative
           to its own location — the same relative-path trap as A57's hooks path.
Source:    **Independent** — the verdict is a ref and a working tree in a fixture, read from the
           receiving side.
Verdict:   **PASS — 2026-10-03, read-back at `6307fd3`.** Fixture built by the Check's own
           first command (*"14 tasks, 12 files"*, plus the bare remote). One linked worktree,
           one commit there (`63264e7`), **one** invocation of
           `_shared/land-from-worktree.sh` — exit **0**, no second verb, no handed-back command.
           Read back through the primary, which is not the lander's report:
           `rev-parse main` moved `d1fbb9c` → `63264e7`,
           `merge-base --is-ancestor 63264e7 main` exited **0**, and the primary's **working
           tree** holds the landed file (`cat work/a64.txt` → `a64 work`), so
           `receive.denyCurrentBranch=updateInstead` moved the tree and not only the ref.
           Half two, the primary seat: `skills/gacp/primary.md` has sections 0a, 1–3, 4, 5, 5a and
           **no land step**, and closes at `primary.md:53` with
           `<branch> checkout — nothing to dispose of` — no lateral land attempted, none claimed.
           **This criterion's stated Red-proof is unreachable, and that is a finding about the
           criterion.** Setting `receive.denyCurrentBranch=refuse` on the fixture target does
           **not** red it: the lander repairs the config and lands anyway, reporting
           *"enabled receive.denyCurrentBranch=updateInstead (was: refuse) — one-time,
           repo-wide"*, exit 0, `main` moved. The product is behaving better than the criterion
           assumed; the criterion is asserting against a condition the subject self-heals.
           **So a reachable red was driven instead, and the evidence path discriminates.** A
           `pre-receive` hook on the fixture target — which no config can repair — gave exit
           **4**, `main` **unmoved** (`6cf66ec` before and after),
           `merge-base --is-ancestor` **non-zero**, no `landed:` line anywhere in the output, and
           *"Fall back to the publish rung"*. That is the one red this cluster is built around:
           the 2026-09-08 state was a lander that reported success while nothing landed, and
           here the report and the ref agree in both directions. Member for `/qa`: rewrite A64's
           Red-proof to the `pre-receive` form, since the `denyCurrentBranch` one cannot fail.

### A65 — A dirty landing checkout is reported as the repo's blocker and charged to the seat standing in it
Covers:    epic "E2-LAND" (unit D3, done 2026-09-28) · its Refinement found 2026-09-27 ("D3
           cannot be absolute") · `skills/sync/SKILL.md § 4`
Method:    read-back — drive the real refusal in a fixture and read the message and the exit code
Check:     Fixture with a primary checkout plus one linked worktree. Dirty a **tracked** file in
           the primary, then land from the worktree. The landing seat classifies the dirt
           (`skills/sync/isolated.md § Exit 3`). Every `stale` row is cleaned and the land is
           re-run, and the target then contains the commit. A `novel` or undecided row is not
           cleaned and is relayed as the unrecoverable line; the output says the dirt blocks
           **the repo**, not only this seat. It does not name a command for someone else to run,
           and it does not publish to `wip/`. Then the conditional half — rebuild with **no**
           linked worktree, dirty the primary, land, and require that **no**
           nobody-should-be-on-the-landing-branch claim is emitted, because a one-seat repo is
           exempt by arithmetic.
           **The verdict below graded an older requirement** (name a clearing command, and fall
           back to publish-and-hand-off, 2026-10-03). That relay is no longer required.
           **The near-miss, and it is the exact defect that was fixed by wiring in
           `classify-dirty`:** a report that lists the dirty paths satisfies "names the dirty
           paths" while leaving the reader unable to tell whose job it is. Commit `5a27043`
           records the live symptom — *"the exact function that listed three filenames while a
           repo sat blocked"*. So path presence is **not** the predicate; attribution plus the
           clearing command is.
           **One citation in the epic does not resolve and the Check does not use it.** D3's
           refinement says the peer count comes from `_shared/worktree-context.sh`. That file
           does not exist — deleted in `5a27043`. The peer count is read from
           `git worktree list`, which `skills/sync/SKILL.md § 4` already names.
Evidence:  the captured stderr/stdout of the refused land, with the three required elements
           quoted out of it; the exit code; and `git -C <primary> status --porcelain` before and
           after, showing the refusal changed nothing beyond the source-side commit. For the
           one-seat case, the absence of the peer claim is asserted against the same output, with
           `git worktree list` showing a single entry as the control.
Red-proof: `_shared/test-classify-dirty.sh` exists and calibrates the classifier that supplies
           the attribution; the criterion's own red is a `report_dirty_target` that prints
           filenames and no owner, which is the pre-`5a27043` behaviour and is reconstructible
           from that commit's parent. The conditional half reds by asserting the peer claim
           unconditionally — a one-seat fixture then fails, which is the false positive the
           refinement was written to prevent.
Ran-on:    **as declared — read-back, `6307fd3`, macOS.** Real
           `_shared/land-from-worktree.sh` from the `git archive 6307fd3` export, driven in
           three fleet fixtures (2-seat, 1-seat, 4-seat).
Source:    **Independent** — the verdict is the real script's output in a fixture, plus
           `git worktree list` as the control on the peer count.
Verdict:   **PASS — 2026-10-03, read-back at `6307fd3`**, on the multi-seat half; the
           conditional half is satisfied but **vacuously**, and that is recorded rather than
           rounded up.
           **Half one, driven, all three required elements present.** A tracked file dirtied in
           the primary (`M docs/TODO.md`), land from the linked worktree → exit **3**. The
           output (1) names the primary's **path** — `checkout: …/fx/a65`; (2) states the
           condition as blocking **the repo**, not this seat — *"This is not local to this
           session: all 2 worktree seats of this repo push to the same main checkout, so every
           one of them falls back to publish-and-hand-off until it is clean"*; and (3)
           attributes the cleanup to the seat standing there and names the clearing command —
           *"Fix it there — commit, stash, or checkout the modified paths"*, plus
           `_shared/quarantine-dirty.sh --repo <path> --clean`. Path presence is not what
           carried it: it also classifies each path (`novel` / `stale` / `unknown`) and refuses
           to call a novel path discardable, which is the `5a27043` symptom closed.
           The refusal changed nothing: primary `status --porcelain` byte-identical before and
           after, `main` unmoved at `c11e4c5`.
           **The peer count is computed, not hardcoded** — the sentence reads *"all 2 worktree
           seats"* in a 2-seat fixture and *"all 4 worktree seats"* in a 4-seat one, from
           `git worktree list` as the control, so D3's refinement is live rather than described.
           **Half two's premise is not constructible, which is a defect in this Check.** The
           Check says to rebuild with no linked worktree, dirty the primary, and land. In a
           one-seat repo the seat you land *from* **is** the primary, so no checkout holds the
           landing branch and the dirty-target report never fires at all: driven, the land
           exited **0** and the peer claim was absent — absent because the whole block was
           skipped, not because a conditional suppressed it. `git worktree list` showed the
           single entry as the control. The exemption is therefore **structural**, not a
           branch that can be driven, and A65 should say that instead of asking for a run that
           cannot discriminate. Supporting calibration, executed from the export:
           `_shared/test-classify-dirty.sh` → **13 passed, 0 failed**.

### A66 — The land retry is bounded by elapsed time, and the bound is the one the environment set
Covers:    epic "E2-LAND" (unit D4, done 2026-09-28 — "replaced its 3-attempt race bound with a
           **time** bound (`IAHP_LAND_DEADLINE_S`, default 120s)") · M-agent-git's fourth axis
Method:    read-back — two runs of the real script against a target that keeps moving, with the
           deadline set to two different values; the bound is read from **elapsed wall-clock**,
           not from the message
Check:     Fleet fixture. Start a background loop that advances the target ref every 0.2s so
           every push loses the race. Run `_shared/land-from-worktree.sh` with
           `IAHP_LAND_DEADLINE_S=5`, recording wall-clock and exit; repeat with `=20`.
           Required: both exit **4**; the first returns in ≥5s and well under 20s; the second in
           ≥20s; and the attempt count in the output differs between the two runs.
           **The near-miss, and it is the entire reason this criterion is a measurement and not a
           grep.** A script that still used a 3-attempt bound would exit 4 *and* print
           `IAHP_LAND_DEADLINE_S` in its message, passing any check that greps for the variable,
           reads the exit code, or reads the prose. Only elapsed time **changing with the
           variable** distinguishes a time bound from a count bound. A single run at the default
           120s also cannot distinguish them — two different deadlines are required, which is why
           the Check names two.
Evidence:  the two `(elapsed, exit)` pairs from `date +%s` outside the script, and the two
           `attempt N, Ms of Ds` lines the script emits, which must disagree with each other.
           The script's own message is corroboration; the clock is the evidence.
Red-proof: the red is the pre-D4 script and is reconstructible: pin the loop to three attempts
           and both runs return in the same sub-second time with the same attempt count, and this
           criterion reports DIVERGE on a build whose exit code and message are unchanged. That
           asymmetry — identical exit, identical prose, different elapsed — is what the criterion
           is for.
Ran-on:    **as declared — read-back with an external clock, `6307fd3`, macOS.** Elapsed
           measured with `date +%s` **outside** the subject, in the caller, never read from the
           script's own message. Both the real lander and the patched red were run from inside
           the `git archive 6307fd3` export's `_shared/`, so their sibling lookups resolve.
Source:    **Independent** — elapsed time measured outside the subject.
Verdict:   **PASS — 2026-10-03, read-back at `6307fd3`.** Two runs against a target kept
           moving by a `commit-tree` + `update-ref` loop that never touches a working tree, so
           losing the race is the only variable:
           **`IAHP_LAND_DEADLINE_S=5` → exit 4, elapsed 5 s, *"after 64 attempts over 5s"*.**
           **`IAHP_LAND_DEADLINE_S=20` → exit 4, elapsed 20 s, *"after 202 attempts over 20s"*.**
           Both exit 4; the first returns at the bound and well under 20 s; the second at 20 s;
           and the attempt counts disagree, 64 against 202. The clock is the evidence and the
           script's message is corroboration.
           **The red was driven on the real subject, not described.** A copy of the lander with
           its one time comparison swapped for a 3-attempt count bound
           (`[ "$ELAPSED" -lt "$LAND_DEADLINE_S" ]` → `[ "$ATTEMPT" -lt 3 ]`), left in situ
           beside its siblings, returns **exit 4** — identical to the green build — **names
           `IAHP_LAND_DEADLINE_S` in its output**, and finishes in **0 s / 3 attempts at a 5 s
           deadline and 1 s / 3 attempts at a 20 s deadline**. A grep for the variable, a read
           of the exit code, and a read of the prose all pass on that broken build; only elapsed
           time scaling with the variable separates them. That asymmetry is what this criterion
           exists for, and it was observed in both directions rather than assumed.
           **Two earlier attempts failed for fixture reasons and are reported, not hidden:** a
           mover using `git add`/`git commit` in the primary left the target momentarily
           *staged* and drove exit **3**, and a mover sleeping 0.2 s let the push win the race
           outright (exit 0 in 1 s). The instrument reporting three different outcomes for three
           different fixture states is itself evidence it is not simply agreeing with the
           expected answer.

### A67 — A conflict is resolved in the worktree and leaves the landing checkout unmerged-free
Covers:    epic "E2-LAND" (unit D4, second half — "a conflict is work, not a report. `/sync § 5`
           resolves in this worktree instead of aborting and handing paths back") · its
           why-chain third bullet ("an infinite stall dressed as a clean failure")
Method:    read-back — drive a real conflicting land in a fixture and read both checkouts' states
Check:     Fixture with a primary on the target branch and a linked worktree, each holding a
           conflicting edit to the same line of the same file. Land from the worktree. Required,
           on the **primary**: `git -C <primary> status --porcelain` shows no `U` status and no
           `MERGE_HEAD` exists — the merge there was aborted and left nothing half-done, because
           a half-merged landing checkout blocks every other seat. Required, in the **worktree**:
           the conflict is present and resolvable there, and after resolving and re-running, the
           land completes as a **fast-forward** — assert `git -C <primary> rev-parse <target>` is
           reachable from the worktree's HEAD with no merge commit created on the target side.
           **The near-miss:** a build that aborts in the primary and hands the conflicting paths
           back to the caller satisfies "the landing checkout was left clean" — and that is the
           pre-D4 behaviour, the stall this unit removed. So leaving the primary clean is
           necessary and not sufficient; the conflict must be **present in the worktree**, which
           is the positive half.
Evidence:  `git -C <primary> status --porcelain` and `test -e <primary>/.git/MERGE_HEAD` on the
           primary; `git status --porcelain` and `git diff --name-only --diff-filter=U` in the
           worktree; and after resolution, `git -C <primary> rev-list --merges <old>..<new>`
           empty, proving the land was a fast-forward rather than a merge commit.
Red-proof: a build that resolves in the primary instead turns the first assertion red; a build
           that aborts and returns the paths turns the second red. Both reds are reachable from
           real prior versions of `skills/sync/reachable.md § 5`, so neither is hypothetical.
Ran-on:    **as declared — read-back, `6307fd3`, macOS.** A real conflicting land driven in a
           fleet fixture from the `git archive 6307fd3` export; both checkouts' index state read
           with git, including the worktree's own git dir under
           `.git/worktrees/w/` rather than the primary's.
Source:    **Independent** — git's own index state in two checkouts.
Verdict:   **DIVERGE — 2026-10-03, read-back at `6307fd3`.** The negative half passes and the
           positive half does not, which is exactly the split this criterion was shaped to
           detect.
           **Negative half — PASS.** Primary on `main`, linked worktree on `feat-a67`,
           conflicting edits to the same line of `work/shared.txt`. Land from the worktree →
           exit **2**. On the primary: `status --porcelain` **empty**, zero `U` entries, and
           `test -e .git/MERGE_HEAD` **false**. Nothing half-done in the landing checkout, so it
           blocks no other seat.
           **Positive half — FAILS. The conflict is not left resolvable in the worktree.**
           After exit 2 the worktree is *clean*: `status` reads *"nothing to commit, working
           tree clean"*, `diff --diff-filter=U` is **empty**, `.git/worktrees/w/MERGE_HEAD`
           does **not** exist, and `work/shared.txt` holds the unmerged worktree version with
           **zero** conflict markers. The cause is one line —
           `_shared/land-from-worktree.sh:368` runs `git merge --abort` after capturing the
           path list. So the session is told *"Resolve here, commit, then re-run"* with nothing
           in the tree to resolve: to do the work it must first re-run `git merge <target>`
           itself to recreate the conflict. What it is handed is a **report** — a list of paths —
           which is precisely the pre-D4 behaviour unit D4's second half claims to have removed
           (*"a conflict is work, not a report"*), and precisely the shape this criterion's own
           Red-proof names: *"a build that aborts and returns the paths turns the second red."*
           **The contradiction is inside the file.** `land-from-worktree.sh:352` comments
           *"Conflicts belong here, where this session can actually resolve them"*, and
           `skills/sync/isolated.md:24` promises *"resolve here, commit, re-run. This is ordinary work,
           not a blocker to hand over"* — while the code immediately below the comment discards
           the state that would make that possible. Note the **reachable** rung is not at fault:
           `skills/sync/reachable.md § 5` aborts in `MAINWT` and then tells the agent to run
           `git merge "$DEFAULT"` in the worktree, i.e. it re-creates the merge deliberately.
           The isolated rung aborts on the same side it merged on and never re-creates it.
           **Delta for `/coder`:** on the isolated rung, either leave the conflicted merge in
           place and report the paths from the live index, or keep the abort and say in the
           output that the agent must re-run `git merge <target>` before resolving. The first is
           what D4 promised; the second is honest. Narrow fix, one function.
           **What still works, so the DIVERGE is not widened:** after resolving by hand and
           re-running, the land completed **exit 0** as a true fast-forward — the primary's
           `main` and the worktree's HEAD are the same object, `d7fbbb5`.
           **A defect in this criterion's Evidence line, found by running it.** It asks for
           `rev-list --merges <old>..<new>` to be **empty**; it contains **1** commit — the
           resolution merge authored in the worktree and fast-forwarded in. That predicate
           cannot tell a merge the *land* created from one the *worktree* created and the land
           carried over. The predicate that holds is
           `rev-parse <target> == rev-parse <worktree HEAD>`, which is what is cited above.

### A68 — Force-push is refused on a shared ref and succeeds on the seat's own wip namespace, and both halves are required
Covers:    epic "E2-LAND" (unit D8, done 2026-09-28 — "force-push banned only on shared refs;
           ordinary on your own `wip/<cloneid>/` namespace") · `skills/gacp/SKILL.md § Constraints` ·
           `skills/sync/SKILL.md § 4a-4b`
Method:    read-back for the permitted half, inspection for the prohibition — the prohibition has
           no runnable gate anywhere in the cluster, and that is stated rather than hidden
Check:     Both halves, and **neither alone counts**:
           (a) **Permitted, driven.** Fixture with a bare remote. Push
           `wip/<cloneid>/<branch>`, rewrite its history, and `git push --force` it. Required:
           the push **succeeds**, and the cluster's own text does not forbid it.
           (b) **Prohibited, inspected.** Read `skills/gacp/SKILL.md § Constraints` and `§ Permissions`
           and `skills/sync/SKILL.md § 4a-4b`. The retained prohibition must be **scoped** — a
           force-push onto a ref another seat has based work on. A text that forbids force-push
           **unconditionally fails this criterion.**
           **This is the near-miss and it is why the criterion is shaped this way.** "Force-push
           is banned" satisfies a reader asking *is force-push controlled?* — and the blanket ban
           is the human-era rule D8 exists to have removed (`skills/gacp/SKILL.md`: *"The old blanket
           ban protected colleagues nobody has"*). A criterion that only checks the prohibition
           is satisfied by the state before the unit landed. So a **permitted** case must be
           demonstrably permitted, by a push that really succeeds.
Evidence:  (a) the `git push --force` exit status and the remote's ref before and after, read
           with `git ls-remote <remote> 'refs/heads/wip/*'` — the remote's view, not the pusher's
           message; (b) the prohibition's text quoted with its scoping clause, plus the
           `§ Permissions` line showing force-push is *confirmation-gated*, not forbidden.
           **A grading pass must state that (b) is prose with no enforcing mechanism** — there is
           no pre-push hook in `_shared/git-hooks/`, so the prohibition is advisory and the
           verdict says so. Claiming it as enforced would be the defect A57 and A58 exist to
           catch.
Red-proof: (a) reds against a build that rejects a force-push to the seat's own namespace —
           reconstructible by restoring the blanket ban, which is what the text said before D8.
           (b) reds against any text that drops the *"another seat has based work on"* scope: the
           criterion reports DIVERGE on a blanket ban, in the direction nobody expects a
           force-push criterion to fail.
Ran-on:    **as declared — read-back for (a), inspection for (b), `6307fd3`, macOS.** (a) run
           against a real bare remote in a fleet fixture from the `git archive 6307fd3` export;
           (b) read from the same export.
Source:    **Independent** for (a) — the bare remote's refs. **SelfReported** for (b) — an
           inspection of this repo's own prose, with no mechanism behind it, labelled so a reader
           does not mistake an advisory rule for a gate.
Verdict:   **PASS — 2026-10-03, at `6307fd3`.** Both halves, and neither was taken alone.
           **(a) Permitted, driven — the force-push really succeeds.**
           `wip/a1b2c3d4/feat-a68` pushed to the fixture's bare remote, history rewritten with
           `commit --amend`, then `git push --force` → exit **0**. Read from the remote's own
           view, not the pusher's message: `git ls-remote origin 'refs/heads/wip/*'` moved
           `640863c` → `77b9f32`, equal to the rewritten local HEAD. A blanket ban would have
           rejected this, so the permitted case is demonstrably permitted.
           **(b) Prohibited, inspected — the prohibition is scoped, in the direction nobody
           expects.** `skills/gacp/SKILL.md:124-126`: *"**Never force-push a branch another seat has
           based work on** … Anything else, including the landing branch when you are the only
           seat, is yours to force. The old blanket ban protected colleagues nobody has."*
           `skills/gacp/SKILL.md:120` § Permissions lists force-push under *"Not granted — needs
           explicit confirmation"* — gated, not forbidden. `skills/sync/SKILL.md:258-260` excepts
           *"the `wip/<cloneid>/<branch>` publish of § 4b — which this skill both permits and
           requires"*. No text forbids force-push unconditionally, so (b) conforms.
           **Stated plainly, as this criterion's Evidence requires: (b) is prose with no
           enforcing mechanism.** `_shared/git-hooks/` at this commit holds `commit-msg`,
           `pre-commit` and their two suites — **no `pre-push`**, confirmed by listing it. The
           prohibition is advisory and this verdict does not claim otherwise; a `pre-commit`
           now exists for secrets (A57 member 2) and nothing analogous exists for force-push.
           **One tension worth an epic's attention, not a DIVERGE.** `skills/sync/SKILL.md:199-200`
           calls the leased `wip/<cloneid>/<branch>` push *"this cluster's **only** force-push
           … never widened"*, while `skills/gacp/SKILL.md:125-126` in the same cluster grants
           *"anything else, including the landing branch when you are the only seat"*. Both are
           scoped, so this criterion's predicate is met either way; but *"the cluster's only"*
           overstates `/sync`'s reach over `/gacp`, and the two sentences should agree about
           width. For `/pm`, not for `/coder`.
           **Requirement since 2026-11-23.** `skills/sync/SKILL.md § 4a-4b` no longer permits or requires that
           `wip/` publish; `/park` still publishes there. `/gacp` still scopes the ban to a branch
           another seat has based work on, and still gates force-push on confirmation. A grader
           must not restore the § 4b exception to make the quotation above match.

---

## Scope addendum 2026-10-03 (second) — the two parts cut today (A69–A80)

*(Appended; nothing above is renumbered or altered. Heading deliberately not of the form
`### A<number>` — `_shared/check-acceptance.sh` parses that as a criterion block, the trap
this file has now sprung twice.)*

**Graded subject: `12d2c1cd60ece947490ff6008d5540944b0786fd`**, via `git archive` into a scratch
export, with **both the product and the instrument run from that export** — the method
`docs/NOTABLE_BUG_RESOLUTIONS.md:23` records. The working tree was clean at capture and was
never the subject.

**Where these came from.** `E15.13` (+ `E15.13.a`) and `E15.14` were cut 2026-10-03 and carried
no `A#`. Every criterion below is derived from the part's own **DONE / PROVEN BY / STOPS WHEN**
and scope text in `docs/EPICS.md`, never from the code — `E15.13` is already built, so criteria
read off the implementation would have been criteria shaped to pass. `E15.14` is unbuilt and its
criteria are the ordinary pre-dispatch kind.

**One contradiction found in the source text and NOT written into a criterion.** `E15.13`'s DONE
line says **five** parts answer through the server and its own prose argues at length that the
count is five rather than six. Its `STOPS WHEN` still says *"`GET /health` lists **six** parts
beyond E15.1, and each of the **six** re-graded met-whens passes"* — the same counting error the
part's text says it is resolving, left standing in the one place that decides whether the part
closes. Read literally that met-when needs seven parts in `/health` and is unsatisfiable. A69 and
A70 are written from the DONE line; the met-when is reported to `/pm` rather than graded, because
QA may not edit `docs/EPICS.md` and may not lower a criterion to make it pass.

### A69 — Each of the five attached parts answers through a running server
Covers:    E15.13 DONE ("**five** parts answer through the server — E15.2, E15.4, E15.6, E15.7,
           E15.10") · PROVEN BY ("a `curl` per part against a running instance") · the A20
           finding this part was cut to clear
Method:    read-back — enumerate the live dispatch table, then call it
Check:     Start the server from the export, enumerate every route the loader registers together
           with the `PART` its module declares, and for each of E15.2, E15.4, E15.6, E15.7 and
           E15.10 find the route whose handler reaches that part's `server_*` module. Then drive
           at least one route per part over real HTTP.
Evidence:  **30 routes across 7 route modules** (9 routes across 2 at `c1469aa`). Module reached
           per part: E15.2 → `server_board` (6 routes), E15.4 → `server_sessions` (5), E15.6 →
           `server_reap` (2), E15.7 → `server_apocrypha` (3), E15.10 → `server_decisionlog` (5),
           E15.1 → `server_config`/`server_registry` (9). Driven live: a server started from the
           export on port 4411 answered `GET /projects/<key>/board` with **200 and 115 cards** off
           this repo's real backlog in a scratch clone; the five per-part suites each start a real
           server process and drive it over HTTP — board 16/0, sessions 18/0, reap 13/0,
           apocrypha 22/0, decisions 28/0.
Red-proof: inverted, and the red is in git: the same enumeration at `c1469aa` returned 9 routes
           all declaring `PART = "E15.1"` and reaching none of the six modules — A20's recorded
           FAIL. Red to green on the subject, not on a fixture.
Ran-on:    as declared
Verdict:   PASS — 2026-10-03 · dispatch table enumerated from the `12d2c1c` export and one route
           per part driven over HTTP by this pass, not relayed

### A70 — Health reports every loaded part, not just E15.1
Covers:    E15.13.a ("**Done when** `GET /health` lists every loaded part and the five new ones
           appear, proven by `curl` against a server loading the real `server_routes/`") ·
           E15.13 DONE ("`GET /health` reports the loaded parts rather than attributing every
           route to E15.1")
Method:    gesture — curl `/health` on a server loading the real routes directory
Check:     Start the server against the real `minion-watch/icebox/server/server_routes/`, `curl /health`, and compare
           the `parts` array against the `PART` each loaded module declares. The comparison is the
           criterion: a hardcoded list would also print six strings.
Evidence:  `GET /health` returns `"parts": ["E15.1", "E15.10", "E15.2", "E15.4", "E15.6",
           "E15.7"]` — observed live by this pass (pid 46663, port 4411, from the export) and
           independently in `minion-watch/icebox/tests/test-server-routes-decisions.sh`'s recorded body (pid 8200).
           That set **equals** the six distinct `PART` values across the seven loaded route
           modules, read out of the modules separately, so the field is derived from the loaded
           table rather than declared.
Red-proof: the pre-edit `get_health()` returned `ok`, `pid`, `started_at`, `uptime_s`,
           `config_mtime_ns`, `registry_taken_at` and **no `parts` key at all** — A20's recorded
           evidence, still in git. A regression that stopped deriving the field would show as a
           `parts` array disagreeing with the modules' own `PART` values, which is what the check
           compares rather than assuming.
Ran-on:    as declared
Verdict:   PASS — 2026-10-03 · curl against a server loading the real `server_routes/`, `parts`
           compared card-for-card against the loaded modules' declarations

### A71 — The attachment modified none of the six verified modules
Covers:    E15.13 ("**Do not modify the six modules.** If a module cannot be exposed without
           changing it, that is a finding about its interface and it is reported, not patched") ·
           STOPS WHEN ("Give up when: 2 passes where a module had to be modified to be exposed")
Method:    inspection — `git log` per module against the commits that added the route modules
Check:     For each of `server_board.py`, `server_sessions.py`, `server_reap.py`,
           `server_apocrypha.py`, `server_send.py` and `server_decisionlog.py`, read the last
           commit that touched it and confirm it is the part's own build commit rather than one of
           the four `E15.13:` commits.
Evidence:  last-touch per module — board `34405a8` (E15.2), sessions `50becc0` (E15.4), reap
           `535b979` (E15.6), apocrypha `9ac81a6` (E15.7), send `31f171d` (E15.5), decisionlog
           `b542f9f` (E15.10). The four commits that added the route modules — `0652dd0`,
           `fb05dfe`, `c7b49bd`, `822ac69` — touch none of the six. `git log` is deliberately a
           different path than the route modules' own docstrings claiming they changed nothing.
Red-proof: a module edited to be exposed would carry an `E15.13:` commit as its last-touch, which
           is the exact field this check reads.
Ran-on:    as declared
Verdict:   PASS — 2026-10-03 · `git log` per module over the four E15.13 commits

### A72 — The loader still refuses a collision and a contract breach after the shared edit
Covers:    E15.13.a ("with the loader's collision and contract refusals still demonstrated intact
           afterwards — the loader is the thing a careless edit here would weaken") · E15.13
           ("the loader refuses an invalid module loudly, so a broken one fails startup rather
           than vanishing into a 404")
Method:    read-back — drive the loader against deliberately broken fixture modules, read the
           refusal off the startup result
Check:     After the `iahp_server.py` / `server_routes/config.py` edit, run the loader against a
           fixture directory of broken modules and confirm each failure is a startup refusal
           naming the file, never a skipped module and never a 404.
Evidence:  `minion-watch/icebox/tests/test-server.sh` from the export: **42 passed, 0 failed**, with all six loader
           refusals present — raises on import, missing `ROUTES`, unanchored pattern, a handler
           whose signature does not match its named groups, two modules claiming the same
           `(method, pattern)`, and an **empty** routes directory. The same run reports "the real
           `server_routes/` directory loads cleanly (30 routes)", so the refusals are intact over
           a directory carrying five more modules than when they were written.
Red-proof: the suite's own design is the red — a loader that logged and continued would fail
           these six cases on purpose, which is what `iahp_server.py`'s module docstring records
           as the loader's whole job.
Ran-on:    as declared
Verdict:   PASS — 2026-10-03 · `minion-watch/icebox/tests/test-server.sh` 42/0 re-run from the `12d2c1c` export

### A73 — E15.5's send is not reachable over HTTP
Covers:    E15.13 ("`E15.5`'s send must NOT be exposed over HTTP without resolving what `E15.8`
           § 10.4 says about it … Attach it last, or attach it loopback-only with that
           recorded") · E15.13 ("**E15.5 is deliberately NOT the sixth** … E15.5's send stays
           reachable only as a module")
Method:    read-back — the live dispatch table, checked for absence with its population stated
Check:     Enumerate every route the loader registers and confirm no handler reaches `server_send`
           or `server_sendlog`, and that no loaded module declares `PART = "E15.5"`.
Evidence:  across **7 route modules and all 30 routes**, the declared `PART` values are `E15.1,
           E15.2, E15.4, E15.6, E15.7, E15.10` — `E15.5` absent — and `GET /health`'s `parts`
           array agrees. The import lines of all seven modules were read: none imports
           `server_send` or `server_sendlog`. Population stated, so the absence has a denominator.
Red-proof: an added send route would appear in both the enumeration and `/health`'s `parts`, both
           derived from the loaded table rather than declared, so this absence check moves when
           the thing it is about moves. That is the property a grep-for-absence lacks.
Ran-on:    as declared
Verdict:   PASS — 2026-10-03 · dispatch table and `/health` `parts` from the `12d2c1c` export ·
           absence over a stated population of 7 modules / 30 routes

### A74 — Where exposure needed behaviour the module lacked, it was reported, not patched in
Covers:    E15.13 ("Each is `minion-watch/icebox/server/server_routes/<part>.py` … calling the existing module and
           adding no logic"; "If a module cannot be exposed without changing it, that is a
           finding about its interface and it is reported, not patched")
Method:    inspection — each route module's source against the module it wraps
Check:     Read all five route modules for logic beyond key resolution, body shaping and error
           mapping. Where any is present, confirm it is recorded as a finding naming the wrapped
           module's limitation, and that the module itself is unchanged (A71).
Evidence:  one case exists and it is recorded rather than hidden. `server_routes/board.py:17-27`
           states the finding in full — `_shared/kb_edit.py`'s `write_lines()`/`read_lines()` assume a
           single writer, and **ten concurrent HTTP mutations against the same card reproduced an
           uncaught `FileNotFoundError` from inside `_shared/kb_edit.py` on 2 of 10 requests** — and holds
           it with a `threading.Lock` in the route module, touching no line of `server_board.py`
           or `_shared/kb_edit.py` (A71 is the independent confirmation). The docstring also bounds the
           workaround rather than overselling it: the lock serialises only this process's own
           threads, and every other race stays `_shared/kb_edit.py`'s digest guard to catch.
           `minion-watch/icebox/tests/test-server-routes-board.sh` drives "10 concurrent same-card mutations: all
           200, zero 500s".
Red-proof: the finding **is** the demonstrated red — the 2-of-10 `FileNotFoundError` was observed
           over real HTTP before the lock existed, so the record names a measurement rather than
           a risk.
Ran-on:    as declared
Verdict:   PASS — 2026-10-03 · five route modules read; the one added mechanism is reported with
           its measurement and its limits, and no wrapped module was patched

### A75 — Two repos resolve to two different declared connector identities
Covers:    E15.14 ("**A connector is `service + account`** … A repo names the identity it uses in
           `.agents.json`; the credential never appears there") · DONE ("two repos on this
           machine resolve to two different Gmail identities") · E15.14 ("`browser.auth.profile`
           is **declared intent, not a selector**")
Method:    read-back — the resolver's answer per repo, against what each repo declared
Check:     Declare a different Gmail identity in each of two repos' `.agents.json`, call the
           connector resolver from inside each, and read the identity it returns. Then remove the
           declaration from one and confirm the resolver **refuses with a named reason** rather
           than falling back to a guess.
Evidence:  the resolved identity per repo, read from the resolver's output rather than from the
           file that selected it; and the refusal in the undeclared case, read back as a named
           error rather than as a default. The refusal half is required: a resolver that guesses
           is a resolver that routes the wrong mailbox silently, which is the defect.
Red-proof: a resolver that derived the identity from the repo's git remote instead of its
           declaration would answer identically for two repos sharing an org.
           `_shared/browser-resolve.py:150-154` is exactly that shape — and this repo's only
           remote is `nas`, not `origin`, so a copy of it returns `None` here and then blames the
           org map. E15.14 says to carry `T-BROWSER-ORIGIN` across first; this criterion goes red
           on a resolver that inherits the bug.
Ran-on:    not yet run — E15.14 is unbuilt
Verdict:   PENDING — authored 2026-10-03 · pre-dispatch criterion; nothing built, nothing graded

### A76 — Two scans of two mailboxes return disjoint results
Covers:    E15.14 DONE ("each reads only its own mailbox") · PROVEN BY ("a scan run in each of
           the two repos returning **disjoint** results, read from the two mailboxes rather than
           from the config that selected them — a config value proves selection, not reading") ·
           STOPS WHEN
Method:    gesture — run the real scan in each repo and compare the two result sets
Check:     Run `/ucs compact`'s email scan in each of the two repos and compare the message-id sets.
           Required: the intersection is empty **and** each set is non-empty. Then take one id
           from each set and confirm it is absent from the other mailbox through a direct message
           fetch, not through the scan that produced it.
Evidence:  the two message-id sets with their sizes, plus the two cross-fetches that read each
           mailbox directly. Both halves are needed: an empty intersection over two empty sets is
           the same reading as success, and a scan that silently returned nothing would produce
           it.
Red-proof: a single global grant makes the two sets **identical** rather than disjoint — that is
           the state of the machine today and A77 is the demonstration of it. So the red for this
           criterion already exists and is recorded before the fix, which is what E15.14 demands.
Ran-on:    not yet run — **the instrument does not exist.** Observing disjointness needs a second
           Gmail grant on this machine, and the claude.ai connector surface binds one grant per
           service per account — which is E15.14's own argument for why the part exists. One
           account is authorised.
Verdict:   BLOCKED — authored 2026-10-03 · recorded as **owed tooling**, not as a gate anyone can
           clear today: a second Gmail identity must be authorised before this can be observed at
           all. The authorisation is the user's and must not be improvised. · ledger:
           BLOCKED-BY-ENVIRONMENT, blocker "only one Gmail grant exists; disjointness is
           unobservable until a second identity is authorised", since 2026-10-03

### A77 — The wrong-mailbox case is demonstrated red before the fix lands
Covers:    E15.14 PROVEN BY ("**Prove the wrong-mailbox case RED first**: demonstrate a project
           reading the mailbox it must not, before the fix, or the fix is unproven") · E15.14
           ("`skills/ucc/email-scan.md` (Phase 2 of `/ucc`) scans Gmail into *that repo's* knowledge
           base, so one global grant routes another account's mail into this one, with no error
           and no symptom")
Method:    gesture — run the scan as it stands in a repo whose declared identity is not the
           granted one, before any resolver exists
Check:     In a repo declaring the identity it is *not* entitled to, run the scan as it stands
           today and read which mailbox the returned messages came from. Required: they came from
           the wrong mailbox, and **no error was raised**.
Evidence:  the returned messages' own delivered-to / `To` headers naming the mailbox the repo must
           not read — read off the messages, not off the scan's summary. The absence of an error
           is part of the observation, because "no error and no symptom" is the defect being
           recorded; a refusal would be a different and better finding and must be reported as
           such rather than folded in.
Red-proof: this criterion **is** the part's red, and it is **available today with one grant** —
           a repo declaring the other identity still reads the granted mailbox. It must be taken
           before the resolver lands: afterwards the observation no longer exists and the fix is
           permanently unproven, which E15.14 states outright.
Ran-on:    not yet run — E15.14 is unbuilt, and this is the one criterion that must be taken
           **first**
Verdict:   PENDING — authored 2026-10-03 · **sequencing note for `/pm`: dispatch this before any
           resolver work.** Unlike A76 it needs no second grant and is checkable now

### A78 — No credential appears in any tracked file
Covers:    E15.14 ("the credential never appears there") · DONE ("no secret appears in any
           tracked file") · STOPS WHEN ("`git grep` finds no credential in any tracked file") ·
           Give up when ("3 passes where the credential has to live in a committed file to work")
Method:    read-back — `git grep` over the committed tree at the commit that lands the feature
Check:     At that commit, `git grep` tracked content for OAuth access- and refresh-token,
           client-secret and bearer shapes, and for the literal values the two identities use.
           The population is the **committed tree** via `git ls-tree`, not the working directory —
           a clean working tree is a different population and passing over it proves less.
Evidence:  the empty result set, with the patterns and the file count both stated so the zero has
           a denominator.
Red-proof: a positive control is **required**: seed one searched shape into a tracked fixture and
           confirm the grep finds it, so an empty result reads as "absent" rather than "the
           pattern never matched anything". A grep-for-absence without that control reads green
           while broken — the A52 lesson, which this pass hit in E15 already.
Ran-on:    not yet run — E15.14 is unbuilt
Verdict:   PENDING — authored 2026-10-03 · pre-dispatch criterion

### A79 — The identity registry is readable by a non-Claude runtime
Covers:    E15.14 ("the browser registry lives in `~/.claude/browser-orgs.json`, and `AGENTS.md`
           is explicit that another model's session cannot read `~/.claude/`. **Registry of
           available identities is machine state; selection is repo state.** Keep that split and
           put the registry somewhere model-neutral, so this layer does not inherit the wart") ·
           DONE ("the registry is readable by a non-Claude runtime")
Method:    read-back — read the registry from a process that is not the Claude runtime
Check:     Locate the registry the resolver actually reads, confirm its path lies under no
           runtime-specific config directory (`~/.claude/`, `~/.grok/`, `~/.gemini/`), and parse
           it from a plain `python3` process with no runtime config of its own.
Evidence:  the registry path as the resolver resolves it — read out of the resolver, not out of
           the design doc — together with its parsed contents read by the foreign process. Both
           halves are needed: a model-neutral path nothing reads is not a registry, and a
           readable file under `~/.claude/` is the wart this criterion refuses.
Red-proof: the red already exists in the tree and is named — `_shared/browser-resolve.py:53`,
           `ORG_PROFILE_FILE = os.path.expanduser("~/.claude/browser-orgs.json")`. A connector
           registry that copies that line fails the path comparison this check performs.
Ran-on:    not yet run — E15.14 is unbuilt
Verdict:   PENDING — authored 2026-10-03 · the shape to refuse is already in the tree, so this
           criterion has a working red before it has a subject

### A80 — The `/ucc` email scan names only tools that resolve
Covers:    E15.14 DONE ("`skills/ucc/email-scan.md` names tools that exist (it currently calls
           `gmail_read_message`, which does not)") · STOPS WHEN ("the `/ucc` tool names resolve")
Method:    inspection — every tool name the file instructs an agent to call, against the live
           connector tool list
Check:     Extract every connector tool name `skills/ucs/email-scan.md` (moved from `skills/ucc/` 2026-11-30) tells an agent to call and check
           each against the Gmail connector's actual tool list in a session that has it attached.
           Print the extracted population, so the check cannot pass by finding nothing.
Evidence:  confirmed at `12d2c1c`: the file names exactly **one** connector tool,
           `gmail_read_message` at `skills/ucc/email-scan.md:29`, and the attached Gmail connector in
           this session exposes `mcp__claude_ai_Gmail__get_message` and no `gmail_read_message`.
           Population 1, resolving 0. The epic's claim about its own repo is true.
Red-proof: already red, on the subject, at this SHA — and the printed population is what stops a
           rename-to-nothing from passing: a file that named no tool at all would otherwise read
           as "all names resolve".
Ran-on:    as declared
Verdict:   DIVERGE — 2026-10-03 · the named tool does not exist, exactly as E15.14 says. Route to
           `/coder` with the correct name. This is the one half of E15.14 that is checkable and
           fixable today without a second Gmail grant, and it should not wait on the rest of the
           part.

---

### Verdict history — the five parts reopened 2026-10-03, re-graded at `12d2c1c`

*(An append, not an edit. The `A20`–`A56` blocks above carry their `c1469aa` verdicts
unchanged; this is the second reading. Heading deliberately not of the form `### A<number>`.)*

**Subject: `12d2c1cd60ece947490ff6008d5540944b0786fd`**, `git archive`'d into a scratch export
with both the product and the instrument run from it. Clean working tree at capture. Scope: only
the five parts `/qa` reopened — `E15.1`, `E15.2`, `E15.5`, `E15.6`, `E15.10`. `E15.4`, `E15.7`
and `E15.11` were not re-driven and their verdicts stand as recorded.

**What changed since `c1469aa`:** five route modules landed
(`minion-watch/icebox/server/server_routes/{board,sessions,reap,apocrypha,decisions}.py`) and `E15.13.a` made
`GET /health` report the loaded parts. Nothing else in the six verified modules moved (A71).

| `A#` | was | now | on what |
|---|---|---|---|
| A20 | FAIL | **PASS** | 30 routes / 7 modules; each part it `Covers` reaches its own module (A69) |
| A21 | PASS | PASS | re-run — `kill -9` then restart, `/health` 200 |
| A22 | PASS | PASS | re-run — config byte-equal across SIGKILL, both refusals live |
| A23 | PASS | PASS | re-run — one rescan finds the new repo, unreachable one retained |
| A24 | FAIL | **FAIL** | reproduced independently; see below |
| A25 | PASS | PASS | re-run — watermark, two rescans, new footprint |
| A26 | PASS | PASS | re-run — claim store untouched through the cycle |
| A27 | UNPROVEN | **UNPROVEN** | no terminal to close from an agent session; unchanged |
| A28 | PASS | PASS | five mutations land in markdown, read back through `git diff`, now over HTTP |
| A29 | PASS | PASS | stale write refused, file read back from disk |
| A30 | PASS | PASS | claim store byte-identical; `test-server-routes-board.sh` adds "never created" |
| A31 | UNPROVEN | **PASS** | per-card comparison against an independent `kb --show`; see below |
| A32 | UNPROVEN | **UNPROVEN** | both blockers still stand; see below |
| A37 | PASS | PASS | unchanged — no send route landed, module untouched |
| A38 | PASS | PASS | unchanged |
| A39 | UNPROVEN | **UNPROVEN** | unchanged; still a `bash` session, still unverified for a REPL |
| A40 | PASS | PASS | unchanged |
| A41 | PASS | PASS | unchanged — both sites still amended |
| A42 | FAIL | **FAIL** | reconfirmed; see below |
| A43 | PASS | PASS | now byte-identical **over HTTP** for three repo shapes incl. quarantine |
| A44 | FAIL | **FAIL** | `apply()` still raises `NotImplementedError`; see below |
| A50 | PASS | PASS | re-run; and a `POST /decisions` route now exists |
| A51 | PASS | PASS | re-run — counts computed from the log, 77-option red/green |
| A52 | UNPROVEN | **PASS** | full 17-file population with a positive control; see below |
| A53 | FAIL | **FAIL** | the corpus is still empty of mediated decisions; see below |

**A24 — reproduced, not relayed.** Built (A) a repo carrying **both** durable footprints
(`iahp-claims/` and `iahp-pm-coord.md`) outside every scan root and declared nowhere, and (B) a
repo with **no footprint at all** inside a scan root. `has_durable_footprint()` returns True for
(A) and False for (B); `discover_candidates()` returns (B) and **not** (A). `rescan()` draws its
candidate set from `discover_candidates(scan_roots)` ∪ declared paths
(`server_registry.py:317-319`), so a footprint still adds no repo — it only sets the `origin`
label at `:335-336`. Nothing in `E15.13` touched this, as expected. The part's headline mechanism
is still not the mechanism built, and its met-when still cannot tell the two apart.

**A31 — settled, by the cheap change that was named.** Started a server from the export against a
scratch clone holding this repo's real `docs/EPICS.md` and `docs/TODO.md`, fetched
`GET /projects/<key>/board`, and compared its per-card lane against `python3 _shared/kb_core.py --show` run
as a **separate process** over the same files: **115 cards compared, 0 disagreements**, with the
one symmetric-difference entry being the `(no cards)` placeholder in the empty `doing` lane. The
instrument was shown able to fail: a count-preserving permutation of two cards between lanes —
invisible to the old count comparison, which this replaces — reports 1 disagreement while every
per-lane count stays identical. The met-when's two named surfaces (`kb --show` and the HTTP view)
now both exist and agree card by card.

**A32 — UNPROVEN, and the first blocker is still the structural one.** `.agents.json` at this SHA
declares no `harness` and no `visual-tester` key, so the recorded `available: false` remains the
true answer. But there is still **nothing rendered to judge**: `iahp_server.py:265` sends
`application/json` and nothing else, and a repo-wide search of `iahp_server.py`, every
`server_*.py` and every `server_routes/*.py` for `text/html`, `<html`, `<!doctype` or a template
returns **zero hits**. `GET .../board` returns a JSON dict. So the criterion still has no subject,
not merely no instrument, and a 200 does not close it. · ledger row unchanged.

**A42 — reconfirmed at this SHA.** `skills/baseline/references/isolation.md:51-54` still states the
turn-boundary condition unconditionally ("delivers only when the pane's foreground process group
holds nothing but the shell or REPL *and* the rendered pane has been unchanged for a debounce").
Grepping the file for `degrad`, `heuristic`, `dry.?run`, `unverified`, `claude session` and
`thinking without` returns **no match**. The design still records the opposite at
`docs/e15-server-design.md:1608-1614` — for a REPL the first conjunct "cannot discriminate", the
answer "rests on pane stability alone", `Boundary.degraded` says so, "a session thinking without
emitting for longer than the debounce reads as idle. That is not solved", and "the foreground
conjunct is verified for a shell session and **unverified for a live Claude session**". `server_send.py`
carries both the `degraded` flag (`:112`, `:215-232`) and `dry_run: bool = True` (`:357`, `:378`).
**The amendment is overstated.** Its mechanism and its narrowing (hand-run `send-keys` still
refused) are sound and A41 stands; its *scope statement* claims a two-condition guarantee where
one condition is inoperative for exactly the session type the doctrine governs, and discloses
neither that nor the dry-run default. One added clause in `isolation.md` clears it.

**A44 — `apply()` is still `NoReturn`.** `server_reap.py:166-191` raises `NotImplementedError`
after the gate, and `POST /reap/<repo>/apply` with a valid token returns 500
(`test-server-routes-reap.sh`: "gate passes, 500 (not implemented)"). The gate itself is now
exposed and all three of its refusals hold over HTTP. A44 `Covers` the part's **opening
sentence** — "Run `/reap` … against a chosen project from the server" — and that sentence is not
delivered, so the criterion stays FAIL and is not lowered. The part's own *met-when* is narrower
than this criterion's `Covers` and is separately satisfied (A43); that split is the finding, and
it is reported to `/pm` rather than resolved here.

**A52 — settled by this pass's own enumeration, with the control the suite lacks.** Population
stated and mechanically enumerated: **17 files** — `iahp_server.py`, nine `server_*.py` and seven
`server_routes/*.py`, i.e. every file the server loads, including the four the `c1469aa`
population omitted. Case-insensitive `laya` appears in exactly two: `server_decisionlog.py` and
`server_routes/decisions.py`. Every occurrence in both is **carriage or refusal**, not a gate —
`decided_by` naming laya is refused (`server_decisionlog.py:237`), a suggestion rides along
labelled with its confidence and must be one of the declared options (`:243-248`). The three
destructive verbs (`server_sessions.terminate`, `server_reap.apply`, `server_board.remove`) are
in the population and in files with no `laya` occurrence at all. **Positive control taken**: a
copy of `server_board.py` with one `laya_suggestion` line appended is caught by the same grep, so
the empty result means absent rather than broken — the control the project's own check still does
not have. *Owed tooling, not a blocker:* the suites' own populations remain split across two files
and still omit `iahp_server.py`, and neither carries the positive control. Worth closing cheaply;
it no longer gates the verdict. · ledger row may be removed.

**A53 — FAIL, and the reason is now sharper than at `c1469aa`.** A `POST /decisions` route exists,
so a decision can be *recorded over HTTP*. But the only caller of `record_decision()` anywhere in
the server is that route handler (`server_routes/decisions.py:198`) — a grep of
`iahp_server.py`, every `server_*.py` and every `server_routes/*.py` finds no other. And a search
for any function that ranks, flags, raises or stalls returns **nothing**: the server still
decides nothing and therefore mediates nothing. The met-when is about the corpus, the corpus is
empty of real decisions by construction, and the epic's own build note diagnosed exactly this.
What landed is a recording *surface* for a client, which is not the same thing as the server
recording "each decision **it mediates**".

---

## Scope addendum 2026-10-03 (third) — E15.15, the deleting verb (A81–A83)

*(Appended. `A44` above was **amended in place** and `A32` **retired in place** in the same pass —
both were edits to criteria whose *requirement* changed, with the reason and date in their own
`Verdict` lines, per `skills/qa/SKILL.md § Global Constraints`. Nothing else above was touched. Heading
deliberately not of the form `### A<number>`.)*

**Why these exist.** `E15.15` was cut 2026-10-03 as the second half of the A44 edit, carrying the
promise E15.6's opening sentence used to make. It is unbuilt, so these are pre-dispatch criteria
derived from its own **DONE / PROVEN BY / STOPS WHEN**. A44 covers its first DONE clause; these
cover the other three, because a part whose done-means is only partly covered is the gap that
produced E15.13 and there is no reason to repeat it one part later.

**Read these before dispatching E15.15.** It is the only part in E15 that deletes, and all three
criteria below are refusals. A refusal is cheap to fake and expensive to get wrong, so each names
the red that must be shown on the real subject.

### A81 — A preview that has gone stale between issue and apply is refused, not reconciled
Covers:    E15.15 DONE ("a preview that has gone stale between issue and apply is **refused** with
           the reason, not reconciled") · PROVEN BY ("Staleness proven by **moving the repo
           between preview and apply** … and reading the refusal back") · STOPS WHEN · E15.15
           ("A token proves *a preview was issued*. **It does not prove the preview is still
           true**")
Method:    gesture — move the repo between preview and apply, then read the refusal
Check:     In a throwaway repo, call `preview(repo)`, then move the repo in each of two ways the
           part names — add a commit to a candidate branch, and dirty a worktree — then call
           `apply(repo, token)` with the still-valid token. Required each time: a refusal whose
           reason names staleness, and the repo's refs **unchanged** afterwards.
Evidence:  the refusal text naming staleness, **and** the repo's branch and worktree list read
           back after the refusal showing nothing was removed. The second half is the one that
           matters: a refusal that returns an error and deletes anyway is the failure mode, and
           the error message alone cannot distinguish it.
Red-proof: the red is the unmoved case and it must be shown in the same run — preview, apply with
           nothing changed, and the apply proceeds. Without that, a function that refuses *every*
           apply passes this criterion, which is the cheapest way to fake a refusal.
Ran-on:    as declared — `minion-watch/icebox/tests/test-server-reap-apply.sh` §§ 2, 2b, with § 1 as the
           required unmoved control, all in one run
Verdict:   PASS — 2026-10-08 · **both** moves the criterion names were exercised, which the
           first pass had not done. § 2 adds a commit that lands a new branch between preview
           and apply; § 2b dirties the very checkout the preview had just called disposable —
           the live-session case. Each refuses with `StalePreview`, and in each the refs are
           read back afterwards: no branch deleted, no worktree removed, and in § 2b the
           uncommitted work still on disk. The refusal names what moved (`newly listed:
           worktree-appeared-later`) rather than saying only "stale".
           The criterion own red — "preview, apply with nothing changed, and the apply
           proceeds", required in the same run so a function that refuses everything cannot
           pass — is §§ 1 and 1b, which delete. `--mutations` adds a stronger one: with this
           gate removed the § 2 case deletes a branch the preview never named.
           **Judged by the agent that built it** — see A44 verdict.
           **First pass was UNPROVEN:** only the added-commit move was tested; no fixture had
           a worktree to dirty.

### A82 — A quarantine row cannot be deleted by this path at all
Covers:    E15.15 DONE ("a `quarantine` row cannot be deleted by this path at all") · E15.15
           ("A `quarantine` code is **adjudication, never ordinary stranded work**, and must not
           be deletable by this path") · STOPS WHEN ("a quarantine row was refused") ·
           `skills/reap/SKILL.md`, which owns the code vocabulary
Method:    gesture — preview a repo holding a quarantine branch, apply, read what remains
Check:     Use a repo carrying a quarantine branch — the same third fixture shape A43 already
           exercises — call `preview(repo)`, then `apply(repo, token)`, and read back whether the
           quarantine branch survived. Required: it survived, and the refusal names the
           `quarantine` code rather than a generic failure.
Evidence:  the quarantine branch still present in `git branch` after the apply, read from the repo
           rather than from the apply's response. The code named in the refusal is the second
           half: "refused for some reason" does not prove adjudication was recognised, and a
           generic refusal would also pass if the apply happened to fail for an unrelated cause.
           **Amended 2026-10-08 — the mechanism changed, so where the code is named changed with
           it.** There is no apply-time refusal to carry the code: `worktree-reap.sh` sets a
           non-empty `keep` for every `wip/quarantine/*` branch and `continue`s past its delete
           block, so a quarantine row is never a candidate and nothing is refused at apply time.
           The code is named in the **preview**, as `needing_adjudication` carrying the literal
           `quarantine` code. That satisfies this line's stated concern by the same two
           observations it asked for — adjudication was recognised **by name**, and the
           same-run control below rules out "the apply happened to fail". Amended because the
           implementation is structurally stronger than the mechanism this line assumed, not to
           make a failing check pass; E15.15 DONE ("a quarantine row cannot be deleted by this
           path at all") is unchanged and is what the verdict is against.
Red-proof: an ordinary stranded branch in the **same** apply must be deleted in the same run. That
           is what distinguishes "quarantine is protected" from "this apply deletes nothing", and
           it is the only form of this red that can fail for the right reason.
Ran-on:    as declared — `minion-watch/icebox/tests/test-server-reap-apply.sh` § 3, reusing the repoC shape as
           this criterion asked
Verdict:   PASS — 2026-10-08 · the quarantine branch survives the apply, read back from `git`
           rather than from the response, and the criterion own red is in the same run: an
           ordinary spent branch in the **same** apply is deleted, so this is "quarantine is
           protected" and not "this apply deletes nothing". The `quarantine` code is named —
           see the amended Evidence line for where, and why that moved.
           **Judged by the agent that built it** — see A44 verdict.

### A83 — The apply acts on the relayed rows, never on rows it recomputed
Covers:    E15.15 DONE ("no verdict is computed server-side — the rows acted on are the rows
           relayed") · E15.15 ("the apply must act on rows it was given rather than rows it
           recomputed") · STOPS WHEN Give up when ("2 passes where staleness cannot be detected
           without the server computing a verdict of its own")
Method:    read-back — the rows the apply acted on, against the rows the preview relayed
Check:     Capture the preview's relayed rows, then apply, and confirm the set of things deleted
           is a subset of the candidates named in **those** rows — not of a set re-derived at
           apply time. Separately, confirm no second verdict computation exists on the apply path
           by enumerating it, with the population stated.
Evidence:  the deleted set compared against the captured preview rows; plus the enumerated apply
           path showing no call that re-runs classification. Distinct from A43, which proves the
           **preview** relays byte-identically — this is about what the **apply** acts on, and a
           faithful relay followed by a re-deriving apply would satisfy A43 and fail this.
Red-proof: the part names the discriminating case itself: `git rev-list` counts SHAs, so a
           squash-landed branch reads as unlanded while `git cherry` marks it already landed. A
           repo with a squash-landed branch is the fixture — an apply that re-derives deletes it,
           an apply that acts on the relayed rows does not. Calibrated against the reaper's own 45
           cases rather than invented here.
Ran-on:    as declared — `minion-watch/icebox/tests/test-server-reap-apply.sh` § 4 (squash-landed fixture) and
           § 4b (the enumerated apply path)
Verdict:   PASS — with the mechanism disclosed because it is not the one this criterion
           assumed — 2026-10-08. The deleted set equals the preview relayed reapable set in
           every case run, including the squash-landed fixture this criterion names as the
           discriminator, and `unexpected` (anything deleted that the preview did not name) is
           empty throughout. § 4b enumerates the apply path by AST with its population stated:
           the only functions `apply()` calls are `raw`, `raw_apply`, `_parse`,
           `_describe_drift` and four result/exception constructors — none classifies — and the
           module has exactly two `subprocess.run` sites, the dry run and the script own
           `--apply`.
           **The disclosure, so a reader can object rather than discover it:** `apply()` does
           re-invoke `worktree-reap.sh`, so the deletion set is produced at apply time rather
           than read out of the stored rows. What makes it equal to the relayed set is the
           staleness gate — any difference between the stored porcelain and a fresh dry run is
           refused before anything is deleted. So the harm this criterion guards against (acting
           on a set that differs from what the operator was shown) cannot occur, but it is
           prevented by enforced equality rather than by acting on stored rows. If that
           distinction matters to a later reader, this is the line to re-open.
           **The anticipated conflict did not arise.** This criterion was authored as the
           detector for E15.15 own give-up condition — "staleness cannot be detected without the
           server computing a verdict of its own" — and it is not triggered: both sides of the
           staleness comparison are the script own output, so detecting drift required no
           server-side verdict and A81 and this criterion are both satisfied by the same design.
           **Judged by the agent that built it** — see A44 verdict.

---


## Scope addendum 2026-10-15 — E19, the console judged on pixels (A123–A131)

**E19 carried no criterion at all** (`grep -n 'E19' docs/ACCEPTANCE.md` → no hits before this
addendum), so all five parts were unjudgeable: a part with no criterion cannot be closed. Authored
from the epic section alone, never from the implementation — `server_agentstate.py` and
`console-capture.mjs` already exist and criteria read off them would be criteria shaped to pass.

**Rungs are named by tier, never by product.** Everything here runs on `.agents.json →
harness.engineTiers`: `console-l0` (pixels, 1440×900 dpr-2, headless), `console-contract` (route
contract, no browser) and `server-http` (route behaviour over HTTP). No criterion names an engine,
because `harness` owns that and a criterion naming one is wrong the week it changes.

**Nothing is installed to reach a rung, and the measurement says none is needed.** The
`console-l0` probe was re-run while authoring and the engine launches (`node --input-type=module
-e "…chromium.launch({headless:true})…"` → ok). **So there is no BLOCKED criterion in this
addendum and none was manufactured** — the load-bearing rule is that a missing tool is a finding
written *into* the criterion, not a licence to go shopping, and here nothing is missing.

**One present-state measurement the first commission will hit, recorded so it is not mistaken for a
layout defect.** `minion-watch/icebox/console/src/ConsoleShell.ts` (mtime 12:58:58) is newer than the newest file in
`minion-watch/icebox/console/dist` (`main.js`, 11:37:55), so `console-dist-current.sh:29-36` **refuses** on this tree
and every perceptual check below is unrunnable until the bundle is rebuilt with the repo's own
`just console-build`. E19.1's own STOPS WHEN names this shape of thing — *"a rung that cannot
launch — it reads as a layout problem and is not"* — and here it is neither: the rung launches and
the guard is doing exactly what it was written to do. The working tree is clean at `41e1af7`.

**Containment, stated once and binding on every criterion below.** 4247 is the operator's own
server (`harness.reservedPorts`): nothing here binds it, drives a mutating flow against it, or
stops it. Every server-driven check takes its port from `harness_port()` out of
`harness.agentPortRange` and its scan root from a temp dir, and `minion-watch/icebox/tests/test-console-fixture.sh` is
what supplies both (it proves the port is free before returning it, `:42-48`). Anything reading a
transcript or a per-agent registry does it under a redirected `HOME` in a throwaway dir —
`server_agentstate._config_roots()` (`minion-watch/icebox/server/server_agentstate.py:242`) resolves through
`Path.home()`, so a fixture HOME is a real containment boundary, not a hope. A132–A136 start only
tmux sessions their own suite names with its own pid and kill only those.

**Two contradictions found in the source text, and NEITHER is written into a criterion as a
lower reading.** QA may not edit `docs/EPICS.md` and may not lower a criterion to make a part
close; both are reported here for `/pm`.

1. **E19.1's nine domains are not the instrument's eleven, and one of the nine has no capture
   state at all.** `minion-watch/icebox/console/drivers/console-capture-manifest.mjs` declares **eleven** domains — `home:23`,
   `setup:28`, `board:33`, `sessions:55`, `servers:60`, `worktrees:67`, `apocrypha:72`,
   `schedule:77`, `connectors:82`, `laya:87`, `usage:92`. E19.1 names nine, of which **eight
   exist**; **`decisions` does not**, because the decision list is not a nav domain — it is a
   section inside the access panel (`minion-watch/icebox/console/src/panels/access.ts:356`, per E15.28's "Apocrypha,
   worktrees, and decisions, used from the page"). Meanwhile three captured domains (`home`,
   `servers`, `usage`) are named by no part of E19. **The consequence is concrete: the ninth
   verdict has nothing to judge, and a reader who assumed the two lists agreed would score an
   absent domain as a clean one.** This is the same class as E19's own opening confession —
   `grep -c "DetailPanel\|hasDetail" minion-watch/icebox/console/src/panels/board.ts` → 0, reported as "no detail pane"
   when `renderBoardDetail` existed all along — except that here the count is on the *requirement*
   side. A123 therefore grades the epic's nine **and** makes enumerating the manifest against them
   part of the check rather than an assumption.
2. **F2's give-up condition has already been answered, and not by the user.** E19.4 says F2 "needs
   a design decision, not a fix — … `DESIGN.md` sets no contrast target, so there is no rule to
   point at. If the decision is the user's, say so and stop." **`docs/DESIGN.md:115-134` sets one,
   measured and reasoned**: it records 1.77:1 for `border.default` on the canvas and **1.25:1 for
   the list/detail split**, names **WCAG 2.2 SC 1.4.11's 3:1** as the standard being missed, decides
   to keep the edge quiet, and states the trade (*"Below 3:1 the split is not reliably perceivable
   on a low-quality display, so a reader who needs the pane boundary told explicitly must get it
   from the heading"*) — that is a decision with an owner, a reason and a stated cost, not an
   absence. **So F2's correct verdict is `owned`, and a criterion that demanded a fix would push
   a change against a recorded decision.** A130 says so.

**One stale citation, recorded because E19.4 grades findings by `file:line`.** E19's preamble
places `renderBoardDetail` at `minion-watch/icebox/console/src/panels/board.ts:137`; on this tree it is at **`:158`**
(`grep -n renderBoardDetail` → one hit). The file moved; the finding did not.

### A123 — Every domain E19.1 names carries an L0 verdict on real-state pixels, and the population is enumerated rather than assumed
Covers:    E19.1 DONE 1 ("Every domain captured against a server holding real state — not an empty
           one, since `T-CONSOLE-CAPTURE-REAL-STATE` closed on exactly that defect") · DONE 2 ("An
           L0 verdict per domain, from an agent that did not build the page, on decoded pixels") ·
           PROVEN BY ("`minion-watch/icebox/console/drivers/console-dist-current.sh` before anything is driven"; "verdicts come
           from pixels, never `getComputedStyle`")
Method:    perceptual — tier `console-l0` (`.agents.json → harness.engineTiers`), page-scope stills
           at the declared 1440×900 dpr-2. **Capture at the session's tier, judge at `advanced`** —
           a capture judged by an underpowered model reports "looks correct" because the page
           rendered *something* (`skills/tester/visual-channel.md § Model tier`), which is the visual
           analogue of a green suite.
Check:     Run `minion-watch/icebox/console/drivers/console-dist-current.sh` first and **let it refuse if it must** — a stale
           bundle judges last build's code and reports green on it. Stand up
           `minion-watch/icebox/tests/test-console-fixture.sh <out>` (own port, temp scan root, never 4247) and drive the
           nine domains E19.1 names: `board`, `setup`, `sessions`, `worktrees`, `apocrypha`,
           `schedule`, `laya`, `connectors`, `decisions`. **First enumerate the capture states out
           of `minion-watch/icebox/console/drivers/console-capture-manifest.mjs` and lay them against those nine, name for
           name — the comparison is the check**, because a verdict for a domain that was never
           captured is indistinguishable from a verdict for one that was. Then have an agent that
           did not build the page judge each capture against a written intent sentence for it.
Evidence:  (a) the two lists side by side with every gap named, not reconciled; (b)
           `test-console-fixture.sh:155-162`'s own line naming ≥2 registered projects — the guard that
           refuses to capture a state it did not reach, which is what "real state" means here;
           (c) one verdict per domain, each carrying the judge, the capture path, the intent
           sentence, and the verdict **read off decoded pixels** — never `getComputedStyle`, which
           is pre-composite and once hid a 25%-darker rendered band behind a matching token;
           (d) `Ran-on` naming the rung **and** its engine, because "it passed" without the engine
           is not a result.
Red-proof: demonstrated, and it came from this very capture. `frame-00-shell` and `frame-01-home`
were byte-identical, and `frame-03-board-empty` and `frame-03-board-list` were byte-identical —
two declared states that never changed the page, while the runner said MATCHED. `_shared/
console-capture.mjs` now fingerprints each state's **content** and reports a state matching its
predecessor as MISSING; injecting a phantom state returns DIVERGE naming the duplicate
(2026-10-12, on the real runner). **Hashing the PNG was the first attempt and it cannot work** —
the top bar's liveness clock ticks every 10s, so two shots of an unchanged page differ and every
digest is unique: a byte-identity check measures the clock.
Ran-on:    perceptual, tier `console-l0` — as declared; engine headless chromium via playwright 153.0.8010.12 at the declared 1440×900 dpr-2; judged by `/qa` at `advanced` on decoded pixels, capture by the fixture
Verdict:   DIVERGE — 2026-10-18 · the population comparison the Check names fails: `minion-watch/icebox/console/drivers/console-capture-manifest.mjs` declares 11 domains, the nav offers the same 11, and E19.1's `decisions` is in neither, so 8 of 9 carry a pixel verdict and the ninth has nothing to judge · 3 of the 11 frames were shot mid-read (Worktrees "reading the preview…", Apocrypha "reading…", Laya "reading"), so those verdicts describe a loading state · real state held: the fixture's own line "2 project(s) registered" · captures under `a123-run1/populated` · /pm for the domain list, /coder for the capture's readiness wait

### A124 — The shell judged as one flow, because that is where the finding lives
Covers:    E19.1 DONE 3 ("One verdict across the shell as a **flow**, not eleven frames: `E18.2`
           did this and the finding lived in the *sequence*, not in any single domain")
Method:    perceptual — tier `console-l0`, a driven sequence at the declared dpr-2, judged as a
           whole rather than frame by frame (L2's before/after shape, L0 fidelity).
Check:     Drive the shell as **one** sequence — navigate domain to domain in the order a person
           would, capturing as you go — and judge the sequence: the verdict states what the
           *transitions* do, and it is permitted to name a defect no single frame shows. Record the
           ordered frames the verdict refers to.
Evidence:  the frame sequence with its order preserved, the flow's intent written **as prose** and
           not as selectors, and a verdict that names at least the transition it was judging. A
           per-frame roll-up does not discharge this: nine domain verdicts can all be MATCHED while
           the flow is broken, which is the finding E18.2 produced.
Red-proof: **the check that would pass without this criterion.** Grade the same nine PNGs nine
           times and A123 passes completely while nothing has been said about the sequence — so the
           red is the *absence* of a flow verdict, and it is real rather than theoretical. The
           second half: a flow run whose frames are captured out of order, or judged from an
           unordered directory listing, must fail, or the verdict is measuring a set and calling it
           a journey.
Ran-on:    perceptual, tier `console-l0` — as declared; same rung and engine as A123; 17 ordered frames from one server process (pid 87576), judged as a sequence
Verdict:   PASS — 2026-10-18 · `minion-watch/icebox/tests/test-console-shell-sequence.sh` drove 17 steps, 17 passed / 0 failed, and the verdict names the transition it judged: 02 (Home count clicked) → 03 (Worktrees, head `1`, reaper's own "1 reapable — every seat is clear") → the row selected → a detail naming `spent/landed-work` with verdict/code/reason/repo and a preview token, none of which the prior frame carried; 17-return-worktrees shows the same row and count with the detail reset to "no row is selected", so crossing the shell changes nothing a screen said · order preserved in the filenames and `drive.json` · evidence `a124-flow/01…17`

### A125 — Nine domains, three axes, judged on the captures — and no finding left without an owner
Covers:    E19.2 DONE MEANS ("every finding triaged on all three axes, each fixed or owned with a
           reason") · STOPS WHEN ("zero unowned findings across the three axes") · PROVEN BY ("the
           audit runs against E19.1's captures, not from reading the source")
Method:    inspection — `/designer`, on A123's captures. **Not rung 1 and deliberately so**: the
           deliverable is a triage, not a pass or fail on the pixels; the pixels are the *subject*,
           not the verdict. The three axes are graded separately because they fail differently — a
           functional defect throws, an interface defect misleads, a cohesion defect is only visible
           in the flow.
Check:     Take A123's nine captures and, for each domain, record a verdict on **all three axes
           separately** — function, interface, cohesion — each citing the pixels it was read from.
           Then take every finding the audit produces and require each to be fixed or owned.
Evidence:  the **9 × 3 grid with a recorded verdict in every cell**, reported as
           `N domains × 3 axes / N cells judged / N cells unjudged`. A cell left blank is reported
           as unjudged and is never counted as clean. Each finding then carries axis, domain,
           where on the pixels, and either its fix (with the commit) or a **named owner and a
           reason**. The denominator is the point: a list of findings with no grid behind it cannot
           be told apart from a list of findings someone found in the two domains they liked.
Red-proof: **present state, measured 2026-10-15.** The audit run on source instead of pixels is the
           mutation this epic names, and it is live right now: `minion-watch/icebox/console/src/ConsoleShell.ts` is
           newer than the newest file in `minion-watch/icebox/console/dist`, so an audit that skipped
           `console-dist-current.sh` would read code that is not what the page renders. This
           project has paid for `minion-watch/icebox/console/src` versus `minion-watch/icebox/console/dist` drift twice. The stronger half
           is the cohesion axis: it is invisible in any single frame, so an audit that grades per
           domain rather than across the sequence cannot produce it — and A124 is what supplies
           those frames.
Ran-on:    inspection over A123's captures (rung `console-l0`), plus A124's 17-frame strip for the cohesion axis
Verdict:   DIVERGE — 2026-10-18 · the grid is **8 domains × 3 axes / 24 cells judged / 1 row unjudged** (`decisions` has no capture, and an unjudged cell is never counted clean) · interface findings read off the pixels and carrying **no owner**: the bare `0` head for a state that was never read (Sessions, Usage), F4's three ragged input edges in `frame-09-connectors.png`, F7's weight-only head rhythm in `frame-03-board.png`, F8's top-of-column jump between Home/Setup and Laya/Usage, F9's head rule stopping at the detail boundary · function: the E19.3 pane renders `not reported` for six served fields (see A127) · cohesion: the flow itself is sound (A124 PASS), but the two harnesses on the same rung **disagree about whether the page had settled** — the sequence asserts "no step ended with a screen still saying 'reading'" and passes, while the capture photographs three such screens · /coder

### A126 — Six per-agent fields, each served from the machine or named absent — never dropped, never derived
Covers:    E19.3 DONE 1 ("Each of the six fields either reads back from a fixture server, **or** the
           measurement says it is not obtainable and why. **A field is not silently dropped because
           it was hard**") · DONE 3 ("A red-proof per field") · PROVEN BY ("curl each field off a
           running fixture, then the same field off the page, and they agree") · E19.3a ("every
           answer carries `read_at` AND `source_path`") · E19.3a ("it **must refuse rather than
           guess**")
Method:    read-back — `GET /sessions/<name>/agent` over HTTP against a fixture server, cross-read
           against the raw transcript the route itself read. The rendered half is A127's, on the
           same run.
Check:     Point the route at a fixture session whose transcript carries **known** values for all
           six — model, reasoning effort, tokens in/out, branch, last message, prompt. For each,
           read the value twice: once off the route, once off the same field as the page renders
           it. Then move the transcript's mtime past the staleness threshold and read again. A
           field with no value must come back as a **named absence**, never a blank, and a genuine
           zero must render as a zero.
Evidence:  the six-row table — name, `kind` (`value` | `absent`), the value or the **absence code**,
           `source_path` and `read_at` for every row including the absent ones — plus the route's
           bytes and the page's bytes agreeing field by field. Plus the staleness case answering
           `transcript_too_old` with the stale file's values **absent from the payload entirely**.
           Per-field red: name the fixture value that field was read back against wrong.
Red-proof: two, and one is already built. **(a)** The staleness half — serve the stale transcript
           instead of refusing it and the criterion goes red on provenance, because a pane showing a
           number from ten hours ago while calling it *this session* is the defect E19.3a's join
           paragraph exists to prevent. **(b)** The discipline half, from this epic's own opening:
           a field reported absent because nobody looked for it looks exactly like a field proven
           unobtainable. **The built module red-proves this at the token key already** —
           `minion-watch/icebox/tests/test-server-agentstate.sh:321-347` rewrites the one line `_dedup_key()` owns to
           return `record.get("uuid")` and **refuses the run if the sed changed nothing**, so a
           no-op mutant cannot pass as a proof.
Ran-on:    read-back over HTTP against a fixture on its own `harness_port`, cross-read against the raw JSONL; plus `minion-watch/icebox/tests/test-server-agentstate.sh` (its own fixture) for the reds
Verdict:   DIVERGE — 2026-10-18 · **the route half is proven; the page half is not.** `GET /sessions/qa-claude-b26854/agent` → 200, `joined: true`, attribution "cwd + newest mtime (heuristic: no pid -> sessionId binding exists)"; the six-row table read off the route against known fixture values: model `qa-model-two` (the last REAL model, not the `<synthetic>` record after it) · reasoning_effort `high` (not the string `null` the last real record carries) · branch `qa-branch` from `git rev-parse` at the pane cwd · tokens `410` · last_message · prompt `THE TYPED OPENING PROMPT` (the typed selector, not the system blob preceding it) · every row carries `read_at`, values carry `source_path` · `tokens_tool_reported` answers `tool_token_totals_not_obtainable` with the measured reason rather than a number · staleness demonstrated both directions today (10 h-old refused on every field with nothing leaked; the same fixture served with the threshold neutralised) · **the Evidence also requires the route's bytes and the page's bytes to agree field by field, and they do not** — that disagreement is A127's finding, so the criterion is DIVERGE with the route half closed by the evidence above · /coder

### A127 — A session row is selected and its agent pane renders the six fields on the pixels
Covers:    E19.3 DONE 2 ("A detail pane beside the Board, where a row can be selected and read") ·
           **assumption recorded** — "beside the Board" read as *the sessions list*: the six fields
           are per-session, and the Board's pane is a **card** detail (`minion-watch/icebox/console/src/panels/
           board.ts:158`), which cannot show a session's model
Method:    perceptual — tier `console-l0`, **two channels on one drive**. The structural record is
           the request the selection makes; the perceptual channel judges the pane's pixels against
           a written intent sentence. A disagreement between them is the headline, never averaged.
Check:     On A126's fixture, select a session row and judge the pane that appears beside the list.
           Judge it against intent written as prose — *"the pane names the session it describes,
           and carries a labelled row for each of the six fields, with an unanswered field visibly
           unanswered rather than blank"*.
Evidence:  **both channels**, not one. Structural: the request the page actually made
           (`GET /sessions/<name>/agent`) and the fields the payload returned. Perceptual: a
           judge's verdict on the pane's pixels, naming each field as it renders. A pass from
           either channel alone is not a verdict on this criterion — and on a rendered surface that
           is exactly the rung substitution QA downgrades automatically.
Red-proof: **this console's own history, measured.** The Board pane rendered *"no card is
           selected"* while a grep reported the pane did not exist — a symbol read, not a pixel. The
           same class is live in the capture itself: `frame-03-board-empty` and
           `frame-03-board-list` were byte-identical while the runner said MATCHED. So a run that
           records "the request was made and the payload had the fields" passes every structural
           check and misses this criterion entirely — which is the criterion's reason to exist.
           The in-criterion discriminator: a field the payload reports absent must appear on the
           pane as its named absence, never as a blank or a zero.
Ran-on:    perceptual, tier `console-l0` — **as declared, no rung substitution**; `just console-build`
           re-run first (peers have been landing console-adjacent commits) and
           `minion-watch/icebox/console/drivers/console-dist-current.sh . a127-rerun` accepted before anything was driven.
           Headless chromium via playwright at the declared 1440×900 dpr-2. **Two fixture runs,
           each on its own `harness_port` out of `agentPortRange`, its own temp scan root and its
           own throwaway `HOME`/`CLAUDE_CONFIG_DIR`; 4247 neither bound, driven nor stopped.**
           The stock `test-console-fixture.sh` still cannot reach this pane — confirmed a second way
           today: it writes `server.scanRoots` and no `server.managed`, so the page's Sessions
           frame reads *"No managed roots are configured…"* over **zero** rows (photographed,
           `evidence/…-list.png`). Fixture = a real tmux session whose pane cwd is a managed
           project, plus a synthetic Claude transcript recording that cwd. Run 1 (`values`) gives
           the six fields known values; run 2 (`absent`) makes five of them unobtainable, which is
           this criterion's own discriminator. Both channels on each drive: the network record of
           `GET /sessions/<name>/agent` and the pane's decoded PNGs.
           **One harness fact recorded because it nearly produced a false BLOCKED:** the rung's
           declared probe is spawned with the CALLER's cwd, and playwright resolves from a
           node_modules *above* this checkout — run from a temp dir the probe fails
           `ERR_MODULE_NOT_FOUND` and `openPage` exits 3. The rung was available; the cwd was
           wrong. No tool was installed to reach it.
Verdict:   DIVERGE — 2026-10-18 · **`89f873b` is a real fix and it is half the fix; the criterion
            does not pass and the same defect class survives one level down.** Structural, run 1:
            the page made `GET /sessions/qa-claude-82234/agent` → **200** with `joined: true` and
            seven fields — `model` `qa-model-two` · `reasoning_effort` `high` · `branch` `qa-branch`
            · `last_message` `SECOND ANSWER - the last message` · `prompt`
            `THE TYPED OPENING PROMPT` · `tokens` `432` · `tokens_tool_reported` **absent**
            (`tool_token_totals_not_obtainable`), every one carrying `read_at` + `source_path`.
            Perceptual, read off decoded pixels in `03-pane-detail.png` / `04-pane-clip.png`: the
            pane names `qa-claude-82234` and renders **four of six** now real — `model
            qa-model-two` · `branch qa-branch` · `last message SECOND ANSWER - the last message` ·
            `prompt THE TYPED OPENING PROMPT` — and **the provenance line now appears**
            (`read 2026-10-18T20:52:04Z · …/qa-fixture-transcript.jsonl`), which never rendered
            before. **Three of the six still read a bare `not reported` while the route serves a
            value for each**: `reasoning`, `tokens in`, `tokens out`. Cause, measured rather than
            guessed: the panel asks for `effort`, `tokens_in`, `tokens_out` and the route has
            never returned those — it serves `reasoning_effort`, `tokens`,
            `tokens_tool_reported`. So `89f873b` corrected `d.detail` → `d.fields` and left three
            more keys the route does not send. The in/out split is a genuine cross-surface
            disagreement, not a naming slip: the route serves ONE total and carries the four
            counters in `fields.tokens.detail` (`input 110, output 220, cache_creation 25,
            cache_read 77, total 432`), so the page cannot show two rows from what it is given —
            either the pane renders the total or the route serves the split · **the criterion's own
            discriminator, exercised on run 2's pixels and it HOLDS for every key that lines up:**
            with the payload reporting absences, `model`, `last message` and `prompt` each render
            `not reported — <code>: <reason>` (`no_model_field:`, `no_last_message:`,
            `no_typed_prompt:`) rather than a blank or a zero — so the named-absence half of
            `89f873b` is real · **and the finding's own sentence survives**: the three mis-keyed
            rows render the *exact* string `not reported`, byte-identical to what an unanswerable
            field renders, so a served field is still pixel-identical to an unanswered one for
            three of six · **also: `tokens_tool_reported` is served and the pane has no row for
            it**, so of seven served fields one is read under the wrong name, three more are never
            read, and four render · /coder

### A128 — The token figure is the deduplicated sum, against a stated total, with duplicates in the fixture
Covers:    E19.3a (**tokens in/out — "as a sum only"**, `assistant.message.usage`) · E19.3a STOP
           WHEN ("the token sum matches a stated total with duplicates present in the fixture") ·
           the load-bearing row: "a naive sum reads ~1.4-1.5× high … the rate is a property of the
           TRANSCRIPT, not a constant"
Method:    read-back — the route's total, the rendered figure, and a total **recomputed by hand from
           the raw JSONL** — three paths, none of them the one that produced the other two.
Check:     Build a fixture transcript with **N** assistant records over **M < N** distinct
           `message.id`, each duplicate byte-identical in its `usage` block, and **every record
           carrying a distinct `uuid`**. Read the token total from the route and off the page, and
           compute the expected total from the file yourself.
Evidence:  the stated total, **M and N**, the route's value, the page's value, and the recomputed
           total — all four equal, with N and M printed so the ratio is visible rather than
           asserted. Only the four top-level `usage` counters may be summed: `usage.iterations`
           restates the same request's tokens per internal iteration and `usage.cache_creation`
           restates the 5m/1h split, so summing either beside the totals charges the same tokens
           twice.
Red-proof: **already built, already demonstrated, and it is the sharp one in this epic.**
           `minion-watch/icebox/tests/test-server-agentstate.sh:321-347` copies the module, rewrites the ONE line
           `_dedup_key()` owns to return `record.get("uuid")`, aborts if the copy is byte-identical
           to the original, and then requires **the same stated-total assertion to fail** on the
           mutant. The trap it exists for is measured: 863 assistant records over 610 distinct
           `message.id`, 253 of them written more than once with byte-identical `usage`, and **0
           duplicated uuids** — so a "count distinct ids" check passes and the total is still wrong.
           **A red-proof on this criterion must assert the stated total, never a distinct count.**
Ran-on:    read-back over HTTP against a fixture on its own `harness_port`, cross-read against the raw JSONL by hand, plus the page's rendered figure from A127's same drive
Verdict:   DIVERGE — 2026-10-18 · three of the four numbers agree and the fourth does not. Fixture: **N = 5** usage-bearing assistant records over **M = 4** distinct `message.id` and **5 distinct `uuid`s** (so a distinct-id check would pass — the trap), one record's usage duplicated byte-identically. Stated total **410** (122 + 230 + 56 + 2). Route's value **410**. **Recomputed by hand from the raw JSONL with none of the route's code involved: 410.** Naive sum **640 = 1.56× the stated total**, the error E19.3a exists to prevent. `usage.iterations` (99 999) and `usage.cache_creation` (the 5m/1h split) are on the fixture and were **not** summed — 410, not ~40 k. **Red-proof demonstrated today rather than inherited:** the uuid-dedup mutant reads **340 against the stated 130**, and the suite prints "THE SAME ASSERTION FAILS on the uuid-dedup mutant" (50 passed / 0 failed). **The page's value is `not reported`** — the route's 410 is never rendered (A127), so the Evidence's "all four equal" is not met · /coder

### A129 — A grok or opencode session degrades per agent, and is not reported as nothing
Covers:    E19.3a ("**Also: 9 of 17 live panes are grok/opencode, not claude.** A per-*agent*
           surface must degrade per agent rather than report nothing, and grok publishes
           `~/.grok/active_sessions.json` with pid + cwd")
Method:    read-back — the same route, for a non-claude session, under a redirected `HOME`.
Check:     With `HOME` and `CLAUDE_CONFIG_DIR` pointed at a throwaway directory, publish a synthetic
           `~/.grok/active_sessions.json` entry carrying a pid and a cwd that match a live pane in
           the fixture, then read the route for that session. Require a **degraded per-agent
           payload** — what grok publishes — rather than an empty one.
Evidence:  the payload's shape, which fields are served, which are absent, and the **named-absence
           codes** for the rest. A payload that is entirely absences is reported as *nothing
           served*, which is the failure, not a partial pass.
Red-proof: **present state, measured 2026-10-15, and the conflict is named rather than settled.**
           `minion-watch/icebox/server/server_agentstate.py:50-53` states grok/opencode are out of scope, that
           `~/.grok/active_sessions.json` is "a different module", and that a session with no
           matching transcript "gets a named absence, which is the honest answer". **Searched for
           that other module: `grep -rn "active_sessions" --include=*.py --include=*.ts --include=
           *.mjs` over the tree returns exactly one hit — the docstring line that names it.** There
           is no reader. So today a grok pane receives claude's named absence, which is precisely
           what E19.3a forbids ("rather than report nothing"). **The epic and its own implementation
           disagree**, QA may not settle that, and the criterion is written against the epic —
           routed to `/pm` for the text and `/coder` for the gap.
Ran-on:    read-back over HTTP against a fixture on its own `harness_port`, `HOME` and `CLAUDE_CONFIG_DIR` redirected to a throwaway directory; the route's payload and the pane's pixels on the same run
Verdict:   DIVERGE — 2026-10-18 · a live pane inside a managed root, `~/.grok/active_sessions.json` published under the redirected `HOME` carrying that pane's pid and cwd — and **the payload is entirely absences**: all seven fields `no_transcript_for_cwd`, nothing at all from the file the epic names, `attribution_searched: 1`. By this criterion's own Evidence that is *nothing served*, which is the failure and not a partial pass · the pane says one line for the whole session, `no agent state: no_transcript_for_cwd` · **the reader does not exist, confirmed today**: `rg -n "active_sessions" -g '*.py' -g '*.ts' -g '*.mjs'` returns exactly one hit, `server_agentstate.py:51`, the docstring line naming it; no `.grok` reader exists in any module · the payload cannot even name the agent (`pane_command` came back `sleep`) · /coder for the gap, /pm for the epic text

### A130 — Each of the twelve findings is closed or owned, by id, and an open one is never counted as owned
Covers:    E19.4 STOPS WHEN ("each of the twelve is fixed or recorded with a named owner and a
           reason") · E19.4's table (F1, F2, F3, F4, F5, F6, F7, F8, F9, F10, F12)
Method:    inspection — the finding list against the tree and against A131's re-capture, id by id.
           The re-capture half is A131's commission; the two share one run.
Check:     For each of the twelve named findings, record exactly one of **fixed** / **owned** /
           **open**. Fixed needs the measurement or capture that shows it. Owned needs a **named
           owner and a reason** — and the reason has to point at something, not merely assert taste.
Evidence:  twelve rows, no row summarised as "the rest". **An open finding is reported as open**,
           never folded into a pass because nine neighbours closed. Where a row is `owned`, its
           reason must be readable — the reader must be able to open it and disagree with it.
Red-proof: **present state for the row the epic calls undecidable — and it is decided.**
           E19.4's give-up condition for F2 reads: *"F2 needs a design decision, not a fix — the
           list/detail split at 1.25:1 may be deliberate, and `DESIGN.md` sets no contrast target,
           so there is no rule to point at. If the decision is the user's, say so and stop."*
           **`docs/DESIGN.md:115-134` is that decision, made and recorded**: it measures 1.77:1 and
           **1.25:1**, names **WCAG 2.2 SC 1.4.11's 3:1** as the standard being missed, decides to
           keep the edge quiet, and states the cost (*"Below 3:1 the split is not reliably
           perceivable on a low-quality display, so a reader who needs the pane boundary told
           explicitly must get it from the heading rather than from the line"*). **So F2's correct
           verdict is `owned`, with a named reason a reader can open** — and the criterion must
           not have demanded a fix, which would push a change against a recorded decision. The
           in-criterion red is the other direction: a reason that cannot be opened (a preference, a
           ticket number, "as designed") fails here even when the row looks complete.
Ran-on:    inspection against the tree and against both capture runs (`a123-run1`, `a131-run2`), plus A124's 17-frame strip for F1; each `fixed` row cites the capture that shows it
Verdict:   DIVERGE — 2026-10-18 · **twelve rows were demanded and eleven ids exist** — E19.4's table names F1, F2, F3, F4, F5, F6, F7, F8, F9, F10, F12, and **F11 appears nowhere in the repo**, while the prose says "twelve findings" and "the ten product findings": one row cannot be named at all. Of the eleven — **fixed**: F1 (the Apply reason renders whole in `a124-flow/03-select-worktree-row.png`, no mid-word clip), F3 (`.ic-home-count` carries one `padding`; the `padding: 0` longhand that won by cascade is gone, and the pill reads symmetric on the pixels), F10 and F12 (`frame-02-setup.png`: the success sentence sits in a solid card, not the dashed unavailable box, and reads "2 projects registered from 1 scan root, with 0 managed projects."). **owned**: F2, exactly as this criterion's red-proof predicted — `docs/DESIGN.md:115-137` measures 1.77:1 and 1.25:1, names WCAG 2.2 SC 1.4.11's 3:1, decides to keep the edge quiet and states what it costs, so **E19.4's give-up condition for F2 is discharged and `owned` is the correct row, not `fixed`**. **open**: F4 (three ragged input edges, `frame-09-connectors.png`), F5 (Schedule fixed — the head reads "refused" in `frame-08-schedule.png` — but Sessions, Usage, Apocrypha and Worktrees still read a bare `0` for a state never read), F6 (Schedule's refusal is distinct; Sessions' "No managed roots are configured…" and Usage's "usage has not been read" still render like an empty list), F7 (`frame-03-board.png`), F8 (top-of-column jump between Home/Setup and Laya/Usage), F9 (the head rule stops at the detail boundary) — **six open, and an open row is reported open and is not counted as owned** · /coder, /pm for the F11 count

### A131 — The re-capture comes back with no DIVERGE on any domain this judgement named
Covers:    E19.4 STOPS WHEN ("and a re-capture returns MATCHED with no DIVERGE domain that this
           judgement named") · E19.4 ("Two of its findings were about the capture itself")
Method:    perceptual — tier `console-l0`, **A123's run repeated after the closures**. Grouped with
           A123, A124 and A125 as one commission; a second capture run is not a second criterion.
Check:     Re-run the nine-domain capture and judgement once the rows in A130 are closed or owned.
           Map each verdict back to the finding it was supposed to close, and require that no
           domain this judgement named comes back DIVERGE.
Evidence:  the second run's verdicts, each carrying the finding id(s) it closes; the capture
           directory's content fingerprints; and any DIVERGE named with **which judgement** it
           came from — a DIVERGE this judgement did not name is a new finding and is reported as
           one, not suppressed to keep the run green.
Red-proof: **the liveness clock, and why the fingerprint is content and not bytes.**
           `minion-watch/icebox/console/drivers/console-capture.mjs` fingerprints each state's **content** because hashing the
           PNG was tried first and does not work: the top bar's liveness clock ticks every 10s, so
           two shots of an unchanged page differ in a few pixels and every digest is unique — **a
           byte-identity check measures the clock and can never fail.** The matching red on the
           other side: a verdict set that goes green because the capture directory was empty is
           not a clean run, and `console-dist-current.sh` refuses a non-empty capture directory for
           exactly that reason — so the check must run it, not merely know about it.
Ran-on:    perceptual, tier `console-l0` — as declared; headless chromium via playwright at the declared 1440×900 dpr-2; the re-capture is A131's run, and the first capture's judgement was recorded before it ran
Verdict:   DIVERGE — 2026-10-18 · the re-capture (`a131-run2`, 2 projects, `console-dist-current.sh` accepted) returned the runner's MATCHED and **still carries a DIVERGE this judgement named**: `frame-00-shell.png` ≡ `frame-01-home.png` byte-identical inside the run (md5 f3306371; run 1's pair f5c0f045), the pair E19.4 recorded as fixed — the guard fingerprints `states`, and the shell frame is not one · **three domains are again photographed mid-read** (Worktrees "reading the preview…", Apocrypha "reading…", Laya "reading"), so their verdicts are about a loading state rather than the domain, and the E19.1 real-state requirement is unmet for them · also unmet: the manifest's `states` (including board's two) never ran at all, because `minion-watch/icebox/tests/test-console-fixture.sh:151,165` calls `console-capture.mjs` with **no manifest argument** and the runner then discovers domains from the nav — so the declared `waitFor` sets and the duplicate-state guard are dead code on the path this criterion runs · the stale-bundle half did hold: the guard refused nothing because nothing was stale, and the capture was of `dist`

## Scope addendum 2026-10-15 — E15.29, the flag that never decides (A132–A136)

**The part is built and routed here; `A53` is not re-graded by this addendum.** `A53` is E15.10's,
its met-when is about the corpus, and the party that built the surface feeding that corpus is the
wrong one to decide whether it is satisfied — E15.29's own closing note says exactly that.
**One discrepancy recorded rather than resolved:** `docs/ACCEPTANCE.md` carries A53 as **DIVERGE**
(`:1865`), while `docs/EPICS.md:3455` and `:4903` both say "**A53 stays FAIL**". Those are two
verdicts for one criterion. QA owns the verdict line and this file's DIVERGE stands unchanged —
flagged because a reader grepping the epic for a criterion's state will find a word the criterion
does not carry.

**These five are commissioned as one probe of `GET /questions` plus `POST /decisions`**, not as
five journey beats. QA does not run its own checks; where the `A#` is about an endpoint the
commission goes to `/tester probe`, carrying each `Check` and `Evidence` line in full so tester
receives a thing to prove rather than a document to believe.

**Two reasons the criteria name the ROUTE and not the module function**, both measured — this is
where a criterion earns its keep rather than relaying the built suite:

1. `minion-watch/icebox/tests/test-server-questions.sh` drives `server_questions` **in-process** (`:67-78`, `:118-124`,
   `:148-160`) and answers through `dl.record_decision()` **in-process** (`:189-206`). So the built
   suite is green against the Python functions while the HTTP surface — which is what an operator
   and the console actually meet — is unproven. A132, A134 and A135 go through the route for exactly
   that reason, and their red-proofs name the gap rather than implying the built suite covers them.
2. The suite asks every fixture against **the same machine state**, so **a cached list of questions
   would pass every assertion in it** (A134's red-proof). It is the one assertion the epic calls
   load-bearing that the built suite structurally cannot reach.

**Containment.** Every port from `harness_port()` out of `agentPortRange`; **4247 is the operator's
own server and is neither bound, driven mutatingly, nor stopped.** Sessions are tmux sessions this
commission names with its own pid, killed on exit; the repo and scan root come from
`fixture_mktemp`, which refuses a root that is or is inside a real checkout.

### A132 — A branch the reaper flags raises exactly one adjudication question, carrying the reaper's own words
Covers:    E15.29 DONE ("a repo with a quarantine branch raises one adjudication question per such
           branch") · PROVEN BY ("the reaper's own `--porcelain` rows for the quarantine case") ·
           E15.29 BUILT ("**`because` quotes the thing that raised it, and the suite checks that
           against the source**")
Method:    read-back — `GET /questions` against a fixture server, with the ground truth read
           **directly from `worktree-reap.sh --porcelain`** rather than from the question.
Check:     Build a repo carrying one `wip/quarantine/*` branch with stranded work **and** one
           ordinary stranded branch that the reaper does not flag for adjudication. Read
           `GET /questions`. Then read the reaper's own `--porcelain` row for that branch. Then
           point the same server at a clean repo and read again.
Evidence:  the question's `type` (`quarantine_adjudication`), `subject` naming the quarantine branch,
           `options` equal to `skills/reap/SKILL.md`'s own three, and a `because` **byte-equal to the
           reaper's reason text for that branch**. Plus: the ordinary stranded branch produces no
           question of that type, and a clean repo produces none at all. The option set is read,
           not composed — `skills/reap/SKILL.md` owns the vocabulary and the server relays it.
Red-proof: the ordinary stranded branch **is** the control, and the string comparison is the red: a
           module that writes its own sentence about a branch it was told about passes every
           functional check and fails here, because the comparison is equality against the
           script's own text. **The comparison must abort rather than pass when it is vacuous** —
           if the reaper produces no reason for the branch, the check stops and says so, as
           `minion-watch/icebox/tests/test-server-questions.sh:93-95` already does. A criterion that compared two
           empty strings would report green on a server that raised nothing.
Ran-on:    2026-10-17 — read-back over **HTTP** (`GET /questions`, `GET /sessions`,
            `worktree-reap.sh --porcelain`) against a fixture server running the REAL
            `minion-watch/icebox/server/iahp_server.py` + real `server_routes/` on a port out of
            `agentPortRange`, with its own runtime dir; fixture repos and tmux seats from
            `fixture_mktemp`. 4247 untouched.
Verdict:   PASS — 2026-10-17 · **byte-equality against the reaper's own row, read from the
            reaper.** `GET /questions` returned exactly **1** question:
            `type=quarantine_adjudication`, `subject=wip/quarantine/needs-a-human`,
            `options=merge,delete,escalate`, and `because` = `the reaper flagged it: ` +
            field 5 of that branch's own `worktree-reap.sh --porcelain` row, **equal as a byte
            string** (the prefix is a constant, branch-independent label; the suite strips it
            at `:92` before comparing, and I compared the same way). **The control held:** the
            ordinary stranded branch has its own porcelain row — verdict `unlanded`, reason
            `1 commits not on main` — and produced **no** question, so the candidate set is
            `preview().needing_adjudication`, the script's verdict, not "any stranded branch".
            A clean repo returned **0**. The vacuity guard was **exercised, not read**: the same
            suite run from a scratch copy of `_shared/` with one input changed — the branch its
            `awk` extracts a reason for — **exits 1** with `ABORT the reaper produced no reason
            for that branch — the comparison below is vacuous`, and the byte-comparison line
            never executes (unmodified copy: 17 passed / 0 failed, exit 0).
            **Red-proof demonstrated, not assumed:** with `because=` composed by the module
            (`f"branch {row.branch} needs adjudicating (...)"`) the equality **fails** —
            `branch wip/quarantine/needs-a-human needs adjudicating (quarantined dirty st)`
            against `quarantined dirty state — adjudicate: 1 commits not on main` — and the
            built suite went **16 passed / 1 failed**. Reverted; `git diff` clean.

### A133 — The same healthy session raises nothing, and the check proves it saw the session
Covers:    E15.29 ("**A question with no signal behind it is not raised, and that is the load-bearing
           rule** … A clean repo and a healthy session must produce **zero** questions, and the suite
           asserts that case explicitly rather than only asserting the positive one") · DONE ("a
           dead or long-idle session raises one attention question whose options are the live
           sessions") · PROVEN BY ("The zero case is proven by building the healthy fixture and
           reading an empty set, which is the half that fails if the surface is noise")
Method:    read-back — **one session, asked twice**: once as it is, and once as idle. Same question,
           two moments, one commission. Both directions live in this criterion because splitting
           them would grade a pair of fixtures that cannot fail apart.
Check:     Start a tmux session under the fixture root and read `GET /questions` — expecting **zero**
           attention questions. Confirm, in the same run, that the session inventory **saw that
           exact session**. Then read again from a later moment (tmux's own `session_activity` is
           the clock; nothing about the session is faked) — expecting exactly one question. Repeat
           the positive half with a session whose **pane is dead** rather than idle, because E15.29
           names both signals.
Evidence:  the empty set; **the inventory's own session list naming the same session** — the control,
           because a zero that passes because the fixture had no sessions is not a zero — then the
           later reading's single question with `type: session_attention`, `options` equal to the
           live sessions and capped at the registered type's maximum, and a `because` naming the
           idle reading. Plus the dead-pane case. Report as
           `2 moments asked / 1 empty / 1 raised / both signals exercised`.
Red-proof: **the surface that always has something to ask** — E15.10's named fatal condition.
           Remove the stall-signal gate so the question returns whenever the inventory is
           non-empty, and the positive half still passes while this criterion goes red on the zero;
           that asymmetry is the whole reason the epic insists the zero is asserted. The converse
           also fails here: a suite that proves only the zero passes on a server that never asks
           anything, which is why one criterion carries both moments.
           **The sharper half, measured 2026-10-15: the dead-pane signal is unasserted today.**
           `minion-watch/icebox/server/server_questions.py:135-137` implements it, and `test-server-questions.sh`
           **declares `SEAT_DEAD` at `:26` and kills it at `:30` — and never creates it or asks
           about it.** So a mutation deleting the entire dead-pane branch leaves that suite green
           while breaking half of what E15.29's DONE names. The declaration is the evidence that
           the case was intended; the criterion is what makes it real.
Ran-on:    2026-10-17 — read-back over HTTP: `GET /questions` + `GET /sessions` +
           `GET /sessions/<name>/liveness` against two fixture servers running the real
           `iahp_server.py` on allocated ports, each with its own managed root. The idle
           moment needed a session that had genuinely done nothing for longer than the
           threshold, so it waited on tmux's own `session_activity` rather than injecting a
           clock; the second server existed so that seat could age without polluting the reads
           that had to be empty.
Verdict:   DIVERGE — 2026-10-17 · **the load-bearing zero holds and its red is demonstrated;
           the dead-pane signal does not hold in the shape the epic names, and the built suite
           cannot see that at all.** The zero, twice and non-vacuously: with a live,
           recently-active seat in the managed root, `GET /questions` returned **0** attention
           questions while `GET /sessions` — a different path — listed that exact session, so
           the empty set is not "the fixture had no sessions". **The same session, asked twice,
           over HTTP, nothing injected:** on the second server, `GET /questions` returned **0**
           at `session_activity` 343 s old and **1** at **1893 s** old — tmux's own clock, the
           seat never touched, `pid 33580` / `started_at 1792294346` **unchanged across both
           moments**: `type=session_attention`, `subject=which session wants attention`,
           `options=['qa-idle-…']` (the live sessions), `because=qa-idle-…: quiet for 31m`.
           Inventory listed the seat at both moments, so neither answer is vacuous. **Red-proof
           demonstrated:** with the
           stall-signal gate removed (`if not stalled: return []` deleted), the same healthy
           seat raised **1** attention question — the zero goes red — and the built suite went
           **16 passed / 1 failed**, so the suite does guard this half. **The dead-pane half
           DIVERGES:** a session whose *only* pane is dead raises **nothing**. tmux reports an
           empty `pane_current_path` for a dead pane, `_pane_is_engaged` returns False on an
           empty cwd before its git fallback, so `inventory()` **drops the session** — `GET
           /sessions` no longer lists it and the flag never reaches the dead-pane code at
           `minion-watch/icebox/server/server_questions.py:135-137`. The signal *does* fire in the one shape that
           keeps a live engaged pane in the session (session + a second pane that exits with
           `remain-on-exit on`, dead pane active): **1** `session_attention`, `options` the
           live sessions, `because` naming `pane pid … is not running (tmux pane_dead=True, os
           process alive=False)` — and the cap was exercised with 25 sessions in inventory,
           **20 options offered**, `dl.SESSION_ATTENTION.max_options = 20`. **The suite cannot
           distinguish any of this, and that was measured rather than read:** deleting the
           **entire** dead-pane branch from `server_questions.py` left
           `minion-watch/icebox/tests/test-server-questions.sh` at **17 passed / 0 failed** while the same live
           probe went from 1 question to **0**. `SEAT_DEAD` is still declared at `:26` and
           killed at `:30` and never created — the gap this criterion predicted, confirmed
           today. **Route to `/coder`:** `inventory()` must keep a session whose engaged pane
           is dead (or the flag must read tmux directly), and the suite must create
           `SEAT_DEAD` and ask about it.

### A134 — The open set is computed at the moment it is asked, and nothing caches it
Covers:    E15.29 ("**Computed live, never stored, for the reason the whole epic turns on** … never
           from a cached list of questions the server believes are open. A `questions.json` would be
           the amux `workers list` defect in a new costume") · PROVEN BY ("…never against a stored
           list")
Method:    read-back — three reads of **the same running server** with the machine changed between
           them, and the server never restarted.
Check:     (1) Read `GET /questions` on the clean fixture — empty. (2) **Without restarting
           anything**, create the quarantine branch on disk. (3) Read again — the new question is
           present. (4) Answer it through `POST /decisions`. (5) Read again — it is gone.
Evidence:  the three bodies, **plus the server's pid or `started_at`, identical across all three**
           so "computed now" is a measurement rather than an assumption — plus the reaper row that
           appeared between reads 1 and 2 and is absent after the answer. The gap between the
           reads is the evidence; without a change on the machine there is nothing here to see.
Red-proof: **a `questions.json` passes the entire built suite, and that is not hypothetical — it
           is what the amux `workers list` defect was.** `minion-watch/icebox/tests/test-server-questions.sh` calls
           `server_questions` in-process against a fixture whose state **never changes between
           calls**, so a cache returns the same answer every time and not one assertion in it can
           fail. Step (2) is the mutation that makes this criterion red: write the set to a file
           on the first read and serve that thereafter, and every functional assertion upstream
           still passes while the flag goes stale. The other direction is equally required —
           answering a question must actually change the next read, or the surface is a report of
           what was true once rather than of what is open.
Ran-on:    2026-10-17 — read-back: four reads of ONE running fixture server, never restarted;
           `/health` re-read at each one. The mutation was made between read 1 and read 2, with
           no restart, no rescan and no cache invalidation of any kind.
Verdict:   DIVERGE — 2026-10-17 · **the load-bearing half is proven and its red demonstrated;
           step (5) is not met — answering does not change the next read.** Four reads of one
           server, `/health` **pid 33495 / `started_at` 1792294346 identical across all four**,
           so "computed now" is a measurement and not an assumption: (A) one
           `quarantine_adjudication` (repoQ); (B) a quarantine branch created **on disk
           between A and B** — the reaper's own row appeared, nothing restarted or rescanned —
           read B carries **2**; (C) answered through `POST /decisions`, read C **still 2**;
           (D) the decider deletes the branch, read D back to **1**. **So the flag clears when
           the machine stops showing the branch, not when the decision is recorded:**
           `server_questions` never consults the log, so the same question can be answered
           again and each answer lands another entry — which is exactly this criterion's "the
           other direction is equally required". **Red-proof demonstrated against the real
           surface:** with the mutant that writes the open set to `.qa-mutant-cache.json` on
           first compute and serves it from there afterwards, read B **never saw** the branch
           raised between the reads — and `minion-watch/icebox/tests/test-server-questions.sh` reported **17
           passed / 0 failed**. A cached list passes that entire suite; deleting the cache and
           restoring the code brought the question straight back. Reverted; `git diff` clean.
           **Route to `/coder`:** either the surface suppresses what it has already had
           answered — reading the log is a live reading too — or step (5) is re-worded to "gone
           once the branch is resolved", which is the behaviour E15.29's "it flags, never
           decides" actually implies.

### A135 — An answer goes through the recorder that already exists and lands as one real entry
Covers:    E15.29 DONE ("answering one through `POST /decisions` puts a real entry in the log with a
           human or skill as `decided_by`") · E15.29 PROVEN BY · E15.29 BUILT ("**Answering goes to
           the recorder that already exists**, and the suite drives that end")
Method:    read-back — `POST /decisions` over HTTP, then read the log back through the recorder's
           own reader — **a different path than the write**, and never the POST's own response as
           the evidence.
Check:     Take a question the server raised, answer it through `POST /decisions` naming yourself as
           the decider, then read the decision log back through `server_decisionlog`'s reader.
Evidence:  the POST's response **and** the log entry read back independently, carrying the **option
           set the server computed** (not a subset the caller invented), the chosen option, the
           `decided_by` the caller supplied, and **no model suggestion attached** — the server
           proposes, a person or a skill decides, and the log must not blur that. One entry, not
           two; a second record of the same answer is the defect.
Red-proof: **the module path passes this and the route is what is unproven.**
           `minion-watch/icebox/tests/test-server-questions.sh:189-206` calls `dl.record_decision()` in-process, so
           the built suite stays green if `POST /decisions` rejects the registered type, drops the
           computed options, stamps its own `decided_by`, or writes the entry twice. Every one of
           those is invisible to a suite that never calls the verb. That gap is the reason this
           criterion drives the verb — and the duplicate-write case is why E15.29 exposes no write
           verb of its own (A136).
Ran-on:    2026-10-17 — read-back: `POST /decisions` over HTTP, then the log read back through
           `server_decisionlog.read_entries` on the fixture's own
           `<git-common-dir>/iahp-server/decisions.jsonl`, and again through `GET /decisions`.
Verdict:   PASS — 2026-10-17 · **the verb, not the module function.** With the option set copied
           **verbatim out of the `GET /questions` payload**, `POST /decisions` returned **201**
           `id=2eb1aed09786d884`; read back through `dl.read_entries` — a different path than
           the write — **one** entry: `type=quarantine_adjudication`, `chosen=delete`,
           `decided_by=human:operator`, `options=['merge','delete','escalate']` **equal to the
           computed set**, `laya_suggestion=None`, `outcome=None`. The log went **5 → 6 entries
           for one answer** — no duplicate — and the POST's response and the independent
           read-back agree on the id. **Red-proof demonstrated, and it landed exactly where this
           criterion says:** with `server_routes/decisions.py` mutated to pass `[chosen]` and
           stamp `decided_by="server"`, the same POST returned an entry carrying
           `options ['merge']` / `decided_by server` — **A135 red** — while
           `minion-watch/icebox/tests/test-server-questions.sh` stayed **17 passed / 0 failed**, because
           `:189-206` calls `dl.record_decision()` in process and never touches the route.
           Reverted; `git diff` clean.

### A136 — The flag decides nothing: the surface exposes no write verb, and asking it writes nothing
Covers:    E15.29 ("**it flags, it never decides.** Nothing here chooses, ranks by laya, or writes a
           decision of its own") · E15.29 BUILT ("**It exposes no write verb** — answering is
           `POST /decisions`, because a second way to record a decision is how the board ended up
           with two parsers") · E15.10's measurements, which bind unchanged
Method:    read-back — the live dispatch table read out for absence, and the decision log's state
           compared before and after **asking** the surface.
Check:     Enumerate every route the loader registers for the questions part and require it to be
           **GET-only**. Send a write verb at `/questions` and require a refusal. Then record the
           decision log's byte length and entry count, ask `GET /questions` with a signal behind it,
           and compare.
Evidence:  the registered verbs for `/questions`, name for name, with the population stated (every
           route the loader registers, not the ones looked for). The refusal status for a write
           verb. **The log unchanged — same bytes, same count — across the ask**, which is the
           stronger half and the one a reader can check without trusting the route's own report.
           And the absence of any ordering, rank or recommendation field in the payload: the
           questions carry a stable order so a page renders twice the same way, which is **not** a
           ranking — a rank is a claim about which one matters more.
Red-proof: **two mutations, and both are invisible to every other criterion here.** (a) Add a
           `POST /questions` that records a default choice: A132, A133, A134 and A135 all still
           pass, because each of them reads the surface or the log rather than the route table —
           only this goes red. (b) Append a synthesised entry when the open set is computed: every
           positive assertion still passes while the log grows **on a read**, which is the sharpest
           possible reading of "it flags, it never decides". Both are the same defect E15.29 names —
           a second way to record a decision — and A132's reason-string comparison cannot see
           either.
Ran-on:    2026-10-17 — read-back: the live dispatch table read out of the real loader
           (`iahp_server.load_routes()` over `minion-watch/icebox/server/server_routes/`: **16 modules, 57 routes,
           15 parts** — the whole population, not the ones looked for), then the verbs sent at
           `/questions`, then the fixture log's byte length and entry count across an ask.
Verdict:   PASS — 2026-10-17 · **GET-only, and the log does not move when it is asked.** Exactly
           one route is registered for E15.29 — `GET ^/questions$ →
           server_routes_questions.list_questions` — and **no** route matching `/questions`
           carries a non-GET verb. Driven: `POST` **405 method_not_allowed**, `PATCH` **405**,
           `DELETE` **405**, `PUT` **501** (no `do_PUT`). The decision log read **275 bytes / 1
           entry before and 275 bytes / 1 entry after** a `GET /questions` with a signal behind
           it — same bytes, same count. Payload keys are `{questions, idle_seconds}` and
           `{type, subject, options, because, project}`: no rank, order, score, priority,
           confidence or suggestion field, and the order was identical across repeated reads.
           **Both red-proofs demonstrated, and both are invisible to the other four criteria,
           as predicted:** (a) a `POST /questions` that records a default choice → verbs become
           `['GET','POST']`, `POST` answers `{"recorded": …}`, the log grows **2 → 3 entries**,
           the built suite stays **17/0**, and the flag's own `because` stays byte-honest;
           (b) an entry synthesised while the open set is computed → the log grows **on the
           read**: **3 → 4 → 5 entries** across two `GET /questions` calls, built suite **17/0**.
           Reverted; `git diff` clean.

**A measurement the record should carry, since the number is quoted elsewhere:**
`minion-watch/icebox/tests/test-server-questions.sh` runs **17** assertions, not the 19 its build note claims
(`docs/EPICS.md` E15.29 BUILT, 2026-10-08). There are 18 `assert` call sites; one of them
sits in a two-armed `case` at `:165-168`, so only one of that pair ever executes. Measured on
this run, not inferred from the file.

**Folded deliberately, so the next reader does not re-open them** (`skills/qa/SKILL.md § A Criterion Is
Not a Test`):

- **E19.1's closure clause is graded by A130, not by A123.** E19.1 DONE 4 ("every finding is fixed or
  recorded with a named owner and a reason") and E19.4's met-when are the same obligation over the
  same finding set — the twelve *came out of* the E19.1 judgement. One criterion grades it; A123
  grades the verdicts and says so.
- **E19.1's nine domains and A123's eleven are one criterion, not two.** The population comparison
  is the check, not a separate outcome: a verdict for a domain that was never captured cannot be
  told apart from a verdict for one that was, so splitting them would produce a criterion that
  passes on an empty set.
- **`tokens` is carried twice and both stay, deliberately.** A126 grades *agreement* — the route and
  the page show the same thing — which a pane showing a confidently wrong 1.5× number passes in
  full. A128 grades *correctness* against a total recomputed from the raw file. They fail
  independently, which is the only reason either is a criterion.
- **The re-capture is A131 rather than a second run of A123.** Same instrument, same commission,
  different expected outcome — a clean set on a second run is a different observation from a first
  verdict, and E19.4's met-when asks for it by name.
- **`GET /decisions` and `GET /decision-types` are A136's evidence line, not criteria.** A135
  answers one question; enumerating the log's read surface is the boundary check, and a criterion
  per verb grades one property twice.

**Gaps filled, recorded per `skills/qa/SKILL.md § Filling Gaps`** (each vetoable on review):

1. **A127 reads "beside the Board" as beside the sessions list.** The six fields are per-session and
   the Board's pane is a *card* detail (`board.ts:158`), so a session's model cannot appear there.
   Assumption: the pane is reached by selecting a row in the sessions list.
2. **A123 grades the epic's nine and does not silently promote them to the manifest's eleven.** QA may
   not edit `docs/EPICS.md`, and quietly widening a population to make a count line up is the same
   defect E19's preamble confesses. Routed to `/pm`; the criterion reports the gap either way.
3. **A130 treats F2 as `owned`, not `fixed`.** `docs/DESIGN.md:115-134` is a recorded decision with a
   reason a reader can open, so the epic's give-up condition is already discharged — by `DESIGN.md`,
   not by the user.
4. **A133 asserts both stall signals, and both moments, in one criterion.** E15.29's DONE names
   "a dead **or** long-idle session"; the built suite exercises only the idle half, and one session
   asked twice is the cheapest form of a check that can fail in both directions.
5. **No BLOCKED criterion is claimed in either addendum, and none was manufactured.** The `console-l0`
   rung is configured and its engine launches (probed while authoring); every criterion below names a
   path that exists on this tree. A BLOCKED here would have to name a genuinely missing input, and
   the only two candidates — a stale `minion-watch/icebox/console/dist` (fixed by the repo's own build) and E19.4's
   F2 decision (already recorded) — are neither one.

---

## Scope addendum 2026-10-18 — E24.1–E24.3 and E25.1–E25.3, six parts that were DELIVERED and had no criterion (A137–A159)

**Six parts of this library are built, green and closed as DELIVERED, and not one of them could be
closed.** Each said so in its own status line — *"the close is HELD on `/qa accept`, and NO `A#`
COVERS THIS"* — and E24's own `Readiness` line had already flagged the gap for two of its three
parts before either was built. **A part with no criterion cannot be closed, whatever its guard
says**, so this addendum writes the criteria that make all six decidable. It grades nothing: every
verdict below is `PENDING`, because grading is `/qa accept`'s job and it runs after this.

**The criteria point at instruments that already exist, because a criterion that re-describes the
behaviour in prose is a second and weaker description of what the instrument already proves.** Six
guards, each read in full before a word was written about it, each with its mutations read out of
the wrapper rather than taken from the epic's summary:

| Part | Guard | Passes, and the assertion each mutation must turn red |
|------|-------|----------------------------------------------------------------|
| E24.1 | `minion-watch/icebox/tests/test-console-project-picker.sh` → `minion-watch/icebox/console/tests/project-picker.mjs` | `clean`, `save-registers-directory`→`board/only-the-ticked-two`, `tick-all`→`board/only-the-ticked-two` (`:140-145`) |
| E24.2 | `minion-watch/icebox/tests/test-console-project-marker.sh` → `minion-watch/icebox/console/tests/project-marker.mjs` | `clean`, `forget-leaves-marker`→`forget/the-marker-goes-when-the-row-does`, `skip-exclusion`→`clean/git-status-stays-clean` (`:401`) |
| E24.3 | `minion-watch/icebox/tests/test-console-marker-asks.sh` → `_shared/marker-asks-check.py` | `clean` + four mutations → `structural/entry-point-carries-the-line`, `structural/skill-carries-the-act`, `daemon/the-server-discovers-it`, `ledger/a-second-reader-finds-the-block` (`:158`, `:367-374`) |
| E25.1 | `minion-watch/icebox/tests/test-console-daemon-launch.sh` → `minion-watch/icebox/console/tests/daemon-launch.mjs` | `clean`, `self-still-polls`→`self/one-restart`, `pending-hidden`→`pending/server-names-the-difference`, `discovery-managed-only`→`discovery/scan-discovered-project-serves-its-daemon` (`:525`) |
| E25.2 | `minion-watch/icebox/tests/test-console-daemon-forget.sh` → `minion-watch/icebox/console/tests/daemon-forget.mjs` | `clean`, `forget-keeps-record`→`forget/the-freed-port-goes-to-the-next-daemon`, `forget-ignores-running`→`forget/refuses-a-running-daemon`, `gone-rows-hidden`→`forget/the-row-survives-until-it-is-forgotten` (`:482`) |
| E25.3 | `minion-watch/icebox/tests/test-console-daemon-request.sh` → `minion-watch/icebox/console/tests/daemon-request.mjs` | `clean`, `agent-forgets`→`verbs/an-agents-forget-is-refused-and-the-port-stays`, `refire-every-tick`→`re-fire/an-honoured-request-is-not-acted-on-again`, `trusts-the-file-project`→`attribution/a-request-cannot-name-another-projects-daemon` (`:475`) |

**Every wrapper refuses a red-proof that proves nothing**, and each of the three shapes is worth
naming because a criterion that cites one of these suites is citing that refusal: a mutation that
**would not apply** exits 2 rather than passing quietly; a mutation that goes red **on some other
assertion** is a failure of the guard, not a red-proof; and the wrapper's own `bad`/exit 2 separates
*"the check could not run"* from *"the product is broken"*, so a machine with no rung never reads as
a product with a broken picker. Six suites, **seventeen** mutations, every one naming the assertion it
is required to turn red.

**Evidence lives in the repo for five parts and, for the sixth, does not — a finding, recorded here
because a criterion that cites a capture directory must cite one that exists.** `git ls-files
docs/captures/` returns **five** directories — `e242-marker-20261018T123721`,
`e243-marker-asks-20261018T130232`, `e251-launch-20261018T142723`,
`e252-forget-20261018T172435`, `e253-request-20261018T185120` — and **no `e241-*`**. The reason is
in the wrapper's own code: `test-console-project-picker.sh:88-91` defaults its output to
`fixture_mktemp`, while the other five default into `docs/captures/`, and E24.3's wrapper *checks*
that its output is not gitignored (`:112-114`) precisely because E24.2's captures were once lost
with their seat. So **E24.1's evidence is re-runnable and not committed**, and A137–A139 cite the
guard and its assertion ids rather than a capture path that is not there. Routed to `/pm` and
`/tester`; QA does not write to either.

**Rungs are named by tier, never by product**, off `.agents.json → harness.engineTiers`:
`console-l0` (playwright pixels), `console-contract` (route contract, no browser) and `server-http`
(curl plus the server). **Containment, binding on every criterion below and stated once:** 4247 is
in `harness.reservedPorts` and is the operator's own server — nothing here binds it, drives a
mutating flow against it, or stops it, and each guard asserts the 4247 fingerprint is unchanged
across the run. Every server-driven check takes its port from `harness_port()` out of
`harness.agentPortRange` `[34000, 47999]` and every fixture out of a temp dir.

### Claims no instrument can settle, written as gaps rather than as criteria

A criterion that cannot be checked is graded on faith, and faith is the thing this skill exists to
refuse (`A117`'s sockets half is the live precedent: **the gap was the criterion's, not the
implementation's**). Five things named in these six parts' DONE MEANS and their own status lines
**cannot be settled by anything configured here.** Items 1 and 3 became no criterion at all; item 2
is graded only as far as the instrument goes, and says so in its own block; item 4 constrains how
every criterion below may be read; and item 5 is the red-proof debt the criteria carry in writing
rather than hiding.

1. **"A real agent obeys these instructions" (E24.3 DONE MEANS 3, E24.3's own status line).**
   `.agents.json → harness` declares three rungs and **none of them starts a language model**, and
   no agent CLI is declared. `test-console-marker-asks.sh:18-29` and its closing `NOTE` say exactly
   this. What runs is **the instruction itself** — the commands `skills/claim/SKILL.md § Act on the marker`
   carries, run in a project this fixture server really registered — which catches a skill that
   reads the marker and does nothing, and a tool that writes where the server cannot see it. It
   cannot catch a model that reads those commands and declines to follow them. **Closing that needs
   an agent rung in `.agents.json → harness`, which is a config decision QA does not own.** Routed
   to `/pm`.
2. **"The entry point carries the instruction ONCE" (E24.3 DONE MEANS 1).** The guard **reports** the
   count — `marker-asks-check.py:201-206` prints *"carries N line(s) naming `.iahp/marker.json`"* —
   and **asserts only that N ≥ 1** and that the line says to read it before planning work. So A144
   grades "the canonical section carries the line, naming the path and the timing", and its evidence
   line quotes the count the guard prints; **"exactly once" is reported by the instrument and not
   settled by it**, and A144 says so in the block rather than borrowing a number it cannot fail on.
3. **"…and the other four inherit it" (E24.3's status line).** No guard reads `GROK.md`,
   `CODEX.md`, `OPENCODE.md` or `CLAUDE.md` for the marker line. The inheritance is real by
   construction (each adapter points at `AGENTS.md`), but **nothing here counts it**, so no criterion
   claims it.
4. **The page's rendering halves are supporting signal in every one of these six guards**, by their
   own labels — *"the page (supporting signal only — the server decides)"*. Where a criterion below
   is about what a person sees, its `Method` is `journey` and the capture is judged on decoded
   pixels; where the claim is about the server, the evidence line is a different path than the write
   and the page's word settles nothing. **Both channels, never one.**
5. **Eight of the twenty-three criteria below carry no mutation of their own, and two more carry one
   that settles only part of them.** Each says which in its own `Red-proof` line, and the precise
   mutant that would close the gap is named rather than left to imagination. **This is a finding for
   `/tester`, not a defect in the product**, and it is the honest cost of writing a criterion for a
   DONE MEANS the guard only partly exercises.

### A137 — A directory the operator types is answered by the server with the repos under it, one box each — and a submodule one level deeper is found
Covers:    E24.1 DONE MEANS 1 ("one level per root, resolved through the git common dir so a
            submodule is found") · E24.1 DONE MEANS 2 ("a directory, the candidates it holds, a box
            per candidate") · E24.1 PROVEN BY ("the candidate list read from the server's own answer")
Method:    journey — synthetic typing into the real Setup control at the `console-l0` rung, settled
            by the driver's own out-of-page `GET /candidates` and by a `git rev-parse` read-back
            that never touches the page.
Check:     Type a fixture source directory into the picker's field and press "find projects in it".
            Then point the same picker at a second directory holding a repo that is a **submodule one
            level down**, and scan again. Then point it at a directory that changed since the last
            scan.
Evidence:  the server's own `GET /candidates` answer for each scan, **with the population stated**
            (the four repos the fixture holds, then the nested submodule) — the page's list is
            supporting signal only; that the page sent **the path the operator typed** rather than one
            it chose (`candidates/page-sent-the-typed-path`); one box per candidate, and the add
            control naming how many are ticked (`candidates/one-box-per-candidate`,
            `flow/add-control-counts-the-ticks`); `submodule/nested-repo-found`, because the claim is
            the **resolution**, not a `*/.git` glob; and `picker/stale-directory-withdraws-list`, so
            the list the operator chooses from is never one the server would no longer answer.
Red-proof: **none exists for this clause, and this line is where that is said rather than implied.**
            Both of E24.1's mutations land on `board/only-the-ticked-two` and neither touches the
            scan, so **nothing in the suite has been watched to go red for a scan reason.** The two
            assertions named above are positive and un-red-proofed. **The mutant that would settle
            it:** make `discover_candidates` glob one level for `*/.git` instead of resolving through
            `git rev-parse --git-common-dir` — and note what it does **not** turn red:
            `candidates/server-answers-four` stays green, because the fixture's four repos are all one
            level down and a plain glob still finds them. **Only `submodule/nested-repo-found` goes
            red**, which is precisely why that assertion is the load-bearing one for DONE MEANS 1.
            Named for `/tester`; **not claimed as demonstrated**, and `/qa accept` must not read the
            criterion's green as covering it.
Ran-on:    not yet run — authored before dispatch; the declared rung is `console-l0`, and the
            assertion-level evidence is `server-http` plus `git`
Verdict:   PENDING

### A138 — Ticking two of the four registers those two: registering a directory and registering a chosen subset are different acts
Covers:    E24.1 DONE MEANS 2 ("a save that registers the **ticked** ones… registering a directory and
            registering a chosen subset are different acts and the page must not blur them") ·
            E24.1 DONE MEANS 3 ("a ticked project appears on the board, and an unticked one does
            not") · E24.1 STOPS WHEN's own named likely blocker
Method:    journey — synthetic clicks at the `console-l0` rung: tick two boxes, press "add the ticked
            2 projects to managed", press "save and rescan"; the project set is then read from the
            server's own `/projects`, not from the board's pixels.
Check:     With the four-candidate directory scanned, tick exactly two of the four, stage them, save,
            rescan — then read the resulting project set three ways: the request the page sent, the
            server's own `/projects`, and the board screen.
Evidence:  **`GET /projects` naming exactly the two ticked projects as a set — the two unticked
            named explicitly as absent, because a count of two is not this claim**; the request the
            page sent carrying the two ticked paths in `managed` and **nothing at all in
            `scanRoots`** (`flow/save-carries-the-selection`, `acts/picker-directory-is-not-a-scan-root`),
            which is the difference between the two acts made mechanical rather than intended; both
            rows reporting `origin=declared` rather than arriving by a scan of the directory
            (`board/origin-is-declared`); and the board screen drawing those two rows and no others
            as supporting signal.
Red-proof: **two mutations, both demonstrated red on this one assertion, and the second is the other
            half of the same sentence.** `save-registers-directory` stages the **scanned root** into
            `scanRoots` instead of the ticked paths, so the rescan finds everything one level under
            the directory and the board shows four where the operator ticked two — E24.1 STOPS WHEN
            names this as its likely blocker, and it is E24.1's own. `tick-all` ignores the boxes and
            stages the server's whole list, so a project the operator did **not** tick appears. Both
            are required to turn `board/only-the-ticked-two` red specifically (`minion-watch/icebox/tests/test-console-project-picker.sh:140-145`),
            both are applied to the **compiled panel the driver serves**, and a mutation that would
            not apply exits 2 and fails the suite.
Ran-on:    journey, `console-l0`, as declared — e26-ui.log and e26-ui-2.log are click runs of the picker: the page drew the server's candidate list and the runs wrote playwright frames under docs/captures/e26-ui9-picker and docs/captures/e26-ui10-picker. The picker wrapper probes `console-l0` and prints nothing when that probe succeeds. The operator's server on 4247 stayed pid 38434, started Tue 20 Oct 10:17:47 2026, before and after both runs.
Verdict:   PASS — 2026-10-21 · /qa accept · `minion-watch/icebox/tests/test-console-project-picker.sh` clean in e26-ui.log and e26-ui-2.log, and again in e26-a139-2.log (33 passed, 0 failed on each clean section): `GET /projects` listed exactly alpha and charlie (`board/only-the-ticked-two`), bravo and delta were absent by name, both rows were `origin=declared`, and the save body carried those two paths in `managed` with `scanRoots` empty (`flow/save-carries-the-selection`). `board/screen-shows-the-two` (alpha, charlie) is the supporting screen line. `save-registers-directory` put the scanned root in `scanRoots` and turned `board/only-the-ticked-two` red — the board held alpha, bravo, charlie and delta, all `discovered`. `tick-all` staged every candidate and turned the same assertion red. Those reds are the mutation sections, not the clean pass.

### A139 — The picker's write is still digest-gated and still refused, and a refused write registers nothing
Covers:    E24.1 DONE MEANS 4 ("the digest gate and the server's existing refusals still apply to the
            write: a path that is not a directory is still refused, and the refusal is still shown at
            the control")
Method:    journey — synthetic bad input at the `console-l0` rung: a path that is not a directory
            typed into the real control, on both the scan and the save; settled by the server's own
            status and detail, and by the board read afterwards.
Check:     Scan a path that does not exist. Then, separately, save a scan root that is not a
            directory. Require a refusal at each, and require the project set afterwards to be
            exactly the two ticked and no others.
Evidence:  the server's own refusal status for the scan and for the write, carrying **the server's
            own sentence** and shown at the control (`candidates/not-a-directory-refused`,
            `candidates/refusal-is-the-servers-sentence`, `write/refusal-at-the-save-control`) — not
            the page's wording; **the refused save sent exactly one write and that write was
            refused** (`write/refused-save-sent-exactly-one-write`), because a refusal that arrives
            after two writes is a retry and not a refusal; **the digest the page read is the digest
            it sent** (`flow/save-is-digest-gated`); and **the board after the refusal still holds
            exactly the two** (`write/refused-write-registered-nothing`) — the effect, read outside
            the console.
Red-proof: **none exists for this clause.** E24.1's two mutations both land on
            `board/only-the-ticked-two`, so a picker whose save carried no digest would pass both.
            **The mutant that would settle it:** drop the `digest` key from the page's save body — every
            positive assertion above reads the board rather than the request, so it stays green, and
            `flow/save-is-digest-gated` is the only assertion that can see it, which is exactly what
            makes it worth a red. Named for `/tester`, not claimed as demonstrated.
Ran-on:    journey, `console-l0`, as declared — the same click runs as A138, plus e26-a139-2.log, which drove the page and wrote frames under docs/captures/e26-a139-digest2. Not a `server-http` substitution.
Verdict:   PASS — 2026-10-21 · /qa accept · clean in e26-ui.log, e26-ui-2.log and e26-a139-2.log (33 passed, 0 failed each): a path that is not a directory was refused `400 bad_request` and the picker showed the server's own sentence (`candidates/not-a-directory-refused`, `candidates/refusal-is-the-servers-sentence`); the refused save sent one write (`write/refused-save-sent-exactly-one-write`); the server refused a non-directory `scanRoots` entry `400 bad_request` and that sentence was on the save control (`write/bad-scan-root-refused`, `write/refusal-at-the-save-control`); the save carried the digest the page had read, `sha256:17cd546b1f34f0881a49a87be06cf7f52de36e4b9064e56bfa41178c8f497a1d` (`flow/save-is-digest-gated`); `GET /projects` afterwards still held exactly alpha and charlie (`write/refused-write-registered-nothing`). `save-drops-the-digest` sent `digest` undefined and turned only `flow/save-is-digest-gated` red (32 passed, 1 failed); `board/only-the-ticked-two` stayed green under that mutation.

### A140 — The marker's contents are all true, and the ledger path it names is a file that is really there
Covers:    E24.2 DONE MEANS 1 ("the server's address, the project's key and path, **the path to the
            coordination ledger**, the two asks… and when it was written") · E24.2 DONE MEANS 4 ("the
            ledger path in the marker is **the one for that repository** — the git common dir") ·
            E24.2 PROVEN BY
Method:    read-back — the marker file read cold off disk by a second process, and the ledger path it
            names read back to the file that is actually there.
Check:     Register a fixture project, rescan, then read `<project>/.iahp/marker.json` off disk
            without asking the server anything.
Evidence:  the marker's bytes on disk: the server's address matching the port the fixture bound; the
            project's **key and path matching what `GET /projects` returns for that project** (read
            on that route, compared here) so the marker and the registry cannot disagree about whose
            it is; a `written_at` in `YYYY-MM-DDTHH:MM:SSZ`; **both asks present, about `daemon.json`
            and the ledger**; and — the load-bearing read — **the ledger path equal to
            `<git rev-parse --git-common-dir>/iahp-pm-coord.md` and existing on disk**, taken from
            the same command in the project the operator registered, which is what makes it a
            coordination point rather than a per-seat note.
Red-proof: **shared — see A142.** The suite's two mutations are `forget-leaves-marker` and
            `skip-exclusion`; neither writes a marker with a wrong ledger path, so this clause rides on
            the same instrumented field (`server_marker`) as the lifetime criterion and **no
            mutation of its own exists.** The mutant that would settle it: write `ledger` as
            `<git-dir>` instead of `<git-common-dir>`, which fails only for a linked worktree —
            `marker/the-ledger-path-reads-back-to-a-file` goes red on the worktree leg alone.
Ran-on:    not yet run — authored before dispatch; the declared rung is `server-http`
Verdict:   PENDING

### A141 — The marker's presence leaves `git status` clean, the exclusion is local, and it lands in the worktree the operator sees
Covers:    E24.2 DONE MEANS 2 ("**The project's `git status` stays clean.** The marker is excluded
            **locally**, through `git rev-parse --git-path info/exclude`, and the project is never
            asked to edit its tracked `.gitignore`") · E24.2 STOPS WHEN's named likely blocker (the
            linked worktree, where `.git` is a file)
Method:    read-back — `git status --porcelain` run in every project after the marker is written, the
            exclude file read at the path **git itself resolves**, and the marker located in the tree
            that was registered.
Check:     Register two projects, one of them a **linked worktree** of a repo whose primary checkout
            is also present, rescan, then read each project's `git status` and each repo's exclude
            file.
Evidence:  **`git status --porcelain` empty in every project the server wrote a marker into** —
            the primary checkout, the linked worktree, and the plain project — and empty output is
            what makes the `.gitignore` half true, since a tracked `.gitignore` this feature edited
            would appear there as ` M .gitignore` and there is no separate assertion for it;
            `linked/the-exclusion-is-the-common-git-dirs`: the exclusion line read from the file
            `git rev-parse --git-path info/exclude` resolves to, `.git/info/exclude`, **not a
            `.gitignore` in the working tree**; `linked/marker-lands-in-the-worktree-the-operator-sees`:
            the marker is in the registered worktree and **the primary checkout has none**, which is
            the direction that fails when the exclusion is written per-worktree; and the boundary,
            `advisory/a-marker-that-cannot-be-written-does-not-fail-the-rescan` with
            `advisory/the-marker-comes-back-when-the-exclude-file-is-writable-again` — **a project
            that cannot be excluded is the one thing allowed to go without a marker**, and the
            rescan still answers and still holds the row.
Red-proof: **`skip-exclusion` — demonstrated, and it turns this criterion's own assertion red.**
            The mutation makes the writer return success without writing the exclusion line
            (`minion-watch/icebox/tests/test-console-project-marker.sh:235`), and `clean/git-status-stays-clean` goes
            red with `?? .iahp/` in the porcelain output of every project. Applied to a **copy** of
            `_shared/` with the server started from the copy — the guard's own design, so the working
            tree is never edited. The advisory pair shares this red: with no exclusion written, a
            project that cannot be excluded stops being distinguishable from one that can.
Ran-on:    not yet run — authored before dispatch; the declared rung is `server-http`
Verdict:   PENDING

### A142 — The marker's lifetime is the registry row's, not the declaration's
Covers:    E24.2 DONE MEANS 3 ("**removed** when the project is unregistered… a stale marker that points
            at a dead address is worse than no marker") · E24.2 PROVEN BY ("the marker file read from
            disk") · E25.1's own note that clearing a declaration is not unregistering
Method:    read-back — the marker's absence from disk and the exclusion line's absence from the file
            git resolves, after each of the three registry decisions, with the registry's own answer
            for which decision was taken.
Check:     Take a scanned project, `POST /projects/<key>/forget`, and require the marker gone. Then
            take a **declared** project and forget it too. Then rename a registered project's working
            tree away and rescan.
Evidence:  **the marker file gone from disk and the row gone from `GET /projects`** after the forget
            (`forget/the-marker-goes-when-the-row-does`); **the ledger file still there**
            (`forget/the-ledger-is-left-alone`) — it is not the server's to take back, and an agent
            may have written blocks into it; **the exclusion line gone from that project's own
            exclude file** (`forget/the-exclusion-line-goes-too`, read from alpha's exclude path and
            not the worktree's, which shares no bytes with it); **a declared project's forget answered
            400 and its marker still there** (`forget/a-declared-project-is-refused-and-keeps-its-marker`)
            — **this is the half that would be wrong if removal were keyed to the declaration**;
            an unregistered repo carrying no marker at all
            (`absent/an-unregistered-repo-has-no-marker`); and an offline project **named unreachable
            and keeping its marker** (`unreachable/an-offline-project-keeps-its-marker`), so a disk
            that sleeps does not flap a fact about whether iahp manages the project.
Red-proof: **`forget-leaves-marker` — demonstrated red on `forget/the-marker-goes-when-the-row-does`.**
            The mutation leaves the marker in place after the row is popped
            (`minion-watch/icebox/tests/test-console-project-marker.sh:227`), so the assertion sees the file still
            there. It is a mutation of the **removal** decision only; **A140 and A143 share the
            instrumented module but neither rides on this red**, and each says so in its own block.
Ran-on:    not yet run — authored before dispatch; the declared rung is `server-http`
Verdict:   PENDING

### A143 — A marker that would name a dead address is rewritten, and a rescan that changes nothing writes nothing
Covers:    E24.2 DONE MEANS 3 ("**refreshed** when the server's address or the project's registration
            changes") · E25.1's own load-bearing claim that a stale marker pointing at a dead port
            "makes an agent do something useless with it"
Method:    read-back — the marker's bytes and mtime read before and after each event, with the
            server's own `markers` answer as the population.
Check:     Make a marker's address false on disk (point it at a dead port) and rescan. Then take a
            marker's `written_at_epoch`, rescan again without changing anything, and compare. Then
            restart the server on a different port and require the marker to name the new one.
Evidence:  the marker's address **rewritten to the live server's, with `written_at_epoch` moved**
            (`refresh/a-marker-naming-a-dead-address-is-rewritten`) — a file, not a database row, is
            what makes a repair observable on disk at all; **no marker's mtime moved and the server
            reported all three unchanged** (`stable/a-rescan-that-changes-nothing-writes-nothing`), so
            a rescan is not a rewrite that happens to produce equal bytes; and after a server
            restart on a different port, `restart/address-change-is-refreshed-on-disk` with
            `restart/git-status-stays-clean` still true — **the repair does not dirty the project it
            repairs**.
Red-proof: **none exists for this clause.** The suite's mutations are `forget-leaves-marker` (the
            removal decision) and `skip-exclusion` (the exclusion); **neither touches the
            compare-before-write**, so a writer that rewrote every marker on every rescan — same
            contents, new mtime — would pass both. **The mutants that would settle it:** (a) drop the
            address comparison from the writer, so a marker naming a dead port is left alone;
            `refresh/a-marker-naming-a-dead-address-is-rewritten` goes red. (b) write unconditionally,
            so `stable/a-rescan-that-changes-nothing-writes-nothing` goes red on the mtime. Named for
            `/tester`, **not claimed as demonstrated.**
Ran-on:    not yet run — authored before dispatch; the declared rung is `server-http`
Verdict:   PENDING

### A144 — The library's entry point carries the marker line in its canonical section, and one skill carries the procedure and the tool it names
Covers:    E24.3 DONE MEANS 1 ("The library's **entry point** carries **one** line… the substance stays
            in the marker, so what the marker asks for can change without editing the library's entry
            documents") · E24.3 STOPS WHEN's named likely blocker (a skill that reads the marker and
            does nothing, because the asks are prose)
Method:    inspection — two documents read for shape, which is the honest rung here: **the surface is
            prose and prose is this library's product**, so there is nothing to drive and no runtime
            observation could exist. The behavioural half of E24.3 is A145 and A146.
Check:     Read `skills/AGENTS.md § What to do now` and `skills/claim/SKILL.md § Act on the marker`; require the
            first to carry the line and the second to carry the procedure and to name a tool that
            resolves to a file that exists.
Evidence:  the line **inside `skills/AGENTS.md § What to do now`**, naming `.iahp/marker.json` and saying to read it
            **before planning work** (`structural/entry-point-carries-the-line`), with the guard's own
            printed count quoted as evidence and **not** asserted as one; `skills/claim/SKILL.md` carrying a
            section whose tool path resolves to a real file that mentions both `post` and `daemon`
            (`structural/skill-carries-the-act`) — a skill that names a tool which does not exist
            passes the first half and fails this.
Red-proof: **two mutations, each turning the assertion it names red, and they are the two halves of
            this criterion.** `entry-point-without-the-line` replaces the marker bullet in
            `skills/AGENTS.md § What to do now` → `structural/entry-point-carries-the-line` red;
            `skill-without-the-act` removes `## Act on the marker` from `skills/claim/SKILL.md` entirely →
            `structural/skill-carries-the-act` red, which also leaves the guard with no command to run.
            Both are applied to an **overlay** of the three library files, never the working tree, and
            a mutation that would not apply exits 2. **What this red does NOT settle:** whether the
            line appears **exactly once**, or whether the four adapters inherit it — see § Claims no
            instrument can settle, items 2 and 3.
Ran-on:    not yet run — authored before dispatch; no rung (two documents read for shape)
Verdict:   PENDING

### A145 — The marker's daemon ask is a command, and a daemon written by it is one the server lists
Covers:    E24.3 DONE MEANS 2 ("An agent in a registered project is **told how to register a daemon** —
            where `daemon.json` goes, what shape it takes, and what iahp then does with it") ·
            E24.3 DONE MEANS 3 ("the asks are **checkable**") · E24.3 PROVEN BY ("a `daemon.json` that
            the server then discovers")
Method:    read-back — the tool's own command run in a project this fixture server really registered,
            and the recipe then read from **the server's own `GET /daemons`** rather than from the
            command's output.
Check:     In a registered project with a marker on disk, run the tool's `daemon` verb with an id, a
            command and a watch path. Then read `GET /daemons`. Then do the same in a project that is
            registered **only because a scan root contained it**.
Evidence:  the recipe on disk at the project root holding the command **as the tool was given it**,
            and `<the recipe's parent>::<id>` **present in `GET /daemons`** (`daemon/the-server-discovers-it`)
            — the server's own answer, not the tool's report of success; and the honest half read on
            **both** sides (`honest/a-scanned-only-projects-daemon-ask-is-kept`): the tool's own mouth
            **and** a `GET /daemons` row for the scanned-only project. That assertion was **backwards
            until E25.1 and passed while asserting the defect** — it required a scanned-only project's
            marker to promise a daemon this server would not list. It is the clause that stops the
            marker promising something untrue.
Red-proof: **`daemon-where-the-server-cannot-see` — demonstrated red on
            `daemon/the-server-discovers-it`.** The mutation makes `write_recipe` write
            `.iahp/daemon.json` instead of the project root: the recipe is perfect, the command exits
            0, and the server has never heard of it — which is E24.3 STOPS WHEN's named likely blocker
            ("did everything it was told and got nothing back"). Green afterwards would mean
            `GET /daemons` is not what settles this. **A149 is the same promise seen from the other
            side** and carries its own red; neither borrows the other's.
Ran-on:    read-back, server-http, as declared — e26-a145.log opens "rung server-http (curl plus this server) probed"; fixture GET /daemons on http://127.0.0.1:44582; operator port 4247 unchanged at 38434:1792505867
Verdict:   PASS — 2026-10-21 · /qa accept · `minion-watch/icebox/tests/test-console-marker-asks.sh` clean in e26-a145.log (8 passed, 0 failed; the same two lines in docs/captures/e26-a145-marker-asks/clean/marker-asks.json): daemon/the-server-discovers-it exited 0, the project-root daemon.json held the recipe (the predicate requires its command equal the one given), and GET /daemons named /private/var/folders/5p/4nlq0rmj6fg_wp03tcjkdmj00000gn/T/console-marker-asks-work.wVK0BB/declared/clean::e243-echo among 1 row; honest/a-scanned-only-projects-daemon-ask-is-kept had the tool report the daemon listed and GET /daemons carry that scanned-only row as stopped. daemon-where-the-server-cannot-see kept the command at exit 0 and turned red both daemon/the-server-discovers-it (recipe absent from the project root, GET /daemons did not name the key among 4 rows) and honest/a-scanned-only-projects-daemon-ask-is-kept (the tool did not report it listed, and GET /daemons carried no row). Clean had no FAIL.

### A146 — The marker's ledger ask is a command, and a second cold reader finds the block it wrote
Covers:    E24.3 DONE MEANS 2 ("is **told how to use the ledger**: the path, and that a block is read
            before acting and written before acting") · E24.3 DONE MEANS 3 ("the asks are **checkable**,
            so 'the agent was reminded' is a measurement and not a claim") · E24.3 PROVEN BY ("a
            ledger block that the next reader of that ledger finds")
Method:    read-back — the tool's commands run in a registered project, then the block read by a
            **separate process that read the ledger path out of the marker itself**.
Check:     Run the tool's `brief` verb in the project, then its `post` verb. Then, from a different
            process that has read nothing but the marker file, read the ledger the marker names.
Evidence:  `brief` exiting 0 having printed **the ledger path and both of the marker's own asks**
            (`brief/reads-the-marker-and-prints-the-asks`) — the marker read from disk, not out of a
            response body; `post` exiting 0 **and a separate cold process finding the block**
            (`ledger/a-second-reader-finds-the-block`), which is what makes "reminded" a measurement:
            a writer's own memory of what it wrote is not evidence that anything survived; and **no
            line of `git status --porcelain` in the project touching `.iahp`**
            (`project/git-status-stays-clean`, scoped to `.iahp` on purpose — the `daemon.json` this
            same flow writes is a real project file and `?? daemon.json` is the operator's to decide,
            so the assertion is not "the tree is empty"), so being acted on does not undo the
            guarantee the directory was chosen for.
Red-proof: **`post-writes-nothing` — demonstrated red on `ledger/a-second-reader-finds-the-block`.**
            The mutation makes `post_block` return success without touching the file, so the second
            reader finds nothing: green afterwards would mean the second reader was reading the
            writer's own memory. **What no red here settles, and what is deliberately not claimed:**
            whether a language model **obeys** these commands — no configured rung runs one
            (§ Claims no instrument can settle, item 1).
Ran-on:    not yet run — authored before dispatch; the declared rung is `server-http`
Verdict:   PENDING

### A147 — Under `reload: self` iahp hands the paths over and does not poll — with a `watch` daemon beside it as the control
Covers:    E25.1 DONE MEANS 1 ("`self` — the daemon watches itself, iahp passes the paths to it and
            **stops polling them**… two supervisors for one process is the defect the crash rule
            already teaches") · E25.1 STOPS WHEN's named likely blocker · E25.1 Assumptions ("**`self`
            means iahp hands the paths over and stops watching them**")
Method:    journey — start both daemons through the Servers screen at the `console-l0` rung, then
            settle from the **daemon's own generation log on disk**, the process table, and the
            daemon's own HTTP body.
Check:     Start a `reload: self` daemon and a `reload: watch` daemon from the page. Wait out the
            poller's baseline. Touch **one watch path of each, once**. Wait long enough for a second
            supervisor to have acted.
Evidence:  **the fixture daemon's own generation log: the `self` daemon holds exactly two
            generations** — its own reload and nothing else (`self/one-restart`) — **and the same pid
            before and after, with `ps -p` showing it alive** (`self/iahp-did-not-replace-the-process`);
            the handover itself read back by the process iahp started: `mode=self` and a non-empty
            `watch_paths` (`self/handover-is-what-the-daemon-read`); **and the control, without which
            the first two are vacuous** — the `watch` daemon beside it **is** restarted by iahp, on a
            new pid, two generations (`watch/iahp-still-polls`), with `last_restart_reason` naming
            **which path changed** (`watch/restart-names-the-path`). A server that stopped watching
            anything would pass the first half and fail the control, which is why the control is an
            evidence line of this criterion and not a criterion of its own.
Red-proof: **`self-still-polls` — demonstrated red on `self/one-restart`.** The mutation keeps iahp
            polling a `self` daemon, and the guard's own report of that run is **three generations
            where one reload was expected** — E25.1's status line quotes the log as
            `1@27280 → 1@27280 → 1@28825` (its reload plus iahp's), which is the part's recorded
            observation and **not re-measured here**. **The baseline is waited out before the touch,
            not hoped for**: `_watch_daemons` compares against a fingerprint taken when the row first
            read as running, so a touch before that baseline is invisible to it for ever, and an
            earlier version of this driver measured exactly that and called it a green.
Ran-on:    not yet run — authored before dispatch; the declared rung is `console-l0`
Verdict:   PENDING

### A148 — The pending launch and the running launch are both shown, the difference is named, and nothing has moved yet
Covers:    E25.1 DONE MEANS 2 ("The page shows the **pending launch and the running launch, and says
            they differ**") · E25.1 DONE MEANS 3 ("says so, in the operator's words, and names **what
            changed**") · E25.1 PROVEN BY
Method:    journey — edit the recipe **on disk** with nothing calling it, then read the page at the
            `console-l0` rung; the claim is settled by the server's own row and by the state file read
            cold, with the page's rendering as supporting signal.
Check:     Read the detail of an unedited daemon and require no pending change. Then change a
            generation argument in that daemon's `daemon.json` on disk. Nothing calls it: no restart,
            no route, no button. Re-read the row, the detail, the process and the record.
Evidence:  **the negative case asserted before the positive one**: `pending_differs=false`, an empty
            `pending_changes`, and the detail's own note reading `same` **before anything was edited**
            (`pending/nothing-pending-before-an-edit`) — a page that claimed a difference where there
            is none is the same defect this step exists to fix; **after the edit,
            `pending_differs=true` with the `argv` change naming the field and both readings** —
            `was` carrying the old generation and `now` the new one (`pending/server-names-the-difference`),
            which is "names **what changed**", not a flag; **the running process still reports the
            OLD generation on the SAME pid** (`pending/running-process-keeps-the-old-argv`), so the edit
            is pending rather than applied; **the state file on disk still holds the running argv**,
            read cold by a second process (`pending/state-file-holds-the-running-argv`), without which
            the page would have nothing honest to compare against; and the detail rendering both
            launches with the word *restart* (`pending/detail-shows-both-launches-and-says-they-differ`),
            supporting signal only.
Red-proof: **`pending-hidden` — demonstrated red on `pending/server-names-the-difference`.** The
            mutation removes the pending-versus-running comparison, and the row then reports no pending
            change for a recipe that changed on disk — an edited recipe the row does not report as
            pending is invisible to the operator, which is the defect DONE MEANS 2 names.
Ran-on:    not yet run — authored before dispatch; the declared rung is `console-l0`
Verdict:   PENDING

### A149 — A project registered only because a scan root contained it serves a daemon the server really lists
Covers:    E25.1's own delivered fix ("daemon discovery is fed the REGISTRY, not `server.managed`, so a
            scan-discovered project can serve a daemon") · E24.3 DONE MEANS 3 (the ask must be
            honourable) · E25.1's own status line ("the cost was measured on the operator's own
            registry before the change — 5 rows, none shipping a root `daemon.json`, so the Servers
            screen grew by zero rows")
Method:    read-back — `POST /rescan` over the fixture server, then both facts read from the server's
            own answers: the registry row from `GET /projects` and the daemon row from `GET /daemons`.
Check:     Put a daemon recipe at the root of a project the server only ever reached **by scanning**,
            rescan, and require both rows — the registry row that says how the project was found, and
            the daemon row it must produce.
Evidence:  **a `GET /daemons` row for that project**, with the registry row's `origin` beside it so the
            two agree on how the project was found
            (`discovery/scan-discovered-project-serves-its-daemon`); and **the marker in that project
            read cold off disk by a second process, carrying a `daemon.json` ask, beside the daemon row
            that honours it** (`discovery/marker-ask-is-one-the-server-keeps`) — both halves are needed,
            because a marker never written makes the row trivial and a row never listed makes the
            marker a lie. **This assertion was the other way round until E25.1 and passed while
            asserting the defect**, which is the strongest argument in this addendum for asserting the
            clause that names what must be true.
Red-proof: **`discovery-managed-only` — demonstrated red on
            `discovery/scan-discovered-project-serves-its-daemon`.** The mutation narrows discovery back
            to `server.managed` alone, so a scan-discovered project's marker promises a daemon this
            server will not list, and the assertion goes red on the missing row. **The cost that made
            this a small change is E25.1's recorded measurement, not one re-taken here:** on the
            operator's own registry before the change, **5 rows and none shipping a root
            `daemon.json`**, so the Servers screen grew by zero rows.
Ran-on:    read-back, server-http, as declared — e26-a149-http.log == clean == made the server's own PATCH /config and POST /rescan and drove no page (daemon-launch.json page=false). The wrapper's opening console-l0 line only probed that the pixel rung is installed; it is not this pass
Verdict:   PASS — 2026-10-21 · /qa accept · `minion-watch/icebox/tests/test-console-daemon-launch.sh` clean in e26-a149-http.log (13 passed, 0 failed, 4 rendering skips): discovery/scan-discovered-project-serves-its-daemon read GET /projects origin=discovered and GET /daemons listed /private/var/folders/5p/4nlq0rmj6fg_wp03tcjkdmj00000gn/T/console-daemon-launch-work.pq2qrr/clean/scanroot/e251-scan-only::e251-scan-only-daemon as stopped; discovery/marker-ask-is-one-the-server-keeps read the cold marker asking for a daemon.json beside that row. discovery-managed-only in e26-a149.log, already --no-page, turned red three assertions: discovery/scan-discovered-project-serves-its-daemon (the registry held the project and GET /daemons listed no e251-scan-only-daemon), discovery/marker-ask-is-one-the-server-keeps (the ask was on disk and the daemon was absent), and cleanup/row-follows-the-registration (the row survived only as registered=false).

### A150 — The page offers all four verbs and asks the operator for nothing it should already know
Covers:    E25.2 DONE MEANS 1 ("The page offers **start, stop, restart and forget** for a registered
            daemon") · E25.2 DONE MEANS 2 ("**The port is shown, not asked for**")
Method:    journey — the daemon detail driven at the `console-l0` rung, and every control on it read
            out; the server's own row supplies the port the page renders.
Check:     Open the detail of a registered daemon and enumerate its controls; then enumerate its
            **fields** and require that none of them is an input the operator has to fill in.
Evidence:  the four verb controls present by name (`verbs/the-four-are-on-the-page`) — and **the
            button is never disabled**, because a greyed control would be a second copy of the
            server's refusals living in the page; **the port printed, and no input field on the detail
            at all** (`verbs/the-port-is-shown-not-asked-for`), so the command, the port, the key and
            the recipe file are all things the operator did not have to know. **Nothing else belongs in
            this criterion:** the reload field's wording is graded by A148 on the launch suite, which
            is a different guard and a different commission, and citing it here would have named an
            assertion this suite never runs.
Red-proof: **none exists for this clause, and the shape of the gap is worth naming.** The suite's three
            mutations are all server-side (`forget-keeps-record`, `forget-ignores-running`,
            `gone-rows-hidden`) and each lands on a `forget/` assertion, so **a page missing a button
            entirely would fail nothing in the wrapper** — the wrapper's `skip()` path fires when the
            page is absent, which is how these clauses stay honest about being unrun rather than
            green. **The red that would settle it:** remove `forget` from the detail's verb list;
            `verbs/the-four-are-on-the-page` goes red. Named for `/tester`, not claimed as demonstrated.
Ran-on:    not yet run — authored before dispatch; the declared rung is `console-l0`
Verdict:   PENDING

### A151 — Every verb's effect is settled by the process table and the socket table, never by the page's word
Covers:    E25.2 DONE MEANS 3 ("Every verb's effect is settled by the server's own answer — **the process
            table and the socket table** — not by the page's word, on the standard E23.1 established") ·
            E25.2 PROVEN BY ("the same out-of-page instrument E23.1 uses")
Method:    journey — start, restart and stop driven from the page at the `console-l0` rung; each
            effect then read from the process table (`ps -p`), the socket table (`lsof -sTCP:LISTEN`),
            the daemon's own HTTP body, and the state file read **cold** by a second process.
Check:     Start a daemon and settle the port and pid. Restart it. Stop it. Read all three from
            outside the console.
Evidence:  **start**: a real process the daemon's own body, `ps -p` and the socket table all name, with
            `bound_port` equal to the port the row assigned
            (`start/a-real-process-on-that-port`); **restart**: a **different pid on the same port**
            (`restart/a-new-process-on-the-same-port`) — a different pid on a different port would be a
            start, and the port is the part the operator cares about; **stop**: the process is gone from
            the process table, **nothing LISTENs on the port, and the row still owns the port** in the
            state file read cold (`stop/the-process-is-gone-and-the-row-still-owns-the-port`) — silence
            is not release, and A153 is where the two are told apart.
Red-proof: **`gone-rows-hidden` — demonstrated, and shared with A152.** The mutation stops the
            server listing a row whose recipe is gone, so the port disappears from every answer instead
            of being held; `forget/the-row-survives-until-it-is-forgotten` is the assertion it must turn
            red, and **that assertion is also the step A152's own flow walks** — a forget flow that
            cannot reach a forgotten row cannot reach the port question at all. **No mutation exists
            that would turn `start/`, `restart/` or `stop/` red**: those three are the control half of
            the part, and the wrapper mutates the server, not the process it launched. Named for
            `/tester`, not claimed as demonstrated.
Ran-on:    not yet run — authored before dispatch; the declared rung is `console-l0`
Verdict:   PENDING

### A152 — `forget` is the only destructive verb, it confirms before the press, and it refuses while it must
Covers:    E25.2 DONE MEANS 1 ("**`forget` is the only destructive one** — it drops the record and
            releases the port, so it **confirms**, names what it releases, and **refuses on a daemon
            that is running**") · E25.2's own status line ("The confirm names the exact file, so the
            operator never has to know it")
Method:    journey — the confirm and the presses driven from the page at the `console-l0` rung; each
            decision settled by the server's own status and by the state file read cold.
Check:     Press `forget` on a registered, running daemon and read the confirm **before** confirming.
            Confirm it. Delete the recipe it names. Then press `forget` again on a running daemon whose
            recipe is gone.
Evidence:  **the confirm, read before the press**, naming **the two refusals that are in force** and
            the port and pid they are about (`verbs/the-confirm-names-what-forget-refuses`) — the page
            states the situation and **the server decides**; **a registered row's forget answered 400,
            with the record and its port surviving on disk** (`forget/refuses-while-the-recipe-is-registered`);
            **a running daemon's forget answered 400 with `ps -p` showing the process still alive and
            the record still holding its pid** (`forget/refuses-a-running-daemon`) — forgetting a live
            daemon orphans a process nothing here can stop again; and once both refusals are out of the
            way, **the record is gone from the state file read cold**, with the key that used to be
            there (A153 settles what that releases).
Red-proof: **`forget-ignores-running` — demonstrated red on `forget/refuses-a-running-daemon`.** The
            mutation removes the liveness check (`minion-watch/icebox/tests/test-console-daemon-forget.sh:363`) so a
            running daemon is forgettable; the assertion goes red on the 400 and the record's pid. A
            red against a live daemon, not a mock: the process is real, and the refusal is what stops a
            real orphan.
Ran-on:    journey, `console-l0`, as declared — e26-daemon-drive-rerun.log `=== forget e26-ui11-forget ===` opens "rung console-l0 (playwright pixels) probed", and the clean pass made the page. The operator's server on 4247 was unchanged at 38434:1792505867. The mutation sections drove no page; that is the red-proof, not the clean rung. e26-ui.log and e26-ui-2.log clean forget sections are the same rung.
Verdict:   PASS — 2026-10-21 · /qa accept · `minion-watch/icebox/tests/test-console-daemon-forget.sh` clean in e26-daemon-drive-rerun.log (15 passed, 0 failed; e26-ui.log and e26-ui-2.log clean agree): `verbs/the-confirm-names-what-forget-refuses` passed before the press. The log quotes only the first 190 characters of the confirm, which end in the recipe path; the capture that log names, docs/captures/e26-ui11-forget/clean/daemon-forget.json, records that a failure would have been "does not name port 34000", "does not say the press will be refused", or "does not say the daemon is running". A still-registered forget answered 400 and the cold state file still held port 34000. A running forget answered 400, `ps -p` showed pid 94965 alive, and the record still held that pid. With both refusals out of the way the cold state file held 0 keys and the e252-first record was absent. `forget-ignores-running`, on a copy of `_shared/`, answered 200 with the process still alive and the record gone, and turned `forget/refuses-a-running-daemon` red. That red is inside the mutation section.

### A153 — The port the forgotten daemon held is the port the **next** daemon is given
Covers:    E25.2 DONE MEANS 1 ("releases the **port**") · E25.2 STOPS WHEN ("forget confirms and frees
            the port") · `minion-watch/icebox/console/tests/daemon-forget.mjs:684-685`, which states in the guard's own
            words why this is its own assertion and not a line in the refusals criterion
Method:    journey — forget, then start a second daemon from the page; the port's fate is settled by the
            **next allocator's choice**, read from the daemon's own body, the socket table and the row.
Check:     After a successful forget, **start a second, different daemon** and read the port it was
            allocated. Do not ask whether the port is free.
Evidence:  **the second daemon was allocated the same port the forgotten one held** — equal in the
            server's own row, equal in the daemon's own `bound_port`, and the socket table showing
            **that pid LISTENing on it** (`forget/the-freed-port-goes-to-the-next-daemon`). **Why this is
            its own criterion and not an evidence line of A152: a stop produces a quiet socket too, so
            "is the port free" passes on both verbs and settles nothing.** Only a later allocator's
            choice distinguishes a released port from a merely quiet one, and a port released that
            nobody can be given is a port nobody can prove was released.
Red-proof: **`forget-keeps-record` — demonstrated red on
            `forget/the-freed-port-goes-to-the-next-daemon`.** The mutation leaves the record in place
            after the forget (`minion-watch/icebox/tests/test-console-daemon-forget.sh:352`), and `start()` still counts
            that port as taken, so the next daemon is allocated a **different** port. The assertion is
            equality of ports, not a check that nothing listens — which is exactly why the mutation had
            to be caught here.
Ran-on:    journey, `console-l0`, as declared — the same clean pass as A152 in e26-daemon-drive-rerun.log ("rung console-l0 (playwright pixels) probed"; the page started the daemons). The `forget-keeps-record` section skipped the page; that red is not the clean rung.
Verdict:   PASS — 2026-10-21 · /qa accept · clean `forget/the-freed-port-goes-to-the-next-daemon` in e26-daemon-drive-rerun.log: e252-first held 34000, e252-second was allocated 34000, and that pid 95000 was LISTENing on it (the daemon's own `bound_port`, the socket table, and the server's row). The stop earlier in that pass left nothing LISTENing and the row still owning 34000, so a quiet socket is not what this line grades. `forget-keeps-record` left the record on disk and allocated the next daemon 34001, turning that assertion red. Clean tally 15 passed, 0 failed; the mutation tally is not the clean result.

### A154 — The row names both lifetimes, on a row that can be forgotten and on one that cannot
Covers:    E25.2 DONE MEANS 1 ("`forget` … drops the record") · E25.2 DONE MEANS 2 ("nothing in the
            flow requires the operator to know the command, the port, the key or the recipe file") ·
            E25.2 STOPS WHEN ("all four verbs are on the page, forget confirms and frees the port")
Method:    journey — two details opened at the `console-l0` rung, one on a declared project and one on
            a scan-discovered one; the server's own answers settle both lifetimes and the page settles
            only that an operator can read them.
Check:     After forgetting one daemon, open the detail of a **declared** project's daemon and of a
            **scan-discovered** project's daemon, and read the lifetime block on each.
Evidence:  **`POST /projects/<key>/forget` answered 400 for the declared project, with it still
            registered** — and forgetting its *daemon* did not unregister the *project*
            (`project/a-declared-rows-registry-row-cannot-be-forgotten`); and the page naming **both**
            lifetimes **on both kinds of row** (`project/the-page-names-both-lifetimes`): *cannot be
            forgotten* on the declared one, *can be* on the scanned one, and the port named on each. The
            positive half is the load-bearing one: a block that only ever renders the refusal teaches
            the operator that nothing can be, which is the same defect pointing the other way.
Red-proof: **none specific to this clause.** The suite's three mutations are server-side and land on
            `forget/` assertions. **The red that would settle it:** render the refusal branch for every
            row — `project/the-page-names-both-lifetimes` goes red on the scanned project, which is the
            direction nothing else in the wrapper can see. Named for `/tester`, not claimed as
            demonstrated.
Ran-on:    not yet run — authored before dispatch; the declared rung is `console-l0`
Verdict:   PENDING

### A155 — The agent asked with nothing but its own working directory, and the file it wrote names nothing else
Covers:    E25.3 DONE MEANS 1 ("**without the agent knowing the server's port, the daemon's key, the
            route, or holding any credential**") · E25.3 Assumptions ("the file is the one that needs no
            address and no secret")
Method:    read-back — the tool's `ask` verb run as a command taking only a directory, an id and a verb,
            and the request file it wrote read **cold off disk** by a different process.
Check:     From inside a registered project, run the ask with three arguments: the directory, a daemon
            id, and the verb. Then read the request file that appeared.
Evidence:  **the request file's own fields, read cold**: the `verb` and `id` the agent asked for, the
            `project` equal to the directory it ran in, **no `port` key at all**, and **no composite key
            — nothing containing `::`** (`ask/the-agent-needed-no-address-and-no-key`). The claim is
            about what the file **contains**, because that is where "it needed no address and no key"
            either is or is not: a tool that quietly reached the server would have had to put its
            address in here, and that is visible on disk; and **two registered projects serving their
            daemons** (`discovery/two-registered-projects-serve-their-daemons`), so the fixture has
            somewhere for the request to be attributed **at all** — A158 is where the attribution rule
            itself is graded.
Red-proof: **none exists for this clause.** The suite's three mutations are `agent-forgets`,
            `refire-every-tick` and `trusts-the-file-project`, none of which changes what the file
            carries. **The mutant that would settle it:** have the tool resolve the server from the
            marker and stamp `port` and `key` into the request it writes;
            `ask/the-agent-needed-no-address-and-no-key` goes red on both keys. Named for `/tester`,
            not claimed as demonstrated.
Ran-on:    not yet run — authored before dispatch; the declared rung is `server-http`
Verdict:   PENDING

### A156 — The **server** decides which verbs an agent may carry, and each forbidden one is refused by name
Covers:    E25.3 DONE MEANS 3 ("**The server decides which verbs an agent-request may carry.** An
            operator may forget; an agent may not") · E25.3 DONE MEANS 4 ("a verb the agent may not
            carry… is **refused with a reason**") · E25.3 Assumptions ("the file is the one that needs
            no address and no secret")
Method:    read-back — the receipts **the server wrote into the request files**, each read cold from
            disk, with the state file read cold for what the refusals did **not** change.
Check:     In one settle pass, ask for `start`, for `restart` on a daemon that is not running, and for
            an id this project does not register. Then, with the daemon stopped and its recipe deleted,
            ask for `forget`.
Evidence:  **four receipts, each naming the verb it refused and why**
            (`verbs/start-is-the-operators-and-is-refused-by-name`,
            `verbs/restart-is-not-a-back-door-to-start`,
            `verbs/an-unknown-id-is-refused-with-the-ones-that-exist`,
            `verbs/an-agents-forget-is-refused-and-the-port-stays`) — and **two halves that are the
            point rather than decoration**. First, `restart` on a stopped daemon is refused and
            **nothing started**, because restart is stop-then-start: honoured there it would be the one
            verb an agent may not carry, and it would enrol a process in the supervisor's restore set.
            Second, the `forget` refusal is read **after a stop, in a separate pass, against a daemon
            whose recipe is gone and whose process is stopped** — every reason forget has for refusing
            except the policy is out of the way, so the refusal **can only be the policy's** — and
            **the record on disk still holds the same port afterwards**, read cold.
Red-proof: **`agent-forgets` — demonstrated red on `verbs/an-agents-forget-is-refused-and-the-port-stays`.**
            The mutation adds `forget` to `AGENT_VERBS` (`minion-watch/icebox/tests/test-console-daemon-request.sh:341`),
            and the assertion goes red on the refusal and on the port the record no longer holds. The
            pass **deliberately waits a second between the stop and the forbidden forget**: asked
            together, `forget` sorts first by filename and would be decided while the daemon was still
            running — turning the red-proof red by accident, refused by `forget()`'s own liveness check
            rather than by the policy.
Ran-on:    not yet run — authored before dispatch; the declared rung is `server-http`
Verdict:   PENDING

### A157 — A request the server honours acts on the process, exactly once
Covers:    E25.3 DONE MEANS 1 ("the request is **acted on**") · E25.3 STOPS WHEN ("an agent in a fixture
            project causes a restart and a stop with no address and no credential")
Method:    read-back — the process table, the socket table and the state file read **cold**, with the
            receipt the server wrote into the request file as the record of what it decided.
Check:     With a daemon running on a known port, ask for a restart; then, after it settles, ask for a
            stop. Then leave the request alone across **two further watcher ticks** and re-read the row.
Evidence:  **restart**: a **different pid on the same port**, `ps -p` alive, the socket table naming
            the new pid, and the receipt reading `done` (`restart/an-ask-from-an-agent-replaces-the-process`)
            — an agent's ask either reached the process table or it did not; **stop**: the process gone
            from the process table, nothing LISTENing, **and the row and the record on disk still
            holding the port** (`stop/an-ask-from-an-agent-ended-the-process-and-kept-the-port`) — a stop
            that released the port would be A153's act wearing the wrong verb; and **no re-fire**: across
            two idle ticks, **both the pid and `started_at`** unchanged
            (`re-fire/an-honoured-request-is-not-acted-on-again`) — `started_at` is the one that
            matters, because a re-fire that happened to land on the same pid would look like nothing
            happened.
Red-proof: **`refire-every-tick` — demonstrated red on
            `re-fire/an-honoured-request-is-not-acted-on-again`.** The mutation stops the receipt from
            suppressing a settled request (`minion-watch/icebox/tests/test-console-daemon-request.sh:349`), and the daemon
            is replaced again on the next tick. **What this red does NOT settle, stated rather than
            implied:** it proves the receipt stops a second act. **Nothing in the suite mutates the
            server's ability to act at all**, so the `restart/` and `stop/` lines above have no red of
            their own; the mutant that would settle them is to drop `done` receipts from the settle
            pass, which makes every honoured request act on nothing and leaves the re-fire assertion
            green. Named for `/tester`, **not claimed as demonstrated.**
Ran-on:    read-back, server-http, as declared — e26-a157-rerun4.log line 1 is "rung server-http (no page; process table, socket table, cold files)", and e26-a158.log opens on the same rung. Two rendering lines were skipped. The operator's server on 4247 was unchanged at 38434:1792505867. The `console-l0` request sections in e26-ui.log and e26-daemon-drive-rerun.log are a different pass and are not this verdict.
Verdict:   PASS — 2026-10-21 · /qa accept · `minion-watch/icebox/tests/test-console-daemon-request.sh` clean in e26-a157-rerun4.log (16 passed, 0 failed, 2 skipped, no page): restart moved pid 83970 to 84232 on port 34000, the cold receipt read "done", and the record's reason was "restart asked for by e253-agent" (daemon body, `ps`, socket, receipt). Across 2.2s, more than two watcher ticks, pid and `started_at` stayed 84232 and 1792626589.1650748. Stop left that pid gone, nothing LISTENing on 34000, and the cold record still holding 34000. e26-a158.log clean agrees (pid 72437 to 72696, same port, `started_at` unchanged, then the process gone with the port kept). `refire-every-tick` in e26-a157-rerun4.log turned only `re-fire/an-honoured-request-is-not-acted-on-again` red (pid 88126 to 88144 and `started_at` moved; 15 passed, 1 failed). The restart and stop lines have no mutant of their own, which the criterion already says; the red it names was watched.

### A158 — An agent's reach is its own project, structurally: a request naming another project's daemon cannot touch it
Covers:    E25.3 DONE MEANS 2 ("**a file the agent writes into its own project**… the agent needs nothing
            but its own working directory") · E25.3 STOPS WHEN's named likely blocker ("a request the
            server notices but cannot **attribute** to a daemon")
Method:    read-back — a request file written into project **B** carrying project **A**'s path, read cold,
            with A's row and A's record read cold.
Check:     With a daemon running in project A, write a request into **project B** that names A's daemon
            id and carries A's path in its body. Let the server settle it. Then read B's receipt, and
            read A's daemon.
Evidence:  **B's receipt reads `refused` with a reason naming that no daemon with the id exists
            there** (`attribution/a-request-cannot-name-another-projects-daemon`), and **A's daemon is
            untouched**: its row still reads `stopped` with no pid, and its record on disk still holds
            `pid: null` and A's own port. The claim is structural rather than a policy — **the server
            derives the daemon from where it FOUND the file**, so a request placed in one repository
            cannot name a daemon in another, and the file's own claim about its project is not believed.
Red-proof: **`trusts-the-file-project` — demonstrated red on
            `attribution/a-request-cannot-name-another-projects-daemon`.** The mutation makes the
            server believe the file about its own project (`minion-watch/icebox/tests/test-console-daemon-request.sh:358`),
            and B's request then acts on A's daemon. A158's own assertion goes red, and the other two
            mutations in that suite stay green on it — the reason attribution is a criterion and not a
            property of the policy table.
Ran-on:    read-back, server-http, as declared — e26-a158.log and e26-a157-rerun4.log both open "rung server-http (no page; process table, socket table, cold files)". The operator's server on 4247 was unchanged at 38434:1792505867.
Verdict:   PASS — 2026-10-21 · /qa accept · clean in both logs (16 passed, 0 failed, 2 skipped): B's cold receipt read "refused: this project registers no daemon with the id 'e253-web' — the ids here are: e253-api", and A's row stayed stopped on port 34000 with no pid (e26-a158.log: A's pid stayed 72696 across the ask; e26-a157-rerun4.log: 84232). `trusts-the-file-project` in both logs made B's request act on A's daemon (receipt "done", a new pid on 34000) and turned only `attribution/a-request-cannot-name-another-projects-daemon` red (15 passed, 1 failed). In e26-a157-rerun4.log the `refire-every-tick` section left that attribution line green. e26-a158.log's refire section also reddened it, as collateral of that mutation, not of the clean path.

### A159 — A request that cannot be honoured is refused with a reason and leaves nothing behind
Covers:    E25.3 DONE MEANS 4 ("a request that cannot be honoured — an unknown daemon, a verb the agent
            may not carry, **a malformed request** — is **refused with a reason** and **leaves nothing
            behind**") · E25.3's own note that a server that repairs the file "would have taken a file
            written by an agent and rewritten it"
Method:    read-back — the malformed request's **bytes** before and after the settle pass, with the
            server's own answer naming it invalid, and the project's `git status` read after every ask
            in the flow.
Check:     Write a file that is not JSON into a registered project's request directory, alongside a
            `stop` and the foreign request, and let one settle pass carry all three. Then compare the
            malformed file's bytes, and read `git status` in the project.
Evidence:  **the file byte-identical afterwards** — same length, same content
            (`refusal/a-malformed-request-is-left-exactly-as-it-was`) — **and the server's own
            `GET /daemons` naming it invalid** with a reason. **There is no receipt to read here by
            design**, so the claim is that nothing was written: a server that repaired the file would
            have rewritten a file an agent put there, which is the clobbering every other reader in
            this library refuses. And **`git status --porcelain` empty after every ask in the flow**
            (`hygiene/the-project-is-still-clean-after-every-ask`) — a notice that dirties the
            repository it is delivered into is a defect even when it works, and the refusal is the one
            case that must not leave a note behind.
Red-proof: **none exists for this clause.** The suite's three mutations are `agent-forgets`,
            `refire-every-tick` and `trusts-the-file-project`; none of them touches the malformed path,
            and **A156's own red (`agent-forgets`) is the near miss** — it proves the verb policy is
            enforced, not that an unparseable file is left alone. **The mutant that would settle it:**
            have the settle pass write a receipt into an unreadable request, or drop a `.iahp/` note
            into the project while refusing — either one turns this assertion red while every other
            assertion in the suite stays green. Named for `/tester`, **not claimed as demonstrated.**
Ran-on:    not yet run — authored before dispatch; the declared rung is `server-http`
Verdict:   PENDING

**Folded deliberately, so the next reader does not re-open them** (`skills/qa/SKILL.md § A Criterion Is Not
a Test`):

- **Six parts became 23 criteria, not one per clause.** The counts are E24.1 **3**, E24.2 **4**,
  E24.3 **3**, E25.1 **3**, E25.2 **5**, E25.3 **5**. Each is one outcome that can fail
  independently; the clauses that cannot are evidence lines underneath, and one criterion per
  forbidden verb, per candidate, or per assertion would have produced a test function for ever.
  **Three of the 23 are graded against more than one part, which is why `grep 'E24' docs/ACCEPTANCE.md`
  counts 26 and there are only 23 blocks**: A142 and A143 also carry E25.1's own lifetime rule
  (clearing a declaration is not unregistering), and A149 carries E24.3's ask *and* E25.1's fix, which
  is the same promise seen from each side. **None of the three is counted twice** — each has one home
  and one guard.
- **"one criterion per forbidden verb" is folded into A156 on purpose.** The verb policy is one table
  in the server, and `start`, `forget`, a back-door `restart` and an unknown id fail or pass together
  as a policy; four criteria would grade one property four times.
- **A147 carries its own control.** `watch/iahp-still-polls` and `watch/restart-names-the-path` are
  evidence lines of the `self` criterion, not criteria of their own: without them, "iahp does not poll
  a `self` daemon" is satisfied by a server that polls nothing, so the control and the claim fail
  together and are one outcome.
- **A153 is separate from A152 and would be wrong folded in.** A stop produces a quiet socket too, so
  "the port is free" cannot tell the two verbs apart; only the next allocator's choice can.
- **A141 folds the advisory pair into the exclusion clause** — a project whose exclude file cannot be
  written is the one case allowed to go without a marker, and it is the boundary of the same guarantee
  rather than a second outcome.
- **A157 folds the act and the no-re-fire into one criterion**, because "the request produced exactly
  one lifecycle action" is one outcome; the two settle it from opposite directions (a re-fire is the
  action happening twice) and the red-proof for it is named honestly as covering one of the three
  evidence lines.
- **A144 is the only rung-6 criterion in this addendum, and it is the only honest rung for it** — the
  surface is two markdown documents and prose is this library's product. Its behavioural half is A145
  and A146, which are read-backs against a running fixture server.

**Gaps filled, recorded per `skills/qa/SKILL.md § Filling Gaps`** (each vetoable on review):

1. **A137 grades "the list the operator chooses from is the true one"**, including the withdrawal of a
   stale list (`picker/stale-directory-withdraws-list`), which E24.1's DONE MEANS does not name.
   Assumption: a stale candidate list is the same defect as a wrong one — both are a list the server
   would not answer now.
2. **A141 reads "never asked to edit its tracked `.gitignore`" as settled by an empty
   `git status --porcelain`**, because a modified tracked `.gitignore` appears there as
   ` M .gitignore` and no separate assertion exists. If `/tester` would rather have a named assertion
   for it, that is one line of red-proof, not a new criterion.
3. **A140's ledger clause reads "the one for that repository" as `git rev-parse --git-common-dir`**
   equality plus the file existing on disk, which is what E24.2 DONE MEANS 4 states and what the
   guard asserts. Assumption: the filename's shape (`iahp-pm-coord.md`) is not itself part of the
   contract — the guard pins it, and this criterion grades the **directory**, not the name.
4. **A148 grades "pending" as argv and cwd only.** E25.1's status line says the comparison covers
   argv and cwd "because `reload` and `watch` are re-read every tick"; this criterion follows the
   epic rather than widening it, and says so in the block.
5. **No BLOCKED criterion is claimed in this addendum, and none was manufactured.** A blocked
   criterion would have to name a genuinely missing input; the candidates here — a missing agent rung
   (E24.3), a missing `e241-*` capture (E24.1), and five clauses with no mutation of their own — are
   **findings about the instruments, not missing inputs**, and each is written into a block or into
   § Claims no instrument can settle rather than turned into a verdict.
6. **The E24.2 capture finding is the parts' own, not a new one.** `docs/captures/e242-marker-20261018T123721/clean/marker-still-there.json`
   is bravo's marker, not the forgotten alpha's: the file's **name** asserts something its content
   does not. E24.2's status line records it, and A142 names the assertions that settle the claim
   instead — `forget/the-marker-goes-when-the-row-does` and `absent/an-unregistered-repo-has-no-marker`
   — so a criterion never has to lean on that filename.

**For `/pm` and `/tester`, from this addendum (QA writes neither file):**

- **`docs/TODO.md`** — an agent rung in `.agents.json → harness` is the only thing that can close
  E24.3's *"a real agent obeys these instructions"*, and it is a config decision, not a task.
- **`docs/EPICS.md`** — six status lines say *"NO `A#` COVERS THIS"*; those six sentences are now
  false, and **the parts' DELIVERED lines should point at `A137`–`A159`** the way E19's do.
- **`minion-watch/icebox/tests/test-console-project-picker.sh`** — default its output into `docs/captures/`, and
  `git check-ignore` it as `test-console-marker-asks.sh:112-114` already does, so E24.1's evidence is
  committed like the other five.
- **Nine mutants that would turn a clause red, one named per criterion above** — A137 (glob instead of
  resolve), A139 (drop the save's digest), A140 (write the ledger into `<git-dir>` rather than
  `<git-common-dir>`), A143 (the writer's compare-before-write), A150 (remove a verb from the page),
  A154 (render the refusal branch for every row), A155 (stamp an address into the request), A157
  (drop the settle receipt), A159 (write into an unreadable request). **Nine, and each is one line in
  a copy** — none has been run, and none is claimed as demonstrated.

## Scope addendum 2026-10-20 — the 58 routes, the live route table, the operator's own server, and the journey catalog (A160–A177)

**Five substantial pieces of work landed and not one of them had a criterion.** The server now
declares **58 routes across 17 modules** (`minion-watch/icebox/console/drivers/console-contract.py --list`); five suites landed
that exercise the sixteen routes which had no test reference at all, each over real HTTP against a
real server process; a **live** route-table check landed that starts a server and asks it one
question per declared route; the operator's own server could not be restarted by its own launcher
and one pidfile stopped the wrong process; and a path that is not a repository answered `500` where
the same server answers `400` for its sibling. Alongside them, `docs/USER-JOURNEY.md` arrived with
**sixteen journeys**, each carrying what *"the story is true"* means — the definition the criteria
in this addendum point at.

**Every instrument below was read in full before a word was written about it, and every one was
run.** The five new suites and the live check, measured **2026-10-20** in a clean worktree
(`qa-routes`, branched from `main` at `96acf54`), each against its own server on a harness port:

| Instrument | Result | What it settles |
|---|---|---|
| `minion-watch/icebox/tests/test-server-routes-connectors.sh` | **42 passed / 0 failed** (8 s) | the four connector routes, over HTTP |
| `minion-watch/icebox/tests/test-server-routes-schedule.sh` | **51 passed / 0 failed** (19 s) | the five schedule routes, over HTTP |
| `minion-watch/icebox/tests/test-server-routes-laya.sh` | **48 passed / 0 failed** (14 s) | the two laya routes, over HTTP |
| `minion-watch/icebox/tests/test-server-routes-misc.sh` | **58 passed / 0 failed** (20 s) | the five loose routes, over HTTP |
| `minion-watch/icebox/tests/test-console-contract-live.sh` | **18 passed / 0 failed** (6 s) | all 58 declared routes, against a live server |
| `minion-watch/icebox/tests/test-operator-server-restart.sh` | **13 passed / 0 failed** | the operator's own launcher, the flag, the per-port lock |

**217 assertions over real HTTP, plus 13 over the launcher.** None of them settled by calling a
route module in-process; every one is settled by the response **and** by the server's own state on
disk, because a response alone cannot tell "the write happened" from "the write was refused
politely".

**Containment, inherited from the A137–A159 preamble and unchanged.** 4247 is in
`harness.reservedPorts` and is **the operator's own server**. Nothing in this addendum binds it,
drives a mutating flow against it, or stops it; every server-driven criterion takes its port from
`harness_port()` out of `harness.agentPortRange` `[34000, 47999]`, and the live check asserts the
port it bound is not 4247. **The red-proofs are disclosed for what they are, per `F36`:** five of
the six are shown on a **byte-copy** of the route module in a fixture directory, serving a second
server on a harness port; one — the operator branch — is shown on the **real**
`minion-watch/icebox/server/iahp-server.sh` in place, with the suite asserting the launcher is byte-identical
afterwards. Each block says which it is, and says what it leaves unproven.

**The journeys are cited by id, and that is deliberate.** The catalog's own subsection form — a
journey id, a section sign, and the subsection's name — does not resolve under this repository's
reference checker; A177 measures that and explains why. So a criterion here cites `journey J14` and
names the subsection in prose, rather than reproducing a form the checker cannot read and adding a
dangling citation to the one file that grades `F30`.

### A160 — Every one of the sixteen routes that had no test reference now answers over real HTTP

Covers:    the 58-route surface · E15.13 DONE MEANS (the modules are attached and answer) ·
            journeys J13, J14, J15 (the surfaces those routes belong to)
Method:    read-back — real HTTP against a real server process, settled by the response AND by the
            server's own state on disk, never by calling a route module in-process.
Check:     Start the server on a harness port against a fixture repo, then drive each of the sixteen
            routes that had no test reference before 2026-10-20: the four connector routes, the five
            schedule routes, the two laya routes, and the five loose ones — `POST /config/reload`,
            `GET /questions`, `GET /sendlog/<repo>`, `GET /daemons/<key>/log` and
            `GET /@tswb/runtime/<rest>`.
Evidence:  the five suites' populations, measured 2026-10-20: connectors **42/0**, schedule
            **51/0**, laya **48/0**, misc **58/0**, live **18/0** — **217 assertions over real
            HTTP**; every refusal among them a typed `bad_request`/`not_found` rather than a 500
            (`POST /connectors` with no label, `POST /schedule/<repo>` with an unparseable time,
            `POST /laya` with an unknown config field, `POST /config/reload` with a body that is
            not JSON, `GET /connectors/<an id that was never minted>`); and the server's own state
            read back off disk — the connector's state file, the project's `schedule.json`, the
            laya panel's stored config, the ledger the sendlog route read.
Red-proof: **the coverage was sensitive enough to catch a real defect, and that is the red.** The
            sendlog assertion was written as a **characterisation of the defect** — it recorded the
            `500 write_failed` so that when the route was fixed the assertion would go **RED** and
            the fix would be made visible instead of absorbed. It did exactly that: at `6129cff` the
            suite reported **57 passed / 1 failed**, and at `96acf54` it reports **58/0**. **The red
            was against the real subject** — the repo's own `minion-watch/icebox/server/server_sendlog.py`, reverted for
            the demonstration — and it is the one red in this addendum that is a defect rather than
            a mutant.
            **What this red does not settle:** it covers one route. **The population has no red of
            its own**: each of the four route suites carries exactly **one** in-suite mutation, and
            between them those four mutations touch **four** assertions across the sixteen routes —
            the connector list, the schedule delete, the laya digest gate and the sendlog session
            filter. **Every other assertion in those 217 is positive-only.** The mutant that would
            settle the population claim is to point the five suites at a routes directory with one
            module removed and watch each suite's route-specific assertions go red. Named for
            `/tester`, **not claimed as demonstrated.**
            **As graded 2026-10-20:** the population's own red, which this line says is "Named for `/tester`, **not claimed as
            demonstrated**", **has now been demonstrated.** Each route suite was run against a routes fixture with its own
            module removed: connectors **15 passed / 27 failed**, schedule **14/37**, laya **7/41**, misc **48/10** — every
            suite's route-specific assertions went red, so a route that stopped answering would be caught. **One caveat on
            the numbers, and it is about the instrument rather than the claim:** the misc suite is not reproducible on a
            shared machine. Its machine-global assertion — "the real tmux sessions on this machine are byte-identical
            before/after" — went red in **1 of 3** runs, because another agent's session created a tmux session mid-run.
            The sixteen routes' own assertions are deterministic; the flakiness is in the suite's safety net. Finding for
            `/tester`: that assertion is machine-global and is red by any other session's tmux activity.
Ran-on:    read-back over real HTTP (server-http) — as declared; 2026-10-20
Verdict:   PASS — 2026-10-20 · the four route suites and the live suite, re-run on this corpus: 42/0, 51/0, 48/0, 58/0, 18/0 — 217 assertions over real HTTP; the sixteen routes are the ones the modules themselves declare, read off their ROUTES tables; and each suite's route assertions were watched go RED with its module removed.

### A161 — The connector secret never crosses into an HTTP response, and a replace swaps it

Covers:    E15.20 DONE MEANS (the secret is **write-only**) · journey J14 — the *The Secret* and
            *The Row* subsections ("no surface of this page can display the secret again")
Method:    read-back — real HTTP, plus the server's own state file read off disk, because a server
            that never STORED the secret would pass a leak check while having thrown the login away.
Check:     Establish a connector with a known secret over HTTP, then read it back through
            `GET /connectors`, `GET /connectors/<id>` and the write's own response. Then replace it.
Evidence:  the secret string absent from **every** response body — the establish's own answer, the
            list, the detail — and `browser_profile` absent too; the secret **present** in the
            server's own state file on disk (so it was stored, not discarded); and after
            `POST /connectors/<id>/replace` the **old** secret gone from the stored state and the
            **new** one present, with the id, the platform and the label unchanged — a replace is
            not an establish, and the list still holds exactly one row.
Red-proof: **`red-proof: the MUTANT route hides the connector it just established` — demonstrated
            red on every run of `minion-watch/icebox/tests/test-server-routes-connectors.sh` (42/0, measured
            2026-10-20).** The mutation replaces the list route's body with an empty list
            (`minion-watch/icebox/tests/test-server-routes-connectors.sh:301`), and the suite asserts the MUTANT
            server hides the connector it just established — which is exactly what the suite's own
            `GET /connectors: the established connector is listed` assertion forbids.
            **Disclosed as a clone, per `F36`:** the mutation is applied to a byte-copy of
            `minion-watch/icebox/server/server_routes/connectors.py` in a fixture directory, serving a second server on
            a harness port. It shows the assertion is load-bearing on that exact source line; **it
            does not show the suite's own assertion going red**, because the suite drives a
            different server.
            **And it says nothing about the leak half at all** — the mutant HIDES a connector
            rather than leaking one, so **the secret-containment claim has no red of its own.**
            The mutant that would settle it is to make the route echo the stored secret in its
            response body. Named for `/tester`, **not claimed as demonstrated.**
            **As graded 2026-10-20:** the mutant this line names and does not claim — make the route echo the stored secret
            in its response body — was built and run, on a copy of `minion-watch/icebox/server/server_routes/connectors.py` whose
            `GET /connectors` returns the stored secret. The suite went **RED**: "GET /connectors: the list does not carry
            the secret either — s3cret-one-do-not-log LEAKED into: {...}". The secret-containment claim therefore has a
            red of its own, and the two are now one proof rather than one proof and a hope.
Ran-on:    read-back over real HTTP (server-http) — as declared; 2026-10-20
Verdict:   PASS — 2026-10-20 · minion-watch/icebox/tests/test-server-routes-connectors.sh 42/0, and a mutant that makes GET /connectors echo the stored secret turned the leak assertion RED with the secret visible on the wire — so the secret-containment claim now has a red of its own, which this block said it did not.

### A162 — A schedule that answers "deleted" is gone from the project's own file

Covers:    E15.18 DONE MEANS (the schedule routes) · journey J13 — the *The Definition* and *The
            Fire* subsections ("**Save** writes the definition **into the target project**")
Method:    read-back — the project's own `schedule.json` read cold off disk, and the route read back
            over HTTP afterwards.
Check:     Define a schedule over HTTP, delete it, then read the project's own file and the list.
Evidence:  the delete's own answer names the id it deleted; **the id is gone from the project's own
            file**; the list no longer carries it; and a second delete of the same id answers **404
            `not_found`** rather than a silent success.
Red-proof: **`red-proof: the MUTANT route still answers 'deleted'` and `red-proof: the MUTANT
            route's schedule SURVIVED the delete it reported` — demonstrated red on every run of
            `minion-watch/icebox/tests/test-server-routes-schedule.sh` (51/0, measured 2026-10-20).** The mutation
            makes the delete route answer "deleted" WITHOUT deleting
            (`minion-watch/icebox/tests/test-server-routes-schedule.sh:387`), and the suite asserts the mutant's
            schedule SURVIVED the delete it reported — precisely what the suite's own
            `DELETE /schedule/<repo>/<id>: the id is gone from the project's own file` assertion
            forbids. **Disclosed as a clone** (`F36`): the mutation is applied to a copy of
            `minion-watch/icebox/server/server_routes/schedule.py` in a fixture directory, serving a second server on a
            harness port.
            **What it does not settle:** it covers the **delete** only. The create, the
            update-in-place and the fire carry **no red of their own** — the schedule suite's other
            assertions are positive-only. The mutant that would settle the update is to make
            `POST /schedule/<repo>/<id>` create a second schedule instead of replacing the first;
            the one that would settle the create is to answer an id the server never minted. Named
            for `/tester`, **not claimed as demonstrated.**
            **As graded 2026-10-20:** the update mutant this line names — make `POST /schedule/<repo>/<id>` create a
            second schedule instead of replacing the first — was built and run, by making `server_schedule.save` mint a
            fresh id on every call. **Three assertions went RED:** "the id is UNCHANGED (an update is not a create)", "it
            is still ONE schedule, not two", and "with an unparseable time: the schedule did NOT change". The create
            still carries no red of its own, as this line says, and the mutant that would settle it is still the one
            named.
Ran-on:    read-back over real HTTP (server-http) — as declared; 2026-10-20
Verdict:   PASS — 2026-10-20 · minion-watch/icebox/tests/test-server-routes-schedule.sh 51/0; the delete's own mutant is red on every run, and a second mutant — an update that mints a second id — reddens the three update assertions this block listed as carrying no red.

### A163 — A fire whose named connector has expired sends nothing and starts no session

Covers:    E15.18 DONE MEANS · journey J13 — the *The Result* subsection ("A schedule whose named
            login is expired or unknown reads *connector expired*, nothing is sent, and no session
            is started")
Method:    read-back — the project's own `schedule.json`, the ledger and the session table, read cold,
            with the route's own answer as the record of what it decided.
Check:     Attach an expired connector to a schedule, fire it over HTTP, then read the project's own
            file, the ledger and the session table.
Evidence:  the fire's answer reads **"connector expired"**; **no ledger row** (nothing was sent);
            **no sender**; **no session was started** — the connector is checked *before* the
            session is started, and the suite counts the sessions before and after to prove it; and
            the project's own `schedule.json` records the result **and the time it happened**.
Red-proof: **none exists for this clause, and this line is where that is said rather than implied.**
            The schedule suite's one mutation is the delete (`A162`), and **nothing in it touches the
            fire**, so no assertion here has been watched to go red for a fire reason. The mutant
            that would settle it is to check the connector *after* the inject — the fire would then
            report "fired" with a ledger row behind it, and the two assertions that name the absence
            of a ledger row and of a sender would go red. Named for `/tester`, **not claimed as
            demonstrated.**
            **As graded 2026-10-20:** the mutant this line names — check the connector *after* the inject — was built and
            run, by making the expired-connector branch in `server_schedule.fire` not short-circuit. **Four assertions
            went RED:** "the result is 'connector expired'" (got *started*), "no ledger row (nothing was sent)" (got a
            row id), "no sender (nothing was sent)" (got the sender record), and "the fire was recorded in the project's
            schedule.json" (got *started*). **One evidence line did NOT go red, and it is named here rather than left
            implied:** "the fire started NO session (the login is checked first)" stayed GREEN even though that fire
            reported *started* and wrote a ledger row. The suite makes a point-in-time `tmux has-session` check, **not**
            the before-and-after count this block's Evidence describes, and the session was already gone when the check
            ran. The product's behaviour is right — the guard returns before tmux is touched, and the three red
            assertions are what prove the ordering — but that one assertion is **not load-bearing**. Finding for
            `/tester` and for this criterion's next revision.
Ran-on:    read-back over real HTTP (server-http) — as declared; 2026-10-20
Verdict:   PASS — 2026-10-20 · minion-watch/icebox/tests/test-server-routes-schedule.sh 51/0; the criterion's own named mutant turned three of the four evidence lines RED — the result, the absent ledger row and the absent sender. One evidence line did NOT go red, and it is named in the Red-proof note rather than left implied.

### A164 — The laya write is digest-gated: a stale digest is refused and the panel does not change

Covers:    E15.22 DONE MEANS (the laya panel) · journey J15 — the *The Config* subsection ("The write
            is digest-gated, and a stale digest is refused with the server's own sentence rather
            than merged")
Method:    read-back — the panel read back over HTTP after the refused write, and the stored config
            read off disk.
Check:     Read the panel, write it with the digest it shows, then write it again with the PREVIOUS
            digest, then read the panel back.
Evidence:  the first write lands and the digest **changes**; the stale write is refused with the
            server's own error (`stale_laya`) and a **400**, not a 500; **the panel did not change** —
            the config value, the behavior mode and the digest are all exactly what they were; and
            a write naming an unknown config field, one naming `behavior.mode=decide`, one with a
            non-string type and one with no digest at all are refused the same way and leave the
            panel alone.
Red-proof: **`red-proof: the MUTANT route ACCEPTED a stale digest` and `red-proof: the MUTANT
            route's panel CHANGED on a stale write` — demonstrated red on every run of
            `minion-watch/icebox/tests/test-server-routes-laya.sh` (48/0, measured 2026-10-20).** The mutation makes
            the save route ignore the digest it was given and save with the current one
            (`minion-watch/icebox/tests/test-server-routes-laya.sh:302`), and the suite asserts the mutant ACCEPTED a
            stale digest and that its panel CHANGED — precisely what the suite's own
            `POST /laya with a stale digest: the panel did NOT change` assertion forbids. Disclosed
            as a clone (`F36`): the mutation is applied to a copy of
            `minion-watch/icebox/server/server_routes/laya.py` in a fixture directory, serving a second server on a
            harness port. **What it does not settle:** it covers the **digest gate** only; the
            config and behavior round-trips carry no red of their own.
            **As graded 2026-10-20:** the suite's own digest-gate mutant is red on every run, and it turns exactly the two
            assertions this line names — "the MUTANT route ACCEPTED a stale digest" and "the MUTANT route's panel CHANGED
            on a stale write". The config and behavior round-trips still carry no red of their own, as this line says,
            and the mutant that would settle them is still the one named.
Ran-on:    read-back over real HTTP (server-http) — as declared; 2026-10-20
Verdict:   PASS — 2026-10-20 · minion-watch/icebox/tests/test-server-routes-laya.sh 48/0; the suite's own digest-gate mutant is red on every run and it turns exactly the two assertions this block names — the stale digest ACCEPTED, and the panel CHANGED on a stale write.

### A165 — A reload names what changed, and the server then serves the reloaded value

Covers:    E15.1 DONE MEANS (the config is a file the server reads, and a reload makes it serve the
            file it now names) · **no journey covers this surface, and none is expected** — it is a
            server-internal route, not one of the catalog's 26 surfaces
Method:    read-back — the config file on disk, then the server's own `/config` and `/health`
            answered over HTTP after the reload.
Check:     Change a value in the config file on disk, then `POST /config/reload`, then read the
            server's config and digest back over HTTP.
Evidence:  the reload **names the key it changed**; **the server then serves the reloaded value**
            and the reloaded digest — the value read back over HTTP is the one on disk, not the one
            the process had cached; a second reload with nothing changed names **nothing** and
            leaves the digest alone; and a body that is not JSON is refused as `bad_request` rather
            than answered with a 500.
Red-proof: **none exists for this clause, and this line is where that is said rather than implied.**
            The misc suite's one mutation is the sendlog route's session filter (`A174`),
            **nothing in it touches the reload**, and no reload assertion has been watched to go
            red. The mutant that would settle it is to make the reload answer `reloaded=true` while
            the server keeps serving the old value — the assertion that would catch it is
            `POST /config/reload: the reloaded value is the one the server serves`, which is
            **positive-only today**. Named for `/tester`, **not claimed as demonstrated.**
            **As graded 2026-10-20:** the mutant this line names is **not constructible as written**, and the reason is
            worth stating rather than leaving as an unrun red: the config file is the source of truth and `resolve()`
            re-stats it on **every** request, so a server cannot keep serving a stale value — "make the reload answer
            `reloaded=true` while the server keeps serving the old value" has no implementation. The constructible
            mutant **is** red-proofed: a copy of `minion-watch/icebox/server/server_routes/config.py` whose reload reports `changed=[]`
            while the file has changed turned "a changed config file is NAMED by the reload" **RED**, and the three
            assertions downstream of it with it. So the reload's load-bearing observable is the **changed list**, and
            "the reloaded value is the one the server serves" is a property of the config loader rather than of the
            reload route. The criterion's claim is true and now has a red; the assertion it names as the catcher is not
            the one that catches.
Ran-on:    read-back over real HTTP (server-http) — as declared; 2026-10-20
Verdict:   PASS — 2026-10-20 · minion-watch/icebox/tests/test-server-routes-misc.sh 58/0; a mutant that makes the reload name nothing turns the reload's assertions RED. The mutant this block names is not constructible as written — the Red-proof note says why, and which assertion is the load-bearing one.

### A166 — The questions route raises exactly one question for a dead pane, and names the pane

Covers:    E15.29 DONE MEANS ("the server flags what wants deciding, and **never decides it**") ·
            **no journey covers this surface, and none is expected** — the catalog's 26 surfaces are
            the console's, and this is a server-side flag
Method:    read-back — the route's own answer over HTTP, with the session table read cold to confirm
            what the question was raised about.
Check:     With a session whose pane is dead, read `GET /questions`; then read it again on a machine
            with nothing dead.
Evidence:  exactly **one** question, of the session-attention type, whose reason **names the dead
            pane**; its options are the live sessions; the idle threshold is reported (1800); and a
            clean machine answers with an **empty list**, because "no questions" is an answer and a
            missing row is not — **the empty list is the negative control, and it is what makes the
            one question mean anything.**
Red-proof: **none exists for this clause.** The misc suite's one mutation is the sendlog route's
            session filter; nothing in it touches the questions route, so no assertion here has been
            watched to go red. The mutant that would settle it is to answer every request with an
            empty list — `GET /questions: a dead pane raises exactly one question` would go red while
            `GET /questions: a clean machine has NO questions` stayed green, which is **exactly why
            the first assertion is the load-bearing one and the second is the control.** Named for
            `/tester`, **not claimed as demonstrated.**
            **As graded 2026-10-20:** the mutant this line names — answer every request with an empty list — was built
            and run, on a copy of `minion-watch/icebox/server/server_routes/questions.py` whose `list_questions` returns `[]`. **Five
            assertions went RED** — "a dead pane raises exactly one question" (got 0), "the question is the
            session-attention one", "the question asks which session wants attention", "the options are the live
            sessions", "the reason names the dead pane" — and "a clean machine has NO questions" **stayed green**,
            which is exactly the discrimination the mutant was supposed to make visible. **One caveat:** the question
            count is computed from the **machine's** tmux table, so on a box carrying other agents' live and dead panes
            both the count and the empty-list control are machine-global.
Ran-on:    read-back over real HTTP (server-http) — as declared; 2026-10-20
Verdict:   PASS — 2026-10-20 · minion-watch/icebox/tests/test-server-routes-misc.sh 58/0; a mutant that answers every /questions with an empty list turns the five dead-pane assertions RED and leaves the clean-machine control GREEN — the discrimination this block claims, demonstrated rather than asserted.

### A167 — The live check's verdict is about the dispatcher's table, not about whether the resource exists

Covers:    the 58-route surface · E15.13 DONE MEANS (the server is attached and serving) · the
            journeys whose surfaces those routes are (J13, J14, J15)
Method:    read-back — a real server process, asked one question per declared route over HTTP.
Check:     Run `minion-watch/icebox/console/drivers/console-contract.py --live` against a server it started, then against a
            routes directory with one module removed.
Evidence:  the green run: **58 declared routes probed**, **zero** reported `MISSING`, and the verdict
            "every one of the 58 declared route(s) is served by the live server". **That the count
            can be zero IS the evidence, and it is not a trivial zero:** every probe value is a thing
            that CANNOT exist on the machine — a project key that was never registered, a connector
            id that was never minted, a session name that does not exist — so the handlers REFUSE,
            and a handler's own 404 ("no connector 'x'") is **not** the dispatcher's ("no route
            matches GET /path"). **A check that conflated the two would report those refusals as
            missing routes, and could not report a complete table for a server that was missing
            them.**
            The red run: a routes directory with `minion-watch/icebox/server/server_routes/candidates.py` removed makes
            the check exit 1, name **MISSING GET /candidates** and its part **E24.1**, say the live
            server's parts differ from the modules on disk, and report **exactly one** route not
            served — the specificity matters, because a red that named more than one would mean the
            probe is not pointed at the thing it claims.
Red-proof: **the red run above IS the red, and it runs on every execution of
            `minion-watch/icebox/tests/test-console-contract-live.sh` (18/0, measured 2026-10-20).** The suite builds
            the subset from the real route modules, removes exactly one, asserts the removed module
            **was really there** first (so a renamed file cannot make the proof vacuous), and then
            asserts the red.
            **What the red does NOT settle, stated rather than implied:** the check prints **one
            line per missing route and no per-route answer**, so "the handler's own 404 was seen and
            not counted" is **inferred from the probe values being unsatisfiable**, not observed per
            route. A check that counted refusals as missing would print ~40 `MISSING` lines on the
            GREEN run and could not report the zero this criterion's evidence names — but nothing in
            the suite prints the refusals, so a reader sees the count and the verdict, not the
            refusals. **The mutant that would settle the inference** is to make the dispatcher's
            miss test treat any 404 as a miss; the green run would then go red, which is the proof
            this criterion wants. Named for `/tester`, **not claimed as demonstrated.**
            **As graded 2026-10-20:** the mutant this line names and does not claim — make the dispatcher's miss test
            treat any 404 as a miss — was built and run against a copy of `minion-watch/icebox/console/drivers/console-contract.py`. The green run
            went **RED** and reported **14 routes not served**: the handler's own 404s are real, are seen, and are not
            counted. **The number in this line is "~40"; the measured figure is 14.** The inference is now demonstrated
            rather than inferred, and the reader can watch the green run go red for exactly the reason it exists.
Ran-on:    read-back over real HTTP (server-http) — as declared; 2026-10-20
Verdict:   PASS — 2026-10-20 · minion-watch/icebox/tests/test-console-contract-live.sh 18/0, plus the mutant this block names and would not claim — the dispatcher's miss test treating ANY 404 as a miss — which turns the green run RED with 14 routes reported not served. The inference is now demonstrated, not inferred.

### A168 — The live check refuses when no server answers, rather than reporting a complete route table

Covers:    the 58-route surface · E15.13 DONE MEANS (the server is attached and answering)
Method:    read-back — a port with nothing listening on it, and a routes directory that is not there.
Check:     Point the live check at a port nothing is listening on, then at a routes directory that
            does not exist.
Evidence:  **exit 2** in both cases, never 0; the refusal says why ("no server is answering on port
            N — refusing to report green"); and the port the check binds for its own server is
            **not 4247**, the operator's own — it comes from `harness_port`, which skips
            `harness.reservedPorts`.
Red-proof: **the refusal IS the red, and it is demonstrated on every execution** — the dead-port
            case is the refusal case, so there is nothing further to break: the live check returns 2
            before it probes anything, when `/health` does not answer with `ok`.
            **The consequence this protects against is the one that matters:** a check pointed at a
            dead port would otherwise report "58 declared routes, all served" for a server that was
            **never asked** — every probe would fail to connect, and "did not connect" is not "no
            route matches". **A count that conflated the two would report a complete table for a
            server that was missing routes**, and this is the exit code that stops it.
            **As graded 2026-10-20:** the refusal is the red and it is demonstrated: **exit 2** for a port nothing is
            listening on, **exit 2** for a routes directory that is not there, and the port the check bound came from
            `harness_port` and was not 4247.
Ran-on:    read-back over real HTTP (server-http) — as declared; 2026-10-20
Verdict:   PASS — 2026-10-20 · minion-watch/icebox/tests/test-console-contract-live.sh 18/0, including exit 2 for a port nothing is listening on and exit 2 for a routes directory that is not there; the port the check bound came from harness_port and was not 4247.

### A169 — The live server's parts are the modules on disk, and every part is named by an epic

Covers:    the 58-route surface · E15.13 DONE MEANS (the parts are attached and each is one epic's)
            · `docs/EPICS.md` (the epics that own the parts)
Method:    read-back — the live server's own `/health` parts, against the parts the modules on disk
            declare, against the epic headings in `docs/EPICS.md`.
Check:     Run the live check against a server it started, then against the routes directory with
            one module removed.
Evidence:  the green run: the live server's parts **equal** the parts the modules on disk declare —
            sixteen parts, measured — and **every part the live server declares is named by an epic
            heading** in `docs/EPICS.md`; the red run: the server missing one module says **"the
            live server's parts differ from the modules on disk"** and names the part it did not
            load.
Red-proof: **the red run is the red, and it runs on every execution of
            `minion-watch/icebox/tests/test-console-contract-live.sh` (18/0, measured 2026-10-20)** — the same removed
            module that makes the route missing also makes the parts differ.
            **What this red does NOT settle, and the hole it leaves is worth naming:** the epics
            half of the check is **SKIPPED, not passed**, when `docs/EPICS.md` names no epic
            headings — the check prints "docs/EPICS.md names no epic headings — the epics check was
            skipped" and exits 0. So a green that says *"skipped"* is **not** evidence that the
            parts are named, and a criterion that read it as a pass would be reading an absent
            check. **The second limit, stated rather than implied:** the check compares the part
            **id** against an epic **heading**, so it settles that every part is *attributed* to a
            named epic — not that the epic is about the same subject. Nothing in the check could see
            a part attributed to the wrong epic. Named for `/pm` and `/tester`.
            **As graded 2026-10-20:** the epics half is **SKIPPED only when `docs/EPICS.md` names no epic headings**,
            and on **this corpus it does not skip**: the file names them, and the check printed "EPICS every part the
            live server declares is named by an epic in docs/EPICS.md" against **16** live parts. The red run — one
            module removed — printed "the live server's parts differ from the modules on disk" and named the part.
            **So the "skipped, not passed" hole this line describes did not open on this corpus, and the epics half
            genuinely ran.** The second limit this line states — a part id is compared against an epic *heading*, so
            the check settles attribution and not subject — still stands.
Ran-on:    read-back over real HTTP (server-http) — as declared; 2026-10-20
Verdict:   PASS — 2026-10-20 · the live check's epics half RAN on this corpus, it was not skipped: docs/EPICS.md names epic headings, and the check printed that every part the live server declares is named by one. The red run printed that the live server's parts differ from the modules on disk and named the part.

### A170 — A fixture naming the reserved port is refused, and the operator's own launcher with the flag is accepted

Covers:    E15.1 (the launcher is the operator's only entry point) · the 4247 containment that binds
            every server-driven criterion in this file
Method:    read-back — the launcher's own exit status and its own message, and the port the server
            answers on.
Check:     Run the launcher with `IAHP_SERVER_PORT=4247` and no flag; then with
            `IAHP_OPERATOR_SERVER=1` on a harness port.
Evidence:  the fixture path is **refused with exit 2**, and the refusal names the operator's remedy
            (`IAHP_OPERATOR_SERVER=1`) so it is actionable; the operator's path is **accepted
            (exit 0)** with the flag on a harness port, and the server comes up clean. The refusal
            names 4247 as **the operator's own server**, not as a policy the operator has violated —
            which is the whole difference between the two paths.
Red-proof: **`red-proof: removing the operator branch makes the reserved port go RED again` —
            demonstrated red on every run of `minion-watch/icebox/tests/test-operator-server-restart.sh` (13/0,
            measured 2026-10-20).** The mutation replaces the operator branch in the launcher with
            `if false; then` (`minion-watch/icebox/tests/test-operator-server-restart.sh:126`), leaving the fixture
            refusal intact, and the suite asserts the reserved port then goes red.
            **This is the strongest red in this addendum, because the mutation is applied to the
            REAL `minion-watch/icebox/server/iahp-server.sh` in place** — and the suite asserts the launcher is
            **byte-identical afterwards** ("the check reads, never writes"). It is therefore **not a
            clone**, and `F36` is satisfied for this one.
            **As graded 2026-10-20:** demonstrated on the **real** launcher in place, and the launcher was byte-identical
            afterwards: with the operator branch removed the reserved port was refused (exit 2), and with it restored the
            launcher took the operator branch on 4247 and started **nothing** there. **A note on this block's Evidence:**
            "the operator's path is **accepted (exit 0)** with the flag on a harness port" is true, but it is **not the
            load-bearing test** — the branch is only reached on a *reserved* port, so on a harness port the flag is
            irrelevant and the launcher would accept it anyway. The load-bearing test is the reserved-port one, and it
            is red when the branch is removed.
Ran-on:    read-back over real HTTP (server-http) — as declared; 2026-10-20
Verdict:   PASS — 2026-10-20 · minion-watch/icebox/tests/test-operator-server-restart.sh 20/0; the operator branch was removed from the REAL launcher in place, the reserved port went RED again, and the launcher was byte-identical afterwards. 4247 was held by the pre-existing server throughout and this run started nothing there.

### A171 — The operator flag leaks to nothing

Covers:    E15.1 (the operator's own server is not a fixture's to inherit) · the 4247 containment
            that binds every server-driven criterion in this file
Method:    inspection — a read-only read of the repository's own source and of the allocator's
            declared range, carried by `minion-watch/icebox/tests/test-operator-server-restart.sh`.
Check:     Search the repository for every mention of `IAHP_OPERATOR_SERVER` and read each hit;
            read `harness_port`'s range and its exclusion of `harness.reservedPorts`.
Evidence:  **nothing exports it** and **no fixture suite sets it** — the only mentions in the tree
            are in `minion-watch/icebox/server/iahp-server.sh` (the branch, the line that documents it and the refusal
            message that names it), in `minion-watch/icebox/tests/test-operator-server-restart.sh` itself, and in this
            file; `harness_port` allocates only from `harness.agentPortRange`
            `[34000, 47999]` and **never** from `harness.reservedPorts`, so it can never produce
            the flag's port; and a fixture that names the reserved port is still **refused**
            (`A170`), so the flag is not the only thing standing between a fixture and 4247.
Red-proof: **the negative is the guard's own assertion, and it runs on every execution of
            `minion-watch/icebox/tests/test-operator-server-restart.sh` (13/0, measured 2026-10-20)** — the suite
            greps for `export IAHP_OPERATOR_SERVER` and for the flag in any other `test-*.sh`, and
            fails if it finds one.
            **What the guard does NOT cover, and this line is where that is said rather than
            implied:** the grep for an export is scoped to **`_shared/`** and to the literal word
            `export`. An **inline** assignment (`IAHP_OPERATOR_SERVER=1 some-command`) outside
            `_shared/`, or an export in `scripts/`, `claude/` or `setup.sh`, is **not** caught by
            either grep — the second grep looks only at `_shared/test-*.sh`. **The guard's
            population is smaller than the claim's.** The mutant that would settle it is to set the
            flag inline in a non-`_shared` script and watch the guard stay green — which is the
            finding, not a demonstrated red. Named for `/tester`, **not claimed as demonstrated.**
            **As graded 2026-10-20:** this block's own **Method** was carried out — every mention of
            `IAHP_OPERATOR_SERVER` in the repository was found and read. There are four in `minion-watch/icebox/server/iahp-server.sh`
            (the doc line, the branch, the "accepted" message and the remedy message), the rest in
            `minion-watch/icebox/tests/test-operator-server-restart.sh` itself, and five in this file. **Nothing exports it, no other
            suite sets it, and `harness_port` reads `agentPortRange` [34000, 47999] and skips `reservedPorts`, so it
            cannot produce 4247.** The limitation this line states — the guard's greps are scoped to `_shared/` and to
            the literal word `export` — is **real and unchanged**; what changed is that the **claim** is discharged by
            the inspection, which covers the whole tree, and not by the guard, which covers a corner of it.
Ran-on:    inspection of the tree, carried by the server-http suite — as declared; 2026-10-20
Verdict:   PASS — 2026-10-20 · the tree inspected end to end: every mention of IAHP_OPERATOR_SERVER in the repository was found and read, and the only ones are in minion-watch/icebox/server/iahp-server.sh, in the operator suite itself, and in this file. Nothing exports it, no other suite sets it, and harness_port cannot produce 4247.

### A172 — Two servers on two ports in one repository coexist, and stopping one leaves the other running

Covers:    E15.1 (the server is the operator's own, and a fixture's) · E15.16 (a daemon's own port)
Method:    read-back — the launcher's own `status` for each port, and the processes behind them.
Check:     Start a server on one harness port and another on a second harness port, both against the
            same repository; then stop the first and read both statuses.
Evidence:  **both** report `running` at the same time, in **one** repository; after stopping the
            first, the **second is still running** — the shared-pidfile defect measured; and the
            lock is **per port**: `<git-common-dir>/iahp-server/lock.<port>/pid`, so one repository
            holds one lock per port rather than one lock for the whole repo, which is what the
            defect was.
Red-proof: **the defect itself is the red, and it is measured rather than described** — before the
            fix the pidfile was ONE file for the whole repository (`$RUNTIME_DIR/lock/pid`), and a
            fixture that started on a harness port and stopped "its own" server **killed the
            operator's 4247 with it**; and because the launcher refused the operator's own port, the
            operator's server could not be restarted by its own launcher and ran **4 days 12 hours**
            stale. **The suite's assertion is that red's own inverse, and it runs on every
            execution of `minion-watch/icebox/tests/test-operator-server-restart.sh` (13/0, measured 2026-10-20):**
            "stopping one port's server leaves the other port's server RUNNING".
            **What the guard does not cover:** it uses two HARNESS ports, so it does not exercise
            the exact 4247 case end to end — the operator's own server is deliberately never
            stopped by any fixture in this repository, and the suite asserts that too.
            **As graded 2026-10-20:** the shared-pidfile defect is still **load-bearing**, and was demonstrated on a copy
            of the server: with the singleton lock put back to one directory for the whole repository, the **second**
            server on the second port is **refused** — "iahp_server: already running on port 42771 (pid 24491)" — and its
            `/health` does not answer. The per-port lock is what makes the two coexist. The limit this line states
            stands: the exact 4247 case is not exercised end to end, **by rule** — the operator's own server was never
            stopped, and it held pid 38434 throughout this grading.
Ran-on:    read-back over real HTTP (server-http) — as declared; 2026-10-20
Verdict:   PASS — 2026-10-20 · minion-watch/icebox/tests/test-operator-server-restart.sh 20/0, and a mutant that puts the server's singleton lock back to one directory for the whole repository — the second server on the second port is then REFUSED and its /health does not answer — so the per-port lock is load-bearing.

### A173 — `stop()` refuses to kill a pid it cannot confirm is this server on this port

Covers:    E15.1 (the launcher's `stop` is the only killing verb the operator holds, and it must not
            kill something else) · the 4247 containment that binds every server-driven criterion in
            this file
Method:    read-back — the launcher's own exit status and message, and the survival of the planted
            process.
Check:     With a server on a harness port, write a foreign pid into
            `<git-common-dir>/iahp-server/lock.<port>/pid`, then run `iahp-server.sh stop` for that
            port — once with something else answering on the port and once with nothing answering
            on it.
Evidence:  the launcher **REFUSES** in both cases — **exit 2, never 0** — naming the pid the port
            answers as ("pid N is recorded for port P, but that port answers as pid M … Refusing to
            kill a pid that is not ours") or saying the port does not answer `/health` at all
            ("the pid may have been recycled … Refusing to kill it"); and **the foreign process is
            still alive afterwards** — the refusal is the evidence, not the message.
Red-proof: **NO INSTRUMENT IN THIS REPOSITORY DRIVES THIS, and this line is where that is said
            rather than implied.** The operator suite asserts the flag, the two-port isolation and
            the operator branch; **none of its 13 assertions stops a pid it did not start**, and a
            repository-wide search for the guard's own sentence finds it in `minion-watch/icebox/server/iahp-server.sh`
            and **in no test anywhere**. **This criterion therefore cannot be graded PASS by
            anything that exists today, and must not be.** What is named here is the **gesture**
            (`/tester` builds the driver) and the **mutant** — delete the identity comparison in
            `stop()`, and the planted process is then killed and the assertion "the foreign process
            is still alive" goes red. **A criterion naming an instrument that does not exist is
            worse than no criterion**, so the driver is named as work, not as an instrument. Routed
            to `/tester`.
            **As graded 2026-10-20:** **this line's first sentence is no longer true, and the change is the whole point of
            the criterion.** The driver landed: `minion-watch/icebox/tests/test-operator-server-restart.sh` now plants a live, harmless
            process in `<git-common-dir>/iahp-server/lock.<port>/pid`, runs `stop`, and reads the exit status and the
            process's survival; and `_shared/mutate-stop-guard.py` disables the identity comparison and requires the
            refusal to go red. The suite reports **20/0**, and its mutation block shows the refusal going red (exit 0)
            with the foreign process **KILLED** — so "the foreign process is STILL ALIVE" is load-bearing.
            **Both branches were then isolated, which the suite's own mutation does not do** — it disables both at
            once. Pristine launcher: the port that answers as a different pid is REFUSED (exit 2, foreign ALIVE). With
            **only** the identity comparison disabled: the foreign process is **KILLED**. Pristine launcher: the port
            that answers nothing is REFUSED (exit 2, foreign ALIVE). With **only** the health check disabled: the
            foreign process is **KILLED**. **Each branch holds the line on its own.**
            **One fragility worth naming:** the suite's gesture hard-codes `/Users/user/src/iahp/.git/iahp-server` as
            the runtime dir, so in a clone whose git common dir is elsewhere the planted pidfile is not where the
            launcher looks — and the assertion then fails **loudly** (exit 0, "did not refuse") rather than passing
            vacuously. Finding for `/tester`: the path should be derived, not written down.
Ran-on:    read-back over real HTTP (server-http) — as declared; 2026-10-20
Verdict:   PASS — 2026-10-20 · the instrument this block said did not exist now does: minion-watch/icebox/tests/test-operator-server-restart.sh 20/0 plants a live harmless process in lock.<port>/pid, runs stop, and reads the exit status and the process's survival. Both refusal branches were isolated and each holds the line on its own.

### A174 — A path that is not a repository is a bad request, not a 500

Covers:    E15.26 (the ledger read route) · journey J5 — the *The Ledger* subsection · journey J9 —
            the *The Send* subsection (the ledger the operator reads)
Method:    read-back — the route's own answer over HTTP, against the sibling resolver's answer for
            the same input.
Check:     Ask the sendlog route for a path that is not a git repository, and ask the sibling
            registry resolver's route the same question.
Evidence:  the sendlog route answers **400 `bad_request`** with a sentence saying why ("not inside
            a git repository, so there is no common dir to log in") — **the same answer the sibling
            resolver gives** (`server_registry.git_common_dir` raises `ApiError('not_a_repo')` and the
            same server answers 400) — and **not** a 500 `write_failed`. The route's own declared
            `ERRORS` set is `{"bad_request"}`, so the 500 was outside its contract as well as wrong.
Red-proof: **demonstrated, and the demonstration is the interesting part.** The assertion was
            written as a **characterisation of the defect** — it recorded the 500 so that when the
            route was fixed the assertion would go **RED** and the fix would be made visible instead
            of absorbed. It did exactly that: at `6129cff` the suite reported **57 passed / 1
            failed**, and at `96acf54` it reports **58 passed / 0 failed**. **The red was against the
            real subject** — the repo's own `minion-watch/icebox/server/server_sendlog.py`, reverted for the
            demonstration — and it is the one criterion in this addendum whose red is the defect
            itself rather than a mutant.
            **What it does not settle:** the assertion covers the sendlog resolver only; **the same
            bare-`RuntimeError` shape in any other resolver is not covered**, and the mutant that
            would settle the family is to raise a bare `RuntimeError` in a second resolver and
            watch that route answer 500.
            **As graded 2026-10-20:** reproduced against the **real subject**. Reverting `minion-watch/icebox/server/server_sendlog.py` to
            its pre-`6129cff` shape in a copy of the tree and re-running the misc suite turned the assertion **RED**
            with `write_failed` — "GET /sendlog/<a path that is not a repo>: 400 bad_request — a typed error, the same
            answer the sibling registry resolver gives — expected bad_request, got write_failed" — and restoring the
            fix turned it green again. The limit this line states — the same bare-`RuntimeError` shape in any other
            resolver is not covered — stands.
Ran-on:    read-back over real HTTP (server-http) — as declared; 2026-10-20
Verdict:   PASS — 2026-10-20 · minion-watch/icebox/tests/test-server-routes-misc.sh 58/0, and reverting the fix in minion-watch/icebox/server/server_sendlog.py against a copy of the tree turns the 400 assertion RED with write_failed — the defect's own red, reproduced against the real subject.

### A175 — Every journey says who acts, what they are trying to do, how important it is, and what "the story is true" means

Covers:    the journey catalog (`docs/USER-JOURNEY.md`, J1–J16) · `docs/ARCHITECTURE.md` ("What a
            person is trying to DO is `docs/USER-JOURNEY.md` — 16 journeys")
Method:    inspection — a read-only read of the catalog. The surface is prose and prose is the
            product here; there is nothing to drive. (`skills/journey/user-journeys.md` is the pattern the
            file instantiates.)
Check:     Read all sixteen entries and record, for each, the fields it carries.
Evidence:  **sixteen** entries, each carrying an **Id** (J1–J16), a **Priority**, an **Intent** in
            the present tense, the **Actors**, a **Signature** (the one novel thing it exists to
            land), a **Start** composed by reference rather than repeated, and a **"The story is true
            when"** line — the observable end-state a tester drives toward and a criterion grades.
            **Sixteen** "The story is true when" lines, one per journey, and **no** entry carries a
            `seeded-by: tester` marker, because the catalog says every entry is pm's.
Red-proof: **none exists, and this line is where that is said rather than implied.** Nothing
            anywhere checks the catalog's shape; there is no suite, no script and no gate that
            reads it. The mutant that would settle it is to delete one journey's "The story is true
            when" line and watch the count fall to fifteen — **which is what a checker would do,
            and the checker does not exist.** Named for `/tester`, **not claimed as demonstrated.**
            **As graded 2026-10-20:** **there is still no red for this criterion, and this PASS rests on judgement, not
            on a red anyone else can reproduce.** The check was carried out by reading all sixteen entries and counting
            the fields: **sixteen** entries, each carrying **Id**, **Priority**, **Intent**, **Actors**, **Signature**,
            **Start** and a "The story is true when" line; **sixteen** such lines; **no** `seeded-by: tester` marker
            anywhere in the file. The mutant this line names — delete a journey's "The story is true when" line and
            watch the count fall to fifteen — was **not** run, because the checker it implies does not exist.
Ran-on:    inspection of docs/USER-JOURNEY.md — as declared; 2026-10-20
Verdict:   PASS — 2026-10-20 · by inspection and by judgement, NOT by a red anyone else can reproduce: sixteen entries, each carrying Id, Priority, Intent, Actors, Signature, Start and a "The story is true when" line; sixteen such lines; no seeded-by: tester marker. The criterion's own Method says this is the rung; see the Red-proof note.

### A176 — The catalog tiles: every surface has an owning journey, every journey owns a surface, every nav entry has a journey

Covers:    the journey catalog (`docs/USER-JOURNEY.md`, J1–J16) · `docs/DESIGN.md` (the eleven console
            nav entries the catalog's nav map claims to cover)
Method:    inspection — a read-only read of the catalog's two maps against the catalog's own claims.
Check:     Read the coverage map and the nav map and check them against the journeys.
Evidence:  the **coverage map** gives every one of the catalog's 26 surfaces at least one `●`, and
            every one of the sixteen journeys at least one `●` of its own — a journey that owned
            nothing would be redundant coverage, and a surface with no `●` would be a hole in the
            set; the **nav map** gives each of the eleven console nav entries an owning journey;
            **no surface is `planned`**, exactly one (`S15`, the apply control) is `partial` **and
            says which half is missing**, and one (`S9`) carries an environment-dependent caveat
            that names itself.
Red-proof: **none exists, and this line is where that is said rather than implied.** The tiling is
            asserted by the file and by no instrument. The mutant that would settle it is to clear
            one `●` in the coverage map — the catalog's own prose says that would be "a hole in the
            set" — and watch a checker that does not exist notice.
            **And the nav map's check, which the file says it performs, is a finding for `/pm`:** the
            catalog claims *"The map is checked before the file is committed"*, and **no such check
            is in this repository**. That is the one claim in the catalog that names a gate which
            does not exist, and it is the same shape as A173's — a real safety property with no
            instrument behind it.
            **As graded 2026-10-20:** **there is still no red for this criterion, and this PASS rests on judgement, not
            on a red anyone else can reproduce.** The two maps were read against the journeys: **26** surface rows, every
            one with at least one `●`; **all sixteen** journeys owning at least one `●`; **eleven** nav entries in the
            map, which are the eleven in `docs/DESIGN.md`, each with an owning journey; **no** surface `planned`; exactly
            one `partial` (**S15**), which says which half is missing; and one environment-dependent caveat (**S9**).
            **The finding this line names is no longer in the file:** the catalog no longer claims a gate checks the map
            — it now reads "The map was checked by hand while this file was written — **by hand, and that is the whole
            claim**" (`docs/USER-JOURNEY.md:99`). What remains is the finding this block already states: the tiling has
            **no instrument**, and the catalog now says so itself.
Ran-on:    inspection of docs/USER-JOURNEY.md — as declared; 2026-10-20
Verdict:   PASS — 2026-10-20 · by inspection and by judgement, NOT by a red anyone else can reproduce: 26 surfaces each with at least one owner, all sixteen journeys owning at least one, the eleven nav entries each with an owning journey, no surface planned, one partial (S15) and one environment-dependent caveat (S9). See the Red-proof note.

### A177 — The catalog's own cross-references resolve

Covers:    `docs/REQUIREMENTS.md` F30 ("Every `§` citation must resolve to a real heading in the
            file it points at") · the journey catalog (`docs/USER-JOURNEY.md`)
Method:    inspection — the repository's own reference checker,
            `skills/skill-manager/scripts/check_refs.py`, read for its findings on the catalog.
Check:     Run `python3 skills/skill-manager/scripts/check_refs.py` and read the findings it reports for
            `docs/USER-JOURNEY.md`.
Evidence:  **zero** findings for the catalog. **Today it reports 48**, one per cited journey
            subsection — `Genesis`, `Arrival`, `The Counts`, … — and **every one of them is a
            matcher asymmetry, not a broken reference**: the catalog's headings carry the section
            sign **as part of the heading text** (four hashes, the sign, a space, then the name —
            `Arrival`), while the checker strips the leading sign from the CITATION and not from
            the HEADING, so it looks for a heading named `Arrival` and the file's heading is named
            with the sign in front of it. The catalog's references are sound; **the checker cannot
            see them**, and a checker that cannot see a reference is a checker that would also miss
            a broken one.
            **Either fix discharges this criterion** — the matcher normalises the heading, or the
            catalog's headings drop the sign — and **the catalog must not take the
            `<!-- check_refs: domain-notation … -->` exemption** to silence them, because that
            exemption would exempt 48 REAL references rather than 48 false positives, which is the
            coverage-for-matcher trade the checker exists to refuse.
Red-proof: **the checker's own calibration is the instrument's red-proof** — `check_refs.py` prints
            *"calibration passed — 21 known-good accepted, 22 known-bad caught"* and
            `skills/skill-manager/scripts/calibrate_ref.py` holds the fixtures.
            **But the criterion's own red is the 48 findings themselves, and they are present
            today:** this criterion is written against a red the product is currently in, and
            `/qa accept` should expect **DIVERGE** until the matcher or the headings are fixed.
            **The defect is the checker's, not the catalog's**, so this is a finding for
            `skill-manager`'s owner rather than a defect report against pm's file — and it is the
            reason the criteria in this addendum cite the journeys **by id**.
            **As graded 2026-10-20:** the **48 findings this line says are present today are not present today** — the
            matcher was fixed (`7f7eabb`, "a heading that carries the section sign is citable by its bare name"), and the
            catalog's 52 §-carrying headings are now citable. The check reports **zero** findings for
            `docs/USER-JOURNEY.md`, and the calibration line is exactly as this line quotes it.
            **A red was built anyway, because a checker that cannot see a reference would also miss a broken one:** in a
            copy of the tree, one journey subsection citation was misspelled and the checker reported **exactly one**
            finding for the catalog — "docs/USER-JOURNEY.md: cites a section of itself that does not exist — 'Arrivall'".
            The zero is a **seen** zero, not a blind spot. **The expectation this line states — that `/qa accept` should
            expect DIVERGE — is withdrawn: the defect it named was in the checker, and the checker is fixed.**
Ran-on:    inspection — the repository's own check_refs.py, plus a read of the catalog — as declared; 2026-10-20
Verdict:   PASS — 2026-10-20 · skills/skill-manager/scripts/check_refs.py reports ZERO findings for the catalog, and a deliberately broken citation in the catalog produces exactly one — so the zero is a seen zero and not a blind spot. The 48 findings this block says are present today are not; the matcher was fixed.

### A178 — The rule is stated where a reader of the console's design meets it

Covers:    `docs/EPICS.md` E23.2 (DONE MEANS 1) · `docs/DESIGN.md` § What a claim about the
            world may rest on
Method:    inspection — the design document is prose and prose is the surface here; there is
            nothing to drive.
Check:     Read the section and record what it states and why.
Evidence:  one section, between *Capability of a control* and *Tokens*, stating that **every
            claim the console makes about the world is settled by an observation from outside
            the console**, that the page's rendered pixels and the text it printed are
            **supporting signal only** and never decide anything, and **why** — a page asked
            "are you running?" and answered "yes" has asked the claimant, so a row can read
            `running` while the process it names is gone. It carries both consequences: a
            console claim about the world **must** carry an out-of-page observation, and a
            claim that can only ever be evidenced by the page **has to be reworded in the UI
            rather than tested**, because there is nothing to test. It names the gate that
            enforces it.
Red-proof: **none exists, and this line is where that is said rather than implied.** A rule in
            prose cannot go red by itself; what can go red is the gate that enforces it, and
            that is `A180` and `A181`. The red-proof for THIS criterion is the removal of the
            section: the rule stops being stated and no instrument notices, because no
            instrument reads prose. Named, **not claimed as demonstrated.**
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-10-21, not yet run

### A179 — Every console claim carries the settlement kind at the site that makes it, and the check reads it out of the suites

Covers:    `docs/EPICS.md` E23.2 (DONE MEANS 2) · `docs/REQUIREMENTS.md` F39 (*every count
            must carry its population*)
Method:    coded — the check is a script and it runs.
Check:     Run `minion-watch/icebox/tests/test-console-claim-settlement.sh` and read the population line and the
            tallies.
Evidence:  the population is **every tracked console driver**, discovered by `git ls-files`
            over `minion-watch/icebox/console/tests/*.mjs`, `minion-watch/icebox/console/drivers/console-*-drive.mjs` and
            `minion-watch/icebox/console/drivers/console-ui-suite.mjs` — so an untracked file is invisible and a new one is
            picked up with nobody editing a list. The assertion suites carry the kind as the
            **first parameter of their own assertion helper** (`function settle(kind, id, name,
            settledBy, passed, detail, why)`), so the suite's own signature is the
            declaration, and the reading suites carry a `READING_KINDS` map naming where each
            reading came from. The tallies: **144** claims settled by an observation from
            outside the console, **75** resting on the page's own word about what the console
            shows, **0** unsettled, **13** about the test rig; and **152** readings taken out of
            the console with **11** the driver invented. The list is **read out of the suites**,
            not kept anywhere else — a hand-maintained list would be a second copy of a fact,
            and a second copy is one that will disagree with the first.
Red-proof: **the "could not classify" path, and it is a refusal rather than a green.** A suite
            whose assertion helper does not take the kind as its first parameter, a call that
            names no kind, a kind outside the vocabulary, or a reading with no declared kind —
            each makes the check **exit 2** and name the suite, rather than report a clean
            result it did not earn. A check that quietly skipped what it could not read would
            be a check reporting the population it managed to parse.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-10-21, not yet run

### A180 — The check names every suite whose claim rests on the page's own word, and is green only when there is none

Covers:    `docs/EPICS.md` E23.2 (DONE MEANS 2) · `docs/REQUIREMENTS.md` F38 (*a gate that
            stops early has reported nothing about the steps after it*)
Method:    coded — the check is a script and it runs.
Check:     Run `minion-watch/icebox/tests/test-console-claim-settlement.sh` and read the named list and the exit
            code.
Evidence:  the check prints, for every assertion suite, each claim that is not settled out of
            page **by name**, and it separates the two kinds of page-only claim: `render` — the
            claim is about **what the console shows** (its wording, a control it offers, a row's
            text, a layout), where the page is the right and only evidence — and `unsettled`,
            the claim is **about the world** and the page is the only evidence for it. Only the
            second is the defect class, and only the second makes the check exit 1. Exit codes
            are **0** (the classification completed and nothing is unsettled), **1** (the
            classification completed and at least one suite is named) and **2** (the check
            could not run or could not complete the classification — never green).
Red-proof: **the wrapper's own red-proof, and it runs on every invocation** — a copy of the
            console drivers in a scratch directory, with one assertion added whose claim is
            about the world and whose only evidence is the page's own word. The check must
            **name that suite and exit 1** against the copy; if it stays green, the instrument
            cannot see the defect it exists for and the suite fails. The working tree is never
            edited — the whole point of the copy.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-10-21, not yet run

### A181 — The check touches nothing: it binds no port, and the operator's own server is fingerprinted before and after

Covers:    `docs/EPICS.md` E23.2 (DONE MEANS 3) · `docs/REQUIREMENTS.md` F35 (*a guard must
            be demonstrable*) and F36 (*the red must be demonstrated against the real subject*)
Method:    coded — the check is a script and it runs.
Check:     Run `minion-watch/icebox/tests/test-console-claim-settlement.sh` and read the two 4247 fingerprints and
            the red-proof section.
Evidence:  the check reads the repository's own source and nothing else: **no server is
            started, no port is bound, and no browser is launched.** 4247 is fingerprinted
            before anything and again at the end, by reading `/health` with the `harness`
            header and no body-changing verb, and **a difference fails the suite** — so the
            proof is that the operator's live server is the same process at the end as at the
            start. The red-proof is demonstrated **against the real subject**: the same driver
            files the suites ship, copied, not a mock and not a fixture written for the
            occasion.
Red-proof: **this criterion's red IS the red-proof, and it is the one above.** It is
            demonstrated in the copy the wrapper builds on every run: the claim is introduced
            into the real `minion-watch/icebox/console/tests/board-row-columns.mjs` as it stands, in a scratch
            directory, and the check is required to name the suite and fail. What is **not**
            demonstrated, and is named rather than implied: the red is a red on the
            *classifier*, not on the product — the product is not broken by the injection, and
            no defect in the console is being proved here.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-10-21, not yet run

### A182 — A wrapper's claim carries the settlement kind AND the observation that settles it, at the site that makes the claim

Covers:    `docs/EPICS.md` E23.3 (DONE MEANS 1) · `docs/REQUIREMENTS.md` F39 (*every count
            must carry its population*) · `docs/DESIGN.md` § The claim carries the witness
            with it
Method:    coded — the check is a script and it runs.
Check:     Run `minion-watch/icebox/console/drivers/console-claim-settlement.py .` and read the *THE WRAPPERS* section:
            every wrapper listed there, and the observations beside its claims.
Evidence:  the five domain wrappers — sessions, worktrees, board, usage and schedules —
            are in the gate's population, and each of their claims carries **the kind first
            and the observation second**: `ok|bad <kind> <observation> <claim> [detail]`.
            The observation is either a direct one (`tmux`, `git`, `file`, `server`,
            `machine`, `rig`) or **the name of a reading the wrapper took from its driver**,
            and the gate resolves a reading name against that driver's own `READING_KINDS`.
            The gate reads the claims out of the wrappers themselves, so the list cannot
            disagree with them, and the wrapper names the driver it reads from so the
            resolution has somewhere to resolve to.
Red-proof: **the population is asserted, not inferred.** A wrapper that quietly dropped out
            of the population would still leave the count at zero, so
            `minion-watch/icebox/tests/test-console-e233.sh` asserts each of the five wrappers is named as
            JUDGED and is not named in the gate's *OUTSIDE THE POPULATION* list. The other
            refusal is sharper: a wrapper that declares **some** of its claims and not
            others is a wrapper the gate cannot classify, and the gate must **exit 2**
            rather than report a clean result it did not earn — demonstrated on every run
            of the new suite, against a copy.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-10-21, not yet run

### A183 — The gate reaches the "unsettled" verdict on its own, from the declaration

Covers:    `docs/EPICS.md` E23.3 (DONE MEANS 2) · `docs/REQUIREMENTS.md` F35 (*a guard
            must be demonstrable*) · `docs/DESIGN.md` § The claim carries the witness with it
Method:    coded — the check is a script and it runs.
Check:     Run `minion-watch/icebox/tests/test-console-e233.sh` and read the red-proof section.
Evidence:  a wrapper claim that says `world` and names **a reading the page produced** is
            `unsettled`, and the gate reaches that verdict **without being told** — the
            reading's origin comes from the driver's own `READING_KINDS`, not from the
            wrapper's word. This is the difference between a count that means something and
            a count that went to zero by relabelling: without this rule a wrapper could
            declare `world` over a page-only claim and the gate would have nothing to say.
            The same rule fires for a claim whose observation is `page` itself, and for one
            whose observation is a reading the driver invented (`self`).
Red-proof: **the mechanical red-proof, in a copy, on every run of the suite.** One
            assertion is added to a copy of the sessions wrapper —
            `ok world upLedger 'the world-claim that rests on the page own reading'` — and
            the gate must **name that wrapper and exit 1**. If the gate stays green, the
            instrument cannot see the defect it exists for and the suite fails. The working
            tree is never edited.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-10-21, not yet run

### A184 — Each of the five domains' world-claims is settled by an observation from outside the console

Covers:    `docs/EPICS.md` E23.3 (DONE MEANS 1) · `docs/REQUIREMENTS.md` F38 (*a gate that
            stops early has reported nothing about the steps after it*)
Method:    coded — the wrappers are scripts and they run.
Check:     Run the five wrappers — `minion-watch/icebox/tests/test-console-e1526.sh` (sessions),
            `minion-watch/icebox/tests/test-console-e1801.sh` (worktrees), `minion-watch/icebox/tests/test-console-e1527.sh`
            (board), `minion-watch/icebox/tests/test-console-e1524.sh` (usage) and `minion-watch/icebox/tests/test-console-e1518.sh`
            (schedules) — and read the observations beside the `world` claims.
Evidence:  the observations are the ones the epic names, and each is a thing outside the
            console: **the session's process really is the agent** (the pane's own
            foreground command, read from tmux); **the worktree really exists on disk**
            (the repository's own refs, and the reaper's own porcelain); **the board's rows
            really are the file's rows** (the ids the file's own lines carry, against the
            ids the page drew, and the claim store's own `meta` for the holder); **the
            usage fires really happened** (the sendlog ledger the server's own writer
            appended to, and the server's own `/usage` answer); **the schedule really
            fired** (the ledger's `via=scheduled_fire` rows, and the project's own
            `schedule.json`). Where the page was the only evidence, the observation was
            **added** rather than the claim reworded.
Red-proof: each of these is a claim that can fail on its own — the pane's foreground
            command is not the agent, the branch is not in the repository's refs, the board
            shows an id the file does not hold, the ledger holds fewer rows than the page
            claims, the fire left no row in the ledger — and each is asserted against the
            world rather than against the page, so a page that rendered the claim
            faithfully would still fail it.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-10-21, not yet run

### A185 — The three claims E23.2 named as unsettled are settled out of page

Covers:    `docs/EPICS.md` E23.3 (DONE MEANS 1) · `docs/DESIGN.md` § What a claim about
            the world may rest on
Method:    coded — the suites are scripts and they run.
Check:     Run `minion-watch/icebox/tests/test-operator-journey.sh`, `minion-watch/icebox/tests/test-console-setup-unregister.sh`
            and `minion-watch/icebox/tests/test-console-project-picker.sh`, and read the three claims.
Evidence:  **a forget on a listed row is refused** — the claim is now `world`, settled by
            the server's own answer to the same verb (the out-of-page `POST /daemons/<key>/forget`,
            which the server refuses while the recipe still registers) rather than by the
            page's detail text. **a stale digest surfaces the server's refusal at the
            control** — the claim is now `world`, settled by the server's own `409` and its
            sentence, with the control's text compared against it. **a second press adds
            nothing** — the page's textarea settles the render half and the **write count
            at the server** settles the world's half, as two claims that can fail
            separately.
Red-proof: each of the three can fail alone — a server that HONOURED the forget, a server
            that answered `200` to a stale digest, a server that accepted a second write —
            and each fails on the world's side even when the page renders the claim
            faithfully.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-10-21, not yet run

### A186 — The new suite is in the fast path, binds no port, and leaves the operator's server alone

Covers:    `docs/EPICS.md` E23.3 (DONE MEANS 3) · `docs/REQUIREMENTS.md` F35 (*a guard
            must be demonstrable*) and F36 (*the red must be demonstrated against the real
            subject*)
Method:    coded — the suite is a script and it runs.
Check:     Run `git ls-files -- '*test*.sh' | grep test-console-e233` and run
            `minion-watch/icebox/tests/test-console-e233.sh`; read the two 4247 fingerprints.
Evidence:  the suite is discovered by `git ls-files -- '*test*.sh'`, so it runs on every
            commit and not only when somebody remembers it. **It binds no port at all** —
            it reads the repository's own sources and copies them into a scratch directory
            — and **the operator's own server on 4247 is fingerprinted before anything and
            again at the end**, by reading `/health` with the `harness` header and no
            body-changing verb, and a difference fails the suite. The red-proofs run
            against the **real subjects as they stand** — the actual wrapper and the actual
            drivers, copied — and the working tree is never edited.
Red-proof: **the suite's own red-proofs are its evidence.** A claim resting on a page
            reading must go red and name the wrapper; a wrapper that declares some claims
            and not others must exit 2. If either stayed green, the suite fails.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-10-21, not yet run

### Claims no instrument can settle, written as gaps rather than as criteria

A criterion that cannot be checked is graded on faith, and faith is the thing this skill exists to
refuse (`A117`'s sockets half is the live precedent: **the gap was the criterion's, not the
implementation's**). Nine things are named here that no instrument in this repository settles today.
**None of them was turned into a PASS-shaped criterion**, and each is written into the block it
belongs to rather than left for the next reader to discover.

1. **`stop()` refuses to kill a pid it cannot confirm is ours** (`A173`). The guard is real
   (`minion-watch/icebox/server/iahp-server.sh:227-241`) and **no test anywhere drives it** — a repository-wide
   search for the guard's own sentence finds it in the launcher and in no suite. The criterion
   names the **gesture** and the **mutant**, not an instrument, and says so.
2. **`stop()`'s second refusal** — the port that does not answer `/health` at all — is the same
   gap, and is covered by the same criterion.
3. **The connector's secret-containment claim has no red** (`A161`). The connectors suite's one
   mutation HIDES a connector; it never leaks one. The mutant that would settle it is named.
4. **The schedule suite's create, update and fire have no red** (`A162`, `A163`). Its one mutation
   is the delete. Two mutants are named.
5. **The laya suite's config and behavior round-trips have no red** (`A164`). Its one mutation is
   the digest gate. One mutant is named.
6. **The reload and the questions route have no red** (`A165`, `A166`). The misc suite's one
   mutation is the sendlog route's session filter. Two mutants are named.
7. **The live check's per-route answers are not printed** (`A167`). The check emits one line per
   **missing** route and no line per served route, so "the handler's own 404 was seen and not
   counted" is **inferred from the probe values being unsatisfiable**, not observed. A check that
   conflated the two would print ~40 `MISSING` lines on the green run — but the reader of the
   output sees the count and the verdict, not the refusals.
8. **The epics half of the live check is skipped, not passed**, when `docs/EPICS.md` names no epic
   headings (`A169`). A green that says "skipped" is not evidence, and the criterion says so.
9. **The operator-flag leak guard's population is smaller than the claim's** (`A171`): the grep for
   an export is scoped to `_shared/` and to the literal word `export`, and the second grep looks
   only at `_shared/test-*.sh`.

**And two claims whose instrument exists but is not a test of the product.** The journey catalog's
**shape** (`A175`) and its **tiling** (`A176`) are graded by inspection, because the surface is
prose and prose is the product here — but **no suite, script or gate reads the catalog**, so both
are graded by an agent's reading and not by a red anyone else can reproduce. The catalog's own
claim that *"The map is checked before the file is committed"* names a gate that **is not in this
repository**; that is a finding for `/pm`, and it is the same shape as finding 1.

**Folded deliberately, so the next reader does not re-open them** (`skills/qa/SKILL.md § A Criterion Is
Not a Test`):

- **Sixteen routes became six criteria, not sixteen.** `A160` grades the population ("every one
  of the sixteen answers over real HTTP") the way `A20` grades a population of parts, and the four
  criteria beside it grade the four claims that could **fail independently of the routes
  answering** — the connector secret, the schedule delete's effect, the laya digest gate, and the
  two loose routes that carry a semantic of their own. One criterion per route would have produced
  sixteen test functions for ever, and **the assertions already exist**: 217 of them, measured.
- **Two of the five loose routes have no criterion of their own.** `GET /daemons/<key>/log` and
  `GET /@tswb/runtime/<rest>` assert nothing beyond "it answers", and that is `A160`'s population
  claim; `POST /config/reload` and `GET /questions` each assert something a reader would want
  graded — a reload that names what changed, a question that names its pane — so they are `A165`
  and `A166`.
- **The connector family is two criteria, not four.** "The routes answer" and "the secret never
  crosses into a response" can fail independently — a route set that answers perfectly and leaks
  the secret is a real failure — so they are `A160` and `A161`. The other two connector routes
  (`GET /connectors/<id>`, `POST /connectors/<id>/replace`) carry no claim of their own beyond the
  secret's, which is `A161`'s.
- **The live check's three claims are three criteria** (`A167`, `A168`, `A169`), because a check
  that conflates the dispatcher's 404 with a handler's, a check that reports green for a dead port,
  and a check that never compares the parts are three defects, and the green run and the red run
  are the evidence for all three.
- **The operator suite's four claims are four criteria** (`A170`–`A173`), because the fixture
  refusal, the flag's non-leak, the two-port isolation and the pidfile's refusal can each fail
  alone. **The suite has 13 assertions and the criteria have 4** — the 13 are the evidence, not
  13 criteria.
- **The journey catalog's three claims are three criteria** (`A175`–`A177`), not sixteen: the
  fields, the tiling, and the references are independent, and no journey's own story is graded
  here — that is the product's to grade, and the addendum's other criteria point at it.

**For `/pm` and `/tester`, from this addendum (QA writes neither file):**

- **`minion-watch/icebox/console/tests/` still stub the routes the HTTP suites now cover.** `minion-watch/icebox/console/tests/project-picker.mjs:272`,
  `minion-watch/icebox/console/tests/setup-unregister.mjs:183` and `minion-watch/icebox/console/tests/console-says-what-happened.mjs:293`
  answer `/connectors` with `{connectors: []}` from inside the browser test, and
  `minion-watch/icebox/console/tests/console-says-what-happened.mjs:300` answers `/schedule/` with a fabricated row.
  **The browser path for those two route families still never reaches the server.** The
  route-coverage commit named this itself ("the stubs remain to be removed or to proxy the real
  server"); it is still true, and it is why `A161` and `A163` are HTTP criteria and not journey
  criteria.
- **`skills/skill-manager/scripts/check_refs.py` cannot see the journey catalog's headings** (`A177`).
  Fifty-two headings carry the section sign as part of their heading text; the checker strips the
  sign from a citation and not
  from a heading, so it reports **48** findings on a file whose references are sound. The fix
  belongs in `headings()` — add the `§`-stripped form of every heading to the citable set — and
  **not** in the `domain-notation` exemption, which would exempt 48 real references.
- **Nine mutants that would turn a clause red, one named per un-red-proofed claim** — A161 (echo
  the stored secret in the response), A162 (make the update create a second schedule), A163
  (check the connector after the inject), A165 (report the reload while serving the old value),
  A166 (answer every questions request with an empty list), A167 (treat any 404 as a miss), A173
  (delete the identity comparison in `stop()`), A175 (delete a journey's "The story is true when"
  line), A176 (clear one `●` in the coverage map). **Nine, and each is one line in a copy** —
  none has been run, and none is claimed as demonstrated.
- **One driver to build** — the `stop()` gesture for `A173`: plant a foreign pid in
  `<git-common-dir>/iahp-server/lock.<port>/pid`, point the launcher at that port, and read both
  the exit status and the planted process's survival. It is the only criterion in this addendum
  with **no instrument at all**, and it is the only one `/qa accept` must record as BLOCKED rather
  than PASS.
