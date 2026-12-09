> **Iceboxed: the catalog of the iahp console, which nothing runs. Reference only; Minion Watch's journeys are `docs/USER-JOURNEY.md`.**

# User journeys — what the iahp server console is FOR

*`/journey`-owned; pm sets priority. `/journey run` has `/tester` act each entry out; `/journey sweep`
runs the same set hostilely. This file says **what a person can do and what makes it true** — it
does not say how the console is built. `docs/DESIGN.md` is the design; `docs/EPICS.md` is the
backlog; this is the intent they are both answerable to.*

**The product is two things that belong together:** a universal skill library, and a local server
with a web console that lets one operator register their real code projects, drive their real
background daemons, and let AI agents working inside those repos cooperate with the server.

**The console is not a dashboard with buttons on it.** It is the one place where the operator can
answer the four questions they actually ask of a fleet of agents — *what is running right now and
where? what is left to do and who holds it? what can be cleaned up and is it safe to? where did
that decision come from?* — **and it does not keep a second copy of anything.** The board, the
session, the worktree, the reap row and the private file each have exactly one home, and this
page reads them from there.

The executable form of an entry — how a tester drives it, and the pattern each one follows — is
`iahp:skills/journey/user-journeys.md`; this file supplies the intent that form executes.

**How to read an entry.** Each journey carries an **intent** (the situation and the goal, in prose,
in the present tense), the **actors** who perform it, a **priority**, a **signature** (the one
novel thing the journey exists to land), the **start-state** it composes from, **the story is true
when** — the observable end-state a tester drives toward and a QA criterion grades — and
**steps**, written as a narrative with checkpoints rather than a list of controls.

**The rule the set is built to keep.** Every journey traces to something that exists in
`docs/DESIGN.md` or to a capability that is genuinely built (`E15.16`–`E15.29`, `E24.1`–`E24.3`,
`E25.1`–`E25.3`). A journey that cannot be grounded in one of those does not belong here, and a
capability that is built but has no journey is a gap in this file rather than in the product.

**Nothing in this file is seeded by `/tester`.** Every entry below is pm's.

---

## The cast

- **The Operator** — one technical principal with many projects in flight, at a desktop browser on
  the same machine as the server. The constraint that shapes the product is attention: they are
  away for long stretches and come back without the big picture, so a report that is complete and
  unreadable has failed. The console owes them the truth, paid in the least of their attention.
- **The Agent** — an AI session working inside a project the server has registered. It knows its
  own working directory. It does **not** know the server's port, the daemon's key, or any route;
  and it holds no credential. Everything it can do, it does from inside its own project.

Two actors, and the whole point of the product is the seam between them: the Operator never has to
know an implementation detail, and the Agent never has to know an address.

---

## Surface legend

The surfaces these journeys cover, and what state each is in. `built` means the behaviour is
shipped and a divergence from the journey is a defect; `partial` means part of the surface is
shipped and the rest is a decision that has not been taken; `planned` means the surface does not
exist yet and a blocked beat on it is expected rather than a defect.

| # | Surface | Where | State |
|---|---|---|---|
| S1 | Home — one card per reachable project, three counts, named sessions and worktrees | console | built |
| S2 | Home — unreachable projects, skill-registered daemon strip | console | built |
| S3 | Setup — the picker: candidates, ticking, staging into `managed` | console | built |
| S4 | Setup — scan roots and managed lists, the digest-gated save, rescan | console | built |
| S5 | Setup — unregistering: per-entry remove, contribution, clear all | console | built |
| S6 | Board — one list at a time, the three counts, the card row | console | built |
| S7 | Board — card actions: move, priority, edit, complete, delete | console | built |
| S8 | Sessions — the list, the detail, liveness | console | built |
| S9 | Sessions — inject, start, rename, terminate | console | built (the turn-boundary proof is environment-dependent — `E15.19`) |
| S10 | Servers — the daemon rows and the detail | console | built |
| S11 | Servers — the lifecycle verbs, and the port they allocate and release | console | built |
| S12 | Servers — the launch it is running against the launch it would run next | console | built |
| S13 | Servers — the requests agents made, and what the server said | console | built |
| S14 | Worktrees — the preview, the rows, the detail, refresh | console | built |
| S15 | Worktrees — the apply control | console | **partial** — the server can apply (`E15.15`); the page's affordance is undecided by design, so the control is drawn unavailable and names which half is missing |
| S16 | Apocrypha — list, detail, save, conflict | console | built |
| S17 | Schedule — list, detail, save, fire, result | console | built |
| S18 | Connectors — establish, replace, rows, a secret never read back | console | built |
| S19 | Laya — activity, config, behavior, locked | console | built |
| S20 | Usage — the per-platform rows and their five columns | console | built |
| S21 | Shell — the top bar, the project switcher, health, rescan | console | built |
| S22 | Shell — the status line, and the capability grammar on every control | console | built |
| S23 | The marker — `.iahp/marker.json` and the local git exclude | the registered project | built |
| S24 | The coordination ledger | the repository's common git dir | built |
| S25 | The agent's request file and the server's receipt | the registered project | built |
| S26 | The daemon recipe | the project root, or a skill's directory | built |

**No surface is `planned`.** Every one of the console's eleven nav entries has a shipped part
behind it. One surface is partial — the apply control (S15) — and that partial is stated in the
journey below rather than hidden. One carries a caveat rather than a gap: the turn-boundary proof
behind S9 is environment-dependent (`E15.19`), so a tester who cannot observe the boundary should
record it as unobservable rather than as a failure.

---

## The one that is EXECUTED

**`icebox/tests/test-operator-journey.sh` is this catalog's executable form.** Nineteen steps,
through the console, by clicking, against a real server with a real project and a real
daemon process behind it — and **every step settled out of page**: the server's own answer,
the server's own state on disk, and the machine.

It drives **J2 → J6 → J8 → J4** in that order, and the order is the point. Every other
console suite covers a slice with its own fixture, and a suite that proves six slices
separately has not proved that the sixth slice's project is the same project the first
slice made. The failure mode that hides behind is a console that shows a fresh fixture
every time, which is exactly what a per-domain suite looks like.

Its assertions are named with the journey they belong to (`J2/`, `J4/`, `J6/`, `J8/`), so a
step that goes red names the journey it broke.

