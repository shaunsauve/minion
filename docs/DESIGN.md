# IAHP server console

One operator, at a desktop browser on the same machine as the server. The page is how the operator watches agents and how agents register into one place. It does not keep a second copy of a board, a session, a worktree, a reap row, or a file in apocrypha.

## What this is FOR — the questions it exists to answer

**E20.3 (2026-12-13). This section was missing, and its absence was measurable.** Everything
below this line described *each screen in turn* and nothing said what the product is for — so a
new agent reading this document learned what every screen is and nothing about why it exists,
which is exactly why *"which one do I invoke"* kept needing an answer, and why `AGENTS.md` has to
carry a routing table to stand in for the thing that should have been written here.

**Four questions, in the order an operator actually asks them.**

1. **What is running right now, and where?** → Sessions, Home.
2. **What is left to do, and who is holding it?** → Board.
3. **What can be cleaned up, and is it safe to?** → Worktrees, Servers.
4. **Where did that decision come from?** → Apocrypha, Schedule, Laya, Decisions.

**The test every screen is judged against: could the operator have answered the question another
way, faster?** Where the answer is already in a terminal — `claim.sh`, `git worktree list`,
`tmux ls` — this page has to earn its place by being *comparable* across many projects, not by
existing. That is the whole design constraint, and it is why Home renders a card per project
rather than a summary of one: **the question is rarely "is this repo fine?" and usually "which of
my thirty repos has an agent in it right now?"** — which `E20.1` measured at 40 projects, and
which is why a count that lies (`E19.1` finding 1, `E20.2` assertion A2) is the worst defect
this product can ship.

**Setup is not one of the four, and that is deliberate.** It is where a server becomes
configured, which happens about once. It is a screen, not a destination.

**Usage is not one of the four either.** It answers "what has this cost me", which is asked
monthly, and it is the only domain that reads across projects rather than within one.

Home is the dashboard. The other domains are Board, Sessions, Servers, Worktrees, Apocrypha, Schedule, Connectors, Laya, and Usage. An operation happens on the thing in front of you.

Steering an agent means injecting into a tmux session. When the project already has one, the operator picks it. When it has none, the operator picks the tmux name and the agent, and the server starts that session in the project, then injects. A schedule carries its own tmux name and starts that session itself when it is not already running. The scheduler stores the prompt and does not interpret it. A prompt may name a login from the server's registry, and the fire sets that browser session up. A registered server is a recipe — how to invoke it, and from which directory — and start and stop are separate. Connectors are authenticated sessions the server holds. Agents and schedules borrow one by id. Laya has a control panel: what it is doing, its config, and whether it is off or proposing. It still never decides.

The board region keeps the conventions `kb`'s retired interactive board established: one list at a time, all three counts always visible, no drag between lists, no id cut short, colour never the only signal.

## Capability of a control

Every control is in one of these states, and **the state is written on the control — except `live`, which is written by silence.** A word on every working control is noise, and the four that matter are the four where something is not as it looks.

| State | Meaning |
|---|---|
| live | The server has a route, and the last answer was data. Nothing is written; the control simply works. |
| unavailable | The server has no route for this. The control stays visible and names what is missing. It does not pretend to save. |
| refused | The server answered and declined. The control shows the server's own sentence, beside the control and not only on the status line. |
| locked | The server has a route and this page will not use it. Not a gap — a decision, and the control names it. § Laya's `decide`, `terminate`, `reap` and `delete` are the four. |
| busy | The request is in flight. A second press is not a second request. |

**These are states the page has OBSERVED, not states it predicts.** `live` is defined by the last answer being data and `refused` by the server having answered and declined — both in the past tense of a reply already received. So a control the page believes will be refused still renders live until it has been: marking it refused in advance means the page writing its own copy of a rule the server owns, and two owners of one rule drift. The refusal, when it arrives, is the server's own sentence and stays on the control.

A domain whose route is missing still has its place in the navigation. Hiding it would make the console look finished.

## What a claim about the world may rest on

**Every claim this console makes about the world is settled by an observation from OUTSIDE the console, and never by the console's own word.** The server's own answer, the server's own state on disk, the machine, a real process, the OS's own tables — those are witnesses, because they are not the thing making the claim. The page's rendered pixels and the text it printed are **supporting signal only**: they may be recorded, printed, shown to a judge and compared against a witness, but they never *decide* anything. The reason is not fussiness about test hygiene. A page asked "are you running?" and answered "yes" has asked the claimant; the console can render a row that says `running` while the process it names is gone, and the row will go on saying `running` for as long as nobody asks anything outside it. **A claim the page cannot falsify about itself is not a claim; it is a picture of a claim.** So the two rules that follow from this are not optional. **A console claim about the world must carry an out-of-page observation**, and **a claim that can only ever be evidenced by the page has to be reworded in the UI rather than tested** — because there is nothing to test. `minion-watch/icebox/tests/test-console-claim-settlement.sh` is the gate: every console driver declares, at the site where it makes the claim, what settles that claim, and the check names every suite whose world-claim rests on the page's own word and nothing else.

### The claim carries the witness with it

**A claim about the world must carry the OBSERVATION that settles it, and it carries it at the site that makes the claim.** The settlement is not a paragraph in this document and not a convention a reader is trusted to apply: it is an argument, at the place the claim is made, and the argument has to fit.

Three shapes carry it, and all three say the same thing in their own language.

| Shape | Where it lives | How it declares |
|---|---|---|
| an assertion suite | `minion-watch/icebox/console/tests/*.mjs` | `settle(kind, id, name, settledBy, passed, …)` — the kind is the FIRST argument, and `settledBy` names the witness |
| a reading suite | `minion-watch/icebox/console/drivers/console-*-drive.mjs` | `READING_KINDS` — for every reading it takes, where that reading came from |
| **a wrapper** | `minion-watch/icebox/tests/test-console-*.sh` | `ok\|bad <kind> <observation> <claim> [detail]` — the kind is the first argument and the OBSERVATION is the second |

The wrapper is where the readings become claims, so it is where the discipline has to bite hardest, and it is the shape a reader of a test log meets first: the line a suite prints names the kind and the witness beside it (`ok world/tmux  the prompt reached the session that was already running`). **The observation is either a direct one — `tmux`, `git`, `file`, `server`, `machine`, `rig` — or the NAME OF A READING the wrapper took from its driver**, and the gate resolves a reading name against that driver's own `READING_KINDS`. That resolution is what gives the gate teeth: **a claim about the world that rests on a reading the page produced is unsettled, and the gate reaches that verdict on its own** rather than being told. Without it the count would be worth nothing, because a wrapper could relabel a page-only claim as `world` and the gate would have nothing to say.

