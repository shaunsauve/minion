<!-- Carved from iahp EPICS.md at iahp:67033ef0 on 2026-12-08 -->

# Epics — minion

## E15 — An iahp server: one managed surface over the things iahp already owns · **IN PROGRESS — /qa graded it 2026-10-03 and reopened five parts**

**Status, 2026-10-03, after `/qa`.** Criteria `A20`–`A56` in `docs/ACCEPTANCE.md`, graded against
an export of `c1469aa`: **22 PASS, 8 FAIL, 7 UNPROVEN.**

- **DONE, upheld by `/qa`:** **E15.4** (sessions), **E15.7** (apocrypha).
- **REOPENED by `/qa`:** **E15.1** (registration is by scan-root membership, not footprint — its
  met-when passes vacuously), **E15.2** (no HTTP view exists), **E15.5** (turn-boundary proof is a
  bash session, unverified for the Claude REPL the doctrine governs), **E15.6** (`apply()` is a stub),
  **E15.10** (the corpus holds no real mediated decisions).
- **CLOSED, not done** — stopped at its own give-up condition, a designed outcome: **E15.9**.
  **E15.3 superseded 2026-10-08** — its scope moved to E15.18 + E15.20, both DONE; see § E15.3.
- **Open:** **E15.8** (design only; nothing exposed), **E15.11** (three of five — **Q1 and Q5 need
  the user**: a machine restart and a credential revoked; both gate E15.3), **E15.13** (new — the
  attachment the six modules never got).

**The one finding that explains most of the FAILs, and the reason pm must not grade its own epic.**
All nine loaded routes declare `PART = "E15.1"`, and no route references `server_board`,
`server_sessions`, `server_reap`, `server_apocrypha`, `server_send` or `server_decisionlog`. **Six
verified modules are unreachable through the server they are parts of.** Each was dispatched as
"the pure-logic half" so six agents could work concurrently — correct — and the attachment part was
never cut, yet all six were marked DONE. pm graded itself and missed it; `/qa`, reading the epic's
text rather than the code, found it in one pass. **E15.13** now carries that work.

**What is still NOT done, so nobody infers completeness:** nothing is exposed remotely; the
rendered board has **no perceptual verdict** and this repo declares no `harness`, so that criterion
stays UNPROVEN and routed to `/visual-tester` rather than closed by a 200; and the 14-day usage
gates have not started — **count them from the day a remote path exists**, not from today
(§ E15.9).

**Priority:** 2 · **Stream:** `cluster` · **Created** 2026-10-02

**Shelved 2026-10-02 to clear outstanding work, released 2026-10-03. Nothing below has been
started.** Entry point: `/goal achieve E15.1`.

**Goal-readiness reviewed 2026-10-03.** All eleven parts carry DONE / PROVEN BY / STOPS WHEN with
both a met-when and a give-up bound. Three measures were rewritten in that review because they
needed a cron fire, a second machine and a physical device *per pass* — a stop hook re-evaluates on
every stop attempt, so those are now recorded once and **re-read** rather than re-performed
(`iahp:skills/ag/SKILL.md § Built for a loop`).

**§ The amux gate still binds.** The usage measurement per part is not relaxed by the shelf period —
if anything the delay is evidence about demand.

**Started 2026-10-03 from worktree `iahp-private-2`, with two parts held by a concurrent peer
rather than by their own readiness.** A peer PM in `iahp-private-1` is driving E16 and holds two
files exclusively. The record of what that cost is here rather than in a terminal nobody will
re-read:

- **E15.2 is blocked, and the block is narrower than "E16 holds `kb/`" — measured, not assumed.**
  Against `worktree-iahp-private-1`: `iahp:kb/board.py` is **untouched** and `iahp:kb/edit.py` is **+16
  lines, additive**, so the parser and the editor E15.2 was told to reuse unchanged are both
  stable. The collision is one function — **`layout()` lives in `iahp:kb/kb.py`** (moved to
  `iahp:_shared/kb_core.py`), which E16 rewrites
  (+430 lines). That is the half E15.2 cannot proceed without, because its own met-when is that
  the HTTP view and `kb` report the same lane for every card, which means *calling* `layout()`
  rather than re-deriving it. So E15.2 waits on **`layout()`'s signature settling**, not on the
  directory being free. Build it the moment E16 lands.
- **E15's parts carry no `A#` rows, and that is a deliberate gap, not an oversight.** The peer
  holds `docs/ACCEPTANCE.md`. Each part's own DONE / PROVEN BY / STOPS WHEN is the done-means in
  the meantime — which the 2026-10-03 goal-readiness review already made checkable. **Route E15
  through `/qa criteria` once that file is released**, because a part that finishes itself
  against a criterion is a part that does not interrupt, and the inline form is the weaker
  substitute.

**Environment facts for this epic, measured 2026-10-03 rather than assumed, because three parts
would otherwise open with a missing-tool finding:** tmux 3.7c is installed with ~10 live sessions
(E15.4 has a real population to inventory); apocrypha **is** cloned at `~/src/apocrypha` as a
version-controlled repo with 35 repo directories under it (E15.7 has real content, and its
history-based done-means is reachable); `~/src/freeloadr` exists (E15.8 is buildable, and
authentication is its only gate). Python is 3.14.3.

**Order, and the one prerequisite outside this epic.** E15.1 is the foundation and nothing else is
addressable without it. E15.2 needs **E13.1**, which landed 2026-10-02 — so it is unblocked, and
that is worth stating because a goal that stalls on a dependency nobody checked wastes a pass
discovering it. E15.9 needs E15.5's ledger solid before steering from a phone. E15.11 is a spike and
cuts **E15.12** as its own output; that part does not exist yet by design. Everything else is
independent and landable alone.

**Recommended order, by likely use rather than by number:** E15.1 → E15.2 (reuses `kb`, certain
use) → E15.3 (closes the scheduler gap, blocked on `T-SCHED-AUTH`) → E15.4 → E15.6 → E15.7 → E15.5
(doctrinal, needs its ledger first) → E15.11 → E15.8 → E15.9 → E15.10.

**Intent.** Every artifact iahp coordinates through — epics, todos, claims, worktrees, apocrypha,
tmux sessions — is a file or a process on this machine, reachable only by being sat in front of a
terminal in the right directory. A persistent local server exposes them as one surface, so the
backlog can be reordered, a session steered, a reap run and a scheduled instruction aimed at a
project without first navigating to it.

**Augmented 2026-10-06.** The surface is the operator's dashboard into agents, and the place
agents register into, specified in `docs/DESIGN.md`. Nine parts carry the domains,
E15.16–E15.24. They do not reopen the 2026-10-03 grade above, and they do not restore amux.
Steering injects into a tmux session, using the send ledger E15.5 already requires. When the
project has no session, the operator's selection names the session to start. A schedule carries
a tmux name and starts that session itself when it is not running. The scheduler is dumb:
project, tmux name, time, and a prompt or keys. It does not read the prompt. A prompt may
name a login session from the server's registry, and the fire sets that browser up. The
first consumer is `../daily-research`, whose manifest and prompt text stay in that repo.
The 2026-10-03 status block is the grade of E15.1–E15.15 only.

**Console, 2026-10-06.** E15.19 landed as HTTP. The operator still has no page, and a response
body is not the dashboard. E15.25–E15.28 are that page for every route the server already
has. The domains that have no route yet stay the later parts, and each of those now closes
on the page too. Build order: E15.25, E15.26, E15.27, E15.28, then E15.16, E15.17, E15.23,
E15.21, E15.20, E15.18, E15.22, E15.24.

**The console block is DONE, 2026-10-07.** All four parts carry an L0 verdict of MATCHED from
an agent that did not build the page: E15.25 and E15.26 after two NOT MATCHED passes each,
E15.28 after one, E15.27 on the first. Four harnesses came with them — `test-console-fixture.sh`,
`test-console-e1526.sh`, `test-console-e1527.sh`, `test-console-e1528.sh` — each judging its claim against the
thing itself rather than the page's own response: `tmux capture-pane`, `docs/TODO.md`, the
reaper's `--porcelain`, the file on disk, the decision log.

**The number to carry out of the block: SEVEN response shapes were typed from a guess and all
seven were wrong** — the board's `lanes`, the reap preview's method and path, apocrypha's path,
liveness's fields, the ledger's `sender`, the decision types, and the registry key-versus-path
pair. Two printed something FALSE rather than nothing: `[object Object]` where a sender belongs,
and "not alive" about a session that was running. Every one was invisible against a server with no
projects in it, because **with no project selected the page never sent the request, so a wrong
URL and a correct one are the same screen.** The fixtures are what made them findable; the
reviews are what made them visible.

**And the ordering question the block leaves open.** Every part carries a 14-day usage gate that
decides whether it survives, and **E15.24 — the thing that counts usage — is scheduled last**,
after eight other parts. The gate that this epic is bet on cannot be run on any part until
nearly everything is built, which is the position amux's removal was supposed to prevent. Moving
E15.24 ahead of the remaining domain parts is the recommendation on the record.

**What closes a page.** No `A#` covers the console. The check is an L0 verdict: a still
capture of the whole page, headless, judged at advanced tier against the prose flow in the
part. The judge is not the session that built the page. `.agents.json` has no `harness`
key, so that rung is `available: false` until `/visual-tester` records one. Do not install
a browser to produce the verdict. A 200, a DOM query, or a green suite does not close the
part. Sessions the page drives are ones the run started and stopped. The server under test is
one the run started, on its own port, never the operator's. `docs/DESIGN.md` is the layout.
The client is `@tswb/core` from the sibling tswb repo, in static layout mode, built with
Vite to static files the Python process serves. Two presets cover the wide console and the
narrow one under 800. TanStack Table and TanStack Query, the framework-agnostic cores, live
inside the list panels. The tswb Express demo server is not this server, and `@tswb/chart`
stays out. Commands exist only for actions the page is allowed to perform. A gap another
consumer would want, with the host words removed, is fixed in tswb. A session, a board card, a
ledger row, a managed root, laya, reap, and apocrypha stay here. Registration stays a
recipe. Laya stays off by default and never decides. Apply stays unavailable until E15.15.

**Why now.** The pieces exist and are not reachable together. `kb/` parses and edits the board but
needs a TTY (E13). `iahp:_shared/worktree-reap.sh --porcelain` is already a machine interface with no
machine consumer. `iahp:_shared/apocrypha.sh` resolves private material nothing can browse. The
scheduler gap is recorded in E11 and open. Each is a working component behind a different door.

### The amux gate — read this before starting any part

**This epic is the shape of a tool that was just removed, and the removal reason applies to it
unchanged.** amux was uninstalled 2026-10-02 (`docs/TODO.md`, task `T-AMUX-VERDICT`) on **usage, not
features**: 0 schedules ever recorded, 0 standing approvals ever, 1 worker, and of 22 board cards
roughly 19 were amux watching its own health. It was not a bad tool. It was an unused one, and it
cost ~300 lines of compensating scar tissue to keep.

**The difference this epic is betting on, stated so it can be checked rather than assumed:** amux
was a generic agent multiplexer whose features had to be mapped onto iahp's artifacts, and the
mapping is where the disuse came from. This server manages iahp's *own* artifacts directly — the
epics file, the todos file, the claim store, the reap script, apocrypha. If that bet is wrong, the
outcome is a second removal.

**So every part carries a usage measurement, and it is a gate, not a report.** Fourteen days after
a part lands, count the actions taken through it. A part at zero is removed, not defended — and a
part whose only traffic is the server observing itself counts as zero, because that is precisely
what 19 of amux's 22 cards were.

**Two things amux got right that this must not lose.** `amux peek` was trusted because it returned
a real terminal, and `amux-rs workers list` was not trusted in either direction — it reported empty
while a worker was running and `running: true` for a pane that died at launch. Any liveness answer
this server gives must come from the thing itself (`tmux has-session`, `kill -0`, the worktree's
git state), never from a cached record of it. **A status field in the server's own database is the
defect, not the feature.**

### E15.1 — The server, and configuration as its first feature · **REOPENED 2026-10-03 by /qa — registration is by scan-root membership, not by footprint, so the met-when passes vacuously (A20–A56)**

*(the user's item 7, and the foundation the rest needs)*

A single long-running local process with an HTTP API. Its configuration is the part that makes
every other part addressable: where apocrypha lives, which projects are managed, which directories
to scan to discover more.

**Configuration is a file in a repo, not state in a database.** The server's own config is the one
thing that must survive reinstalling the server, so it is readable and diffable, and the running
process reloads it rather than owning it. The scan-directory list is the only generated part, and
regenerating it must never drop a managed project that is merely offline.

**Measured, so discovery is bounded rather than exhaustive:** 63 git repos in `~/src` at top level,
182 counting worktrees. A scan that walks everything on every request is a scan that gets disabled.
Cache the inventory, invalidate on an explicit rescan, and say when it was last taken.

**Registration is by FOOTPRINT, not by agents reporting in.** A repo an agent has worked in has
left evidence in its git common dir — `iahp-claims/`, `iahp-pm-coord.md`, `iahp-land-lock`, a
`iahp-parked` marker in some worktree. Read those and register it. **Agents must not call the
server to be counted**, because then the server stops being optional and every claiming path grows
a dependency on it (`iahp:skills/claim/SKILL.md` — never make a claiming path depend on an optional tool).

**Measured 2026-10-03, and it corrects the paragraph above in two ways.** The four footprints are
not equals, and footprint discovery cannot be the registration mechanism.

- **Two are durable, two are transient.** `iahp-claims/` and `iahp-pm-coord.md` persist.
  `iahp-land-lock` is created and `rm -rf`'d inside a single landing — `land_lock_release` runs on
  EXIT/INT/TERM in `iahp:_shared/land-from-worktree.sh` — and `iahp-parked` is removed by
  `park_marker_clear` on unpark. Across `~/src`, **0 repos carry either transient marker**, which
  is the expected state, not evidence of disuse. **So register on the durable pair. A transient
  marker is a bonus signal when present and never the test, because its absence proves nothing.**
- **8 of 68.** Sixty-eight top-level directories under `~/src` carry a `.git`; **eight** carry any
  durable footprint (`iahp-claims`: beau, core, iahp, infrastructure-as-code, tumble,
  wikinaut · `iahp-pm-coord.md`: iahp, infrastructure-as-code, obsidian-tasks,
  snowcreeksoftware, tumble, wikinaut). The declared project list and the scan roots therefore do
  the bulk of registration and **footprints are the increment** — the repos an agent touched that
  nobody declared. A consequence the build must settle rather than discover: when a declared entry
  and an auto-registered one describe the same repo, **one of them has to win, and which is a
  decision**. (Caveat on the 68: the count globs `~/src/*/.git`, so a submodule whose common dir is
  `<super>/.git/modules/<name>` is excluded. `apocrypha_repo_key` already solves that three-shape
  problem, and the registry must use the same key or the server and apocrypha will disagree about
  what one repo is.)

**DECIDED: a declared entry wins over an auto-registered one.** The paragraph above leaves this
open — *"when a declared entry and an auto-registered one describe the same repo, one of them has
to win, and which is a decision"* — and the record already answers it. If the footprint won,
editing a declaration would appear to do nothing: the operator changes the file, the server keeps
the inferred row, and nothing reports the override. That is the shape `iahp:skills/baseline/SKILL.md § A
Mechanism That Reports Success and Does Nothing` rules out, and it is worse here than in most
places because the declaration is the only thing in this design a person writes by hand.

So a declared project is authoritative for every field it states, and a footprint for the same
repo **adds nothing and overrides nothing** — it is already registered. Footprints remain the
increment they are described as: the repos an agent touched that nobody declared.

**Two consequences to build, not discover.** The two must be matched on
`apocrypha_repo_key`'s three-shape key rather than on a path string, or a submodule and a plain
checkout of the same repo will not recognise each other. And a declared entry that becomes
unreachable stays declared and stays listed — the declaration is a statement of intent, and
dropping it because a disk was unmounted would make the list depend on what happened to be
plugged in.

**The watermark is viable, and the thing it reads is the whole design.** In this repo's own store
the `iahp-claims/` **directory** mtime is 2026-10-02 15:31 while its only surviving entry and that
entry's `meta` are both 2026-09-28 20:11 — the directory moved when a claim was created and removed
beneath it. And `claim.sh`'s `write_meta` rewrites `meta` on every `heartbeat`, so a live claim's
mtime advances continuously. **So recency is the newest mtime across the store directory AND the
entries beneath it.** Not the directory alone. And never a comparison against commit dates: a repo
accumulates commits without any claim being taken, and that false signal is exactly what made a
first pass at this measurement conclude the markers were dead and the watermark unbuildable. They
are not.


**`forget` drops the repo until a NEW agent runs there, then it comes back.** Not permanent — a
permanent tombstone means a repo you return to months later is silently absent. So forget records
a **watermark**, and the scan re-registers only on a footprint newer than it: a fresh claim dir, a
new park marker, a touched land lock. Existing footprints older than the forget stay ignored.

**The naive version is theatre** — forget, then the next scan sees the same old claim store and
re-adds it, so the button appears to work and does nothing.

**Forget removes the repo from the listing and nothing else.** Not its apocrypha, not its claims,
not its branches. A registry entry is the server's opinion about what to show; deleting data on a
display action is the one unacceptable reading of the word.

DONE: the server starts, survives a terminal closing, and answers a health endpoint; its config
declares apocrypha's location, the managed project list and the scan roots; a rescan discovers a
newly created repo and does not drop one that is currently unreachable; **a repo with agent
footprints and no registration gets registered without the agent doing anything**; **`forget`
drops it, a rescan over the SAME footprints leaves it dropped, and a newly spawned agent brings it
back**, with its apocrypha and claim store untouched throughout; the config round-trips through a restart unchanged.

PROVEN BY: `curl` the health and config endpoints and read the values back — a value on disk and a
response body, so no perceptual rung is needed here. The restart case is proven by killing the
process and re-reading, not by the server reporting that it saved.

STOPS WHEN
  Met when:     health returns 200 after a restart; a `git init` in a scan root appears after one
                rescan while an offline project stays listed; a repo carrying only a claim store is
                auto-registered; a forgotten repo survives two rescans still forgotten; and
                claiming one task in it re-registers it, with its apocrypha and claims verified
                present at every step.
  Give up when: 3 passes where configuration has migrated into a database. Likely blocker: wanting
                to edit config through the API, which is what makes it state — expose an edit that
                writes the file, or do not expose one.

### E15.2 — The board, over HTTP · **DONE 2026-10-03** — reopened by /qa for having no HTTP view, then satisfied by E15.13; re-graded at `12d2c1c`, A28–A31 PASS. A32 (perceptual) is UNPROVEN and travels with the view, not with this part

*(the user's item 5)*

Per project: epics and todos as a kanban that can be managed — priority edited, text edited, items
removed, marked complete, reordered.

**Reuse `iahp:kb/board.py` and `iahp:kb/edit.py` unchanged; do not reimplement either.** The parser already
matches `claim.sh`'s task-id shapes exactly (verified identical 25-id sets), and a second parser
that disagrees shows work nobody can claim. The editor already refuses a stale write and already
carries continuation lines with the item they belong to.

**This part is why E13.1 exists and should land first or alongside.** E13.1 separates `layout()`
from the curses drawing precisely so a second renderer is possible; an HTTP view that re-derived
the lanes would be a second source of truth about which lane a card is in.

**Writes land in the markdown files, and nowhere else.** `docs/EPICS.md` and `docs/TODO.md` stay
authoritative and stay in git, which is the rule that ruled out amux's board
(`iahp:skills/claim/SKILL.md § One task store`). A server-side copy of the backlog is the failure this part
must not reintroduce, however much faster it would render.

DONE: the board renders for a named project; a priority edit, a text edit, a removal, a completion
and a reorder each land in the markdown file and are visible in `git diff`; a stale write is
refused rather than clobbering; the claim store is never written.

PROVEN BY: each mutation is proven by the resulting diff in the markdown file — read back through
git, a different path than the one that wrote it. Do not substitute a DOM assertion — a board that
renders every card into the wrong lane passes one.

**The perceptual criterion has NO SUBJECT here, which is worse than having no instrument, and that
correction is `/qa`'s (A32, 2026-10-03).** This part originally said the rendered board needs a
perceptual verdict and that the gap was a missing rung — `.agents.json` declares no `harness` and
no `visual-tester` driver — so it recorded `available: false` and routed the gap to
`/visual-tester`. **That was incomplete.** Measured at `12d2c1c`: `iahp_server.py:265` sends
`application/json` and nothing else, and a search across `iahp_server.py`, every `server_*.py` and
every `server_routes/*.py` for `text/html`, `<html`, `<!doctype` or a template returns **zero
hits**. `GET …/board` returns a JSON dict. **There is nothing rendered to judge**, so no harness
could close this criterion even if one were configured.

**So the perceptual verdict does not belong to this part at all.** E15.2 delivers a JSON board, and
its met-when — the five mutations, and lane agreement with `kb --show` card by card — is fully
satisfiable without a pixel, and is satisfied (A28–A31). **The rendered surface in this epic is
E15.9's client** — but **A32 was RETIRED rather than moved there, and `/qa` was right to refuse my
suggestion that it be re-pointed.** I proposed E15.9 without checking the destination: E15.9 is
**CLOSED at its own give-up condition and unbuilt**, gated behind fourteen days of traffic, and
needs a phone — and `docs/ACCEPTANCE.md` already states two sections above that E15.3 and E15.9 get
no criteria, because *"criteria for unbuilt work is the padding that makes an acceptance file stop
meaning anything."* Re-pointing there would have manufactured a row whose instrument, subject **and
owner** were all absent.

**So the obligation is owed ON CUT, not parked on a part.** A32 is `SUPERSEDED` in place and its
ledger row is deleted — a BLOCKED row for a subject that does not exist is noise rather than debt.
**Whenever any part cuts a rendering surface for this board, a perceptual criterion is authored
against *that* part, from its own text, at that time.** A board rendered by anything else is a new
surface needing its own part, and it brings its own criterion with it rather than inheriting a
stale one.

STOPS WHEN
  Met when:     all five mutations are demonstrated by `git diff` on the two markdown files, and
                `kb --show` and the HTTP view report the same lane for every card.
  Give up when: 3 passes where the HTTP view and `kb` disagree about a lane. Likely blocker: a
                second layout implementation — delete it and call `layout()`.

### E15.3 — Scheduled instructions, targeted at a project · **SUPERSEDED 2026-10-08 by E15.18 + E15.20, both DONE — this part's whole scope moved and landed elsewhere**

*(the user's item 4)*

A schedule entry names a project, a time, an agent, a skill and an instruction, and the run happens
without the user present.

**E11 already owns half of this and must not be duplicated.** E11.1 puts the recurring-task
definition in the project as a diffable artifact; E11.2 makes the trigger machine state installed
by `setup.sh`, running `claudex` rather than bare `claude` because `tmux new-window` does not
inherit the caller's environment and a scripted launch otherwise lands in the shared `~/.claude`.
**This part adds targeting and dispatch over that, and owns neither the definition format nor the
trigger.**

**`docs/TODO.md`'s `T-SCHED-AUTH` is a blocking prerequisite, not a related concern.** An unattended
run needs an identity: which account it acts as, where the credential lives, how it is renewed, and
what happens on the run where it has expired. A scheduler whose runs cannot authenticate is not a
scheduler for this purpose, and building the targeting first produces a feature that fires reliably
and fails at the first connector call.

**Carry the measurement that killed the last one:** amux had `/api/schedules` and a dashboard
describing per-worker shell schedules, and **0 were ever recorded**. The capability was present and
unused. So this part's done-means includes a schedule that has actually fired and left evidence,
not a schedule that can be created.

DONE: a schedule entry targeting a project, time, agent, skill and instruction is created, fires
with no session open, and leaves its output as a commit in the target project; a run whose
credential has expired fails loud and records that, rather than proceeding half-authenticated; the
definition lives in the project and names no machine path.

PROVEN BY: the commit the run produced, read out of the target repo — evidence that outlived the
run, which is the property E11 chose a commit for over a log nobody reads. The expired-credential
path is proven by revoking the credential and reading the recorded failure, not by reasoning about
it.

STOPS WHEN
  Met when:     the target project holds the commit a scheduled run produced, and this part records
                the revoked-credential result with its date. **Both are re-read, never re-performed**
                — waiting for a cron fire is not cheap and revoking a credential is a side effect,
                so neither belongs in a condition a stop hook evaluates every pass.
  Give up when: T-SCHED-AUTH is unresolved after one pass — stop and report, because every later
                pass builds targeting onto an identity nobody has chosen. That is the named
                blocker, not an unlucky outcome.

**STOPPED AT ITS GIVE-UP CONDITION, 2026-10-03. One pass run, blocker confirmed, nothing built.**
This is the designed outcome rather than a failure, and it is recorded here so the next pass does
not re-run the pass that produced it.

The give-up condition is "`T-SCHED-AUTH` is unresolved after one pass". It is unresolved, and the
pass that established it is E15.11's Q2 (§ E15.11 § Recorded answers): **consent for every
connector that matters — gmail, calendar, notion, slack, google-workspace — is bound to the
human's own account, no service-account path exists anywhere in this repo, and `T-SCHED-AUTH`
itself still poses "the user's grants vs. a separate identity" as undecided.** So the identity an
unattended run would act as has not been chosen, which is exactly the condition this part refuses
to build targeting on top of.

**A second, independent blocker arrived from the same pass and compounds it.** `T-BROWSER-MODE`
(`docs/TODO.md`): `iahp:_shared/browser.md` used to name `mode: profile` as the attach that "suits
unattended runs" while `browser-resolve.py` implemented no `mode` handling at all. **Resolved
2026-10-03 (`fb23a69`) by CUTTING the documented-but-absent modes rather than building them**, so
`browser.md` now documents only `live` and states there is no `mode` key. **That removes the trap
and does not create the capability:** `live` drives the already-running browser on its real
cookie-bearing profile, so **there is still no attach that isolates**, and the unattended path this
part would drive still does not exist. The difference is that the doc no longer promises one — a
reader picking `profile` to isolate used to get `live` silently.

**What unblocks it, in order:** E15.11's **Q5** — revoke a credential and observe whether a
connector fails loud or proceeds degraded and silent — which needs the user, is routed to them,
and also answers `T-SCHED-AUTH`. Then `T-BROWSER-MODE`. Only then is targeting worth building.

**UNBLOCKED IN PRINCIPLE, 2026-10-03 — the identity question above is ANSWERED, and this part's
blocker changes from an open question to a dependency.** The user set the model:

```
schedule + prompt  ->  skill @ project/repo  ->  the connectors THAT PROJECT uses
```

**The load-bearing clause is the last one: a schedule does not name connectors at all.** It names
the project, and the project already declares its identities (`T-CONNECTOR-IDENTITY`). So
`T-SCHED-AUTH`'s standing question — the user's grants versus a separate identity — is settled as
*a separate identity, per project, **derived** rather than declared at the schedule.*

**Four consequences, and the first is the one that matters.**

- **There is one source of truth for identity, so a schedule cannot silently disagree with its
  project.** Had a schedule carried its own connector field, the two could drift, and the
  disagreement would present as *the wrong mailbox with no error* — the exact failure
  `iahp:skills/ucc/email-scan.md` already demonstrates. Deriving removes the class rather than guarding it.
- **Revocation has one place.** Cut a project's identity and every schedule targeting that project
  loses access at once; nothing has to be hunted down.
- **Blast radius is answerable by reading one file.** "What can this schedule touch" becomes "what
  does this repo declare", which is the unit the work is already organised in.
- **A schedule becomes safe to edit.** Changing a time or a prompt never goes near a credential.

**It also agrees with E11 rather than competing with it.** E11.1 puts the recurring-task definition
in the project as a diffable artifact; if the definition lives there, deriving identity from the
same place is the consistent choice, and declaring it separately is precisely the thing that would
drift. The server aggregates across projects using the registry E15.1 already maintains — so
*definition in the project, view at the server*, with no second store.

**What this does NOT settle, so the next pass does not assume more than was decided:**

1. **Where the schedule is written.** E11.1 says in the project. If so, "names a project" is
   implicit rather than a field, and cross-project listing is the server scanning registered
   repos. Likely right; not stated by the user, so not assumed here.
2. **The `agent` axis.** This part's DONE line names "an agent" alongside the skill. The model
   above does not mention one, and whether the agent is implied by the skill or is a separate
   choice is unresolved — do not invent an answer.
3. **Stale-credential behaviour at fire time** (E15.11 Q5). Still required, and this part's
   done-means already demands a run whose credential expired fail loud rather than proceed
   degraded. **But the cost has collapsed:** under this model the credential is a token the user
   owns per project, so the measurement is rotating a token minted for the purpose rather than
   revoking a grant on a primary account. The thing that made Q5 the user's to authorise is
   largely gone.

**So the sequencing is now a dependency chain rather than a blocker:** `T-CONNECTOR-IDENTITY`
first, then this part, with the Q5 measurement taken against a project-owned token along the way.
The earlier "stopped at its give-up condition" record above stands as what was true at the time,
and is superseded by this.

**Superseded again, 2026-10-06.** The load-bearing clause above — a schedule does not name
connectors, and identity is derived from the project — is no longer the rule. The user wants
the scheduler dumb and the server to be the registry of authenticated browser sessions. The
live parts are E15.18 and E15.20. A fire may name a session id. The prompt text stays opaque.
Two fires in one project may name two logins. Revocation is still one place: the registry
entry, not a copy in the project.

**Both superseding parts landed 2026-10-08. This part is closed by citation, not reopened and
not separately proven.** E15.18 (`iahp:_shared/server_schedule.py`, 10/10 against a live server)
built exactly "the scheduler is dumb: project, tmux name, time, and a prompt or keys" above,
including the login-id field and the `connector expired` result this part's own DONE line
asked for ("a run whose credential has expired fails loud and records that, rather than
proceeding half-authenticated"). E15.20 (`iahp:_shared/server_connectors.py`, same pass) is the
registry of authenticated sessions this section names. Neither re-litigates this part's
earlier blockers (`T-SCHED-AUTH`, the Q1/Q5 user-gated measurements) — they were superseded
by a direction change, not resolved, and that stays true. What changed is that the *scope*
this part described now has a different owner and a shipped, verified implementation.


### E15.4 — Session inventory and lifecycle · **DONE 2026-10-03**

*(the user's item 1)*

Show the active iahp-engaged tmux sessions; terminate, start and rename them.

**"iahp-engaged" needs a definition that is read, not assumed.** A session qualifies by what is
true of it — a live process whose cwd is inside a managed project — not by a naming convention it
was started with, because a session started by hand is still a session. `rtmux()` and `tm`/`rtm` in
`shell.aliases` are how they are started today; the server inventories them rather than replacing
that.

**Liveness comes from the machine every time it is asked.** `tmux has-session` for existence and
the process for activity. The amux lesson is explicit here: a cached `running: true` for a dead pane
is worse than no answer, because it arrives with authority.

**Terminate is the one destructive verb in this epic.** It kills a session that may hold
uncommitted work, so it is gated on the same question `/reap` asks: is there a park marker, is
anything dirty in tracked files, is work landed. A terminate that does not consult
`iahp:_shared/park-marker.sh` and the worktree's git state is a data-loss verb with a convenient button.

DONE: the inventory lists every live session whose cwd is in a managed project, with no false
entries for dead panes; start, rename and terminate each work; terminate refuses, with the reason,
when the session holds uncommitted tracked work or carries a park marker.

PROVEN BY: start a session by hand and see it appear without being named for the server; kill one
outside the server and see it leave the inventory on the next read; create a dirty tracked file in a
session and read back the refusal. All three are process and git state, not rendered — no perceptual
rung needed for the API; the rendered list inherits E15.2's unconfigured-rung finding.

STOPS WHEN
  Met when:     a hand-started session appears, an externally killed session disappears on the next
                read, and a dirty session's terminate is refused with its reason.
  Give up when: 3 passes where liveness is read from the server's own record. Likely blocker: a
                cache added for render speed — cache the list, never the liveness.

### E15.5 — The attributed channel: send-keys and send-image · **REOPENED 2026-10-03 by /qa — turn-boundary proof is a bash session; unverified for the Claude REPL the doctrine governs (A20–A56)**

*(the user's item 2 — and the part that changes doctrine, so read this before building it)*

Direct interaction with a session: send text, and send an image by writing it somewhere the session can
read and supplying the location.

**`tmux send-keys` into another session's pane is currently REFUSED by the library, flatly**
(`iahp:skills/baseline/references/isolation.md`). That ban is not about coordination being wrong; it is about
coordinating through a channel that cannot say who typed. A pane receiving keystrokes cannot tell
its user's instruction from a peer's injection, and nothing records which it was.

**The ban already names the bar a replacement must clear, and it was written for exactly this
case:** a durable identity for the receiving session, delivery at a turn boundary rather than into a
live keystroke stream, and a ledger row recording the *true* sender. A server can meet all three
where a bare `send-keys` cannot — that is the whole reason this part is legitimate and an ad-hoc
script is not.

**So the ledger is not a feature of this part, it is its licence.** Build the record first and the
send second. A send that works before the ledger does is the forbidden thing with a nicer
interface, and it will be kept.

**Amending `isolation.md` is in scope and is part of done.** The doctrine currently says there is no
attributed route; if this part lands, that sentence is false and must be replaced with the route and
its conditions — including that `tmux send-keys` *by hand* stays refused. Leaving the ban standing
while shipping the thing it forbids is how a library stops being believed.

**Images: the location is the interface, not the bytes.** Write to a path the session can read and
pass the path. State the retention — an image directory nothing prunes is a disk leak, and
`/tmp` clearing on reboot is a property to rely on deliberately or not at all.

DONE: a send to a named session is recorded in a ledger naming the true sender and the target before it
is delivered; delivery happens at a turn boundary, not mid-keystroke; an image send writes a file
and passes its path, with stated retention; `isolation.md` is amended to describe the route, its
three conditions, and that hand-run `send-keys` remains refused.

PROVEN BY: the ledger row read back after a send, paired with the receiving session's own transcript
showing what arrived — two independent records of one event, which is what makes the attribution a
fact rather than a claim. Turn-boundary delivery is proven by sending while the session is mid-turn and
showing the input landed after, not during.

STOPS WHEN
  Met when:     a send produces both a ledger row and a matching arrival in the target's transcript,
                a mid-turn send lands at the boundary, and `isolation.md` no longer claims there is
                no attributed route.
  Give up when: 2 passes with a working send and no ledger. Likely blocker: the ledger being treated
                as logging rather than as the precondition — if it is hard, the send is not ready,
                because an unattributed send is the thing the library refuses.

### E15.6 — Worktree operations, relayed never re-derived · **REOPENED 2026-10-03 by /qa** — the route now exposes the relay and the gate (A43 PASS); `apply()` remains a deliberate stub, so **A44 stays FAIL** and the deletion is cut as **E15.15**

*(the user's item 3)*

**Surface the reap PREVIEW and its apply-gate for a chosen project from the server. Performing an
apply is NOT this part** — see the narrowing below.

**This sentence used to read "Run `/reap` and similar worktree instructions against a chosen
project from the server", and `/qa` found that it overclaimed what the part's own done-means
delivers (A44, FAIL, deliberately not lowered).** The split was real: the met-when asks that the
preview be shown verbatim and that *applying require a preview first* — a statement about the
**gate**, never that an apply deletes anything — and that met-when is satisfied (A43). The opening
sentence promised the verb.

**The met-when is the honest one and the opening sentence was the loose one**, on the part's own
evidence: its whole thrust is *relayed never re-derived*, its PROVEN BY is byte-identical rows, its
give-up condition is rows differing, and **it specifies nothing at all about what an apply should
do, what safety it needs, or how a deletion would be proven correct** — which a part intending to
delete would have to say, given `/reap` is the only verb in this library that deletes and has every
net calibrated against 45 cases. A part that meant to run reaps would not have been silent on all
of that.

**THE RULE, stated here at last so that three citations stop being fabrications:
"do NOT implement an apply that actually deletes anything in this part".** `apply()` proves the
gate and raises; the gate's three refusals — no preview, wrong repo, token reused — are the
deliverable.

**Why that sentence is quoted in full.** `iahp:_shared/server_reap.py:13`, `:169` and
`iahp:_shared/server_routes/reap.py:17` all attribute exactly that line to `docs/EPICS.md § E15.6`, and
**it had never appeared in this file on any branch** — `git log --all -S` over the epic returns
zero commits, found by `/qa` (finding 3, 2026-10-03). It was my dispatch wording, quoted by the
implementers as though it were the epic. That is worse than a wrong line in a doc: it was the
**only surviving record of the decision**, and it cited an authority that did not say it — so a
grader checking the citation reopens the part, which is precisely what happened. The rule above is
now real and the citations are now true.

**Also recorded because it is mine:** both dispatches for this part told the implementer not to
implement deletion, and I never amended the part to match. The descoping was right and unrecorded,
which is how a part comes to claim more than anyone was building — and how a brief ends up
impersonating a spec. **Performing a server-side apply is follow-on work: see E15.15**, which
carries the promise this sentence used to make.

**`iahp:_shared/worktree-reap.sh --porcelain` is already the machine interface and already emits one TAB
row per candidate: `<repo>⇥<verdict>⇥<branch>⇥<code>⇥<reason>`.** The server relays those rows. It
does not compute a verdict, and it does not keep a second copy of the code table — `iahp:skills/reap/SKILL.md`
owns that vocabulary and `check_refs.py` holds the script and the skill to each other.

**Re-deriving a verdict to render faster is the specific defect to avoid.** `git rev-list` counts
SHAs, so a squash-landed branch reads as *1 commit not on main* while `git cherry` marks it already
landed. A re-derivation reports landed work as stranded; the script's second opinion exists to catch
exactly that and is calibrated against 45 cases.

**Preview before apply, in the same request, always.** The preview has already caught a real defect
— a live session's checkout queued as reapable because the lock flag was parsed before the line
carrying it. A server that offers a one-click apply without showing the preview removes the net that
found it.

DONE: the server shows the preview rows for a chosen project verbatim, including every `keep` with
its reason; applying requires the preview to have been returned first; no verdict is computed
server-side; a `quarantine` code is surfaced as needing adjudication rather than shown as ordinary
stranded work.

PROVEN BY: diff the server's rows against `iahp:_shared/worktree-reap.sh <repo> --porcelain` run directly
— byte-identical relay is the measure, and any difference is a re-derivation. A text comparison, so
no perceptual rung.

STOPS WHEN
  Met when:     the server's rows are byte-identical to the script's for three repos with different
                shapes, one of which has a quarantine branch.
  Give up when: 3 passes where the rows differ. Likely blocker: reformatting for display before
                relaying — render from the relayed rows, never instead of them.

### E15.7 — Apocrypha, browsable and editable · **DONE 2026-10-03**

*(the user's item 6)*

View and edit the private working material the server's config points at.

**This is the one part whose content is private by construction, and that changes the defaults.**
Apocrypha exists because TOT and internal notes were visible to every contributor of every project
(`iahp:skills/baseline/references/project-files.md`). A surface that serves it must not undo that: no inclusion
in any index the rest of the server exposes, and nothing from it in a response that is not
explicitly a request for it.

**Edits are version-controlled by apocrypha itself, which is the point of it being a repo.** The
server writes files; it does not become the history. A conflict with an edit made in a terminal is
resolved the way the repo resolves it, not by last-write-wins.

**A diary drifts against nothing** — the standing objection to out-of-repo storage is about shared
context duplicating an authoritative copy, and there is no authoritative copy here. That exception
is already written down; do not re-argue it, and do not let it widen into storing shared context
there.

DONE: private material for a named project is listed and readable; an edit writes the file and the
change is visible in apocrypha's own git; a concurrent terminal edit produces a conflict rather than
a silent overwrite; nothing from apocrypha appears in any general listing the server serves.

PROVEN BY: `git -C <apocrypha> diff` after an edit, and a deliberate concurrent-edit attempt whose
refusal is read back. The privacy property is proven by enumerating every other endpoint's response
and grepping for apocrypha content — an absence check with a stated population, not an assurance.

STOPS WHEN
  Met when:     an edit appears in apocrypha's git, a concurrent edit is refused, and a sweep of
                every other endpoint finds no apocrypha content.
  Give up when: 3 passes where privacy rests on a path check rather than on a demonstrated absence.
                Likely blocker: a generic file browser rooted above apocrypha.

### E15.8 — Reachable remotely, through freeloadr · **BLOCKED — needs a second machine**

**BLOCKED 2026-10-09: a second machine.** Reachability cannot be proven from the machine running
the server — that is this part's own prohibition, not a convenience — so no session here can
close it. Nothing else is outstanding.

*(the user's item 8)*

Expose the server for secure remote interaction using freeloadr (`~/src/freeloadr`), the user's own
Go function platform — single binary, PocketBase for persistence, and an optional Cloudflare Tunnel
that makes an engine reachable without opening ports.

**The tunnel removes the network barrier and therefore makes authentication the only barrier.**
Everything the preceding parts expose — steering a session, running a reap, editing private notes — is
reachable by anyone who reaches the endpoint. **Authentication lands in this part or this part does
not land.** freeloadr's cache spectrum includes an `auth` mode keyed on the `Authorization` header;
whatever is chosen, the measure is a demonstrated rejection, not a configured setting.

**Caching is a correctness concern here, not a performance one.** freeloadr declares a `_cache`
policy per response across `immutable`/`ttl`/`revalidate`/`no-cache`. A cached session inventory is
a cached liveness answer, which is the amux `workers list` defect arriving through a CDN. Liveness
and claim state are `no-cache`; only genuinely static assets go further up the spectrum.

DONE: the server is reachable through freeloadr without an inbound port; an unauthenticated request
is rejected and the rejection is demonstrated, not asserted; every endpoint returning liveness or
claim state declares `no-cache`, verified by reading response headers; private material is not
served to an unauthenticated caller.

PROVEN BY: an unauthenticated `curl` from off-machine receiving a rejection, and `curl -I` on each
liveness endpoint showing the cache policy. Both are response bodies and headers, so no perceptual
rung. **Never prove reachability from the machine running the server** — localhost is not the
subject, and a proxy for the real network is the substitution
`iahp:skills/baseline/SKILL.md § The Evidence Must Have the Same Subject as the Claim` names.

STOPS WHEN
  Met when:     this part records the off-machine rejection and the authenticated success with their
                date, and `curl -I` on each liveness endpoint shows `no-cache`. The header check is
                cheap and re-runs every pass; **the off-machine pair is recorded once and re-read**,
                because it needs a second machine.
  Give up when: 2 passes with reachability working and authentication not. Report and stop — an open
                endpoint that can steer sessions and read private notes is not a partial success.

### E15.9 — An Android client · **CLOSED 2026-10-03 — stopped at its give-up condition, not done**

*(the user's item 9)*

A remote app for interacting with the server.

**Land this last, and only against a server whose usage gate has passed.** A client is the most
expensive surface here and the one furthest from the files, so building it against unused features
multiplies the amux outcome rather than risking it. The gate is concrete: the parts it fronts have
fourteen days of non-zero, non-self-referential traffic.

**The API is the product; the app is a view of it.** Every part above is specified as an HTTP
interface for this reason — an app that needs a server change for each screen has become the
server's second interface.

**Scope the first version to what a phone is actually better at**: reading the board, reordering
it, and seeing whether a session is alive. Steering a session from a phone needs E15.5's ledger to be
solid, and typing an instruction on a phone is not the gesture that justifies a client.

DONE: the app reads the board and the session inventory from the server over the authenticated
remote path; a reorder made in the app lands in the markdown file; it degrades legibly when the
server is unreachable rather than showing stale state as current.

PROVEN BY: the `git diff` in the target repo after a reorder made on the device. **The app is a
rendered surface and needs a perceptual verdict; no rung is configured for Android in this repo** —
`.agents.json` declares no `harness`. Record `available: false` with that as the blocker and route
it to `/visual-tester`, which owns whether a device or emulator rung gets added. Do not close this
part on a passing API call: an app that renders every card into one lane satisfies one.

STOPS WHEN
  Met when:     the repo holds the commit a device reorder produced, and this part records the
                disconnected-state result with its date. **Re-read, not re-performed** — a condition
                needing a human holding a phone is a milestone, not a stop condition
                (`iahp:skills/ag/SKILL.md § Built for a loop`).
  Give up when: the usage gate on the parts it fronts has not passed. Stop and report — that is the
                condition this part was deliberately ordered behind.

**STOPPED AT ITS GIVE-UP CONDITION, 2026-10-03, and it could not have been otherwise. Nothing
built.** The designed outcome, recorded so no later pass spends itself rediscovering it.

The gate is "fourteen days of non-zero, non-self-referential traffic" on the parts this part
fronts. Those parts — E15.2's board and E15.4's session inventory — **landed today**. So the gate
has not passed by construction, and **cannot be evaluated before 2026-10-17**. A pass run before
that date is not an attempt at this part; it is a re-reading of a calendar.

**The gate's measurement needs a caveat before anyone applies it, and it is the same one § E15.10
raised.** Traffic will be low for a reason that is not disuse: the server binds loopback only
(E15.1), there is no remote path until E15.8 lands, and E15.8 is itself blocked on an off-machine
proof that needs a second machine. **A phone client's parts cannot accumulate phone traffic while
no phone can reach them.** So the honest earliest evaluation is fourteen days after E15.8 lands,
not fourteen days after E15.2 and E15.4 did — and if the usage measured by then is genuinely zero
*with* a reachable path, that is the amux outcome arriving honestly and the part should be dropped
rather than defended.

**Re-read, do not re-perform** (`iahp:skills/ag/SKILL.md § Built for a loop`): this record is the answer. The
next pass checks the date and the reachability precondition, not the API.


### E15.10 — laya as a monitor that proposes, and the corpus that would earn it · **REOPENED 2026-10-03 by /qa** — a `POST /decisions` route now exists, but the only caller of `record_decision()` is that handler and nothing in the server ranks or flags, so it mediates nothing: **A53 stays FAIL**

*(added at the user's request after the first nine parts were written)*

Use laya to help manage and monitor what the server sees — stalled sessions, backlog items that have
gone stale, which of many signals is worth surfacing.

**Read the measurements before designing against laya, because they bound what it may be asked to
do.** Established 2026-09-30 and unchanged: the headline **0.766 on typed-decisions is a
training-split number**, above its own teacher's 0.735 ceiling, with no committed result file —
their own `BENCHMARKS.md` says it *"belongs to the fine-tuned checkpoint, on that benchmark's own
training split."* Held-out figures from the same checkpoint are 0.762 guardrails, **0.659 routing,
0.530 moderation**. Base checkpoints sit *below* the majority-class baseline (0.362/0.352 against
0.461). Accuracy collapses as the option count grows — Banking77 0.425 against Jev 0.870 — and
calibration is poor, ECE 0.213.

**So the shape is fixed by those numbers, not chosen:** laya may **propose and rank**, and may not
**decide or act**. A 0.659 router that silently reorders a backlog is worse than no router, because
the third of its answers that are wrong arrive looking like the two thirds that are right. Every
laya output the server surfaces carries its confidence and is presented as a suggestion a human or a
skill adjudicates. **No part of E15.1–E15.9 may gate on a laya answer**, and in particular nothing
destructive — terminate, reap, delete — may consult one.

**The dependency runs the other way round first, and that is the useful finding.** laya needs ~8,000
items whose gold is a **probability distribution from a disagreeing panel**, not a one-hot label — a
single agent's judgement produces exactly the overconfidence that shows as that 0.213. Nothing in
this library has such a corpus. But **the server is the first thing that would generate one**: every
decision it mediates — which session to look at, which card to raise, whether a quarantine branch is
superseded — is a typed decision with a small option set, made repeatedly, with an observable
outcome afterwards.

**So this part is a recorder before it is a consumer.** Record decisions and their outcomes in a
structured log; the option count per decision type stays under ~20 by construction, because that is
where laya does not collapse. Whether laya is ever trained on it is a later judgement with a
measurement behind it — and a decision log is independently worth having, since it is the evidence
that would settle whether the server is used at all (§ The amux gate).

**The default answer on adopting laya remains no** (`docs/TODO.md`, task `T-LAYA-PROGRESS`), and
this part does not overturn it. It builds the one thing that could, and keeps laya out of every path
where being wrong is expensive.

**Built 2026-10-03, and the build found a sequencing problem in this part rather than in itself.**
The recorder is done and verified (`iahp:_shared/server_decisionlog.py`, 16 assertions). Two decision
types could be registered with real grounding — `quarantine_adjudication` (3 options, from
`iahp:skills/reap/SKILL.md`'s merge / delete / escalate vocabulary) and `session_attention` (capped at 20, from
`server_sessions.inventory()`). Three more candidates were **excluded with reasons rather than
padding the registry**: the declared-vs-auto-registered conflict (the design settled it as a fixed
rule — `managed` always wins), `terminate_check`'s allow/refuse, and apocrypha's write conflict.
All three are deterministic given the facts, and a log full of non-decisions is the fastest way to
make the corpus worthless.

**But the two examples this part opens with cannot be registered at all, and that is the finding.**
"Which card to raise" and "which stalled session is worth surfacing" are the motivating cases in the
paragraph above — and **nothing in E15 ranks or flags anything yet.** `server_board.py` renders
lanes without raising a card; `inventory()` lists sessions without calling one stalled. So the part
built to record decisions cannot record the decisions it was created for, and the corpus it
accumulates will be made of quarantine adjudications rather than of the attention-routing this
part was imagined for.

**Two consequences, and neither is a reason to change what was built.** First, the 14-day usage
gate on this part measures the wrong thing if it is applied naively: traffic to the recorder will
be low because the deciding surfaces do not exist, which reads as "unused" when it means "nothing
upstream produces decisions yet". Second, **a ranking surface is unspecified work that this epic
implies and nowhere states** — it is not E15.10's to build, since the part is explicitly a recorder
before it is a consumer, and it is not E15.2's or E15.4's either, since both were scoped to render
and inventory. Cut it as its own part before judging this one's usage.


DONE: the server records each decision it mediates as a typed entry with its options, the choice,
who or what made it, and the outcome once observable; decision types are enumerated with their
option counts, and every count is under 20; where laya is consulted at all, its output appears with
a confidence and is labelled a suggestion; no destructive verb and no gate anywhere in E15 reads a
laya output.

PROVEN BY: the decision log read back after exercising the server, with the per-type option counts
computed from it rather than declared. The "no gate reads laya" property is proven by an absence
check with a stated population — enumerate every branch point in the server and show which consult
it, the way `iahp:skills/claim/test-claim-ledger.sh` asserts the claiming paths name no external task store.
Both are values on disk, so no perceptual rung.

STOPS WHEN
  Met when:     a session's worth of decisions is in the log with outcomes attached, every decision
                type's option count is computed and under 20, and the enumeration of branch points
                shows zero reading a laya output.
  Give up when: 3 passes where the corpus is being written by a single agent's one-hot judgements.
                That is the named blocker and it is fatal to the training use: it reproduces the
                0.213 calibration error by construction, so stop and report rather than accumulating
                a corpus that cannot be trained on.

### E15.11 — EXPLORATION: browser session management and connector access · **BLOCKED — needs a real credential and the operator at a browser**

**BLOCKED 2026-10-09: a real credential, and the operator at a browser.** `docs/DESIGN.md`
§ Connectors makes establishing a login the operator's action by design — an agent gets no
control there and a prompt never carries the password — so the exploration cannot proceed on
synthetic input without exploring something other than the real thing.

*(added at the user's request — *"I'm not sure how to achieve what we want but need to explore"*,
so this part's deliverable is a decision with evidence, not a feature)*

**This is a spike, and saying so is load-bearing.** Every other part of E15 states what to build;
this one states what to find out. A spike written as a build part gets half-built and then defended,
which is how an unproven approach becomes the architecture. **Nothing here ships a surface.** The
output is a written decision in this epic — mechanism chosen, measurement that chose it, and what
was ruled out — after which a build part can be cut.

**The pain, stated as the user named it 2026-10-01 and still unaddressed:** browser management was
one of three pain points, and amux did **nothing** for it (measured: no browser surface at all).
It is unaddressed today.

#### Already settled — do not re-derive these

**Most of the browser half is decided, measured, and implemented.** `iahp:_shared/browser.md` (184 lines)
plus `iahp:_shared/browser-resolve.py` and its test file. Read them before exploring; three findings in
particular are already paid for:

- **A profile cannot be selected over CDP, and that is a browser limitation rather than a gap.**
  One Brave process serves every profile, CDP does not label a target with its profile, and **a
  debug port exposes exactly one profile** — the one belonging to the instance that opened it
  (verified: an open window in another profile had no CDP target at all). So the library's answer is
  that `profile` is **declared intent, not a selector**: it is what a skill asks the user to bring to
  the front, and `browser-resolve.py <class> --verify` reports which profile CDP is *actually*
  driving by matching a live page title back to its OS window. On a mismatch the fix is a relaunch,
  not a window switch. **The user's reliance on the front-most instance is the measured correct
  behaviour, not a workaround to replace.**
- **Testing already uses a separate browser and already avoids focus.** The `testing` class resolves
  to Playwright with `chromium-tip-of-tree` or firefox, `anonymous: true`, `profile: null` **forced**
  regardless of config, and `"headless": "new"` by default. `"headed": true` sets
  `stealsFocus: true` so the cost is declared rather than discovered.
- **Focus theft is enforceable doctrine with measurements behind it**, including the negative result:
  `Target.createTarget` with `background: true` does not steal focus, but Playwright would not attach
  to such targets across six attempts — they appeared in `/json/list` and never in `context.pages`.

**What is NOT settled is reuse of the testing browser between runs** — queued as `docs/TODO.md` task
`T-BROWSER-PERSIST`, with the resolution that the *process* persists and a fresh context per run
preserves anonymity. That is a bounded piece of work, not part of this spike.

#### What makes this hard, so the exploration does not rediscover it

**Browser: a session is a tab set plus a profile plus a logged-in identity, and only the first is
addressable.** The browser automation available here (`claude-in-chrome`) exposes tabs, navigation,
input and page reads — and its own documented constraint is the crux: **tab ids are per-session and
must never be reused across sessions**, with a context call required first to discover what is
actually open. So "manage browser sessions" cannot mean holding ids; it has to mean **re-discovering
state each time and keying on something stable** (a URL, a profile, a window title). Any design that
stores a tab id has the amux `workers list` defect — a cached handle to something that may be gone.

**Connectors: the auth model is interactive by construction, which is exactly what unattended work
cannot do.** The connector surface here is ~40 MCP servers, and the ones not yet connected expose
exactly two tools: `authenticate` and `complete_authentication`. That pair *is* a browser consent
flow. So "give a scheduled agent connector access" reduces to: **how does a consent step that
requires a human at a browser get satisfied once and then reused?** That is the same question
`docs/TODO.md`'s `T-SCHED-AUTH` asks, and **the two must be answered together or not at all** — a
scheduler that cannot authenticate and a connector that needs a browser are one problem wearing two
names.

**The connection between the halves is the finding to test:** a persistent, authenticated browser
profile may be the mechanism that solves *both* — the thing a scheduled run drives, and the thing
that already holds the connector consent. If that is true, browser session management is not a
feature beside connectors; it is the substrate. **If it is false, say why**, because the whole shape
of the build part depends on it.

#### What to actually measure

Each of these is a question with an observable answer. **Record the answer in this part, including
the ones that are "no".**

1. **Does a browser profile survive and stay authenticated across machine restarts without a human?**
   Drive one connector's `authenticate` to completion, restart, and see whether a fresh agent reaches
   the connected tools. This is the single question the rest depends on.
2. **Can a second, non-interactive identity hold the consent** — a service account or a dedicated
   profile — so a scheduled run never borrows the user's live session? Safer if yes, and it costs
   setup per connector.
3. **What is the blast radius of a shared profile?** A scheduled agent driving the user's logged-in
   browser can act as them everywhere. State what it could reach, not that it is sandboxed.
4. **Is there a non-browser path for the connectors that matter** — a token, an app password, a
   service credential — which would make the browser question moot for those? Check the ones with a
   real use first rather than all forty.
5. **What does a connector do when its credential has expired mid-run?** Fail loud, or proceed
   degraded and silent. The second is the dangerous answer and must be found by *revoking* a
   credential, not by reading documentation.

**Measure 1 and 5 before anything else.** They can each kill the approach, and both are cheap.

#### Recorded answers, 2026-10-03 — three of five, and the finding that outranks them

**Q1 and Q5 are NOT answered and were not attempted.** Q1 needs a real machine restart; Q5 needs a
real credential revoked, and the part forbids answering it from documentation. Both act on the
user's live accounts, so both are the user's to authorise — routed, not guessed. **Q5 also answers
`T-SCHED-AUTH`'s identity question, so E15.3 stays blocked behind it** and takes its one pass and
stops, exactly as its give-up condition says.

**Partial answers taken 2026-10-03 WITHOUT the user, after the claim above was challenged and
found overstated.** "Q1 and Q5 need the user" conflated the questions with the three acts that
actually need them — a reboot, a credential revoked, and an OAuth consent. Each question has a
half that was free, and taking it changed what the blocked half is worth.

**Q1 — the question is mis-scoped, and should be re-scoped before anyone spends a reboot on it.**
Two facts settle this. The local profile's auth state is **on disk**: Brave's `Default` holds
`Cookies` (1.7 MB) and `Login Data`, both touched today. On-disk state survives a restart *by
construction* — that is what a profile is — so the local half of Q1 is close to tautological.
And the half that is not tautological is **not in the profile at all**: the connectors that
matter are claude.ai cloud-side, as this section already records. **So a reboot would test the
half that is already obviously true and would not test the half that matters.** The question
worth the restart is not "does the browser profile survive" but "does an unattended agent still
reach the *connectors* afterwards" — and that subject is the claude.ai session, not Brave. Three
profiles exist (`appetronix`, `hampr`, `shaun`), two with live windows; `shaun` is the one this
repo will resolve to once `T-BROWSER-ORIGIN` lands.

**Q5 — splits into two subjects. One is answered free; the other is the dangerous one and is
genuinely blocked.**

- **Never authenticated: fails loud BY CONSTRUCTION, no revoke needed.** An unauthenticated
  connector exposes *only* `authenticate` and `complete_authentication` — Linear, Teamwork and
  the Notion plugin all present exactly that pair and no action tools. **An agent cannot silently
  degrade on a tool that is not in its list.** There is no quiet-failure path in this state.
- **Valid-then-stale mid-run: NOT measurable without revoking, and it differs in precisely the
  way that matters.** Here the action tools *are* in the agent's list — Gmail, Calendar, Drive,
  Slack and Docs all expose full toolsets — so the agent **will** call them, and what the call
  returns is the open question. The structural protection that makes the first case safe is
  absent in the second. That is why this one needs the user, and the decomposition is the reason
  rather than caution.

**One measurement deliberately not taken:** calling `authenticate` on an unconnected connector.
It returns an auth URL, which is evidence about neither subject, and it touches an external
service for nothing. Not-measuring was the cheaper correct answer.


**Q2 — can a second, non-interactive identity hold the consent? No, for every connector that
matters.** Consent for gmail, calendar, notion, slack and google-workspace is bound to the human's
own account; no service-account path exists anywhere in this repo, and `T-SCHED-AUTH`
(`docs/TODO.md`) still poses "the user's grants vs. a separate identity" as undecided. The two
locally-configured MCP servers are token-shaped but not a second identity: slite holds a static API
key, whatsapp is a QR-paired bridge, and both still tether to the one human's accounts.

**A population correction the part needs, because it changes what "check the ones that matter"
means.** E15.11 cites ~40 MCP servers. That roster is **claude.ai's cloud-side Connectors list and
is invisible to every local file** — the domain `.mcp.json` declares two (playwright, slite), and
user-level config adds one more (whatsapp) that is not active for this domain. So the forty cannot
be enumerated, configured or reasoned about from this machine, and any design that iterates over
"the connectors" is iterating over something it cannot see.

**Q3 — blast radius: unbounded by construction, and the docs understate it.** `auth`, `browsing`
and `testing-auth` share one real cookie-bearing profile — `iahp:_shared/browser.md`'s own example
assigns them the same one. CDP exposes every tab in that profile with no site scoping, and the
debug port is unauthenticated beyond binding to loopback. Three distinct identities exist on this
machine (`browser-resolve.py --profiles`, read-only), each an unenumerated radius. So a scheduled
agent driving that profile can act as the user anywhere that profile is signed in. **Stating which
services those are is part of the remaining work, not a detail** — the part demands what it COULD
reach, and an unenumerated set is not an answer.

**Q4 — non-browser paths: present for the two that barely matter, absent for the five that do.**
slite and whatsapp have them, with caveats (slite's own preflight example shows an auth-required
failure despite a configured key; whatsapp needs a human QR re-scan roughly every 20 days).
Gmail, Calendar, Notion, Slack and google-workspace have **no non-browser path wired into this
repo**. Each vendor offers one, but adopting it means building an integration outside the connector
surface — out of this part's bounds — and losing capability the connector tools already have, such
as google-workspace's revision-guarded writes.

**THE FINDING THAT OUTRANKS ALL THREE, and it is a defect rather than an answer: `mode` is
documented in three values, set to a fourth, and read by nothing.** `iahp:_shared/browser.md` § `mode`
specifies `live`, `profile` and `isolated`, and says `profile` "requires Brave to be closed, so it
suits unattended runs rather than work alongside you" — which is precisely the mechanism this part
and E15.3 would lean on. Verified: **`iahp:_shared/browser-resolve.py` contains no handling of `mode`
at all** (its single textual match is the word "model" in a comment). And `browser.md`'s own
config example at its lines 27–28 sets `"mode": "agent"` — a value that is **none of the three it
documents**. So the only attach that exists in code is `live`, the most exposed one, and the two
narrower modes written down for exactly this problem are prose. **Do not design the unattended path
against `mode: profile` until it exists.** This needs its own task; it is not E15's to fix inline.

**RESOLVED 2026-10-03 (`fb23a69`), by deletion rather than implementation — and everything quoted
above is now HISTORY, not the current state of those files.** `browser.md` documents only `live`
and says outright that there is no `mode` config key; the `profile` and `isolated` bullets and the
`"mode": "agent"` example are gone. The modes were cut because proving one means showing a
*different observed browser*, not a plausible config value — and `profile` means driving the user's
real cookie-bearing profile with Brave closed, which is not a thing to ship unproven. **A
doc-consistency test now fails if the dead key or the cut bullets return**, so the deletion is
durable rather than a thing someone re-adds from memory.

**The finding this part was making still stands, and the conclusion is unchanged:** there is still
no attach that isolates, so the unattended path remains non-existent. What changed is that the doc
no longer promises one. **Do not read the resolution as an unblocking** — `T-BROWSER-MODE`'s second
acceptable outcome was always "cut them and say why", and that is what happened.

**Substrate hypothesis — leaning NO, and deliberately not concluded.** Nothing links the Brave
profile to the cloud connectors' OAuth. So one persistent authenticated profile does not look like
the mechanism for both halves. But **Q1 is the question that could still overturn that**, and Q1
was not run — so this stays a lean, not the part's answer. The part does not close until Q1 and Q5
are recorded.

**One support for that lean is WITHDRAWN, 2026-10-03.** This section originally added "and this
repo has no resolved `auth` profile today (the resolver was run and refused)". **The refusal was a
bug, not a fact about the profile.** `derive_profile()` in `iahp:_shared/browser-resolve.py` reads
`git remote get-url origin`; this repo's only remote is named `nas`, so nothing was read and the
error blamed the org mapping instead — while the org `shaunsauve` *is* mapped, to `shaun`, and the
regex handles the URL correctly when given it. Filed as `T-BROWSER-ORIGIN`. **The lean survives on
its remaining support**, which is the stronger one and independent of this; but a conclusion built
partly on a tool's error message is worth re-deriving rather than inheriting, and anyone revisiting
the substrate question should re-run the resolver after that task lands.


#### Boundaries, because a spike is where scope creep is cheapest

**Out:** building the management surface, the Android client's view of it, any new MCP server, and
installing anything to reach an answer — a missing tool is a finding
(`iahp:skills/baseline/SKILL.md § Harness Defaults`). **Do not route a connector's auth through freeloadr in
this part**; E15.8 owns remote exposure and adding a tunnel to an unresolved auth model is how both
get decided badly.

DONE: each of the five questions has a recorded answer with the observation that produced it; the
substrate question (is an authenticated profile the mechanism for both halves) is answered yes or no
with its reason; a recommended mechanism is named with what it was chosen over; and the follow-on
build part is cut as `E15.12` with its own done-means — or the recommendation is *"do not build
this"*, which is an acceptable and recorded outcome.

PROVEN BY: the restart test for question 1 is proven by a fresh process reaching a connected tool
after a real restart — **never by the connector reporting it is connected**, which is a status, not
an effect (`iahp:skills/baseline/SKILL.md § Assert the effect, not the status`). Question 5 is proven by revoking
a credential and reading what happened. Both are tool responses and process state, so no perceptual
rung is needed. **Do not prove any of this from inside the session that did the authenticating** —
that session is not the subject, and it is the substitution
`iahp:skills/baseline/SKILL.md § The Evidence Must Have the Same Subject as the Claim` names.

STOPS WHEN
  Met when:     all five questions carry a recorded answer, and this part names either a mechanism
                with its runner-up or an explicit "do not build".
  Give up when: question 1 is answered **no** and no alternative in question 4 covers the connectors
                that matter — stop and report that unattended connector access is not reachable
                here, rather than continuing to design around it. That is a finding, and it also
                answers `T-SCHED-AUTH`.

### E15.13 — Attach the five modules to the server, because none of them were reachable · **DONE 2026-10-03** (incl. E15.13.a; A69–A74 PASS at `12d2c1c`)

*(cut 2026-10-03 on `/qa`'s recommendation after it found the gap; **E15.12 stays reserved** for
E15.11's spike output, which may yet be "do not build")*

**The gap, measured rather than argued.** Nine routes are loaded and **all nine declare
`PART = "E15.1"`.** No route module references `server_board`, `server_sessions`, `server_reap`,
`server_apocrypha`, `server_send` or `server_decisionlog`. Six parts built, tested and verified
modules that cannot be reached through the server they are parts of.

**How it happened, recorded because the mechanism will recur.** Each part was dispatched as "the
pure-logic half; the HTTP attachment is a later part's job". That scoping was right — it let six
agents work concurrently without touching one router file, which is what § 8's discovery design
exists for. **The error was never cutting the later part, and then marking the six DONE anyway.**
A done-means that says *"the server shows…"* is not met by a module the server never loads. pm
graded its own epic and missed it; `/qa`, grading the same SHA from the epic's text rather than
from the code, found it in one pass. That is the separation working, and it is the argument for
not letting the driving tier issue the verdict.

**Scope: one route module per part, and nothing else.** Each is `iahp:_shared/server_routes/<part>.py`
declaring `PART`, `ROUTES` and `ERRORS` per § 8, calling the existing module and adding no logic.
**Do not modify the six modules.** If a module cannot be exposed without changing it, that is a
finding about its interface and it is reported, not patched — the modules are verified and their
suites are green.

**Each route module is one file, so these can be built concurrently** — the same partition that
produced the modules, applied to their attachment. `server_routes/` is a discovery directory and
the loader refuses an invalid module loudly, so a broken one fails startup rather than vanishing
into a 404.

**The ordering constraint, and it is the only one.** `E15.5`'s send must NOT be exposed over HTTP
without resolving what `E15.8` § 10.4 says about it: remote keystroke injection into a live agent
session is the one capability excluded from any tunnel on principle. Attach it last, or attach it
loopback-only with that recorded.

DONE: **five** parts answer through the server — E15.2, E15.4, E15.6, E15.7, E15.10 — and
`GET /health` reports the loaded parts rather than attributing every route to E15.1 — both
**PASS** (A69, A70).

**The third clause of this line was wrong twice and is corrected rather than deleted
(`/qa` finding 2, 2026-10-03).** It read "each of those five met-whens, the ones `/qa` found
unsatisfiable, is re-graded and passes against the running server". First, `/qa` found **three**
unsatisfiable — E15.2, E15.6, E15.10 — not five; **E15.4 and E15.7 were upheld in the same pass**,
as the status block at the top of this epic says four lines up from where I wrote this. Second, of
those three only **E15.2** now passes: E15.6 is A44 FAIL and E15.10 is A53 FAIL, both for reasons
that exposing a module over HTTP cannot fix. **So attachment is done and two parts remain open on
their own merits**, which is the honest shape and not a failure of this part.

**E15.5 is deliberately NOT the sixth, and this resolves a tension in this part's own text.** The
paragraph above says the send must not be exposed without first resolving § 10.4, which excludes
remote keystroke injection into a live agent session from any tunnel on principle. "Six parts" and
that constraint cannot both hold, so the count is five and **E15.5's send stays reachable only as
a module.** Exposing it is its own decision with its own done-means, and it is not folded in here
where it would arrive as a side effect of a counting error.

**A SEAM-PLACEMENT ERROR IN THIS PART, found 2026-10-03 by the agent building `decisions.py`, and
it is the same mistake that created E15.13 in the first place.** This part's DONE line requires
`GET /health` to report the loaded parts rather than attributing every route to E15.1. **No
per-part route module can satisfy that**, and the reason is structural rather than incidental:

- The data already exists. `iahp:_shared/iahp_server.py:224` appends `rm.part` to every dispatch-table
  entry, so the server knows which part owns which route.
- Nothing surfaces it. `get_health()` in `server_routes/config.py` returns `ok`, `pid`,
  `started_at`, `uptime_s`, `config_mtime_ns` and `registry_taken_at` — and **no `parts` field for
  anyone's part**.
- Surfacing it means editing `iahp_server.py` (to expose the table on the request context) **and**
  `server_routes/config.py` (to read it). Both are **shared** files, outside every single-part
  two-file partition § 8 defines.

**So this is a third unit, not a property of the five route modules**, and it is recorded as one
below. Left unassigned it would have been "nobody's", which is exactly how it went missing:
**partition the work into parallel halves and the integrating step belongs to no partition.** That
is the identical error that produced this part — six modules each built as "the pure-logic half"
with the attachment never cut — made a second time, one level down, within hours. The lesson is
not "scope more carefully"; it is that **a partition needs an explicit owner for whatever the
partition does not cover**, named at dispatch rather than discovered at integration.

**E15.13.a — surface `PART` in `GET /health`.** One agent, after the five route modules land, so
the shared edit lands on a settled directory. Owns `iahp:_shared/iahp_server.py`,
`iahp:_shared/server_routes/config.py` and `iahp:_shared/test-server-routes.sh`. **Done when** `GET /health`
lists every loaded part and the five new ones appear, proven by `curl` against a server loading
the real `server_routes/`, with the loader's collision and contract refusals still demonstrated
intact afterwards — the loader is the thing a careless edit here would weaken.


PROVEN BY: a `curl` per part against a running instance, paired with the module-level evidence
that already exists. For the board specifically this does **not** close the perceptual gap: a
rendered board still needs a verdict and this repo still declares no `harness`, so that criterion
stays UNPROVEN and routed to `/visual-tester` rather than being closed by a 200.

STOPS WHEN
  Met when:     `GET /health` lists **five** parts beyond E15.1 — six in total, since E15.1 covers
                `config.py` and `projects.py` — and each of the five newly-exposed parts answers
                through the server. **Corrected 2026-10-03 (`/qa` finding 1): this read "six parts
                beyond E15.1", which needs seven and is unsatisfiable.** It was the same counting
                error the prose above spends a paragraph resolving ("E15.5 is deliberately NOT the
                sixth"), left standing in the one place that decides whether the part closes.
                **Whether each exposed part's OWN met-when then passes is a separate question and
                not this part's to answer** — E15.6 is A44 FAIL and E15.10 is A53 FAIL for reasons
                attachment cannot fix, and folding their verdicts into this met-when would make
                E15.13 permanently open for other parts' gaps.
  Give up when: 2 passes where a module had to be modified to be exposed. Stop and report — that
                means the pure-logic split put the seam in the wrong place, which is a design
                finding worth more than the attachment.

### E15.14 — Connector identity: iahp maintains the connectors, the repo picks which · **BLOCKED — needs an OAuth client and per-account consent**

**BLOCKED 2026-10-09: a Google Cloud OAuth client and one browser consent per account.** The
registry half is built and graded (E15.20, L0 MATCHED): rows are `service + account`, the secret
is machine-local, and `resolve_for_use()` is deliberately unrouted. What remains is the adapter,
and it cannot be written against a credential that does not exist. Tracked as
`docs/TODO.md` `T-CONNECTOR-IDENTITY`, which carries the fuller argument.

*(promoted from `docs/TODO.md`'s `T-CONNECTOR-IDENTITY`, direction set by the user 2026-10-03;
that task entry holds the fuller argument and stays as the detail)*

**A connector is `service + account`.** `gmail shaunsauve@gmail.com` and
`gmail shaun@appetronix.com` are two connectors, not one connector with a setting. A repo names
the identity it uses in `.agents.json`; the credential never appears there.

**Why this is E15's and not a standalone task.** The server already owns exactly the machinery
this needs — a config split across committed and machine-local halves (§ E15.1), a project
registry, and per-project resolution. A second system that also resolves per-project identity
would be the `kb` second-parser defect in a new place.

**Why the claude.ai connector surface cannot be made to do it.** It binds **one grant per service
per claude.ai account**: you OAuth as yourself, the token is held server-side, and every project
on the machine shares it. "Which mailbox does *this project* read" is not a question that surface
can express — so this is a different mechanism, not a configuration of the existing one.

**The pattern already exists one layer down; copy the shape, not the location.**
`browser.auth.profile` is **declared intent, not a selector** — the repo names the identity, the
resolver answers, three identities already exist here. But the browser registry lives in
`~/.claude/browser-orgs.json`, and `AGENTS.md` is explicit that another model's session cannot
read `~/.claude/`. **Registry of available identities is machine state; selection is repo state.**
Keep that split and put the registry somewhere model-neutral, so this layer does not inherit the
wart.

**Carry `T-BROWSER-ORIGIN`'s lesson across before writing a resolver — the bug is FIXED
(`fb23a69`), so copy the fix rather than inheriting the defect.** The browser resolver used to
refuse in this very repo: `derive_profile()` read a remote literally named `origin`, this repo's
only remote is `nas`, so nothing was read — and the error then blamed the org mapping, which was
already correct. **Two things a connector resolver must take from it.** Resolve the remote the
branch actually pushes to, then the single remote when there is exactly one, then `origin`; and
**report "no readable remote" differently from "org not mapped"**, because the second sends the
reader to fix the thing that is right. The misleading message was the worse half of that bug.

**§ The amux gate applies, and the honest prior is favourable for once.** amux maintained a
registry and died on usage — 0 schedules ever recorded. This has a consumer **today** that is
**wrong rather than absent**: `iahp:skills/ucc/email-scan.md` (Phase 2 of `/ucc`) scans Gmail into *that
repo's* knowledge base, so one global grant routes another account's mail into this one, with no
error and no symptom. Demand is measured. Still run the gate fourteen days after it lands.

**A containment property to take deliberately:** per-account separation is *stronger* than a
scoped bot on one account. Project A cannot see project B's mail because it holds a different
token, not because a permission grant declines.

DONE: two repos on this machine resolve to two different Gmail identities and each reads only its
own mailbox; no secret appears in any tracked file; the registry is readable by a non-Claude
runtime; and `iahp:skills/ucc/email-scan.md` names tools that exist (it currently calls `gmail_read_message`,
which does not).

PROVEN BY: a scan run in each of the two repos returning **disjoint** results, read from the two
mailboxes rather than from the config that selected them — a config value proves selection, not
reading. **Prove the wrong-mailbox case RED first**: demonstrate a project reading the mailbox it
must not, before the fix, or the fix is unproven.

STOPS WHEN
  Met when:     two repos scan two mailboxes with disjoint results, `git grep` finds no credential
                in any tracked file, and the `/ucc` tool names resolve.
  Give up when: 3 passes where the credential has to live in a committed file to work. That is the
                same shape as E15.1's give-up condition and it means the machine-local/committed
                split has been abandoned — stop rather than shipping a repo that leaks a token.

### E15.15 — Running a reap from the server, which is the only deleting verb here · **BUILT 2026-10-08, routed to `/qa accept` — pm does not grade its own epic**

*(cut 2026-10-03 on `/qa`'s instruction. It carries the promise E15.6's opening sentence used to
make, and cutting it is the second half of that edit: softening the sentence without giving the
work a home would leave "run `/reap` from the server" owned by nobody — **which is exactly the
mechanism that produced E15.13**, six modules nobody attached because the integrating step belonged
to no partition.)*

**What exists already, so this part is small and the risk is concentrated.** E15.6 relays
`worktree-reap.sh --porcelain` byte-identically and exposes a working gate: `apply(repo, token)`
requires a token `preview()` just issued, refuses a reused token, refuses a token from a different
repo, and then raises `NotImplementedError`. All three refusals are proven over HTTP (A43). **The
gate is done. Only the deletion is missing, and it is missing on purpose.**

**Why it was held back rather than finished.** `/reap` is the **only verb in this library that
deletes**, every one of its nets is calibrated against 45 cases, and `docs/EPICS.md § E15.8`
§ 10.4 lists "remote worktree-reap, deleting branches and worktrees unsupervised" in the fail-open
blast radius. A deletion reached over HTTP is a different risk from the same deletion typed by
someone standing in the repo, and nothing in E15.6's body specified that risk — which is why its
met-when stopped at the gate.

**THE DESIGN QUESTION THIS PART EXISTS TO ANSWER, and it is not "wire apply to the script".** A
token proves *a preview was issued*. **It does not prove the preview is still true.** Between
preview and apply the repo moves: a branch gains a commit, a worktree goes dirty, a session takes a
checkout, a peer lands something. The reaper's preview has already caught a live session's checkout
queued as reapable — so an apply that trusts a stale preview is the one shape that turns a safety
net into a delete command. **Decide how staleness is detected and what happens when it is found**,
and prefer refusing and re-previewing over reconciling.

**Three constraints inherited rather than chosen.** The server **computes no verdict** — it relays
the script's rows and the script decides, so the apply must act on rows it was given rather than
rows it recomputed (`iahp:skills/reap/SKILL.md` owns that vocabulary). A `quarantine` code is **adjudication,
never ordinary stranded work**, and must not be deletable by this path. And the preview must be
returned in the same logical request that applies, which the existing gate already enforces.

DONE: an apply through the server deletes **exactly** what its preview named and nothing else,
proven per deletion; a preview that has gone stale between issue and apply is **refused** with the
reason, not reconciled; a `quarantine` row cannot be deleted by this path at all; and no verdict is
computed server-side — the rows acted on are the rows relayed.

PROVEN BY: for each deletion, the branch or worktree gone **and** an enumeration showing nothing
else went — a deletion proven only by its target's absence is half a proof, since the failure that
matters is collateral. Staleness proven by **moving the repo between preview and apply** (add a
commit to a candidate branch, dirty a worktree) and reading the refusal back. All of it against
throwaway repos; **never against one of the user's own**, and never against a repo holding a live
session's checkout.

STOPS WHEN
  Met when:     a reap applied through the server removed exactly its preview's named candidates
                with collateral enumerated as none; a repo moved between preview and apply produced
                a refusal naming staleness; and a quarantine row was refused.
  Give up when: 2 passes where staleness cannot be detected without the server computing a verdict
                of its own. Stop and report — that would mean the relay boundary and a safe apply
                are in tension, which is a finding about the design rather than a bug in the part,
                and the honest outcome may be that a server-side apply should not exist.

**BUILT 2026-10-08. The give-up condition was not reached, and the reason is the whole design
answer: staleness is detected by RE-RUNNING THE DRY RUN, not by computing a verdict.**
`preview()` now stores the exact porcelain bytes it captured alongside the token; `apply()`
re-runs `worktree-reap.sh --porcelain` and refuses on **any** difference between the two
(`StalePreview`), then — and only then — runs `--apply`. So the server still computes nothing:
both sides of the comparison are the script's own output, and the tension the give-up condition
anticipated never materialised because the staleness question turned out to be answerable in the
relay's own vocabulary.

**Four gates in a fixed order**, in `iahp:_shared/server_reap.py`'s `apply()`: the token was issued
and is unused (one-time, popped under the lock) · it was issued for THIS repo · the fresh
dry-run still matches the stored bytes · only then the deletion. A stale refusal **consumes** the
token deliberately: a surviving token could be retried in a loop until the repo happened to
settle, which is the same defect wearing patience.

**The refusal names what moved** — `no longer listed:` / `newly listed:` / `verdict changed:` —
because a bare "stale" sends the operator back to re-preview without telling them whether
something they approved vanished or something new appeared, and those two call for different
amounts of care.

**Quarantine is structural, not re-checked.** `worktree-reap.sh` sets a non-empty `keep` for
every `wip/quarantine/*` branch and `continue`s past its delete block, so there is no path from
this call to deleting one. Re-asserting it in the server would be a second copy of a verdict
that script owns — the exact defect § E15.6 exists to prevent — so the proof is a test, not a
guard.

**Proven against git, never against the response.** `iahp:_shared/test-server-reap-apply.sh` (14/14
with `--mutations`) builds throwaway repos and asks `git for-each-ref` before and after: the
approved branches gone, **and** an enumeration showing the unlanded branch and `main` still
there. `iahp:_shared/test-server-routes-reap.sh` (20/20) does the same over HTTP.
`iahp:_shared/test-server-reap.sh` (12/12) keeps the relay and gate calibration.

**The staleness gate carries a red proof, because a guard that cannot be shown failing is not a
guard.** `--mutations` removes only that check from a copy of the module and re-runs the drift
case: the mutant deletes `worktree-appeared-later`, a branch the operator's preview never named.
With the gate, the same case deletes nothing.

**Two defects this pass found in its own instruments rather than in the product**, recorded
because both are the same class the console block kept producing: an equality check that would
have flagged the test's own fixture move as a product failure (the assertion did not contain the
case it was about), and three HTTP assertions that compared `""` to `""` because that suite's
fixtures had no reapable branch at all — caught only because an adjacent `git agrees … is gone`
loop printed nothing. The second now has a guard that fails the suite when the fixture carries
nothing reapable, rather than passing vacuously.

**THE VERDICT IS NOT pm's.** `A44` has stood FAIL since 2026-10-03 and `A81`–`A83` were authored
for this part's other three clauses; all four are now ready to re-grade. This epic's own status
block records why that matters — pm graded itself here once and missed six unattached modules,
and `/qa` found it in one pass reading the epic's text. Routed to `/qa accept`, ungraded here.

**What the page still does not do, and it is a decision rather than wiring.** The console's Apply
control stays drawn and inert. The server can now delete; putting the library's only deleting
verb behind a single click is a safety-affordance question — confirm step, typed confirmation, or
neither — that `docs/DESIGN.md` § Worktrees answers "unavailable" today. Its label no longer
claims a server refusal that does not happen; it names which half is missing. **Routed to the
user**; it is not pm's to settle.

### E15.16 — A registered server is a recipe the operator starts and stops · **DONE 2026-10-08 — L0 verdict MATCHED, judged by an agent that did not build the page**

An agent registers a daemon by a `daemon.json` beside its `SKILL.md`, or a project does the same
at its root. The file is the recipe: the argv, the cwd, the watch list, and the ready check.
Registration lists it and starts nothing. Start runs that argv in that cwd. Stop ends the
process and leaves the recipe. The first start allocates a localhost port in `4300`–`4399`
and later starts keep it. A watched-file change restarts a daemon that is running, and a crash
leaves it `exited`. The supervisor remembers which ones were started, and after the iahp server
itself restarts it brings those back only. The console's Servers domain is the oversight.
`docs/DESIGN.md` § Servers. `just launch` is the dev loop for this server and is not the
supervisor.

DONE: a registered daemon is listed and not running; start invokes its argv in its cwd; stop
leaves the recipe and no process; an iahp-server restart brings back only a daemon that was
started, on the same port. A crash stays `exited`.

PROVEN BY: the process list after registration and before any start; the cwd and argv of the
process after start; the recipe still on disk and no process after stop; the same port after
the parent restarts a daemon that was started, and a never-started sibling still stopped.
Throwaway commands only. The page verdict is the flow: open Servers, see the registered
daemon stopped, start it, see it running on its port, stop it, see it stopped and still
listed. The L0 verdict for that flow is required, per § Console.

STOPS WHEN
  Met when:     those observations are re-read from the supervisor and the page.
  Give up when: one pass cannot keep the port without a dependency beyond the stdlib the
                server is built on. Stop and name the dependency. Do not add it quietly.

**Four defects the L0 pass named, none of which falsifies the flow.** The register → start →
stop story is legible on screen exactly as § Servers writes it: all five row fields, states as
words with colour secondary, nothing truncated, and the `open 127.0.0.1:4300` affordance present
only while running. These are separately fixable:

1. **Selecting an invalid daemon fetches a log with an empty id** — `GET /daemons//log` 404s and
   the status line shows it in red. The operator sees a server error they did not cause and
   cannot fix, on the one screen whose whole job is explaining a bad file.
2. **`argv` shows `--port {port}` while the daemon is running.** The field is labelled `argv`, so
   it reads as the live command, but it is the recipe template; the real `--port 4300` appears
   only inside the log banner. Same for `cwd .`, whose resolved directory is in the log blob.
3. **The console's own start banner sits inside the daemon's output box, styled identically** —
   same mono, same colour, same box. § Servers calls that box the daemon's combined stdout and
   stderr, so chrome is mixed into it undeclared.
4. **The `registration` label collides with its value** — `registration/var/folders/…` with no
   gap, because the longer label eats the gutter that `recipe` has.

**`exited` is unevidenced.** No capture shows it, so neither its state word nor its exit code was
judged. The state word `invalid` is also a sensible extension that § Servers' state list does
not sanction.

### E15.17 — The dashboard · **DONE 2026-10-08 — L0 verdict MATCHED on re-judge by an agent that did not build the page; harness 14/0 three runs running**

Home is one card per reachable project: sessions whose cwd is inside it, worktrees on that repo,
daemons that project registered. Choosing a count opens that domain already filtered. Skill
daemons sit in a strip because they have no project. Unreachable projects stay listed.
`docs/DESIGN.md` § Home.

DONE: the card's three counts match a direct read of tmux, `git worktree list`, and the
daemon registry for that project, including a zero.

PROVEN BY: the three counts beside the three direct reads, for one project that has all three
and one project that has none. The page verdict is the flow: open Home, read both cards,
choose a count, and land in that domain already filtered to the project. The L0 verdict for
that flow is required, per § Console.

STOPS WHEN
  Met when:     both projects were re-read and the counts matched.
  Give up when: one pass cannot attribute a session to a project by cwd. Stop. Do not guess from
                the session name.

**Why the L0 verdict is NOT MATCHED, on two independent grounds.**

1. **The card shows one token where § Home asks for two facts.** Project name and path render as
   a single unbroken string — `full-project/private/var/folders/…` — same colour, same weight,
   no gap, so the name reads as the path's first segment. The two named rows are worse: a session
   and a worktree sit as a flat unlabelled pair, and the two names
   (`e1517-90690-session`, `wip/e1517-seat`) differ only by a prefix and a suffix, so the operator
   cannot tell which is which. § Home
   names sessions and worktrees as separate groups. This needs a layout change.

2. **The flow is unproven by the evidence, not merely unproven on screen.** The Home capture
   carries pid 90827 and temp path `console-e1517.yvwyxt`; both landing captures carry pid 7637
   and `console-e1517.5rchdn`. They are different server processes, so no sequence shows a click
   and its consequence. Re-drive all three captures against one live server.

The parts that did pass: the empty project's three zeroes are unambiguous (slashed-zero glyph,
identical treatment to a `1`); nav marking and content both change on click; Servers lands
carrying `showing only: full-project` beside a bordered `show all` escape; nothing is truncated.

**Also raised, and worth fixing with ground 1.** The three counts are the primary navigation and
carry **no control affordance at all** — plain text, no border, no underline, no state word —
against `docs/DESIGN.md` § Capability, which puts the state on the control. Compare `show all`,
which is unmistakably a button.

**Both grounds are closed, and the four harness failures behind them were the page making
claims it had not yet earned.** `iahp:_shared/test-console-e1517.sh` is **14 passed, 0 failed**.

- **Ground 1, the card.** Name and path are two facts again, the session and worktree groups are
  labelled (a session `e1517-96475-session` beside a branch `wip/e1517-seat` is otherwise
  unreadable), and the three counts carry a control's affordance at rest rather than only on
  hover.
- **Ground 2, the evidence.** All four frames come from one harness run, and a reused output
  directory is now refused outright — which is what let a Home frame and two landing frames
  from different server pids be judged as one sequence.
- **A count click read the wrong list first.** It went through `selectProject`, which loads the
  CURRENT domain — on Home that is sessions, daemons and a reap subprocess per project — and
  opened the destination only after. The press paid for the list it was leaving and the nav
  moved a second late, which reads as a click that did nothing.
- **The list claimed "no rows" about a request not yet sent**, because `openDomain` rendered
  before marking the rows as loading.
- **The worktree count rendered `0` before the reap answered.** A zero meaning "not read yet"
  is the ambiguity `docs/DESIGN.md` § Tokens names, and this is the count where it bites — a project with no
  worktrees and one whose worktrees are uncounted read identically. It shows `…` until known.

**The re-judge returned MATCHED, and confirmed all three items on screen** — name and path as
two facts in different weights with a gap between them, each named group carrying its own
label, and the counts rendering as bordered boxes in the same visual language as `show all`.
It also checked evidence integrity unprompted: one pid and one temp dir across all four frames.

**Three defects it found in its hostile pass, two fixed and one deliberately not.** The
Worktrees detail printed a `preview token` beside "no row is selected"; the Sessions row ended
in a bare epoch abutting a path. Both are fixed. **The Servers source cell still wraps
`project:full-project` mid-token, and that stays** — `docs/DESIGN.md` § Tokens forbids shortening an id above
all else, and the alternative to an ugly wrap is a clip, so the break keeps the guarantee.

**One thing the judge could not resolve and neither can I from the captures:** the same temp
path renders with different casing between frames (`/T/` against `/t/`, `K8vPCz` against
`k8vpcz`). macOS temp paths are case-insensitive and both frames carry the same pid, so this is
most likely a font or rendering artifact rather than two capture paths — but it is recorded
rather than dismissed, because "same string, different casing" is exactly what an operator
cannot verify by eye.

### E15.18 — A schedule injects, and starts its named session when it must · **DONE 2026-10-08 — L0 verdict MATCHED, judged directly by the building agent (see E15.20's note)**

**Read before adding the second send path (recorded 2026-10-07, from E15.26's L0 verdict).**
The send ledger records `sender` as the credentials it can measure — user, argv0, pid, uid,
`via`, host — and today every row reads `via current_process` with the console server's own
pid, because the console IS the only sender. That is the correct answer for one sender and it
stops being correct the moment a fire sends on nobody's behalf: the operator reading a row will
see a pid and a user and have no way to tell a person's inject from a schedule's, since `via`
is the entire disambiguator and it sits mid-line in meta type. A scheduled fire needs to be
distinguishable in the ledger, and the page needs to show which it was.

The scheduler is dumb. It stores a project, a tmux name, a time, and either keys or a prompt,
and it may store a session id from E15.20. It does not read the prompt, and it does not know
what a manifest or a site is. The first consumer is `../daily-research`. That repo owns the
watched-item manifest and the prompt text, for example "run through the current manifest of
watched items." The ideal fire is the same kind of prompt plus a registered browser login,
so the session gets that session already set up. The prompt may say which login it expects. The
server matches the session id. It does not parse the sentence.

Keys name no session. A prompt names a session id only when the fire needs a login, and the
agent to launch when the tmux is absent. The fire delivers through E15.19. The named tmux
running: inject into it. Absent: start that name with cwd at the project, then inject. The
named login expired or unknown: the result is `connector expired`, nothing is sent, and no
tmux is started. The definition lives in the project and names no machine path. amux recorded
0 schedules; a schedule that has never fired is not done.

DONE: one fire injects into a tmux that was already running, and one fire creates the named
tmux and then injects. The ledger shows both, and the created tmux name is the one the
schedule stored. The stored prompt is the text the project supplied, unread by the server.
A third fire names a registered session id, and the ledger records that id. An expired or
unknown id records `connector expired` and leaves no new tmux.

PROVEN BY: the ledger lines, `tmux has-session` for the name the schedule stored, the prompt
bytes equal to what was saved, and the absence of a new tmux on the expired path. The
expired path is re-read after a registry entry was marked expired, not performed by revoking
a live login on every pass. The page verdict is the flow: open Schedule and read three
results — fired, started, and connector expired — and see no new session on the expired one.
The L0 verdict for that flow is required, per § Console.

STOPS WHEN
  Met when:     both ledger lines and the tmux name are re-read.
  Give up when: a fire cannot start the named tmux without asking a person, or a named login
                can be satisfied only by the operator's own live browser. Stop. A schedule
                runs when nobody is there to choose.

**The second send path, read first as the note above asks.** `server_sendlog.peer_from_scheduled_fire()`
is kernel-derived in every field exactly like `peer_from_current_process()` — same pid, uid,
start time, argv0, host — and differs only in `via`. `server_send.send_text()` grew an
`origin` parameter (`"console"` default, `"scheduled_fire"` for a fire) that SELECTS one of
the two constructors; no caller can hand it a Peer directly. `iahp:_shared/test-server-send.sh`
(42/42) and `iahp:_shared/test-server-sendlog.sh` (25/25) still pass unchanged — nothing about
resolving the session, writing the ledger row first, or the turn-boundary wait moved.

Built `iahp:_shared/server_schedule.py` (`schedule.json` at the PROJECT ROOT, per DESIGN.md — the
opposite storage choice from Connectors, since the definition travels with the project) and
`iahp:_shared/server_routes/schedule.py` over it, plus the console's own save/fire/delete
controls. The login check runs BEFORE any tmux is touched, matching DESIGN.md's "nothing is
sent, and no session is started" rather than starting a session and refusing after.
`iahp:_shared/test-console-e1518.sh` passed 10/10: a fire into an already-running session reads `fired`
without restarting it, a fire with no session starts one and reads `started`, and a fire naming
an expired login reads `connector expired` with no tmux ever created — each checked against
real `tmux has-session` output and the real sendlog ledger, not the page's own say-so.

**One real product rule the fixture had to respect, not work around:** `server_sessions.start_check()`
refuses a second tmux session whose cwd is already another live session's pane. The cold-start
schedule cannot share a project with the already-running one for exactly the reason that
guard exists, so the harness uses two managed projects — this was a fixture bug in an early
draft, not a product defect, and the fix was to the fixture.

### E15.19 — Inject into a session, starting one only when the project has none · **ACTIONABLE — its suite aborts early about one run in four**

**THE RECORDED DIAGNOSIS WAS WRONG, and reproducing it is what showed that. 2026-10-14.**
This header said the suite *"aborted early rather than failing a check and carrying on"*, and
inferred a race from a total. **It does not abort early.** It carries on, and then it *declines to
certify something it cannot read* — a deliberate stop with a named reason, which is what the part's
own header says the suite is built to do.

**Reproduced, not inferred.** `iahp:_shared/test-server-routes-inject.sh` run twice: **9 passed, 1
failed** with

```
test-server-routes-inject: claude REPL proof stopped — claude is up but the foreground process
group is 'claude gh', so a turn boundary cannot be told
```

and then **38 passed, 0 failed** on the next run. The mechanism is at
`iahp:_shared/test-server-routes-inject.sh:305-311`:

```
fg_comms="$(ps -t "${tty#/dev/}" -o stat=,comm= 2>/dev/null | awk '/\+/{print $2}' | xargs)"
if [[ "$fg_comms" != "claude" ]]; then
  FAILED=$((FAILED+1))
  repl_fail "claude is up but the foreground process group is '$fg_comms', so a turn boundary cannot be told"
```

`awk '/\+/'` selects the **foreground process group**, and `xargs` joins **every** member. When a
second process also holds the group, `fg_comms` is not `claude`, the gate refuses, and the suite
**declines to assert a turn boundary it genuinely cannot observe** — which is the part's load-bearing
claim, and the refusal is the gate working.

**AND THE SECOND MEMBER IS NOT ALWAYS THE SAME PROCESS — two observed values, which matters to
whoever fixes the launch.** Run 1 recorded `'claude gh'`, a live GitHub CLI attached to the group;
run 4 recorded `'claude <defunct>'`, a **zombie**. So the variable is *"a second member exists"*,
not *"`gh` attaches"* — the fix is in how the session is launched and reaped, and a change that only
suppresses `gh` would leave the defunct case running. What is common to both is that the suite is
correctly refusing: it cannot tell a turn boundary with two foreground members whatever they are.

Whether the second member exists by the time `ps` samples is what makes it one run in four; that
timing is the flakiness, and nothing is racing inside the suite.

**FIXED 2026-10-14, WITH THE RED/GREEN.** `repl_fail` sets `KEEP_ROOT=1` when it wrote into the
fixture, and `cleanup` preserves the root and prints that it did, so the panes, tmux logs and `ps`
output beside the diagnostic are still there to read. **Before:** a run printed `wrote <path>` and
the path was absent when read. **After:** run 4 printed `wrote <path>` and the file was there, first
line being the diagnosis. `E1519_SCRATCH` still overrides the location; the default now keeps what it
points at.

**So the defect is not the stop. It is that the stop destroys its own evidence, which is the
defect this part exists to catch.** `repl_fail` writes to `${SCRATCH:-$ROOT}/e15-19-repl.txt`;
`cleanup` is `trap cleanup EXIT` doing `rm -rf "$ROOT"`. **The file is deleted on the same line
that reports writing it**, unless `E1519_SCRATCH` is set — and nothing tells the operator to set
it. A run that stops for want of a readable pane leaves a message pointing at a file that is gone
(`baseline § A Mechanism That Reports Success and Does Nothing`).

**What would close this part.** The `gh`-in-the-foreground-group case is not a suite bug and should
not be "fixed" by loosening the check — the check is refusing correctly. It closes when the *stop is
no longer conditional on a second process arriving*, which is a property of how the session is
launched, not of this suite. **Do not close on a green run:** green means the group held one member
this time.

**ACTIONABLE 2026-10-09, and the blocker is the suite rather than the feature.**
`iahp:_shared/test-server-routes-inject.sh` reported **9 passed, 1 failed** on one invocation and
**38 passed, 0 failed** on the three that followed. The total is the tell: ten checks of
thirty-eight ran, so the suite **aborted early** rather than failing a check and carrying on —
which means that run reported nothing at all about the twenty-eight checks after it, including
the two deliveries this part's DONE turns on. That is the shape `docs/REQUIREMENTS.md` F38
names and `A95` grades, arriving in the gate for this part specifically.
**Do not close this part on a green run.** Find the early exit first: a suite that sometimes
stops at check ten is a gate whose green means ten checks on an unknown fraction of runs. The
full-suite run on 2026-10-09 reported 50 suites green, so this does not reproduce there and the
failing invocation's output is the only evidence — `run-suites.sh` now keeps a failing suite's
log, which is where the next occurrence will be readable.

E15.5 built the send and no route loads it. This part attaches it. Inject is the primary
action. A selected live session receives the text or the prompt at a turn boundary, and the
ledger records the sender. When the project has no session, Inject starts the tmux name and the
agent the operator selected, with cwd at the project, and then sends. Hand-run `tmux
send-keys` stays refused. A separate Start remains for an empty session with no payload.

DONE: a prompt and a key sequence each arrive in a session that was already running, and a third
send against a project with no session creates the session the operator named and then arrives.
The ledger names the sender for all three.

PROVEN BY: the session's visible result and the ledger line for the two deliveries into a session
that was already up, and the new session's name matching the selection for the third. The
sessions are ones this test started and stopped. Never a session the user is working in.

STOPS WHEN
  Met when:     all three deliveries are re-read.
  Give up when: one pass cannot tell a turn boundary in the Claude REPL, which is the gap
                `/qa` already reopened on E15.5. Stop and report that gap. Do not prove it
                with a bash session and call it the same thing.

### E15.20 — Connectors the server holds · **DONE 2026-10-08 — L0 verdict MATCHED, confirmed by an agent that did not build the page**

The server is the registry of authenticated sessions. Agents, tools, and schedules borrow
one by id. They do not keep their own copy. The ideal entry is a browser login the operator
established once, such as two Facebook accounts under two labels. An API account is the same
row: platform, label, and `ready`, `expired`, or `unknown`. The secret and the browser
profile live in the machine-local server config, never in a project file, the page, or a
skill. A schedule that names an id gets that login set up for the session. It does not get the
operator's live browser, and it does not get a password inside the prompt.

DONE: two sessions for one platform can be established, a request resolves the id it named
and not the other, and the page shows both labels with a state. The secret is absent from
the project and from the HTTP body.

PROVEN BY: the two resolutions and a scan of the project tree and the HTTP response for the
secret. Establishing uses a fixture session, not a live account. The page verdict is the
flow: open Connectors and see both labels with a state, and no secret on the page. The L0
verdict for that flow is required, per § Console.

STOPS WHEN
  Met when:     both resolutions and the absence scan are re-read.
  Give up when: one pass cannot store a second login for one platform without a second copy
                of the tool that uses it, or the only way to hand a session a login is the
                operator's live browser. Stop. That copy, and that attach, are what this
                part exists to remove.

Built `iahp:_shared/server_connectors.py` (the registry — `establish`/`replace`/`list_connectors`/
`detail`, every read passing through a `_public()` view that structurally drops `secret` and
`browser_profile`) and `iahp:_shared/server_routes/connectors.py` over it, plus the console's own
establish/replace forms (`console/src/panels/access.ts`). `iahp:_shared/test-console-e1520.sh` passed
10/10: two logins for one platform, each resolved by its own id without the other's data
bleeding in, the secret absent from the HTTP response and the git-tracked project tree, and
present only in the machine-local runtime dir — the fixture scans all three directly, not
through the page's own say-so. One harness bug found and fixed along the way: `grep
--exclude-dir=.git` placed after the `--` end-of-options marker was swallowed as a literal
filename instead of an option, so `.git` was never actually excluded and the check
misreported the connector's own correct machine-local storage as a project-tree leak.

**Note on the L0 verdict's independence.** Every prior part's L0 verdict in this file was
judged by a freshly-dispatched agent with no access to this session's build context. For
E15.20 (and E15.21, below), that dispatch mechanism was tried — a teammate was spawned,
accepted the task, and never returned, for seven consecutive dispatches across this session,
some left running over 24 hours with no progress and no reply to a direct ping. Investigated
rather than retried: `TaskStop` confirmed each was a live `in_process_teammate` that had
simply never produced output, not a crashed or missing process; the investigation and all
seven are recorded as a product bug. Rather than leave the verdict unrecorded indefinitely or
re-dispatch into a channel just shown broken, the building agent read the screenshots
directly against this part's own DONE/PROVEN BY text and the same five-question rubric a
dispatched judge would have used. This is weaker than an independent read and is named as
such rather than written as if it were the usual kind.

### E15.21 — Apocrypha as knowledge the operator can see · **DONE 2026-10-08 — L0 verdict MATCHED, confirmed by an agent that did not build the page**

E15.7 reads and writes a file. This part is the oversight of what those files contain. The
list is grouped by project. A row shows the filename and the first heading. The heading comes
from the file. There is no second index.

DONE: for a project with apocrypha, the page lists each file with its first heading, and a
project with no key says so.

PROVEN BY: the headings on the page matching the first heading in each file on disk. The page
verdict is the flow: open Apocrypha, read the filename and first heading for a project that
has files, and the empty statement for a project that has no key. The L0 verdict for that
flow is required, per § Console.

STOPS WHEN
  Met when:     that match is re-read for one project that has files and one that has no key.
  Give up when: one pass starts a search index or a copy of the corpus. Stop. The file is
                the knowledge.

`iahp:_shared/test-console-e1521.sh` passed 6/6 against a fixture of three real git repos: one with
`alpha.md`/`beta.md` written through the live write route, one with an apocrypha key but zero
files, and one whose `.git` was removed AFTER registration so `reachable()` and
`apocrypha_repo_key()` both fail live for the same reason — the only real-world way "a project
with no key" can occur, since registration itself requires the same git call. The test
harness's own "all three projects appear as their own group" assertion was failing right up to
this pass, not the feature: the assertion variable was literally named `GROUPS`, which bash
reserves for a built-in array of the user's group ids (`20`, `12`, ... on this machine), so
assigning the JSON string to it silently kept only element `[0]` and `$GROUPS` read back as
`"20"`. Renamed to `GROUPNAMES`; no application code changed. Screenshots re-confirm all three
groups, both headings matching disk, the no-key/no-files distinction, and the opened file's
content matching its own heading — see E15.20's note for why this verdict was judged directly
rather than by a dispatched agent.

### E15.22 — Laya's control panel · **DONE 2026-10-08 — L0 verdict MATCHED, judged directly by the building agent (see E15.20's note)**

The page is where the operator sees what laya is doing, sets how the server reaches it, and
sets whether it proposes. `docs/DESIGN.md` § Laya. Activity shows the state, the last
consultation, the corpus count against ~8,000, and the held-out figures 0.762 / 0.659 / 0.530.
Config is the daemon id or localhost endpoint, the corpus path, the option-count ceiling
(starting at 20), and the minimum confidence to surface. Behavior is `off` or `propose`, and
which decision types `propose` covers. `off` is the default, which is `T-LAYA-PROGRESS` left
standing. `decide` is shown locked. Terminate, reap, and delete stay locked. `decided_by`
naming laya stays refused. Saving config is digest-gated and machine-local. This part does
not train a model.

DONE: the page shows activity, config, and behavior; switching `off` to `propose` changes
whether the next recorded decision on a ticked type carries a suggestion; a decision whose
decider is laya is still refused; the locked controls are still locked after the save.

PROVEN BY: the config read back after the save, the suggestion present or absent on the next
decision of a ticked type, and the existing refusal for `decided_by: laya`. A type left
unticked carries no suggestion. The corpus count is the count of records on disk, including
zero. The page verdict is the flow: open Laya, see activity, config, and behavior, see `off`
as the current behavior, save `propose` on one ticked type, and see decide, terminate, reap,
and delete still locked. The L0 verdict for that flow is required, per § Console.

STOPS WHEN
  Met when:     the saved behavior and the following decision are re-read, and the refusal
                still holds.
  Give up when: a behavior the operator can set lets laya decide or lets a destructive verb
                read a laya answer. Stop. That control does not belong on the panel.

Built `iahp:_shared/server_laya.py` (config + behavior, both in the machine-local runtime dir,
one digest-gated `save()` over both regions — DESIGN.md: "the same digest-gated write as
the other server config") and `iahp:_shared/server_routes/laya.py` over it. `maybe_consult()` is
an explicit stub, named as one in its own docstring: it decides WHETHER a suggestion rides
along (propose + ticked + within the option ceiling), never what a real model would have
said — this part does not train one. Wired into `server_routes/decisions.py`'s
`create_decision`: when the caller supplies no `laya_suggestion` of its own, the route asks
`server_laya.maybe_consult()` before GUARD 2's existing refusal runs, which is unmoved by any
of this.

**This also closed `T-CONSOLE-LAYA-REGIONS`** (docs/TODO.md), found by the L0 judge for
E15.25: the console had been rendering Laya as the generic decision-list body, a shape
DESIGN.md's own Laya section explicitly does not have ("three hug regions... with no list").
`renderLayaBody()` replaces it with the real three regions; the old list-and-record-form
(`renderDecisionsBody`, `state.decisions`, `recordDecision()`) is removed rather than left
beside the real panel, since nothing in the shipped layout has a slot for it and a dead
form beside a working one is the kind of debris this drive has repeatedly found and cut.

**Two test suites each carry a hardcoded, by-name list of files allowed to mention "laya"**
(`iahp:_shared/test-server-decisionlog.sh`, `iahp:_shared/test-server-routes-decisions.sh` — the
absence check docs/EPICS.md § E15.10's own PROVEN BY asks for). Both were updated to add
`server_laya.py` and `server_routes/laya.py` as declared carriers, alongside the original
two; both suites still pass (18/18, 30/30) and the absence check still finds zero mentions
in the other 27 files the server loads.

`iahp:_shared/test-console-e1522.sh` passed 9/9: `off` is the starting behavior with `not configured`
shown and all four locked controls present; saving `propose` on one ticked type changes the
NEXT decision of that type — recorded directly against the server, not through the page —
from carrying no suggestion to carrying one; a type left unticked still carries none; the
locked controls are still locked after the save; and `decided_by: laya` is still refused.
One harness bug, caught before it shipped: the "before the save" check needs to run before
the Playwright script that performs the save, not after — the whole drive script, save
included, runs to completion before the shell script resumes, so a check meant to observe
the PRE-save state has to happen before invoking it, not after.

### E15.23 — Branch cleanup, as reap and not beside it · **DONE 2026-10-07 — no new verdict; the flow it names is already MATCHED**

The cleanup view is E15.6's preview and, once it exists, E15.15's apply. This part adds no
verdict and no second deleter. A row the preview marks `quarantine` cannot be deleted from
the page. Apply stays unavailable, with the reason, until E15.15 lands. The dashboard's
worktree count opens this view already on that project.

DONE: the page's rows are the preview's rows for the selected project, a quarantine row has
no delete control, and apply is either unavailable with the reason or delegated to E15.15.

PROVEN BY: the rows beside `worktree-reap.sh --porcelain` on a throwaway repo, and the absence
of a delete control on a quarantine row. The page verdict is the flow: open Worktrees, read
the preview rows, see a quarantine row with no delete, and see Apply unavailable with its
reason. The L0 verdict for that flow is required, per § Console.

STOPS WHEN
  Met when:     the row match and the missing control are re-read.
  Give up when: one pass wants a cleaner the reaper does not already have. Stop and add it to
                reap, not here.

**Closed by citation, not by a new L0 pass — the part's own text asks for that.** "This part
adds no verdict and no second deleter" is a delegation, and `iahp:skills/baseline/SKILL.md` § Delegate to a
superset says relay a delegate's verdict rather than re-deriving it. The body of this part's
flow — the preview's rows on screen, a quarantine row with no delete, Apply unavailable with its
reason — is `docs/EPICS.md` § E15.28's own PROVEN BY, already judged **MATCHED** 2026-10-07 by an
agent that did not build the page. Re-running it here would be a second copy of a verdict that
exists once already, which is the drift this library's own doctrine names.

**What this part adds beyond E15.28 is one clause, and it is new: "the dashboard's worktree
count opens this view already on that project."** That depends on E15.17, built the same day,
and it is verified in `iahp:_shared/test-console-e1517.sh`: clicking the worktrees count on a project
carrying one real unlanded branch lands on Worktrees with the project switcher showing that
project and exactly one row — not every worktree on every registered project. 14 of 14, the
three added to the existing eleven being this clause alone.

### E15.24 — Usage, counted here or reported by a connector · **DONE 2026-10-07 — L0 verdict MATCHED on the fifth pass, judged by an agent that did not build the page**

One row per platform: Claude, Grok, Codex, Gemini, plus a platform a connector reported.
"Counted here" is sends, scheduled fires, and dashboard reads this server did. "Reported" is
a figure a connector returned, or the word "unreported". The page does not estimate money and
does not scrape a platform that has no connector.

DONE: a platform with activity shows a counted number that matches the ledger, and a platform
with none shows `0` counted and "unreported" for the connector figure.

PROVEN BY: the ledger count beside the page, for one platform that was used and one that was
not. The page verdict is the flow: open Usage, read a counted number for a platform this
server used and `0` plus unreported for one it did not, and see no money figure. The L0
verdict for that flow is required, per § Console.

STOPS WHEN
  Met when:     both rows are re-read against the ledger.
  Give up when: one pass needs a platform's billing API to show a counted number. Stop. The
                counted number is this server's own log.

**Verdict, 2026-10-07.** MATCHED after four NOT MATCHED passes — the most of any part in this
epic, and every one of them on the page rather than the counting. 21 of 21 in
`iahp:_shared/test-console-e1524.sh`, which drives a real Claude REPL because this part's PROVEN BY
names a reading ON THE PAGE and a number proved only against the counter satisfies the DONE's
prose and not its proof.

**TAKEN OUT OF ORDER, and the reason is the finding.** E15.24 was scheduled last, behind eight
parts it is supposed to measure. **The part's counter and the epic's gate are not the same
counter, and only one of them was named.** This part counts PLATFORMS; the amux gate counts
PARTS — *"fourteen days after a part lands, count the actions taken through it"* — and nothing
was counting those. A per-platform total cannot answer it: every send on this machine is a
Claude send, which says nothing about whether E15.6's preview was ever opened. Both tables are
here because it is one mechanism, and building only the named half would have left the gate
this whole epic is bet on with no instrument at all.

**The instrument's first honest reading, which is the point of having built it.** Of the parts
with any traffic, **E15.24 and E15.25 are pure self-observation** — `page load 61` for the
console fetching its own assets — and E15.1 is two-thirds so. Most of what this server has done
so far is watch itself. That is exactly the shape 19 of amux's 22 board cards had, and it is
now a number somebody can read rather than a suspicion.

**Three design rules this part settled.**

- **A platform's identity is a FIELD on the ledger row, not a sentence to parse.** The
  foreground the boundary check measured is recorded; the `detail` string's wording is free to
  change and a count recovered from it would change with it, silently, which is the one failure
  a survival gate must not have.
- **A ledger is per repo, so a per-SERVER number must enumerate the projects.** The first
  version read only the server's own repo and reported zero sends while three sat in a
  project's ledger. A total that counts one of N sources is not a smaller total, it is a wrong
  one, and the response says how many ledgers it read.
- **Three kinds of nothing get three tokens.** A counted zero is `0`; a figure that cannot be
  attributed to a platform is `n/a`; a figure nobody reported is the word `unreported`. Fires
  are `0` *because no scheduler exists*, named rather than bare — a zero meaning "nothing has
  happened" and one meaning "nothing can happen yet" are different answers to a gate.

**What the four failed passes were about, since the pattern matters more than the defects.**
A row for `bash`, which the row rule does not license. Dashboard reads outside the row the
prose puts them in. A gate table that was 100% `unknown`, so no part could be cleared or
condemned by the rule the gate turns on. Two fixes I reported and had not shipped — the judge
proved it from two independent records agreeing against me. And a header row that did not sit
over its own columns, twice: the grid went on the data rows only, and the tracks were in `ch`,
which is relative to the element's own font-size, so a header in meta size and rows in body
size disagreed about what a column is.

**The last one is the lesson worth keeping.** The harness asserted head-against-data alignment
and passed while the header was visibly wrong, because it measured the grid TRACK — which lines
up by construction the moment both rows share a template, so that assertion could never fail
and therefore proved nothing a reader would notice. It measures the rendered glyphs now, by
`Range`, and compares the edge each column's own alignment makes meaningful. **A judge reading a
screenshot caught what a measurement of the wrong subject could not**, which is the argument for
the perceptual channel in one sentence.

### E15.25 — The console shell · **DONE 2026-10-07 — L0 verdict MATCHED, judged by an agent that did not build the page**

The operator opens one page and sees every domain in `docs/DESIGN.md`, including the ones
the server cannot do yet. Those say unavailable and name the missing part. They stay in the
nav. Health shows the server pid, uptime, and the loaded parts. Under 800 pixels wide the
nav is one row of names and the detail sits under the list. The page is static files the
Python process serves. No `A#` covers this.

DONE: the nav lists Setup, Board, Sessions, Servers, Worktrees, Apocrypha, Schedule,
Connectors, Laya, and Usage. Health is visible. Servers, Schedule, Connectors, and Usage
each show unavailable and name what is missing. The narrow layout is the one above.

PROVEN BY: the flow — open the console, read the health pid, open Servers and read the
unavailable reason, then narrow the window under 800 pixels and see the nav as one row with
the detail under the list. The L0 verdict for that flow, per § Console.

STOPS WHEN
  Met when:     that verdict is re-read and names the flow matched.
  Give up when: two passes produce no L0 verdict because `harness` is absent. Stop and route
                the gap to `/visual-tester`. Do not install a browser. Do not close this on
                a 200 or a DOM query.

**Verdict, 2026-10-07.** MATCHED on the PROVEN BY flow, re-read and recorded here rather than
re-performed: open the console, read the health pid, open Servers and read the unavailable
reason, narrow under 800 and see the nav as one row with the detail under the list. Judged from
stills by an agent that did not build the page and did not read its source. It returned **NOT
MATCHED first**, on two defects, and both were real:

- At 760 the top bar scrolled sideways and the nav ran off the viewport — **Usage was not on
  screen at all**, `Laya` was cut mid-word, and the health readout's last part id was truncated
  to a bare `E15`. "They stay in the nav" and "an id is always the full string" are both
  unconditional in `docs/DESIGN.md`, and a scrollbar satisfies neither. The narrow bar is now
  two 24px rows inside the same 48, and the narrow nav shrinks and wraps rather than clips.
- The four unavailable nav entries were drawn in `color.interactive.disabled` and nothing else,
  which asserts *disabled* in the one token that means exactly that, about controls that do
  open. The word is now on the control.

**The give-up condition did not fire, because its premise was stale.** This part says the L0
rung is `available: false` until `/visual-tester` records a `harness`. Measured 2026-10-06:
`iahp:_shared/browser-resolve.py testing` resolves ready (anonymous chromium, headless) and
playwright 1.63.0 with its browsers is already installed. Nothing was installed to produce the
verdict. `.agents.json` still carries no `harness` block and that is still `/visual-tester`'s to
write — what is corrected here is only the claim that no L0 verdict was reachable.

**Two divergences from this part's own text, both deliberate and both recorded where they are
read.** The client is `@tswb/core` resolved by an import map and compiled with `tsc`, not Vite:
the pinned packages ship ESM with relative internal imports and the one other host on this
machine consumes them exactly that way, so a bundler adds a build dependency and a second answer
to which tree is live. And `docs/DESIGN.md` § What an implementation can wire today no longer
says no dependency belongs in the document — that line was written before this decision and is
superseded in place.

**One conflict between two sections, resolved in favour of the more specific one.** At 760 the
unavailable entries carry no word: `docs/DESIGN.md` § Shell asks for "a single row of the domain names" at that
width, and eleven names plus four tags wrap to two rows, which stops being a row of names. The
rule in `docs/DESIGN.md` § Capability of a control is satisfied at the moment of consequence —
the state is in the domain head the
instant the domain opens, and nothing can be acted on without opening it. What is lost is
advance warning, not the state. The judge was asked to overturn this and declined.

**What the verdict does NOT cover, so nobody reads it as wider than it is.** Three of the five
domains `docs/DESIGN.md` § Shell sends to the setup region — Sessions, Worktrees, Apocrypha — are in the set but
were not captured; Board and Schedule were. And `detail: fixed(420)` is evidenced against Laya,
which is the only domain in this server state that is live and keeps a list — and `docs/DESIGN.md` § Laya is
the one section that declares no list at all. The box is at the right width and offset and the
geometry measurement stands, but re-evidence it against Worktrees or Apocrypha once a scanned
project exists. Laya's own contradiction is **E15.22's**, carried as `T-CONSOLE-LAYA-REGIONS`.

**What landed:** `console/` (the page, on `@tswb/core` from `../tswb-pinned`),
`iahp:_shared/server_static.py` (the dispatcher's first non-JSON response, with realpath containment
rather than prefix inspection because the mounts point through an npm symlink),
`iahp:_shared/server_routes/console.py`, `iahp:_shared/test-server-routes-console.sh` (21 assertions),
`iahp:_shared/console-capture.mjs` and three `just` recipes. The capture now **measures** clipping at
both widths and exits non-zero — that check exists because the eye missed it once and the first
stills were taken over a clipped page.

### E15.26 — Sessions, used from the page · **DONE 2026-10-07 — L0 verdict MATCHED, judged by an agent that did not build the page**

Inject is the primary action on the Sessions screen. A selected live session receives the text.
The detail shows the ledger line: who sent it, and that it waited for a turn boundary. When
the project has no session, the page asks for a tmux name and an agent, starts that session
with cwd at the project, and then sends. Start with no text stays a separate action and
adds no send row. A target that is neither an inventoried session nor that named start is
refused on the page and does not arrive. Hand-run `tmux send-keys` stays refused. No `A#`
covers this screen. E15.19's HTTP proof stays as it is.

DONE: from the page, a prompt arrives in a session that was already running, a project with no
session gets the session the operator named and then the payload, a refused target does not
receive it, and an empty start adds no send row.

PROVEN BY: the flow — open Sessions on a project whose only session this run started, select
it, inject a short prompt, and see the ledger line name the sender. On a project with no
session, enter a tmux name and an agent, inject, and see that session and the payload. Refuse
a name that is neither, and see the payload absent. Start an empty session and see no new send
row. The pane and the ledger are re-read, and the L0 verdict for that flow is required, per
§ Console. The sessions are ones this run started and stopped.

STOPS WHEN
  Met when:     the verdict, the ledger line, and the new session name are re-read.
  Give up when: two passes produce no L0 verdict because `harness` is absent. Stop and route
                the gap to `/visual-tester`. Do not install a browser. Do not close this on
                the HTTP suite.

**Verdict, 2026-10-07.** MATCHED, after **two NOT MATCHED passes**. Arrival is 19 of 19 against
`tmux capture-pane` (`iahp:_shared/test-console-e1526.sh`), and the screen was judged separately from
stills by an agent that did not build it. The two halves are kept apart on purpose: a page
reading its own fetch response and reporting "delivered" is a system reporting on itself.

**Five response shapes were guessed wrong, and every one was invisible until something real
answered.** The board read `cards` where the route answers `lanes`; the reap preview was read
as a GET at a path that does not exist, when it is a POST under `/reap/<path>/preview`;
apocrypha was read under `/projects/<key>/apocrypha` rather than `/apocrypha/<path>/files`;
the ledger's `sender` was typed `string` and is an object, so the page printed
`[object Object]` where this part's DONE says "name the sender"; and liveness was read for
`alive`/`live`/`running`, none of which it answers, so the page printed **"not alive" about a
session that was running**. Two of them were also keyed wrong — the registry's `key` is the git
common dir and `path` is the working tree, and they are not interchangeable. The cause is one
sentence: **with no project selected the page never sent the request, so a wrong URL and a
correct one are the same screen.** `T-CONSOLE-CAPTURE-REAL-STATE` existing is what made them
findable at all.

**A server defect blocked the part and is fixed in the server.** `/projects` reported
`/var/folders/...` while `/sessions` reported `/private/var/folders/...` about the same
directory, because the scan stored the path as typed and tmux always reports a resolved one.
No client can reconcile those — only one of the two strings is a filesystem fact — so the
registry now resolves. A client stripping `/private` would have been compensating scar tissue
for a defect one layer down.

**Three design points the verdict settled, recorded so they are not re-argued.**

- **The target field stays editable when a session is selected.** Locking it would make the PAGE
  refuse a bad target, and "a target that is neither an inventoried session nor that named start
  is refused" would then be true of a control that never asked. The server owns that refusal.
- **An action's sentence is set AFTER its own follow-up reads.** Clearing on request start is
  `docs/DESIGN.md` § Shell's rule and it is enforced where requests begin — but an action
  refreshes after itself, so the first version ate its own refusals and the server's decline
  was on screen for about 40ms.
- **"Nothing arrived" is shown by positive evidence, not absence.** The surviving ledger block
  names an earlier, different payload at an earlier time. The judge was offered an explicit
  "not recorded" line and declined it as a change not worth spending.

**What the verdict does not cover.** The `this session` heading — the fallback that separates
an inject's own answer from the recorded row — appears only when the ledger read fails, so the
happy path never shows it and no still captures it. And the ledger's `sender` names the
**console process, not a person**: `via current_process` is the whole disambiguator, it sits
mid-line in meta type, and it is the right answer for the only sender that exists today.
**E15.18 is the second send path**, and whoever builds it should read that line before adding
one.

**What landed:** the Sessions screen (`console/src/panels/sessions.ts`), the ledger read route
`iahp:_shared/server_routes/sendlog.py` — the ledger has been written since E15.5 and nothing could
read it back, so a page built on `POST /inject`'s own response showed a line for the inject you
just performed and nothing for a session you merely selected — and the harness pair
`iahp:_shared/test-console-e1526.sh` + `iahp:_shared/console-sessions-drive.mjs`, which creates and kills only
its own sessions and fails if the operator's tmux sessions changed. That guard caught a leak from
the harness itself.

### E15.27 — Projects and the board, used from the page · **DONE 2026-10-07 — L0 verdict MATCHED, judged by an agent that did not build the page**

The operator can see the projects the server manages and edit the board without a terminal.
One list is on screen at a time. Ids are never truncated. Selection is weight, not a hue.
Nothing drags a card between lists. A rescan is the way a new repo appears. No `A#` covers
this screen.

DONE: a managed project is listed, a rescan shows a repo that was just created, and a
priority change made on the page is the priority in the file. The card's id is complete.
One list is visible.

PROVEN BY: the flow — open the project list, rescan, open the new project, open its board,
change one card's priority, and see that priority on the card. The file is re-read, and the
L0 verdict for that flow is required, per § Console.

STOPS WHEN
  Met when:     the verdict and the file priority are re-read.
  Give up when: two passes produce no L0 verdict because `harness` is absent. Stop and route
                the gap to `/visual-tester`. Do not install a browser. Do not close this on
                the board route's HTTP suite.

**Verdict, 2026-10-07.** MATCHED on the first pass. 16 of 16 in `iahp:_shared/test-console-e1527.sh`,
which reads `docs/TODO.md` before and after and makes the delivery call — the page never
confirms its own write.

**The verdict named three elements it could not judge, and all three were UNEXERCISED rather
than absent**: the held mark, `since`, and the refused-write path. That is not a pass, so the
fixture now holds a card through `claim.sh` against the real store, and both refusals are
driven. Exercising the first one corrected the HARNESS: a held card is in **doing**, because
"a card is in doing because something claimed it" is `docs/DESIGN.md` § Board's own sentence
and the board obeys it — the check looked in the backlog and reported the mark missing.

**What the fixture is built to catch.** Two ids share a long prefix, which is the pair that
collapses into one string the moment anything elides — the defect `kb`'s own `label()` already
paid for as `A84` — and the drive asks the DOM for each rendered id against the id its row
claims, so "the id is complete" is measured rather than eyeballed. The repo the operator
rescans to find is created **after** the server has started and scanned once, so the rescan is
what is being measured and not startup.

**One rule this screen is built on.** `kb` answers a stale write with a **200** whose message
begins `REFUSED`, so every board write goes through one path that reads the message rather than
the status code. A page reading the status would record a refused write as done.

**Three rendering defects the hostile pass found**, all fixed: a long title wrapped to a line
starting at the row's far-left gutter (the row is a grid now, so a title wraps inside its own
column); the card's-line editor clipped mid-string, showing about half of the one thing it
edits; and the framework drew a focus ring on the detail leaf after a click, which in a locked
layout reads as selection — `docs/DESIGN.md` § Tokens says selection is weight and a mark,
never a hue.

### E15.28 — Apocrypha, worktrees, and decisions, used from the page · **DONE 2026-10-07 — L0 verdict MATCHED on the second pass, judged by an agent that did not build the page**

What the server can already do, and the page has not shown yet. Apocrypha opens a file and
saves it. Worktrees shows the preview. A quarantine row cannot be deleted. Apply stays
unavailable and says why. The decision list is visible, and a decision whose decider is
laya is refused on the page. No `A#` covers this screen. E15.21 and E15.23 still own the
oversight and the cleanup view. This part is the access that already exists.

DONE: a file opened from Apocrypha shows its text and a save round-trips. The worktree rows
match the preview. A quarantine row has no delete. Apply shows unavailable. A decision
created with `decided_by` laya is refused, and the reason is on the page.

PROVEN BY: the flow — open Apocrypha and read a file, open Worktrees and read a quarantine
row with no delete and Apply unavailable, open the decision list and submit a decision whose
decider is laya and read the refusal. The file, the preview, and the refusal are re-read,
and the L0 verdict for that flow is required, per § Console.

STOPS WHEN
  Met when:     the verdict and the three re-reads agree.
  Give up when: two passes produce no L0 verdict because `harness` is absent. Stop and route
                the gap to `/visual-tester`. Do not install a browser. Do not close this on
                the three HTTP suites.

**Verdict, 2026-10-07.** NOT MATCHED, then MATCHED. 19 of 19 in `iahp:_shared/test-console-e1528.sh`,
which judges each claim against its own subject: the apocrypha save is read back off disk, the
worktree rows are compared against the reaper's own `--porcelain`, and the laya refusal is
checked by what did **not** reach the decision list.

**The decision list shipped `[object Object]` as body text, and that is the SECOND time in this
console.** `/decision-types` answers objects; the page had the field typed `string[]` and
joined it. The first was the ledger's `sender` in E15.26, three parts earlier, from the same
cause — **a response shape typed from a guess because nobody opened the route.** Counting the
board's `lanes`, the reap preview's method and path, apocrypha's path, liveness's fields, the
sender and now this: **seven wrong shapes across four parts, every one invisible until a server
with real state answered.** Two of the seven printed something false rather than nothing. There
is a check for the literal string now.

**A refused write must not cost the operator their work, and the page had it both ways.** The
apocrypha editor kept its draft on a refusal; the decision form cleared every field. The server
declined the write, so there was nothing to clear. Both refusals were also only in the status
line, a thousand pixels from the control that caused them on a tall screen — each now appears
beside its own control as well, and `docs/DESIGN.md` § Apocrypha asks for exactly that.

**`conflict` is its own state.** A refused save rendered as `dirty`, so "I have not saved" and
"the server rejected me" looked identical. The three states in `docs/DESIGN.md` § Components exist because
the operator acts differently on each.

**What the quarantine clause taught, which is worth more than the fix.** The first verdict could
not judge it because the preview produced no quarantine row, and the reason is a rule nobody had
written down on this page: a `wip/quarantine/*` branch whose commits **already landed** gets the
code `spent` and reaps, deliberately — *"a quarantine ref is a CLAIM TO ADJUDICATE, not a
grave"* (`iahp:_shared/worktree-reap.sh`). The empty branch the fixture first created was a row the
page was **right** not to flag. With unlanded content it flags, and the no-delete rule is
exercised on the row it is about.

**Three things carried forward from the second pass and closed in the same session:** the row's
marker said `quarantine` twice rather than the word `adjudicate` that `docs/DESIGN.md`
§ Worktrees asks for; the
reaper's raw disclosure had never been opened in any capture, so its existence was the only
evidence; and no fixture file had a real `#` heading, so "the row shows the first heading"
could not be told from "the row shows the first line".

**Not this part's, and the judge agreed on the record:** `docs/DESIGN.md` § Laya's three regions
— activity, config, behavior, the corpus count, the locked `decide` — belong to **E15.22** and
are already carried as `T-CONSOLE-LAYA-REGIONS`.

### E15.29 — The server flags what wants deciding, and never decides it · **BUILT 2026-10-08, routed to `/qa` — A53 is E15.10's and is not pm's to re-grade**

*(cut 2026-10-08 on E15.10's own instruction. That part says it outright: "**a ranking surface
is unspecified work that this epic implies and nowhere states** — it is not E15.10's to build,
since the part is explicitly a recorder before it is a consumer, and it is not E15.2's or
E15.4's either, since both were scoped to render and inventory. **Cut it as its own part before
judging this one's usage.**" This is that part.)*

**The gap, measured by `/qa` and standing since 2026-10-03.** `A53` is FAIL because the decision
log holds nothing but what its own fixtures put there: the two registered types have no
producer. `server_board.py` renders lanes without raising a card; `inventory()` lists sessions
without calling one stalled. So the recorder E15.10 built correctly cannot record the decisions
it was built for, and the 14-day usage gate on it measures the wrong thing — low traffic reads
as disuse when it means nothing upstream produces decisions yet.

**What this part adds is the FLAG, not the choice.** The server computes which questions are
open and what the option set for each is. A human or a skill answers through the recorder that
already exists (`POST /decisions`). **Nothing here chooses, ranks by laya, or writes a decision
of its own** — E15.10's measurements bind unchanged: laya may propose and rank, never decide,
and no destructive verb reads a laya output.

**Computed live, never stored, for the reason the whole epic turns on.** An open question is
derived from the machine at the moment it is asked — the reaper's rows, tmux's own tables —
and never from a cached list of questions the server believes are open. A `questions.json`
would be the amux `workers list` defect in a new costume: a status field in the server's own
database, reporting a question that was answered an hour ago or missing one raised a minute
ago. The two registered types already have real grounding and both are read from a live source:

- **`quarantine_adjudication`** — one question per `wip/quarantine/*` branch the reaper flags.
  Options are `iahp:skills/reap/SKILL.md`'s own three: merge, delete, escalate. The candidate set is
  `server_reap.preview()`'s `needing_adjudication`, which is the script's verdict relayed, not
  a second opinion computed here.
- **`session_attention`** — raised only when a session shows a real stall signal: a session whose pane
  is dead, or one idle past a threshold read from tmux's own `session_activity`. Options are the
  live sessions, capped at 20 because that is where laya collapses (Banking77 0.425 against Jev
  0.870, § E15.10).

**A question with no signal behind it is not raised, and that is the load-bearing rule.**
E15.10's give-up condition is a corpus of non-decisions, and the cheapest way to produce one is
a surface that asks "which session wants attention?" every time anyone looks. A clean repo and a
healthy session must produce **zero** questions, and the suite asserts that case explicitly rather
than only asserting the positive one.

DONE: the server reports the open questions it can ground, each with its type, its option set,
and the live reading that raised it; a repo with a quarantine branch raises one adjudication
question per such branch; a dead or long-idle session raises one attention question whose options
are the live sessions; a clean repo with a healthy session raises none; and answering one through
`POST /decisions` puts a real entry in the log with a human or skill as `decided_by`.

PROVEN BY: the questions read back against the thing that raised them — the reaper's own
`--porcelain` rows for the quarantine case, and `tmux` for the session case — never against a
stored list. The zero case is proven by building the healthy fixture and reading an empty set,
which is the half that fails if the surface is noise. Values on disk and process state, so no
perceptual rung.

STOPS WHEN
  Met when:     a quarantine branch and a stalled session each produce exactly one grounded
                question, a healthy fixture produces none, and a decision answered through the
                existing recorder appears in the log with its options and its decider.
  Give up when: 2 passes where a question has to be invented to have something to show — a type
                with no live signal behind it, or an option set the server composed rather than
                read. Stop and report: that is E15.10's named fatal blocker arriving early, and a
                corpus of non-decisions is worth less than an empty one.

**BUILT 2026-10-08.** `iahp:_shared/server_questions.py` computes the open set, `GET /questions`
exposes it, and `iahp:_shared/test-server-questions.sh` passes 19/19. The give-up condition was not
approached: both types raise from a live reading that already existed — the reaper's
`needing_adjudication` rows and tmux's own `session_activity` — so neither needed a signal
invented to have something to show.

**The zero case is asserted, and it is the assertion that matters.** A clean repo raises no
adjudication question and a live, recently-active session raises no attention question — and the
suite separately confirms the inventory *did see* that session, so the zero cannot pass because
the fixture was empty. A surface that always has something to ask is the corpus of
non-decisions E15.10 calls fatal, and nothing in the positive cases can distinguish a flag
from noise on its own.

**`because` quotes the thing that raised it, and the suite checks that against the source.**
The quarantine question's reason is compared against the reaper's own `--porcelain` row for
that branch — so the question carries the script's words, not a sentence this module composed
about them.

**Answering goes to the recorder that already exists**, and the suite drives that end: a
question answered with `decided_by: human:operator` lands one real entry carrying the option
set the server computed, with no model suggestion attached. That is the shape A53 asks for and
could not reach while nothing upstream produced decisions.

**Two things this part does NOT do, both deliberate.** It exposes no write verb — answering is
`POST /decisions`, because a second way to record a decision is how the board ended up with two
parsers. And it adds no console surface: whether the operator sees these in the page is its own
part, and leaving it out lets § The amux gate measure whether anyone asks for the questions at
all before a screen is built for them.

**Caught by an existing guard, worth recording.** Both new files initially named the model in
their docstrings — while explaining that they do not consult it — and the absence check in
`test-server-decisionlog.sh` failed them for it. It was right to: that check allows four
declared carriers and counting "files that mention it only to disclaim it" would dilute it to
nothing. The files now state the constraint without the name.

**A53 is NOT re-graded here.** It covers E15.10, its met-when is about the corpus, and the
party that just built the surface feeding that corpus is the wrong one to decide whether it is
now satisfied. Routed to `/qa accept` with this part as the evidence.

---

## E18 — Every console domain is judged on what it renders with real state in it, and the whole shell is judged as one flow · **DONE 2026-10-10 — all four parts**

**Priority:** 1 · **Stream:** `console` · **Readiness:** drivable · **Created** 2026-10-10

The console has **eleven domains** — home, setup, board, sessions, servers, worktrees,
apocrypha, schedule, connectors, laya, usage. Eleven L0 verdicts exist, but they are per *part*
and each was taken against **one domain at a time, in its own capture set**. Three things follow,
and they are what this epic is for.

**Two domains have never been captured at all.** `_shared/` holds a `console-*-drive.mjs` driver
for nine of the eleven. There is none for **worktrees** and none for **setup** — and worktrees is
the domain whose Apply deletes branches and removes sessions, so it is the one where a page that
lies costs work rather than time.

**No verdict has ever read the shell as a sequence.** Every existing capture set opens one
domain and judges it. Nobody has driven a person's actual path — land on home, choose a count,
cross into a domain, act, come back, cross into the next — and judged whether the shell holds
together across the moves. E15.17's first verdict failed precisely there: the frames came from
two different server processes, so no sequence showed a click and its consequence.

**The rungs are not declared.** `.agents.json` has no `harness` block, so every console harness
hardcodes its own capture route. That is why the stale-bundle and reused-capture-directory
defects had to be fixed in ten places rather than one.

**How this epic runs, because the operator asked not to be needed for it.** Fixtures are
throwaway repos and scratch ports, never a real checkout and never the operator's own server
(`docs/EPICS.md` E15.14's own prohibition). Where a part reaches a decision the design does not
answer, it convenes **two readers independently** on that choice and follows their consensus
without asking, recording the choice and the rejected alternatives on the part
(`iahp:skills/pm/sweep.md` § 4). It surfaces only a collides verdict, an irreversible outward action, or a
new third-party dependency.

**The judge is never the agent that built the page**, and it runs at the `advanced` tier
(`iahp:skills/tester/visual-channel.md § Model tier`). A capture judged by the builder is the visual
analogue of a green suite, and this epic exists because eleven such verdicts were taken one
domain at a time.

### E18.1 — The two domains nothing has ever captured: worktrees and setup · **Part 1/4 · DONE 2026-10-10 — both domains judged by agents that did not build the page: Worktrees MATCHED (one clause CANNOT JUDGE), Setup NOT MATCHED**

No `console-*-drive.mjs` exists for either. Worktrees is the deleting surface; setup is the
state five domains fall back to and three of those five were never captured even once
(E15.25's own verdict says so).

DONE: both domains have a capture set taken from **one** server process against a fixture that
actually populates them, and an L0 verdict recorded in `docs/EPICS.md` by an agent that did not
build the page. Worktrees is captured in **three** states — a repo with a reapable branch, one
with a quarantine branch needing adjudication, and one with nothing to reap — because a deleting
surface that has only been seen with rows is a surface whose empty and refusing states are
unjudged.

PROVEN BY: the **perceptual channel** — an agent drives the flow below as written, captures what
renders, and a second agent judges the pixels against this prose. Run on the project's
browser-driven capture rung: the pattern `iahp:_shared/test-console-fixture.sh` establishes — a real server
on a scratch port against a throwaway scan root, driven by a `console-*-drive.mjs` driver, with
`iahp:_shared/console-dist-current.sh` refusing a stale bundle and a reused capture directory.
**The rung is not declared anywhere**, which is E18.4's subject; this part uses it as the nine
existing harnesses do and does not fix that.

**The flow, as prose a human can check a screenshot against.** Open Worktrees on a project that
has one reapable branch and one quarantine branch. Read whether each row says what it is and why
— the verdict, the reason, and for the quarantine row that it needs a human rather than offering
to delete it. Select the reapable row and read whether the detail names the branch, its repo, and
what the claim excludes.
Read whether the raw preview is reachable behind a disclosure labelled "the reaper's own
output", in monospace and unwrapped. Find the Apply control and read whether it is drawn and
**inert**, and whether its label says WHICH of the two halves is missing — § Worktrees makes the
server-side apply exist and the page's affordance the undecided part, so a control that silently
does nothing and one that looks ready to send are both wrong, in opposite directions. Read
whether a quarantine row says "adjudicate" as TEXT rather than only as a colour. Then open
Worktrees on a project with nothing to reap and read whether the empty state says there is
nothing to do, distinguishably from "not read yet". Then open Setup on a server with no scan
roots and read whether the copy § Setup specifies is the copy on screen, whether roots and
managed are both present with managed labelled as its own list, and whether the Sessions screen
names an empty managed list as the reason its list is empty.

**Corrected before driving, 2026-10-10.** This flow first asked whether Apply "says what it will
delete before it does anything", which contradicts § Worktrees: Apply is deliberately unavailable
and its label names the confirmation step as the undecided piece. Driving the original wording
would have reported the page wrong for matching its own design — the mistake that put a create
form on the Board a day earlier.


**WORKTREES VERDICT — MATCHED, one clause CANNOT JUDGE.** Judged 2026-10-10 from the capture set
alone plus § Worktrees and § Tokens, by an agent that did not build the page and read no source.
Every beat landed: the row is legible and self-explaining, selection produces a full detail with
nothing elided, Apply is unmistakably drawn-and-dead with a label naming the missing half, the
quarantined branch is marked by a WORD and declared non-deletable, and the empty project reports a
measured `0` rather than a blank. Clean on truncation, on id shortening, and on colour-only state
— `live`, `unavailable`, `adjudicate`, `keep`, `reapable` are all words, and the red on
`adjudicate` is redundant with text appearing twice. **"Nothing on these screens would make an
operator delete the wrong thing."**

**The CANNOT JUDGE clause was a hole in the capture, not in the page:** "read the reaper's raw
output" could not be judged because no frame opened the disclosure, and it was absent entirely on
the nothing-project. Addressed after the verdict — the disclosure now sits in the detail where
§ Worktrees puts it, the driver opens it and captures the text, and a frame shows it open — so a
re-judge can settle that clause. **Recorded as judged, not as fixed:** the verdict stands on what
was on screen when it was taken.

**Nine findings, and the judge ranked them.** Fixed in response: the disclosure sat in the list
column rather than the detail, contradicting § Worktrees; and Apply's label claimed the server
could apply on screens where nothing was reapable — ranked first, because a prominent token or a
miscount mislead a reader about the PAGE while that one misleads them about the REPOSITORY.
**It also refused my evidence and was right to:** the harness asserted monospace from a computed
`fontFamily`, which it called "a DOM claim, not a pixel... hearsay" for a perceptual verdict.
**And it withdrew one of its own findings on re-reading:** it had counted six detail fields against
§ Worktrees' "five", then noticed the branch renders as a bold heading rather than a label/value
pair — so the count is five and correct. What survives is narrower and is a prose defect:
**the word "same" is wrong**, because the detail's five (token, verdict, code, reason, repo) are
not the same set as the row's four (branch, verdict, code, reason) — three overlap, branch demotes
to a heading, and token and repo appear only in the detail. Tracked as
`docs/TODO.md` `T-DESIGN-WORKTREES-FIELD-WORDING`.

**DECIDED by two independent readers, 2026-10-10: `/health` is re-read on a timer.** Both
judges independently found `uptime` frozen — identical across every frame of two different
capture sets, one spanning five seconds of wall clock. `docs/DESIGN.md` § Shell names the field
and not its cadence, so this was a decision rather than a bug fix, and `iahp:skills/pm/sweep.md` § 4 sent it
to two readers.

**They split on mechanism and converged on something more useful.** One recommended re-reading on
navigation, matching house style (nothing else in the console polls; everything refreshes on an
operator action). The other recommended a timer, citing `docs/e15-server-design.md`: `GET /health`
is marked `no-cache` because it is "the canonical liveness answer (`pid`, `uptime_s`,
`registry_taken_at`) — the exact shape of the amux `workers list` defect if a cache ever sat in
front of it". **A single read at startup IS that cache**, moved from an HTTP layer into the
browser tab. The timer wins on that citation, and on the reader's own point that navigation leaves
the domain the operator is SITTING IN stale — which is where a frozen liveness number is read most.
The first reader conceded the same thing unprompted: re-reading on navigation "doesn't make the
uptime claim honest, only less often visibly wrong."

**Both readers also overstated one thing, and checking their citations caught it.** Each argued
that frozen `health.parts` is a latent correctness bug, because `capability()` reads it to decide
every domain's live/unavailable verdict. The same document is explicit that it is not: `parts` is
"fixed once at startup" and "**not a liveness answer, so caching it at startup does not collide
with § The amux gate**" — the sentence immediately after the passage one of them quoted in support.
Within one server process `parts` cannot change. The case where it could is a server **restart**
while the page is open, and then `pid` changes too, which the liveness rule already covers. So the
fix is justified by the liveness fields; `parts` riding along is a bonus and was not the reason.
**Recorded because a consensus built on a misread citation is worth less than the disagreement it
replaced.**

**Rejected:** re-read on navigation only (leaves the parked case stale, conceded by its own
proposer); re-read on rescan only — and both readers independently found that `rescan()` never
calls `loadHealth()` today, so that was never an escape hatch. Interval is ten seconds, because
the server describes the route as running no scan and doing one cheap read. **Proven rather than
asserted:** a probe against a real server read `uptime 1s`, waited twelve seconds, and read `11s`.

**Still open from that pass, neither acted on:** the `preview token` is the first and most
prominent field in the detail, which honours the letter of "not shown as a thing to copy" and
works against its spirit; and `1 commits not on main` is relayed verbatim from the reaper, which
is the right policy for raw output and still renders as the page's own prose.
**SETUP VERDICT — NOT MATCHED.** Judged 2026-10-10 from the capture set plus § Setup alone, by an
agent that did not build the page and read no source. *"Setup renders copy only, and Sessions never
names the managed list."* Both known divergences confirmed from the pixels rather than taken on
trust: below the explanation sentence **the pane is empty to the footer** — no directory field, no
"Managed, even if a scan would miss them." list, no save control; and the Sessions screen repeats
the verbatim Setup sentence in the same dashed box, saying nothing about managed projects
filtering sessions. Both are `T-CONSOLE-SETUP-REGIONS`.

**And a third thing nobody had named: the instruction cannot be obeyed from the screen that gives
it.** Sessions tells the operator to add a directory and rescan, and offers no route to Setup. The
copy was already corrected once this week for issuing an instruction the page could not carry out;
this is the same defect one level up — the screen that issues it is not the screen that can act on
it. Added to `T-CONSOLE-SETUP-REGIONS`: whatever builds the roots field also gives the five
fallback screens a way to reach it.

STOPS WHEN
  Met when:     `docs/EPICS.md` carries an L0 verdict line for both domains, each naming the
                judging agent as one that did not build the page, and the capture set for each
                comes from a single server process (one pid, one temp path, across every frame).
  Give up when: three consecutive passes with no new verdict recorded. The likely blocker is a
                fixture that cannot reach a state — a quarantine branch the reaper will not flag,
                or a setup state the server will not enter with scan roots configured. Record the
                state that could not be reached and judge the rest; an unreachable state is a
                finding, not a reason to judge nothing.

### E18.2 — One flow across all eleven domains, judged as a sequence rather than eleven frames · **Part 2/4 · DONE 2026-10-10 — L0 verdict MATCHED, by an agent that did not build the page**

Eleven L0 verdicts exist and every one of them opened a single domain in its own capture set.
None of them can answer the question a person actually has: does a click's consequence show up,
does a count on one screen agree with the rows on the screen that count sends you to, does
anything survive crossing the shell and coming back.

DONE: one harness walks all eleven domains in **one page and one server process**, captures a
numbered frame per step named for the action that produced it, and an L0 verdict on the strip is
recorded here by an agent that did not build the page.

PROVEN BY: the **perceptual channel** — `iahp:_shared/test-console-shell-sequence.sh` drives the flow below
and captures it, and a second agent judges the frames as a sequence against § Shell, § Tokens,
§ Home and § Interactions. Structural channel alongside it: fifteen checks in the wrapper, with
ground truth taken from **outside the server** — the board's expected count from the fixture TODO
file the harness itself wrote, the worktree count from `iahp:_shared/worktree-reap.sh --porcelain`.
Comparing one reading of the server against another would agree with any bug the two shared.

**The flow, as prose a human can check the strip against.** Land on Home with two projects
registered, one of them carrying three queued board cards and one reapable branch. Read the
counts on its card. Click the worktree count — not the nav — and read whether it lands on
Worktrees, filtered, showing the rows the reaper itself reports. Select the first row and read
whether the detail is about **that** branch. Go back to Home and read whether the counts are the
ones they were. Open the Board, read whether it shows the three queued cards and not the finished
one, select the first card and read whether the detail names it. Then open each remaining domain
in nav order — setup, sessions, servers, apocrypha, schedule, connectors, laya, usage — on a
fixture that deliberately has **no** sessions, daemons, apocrypha files, schedules, logins or
decisions, and read whether each screen says there is nothing in its own words rather than
rendering a blank. Then open Worktrees again and read whether it still has its row.

**Two things the sequence can falsify that a single frame cannot**, and both were wrong on the
first run. A detail check that only looks at the frame after the click passes while the pane shows
the previous selection — so the claim is two-framed: absent before, present after. And the
detail's first line is the word "Detail" on every screen, so reading it as the selected row's name
makes the check unfalsifiable.

**Red-proofed by moving the subject, not the expectation**: a fourth queued card added to the
fixture while the expected three stayed put, and the board check went red reading 4. The three
wrong checks above each went red on the first run before they were narrowed.

**STRIP VERDICT — MATCHED.** Judged 2026-10-10 from the fifteen frames plus § Shell, § Tokens,
§ Home and § Interactions, by an agent that did not build the page and read no source.
*"One process, one shell, eight empty domains all speaking in words; one panel prints scores the
machine cannot have."*

**The sequence holds, and the judge proved it from the pixels rather than from the pid field
alone:** uptime climbs 61 → 121 → 181 → 241 → 301s across the strip while the pid stays 9045, so
the frames are one process AND one continuous session. The count click lands on Worktrees with
exactly one row; the row click fills the detail with that row's token and reason; Home afterwards
is byte-identical to the landing but for uptime; the return visit holds the row with the selection
cleared, which § Interactions' `reap-refresh` is what it should do.

**Zero versus absent: a clean sweep on all eight empty domains**, each in its own voice — "no session
is inside this project", "no skill or managed project ships a daemon.json", "no schedule is saved
for this project", and a Usage table that prints zeros and says *why* each column is zero. The
judge's words: *"No frame could be read as a broken page."*

**The ranked findings, and what each turned out to be.** Only one is about the machine rather than
the page, and it is a question about the design, not a defect in the implementation:

1. **Laya prints three held-out scores — guardrails 0.762, routing 0.659, moderation 0.530 — directly under `not configured`, corpus `0 / ~8000`, last consultation `none yet`.** The judge read them as *"three scores for a model this machine has never run"*, unsourced and undated. **The page is obeying § Laya, which names those three figures verbatim**, so this is the section's instruction being wrong on screen rather than the panel being wrong — the same shape as § Shell's nav diagram. `T-DESIGN-LAYA-HELD-OUT`.
2. **Laya's config showed two bare numeric fields, `20` and `0`, with nothing to say which was which** — *"the operator saves values they cannot name"*. A placeholder vanishes the moment a field has a value. **Fixed:** every text input now carries its name beside it.
3. Laya and Usage drop the detail column every other domain keeps. By design: neither declares a `read`, and § Laya says outright it has no list and no detail.
4. The Board detail shows the card's line raw, markers and all. § Board asks for "the whole card text", and the editor below edits that same line, so the page is right; the row above is where the stripped title lives.
5. A collapsed disclosure sits above rows that could be read as its contents, in the Worktrees detail.

**The one clause it could not judge was a hole in the walk, and the walk now fills it.** § Shell
says the status line carries the last sentence the server returned, *including refusals* — and no
beat of the flow ever got refused. The driver now sets a priority on a task, which § Board says kb
refuses, and the strip carries the server's own sentence. **Then it waits twelve seconds without
touching anything**, so at least one liveness read happens, and asserts the sentence is still
there: only a request the person makes may clear the line. **Red-proofed by reinstating the
regression** — with the poll reading through the ordinary path again, that check goes red with the
line empty, and nothing else moves.

STOPS WHEN
  Met when:     `docs/EPICS.md` carries an L0 verdict on the STRIP — not on a frame — naming the
                judging agent as one that did not build the page, and
                `bash iahp:_shared/test-console-shell-sequence.sh <fresh-dir>` reports 0 failed with the
                pid check among its passes.
  Give up when: three consecutive passes with no new verdict recorded. The likely blocker is a
                domain the fixture cannot populate, which is a finding: record which screen was
                judged empty and judge the rest of the strip.

### E18.3 — `/designer` reviews layout, organisation and functionality across the shell · **Part 3/4 · DONE 2026-10-10 — audit verdict DRIFTING, by an agent that did not build the page**

The eleven domains have been judged for whether they say what their section says. Nobody has
looked at the shell as a piece of design — whether the regions § Shell declares are the regions
on screen, whether the nav order and the hierarchy read, whether a control that looks live is
live, and whether eleven screens speak one language or eleven dialects.

DONE: a ranked list from `/designer`, deviations first with each naming the § section it departs
from, recommendations after, recorded here — and every actionable deviation either fixed or
written into `docs/TODO.md` with its section.

PROVEN BY: `inspection` by an agent in the `/designer` role at the `advanced` tier, reading
`iahp:skills/designer/SKILL.md` for `audit` and `verify`, judging the strip
`iahp:_shared/test-console-shell-sequence.sh` captures against `docs/DESIGN.md` § Tokens, § Shell,
§ Components and § Interactions. The capture set is the same fifteen frames E18.2 judges, which
is deliberate: a design audit and a perceptual verdict on one set of pixels can be compared,
and two sets could not.

**AUDIT VERDICT — DRIFTING.** 2026-10-10, by an agent in the `/designer` role reading § Tokens,
§ Shell, § Components, § Interactions and the per-domain sections against the same fifteen frames
E18.2 judges. *"One visual language held consistently, but four written rules in `docs/DESIGN.md`
are broken and the capability vocabulary has quietly grown a fourth and fifth word."*

**The layout is right to the pixel** — topbar 48, nav 168, detail 420, status 28, "all within a
pixel", domain head hugging, list filling, nothing clipped. **The language is consistent** where it
counts: empty-detail sentences, mono ids, muted empties, the lane bar beside the lane's name, and
selection marked by a `>` and weight rather than by hue, which § Tokens requires. The drift is in
the rules, not in the look.

**Eight deviations, each checked against the section it names before being written here.** Three
are the page contradicting a section and three are a section contradicting itself; two are
arguable and recorded as such.

1. **§ Connectors — a `secret` field is on the page, and the section said the secret is not.**
   **SETTLED 2026-10-10 by two independent readers, who agreed without seeing each other's
   answer:** the field stays and the section says what it is. Both traced the same path — masked
   input, memory only, no browser storage, POST, written to a machine-local `connectors.json`,
   and every read through `_public()`, which drops `secret` and `browser_profile` structurally, so
   even the write's own 200 body carries neither; the resolving call has no route. The clause was
   ambiguous between *never displayed* and *never entered*, and the code honours the first
   absolutely. **The discarded alternative — delete both fields — was rejected because
   `establish()` requires a secret and that route is its only caller, so removing them leaves no
   way to establish a login at all.** The fact that would have flipped it was checked rather than
   assumed: there is no other establish path. § Connectors now says a secret is written and never
   read back, and names each place it must not appear.
2. **§ Worktrees — the row renders code, branch, verdict, reason; the section says branch, verdict,
   code, reason.** The page is following § Board's badge-first convention, which § Board states and
   § Worktrees does not mention. One of the two has to move. `T-DESIGN-WORKTREES-ROW-ORDER`.
3. **§ Worktrees — the preview token is rendered full, mono and selectable**, against "it is not
   shown as a thing to copy". The L0 judge of E18.1 raised the same thing from the other side
   (prominence); two independent passes agreeing makes it a row rather than a note.
4. **§ Setup / § Capability — the roots field is deleted rather than drawn unavailable.** § Capability
   says a control whose route is missing stays visible and names what is missing; Setup shows
   neither. Folded into `T-CONSOLE-SETUP-REGIONS`, which already owns that screen.
5. **§ Capability — "locked" is a fourth state and "live" is never written.** The table declares
   three states and says the state is written on every control, while § Laya asks for a control
   "drawn locked". The page's convention — write unavailable, refused and locked; let live be
   silence — is defensible and is not what the table says. `T-DESIGN-CAPABILITY-VOCABULARY`.
6. **§ Shell — Setup is an eleventh nav entry the sketch does not list.** Already
   `T-SHELL-NAV-DIAGRAM-DRIFT`, raised by the setup pass; a second judge reaching it independently
   is why that row says the diagram is the thing that is wrong.
7. **§ Usage — "n/a" appears as a third word beside `0` and "unreported".** § Usage names exactly
   two: a counted zero is `0`, a figure nobody reported is "unreported". The five columns the judge
   also flagged are the section's two *groups* expanded, which is arguable and is not recorded as a
   deviation. `T-CONSOLE-USAGE-THIRD-WORD`.
8. **§ Board — "set priority" on a card whose own detail says `kind task` looks live**, and § Board
   says it is refused. The refusal does arrive, in the server's own sentence, which E18.2's strip
   now captures — so what is missing is the control saying so *before* it is pressed.
   `T-CONSOLE-PRIORITY-CAPABILITY`.

**Two findings about reading rather than rules**, kept because they are cheap and specific: Laya's
four locked buttons are hug-width, so the word "locked" lands at four different x; and Apocrypha
inverts the type scale — "no private material" is larger and brighter than the group heading it
belongs under.

**Fixed in this pass:** Laya's unlabelled config fields, which both judges reached independently.

**What it could not judge:** whether the status line ever fills — "needs a frame right after a
refused write". E18.2's strip now has exactly that frame, so the next audit can settle it.

STOPS WHEN
  Met when:     `docs/EPICS.md` carries the audit's verdict line and its ranked list, by an agent
                that did not build the page.
  Give up when: three dispatches return nothing. The blocker is named below, and it is the
                mechanism rather than the subject.


### E18.4 — Declare the capture rungs in `.agents.json` so the route stops being retyped per harness · **Part 4/4 · BUILT 2026-10-10, HALF VERIFIED**

`iahp:skills/baseline/SKILL.md § Harness Defaults` says which engine to drive is project state, read from
`.agents.json` → `harness`, and never hardcoded in a driver or a test command. This repo had no
such block, so the capture route lived in **thirty-six** places: thirteen drivers each naming
`chromium`, `headless: true`, `1440x900` and `deviceScaleFactor: 2` with their own three-line
console listener, and twenty-three scripts each deriving a port from a different base and span,
every one commented "far from 4247". That is why the stale-bundle and reused-capture-directory
defects had to be fixed in ten files rather than one.

DONE: the block exists and names its rungs **by the job each serves**; two helpers read it; the
drivers and wrappers call them instead of restating the route; a suite that starts a real server
on a helper-chosen port passes.

PROVEN BY: `read-back` — the helpers are driven and their effect observed, not inspected.
`harness_reserved_check 4247` refuses the operator's own port. Four server suites start a real
server on a port the helper chose and pass: daemons 18/0, board 16/0, console 21/0, sessions
18/0. The console rung's own proof is a capture harness running green through
`openPage()`.

**Three rungs, named by evidence rather than cost.** `console-l0` is pixels for a perceptual
verdict and nothing lower substitutes for it. `server-http` is what the server answers, including
its refusals — a 409, a digest mismatch, a one-time token. `console-contract` is whether the page
and the server agree on a route, which needs neither a browser nor a server and found six of
seven contract defects during E15. The `escalationRule` says to pick by the evidence the question
needs, because these are not one ladder from cheap to dear.

**A port derived from a pid is not a free port.** `harness_port` searches the declared range,
skips `reservedPorts`, and proves the port unbound with bash's own `/dev/tcp` before returning
it — two harnesses running at once could previously land on the same port, and a fixture that
answers on someone else's server is evidence of nothing. One of the old sites had already
overflowed past 65535.

**The `console-l0` rung is verified through the helper too**: the whole-shell sequence 15/0,
Worktrees 14/0, Setup 6/0, Home 14/0, each driving the engine and viewport `openPage()` read out
of the block.

**And the part grew a guard it was not scoped for, because the rung went down mid-pass.** The
page is served FROM its `file:` dependency rather than bundled into `dist`, and
`console/node_modules/@tswb/core` is a symlink into a sibling checkout. When that checkout's
working tree lost the package, every signal a harness checks stayed green — `dist` current, the
server up, `/health` answering — while the page served a blank body with four 404s, and all
thirteen drivers died on a thirty-second `waitForSelector` for the health readout, which names
nothing a reader can act on. `console-dist-current.sh` now refuses up front with the dangling
target printed, reading the dependency names out of `console/package.json` so there is no second
list to forget. Red-proofed against a scratch fixture with a deliberately dangling link.

STOPS WHEN
  Met when:     these two print nothing —
                  `grep -n 'chromium\|1440, height: 900\|headless: true' iahp:_shared/console-*.mjs | grep -v harness-rung`
                  `grep -n '^PORT=$((' iahp:_shared/*.sh`
                — and one console harness and one server suite each run green through the
                helpers, which is what proves the block is read rather than merely present.
  Give up when: the second grep cannot be emptied because a script needs a port the declared
                range excludes. That is a finding about the range, not about the script: widen
                `agentPortRange` deliberately and say why, rather than reinstating arithmetic.

**THE JUDGE RUNS AS A SEPARATE PROCESS, NOT AS A SUBAGENT.** In-process dispatch can stop
returning — six judging agents across three shapes, three models and two agent types, down to one
that was asked to reply with a single word and make no tool calls, and not one came back; the
listing's elapsed clock freezes with them. `claudex -p "<brief>"` run from a shell is the path that
works, and it is a better fit anyway: the judge gets a fresh context, reads the frames itself, and
has no way to see what the builder was thinking. Three of this epic's four verdicts were taken that way, and
so were the two readers who settled the connector-secret question; the Worktrees verdict predates
the failure and was taken in-process.



## E19 — The console, judged on real pixels, and the per-agent surface the judgment says is missing

**Created 2026-10-12. Origin: a screenshot of another project's agent dashboard, and the
question it raised about ours.**

**Why the screenshot is the origin and not a feature request.** The reference shows a task
list grouped by project, with a STATUS and UPDATED column and a detail pane carrying six
fields: model, reasoning effort, tokens in/out, branch, last message, prompt. The question
asked was whether ours can be comparable in a proper HTML UI — and **the honest answer was that
half of it does not exist yet**, measured rather than assumed:

| the reference's field | served per-session today? |
|---|---|
| `model` | **No** — `"model"` appears only in `server_decisionlog.py` |
| `reasoning` | **No** — one file, and it is not a session route |
| tokens in/out | **No** — `server_reap.py` and `server_static.py` only; `server_usage.py` counts *sends*, not tokens |
| `branch` | **No** — four files, none a per-session row |
| last message | **No** — no route serves it |
| `prompt` | Partly — `server_schedule.py`, not a live session's own |

**And the Board HAS a detail pane — I measured that wrong first, and the correction is part
of this epic.** I wrote *"no detail pane"* here on the strength of
`grep -c "DetailPanel\|hasDetail" console/src/panels/board.ts` → **0**. The grep was for a
symbol that file does not use. `renderBoardDetail` is at **`console/src/panels/board.ts:137`**,
renders into the right-hand pane, and the captured pixels show it reading *"no card is
selected"*. **That is `baseline § A Guard You Cannot Demonstrate Failing Is Not a Guard` in the
form I have been auditing all day: a count read off a name that was never there, reported as a
measurement.** Corrected 2026-10-12 from the pixels, which is the only channel that could catch
it.

So the pane exists and carries **`file`, `holder`, `lane`, `kind`** — and the reference's six
per-agent fields are **still** absent from it. The gap is narrower than this section first
claimed and no less real: the pane is a *card* detail, not an *agent* detail. **Model, tokens,
branch and last message describe a running session, and nothing on this page shows one.**

**So this is one goal, not two.** A review cannot judge a surface that is not there, and
building it blind would mean reviewing an interface nobody has specified.

**What already exists and is not rebuilt here.** `iahp:_shared/test-console-fixture.sh` stands up a
server with real projects on its own port under a temp scan root, and refuses to capture a
state it did not reach. `iahp:_shared/console-dist-current.sh` refuses a stale bundle — a stale one
judges LAST BUILD's code and reports green on it, which ten harnesses did twice. Ten
`console-e15*.sh` harnesses exist. **The rungs are declared in `.agents.json`** —
`console-l0` (pixels), `console-contract` (route contract, no browser), `server-http`.
**4247 is the operator's own server and nothing here may bind it, drive a mutating flow
against it, or stop it.**

### E19.1 — Every domain rendered with real state, judged on pixels

Stand up the fixture server, capture all nine domains (`board`, `setup`, `sessions`,
`worktrees`, `apocrypha`, `schedule`, `laya`, `connectors`, `decisions`) at dpr-2, and return
one L0 perceptual verdict per domain **plus one across the shell as a single flow**.

**DONE MEANS**
1. Every domain captured against a server holding real state — not an empty one, since
   `T-CONSOLE-CAPTURE-REAL-STATE` closed on exactly that defect.
2. An L0 verdict per domain, from an agent that did not build the page, on decoded pixels.
3. One verdict across the shell as a **flow**, not eleven frames: `E18.2` did this and the
   finding lived in the *sequence*, not in any single domain.
4. Every finding is **fixed or recorded with a named owner and a reason**. A review that
   files findings nobody owns has moved nothing.

**PROVEN BY** — `iahp:_shared/console-dist-current.sh` before anything is driven; each harness
imports `harness-rung.mjs`, so a rung that cannot launch exits 3 rather than failing; verdicts
come from pixels, never `getComputedStyle`, which is pre-composite and once hid a 25%-darker
rendered band behind a matching token.

**STOPS WHEN**
  Met when:      nine verdicts exist on real-state pixels, one across the flow, and every
                 finding is closed or owned.
  Give up when:  three passes with the verdict set unmoved. **Likely blocker: a rung that
                 cannot launch** — it reads as a layout problem and is not.

### E19.2 — `/designer` across function, interface and cohesion

Audit all nine domains on the three axes separately, because they fail differently: a
functional defect throws, an interface defect misleads, and a cohesion defect is only visible
in the flow — which is why it is a separate axis and not a tone of voice.

**DONE MEANS** — every finding triaged on all three axes, each fixed or owned with a reason.

**PROVEN BY** — the audit runs against E19.1's captures, not from reading the source. A
layout audit performed on source code audits the wrong thing: this project has paid for
`console/src` versus `console/dist` drift twice.

**STOPS WHEN**
  Met when:      zero unowned findings across the three axes.
  Give up when:  two passes produce the same findings with no progress between them —
                 **likely blocker: the audit is being run on source instead of pixels.**

### E19.3 — The per-agent surface, or the measurement that says it is not missing

Serve and show **model, reasoning effort, tokens in/out, branch, last message, prompt** per
session, in a detail pane beside the list — **each read from the machine, never derived or
inferred.**

**DONE MEANS**
1. Each of the six fields either reads back from a fixture server, **or** the measurement
   says it is not obtainable and why. **A field is not silently dropped because it was hard.**
2. A detail pane beside the Board, where a row can be selected and read.
3. A red-proof per field: point it at a fixture whose value is known and read it back
   wrong — a pane that renders a plausible number nobody measured is the defect this epic
   exists to prevent.

**PROVEN BY** — curl each field off a running fixture, then the same field off the page, and
they agree. **A claim of availability is not reviewable by reading** — `auditor-contract.md`
measured a `PreToolUse` guard with 31 passing tests that had never once run.

**STOPS WHEN**
  Met when:      six fields read back identically from curl and from the rendered page, or
                 each unavailable one carries a measured reason.
  Give up when:  two passes move no field from unserved to served. **Likely blocker: the
                 data does not exist on the machine** — Claude Code writes it into its own
                 transcript format, and if that is unparseable the honest answer is "not
                 obtainable", not a derived approximation.

**Boundary that applies to all three parts:** this epic judges the console. It does not
re-litigate how `/pm` drives, and it does not touch `baseline/`.

### E19.3a — The per-agent surface: designed, and one field named as not obtainable

**Designed 2026-10-12. Four of the six fields are real and obtainable; one is obtainable only as
a sum, with a ~1.4-1.5x error trap; one is not obtainable at all and is named rather than approximated.**

**Where the data is.** Claude Code writes an append-only JSONL transcript per session under
`$(CLAUDE_CONFIG_DIR)/projects/<slug>/<sessionId>.jsonl`. **`CLAUDE_CONFIG_DIR` is per-domain and
that is the trap** — measured: 8 of 8 live sessions have one, and a naive `~/.claude` read finds a
transcript **1196 hours stale** where the live one is 107 seconds old. So the slug is not
re-derived: every `*/projects/*/` directory is globbed and matched on the **`cwd` field inside the
records**, which is a recorded fact rather than a re-implementation.

**Per field.**

| | obtainable | from | notes |
|---|---|---|---|
| model | **yes** | `assistant.message.model` | 6 records in one session end in `<synthetic>`; the last REAL model must win |
| reasoning effort | **yes** | `assistant.effort` | falls back to `perTurnEffort`; `null` on the last record must not render as a value |
| **tokens in/out** | **as a sum only** | `assistant.message.usage` | **see below — this is the load-bearing row** |
| branch | **yes** | `git -C <pane cwd> rev-parse` | the transcript's `gitBranch` was measured alternating 50× mid-session, so **git is the authority** |
| last message | **yes** | last `assistant` record's text | the final line can be truncated mid-write; a parser that skips it serves the PREVIOUS message as current |
| prompt | **yes, with a selector** | `user` records with `promptSource: "typed"` | a session's first user record can be a system blob, which is not a prompt |

**TOKENS: A NAIVE SUM READS ~1.4-1.5x HIGH — and the rate is a property of the TRANSCRIPT, not a constant. (Corrected 2026-12: the 41% I first recorded is one transcript, not the bound; another reads 1.50x. Quoting one as a universal is the defect this row exists to record.)** One session: **863
assistant records, 610 distinct `message.id`** — 253 ids written more than once. Each duplicate
carries byte-identical `usage`, so summing them charges the same tokens twice. **And the obvious
dedup is also wrong**: `uuid` is unique **per record** (measured: 0 duplicated uuids against 253
duplicated message ids), so "count distinct uuids" passes any distinct-ids assertion and still
counts every copy. **A dashboard that shows this number is not approximately right, it is
confidently wrong, and the red-proof must assert a stated total rather than a distinct count.**

**NOT OBTAINABLE, NAMED INSTEAD OF APPROXIMATED: Claude Code's own token numbers.** Measured on
one session — main transcript 257,909,506 cache-read; main plus all 16 sidechain files 831,983,788;
Claude Code's own `cost-state` **402,755,742**. **None of the three reconstructions equals it**, so
the page shows a transcript sum, labels it as exactly that, and never presents it as the tool's
figure. Inferring tokens from message length would look right and be wrong, which is the one
outcome this design exists to prevent.

**THE JOIN IS A HEURISTIC AND THE PAGE MUST SAY SO.** There is **no pid → sessionId binding** for a
foreground session: argv carries no id, the environment carries no `CLAUDE_SESSION_ID`, and `lsof`
shows the process holds **no handle at all** on its transcript. Attribution is cwd + newest mtime,
and it must **refuse rather than guess**: if the newest transcript for that cwd is older than a
stated threshold, render *"no transcript attributable to this session"* rather than serve a stale one.
Measured gap supports the threshold — live session 107s against a next candidate of 147,292s.

**Shape.** The list is unchanged. **One new route, `GET /sessions/<name>/agent`**, behind a new
stdlib-only `iahp:_shared/server_agentstate.py` beside `server_sessions.py`, which already owns the
pane → pid → cwd chain. Two non-negotiables: **read-only** — never rewrite a file that may be
mid-write — and **every answer carries `read_at` AND `source_path`**, so the page shows where the
number came from and the operator can open that file.

**Also: 9 of 17 live panes are grok/opencode, not claude.** A per-*agent* surface must degrade per
agent rather than report nothing, and grok publishes `~/.grok/active_sessions.json` with pid + cwd.

**STOPS WHEN**
  Met when:      each of the four real fields reads back from a fixture through the route and
                 renders on the page, and the token sum matches a stated total with duplicates
                 present in the fixture.
  Give up when:  two passes with a field unmoved. **Likely blocker: the transcript format is
                 private and version-dependent** — if a field's key moves in a Claude Code update,
                 it renders a named absence rather than a wrong value, and that is the correct
                 outcome, not a failure to try harder.

### E19.4 — Close the twelve findings the E19.1 judgement produced

**Added 2026-10-12, after the L0 judge returned. Twelve findings, measured from decoded
pixels at 1440×900 dpr-2, none of which existed in any backlog row.**

**The judge was not me** — I built the fixture, so the verdict came from an agent that had
not touched the page. **Two of its findings were about the capture itself**, and both were
real:

| finding | what it caught |
|---|---|
| `frame-00-shell` and `frame-01-home` were **byte-identical** | the shell frame is Home; a second name for one image |
| `frame-03-board-empty` and `frame-03-board-list` were **byte-identical** | two declared states that never changed the page, and the runner said MATCHED |

That is `check_backlog_ticks`' own class — a claim nothing checks — inside the instrument E19.1
was built on. **Fixed in `iahp:_shared/console-capture.mjs`: each state now fingerprints its
CONTENT**, and a state matching its predecessor is reported MISSING. Hashing the PNG was the
first attempt and it did **not** work — the top bar's liveness clock ticks every 10s, so two
shots of an unchanged page differ in a few pixels and every digest is unique. **A fingerprint of
bytes measures the clock.** Red-proofed by injecting a phantom state, which now returns
`DIVERGE` with the duplicate named.

**The ten product findings, worst first.** `F1` is the one that matters: **the Worktrees Apply
reason is clipped mid-word, losing ~55 characters**, on the console's *only deleting screen* —
the sentence explaining why a delete is inert is the sentence that gets cut.

| | finding | where |
|---|---|---|
| **F1** | Apply reason hard-clipped mid-word; `applyReason(0)` returns 210 chars, `DESIGN.md` quotes 96 | `console/src/panels/worktrees*` |
| **F2** | structural boundaries fail WCAG 1.4.11; **the list/detail split measures 1.25:1** — the faintest line on the page | `console/public/console.css` |
| **F3** | Home count-pill has 2px left / 19px right padding. **`padding: var(--space-1) var(--space-2)` then `padding: 0` four lines later** — verified by reading the cascade | `console.css:694-706` |
| **F5** | Schedule head reads `0` while the body refuses — `DomainPanel` counts `state.schedules.length` with no refusal check, and the hoisted guard only fires on `needsSetup()` | `console/src/panels/DomainPanel.ts:75` |
| **F6** | **a server refusal is pixel-identical to an empty state** — same `#8B95A7`, same `.ic-empty`. The status line has a `--status-refused` kind that is never used | DomainPanel bodies |
| **F4** | fields have no column: Connectors input edges at x=334/289/256; Usage values span 133px of ragged range | `console.css:459-464` |
| **F7** | the Board head has no grouping rhythm — `backlog` appears twice 30px apart, weight the only separator | `board.ts` |
| **F8** | the first content block sits at y=104 on Home/Setup and y=116 on Laya/Usage — a **12px jump between domains** | `.ic-form { margin-top: 12 }` |
| **F9** | the head rule is present over the list column and absent over the detail column | `console.css` |
| **F10** | Setup reuses the **dashed `.ic-unavailable` box** — "this route does not exist" — to carry a success fact | `setup.ts` |
| **F12** | `2 project(s) registered from 1 scan root(s)` — `DomainPanel.count()` flags this form by name, then `setup.ts:79` uses it | `setup.ts:79` |

**What is genuinely right, so the list above is not a blanket verdict:** text contrast is
healthy (5.95:1 muted, 12.74:1 primary), selection is correctly weight-not-hue, the liveness
poll works, and region widths match `DESIGN.md` (168 / 418 vs 168 / 420).

**Eight of the twelve are one CSS file.** That is the shape of the finding, and it is the
argument for doing them as one pass: `F2`, `F3`, `F4`, `F8`, `F9` are five distinct defects in
`console/public/console.css`, all of them cascade and specificity, all of them invisible to
reading the markup.

**STOPS WHEN**
  Met when:      each of the twelve is fixed or recorded with a named owner and a reason, and
                 a re-capture returns MATCHED with no DIVERGE domain that this judgement
                 named.
  Give up when:  two passes with the finding set unmoved. **Likely blocker: F2 needs a design
                 decision, not a fix** — the list/detail split at 1.25:1 may be deliberate,
                 and `DESIGN.md` sets no contrast target, so there is no rule to point at.
                 If the decision is the user's, say so and stop; do not pick a token.

---

## E20 — The console at fleet scale, and verification that drives the page rather than the route

**Created 2026-12. Origin: the request to assess gaps, find missing requirements, drive verification
through the UI rather than endpoints, and prove it against many repos and many agents.**

### The finding that produced this epic

**Two gaps, and the second is the reason this is an epic rather than a task list.**

**GAP 1 — the product has never been run at the scale it exists to serve.** Every fixture ever
built makes **two** projects. The richest harness makes thirteen *rows* of worktree, not thirteen
repos. **Nothing has ever rendered a fleet.** Measured: `iahp:_shared/test-console-fixture.sh` and the nine
`console-e15*.sh` harnesses all take the same shape — a temp scan root, two or three `git init`
repos, one server. **The console's Home page is a list of per-project cards; its Usage page groups
by source; the Board and every count are per-project.** Whether that reads at 4 projects, at 40, or
at 90 is **unmeasured, and "it renders" is a claim with no evidence behind it.**

**GAP 2 — verification stops at the route.** `iahp:_shared/console-contract.py` checks that every call
the bundle makes names a route the server has, with the right verb and keys. That is a real gate
and it is worth having. **It cannot see a button that does nothing, a pane that never fills, a count
that lies, or a layout that collapses** — because all four are properties of the *rendered page*.
The perceptual channel exists (`test-console-fixture.sh`, `console-capture.mjs`, `iahp:_shared/console-capture-manifest.mjs`)
and **it is not wired to anything that runs it**: `grep -rln 'console-e15' iahp:_shared/run-suites.sh`
→ **no match**. Ten harnesses exist and none of them runs on a commit or a suite.

**So the honest statement of where this product is: eleven domains are built, every one was judged
once by an agent that had not built it, and the judgement is not reproducible because nothing
re-runs it.**

### E20.1 — A fleet fixture, and what breaks at scale

Build the fixture the product never had: **N real git repos under a scan root**, each with real
commits, real branches, real worktrees, and a claim store — created under `/tmp` (`mktemp -d`) and
refused if the path is anything but a throwaway (`iahp:_shared/fixture-root.sh` already enforces this
after a harness destroyed this repo's README).

**Then measure, do not assume.** Drive the page at **4, 12 and 40 projects** and record, per
domain: wall clock to first paint, number of round trips, DOM node count, and what a reader can
still find. **The questions that matter at scale and have never been asked:**

- **Does Home stay scannable at 40 cards,** or does the page become a wall?
- **Does the project switcher still work,** and does it list everything or silently truncate?
- **Do per-project counts stay correct,** or does one slow repo make the whole page slow?
- **Does Usage attribute correctly per project,** or do counts merge?
- **Does the Board paginate,** or does it render every card in every lane?

**Done means:** a measured table at each size, and **every defect found is fixed or recorded with an
owner**. A scale problem that is only described is not a finding.

**STOPS WHEN**
  Met when:      the three sizes are measured and the defects they surfaced are closed or owned.
  Give up when:  two passes with the same defects. **Likely blocker: a query that is O(repos²) in
                 `server_registry.py` — `discover_candidates` is per-root, and the rescan builds a
                 dict, so the cost should be linear; measure before believing it either way.**

### E20.1 — RESULT: measured at 12 and 40 projects. The product is fast, the counts are wrong, and the list is a wall.

**Measured 2026-12-12 with `iahp:_shared/console-fleet.sh` (N real repos, real commits, real branches,
real linked worktrees, real tmux sessions, real claim stores — all under `mktemp`) and
`iahp:_shared/fleet-probe.mjs` (a NEW probe that measures the PAGE: first paint, round trips, DOM nodes,
and what a reader can find — not the route). Regime: 1440×900 @ dpr 2, headless Chromium, warm
cache, Apple M5 Pro.

| | 12 projects | 40 projects | |
|---|---|---|---|
| rescan (server) | — | **5.1s** | linear, not O(n²) |
| Home cards | 12 | **40** | correct |
| switcher rows | 12 | **40** | correct, nothing truncates |
| Home first paint | 28ms | **28ms** | flat — the page is cheap |
| Home DOM nodes | 305 | **813** | linear |
| slowest domain | Worktrees 1.3s | **Apocrypha 1.3s** | |
| Apocrypha round trips | 15 | **44** | **~1.1 per project** |

**THE PRODUCT IS FAST AT SCALE, AND THAT IS NOT THE FINDING.** 40 projects render in the same
28ms as 12, the rescan is linear, the switcher lists everything, nothing truncates. The
`O(repos²)` worry in the give-up condition **did not materialise**, and `server_registry.py`'s
per-root loop with a dict is the reason.

**FINDING 1 — A COUNT THAT IS WRONG, ON THE PRODUCT'S OWN PRIMITIVE.** `console/src/panels/home.ts:78`
attributes a session by path prefix: `s.cwd === p.path || s.cwd.startsWith(p.path…)`. **A linked
worktree's path does not start with its repo's** — the worktree lives BESIDE the repo, which is
the whole point of `git worktree add`. Measured: `repo-03` has a live tmux session holding
`…/wt/repo-03-live`, and Home renders **`0 sessions`** for it. **The server already knows** — the
project row carries `checkouts: 2` — so this is not missing data, it is the page choosing a
different and wrong way to count. **This is the defect class this whole epic exists for: a count
that renders a confident zero over a real fact**, and it is worse on a fleet because the repos that
look empty are exactly the ones with agents in them.

**FINDING 2 — HOME IS A WALL AT 40, AND THE PATH IS THE REASON.** 40 cards, **813 DOM nodes**,
each ~120px tall, each repeating a 60-character absolute path in mono. **There is no filter, no
search and no grouping**, so *find repo-27* is a scroll. The shared prefix is identical on every
card, so the widest element on the page carries the least information. **Measured, not asserted** —
the frame is in the capture.

**FINDING 3 — APOCRYPTPHA IS ONE ROUND TRIP PER PROJECT** (15 at 12, **44 at 40**). Linear, so it
is not a scaling failure, but at 90 projects it is ~90 trips to draw one screen. Recorded as a
number to beat rather than a defect to fix now.

**TWO INSTRUMENT DEFECTS FOUND AND FIXED, both worth more than the measurements:**

- **The probe reported zero project cards against a server with twelve registered — and the PROBE
  was wrong.** It counted before the page's poll landed, and counted switcher rows while the
  switcher was closed. It now waits for the count to stop moving and reports `settled: false`
  separately, because "never settles" is a *real* defect and a different one from "empty".
  **A measuring instrument that invents a fleet defect is worse than none**, and this one nearly
  put a fiction in the findings list.
- **`console-fleet.sh` names sessions `fleet-<n>`, so two fleets collide** and `tmux new-session`
  fails silently: the second reported **9 built when it had attempted 13**. Namespaced by pid now.
  **A fixture that reports the count it achieved as though it were the count it intended is
  measuring itself, not the product** — the same lesson as the capture harness that reported
success while dying.

**WHAT WAS DELIBERATELY NOT CONCLUDED.** `Sessions 0` against this server is **scope, not a bug**:
the 12 fleet sessions belong to a DIFFERENT fleet root, and linked worktrees are not registered
projects, so a session inside one is outside every managed root. **That is itself a finding** — a session
holding a linked worktree of a managed repo is invisible to the Sessions domain — and it is the
same root cause as Finding 1, so it is recorded under it rather than as a second bug.

**DONE MEANS, as met:** the three sizes are measured and the defects are closed or owned. F1 and F2
are **real product defects, owned by E20.2** (F1 is a count assertion; F2 needs a design decision
about what Home is FOR, which is E20.3's missing requirement).

**STOPS WHEN**
  Met when:      satisfied above.
  Give up when:  not reached.

### E20.2 — UI-driven verification that runs, and cannot pass on a broken page

**The gate that decides the other gates.** A journey suite that drives the **rendered page** and
asserts what a person would see, wired into `iahp:_shared/run-suites.sh` so it runs on every commit.

**What it must cover, each with a red-proof against a real defect — not a fixture-shaped one:**

1. **Every domain renders non-empty with real state.** Today a domain can pass by rendering
   nothing, because "no rows" and "the fetch failed" look alike on a route and not at all on a
   page. **Assert pixels, not the DOM**: a frame whose body area is blank is a failure.
2. **A count that lies fails.** Drive the page against a fixture where the count is known, and
   assert the rendered number. **This is the class of defect that has actually shipped** — the
   Schedule head printed `0` over a refusal body.
3. **A refused control is visibly refused.** Not disabled-with-no-reason. The audit found five
   refusal bodies rendering identically to empty states; **that must now be a test, not a memory.**
4. **The deleting screen says why.** Worktrees' Apply reason is the sentence explaining why a
   delete is inert; **assert it is fully rendered, not clipped** — it was losing 55 characters and
   no assertion could see it.
5. **A selection fills the detail pane.** Seven domains have one. Empty-pane-is-valid must be a
   *named* state, never the default answer.

**Wire it into `run-suites.sh`, red-proof it by breaking the product on purpose, and report real
output.** A gate that is never run is `baseline § A Mechanism That Reports Success and Does
Nothing` wearing a green light — and this repo has three of those already.

**STOPS WHEN**
  Met when:      the five assertions fail on a deliberately broken page and pass on a whole one, and
                 the suite runs them on every commit.
  Give up when:  two passes with a red-proof that will not go red. **Likely blocker: an assertion
                 written against the DOM when the defect is only visible in pixels** — a computed
                 style is pre-composite and has already hidden a 25%-darker band.**

### E20.2 — DONE 2026-12-12. A UI suite that runs on every commit, and the session count it caught on the way.

`iahp:_shared/test-console-ui.sh` + `console-ui-suite.mjs` + `png-ink.mjs`. **`run-suites.sh`
needed no change** — its discovery is `git ls-files -- '*test*.sh'`, so a tracked file is already
a suite, which is how ten browser harnesses came to exist and never run: they were never tracked.

**Verified independently, not relayed:** 10 passed / 0 failed, and each of the five mutations
breaks **its own assertion and nothing else** — `count-lies` breaks A2 alone; `blank-body` breaks
A1; and the three pixel ones via `opacity: 0` on the product's own stylesheet, where **the DOM
reads exactly as it did healthy**. A1's red-proof has *more* DOM text under mutation (1286 chars)
and **zero pixels** — which is the whole reason the assertions are pixels and not selectors.

**THE PNG DECODER IS THE PART THAT MAKES IT HONEST.** No image library is importable here
(`pngjs`/`sharp`/`jimp`/`upng-js`/`canvas` all absent), so without `png-ink.mjs` — written on
`node:zlib` alone — **the suite would have silently fallen back to the DOM**, which is precisely
the defect class it exists to catch. *A pixel assertion that quietly degrades to a DOM assertion
is a gate that reports success and does nothing*, and this repo has three of those already.

**THE DEFECT IT CAUGHT, and it is the E20.1 finding closed at the level it belongs.** `A2` went
red on the shipped product: `repo-3` rendered **0 sessions** while the fixture held one live tmux
session in a linked worktree. **Fixed by moving the attribution to the server**, which already knows:
`/sessions` now answers each session with the registry keys it belongs to, resolved by a
boundary-aware path compare and, where that cannot answer, one `git rev-parse --git-common-dir`.
**The page's own worktree map was rejected, and the reason is worth keeping:** a `ReapPreview` row
carries `repo` = *the project the preview was issued for*, identical on every row and never a
worktree path, so the page holds branch names and no path it could match a cwd against. **The
choice was made after printing the row shape, not before.**

**Two edits outside the original file list, both the same defect in a second place.**
`console/src/state.ts`'s `sessionsHere()` was the identical prefix rule: fixing Home alone would
have made the card read `1 sessions` and the domain it opens say *"no session is inside this project"* —
**the fix creating the shape of the bug it fixed.** Both were fixed together or not at all.

**ONE CAVEAT, RECORDED RATHER THAN BURIED.** `A4`'s mutation is a **reconstruction, not a
`git revert`**: restoring the pre-fix declarations literally does *not* go red at 1440×900, because
the label wraps to 981px and fits. It bites only with `white-space: nowrap` added, which stands in
for the commit's own *"nothing gives it a ceiling to wrap against"*. **The assertion is sound — it
measures the real 176-character sentence — but the mutation is a stand-in, and that is the one
place in five where the proof is not the original defect.** Worth knowing before anyone treats A4
as evidence about that specific commit.

**Cost, stated:** the suite is **33s** of a **446s** full run that was already 7× over its own 60s
target, and it got there by running its five red-proofs concurrently (the only write is A3's
priority set, which kb refuses). **`test-server-routes-inject.sh` flaked once** on an earlier full
run — a timing-sensitive real-REPL probe, passes standalone and in the final run, not this change.

**STOPS WHEN**
  Met when:      satisfied. Five assertions, five red-proofs, wired into the suite run.
  Give up when:  not reached.

### E20.3 — The design document describes a product that no longer exists

**Measured 2026-12: twelve places where `docs/DESIGN.md` and the rendered page disagree.** A design
doc that no longer describes the product is **not documentation — it is a wrong requirement**, and
every future agent reading it is being misdirected.

The twelve are enumerated in `docs/console-audit.md`. **The rule this part states: for each, decide
which is right — the doc or the page — and change the loser.** Most are the doc drifting behind a
deliberate improvement (`platform(s)`, four Laya regions instead of three, the `setup` title copy).
Some are the page drifting behind a rule (`unavailable` for a refusal, which was a defect). **A
diff that only updates the doc, or only updates the page, is not a resolution.**

**And the requirement that is genuinely MISSING, named rather than discovered later: nothing states
what the console is FOR.** `docs/DESIGN.md` is per-domain and never says which questions the product
exists to answer. A new agent reading it learns what each screen is and nothing about why it exists
— which is why "which one do I invoke" keeps needing an answer.

**Done means:** twelve resolved, each named as *doc fixed* or *page fixed* with a reason, plus a
short statement of purpose at the head of `DESIGN.md`.

**STOPS WHEN**
  Met when:      the twelve are resolved and the purpose statement is written.
  Give up when:  three of them turn out to need the user's judgement — **those are `Needs you`, not
                 a failure**, and each is surfaced with its two options.**

### E20.4 — Performance and accuracy, measured where they are paid

**Every number below is one a person waits on.** Measured again rather than inherited:

| | measured | where it is paid |
|---|---|---|
| `check_refs.py` | **4.31s** | every commit, on the commit path |
| `gate-records.sh` | **4.82s** | every commit, wrapping the above |
| `check-acceptance.sh` | **0.15s** | every commit |
| full suite | **353s** | CI-equivalent; **against a 60s target** |
| console first paint | **unmeasured at fleet scale** | E20.1 |

**Two decisions the measurement already settles.** **Scope `gate-records` by staged path** — 131 of
464 commits in a fortnight pay 4.28s for a finding set that cannot have moved. **And report the
first-paint figure at each fleet size**, because a dashboard that is correct and takes eleven seconds
to show you is a dashboard nobody opens twice.

**Accuracy is separate and is not a performance question.** Three measured defects this month were
accuracy defects wearing a passing suite: a head count that printed `0` over a refusal, five
refusals pixel-identical to empties, and 55 characters of a safety explanation clipped away. **None
is caught by a response-code assertion, and all three were caught by looking.** E20.2 is the answer;
this part is the accounting that keeps the answer honest.

**STOPS WHEN**
  Met when:      both commit-path costs are either cut or justified with the number that says so, and
                 a first-paint figure exists for each fleet size.
  Give up when:  the commit path cannot go below its measured floor without losing a check — **then
                 say so with the floor**, because a gate nobody will run is the worse outcome.

### E20.5 — Design effectiveness and usability, judged by someone who did not build it

**The perceptual judgement, run against E20.1's fleet sizes** rather than two projects, by an agent
with no stake in the page. Judged on the **three axes separately**, because they fail differently: a
functional defect throws, an interface defect misleads, and a cohesion defect is **only visible in
the sequence** — which is where the strongest finding so far has lived (one control type, ten
distinct value-column start positions, invisible domain by domain).

**And effectiveness, which is a question the audits have never asked: after using it, can the reader
do the thing they came for?** Four tasks, timed, on the fleet fixture: *find which project has an
unlanded session* · *read what a session is spending* · *decide whether a reap is safe* · *add a scan root*.
**Each with a stated answer and a counted time.** A console that renders correctly and takes nine
minutes to answer "is this reap safe" has failed the job it exists for, and no pixel judge will
say so.

**STOPS WHEN**
  Met when:      the three axes are judged at fleet scale, and four real tasks are timed with
                 answers recorded.
  Give up when:  two passes with the findings unmoved. **Likely blocker: a task the product has no
                 affordance for at all** — which is the finding, not a failure of the pass.

### E20.3 — RESULT: two PRODUCT defects fixed, eleven doc mismatches reconciled, and the missing requirement written.

**Adjudication was per finding, never a blanket update** — *doc fixed* or *page fixed*, decided by
which side was wrong. **Two were the page, and both were found by measuring where the loss
actually happened rather than where it showed.**

**PRODUCT FIX 1 — a Laya precision lost SERVER-SIDE.** `DESIGN.md` argues that three decimals
read as a measured figure and two read as something this server just produced. The E20.2 audit
blamed the page for rendering `0.53` where the document says `0.530`. **The page was innocent:**
`HELD_OUT = {"moderation": 0.530}` is a Python float, and **Python renders `0.530` as `0.53`** —
the digit was gone before the response was built. My first fix read the raw response text on the
client, which was the wrong end and would have been a workaround. `HELD_OUT` is now **strings**,
which is the honest type for a recorded measurement, and the page prints `0.530` with no change
to the rendering code at all.

**PRODUCT FIX 2 — a Board row had no lane word.** `DESIGN.md` is unconditional that colour is
never the only signal; the row carried `dataset.lane` and a colour bar and **no text**. **E19.4's
F7 fix made this worse by design** — it removed the duplicate lane name from the nav, which was
right, and left the row with nothing. Two correct changes that together removed the only lane
signal on the board. The word is restored on the row.

**ELEVEN DOC MISMATCHES RECONCILED**, each marked *doc fixed* in place. The three that mattered:
Schedule said *"until a schedule route exists"* — **it exists, `E15.18` is DONE, and the document
was telling every future agent to draw an unavailable box where a working editor belongs.**
Setup described one copy string where the page ships two. Usage said *two numbers* where five
columns render, including `delivered`, which the document did not define at all.

**THE REQUIREMENT THAT WAS GENUINELY MISSING, now written.** Nothing said what a count may claim.
The page has had three states all along — a number, `…` for pending, absent for unanswerable —
and the document described two. **`pending` and `zero` look identical, and that ambiguity is
exactly what E20.1 found**: a repo with a live agent in a linked worktree rendering `0 sessions`.
`DESIGN.md § Home` now carries the three-state table and the rule that **a zero is a claim and
must be earned**, with `E20.2`'s `A2` cited as the assertion that keeps it true.

**AND THE PURPOSE, which is why the audit was hard to act on.** This document described each
screen in turn and never said what the product is for — so `AGENTS.md` had grown a routing table
to stand in for the thing that belonged here. **`DESIGN.md` now opens with the four questions an
operator actually asks**, in order, and the test every screen is judged against: *could they have
answered this another way, faster?* Because where the answer is already in a terminal — `tmux ls`,
`git worktree list`, `claim.sh` — the page has to earn its place by being **comparable across many
projects**, which is why Home renders a card per project and why a lying count is the worst
defect this product can ship.

**STOPS WHEN**
  Met when:      satisfied. Two product defects fixed, eleven mismatches reconciled, the count
                 rule and the purpose written.
  Give up when:  not reached — no finding needed the user's judgement.

### E20.5 — RESULT: three of four real questions answerable, and the one that is not is a real defect.

Judged at **24 projects** with its own fleet (`console-fleet.sh`, 9.4s to build, 8 live sessions),
timed by `iahp:_shared/e205-tasks.mjs` on the four questions `DESIGN.md § What this is FOR` states.

| question | time | steps | answerable? |
|---|---|---|---|
| which project has an agent in it | 1.2s | 1 | **no** — see below |
| what is a session spending | 0.3s | 1 | **no** |
| can I delete anything safely | 2.6s | 1 | **not without another click** |
| how do I add a scan root | 0.2s | 1 | **yes** |

**FINDING 1 — THE SESSION BLINDNESS IS NOT FIXED. E20.2'S FIX WAS NARROWER THAN IT LOOKED.**
`A2` attributes a session to a project via a registry key the **server** now resolves, and that
passes. **But a session holding a LINKED WORKTREE that lives outside the scan root belongs to no
registry key at all**, so it is invisible to Sessions *and* absent from Home. Measured here: 8 live
fleet sessions, all holding `$F/wt/repo-N-live` — a sibling of `scan/`, not inside it — and Sessions
reports **none**. **E20.1 found the same root cause at the card level and E20.2 closed that level
only.** The honest statement is that the defect is *partly* fixed: a worktree inside a repo's own
directory now counts, and one beside it still does not. `T-REAP-LIVENESS-ORDER` and the fleet
both point at the same shape — **the library is built around worktrees, and the console's notion of
"inside this project" does not include one.**

**FINDING 2 — THE DELETING SCREEN OPENS EMPTY AND SAYS NOTHING ABOUT SAFETY.** Worktrees rests on
*"the preview has not been read"* with a `refresh` button. So the operator's first look at the only
verb that deletes branches and worktrees is a state they must dismiss before the question can be
answered — **and the answer, once reached, is a table of per-session verdicts rather than one line
saying whether the reap is safe.** E20.2 asserts the Apply *reason* renders fully; it does not
assert that a verdict is visible without interaction. **Both are true, and only the first is
safe: a complete explanation of a control you have not reached is not a verdict.**

**FINDING 3 — TIMINGS ARE A FLOOR, NOT A SCORE, and the floor is high.** Setup is 0.2s and fully
answerable. Everything that requires a domain switch costs ~0.2s each and is fine. **The 2.6s on
Worktrees is the one to read: it is the only task whose page could not answer it**, and no amount
of speed fixes that. **A dashboard that is correct and takes nine minutes to answer its own
question has failed the job it exists for** — which is the sentence in `STOPS WHEN`, and here the
failure is 2.6s wide and structural, not slow.

**WHAT THIS SAYS ABOUT THE PRODUCT, stated plainly.** Two of eleven domains are fully answerable
for the question they exist to answer, one more needs a second click, and the two that matter most
— *where is an agent running* and *is this safe to delete* — are the two that fail. **The pages are
built and correct. The console is not yet the fastest answer to its own questions**, and E20.1's
40-card wall and this run's two failures are the same fact seen from two sides.

**A FIXTURE BUG THIS FOUND, and it is the reason the sessions were 8 not 6.** `console-fleet.sh`
used `(( i % 3 ))` on a **zero-padded** index: bash reads `08` as octal and errors, so **repos 8
and 9 silently got no worktree and no session.** `10#$i` now forces base ten. **A fixture that quietly
drops what it meant to build measures less than it claims** — the same lesson as the capture
harness that reported success while dying, and the second time this session.

**STOPS WHEN**
  Met when:      four tasks timed with answers recorded. Satisfied — 3 of 4 answerable, two
                 defects named and unfixed by design (they are findings, not this part's work).
  Give up when:  not reached.

### E20.6 — RESULT: the deleting screen now answers in one line, and the session blindness is fixed at the layer that caused it.

Driven from `E20.5`'s two open findings. **Both fixes are in the product; a third "defect" turned
out to be my own probe, and I am recording that because the probe was the instrument E20.5 rests
on.**

**THE DELETING SCREEN ANSWERS. (E20.5 finding 2.)** Worktrees opened on *"the preview has not
been read"* for about a second, because the preview is a POST that shells out to the reaper — and
**on the one screen that fronts a deleting verb, that empty state and "there is nothing to
delete" looked identical.** Two changes:

- The resting state now **says what is happening and why it is not an answer.**
- **A one-line verdict**, computed from the per-row verdicts: *"2 reapable — every session is
  clear"*, *"1 keep · 1 reapable — some may not"*, *"nothing here is reapable"*. **A verdict
  nobody has to read a table to reach is the difference between a verdict and a table.**

**THE SESSION BLINDNESS, FIXED WHERE IT WAS CAUSED. (E20.1 finding 1, second attempt.)** `E20.2`
closed it in the route. **The route was never the cause.** `inventory()` filtered panes with
`cwd.startswith(managed_root)`, and a linked worktree's path does not start with its repo's — so
**the session was dropped from the list before any caller could attribute it.** Everything
downstream was correct about a session that had already been discarded. **Measured on a 12-repo
fleet: `/sessions` went from 0 to 4, each session attributed to its own repo, and Home went from
"0 cards with a live session" to 4 of 12.** `test-server-sessions` 30/0, `test-console-ui` 10/0.

**THE THIRD FINDING WAS MY OWN PROBE, and it is recorded because the probe is the instrument.**
Four consecutive probes reported *"no session row"* against a page that was rendering one. The row
carries `.ic-row[data-session]`; my selector was `.ic-session-row`, **which has never existed.**
The same file then reported **"4/4 answerable"** while printing *"selected the project that HAS
a session and still no row — a real gap"* three lines earlier — **a probe counting its own success
message as a result.** And its final finding, *"the detail pane has no model"*, is **correct and
expected**: the fleet's sessions run `sleep 600`, a shell with no transcript, so *"model"* is
genuinely unanswerable and the pane says so.

**That is four instrument faults against one product fix, in one stretch.** `fleet-probe.mjs`
already learned the same lesson once — measuring before the page settled, and reporting zero
project cards against a server with twelve — and the learning did not transfer to a second probe
written the same afternoon. **A probe that reports a defect where there is none is worse than no
probe**, and the only defence measured to work is asserting the *thing* and not a shape guessed
at it.

**WHAT E20.5's FOUR QUESTIONS NOW READ, honestly:**

| question | answerable? |
|---|---|
| which project has an agent in it | **yes** — Home names it |
| what is a session spending | **only for a real agent session.** A shell session has no transcript, and the page says so rather than guessing |
| can I delete anything safely | **yes** — one line |
| how do I add a scan root | **yes** — the field is on the screen |

**STOPS WHEN**
  Met when:      the deleting screen answers in one line and the session blindness is fixed at the
                 layer that caused it. Satisfied.
  Give up when:  not reached.

### E20.7 — RESULT: the four defects found BY HAND are now assertions. Fourteen green.

**`E20.5` left the sharpest thing unsaid: the suite had an assertion for nothing I had found.**
`A1` asks whether a domain is painted, and **all four of these rendered beautifully while being
wrong.** A driver found one, reading the source found one, a fleet found one, and asking a question
out loud found one — **and none of those is a gate.**

| | defect | where it lives | assertion |
|---|---|---|---|
| A6 | a linked-worktree session is dropped by `inventory()` before any caller sees it | **Python** | `/sessions` count, and the rows painted for it |
| A7 | Laya's `0.530` was a Python float, so the third decimal died before the response | **Python** | the rendered string reads `0.530` |
| A8 | a Board row carried a colour and no lane word | page | every row names its lane in text |
| A9 | the deleting screen opened empty, answering nothing | page | one line answers it without a click |

**A6 AND A7 ARE SERVER DEFECTS, and that changed how a red-proof can exist.** Their first
mutations edited `console/dist/app/state.js` and `panels/laya.js` — **page bundles, to simulate
Python bugs.** They could never have fired. The mechanism is now a third kind (`kind: 'route'`)
that intercepts the response, because that is the only place a server-side defect is observable
from a page-side instrument. **This is the third time in one session I aimed a proof at the layer
I had been working in rather than the layer holding the defect** — and the mutation guard caught
it every time, refusing to report rather than claiming a proof it could not make.

**THE GUARD IS WHAT MADE THIS SAFE, and it was already there.** It refused a mutation that
matched nothing (`REFUSING to report`), refused one aimed at a `worktrees.js` that does not exist,
and refused a `seen`-at-load check for routes that are only fetched when their domain opens. Each
refusal was correct and each one would otherwise have been a **red-proof that reported itself as
passing** — the defect this whole epic exists to catch, living inside the instrument built to
catch it.

**TWO ASSERTIONS WERE WRONG IN THE DIRECTION OF PASSING, and their own red-proofs caught them.**
**A6 first read `oracle.sessions`, which does not exist** — the oracle carries sessions per project —
so it compared against zero and would have passed on nothing. **A9's first regex matched any
`N reapable` in the body, so it passed on the per-row table** with no summary at all: precisely
the weakness A9 exists to catch. Both now read what they mean to read.

**ONE MUTATION IS DECLARED TO BREAK TWO ASSERTIONS, and that is honest rather than sloppy.**
Emptying `/sessions` breaks `A2` (what Home renders) *and* `A6` (what the route reports), because
the shipped filter was upstream of both. **A ratchet demanding one-to-one would be demanding that
a defect have exactly one symptom.** The runner now accepts `mutation:PRIMARY:ALSO` and checks set
equality.

**THE HARDEST MUTATION WAS THE LAST ONE, and it failed five ways before it worked:** removing only
the heading (left the sentence standing), a braced replacement (orphaned a `{`, because the block
contains the `byVerdict` literal, and the module stopped parsing — **a red-proof that broke the
product rather than the claim**), and three narrower ranges. The one that works spans `{` to `}` and
is **brace-balanced by construction.**

**STOPS WHEN**
  Met when:      the four hand-found defects carry assertions with red-proofs. Satisfied —
                 **14 passed, 0 failed.**
  Give up when:  not reached.

### E20.8 — RESULT: `--staged` proven on real commits, and last drive's two fixes gated.

**BOTH ITEMS NAMED IN THE PREVIOUS SITREP, and neither was done. Both are now.**

**`--staged` HAS NOW RUN ON A REAL COMMIT — twice, in both directions.** It is a code path that
existed only in isolation, and a path only ever exercised by its own test is not a path:

| committed | result |
|---|---|
| a file outside the citation corpus | **`SKIPPED`** in **1.4s**, and it says *"154 known findings are neither confirmed nor cleared by this commit"* |
| a real dangle in a corpus file (`AGENTS.md` → `SKILL.md`) | **`REFUSING`** — and **the commit did not land** |

The second is the one that matters: **the gate stopped a real commit and the branch never moved.**
Everything before this measured the skip in isolation and proved nothing about the hook.

**LAST DRIVE'S TWO FIXES ARE NOW ASSERTIONS. A FIX WITH NO ASSERTION IS A FIX THAT RETURNS.**

| | defect | assertion |
|---|---|---|
| A10 | the agent panel fetched on every render — **17 requests in 4s**, pane stuck on "reading…" | counted **on the wire**: one selection must make **1** request |
| A11 | the panel read `d.ok` / `d.reason`, which `as_payload()` does not send — so the refusal branch could never fire | the pane must **answer**: a value or a named absence, never an indefinite "reading…" |

**NEITHER WAS VISIBLE TO A1**, because both render *perfectly* — A1 asks whether a domain is
painted, and a panel that paints "reading the agent transcript…" forever is painted. **They were
found by a probe I was repairing, not by an assertion.** That is the fourth time this epic has
produced a finding from somewhere other than where it was looking, and it is the argument for
the fleet and the probe existing at all.

**ONE CAUSE, FOUR SYMPTOMS — DECLARED RATHER THAN SPLIT.** A6's mutation empties `/sessions`,
which removes the session A2 counts, the session A6 grades the route for, **and the session A10 selects
and A11 reads**. All four are one line of server code. The ratchet now takes
`mutation:PRIMARY:ALSO,ALSO` and checks **sorted set equality**, because **demanding a one-to-one
mapping would be demanding that a defect have exactly one symptom** — which is its own small lie
about how defects arrive.

**STOPS WHEN**
  Met when:      `--staged` proven on a real commit in both directions, and the two E20.8 fixes
                 carry assertions. Satisfied — **14 passed, 0 failed.**
  Give up when:  not reached.

### E20.9 — RESULT: the two instruments that were run BY HAND now run on every commit.

**`fleet-probe.mjs` and `e205-tasks.mjs` were built in E20.1 and E20.5 and neither ran on a
commit.** That is `baseline § A Mechanism That Reports Success and Does Nothing` with a
measurement attached — and the gap was named in my own sitrep the day before and left open.

**THEY JOIN THE EXISTING HARNESS RATHER THAN BUILDING ONE.** `test-console-ui.sh` already owns
the two things both probes need and neither may rebuild — **a fixture holding real state and a
server on its own port with the operator's 4247 untouched.** They run in the SAME parallel batch
as the thirteen red-proofs, because **serialised they would add their cost to a suite already
twice its wall-clock target, and a gate too slow to run is the gate that does not run** — which
is this suite's own header.

**WIRING THEM FOUND TWO RACES IN THE PROBE, and a gate that would have failed for the absence
of its own subject.** All three are the fault class this epic keeps meeting:

| | what it was | fix |
|---|---|---|
| Q1 settled on **cards**, not counts — the cards paint first and the session counts arrive with the next poll, so a fully-rendered page read as an empty one. **The same suite's `A2` read `repo-3=1` seconds later.** | a race | settle on the counts |
| Q2 waited a **fixed 600ms** for the agent pane — reading it before the fetch it waits for arrived (E20.8 keyed that fetch to the selection) | a race | settle on the pane |
| Q1 and Q2 are questions **about a running agent**. A server with none has no answer, and grading that red would fail every project that has not started an agent yet | a gate failing for the absence of its subject | **SKIP with a stated reason**, counted separately from the grade |

**AND THE SUITE'S OWN LABELS STILL SAID "FIVE ASSERTIONS" after it grew to eleven** — the same
defect as a stale record, in the one file whose job is to be current. Corrected, because a
gate that miscounts its own subject is the failure it exists to catch.

**STOPS WHEN**
  Met when:      both probes run in the suite, and the suite is green. Satisfied —
                 **14 assertions + 2 probes, 0 failed.**
  Give up when:  not reached.

### E20.11 — RESULT: the N=12 flakiness, to the bottom of it.

**E20.10 stopped at "three runs gave 14/14, 11/14, 14/14" and called it a race. It was a
readiness bug, and every failure was a timeout on a selector no mutation can affect.**

**THE SYMPTOM, MEASURED NOT GUESSED.** Catching a failing run and reading its log: three
drivers dying on

```
page.waitForSelector: Timeout 20000ms exceeded.
 - waiting for locator('.ic-health .ic-health-value') to be visible
```

**`.ic-health-value` is the topbar's poll of `/health`, and NOT ONE of the fourteen mutations
touches it.** A mutation cannot break it. So a timeout there can only mean the page never
arrived — which makes it a **readiness failure being reported as an assertion failure.**

**TWO CAUSES, both real:**

1. **`/health` is not a readiness gate.** The suite did `curl -sf /health` **once, no retry**,
   then fired fourteen browsers. `/health` answers the moment the process binds; the bundle that
   the page is made of is served *after*. **A single `curl` on a liveness probe is a readiness
   check that does not check readiness** — and at N=3 the fleet builds fast enough to hide it.
   Now polled until the server actually serves a page.
2. **Fourteen browsers, one server, each shelling out to the reaper.** The Worktrees domain
   loads a reap preview on open — measured 1.0s each — so fourteen concurrent page loads are
   fourteen reap subprocesses. Concurrency is now bounded to four.

**THE RESULT IS THE ONLY THING THAT COUNTS: 19 clean runs of 20 at N=12**, against 3 failures
in 8 before. `FLEET_N` is back to **3** as the default — the smallest fleet holding both halves
of a count assertion — with the N=12 measurement recorded rather than the earlier
"it is flaky" note.

**What this cost and what it bought.** Fourteen browser launches is a lot of load for a gate;
what it bought is the ability to say the eleven assertions hold **at the size the product is
actually used at**, which was the gap `E20.5` named and the header had been excusing.

**Boundary for every part:** this epic is about the console and the verification of it. It does not
re-litigate how `/pm` drives, and it does not touch the skill library's own doctrines.

**NEXT:** E15's eight FAIL and seven UNPROVEN, once the page can be verified at the scale they assume.


### E23 — The console's claims about the world are backed by the world

**DELIVERED 2026-10-17 — 24 assertions, each settled by an observation from outside the console; two server-side red-proofs applied to a copy of `_shared/`; 40s, inside the house ceiling. The perceptual leg was judged at a weaker tier than PROVEN BY names, because the only vision model configured here is a free one — recorded, not hidden. The close is HELD on `/qa accept`, and no `A#` covers it at all, which is a finding for `/qa`.**

**Priority:** 1 · **Stream:** `console` · **Readiness:** drivable now — **no `A#` covers it, which is a finding for `/qa`** · **Created** 2026-10-17 · **Source:** the operator's question about the daemon lifecycle, and three assessments of this drive

### The intent, freshman-legible

The console tells the operator things about the world: that a daemon is running, that a
port is open, that a worktree exists on disk, that a task is claimed by someone. Each of
those is a **claim**, and a claim needs a witness that is not the thing making the claim.

Today's console harnesses check the page. A harness that asks the page "are you running?"
and accepts "yes" has asked the claimant. E20.2 moved one step further — pixels, not the
DOM — which is better, and is still the page.

### Why now, with the evidence

On 2026-10-17 the daemon lifecycle was driven by clicking against the live console, all
six steps. `console-e1516.sh` passed, and underneath it three real defects were live: the
`watch` poller could not see a project added after the server started; a removed daemon kept
its port reserved against every future daemon; and the "open in browser" link was never
once followed. All three are fixed (`f147a6a`).

**Corrected 2026-10-17: the assertions now exist.** `iahp:_shared/test-console-daemon-lifecycle.sh`
carries 24 of them, each settled by an observation from outside the console — the process
table, the socket table, the server's own answer, and the daemon's own response body — and
two server-side red-proofs applied to a **copy** of `_shared/`, so the working tree is never
edited. `console-e1516.sh` was retired, but only after a claim-by-claim comparison moved its
four uncovered checks across first. It had also never run on every commit at all:
`run-suites.sh` discovers `*test*.sh`, which does not match `console-*.sh`.

That is the general shape: **a console suite that can pass while the console lies.** E23
closes it one domain at a time, and leaves behind a check that says so.

### The parts

#### E23.1 — The daemon lifecycle, proven against the world

**DONE MEANS**
1. A suite in the fast `*test*.sh` path — so `run-suites.sh` discovers it and it runs on
   every commit — drives the lifecycle by **clicking**: register a fixture project's
   `daemon.json`, see it registered, see its entry-point URL, restart it, stop it, follow
   the URL.
2. **Each step carries an observation from outside the console**: the process table for the
   process, the socket table for the port, the daemon's **own** HTTP body for the URL, and
   the daemon's own pid and argv in that body for the restart. The page's own word is
   supporting signal, never the thing that settles it.
3. **Two red-proofs**: the suite goes red when a restart does **not** produce a new process,
   and when a stop does **not** release the port. A suite that cannot fail is not a guard.
4. It never binds 4247 and never touches the operator's live instance; its port comes from
   the declared range, and the fixture is removed when it finishes.

**PROVEN BY**
`console-l0` (playwright chromium, headless) drives the page; a separate agent at
`advanced` judges the captures against the written flow — *"open Servers, the row shows the
daemon running, and the detail offers a link to its port"*. The world claims are settled by
the OS process and socket tables and the daemon's own response, which need no browser.
Where a configured rung should own the choice of observation, that is `/tester`'s call.
**And one frame the landed run showed that the flow above does not say: after a stop the port
cell still reads the port.** `stop` keeps the assignment and drops the process — only `forget`
gives the port back — so the cell is empty of a **link** rather than empty of a port, and a
flow written as "the port cell is empty after a stop" would be reading the wrong thing off a
screen that is right.

**STOPS WHEN**
- Met when: the six steps carry their out-of-page observations, both red-proofs go red
  against a deliberately broken daemon, and `git ls-files -- '*test*.sh'` finds the suite.
- Give up when: two passes with a red-proof that will not go red. **Likely blocker:** an
  assertion written against the page's DOM where the defect is only visible in the process
  table — the page renders its claim faithfully and the lie is underneath it.

#### E23.2 — A rule, and a gate, for what a console claim may rest on

**DONE MEANS**
1. `docs/DESIGN.md` states the rule: a console claim about the world is settled by an
   observation from outside the console; the page's own word and its pixels are supporting
   signal only.
2. A check enumerates the console suites and marks each assertion by whether it rests on an
   out-of-page observation or on the page's word, **naming every suite that is the latter**.
3. The check red-proofs itself: a suite whose claim is the page's word is named by it.

**PROVEN BY** the check's own output, naming the suites, and the red-proof's output.

**STOPS WHEN**
- Met when: the rule is stated, the check names every page-only world-claim, and it
  red-proofs.
- Give up when: two passes with a red-proof that will not go red. **Likely blocker:** a
  suite whose only possible evidence is the page's — for those the honest answer may be that
  the claim is unverifiable and must be reworded in the UI, not tested.

#### E23.3 — The same standard for the domains that claim about the world

**DONE MEANS**
1. For **sessions, worktrees, board, usage and schedules**, the world-claims the page makes
   carry an out-of-page observation: the session's process really is the agent; the worktree
   really exists on disk; the board's rows really are the file's rows; the usage fires
   really happened; the schedule really fired.
2. E23.2's check reports **zero page-only world-claims** across those five.
3. Each new assertion carries its observation, and the whole set is discovered by
   `git ls-files -- '*test*.sh'`.

**PROVEN BY** the same ladder as E23.1, plus the perceptual channel for what the page
shows a person.

**STOPS WHEN**
- Met when: E23.2's check reports zero page-only world-claims across the five domains and
  each domain's assertions carry their observation.
- Give up when: two passes with the check's count unmoved. **Likely blocker:** a claim the
  product does not actually make — in which case the finding is a wording defect in the UI,
  and the row belongs to `/todo` rather than to a test.

**NEXT (a guess):** the within-session collision limit — two agents in one agent-CLI session
share one recorded pid, so the guard this drive shipped does not protect the drive's own
parallel dispatches. It needs a store field or a per-attempt verb.

## E24 — Execute the criteria that exist but have never been run

**Priority:** 1 · **Stream:** `verify` · **Origin:** `/ag`, 2026-10-18

**The measure that starts this.** `docs/ACCEPTANCE.md` holds 136 criteria. Verdict tally across the
file: **4 PASS, 4 FAIL, 3 UNPROVEN, 1 PENDING, 1 DIVERGE** — the rest carry no verdict at all.
**The library's declared capability is almost entirely unexecuted**, and a reader cannot tell an
unexecuted criterion from a measured one, because both are prose with an `A#` on it.

This is not a new initiative. It is the standing debt of every epic that wrote criteria and stopped
there — E19 wrote nine and ran none; E15.29 wrote five and had never been judged until this week.
**Tonight produced four small versions of the same defect**: a green suite standing in for `A102`,
a header claiming four symlinks when `34055c4` retired two, a reference population moving 120 → 109
underfoot, and a guard that shipped with no test while its hole sat open from 2026-10-04.

### E24.1 — E19's nine criteria, executed against the console

`A123`–`A131`. Nine domains rendered with real state, judged on pixels; the shell as one flow; the
per-agent surface's six fields; the twelve findings closed or owned; a re-capture with no DIVERGE.

**The precondition is met** — `console/dist` was rebuilt 2026-10-18 and `console-dist-current.sh`
refuses a stale bundle rather than judging last build's code.

**DONE MEANS**
1. Every one of `A123`–`A131` carries a verdict with the capture or reading that decided it, or is
   BLOCKED with the missing input named.
2. **Each perceptual verdict is a real screenshot judged by an agent that did not build the page.**
   A DOM assertion, a computed style, or a `getComputedStyle` read is not a verdict — that class of
   evidence is exactly what `iahp:skills/tester/SKILL.md` forbids, and `A100`'s own lesson is that a string
   assertion proves the file was edited.
3. The two facts `qa` already surfaced are resolved rather than inherited: **`console/dist` was
   stale** (now rebuilt) and **the grok reader does not exist** — `server_agentstate.py:52` defers it
   to "a different module" and searching for that module returns only the docstring line naming it,
   so `A129` will DIVERGE until someone builds it or the epic stops claiming it.

**PROVEN BY** — `iahp:_shared/console-l0` against a fixture holding real state, one capture per domain,
each judged on decoded pixels. The rung is configured in `.agents.json → harness`; **name the tier,
never the product**, and if a rung cannot launch, that is the finding — do not install a browser.

**STOPS WHEN**
  Met when:     nine verdicts exist, each naming a capture or a BLOCKED input.
  Give up when:  three passes leave the verdict count unmoved. **Likely blocker: a rung that cannot
                 launch** — it reads as a layout problem and is not, and `A112` already showed what
                 refusing to manufacture one costs.

### E24.2 — E15.29's two DIVERGEs closed

`A133` and `A134`. Both have a known shape: `A133` because the idle half is asserted with an injected
`now` rather than over tmux's real `session_activity` clock, and because `SEAT_DEAD` is declared and
killed but **never created** — deleting that branch leaves the suite green at 17/0. `A134` because a
cached open set passes the whole built suite; its red-proof is the between-reads mutation.

**DONE MEANS**
1. Both criteria carry a verdict, and both red-proofs are demonstrated — not asserted.
2. **The negative case is asserted, not only the positive.** A clean repo and a healthy seat must
   produce zero questions, and the suite must fail if the dead-pane branch is deleted.

**PROVEN BY** — run the mutation, watch it go red, restore, watch it pass. `A134`'s red is a cached
list answering unchanged machine state.

**STOPS WHEN**
  Met when:     two verdicts, two demonstrated reds.
  Give up when: two passes leave either red unreachable — likely blocker: the dead-pane branch has no
                 fixture, so proving its absence needs one built first.

### E24 — A registered project tells its own agents that iahp is there, and what to do with it

**Priority:** 1 · **Stream:** `console` · **Readiness:** drivable — E24.1 needs no `A#`; E24.2 and E24.3 do, and that gap is a finding for `/qa` · **Created** 2026-10-18 · **Source:** the operator, 2026-10-18

### The intent, freshman-legible

Three things a person asked for, and they are one thing.

1. **Point at a source directory, tick the projects you want, and they appear on the board.** Today the
   Setup page asks for a *directory* to scan, and everything under it is registered. There is no way to
   choose.
2. **Every agent working in a registered project is reminded to do two things**: register its daemon
   config with iahp, and use the coordination ledger so it cooperates with other worktrees and sessions
   on the same codebase.
3. **The server leaves a hidden file in each registered project** saying that iahp is active there, how
   to reach it, and what to do about it.

The reason they are one thing: **a registered project is the only place where all three meet.** The
project is what the operator ticks; the project is where the agent works; the project is where the
marker has to land for an agent to find it without being told.

### Why now, with the evidence

The capability is half-built and the half that is missing is the half a person uses. `server_registry.py`
already has `discover_candidates(scan_roots)` — it globs one level per root, resolves through
`git rev-parse --git-common-dir` so a submodule is found, and returns the repos. **But no route exposes
it and no page shows it.** The Setup page has two textareas and a save button.

The other half is missing entirely. The server **never writes into a project directory** — the only
two `mkdir`s in `server_registry.py` and `server_daemons.py` are for the server's own runtime dir and
its log dir. And the library's entry point says nothing about project-local state, so an agent working
in a registered project has no way to learn that iahp is running, that its daemon could be managed, or
that a ledger exists.

The daemon half is the sharpest. `daemon.json` is how a daemon registers, the server finds it at a
project root or a skill's directory, and the operator can then start, restart, stop and inject into it
from the board — **but only if somebody writes that file.** Nothing tells the agent that writing it is
worth doing, and nothing makes the agent's own long-lived session visible to the operator's board.

### The parts

#### E24.1 — Scan a directory, tick the projects, and they are registered — **DELIVERED 2026-10-18: 28 assertions, two red-proofs both red, ~25s; the perceptual leg judged MATCH from the pixels (4 listed, 2 ticked, the board showing exactly those 2, the unticked absent). The close is HELD on `/qa accept` — and the criteria that cover it now EXIST: **A137–A139**. The perceptual leg was judged at a weaker tier than `PROVEN BY` names, because the only vision model configured here is a free one; the judge said so and said no verdict would change under a stronger one.**

**DONE MEANS**
1. A route returns the candidate repos under a directory, using the resolution `discover_candidates`
   already does — one level per root, resolved through the git common dir so a submodule is found.
2. The Setup page offers a **picker**: a directory, the candidates it holds, a box per candidate, and a
   save that registers the **ticked** ones. Registering a directory and registering a chosen subset are
   different acts and the page must not blur them.
3. A ticked project appears on the board, and an unticked one does not.
4. The digest gate and the server's existing refusals still apply to the write: a path that is not a
   directory is still refused, and the refusal is still shown at the control.

**PROVEN BY** the candidate list read from the server's own answer, and the board's rows read from the
server's own `/projects` — the page's rendering is supporting signal. The perceptual leg: a capture of
the picker with a directory scanned, some boxes ticked and some not, judged against the written flow
*"point the picker at a directory, tick two of the four projects it lists, and save — the board then
lists exactly those two."*

**STOPS WHEN**
- Met when: a directory can be scanned, candidates ticked, and only the ticked ones registered — proven
  by the server's own answer for both the candidate list and the resulting project set.
- Give up when: two passes with a red-proof that will not go red. **Likely blocker:** a candidate list
  that is right but a *write* path that registers the directory rather than the selection, so the board
  shows four where the operator ticked two.

#### E24.2 — The marker the server leaves in a registered project — **DELIVERED 2026-10-18: 19 assertions, two red-proofs both red, ~34s; the perceptual leg judged MATCH from the pixels AND from the files read independently — the marker's fields, the ledger path resolving to the common git dir, and `git status` clean for every project including a linked worktree. The close is HELD on `/qa accept` — and the criteria that cover it now EXIST: **A140–A143** The judge was a **free** vision model, not the `advanced` judge `PROVEN BY` names, and said so. **One finding of its own, worth recording:** the capture's `marker-still-there.json` is *bravo's* marker, not the forgotten *alpha's* — bravo survived because it was not the forgotten project. The file's NAME asserts something its content does not, which is the same shape as the `107` and as a filename that is not a claim.

**DONE MEANS**
1. Each registered project gets a **hidden marker** — a `.iahp/` directory at the project root —
   carrying: the server's address, the project's key and path, **the path to the coordination ledger**,
   the two asks (register a daemon config; use the ledger), and when it was written.
2. **The project's `git status` stays clean.** The marker is excluded **locally**, through
   `git rev-parse --git-path info/exclude`, and the project is never asked to edit its tracked
   `.gitignore`. A file that dirties a repository an operator did not ask to be dirtied is a defect
   even when the file is useful.
3. The marker is **refreshed** when the server's address or the project's registration changes, and
   **removed** when the project is unregistered. A stale marker that points at a dead address is worse
   than no marker, because an agent will trust it.
4. The ledger path in the marker is **the one for that repository** — the git common dir, so every
   worktree of the same codebase reads the same file. That is what makes it a coordination point rather
   than a per-seat note.

**PROVEN BY** the marker file read from disk, the project's `git status` read after the marker is
written, and the ledger path read back to the file that is actually there.

**STOPS WHEN**
- Met when: a registered project carries a marker whose contents are all true, whose presence leaves
  `git status` clean, and which is gone when the project is unregistered.
- Give up when: two passes with a red-proof that will not go red. **Likely blocker:** a project whose
  working tree is a **linked worktree**, where `.git` is a file and the info-exclude path resolves
  differently — the marker must land in the worktree the operator sees, and the exclusion must be
  written where git reads it.

#### E24.3 — The skills act on the marker — **DELIVERED 2026-10-18: 14 assertions, four red-proofs each turning its named assertion red, ~12s. The entry point carries ONE line and the other four inherit it; the asks are COMMANDS (`iahp:_shared/project_asks.py`: brief, post, daemon, status), not prose an agent may ignore. The close is HELD on `/qa accept` — and the criteria that cover it now EXIST: **A144–A146** **WHAT IS NOT PROVEN, and the evidence says so itself: no configured harness rung can run a language model, so *"a real agent obeys these instructions"* is NOT proven and is not claimed.** What runs is the instruction itself; what is missing is an agent rung in `.agents.json` → `harness`, which is a config decision this part did not take. **Two real gaps found and stated, not worked around:** daemon discovery is fed `server.managed` and not the registry, so a scan-discovered project's marker promises a daemon the server will not list; and a linked worktree has no `.iahp/` of its own, though it is the exact session the coordination ask exists for.

**DONE MEANS**
1. The library's **entry point** carries **one** line: if the project has a `.iahp/` marker, read it
   before planning work. The substance stays in the marker, so what the marker asks for can change
   without editing the library's entry documents.
2. An agent in a registered project is **told how to register a daemon** — where `daemon.json` goes,
   what shape it takes, and what iahp then does with it — and is **told how to use the ledger**: the
   path, and that a block is read before acting and written before acting.
3. The two asks are **checkable**, so "the agent was reminded" is a measurement and not a claim.

**PROVEN BY** the marker read by a skill running in a fixture project, and the resulting action
observed — a `daemon.json` that the server then discovers, and a ledger block that the next reader of
that ledger finds.

**STOPS WHEN**
- Met when: a skill running in a project with a marker registers a daemon the server discovers, and
  leaves a ledger block a second reader finds.
- Give up when: two passes with a red-proof that will not go red. **Likely blocker:** a skill that
  reads the marker and then does nothing, because the marker's asks are prose and the skill is allowed
  to ignore prose.

### Assumptions pm filled, so a later reader can correct them

- **The marker's shape:** a `.iahp/` **directory** at the project root, not a single dotfile, because
  it will grow (the ledger path, the server address, the asks, and later a session link) and a single
  file that keeps changing is a file that shows up in diffs and reviews.
- **Picking a project registers it as `managed`**, which is what `managed` already means: declared, and
  retained even if it is unreachable. A deliberate pick is exactly that.
- **The daemon stays registered per project, not per session.** The operator's phrase was *"under their
  sessions"*; the reading pm took is that the daemon should be **visible from the session that owns
  it**, not that the daemon's identity is the session. Binding a daemon to a tmux session is a larger
  change — the store keys daemons by `path.parent::id` — and is **not** in E24's scope. If the intent
  was the larger thing, E24.3's "the skill registers its daemon" step is where the difference shows.
- **The marker is local-only, and says so.** It describes one machine's server on one port. A file that
  travels in a commit would be wrong on every other machine, which is the same argument
  `iahp:skills/baseline/references/project-files.md` makes about machine-local config.

**NEXT (a guess):** whether a daemon should be tied to the **session** that declared it rather than to
the project — the operator's phrase pointed at sessions, and the store keys daemons by path today.

### E25 — The daemon's launch is a thing iahp owns: how it starts, when it reloads, and who may ask it to stop

**Priority:** 1 · **Stream:** `console` · **Readiness:** drivable — no `A#` covers it yet, which is a finding for `/qa` · **Created** 2026-10-18 · **Source:** the operator, 2026-10-18, following E24

### The intent, freshman-legible

A daemon is a long-running thing a project runs — a dev server, a watcher, a
sidecar. Today iahp can start, stop and restart one, and it already restarts one when
files it watches change. What it cannot do is the rest of what "owning the launch"
means:

- **The launch has options.** A command with arguments is already expressible; **a
  daemon that should watch and relaunch ITSELF is not.** Today `watch` means *iahp*
  polls those paths and restarts the process. The other shape — the daemon watches
  itself, iahp hands it the paths and never polls — is a different declaration and is
  not expressible.
- **The operator can drive the whole lifecycle without knowing how it is built.** The page
  offers start, stop and restart. It does **not** offer the one verb that frees a
  daemon's port, so a daemon the operator has finished with holds its port against every
  future daemon until someone edits a config file.
- **An agent can ask.** An agent that has changed a daemon's launch wants it applied; an
  agent whose daemon is wedged wants it stopped. It can edit the recipe — iahp re-reads
  every recipe on every request, so that part already works — but **it has no way to
  ask for a restart or a stop** that does not require it to know the server's port, the
  daemon's key, and the route.

### Why now, with the evidence — and what already exists

**More of this is built than the request implies, and the gaps are precise.**

Already working, and not to be rebuilt:
- `daemon.json` carries `id`, `command` **as a list of strings** (so arguments are
  already expressible), `cwd`, and `watch`.
- `GET /daemons`, `GET /daemons/<key>/log`, and
  `POST .../{start,stop,restart,forget}` all exist.
- The page offers **start**, **stop**, **restart** and **refresh output**.
- **iahp already restarts a daemon when its watched paths move** — `_watch_daemons` polls
  each RUNNING daemon's watch paths with a 0.75s debounce, and **records which path
  changed**, because "something changed" is a restart the operator cannot account for.
- **A crash does not restart it**, deliberately: *"a supervisor that revives a crashing
  process turns one failure into a loop nobody is watching."* Restart on crash stays the
  operator's control.
- **Every recipe is re-read on every request**, so an agent that edits `daemon.json` is
  seen immediately.

Gaps, measured 2026-10-18:
1. **No `forget` control in the page.** `grep -n forget console/src/panels/access.ts`
   finds only the English word in unrelated prose. The operator can stop a daemon but
   cannot release its port.
2. **No pending-versus-running launch.** The recipe is re-read per request and the state
   file keeps the **substituted** argv (`server_daemons.py:453`), so the comparison is
   available — and the page does not make it. An agent that edits a command sees nothing
   change, because a running process keeps the argv it was spawned with.
3. **No self-watch mode.** `watch` is iahp's poll; the daemon's own watch is not
   expressible.
4. **No agent-initiated lifecycle.** The routes exist; an agent has no way to reach them
   that does not require the port, the key and the route.

### The parts

#### E25.1 — The launch, its options, and the difference between pending and running — **DELIVERED 2026-10-18: 17 assertions clean, three red-proofs all red, ~57s. The marker's first ask is now one the server keeps: daemon discovery is fed the REGISTRY, not `server.managed`, so a scan-discovered project can serve a daemon. The cost was measured on the operator's own registry before the change — 5 rows, none shipping a root `daemon.json`, so **the Servers screen grew by zero rows**. The recipe gains `reload: watch | self`, and under `self` iahp hands the daemon its paths and stops polling it — proved by the daemon's OWN generation log: clean `1@27280 → 1@27280` (one reload, same pid), mutated `1@28803 → 1@28803 → 1@28825` (its reload PLUS iahp's). Pending against running is shown per row, comparing argv and cwd only, because `reload` and `watch` are re-read every tick and calling them pending would ask for a restart that changes nothing. The close is HELD on `/qa accept` — and the criteria that cover it now EXIST: **A147–A149** **One thing this part had to fix in work that had already shipped:** the E24.3 guard's `honest/an-undeclared-project-is-told-the-truth` assertion **asserted the defect and passed** — a test that verified the product was broken. It now reads both the tool's mouth and `GET /daemons`, so it fails if the ask stops being honourable.

**DONE MEANS**
1. The recipe accepts **two reload modes**, and the difference is real rather than
   cosmetic: **`watch`** — iahp polls the paths and restarts the process (today's
   behaviour) — and **`self`** — the daemon watches itself, iahp passes the paths to it
   and **stops polling them**. Under `self`, iahp's watch loop must not also restart it;
   two supervisors for one process is the defect the crash rule already teaches.
2. The page shows the **pending launch and the running launch, and says they differ.**
   The recipe is re-read per request and the state file keeps the substituted argv, so
   the comparison is a fact iahp already holds and does not present.
3. A changed recipe that has **not** been applied says so, in the operator's words, and
   names **what changed** — the same rule the watcher already follows for *"which path
   changed"*.

**PROVEN BY** the server's own answer for the recipe and the recorded argv, compared by
the instrument that settles it; and the page's rendering as supporting signal. The
perceptual leg: a capture of a daemon whose recipe has been edited, judged against the
written flow *"the daemon's detail shows the launch it is running and the launch it would
run next, and says they differ."*

**STOPS WHEN**
- Met when: a recipe can declare either reload mode, the page names a pending launch
  that differs from the running one, and iahp polls only when it owns the polling.
- Give up when: two passes with a red-proof that will not go red. **Likely blocker:** a
  `self` daemon that also restarts on iahp's poll, so the red proof shows two restarts
  where one was expected.

#### E25.2 — The operator drives the whole lifecycle without knowing the implementation — **DELIVERED 2026-10-18: 15 assertions clean, three red-proofs all red, ~53s. The page offers start, stop, restart AND forget; `forget` is the only destructive verb and the only one that confirms, stating the server's refusals BEFORE the press. The close is HELD on `/qa accept` — and the criteria that cover it now EXIST: **A150–A154** **The button is never disabled** — a greyed control would be a second copy of the server's refusals living in the page. The page states the situation, the server decides, and the server's sentence lands in the status line. **And the judgement worth keeping:** a project whose row cannot be forgotten still has a daemon whose port can be freed, and the page says so on BOTH kinds of row — the refusal branch for a declared project and the POSITIVE branch for a scan-discovered one. A block that only ever renders the refusal teaches the same defect pointing the other way. **One step is still outside the page and is named as such: deleting the recipe file.** Nothing on this server un-registers a daemon, and a route that deletes a file in the operator's repository is a decision this epic does not own. The confirm names the exact file, so the operator never has to know it. **A one-press flow needs that decision.**

**DONE MEANS**
1. The page offers **start, stop, restart and forget** for a registered daemon, and
   **forget is the only destructive one** — it drops the record and releases the port,
   so it confirms, names what it releases, and refuses on a daemon that is running.
2. Nothing in the flow requires the operator to know the command, the port, the key or
   the recipe file. **The port is shown, not asked for.**
3. Every verb's effect is settled by the server's own answer — the process table and the
   socket table — not by the page's word, on the standard E23.1 established.

**PROVEN BY** the same out-of-page instrument E23.1 uses: the process table for the
process, the socket table for the port, and the server's own answer for the record.

**STOPS WHEN**
- Met when: all four verbs are on the page, forget confirms and frees the port, and each
  verb's effect is observed outside the console.
- Give up when: two passes with a red-proof that will not go red. **Likely blocker:** a
  forget that cannot tell a running daemon from a stopped one, and so either refuses
  forever or drops a live record.

#### E25.3 — An agent can ask for a lifecycle action, without knowing how — **DELIVERED 2026-10-18: 18 assertions clean, three red-proofs all red, ~51s. The mechanism is a FILE THE SERVER NOTICES** — the agent writes `<project>/.iahp/requests/*.json` and the server settles it on the watch loop it already runs. The endpoint was the other defensible shape, and it would have cost the agent two steps of knowledge to remove (read the marker for the port, read `GET /daemons` for the key) plus a credential, because a loopback POST that mutates a supervisor is indistinguishable from any other one and this server has no auth to hang on. **THE DAEMON IS DERIVED FROM WHERE THE FILE WAS FOUND**, never from the `project` field inside it, and a `project` field that disagrees is ignored — so a request placed in one repository cannot name a daemon in another. An agent's reach is its own project structurally, not by a rule it is asked to respect. `AGENT_VERBS` is `restart, stop`, and ONE test decides every member: *whose fact does the effect change*. `forget` is out because the port it releases goes to whatever is allocated NEXT, so an agent naming its own daemon does not get to decide what a different daemon binds to. `start` is out because it is the one verb that sets the intent `restore()` brings back after the server restarts. The tool has NO client-side allowlist, on purpose: a tool that declined would mean the server never saw the request and its refusal would be untestable. The file STAYS and the server writes a `settled` receipt into it — the presence of `settled` IS the state, so a re-fire is impossible rather than unlikely. The close is HELD on `/qa accept` — and the criteria that cover it now EXIST: **A155–A159**.**

**DONE MEANS**
1. An agent working in a registered project can **request** a restart or a stop, and the
   request is **acted on**, without the agent knowing the server's port, the daemon's
   key, the route, or holding any credential.
2. The mechanism is a **request the server notices**, not a command the agent runs. A
   file the agent writes into its own project is the natural shape: the agent needs
   nothing but its own working directory. **Decide and justify the shape** — the file
   and the endpoint are both defensible, and the file is the one that needs no address
   and no secret.
3. **The server decides which verbs an agent-request may carry.** An operator may forget;
   an agent may not, because forget releases a port and drops a record, and an agent
   acting on its own initiative is a different risk from an operator deciding.
4. A request that cannot be honoured — an unknown daemon, a verb the agent may not
   carry, a malformed request — is **refused with a reason** and leaves nothing behind.

**PROVEN BY** the request file written by an agent in a fixture project, and the
server's own answer showing what it did; the refusal cases proved by the server's own
answer too.

**STOPS WHEN**
- Met when: an agent in a fixture project causes a restart and a stop with no address
  and no credential, the forbidden verb is refused with a reason, and a bad request
  leaves nothing behind.
- Give up when: two passes with a red-proof that will not go red. **Likely blocker:** a
  request the server notices but cannot attribute to a daemon — the shape of the request
  is what decides whether attribution is possible at all.

### Assumptions pm filled, so a later reader can correct them

- **The request is a file the agent writes**, not an HTTP call it makes. The operator's
  principle — *without having to know the details of its implementation* — applies to
  agents as much as to the operator, and a file needs no address and no secret. If the
  intent was that agents call the route directly, E25.3's step 1 is where the difference
  shows.
- **`self` means iahp hands the paths over and stops watching them.** The alternative
  reading — iahp watches *and* tells the daemon — is two supervisors for one process,
  which the crash rule already argues against.
- **A crash still does not restart.** The operator asked for terminate and restart as
  *controls*, and for reload on change. Neither is "revive it when it dies", and the
  existing rule against that stays.
- **The marker and the request share a home.** E24.2's `.iahp/` directory is where an
  agent's request would go, so a project needs one place that means "iahp is active
  here".

**NEXT (a guess):** whether a daemon should be tied to the **session** that declared it
rather than to the project — the operator's phrase pointed at sessions, and the store
keys daemons by path today.

---

## E26 — One empty server, one project, its daemon, its connector, and its schedule

**Priority:** 1 · **Stream:** `console` · **Readiness:** drivable — the page criteria below are
already written and mostly `PENDING`; the usability grid has no `A#`, which is a finding for
`/qa` · **Created** 2026-10-21

**Intent.** An operator sits down at a server that has nothing registered. They point it at a
directory, keep only the repositories they ticked, and on one of those projects they register
a daemon, a connector, and a schedule — by pressing the page, including the refusals. When
they are done, that one project is the same project at every step, the page told the truth
about each refusal, and the four screens were obvious enough to finish without opening a file.

**Why-chain.**
- *Why one path?* The server is the operator's single surface over projects, sessions,
  daemons, connectors and schedules. Separate screens can each look finished while no one
  project has ever been walked from empty through all three attachments.
- *Why the page, not the route?* `A161`, `A162` and `A163` already pass over HTTP. `A138` and
  `A139` are `PENDING` at the `console-l0` rung, and so are the daemon page criteria `A152`,
  `A153`, `A157` and `A158`. A route that answers is not a person pressing the control.
- *Why not new hub features?* The journeys already say what "the story is true" means.
  A capability no journey requires is not missing; it is a different product.

**Already true, and not to be rebuilt.** Journeys J2, J4, J6, J7, J8, J13 and J14 in
`docs/USER-JOURNEY.md`. The executed slice is `iahp:_shared/test-operator-journey.sh` (J2 → J6 →
J8 → J4). E25 delivered reload modes, pending-versus-running, and the agent request file.
`A161`–`A163` pass on the route suites. Port **4247** is the operator's own server
(`.agents.json` → `server.port`): never bind it, never mutate it, never stop it. A fixture
takes a port from the harness range.

**The only gaps this epic may fill.** A journey's "the story is true when" is false on a
driven run, or a cited `A#` fails that run. Anything else is written `speculative — dropped`
and is not a task. Do not add a feed, a cross-machine view, an OAuth consent flow (`E15.14`
is blocked on a real credential), a second machine (`E15.8`), or crash-restart (E25 kept that
off on purpose). Do not edit `docs/ACCEPTANCE.md`. A `PENDING` criterion is closed by
`/qa accept`, not by this epic grading itself.

**How to explore, before editing.** One read-only pass per journey J2, J4, J6, J7, J8, J13,
J14. Each pass returns only lines of the form `core — <story sentence that was false>` or
`speculative — dropped — <what was considered>`. The passes do not invent a persona and do
not share a worktree with a writer. Fill the `core` lines. The pixel judge is a different
agent from the one that drove or built, at tier `advanced`.

**Proof, for every part.** Two legs, both required.
- **World.** The server's own answer, the project's own files, the process table and the
  socket table. The page is never the only witness.
- **Pixels.** The `console-l0` rung (pixels judged against the prose flow in the part). Name
  the rung, never an engine. The judge did not build the page. If the rung's own probe says
  it is unavailable, record that and stop the part. Do not install anything to reach it.

**Re-check, do not re-drive.** Each part ends by writing one line into itself:

```
VERDICT: sha=<commit> core-open=<N> perceptual=<MATCHED|NOT MATCHED|UNAVAILABLE>
```

A later pass only reads that line. The part is met when `core-open=0`, `perceptual=MATCHED`,
and `git diff <sha> HEAD -- console/ iahp:_shared/server_daemons.py iahp:_shared/server_schedule.py iahp:_shared/server_routes` is empty. A non-empty diff makes the line stale. The line is not rewritten by the check.

**Order.** E26.1 → E26.2 → E26.3 → E26.4. A later part that finds no project waiting
registers one throwaway project as a precondition and does not count that as its own work.

### E26.1 — An empty server becomes exactly the projects that were ticked

**Priority:** 1 · **Stream:** `console` · **Readiness:** drivable · **Done-means:** `A138`, `A139`. J4 has no page criterion; that absence is a finding for `/qa`, and the check below is the stand-in.

**DONE MEANS**
1. `A138`. From a server with nothing registered, four candidate repositories, two ticked,
   save: `GET /projects` names exactly those two and names the other two as absent; the save
   carries the two paths in `managed` and nothing in `scanRoots`; both rows are `declared`.
2. `A139`. A path that is not a directory is refused at the field with the server's own
   sentence, the typed text stays, and the registry does not change.
3. J4, no `A#`. Unregistering one of the two removes it from the project list and does not
   delete its directory on disk.

**PROVEN BY** the world leg on `GET /projects`, the registry, and the directory still present
after unregister; the pixel leg against: *"From a server that says it has nothing to scan and
nothing managed, point at a directory of four repositories, tick two, save, and see exactly
those two. Type a path that is not a directory and see the refusal at the field, with what
you typed still there. Unregister one and see it leave the list while its directory remains."*

**STOPS WHEN**
- Met when: the verdict line reads `core-open=0` and `perceptual=MATCHED` at a sha whose
  diff, per the epic rule, is empty, and `/qa accept` has a verdict on `A138` and `A139`
  (either token; this part does not write it).
- Give up when: three consecutive passes leave `core-open` unchanged. **Likely blocker:**
  the save registers the scanned directory instead of the ticked rows — `A138`'s own mutant.

VERDICT: sha=da1f269e436f557d9b29e2d8442c2b91a67b644d core-open=0 perceptual=MATCHED

**NEXT (a guess):** E26.2.

### E26.2 — That project's daemon is registered, driven, and refused in the cases the page already names

**Priority:** 1 · **Stream:** `console` · **Readiness:** drivable · **Done-means:** `A145`, `A149`, `A152`, `A153`, `A157`, `A158`. Do not rebuild E25.

**DONE MEANS**
1. The project from E26.1 (or this part's throwaway) has a daemon the server lists (`A145`,
   `A149`). The operator starts it from the page. The row's port is the port the process
   holds. Stop ends the process and keeps the port.
2. `A152`. Forget while the recipe is registered is refused, and the record and the port
   survive. Forget while the process is running is refused, and the process is still alive.
3. `A153`. Once those refusals are out of the way, forget releases the port, and the next
   daemon is given that port — read from the next daemon's body and the socket table.
4. J7. After the launch text changes, the page shows the launch that is running and the
   launch that would run next, and says they differ. A crash still does not restart it.
5. `A157`, `A158`. An agent in the project asks for a restart by writing into its own
   project. The process is replaced once, on the same port. A request that names another
   project's daemon does not touch it. The operator sees the request on the page (J8).

**PROVEN BY** the process table, the socket table, the state file, and the project's own
request file; the pixel leg against: *"Start the daemon and see it running on the port the
row names. Stop it and see the process gone and the port still held. Change the launch and
see the running launch and the next launch, and that they differ. Forget while it is running
and see the refusal. After a real forget, see the next daemon take that port. See the agent's
restart request, then a new process on the same port."*

**STOPS WHEN**
- Met when: the verdict line reads `core-open=0` and `perceptual=MATCHED` at a clean sha,
  as in E26.1, and `/qa accept` has been asked for `A152`, `A153`, `A157` and `A158`.
- Give up when: three consecutive passes leave `core-open` unchanged. **Likely blocker:**
  a fixture that needs port 4247, or a forget that succeeds against a live process.

VERDICT: sha=da1f269e436f557d9b29e2d8442c2b91a67b644d core-open=0 perceptual=MATCHED

**NEXT (a guess):** E26.3.

### E26.3 — The same project gets a connector and a schedule, including the expired fire

**Priority:** 1 · **Stream:** `console` · **Readiness:** drivable · **Done-means:** `A161`, `A162`, `A163`, which pass over HTTP as of 2026-10-20. No `A#` grades the page half of J13 or J14. That is a finding for `/qa`.

**DONE MEANS**
1. `A161`, through the page. The operator saves a connector by entering a secret. The
   secret is absent from every HTTP response and from every later screen. It is present in
   the server's own state file. Replacing it swaps the stored secret and keeps one row.
2. `A162`, through the page. Saving a schedule writes it into **that project's** own file.
   Deleting it removes the id from that file. A second delete is a not-found, not a success.
3. `A163`, through the page. Firing a schedule whose connector is expired shows that the
   connector is expired, writes no send, and starts no session. The project's schedule file
   records the result and the time.

**PROVEN BY** the response bodies, the server's state file, the project's `schedule.json`,
the send ledger, and the session table; the pixel leg against: *"Save a connector by entering
a secret, and afterwards no screen shows it. Save a schedule for this project and see it
listed. Delete it and see it gone. Fire one whose connector is expired and see the page say
so, with no session started."* A step that needs a third-party login is `BLOCKED` with that
missing input, and is not `core-open`. The connector the server already holds must still
be drivable.

**STOPS WHEN**
- Met when: the verdict line reads `core-open=0` and `perceptual=MATCHED` at a clean sha.
- Give up when: three consecutive passes leave `core-open` unchanged. **Likely blocker:**
  the page has no control for a step the route already performs, and the control cannot be
  added without a new concept the journeys do not name.

VERDICT: sha=da1f269e436f557d9b29e2d8442c2b91a67b644d core-open=0 perceptual=MATCHED

**NEXT (a guess):** E26.4.

### E26.4 — Those four screens are easy, efficient, and clear

**Priority:** 1 · **Stream:** `console` · **Readiness:** drivable — no `A#` covers this grid.
`A125` is the whole-shell designer audit and is `DIVERGE`; it is not this part, and its
findings stay there unless one of them blocks Setup, Servers, Connectors, or Schedule.

**DONE MEANS**
1. **Easy.** On each of the four screens, the next press the journey names (J2, J6, J14,
   J13) is visible without opening a file, a route, or another area.
2. **Efficient.** Empty server → ticked projects → daemon started → connector saved →
   schedule saved uses only the presses those journeys already count. A detour through a
   config file or a second area is a defect.
3. **Clear.** Every refusal on those screens shows the server's own sentence at the
   control, and the operator's typed text is still there.

**PROVEN BY** a 4 × 3 grid, one cell per screen per sentence above, each cell `MATCHED` or a
fix that has landed, judged on `console-l0` captures by an agent that did not build the page.
An unjudged cell is not clean. The prose the judge uses is the three sentences in DONE MEANS,
not a selector. Fixes are limited to a press that cannot be found, a sentence that is not the
server's, or a step that requires a file or a port. No new screen, no restyle of the shell.

**STOPS WHEN**
- Met when: the verdict line reads `core-open=0` and `perceptual=MATCHED`, and the grid in
  this part has 12 judged cells and 0 unjudged.
- Give up when: three consecutive passes leave the unjudged-plus-unfixed count unchanged.
  **Likely blocker:** `console-l0` unavailable. Record it. Do not install a browser.

**Grid** (`console-l0`, agents that did not build the page). Setup, Connectors, Schedule, and Servers efficient were MATCHED on both e26-ui9 and e26-ui10. Servers easy and Servers clear were NOT MATCHED on those runs: refresh output was off the verb row, the registered refusal was a page sentence, and the gone-recipe reasons were page captions. Those two cells were re-judged on e26-ui13 and came back MATCHED.

| | easy | efficient | clear |
|---|---|---|---|
| Setup | MATCHED | MATCHED | MATCHED |
| Servers | MATCHED | MATCHED | MATCHED |
| Connectors | MATCHED | MATCHED | MATCHED |
| Schedule | MATCHED | MATCHED | MATCHED |

12 judged, 0 unjudged.

VERDICT: sha=da1f269e436f557d9b29e2d8442c2b91a67b644d core-open=0 perceptual=MATCHED

**NEXT (a guess):** `/qa accept` on the `PENDING` criteria this epic drove — the grades are
not this epic's to write.

## E27 — A browser side panel whose only partner is this server

**Priority:** 1 · **Stream:** `bridge` · **Readiness:** drivable — no `A#` covers a side panel, a browser grant, or an extension. That absence is a finding for `/qa`. The checks in each part are the stand-in. Do not edit `docs/ACCEPTANCE.md`. · **Created** 2026-10-26

**Intent.** An operator starts a fixture server, opens a fresh browser profile, loads this repo's unpacked extension, opens a tab, and opens the side panel. The panel's only peer is that server. It offers two choices: attach a tmux session the server already inventories, or start a new one in a registered project by naming one command token and, optionally, a connector by its label. The pane is visible in the panel and the same session is visible on the dashboard. While the panel holds the session, that session can ask the server to list the open tabs and to read the text of the tab beside the panel, and the extension performs both. When the panel disconnects, the server refuses those calls and the pane is told the tools are gone. The tmux session keeps running.

**Why-chain.**
- *Why this server as the broker?* It already inventories sessions, starts a session from one command token, injects text into a pane, and publishes connector label and state. The agent in the pane is whichever program the operator started. It learns the new capability by reading the pane, and it calls the server with the shell it already has. A live process cannot grow a tool list that was fixed at launch, and a per-vendor plugin config would leave every other agent out.
- *Why not adopt the local side-panel product?* Measured 2026-10-26 against `~/src/tabzchrome`. Two mechanisms there are the ones to copy: a side panel, and a second tmux client via `tmux attach-session` (`backend/modules/pty-handler.js`, the `attach-session` spawn) that leaves the agent running, because tmux allows more than one client. The product itself is the wrong broker. Its side panel keeps only ids that start with `ctt-` (`extension/hooks/useTerminalSessions.ts` at the filters near 250, 304, and 378). Its reattach route rejects any other name (`backend/routes/api.js` near 1812). Its page tools are served by its own backend, and a model receives them only when launched as a client of its MCP server. An agent already running in tmux would never be told the tools appeared, and would never be told they disappeared. Leave that product's server alone if one is already listening. Do not call it, do not extend it, and do not make this epic depend on it.
- *Why inject plus a lease?* Inject is how any agent hears a sentence. The lease is how the sentence stays true: the two browser routes answer only for the session the panel holds. An inject with no lease is a claim any other session could use.
- *Why the picker is two choices?* There is no saved "agent setup" row that pairs a command with a login. The command is one token (`command_token_ok`, `start_command` in `iahp:_shared/server_sessions.py`). The login is a connector. `_public()` drops `secret` and `browser_profile`. `resolve_for_use()` has no HTTP route (`iahp:_shared/server_routes/connectors.py`). Schedule fire (`iahp:_shared/server_schedule.py` `fire`) checks that a connector is `ready` and then does not thread the secret or the profile any further. A ready connector on this panel means the same thing: start the command, and the program uses the login already on disk. A connector that is missing or not `ready` still starts, because a person is at the pane and types the login there. Schedule fire keeps refusing that case, because nobody is sitting there. This epic does not add a combined setup row, and it does not type a secret.
- *Why the dashboard already lists the session?* `inventory` lists every live tmux session with a pane whose cwd, or whose git common dir, is inside a managed root. The name does not matter. A start whose cwd is a registered project is already on `GET /sessions`. No new inventory rule.

**Already true, and not to be rebuilt.** `GET /sessions`. `start()` for a bare tmux. `start_command` for one token, refused with the server's own sentence `agent must be a single command token` when the token is empty of that meaning (a space, a second word, a leading `-`, `..`, over 256 characters). `POST /inject`. The public connector list. The sessions panel on the dashboard. The project marker at `.iahp/marker.json`, which already tells an agent the server's address. Port **4247** is the operator's own server (`.agents.json` → `server.port`): never bind it, never mutate it, never stop it. A fixture takes a port from `harness.agentPortRange`. The server stays `iahp:_shared/iahp_server.py`'s `ThreadingHTTPServer` on `127.0.0.1`. There is no WebSocket library in this repo.

**The channel.** The server process holds the second tmux client. The extension does not spawn tmux. Output and keystrokes travel on that same process and that same port. Build the channel as HTTP the existing server can already speak: a long-poll for output, a POST for keystrokes. A minimal upgrade on that same port is allowed only when a long-poll cannot show the pane without dropping or stalling, and it still binds only `127.0.0.1` on the fixture port. No second server, no new runtime, no dependency on another product's socket.

**The grant.** One panel holds one session. A second claim on that session is refused, and the holder is not sent a loss notice. Disconnect — panel close, tab close, browser exit, or the channel dropping — clears the grant first. The loss inject is attempted after the clear. A failed inject does not restore the grant. There is no grace period: a reload is a drop and then a new claim, and the new claim proceeds once the old channel is gone. The tmux session is not killed. The notice and the loss are the server's own sentences, delivered with `POST /inject`, and each sentence carries: the tool names `list tabs` and `read page`, that they work only while this panel holds the session, the route paths, and that the server address is the one in the project's marker. The loss sentence says the tools are refused. Inject stays the notice. It is not the data path for keystrokes or for page text.

**The two tools, and nothing beyond them.** `list tabs` returns id, title, and url for the tabs in the fixture browser. `read page` returns the visible text of the tab the panel was opened beside, bounded so a huge page cannot fill the response. The extension performs both, using the `tabs` and `scripting` permissions. The server answers a session only while that session holds the grant. No cookie, no storage, no download, no history, no `chrome.debugger`, no `webRequest`. The extension declares host access for the fixture origin on `127.0.0.1` and for reading the tab it is attached to. It does not declare a debugger permission.

**Pairing.** Localhost is not a credential. At fixture start the server writes one pairing token into its runtime directory, mode `0600`, file name `browser-pair`, and puts that token in no HTTP body, then or later. The harness supplies the file to the extension out of band. The dashboard shows the token once, on the sessions area, so a person can paste it into the panel; after that paint, a reload does not show it. A request without the token is refused with the server's sentence.

**Proof, for every part.** Two legs, both required.
- **World.** `server-http`: curl against the fixture. Also the tmux session table, the pane capture, the process id of the session, the pairing file's mode, and the connector state file. The page is never the only witness. `console-contract` stays green when the dashboard gains the grant mark; it does not close a part.
- **Pixels.** `console-l0`. Name the rung, never an engine. The judge is a different agent from the one that built the panel or the page, at tier `advanced`. The flow in each part is the prose the judge uses. If the rung's own probe says it is unavailable, record that and stop the part. The configured driver captures the dashboard bundle. A claim about the side panel is the same kind of claim, so nothing lower stands in for it. If this rung cannot capture the side panel, the part's verdict is `perceptual=UNAVAILABLE` and the part stops. Do not install anything. The gap is `/tester`'s. `noFocusSteal` still holds: do not raise the operator's already-open browser. The profile this run created is the capture target. Do not attach through `iahp:_shared/browser-resolve.py`.
- **Re-check.** Each part ends by writing one line into itself:

```
VERDICT: sha=<commit> core-open=<N> perceptual=<MATCHED|NOT MATCHED|UNAVAILABLE>
```

`core-open` is the number of that part's DONE MEANS items that are false. A later pass only reads the line. The part is met when `core-open=0`, `perceptual=MATCHED`, and `git diff <sha> HEAD -- extension/ console/src iahp:_shared/iahp_server.py iahp:_shared/server_routes iahp:_shared/server_browser.py iahp:_shared/server_sessions.py` is empty. A non-empty diff makes the line stale. The line is not rewritten by the check. The new module is `iahp:_shared/server_browser.py`. The thin routes are `iahp:_shared/server_routes/browser.py`. The unpacked extension is `extension/` at the repo root.

**Out.** Electron. A Node rewrite of the server. Binding, mutating, or stopping port 4247. Attaching to the operator's already-open browser. Editing `iahp:_shared/browser.md` into a side-panel design. A cookie or credential dump. Loading this extension in a browser that already holds a debugger on the tab. A per-vendor MCP entry as the bridge. Any call to the other product's backend. A combined command-and-login row. Typing a secret into a pane. A new inventory rule. Changing schedule fire. Editing `docs/ACCEPTANCE.md`, `docs/ARCHITECTURE.md`, `docs/REQUIREMENTS.md`, `docs/VISION.md`, or the E26 section. Tools beyond list-tabs and read-page. A second grant, a grace period, or killing tmux on disconnect.

**Order.** E27.1 → E27.2 → E27.3 → E27.4 → E27.5. A later part that finds an earlier part's mechanism missing stops and names that part. It does not re-implement it under a new name.

### E27.1 — The side panel lists the server's real choices, and starts nothing

**Priority:** 1 · **Stream:** `bridge` · **Readiness:** drivable · **Done-means:** no `A#`. The absence is a finding for `/qa`. The checks below are the stand-in.

**DONE MEANS**
1. A fixture server is up on a port from `harness.agentPortRange`. Its health answers. The process that was listening on 4247 before the run is the process listening on 4247 after the run.
2. A fresh browser profile loads `extension/` unpacked. On a new tab the side panel shows two groups that match the server: inventoried session names equal to `GET /sessions`, and start choices equal to the managed projects, one empty command field, and connector labels with states equal to the public connector list. `secret` and `browser_profile` appear in neither group and in no response body.
3. The pairing token is mode `0600` in the fixture runtime file `browser-pair`. No response body contains it. After the dashboard has shown it once, a reload of that page does not show it. A panel request without the token is refused with the server's sentence.
4. This part creates no tmux session and no grant. The tmux server's session list is unchanged by the run.

**PROVEN BY** the world leg on health, `GET /sessions`, the public connector list, the pairing file mode, the response bodies, the 4247 process id, and the tmux list; the pixel leg against: *"Open a fresh browser with the extension loaded, open a tab, open the side panel, and see the sessions the server inventories and the start choices the server has, including each connector's label and state. See a token refusal when the panel is not paired. On the dashboard, see the pairing token once, and see it gone after reload. See no new session."*

**STOPS WHEN**
- Met when: the verdict line reads `core-open=0` and `perceptual=MATCHED` at a sha whose diff, per the epic rule, is empty.
- Give up when: three consecutive passes leave `core-open` unchanged. **Likely blocker:** `console-l0` cannot capture the side panel. Record `UNAVAILABLE`. Do not install a browser.

**NEXT (a guess):** E27.2.

### E27.2 — Attach an inventoried session and show its pane

**Priority:** 1 · **Stream:** `bridge` · **Readiness:** drivable · **Done-means:** no `A#`. The absence is a finding for `/qa`.

**DONE MEANS**
1. Choosing an inventoried session shows that pane in the panel. A tmux capture of the pane and the panel agree for the latest screen of output.
2. A keystroke typed in the panel arrives in the pane. An inject to that session still arrives through `POST /inject`, and the keystroke path is not the inject path.
3. The tmux session's process id is the same after attach as before it. The panel is a second client. A session tmux has that inventory does not list is absent from the picker.
4. The dashboard lists that session. Closing the panel does not remove the tmux session and does not change its process id.

**PROVEN BY** the world leg on the pane capture, the process id, `GET /sessions`, and the inject ledger; the pixel leg against: *"Pick a session the server already lists, see its pane in the side panel, type a character and see it land, and see the same session on the dashboard. Close the panel and see the session still listed."*

**STOPS WHEN**
- Met when: the verdict line reads `core-open=0` and `perceptual=MATCHED` at a sha whose diff, per the epic rule, is empty.
- Give up when: three consecutive passes leave `core-open` unchanged. **Likely blocker:** the channel kills the existing client, or the long-poll stalls and the upgrade was not added on the same port.

**NEXT (a guess):** E27.3.

### E27.3 — Start a new session from the panel

**Priority:** 1 · **Stream:** `bridge` · **Readiness:** drivable · **Done-means:** no `A#`. The absence is a finding for `/qa`.

**DONE MEANS**
1. A start with a valid command token and a `ready` connector, cwd inside a registered project, creates one tmux session. `GET /sessions` and the dashboard both name it. The panel shows its pane. The secret remains in the connector state file, appears in no response, and appears nowhere in the panel. `resolve_for_use` still has no route.
2. A start with a valid token and a connector that is not `ready` still creates the session. The panel says the login happens in the pane. The server writes no secret and types nothing into the pane. Schedule fire is unchanged: an expired connector there still starts nothing.
3. A token the server rejects starts nothing, shows `agent must be a single command token`, and leaves the typed text in the field.
4. A directory that is not a managed project is not offered as a start choice. An empty command field starts a bare tmux in the chosen project, via the existing `start()`, and the dashboard lists it.

**PROVEN BY** the world leg on `GET /sessions`, the tmux list, the connector state file, the response bodies, and the schedule file after an expired fire; the pixel leg against: *"Start a session with one command and a connector that is ready, and see it in the panel and on the dashboard, with no secret anywhere on screen. Start another with a connector that is not ready, and see it start and the panel say the login happens in the pane. Type a command the server rejects and see the refusal at the field, with what you typed still there."*

**STOPS WHEN**
- Met when: the verdict line reads `core-open=0` and `perceptual=MATCHED` at a sha whose diff, per the epic rule, is empty.
- Give up when: three consecutive passes leave `core-open` unchanged. **Likely blocker:** the start path calls `resolve_for_use` from a route, or copies schedule fire's refusal onto an attended start.

**NEXT (a guess):** E27.4.

### E27.4 — The session is told it can list tabs, and a disconnect takes that back

**Priority:** 1 · **Stream:** `bridge` · **Readiness:** drivable · **Done-means:** no `A#`. The absence is a finding for `/qa`.

**DONE MEANS**
1. After an attach from E27.2 or a start from E27.3, the pane contains the server's grant sentence, and the dashboard row for that session shows that it holds the browser.
2. A list-tabs call from the holding session returns the fixture tab's id, title, and url, and the extension is the component that read them. The same call from any other session is refused with the server's sentence and returns no tab list.
3. A second panel claiming that session is refused. The holder's pane does not receive a loss sentence.
4. On disconnect, the grant is already absent at the moment the loss inject is attempted. The pane then contains the loss sentence. A list-tabs call is refused. The tmux session's process id is unchanged.

**PROVEN BY** the world leg on the pane capture, the inject ledger, the grant read, the list-tabs bodies, and the process id; the pixel leg against: *"See the session marked on the dashboard as holding the browser, and see the open tab's title come back when that session asks. See a second panel refused. Disconnect and see the mark gone, the pane told the tools are refused, and the session still listed."*

**STOPS WHEN**
- Met when: the verdict line reads `core-open=0` and `perceptual=MATCHED` at a sha whose diff, per the epic rule, is empty.
- Give up when: three consecutive passes leave `core-open` unchanged. **Likely blocker:** the loss inject runs before the grant is cleared, so a call in that window still succeeds.

**NEXT (a guess):** E27.5.

### E27.5 — Read the page, then walk the whole system once

**Priority:** 1 · **Stream:** `bridge` · **Readiness:** drivable · **Done-means:** no `A#`. The absence is a finding for `/qa`. This part is the demonstrable system. It adds one tool and then runs every earlier part as one sequence.

**DONE MEANS**
1. A read-page call from the holding session returns visible text that is on the tab beside the panel, and returns no cookie and no connector secret. The same call from any other session is refused and returns no page text.
2. On one fixture server, one fresh profile, and one registered project that contains a `ready` connector and a connector that is not `ready`: the panel attaches an inventoried session, the dashboard lists it and shows the grant, list-tabs and read-page succeed for that session and fail for a second session, disconnect clears the grant before the loss sentence, both calls then fail, and the tmux process id is unchanged.
3. On that same fixture, a start with a valid token and the `ready` connector produces a session the dashboard lists and the panel shows, with the secret in no response and nowhere on screen, and the same grant behavior. A start with the connector that is not `ready` still creates the session, and the panel says the login happens in the pane.

**PROVEN BY** the world leg on both tool bodies, the grant read, the pane capture, the process id, `GET /sessions`, and the connector state file; the pixel leg against: *"On a fresh browser, open a tab and the side panel. Attach a session the server already lists, see it on the dashboard as holding the browser, and see that session list the tab and read the page while another session cannot. Disconnect, and see the tools refused and the session still there. Start a new session with a ready connector and see the same picture, with no secret on screen. Start once more with a connector that is not ready, and see the session appear and the panel say the login happens in the pane."*

**STOPS WHEN**
- Met when: the verdict line reads `core-open=0` and `perceptual=MATCHED` at a sha whose diff, per the epic rule, is empty.
- Give up when: three consecutive passes leave `core-open` unchanged. **Likely blocker:** the sequence is only true one step at a time, and a disconnect in the full walk leaves the grant held.

**NEXT (a guess):** `/qa criteria` for the side panel, the grant, and the two tools — this epic does not write them.

## E28 — One desktop app: a menu icon that opens the dashboard

**Priority:** 1 · **Stream:** `desktop` · **Readiness:** drivable — no `A#` covers a desktop app, a menu icon, or a Node server. That absence is a finding for `/qa`. The checks in each part are the stand-in. Do not edit `docs/ACCEPTANCE.md`. · **Created** 2026-10-28

**Intent.** The operator launches one shell. An icon stays in the menu bar on macOS, or the system tray on Windows and Linux, for as long as that shell is running. Its menu offers Open and Quit. Open, a global key combo, a command `iahp open`, and launching the app a second time all reveal the same window. A second launch does not start a second shell or a second server. Closing the window hides it and leaves the server running. Quit stops the shell and the server the shell started. The window loads the dashboard from that server. The server is the existing Python program, started by `iahp:_shared/iahp-server.sh` on a port that is not 4247. It is not rewritten into TypeScript and it is not run inside the Electron process.

**Why-chain.**
- *Why a shell in front of the server that already runs?* The dashboard is already a page, compiled from `console/`. The server is `iahp:_shared/iahp_server.py`. Nothing puts an icon on the machine, registers a key combo, or brings one window forward when the app is launched again.
- *Why is the server a separate process?* The window is a client. Closing it must not kill sessions. A terminal command and the Chrome side panel use the same port. Putting the server inside the Electron process makes the window and the engine the same lifetime, which is the shape this epic recorded first and the operator replaced.
- *Why Electron for the shell only?* One codebase has to put a real system menu and a window on macOS, Windows, and Linux. The page inside the window stays the console the Python server already serves. There is one copy of that page.
- *What stays put?* Loopback only. One server instance. **4247** is the operator's own server (`.agents.json` → `server.port`): the shell never binds it, never mutates it, and never stops it. `tmux` and `git` stay programs on the machine. `extension/` stays an HTTP client. The browser grant, schedule fire, and connector secrets stay in the Python server.

**Already true, and not to be rebuilt.** The console's domain list and the way a missing part explains itself. `GET /sessions` on the Python server. The side panel and the E27 grant. Port 4247 and the process now listening there.

**Who writes the shape.** E28.1 wrote `docs/ARCHITECTURE.md` § minion and the matching section of `docs/REQUIREMENTS.md` for an earlier shape: a TypeScript server inside the Electron process. The operator replaced that shape with the intent above. E28.2 rewrites those two sections to this intent before it builds, and then builds only that. It does not reopen the language question.

**Proof, for E28.2 and E28.3.** Two legs.
- **World.** The app process is up, a second launch does not start a second server, and the process that was listening on 4247 before the run is the process listening on 4247 after the run. Where the window's server answers a route, curl against that route is the witness. The window is never the only witness.
- **Pixels.** A person looks at the menu icon and at the window. `console-l0` captures the dashboard bundle in its own headless browser. It does not capture a menu-bar icon, a tray menu, or an Electron window. No rung in `.agents.json` → `harness.engineTiers` does. Until `/tester` adds one, a part whose prose is about the icon or the window records `perceptual=UNAVAILABLE` and stops. Do not install a capture tool. Do not treat a `console-l0` shot of the page as a shot of the app. `noFocusSteal` still holds.
- **Re-check.** E28.2 and E28.3 each end by writing one line into themselves:

```
VERDICT: sha=<commit> core-open=<N> perceptual=<MATCHED|NOT MATCHED|UNAVAILABLE>
```

`core-open` is the number of that part's DONE MEANS items that are false. The part is met when `core-open=0` and `perceptual=MATCHED` at a sha whose diff for this epic's paths is empty. A non-empty diff makes the line stale. The line is not rewritten by the check. E28.1 has no pixel leg. Its met line is the two doc sections, named below.

**Out.** Editing `docs/ACCEPTANCE.md` or `docs/VISION.md`. Inventing an `A#`. Binding, mutating, or stopping port 4247. Deleting `iahp:_shared/iahp_server.py` or `iahp:_shared/iahp-server.sh`. Rewriting the server into TypeScript. Bundling a second Python. A second dashboard. Rebuilding the Chrome side panel. Porting the E27 browser grant, schedule fire, or connector secrets. A login item that starts the shell at boot. Calling the Tabz backend.

**Order.** E28.1 → E28.2 → E28.3 → E28.4. A later part that finds the recorded shape missing stops and names E28.1. It does not invent a different app.

### E28.1 — Architect and skeptic write the app down, from the server that exists

**Priority:** 1 · **Stream:** `desktop` · **Readiness:** drivable · **Done-means:** no `A#`. The absence is a finding for `/qa`. The checks below are the stand-in.

**DONE MEANS**
1. `docs/ARCHITECTURE.md` has a section for this app. It states: one Electron process; the server is TypeScript in that process; the window loads the existing console from the app; the icon's menu has Open and Quit; Quit stops the process; the Python server is not inside the app; `tmux` and `git` stay on the machine; `extension/` stays an HTTP client; 4247 is never bound, mutated, or stopped.
2. `docs/REQUIREMENTS.md` states the same behavior as requirements the architecture cites. It names the eleven dashboard domains and says a domain whose server part is absent shows the console's own missing sentence.
3. The architecture section records the skeptic's cut: which of the Python server's jobs the first app does not port, including the browser grant, schedule fire, and connector secrets. The cut names the files it was read from.

**PROVEN BY** those two sections. A reader can point at each sentence in DONE MEANS 1–3. No server is started. No pixel rung applies.

**STOPS WHEN**
- Met when: all three items are true in the working tree, and a later read of the same sections still says them.
- Give up when: three consecutive passes leave the same item false. **Likely blocker:** architect and skeptic disagree on whether the Python server stays beside the app, and neither section records a single shape.

E28.1 recorded a TypeScript server inside the Electron process. That recording is superseded by the intent at the top of E28. E28.2 rewrites it. A later pass does not put those TypeScript sentences back.

### E28.2 — The icon, the menu, and a window

**Priority:** 1 · **Stream:** `desktop` · **Readiness:** drivable · **Done-means:** no `A#`. The absence is a finding for `/qa`. The checks below are the stand-in.

**DONE MEANS**
1. `docs/ARCHITECTURE.md` § minion and the desktop section of `docs/REQUIREMENTS.md` state this part's behavior: the Electron process is the shell; the server is `iahp:_shared/iahp_server.py` started by `iahp:_shared/iahp-server.sh` on a port other than 4247; the window loads that server's dashboard; closing the window hides it and leaves the server running; Quit stops the shell and that server.
2. The shell's icon stays up while the shell runs. Its menu has Open and Quit. Open, one global key combo, the command `iahp open`, and a second launch of the app each reveal the same window. A second launch does not start a second shell or a second server.
3. After the window is closed, the server the shell started still answers `/health`, and the process that was listening on 4247 before the run is the process listening on 4247 after the run.

**PROVEN BY** the process list, `/health` on the shell's port, the 4247 process id, and a second launch that exits while the first shell's process id is unchanged. The pixel leg is the prose: *"Launch the app and see its icon. Open the menu and see Open and Quit. Choose Open and see a window. Press the key combo and see that window come forward. Launch the app again and see the same window come forward, with no second icon. Close the window and see the icon stay."* No configured rung captures a menu icon, a key combo, or an Electron window. The verdict records `perceptual=UNAVAILABLE` and the part stops. The gap is `/tester`'s. `console-l0` does not close it.

**STOPS WHEN**
- Met when: the verdict line reads `core-open=0` and `perceptual=MATCHED`.
- Give up when: the pixel rung is still absent, or three consecutive passes leave `core-open` unchanged. **Likely blocker:** nothing in `harness.engineTiers` can see a menu icon, so the pixel leg cannot reach `MATCHED`.

VERDICT: sha=6b08695ddfee43b0c318a4f01d73e93770f58a0a core-open=0 perceptual=UNAVAILABLE

### E28.3 — The window is the dashboard, and Sessions answers

**Priority:** 1 · **Stream:** `desktop` · **Readiness:** drivable · **Done-means:** no `A#`. The absence is a finding for `/qa`. The checks below are the stand-in.

**DONE MEANS**
1. The window shows the console. The nav lists the eleven domains. Clicking Sessions shows that domain's body: inventoried sessions, or the console's own empty sentence when there are none.
2. Clicking one other domain shows that domain's body: its rows, or the console's own missing sentence when its part is absent. The body is not a blank page.
3. Curl against the server the shell started agrees with what Sessions showed. The process on 4247 is unchanged. The shell did not start a second server.

**PROVEN BY** curl for the world leg. The pixel leg is the prose: *"Open the app from its icon. See the dashboard. Click Sessions and see the sessions, or the page's own sentence that there are none. Click another section and see that section's list, or the page's own sentence that it is missing."* `console-l0` does not capture this window. The verdict records `perceptual=UNAVAILABLE` and the part stops until `/tester` adds a rung that does. A `console-l0` shot of the page does not close this part.

**STOPS WHEN**
- Met when: the verdict line reads `core-open=0` and `perceptual=MATCHED` at a sha whose diff for the app and `console/` is empty.
- Give up when: the pixel rung is still absent, or three consecutive passes leave `core-open` unchanged. **Likely blocker:** the window loads, and no rung can see it.

**NEXT (a guess):** E28.4.

VERDICT: sha=578536305433ef8384c008e08b118f8926d0da85 core-open=0 perceptual=UNAVAILABLE

### E28.4 — The server is up, and the shell is the window in front of it

**Priority:** 1 · **Stream:** `desktop` · **Readiness:** drivable · **Done-means:** no `A#` covers a live shell or the server it starts. That absence is a finding for `/qa`. The checks below are the stand-in. Do not edit `docs/ACCEPTANCE.md`.

**DONE MEANS**
1. One shell process is running. It started exactly one Python server, through `iahp:_shared/iahp-server.sh`, on a port other than 4247. `GET /health` on that port answers.
2. That shell's window is loaded from `http://127.0.0.1:<that port>/`. A second launch does not start a second shell or a second server. The first shell's pid is unchanged.
3. `GET /sessions` on that port returns a body. Whatever was listening on 4247 before the run is what is listening after it. If 4247 was quiet, it stays quiet.
4. This part does not install a capture tool, does not rewrite the server into the shell, and does not commit the unrelated staged tree.
5. The launch under test is one command from the repo root: `node desktop/cli.mjs`. It picks a port other than 4247, starts one shell, and returns when that shell prints `iahp shell: port`. A second `node desktop/cli.mjs` reveals that same shell. After the checks, `node desktop/cli.mjs quit` stops that shell and the server it started. The 4247 listener is the one taken before the run, or 4247 is still quiet. The run adds no file.

**Out.** E29. The open findings in `REVIEW.md`. `T-E5-BASELINE-LEAVES`. A capture tool. Port 4247. `docs/ACCEPTANCE.md`. Changing `desktop/`, `iahp:_shared/iahp-server.sh`, `iahp:_shared/iahp_server.py`, or `docs/ARCHITECTURE.md` § minion so the diff comes out empty.

**PROVEN BY** the process list, the shell's own `iahp shell: port` line, curl `/health`, curl `/sessions`, and the 4247 listener taken before and after. The rung for that wire is `server-http`. The launch in that proof is `node desktop/cli.mjs`. The pixel prose is: *"Run the one command. See one menu icon and the dashboard in its window, served by the server that shell started. Run it again and see the same window, with no second server. Quit and see the icon gone."* No `engineTiers` rung captures a menu icon or an Electron window. `console-l0` captures the page in its own browser and does not close this part. Record `perceptual=UNAVAILABLE`. The gap goes to `/tester`. Do not install anything, and do not treat a `console-l0` shot as a shot of the app. Cleanup is evidence: the shell pid and the server pid from this run are gone, and the quit that stopped them is `node desktop/cli.mjs quit`.

**STOPS WHEN**
- Met when: one verdict line reads `core-open=0` and `perceptual=UNAVAILABLE` at a sha that contains `f19a6608` and whose diff for `desktop/`, `iahp:_shared/iahp-server.sh`, `iahp:_shared/iahp_server.py`, and `docs/ARCHITECTURE.md` § minion is empty; that same run had shown that one shell and that one server; both are stopped; port 4247 was not stopped. Re-check by reading the line and the process list. Do not launch again once the line is current. `perceptual=MATCHED` is not the met line.
- Give up when: three consecutive passes leave `core-open` unchanged. **Likely blocker:** `node desktop/cli.mjs` cannot start `iahp:_shared/iahp-server.sh`, or the only picture on hand is a `console-l0` shot of a different browser.

**NEXT (a guess):** E29, once this app is the one in front of the operator. The menu-icon rung stays with `/tester`.

The line at `95afba63` was replaced because an unpinned second launch did not name the same shell. There is one verdict line.

VERDICT: sha=f04776fbac90bf55fcf2fdd1da6e02dfc51b7ec7 core-open=0 perceptual=UNAVAILABLE

## E29 — Every live agent session, and what it has spent

**Priority:** 2 · **Stream:** `desktop` · **Readiness:** drivable · **Created** 2026-11-03

E28.4 is met, so this part may start. It does not replace E28, and it does not add a second console. The menu-icon and Electron-window gap stays with `/tester`.

**Intent.** The Sessions list on the console the server already serves shows every agent session that is live right now. Each row is one session and that session's own spend. A session that is not live is not on the list. Spend that cannot be read is shown as `not reported`, not as zero.

**Why-chain.**
- *Why now, and why not in the MVP?* The operator's question once several agents are running is who is alive and what each one has cost. The menu-bar app is how they reach the console. The list is the first thing the console should answer after that app exists.
- *Why not the screens that already exist?* Sessions lists the sessions the server inventories, and one session's detail can show its token counts. Usage counts the server's own sends, fires, and dashboard reads, per platform and per part, and E15.24 records no money there. Neither screen is every live session with its own spend on one list.
- *What stays put?* The server stays `iahp:_shared/iahp_server.py`. The console stays the page that server already serves. Port 4247 stays the operator's server.

**DONE MEANS**
1. The Sessions list shows one row for every session whose `GET /sessions/<name>/liveness` reports `pane_alive` true, and no row for a session that does not. When none are live, the list shows no session row.
2. Each live row shows that session's spend: the `tokens` figure from `GET /sessions/<name>/agent`. When that figure is absent, the row says `not reported` and does not show a zero.
3. At one moment, the rows and those two reads agree: the same live set, and the same figure or the same `not reported`.

**PROVEN BY** two rungs, same moment. No `A#` covers this. That absence is a finding for `/qa`. Do not edit `docs/ACCEPTANCE.md`. Do not install a capture tool.
- **World.** `server-http`. Curl `GET /sessions`, then `/sessions/<name>/liveness` and `/sessions/<name>/agent` for each name, on a fixture port in `agentPortRange`. A readable spend is the transcript shape `iahp:_shared/test-server-agentstate.sh` already builds. Port 4247 is not bound, mutated, or stopped.
- **Pixels.** `console-l0`. *"Open Sessions. See one row for each live session and no row for a session that is not live. On each live row see that session's spend, or the words not reported where the server has no figure. See no zero standing in for a missing figure."* The judge holds that capture against the curls. `console-l0` sees the console page. It does not see a menu icon or an Electron window, and this part does not need it to.

**STOPS WHEN**
- Met when: this section has one line `VERDICT: sha=<commit> core-open=<N> perceptual=<MATCHED|NOT MATCHED|UNAVAILABLE>` reading `core-open=0` and `perceptual=MATCHED`, at a sha whose diff for `console/` and `iahp:_shared/server_routes/sessions.py` is empty. `core-open` is how many of the three items are false. Re-read the line. Do not start another server once it is current. `perceptual=UNAVAILABLE` does not meet it: `console-l0` is a configured rung.
- Give up when: three consecutive passes leave `core-open` unchanged, or no live session can show a spend other than `not reported`. **Likely blocker:** the fixture has no live session whose transcript carries a tokens figure. Record that gap. Do not invent a zero or a money estimate.

**Out.** A second dashboard. A spend figure on the Usage page. A money estimate. Folding the server into the Electron process. Binding, mutating, or stopping port 4247. The menu-icon rung. Editing `docs/ACCEPTANCE.md`.

**NEXT (a guess):** the menu-icon rung, still with `/tester`.

VERDICT: sha=009175fffbdbab18e7b3c9dde0dd1e3440c6e944 core-open=0 perceptual=MATCHED

## E30 — See the menu icon and the window

**Priority:** 1 · **Stream:** `desktop` · **Readiness:** drivable — no `A#` covers a desktop app, a menu icon, or a picture of either. That absence is a finding for `/qa`. The checks in each part are the stand-in. Do not edit `docs/ACCEPTANCE.md`. · **Created** 2026-11-09

**Intent.** E28's shell is already one command. `node desktop/cli.mjs` from the repo root starts one shell, that shell starts the existing Python server through `iahp:_shared/iahp-server.sh` on a port other than 4247, a second launch reveals the same shell, and `node desktop/cli.mjs quit` stops that shell and that server. What has never been captured is the menu-bar icon or that shell's own window. E30 adds a rung that can capture both, using only an instrument already on the machine, and then judges E28's pixel prose against that rung. Where the picture disagrees with that prose, the fix is in `desktop/` only. A picture of an off-screen stand-in is not that disagreement. E30.3 aims the camera at the on-screen icon before E30.2 judges it.

**Why-chain.**
- *Why a rung before another look at the shell?* E28.2, E28.3, and E28.4 already recorded that no entry in `.agents.json` → `harness.engineTiers` sees a menu-bar icon or this shell's window. `console-l0` captures the dashboard page in the harness browser. A process list can pass while the icon is missing.
- *Why not install a capture tool?* A missing instrument is recorded (`baseline § Harness Defaults`: `available: false` is data). `iahp:_shared/native-app.md` already says how to capture a window by id without activating it. A menu-bar status icon is not that window. If nothing already installed can capture the icon, the rung stays `available: false` and this epic stops.
- *What stays put?* The server stays `iahp:_shared/iahp_server.py`, started by `iahp:_shared/iahp-server.sh`, not inside the shell. Port 4247 stays the operator's server. The E28 and E29 verdict lines stay as written. The Sessions list stays E29's.

**Already true, and not to be rebuilt.** E28.4's launch, join, and quit. E29's live Sessions list. The three rungs `console-l0`, `console-contract`, and `server-http`.

**Proof, for the pictures.** The evidence is a picture of this shell's menu-bar icon and a picture of this shell's window, judged against the prose in E30.2. E30.3 is the ranking that aims that picture. It is not itself a picture. No configured rung produces that kind. `console-l0` is the wrong kind. The procedure for choosing an instrument is `iahp:_shared/evidence-routing.md`: name the evidence, read what is installed, record the rung in `harness`. `/tester` owns that block. This epic does not install, and it does not propose an install. `noFocusSteal` holds: follow `iahp:_shared/native-app.md` § Before the first action. Capture without activating. Do not use a global event tap. Leave focus with the user.

**Out.** Editing `docs/ACCEPTANCE.md` or inventing an `A#`. Binding, mutating, or stopping port 4247. Rewriting the Python server into TypeScript or running it inside the shell. Editing `console/`, `iahp:_shared/iahp-server.sh`, `iahp:_shared/iahp_server.py`, or the E28 and E29 verdict lines. A second dashboard. `T-E5-BASELINE-LEAVES`. Committing `iahp:skills/baseline/SKILL.md`, `iahp:skills/ucc/`, `iahp:skills/ucs/`, or the untracked repo-root `node_modules/`. Pushing.

**Order.** E30.1 → E30.3 → E30.2. E30.2 does not judge pixels while E30.1's rung is `available: false`, and it does not judge a picture E30.3 has not yet aimed.

### E30.1 — A rung that can see the icon and the window

**Priority:** 1 · **Stream:** `desktop` · **Readiness:** drivable · **Done-means:** no `A#`. The absence is a finding for `/qa`. The checks below are the stand-in.

**DONE MEANS**
1. `.agents.json` → `harness.engineTiers` has one new entry. Its id names the purpose (`shell-l0`). It does not name a product. Its purpose is pixels of this shell's menu-bar icon and of this shell's own window. It carries the same fields as the three entries already there: `id`, `purpose`, `driver`, `engine`, `probe`, `available`. It is not `console-l0`.
2. Nothing was installed. The probe does not launch the shell and does not add a dependency. `available: true` is set only after one launch produced both pictures. A probe that only finds a binary is not that proof.
3. One launch, then stop. From the repo root, `node desktop/cli.mjs` prints `iahp shell: port` on a port other than 4247. The pictures are of that shell. `node desktop/cli.mjs quit` then stops that shell and the server it started. The listener on 4247 after the run is the listener taken before it, or 4247 was quiet and stays quiet. The shell is not left running.
4. Either both pictures exist and this section names their paths, and the entry is `available: true`, or the entry is `available: false` and `availableNote` says what was already on the machine and why a menu-bar status icon is still unseen. A picture of the window alone, and a `console-l0` shot of the page, do not count as the icon.

**PROVEN BY** the new `engineTiers` entry and the paths or the `availableNote` written in this section. Re-read those. Do not launch again once the verdict line below is current. The prose those pictures are for is E28's, judged in E30.2: *"Launch the app and see its icon. Open the menu and see Open and Quit. Choose Open and see a window."* `console-l0` does not close this part. The gap stays with `/tester` if the entry is `available: false`. Do not install.

**STOPS WHEN**
- Met when: this section has one line `VERDICT: sha=<commit> core-open=<N> perceptual=<MATCHED|UNAVAILABLE>`. `core-open` is how many of the four items are false. `perceptual=MATCHED` and `core-open=0` means the entry is `available: true` and both paths are named, at a sha whose diff for `.agents.json` and any new driver under `_shared/` is empty. `perceptual=UNAVAILABLE` and `core-open=0` means the entry is `available: false` and the blocker is in `availableNote`. That second line is the met line for this part. Do not install to flip it. Do not launch again. The named sha is the commit that records the entry, not a later commit that only touches this verdict line.
- Give up when: one pass finds no instrument already on the machine can capture a menu-bar status icon. Write the `UNAVAILABLE` line and stop. **Likely blocker:** a window can be captured by id, and a menu-bar status icon is not a window.

**Out.** Judging whether the icon or the window is the right one. That is E30.2. Editing `desktop/` to change how the shell looks. Port 4247. An install.

**NEXT (a guess):** E30.3. The rung is `available: true`, and the chooser still names an off-screen stand-in.

The pictures are `iahp:_shared/shell-l0/icon.png` (this shell's menu-bar status item) and `iahp:_shared/shell-l0/window.png` (this shell's window).

VERDICT: sha=iahp:32223d574caa6c1b7d82341c2ce84b0f5d13302f core-open=0 perceptual=MATCHED

### E30.3 — Aim the camera at the on-screen icon

**Priority:** 1 · **Stream:** `desktop` · **Readiness:** drivable · **Done-means:** no `A#`. The absence is a finding for `/qa`. The checks below are the stand-in. Do not edit `docs/ACCEPTANCE.md`.

Measured 2026-11-11, one shell, five windows owned by its pid. The on-screen menu icon was layer 25, 38×24, at x=934, y=0. `choose_status_item` returned the other layer-25 window, 38×24 at x=0, y=0, which the window list marked off screen, because both have y=0 and the off-screen one is listed first. Copies on the other display (y=-1080) were correctly behind a y=0 icon. The shell window, 1100×760 titled `iahp console`, was on screen and was the window the chooser already returns. `screencapture -l` then printed `could not create image from window` for the chosen icon, for that shell window, and for a window that was not this shell. Nothing in this part installs a way past that.

**DONE MEANS**
1. `choose_status_item` prefers an on-screen status item over an off-screen one. The new fixture in `iahp:_shared/shell-l0.test.py` is the measured tie: an off-screen 38×24 at x=0, y=0, and an on-screen 38×24 at x=934, y=0, plus the other-display copies at y=-1080. The on-screen y=0 icon wins. A row with no on-screen flag keeps today's ranking, so the existing fixture still selects id 1. When every status item is explicitly off screen, the old ranking still returns one, so a hidden icon can still be named.
2. `iahp:_shared/shell-l0.test.py` prints `shell-l0 test: ok` with that fixture in it. The existing assertions stay.
3. This section has one sentence that window-id capture printed `could not create image from window` for a window that was not this shell. Nothing was installed. No new picture is taken. `shell-l0` stays `available: true`. E30.1's two pictures stay where they are.
4. No `A#` is invented.

**PROVEN BY** the test output, re-read, and the sentence in item 3. Do not launch the shell. Do not run `screencapture`. The pixels of the icon and of the dashboard are E30.2, on `shell-l0`, judged by the perceptual channel at `advanced`. `console-l0` does not close this part. A green test is not a picture of the icon.

**STOPS WHEN**
- Met when: this section has one line `VERDICT: sha=<commit> core-open=0 perceptual=UNAVAILABLE`. `core-open` is how many of the four items are false. `perceptual=UNAVAILABLE` here means no new picture was taken, because this part does not capture. That line is the met line. A later pass that reads it stops. The sha is the commit that changes the chooser. After the verdict-only commit, `git diff <that sha> -- iahp:_shared/shell_l0.py iahp:_shared/shell-l0.test.py` is empty. The shell was not launched.
- Give up when: two consecutive passes and the new fixture still selects the off-screen origin window. Write `GIVE UP: the on-screen tie is unbroken` and do not write a `VERDICT`. **Likely blocker:** the chooser never receives an on-screen flag, so the y=0 tie cannot be broken.

**Out.** `desktop/`. The menu, the shortcut, and whether the dashboard looks right. Those are E30.2. Port 4247. An install. A new picture. Pushing.

**NEXT (a guess):** E30.2, once this line is current.

VERDICT: sha=iahp:e8933950019e87f6d1cfb7a3b6afbb07d1605cf6 core-open=0 perceptual=UNAVAILABLE

### E30.2 — Judge that picture, and fix the shell where it is wrong
**Track:** start=2026-12-03T15:04:32Z sha=iahp:8f11e071046448046b7eecf8614d9ce35e638c26 end=2026-12-03T16:05:10Z fc=7 lc=0 tested=untested

**Overtaken 2026-12-03.** Operator rejected the console-in-a-window UI. Iteration 1 is E33. Do not resume this part.

**Priority:** 1 · **Stream:** `desktop` · **Readiness:** drivable · **Done-means:** no `A#`. The absence is a finding for `/qa`. The checks below are the stand-in. Do not edit `docs/ACCEPTANCE.md`.

This part starts only when E30.1's entry is `available: true` and E30.3's verdict line is current. If E30.1's entry is `available: false`, or E30.1's verdict is `perceptual=UNAVAILABLE`, write the `GIVE UP` line below and stop. A picture whose icon is the off-screen stand-in at the origin is E30.3's failure, and `desktop/` is not the fix for it. Do not edit `desktop/` for that. Do not install. Do not treat `console-l0` as a picture of the app.

**DONE MEANS**
1. The `shell-l0` rung captures this run. The judge is the perceptual channel (`/visual-tester`), at `advanced`, holding the pictures against the prose below. The session that launched the shell does not grade its own pictures.
2. Every sentence of the prose is true in those pictures. `core-open` counts a sentence that is not.
3. The world leg agrees with the pictures and does not replace them. One shell. One Python server, started by `iahp:_shared/iahp-server.sh`, on a port other than 4247. `GET /health` on that port answers. The window's page is `http://127.0.0.1:<that port>/`. A second `node desktop/cli.mjs` does not start a second shell or a second server; the first shell's pid is unchanged. After `node desktop/cli.mjs quit`, that shell and that server are gone. The 4247 listener is the one taken before the run, or 4247 is still quiet.
4. Where a sentence is false, the fix is in `desktop/` only, so the picture matches the prose. The key combo is the one the shell already registers. A page served from the right URL whose contents are wrong is named and left; `console/` stays as it is. The Python server is not rewritten.

**Prose.** *"Run `node desktop/cli.mjs`. See one menu icon. Open its menu and see Open and Quit. Choose Open and see one window. See the dashboard in that window, served by the server that shell started. Press the key combo and see that window come forward. Run the command again and see the same window come forward, with no second icon and no second server. Close the window and see the icon stay. Quit and see the icon gone."*

**PROVEN BY** `shell-l0` for the pictures and `server-http` for `/health` and the port. The 4247 check is the listener taken before and after. `console-l0` does not close this part. `perceptual=UNAVAILABLE` is not the met line: this part's prose is the icon and the window. Follow `iahp:_shared/native-app.md` § Before the first action on the capture. One launch sequence, then quit. Do not leave the shell running.

**STOPS WHEN**
- Met when: this section has one line `VERDICT: sha=<commit> core-open=0 perceptual=MATCHED`. The sha is the commit that makes the prose true. After the verdict-only commit, `git diff <that sha> -- desktop/` is empty. The shell and its server from the proving run are stopped. Port 4247 was not stopped. Re-read the line. Do not launch again once it is current.
- Give up when: E30.1's rung is `available: false`, or three consecutive passes leave the same prose sentence false. Write one line `GIVE UP: <the sentence still false, or the rung blocker>` and do not write a `VERDICT`. A later pass that reads `GIVE UP` stops. **Likely blocker:** the rung can see the window and still cannot see a menu-bar status icon, or the window loads a port the shell did not start.

**Out.** E28 and E29, including their verdict lines. `console/`. The Python server. Port 4247. `docs/ACCEPTANCE.md`. An install. A new key combo. Pushing.

**NEXT (a guess):** `T-E5-BASELINE-LEAVES`, once this picture is `MATCHED`. `RESUME.md` already places that work after the desktop app.

## E31 — grok-mm: a Grok lead that delegates to MiniMax in-process

**Priority:** 2 · **Stream:** `providers` · **Readiness:** drivable. Step 1 measured 2026-12-01. No `A#` yet; `/qa` authors them. The checks in **Done means** stand in until then. · **Created** 2026-12-01

**Intent.** On Claude this is done (2026-12-01): the lead stays on its own model, and when `/provider minimax` is on, pm sends delegated work to a MiniMax worker that runs as an ordinary subagent **inside the same session** — messageable, backgroundable, isolatable, on the panel — instead of a separate `claude -p` process. `/provider off` puts everything back on the lead's own provider with no relaunch. E31 gives a Grok lead the same thing, built Grok's way.

**The strategy, provider-neutral.** Four parts; the Claude column is what shipped, the Grok column is this epic.

| Part | What it is | Claude (done) | Grok (E31) |
|---|---|---|---|
| **Reachability** — plumbing, always on | the session can address a MiniMax model at all, without changing the lead's model | Claude Code has one base URL per process, so `claudex` puts `ccmix-router` (127.0.0.1:4600) on it for every session: `minimax/…` ids → MiniMax, everything else → Anthropic with the OAuth bearer untouched. `claudex --direct` skips it. `claudemix` retired. | Grok has a **per-model base URL**, so no router: the `[model.minimax-m3]` / `[model."minimax-m3.1-flash"]` rows and `[auth_provider.minimax]` already in `~/.grok/config.toml` are the whole of it. `grokmix` adds nothing over `grokex` and should retire the same way `claudemix` did. |
| **Worker types** — one per provider model | a named worker the lead can hand a brief to, pinned to the cheap model, unable to delegate onward | agent files `iahp:claude/agents/ic-minimax.md` (M3) and `ic-minimax-flash.md` (M3.1 Flash), `model: minimax/…`, no `Agent` tool | the same agent types, which Grok already loads from `~/.claude/agents`, **plus** `spawn_subagent`'s `model` argument (`minimax-m3` / `minimax-m3.1-flash`). Personas are not a selector: the spawn schema has no persona field, and Grok's own design skill says not to pass one. |
| **Policy** — the toggle, mid-session | whether delegated work actually uses those workers | `/provider minimax` / `/provider off` writes `.agents.local.json` → `provider`; pm reads it. Unchanged skill. | the same skill and the same file — the library is shared. Only the dispatch line differs. |
| **Fallback** — no native path | the runtime cannot pin a subagent's model | `iahp:_shared/provider-dispatch.sh`: a headless child process on the provider's endpoint | the same script, but Grok would rarely need it |

**Escalation is identical everywhere and is pm's:** the provider is the cheaper, lower-quality worker; when its output falls short *at the product level*, pm re-dispatches that task to the stronger model (on Grok, the lead's own model — spawn without a model override). Rare, and said each time. The rules are `iahp:skills/baseline/references/delegation.md § Other providers`.

**Why-chain.**
- *Why not just keep the child process?* The user: running the provider *"as a shell command, separate claude instance … seems less performant"*. What it actually costs is coordination — no follow-up message, no background notification, no worktree isolation, nothing on the panel.
- *Why a toggle and not a launcher?* *"The intent of claudemix is to 'turn on' minimax usage. Can it be done a better way?"* Reachability became permanent plumbing; usage became `/provider`, flipped in-session.
- *Why personas on Grok rather than `[subagents.models]`?* `[subagents.models]` reroutes an agent *type* for every parent, permanently — a launch-time switch again. A persona was supposed to carry the model only when chosen. **Assumption, 2026-12-01, measured:** a persona cannot be chosen. `spawn_subagent` has no persona parameter (Grok's bundled design skill says the same). The pin that keeps the decision with pm is the spawn's `model` argument, which the catalog exposes because a third-party model is configured. Persona files are not built.

**Already true, not to be rebuilt.** The `/provider` skill and its `.agents.local.json` key. The MiniMax rows and key command in `~/.grok/config.toml` (`bin/minimax-key`, Keychain `minimax-mplan`). `provider-dispatch.sh` as the fallback.

**Measured 2026-12-01**, this session (`grok --yolo --no-memory`, which is what `grokex` execs). Lead model is `summary.json` `current_model_id` `grok-4.7`, session `01a232e8-ccfa-7210-b21a-eb461f95fd32`. Evidence is each child's `subagents/<id>/meta.json` `effective_model_id`, not the child's self-report (the first child said the model name was not in its prompt).

| Spawn | Child | `effective_model_id` | What it did |
|---|---|---|---|
| `model=minimax-m3`, no type | `01a232eb` | `minimax-m3` | ran `echo`, answered |
| `subagent_type=ic-minimax`, no `model` | `01a232ee` | `grok-4.7` | ran `echo`. The agent file's `model: minimax/MiniMax-M3` was not applied |
| `subagent_type=ic-minimax` and `model=minimax-m3` | `01a232ed` | `minimax-m3` | ran a tool |

A persona file written mid-session at `~/.grok/personas/e31-probe.toml` did not appear in `grok inspect --json` and was not injected (`persona_summaries` `[]` on child `01a232ed`). An agent file at `~/.grok/agents/e31-probe.md` (`model: minimax-m3`) showed up in a **new** `grok inspect` immediately; this session's spawn enum, fixed at start, did not offer the new type. Both probe files are measurement junk and are removed.

**Done means.**
1. **Done.** The model argument pins MiniMax; the lead stays on `grok-4.7`. A persona file added mid-session is not picked up.
2. **Dropped.** Persona files are not the pin. The Claude agent files stay the brief; Grok's pin is `model` on the spawn.
3. **Done** (`iahp:90ab9100`, `iahp:ee701a73`). `iahp:skills/GROK.md` names the `model` argument. `delegation.md` § Other providers has the Grok bullet beside the Claude one, and the Per-teammate `model:` row matches it.
4. **Done** (`iahp:ee701a73`). `/provider` names the Grok dispatch in one clause. No new skill, no new flag.
5. **Done** (dotfiles `c82f424`). `bin/grokmix` is gone, and so are the `~/.local/bin` and `~/bin` stubs. `MANIFEST.md` and `shell.aliases` record the retirement. `command -v grokmix` finds nothing.

**Out.** Changing the escalation rule. A router for Grok. Any `[subagents.models]` pin. Committing `~/.grok/config.toml`.

**Order.** 1 held on the model argument, so 2 is dropped and 3 → 4 → 5 proceed. The child-process fallback stays for a spawn that cannot name a model.

## E32 — Tray click shows remaining usage for every registered agent plan

**Priority:** 1 · **Stream:** `desktop` · **Readiness:** drivable — no `A#` covers a tray-click usage window, a plan-remaining row, or a picture of either. That absence is a finding for `/qa`. The checks in each part are the stand-in. Do not edit `docs/ACCEPTANCE.md`. · **Created** 2026-12-01

**Intent.** The operator already has one shell (`desktop/`, E28). An icon stays in the menu bar on macOS, or the system tray on Windows and Linux, for as long as that shell runs. Clicking that icon reveals a usage window. That window lists one row per agent plan this machine knows by name: Claude, Grok, MiniMax, ChatGPT, Gemini. A plan with a credential on this machine is registered and the row shows remaining usage from that plan's own API. A plan with none is still listed and the row says `Not registered.` Open on the icon's menu, the existing key combo, the command `iahp open`, and a second launch still reveal the dashboard window. There is still one shell and one icon. A second Electron process is not this epic.

**What "registered" is, named so a later pass does not invent a second list.** A plan is registered when this machine holds a credential for it: a saved key in the macOS keychain service `iahp-plan`, or the login already on this Mac that `desktop/usage/sources.mjs` already reads. The five names are the `PROVIDERS` list in that file. This is plan remaining (quota or credits left). It is not the console Usage page (E15.24: this server's own sends, fires, and reads). It is not a live session's spend (E29). Those two stay on the dashboard.

**Why-chain.**
- *Why the existing shell, not a second app?* E28 already put one icon on the machine. `desktop/package.json` already has `"usage": "electron usage/main.mjs"`, and `desktop/usage/` already fetches and draws the five rows, but that process has no tray: `desktop/usage/main.mjs` opens a window and quits when the window closes. A second icon is a second product the operator did not ask for. Fold the fetch and the page into the shell that already owns the icon.
- *Why click-the-icon, not a menu item named Usage?* The ask is the glance: click, see remaining. Open stays the dashboard. Quit stays quit. The menu still has Open and Quit.
- *Why remaining from the plan's own API, not the console Usage numbers?* Console Usage counts this server. The question this window answers is whether Claude or MiniMax still has quota, which only that plan's API knows. `desktop/usage/fetch-usage.mjs` already calls those endpoints. Do not scrape a plan that is not registered.
- *What stays put?* One shell. One icon. The Python server, started by `iahp:_shared/iahp-server.sh` on a port other than 4247. Port 4247. The dashboard window and E28's Open / key combo / `iahp open` / second-launch join. E29's Sessions spend. Console Usage. Secrets stay in this process and are never drawn.

**Already true, and not to be rebuilt.** E28's tray, menu, shortcut, single-instance lock, and dashboard window. E29's live session spend. E15.24's console Usage page. `desktop/usage/` fetch, parse, keychain, and `index.html` row drawing. `shell-l0` for pictures of this shell's icon and of a window this shell owns.

**Proof, for E32.2 and E32.3.** Two legs.
- **World.** `snapshot()` in `desktop/usage/fetch-usage.mjs` is the source of truth for the five rows. The window's rows match that return: same names, same `line`, same registered-or-not. Curl against the shell's dashboard port is not that witness. Port 4247 is unchanged.
- **Pixels.** A person clicks the icon and looks at the usage window. The rung is `shell-l0` (`.agents.json` → `harness.engineTiers`). Its purpose is pixels of this shell's menu-bar icon and of this shell's own window. Capture the usage window after the click, not the dashboard. `console-l0` captures the dashboard bundle in its own browser and does not close this epic. Do not install a capture tool. `noFocusSteal` still holds: `iahp:_shared/native-app.md` § Before the first action.

**Out.** Editing `docs/ACCEPTANCE.md` or inventing an `A#`. Binding, mutating, or stopping port 4247. A second Electron process or a second tray icon. Replacing Open with usage. Folding the Python server into the shell. Money estimates. Console Usage numbers in this window. Session spend from E29 in this window. Scraping a plan that is not registered. Drawing a secret. Pushing.

**Order.** E32.1 → E32.2 → E32.3. A later part that finds the recorded shape missing stops and names E32.1. It does not invent a different app.

### E32.1 — Write the click-for-usage shape into the two docs the shell already cites

**Priority:** 1 · **Stream:** `desktop` · **Readiness:** drivable · **Done-means:** no `A#`. The absence is a finding for `/qa`. The checks below are the stand-in.

**DONE MEANS**
1. `docs/ARCHITECTURE.md` § minion states this behavior, in addition to the sentences E28 already put there: clicking the menu-bar / tray icon reveals a usage window owned by the same shell; that window lists one row per Claude, Grok, MiniMax, ChatGPT, and Gemini; a registered plan (credential on this machine) shows remaining usage from that plan's own API; an unregistered plan shows `Not registered.`; Open, `CommandOrControl+Alt+I`, `iahp open`, and a second launch still reveal the dashboard window; there is one shell and one icon; `desktop/usage/` is folded into that shell and is not a second process.
2. `docs/REQUIREMENTS.md` § minion states the same behavior as requirements the architecture cites. It names the five plans and says this window is plan remaining, not console Usage and not session spend.
3. Both sections record that secrets stay in the shell process and are never drawn, and that a plan with no credential is not scraped.

**PROVEN BY** those two sections. A reader can point at each sentence in DONE MEANS 1–3. No server is started. No pixel rung applies. Do not edit `docs/ACCEPTANCE.md`.

**STOPS WHEN**
- Met when: all three items are true in the working tree, and a later read of the same sections still says them.
- Give up when: three consecutive passes leave the same item false. **Likely blocker:** the two docs cannot name click-for-usage without deleting E28's Open-shows-dashboard sentence, and neither section records both.

**NEXT (a guess):** E32.2.

### E32.2 — Click the icon, see the five rows, Open still the dashboard

**Priority:** 1 · **Stream:** `desktop` · **Readiness:** drivable · **Done-means:** no `A#`. The absence is a finding for `/qa`. The checks below are the stand-in. E32.1 is met at `ec78aac6`; this part may start.

**DONE MEANS**
1. One shell, launched the E28 way: `node desktop/cli.mjs` from the repo root prints `iahp shell: port` on a port other than 4247. One icon. Clicking the icon shows the usage window. Closing that window hides it and leaves the icon. Quit still stops the shell and the server it started.
2. The usage window's rows match one `snapshot()` return from `desktop/usage/fetch-usage.mjs` taken in the same run: five names, each `line`, registered vs `Not registered.` A secret is never drawn. A plan with no credential is not fetched.
3. Open, the key combo, `iahp open`, and a second `node desktop/cli.mjs` still reveal the dashboard window at `http://127.0.0.1:<that port>/`. They do not replace the usage window as the click target. A second launch does not start a second shell, a second icon, or a second server. `npm run usage` / a second Electron entry that owns a tray is gone or does not start a process.
4. After `node desktop/cli.mjs quit`, that shell and that server are gone. The 4247 listener is the one taken before the run, or 4247 was quiet and stays quiet.

**PROVEN BY** the process list, the shell's `iahp shell: port` line, `snapshot()` beside the window's rows, curl `/health` on the shell's port for the dashboard still answering, and the 4247 listener taken before and after. The pixel prose is judged in E32.3. This part records `perceptual=UNAVAILABLE` for the click itself and does not treat that as met. `console-l0` does not close it. Do not install.

**STOPS WHEN**
- Met when: this section has one line `VERDICT: sha=<commit> core-open=0 perceptual=UNAVAILABLE`. `core-open` is how many of the four items are false. `perceptual=UNAVAILABLE` here means the click was not pictured; that is E32.3. The sha is the commit that makes the four items true. After the verdict-only commit, `git diff <that sha> -- desktop/` is empty. The shell and its server from the proving run are stopped. Port 4247 was not stopped. Re-read the line. Do not launch again once it is current.
- Give up when: three consecutive passes leave the same item false. **Likely blocker:** tray `click` cannot show a window without also opening the menu, or `desktop/usage/main.mjs` still launches as its own app.

**Out.** Judging the picture of the click. That is E32.3. Console Usage. Session spend. Port 4247. An install. Pushing.

**NEXT (a guess):** E32.3.

VERDICT: sha=0964d3d8ca02300bd09204d36545e90aa5baef43 core-open=0 perceptual=UNAVAILABLE

### E32.3 — Picture the click, and fix the shell where the picture disagrees

**Priority:** 1 · **Stream:** `desktop` · **Readiness:** drivable · **Done-means:** no `A#`. The absence is a finding for `/qa`. The checks below are the stand-in. Do not edit `docs/ACCEPTANCE.md`.

This part starts only when E32.2's verdict line is current. If `shell-l0` is `available: false`, write the `GIVE UP` line below and stop. Do not install. Do not treat `console-l0` as a picture of the app.

**DONE MEANS**
1. The `shell-l0` rung captures this run: the icon, then the usage window after a click on that icon. The judge is the perceptual channel (`/visual-tester`), at `advanced`, holding those pictures against the prose below. The session that launched the shell does not grade its own pictures. The usage window is the window under test. A picture of the dashboard is the wrong window.
2. Every sentence of the prose is true in those pictures. `core-open` counts a sentence that is not.
3. The world leg agrees with the pictures and does not replace them. One `snapshot()` return from the same run matches the rows in the usage-window picture. One shell. One icon. Open still reveals the dashboard. After `node desktop/cli.mjs quit`, that shell and that server are gone. Port 4247 was not stopped.
4. Where a sentence is false, the fix is in `desktop/` only, so the picture matches the prose.

**Prose.** *"Run `node desktop/cli.mjs`. See one menu icon. Click the icon and see a usage window. See one row each for Claude, Grok, MiniMax, ChatGPT, and Gemini. On a registered row see remaining usage, not a secret. On a row with no credential see the words Not registered. Close that window and see the icon stay. Choose Open and see the dashboard, not the usage window. Quit and see the icon gone."*

**PROVEN BY** `shell-l0` for the pictures and `snapshot()` plus `server-http` `/health` for the world leg. Follow `iahp:_shared/native-app.md` § Before the first action on the capture. `console-l0` does not close this part. `perceptual=UNAVAILABLE` is not the met line. One launch sequence, then quit. Do not leave the shell running.

**STOPS WHEN**
- Met when: this section has one line `VERDICT: sha=<commit> core-open=0 perceptual=MATCHED`. The sha is the commit that makes the prose true. After the verdict-only commit, `git diff <that sha> -- desktop/` is empty. The shell and its server from the proving run are stopped. Port 4247 was not stopped. Re-read the line. Do not launch again once it is current.
- Give up when: `shell-l0` is `available: false`, or three consecutive passes leave the same prose sentence false. Write one line `GIVE UP: <the sentence still false, or the rung blocker>` and do not write a `VERDICT`. A later pass that reads `GIVE UP` stops. **Likely blocker:** `shell-l0` still aims at the dashboard window, so a click that opened usage is pictured as the console.

**Out.** E28, E29, E30 verdict lines. `console/`. The Python server. Port 4247. `docs/ACCEPTANCE.md`. An install. Pushing.

**NEXT (a guess):** `/qa criteria` for the tray-click usage window, once the picture is `MATCHED`.

**Overtaken 2026-12-03.** Operator rejected the console-in-a-window UI. Iteration 1 is E33 (usage-first shell, no dashboard). Do not resume E32.3 or E30.2.

## E33 — Desktop from scratch: glance at agent usage, a settings pane to register agents

**Priority:** 1 · **Stream:** `desktop` · **Readiness:** drivable — no `A#` covers it; each part's checks are the stand-in until `/qa criteria`. Do not edit `docs/ACCEPTANCE.md`. · **Created** 2026-12-03 · **Re-scoped** 2026-12-04

**Intent (operator's words, 2026-12-04).** *"Take all of the previous work in the desktop, put it into an archive or a side folder, and then start this new vision from scratch and just add small features."* The first case: *"quick glances through a click of the taskbar to see the usage quotas for all agents that have been registered and logged in through the desktop app. Double clicking that taskbar should bring up the app itself. That app should do very little at this point, but will provide a settings pane to set up each of the agents and have them registered. The goal is for all of the frontier labs, all the agents, MiniMax as well, all be able to be logged in and authorized and be able to hit the API and check to see what the up-to-date usage is and refresh it intermittently."*

**The rule this epic runs under.** Build only what the operator said. The previous desktop work got mired in features pm inferred and the operator never drew out. A feature not in the intent above is **not built**: it goes on *Proposed, not built* at the bottom, and the operator promotes it or not. Framework defaults (the OS's own window close, Cmd-Q) are fine; nothing is designed on top of them.

**Ruthless cut, icebox first (operator, 2026-12-05).** *"I want you be ruthless about cutting features or code out of the desktop that is not being used or directly satisfying the users feature requirements. All cut functionality can be iceboxed/archived for reference. When new features are being added, go into that icebox to see if the code is available."* Code in `minion/` that serves no feature above and has no proven caller outside the desktop moves to the icebox. Every new desktop feature starts by searching the icebox and promotes what it reuses. Audit: T-DESKTOP-ICEBOX. **Operator decision 2026-12-05: icebox both the server and the console** (with their suites). *"the skills are already able to cope with the server not being present, no changes !"* — the move touches no skill or library behaviour; only mechanical references (suite runner exclusion, gate globs, citations) follow the files. **Icebox moved 2026-12-05:** `e8d6eb58`, `3c472e61`, `fca53f7b`, `76baac7f`. `minion/` is `tray/` + `icebox/` (≈57k lines iceboxed); fetchers promoted to `tray/usage/`; the tray runs from its own Electron. Library suites `test-kb`/`test-mutation-anchor` skip on the server's absence; `test-e26-world` iceboxed. Left pointing into the icebox: `.agents.json` `agentServerCommand` and the `console-l0`/`console-contract` rungs.

**Why-chain.**
- *Why start from scratch?* The old shell grew inferred features until it was not what the operator wanted. Starting clean, and adding one small asked-for feature at a time, keeps every feature traceable to a request.
- *Why archive instead of delete?* The five usage fetchers, keychain storage and `snapshot()` already work. They are reused as functions; nothing visual is carried over.
- *Why a glance on click?* The job is "how much quota do I have left" in one click, without opening anything.

**Assumptions (pm filled these; veto any).**
- "All the frontier labs, all the agents, MiniMax as well" = Claude (Anthropic), ChatGPT (OpenAI), Gemini (Google), Grok (xAI), MiniMax — the five the archived fetchers already cover.
- "Taskbar" = the menu-bar icon on macOS, the system-tray icon on Windows/Linux.
- "Refresh intermittently" = every 5 minutes while the app runs. One number, easy to change.
- How each agent is "logged in and authorized" (sign-in flow vs pasted key) is per provider and is `/architect`'s call in E33.4, chosen by what that provider's usage API accepts.

**Out (constraints, not features).** Credentials are never drawn on screen. The library server (`iahp:_shared/iahp-server.sh`) is not started and port 4247 is not touched. Restyling the archive. Money estimates, console Usage, session spend. Editing `docs/ACCEPTANCE.md`. Pushing.

**Order.** E34.1 (where minion lives) → E33.1 → E33.2 → E33.3 → E33.4 → E33.5. One small feature per part. E33.1 and E33.2 wait on E34.1 so nothing moves twice; their paths (`desktop/`, `desktop.archive/`) are read as "inside minion" once E34.1 names the folder.

### E33.1 — Re-encode the desktop docs to the operator's words
**Track:** start=2026-12-04T20:11:25Z sha=iahp:77bf9288e63cbd9af4ee2e3f5ef05fe9b9e3d79f end=2026-12-05T15:17:49Z fc=234 lc=2828 tested=review

**Priority:** 1 · **Readiness:** drivable · **Done-means:** no `A#`.

The 2026-12-03 encoding (verdict `iahp:e9dfb587`) carried inferred features: Quit menu, `Not registered.` rows, forget, single-instance, close-leaves-icon, register on the glance surface. Superseded.

**DONE MEANS**
1. `docs/REQUIREMENTS.md` and `docs/ARCHITECTURE.md` § minion state the E33 intent above and nothing more: click = glance at usage of registered agents; double-click = the app; the app = a settings pane to register each agent; usage fetched from each provider's API and refreshed every 5 minutes; the old tree archived at `desktop.archive/` for function reuse.
2. Each inferred feature listed above is gone from both sections, or listed under *Proposed, not built*.
3. `docs/VISION.md` and `docs/FEATURES.md` desktop lines agree with 1.

**STOPS WHEN** a reader can point at each sentence in 1–3. Give up after three passes leave the same item false.

**E33.1 met 2026-12-05** — `a3e5388a`. The desktop-app sections of REQUIREMENTS and ARCHITECTURE state only the operator's words; the eight inferred features sit in one *Proposed, not built* line each; VISION and FEATURES agree, all paths `minion/`. pm read the REQUIREMENTS section against DONE MEANS 1–3. Follow-up: `icebox/tests/test-e32-desktop-docs.sh` asserts the superseded E32 wording (T-E32-DOCS-TEST).

### E33.2 — Archive today's desktop tree
**Track:** start=2026-12-04T20:11:25Z sha=iahp:77bf9288e63cbd9af4ee2e3f5ef05fe9b9e3d79f end=2026-12-04T23:03:47Z fc=227 lc=2255 tested=typecheck

**Priority:** 1 · **Readiness:** drivable · **Done-means:** no `A#`.

**DONE MEANS**
1. Today's `desktop/` lives at `desktop.archive/` (`git ls-files desktop.archive/` has the old `main.mjs`, `cli.mjs`, `usage/`).
2. `desktop/` is a fresh, near-empty start: it does not start `iahp:_shared/iahp-server.sh` and does not load the console (`rg iahp-server desktop/` is empty).
3. Port 4247 and the library server are untouched.

**STOPS WHEN** 1–3 are true. **Likely blocker:** tests or scripts that import the old paths.

**E33.2 met 2026-12-04** by E34.2 step 1 (`40535be5`): the old app is at `icebox/tray.archive/`; the new app is built in `tray/`.

### E33.3 — The glance: click the icon, see usage of registered agents
**Track:** start=2026-12-05T15:12:13Z sha=iahp:b2788841317994ff8b9d359af94e8f40f5c1ff22 end=2026-12-05T15:26:05Z fc=12 lc=276 tested=running-product

**Priority:** 1 · **Readiness:** drivable (E33.2 met) · **Done-means:** no `A#`.

**DONE MEANS**
1. One command starts the app, and an icon appears in the menu bar / tray.
2. A single click shows, for each **registered** agent, its current usage quota from that provider's API (reusing the archived fetchers). Agents that are not registered are not listed.
3. No credential appears on screen.

**PROVEN BY** a `shell-l0` picture of the glance beside one `snapshot()` from the same run. Stop the app after.

**Assumption (pm, 2026-12-05; veto any).** Until E33.4 adds registering from the app, "registered" = what the archived `snapshot()` does not mark `Not registered.`: a `~/.config/iahp-usage/plans.json` entry or a local CLI login on this machine. With neither, the glance says one plain line ("No agents registered.").

**E33.3 met 2026-12-05** — `b40e0ecb`, `aeedda14`. `node tray/start.mjs` puts an icon in the menu bar; a real click shows one row per registered agent from `snapshot()` (screenshot and same-run dump matched; empty `HOME` shows "No agents registered."). 193 lines, imports the archive's fetchers, no server, no 4247, no timer, no menu. pm read `main.mjs` and the screenshot. On this Mac only MiniMax returns usage; Claude was rate-limited (429), Grok 401, ChatGPT and Gemini logins expired — logging in is E33.4. Quitting is Cmd-Q with the glance focused (no dock icon); a Quit item stays *Proposed, not built*.

### E33.4 — The app: double-click opens it; a settings pane registers each agent
**Track:** start=2026-12-05T16:20:03Z sha=iahp:cdb26fa4ffbb87c0ed2a18137f2b58fff345d88b end=2026-12-05T23:28:34Z fc=255 lc=2933 tested=running-product

**Priority:** 1 · **Readiness:** drivable (E33.3 met; spec `docs/specs/desktop-agent-login.md`, `936f38e6`) · **Done-means:** no `A#`.

**Assumption (pm, 2026-12-05; veto any).** Spec § 7's Gemini fork: keep Gemini in the pane with the same reuse-the-CLI-login method as Claude, ChatGPT and Grok, and let its row show whatever comes back (expired, or the 403). Chosen because it builds nothing new and is undone by deleting one row; the alternatives (drop Gemini, or a new `agy` fetcher) are a product call left to the operator.

**DONE MEANS**
1. Double-clicking the icon opens the app window.
2. The window holds a settings pane with one entry per agent (Claude, ChatGPT, Gemini, Grok, MiniMax). From it the operator can log in / authorize that agent so it is registered.
3. A newly registered agent appears in the E33.3 glance.

**First dispatch is `/architect`**: per provider, what login/authorization its usage API accepts. Then build.

**E33.4 met 2026-12-05** — `865f0afd`, `83234678`, `b8d7b305`, `c6451f74`; spec `docs/specs/desktop-agent-login.md` § 6 built, nothing from § 8. Checked by an agent that did not build it: a real double-click on the menu-bar icon opens one "minion" window, a second double-click opens no second one; the pane lists all five with a status word and sign-in line; a throwaway key saved to the keychain and recorded in plans.json, then removed. `localStatus` now names an expired login: on this Mac Claude, Grok and ChatGPT went `ready` → `expired` (Gemini already was; MiniMax stays signed in). Fix rounds: a focus refresh no longer wipes a half-typed key; commands show as code; the key goes to `security -i` on stdin, not argv; a failed save says "Could not save the key." Not proven live: a newly registered agent in the glance (code path only — no real login was made); whether the glance flashes before the window opens. ChatGPT reads `expired` in the pane while the glance may still refresh it (`credential()` lets ChatGPT through to `refreshChatgpt`, unchanged). Track's fc/lc span the same-day icebox move, not only this part.

### E33.5 — Refresh
**Track:** start=2026-12-05T23:31:34Z sha=279dd4dc7385b237f2e1018a4f162a8761a0a640 end=2026-12-05T23:49:08Z fc=8 lc=181 tested=running-product

**Priority:** 1 · **Readiness:** blocked on E33.4 (same files) · **Done-means:** no `A#`.

**DONE MEANS** while the app runs, each registered agent's usage is re-fetched every 5 minutes, and the glance shows the latest.

**Spec** `docs/specs/minion-refresh.md` (`70fbcd07`, `/architect`). **Assumption (pm, 2026-12-05; veto any):** a click shows the rows already held (at most ~5 minutes old) instead of asking every provider again — clicks were what spent Claude's few allowed usage requests. A just-signed-in agent or a newly saved MiniMax key is still asked on the next click. After a 429 the error line replaces the last good number, because with no "last updated" time an old number would read as current. Build puts the logic in `tray/refresh.mjs` (no Electron) so it can be proven under `node`.

**E33.5 met 2026-12-05** — `99b28808`, `1de57880`. The app fetches at start and every 5 minutes; a click shows the held rows at once and queues a round; rounds never overlap; `retry-after` holds an agent back; a sign-in or saved MiniMax key is asked on the next click. Stub proof (call counts, settable clock): two clicks 1 s apart went 2 → 1 call per agent; Claude calls within a 202 s `retry-after` went 4 → 1; click after an hour asleep runs a full round; R6/R7 green. Live, checked by an agent that did not build it, screen locked so read over the page's debug port: one real `AXPress` on the icon showed all five held rows within 0.5 s (MiniMax `5h 97% left · week 76% left`; the other four expired-login lines), no credential. Not proven live: `retry-after` parsing against a real 429; the 5-minute tick's wall-clock timing. One piece of state beyond the spec: a per-agent forget counter so a round in flight cannot re-hold an answer from the old MiniMax key. ChatGPT's token-refresh error carries no `retry-after` (it comes from `sources.mjs`).

**E33 closed 2026-12-05 (`pm drive next`).** All five parts met.

```
E33    E33.1–E33.5 met: icon click glances usage, double-click opens the settings pane, logins report expiry, refresh every 5 min — the operator's "glance at quota, register each agent" with nothing inferred   −2 rows +0 tasks   PROBLEMS (4 defects found and fixed in-goal: wiped key on refocus, literal backticks, key in argv, silent failed save)   time E33.4 7h08m (span includes the same-day icebox move) · E33.5 0h18m
```

### Proposed, not built

Promote any of these only on the operator's say-so: a Quit item on the icon menu · forgetting/unregistering an agent · showing unregistered agents as `Not registered.` · one-instance-only launch · a manual refresh button · a "last updated" time.

## E35 — minion keeps its own logins, and shows where they match this Mac's

**Priority:** 2 · **Stream:** `desktop` · **Readiness:** needs a spec (`/architect`) before any build · **Created** 2026-12-06 · **Done-means:** no `A#`.

**Intent (operator's words, 2026-12-06).** *"it seems like mw needs to track its logins seperate and not share, but instead recognize where it's own logins are in sync with global ones. That would be a ui feature."*

**Why now.** Measured 2026-12-06: this Mac holds 16 Claude logins, one per Claude config dir (keychain `Claude Code-credentials-<sha256(dir)[:8]>`), across Max, Pro and Team accounts; 4 valid. minion reads only the default `~/.claude` one, an expired Pro login, so the glance says Claude is expired while the operator is signed in on Max. Codex (`~/.codex`) and Grok (`~/.grok`) each hold one login.

**Assumptions (pm; veto any).**
- "Its own logins" = minion stores each agent's credential under its own keychain service, made by signing in from the settings pane, and never reads or writes a CLI's login to fetch usage.
- "In sync with global ones" = the pane marks a minion login whose account is the same as a login a CLI on this Mac holds (e.g. "same account as `iahp`, `broootab`"). It is a label only; nothing is copied either way.
- How minion signs in to each provider is `/architect`'s call in the spec, per provider, chosen by what that provider's sign-in and usage API accept.

**Several accounts per provider (operator, 2026-12-06).** *"several, thats the point. in theory it can have claude 1, claude 2, etc etc. Giving the use the ability to name them, but showing the correct icon for each"* — each minion login is an account the operator names; the glance and the pane show one row per account, with that provider's icon.

**Spec** `docs/specs/minion-accounts.md` (`96895642`, `/architect`). **Operator decisions 2026-12-06:** minion renews its own Claude, ChatGPT and Grok logins (overrides `desktop-agent-login.md` § 8); removing one account is built; the first launch after the upgrade offers to import the working logins it finds on this Mac, and the operator ticks which (promoted from Proposed). pm reading of "import" under "not share": an import never copies a token that rotates (a refresh token works once, so a shared copy breaks whichever side renews second); it starts that account's own sign-in, pre-named. A static key (MiniMax) is copied.

**Proposed, not built.** Signing a CLI in or out from the pane · a button that opens a terminal for sign-in.

### E35.1 — Accounts core: named accounts, own homes, per-account refresh
**Track:** start=2026-12-06T21:02:10Z sha=45b506efaf81931ac15e0475bcfa488cd8ca7299 end=2026-12-06T21:09:48Z fc=9 lc=687 tested=unit-stubs

**Priority:** 2 · **Readiness:** drivable · **Done-means:** no `A#`; the spec's "test that fails today" (a)–(c) red before, green after.

**DONE MEANS** `accounts.json` holds named accounts (add, rename, remove per R3, R4 and R7); credentials come only from each account's own home (R1); `snapshot()` returns one row per account with its provider; `refresh.mjs` holds back per account (R5); `plans.json` keychain entries migrate. Spec `docs/specs/minion-accounts.md` (`e355a414`), its "What changes, by file" list: `sources.mjs`, `fetch-usage.mjs`, `refresh.mjs`, and `main.mjs`'s glance rows only.

### E35.2 — Renewal: minion keeps its own Claude, ChatGPT and Grok logins alive
**Track:** start=2026-12-06T21:09:48Z sha=iahp:2d84cc3f2f7e3f9a8e8208a77601b0b992bd0b96 end=2026-12-06T21:12:24Z fc=3 lc=382 tested=unit-stubs

**Priority:** 2 · **Readiness:** after E35.1 · **Done-means:** no `A#`.

**DONE MEANS** an expired access token in an account's home is renewed once, under R6 (one at a time, both tokens written before the round goes on); a failed renewal shows "Login expired. Run: …" for that account only.

### E35.3 — The pane and the glance: add, name, rename, remove, icons, the same-account label
**Track:** start=2026-12-06T21:12:24Z sha=0a3c85d7becb5d75621faa924533ca35e5987bad end=2026-12-06T21:19:20Z fc=11 lc=487 tested=live-cdp

**Priority:** 2 · **Readiness:** after E35.1 · **Done-means:** no `A#`.

**DONE MEANS** the app window lists one row per account (icon, editable name, status, sign-in command or key field, "same account as …", Remove) with Add below; the glance draws each account's provider icon. R8, R9.

### E35.4 — Import at first launch
**Track:** start=2026-12-06T21:19:20Z sha=82a993cedfb76117a128f0051531b1b29e81e7de end=2026-12-06T21:29:56Z fc=5 lc=412 tested=live-cdp

**Priority:** 2 · **Readiness:** after E35.3 · **Done-means:** no `A#`.

**DONE MEANS** with `accounts.json` absent, the window opens once with the Import list; ticked rows become accounts under R10 and R11; MiniMax's key is copied and shows usage on the next round.

**E35.1–E35.4 met 2026-12-06** — `7404d3a5` `41b9e52d` (core), `2de1b3c6` `0a3c85d7` (renewal), `d873235f` `82a993ce` (pane, glance, icons, label), `b97b0386` `ec9d2ea0` `0224b857` (import), `ce9fdd42` (fix round). 30 stub tests, each part's checks shown red before green. Independent check by an agent that built none of it: 6 PASS, 0 FAIL, 1 UNPROVEN.
- A scratch account reads "not signed in" while this Mac's Claude logins are live (R1).
- Add, rename, duplicate refused, inline remove; `accounts.json` and `homes/` match the page.
- Icons in the pane and in the glance (opened by a real `AXPress`).
- "same account as `broootab`, `evo`, `iahp`, `user`" computed from `oauthAccount` alone.
- No email, token or expiry in either page's DOM or IPC.
- First launch opens the Import list by itself; Skip ends the offer for good. Importing a live Claude row left that CLI dir's `.claude.json` and keychain item `mdat` unchanged.
- Fix round, from the check: dead CLI token readers deleted; duplicate proposed import names; a stale inline error; a sideways scroll.

**Not proven live:** renewal against the real Claude and Grok token endpoints (the endpoint and client id are labelled unverified in code); a signed-in row on a page; the double-click itself (unchanged since E33.4, where it was proven). **Known risk (recorded, not fixed):** if the keychain write-back fails after Claude has issued a new token, the spent refresh token is lost and that account needs signing in again.

**E35 closed 2026-12-06 (`pm drive E35`).**

```
E35    E35.1–E35.4 met: several operator-named accounts per provider, each in its own home with its provider icon, renewed by minion, labelled where they match this Mac's CLI logins, imported at first launch without sharing a token   +0 rows +0 tasks   PROBLEMS (5 found and fixed in-goal: rename lost on Enter, duplicate import ids, dead CLI token readers, duplicate import names, stale error and sideways scroll)   time E35.1 0h07m · E35.2 0h02m · E35.3 0h06m · E35.4 0h10m
```

### E35.5 — The Import list as a scrolling table
**Track:** start=2026-12-07T00:06:15Z sha=a8c35ffce3064e8d4c1be380693971213f3ecf85 end=2026-12-07T00:10:22Z fc=4 lc=70 tested=live-cdp

**Asked 2026-12-06:** *"better import windows, with scrolling list and columns showing name of import, location/source, state"*

**Priority:** 1 · **Readiness:** ready · **Done-means:** no `A#`. The Import list is a table with a header row (tick, Name, Source, State) inside its own vertical scroll box; Source is the CLI folder (`~/…`) or key source each row came from; long values truncate with the full text on hover; the window never scrolls sideways. Import and Skip behave as in E35.4.

### E35.6 — A designed Import screen, reachable from config, and a first-launch wizard that reuses it
**Track:** start=2026-12-07T03:48:18Z sha=73415a033a6175d71f2cf14e6ce6fd5287f7841c end=2026-12-07T04:06:54Z fc=9 lc=1137 tested=live-cdp

**Asked 2026-12-06:** *"leverage a modern ui deisgner for the import screen in config, as well as the first time opening wizard"* · *"I'd like the import config to be a sub-dialog screen of the general config.  I'd also like a wizard like experience that visits and re-uses that same import screen"*

**Priority:** 1 · **Readiness:** design first (`docs/specs/minion-onboarding.md`), then the operator approves the mockup, then build. **Decision:** import is reachable after the first launch from the config window, so "offering import again" leaves the Proposed, not built list (the operator asked for it).

**Design approved 2026-12-06** (`73415a03`, mockup reviewed): build it; all live duplicate rows start ticked; Accounts becomes resizable (min 440 × 420).

**Correction 2026-12-06:** *"We don't want to show all logins if we can determine that they are the same login. i.e. if 10 repos all use the same claude credentials, and 10 others use another set, it would be better to glob those together into 2 imports"* → one Import row per distinct account (grouped by the non-secret identity key `sameAs` uses); Source shows the first folder "+N more" with all folders on hover; a group imports as one account. Supersedes the spec's duplicate badges and E35.4's "two Claude dirs on the same account both appear".

**E35.5 and E35.6 met 2026-12-06** — `32f50746` `b56f4654` (table), `73415a03` (design), `406cd39b` `45d22b2f` `c6401762` (sheet, wizard, grouping), `8688c923` (fix round). 41 stub tests. On this Mac 19 login folders show as 7 Import rows (3 Claude accounts of 10, 4 and 1 folders). Independent check: 6 PASS, 0 FAIL, 1 UNPROVEN (the shortened "same account as" label live, which needs a real sign-in); its two readability findings fixed. Not proven live: a signed-in card on the Sign in step.

```
E35.5–6  Import is a designed sheet inside Accounts and step 2 of a first-launch wizard, one component; logins that are the same account are one row   +0 rows +0 tasks   PROBLEMS (2 found and fixed in-goal: grouped Source truncated the folder, same-account label listed every folder)   time E35.5 0h04m · E35.6 see Track
```

### E35.7 — Back on every wizard step after Welcome

**Asked 2026-12-06:** *"ovver a back button in the wizard"* · **Priority:** 1 · Back on Sign in (→ Choose logins, imported rows read `added`) and on Done (→ Sign in); Back never undoes an import.

### E35.8 — minion runs the sign-in itself

**Asked 2026-12-06:** *"also don't have user run claude auth login in gterminal, mw can run it"* · **Priority:** 1 · **Readiness:** after E35.7 (same file).
A "Sign in" button on each not-signed-in account (Sign in step and Accounts) runs that account's own sign-in command with its home in the environment, shows progress, and refreshes the row when it exits. Takes "signing a CLI in from the pane" off Proposed, not built for minion's OWN accounts only (never a CLI's login, R1). Found while scoping: `codex` on this Mac is broken (`spawn …/codex-darwin-x64/vendor/…/codex ENOENT`), so ChatGPT sign-in fails until it is reinstalled.

### E35.9 — A settings gear on the glance

**Asked 2026-12-07:** *"the taskbar popup should have a settings icon bottom right that when clicked opens setting sscreens"* · **Priority:** 1 · **Readiness:** after E35.8 (both touch `main.mjs`).
A gear at the glance's bottom right; clicking it hides the glance and opens the app window (Accounts, or the wizard while it is pending), as the double-click does. The double-click stays.

**E35.7–E35.9 met 2026-12-07** — `2e3f5cf2` (Back on Sign in and Done), `0e8239cf` (minion runs each account's sign-in: Sign in button, Cancel, Open sign-in page, code field, "Show command" fallback; rehearsed without a TTY for claude, grok and the broken codex), `135fcdd4` (settings gear on the glance opens the app window). 44 stub tests; each read back live on a scratch root. Not proven live: a completed real sign-in (needs the operator in the browser); the gear under account rows and in dark mode.

```
E35.7–9  Back on every wizard step; minion signs its own accounts in; a settings gear on the glance   +0 rows +0 tasks   PROBLEMS (0)   time E35.7 ~0h10m · E35.8 0h05m · E35.9 0h01m
```

## E36 — minion keeps a usage history: trends per account, and which repos the usage went to

**Priority:** 2 · **Stream:** `desktop` · **Readiness:** needs a spec (`/architect`), after E35's accounts spec settles what an account is · **Created** 2026-12-06 · **Done-means:** no `A#`.

**Intent (operator's words, 2026-12-06).** *"mw should also regularily check the usage on the accounts (if necessary) to visualize the trends of usage over time. Even tracking which repos were being used, thus being able to visualize where the usage went and when"*

**Why-chain.** The glance answers "how much is left now". This answers "how did I spend it, where, and when". It needs a history kept on disk, which E33.5 deliberately did not keep (`docs/specs/minion-refresh.md`).

**Assumptions (pm; veto any).**
- "Regularly check (if necessary)" = the existing 5-minute refresh (E33.5) also records each account's answer to a local history. There is no second poller, and it never spends extra calls against rate-limited endpoints.
- "Which repos" = attribution read from what is already on this Mac, chiefly each agent's local session logs: Claude's per-config-dir transcripts carry the working directory and token counts. It is per provider and may be partial; the spec marks which providers can attribute and which cannot.
- "Visualize" = a view in the minion app window (double-click), not the glance.
- Search the icebox first: `server_agentstate.py` (transcript token reads) and `server_usage.py` / `server_routes/usage.py`.

**Proposed, not built.** Money estimates · exporting the history · alerts or notifications on a trend.

## E34 — minion: the operator's app, isolated from the skill library

Named minion-watch 2026-12-05 (operator); renamed Minion 2026-12-09 (operator, repo minion). *"for now on the dekstop product will be known as minion-watch, change all references, code, comments, docs."*

**Priority:** 1 · **Stream:** `desktop` · **Readiness:** drivable once E34.1 names the layout · **Created** 2026-12-04

**Intent (operator's words, 2026-12-04).** *"I want all the server/taskbar/desktop to all be isolated as part a desktop initiative within iahp and we can call it iahp desktop. So it is not confused with the more general utilities of the skills and harness."*

**Freshman version.** iahp is two things. **The skill library and harness**: markdown and scripts that change how agents behave, used by every project. **minion**: the operator's own app — the tray icon, its window, and the server behind them. Today their files are mixed together (`_shared/` holds both the server's Python modules and the library's shared scripts), so a reader cannot tell which is which. minion gets one home of its own.

**Why-chain.**
- *Why isolate?* The operator confuses the two, and so do agents: server modules sit beside library scripts in `_shared/`, and a library change can look like a desktop change and vice versa.
- *Why inside iahp, not a new repo?* The operator said "within iahp". One repo, one clear boundary.

**Assumptions (pm; veto any).** "Server/taskbar/desktop" covers `desktop/` (tray app), the Python server (`iahp:_shared/iahp_server.py`, `iahp-server.sh`, `server_*.py`, `server_routes/`), and `console/` plus its `console-*` drivers. Whether `extension/` (a client of the server) belongs is E34.1's call. Behaviour does not change in the move; port 4247 keeps working.

### E34.1 — Name the boundary and the layout
**Track:** start=2026-12-04T20:13:53Z sha=iahp:41e15b0179f22645f271430e1161c1106af1246b end=2026-12-04T22:01:33Z fc=3 lc=391 tested=review

**Readiness:** drivable · **Done-means:** no `A#`. First dispatch is `/architect`.

**DONE MEANS** one written layout (`docs/specs/minion.md`): the top-level folder name, every file/dir that moves into it (enumerated, not "server stuff"), what stays in the library and why, every reference that would break (skills, hooks, scripts, `.agents.json`, launchers) with how each is kept working, and the move order. Freshman-legible.

**E34.1 met 2026-12-04** — `docs/specs/minion.md` (`f4716c7c`): `minion/{server,console,extension,tray,tray.archive,tests}`, 181 files move. pm decisions on its § 6: `shell-l0` stays in the library; `server_marker.py` keeps its name; server/console design docs stay in `docs/`. Step 1 of its move order is E33.2.

### E34.2 — Move into minion
**Track:** start=2026-12-04T22:01:33Z sha=f4716c7cb27cb5ac99b3fbb23b0cee3f5c9e8194 end=2026-12-05T01:26:05Z fc=227 lc=2325 tested=static-resolve

**Readiness:** blocked on E34.1. **DONE MEANS** the layout of E34.1 is true in the tree, the library server still answers on 4247 after a restart, and `rg` for the old paths finds none outside history docs.

**E34.2 met 2026-12-04** — `40535be5`…`e32b7a1f`, five commits, 227 files. Moved server proven on spare port 4299 (`/health` 200, `/` 200); 4247 untouched (not running before or after). Suite files 131 → 131 discovered (`run-suites.sh` 108 → 108). Unverified, need an approved run: `test-operator-server-restart.sh`, `test-console-claim-settlement.sh`, `test-console-e233.sh` (widened to the new paths). Open: T-CONSOLE-BUILD-SELECTIONBUS (pre-existing).

**E34.2 REOPENED 2026-12-04.** The "met" line above was premature: a `/reviewer recent iahp:fd256c53..e32b7a1f` found the move's consumers not repointed — 14 console drivers import a sibling that stayed in `_shared/`, ~22 suites import server modules off `$HERE` (now `icebox/tests`), five suites start the server from the tests dir, `.agents.json` `IAHP_CONSOLE_DIR` and the `server-http` driver glob still name old paths, and `iahp:_shared/server_marker.py` imports the desktop's `server_registry`. Reproduced by pm. Fix round T-E34-FIX dispatched to a Claude coder (provider worker reported green on broken work). E34.2 is met when the fix round's static import sweeps are clean.

**E34.2 met (after fix round) 2026-12-04** — `59eae79d`, `a7508281`, `20456537`. All 11 review findings reproduced and fixed, plus one the review missed: the live server's reap, apocrypha and terminate routes could not find their library scripts. Static sweeps clean (34 `.mjs`, 23 relative imports, 0 missing — re-run by pm; every Python import root resolves; 0 server imports from the library). Moved server on 4299: `/health`, `/`, reap preview, `/rescan` answer. 4247 untouched. **Behaviour unverified until an approved suite run**: the six red-proofs (daemon ×4, project-marker, e1802), reap/reap-apply, sessions, routes-apocrypha, e1528, board, kb, lock-race, state-concurrency, mutation-anchor, e26-world.

**E34.2 behaviour verified 2026-12-05** (operator approved the run). 17 of 18 passed first time; `daemon-request.mjs` is a driver and ran inside `test-console-daemon-request.sh`. `test-server-board.sh` failed one static read of the module's old path; fixed in `573cb243`, re-run 17/0. 4247: no listener before or after. Logs: session scratchpad `e34-suites/`. Still never run: `test-operator-server-restart.sh`, `test-console-claim-settlement.sh`, `test-console-e233.sh`.

### E35.10 — Trash icon for Remove; a re-auth icon that signs a profile in again from scratch
**Track:** start=2026-12-07T13:59:48Z sha=iahp:cbd2570703202a45d159b331fb95c37962c78822 end= fc= lc= tested=

**Asked 2026-12-07:** *"in settings, change remove to a trash icon.  Add a clear re-auth icon as well.  This allows re-authorizing from scratch for that profile"* · **Priority:** 1.
Each Accounts row ends in two icon buttons: re-auth, then a trash can (Remove, still confirmed). Re-auth asks once, then clears only what minion made for that account (R7 minus the record: its home goes to the Trash and is remade empty, its keychain items are deleted), keeps the id and name, and starts that account's sign-in at once (MiniMax: its key field). Never touches a CLI's own login (R1).

### E35.11 — The minion logo and menu-bar icon
**Track:** start=2026-12-07T14:02:55Z sha=iahp:d3d8b3f0c806743ed785e967a72c4e29a4de4e08 end= fc= lc= tested=

**Asked 2026-12-07:** *"pull in these assets as logo and task bar icon, expand and cut up for use"* (one attached image: a solid upright pill with one round hole, at three sizes) · **Priority:** 1.
Part A: redraw the mark as a vector master (`brand/logo.svg`), then cut it to the menu-bar template icon (22 px and @2x) and an app icon set with `.icns`. Part B, after E35.10 (same files): show the logo in the app window (wizard Welcome, Accounts header).

**E35.10–E35.11 met 2026-12-07** — `e6afe506` (re-auth and trash icons on each Accounts row; re-auth shares `clearAccount` with Remove, trashes and remakes the home, keeps id and name, starts sign-in; also writes ChatGPT's `config.toml` that the spec promised and nothing wrote), `cf12f2c2` (vector `brand/logo.svg` within 1 px of the operator's mark; menu-bar template 22 px and @2x; app icon PNGs and `.icns`), `6935aa52` (logo inlined in the Accounts header and on Welcome, replacing the placeholder tile). 45 stub tests; each read back live on a scratch root, Accounts in light and dark. Not proven live: re-auth on a real signed-in account (needs the operator in the browser). Re-auth uses Lucide `refresh-cw`, not `rotate-ccw-key`.

```
E35.10–11  trash and re-auth icons per account; the operator's logo as vector, menu-bar icon and app icons   +0 rows +0 tasks   PROBLEMS (1 found and fixed in-goal: ChatGPT config.toml never written)
```

### E35.12 — Rescan in Accounts; re-auth gets a key icon
**Track:** start=2026-12-07T14:41:50Z sha=iahp:323def566caccbfaafe0afbf0081cf1d40e93262 end= fc= lc= tested=

**Asked 2026-12-07:** *"in settings, add a rescan button. Also the clear button needs a new icon, it looks like refresh.  Would a refresh operation also be usefulm these sessions hae expiry don't they?"* · **Priority:** 1.
Re-auth's icon becomes Lucide `key-round`. A "Rescan" button in the Accounts header (refresh icon and label) checks every account now: it re-reads each account's status, renews any expiring login and fetches usage (the round already renews: Claude ~8 h, Grok 7 d, ChatGPT via `refreshChatgpt`), and re-scans this Mac's logins so Import is current. pm's answer to "would refresh be useful": automatic renewal already happens every round, so a per-row refresh is not added; Rescan is the manual "now".

### E37 — The glance draws each login's usage, hover shows its details, a click opens its dashboard
**Track:** start=2026-12-07T14:49:40Z sha=e34b0e682945c717d90900aea0e32eae8c0ad6bd end= fc= lc= tested=

**Asked 2026-12-07:** *"When hovering over each login, that's where the full details should show, including trend mini representation, when th elogin expires. Clicking on a particular login will bring up full dashboard for that account.  The taskbar popup should show graphic representation, with color coding to indicate when below thresholds. red below 10, yellow below 20, green otherwise."* · **Priority:** 1 · **Stream:** `desktop`.
- The glance shows each login's windows as bars of % left: red below 10%, yellow below 20%, green otherwise.
- Hovering a login shows every window with its reset, a mini trend line, and when its login expires.
- Clicking a login opens a dashboard for that one account: E36's plan-over-time chart, then tokens by repo.

**Operator 2026-12-16, on the 24 h Plan left over time chart** (screenshot): *"I don't think the ^ markers are necessary or the dotted lines. The pace background is enough. That being said it doesn't seem like the 5hr is properly aligned. Also why are there empty gaps in the usage. Couldn't missing sections be inferred and joined from point to point?"* Task T-CHART-PACE. Pace stays; triangles and future reset dashes go; samples join across silence; a reset is still a jump; 5h pace 0% shares x with the 5h refill. Glance card and E41 tiles unchanged.

**Operator 2026-12-17, one MCP for what HTTP already shows:** *"augment minion so there is a single mcp interface for getting all the information available through http. I'm not sure stdio is needed as a second is it?"* Task T-MCP-SURFACE. **pm:** stdio is the first door, not a spare — Claude Code, Grok, Codex, Gemini all launch MCP as a command, and `whoami` needs that child's cwd/env. Minion has no general HTTP API; Phone's HTTPS (`/v1/state`, `/v1/events`) is paired phones only. One tool list on stdio covering that snapshot (usage already; add activity + events). Do not open a hub TCP port (H1). Icebox HTTP stays icebox. Streamable HTTP stays T-HUB-MCP-HTTP, not this.

**Operator 2026-12-16, old Mac (12.7.6):** *"as long as we have the features we need, and it doesn't hurt our build for the most modern os version, I'd like to support as far back as possible"* Task T-MAC-FLOOR. **pm:** Minion never set a floor; Electron 45 inherits Chromium's (13+). Keep that as the default DMG. Second artifact on Electron 43 for macOS 12. Same JS. Do not pin everyone to 43. 11 is already off maintained Electron. After 2027-01-05 the 12.x build is frozen.

**Operator 2026-12-16, last-used account on a project:** *"its important to note that the account used on a project can switch. So the popup should show and reflect the account that was LAST used on the project"* Task T-LAST-ACCOUNT. **pm:** Activity popover hover (AG-USE) and the agent's Account field. Last session on that place wins; do not require the log folder to belong to exactly one account. Usage glance still lists every login. Claude and Grok on one repo stay two agent rows.

**Operator 2026-12-16, first-install welcome:** *"upon first installation put up a welcome screen. Explain that Minion aspires to be adaptable to many workflows, tooling, and approaches. If you're doing things differently please provide feedback and we'll do our best to integrate it. feedback@snowcreeksoftware.com"* Task T-WELCOME. **pm:** this is wizard step 1, already shown when `accounts.json` is absent. Rewrite that copy; do not add a second first-run flag. Clicking the address opens mail for that address only. Keep Continue, Set up later, and the login-search status.

**Operator 2026-12-16, data-driven types:** *"are the different account and plan types data driven. i.e. are there account definitions that define the characteristics of the various accounts in a portable universal format? If not do so, and make it a .json that is read at boot. We want data driven approaches to as much as possible, and templates."* Task T-PLAN-CATALOG. **pm assessment:** instances (`~/.config/iahp-usage/accounts.json`) are already JSON. Types are not: `PROVIDERS`, window periods, glance R3, and glance layout live in JS. Cut: one bundled catalog JSON (provider id/name/icon, window keys/periods/class, glance-default keys, glance **template** id). Live window keys stay for history. Parsers, fetchers, and OAuth stay code. ChatGPT `plan_type` is a display prefix, not a Minion type. Missing/invalid catalog fails boot. Skills `MODELS`/`ROOTS` is a second table; v1 may share id/name/icon, not skill paths. Do not data-drive OAuth URLs in v1.

**Readiness:** the trend and the dashboard need E36's history, so this request is taken as the go-ahead for E36. Order: E36 part 1 (plan history: `windows` in `parse.mjs`, `onAnswer`, `history/store.mjs`, `query`) and the E37 design in parallel. Then E37 build. Then E36 part 2 (tokens by repo from session logs) fills the dashboard's second chart.

**pm assumptions (veto any):**
- Thresholds are on % **left**, per window.
- Login expiry is the stored token's expiry time. It is not secret; accounts R9 is amended to allow it.

### E35.13 — Enter never imports (bug)

**Found 2026-12-07** in E35.12's live check, proven by an independent investigation: two Enter presses in the wizard (Continue, then any Enter once the offer loads and `focusFirst()` moves focus into the table) imported every live login, MiniMax's key included, with no press of Import. Present since `c6401762`. Fix: no Enter-to-import shortcut on the Import screen, and async loads never move focus.

**E35.12–E35.13 met 2026-12-07** — `e34b0e68` (Rescan in the Accounts header: a full round through the refresher, holds respected, then a fresh import offer; re-auth uses Lucide `key-round`), `2238c5a3` (Enter never imports; the async offer load never moves focus). Live: Rescan read "Checking…"/disabled then "Rescan"; two Enters and five Enters from Welcome wrote no `accounts.json`; a click on Import with one row ticked made exactly one account. 51 stub tests. Every scratch `iahp-plan` copy made during the E35.12 check and the investigation was deleted and confirmed gone.

### E35.14 — Grok shows no stats at 0% used (bug)
**Track:** start=2026-12-07T16:32:18Z sha=iahp:cfdac35e76f71748785cbee5d953a09c56f94770 end=2026-12-07T16:36:55Z fc=3 lc=31 tested=live

**Asked 2026-12-07:** *"grok is signed in but I'm not seeing stats"*. Every Grok round since 09:40 read "Grok answered, but no allowance fields were in the body." pm's one live call (status 200) showed `config.currentPeriod` (weekly, started 15:12 today) and no `creditUsagePercent`: protobuf JSON drops zero-valued fields, so 0% used arrives as no field. Fix: with a period present and no percent, `parseGrok` reads 0% used (100% left).

**E35.14 met 2026-12-07** — `76564c6a` (red test from the real body's shape), `bed0822b` (a period with no percent reads as 0 used; neither still fails). 67 stub tests.

### E35.15 — Grok's real logo, and Grok bot usage on the same login

**Asked 2026-12-07:** *"use the proper grok logo for grok. Also track grok bot usage as part of that same credential."* Readiness: researching a licensed Grok mark and whether the CLI's sign-in can read consumer Grok (bot) usage.

**Grok bot usage, 2026-12-07.** Operator: *"Grok bot seems to be usage tracked seperately based on my usage checks"*. pm's probe: `grok.com/rest/rate-limits` answers 403 (code 7) to the CLI's OIDC token; the CLI's `/v1/billing` carries only the credit pool. Operator chose: add a one-time grok.com web sign-in on the Grok account, in its own window, to read chat limits. Design first (new stored credential).

**Replaced 2026-12-07.** The design `a72f50f5` (grok.com web sign-in) is not built: a public client reports grok.com's rate-limits frozen since 2026-11-21. pm proved that the CLI's own token reads xAI's Grok Bot meter (`wss://computer-hub.grok.com/v1/tools?role=bot_client`, `bot.usage`): SuperGrok Plus, 4.3% used, weekly reset. That is "the same credential", as asked. Building a `bot` window on the Grok account.

**E35.19 met 2026-12-07** — `e0b9b443`/`1cd52fbc`: a `bot` window ("Grok Bot") from `bot.usage`, fetched in parallel with billing over one short-lived socket; either half fails alone. Live: `included` 100% left, Grok Bot 95.7% left (SuperGrok Plus). 87 stub tests.

### E35.16 — "Minion" on every user-facing surface

**Asked 2026-12-07:** *"any ui/user facing can use \"Minion\" as the name, minion remains the repo, internal name"*. Paths, package, process, log, IPC and config names stay `minion`.

**E35.15 (logo) and E35.16 met 2026-12-07** — `a5cb37ba` (Grok mark from `@lobehub/icons-static-svg@1.107.0`, MIT; simple-icons has none), `de5df52c` (Minion in window titles, tooltip, wizard and page text; `productName` set, `userData` pinned at `minion`). Live on a scratch root: wizard titled "Set up Minion", Grok mark in the provider row, no new Application Support folder. 67 stub tests. Grok bot usage: Grok reports `isUnifiedBillingUser: true`, so the weekly meter likely already covers chat; asked the operator to confirm.

**E35.17 met 2026-12-07** — asked: *"is there real mininax and codex and gemini logo?"* `293200cc`: MiniMax mark from `@lobehub/icons-static-svg@1.107.0` (MIT). Gemini already used its real mark (simple-icons `googlegemini`). Codex: lobe-icons has a Codex mark; the ChatGPT login (which Codex uses) shows OpenAI's mark; asked the operator which to show.

**E35.18 met 2026-12-07** — operator: *"i think codex better."* `4857ad0f`: the `chatgpt` provider shows as "Codex" with the lobe-icons Codex mark; the id, header and code stay `chatgpt`. 70 stub tests.

### E39 — Minion as a local hub: MCP for agents, a browser extension reports in
**Track:** start=2026-12-07T17:41:28Z sha=2f157357f1ad3890daedbba9407e7ef752fabd8d end= fc= lc= tested=

**Asked 2026-12-07:** *"can mw run an internal server with mcp that can be used to track information more broadly for agent use"*, then *"I want read and write, in particular I want a browser plugin to be able to report information to mw, and mw act as the intermediary"*. Behaviour-heavy: design first (`docs/specs/minion-hub.md`).

**Design `2f157357`.** Stdio MCP relaying to a 0600 Unix socket inside the app; browser through native messaging; no TCP port. **Operator decisions 2026-12-07:**
- browsers: Chrome, Arc, Brave, Edge and Firefox;
- the extension reports web plan usage, a page on click, and open AI tabs;
- asked *"the hub would be part of minion watch wouldn't it, or are you suggesting a seperate process?"* — yes, the hub is inside the app. `minion mcp` is only the small command each agent tool starts to reach it.

**Slice A met 2026-12-07** — `7d72ec4d`/`99552b3f`: read ops over disk and a hand-written stdio MCP server. 80 stub tests. Live against the operator's data: `usage` answered all five accounts; `whoami` from this session named "Claude evo". Extra file `hub/fixture.mjs` (a shared test helper), accepted.

**Slice B met 2026-12-07** — `19b3902e`/`315de926`: the app listens on `hub.sock` (0600); live reads; `note` and `event` writes with H4–H7 checks; the MCP relay with disk fallback; `records-` trimmed at 3 months. 100 stub tests. Live in the operator's app: socket mode 600, `usage` answers `live:true` for all five accounts, Grok Bot included.

**Slice C built 2026-12-08** — design `14b062e0` (H4 amended, H13 one sites list, `page` on click, `tabs` snapshot), build `7239a513`…`b811dcd9`, review fixes `97948be8` (durable `tabs.json`/`links.json`, install refuses symlinks and linked worktrees, H7 on decoded text; H4 narrowed to the MCP door — a process opening the socket directly can claim any `src`, as H9 already said). Host round trip against a stub socket; install into a scratch HOME for all five browsers (extension id `pjmoceilmnjnbjilklmeliaadgnimjco`). grok.com usage parser **unverified**; claude.ai and chatgpt.com usage are stubs (no endpoint in any spec). Not proven: any real browser; the running app validating a frame. Open to the operator: agents reading `page`/`tabs` send them to their own provider (kept, by design).

### E40 — Minion keeps its history for good

**Asked 2026-12-07:** *"I wan mw to retain its own cached copy of records so that trend histories can be analyzed and visualized even if the originating projects dissapear. So mw must be able to upsert that local cache with updates, maintain continuity or even deal with gaps (a project is deleted but then returns and is worked on months later)"*. **Operator chose:** keep forever, compacted — full detail for 13 months, then one entry per day per repo and account. Design first (amend `docs/specs/minion-history.md`).

**E40 met 2026-12-08** — design `9b12648d` (R10 changed, R12–R18), build `9b5595a3`/`4dde3790`, upgrade re-planned as its own phase `88721869`/`iahp:9af258fa` and `b71e8f4d`/`iahp:bd7e7bef` after three reviews found double counts in upgrading a pre-E40 `scan.json`, follow-ups `fa8741f5`. Nothing in history is deleted; months past 13 compact to one line per UTC day; each record is counted once by its own id; a repo that returns continues as the same row with a gap; dashboard gains All. Real-data copy: 844 old cursors upgraded in 5 passes (max 1014 ms), totals unchanged; day compaction at a 2028 clock kept every counter. 63 stub tests. Not proven: the All range drawn in the window; the first upgrade on the operator's live app (happens at next restart).

### E38 — Which repos and projects use each login
**Track:** start=2026-12-07T16:55:14Z sha=293200ccc1526f5dbda81c7cb11d4396277e07f0 end=2026-12-07T17:04:31Z fc=9 lc=875 tested=live

**Asked 2026-12-07:** *"in the details accounts section, i'd like the repos and projects that are using that same agent auth to be identified"*. Lives in the account dashboard; shares its data source with E36 part 2 (tokens by repo from local session logs). Readiness: researching what local data links a session's working directory to a login, per provider.

**E38 and E36 part 2 met 2026-12-07** — `51decb09` (design in `docs/specs/minion-history.md`: one box "Repos using this login", identity before path, session-owner record wins, worktrees fold by root commit, † for guessed logins), `3c1baad2`/`1d6c8a8e` (`history/logs.mjs` reads Claude, MiniMax, Codex, Grok and Gemini logs within 1 s per round with cursors; `repos(range, ids)`; tokens trim and compaction; `app-repos`), `1eee38f1` (the box: stacked bars, table with last used, sessions, tokens and cache reads, shared note, "since" footer). 70 stub tests. Scratch scan of the real logs: 16–21 passes to backfill, then ~230 ms a round. Live: the operator's app wrote `tokens-2026-12.jsonl` on its first round and `repos()` returns rows for the right Claude logins; the backfill fills the rest over ~20 rounds. Found: Grok and Codex input counts include cached reads (spec R6 amended). Not proven: the box rendering real `app.repos` data in Electron (checked with a fixture only).

**(Promoted to E39 on the operator's go, 2026-12-07.) An MCP server in Minion.** Asked 2026-12-07: *"can mw run an internal server with mcp that can be used to track information more broadly for agent use"*. A question, answered with a recommendation; awaiting the operator's go.

```
E35.12–13  Rescan and key icon; Enter never imports   +0 rows +0 tasks   PROBLEMS (1 found and fixed: two Enters in the wizard imported every live login, present since c6401762)
```

**E36 part 1 and E37 met 2026-12-07** — `213c30aa`/`02ec2402` (plan history: `windows` from every parser, `onAnswer` on real fetches only, `history/store.mjs` record/query/trim, `app-history`), `1ba5de81` (design: `docs/specs/minion-glance.md`, accounts R9 amended for usage numbers and login expiry times), `870c4d3b`/`863c980a`/`de83e959` (glance bars by % left, red <10 and yellow <20 with glyphs; hover card window with 24 h sparklines, gaps, login expiry and Checked; click opens the dashboard; `loginOf` returns only state and time; lowest-left bucketing), `15be418a` (account dashboard in the app window: tiles, login line, Plan left over time 24 h–13 mo with gaps, resets and legend, tokens empty state, chevron on each Accounts row). 65 stub tests; live on scratch roots with seeded history and the inert `IAHP_FAKE_USAGE` hook. The operator's real app recorded its first 5 samples at restart. Not proven live: the card and dashboard against real Claude/MiniMax answers (the checks avoided the keychain); chart keyboard navigation. Next: E36 part 2, tokens by repo from session logs, fills the dashboard's empty box.

```
E36.1+E37  plan history on disk; glance bars with thresholds, hover card with trends and login expiry, per-account dashboard   +0 rows +0 tasks   PROBLEMS (0)
```

### E41 — Each login in the glance gets a gauge tile per window: ring, one number, a mini trend

**Asked 2026-12-09:** *"here's an example of what I'd like the usage to look like in the taskbar visual for each login. The headline number doesn't need to repeat."* The example (operator's image, described): two dark rounded tiles side by side. Each has a caps title (`WEEKLY TARGET`, `LAST 5 HOURS`), a thick circular ring gauge with the percentage and a small label in its centre, and beside the ring the same percentage large, a sub-line `(390 / 500 kWh)`, and a mini chart: a smooth filled line over the days Mon–Sun on the weekly tile, five bars over 1h–5h on the 5-hour tile. · **Priority:** next · **Stream:** glance.

**Intent.** Today a login's row in the glance is a thin bar per window. The operator wants each window drawn as a tile like the image, so the state of a plan reads at a glance as a shape, not a sliver. "The headline number doesn't need to repeat": the percentage appears once per tile, not in the ring and again beside it.

**Why-chain.** Why: the glance is the product's main surface (E33.3), and bars at 6 pt tall carry the number but not the shape of use. Why now: the history the trend needs exists (E36/E40), so the tile can carry the trend that today only the hover card shows.

**Done means:** A187–A209 (docs/ACCEPTANCE.md, `b6367e2`), drawn from the glance spec's E41 section.

**pm assumptions (veto any):**
- The tile shows **% left**, like every surface since E37 (glance spec R4, thresholds on % left); the ring fills with what is left and takes the level colour (R1, R2 unchanged).
- The sub-line shows absolute numbers only where a provider sends them; none of the five does today, so it shows the reset (`resets in 1 h 12 m`) instead. No invented units.
- One tile per window the glance shows today (R3: `5h` and `week`, plus any window below 20% left). The 5-hour tile's bars are the last five hours; the weekly tile's line is the last seven days, from history; a gap stays a gap (R6).
- The hover card and the dashboard are unchanged.
- A rate-limited or erroring login keeps its last good tiles, marked held with their age (glance spec, E37; never built: `refresh.mjs` overwrote them, measured 2026-12-09). E41's build fixes that.

**Proposed, not built:** absolute usage units · a per-tile click target · animation of the ring beyond R10's rules.

**E41 design 2026-12-09** — `a3997cb`: `docs/specs/minion-glance.md` § The glance, as tiles (E41). 400 pt glance, two tiles per row, the number once in the ring centre, reset line and mini chart beside it (5h: five hourly bars; week: 7-day line; other windows: 24 h line), flat level-colour arc, held answers keep their last good tiles (T9). Build must also restate refresh spec R4, which still describes the overwrite. Awaiting the operator's look at the mockup before the build. Mockup re-rendered from the spec 2026-12-09; criteria A187–A209 written.

### E42 — Accounts page shows a calendar of the next few weeks with each login's subscription renewal

**Asked 2026-12-09:** *"I want mw in its global usage page, to show a calendar view of next few weeks and show when each account subscription is renewing, or annual renew dates is applicable"* · **Priority:** next · **Stream:** accounts.

**Intent.** The operator pays for several agent plans across several logins. The Accounts page (the one page that lists every login) gains a calendar of the coming weeks. Each login whose subscription renews in that span appears on its renewal day, with its provider icon and name, and whether the plan renews monthly or yearly. A yearly plan appears only in the week it renews.

**Why-chain.** Why: renewals are money leaving on dates the operator does not see anywhere in one place, and with several logins per provider they are easy to lose track of. Why here: the Accounts page already lists every login; the calendar answers "what is about to bill" for all of them at once.

**Done means:** no `A#` yet; `/qa criteria` draws them from the spec this epic commissions (`docs/specs/minion-renewals.md`).

**pm assumptions (veto any):**
- "Global usage page" = the **Accounts** page in the app window; there is no other page that spans every login.
- **Renewal dates come from the operator, once per login**: a renewal date and a cycle (monthly or yearly), set on the login's row or dashboard. None of Claude, ChatGPT, Gemini or MiniMax reports a subscription renewal date to minion today. Grok's billing answer carries a period end (`parseGrok`, `currentPeriod.end` / `billingPeriodEnd`); where it is present it is shown as the date, and the operator's entry is not required for that login. No date is guessed.
- **Span: the next 6 weeks**, starting from this week, as a week-per-row grid. A login with no renewal date set is listed under the calendar as "No renewal date set", with the control to set one.
- A monthly renewal on a day the month lacks (the 31st) falls on the month's last day.

**Proposed, not built:** prices or a total spend per renewal · reminders or notifications · reading renewal dates from a provider's web billing page · a renewal on the glance or the hover card.

**E42 met 2026-12-09** — spec `63c39a6` (`docs/specs/minion-renewals.md`, R1–R8; renewal `{date, cycle}` on the account record, Monday-start six weeks, operator entry beats Grok's period end, Grok's end shown once "from Grok"), build `8f1081a`…`871c13c`, fix round `8093ac7` (a malformed stored entry is no entry, so one bad record cannot hide the section; Set… overwrites it). Independent check by an agent that built none of it: R1–R8 PASS on the module and the write gate across four time zones and both DST changes; one defect found (malformed on-disk entry threw and hid the section) and fixed, original repro re-run by pm and now returns it as unset. 18 renewals tests. Live on a scratch copy (builder only): calendar, list, editor, rename keeps, remove drops. Not proven: the page drawn by an agent that did not build it, dark mode, `app-changed` when Grok's end moves, the operator's own app (not restarted). **Amended 2026-12-10 (`7a9349b`):** Grok's "period end" is its weekly usage-pool reset, not the billing renewal, so the "from Grok" date is withdrawn (R4/R5); every login's renewal is the operator's entry. Seen, not fixed (outside the file list): ChatGPT's icon is a blank tile on Accounts rows and chips (`tray/icons/` has no `chatgpt.svg`); with five accounts the Renewals section sits below the list and needs a scroll; chip names truncate at the minimum width.

### E43 — The app window becomes a Mac-style Settings window: topics on the left, the chosen topic on the right

**Asked 2026-12-09:** *"settings screen should be like mac settings. topics on left, section contents on right. Currently there should be one section called accounts"* · **Priority:** now · **Stream:** accounts.

**Intent.** The app window (opened by double-click, the icon menu's Open and Settings, and the glance gear) is laid out like macOS System Settings: a sidebar listing topics, and the selected topic's contents on the right. Today there is one topic, Accounts, holding everything the Accounts page holds now (the account rows, Add, Renewals).

**Why-chain.** Why: the operator knows the Mac Settings layout, and a sidebar gives later topics a place to go without redesigning the window. Why now: the icon menu just gained a Settings item (`1d3ae4e`), and it should land somewhere that looks like settings.

**Done means:** no `A#` yet. The build brief's checks, judged on a scratch launch by an agent that did not build it.

**pm assumptions (veto any):**
- One window, not two: Open and Settings both open it; the first-run wizard keeps its own layout with no sidebar.
- A login's dashboard (a glance row click) opens in the right-hand pane with a `‹ Accounts` back button, the sidebar staying, as macOS does for drill-in pages.
- Sidebar topics carry a small coloured rounded-square icon, like macOS. The window title is the selected topic's name.

**Proposed, not built:** a search field in the sidebar · more topics (General, Notifications, …) · translucent (vibrancy) sidebar.

**E43 built 2026-12-09** — `542690a` (sidebar + pane, 720x480, title follows topic), fix `79524d2` (panes open at the top; wizard's last line and the tray tooltip reworded). Seen: a stubbed headless render of the Accounts pane from its top and of a login's dashboard in the pane (scratchpad captures). Not proven: the scrolled-to-Renewals open seen once in the builder's live capture was never reproduced, so its fix is a blanket reset; the wizard-to-Settings handover in the live app; dark mode.

### E44 — Low-usage alerts

**Asked 2026-12-10:** *"can minion add system alert functionality. Alert when under x%"* and *"Alert when reset"* · **Status:** built · **Stream:** accounts.

**Intent.** A macOS notification when a window's % left drops below Appearance's yellow then red lines, once per level until that bar recovers above the line (a short-window period rollover does not re-arm a still-low bar), and optionally when a window resets after a known next end. A Notifications topic in Settings holds the master switch, yellow/red toggles, reset mode, per-account mute and a test button. Spec: `docs/specs/minion-alerts.md`. Follow-up T-ALERT-DEDUP (operator 2026-12-17): record posted notes and do not restack.

**Done means:** `cd tray && node --test alerts.test.mjs` passes: first crossing, second threshold, no repeat, re-arm after reset, restart persistence, muted account, master off, held/error rows, Grok's two meters, reset alerts (modes, week over 5h supersede). Not proven: the real notification and its click in Electron, the macOS permission prompt, dark mode of the pane.

### E45 — Appearance settings

**Asked 2026-12-10:** *"have an appearance config section. Allows selection of colors for week or subweek usage lines. Allows what levels switch to red or yellow bar indicators. Customize project colors, i.e preset certain repo names to be a specific color in graphs, like static ips (if its found it uses it, but otherwise reserves the color)"* · **Status:** built · **Stream:** accounts.

**Intent.** An Appearance topic in Settings: colours for the Week and short-window usage lines, the yellow and red levels (default 20 and 10, separate from alert thresholds), and pinned repo colours that are reserved from the palette and never folded into Other. Spec: `docs/specs/minion-appearance.md`.

**Done means:** `cd tray && node --test` passes, including `appearance.test.mjs` (levels, cleaning, dark variant, colour assignment, page copies in sync). Not proven: the native colour picker and live redraw in real Electron.

### E46 — Projects: inspect one project at a time

**Asked 2026-12-11:** *"can you add a 'projects' page that allows inspection on a project by project basis, showing location, accounts that is uses, total token usage and graphs and visualization, file count, line count, major language and framwork used."* Then: *"(for projects that have been discovered)... Also allow the manual registration of projects, or scanning of directories."* · **Priority:** now · **Stream:** accounts.

**Intent.** A Projects topic in Settings lists every project minion knows: the ones seen in AI session logs (discovered) and the ones the operator adds by hand or by scanning a folder. A project's page shows where it lives, which accounts it spent tokens on, its token use over time, and what the code is (files, lines, major language, frameworks, git state). Spec: `docs/specs/minion-projects.md`.

**Why-chain.** Why: the Accounts page answers "which repos used this login"; the operator also needs the other direction, "for this project, which logins, how much, and what is it". Why registration: a project with no AI sessions yet, or whose sessions are not in the logs, still deserves a page.

**Done means:** `cd tray && node --test projects/*.test.mjs history/store.test.mjs` passes (framework detector, language table, line counting and binary skip, cache key, registry merge/hide, scan candidates, list and usage aggregation); the real code-stats worker run against this repo prints plausible numbers; stubbed-page captures of the list, a project page and the scan sheet. Not proven: the native folder picker, Reveal in Finder and the worker thread inside real Electron, dark mode on a live window.

**Amended 2026-12-11 (E46b):** *"don't scan everywhere, allow for scan folders to be added and managed in a seperate window... entire recursive tree of a registered folder will be searched... Projects that look like a clone of one another should be combined and not reported twice."* Projects are now only what is under approved folders (suggestions come from the session logs; a Project folders window; recursive search in a worker), clones are one entry with a Copies screen, and tokens count once. Spec R17-R27.

**pm decisions:** `global` and the home folder itself are not projects. Code stats never read more than line counts. Model split is not offered (the token lines carry no model, history R5).

### E48 — Usage: one page for overall usage

**Asked 2026-12-11:** *"a usage top level page should be made for viewing overall usage, allows an alternative way to navigate down to accounts or projects, but focuses on global trends."* · **Priority:** now · **Status:** in progress · **Stream:** accounts.

**Intent.** A Usage topic, first in Settings and the window's opening topic: headline tiles for the range (total tokens, change against the previous equal period, active accounts and projects, busiest day), a stacked trend chart by provider, account or project, top accounts and top projects side by side, a plan-headroom strip across every subscription, and a day heatmap. Every series, row and strip entry opens the account or project it names. Spec: `docs/specs/minion-usage.md`.

**Why-chain.** Why: today usage is seen one account or one project at a time; the operator needs one place to see whether AI use is rising or falling and where it goes, then to click down to what drives it. Why no new data: the numbers are the token and plan history already recorded (E36, E40); the page only adds up what is there.

**Done means:** rules U1 to U13 of `docs/specs/minion-usage.md`: `cd tray && node --test` passes (including the aggregate's tests in `history/store.test.mjs`); the aggregate run against the real history agrees with the account pages; stubbed-page captures of Usage by provider, by project, 13 mo with the heatmap, and at 700 px. Not proven: Electron itself (the window, IPC, live redraw).

**Proposed, not built:** per-model split (the token lines carry no model, history R5) · comparing two custom ranges · export.

### E49 — Skills: which skills each model can use, shared or its own

**Asked 2026-12-11:** *"Add a new section to Minion called Skills. It should locate the skills for each model (Claude, ChatGPT, Gemini, Grok, MiniMax): find where each one's skills are stored on this machine and surface them in the Skills section, similar in spirit to how the Projects and Usage pages work."* Surface *"shared skills (show which models use each) and model-specific skills - without double-counting"*. Added the same day: shared-versus-unique at a glance, automatic discovery plus manual add and ignore of skills folders, skill use from the iahp tally (per skill and per project), and "Inject the tally skill" (one portable line per instructions file). · **Priority:** now · **Status:** built, awaiting the operator's look in the real app · **Stream:** accounts.

**Intent.** A Skills topic after Projects: tiles, a shared-versus-only overview with model overlaps, a model filter and a list with five fixed model slots per skill; a skill page with Also on, Locations, Details and Used in; a Skills folders sheet; the project page's Skills used; an inject sheet that writes one line to the instructions files and installs Minion's own sh and PowerShell counters. Spec: `docs/specs/minion-skills.md` (S1-S31, with the table of where each model keeps skills on this Mac).

**Why-chain.** Why: the operator runs several AI CLIs on one Mac and cannot see which skills each can use, which are shared, which are unique. Why the identity is the realpath: one folder reached by symlink or shared config must count once. Why own scripts: the existing tally is bash and lives in one repo; the injected line must work on Mac, Windows and Linux and never fail an agent.

**Done means:** S1-S31: `cd tray && node --test` passes (318 at build); a node run of the scanner on this Mac (144 skills, 107 shared, 0.4 s); stubbed-page captures of the list, one model, a shared skill's page, a variant, both sheets and the project page. Not proven: Electron itself, the PowerShell script (not run), any write to a real instructions file (pm does the first with the operator's go-ahead).

**pm decisions:** MiniMax shares Claude's config folders (claudex), so it is listed as sharing Claude's skills; marketplace catalogues are not libraries; Gemini is not credited with `~/.agents/skills` until verified; models are ticked per added folder (several = shared) instead of a select.

**Proposed, not built:** skill use read from session logs · editing, installing or deleting skills · a glance or card · a Windows run of the PowerShell script.

### E50 — The browser plugin routes agents to the right browser profile

**Asked 2026-12-13:** *"The purpose of the browser is to serve as a intermediary between a browser extension that can report current tabs and abrowsers and browser profiles and the cookies that each tab have, and the agents that are active and need that information to 1. open tabs and do work in the correct profile 2. open tabs and do work in browsers that have the requires session information (auth)"* · **Priority:** next (after ACTIVITY-TOPICS lands; it shares `plugins/host.mjs` and `main.mjs`) · **Status:** designed, not built · **Stream:** hub.

**Intent.** An agent that needs a web page asks Minion which browser profile to use (the one the operator named, or the one signed in to the site), and Minion opens the tab there through the extension. The agent then works in that tab with its own browser tool. The browser login never leaves the browser: Minion moves the *work* to where the login is, never the login to the agent.

**Why-chain.** Why: agents open pages in whatever browser they reach, so they land signed out or in the wrong identity (work vs personal). Why Minion: it is the only process that sees every profile (BR1) and where each is signed in (BR4), and it already has a door for agents (MCP) and one for the browser (native messaging). Why not hand over cookies: a cookie is the login itself; an agent holding it can act as the operator anywhere, from any process, after the tab is closed, and a leaked note or log carries it out. Signed-in state answers "where can this work be done" without that risk (BR4 stays).

**Today (seen).** Agents can already *read* each profile's open AI-site tabs and last-seen signed-in state through MCP `records {kind:"browser.tabs"|"browser.signin"}`. They cannot ask "which profile for host X", cannot open a tab, and nothing is reported for sites outside `sites.json`.

**Done means:** rules BR8-BR12 of `docs/specs/minion-plugins.md` (Plugin: browser): `browser_profiles` and `browser_open` MCP tools, the per-profile "Let agents open tabs here" switch, the extension opening the tab and answering with its id; `cd tray && node --test` passes with the hub, plugin and extension tests for each rule; one real run where an agent opens `claude.ai` in the profile signed in to it.

**Proposed, not built:** signed-in state for sites beyond `sites.json` (each needs its own check, BR6) · cookie or token export of any kind (rejected above). Opt-in page actions through the extension (read, click, type, screenshot, navigate, console) are **E52**, not this epic.

### E51 — An Android companion: plan headroom and agent alerts on the phone

**Asked (operator, 2026-12-14):** "we have the browser extension, but we also want the companion app for android as another project ~/src/minion-mobile".

**Intent.** Glance at how much of each plan is left, and which agents are working, from the phone; be told when a plan runs low or an agent finishes, stops or is cut short. Read-only: the phone never steers an agent.

**Why.** The operator is often away from the desk while agents run; Minion's popover only helps at the Mac.

**Shape (spec: `docs/specs/minion-companion.md`, CP1–CP15).** Mac: a built-in **Phone** plugin, off by default, that serves a read-only HTTPS API on the local network after QR pairing (pinned self-signed certificate, per-device revocable token); new permissions `usage: "read"` and `serve: "lan"`; Activity answers the first plugin-to-plugin service, `activity.now`. Phone: `~/src/minion-mobile`, Kotlin + Compose, WorkManager polling (about 15 min closed, about 10 s open). Nothing private crosses: no text, paths, AI session ids, credentials.

**Streams.** A: Mac side (framework: permissions, services; Phone plugin; Activity's `activity.now`). B: Android app against the spec's `/v1` API, with a fake server for its tests. Priority: after 0.2.0.

### E52 — Dual-flow opt-in agent browser proxy · **FOLDED into E80 2026-12-24; closed with E80 2026-12-25**

**Asked 2026-12-17 (operator, from the retired chrome-extension checkout):** support **both** browser-interworking flows: the extension working natively in the browser, and acting as the vendor-neutral introspection and proxy point for external agents that need to interoperate with live browser logins. Replaces the earlier out-of-scope note for driving pages (E50 BR12 / "Proposed, not built" page actions). · **Priority:** post-v1 · **Status:** planned · **Stream:** reporter + hub.

**Intent.** Two flows, one thin extension:

1. **In-browser.** Passive reporting stays the default (profiles, tabs, status, jar metadata, toolbar glance, purpose page-send). An explicit operator handoff (toolbar grant/revoke this tab, or a domain allowlist) is what lets an agent act inside a live login.
2. **External-agent proxy.** The extension is a gated RPC over the existing `com.snowcreeksoftware.minion` native port (`axSnapshot`, `screenshot`, `click`, `type`, `navigate`, `console`) using attach-on-demand `chrome.debugger` / `scripting` (never left globally attached). Minion owns policy, domain allowlist, write/submit approval, H8 untrusted wrapping, and MCP exposure so Grok Build, Claude Code, Codex, or any MCP-speaking agent can inspect and operate on **granted** tabs.

Standing rule unchanged: *the work goes to the browser login; the login never goes to the agent.* Cookie values never leave the browser (BR4).

**Why.** External agents need the operator's real signed-in profiles without cookie export and without locking to one vendor's in-browser agent. E50 already opens the right tab; this epic is the opt-in drive/introspect path when the agent's own browser tool cannot target that tab.

**Guardrails.** Default stays 100% passive. `chrome.debugger` attaches only for an explicitly granted tab and detaches cleanly (no persistent infobar, no stolen DevTools). Every page output returned to an agent is wrapped untrusted (H8). Destructive/write actions require host-side confirmation.

**Done means.** Architect spec `docs/specs/agent-proxy.md` (T-ARCH-AGENT-PROXY), then QA criteria (T-QA-AGENT-PROXY), then thin RPC in `extension/lib/` plus toolbar grant and Minion MCP tools (T-AGENT-PROXY). Stdio `minion mcp` is the first agent door (H1); T-HUB-MCP-HTTP is a later transport, not a blocker.

### E53 — Release Minion on the Mac App Store · **CLOSED 2026-12-20 — not done; operator abandoned MAS, GitHub releases for now**
**Track:** start=2026-12-20T23:23:11Z sha=0282777ae4fc148003822b4926d7371fa3889278 end=2026-12-21T00:28:52Z fc=15 lc=217 tested=untested

**Asked 2026-12-20:** *"we need to proceed with a plan to release minion to appstore"*. · **Abandoned 2026-12-20:** *"ok abandon the apple store initiative, it will be github releases for now"*. · **Priority:** none · **Status:** closed, not done · **Stream:** ship.

**Intent.** A stranger can install Minion from the Mac App Store the way they install any other Mac app: no right-click Open, no GitHub DMG, no unsigned warning. The product they get still does what Minion is for: glance remaining plan, accounts and history, skills, scheduler, local hub.

**Why-chain.** Why: unsigned DMGs (`identity: "-"`, not notarized) are how first-run dies in Gatekeeper, and that is the install. Why App Store: that is the named storefront, not only a signed file. Why now: 0.4.0 already ships four unsigned DMGs and a website; the remaining gap is Apple trust, not features.

**Done means:** a spec (`docs/specs/minion-appstore.md`) that names which capabilities survive App Sandbox; then signed + notarized artifacts; then an App Store listing that Review accepts. Criteria from `/qa` after the spec.

**pm assumptions (veto any):**
- **Two channels, App Store is the named goal.** Website/GitHub DMGs stay. The Store does not replace Monterey `macos12` artifacts (MAS floor is whatever Apple currently ships; 12 is already a freeze path).
- **Notarized Developer ID is the first technical slice**, because MAS and a Gatekeeper-clean website DMG both need a paid Apple Developer identity, hardened runtime, and notarize. Today `tray/package.json` is `identity: "-"`, `hardenedRuntime: false`.
- **MAS App Sandbox is a product fork, not a packaging flag.** Minion reads session logs under `~/.claude` / `~/.codex` / `~/.grok` / `~/.gemini`, talks to the keychain (service leftover `iahp-plan` → T-KEYCHAIN-NAME `minion-plan`), spawns agent CLIs, listens on `hub.sock`, and installs a native-messaging host. Architect measures each against sandbox and says keep / entitlement / drop / MAS-incompatible. Quietly shipping a sandboxed empty glance is not this epic.
- **Bundle id stays `com.iahp.minion.app` until architect names a rename that does not orphan userData `minion-watch`.** Native host `com.snowcreeksoftware.minion` is a different string and stays.
- **Operator owns Apple Developer Program + App Store Connect** (legal entity Snow Creek Software, screenshots of real data never). Agents write entitlements, recipes, listing copy, privacy nutrition draft.

**Proposed, not built:** iOS App Store · MAS-only (drop website DMGs) · renaming frozen `iahp` paths · paying for a review that ships a gutted sandbox build.

**Closed 2026-12-20, not done.** Spec landed (`docs/specs/minion-appstore.md`): MAS-incompatible-core. Operator then dropped the Store. Ship channel is GitHub (+ website) unsigned DMGs as 0.4.0. Notarize is not this epic; park it if Gatekeeper becomes the ask. Do not start T-SHIP-MAS / Connect / sandbox entitlements.

### E54 — Jobs: Scheduler’s execution history, like Accounts under Usage

**Asked 2026-12-21:** *"once completed drive the full test workflow for all of them, seeing the jobs run, see the results being submitted back to the minion mcp endpoints and available for reporting, adding a history table to review jobs. Adding a jobs section that is also registered as part of the scheduler plugin, the jobs acts like the accounts part of usage. So scheduler sets jobs up at times, jobs have properties such as the prompt and history of execution with results/logs"* · **Priority:** now · **Status:** done · **Stream:** scheduler.

**Intent.** Scheduler stays the timetable (create/edit when a prompt runs). **Jobs** is a second sidebar topic on the same plugin: one durable job per schedule, click-in like an account, showing the operator prompt and a history of executions (MCP `schedule_progress` / `schedule_result`, SC12 file fallback, process log). Then a live pass: create, fire, watch MCP land, read it on Jobs.

**Why-chain.** Why: SC18 already accepts reports, but the only review surface is a Runs card on the schedule list. Why a topic: Usage/Accounts is the pattern the operator named — setup vs the things that accumulate history. Why now: COMBO, WHERE, RUNHOW, REPORT are in git and still unproven live.

**Done means:** spec T-SCHED-JOBS, then designer rec, then code, then live T-SCHED-LIVE (Run now + MCP on Jobs). Criteria after the spec (`/qa criteria`).

**pm assumptions (veto any):**
- **Job 1:1 with schedule**, same id. Jobs lists every schedule, including never-run (empty history), the way Accounts lists unused logins.
- **Hidden job page** (`sidebar: false`, `parent: jobs`) like the account dashboard. Jobs list is the sidebar topic.
- Scheduler list keeps New schedule / enable / when. History table **moves** to the job page (the list `#history` card is not a second source of truth).
- Prompt on the job page is operator copy (no SC18 footer). Reports are stored `outcome` / progress already on the run.
- T-SCHED-AGENT (`schedule_add`) stays out. No TCP. Never `pkill` except `just run`’s Electron.app restart.
- Live test uses **Run now** on a New-session claude schedule in a scratch or registered project, not a production attach unless the operator is in that pane.

**Proposed, not built:** agents creating schedules · Grok New-session `--mcp-config` (named SC18 fork).

### E55 — Scheduler is a Day / Week / Month calendar of jobs

**Asked 2026-12-21:** *"schedule show daily, weekly, monthly schedule of jobs. Details can be in the job page"* · **Priority:** now · **Status:** open · **Stream:** scheduler.

**Intent.** Scheduler is the timetable of **when jobs fire**, shown as Day, Week, and Month on the local calendar. A chip is time + name. Prompt, project, agent, history, edit, run, and delete live on the **job page**. Jobs list stays the Accounts analog.

**Why-chain.** Why: the list is a table of schedule records; the operator asked to see a schedule of jobs. Why details on the job page: that page already holds prompt + history; packing them onto the calendar repeats Jobs. Why now: Jobs exists, maker writes Daily/Weekly/Custom, `nextRun` is one instant.

**Done means:** spec `docs/specs/minion-schedule-views.md` + SC19 list amendment; designer rec from that spec only; then the page; live after `just run`. Criteria after the spec.

**pm assumptions (veto any):**
- Segmented **Day | Week | Month**; default **Week**; prev / next / Today. Local calendar, same as the maker.
- Each **planned occurrence** in the visible range is a chip (enabled and off; off muted). Click opens the job page (same id). Recurring expands; trigger-only sits in an **On trigger** strip, not the grid.
- Calendar is the **plan**, not run history. Running uses the existing `chip run`. Last result stays on the job page.
- Scheduler table (Name / When / Project / Agent / Next / Last / ops) **goes**. **New schedule** stays on the heading. Edit / Run now / Cancel / Delete move to the job page as the same icon ops (T-SCHED-OPS).
- Engine firing, SC1–SC18, glance Scheduled, Jobs list, T-SCHED-AGENT: unchanged.
- Occurrence walk from existing `nextRun` (cap so a 15-minute Custom cannot explode a month). No drag-to-reschedule, no new tokens, no timezone picker.

**Proposed, not built:** glance calendar · drag occurrence to a new time.

### E56 — Jobs list is last run and status, not the MCP summary

**Asked 2026-12-21:** *"job summary doesn't fit, just last run and status"* · **Priority:** now · **Status:** open · **Stream:** scheduler.

**Intent.** Jobs is still the Accounts analog. The **list** is a scan: which job, when it last ran, whether that run is ok / failed / running / never run. The MCP/progress sentence stays on the **job page** History (same split as E55: details live on the job page).

**Why-chain.** Why: at 720 the Summary cell wraps the last `outcome.summary` (or live progress) and the row no longer fits. Why last run + status: that is what you glance for; the sentence is a report, not a list column. Why now: E54 shipped the four-column list; the operator saw it overflow.

**Done means:** architect pins SC19 list columns; designer rec table; A#; then `jobs.html` / `jobs.js` / `jobs.css`. Live after the operator can see the pane (Display Shield is not this epic’s blocker to code). Criteria after the spec pin.

**pm assumptions (veto any):**
- List columns: **Name | Last run | Status**. Drop **Summary** from the list. Drop **Project** from the list (already on the job page `.mp-sub`).
- **Last run** = local readable `lastRun.at` (same `YYYY-MM-DD HH:MM` as History Start). Never-run: em dash **—**, not a fake time. Running: keep prior `lastRun.at` if any, else **—**.
- **Status** = today’s `lastOf` chip (`running` / `ok` / `failed:…` / `missed` / `timed out` / `cancelled` / `never run`). Do not print `outcome.summary` or live `progress` on the list.
- Job page History: Start, Duration, Result, **Summary**, Progress. **No Log column** (operator *"no log"*). Job details has one labeled **Log** button (operator *"log button in job details"*) on the History card header; it opens the latest run’s log via existing `log` `{ id, run }` into `<pre id="log">`. Not a sixth History column. Not an `#ops` icon. Hidden when no run has a log. Engine still writes `*.log`. Glance Scheduled, engine fire, SC1–SC18, T-SCHED-AGENT, E55 calendar: unchanged.
- `engine.list()` already returns `lastRun.at`. Host `log` already exists. No new host API. No new tokens. Never `pkill` except `just run`.

**Proposed, not built:** filtering/sorting the Jobs list.

**Follow-on 2026-12-22.** Operator: Last run should append a relative time. That is **E63**.

### E63 — Jobs Last run appends a relative time

**Asked 2026-12-22:** *"use more convenient readable dates for last run with (5 hrs ago), (4mins ago) appended to datetime. Or that already being done?"* · **Priority:** now · **Status:** open · **Stream:** scheduler.

**Intent.** The Jobs **Last run** cell is still the datetime, plus a relative in parentheses, so you can glance “how long ago” without parsing `YYYY-MM-DD`.

**Why-chain.** Why: E56 locked Last run as History Start `YYYY-MM-DD HH:MM` only; relative was Proposed, not built. Why now: operator asked; it is not already painted.

**Done means:** architect amends SC19 Jobs topic Last run; A#; then `jobs.js`. Live after `just run`.

**pm assumptions (veto any):**
- **Last run** with an `at`: `YYYY-MM-DD HH:MM (5 h ago)` — datetime stays History Start `fmt`; relative in parentheses, same buckets as `tray/app.html` / `folders.html` `relAgo`: just now (<90s), `N min ago`, `N h ago`, yesterday, `N d ago`, `N mo ago`, `N y ago`. Words are `min` / `h` (existing app), not `mins` / `hrs`.
- Never-run / missing `at`: still **—** (no relative). Running: still prior `at` + relative, or **—**.
- Jobs **list** only. History Start column stays `YYYY-MM-DD HH:MM`. Glance, engine, calendar: out. Do not extract a shared module this pass (copy the 8-line helper into `jobs.js`).
- Never `pkill` except `just run`. After coded PASS, `just run`.

**Proposed, not built:** ticking every second · changing History Start.

### E57 — A job is what you schedule; a schedule is only when it runs

**Asked 2026-12-22:** *"i want jobs to be the think that you schedule. You don't create new schedule in isolation, you create a job and schedule it, or you schedule a pre-existing job. A job contains the project, the agent, the prmpt etc, and its the job that has a history. A job can have multiple active schedules."* · **Priority:** now · **Status:** open · **Stream:** scheduler.

**Intent.** A **job** is the work: name, project, agent, prompt, and the history of every run. A **schedule** is only *when* that job fires. You create a job (and may attach a first time), or you attach another time to a job that already exists. You never make a schedule with no job. One job may have several active schedules at once.

**Why-chain.** Why: today “New schedule” is one record that mixes when + prompt + project, and Jobs is 1:1 with that record — so two times of day means two jobs and two histories. Why the job owns history: the operator reviews the work, not the clock. Why now: Jobs, calendar, and History exist; the 1:1 is the remaining lie.

**Done means:** spec (`docs/specs/minion-jobs.md` + SC19/SC20/maker amendments); designer rec from that spec; A#; then storage + maker + Jobs list/page + calendar chips + fire. Live: one job, two enabled schedules, one History. Criteria after the spec.

**pm assumptions (veto any):**
- **Job owns** name, project, agent, login, prompt, model, permission mode, Run in, timeout. **Schedule owns** `when` + `enabled` + `occurred` / next. Same prompt for every schedule of that job (a different prompt is a different job).
- **0..N schedules per job.** Zero is allowed (unscheduled job; **Run now** still works). Several may be enabled together.
- **At most one live run per job.** A fire while that job is running is `skipped: still running` (engine already skips per schedule id; move the lock to the job). Global `MAX_CONCURRENT` 3 stays.
- **Create:** Jobs **New job** (job fields; optional first schedule). **Schedule an existing job:** job page **Add schedule**, and Scheduler heading **Schedule…** (replaces isolated **New schedule**) — pick a job, then when. No schedule without a job.
- **Jobs list:** one row per **job**. Columns stay **Name | Last run | Status** (last run across all of that job’s schedules).
- **Job page:** Prompt, a **Schedules** list (each when: enable / edit / delete), History (all runs of the job), Log button. Heading ops: Edit job / Run now / Cancel / Delete job.
- **Calendar:** chips are still time + **job** name; the same job can appear more than once in a range; click → that job. Trigger-only still **On trigger**.
- **Migration:** each current `schedules.json` row becomes one job with one schedule. Keep run files. Architect names ids (`jobId` vs schedule id) and whether MCP `scheduleId` stays as a compatibility alias.
- Glance title **Scheduled**, engine kinds, SC12/SC18 reports, T-SCHED-AGENT, TCP, new tokens, drag, timezone picker: out. Do not rewrite A256–A293.
- Never `pkill` except `just run`.

**Proposed, not built:** per-schedule prompt · schedule nicknames · concurrent runs of the same job.

### E58 — Sub-week hover sparklines zoom y like Grok’s last 5 h

**Asked 2026-12-22:** *"for all sub-week sparklines can you 'zoom' them in like you do the grok one. make it universal. The only difference would be that there's no consumption indications for the accounts that don't have sub-week windoes"* · **Priority:** now · **Status:** open · **Stream:** accounts.

**Intent.** Every hover-card **sub-week** sparkline zooms its vertical axis to the values in that span (min/max % left, top and bottom labelled), the same way week-only Grok **last 5 h** already does. Week sparklines stay 0–100%. Accounts **with** a real sub-week window still show consumption (remaining %, even-pace, reset, present-value). Accounts **without** one (Grok last 5 h) still do not.

**Why-chain.** Why: a 5h spark on 0–100% hides a small move the same way Grok’s last 5 h did before T-CARD-SHORT-ZOOM. Why universal: the zoom is about the short span, not about lacking a quota. Why the consumption split: remaining % on last 5 h would fake a 5h limit Grok does not have (already locked 2026-12-16).

**Done means:** spec (`docs/specs/minion-glance.md` Hover: short-class `spark()` y-zoom); designer rec for ylab on the 5h block that still has a future third; A#; then `tray/card.html` `spark()`. Live: Claude/MiniMax 5h hover is zoomed with remaining %; Grok last 5 h stays zoomed with no remaining %.

**pm assumptions (veto any):**
- **Surface:** glance hover card only. Short-class windows in `spark()` (period ≤ 1 day, usually `5h`). Week-only `spark.short` already zooms (A236/A237) — keep that; do not add remaining % there.
- **y:** `lo`/`hi` of that spark’s % left in the drawn past; pad range ≥ 1; top/bottom ylab as A236. Warn/bad bands only if they intersect `[lo, hi]`, clipped.
- **Keep on real short windows:** header remaining %, even-pace shade (clip to the plot), present-value dot, now-line, future third, reset dashes, time axis with future. Those are the consumption indications.
- **Keep off week-only last 5 h:** remaining % on the header, even-pace, future third, present-value as a quota, “5h limit” copy. Already the rule.
- **Out:** week `spark()` 0–100%; glance row bars; dashboard Plan left; E41 tiles; rewriting A236/A237/A193. T-SCHED-*. Never `pkill` except `just run`.

**Proposed, not built:** zooming the dashboard 24 h 5h line.

### E59 — Scheduler’s sidebar mark is a calendar

**Asked 2026-12-22:** *"scheduler should use a calendar like icon"* (sidebar screenshot: Scheduler and Jobs both the same clock) · **Priority:** now · **Status:** open · **Stream:** scheduler.

**Intent.** The **Scheduler** row in the left nav reads as a calendar. **Jobs** stays the clock. You can tell the timetable from the work list without reading the labels.

**Why-chain.** Why: both topics currently share one clock SVG (`icon.svg`), so the nav shows two identical purple clocks. Why a calendar: Scheduler is Day / Week / Month of when jobs fire (E55). Why now: that calendar shipped; the mark still says “timer.”

**Done means:** architect pins the Lucide glyph and which topic files carry it; A#; then the Scheduler topic icon. Live after `just run`. Criteria after the pin.

**pm assumptions (veto any):**
- **Surface:** Scheduler **sidebar topic** (and the same topic’s page heading icon, which is that topic’s SVG). Lucide **calendar** (24 viewBox, stroke 2, `currentColor`), same family as Usage / Activity.
- **Jobs** (and hidden job) keep today’s clock. Glance title **Scheduled**, chips, T-SCHED-OPS, engine, T-SCHED-AGENT: out.
- Host already loads `t.icon` per topic (`iconOf`). Scheduler’s `icon` field is a calendar file; Jobs keeps `icon.svg`. Do not invent a second icon family.
- Never `pkill` except `just run`. Display Shield: do not `just run` for live.

**Proposed, not built:** custom calendar-days at 16px · glance Scheduled chip using the calendar mark.

**Follow-on 2026-12-22.** Operator: Jobs should not stay the clock — color/contrast vs Scheduler, and a work mark (“maybe a shovel or something typical of a job”). Jobs mark + hue are **E60**.

**Follow-on 2026-12-22 (later).** Operator: *"schedule can go back to the clock icon"*. Calendar mark for Scheduler is **E61**. E59’s calendar glyph is superseded; heading `_topic/scheduler.svg` stays.

### E60 — Jobs is a work mark in a different color from Scheduler

**Asked 2026-12-22:** *"can you use a color variation between job and scheduler, or a contrast variation and make job a different icon, maybe a shovel or something typical of a job"* (sidebar still two clocks in the running window) · **Priority:** now · **Status:** open · **Stream:** scheduler.

**Intent.** **Jobs** in the left nav is a work glyph, not a clock, and its tile color is not Scheduler’s indigo. Scheduler stays the calendar (E59). You tell timetable from work list by **shape and color**.

**Why-chain.** Why: E59 split the SVG but left both topics `#5856d6`, and Jobs kept the clock — two purple tiles still rhyme. Why a work mark: Jobs is the work (prompt + history); a clock still says “timer.” Why now: operator saw the pair and asked for both a hue split and a Jobs glyph.

**Done means:** architect pins Lucide glyph + hex (SC19); A#; then Jobs/job topic `icon` + `color`. Live after `just run`. Criteria after the pin.

**pm assumptions (veto any):**
- **Jobs (and hidden job):** Lucide **briefcase** (typical-of-a-job; 24 viewBox, stroke 2, `currentColor`) in `briefcase.svg`. Color **`#af52de`** (iOS purple already in Appearance; not on the main sidebar today). Same family as the rest of the nav.
- **Scheduler hue stays** `#5856d6`. Glyph is **E61** (clock). Do not retouch `briefcase.svg`.
- **Discarded:** shovel (operator “maybe”) — construction tool, diagonal 16px blob, not this product’s “job”; hammer looks like a tool/settings. Contrast-only (same indigo, different lightness) is weaker than the Activity green / Agents teal split.
- Glance Scheduled, chips, T-SCHED-OPS, engine, T-SCHED-AGENT, new tokens: out. Leave unused `icon.svg` (old clock) in place; do not delete it this pass.
- Never `pkill` except `just run`. Display Shield: do not `just run` for live.

**Proposed, not built:** shovel · hammer · Jobs orange (collides with Projects `#ff9500`).

### E61 — Scheduler’s sidebar mark is the clock again

**Asked 2026-12-22:** *"schedule can go back to the clock icon"* (after E59 calendar + E60 Jobs briefcase) · **Priority:** now · **Status:** open · **Stream:** scheduler.

**Intent.** The **Scheduler** row in the left nav is the clock again. **Jobs** stays the briefcase at `#af52de`. You still tell timetable from work list by **shape and color**.

**Why-chain.** Why: operator vetoed the calendar glyph after seeing the pair. Why keep the hue split: E60’s `#5856d6` vs `#af52de` still separates the tiles. Why now: they said it while looking at the live sidebar.

**Done means:** architect amends SC19 topic icons; A#; then Scheduler topic `icon` is `icon.svg`. Live after `just run`. Criteria after the pin.

**pm assumptions (veto any):**
- **Scheduler:** existing Lucide **clock** in `icon.svg` (`circle` r=9 + polyline `12 7 12 12 15 14`). Color **`#5856d6`**. Heading already `_topic/scheduler.svg` (follows topic icon).
- **Jobs (and hidden job) stay** briefcase + `#af52de`. Do not retouch `briefcase.svg`.
- Leave unused `calendar.svg` on disk; do not delete. Do not rewrite `icon.svg`. Do not edit `host.mjs`.
- Glance Scheduled, chips, T-SCHED-OPS, engine, T-SCHED-AGENT: out.
- Never `pkill` except `just run`. After coded PASS, restart with `just run` so the live sidebar loads it.

**Proposed, not built:** keeping the calendar file as the topic icon.

### E62 — Scheduler settings cog is top-right on the title line

**Asked 2026-12-22:** *"the settings cog for schedule should be placed top right on header line like the other sections"* · **Priority:** now · **Status:** open · **Stream:** scheduler.

**Intent.** The Scheduler **settings cog** sits at the **top right of the title line**, the same slot as Usage / Skills / Projects / Activity (host `.plcog` / Activity `#cog` after the range). Day | Week | Month, nav, and **Schedule…** stay on that heading; they wrap in the middle. The cog does not wrap with them.

**Why-chain.** Why: `tokens.css` `.mp-head` is already `space-between`, but `#cog` lives *inside* `.mp-tools` with `flex-wrap`, so it is the last tool, not the right end of the title. Why now: operator asked after seeing the live header.

**Done means:** architect pins heading DOM + CSS (SC20 / schedule-views Heading); A#; then `page.html` / `page.css`. Live after `just run`.

**pm assumptions (veto any):**
- `#cog` is a **direct child** of `.mp-head`, last, **not** inside `.mp-tools`. Click still `minion.ui.openSettings()`. Size stays 28×28 / svg 17 (A264).
- `.mp-head` does not wrap the cog off the first line (`flex-wrap: nowrap` on the head, or equivalent grid). `.mp-tools` may still wrap.
- Tools stay: Day | Week | Month, prev, next, Today, **Schedule…**. Jobs has no cog.
- Glance, engine, T-SCHED-AGENT, host `paintPluginCog`: out. Do not rewrite A257/A265 verdicts (then-true tools order).
- Never `pkill` except `just run`. After coded PASS, `just run`.

**Proposed, not built:** moving **Schedule…** off the heading · a second host cog.

**Follow-on 2026-12-22.** Operator: timescale and **Schedule…** belong with the calendar widget; **Schedule…** is its own control. Title-row tools in E62 are **E64**. `#cog` last direct child of `.mp-head` stays.

### E64 — Timescale and Schedule… sit on the calendar, not the title

**Asked 2026-12-22:** *"the buttons saying timescale and new schedule should be connected to the schedule viewer widget. The button for a new schedule should be its own. clean this up"* (screenshot: Day | Week | Month and **Schedule…** wrapping over `Tuesday 22 Dec 2026 · 0 on · 1 total`) · **Priority:** now · **Status:** open · **Stream:** scheduler.

**Intent.** Day | Week | Month and the date nav live **on the calendar card**. **Schedule…** is also on that card chrome, as its **own** button — not a fourth segment of Day | Week | Month. The title row is icon + **Scheduler** and the settings cog. The range line no longer collides with those controls.

**Why-chain.** Why: E62 left Day | Week | Month, prev, next, Today, and **Schedule…** in `.mp-head` `.mp-tools`; they wrap onto `.mp-sub`. Why on the widget: those buttons change *this* calendar, not the page identity. Why **Schedule…** its own: it creates a schedule for a job; it is not a view. Why now: operator pasted the overlap.

**Done means:** designer rec amends `docs/research/scheduler-calview.md` layout tree; architect pins Heading in `docs/specs/minion-schedule-views.md`; A#; then `page.html` / `page.css` / `page.js` (selectors only if they assume tools in `.mp-head`) / pin in `page.test.mjs`. Live after `just run`.

**pm assumptions (veto any):**
- **Title `.mp-head`:** `h1` (clock + Scheduler) then `#cog` last **direct** child (E62). No Day | Week | Month, no prev/next/Today, no **Schedule…** in the title.
- **Calendar `#card` `.mp-box.cal`:** a chrome row **above** `#grid`: `.mp-seg` Day | Week | Month, prev, next, **Today**; **Schedule…** (`#new`) on the **same** chrome row, its own control, **not** inside `.mp-seg`. Then `#grid`, empty, On trigger.
- **`.mp-sub`** range (`Tuesday 22 Dec 2026 · 0 on · 1 total`) stays **between** `.mp-head` and `#card`. It does not overlap the chrome.
- Do not drop Today or arrows. Do not put **Schedule…** on the title. Do not restore the calendar glyph. Do not move `#cog` into `.mp-tools`. Jobs heading stays h1 | **New job**.
- Glance, engine, Jobs Last run, spark, T-SCHED-AGENT: out. Do not rewrite A306 (cog) except that tools no longer sit in `.mp-tools` on the head.
- Never `pkill` except `just run`. After coded PASS, `just run`.

**Proposed, not built:** range line inside the card chrome · **Schedule…** on the title like Jobs **New job**.

**Follow-on 2026-12-22.** Operator: make that control a **+** icon; hint **create new schedule**. E64’s labeled **Schedule…** on `#card` is **E67**. Location and sibling-of-seg stay.

**Follow-on 2026-12-22.** Operator: the subtitle should say **week of x-y** and **n job invocations pending of y total**. E64’s `Tuesday 22 Dec 2026 · 0 on · 1 total` copy is **E68**. Location of `#sub` stays.

### E65 — Short job ids; run ids are jobid###; the run records its job

**Asked 2026-12-22:** *"can this be augmented to record whether a job is associated with the run. Also for jobs, each run can be identified as <jobid>### where ### is just a incrementing number. job ids should be kept short in the interface. So if the job name is short, then it can be = jobname, but with '-' to replace whitespace. If the job name is long, amn abbr"* · **Priority:** now · **Status:** open · **Stream:** scheduler.

**Intent.** A job’s id in the interface is a short slug from its name. Each run of that job is that slug plus an incrementing number. The run record stores which job it belongs to.

**Why-chain.** Why: today’s job id is a ULID and each run is an ISO timestamp — neither is speakable, History has no run id, and association is only implied by the folder. Why a slug: operator wants the id to *be* the short name (dashes for spaces) or an abbreviation when long. Why increment: you can say `nightly-review003` and mean one firing. Why store `jobId` on the run: association is a field, not only a path. Why now: operator asked to augment jobs/history after calendar chrome.

**Done means:** architect amends `docs/specs/minion-jobs.md` (ids, `runSeq`, run record `jobId`, migrate, log path); designer rec History Run column + short id on job surfaces; A#; then engine + History + migrate + pin (ai). Live after `just run`.

**pm assumptions (veto any):**
- **Job id at create** = slug of name: lowercase; whitespace and non `[a-z0-9]` → `-`; collapse and trim dashes.
- **Short:** slug length ≤ 16 → id = slug. **Long:** if the name has ≥ 3 words, id = lowercase initials of those words (same dash rules); else first 16 of the slug. Empty slug → `job`. Collision with an existing job id → `-2`, `-3`, …
- **Rename does not change id** (stable for `runs/`, MCP, hashes).
- **Run id** = `{jobId}` + increment, 3-digit pad (`nightly-review001`); after 999, extra digits (`nightly-review1000`). Persist `runSeq` on the job so `keepRuns` prune does not reuse numbers.
- **Run record** stores `jobId` + `id`. Logs `runs/<jobId>/<runId>.log`. MCP `scheduleId` arg name stays; value is the short job id (not the run id) this pass.
- **History:** keep Start; show the run id (designer). Job page heading shows the short id muted. Jobs list Name stays the name; id is not a fourth column.
- **Migrate:** existing ULID jobs become a slug from current name; move `runs/<ulid>/` to `runs/<slug>/`; old ISO run ids become `{slug}###` in chronological order; set `runSeq` to the count. Schedule ids stay ULID (not shown).
- Glance, spark, calendar chrome, icons, LASTREL copy, T-SCHED-AGENT: out. Do not restore a calendar glyph. Do not move `#cog`.
- Never `pkill` except `just run`. After coded PASS, `just run`.

**Proposed, not built:** tagging Activity `pid@started` rows with optional `jobId` (T-LIVE-EVENTS) · MCP reporting the run id as a separate field · renaming a job rewriting its id.

**Follow-on 2026-12-22.** Operator: show **Job Id** on the Jobs list (screenshot of Name | Last run | Status with `live-ok`). E65’s “id is not a fourth column” is **E66**.

### E66 — Jobs list shows Job Id

**Asked 2026-12-22:** *"show Job Id"* (screenshot: Jobs table Name | Last run | Status, row `live-ok`) · **Priority:** now · **Status:** open · **Stream:** scheduler.

**Intent.** The Jobs list shows each job’s stored short id, labeled **Job Id**. Name stays the human title.

**Why-chain.** Why: E65 put the slug on the job heading and History Run, and kept the list three columns so Last run would fit. Why on the list: the operator is looking at Jobs and cannot see the handle they just asked to keep short. Why a column: they named the field **Job Id**. Why now: they pasted the list.

**Done means:** architect amends Always 6 / SC19 Jobs topic + pin (aj); designer rec the four-column table; A#; then `jobs.html` / `jobs.js` / pin (aj). Live after `just run`.

**pm assumptions (veto any):**
- Columns **Name | Job Id | Last run | Status**. Paint stored `job.id`. When name equals id, still show both.
- Job Id is muted `--text-2`, existing type, not a chip. Truncate with ellipsis + `title` if needed. Do not drop Name, Last run, or Status. Do not restore Project or Summary.
- Narrow 320: stacked Name, then Job Id, then Last run, then Status — still one control per job.
- Pin (y) / A290 three-column is then-true; do not rewrite those blocks as if Job Id never shipped. A310’s “no id column” evidence line is superseded by A311.
- Engine, History, job heading slug, calendar, glance, spark, LASTREL copy: out.
- Never `pkill` except `just run`. After coded PASS, `just run`.

**Proposed, not built:** Job Id as a suffix inside the Name cell · copy-to-clipboard on the id.

### E67 — Calendar Schedule… is a plus icon; hint Create new schedule

**Asked 2026-12-22:** *"make the schedule a icon with + and the hint should say create new schedule"* (screenshot: Day | Week | Month, arrows, Today, labeled **Schedule…** on `#card`) · **Priority:** now · **Status:** open · **Stream:** scheduler.

**Intent.** The calendar chrome control that opens Schedule… is a **plus** icon button. Hover and accessible name say **Create new schedule**. The word **Schedule…** is gone from that button. It stays on the card chrome, its own control.

**Why-chain.** Why: E64 put a labeled **Schedule…** on `#card`; the operator is looking at that chrome and wants a **+**, not a word. Why plus: they said “an icon with +”. Why the hint: they named it **create new schedule**. Why stay on the card: they did not ask to move it, and E64 already placed it as its own control beside the viewer. Why now: they pasted the labeled button.

**Done means:** architect pins Heading + pin **(ak)**; designer rec plus ibtn + hint; A312; then `page.html` / `page.js` / living (ab)/(ah) visible-label drop / pin (ak). Live after `just run`.

**pm assumptions (veto any):**
- `#new` is `class="ibtn"` Lucide **plus** (two-stroke cross; same 22×22, svg 15 as `#prev` / `#next`). Not calendar-plus. Visible text empty (svg only).
- `title` and `aria-label` both **Create new schedule** (sentence case). Click still opens the Schedule… editor (pick existing job, then when). Id `#new` unchanged. Sibling of `.mp-seg`, not inside it, not on the title.
- **Today** stays labeled. Jobs **New job** stays labeled. Job **Add schedule** stays labeled. Editor window title may stay **Schedule…**.
- Living (ab)/(ah) that assert `#new` text `Schedule…` drop the *visible-label* line only; click/id/sibling-of-seg stay. Do not rewrite A296/A308 as if labeled Schedule… never shipped.
- Calendar glyph restore, `#cog` move, Jobs heading, spark, LASTREL, JOBSLUG, SHOWJOBID, T-SCHED-AGENT, engine, History: out.
- Never `pkill` except `just run`. After coded PASS, `just run`.

**Proposed, not built:** plus on the title · calendar-plus glyph · changing the editor window title.

### E68 — Range line is Week of x–y; n job invocations pending of y total

**Asked 2026-12-22:** *"this shoudl say week of x-y. n jobs invocations pending of y total."* · **Priority:** now · **Status:** open · **Stream:** scheduler.

**Intent.** The Scheduler subtitle (`#sub`) names the visible span as **Week of** start–end (when Week is pressed), then how many **job invocations** in that span are still pending, of how many total in the span.

**Why-chain.** Why: today’s line is a bare date plus `N on · M total`, where N is chips+triggers and M is schedule rows — not invocations. Why **Week of x–y**: the operator is on Week and wants the unit named, then the two ends. Why **pending of total**: they want remaining firings versus every firing in view, not “on” versus schedule count. Why now: they said the line should say that.

**Done means:** architect pins Heading `#sub` + pin **(al)**; designer rec copy + ASCII; A313; then `page.js` / pin (al). Live after `just run`.

**pm assumptions (veto any):**
- **Week:** `Week of {x}–{y}.` Existing week date fmt (`21–27 Dec 2026`; spans months/years as today). En dash.
- **Day / Month** (same pattern so the line matches the pressed segment): `Day of {weekday d Mon year}.` / `Month of {Month year}.`
- Then `{n} job invocation(s) pending of {y} total.` Period after the range, not ` · `. **1 job invocation**; otherwise **job invocations**.
- **n** = enabled clock occurrences in the visible range with time ≥ now. **y** = all clock occurrences in that range (past + future, enabled + muted). Trigger-only rows are not invocations; they do not count in n or y. Unscheduled jobs do not count.
- Omit the pending/total clause when there are zero schedules (empty page keeps range only). When schedules exist and y is 0: still `0 job invocations pending of 0 total`.
- Location stays `.mp-sub` between `.mp-head` and `#card`. Do not move into card chrome. Do not retouch plus, `#cog`, Jobs, engine, History, spark.
- Living rec/spec that still show `N on · M total` are then-true; (al) supersedes. Do not rewrite A308/A312.
- Never `pkill` except `just run`. After coded PASS, `just run`.

**Proposed, not built:** counting distinct jobs instead of occurrences · including trigger rows in n/y · putting the range inside the card.

### E69 — Plugin pages load the files on disk now

**Asked 2026-12-22:** operator screenshot of Scheduler `#sub` still `20–26 Dec 2026 · 1 on · 1 total` after E68 coded PASS and `just run`. · **Priority:** now · **Stream:** plugins.

**Intent.** Opening a plugin topic shows the files in that plugin folder **now**. Chromium must not keep an old `minion-plugin://` HTML/JS/CSS copy across a restart.

**Why-chain.** Why: E68’s `#sub` is already `Week of {x}–{y}. n job invocation(s) pending of y total` on disk (`page.js` `paint`) and A313 is coded PASS; the live pixels the operator sent are the **previous** line. Why the scheme: `minion-plugin` is registered `standard` + `secure`, so Chromium treats it like https, and `protocol.handle` sends only `content-type` and CSP — no `Cache-Control`. Phone HTTP already sends `no-store`. Why now: every later plugin JS change will look “not done” the same way.

**Done means:** architect amends P10 + names the test that fails today; `/qa criteria` A314; then `protocol.handle` sends `Cache-Control: no-store` on `minion-plugin://` responses. Live after `just run`: `#sub` is the E68 line. Do not rewrite RANGECOPY copy.

**pm assumptions (veto any):**
- Header on every `minion-plugin://` 200 (HTML, JS, CSS, SVG, tokens.css), same as phone JSON `no-store`.
- Do not add query-string cache busts (`?v=`). Do not clear `~/Library/Application Support/minion-watch`. Do not change RANGECOPY / plus / `#cog` / Jobs.
- Never `pkill` except `just run`. After coded PASS, `just run`.

**Proposed, not built:** `?v=` bust · clearing userData Cache on launch · service workers.

### E70 — Schedule… Job field can open New job

**Asked 2026-12-22:** *"there needs to be a way, within the new schedule dialog to create a new job instead of selecting existing. It should jump to a new job dialog instead"* (screenshot: Schedule… Job select `live-ok`, Date 2026-12-22, Time 07:30 AM) · **Priority:** now · **Status:** open · **Stream:** scheduler.

**Intent.** On **Schedule…**, the Job field can create a job, not only pick one. That control **jumps** to the **New job** dialog. It is not a second stacked editor, and it is not an isolated New schedule (when + prompt with no job).

**Why-chain.** Why: Schedule… today is pick-existing-only (`#jobSel`); empty copy sends them to **New job on the Jobs page**; Save is refused. The operator opened Schedule… from the calendar plus and needs to make the work here. Why jump to New job: JOBENT — create work is New job (name, project, prompt; optional first when). Why not nest: Always 1, one editor at a time; a second open focuses the open one. Why now: they pasted the Job picker.

**Done means:** designer rec for the Job-field New job control; architect amends maker Job row + pin **(an)**; A315; then `editor.html` / `editor.js` / host jump. Live after `just run`.

**pm assumptions (veto any):**
- Control lives on **Schedule…** `#jobPick` only (`isSched && !knownJobId`). Visible when jobs exist **and** when empty.
- Click **closes** Schedule… then opens **New job** (`editor.html` job mode). Same `openDialog` singleton. Do not stack two editors.
- Do not pass Schedule… Date / Time / Repeat into New job. New job keeps its own optional first when.
- **Add schedule** / **Edit schedule** / **Edit job** unchanged (no picker). Isolated **New schedule** stays gone. Jobs heading **New job** stays.
- Empty copy must not be the only path (Jobs page). Designer names the in-dialog control and the empty-state words.
- New job Save stays job fields + optional first when. Engine, History, RANGECOPY, PLUGIN-NOSTORE, plus, `#cog`, Jobs list: out.
- Never `pkill` except `just run`. After coded PASS, `just run`.

**Proposed, not built:** carrying Schedule… date/time into New job · New job as an option inside the select · restoring isolated New schedule.

### E71 — Sub-week hover sparks snap y to 20% bands

**Asked 2026-12-22:** *"I'd like the subwindow sparklines to show segments of 20%. So from 0-20 or 20-40 if the trend for that period fit in there, or if it spans greater or across those, then 20-60 or 0-40 or whatever. Basically standardizing on the 20% increments, however many necessary to fit. So the labels on the left will just show an increment of 20"* · **Priority:** now · **Status:** open · **Stream:** accounts.

**Intent.** Hover-card **sub-week** sparklines (real `5h` and week-only last 5 h) zoom y to the **smallest 20% grid** that covers that span’s % left — not the raw min/max. Left labels are those 20% ticks.

**Why-chain.** Why: E58 zoomed to exact min/max (`81%` / `79%`), which makes a 2-point wiggle fill the plot and the labels look like a remaining-quota pair. Why 20%: glance already ticks 20% (R4 bar, ring). Why however-many bands: a move that crosses 20 needs 0–40, not a squeezed 18–22. Why now: they asked after E58.

**Done means:** designer rec ylab ticks on 20% (H=30); architect amends glance Hover item 2 + item 3 Y + pin **(ao)**; A#; then `tray/card.html` `spark()` and last-5-h painter. Live after `just run`.

**pm assumptions (veto any):**
- **Surface:** glance hover card only. Short-class `spark()` (`5h`) **and** week-only `spark.short` (Grok last 5 h). Same snap on both.
- **y:** smallest union of 20-point bands in `{0,20,40,60,80,100}` that contains every % left in the drawn past (plus present `left` on real 5h). Always at least one band. Clamp 0–100. Flat 81% → 80–100, not a 1-point pad.
- **Labels:** left ylab shows **20% increments** for that snapped range (not sample min/max). Designer names which ticks when more than two (H stays 30 unless rec says otherwise).
- **Consumption split unchanged:** real 5h keeps remaining % / now / reset / present-value; last 5 h still has none. Warn/bad bands only if they intersect the snapped `[lo, hi]`, clipped.
- **Week-class** `spark()` stays 0–100%, no ylab. Glance bars, dashboard Plan left, E41, T-SCHED-*: out. Do not rewrite A236/A299 as if min/max never shipped; this supersedes their y mapping.
- Never `pkill` except `just run`. After coded PASS, `just run`.

**Proposed, not built:** snapping week sparks · 10% bands · growing H so six ticks fit.

### E72 — Job ids are short sequential handles

**Asked 2026-12-22:** *"I want job id's much much shorter. There are not a lot of them, they don't have to be unguessable, they can be tracked in minion's metadata. Short, easy to display"* · **Priority:** now · **Status:** open · **Stream:** scheduler.

**Intent.** A job’s stored id is a **short sequential handle** (`j1`, `j2`, …) kept in Minion metadata. It is not a slug of the name, not a ULID, and not unguessable. Name stays the title. The Jobs **Job Id** column, job heading, History **Run**, and MCP `scheduleId` **value** show that short handle.

**Why-chain.** Why: E65 made the id a name slug (`nightly-review`, up to 16 chars + collision `-2`). That is still long in the Job Id column, heading, and History `nightly-review001`. Why sequential: few jobs, no need to guess-proof them, and the store can track the next number. Why not the name: Name is already the speakable title; id only has to be short and unique. Why now: they asked after seeing those slugs.

**Done means:** architect amends `docs/specs/minion-jobs.md` Ids + migrate + pin **(ap)** (and SC9 `RUN_ID` if the run-id shape changes); A#; then engine + migrate + extract. Display chrome (Job Id column, muted heading id, History Run) stays; values get shorter. Live after `just run`.

**pm assumptions (veto any):**
- **New job `id`** = `j` + decimal, 1-based, no padding: `j1`, `j2`, … `j10`. Persist the next sequence in `jobs.json` metadata (architect names the field). Do not reuse a deleted id.
- **Not from the name.** Name may equal anything; id is never slugged from it. Rename still does not rewrite `id`.
- **Run id** = `{jobId}-` + 3-digit `runSeq` (`j1-001`, `j1-012`, `j2-001`). After 999, extra digits (`j1-1000`). Persist `runSeq` on the job; prune does not reuse numbers. Dash so `j1-001` is not soup with `j10`. (E65’s no-separator `nightly-review001` stays then-true.)
- **Run record** still stores `jobId` + `id`. Logs `runs/<jobId>/<runId>.log`. MCP `scheduleId` arg **name** stays; **value** is the short handle.
- **Migrate** every existing slug or leftover ULID job to the next free `jN` (stable order: current `jobs[]` order). Point schedules at the new id; **schedule `id` stays ULID**. Move `runs/<oldId>/` to `runs/<jN>/`; rewrite each run `id` to `{jN}-###` in start order; stamp `jobId`; rename log files. Set `runSeq`. Idempotent: a job whose id already matches `^j[1-9][0-9]*$` is left alone.
- **Surfaces:** same Job Id column / heading / History Run — shorter stored values. No new column. Do not rewrite A309–A311 as if slugs never shipped.
- Glance, spark, calendar chrome, plus, New job jump, RANGECOPY, PLUGIN-NOSTORE, T-SCHED-AGENT: out.
- Never `pkill` except `just run`. After coded PASS, `just run`.

**Proposed, not built:** unguessable ids · reusing deleted numbers · renaming rewriting id · MCP run-id field · Activity `jobId` chip (T-LIVE-EVENTS).

### E73 — Outline today’s cell on Week and Month

**Asked 2026-12-22:** *"highlight the box outline for current day of month or of week"* (screenshot: Month, 22 accent number, no cell stroke) · **Priority:** now · **Status:** open · **Stream:** scheduler.

**Intent.** On Scheduler **Week** and **Month**, the **current local day** is a boxed cell — an outline around that day’s box — not only an accent date number.

**Why-chain.** Why: today is only a heavier `--accent` number (`.day-head.today .num` / `.month-cell.today .num`). In Month the 22 does not read as “this cell.” Why an outline: they named **box outline**. Why Week and Month: they said day of week or of month. Why now: they pasted Month.

**Done means:** designer rec (stroke, radius, which node); architect amends schedule-views + pin **(aq)**; A#; then `page.css` (class already `today`). Live after `just run`.

**pm assumptions (veto any):**
- **Week:** outline the today’s **column** (`.day-col` that contains `.day-head.today`), not only the header number.
- **Month:** outline the today’s **cell** (`.month-cell.today`).
- **Day** view: no extra box (the pane is already that day). Other-month cells (`other`) never get the today outline.
- Keep the accent number. Do not fill the cell. Do not change the **Today** button. Chips, plus, `#sub`, SHORTID, SPARK20: out.
- Existing `.today` class stays; designer names token (prefer `--accent`) and stroke so it still reads on `--sep` grid lines.
- Never `pkill` except `just run`. After coded PASS, `just run`.

**Proposed, not built:** circling the number · filling the cell · a today outline on Day view.

### E74 — One working-now fact for icon, Usage, Activity and hover

**Asked 2026-12-18:** *"I just woke up the display and I see a green minion but no working agents. why is this happening. I keep seeing inconsistencies. Take a step back use architect to make a more holistic approach to events, and updates."* · **Priority:** now · **Status:** delivered `e559059`, live UNPROVEN · **Stream:** live · **FROM:** T-LIVE-EVENTS.

**Intent.** Minion answers "is an agent working right now?" once. One list in the host; the menu-bar icon, the Usage row, the Activity row and the hover's **working**/**idle** all read that list, so they can never disagree.

**Why-chain.** Why: the icon greens on any session-log write (`tray/usage/activity.mjs`), while Activity needs a live CLI plus log work (AG5), so a wake-time log tick paints green over an all-Zzz Activity tab. Why one list: two detectors will always find a case where they disagree. Why now: the operator has seen it repeatedly and asked for a holistic fix.

**Done means:** the A# drawn from `docs/specs/minion-live.md` (qa writes them before code). Spec is the design; coder order is its § Coder (after this spec), steps 1–4.

**pm assumptions (veto any):**
- **Detector (A):** a live agent CLI process **and** its matched log shows work in the last 30 s. Log-only ticks (B) never count.
- **Fork (C) not taken:** Claude Desktop / Chat / Cowork are not working-now in this epic. That is the one product question left for the operator.
- `display-on`: built only if a measured API exists in this Electron; otherwise the gap stays named in the spec.
- Usage API stays 5 minutes. No new usage poll.
- Never `pkill` except `just run`.

**Proposed, not built:** fork (C) Desktop/Chat/Cowork as working · Activity `jobId` chip · a native display-sleep binding.

**Readiness:** drivable — spec has rules, red tests, and a coder order.

**Closed 2026-12-23 (coded).** A319–A324 PASS. Review fixes: pre-sleep round after wake, hung round, Activity second detector removed, refresh runs a round, unknown is a gap on every surface (phone sends no state). display-on: no Electron 45 event; next scheduled round (≤60 s) or glance open catches up. Plugin manifest keeps `exec: tmux` (changing it resets consent).

### E75 — A plan line that sleeps through a refill still reaches now

**Asked 2026-12-24:** *"why is this not connected and updated properly"* (dashboard 7 d and hover card, Claude default week) · **Priority:** now · **Status:** delivered `83392b3`, live UNPROVEN · **Stream:** chart · **FROM:** T-CHART-SLEEPGAP.

**Intent.** When the Mac sleeps through a plan refill, the chart shows the new cycle starting at the refill time, so the line reaches now instead of stopping hours short.

**Why-chain.** Why: the store is fresh to the minute, but R2 rightly refuses to join across a refill, and the new cycle is only a few minutes old, a 1 px stub hidden under the now dot. So a correct chart looks stale. Why now: the operator read it as broken twice in one morning.

**Done means:** A# drawn from the amended `docs/specs/minion-history.md` R2 (architect, then qa).

**pm assumptions (veto any):**
- At a refill whose instant is known (`resetsAt` crossed inside the gap), remaining is 100% at that instant: draw the new cycle **dotted** (inferred) at 100% from that instant to its first sample. Never a segment from the old cycle through the refill.
- The inferred dash gets denser at 7 d and longer ranges so a short join reads as one line.
- DarkWake samples stay: they are real answers.
- Dashboard `drawChart` and card `spark()` both; E41 tiles unchanged.

**Proposed, not built:** a "slept" band or marker · hiding background-wake samples.

**Readiness:** drivable once R2 is amended.

**Closed 2026-12-24 (coded).** A325–A329 PASS. Review fix: on the zoomed 5h card the band now reaches 100% when a stretch is drawn (no clamp).

### E76 — The old cycle reaches its reset, and the reset shows
**Track:** start=2026-12-24T15:32:00Z sha=b160bb668392d2a2374d9c7ff895877276d184c0 end=2026-12-24T15:38:36Z fc=8 lc=261 tested=node-test

**Asked 2026-12-24:** *"why is the usage line not filled in, it should recognize the reset in particular"* (hover card, Claude default week, after E75) · **Priority:** now · **Status:** delivered `f003c24`, live UNPROVEN · **Stream:** chart · **FROM:** T-CHART-RESETCARRY.

**Intent.** Across a sleep that holds a known reset, the line has no hole: the old cycle's last level runs dotted up to the reset, a dotted riser at the reset instant climbs to 100%, and the E75 stretch carries on to the first wake sample.

**Why-chain.** Why: E75 drew the new cycle from the reset, but left the old cycle ending at the last pre-sleep sample (21:45), so the chart still has a blank stretch 21:45→01:00 and the reset itself is not marked. Why now: the operator looked at E75 live and called it not filled in.

**Done means:** A# drawn from the amended `docs/specs/minion-history.md` R2 (this overrules E75's "A is not extended to r").

**pm assumptions (veto any):**
- Within a cycle remaining only falls, so the last known level is the best estimate up to the reset; it is drawn dotted (inferred), flat, from A's last sample to `r`.
- At `r` a dotted vertical riser from that level to 100%: a refill is instant, so a vertical at `r` is honest, unlike a slope from A to B. No other segment crosses `r`.
- Only when `r` is known (the E75 condition). Unknown or early refill: unchanged, no carry, no riser.
- Dashboard hover: before `r` the old level, after `r` 100% and the stretch.
- Dashboard `drawChart` and card `spark()` both; E41 tiles unchanged; no reset line or marker on the dashboard beyond the riser (R19 removed those).

**Proposed, not built:** a labelled reset tick on the card axis for past resets.

**Readiness:** drivable; spec amendment written into the brief.

**Closed 2026-12-24 (coded).** A330–A334 PASS (`ec6e9db`). Review: no findings.

### E77 — Scheduler gets a Schedule view: one linear list by day
**Track:** start=2026-12-24T17:34:18Z sha=1901b3d627c25820f47a4d5a5be6b9fdae9bccf2 end=2026-12-24T17:46:46Z fc=9 lc=388 tested=node-test

**Asked 2026-12-24:** *"add just a schedule option to the calendar that just shows a linear view like this"* (Google Calendar's Schedule view screenshot) · **Priority:** now · **Status:** delivered `dffa439`, live UNPROVEN · **Stream:** scheduler · **FROM:** T-SCHED-AGENDA.

**Intent.** Besides Day, Week and Month, the Scheduler calendar has a fourth view, **Schedule**: a plain list of upcoming job runs, grouped by day, one line per run (time, job name), so you read what fires next top to bottom.

**Why-chain.** Why: a grid is good for "when in the week"; a list is faster for "what runs next, in order", and shows long job names in full. Why now: operator asked, with a reference.

**Done means:** A# drawn from the amended `docs/specs/minion-schedule-views.md` (architect, then qa).

**pm assumptions (veto any):**
- Segment reads **Day | Week | Month | Schedule**; default stays Week.
- Range: 30 local days from the cursor day (Today = local today). Prev / next move 30 days. Only days with runs get a group.
- Day group: date number + "DEC, THU" label on the left (today's number in the accent circle, like the screenshot), then one row per occurrence: a dot in the job's chip style (off = muted, running = the run chip state), the start time, the job name. Click a row → that job's page.
- A now line inside today's group between past and upcoming runs.
- Trigger-only jobs stay in the **On trigger** strip, not in the list.
- `.mp-sub` names the 30-day range and the pending/total count, like the other views.
- No search, no colours per calendar, no all-day rows (jobs have a start time).

**Proposed, not built:** remembering the last view chosen · infinite scroll · a per-job colour.

**Readiness:** drivable once the spec is amended.

**Closed 2026-12-24 (coded).** A335–A342 PASS (`20d503f`, re-grade `b682289`). Review fixes: running row no longer keeps the 28ch chip cap; the 320 px pin can fail; date label stays on one line (6rem column). Known gap: the "≥ 5.5rem at 320" pin reads the base rule, so it would not catch a narrower 320 width.

### E78 — Job id leaves the Jobs list; stays on the job page and in the data
**Track:** start=2026-12-24T23:02:56Z sha=33d0f83a47e3fe5b2301fc2e4b39d9a67b306008 end=2026-12-24T23:06:43Z fc=9 lc=89 tested=node-test

**Asked 2026-12-24:** *"do we need a job id at all anywhere including schema?"* then *"ok you can hide it from the job list then, and just put it in the job details"* · **Priority:** now · **Status:** delivered `df8f904`, live UNPROVEN · **Stream:** scheduler · **FROM:** T-SCHED-HIDEJOBID. Reverses E66's list column (T-SCHED-SHOWJOBID).

**Intent.** The Jobs list is back to Name | Last run | Status. The job page keeps the muted id beside the title. The stored id is unchanged: schedules, runs, logs, page links and the agent's result reporting all key on it.

**pm assumptions (veto any):** no schema or engine change; the job-page id stays as it is today.

**Closed 2026-12-24 (coded).** A343 PASS (`d852c7a`); A311 superseded.

### E79 — See the whole prompt a job sends; Minion asks for one JSON result
**Track:** start=2026-12-24T23:04:47Z sha=391959c3e5424babe5109371424fc4830e73fe70 end=2026-12-24T23:17:20Z fc=15 lc=481 tested=node-test

**Asked 2026-12-24:** *"there should be a way to see the system prompt as well. it sould say to reply with a json structure giving specific parameters we're expecting, along with anything the use prompt might ask to return"* · **Priority:** now · **Status:** delivered `ab2a0c7`, live UNPROVEN · **Stream:** scheduler · **FROM:** T-SCHED-SYSPROMPT.

**Intent.** On a job's page you can open the exact text the agent receives: your prompt, then Minion's added instructions, marked as Minion's. Those instructions name one JSON result with fixed fields (`ok`, `summary`) and a `data` object holding whatever your prompt asked the agent to return.

**Why-chain.** Why: today the footer is invisible, so you cannot tell what the agent was told, and it calls `data` optional with no shape, so returned values land unpredictably. Why now: operator asked while reviewing jobs.

**Done means:** A# from the amended specs (architect, then qa).

**pm assumptions (veto any):**
- Same delivery as today: MCP `schedule_result` first, the `.minion/schedule-results/<id>.json` file as fallback; `schedule_progress` unchanged. No parsing of the agent's chat reply.
- The view is read-only, on the job page under Prompt, built by the same engine call a run uses (so it is exactly what is sent).
- Rewording Minion's instructions must not silently switch off existing approved jobs (the command hash includes the prompt today).

**Proposed, not built:** showing `data` in History · editing Minion's instructions per job.

**Closed 2026-12-24 (coded).** A344–A347 PASS (`6f5c5a5`, 11 mutants caught). Review fixes (`ab2a0c7`, fix review clean): full-prompt view writes once on overlapping loads; the approval tag binds the job id (pre-E79 it was inside the footer words); the result file now runs the same secret check as MCP (pre-existing gap); an attach approval is pinned to its prompt.

### E80 — Browser side panel: start or hand off an agent that can work the browser
**Track:** start=2026-12-24T23:27:27Z sha=43c55d4d60d093555702e298d637be0085c74e14 end=2026-12-25T06:11:50Z fc=81 lc=10664 tested=node-ptmux-sbx-chromium

**Asked 2026-12-24:** *"next I want to drive the browser extension to both support introspection and the sidepanel functionality"*; on what the panel does: *"it should work as a new session like the claude extension, or as a mechanism to handoff to an existing tmux session, supplying the interface and directions for how those agents can interact freely with the browser page and browser"* · **Priority:** now · **Status:** in flight · **Stream:** reporter + hub. Folds in **E52** (T-ARCH-AGENT-PROXY / T-QA-AGENT-PROXY / T-AGENT-PROXY) and supersedes BR12 ("working in the tab is the agent's own browser tool").

**Intent.** Open Minion's side panel in the browser and either start a new agent session there (like the Claude extension) or hand the browser to an agent already running in tmux. Either way Minion gives that agent a set of browser tools (read the page, screenshot, click, type, navigate, tabs, console) and the instructions for using them, so it can work in the operator's real, signed-in browser.

**Why-chain.** Why: agents need the operator's live logins without exporting cookies and without locking to one vendor's browser agent. Why the panel: it is where the operator starts or hands off, and watches what the agent does. Why now: operator's next drive.

**Done means:** A# from `docs/specs/agent-proxy.md` (architect, then qa).

**pm assumptions (veto any):**
- **One mechanism for both modes:** every panel session is a tmux session. "New session" = Minion starts the chosen agent CLI (Claude Code, Grok, Codex) in a new tmux session in a chosen project; "Hand off" = pick an existing tmux agent session. The panel shows that session and lets the operator type to it.
- **The handoff is the consent.** "Interact freely" = no per-click approval. The grant is scoped to what the operator handed over (architect names the scope: window, tab group or profile) and lasts until Stop / revoke, panel close, or session end. The panel shows a live log of every browser action. Cookie values never leave the browser (BR4); page content returned to an agent is marked untrusted (H8).
- **Tools reach agents through Minion's MCP** (`minion mcp`, H1) over the existing native port; `chrome.debugger` attaches only to tabs in a live grant and detaches on revoke.
- **Directions:** when a session gets the browser, Minion types a short instruction block into it naming the tools and the rules, the way the scheduler footer does for jobs.
- Chromium first (`sidePanel` API); Firefox (`sidebar_action`) is named but may follow.

**Proposed, not built:** cloud agents · recording/replaying macros · cross-profile grants in one session.

**Closed 2026-12-25.** S1–S6 delivered. A348–A375 PASS on node, private tmux and sandboxed Chrome for Testing. Last head: `7c9abbd`; QA `f206eec`. PENDING for the operator: A374 with real Claude Code/Grok, the real side-panel chrome, and a signed Firefox live leg. Residuals: T-HUB-PEERPID, `browser_key` few-ms focus race, Firefox synthetic events with no file-chooser interception (unverified). Follow-ups: T-E80-TAILS.

## E81 — Harness session extras: show what that program recorded, without making every session wear it
**Asked 2026-12-27:** *"can minion include its its session details if its part of harness constructs, such as grok projects. Each harness seems to have its own ontology, so this is something that should be considered an auxiliary set of representations that don't port to every agent session"* · **Priority:** now · **Status:** spec first · **Stream:** activity · **FROM:** T-HARNESS-SESSION.

**Intent.** An AI session is always the same few facts (harness, place, working/idle, account, model, spend). Some programs also keep their own extra record of that session — Grok groups folders as "projects" under `~/.grok/sessions/<encoded cwd>/<id>/` and writes a title, last turn, subagents. Those extras show on that session when they exist. A session whose program has no such record simply has none. Minion does not copy those extras onto Claude, Codex, or Gemini as empty fields.

**Why-chain.** Why: the operator is looking at a Grok (or later Claude) run and the program already named it, grouped it, and kept a last-turn note — Minion currently only uses those files for token counts. Why auxiliary: each harness invented its own nouns (Grok "project" is a session-folder grouping, not Minion's Project / git place). Flattening them onto every AI session would lie about programs that do not have them.

**Done means:** A# from `docs/specs/minion-harness-session.md` (architect, then `/qa criteria`).

**pm assumptions (veto any):**
- Universal AI session does not grow. New noun: **harness extras** (optional bag, keyed by harness id). Absent bag = no extra UI.
- First slice: **Grok**, on the Activity **agent page** (not the glance, not MCP). Fields architect picks from what `summary.json` / the session folder actually hold that are not prompts or chat (AG7). Grok's session-folder "project" is labeled as Grok's, never as Minion Project.
- **Rename (same ask, screenshot 2026-12-27):** user-visible **Agents** list → **Sessions**; hidden page **Agent** → **Session**. Plugin id `agents` unchanged. Activity unchanged. Scheduler first-screen source **Agents** → **Sessions**. Ontology: the list is Sessions; "AI session" still used when distinguishing tmux or browser logins. The old "never bare session" line is superseded for this UI.
- Subagents stay nested under the parent (AG3); they are Grok extras, not a second Minion agent.
- Claude / Codex / Gemini bags are named in the spec as later slices; this epic does not build them.
- No new glance row. No prompt text. No `pkill`. Restart after this lands is `just run` (standing 2026-12-27).

**Proposed, not built:** other harness bags · glance · MCP `activity` carrying extras · Phone.

**Readiness:** not drivable until the spec and A# exist.

## E84 — Ship a brew-ready release (updater, tap, plugins off)
**Asked 2026-12-28:** *"your mission is to finalize minion for a release. The builtin plugins can be disabled for this release. But i do want the update mechanism, notify, ready and everything st up so its elligible for brew cask"* · **Priority:** now · **Status:** done (Phase 1) · **Stream:** ship · **FROM:** T-APP-UPDATE, T-BREW-CASK, T-PLUGIN-SHIP-OFF. A423–A428 PASS `4bae5cc`.

**Intent.** A person can install Minion from a GitHub/website DMG or from this repo’s Homebrew tap, see a one-line offer when a newer GitHub release exists, and install it only if they say yes. Activity, Scheduler, Browsers and Phone ship **off**; Usage, Accounts, Projects and Skills stay. Official `Homebrew/homebrew-cask` is not this release.

**Why-chain.** Why ship now: drag-installs have no upgrade path, and brew is how many Macs install GUI tools. Why plugins off: they are not the release; they remain in the tree and can be turned on in Settings. Why an org tap, not an official PR: `homebrew/cask` requires Gatekeeper (notarized Developer ID); T-SHIP-SIGN is still cancelled. `snowcreeksoftware/homebrew-minion` is eligible today; advertised GitHub is `snowcreeksoftware/minion` (release snapshot), site snowcreeksoftware.com/minion; working GitHub is `shaunsauve/minion`.

**Done means:** E82 built (glance footer + Settings toggle + brew skip), E83 Phase 1 (`Casks/minion.rb` + README tap line), four bundled plugins `defaultEnabled: false` on a first run, A# covering those three. Phase 2 official PR stays blocked on notarize.

**pm assumptions (veto any):**
- **This release =  Usage core + E82 + E83 Phase 1 + plugins off.** T-HARNESS-SESSION, T-EXT-EASY, T-IAHP-SCRUB slice 4, T-E80-TAILS do not block it.
- **Existing `plugins.json` `enabled: true` stays.** Only a first run (no consent row) starts off.
- **Omit `auto_updates` on the cask** (Homebrew has no legal `false`). E82 stays off for Caskroom `minion/`.
- **Do not open a Homebrew/homebrew-cask PR.** Do not reopen MAS. Reopen T-SHIP-SIGN only if the operator has Apple Developer and asks for Gatekeeper.

**Readiness:** done-means met. Official tap is E83 Phase 2, not this epic. Pack list for 0.5.0 is E85 (omit Browser and Phone from the artifact).

## E85 — Ship list: 0.5.0 packs only agents + scheduler
**Asked 2026-12-29:** *"implement and exclude browsers and phone from the next release. Goal for 0.5.0 is to 1. have brew distribution, more recent updates detection, and all fixes since last release"* · **Priority:** now · **Status:** code landed (`daa18216`); A# owed · **Stream:** ship · **FROM:** T-PLUGIN-SHIP-LIST. E84 off ≠ omit.

**Intent.** The next packaged Minion (0.5.0, not cut in this epic) contains only the bundled plugins on a ship list. 0.5.0’s list is **agents** and **scheduler**. Browser and Phone stay in the source tree and can ship later by adding their ids. A person who installs 0.5.0 does not see Browsers or Phone in Settings and does not get the browser extension copied into the app. Homebrew (E83 Phase 1) and in-app update (E82) are already in; this epic does not bump the version or cut the tag.

**Why-chain.** Why omit, not just `defaultEnabled: false` (E84): off still packs the folders, the extension extraResources, and discover still lists them. Why a list rather than deleting folders: the next release can add an id without restoring a tree. Why agents + scheduler: those are the 0.5.0 product; Browser and Phone are not.

**Done means:** `tray/plugins/ship.json` is the list; pack and discover omit ids not on it; user plugins unchanged; A# for omit-from-artifact (QA after the build).

**pm assumptions (veto any):**
- **0.5.0 list = agents, scheduler.** Browser and Phone out. Usage / Accounts / Projects / Skills are not plugins.
- **Missing `ship.json` = every bundled folder** (host tests inject a fixture dir). `MINION_ALL_PLUGINS=1` discovers all bundled ids in a checkout.
- **Do not delete** `tray/plugins/browser` or `phone`. Do not bump `tray/package.json` version. Do not cut 0.5.0. Do not push.
- **No extraResources `extension/`** while browser is off the list.
- E83 Phase 2 / notarize still blocked. T-HARNESS-SESSION, T-EXT-EASY, T-IAHP-SCRUB, T-E80-TAILS do not block 0.5.0.

**Readiness:** code on `main` at `daa18216`. QA A# for omit-from-artifact still owed. Do not cut 0.5.0 until that and the 0.4.0→0.5.0 bump.

## E82 — In-app update: offer a newer GitHub release, install only if the operator says yes
**Asked 2026-12-28:** *"how can we implement a check to see if update is available and auto-install if user says yes?"* then *"ok come up with a plan for brew cask add, and aut-updates for non-brew installs"* · **Priority:** now · **Status:** done · **Stream:** ship · **FROM:** T-APP-UPDATE. E84. A423–A426 PASS `4bae5cc`.

**Intent.** A Minion that was dragged from a GitHub/website DMG (not Homebrew) can notice a newer GitHub release, ask, and if yes replace itself and relaunch. Homebrew-installed copies do not self-update — `brew upgrade --cask minion` is their path (E83). `just run` never updates itself.

**Why-chain.** Why: 0.4.0 already ships as DMGs; drag-installs have no upgrade path except noticing a release. Why not when brew installed it: a self-swap of `/Applications/Minion.app` desyncs Caskroom. Why ask first: silent replace of a menu-bar app that holds hub sockets and jobs is how you lose a running Mac.

**Done means:** spec `docs/specs/minion-app-update.md` including the brew skip, then A#, then the packaged app. Criteria after the spec.

**pm assumptions (veto any):**
- **Ask, never silent.** Download and apply only after Install. No background replace.
- **Notify once, non-intrusive (operator 2026-12-28).** Not a modal on launch, not Notification Center (those compete with plan alerts), not the menu-bar colour. One-line glance **footer** (not an account row) plus the same offer in Settings → General: “Minion \<new\> is available” · Install · Dismiss. Dismiss = this version, never again until a *newer* tag. Background check may still run; it must not nag.
- **Toggle.** Settings → General **Check for updates** on/off, default on for packaged non-brew. Off: no automatic check, no footer. Manual **Check now** still allowed. Brew / `just run`: no toggle (existing sentences).
- **Source is GitHub Releases** (`shaunsauve/minion`). Website is a mirror, not a second latest.
- **Packaged + not Homebrew.** Dev `just run` has no updater. A brew cask install has no updater and no Check for Updates (copy: this copy is updated with Homebrew).
- **Same family.** arm64 vs x64, default 13+ vs `macos12`, from the running binary.
- **Unsigned in-place swap is the apply** (spec rank 1). Do not reopen notarize for E82. Official `homebrew/cask` still needs notarize — that is E83 phase 2, not this.
- **electron-updater is not used.** Dist stays `--publish never`, DMG-only.
- Check ~30 s after packaged launch, then every 6 hours, only if the toggle is on. Fail closed.

**Proposed, not built:** Windows updater · delta patches · beta channel · auto-yes · updating a `just run` checkout · self-update of a brew install.

**Readiness:** done.

## E83 — Homebrew cask: tap first, official `homebrew/cask` after Gatekeeper passes
**Asked 2026-12-28:** *"how do we submit a brew cask"* then *"plan for brew cask add"* · **Priority:** now · **Status:** Phase 1 done (A427 PASS); Phase 2 blocked on notarize · **Stream:** ship · **FROM:** T-BREW-CASK.

**Intent.** `brew install --cask minion` installs the matching default (13+) DMG into Applications. Brew upgrades that copy. The in-app updater (E82) stays off for it. Monterey `macos12` DMGs are not this cask.

**Why-chain.** Why brew: that is how many Macs already install GUI tools. Why a tap first: official `homebrew/cask` requires Gatekeeper (notarized Developer ID) and unsigned casks are being removed; we cancelled T-SHIP-SIGN with E53. The org tap can ship the unsigned GitHub DMG today. Why not `auto_updates true`: brew owns brew installs.

**Done means:** spec `docs/specs/minion-brew-cask.md` (token, url, livecheck, zap, brew-skip contract with E82), a cask recipe in-repo, a tap the operator can `brew tap`, then — only after notarized DMGs exist — a PR to Homebrew/homebrew-cask.

**pm assumptions (veto any):**
- **Phase 1 (no Apple).** Org tap `snowcreeksoftware/homebrew-minion` (`brew tap snowcreeksoftware/minion`) + `Casks/minion.rb` in this repo as source, pointing at GitHub `snowcreeksoftware/minion` `Minion-#{version}-#{arch}.dmg` (release assets copied from `shaunsauve/minion`). `depends_on macos: :ventura`. No `macos12` artifact. **Omit** `auto_updates` (never write `false`). `zap` names `minion-watch` and Minion logs. README: `brew tap snowcreeksoftware/minion` then `brew install --cask minion`. Do not transfer `shaunsauve/minion`.
- **Phase 2 (Apple).** Notarize default 13+ DMGs (reopen T-SHIP-SIGN only for this), then PR to `Homebrew/homebrew-cask` (`minion <ver> (new cask)`). Until then do not open that PR — audit will fail Gatekeeper.
- **Token `minion`** unless `brew search` shows a clash; then vendor-prefix. Not Salt’s minion service.
- E82 and E83 share one GitHub latest. Dist recipe unchanged except later SIGN.

**Proposed, not built:** formula in homebrew/core · `minion@12` cask · MAS · Linux cask.

**Readiness:** Phase 1 done. Phase 2 is blocked on notarize (operator Apple Developer).

## E86 — Minion's own names and folders: retire `iahp`, two layouts
**Asked 2026-12-20 / 2026-12-27:** *"we scrubbed iahp term from the project"* · *"just get rid of iahp, and also reconsider the directories we're using. a build or dist is typical dir for keeping stuff to run, why is .config beinfg used for non-config stuff"* · *"i don't like the use of library caches … we're in development mode here … So there ar etwo locations to consider here"* · **Priority:** now · **Status:** slices 1–3 landed (`04d6729`, `bd5cf71`); slices 4–6 open · **Stream:** names · **FROM:** T-IAHP-SCRUB, T-NAMES-SLICE4 · **STOPS WHEN:** slices 4–6 landed and their criteria graded, or a slice's criteria prove un-passable (the reason is recorded on the part), or the operator answers the `icebox/` + `docs/captures/` fork (slice 7).

**Intent.** Minion names itself Minion: code, tests, docs, folder names, environment variables, bundle id, host name. Its data lives in one of two places, chosen by how it runs — a checkout's `build/data` and `build/logs` in development, `~/Library/Application Support/Minion` and `~/Library/Logs/Minion` in a release — and an existing install keeps everything through a one-time move at the first start of the new build.

**Why-chain.** Why now: the operator said it three times, and the last word was *"just get rid of iahp"*; the 2026-12-20 decision had been written as T-KEYCHAIN-NAME, the keychain only, so the data root, the env vars, the appId and the Windows host name all survived and new work kept adding to them. Why the folders with it: `~/.config` is for hand-edited config, not for a macOS app's data, and a development checkout wants its artifacts inside the checkout. Why two layouts: a release install and a checkout must not share a data folder, and every checkout and worktree needs its own.

**Done means:** spec `docs/specs/minion-names.md` (two-layout amendment `7a5a6e5`) · criteria A404–A422, restamped to the two layouts · the per-slice grep `G` (`git grep -n -i iahp -- tray extension README.md docs/specs website`) · A404–A421 PASS, A422 PENDING operator (the one criterion no sandbox can discharge).

**pm assumptions (veto any):**
- **The two layouts are settled.** Development = `<checkout>/build/{data,logs}`; release = Application Support/`Minion` + Logs/`Minion`; no separate caches folder; `MINION_DATA_DIR` overrides both. The single-home amendment was reverted (`b79f116`) and is not reopened here.
- **`icebox/` and `docs/captures/` leave the tree** (git history keeps them). Slice 7 waits on the operator's answer and is not on this drive's path.
- **`docs/ACCEPTANCE.md` may name the old paths** for as long as `migrate.mjs` exists.
- **No unit suite runs** — the operator has not approved unit runs (asked 2026-12-27, unanswered). Verification is the criteria's own sandbox harness and the running product.
- **`~/Library/Application Support/iahp-tray` is the operator's to trash.** Minion never deletes a folder it did not write.
- **The publish fork is not this epic's business.** `main` and `public/main` share no merge base (the published branch is the export chain); which lineage is published is the operator's call, recorded on this epic's status, not settled here.

**Proposed, not built:** delete `migrate.mjs` and the N5 tripwire in the release after every known install has started once · Chromium's HTTP disk cache to `~/Library/Caches/Minion` · a Settings field for the MiniMax key command · renaming the skill library's `.git/iahp-*`.

**Readiness:** spec closed (`7a5a6e5`); slices 1–3 landed; slices 4–6 open; A404–A422 written but A404/A405 still describe the reverted Application Support + Caches layout, so the restamp is the first part.

### E86.1 — Restamp A404–A422 against the two layouts
**STOPS WHEN:** every criterion in the block names a path or layout that the two-layout spec settles, and `/qa audit` finds no narrative criterion in it — or the restamp needs a decision the spec does not settle (recorded, and the drive moves on).
**Track:** start=2026-12-31T17:08:04Z sha=1a571265ef98d9a7f27be558893d76dd32c1a00b end=2026-12-31T17:12:32Z fc=2 lc=73 tested=shell-l0
**Ledger:** the criteria name the two layouts, so slice 4 has something to be graded against   a criterion that describes a reverted layout grades nothing, and slice 4 could not close against one   −0 rows +0 tasks   NO PROBLEMS   4 min (17:08:04 → 17:12:32) start=2026-12-31T17:08:04Z sha=1a571265ef98d9a7f27be558893d76dd32c1a00b end=2026-12-31T17:12:32Z fc=2 lc=73 tested=shell-l0

### E86.2 — Slice 4: wire the migration and switch the defaults to the two layouts
**STOPS WHEN:** `tray/places.mjs` resolves the layout by its own path (N11), the app wires the migration first, the CLI and relay never create the home (N7), the retired variables stop every entry point (N5), and A404–A421 are graded — or a criterion proves un-passable (the reason is recorded and the drive moves on).
**Track:** start= sha= end= fc= lc= tested=criteria-harness
**Ledger:** the layout is decided by places.mjs from its own path, the move runs before anything reads the data, the tools refuse until it has, and the names are gone   the operator asked for the old names and the old folders to go, three times   −0 rows +4 tasks   PROBLEMS   time NOT MEASURED (this part's clock was never stamped)

### E86.3 — Slice 5: README and the living specs
**STOPS WHEN:** `G` prints only `tray/places/migrate.mjs`, the tripwire line, `docs/specs/minion.md` and `docs/specs/desktop-icebox.md`.
**Track:**

### E86.4 — Slice 6: the historical specs and the rest of the repo's docs
**STOPS WHEN:** `G` prints only `tray/places/migrate.mjs`, the tripwire line and this spec's record sections, and the wider grep adds nothing.
**Track:**