**And it can fail.** The red-proof takes the request block out of the Servers screen, and
the journey must go red on exactly that step — and only that step, because the agent's
request still HAPPENS whether or not the page shows it. That is the whole reason every
step is settled out of page: a journey that could not tell the difference between the
thing happening and the page showing it would not be a journey at all.

## The nav, and the journey that owns each entry

Every one of the eleven nav entries in `docs/DESIGN.md § Shell` maps to at least one journey. The
map was checked by hand while this file was written — **by hand, and that is the whole claim.**
There is no gate in this repository that reads this file and proves the tiling, because the
surface here is prose and prose has no runnable surface. Two consequences follow, and they are
stated so no later reader mistakes one for the other:

- **What is checked:** that all eleven nav entries appear in the table above, that each journey
  owns at least one surface in the coverage map, and that every surface row has an owner. Those
  were counted, and the counts are reproducible by eye from the two tables.
- **What is NOT checked:** that the journeys describe what the console actually does. That is
  judgement, and it is discharged by driving the console — not by reading this file.
- **What CAN be checked, and is:** the citations in this file resolve. `iahp:skills/skill-manager/scripts/check_refs.py`
  reads every `§` reference and every pointed-at path and reports the ones that do not resolve.

| Nav entry | Owning journey | Also touched by |
|---|---|---|
| **Home** | Journey 1 — Thirty repos, one question | 2, 6, 9 |
| **Setup** | Journey 2 — Point at a directory, tick what you mean | 1, 3, 4 |
| **Board** | Journey 10 — The board holds what is left, and who holds it | 2 |
| **Sessions** | Journey 9 — The operator steers an agent that is already running | 1 |
| **Servers** | Journey 6 — The operator drives a daemon they never configured | 5, 7, 8 |
| **Worktrees** | Journey 11 — What can be cleaned up, and is it safe to | 1 |
| **Apocrypha** | Journey 12 — Private notes the repo never sees | — |
| **Schedule** | Journey 13 — A prompt that fires with nobody watching | — |
| **Connectors** | Journey 14 — A secret the page never shows again | 13 |
| **Laya** | Journey 15 — A ranker that may propose and never decide | — |
| **Usage** | Journey 16 — What has this cost me | — |

The four off-console surfaces — the marker (S23), the ledger (S24), the request file (S25) and
the recipe (S26) — are owned by Journeys 3, 5, 8 and 5 respectively, and are the reason the
Agent is in the cast at all.

---

## Coverage map

`●` = this journey owns the surface (first and only to cover it). `○` = it touches it on the way
through. `·` = untouched.

| Surface \ Journey | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| S1 Home — cards and counts | ● | ○ |  |  |  | ○ |  |  | ○ |  |  |  |  |  |  |  |
| S2 Home — unreachable, daemon strip | ● | ○ |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| S3 Setup — the picker |  | ● |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| S4 Setup — lists, digest gate, rescan | ○ | ● | ○ | ● |  |  |  |  |  |  |  |  |  |  |  |  |
| S5 Setup — unregistering |  |  |  | ● |  |  |  |  |  |  |  |  |  |  |  |  |
| S6 Board — lists and rows |  | ○ |  |  |  |  |  |  |  | ● |  |  |  |  |  |  |
| S7 Board — card actions |  |  |  |  |  |  |  |  |  | ● |  |  |  |  |  |  |
| S8 Sessions — list and detail | ○ |  |  |  |  |  |  |  | ● |  |  |  |  |  |  |  |
| S9 Sessions — inject, start, terminate |  |  |  |  |  |  |  |  | ● |  |  |  |  |  |  |  |
| S10 Servers — rows and detail |  |  |  |  | ○ | ● | ○ | ○ |  |  |  |  |  |  |  |  |
| S11 Servers — lifecycle verbs, the port |  |  |  |  |  | ● | ○ |  |  |  |  |  |  |  |  |  |
| S12 Servers — pending vs running |  |  |  |  |  |  | ● |  |  |  |  |  |  |  |  |  |
| S13 Servers — the request block |  |  |  |  |  |  |  | ● |  |  |  |  |  |  |  |  |
| S14 Worktrees — preview and rows | ○ |  |  |  |  |  |  |  |  |  | ● |  |  |  |  |  |
| S15 Worktrees — the apply control |  |  |  |  |  |  |  |  |  |  | ● |  |  |  |  |  |
| S16 Apocrypha — list, detail, save |  |  |  |  |  |  |  |  |  |  |  | ● |  |  |  |  |
| S17 Schedule — list, detail, fire |  |  |  |  |  |  |  |  |  |  |  |  | ● |  |  |  |
| S18 Connectors — the secret |  |  |  |  |  |  |  |  |  |  |  |  | ○ | ● |  |  |
| S19 Laya — four regions |  |  |  |  |  |  |  |  |  |  |  |  |  |  | ● |  |
| S20 Usage — the rows |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | ● |
| S21 Shell — top bar, switcher, health | ● | ○ |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| S22 Shell — status line, capability grammar |  | ○ |  |  |  | ● |  | ○ |  | ○ |  |  | ○ |  | ○ |  |
| S23 The marker |  | ○ | ● | ○ |  |  |  |  |  |  |  |  |  |  |  |  |
| S24 The coordination ledger |  |  |  |  | ● |  |  |  |  |  |  |  |  |  |  |  |
| S25 The request file |  |  |  |  |  |  |  | ● |  |  |  |  |  |  |  |  |
| S26 The daemon recipe |  |  |  |  | ● | ○ | ○ |  |  |  |  |  |  |  |  |  |

**Reading the map.** Every surface has at least one `●`, and every journey owns at least one `●`.
Several journeys own exactly one surface, and that is the shape the set wants: Journey 7 owns only
the pending launch, because that is a distinct thing from the lifecycle verbs, and merging them
would have made the page's most useful sentence (*the arguments change: --gen 1 → --gen 2*)
invisible to a tester. A journey that owned nothing would be redundant coverage, and a surface with
no `●` would be a hole in the set.

---

## Journeys

### Journey 1 — Thirty repos, one question

- **Id:** J1 · **Priority:** P1
- **Intent.** You open the console because you have thirty projects in flight and no idea which of
  them has an agent in it right now. The page answers that in one view — and it does not lie about
  what it does not know.
- **Actors.** The Operator.
- **Signature.** A count of zero is a claim, and a claim must be earned: the dashboard never renders
  a count it has not fetched, and a live agent sitting in a linked worktree is counted against the
  project it belongs to, not against a path prefix that does not match.