The four kinds are the four things a claim can be, and they are not interchangeable: **`world`** — settled by an observation from outside the console; **`render`** — a claim about *what the console shows* (its wording, a control it offers, a row's text, a layout), where the page is the right and only evidence; **`unsettled`** — a claim about the world whose only evidence is the page's own word, which is the defect class; **`harness`** — a claim about the test rig.

**A wrapper that declares SOME of its claims and not others is a wrapper the gate cannot classify, and the gate exits 2 rather than reporting a clean result it did not earn.** A wrapper that declares none is **outside the population**, and the gate names it, because a gate that quietly stopped looking at a suite is a gate that stopped being one.

## Tokens

No existing palette. These exist so a later implementation has one scale. Lane colours match the scheme `kb`'s retired interactive board used: backlog cyan, doing yellow, done green. Selection is weight and a mark, never a hue, so it cannot be read as a lane.

```
Primitive
  color.cyan.500:     #2CB5C8
  color.yellow.500:   #C9A227
  color.green.500:    #3D9A5F
  color.red.500:      #C4544A
  color.gray.0:       #14171C
  color.gray.50:      #1C2128
  color.gray.100:     #262C36
  color.gray.200:     #3A4250
  color.gray.400:     #8B95A7
  color.gray.700:     #C5CDD8
  color.gray.900:     #F2F4F7
  space.1: 4
  space.2: 8
  space.3: 12
  space.4: 16
  space.6: 24
  space.8: 32
  font.size.sm: 12
  font.size.base: 14
  font.size.md: 16
  font.size.lg: 20
  radius.sm: 4
  radius.md: 6

Semantic
  color.surface.canvas:  color.gray.0
  color.surface.panel:   color.gray.50
  color.surface.raised:  color.gray.100
  color.text.primary:    color.gray.900
  color.text.muted:      color.gray.400
  color.text.inverse:    color.gray.0
  color.border.default:  color.gray.200
  color.accent:          color.cyan.500
  color.lane.backlog:    color.cyan.500
  color.lane.doing:      color.yellow.500
  color.lane.done:       color.green.500
  color.status.refused:  color.red.500
  color.status.live:     color.green.500
  space.page:            space.4
  space.stack:           space.3
  space.inline:          space.2
  font.body:             font.size.base
  font.heading:          font.size.lg
  font.meta:             font.size.sm
  font.id:               font.size.base

Interactive
  color.interactive.hover:    color.gray.100
  color.interactive.selected: color.gray.200
  color.interactive.disabled: color.gray.400
```

**On `border.default`, which is the quietest thing on the page — a decision, measured 2026-10-12.**
An L0 judge measured every structural boundary against its backdrop from decoded pixels and found
that **`color.border.default` on `color.surface.canvas` is 1.77:1, and the list/detail split is
1.25:1 — three times fainter than the card borders beside it.** WCAG 2.2 SC 1.4.11 asks 3:1 for
a control's boundary and for a region edge that carries structure, so this is below the standard
and it is recorded rather than left implicit.

**The call is to keep it quiet, and here is why.** The two edges are not the same kind of thing.
A card's border delimits a **row of data**; the list/detail split delimits a **pane**, and the
panes are already separated by three things that carry no colour at all — a fixed 418px width, a
different surface token, and the detail column's own heading. The divider is a **hint, not a wall**:
raising it would put a visible line between two regions that are already unambiguous, and lines
that compete with data are how a quiet palette becomes a loud one.

**What this costs, stated so a later reader can disagree.** Below 3:1 the split is not reliably
perceivable on a low-quality display, so a reader who needs the pane boundary told explicitly must
get it from the heading rather than from the line. **That is the thing this decision trades**, and
it is a trade rather than a defect because the boundary is redundant, not absent.

**If this is ever revisited, the fact to re-measure is the pair** — `border.default` against
`surface.canvas`, and `border.default` against `surface.panel` — because raising it moves EVERY
border on the page, not just this one. A fix scoped to one edge is a different decision and should
be argued as one.

Type is a plain sans for text and a monospace for ids, paths, digests, pids, and reap rows. An id is always the full string.

## Shell

```
+---------------------------------------------------------------------+
| mark   project-switcher               health            rescan      |
+------------+--------------------------------------------------------+
| Home       |  domain heading                       counts / stamp   |
| Setup      |--------------------------------------------------------|
| Board      |  list or cards (fill)    |  detail (fixed 420)         |
| Sessions   |                          |                             |
| Servers    |                          |                             |
| Worktrees  |                          |                             |
| Apocrypha  |                          |                             |
| Schedule   |                          |                             |
| Connectors |                          |                             |
| Laya       |                          |                             |
| Usage      |                          |                             |
+------------+--------------------------------------------------------+
| status line: last server sentence, or empty                         |
+---------------------------------------------------------------------+
```

The nav carries the full word for every domain, Setup among them: eleven entries, in this
order. The sketch is normative about which entries exist and what they are called, and
illustrative about everything else — a box drawing cannot be read for spacing.

```
layout: console
direction: vertical
sizing: fill
children:
  - region: topbar
    sizing: hug at least 48
    scroll: none
  - region: body
    direction: horizontal
    sizing: fill
    children:
      - region: nav
        sizing: fixed(168)
        scroll: vertical
      - region: domain
        sizing: fill
        direction: vertical
        children:
          - region: domain-head
            sizing: hug
          - region: domain-body
            direction: horizontal
            sizing: fill
            children:
              - region: list
                sizing: fill
                scroll: vertical
              - region: detail
                sizing: fixed(420)
                scroll: vertical
  - region: status
    sizing: fixed(28)
```

Narrow width, under 800: the nav becomes a single row of the domain names under the top bar, and the detail sits under the list instead of beside it. The list keeps its rows. The detail is what scrolls.

The top bar holds:

- The word `iahp`, as a mark, not a logo.
- The project switcher. Each row is the project's `name`, with `path` in `font.meta` underneath, and `reachable` as the words "here" or "unreachable". Unreachable stays in the list. The key sent to the server is the registry key, which is a filesystem path, never the display name.
- Health, read from `GET /health`: pid and uptime, and the liveness dot and word. The
  loaded `parts` are NOT drawn here. `/health` still reports them and the nav still reads
  them — a missing part is how a domain knows it is unavailable, and that read is unchanged
  — but the top bar no longer carries a "15 parts" disclosure, because the list behind it
  is fifteen ids nobody reads on a bar that also has to hold the mark, the switcher and
  rescan. The page draws the parts where they are read: Usage, per part, as the table the
  14-day gate reads. The bar is 48 tall and does not grow, because nothing in it wraps.
- Rescan. Live. While a rescan is running the control reads "scanning" and a second press is refused with the server's 409 sentence.

The status line is the last sentence the server returned, including refusals. It clears when the next **operator** request starts. It never says success when the body was empty.

**AND IT HAS A LIFETIME, WHICH IS NOT "UNTIL SOMETHING HAPPENS" (T-SWEEP-14).** Three
separate things decide how long a sentence lives, and before this change none of them was
written down, which is why the line could be gone in a second on one path and permanent on
another. All three are load-bearing and all three are in `minion-watch/icebox/console/src/state.ts`:

- **A read the page sent on its own never clears it.** `api.asBackground(fn)` marks
  everything sent inside it — the liveness poll, the Schedule poll — and `call` asks that
  counter rather than asking the call site. This replaced `api.healthQuietly` and
  `api.configQuietly`, which were the same rule expressed as two extra method names: a
  second name is a promise to remember, and the next read added to a timer would have had
  to remember on its own. Measured: a reap sentence and a `stale_config` refusal both now
  survive four ten-second ticks with nothing else touching the page.
- **An action's own follow-up read does not clear it either, because the sentence goes last.**
  `daemonAction` already worked this way ("the list is re-read afterwards and the sentence
  set LAST"); `createSchedule`, `deleteSchedule`, `fireSchedule`, `establishConnector`,
  `replaceConnector` and `saveApocrypha` set the answer and *then* re-read the list they had
  changed, so the re-read's own request-start wiped a sentence that had never been painted.
  Measured: pressing `fire now` produced no sentence at all, at any sampling rate. Marking
  those re-reads as background would also stop it and would be wrong — they are the reaction
  to the operator's press, and this rule exists so the line belongs to the request they are
  waiting for.
- **Thirty seconds, when nothing replaces it.** `ConsoleState.STATUS_TTL_MS`, and the field
  is a property with a setter so that all twenty-odd writes arm the expiry rather than the
  twenty-odd places having to remember. Thirty is not a round number chosen for symmetry: it
  is under the twelve seconds `minion-watch/icebox/console/drivers/console-ui-suite.mjs` already spent waiting out a
  liveness tick to assert a refusal was still readable, plus the time an operator spends
  looking away from the line to act on it. It is not infinite because the line is not a log:
  thirty seconds after the operator stopped asking anything, the sentence is not the answer
  to a live question, and a line still carrying one reads as a server that is still
  refusing. The operator's next action replaces it immediately — the sentence they are
  waiting for is never the one this timer takes away.

**A REFRESH IS AN ACTION AND IS ANSWERED LIKE ONE.** `refresh` on Worktrees and `refresh
output` on Servers both returned 200, both re-read, and both left the line empty — a control
that works, a page that reports neither way. Each now states what the body said: the reap
preview names the reaper's own verdict words and their counts, because a summary that
re-derived them would be a second implementation of the classification whose purpose is that
one exists. This is not the rule above being overridden. That rule forbids **success on an
empty body**; these bodies are not empty, and the sentence is built out of what the server
sent. A read the page made **on its own** — arriving at a domain, a liveness poll — says
nothing. A refusal is never quiet on either path.

**THE TOP BAR NEVER TAKES KEYBOARD FOCUS FROM A CONTROL THE OPERATOR IS ON.** The bar is
rebuilt from scratch on every state change, so a rebuild used to destroy whichever control in
it had focus and drop focus onto `<body>`: the open parts disclosure survived, `aria-expanded`
stayed `true`, and `document.activeElement` went `ic-button` → `BODY`. A click-driven sweep
measured that at every ten-second tick and attributed it to the liveness poll, which is what a
sweep sees — but a stack through the rebuilt bar reads `renderChrome → changed → loadBoard`,
so it happened on every read that landed and every row that was clicked too, which is the more
common cause of the same destruction. Each control carries a `data-focus` key and the rebuild
re-focuses it by name, so a control works with a keyboard for as long as it is on the page. The
poll does not rebuild the bar at all: it writes the new pid and uptime into the nodes already
there, because a poll whose `parts` and liveness have not changed has told no panel anything
any of them can show. (The disclosure that carried the third `data-focus` key is gone; the
rule is unchanged and still applies to the two controls the bar has.)

**A DOMAIN CHANGE PAINTS THE INCOMING PANEL, NOT AN EMPTY AREA.** The layout is applied on
the same tick as the click rather than when the read lands, because the outgoing panel empties
itself the moment `domainId` stops naming it — applying afterwards left the domain area showing
nothing at all for the whole read. Measured 1040-1360ms across seven trials, about 3.0s going
to Home, which reads four things in series. The incoming panel renders its own pre-read state:
`reading` on the generic path, and the domain's own "not been read" sentence on the composed
ones. Neither is empty, and both are true.

When `scanRoots` and `managed` are both empty and the project list is empty, Board, Sessions, Worktrees, Apocrypha, and Schedule show the setup region. Servers still lists daemons registered by skills, because those do not need a project.

## Setup

```
layout: setup
direction: vertical
sizing: fill
children:
  - region: explanation
    sizing: hug
  - region: roots
    sizing: hug
  - region: picker
    sizing: hug
  - region: save
    sizing: hug
```

Copy, in `font.body` — **two states, not one** (E20.3, 2026-12-13; this section described only
the empty case and the page has shipped both since `E15.22`):

  - **unconfigured** — a `setup` chip and *"This server has no directories to scan and no managed projects."*
  - **configured** — a `solid`-bordered note (E19.4 F10 — a dashed border is set by the Capability section
    grammar for *this route does not exist*, and must not carry a success fact) naming what is
    registered: `N project(s) registered from M scan root(s), with K managed.`

  The empty case reads: "This server has no directories to scan and no managed projects. That is a configuration in its own right — the save accepts both lists empty — so add a directory below when you want one registered, or leave it as it is."

  **The empty case is a state an operator can BE IN, not one they are caught in.** That sentence used to end "Add at least one directory that exists, then rescan" — written when an empty configuration could only mean an unfinished edit, and false advice the moment this region gained a control that empties both lists on purpose. It is one sentence, defined in `setup.ts` and used by the five fallback domains too: those five and Setup are claiming **one** condition, and two spellings of it is how they drift apart. The consequence of the empty state — what the registry still holds — belongs to the clear confirmation, which is where an operator reads a consequence.

  The configured sentence gains a clause when both lists are empty and projects are not: "Both lists are empty: nothing is being searched for, and the registry is holding what an earlier scan found." Without it the sentence reads *"5 projects registered from 0 scan roots, with 0 managed projects"* — true, and impossible to act on.

The roots field is a list of directory strings. Save is `PATCH /config` with the digest from the last `GET /config`. A stale digest comes back as `stale_config`; the page re-reads config and asks again, and does not merge. After a successful save it runs rescan.

`managed` is a second list on the same region, labelled "Managed, even if a scan would miss them." Sessions only lists sessions whose cwd is inside this list, so an empty managed list is named on the Sessions screen as the reason the list is empty.

**The two lists are validated differently, and the region shows it rather than deciding it.** A `scanRoots` entry that is not an existing directory is refused by `PATCH /config` with a `bad_request` — a root is walked the moment the server runs, so one that is not there is dead input. A `managed` entry that is not there is **accepted**: a declared project on an unmounted volume, or one not cloned yet, is a legitimate intended state (`docs/EPICS.md` E15.1 asks that a merely-offline managed project survive a rescan, and `POST /rescan` answers with `declared_unreachable` naming it). So the save is not a refusal and not a clean success either — the region marks every path in the response's `unreachable` map beside the list it belongs to, and a save whose only new entry is unreachable says so. The map is computed per read, never stored: a path can be unmounted between two reads.

### Unregistering

```
children of roots, after each textarea:
  - region: entries
    children:
      - row: path, contribution, remove
  - region: clear
    children: [clear all] | [confirm clear all, cancel]
```

**THE UNIT THAT CAN BE UNREGISTERED IS A DIRECTORY ENTRY, NOT A PROJECT.** A project is registered *by* an entry — `scanRoots` finds repos one level under a root, `managed` names one outright — and one entry in both lists registers five projects at once. There is no exclusion concept anywhere in the server, so "unregister atlas" alone is not expressible and removing the entry that causes it is. Both controls act on a line of a list; **no route was added**, because `PATCH /config` already accepts an empty list and the save that sends it already exists.

**EACH ENTRY CARRIES ITS OWN REMOVE, AND ITS OWN CONSEQUENCE.** Every line of the draft gets a row: the path, what it currently contributes, and a `remove` whose accessible name says *which* entry ("remove `/tmp/projects` from scan roots") — the visible word is only "remove", and a screen-reader user has no other way to tell five rows apart. Rows are built from the **draft**, not the saved config, because a remove edits text and has to be undoable in the text; a line typed and not yet saved says "not saved yet" instead of a count.

**THE CONTRIBUTION IS THE SERVER'S ANSWER, AND THE PAGE CANNOT COMPUTE ONE.** Every registered project carries `origin` — `declared` when a `managed` path named it, `footprint`/`discovered` when a scan root found it (the `rescan` function in `minion-watch/icebox/server/server_registry.py`). A `managed` entry attributes exactly: when nothing else found the repo the server stores the declared string **verbatim** as that project's path, so `path === entry` is an equality the server chose. It reads **zero** for a managed path that is also under a scan root, and zero is the right answer — the scan keeps registering it, so removing the declaration drops nothing. Zero is also what a declaration with nothing registered from it reads, and the row does not say which of the two it is: "registers nothing on its own" is what both mean to the operator holding the button, and naming a reason the page cannot establish would be a guess in the sentence that exists so the operator does not have to make one.

A **scan root** does not attribute per root, and the row says so instead of dividing a count it does not own: the server says "a scan found this", not "THIS scan found it". With one scan root the whole scanned set is that root's and the row reads "registers 4 projects by scanning"; with two or more it reads "part of the 4 projects a scan registered — with 2 scan roots the server does not say which found which". Path arithmetic would be worse than useless here: a scan root is the string the operator typed (`/tmp/projects`) while a project path is the server's realpath (`/private/tmp/projects/alpha`), so `startsWith` answers zero for the directory just typed — the same defect § Home already fixed by reading `Session.projects` instead of comparing cwds.

**A REMOVE STAGES; IT DOES NOT SAVE.** One PATCH leaves this screen either way, so the digest gate keeps exactly one caller and a refusal cannot arrive from a press the operator did not read as a write. Staged, a stale digest still surfaces the server's own sentence at the control with the operator's text intact — **including the staged removal, which is text now**. It also composes: "remove one root and clear the rest" is one save, not two walks of the registry.

**CLEAR ALL CONFIRMS, AND THE CONFIRMATION NAMES BOTH HALVES.** `clear all` opens the § Components `confirm` component — in the page, never a browser dialog, which blocks every later automation event — and the consequence sentence reads: *"The save sends both lists empty, so 5 projects stop being found by a scan. The registry keeps what it has already found, so they stay on the board until each one is forgotten — and forget refuses a declared project, so a managed entry has to come out of this list first."* **The obvious half is a promise the server does not keep**: `rescan` is a union merge, so clearing the lists stops the server *finding* those repos and unregisters nothing. A confirmation that said "5 projects will stop being registered" would send an operator looking for five projects that never went anywhere. When both lists are already empty the control is drawn `unavailable` and does nothing.

**FOCUS CARRIES ACROSS THE REBUILD.** `DomainPanel.render` empties the whole body on every `state.changed()` — a keystroke, the ten-second poll, a staged removal — so whatever the operator was standing on lands on `<body>`. Every control this region draws carries a `data-setup-focus` key, remembered on focus and restored at the end of the render (§ Shell's top bar solves the same problem by reading `document.activeElement` before its own rebuild, which is impossible here: the panel has already been emptied). A removal hands focus to the row that took its place, or to the textarea when the list just went empty; the clear hands focus to the confirm, and the confirm hands it to save.

### Picking a project (E24.1)

```
children of picker:
  - field: directory to look in          (input, name scanDir)
  - control: find projects in it
  - region: candidates
    children:
      - row: box, name, path, state
  - control: add the ticked N projects to managed
  - note: adding registers nothing on its own
```

**TWO ACTS, AND THE SCREEN NOW OFFERS BOTH, SO IT MUST NOT BLUR THEM.** Naming a **scan root** registers a **directory**: the rescan finds every repository one level under it, now and for ever, whether or not anybody ticks anything. Ticking a **candidate** registers a **selection**: exactly the ticked repositories, and nothing else. Both are "naming a place on disk", which is why the picker's directory field is labelled *"Directory to look in — the picker only reads it. Registering a whole directory is a different act, and that is the scan roots list above."* The field is an input to a read; nothing in the panel can turn it into a scan root.

**A TICKED PROJECT IS WRITTEN INTO `managed`, AND NOT INTO A NEW KEY.** A deliberate pick *is* a declaration, which is exactly what `managed` already means — "declared, and retained even if unreachable" — and which the registry already honours: `rescan` seeds a declared path as a candidate even when no scan root reaches it. Writing to a new key would have needed a `HAND_KEYS` entry, its own place in `unreachable`, its own seeding in `rescan`, its own line on the Sessions screen, and a second word for one concept, all to hold projects that are declared in every respect the server already understands. **It also inherits `managed`'s reach for free**: `server_sessions.inventory(managed)` is what the Sessions screen enumerates, so a picked project's sessions become listable the moment it is registered — which is most of why an operator picks it, and which a separate key would have had to re-implement.

**AND SO A PICKED PROJECT THAT LATER DISAPPEARS BEHAVES LIKE A PICK, NOT LIKE A SCAN ROOT.** It stays in `managed`. `POST /rescan` names it under `declared_unreachable`, `GET /config` lists it under `unreachable.managed`, and `GET /projects` keeps the row with a live `reachable: false` — the union merge is what holds it. That is deliberately the *opposite* of the scan-root case, which is refused at the door with a `bad_request` because a root is walked the instant the server runs and one that is not there is dead input. **The two validations differ, the server already differs them, and the page's job is to refuse to flatten them.**

**THE LIST IS THE SERVER'S ANSWER, AND THE ROUTE IS A THIN READ.** `GET /candidates?path=<dir>` asks `server_registry.discover_candidates` — one level per root plus every submodule of what it finds, each hit resolved through `git rev-parse --git-common-dir` rather than globbed, which is the only reason a submodule (whose working tree holds a `.git` **file**) is found at all. The route writes nothing: config, registry cache and `forgotten` entries are untouched, so `PATCH /config` remains the only route that registers a path. A path that is not a directory is refused with `bad_request` on the scan-root reasoning, and the sentence is shown **at the picker field** with the operator's typed text intact.

**`managed` AND `registered` ARE PER-CANDIDATE STATE THE PAGE CANNOT COMPUTE, AND THAT IS WHY THE ROUTE DOES.** A declaration is stored **verbatim** (`/tmp/x`) while a candidate is reported **resolved** (`/private/tmp/x`), so "is this already managed?" is unanswerable by comparing strings — the page would say no for a project that is declared, stage a duplicate line for one repository, and draw an empty box beside a project that is already on the board. `managed` is answered by joining on the **git common dir**, the one identity both sides already agree on; `registered` is a live read of the registry cache. Both are computed per read and never stored.

**THE PICKER ADDS; IT NEVER REWRITES, AND IT NEVER SAVES.** A press stages the ticked paths as lines of the managed draft and the existing **save and rescan** sends it — one PATCH leaves this screen, the digest gate keeps exactly one caller, and a refusal still surfaces the server's own sentence at the save control with the operator's text intact. It **appends**: `managed` also holds declarations an operator typed by hand and the server keeps no per-entry provenance, so replacing the list with the ticked set would delete a hand-typed declaration nobody unticked. Removing an entry is the list's own staged `remove`, which is visible before it is sent. A candidate that is already managed arrives **ticked and disabled**: that is its true state, and a box that could silently un-declare a project would be the second way into the registration write.

**THE ANSWER IS WITHDRAWN WHEN THE DIRECTORY CHANGES.** The picker holds the directory its answer is *about* beside the one the operator is typing, and renders nothing but a sentence when they differ. A list of candidates under a field naming somewhere else is the page presenting a stale read as a current one — the same defect as a status field the server owns and does not refresh.

### The marker (E24.2)

```
at the registered project's own path:
  .iahp/marker.json     one JSON object, the whole marker
  and, in the git COMMON dir:
    info/exclude        + ".iahp/", written by the server, never by the project
    iahp-pm-coord.md    the ledger the marker points at, created once
```

**A REGISTERED PROJECT IS NOT ONLY A ROW ON THE BOARD.** `GET /projects` answers a question the *server* has; a marker answers one the *project* has, to the only reader who was never told the server exists — the agent working in it. `POST /rescan` writes one into every reachable registered project; `POST /projects/<key>/forget` takes it away. Those are the only two writers, and they are the registry's own two transitions, so the marker's lifetime is the row's lifetime and the two cannot disagree.

**WHAT THE MARKER CARRIES, AND WHY IT IS ONE JSON FILE.** `version`, `kind`, `written_at` / `written_at_epoch`, `server` (`url`, `host`, `port`), `project` (`key`, `path`, `name`), `ledger`, `asks` (two sentences), and a `note` for whoever opens it by hand. JSON because every consumer is a script or an agent and the repo's convention for machine-read state is JSON; the asks are sentence-valued fields, so the same file is readable by a person who has never heard of iahp. A directory rather than a dotfile because it will grow. The `key` and the `path` are both named because they are not interchangeable — routes keyed by one 404 on the other.

**`written_at` IS WHEN THE CONTENT LAST CHANGED, NEVER WHEN THE SERVER LAST LOOKED.** That is the whole of the no-churn rule: `server_marker` compares the on-disk marker against the one it would write, *excluding the timestamp fields*, and a rescan where the address, the key, the path and the asks all still say what they said writes nothing at all — not the file, not its mtime, not the ledger. Sixty-eight markers rewritten every time an operator presses "rescan" is the litter this design exists to avoid.

**THE EXCLUSION IS WRITTEN FIRST, AND ITS FAILURE STOPS THE MARKER.** `git rev-parse --git-path info/exclude` names the COMMON dir, so one line covers every worktree of the repository; the project's tracked `.gitignore` is never touched and the project is never asked to touch it, because a `.gitignore` line is a change to a file that gets reviewed, committed and shared, and `info/exclude` is per-machine bookkeeping nobody diffs. **A marker that could not be excluded is not written**, because a file that dirties a repository an operator did not ask to have dirtied is a defect even when the file is useful — so the order is exclusion → ledger → marker, and no path through the server leaves a marker behind that `git status` would report. The exclusion is re-checked on every rescan rather than assumed, so a hand-deleted line is repaired rather than left to rot.

**THE MARKER'S OWN DIRECTORY IS NOT A SYMLINK OUT OF THE PROJECT.** `.iahp/` being a symlink, `.iahp/` being a plain file, and the exclude file being a symlink are all refusals, each named in the `markers.refused` half of the rescan response. The ledger is created with `O_CREAT|O_EXCL`, so there is no branch that can write through a symlink either.

**REMOVAL WAITS FOR THE ROW TO LEAVE THE REGISTRY, NOT FOR THE DECLARATION TO END.** `rescan` is a union merge: a path removed from `managed` keeps its row as `retained_unreachable`, and a project a scan root merely `discovered` never had a declaration at all. Keying removal to the declaration would therefore leave markers behind for projects nobody declared and would flap on every edit that transiently dropped a line. The row is the only thing whose existence means "iahp manages this project", so that is the moment — and a declared project, which the registry refuses to forget at all, keeps its marker, because the refusal is exactly what makes the marker still true.

**AN UNREACHABLE PROJECT GETS NO MARKER AND LOSES NONE.** There is no working tree to write into, `reachable` is live and never stored, and a volume that sleeps is not a retraction: `retained_unreachable` exists precisely so an offline project stays registered. An existing marker is left exactly where it is.

**THE LEDGER IS CREATED ONCE, AND NEVER TOUCHED AGAIN.** `O_CREAT|O_EXCL` makes that idempotent by construction rather than by a discipline a later edit could break, and it is load-bearing rather than tidy: `server_registry.footprint_newest_ns()` counts the ledger's mtime as a durable registration footprint, so a server that re-touched it on every rescan would move the watermark and resurrect every forgotten project. **If the repository's common dir is not writable the ledger is reported refused and the marker is still written** — a repo with an unwritable `.git` is exactly where the marker is worth most — and the ledger is never deleted with the marker, because an agent may have written blocks into it.

**A MARKER THAT COULD NOT BE WRITTEN NEVER FAILS A RESCAN.** `POST /rescan` answers `200` with a `markers` block naming what was written, what was unchanged, what was unreachable and what was refused, with a reason. The registry is the fact and the marker is the notice; a notice that could not be delivered must not lose the fact.

### What a registered project tells its own agents (E24.3)

The marker is a file; a file nothing reads is a fact nobody acts on. This is what reads it, and
what the read produces.

**THE ENTRY POINT NAMES THE MARKER ONCE, AND NOTHING ELSE REPEATS IT.** One line, inside
`skills/AGENTS.md § What to do now` — *"if `.iahp/marker.json` exists in the project, read it before
planning work"* — because that is the section a session reaches before it has chosen a skill.
`skills/CLAUDE.md`, `skills/CODEX.md`, `skills/OPENCODE.md` and `skills/GROK.md` each begin by requiring `skills/AGENTS.md` be read before the first reply or tool call, and
each says in its own words that they carry only their runtime's deltas, so all four inherit
the line and none of them restates it. Four copies would be a second thing to go stale, and the
marker itself is where the asks change — which is the whole reason the line can stay this
short.

**THE ASKS ARE COMMANDS, NOT PROSE.** `skills/claim/SKILL.md § Act on the marker` carries
`_shared/project_asks.py` and its verbs: `brief` reads the marker and prints the asks, the
other sessions' ledger blocks and the commands; `post` reads the ledger and then posts or
refreshes this session's block; `daemon` writes or merges this project's `daemon.json` and says
whether the server will list it; **`ask`** writes a request for iahp to `restart` or `stop` one
of this project's daemons (see § Servers *An agent asks for a lifecycle action*); `status`
re-asks, and prints every request this project has made **with the receipt the server wrote
back into it**, so an agent can learn what became of its own ask without the server running.
Prose in a skill is a rule an agent may ignore, and the marker is load-bearing — an unenforced
rule something else *relies on* is a different kind of defect from one nobody relies on.

**NO SKILL SHIPS A `daemon.json`, AND NONE SHOULD.** `server_daemons.discover()` finds a skill's
recipe beside its own `SKILL.md` in *this* repository; a placeholder there would put a row on the
operator's Servers screen for a process nobody runs. A project registers through the
managed-project route instead — `daemon.json` at the project root, `command` an argv **list**,
`{port}` replaced with a free port, re-read on every request so writing the file is the whole
registration.

**A MARKER CAN EXIST WHERE A DAEMON CANNOT BE DISCOVERED, AND THE AGENT IS TOLD SO.** Markers are
written for every row in the registry; `server_daemons.discover()` is fed `server.managed`, not
the registry. A project registered only because a scan root happened to contain it therefore
carries a marker whose first ask can never succeed: the agent writes a correct recipe, sees no
row, and concludes iahp is broken. `project_asks.py` closes this from the agent's side rather
than by changing the server — it reads the project's own registry row for its `origin` and, when
the row is not `declared`, says the daemon will stay invisible and names the one line in Setup
that fixes it. (`honest/an-undeclared-project-is-told-the-truth` in
`minion-watch/icebox/tests/test-console-marker-asks.sh` is that sentence, read off the tool's own output.)

**A LINKED WORKTREE HAS NO MARKER OF ITS OWN, AND READS ITS PRIMARY CHECKOUT'S.** The marker is
written at the registered path, and `git rev-parse --git-common-dir` makes every worktree of
that repository the same registry key — so the session the coordination ask exists for is exactly
the one that would find nothing. `project_asks.py` falls back to the primary checkout's marker
and reports where it read it from. It reads; it writes nothing outside the tree the marker
already belongs to, and the project's `git status` is untouched.

**WHAT IS SETTLED, AND BY WHAT.** `minion-watch/icebox/tests/test-console-marker-asks.sh` (rung `server-http`):
`GET /daemons` names the recipe the skill wrote, a separate process reading the marker-named
ledger finds the block, `git status` in the project reports nothing touching `.iahp/`, and four
mutations each turn one named assertion red. **No configured harness rung can run a language
model**, so "a real agent obeys these instructions" is not proven by it and is not claimed; what
it runs is the instruction itself, extracted from the skill's own example rather than retyped.

## Board

Domain head: the three counts (backlog, doing, done), the view control (todos, epics, combined), and "list 1 of 3" with a control to move to the next list. The list on screen is one of backlog, doing, done. The other two counts stay in the head.

A card row, in this order, and the id is never elided:

1. The lane's bar, 3px, carrying the lane's colour.
2. The lane's name, in text — colour is never the only signal.
3. Held mark `@` plus the holder's name, or nothing.
4. Priority badge. A task's badge is its rank, a bare number. An epic part's badge is `P` plus its priority field. Empty badge means the server sent an empty badge.
5. The full id.
6. As much of the title as the row has left.

**EVERY FIELD GETS ITS OWN COLUMN, AND THE TITLE IS THE FLEXIBLE ONE.** Seven fields, seven
grid tracks, and the track that grows is the title's. This was not what the page did: the row
declared six tracks for seven fields, so the title — the only sentence on the row — fell into
an undeclared track that resolved to its min-content width, **3px**, and wrapped one word per
line. Measured against the shipped stylesheet in chromium: the title 3px wide and 459px tall,
the card 501px, at 420, 800, 1024 and 1440px alike. The flexible track had gone to the id one
field earlier, which put the id in 1238px of whitespace directly beside a 3px title, and the
lane name's track was `1ch`, which laid "backlog" out 9px wide where it stayed legible only by
overflowing. **The id is `max-content` and the title is `minmax(0, 1fr)`** — "the id takes
what it needs, the title takes what the row has left", which is the rule this section already
gave and the stylesheet had inverted.

**THE CARD'S SHAPE IS DECIDED BY THE BOX THE CARD IS IN, NOT BY THE WINDOW.** This was the whole
of T-SWEEP-11, and the row was not where it lived: `ConsoleShell` put the detail pane at a fixed
420px and stopped stacking the split at the same 800 the chrome stops, so between 800 and ~1150 the
list leaf was handed `innerWidth - 169 (the nav column and its border) - 420 - 1 (the sash)`. The
title's track is `minmax(0, 1fr)` — the one track with no floor — so it paid for everyone. Measured
against the shipped page, the title's column read **635 / 295 / 219 / 195 / 155 / 95 / 45 / 0** px
at 1440/1100/1024/1000/960/900/850/800, the median card stood 1615px tall and the worst 2703px,
and at 800 the leaf was 211px — too narrow for the stacked row either.

The two halves are therefore separate now, and neither is keyed to the window:

- **The card** is a `@container` on `.ic-domain-body`. Above 680px it takes the seven-track one-line
  row; below it takes the stacked row, where the meta group keeps the first line, the id takes a
  line of its own and the title the line beneath. 680 is measured, not chosen: 3 (lane bar) + 53.6
  (lane) + 8.4 (mark) + 57.8 (holder) + 21.7 (badge) + 48 (six gaps) + 346 (the longest id § Tokens
  requires this board to carry) + 84 (the title's own 6em floor) + 16 (card padding) + 32 (page
  padding). The stacked row is the BASE and the wide row is the enhancement, so a browser that
  cannot parse `@container` draws every card three lines tall and loses nothing, rather than
  drawing the collapsed row at every width.
- **The split** has its own threshold, `ConsoleShell.WIDE_MIN` = 942: 170 (nav + sash) + 420 (the
  pane) + 352 (the narrowest leaf the stacked row can be laid out in). `NARROW_MAX` stays 800,
  because the nav really does fit on one line at 900 and the page reads better for it. Two
  questions, two numbers — the two sharing one number was the defect.

And the id wraps in the stacked row only. It is `nowrap` in the wide row, where a `max-content`
track owes it every pixel; below 680px it is given the whole width of the card and allowed to
wrap, because at 380px the card is 348px wide and a 41-character id is 346px, so the last one was
painted outside its own card. § Tokens is unconditional that an id is never **elided**, and wrapping
is not eliding.

`minion-watch/icebox/console/tests/board-row-columns.mjs` holds all of it: it mounts the product's own `ConsoleShell`
against a stub server, opens the board by clicking the nav item, and measures four cards at twelve
widths chosen to cross the band. It reports the MINIMUM title column over the fleet at every width
rather than sampling cards by position, because the first version sampled the first two and
reported green while a third collapsed to zero. Three red-proofs run inside
`minion-watch/icebox/tests/test-console-board-row-columns.sh` on every commit: `--mutate=implicit-track` restores the
six-track defect, `--mutate=container-blind` restores choosing the shape by the window, and
`--mutate=split-too-early` puts the split's threshold back to 800. A guard that only runs when
somebody remembers is not guarding the layout.

The selected row uses `color.interactive.selected` and a leading mark. Lane colour is a bar at the start of the row and the count in the head, and the lane name is also text.

The detail shows the whole card text, the file and line, the rank or priority, the holder and since, and the lane name. Actions, each live today:

- Move up, move down. For a task this changes rank. The detail then shows the new badge the server returned.
- Set an epic part's priority. Refused on a task, with the server's sentence.
- Edit the card's line.
- Mark complete.
- Delete, after a confirm that names the id.

A refused write stays on the card and shows the server's `REFUSED` sentence. The page re-reads the board. It does not keep the typed value as if it had landed.

There is no gesture that moves a card from one list to another. A card is in doing because something claimed it.

## Home

The dashboard. One card per registered project that is reachable. The card shows the project name and path, then three counts: sessions whose cwd is inside that project, worktrees on that repo, and daemons that project registered. A count of zero is the digit `0`, not a hidden row.

Agents that are not inside a managed project are still drawn, under **agents** when nothing is registered and **also running** when cards are on screen. Each row is the session name and its cwd. That list is `observed` on `GET /sessions`. It is not `sessions`, and it is not permission to inject: send still admits only a session `inventory()` returns for a managed root.

**A COUNT MAY CLAIM THREE THINGS, AND ONLY THREE. (E20.3, 2026-12-13 — this rule was MISSING,
and its absence cost a real defect.)** The page has had three count states all along and this
section described two:

| state | when | why it is not the others |
|---|---|---|
| a number | the answer was fetched | the only state that claims a fact |
| `…` | the fetch has not landed | **"not yet" is not "none"** — a pending count and a zero look identical otherwise |
| absent | the source cannot answer at all (no worktrees route, say) | says nothing rather than claiming a zero |

**Nothing renders a count it has not fetched.** E19.1 found the failure this rule exists to
prevent: a repo with a live agent in a linked worktree rendered **`0 sessions`**, because the page
matched a session to a repo by path prefix and a worktree's path does not start with its repo's.
**The server already knew — the project row carried `checkouts: 2` — so the page was not missing
data, it was choosing a wrong way to count it.** Fixed by moving attribution to the server; and
`E20.2`'s `A2` now asserts it against a real fixture on every commit.

**A count of zero is a claim and must be earned.** It is not the absence of an answer.

Under the counts, the card names up to three sessions and up to three worktrees, each with its full name. The rest is a count, and choosing the card opens that project with the matching domain. Sessions open Sessions. Worktrees open Worktrees. Daemons open Servers filtered to that project.

A strip above the cards lists daemons a skill registered, because those have no project card. The same strip is absent when no skill has registered one.

Unreachable projects sit below the cards, name and path only, with the word "unreachable". They are not dropped.

```
layout: home
direction: vertical
sizing: fill
children:
  - region: library-daemons
    sizing: hug
  - region: cards
    direction: vertical
    sizing: fill
    scroll: vertical
```

## Sessions

**A SESSION IS THE TOP-LEVEL AGENT, AND NOTHING ELSE IS ONE.** A session is the agent
running in its own tmux, identified by that tmux session's name. How many background agents
it orchestrates is not part of the definition: a top-level agent that has fanned out six
subagents is still ONE session, because its subagents are work it is doing, not sessions it
is running. **Every agent working on a project originates from a session** — an agent with
no session of its own is not something this page can list, steer, or count.

The count therefore counts TOP-LEVEL agents only. A session with six subagents behind it
counts once, and `GET /sessions` is the route that answers it.

The noun was `session` until 2026-10-15. `session` still means one other thing in this library —
a git worktree, in `reap`/`pm`/`sync`/`park`/`claim` — and those two meanings never
overlapped in a sentence; splitting them is the point of the change.

List rows: session name, cwd, created. A dead pane inside it is the word "dead" on that pane, from the server's `dead` field.

Detail: each pane's pid, cwd, and whether it is active. Liveness is a separate read and the detail says when it was read. It is not stored.

The primary action is Inject. It sends text, or a prompt, into the selected session, and the detail shows the ledger line the server recorded: who sent it, and that it waited for a turn boundary. With sessions listed, Inject requires one to be selected and uses that session. With no session in the project, Inject asks for a tmux name and which agent, starts that session with its cwd at the project, and then sends.

Rename and terminate stay on the detail. Terminate confirms, names the session, and says a session may hold uncommitted work. A separate Start remains for an empty session the operator wants before any prompt.

An empty list while `managed` is empty says so, and points at setup. An empty list while `managed` has entries says "no session is inside this project" and offers Inject, which is what starts one.

## Servers

A row is one registered daemon. Registration is the recipe, and the row exists while the process is stopped. It shows its id, where it was registered (the skill name, the project name), the port if one has been assigned, the state, the first token of its command, and `recipe changed` when the recipe on disk no longer matches the running process. States are `stopped`, `starting`, `running`, `restarting`, and `exited`. An exited row also shows the exit code. A daemon that has never been started has no port.

The detail shows the command as the recipe writes it, the working directory, **who reloads this daemon** (§ *Two reload modes* below), the watch paths, **the launch it is running and the launch it would run next**, the port, and why it last restarted or exited. Under that, the last lines of its combined stdout and stderr, in monospace. Actions:

- Start, stop, and restart. Each is live once the supervisor exists.
- Open `http://127.0.0.1:<port>` in the browser. Shown only when the state is `running`.
- **Forget**, in its own block immediately under those three and above the output. It is the only destructive verb on the screen, and the only one that confirms.
- **The project's own lifetime**, under the forget block: whether that project's registry row can be forgotten at all, and what the other verb does not do.

The port is the one the server allocated. A restart keeps that port. The row never shows a port the process picked for itself. **Nothing on the detail is an input**: the port, the key and the command are all printed, and the operator is never asked to produce one of them.

#### Forget: the one verb that gives the port back

Forget drops the server's record of a daemon and releases the port it was holding. It is not a fifth spelling of stop: `stop` is about a process and **keeps the assignment on purpose**, so after a stop the row still reads the port it had, and only forget takes it away.

It confirms, in the page rather than in a browser dialog (`confirm()` blocks every later automation event, and this screen is driven by one), and the confirmation **names what it costs** — the port and the record — and **names the refusals it will meet before the operator presses anything**:

- **While the recipe still registers the daemon**, forget is refused. Freeing the port would leave a row that still lists and no longer owns the port. The confirmation names the recipe, says the press will be refused, and says that deleting the recipe leaves the row **here, still holding the port**, until forget is pressed again.
- **While the process is alive**, forget is refused. The record is the only handle this server has on a pid it started, and deleting it orphans a process nothing here can reach again. The confirmation names the pid and says to stop it first.

**The button is never disabled, and that is deliberate.** A control that greyed itself out would be a second copy of the server's rules living in the page, hand-applied per row — the shape that decays, because the moment the server gains or loses a refusal the page is wrong and nothing notices. The page states the situation, the server decides, and the server's own sentence ends up in the status line. **A button that silently does nothing is worse than a button that explains why it cannot.**

#### A daemon whose recipe is gone keeps its row

This is what makes forget reachable at all, and it is a fact about the server rather than about the page. A listed row is by definition a recipe that is still registered, and forget refuses a registered daemon — so a forget control placed on a listed row would be refused on every press, for ever. And the step that refusal names, deleting the recipe, makes discovery stop yielding the key, so the row used to **disappear while still holding its port**; because every recorded port counts as taken, a port nobody can see held itself against every future daemon. The exact leak forget was written to close was unreachable from the only surface that could reach it.

So a record with no discoverable recipe keeps a row, marked as such, with its port and its state still computed from the process table. On that row `start` is unavailable (there is no recipe to run), `restart` is marked unavailable (it is stop-then-start, and there is no start), `stop` still works from the record alone, and `forget` is the one verb that acts.

The Servers domain **re-reads on a timer** rather than only on navigation, which is what it used to do and could not keep doing: the operator now un-registers a daemon by deleting a file, and nothing the page sent tells it that happened. A row still offering `start` for a daemon the server cannot start is the page-and-server-disagree failure arriving one level up.

#### Two forget verbs, two lifetimes

`POST /daemons/<key>/forget` releases a **daemon's** record and the port it holds. `POST /projects/<key>/forget` drops a **project's** registry row, and it is refused outright, for ever, while that row's `origin` is `declared` — only editing `server.managed` can undo that. Since discovery is fed the registry union, a project the server only ever reached by scanning CAN be forgotten, so both branches are real and the operator meets both.

**The detail says which of the two this row's `forget` is, on every project row, and what the other one does not do.** A project whose row cannot be forgotten still has a daemon whose port can be freed, and the failure this whole epic exists to end is a port held against every future daemon: an operator who reads "my project cannot be forgotten" as "my daemon cannot be released" is the one who leaves it held. So the block is rendered on both kinds of row rather than only where there is a refusal to report — a block that only ever renders the refusal teaches the operator that nothing can be, which is the same defect pointing the other way. An absent registry row reads as **not known yet**, never as permission.

**THE TWO LAUNCHES, AND WHY THE DIFFERENCE IS SHOWN RATHER THAN APPLIED.** A recipe is re-read on every request and a running process keeps the argv it was spawned with, so an edit to `daemon.json` changes nothing about the process until something replaces it. The detail therefore prints both launches — the running one from the record, the next one composed from the recipe with this daemon's own port substituted — and, when they differ, says so in one sentence per differing field: `the arguments change: --gen 1 → --gen 2`, `the working directory moves from /a to /b`. Restart applies the pending launch; nothing applies it on its own, because a supervisor that replaces a process the operator did not ask about is the same defect as one that revives a crashing process.

The comparison covers `argv` and `cwd` ONLY — the two fields a process actually holds. `reload` and `watch` are excluded deliberately: the watcher reads them off the fresh recipe on every tick, so they are already in force and reporting one as pending would ask for a restart that would change nothing.

The port field stays `{port}` unsubstituted in the command as written, because that is what the file says; the launches below it are the composed ones.

Registration is a file, not code the server imports. A skill registers by shipping `daemon.json` beside its `SKILL.md`. A project registers by shipping the same file at its root — **at any registered project**, declared in `server.managed` or merely found by a scan root, because discovery is fed `server.managed` **∪** the server's registry (`server_daemons.servable_projects`). That union is why the `.iahp/` marker's first ask can be kept for every project that carries a marker; before it, a scan-discovered project's `daemon.json` was never listed, so the marker promised something the server would not do. The server re-reads those files on rescan. The file is an argv, a watch list, and a reload mode:

```
{
  "daemons": [
    {
      "id": "web",
      "command": ["npm", "run", "dev", "--", "--port", "{port}", "--host", "127.0.0.1"],
      "cwd": ".",
      "watch": ["src", "index.html"],
      "ready": { "path": "/" }
    },
    {
      "id": "api",
      "command": ["npx", "tsx", "watch", "src", "--port", "{port}"],
      "cwd": ".",
      "watch": ["src"],
      "reload": "self"
    }
  ]
}
```

`command` is an argument list. `{port}` in any argument is replaced with the allocated port, and `{watch}` with the declared paths joined by `:`. The process also receives `PORT`, `IAHP_PORT` and `IAHP_RELOAD_MODE`. `cwd` is relative to the skill or project directory. There is no shell string, so a Vite project, a Python module, and a Cargo binary each pass the argv their own runner already accepts.

**TWO RELOAD MODES, AND EXACTLY ONE SUPERVISOR PER PROCESS.** `reload` is `watch` (the default, and what every recipe written before this existed meant) or `self`.

- **`watch`** — iahp polls the mtimes of the declared paths. A change debounces briefly, then restarts, and the detail says which path changed. Directories named `node_modules`, `.git`, `dist`, and `__pycache__` are skipped even when a watch path contains them.
- **`self`** — the daemon watches itself. iahp hands it the paths in the argv (`{watch}`) and in `IAHP_WATCH_PATHS`, sets `IAHP_RELOAD_MODE=self`, and **never stats them**. The watch loop skips the row before it looks at anything, and drops the fingerprint it was holding so that flipping back to `watch` starts from a fresh baseline.

The distinction is not cosmetic. Two supervisors for one process is the same defect the crash rule below argues against, arriving through the reload path instead of the crash path: one file save, two restarts, and a port that flaps between them. A `self` recipe with no `watch` path is refused with a sentence rather than accepted, because it would hand the daemon an empty path list, never poll them, and never come back — with nothing on screen to say so. An unknown `reload` value is refused for the same reason: a recipe written in a mode the server does not implement must not be run in one it does.

The server allocates the lowest free port in the range `harness.agentPortRange` declares in the repo's own `.agents.json` (`4300`–`4399` was hardcoded here once, and an agent reading only the config could not know which ports a registered daemon might bind), on `127.0.0.1` only, and never its own port. The assignment is remembered in the server's local config, keyed by source path plus `id`, and reused after the iahp server itself restarts. The process is started in its own session. Stop and restart send `SIGTERM` to that session, then start again on the same port.

A crash does not restart by itself. The row stays `exited` with the code, and Restart is the operator's control.

The file is only the recipe: how to invoke it, the working directory, what to watch, how it reloads, and how to tell it is ready. Finding it lists the daemon as `stopped` and starts nothing. Start runs that argv with that cwd. Stop ends the process and leaves the recipe in place. The supervisor remembers which ones the operator started, and after the iahp server itself restarts it brings those back and leaves the others stopped.

**AND THE REGISTRATION, NOT THE DECLARATION, IS WHAT KEEPS A PROJECT'S DAEMON SERVABLE.** `server.managed` is a declaration; the registry is a fact about what this server has registered. Clearing the declaration does not unlist the recipe, because the registry row outlives it — the same lifetime `server_marker` gives the `.iahp/` marker, and what Setup's "clear both lists" confirmation already says ("they stay on the board until each one is forgotten"). A daemon is released by the page's own **forget**, which needs its recipe removed first and which is refused while the daemon is still running.

#### An agent asks for a lifecycle action (E25.3)

An agent working in a registered project can ask iahp to act on one of that project's daemons, **knowing nothing but its own working directory**: not the server's port, not the daemon's `<path>::<id>` key, not the route, and holding no credential.

**THE MECHANISM IS A FILE THE SERVER NOTICES.** An agent writes a request into `<project>/.iahp/requests/`, and the server settles it on the loop it already runs (`minion-watch/icebox/server/iahp_server.py § _watch_daemons`, once a second, against the rows it has just computed). **The endpoint was the other defensible shape and the file is the one that needs no address and no secret** — an agent calling `POST /daemons/<key>/stop` would have to read the marker to learn the port and read `GET /daemons` to learn the key, which is the two-step knowledge this part exists to remove; and it would have needed a credential, because a loopback POST that mutates a supervisor is indistinguishable from any other one. The file costs a directory an agent already knows about and a loop that already exists.

**THE REQUEST'S HOME IS INSIDE THE MARKER'S DIRECTORY, FOR THREE REASONS AND ALL THREE ARE COSTS THE OTHER HOMES CHARGE.** The exclusion is already written for the directory, so a request cannot dirty `git status`; an agent already knows the directory, because `skills/AGENTS.md § What to do now` names the marker; and requests share the marker's lifetime, so a project that leaves the registry takes them with it. The project's git common dir — where the ledger lives — was the other candidate and was rejected: it is not the agent's working directory, so an agent would have to derive a path it was never told, and a request nobody can find in its own project is a request nobody writes.

**THE SERVER DECIDES WHICH VERBS AN AGENT-REQUEST MAY CARRY, AND THE SET IS `{restart, stop}`.** One test decides every member: **whose fact does the effect change?** `stop` and `restart` change a fact about the daemon named, and both are undone by an ordinary start from the same recipe, which nobody has lost. **`forget` is out** because the port it releases goes to whatever is allocated *next* — an agent naming its own daemon does not get to decide what a different daemon binds to — and because it deletes the output, which no start brings back. **`start` is out** because it is the one verb that marks a daemon as one the server should bring back after the server itself restarts, and a process enrolled in that lifetime outlives the session that asked for it. **And `restart` is refused on a daemon that is not running**, so it cannot become a back door to `start` through the same allowlist.

**AN ASK FOR A VERB THE AGENT MAY NOT CARRY IS STILL WRITTEN.** `project_asks.py ask` has no client-side allowlist, on purpose: a tool that declined would mean the server never saw the request, and the sentence the agent read would be the tool's manners rather than iahp's rules — with nothing left to test. The refusal is the server's, in its own words, written into the request.

**THE DAEMON IS DERIVED FROM WHERE THE FILE WAS FOUND, NEVER FROM INSIDE IT.** The key is `<the directory the request was read from>::<the id in the file>` — the same composite `_read_recipe_file` builds — and a `project` field in the request is recorded for the reader and ignored for attribution. An agent's reach is therefore its own project **structurally**, rather than by a rule it is asked to respect. Only projects `servable_projects()` returns are read at all, so a request dropped into an unregistered repository is never acted on.

**A REQUEST IS SETTLED EXACTLY ONCE, AND THE RECEIPT IS WRITTEN BEFORE THE VERB RUNS.** The request file *stays* — the operator has to be able to see that a change happened on their behalf — and the server writes a `settled` receipt into it: `acting` **before** the verb, then `done`, `refused` or `failed`. **The presence of `settled` IS the state**, which is why a request cannot re-fire: there is no store to lose and nothing to reset on a server restart, so a request file left behind is a record rather than a timer. A request left `acting` is never retried — re-running a restart nobody can account for is worse than a visible gap.

**A REQUEST THE SERVER CANNOT PARSE IS NEVER WRITTEN TO.** A receipt is a rewrite of a file the agent wrote, so it is only ever written where the file parsed into an object; anything else is reported in `GET /daemons` and left byte-for-byte as the agent wrote it. That is what makes "a bad request leaves nothing behind" literally true — not even an annotation — and it is the same rule `daemon.json` follows about a file it cannot read.

**AT MOST ONE ACT PER DAEMON PER PASS; A REFUSAL DOES NOT CONSUME THE SLOT.** Two asks for one daemon in one tick cannot both be the one the agent meant, and a supervisor acting twice for one ask is the loop the crash rule exists to prevent arriving through a new door. A refusal changed nothing, so it must not hide the next, different ask from the operator.

**A REQUEST RESPECTS A DAEMON WHOSE RECIPE IS GONE.** `restart` is refused — there is nothing to run again and nothing to apply an edit to. `stop` still works, from the record alone, exactly as the page's own stop does; and the row keeps reading as gone, because nothing a stop writes can turn a gone-recipe row back into a registered one.

**THE OPERATOR SEES ALL OF IT.** The Servers screen carries a **requests block below the rows** — below rather than above because the capture showed what above costs: with nine requests on the board every daemon row, which is the reason the screen exists, was pushed off the bottom of the viewport, so an operator who opened Servers to look at a daemon saw a wall of somebody else's asks instead. It still renders when there are **no rows**, which is the case it most has to cover: a request can name a daemon that is not there — an unknown id, a file that does not parse — and those refusals are invisible by construction. Each line carries the project's name, the verb, the daemon, **who asked and why**, and **the server's own outcome sentence** rather than a summary of it. A daemon's own detail carries the same block filtered to that daemon, so reading one daemon never means scanning everybody's requests. The block is shown when there is nothing to show, as a sentence saying so.

**WHAT IS SETTLED, AND BY WHAT.** `minion-watch/icebox/tests/test-console-daemon-request.sh` (rung `console-l0`): the request file written by the agent's own command, read cold; the receipt the server wrote into it, read cold; the process table, the socket table, the daemon's own body, `GET /daemons`, and the server's state file read cold by a second process; and `git status` in the fixture project. Eighteen assertions, four passes, 49s. Three mutations — the verb allowlist widened, the receipt no longer stopping a re-fire, and the daemon attributed from the file's own `project` field — each turn one named assertion red, and the forbidden-verb red-proof is taken at the one moment nothing else would refuse it: the recipe deleted and the process stopped, so forget would have succeeded and given the port back.

*(One sentence that stood here was removed with E25.2: "Until the supervisor route exists, the nav entry is present and the domain body says the server does not run registered daemons yet." The supervisor has existed since E15.16, and the sentence sat three paragraphs below a description of the four verbs it said did not exist. It is not replaced with anything — the domain is live, and the Capability section above is where a domain that is not says so.)*

## Worktrees

Opening the domain runs `POST /reap/<repo>/preview` for the selected project. The list is the server's `rows`, in the order returned. A row shows, in this order: the code as a badge, the branch, the verdict, and the reason — the badge-before-id order § Board states, so a row reads the same way on every screen that has one. A row also listed in `needing_adjudication` carries the word "adjudicate" as text, not only a colour.

The detail shows five fields in full — the preview token, the verdict, the code, the reason, and the repo — with the branch as its heading, plus the raw preview behind a disclosure labelled "the reaper's own output". They are not the row's four: three overlap, the branch becomes a heading, and the token and the repo appear only here. The raw text is monospace and unwrapped. The page does not recompute a verdict from it.

Actions:

- Refresh preview. Live. Replaces the rows and the token.
- Apply. Unavailable. The label reads "The server can apply; this page does not send it yet — the confirmation step is undecided." The control does not send the token. **The server-side apply exists** — `POST /reap/<repo>/apply` deletes exactly what its preview named, refuses a preview the repo has moved under, and cannot touch a quarantine row. What is undecided is the page's affordance: this is the library's only deleting verb, and whether a single click is enough, or it needs a confirm step or a typed confirmation, is a product decision rather than wiring. Until that is answered the control stays drawn and inert, and the label says which of the two is missing.

The token is kept only so a later apply can send the one this preview issued. It is not shown as a thing to copy.

## Apocrypha

List: filenames from `GET /apocrypha/<repo>/files`. Names only. The list does not preview contents.

Detail: the file body and its digest, from the read route. The digest is monospace and full.

Save sends the body and `expect_digest` of the digest currently shown. On `stale_apocrypha` the detail keeps the operator's text in the editor, shows the server's sentence, and offers "load what is on disk", which replaces the editor with a fresh read. It does not write again by itself.

The list is grouped by project. A file's row shows its name and the first heading in the file, so the operator can see what knowledge is there before opening it. The heading is read from the file the server already returns. The page does not build a second index.

A project with no `apocrypha_key` says "`no private material`" and the list is empty.

## Schedule

**THE LIST RIDES THE LIVENESS TICK, AND THE ROW LEARNS THAT IT FIRED (T-SWEEP-15).** The
interval worked underneath and the page never learned: a `* * * * *` schedule fired three
times under a page held open for 165 seconds — three rows in the send log, about forty-five
seconds apart — and this screen read `never` for the whole of it, because the only things
that re-read the list are a navigation and a press, and the operator was doing neither. A row
that says `never` beside a schedule that has demonstrably fired is this page asserting
something false. `ConsoleShell.pollSchedule` therefore runs on the **same ten-second tick as
the health poll**, not on a timer of its own — a second interval would be a second thing to
start, stop and reason about, and the two would drift; `minion-watch/icebox/server/server_schedule.py` asks its
own question every twenty seconds (`DEFAULT_PASS_INTERVAL_S`), so the read is comfortably more
often than the thing it watches. It reads only while the Schedule domain is on screen, it
reads through the same `asBackground` window, and a poll whose answer is unchanged does not
wake a listener (`ConsoleState.loadSchedules` compares a fingerprint of every field the row
draws, `last_result` included, which is the field a fire changes). Measured in chromium: the
row read `never`, the server's answer changed underneath the page, and the row read `fired`
at +9.3s with no reload and no press.

The scheduler is dumb. A row is one schedule: a project, a tmux name, a time, a payload that is either a prompt or keys, and, when the payload is a prompt, an optional login from Connectors. The row shows the project name, the tmux name, the time, which of the two payloads it is, the login's label when one is set, and the last result (`fired`, `started`, `connector expired`, or `never`). `started` means the named tmux was not running and the fire created it before sending. The prompt is shown as text. The server does not interpret it. A manifest of watched items stays in the project that owns the prompt.

The detail edits those fields. Save writes the definition into the target project, and the definition names no path on this machine. The prompt is a text area. The login is a choice from the registry, empty when the fire needs none. Keys still name the tmux session. They do not name a login. The agent to launch is chosen for the case where the tmux is absent.

A fire looks for that tmux name. If the session is running, the server attaches and injects. If it is not, the server starts a session with that name, cwd at the project, and the agent the schedule names, then injects. Nobody is there to pick, so this start is automatic. When the row names a login and that login is `ready`, the session is given that browser session before the prompt is injected. When the named login is expired or unknown, the result is `connector expired` and nothing is sent, and no session is started. The fire does not use the operator's own live browser.

**E20.3 (2026-12-13): this paragraph described an earlier product and was corrected, not the
page.** `E15.3` was superseded on 2026-10-08 to `E15.18` ("a schedule injects, and starts
its named session when it must") and `E15.18` is **DONE** — the route exists, the detail edits and
`save` writes, and the E20.2 suite drives all of it. **The document was the stale side and
would have told every future agent to draw an unavailable box where a working editor belongs.**
The same correction applies to the Servers section's "this server cannot ship a daemon.json"
form, which the page renders as `no skill or managed project ships a daemon.json`.hedules yet. The list is empty rather than filled with an example.

**WHERE THE LOCK FOR A PROJECT-ROOT FILE LIVES — decided 2026-10-20.** The schedule's
definition lives at the **project root**, in `<project>/schedule.json`, and it must: the
definition travels with the project, so a schedule means the same thing to whoever opens that
directory. **But the LOCK that protects a write to it does not travel with it.** A lock is a
concurrency artefact — it exists because two writers can race — and putting one in the
operator's working tree would put a file they never asked for into a directory they version.
That is exactly what the marker work avoided: `.iahp/marker.json` is excluded through
`git rev-parse --git-path info/exclude` so the project's `git status` stays clean.

So the convention is: **the data file may live at the project root when it is a definition the
project should carry; the lock for it lives in the server's runtime directory, keyed by that
project.** `<runtime>/locks/<key>.lock`, one per project, where the runtime directory is
`<git-common-dir>/iahp-server/` — the same place every other server-written shared state
already lives, and inside `.git/` where it is nobody's to commit.

This was a real race, not a hypothetical: two servers serving one repository could each read
the file, change one row, and write it back, and the second write restored the first one's
forgotten schedule. **The window is narrow — a read, a set and a write with no I/O between —
against the registry's 1.5 s scan window, and the two writers are the operator's route and the
twenty-second ticker.** It is still a lost update, and a lost update is a lost update.

## Connectors

The server is the registry of authenticated sessions. A row is one login: platform, a label the operator chose (`work`, `personal`), and state (`ready`, `expired`, `unknown`). A platform may appear on several rows. Two Facebook accounts are two rows. An API account uses the same row.

The detail shows the label, the platform, when the login was last accepted, and which schedules and agents last asked for it. **A secret is written here and never read back.** Establish and replace each take one, masked, at the operator's own hand; nothing afterwards renders, echoes, logs or returns it. It is not in a project file — the registry is machine-local — it is not in any response body, including the one that answers the write, and the call that resolves a secret for use has no route at all. The browser profile is not on the page. An agent does not get a control here. Agents and schedules ask the server for an id. They do not register their own copy, and a prompt does not carry the password.

An empty list says no connector is established.

## Laya

The control panel for laya. **FOUR regions, top to bottom** (E20.3, 2026-12-13 — this section
said three and omitted the fourth, which `E15.22` built and shipped):

1. **activity** — what it is doing
2. **config** — its config
3. **behavior** — what it may do when consulted
4. **locked** — the verbs it may NOT do, each carrying the word `locked`

**Region four is not decoration and its absence from this document was a real gap.** § Capability
defines `locked` as "the server has a route and this page will not use it — not a gap, a
decision", and a locked control must *name* what it would do if it were used. A panel with no
such region tells an operator that laya has no verbs rather than that it has four and holds
three of them. The original three-region text predates `E15.22` and was never revisited.onal behavior.

```
layout: laya
direction: vertical
sizing: fill
scroll: vertical
children:
  - region: activity
    sizing: hug
  - region: config
    sizing: hug
  - region: behavior
  - region: locked        # E15.22; the verbs laya may never take, each named
    sizing: hug
```

Activity names the state: `not configured`, `stopped`, `idle`, or `consulting`. Under that, the last consultation: when, the decision type, the option count, the confidence, the suggestion, and the human or skill that actually decided. The corpus count against 8,000 sits here, and so do the held-out figures the project already recorded (guardrails 0.762, routing 0.659, moderation 0.530). **They are labelled as a recorded measurement, with when** — `recorded 2026-09-30, not measured here`. Without that they sit directly under a state that reads `not configured` and a corpus of `0`, where three decimals read as something this server produced; an L0 judge read them exactly that way and called them "three scores for a model this machine has never run". The figures stay because they bound what laya may claim, which is the reason they are on the screen at all. A consultation whose option count is above the ceiling is marked "outside the measured range" and was not sent to laya.

Config is how the server reaches laya and what it will ask. The fields are the daemon id or the localhost endpoint, the corpus path, the option-count ceiling (starting at 20), and the minimum confidence a suggestion must have before the rest of the console shows it. Save is the same digest-gated write as the other server config, and it lands in the machine-local file. A laya that has never been configured shows the fields empty and the state `not configured`.

Behavior is two choices, `off` and `propose`, plus the decision types propose applies to. `off` is the default. Decisions are still recorded. Laya is not consulted. `propose` attaches a suggestion and a confidence on the ticked types, and a person or a skill still makes the choice. A third control, `decide`, is drawn locked, with the reason "`laya may propose and rank, never decide`" Terminate, reap, and delete are listed under it and locked the same way. Turning behavior to `propose` does not train a model and does not let laya reorder a board on its own.

## Usage

One row per platform the server has a name for: Claude, Grok, Codex, Gemini, and any connector platform

**FIVE columns, not two** (E20.3, 2026-12-13 — this section said *two numbers* and the page has
shipped five since `E15.24`): `sent`, `delivered`, `fires`, `reads`, `reported`. `delivered`
carries a definition on the page (*those whose outcome was delivered*) and this document did
not have it. `fires` reads `no scheduler exists yet`. `reads` is `n/a` per platform — a read is
not attributable to one — and the server-wide total sits on its own line below, because
printing the server-wide figure in each row is what made four rows sum to 256 for a server
that had served 64 (`T-CONSOLE-USAGE-THIRD-WORD`). that has reported a figure. Each row has two numbers, labelled by where they came from.

- Counted here: sends, scheduled fires, and dashboard reads the server itself performed for that platform.
- Reported: a quota or a usage figure a connector returned. Absent when no connector reported one.

The page does not estimate money and does not scrape a platform that has no connector. A zero that was counted is `0`. A figure nobody reported is the word "unreported". **A figure that exists but is not this row's is `n/a`** — dashboard reads are counted server-wide and cannot be split per platform, so the cell says it cannot carry one and the total sits on its own line. These three are the whole vocabulary: a counted nothing, an unreported nothing, and a number that belongs to a different population. Printing the server-wide figure in each row instead was measured once and made a column of four rows sum to 256 for a server that had served 64.

## Components

```
component: project-switcher
role: input
states: [default, open, empty, unreachable-selected]
slots:
  - name: current
    content: text
  - name: rows
    content: component
interactions:
  - trigger: click
    effect: open the list of registry entries
  - trigger: click a row
    effect: that project becomes current, and the open domain re-reads

component: capability-button
role: interactive
states: [live, unavailable, refused, busy]
slots:
  - name: label
    content: text
  - name: reason
    content: text
interactions:
  - trigger: click
    effect: live runs the action; unavailable and refused do nothing and keep their reason visible

component: card-row
role: display
states: [default, selected, held]
slots:
  - name: held
    content: text
  - name: badge
    content: text
  - name: id
    content: text
  - name: title
    content: text
  - name: lane-mark
    content: icon

component: confirm
role: feedback
states: [closed, open]
slots:
  - name: subject
    content: text
  - name: consequence
    content: text
interactions:
  - trigger: click confirm
    effect: the action runs
  - trigger: click cancel
    effect: nothing changes and the status line says "cancelled"

component: digest-editor
role: input
states: [clean, dirty, conflict]
slots:
  - name: body
    content: text
  - name: digest
    content: text
interactions:
  - trigger: click save
    effect: write with the digest on screen
  - trigger: click load what is on disk
    effect: replace the editor from a fresh read
```

## Interactions

```
interaction: select-project
trigger: choose a row in the project switcher
feedback: the top bar shows the new name immediately
result: the open domain discards its list and detail and reads again for that project

interaction: shift-board-list
trigger: the next-list control, or the left and right arrow while the board list is focused
feedback: the head updates "list n of 3" and the lane colour
result: the other list is shown; the selected card is the first card of that list, or none if it is empty

interaction: rescan
trigger: the rescan control
feedback: the control reads "scanning" and ignores a second press
result: the project switcher re-reads; a 409 shows the server's sentence and leaves the old list up

interaction: stale-write
trigger: a board edit or a config save whose digest no longer matches
feedback: the status line shows the server's refusal
result: the page re-reads; the operator's unsent board text is discarded because the board's source is the file, and the operator's unsent config is kept only inside the setup fields until they save again

interaction: pick-projects
trigger: typing a directory in the Setup picker and pressing "find projects in it"
feedback: a box per candidate the server named, with its resolved path and whether it is already registered; a `bad_request` shows the server's sentence at the field and the typed text stays
result: one list of candidates and no write — the read registers nothing, and the picker's directory is never added to the scan roots

interaction: register-ticked
trigger: pressing "add the ticked N projects to managed"
feedback: the managed draft gains N lines marked "not saved yet"; the save region reads dirty; the status line says what was staged and that save sends it
result: a staged selection, and the save — the only press that registers anything — sends it as `managed` and then rescans

interaction: reap-refresh
trigger: opening Worktrees, or Refresh
feedback: the list shows the previous rows until the new preview arrives, then replaces them
result: the token in memory is the new preview's token; Apply stays unavailable
```

## What an implementation can wire today

The server serves this as static files and talks to the routes it already has. The client is
`@tswb/core`, resolved in the browser by an import map and compiled by `tsc`; nothing else is
added — the alternative is a page carrying its own layout engine, which is the cost `@tswb/core`
buys out of (`docs/EPICS.md` § E15.25).

| Region | Live today | Drawn as unavailable |
|---|---|---|
| Setup, health, rescan, project list | config, candidates, health, rescan, projects | — |
| Board, including its edits | the board routes | moving a card between lists, which has no route and must not gain a gesture |
| Home | project list, session list, reap preview, daemon list once each exists | the combined card, until those reads are joined |
| Sessions list, liveness, start, rename, terminate | the session routes | inject, until the send route is attached |
| Servers | — | the whole domain, until a supervisor route exists |
| Worktrees preview | the preview route | apply, until E15.15 lands |
| Apocrypha list, read, save | the apocrypha routes | — |
| Schedule | — | the whole domain; a fire also needs inject |
| Connectors | — | the whole domain |
| Laya | decision list, and the refusal when `decided_by` is laya | the panel's activity, config, and behavior, until a laya config route exists |
| Usage | — | the whole domain |

The page reads `parts` on `/health` at load. A part that is absent marks its domain unavailable even if this table expected it live. Nothing on the top bar draws `parts`; this read is what remains of it, and Usage is the only place the list is drawn.