- **Start.** Cold slate — a running server with nothing registered. This is the catalog's
  genesis: `§ Arrival`, and every other journey composes from it or from a later checkpoint.
- **The story is true when.** Every reachable registered project has a card carrying three counts; a
  project with an agent in a linked worktree reads one session rather than zero; a count the page
  has not fetched reads `…` and never `0`; unreachable projects are listed and named; and pressing a
  count opens the matching domain already filtered to that project.

#### § Arrival

The operator opens the console. The top bar carries the word `iahp`, the project switcher reading
*no project*, the health readout with the server's pid and uptime and a liveness dot, and a
**rescan** control. They press rescan. The control reads *scanning* while it runs, a second press
during that run is refused with the server's own sentence rather than starting a second scan, and
when the scan finishes the switcher re-reads itself.

*Checkpoint:* the top bar is present, health is not *down*, and the rescan control is not left
reading *scanning* for ever.

#### § The Counts

Projects are registered (Journey 2 § The Consequence). The Home body renders one card per
**reachable** project: the project's name, its path, and then three counts — **sessions**,
**worktrees**, **daemons**. A count of zero is the digit `0`, not a hidden row.

The operator reads them, and each one is a fact rather than a guess. A project with a live agent
in a linked worktree reads **1 session**, because the server attributes the session to the project
instead of comparing path prefixes — a worktree's path does not start with its repository's, and
that mismatch once rendered `0 sessions` over a running agent. A count the page has not fetched
yet reads `…`, because "not yet" and "none" must not look identical; only a fetched answer may
claim a number.

*Checkpoint:* no card shows `0` for a count the server has not answered, and the project with the
live agent does not read zero sessions.

Under the counts the card names up to three sessions and up to three worktrees, each by its full
name, each under a label that says which of the two lists it is. The rest of them is a count.

#### § The Unreachable and the Strip

An unreachable project sits below the cards with its name, its path and the word **unreachable**. It
is not dropped: a project on an unmounted volume is still a project the operator declared. Above
the cards, a strip lists daemons a **skill** registered, because those have no project card to live
on; the strip is absent when no skill has registered one.

#### § Opening a Domain

The operator presses a count. The domain opens already filtered to that project: **sessions** opens
Sessions, **worktrees** opens Worktrees, **daemons** opens Servers filtered to that project.

*Checkpoint:* the destination is the right domain, and it is the right project inside it.

---

### Journey 2 — Point at a directory, tick what you mean

- **Id:** J2 · **Priority:** P1
- **Intent.** You know a directory holds repositories you care about, and you do not want all of
  them. You point the picker at it, tick the ones you mean, and only those become your projects.
- **Actors.** The Operator.
- **Signature.** Naming a directory and naming a selection are two different acts, and the page must
  not blur them: a scan root registers every repository under it for ever, while a ticked candidate
  registers exactly the ticked set and nothing else.
- **Start.** Journey 1 § Arrival — a running server with nothing registered.
- **The story is true when.** The project list shows exactly the ticked projects and not the
  unticked ones; the `managed` list carries the ticked paths and the scan-roots list carries
  nothing the picker added; and the ticked projects survive a rescan that no longer finds them.

#### § The Directory

The operator opens **Setup**. The page says what this server currently has — *N project(s) registered
from M scan root(s), with K managed* — or, if it has nothing, that this server has no directories
to scan and no managed projects, which is a configuration in its own right.

In the picker's field, labelled *Directory to look in — the picker only reads it. Registering a
whole directory is a different act, and that is the scan roots list above*, they type the directory
holding their repositories and press **find projects in it**. The picker lists one candidate per
repository it found, each with its name, its resolved path, and whether it is already registered or
already managed. A path that is not a directory is refused at the field with the server's sentence,
and the operator's typed text stays.

*Checkpoint:* the candidate list is the server's answer, not the page's arithmetic, and the
picker's directory has not been added to anything yet.

#### § The Choice

Two of the four candidates are ticked. A candidate that is already managed arrives **ticked and
disabled** — that is its true state, and a box that could silently un-declare a project would be a
second way into the registration write.

The operator presses **add the ticked 2 projects to managed**. The `managed` draft gains two lines
marked *not saved yet*, the save region reads dirty, and the status line says what was staged and
that save sends it. **Nothing is registered yet** — the picker adds to a list, and the save is the
only press that leaves this screen.

*Checkpoint:* the draft shows two staged lines and the registry is unchanged.

#### § The Consequence

The operator presses **save and rescan**. The server registers the two ticked paths and rescans.
The project list — Home's cards and the switcher — now shows exactly those two projects. The two
that were not ticked are not there.

The distinction held: the picker's directory was never turned into a scan root, and the two
projects are **declared**, so a later rescan that no longer finds them keeps them anyway.

*Checkpoint:* the registered project set is exactly the ticked set, and the two ticked projects
survive a rescan that finds nothing.

---

### Journey 3 — The project answers for itself

- **Id:** J3 · **Priority:** P1
- **Intent.** You register a project, and from that moment the project can speak for itself to any
  agent that opens it. There is a file in it, saying that iahp is here, what to do, and where the
  shared notebook is — and it does so without dirtying your repository.
- **Actors.** The Operator; the Agent, as the reader of the file.
- **Signature.** The marker's lifetime is the registry row's lifetime, and it is written in a way
  that leaves the operator's repository clean: the exclusion is written first, and a marker that
  could not be excluded is not written at all.
- **Start.** Journey 2 § The Consequence — the ticked projects are registered and the list shows
  exactly them.
- **The story is true when.** Every reachable registered project carries `.iahp/marker.json` naming
  the server, the project key and path, the ledger path and the two asks; `git status` in the
  project is clean; the ledger path resolves inside the repository's **common** git directory, so
  every worktree reads the same file; and a rescan that changes nothing rewrites nothing.

#### § The Notice

The projects registered a moment ago already carry a marker — the rescan that registered them is
what wrote it. Opening one of those projects on disk, the operator finds `.iahp/marker.json`: the
version, the kind, when the content last changed, the server's address, the project's key and path,
the path of the coordination ledger, the two asks, and a note for whoever opens the file by hand.

*Checkpoint:* the file is present in the project, and its `project.key` and `project.path` are the
two identifiers the server's routes actually use — they are not interchangeable.

#### § The Clean Tree

`git rev-parse --git-path info/exclude` in that repository now carries a line for `.iahp/`, written
into the **common** directory so one line covers every worktree of the repository. The project's
tracked `.gitignore` is untouched, and the project is never asked to touch it. `git status` in the
project reports nothing.

*Checkpoint:* `git status` is clean, and the exclusion is in the common dir rather than in a
tracked file.

The ledger path in the marker points into the same common directory, so a session in a linked
worktree reads the same file as a session in the primary checkout. It is a coordination point, not
a per-seat note.

#### § The Lifetime

The operator presses rescan again. Nothing about the marker changes — the same address, key, path
and asks — so the file is not rewritten: not the file, not its timestamp, not the ledger. Sixty-eight
markers rewritten on every press is the litter this rule exists to avoid.

*Checkpoint:* the marker's modification time is unchanged across a rescan that changed nothing.

A project that cannot be reached gets no marker and loses none: there is no working tree to write
into, and a volume that sleeps is not a retraction. A project that leaves the registry loses its
marker — and the ledger is not deleted with it, because an agent may have written blocks into it.

---

### Journey 4 — Unregistering is an edit to a list, not to a project

- **Id:** J4 · **Priority:** P2
- **Intent.** You want one directory to stop being searched. You remove it from the list, and the
  page tells you exactly what that will and will not do before you press save.
- **Actors.** The Operator.
- **Signature.** The unit that can be unregistered is a **directory entry**, not a project — one
  entry can register five projects at once, and there is no exclusion concept anywhere in the
  server — and the confirmation names a promise the server does not keep, because a rescan is a
  union merge.
- **Start.** Journey 2 § The Consequence, plus Journey 3 § The Notice.
- **The story is true when.** The removed entry is gone from the saved list, the server no longer
  finds projects through it, and the confirmation named both halves of the consequence before the
  press rather than after it.

#### § The Entry

The operator opens Setup. Each line of each list is a row: the path, what it currently contributes,
and a **remove** whose accessible name says which entry it removes — the visible word is only
*remove*, and a screen-reader user has no other way to tell five rows apart.

The contribution is the server's answer and the page cannot compute one. A declared entry that
nothing else found registers exactly what it declares; an entry that a scan also finds registers
nothing **on its own**, because the scan keeps registering it; a scan root does not attribute per
root at all, and the row says so rather than dividing a count it does not own.

#### § The Staging

The operator presses **remove** on one entry. It is staged, not saved: the line leaves the draft,
the removal can be undone by typing it back, and the save is still the only press that leaves this
screen — so the digest gate keeps exactly one caller and a refusal can never arrive from a press
the operator did not read as a write. A line typed and not yet saved says *not saved yet* instead
of a count.

*Checkpoint:* nothing has been sent to the server yet, and the staged removal is visible as text.

#### § The Clearing

The operator presses **clear all**. A confirmation opens **in the page**, never in a browser
dialog, and names both halves: the save sends both lists empty, so those projects stop being found
by a scan — and the registry keeps what it has already found, so they stay on the board until each
one is forgotten, and forget refuses a declared project, so a managed entry has to come out of this
list first.

The operator presses **save and rescan**. The staged change goes to the server. A later rescan no
longer finds the projects under the removed root; the projects that were only *declared* by a
removed managed entry stay in the registry until they are individually forgotten.

*Checkpoint:* the removed entry is gone from the saved list, and the confirmation named both halves
before the press.

---

### Journey 5 — An agent finds the server it was never told about

- **Id:** J5 · **Priority:** P1
- **Intent.** You are an agent working inside a registered project. You do not know a server is
  running, and you do not need to. You run one command, and the project tells you what is
  available, who else is working here, and how to make your own long-lived helper a first-class
  citizen of the operator's board.
- **Actors.** The Agent; the Operator, as the reader of the result.
- **Signature.** The asks are **commands**, not prose: an agent that is allowed to ignore prose has
  not been reminded of anything, and the handoff to the operator's console happens through a file
  the agent writes in its own project.
- **Start.** Journey 3 § The Notice — a registered project carrying a marker.
- **The story is true when.** The agent's block is readable in the shared ledger beside the other
  sessions' blocks; the agent's daemon recipe is a row on the operator's Servers screen; and the
  project's `git status` is still clean.

#### § The Brief

From the project root the agent runs `python3 iahp:_shared/project_asks.py brief`. It prints the two
asks, the other sessions' blocks already read off disk, and the commands that carry them out. In a
project the server does not manage it says *no marker* and exits — nothing to do, move on.

*Checkpoint:* the brief names the server's address, the ledger path and the two asks without the
agent having to know any of them in advance.

#### § The Ledger

The agent posts its own block: `post --session <id> --doing <what you are about to do> --touched
<files or areas> --handing <what you leave for the next session>`. It prints the other sessions'
blocks **before** it writes, because the read is half of the ask. Re-posting with the same session
refreshes that block in place rather than appending a second one.

Reading the ledger — the file at the marker's `ledger` path — the agent finds its own block beside
the other sessions'. Every worktree of this repository reads the same file.

*Checkpoint:* a second reader of the ledger finds the agent's block.

#### § The Daemon

The agent registers its own long-running helper: `daemon --id <name> --command '["<argv>",
"{port}"]' --cwd . --watch <path>`. It writes `daemon.json` at the project root — not in `.iahp/`,
not in a skill — and says whether the server will list it. **No library skill ships a
`daemon.json`, and none should:** a placeholder beside a skill's `SKILL.md` would put a row on the
operator's board for a process nobody runs.

The operator, at the console, opens **Servers**. The daemon is a row: its id, where it was
registered, its state — *stopped*, because finding a recipe starts nothing — and no port, because
none has been allocated.

*Checkpoint:* the daemon appears on the operator's Servers screen, and the operator did not have to
create it, name it, or know it existed.

Finally the agent checks the repository: `git status` reports nothing touching `.iahp/`. The marker
and everything the agent writes beside it are covered by the same exclusion.

---

### Journey 6 — The operator drives a daemon they never configured

- **Id:** J6 · **Priority:** P1
- **Intent.** A daemon is a long-running thing your project keeps alive. You did not write it and
  you do not want to know how it is built. You want it running, you want to know where it ended up,
  and when you are done with it you want its port back.
- **Actors.** The Operator.
- **Signature.** The port is the server's to allocate and its to take back: the operator is never
  asked to produce a port, a key, or a command, and the only destructive verb states the refusals
  it will meet **before** the press.
- **Start.** Journey 5 § The Daemon — the agent has registered a daemon and the operator can see
  its row.
- **The story is true when.** The daemon has run and answers on the port the page shows, the page's
  *open* link points at that port, and after **forget** the record is gone and the port is free for
  the next daemon.

#### § The Row

The operator opens **Servers**. A row is one **registered** daemon, and it exists while the process
is stopped. The row shows its id, where it was registered (the skill name, the project name), the
port if one has been assigned, the state, the first token of its command, and *recipe changed* when
the recipe on disk no longer matches the running process. A daemon that has never been started has
no port.

*Checkpoint:* the row exists before the process does — registration is the recipe, and finding the
recipe starts nothing.

#### § The Launch

The operator presses **start**. The state moves to *starting* and then *running*, and a port is
allocated and shown. The detail shows the command **as the recipe writes it** — the port still
written `{port}`, because that is what the file says — the working directory, who reloads this
daemon, the watch paths, the launch it is running, the port, the pid, and why it last started.

The operator presses **open http://127.0.0.1:<port>**, which is shown only while the state is
*running*.

*Checkpoint:* the page shows a port and a link; it never asks for one.

#### § The Port

The operator presses **stop**. The process ends and the recipe stays in place. The row still reads
the port it had — *stop* is about the process and **keeps the assignment on purpose**, so only
*forget* takes the port away.

Under the output the operator can read the last lines of the daemon's combined stdout and stderr,
in monospace. Pressing **refresh output** states what the body said rather than leaving the status
line empty: a control that works and a page that reports neither way is a control that lies.

#### § The Release

The operator presses **forget**. It is the only destructive verb on the screen and the only one
that confirms. The confirmation opens in the page and names what it costs — the port and the
record — and names the refusals it will meet before anything is pressed:

- while the recipe still registers the daemon, forget is refused; deleting the recipe leaves the row
  **here, still holding the port**, until forget is pressed again;
- while the process is alive, forget is refused; the confirmation names the pid and says to stop it
  first.

The button is never disabled. A control that greyed itself out would be a second copy of the
server's rules living in the page, and the moment the server gains or loses a refusal the page
would be wrong and nothing would notice.

The operator stops the process, deletes the recipe, and presses **forget** again. The record goes,
the port is released, and the row is gone.

*Checkpoint:* the port is free for the next daemon, and the row is no longer on the screen.

Under the forget control sits **the project's own lifetime**: whether that project's registry row
can be forgotten at all, and what the other verb does not do. It is rendered on both kinds of row,
because a block that only ever renders the refusal teaches the operator that nothing can be.

---

### Journey 7 — A change to the recipe waits, and says so

- **Id:** J7 · **Priority:** P2
- **Intent.** Somebody edits a daemon's recipe while it is running. The running process does not
  change — it keeps the argv it was spawned with — and the page refuses to pretend otherwise.
- **Actors.** The Operator; the Agent, as the one who may have made the edit.
- **Signature.** *Edited* and *applied* are different facts, and the detail shows both: the launch
  it is running and the launch it would run next, with the difference named field by field.
- **Start.** Journey 6 § The Launch — a daemon running from a recipe.
- **The story is true when.** The detail shows two different launches and names the difference, the
  running process's argv is still the old one until a restart, and a restart applies the pending
  launch on the same port.

#### § The Edit

The recipe on disk changes — the argv, or the working directory. The recipe is re-read on every
request, so the server sees the edit immediately.

#### § The Two Launches

The operator opens the daemon's detail. It prints **the launch it is running** and **the launch it
would run next**, and where they differ it says so in one sentence per differing field: *the
arguments change: --gen 1 → --gen 2*; *the working directory moves from /a to /b*. The comparison
covers argv and cwd only, because `reload` and `watch` are re-read on every tick and are already in
force — reporting one as pending would ask for a restart that would change nothing.

The running process's argv is still what it was spawned with. Nothing applies the pending launch
on its own, because a supervisor that replaces a process the operator did not ask about is the same
defect as one that revives a crashing process.

*Checkpoint:* the detail names the difference, and the process table shows the old argv.

#### § The Apply

The operator presses **restart**. The pending launch is applied, the port is the same one it was,
and the two launches now read the same.

A recipe that declares `reload: self` makes the daemon watch **itself**: iahp hands it the paths
and stops polling them, so there is exactly one supervisor per process — two supervisors for one
process is the same defect arriving through the reload path instead of the crash path. A `self`
recipe with no watch path is refused with a sentence rather than accepted, and a recipe naming an
unknown reload mode is refused the same way.

A daemon that crashes is **not** restarted by the server. The row stays *exited* with its exit code,
and restart is the operator's control.

---

### Journey 8 — An agent asks for a restart, and the operator sees it happen

- **Id:** J8 · **Priority:** P1
- **Intent.** You are an agent, and the daemon you were working with is wedged — or you changed its
  launch and it needs to come back. You know your working directory and nothing else: not the
  server's port, not the daemon's key, not the route. You ask anyway, and the operator can see
  what you asked and what it became.
- **Actors.** The Agent; the Operator.
- **Signature.** The agent's reach is **structural** — the daemon is derived from the directory the
  request was found in, never from a field inside the file — and every request is a durable record
  the operator reads, carrying the server's own sentence rather than a summary of it.
- **Start.** Journey 5 § The Daemon, plus a running daemon from Journey 6 § The Launch.
- **The story is true when.** The request is settled exactly once, the receipt is inside the
  request file, the daemon's state changed as the verb requires, the operator's Servers screen
  shows who asked and why and what the server said, and the project's `git status` is clean.

#### § The Request

The agent runs `ask --id <name> --verb restart --why "<one line the operator will read on Servers>"
--session <id>`. It writes **one** request file into `<project>/.iahp/requests/` — beside the
marker, and covered by the same exclusion, so asking dirties nothing in `git status`. The request's
home is inside the marker's directory for three reasons that are all costs the other homes charge:
the exclusion is already written for it, the agent already knows the directory, and requests share
the marker's lifetime.

*Checkpoint:* `git status` in the project is clean after the ask.

#### § The Receipt

Within a second the server settles the request on the loop it already runs, and writes the receipt
**back into the same file**: *acting* before the verb, then *done*, *refused* or *failed*. The
request file **stays** — the operator has to be able to see that a change happened on their behalf.
The presence of `settled` **is** the state, so a request cannot re-fire: there is no store to lose
and nothing to reset on a server restart. A request left *acting* is never retried.

The agent reads the answers with `status --id <name>`, which prints every request this project has
made with the receipt the server wrote back into it.

*Checkpoint:* the receipt is in the file the agent wrote, and the daemon's state changed as the
verb requires.

#### § The Record

The operator opens **Servers**. Below the rows — below rather than above, because with nine
requests on the board every daemon row would be pushed off the bottom of the viewport — a requests
block shows each line with the project's name, the verb, the daemon, **who asked and why**, and the
server's own outcome sentence rather than a summary of it. A daemon's own detail carries the same
block filtered to that daemon, so reading one daemon never means scanning everybody's requests.

The block renders even when there are **no rows**, because a request can name a daemon that is not
there — an unknown id, a file that does not parse — and those refusals are invisible by
construction. When there is nothing to show it says so.

*Checkpoint:* the operator can read who asked, why, and what the server said, without opening a
file.

#### § The Refusal

The agent asks for a verb it may not carry — `forget`. The request is **written anyway**, and the
server refuses it in its own words, and the refusal is in the receipt and in the operator's block.
The tool does not decline on the agent's behalf, because a tool that declined would mean the server
never saw the request and the sentence the agent read would be the tool's manners rather than
iahp's rules. An agent may ask for `restart` and `stop`; `forget` releases a port to whatever is
allocated next, and `start` enrols a process in a lifetime that outlives the session that asked.

A request the server cannot parse is never written to: it is reported in `GET /daemons` and left
byte-for-byte as the agent wrote it — not even an annotation.

---

### Journey 9 — The operator steers an agent that is already running

- **Id:** J9 · **Priority:** P1
- **Intent.** An agent is working in one of your projects. You want to say something to it without
  hunting for its terminal — and if there is no agent running at all, you want to start one and say
  something to that.
- **Actors.** The Operator.
- **Signature.** The console's only way to reach a live agent is a turn-boundary send that leaves a
  ledger line naming **who sent it** — a status accepted as an effect is not an effect.
- **Start.** Journey 2 § The Consequence — a project is registered and selected — with a session
  running in it.
- **The story is true when.** The text the operator sent is recorded in the ledger with the
  sender's name and the fact that it waited for a turn boundary, and the session's detail shows
  that record.

#### § The List

The operator opens **Sessions**. A row is a session name, its cwd, and when it was created. A dead
pane inside a session is the word **dead** on that pane, from the server's own field. A session is
the top-level agent and nothing else: a top-level agent that has fanned out six subagents is still
one session, because its subagents are work it is doing.

*Checkpoint:* the count counts top-level agents only.

#### § The Send

The operator selects a session. The detail lists each pane's pid, cwd, and whether it is active;
liveness is a separate read, and the detail says when it was read.

The operator presses **inject**, writes a sentence, and sends. The detail shows the ledger line
the server recorded: who sent it, and that it waited for a turn boundary.

*Checkpoint:* the ledger line names the sender and the turn boundary, and it is the server's line,
not the page's.

#### § The Session That Was Not There

With no session in the project, inject asks for a tmux name and which agent, starts that session
with its cwd at the project, and then sends. The detail says the session was started by this run.

**Start** is a separate control for an empty session the operator wants before any prompt, and
**rename** and **terminate** stay on the detail. Terminate confirms, names the session, and says a
session may hold uncommitted work.

An empty list says which of the two things is true: with no managed projects it points at Setup;
with managed projects it says *no session is inside this project* and offers inject — which is what
starts one.

---

### Journey 10 — The board holds what is left, and who holds it

- **Id:** J10 · **Priority:** P2
- **Intent.** You want to know what is left to do and who is holding it. The board shows one list
  at a time, the counts of the other two always beside it, and it never pretends you can drag a
  card somewhere the rules do not allow.
- **Actors.** The Operator.
- **Signature.** No gesture moves a card between lists — a card is in *doing* because something
  claimed it — and a refused write stays on the card carrying the server's own sentence.
- **Start.** Journey 2 § The Consequence.
- **The story is true when.** A card's rank badge changes when it is moved, a refused priority
  write shows the server's sentence on the card, a completed card lands in *done*, and the board
  re-reads from the file after every write.

#### § The Lists

The operator opens the **Board**. The head carries the three counts — backlog, doing, done — the
view control (todos, epics, combined), and *list 1 of 3* with a control to move to the next list.
One list is on screen at a time; the other two counts stay in the head.

A card row reads, in order: the lane's bar, the lane's name in text, a held mark `@` with the
holder's name or nothing, the priority badge, the **full id**, and the title. The id is never
elided, and the lane is never carried by colour alone.

*Checkpoint:* the id on the card is the whole id, and the lane name is readable as text.

#### § The Card

The operator presses the next-list control. The head updates to *list 2 of 3* and the lane colour
changes; the selected card is the first card of that list, or none if the list is empty.

Selecting a card shows the whole card text, the file and line, the rank or priority, the holder and
since, and the lane name.

The operator presses **move up** or **move down**. For a task this changes its rank, and the detail
then shows the new badge the server returned.

#### § The Refusal

The operator presses **set priority** on a task. It is refused, with the server's sentence. The
refused write stays on the card and shows that sentence; the page re-reads the board and does not
keep the typed value as if it had landed.

**mark complete** and **delete** are also there — delete confirms and names the id.

And then the operator looks for the gesture they expected: there is no way to drag a card from
backlog to doing, and there is no route for one either. A card is in doing because something
claimed it. A gesture that did not exist would be a second rule about lanes living in the page.

*Checkpoint:* after every write the board's rows are the server's rows, read from the file rather
than kept in the page.

---

### Journey 11 — What can be cleaned up, and is it safe to

- **Id:** J11 · **Priority:** P2
- **Intent.** You have worktrees left over and you want to know which of them the reaper thinks are
  safe. The page relays the reaper's own verdict and does not compute one of its own.
- **Actors.** The Operator.
- **Signature.** The library's only deleting verb stays inert on the page, and the page names
  **which of the two things is missing** rather than pretending the whole step is done.
- **Start.** Journey 2 § The Consequence, with a project selected.
- **The story is true when.** The rows and their verdicts are the reaper's own, a row that needs
  adjudication says so in words, and the apply control names the missing confirmation step.

#### § The Preview

Opening **Worktrees** runs a preview for the selected project. The rows come back in the order the
server returned them, each carrying a code badge, the branch, the verdict, and the reason — badge
before id, so a row reads the same way as on every screen that has one.

A row that also needs adjudication carries the word **adjudicate** as text, not only a colour.

*Checkpoint:* the verdicts are the reaper's own words, relayed rather than re-derived.

#### § The Detail

Selecting a row shows five fields in full — the preview token, the verdict, the code, the reason,
and the repo — with the branch as its heading, and the reaper's own raw output behind a disclosure
labelled *the reaper's own output*. The page does not recompute a verdict from that text.

The operator presses **refresh preview**. The rows and the token are replaced, and the status line
says what the body said — the reaper's verdict words and their counts, because a summary that
re-derived them would be a second implementation of the classification whose purpose is that one
exists.

#### § The Missing Step

The operator finds the **apply** control. It is drawn **unavailable**, and its label says which of
the two things is missing: *the server can apply; this page does not send it yet — the
confirmation step is undecided*. The server-side apply exists and deletes exactly what its preview
named; what is undecided is the page's affordance, because this is the library's only deleting
verb and whether one click is enough, or it needs a confirm or a typed confirmation, is a product
decision rather than wiring. Until that is answered the control stays drawn and inert, and says so.

A quarantined branch is adjudicated, never deleted from here.

*Checkpoint:* the control names the missing half, and no press deletes anything.

---

### Journey 12 — Private notes the repo never sees

- **Id:** J12 · **Priority:** P2
- **Intent.** Some material belongs to a project but not in the project. You want to see what has
  been written about it and edit it, without a conflict silently eating what you typed.
- **Actors.** The Operator.
- **Signature.** The digest is a user-facing safety: on a conflict the page keeps the operator's
  text, shows the server's sentence, and offers to load what is on disk instead of writing again
  by itself.
- **Start.** Journey 2 § The Consequence, with a project that has an apocrypha key.
- **The story is true when.** A save lands when the digest on screen is current; a conflicting save
  leaves the operator's text in the editor with the server's sentence beside it; and *load what is
  on disk* replaces the editor with a fresh read without writing.

#### § The List

The operator opens **Apocrypha**. The list is grouped by project, and it holds filenames only — a
row shows the file's name and its first heading, so the operator can see what knowledge is there
before opening it. A project with no apocrypha key says *no private material* and its list is
empty.

#### § The Edit

Selecting a file shows the body and its digest — the digest in full and in monospace, because it is
the thing the save is gated on.

The operator edits the body and presses **save**. The body is sent with the digest currently on
screen.

#### § The Conflict

The file changes underneath — another writer, or a second session — and the operator presses **save**
again. The server refuses it as stale. The detail keeps the operator's text in the editor, shows
the server's sentence, and offers **load what is on disk**, which replaces the editor with a fresh
read. The page does not write again by itself.

*Checkpoint:* the operator's unsent words are still on the page after the refusal, and the file on
disk is unchanged until somebody decides.

---

### Journey 13 — A prompt that fires with nobody watching

- **Id:** J13 · **Priority:** P2
- **Intent.** You want a prompt delivered to a session on a schedule, whether or not you are there.
  You write the schedule once, and the server sends it — starting the session if it has to.
- **Actors.** The Operator; the fired session, unattended.
- **Signature.** A schedule lands with nobody there to press anything, and the page learns it fired
  without a reload and without a press.
- **Start.** Journey 2 § The Consequence, plus a project that can start a session (Journey 9 § The
  Session That Was Not There).
- **The story is true when.** A schedule row shows a fired result, the named tmux received the
  prompt, and a schedule naming an expired login reads *connector expired* and sends nothing.

#### § The Definition

The operator opens **Schedule**. A row is one schedule: a project, a tmux name, a time, a payload
that is either a prompt or keys, and — when the payload is a prompt — an optional login from
Connectors. The row shows the project name, the tmux name, the time, which of the two payloads it
is, the login's label when one is set, and the last result: *fired*, *started*, *connector
expired*, or *never*.

The operator fills the detail: the time, the prompt, and — if the fire needs one — the login,
chosen from the registry and empty when it needs none. Keys still name the tmux session, and they
do not name a login.

**Save** writes the definition **into the target project**, and the definition names no path on
this machine. The prompt is a text area and the server stores it; it does not interpret it.

#### § The Fire

The operator presses **fire now**. The server looks for that tmux name. If the session is running
it attaches and injects; if it is not, the server starts a session with that name, cwd at the
project, and the agent the schedule names, and then injects — nobody is there to pick, so this
start is automatic. The row's result reads *started*.

When the row names a login and that login is *ready*, the session is given that browser session
before the prompt is injected. The fire does not use the operator's own live browser.

#### § The Result

The operator leaves the page alone and does not reload. The row's last result flips from *never* to
*fired* on the ten-second tick that already runs the health poll. A row that says *never* beside a
schedule that has demonstrably fired is the page asserting something false, and the interval that
watched it is the same one the page already runs.

A schedule whose named login is expired or unknown reads *connector expired**, nothing is sent, and
no session is started.

*Checkpoint:* the row's result changed with no reload and no press, and the tmux session holds the
prompt.

---

### Journey 14 — A secret the page never shows again

- **Id:** J14 · **Priority:** P3
- **Intent.** A schedule or an agent needs to reach a service as *you*, not as nobody. You hand the
  server a credential once, and from then on you can see that it is there without ever being able
  to see it again.
- **Actors.** The Operator.
- **Signature.** The secret is **write-only**: the page can never read back what it wrote, and an
  agent asks the server for an id rather than holding a copy.
- **Start.** Journey 1 § Arrival — a running server.
- **The story is true when.** A login row exists with a platform, a label and a state; the secret is
  nowhere on the page afterwards; and the detail names which schedules and agents last asked for
  it.

#### § The Secret

The operator opens **Connectors**. An empty list says *no connector is established*.

The operator chooses a platform, a label they will recognise — *work*, *personal* — and types the
secret into the masked field, at their own hand, and presses **establish**.

#### § The Row

The row shows the platform, the label the operator chose, and the state: *ready*, *expired*, or
*unknown*. Two accounts on one platform are two rows. An API account uses the same row.

The operator looks for the secret. It is not rendered, echoed, logged or returned. It is not in a
project file — the registry is machine-local — and it is not in any response body, including the
one that answers the write. The call that resolves a secret for use has no route at all. The
browser profile is not on the page.

*Checkpoint:* no surface of this page can display the secret again.

#### § The Use

Selecting the row shows the label, the platform, when the login was last accepted, and **which
schedules and agents last asked for it**.

The operator presses **replace** to put a new secret in. The old one is not shown first — you do
not get to read it back even to replace it.

And there is no control here for an agent. Agents and schedules ask the server for an id; they do
not register their own copy, and a prompt does not carry the password. A schedule that names a
login and fires while that login is expired reads *connector expired* and sends nothing (Journey
13 § The Result).

---

### Journey 15 — A ranker that may propose and never decide

- **Id:** J15 · **Priority:** P3
- **Intent.** There is a model that could suggest which option to take. You want to see what it is
  doing, turn it on, and be certain it will not choose for you.
- **Actors.** The Operator.
- **Signature.** A control the server has a route for and the page will not use — *locked* is a
  decision, not a gap, and the control names what it would have done.
- **Start.** Journey 1 § Arrival — a running server.
- **The story is true when.** The panel shows its four regions, behavior reads *propose* with its
  ticked types, the locked verbs are drawn locked and say why, and a decision naming laya as the
  decider is refused.

#### § The State

The operator opens **Laya**. The panel has four regions, top to bottom: **activity**, **config**,
**behavior**, **locked**.

Activity names the state — *not configured*, *stopped*, *idle*, or *consulting* — and under it the
last consultation: when, the decision type, the option count, the confidence, the suggestion, and
the human or skill that actually decided. The corpus count against 8,000 sits here, and so do the
held-out figures, labelled as a recorded measurement with when: *recorded 2026-09-30, not measured
here*. Without that label three decimals would sit under a state reading *not configured* and a
corpus of *0*, and read as three scores for a model this machine has never run.

*Checkpoint:* the held-out figures carry their date and the words *not measured here*.

#### § The Config

Config is how the server reaches laya and what it will ask: the daemon id or the localhost
endpoint, the corpus path, the option-count ceiling, and the minimum confidence a suggestion must
have before the rest of the console shows it.

The operator presses **save config**. The write is digest-gated, and a stale digest is refused with
the server's own sentence rather than merged.

#### § The Lock

Behavior is two choices, *off* and *propose*, plus the decision types propose applies to. *Off* is
the default: decisions are still recorded, and laya is not consulted. The operator sets it to
*propose*, ticks the types, and presses **save behavior**. A suggestion now attaches to a decision
of a ticked type, and a person or a skill still makes the choice.

The operator finds the **decide** control. It is drawn **locked** and says why: *laya may propose
and rank, never decide*. **Terminate**, **reap** and **delete** are listed under it and locked the
same way. Turning behavior to propose does not train a model, and it does not let laya reorder a
board on its own.

*Checkpoint:* the four locked verbs are present, each carrying the word *locked* and a reason.

#### § The Record

A decision is recorded through the server's decision route — by a skill, or by the operator from a
terminal. Two of them.

The first names laya as the decider, and it is **refused**: laya may not decide. The refusal is the
server's own, structured, not a 500, and nothing is written.

The second names a human or a skill as the decider, and it is accepted. Because behavior reads
*propose* and the type is ticked, the server attaches laya's suggestion and its confidence to it —
the suggestion rides along and is not obeyed.

The operator returns to the panel. The activity region now names the last consultation — its type,
its option count, the confidence, the suggestion, and **the human or skill that decided** — and the
corpus count has moved, because the log is the corpus.

*Checkpoint:* the activity region shows a real decision with a real decider, and the refusal that
named laya is not among them.

---

### Journey 16 — What has this cost me

- **Id:** J16 · **Priority:** P3
- **Intent.** You want to know what the machine has been doing for each model, and what the
  connected services have told you in return. The page has to be honest about the difference
  between a number it counted and a number somebody reported.
- **Actors.** The Operator.
- **Signature.** Three words for nothing — a counted `0`, *unreported*, and *n/a* — and a
  server-wide figure that must not be printed in every row.
- **Start.** Journey 1 § Arrival, after some sends and fires have happened (Journeys 9 and 13).
- **The story is true when.** Each platform row carries five columns; a platform nobody has
  connected reads *unreported* in the reported column; the reads column reads *n/a* on every row
  with one server-wide total below it; and the loaded parts are listed on this screen.

#### § The Rows

The operator opens **Usage**. One row per platform the server has a name for: Claude, Grok, Codex,
Gemini, and any connector platform.

The five columns are **sent**, **delivered**, **fires**, **reads** and **reported**. *Sent* and
*delivered* are different populations and the page says so: delivered are those whose outcome was
delivered.

#### § The Nothing

The operator finds a platform nobody has connected. Its reported column reads **unreported**, not
`0`. A counted nothing reads `0`; a figure nobody reported reads *unreported*.

The reads column reads **n/a** on every row, because a dashboard read is counted server-wide and
cannot be split per platform. The server-wide total sits on its own line below the rows — it is not
printed in each row, which is what once made four rows sum to 256 for a server that had served 64.

*Checkpoint:* no row prints the server-wide figure, and no row claims `0` for a figure nobody
reported.

#### § The Total

The page estimates no money and scrapes nothing: a platform with no connector has no figure
because nobody reported one.

The loaded parts are drawn here, per part, as the table the 14-day gate reads — and nowhere else in
the console, because the top bar cannot carry a list of fifteen ids nobody reads.

*Checkpoint:* the parts list is on this screen, and the numbers on it are the ones the page counted
here.

---

## What is deliberately not a journey

- **"Create a project" as a journey of its own.** Registering a project is the on-ramp of Journey 2,
  not a story in its own right; a journey whose title is a feature name is a specification.
- **"The skills still work with no server running."** That is the vision's own rule — the daemon
  is an enhancement, never a dependency — and it is a property of the library rather than a thing an
  operator does, so there is no journey to prove.
- **A card dragged between board lanes.** There is no route and no gesture, because a card is in
  *doing* because something claimed it. Journey 10 carries the absence on purpose.
- **A decision list on the console.** The server computes open questions and records decisions
  (`E15.29`), and the Laya panel is where a recorded decision becomes visible, so that is where
  Journey 15 goes. The console has no *Decisions* nav entry, and `docs/DESIGN.md`'s opening
  section names "Decisions" as one of the four questions' destinations — that mismatch is reported
  rather than papered over with an invented screen.
