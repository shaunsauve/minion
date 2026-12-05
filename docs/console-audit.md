# Console audit — function, interface, cohesion

Read-only audit of the console at `console/` against `docs/DESIGN.md`, judged on three axes
separately. Evidence is decoded pixels from the eleven captures plus a driven session against the
live fixture. No product file was modified; this file is the only thing written.

---

## Regime

| | |
|---|---|
| Viewport | 1440 × 900 CSS, `deviceScaleFactor: 2` → frames are 2880 × 1800 |
| Engine | Chromium, headless, via Playwright — the project declares this in `.agents.json: harness` |
| Capture base | `http://127.0.0.1:35046` (per `capture-report.json`) |
| Fixture state at capture | two projects (`alpha`, `beta`) under one scan root, `0` managed projects, `pid 1507`, 15 parts loaded, one board card (`T-alpha`) |
| Drive base | `http://127.0.0.1:36573` — **a different server instance**, holding `scanRoots: []`, `managed: []` |

The capture-era server is gone. The live fixture is the *unconfigured* case, which is a state none
of the eleven frames shows — and it is the state the Shell section of `docs/DESIGN.md` names explicitly, so
driving it was worth more than re-shooting the same frames.

## Population

**Read in full, as decoded pixels: 13 frames** — all eleven domain frames plus both Board states.
`frame-00-shell.png` is byte-identical to `frame-01-home.png` (`md5 f8b708e8…`); it is Home, not a
separate shell state, so the capture's "thirteen files" is twelve states.

**Driven live: 21 additional observations** — all 11 domains unconfigured; all 11 with a real scan
root and managed root written through `PATCH /config` with the digest gate (and restored to
`scanRoots: []`, `managed: []` afterwards); the narrow layout at 820 / 800 / 799 / 780 / 740 / 700 /
660 / 620 / 560 / 480 px.

**Measured fields: 12.** Every empty text field in the console, checked for its placeholder colour
(10 fields) and its left edge.

### Calibration

The colour reader was calibrated against the token table before it was trusted, and it separates
clean from dirty: all seven documented primitives land on their exact hex from decoded pixels —
`#14171C` 78.59% of the frame, `#1C2128` 17.69%, `#262C36`, `#3A4250`, `#F2F4F7`, `#8B95A7`,
`#2CB5C8`. The second control: `#3A4250` on `#14171C` measures **1.77:1** and the list/detail rule
`#2A2A2A` on `#14171C` measures **1.25:1** — the two numbers `docs/DESIGN.md` DESIGN.md § Tokens records. The
instrument reproduces a known measurement, so a mismatch elsewhere is a finding rather than a
rounding artefact.

### What I could not judge

- **Interaction.** No frame shows hover, focus, `:active`, or the `busy` state — the Capability section of DESIGN.md
  fifth state. Nothing here claims anything about a control's feedback.
- **Confirm.** DESIGN's `confirm` component requires a confirm step before Board delete and Sessions
  terminate. No frame has a destructive button pressed.
- **`refused` on a control.** The only refusal in the capture is a domain body (Schedule), not a
  control. The capability contract's central claim — the server's sentence appearing *beside the
  control* — is untested here.
- **The narrow layout's detail pane.** DESIGN.md § Shell says the detail sits under the list below 800px. The
  unconfigured server has no domain with both a list and a selected row, so I confirmed the nav
  reflows and does not overflow, and nothing more.
- **`live` vs drawn.** I did not press Save, Inject, Apply, or rescan in the browser. Function
  findings below rest on reads and on one config write.

---

## Per domain

### Home — `frame-00-shell.png`, `frame-01-home.png`

| axis | verdict |
|---|---|
| Function | **finding (F4)** |
| Interface | **finding (I4)** |
| Cohesion | finding (C1, C5) |

**F4 — a third count state that the design doc does not have, and that has no name.**
`docs/DESIGN.md` DESIGN.md § Home gives the card three counts and one rule: "A count of zero is the digit `0`,
not a hidden row." The page has three states. At first paint the worktrees count is `…`, not `0`.
Driven: after the reap preview has run once, the same pill reads `0 worktrees` and its
`data-pending` attribute is gone. So `…` is a real, transient third state — *not counted yet* — and
it exists only between first paint and the preview landing.

`…` is the universal mark for **a list that continues below**. The one count that is genuinely
unknown is therefore drawn in the one glyph that says the opposite. DESIGN.md § Capability: its rule is that a
state is written on the control; there is no state name for a pending count anywhere in the console,
and DESIGN.md never defines one.

**I4 — and the glyph is a quarter the height of its siblings.**
Pill interior spans y282–345, centre y313.5 (all device px, dpr 2).

| pill | ink extent | height | colour | centre |
|---|---|---|---|---|
| `sessions` `0` | x414–433, y297–328 | 32 px | `#F2F4F7` | y312.5 |
| `worktrees` mark | x618–641, y320–327 | **8 px** | `#8B95A7` | y323.5 |
| `daemons` `0` | x832–851, y297–328 | 32 px | `#F2F4F7` | y312.5 |

The two counts are centred, 32 px, primary text. The third is 8 px, muted, and sits **10 px below
the pill's centre**. The triple reads as two numbers and a shrug, and the shrug is the only element
carrying information.

Otherwise fine: the name/path pair, the reachable/unreachable partition, and the card ordering all
match DESIGN.md § Home.

---

### Setup — `frame-02-setup.png`

| axis | verdict |
|---|---|
| Function | fine |
| Interface | **finding (I3, I9)** |
| Cohesion | finding (C3, C5) |

**Function is fine and driven.** The digest is shown in full in mono; Save is `PATCH /config` gated
on it. I exercised that gate: two writes with a wrong body shape were refused (`400 bad_request`,
and then `400 not a hand-written key`), and the third with the correct digest and only the
hand-editable keys returned `200`. The stale-digest branch (`stale_config`) I did not reach.

**I9 — the first region is a card titled `setup`**, inside a domain whose head already reads
`Setup`. DESIGN.md § Setup's layout block calls that region `explanation`. Two words for one thing, the second
one spelled the way the layout file spells it.

**I3 — the two roots fields do not agree with each other on placeholders.** "Managed, even if a
scan would miss them." is labelled with a placeholder reading `one directory per line` — different
text, correctly. Every other empty field in the console restates its label verbatim (see I3 under
Connectors). So the one field that gets it right is the only one, and it is on this screen.

---

### Board — `frame-03-board-backlog.png`, `frame-03-board-combined.png`

| axis | verdict |
|---|---|
| Function | fine |
| Interface | **finding (I1 — it is the control, and it is correct)** |
| Cohesion | finding (C1, C5) |

**Function fine.** Row order is mark, badge, id, title, per DESIGN.md § Board; the id is whole; the detail
carries file, rank, holder, lane, kind and all five actions. The `set priority` control is drawn
live on a *task*, which DESIGN.md § Board says the server refuses — and DESIGN.md § Capability: the page
renders live until the server has actually refused. Correct as drawn.

**Interface — this screen is the control for I1.** Its five detail fields put their values at
x2197 / 2201 / 2196 / 2196 / 2199 — a **5 px** spread across five rows. That is what a label/value
grid looks like. No other screen in the console matches it.

**Verified by pixels, and I was wrong from the thumbnail:** I read the combined view's row as
carrying the selection band. It does not. `frame-03-board-combined.png` row interior is `#14171C`
with no `>` in the mark gutter, matching its detail's "no card is selected".
`frame-03-board-backlog.png` at the same coordinate is `#3A4250` = `color.interactive.selected`,
spanning x1139–2005 (433 CSS px), with the leading mark present at x384. Selection is correct in
both views.

One observation I could not settle: DESIGN.md § Board requires the lane name as text on the row so colour is
never the only signal, and no row renders a lane word. The fixture has one lane populated, so I can
confirm the text is absent but not what it looks like with three.

---

### Sessions — `frame-04-sessions.png`

| axis | verdict |
|---|---|
| Function | fine — best-evidenced clean pass in the audit |
| Interface | fine |
| Cohesion | finding (C1) |

Both empty cases are implemented exactly as DESIGN.md § Sessions specifies, and I confirmed both by driving
them, because the capture only holds one:

- `managed` empty (`frame-04`): "No managed roots are configured, so no session can be inside one.
  Add one in Setup." — names the condition and points at setup, as required.
- `managed` populated (driven): "no session is inside this project" with `inject — starts a session`
  and a separate `start an empty session`, as required.

I cannot put a pass on the populated state otherwise — no sessions exist in either fixture, so the row,
the `dead` marker, the pane detail, the liveness read, Inject's ledger line, Rename and Terminate
are all **unjudged**. Stating that plainly: Sessions is the domain the captures tell me least about
and the one I am least entitled to call clean.

---

### Servers — `frame-05-servers.png`

| axis | verdict |
|---|---|
| Function | **finding (F3)** |
| Interface | fine |
| Cohesion | finding (C1, C5) |

**F3 — the empty state names the wrong missing thing.** The body reads "no skill or managed project
ships a daemon.json". DESIGN.md § Servers specifies: "Until the supervisor route exists, the nav entry is
present and the domain body says **the server does not run registered daemons yet**."

Both sentences are true here, and they answer different questions. The page's answers *why is the
registry empty*. The doc's answers *can this server run a daemon at all*. An operator who has
correctly shipped a `daemon.json` reads the page as a bug report about their own file; DESIGN's
sentence tells them the server cannot run it either way. Confirmed unchanged on the live fixture
both unconfigured and with a project registered — it is a static sentence.

---

### Worktrees — `frame-06-worktrees.png`

| axis | verdict |
|---|---|
| Function | fine |
| Interface | fine |
| Cohesion | finding (C1) |

The preview runs on open; `apply` is drawn `unavailable` and carries DESIGN's own sentence beside
the control, not only on a status line — DESIGN.md § Capability, which it satisfies. This is the one place `unavailable`
is used correctly, which is what makes C2 a finding rather than taste.

The list is empty here, so the row itself — badge-before-branch, the verdict, the reason, the
`adjudicate` word — is **unjudged**, as are all five detail fields and the raw-preview disclosure.
The prior finding about the Apply reason clipping is fixed: the sentence wraps to two lines at
x476 and ends cleanly.

---

### Apocrypha — `frame-07-apocrypha.png`

| axis | verdict |
|---|---|
| Function | **finding (F5)** |
| Interface | fine |
| Cohesion | finding (C1, C5) |

**F5 — the empty project says the wrong sentence.** The body reads "no private material".
DESIGN.md § Apocrypha specifies: "A project with no `apocrypha_key` says **'this project has no apocrypha
key'** and the list is empty."

The doc's sentence names the missing thing and tells the operator it is a key. The page's names the
folder and leaves the operator looking for files they already wrote. Confirmed live with a project
registered.

Unjudged: a row, the first-heading preview, the digest, and the `stale_apocrypha` path.

---

### Schedule — `frame-08-schedule.png`, plus driven

| axis | verdict |
|---|---|
| Function | **findings (F1, F2)** |
| Interface | **finding (I1, I3)** |
| Cohesion | **findings (C1, C2)** |

This is the domain with the two worst findings, and neither is visible in a single frame.

**F1 — the head prints `unavailable` for a refusal, and the word is a prediction the page does not
own.** In the capture the head reads `Schedule | unavailable` and the body is the server's own
refusal, `/private/…/scan/alpha is not inside a managed root`, in red. I drove it:

| | head slot | body |
|---|---|---|
| captured (project not in a managed root) | `unavailable` | the server's refusal |
| driven (managed root added) | `0` | "no schedule is saved for this project" + a live editor |

The word tracks **data**, not capability. DESIGN.md § Capability: `unavailable` is defined as "The server has no
route for this" and `refused` as "The server answered and declined" — and then forbids exactly this:
"**These are states the page has OBSERVED, not states it predicts.** … marking it refused in advance
means the page writing its own copy of a rule the server owns, and two owners of one rule drift."
The page has written its own copy, and it drifts the moment the operator fixes the thing that caused
it. Restored the fixture to `scanRoots: []` / `managed: []` afterwards.

**F2 — with a project selected, the whole domain is drawn as operable.** The driven capture shows a
five-field editor and a live `save`, no `unavailable` marker anywhere, head reading `0`. DESIGN.md § What an
implementation can wire today: "Schedule | — | **the whole domain**; a fire also needs inject."
DESIGN.md § Schedule: "Until a schedule route exists, the nav entry is present and the body says the server
does not store or fire schedules yet."

The same console contradicts itself two domains away — Usage states "fires: no scheduler exists yet
— E15.18", and the health bar lists E15.18 as loaded. The operator is invited to save a definition
that nothing will ever fire.

**I1 and I3 here too**, on the driven frame: the editor's four text fields start at
**x508, 526, 628, 682** — a 174 px spread — and each placeholder restates its label verbatim
(`tmux name`, `time`, `prompt text, or keys`, `agent to launch if absent`).

The two `<select>` controls in the same form are full-bleed across the card, so the form alternates
between full-width and ragged within one region.

---

### Connectors — `frame-09-connectors.png`

| axis | verdict |
|---|---|
| Function | fine |
| Interface | **findings (I1, I3)** |
| Cohesion | finding (C3, C5) |

The empty sentence is DESIGN's own words, "no connector is established". The secret field is masked
and nothing echoes it. I cannot verify the strong claims in DESIGN.md § Connectors — that no response body
returns the secret, that the resolving call has no route — because no connector exists to
establish. **Unjudged, not clean.**

**I1 — the three fields have three different left edges: x508, 574, 664** (156 px spread).
**I3 — all three labels are restated verbatim as placeholders**, so each field reads its own label
twice: `platform, e.g. facebook` twice, `label, e.g. work` twice, `secret` twice.

---

### Laya — `frame-10-laya.png`

| axis | verdict |
|---|---|
| Function | fine |
| Interface | **findings (I1, I3, I5, I10)** |
| Cohesion | **findings (C1, C3, C4)** |

**Function fine.** The held-out figures carry "recorded 2026-09-30, not measured here", which is the
whole point of their being on the screen and is present. `state: not configured`. The four locked
controls each name their reason. `decide` says "laya may propose and rank, never decide" where DESIGN.md § Laya
gives "laya does not decide." verbatim — same meaning, different sentence (see doc drift).

**I1 — three ragged grids on one screen.**
- `activity`: values start at x510, **590**, 509, 509. `last consultation` sits 81 px right of its
  three siblings.
- `config`: inputs start at x**538, 630, 758, 766** — a 228 px spread over four fields.
- the locked-verb list: `locked` starts at x**543, 579, 513, 536** (66 px spread) and the reason text
  at x**644, 688, 614, 639** (74 px spread), across four rows of one list.

**I5 — two native light-mode checkboxes.** Measured fill `#FFFFFF` (428 px in a 32×32 sample), border
`#767676` (108 px). `#FFFFFF` on `#14171C` is **17.96:1** — brighter than `text.primary` at 16.30:1,
and the brightest object anywhere in the behavior card. Unchecked, a solid white square on a dark
ground reads as pressed. Neither colour is in the token scale.

**I10 — four regions where DESIGN's layout block names three.** `activity`, `config` and `behavior`
are labelled cards; the fourth, holding `decide`/`terminate`/`reap`/`delete`, is a bordered card with
no region label, so the one group whose members are *all* locked is the one group the page does not
name.

---

### Usage — `frame-11-usage.png`

| axis | verdict |
|---|---|
| Function | fine |
| Interface | **findings (I6, I7, I8)** |
| Cohesion | finding (C1) |

**Function is the best in the console.** The three-value vocabulary DESIGN.md § Usage defines — a counted
nothing (`0`), a figure that is not this row's (`n/a`), an unreported figure (`unreported`) — is
implemented exactly, and the server-wide total sits on its own line under a sentence that promises
it before you scroll. DESIGN records that printing the server-wide figure per row once made four
rows sum to 256 for a server that had served 64; that failure is not present. The `E15.25` row
correctly separates `page load 59` from console traffic.

**I6 — the head reads `4 platform(s)`.** The parenthesised-s plural, in the head, in `text.muted`
mono. This is *not* a re-report of the fixed `project(s)` finding — it is a different site that the
same fix did not reach, and the reason it did not is the finding. `iahp-desktop/icebox/console/dist/panels/setup.js:79`
records the fix and exports a shared `count()` helper for it; `console/dist/panels/usage.js:74`
still builds `` `${platforms.length} platform(s)` `` by hand. Three further un-routed sites in the
served bundle: `usage.js:476` (`send(s)`), `setup.js:13` (`root(s)`), `setup.js:17` and `:19`
(`repo(s)`, `checkout(s)`). **The fix was made at the call sites rather than in the rule, so the
next site inherits the defect** — which is why this is worth more than the typo it looks like.

**I7 — the column legend is four loose paragraphs.** The four glosses sit in the same card, in body
text, about 66 px apart, each starting with the column name in plain text and with nothing tying
them to the header row they explain. Separately, the per-part table puts a 70-character sentence
(`by source — the gate discounts traffic that is the server observing itself`) *in the header row*,
beside two bare column names. The legend is what makes `n/a` trustworthy; it is set as prose.

**I8 — `counting since 2026-10-12T20:25:37.157Z`.** Full ISO with milliseconds, no timezone, against
`uptime 115s` in the top bar and `recorded 2026-09-30` on Laya. Three timestamp vocabularies in one
console.

---

## Cohesion

The per-domain verdicts above are the cheap part; most of them are local. These are the findings
that only appear when the eleven screens are read as a sequence — and each of them is invisible on
any single frame.

### C1 — the domain head's second slot has no stable meaning

Measured across all eleven domains, from the captures and from the live drive:

| domain | second slot | kind of fact |
|---|---|---|
| Home | *(empty)* | — |
| Setup | *(empty)* | — |
| Board | `backlog 1  doing 0  done 0` + `list 1 of 3` + view control | three counts and two controls |
| Sessions | `0` | row count |
| Servers | `0` | row count |
| Worktrees | `0` | row count |
| Apocrypha | `0` | row count |
| Schedule | `unavailable` | **a capability claim** |
| Connectors | `0` | row count |
| Laya | `off` | **a control's value**, 400 px above the control that owns it |
| Usage | `4 platform(s)` | row count, spelled wrong |

Six kinds of fact in one slot, and two domains leave it empty. An operator cannot learn it. Five
domains say *how many rows*; one says *a capability is missing*; one says *what a dropdown is set
to*; one says it wrong. The shell sketch calls it "counts / stamp", so a stamp is legitimate — but
Laya's `off` is neither, and Schedule's `unavailable` is a stamp the page has no standing to write
(F1). **This is the slot an operator's eye lands on first, and it is the one slot with no contract.**

### C2 — one word, two meanings, in the one place the design doc makes load-bearing

DESIGN's capability table is the spine of the whole document: `live`, `unavailable`, `refused`,
`locked`, `busy`, each defined, each "written on the control". The console gets this right almost
everywhere — and uses `unavailable` in two incompatible ways.

- **Worktrees → apply**: "The server has no route for this." Correct, and it persists.
- **Schedule → head**: "The server answered and declined," relabelled. It appears when the data
  refuses and disappears when the data changes, driven and measured.

Every other capability marker in the console means one thing. This one leaks, and it leaks in the
slot from C1 that is scanned first. It is also the same family as the already-fixed "refusals
rendering identically to empty states": that fix gave the refusal a distinct *visual* treatment in
the body; the *word* in the head still contradicts it.

### C3 — one control type, two layouts, five domains

This is the one I would act on first. Measured left edge of the value column, device px:

| region | frame | value column starts | spread |
|---|---|---|---|
| Board detail | `frame-03-board-backlog` | 2197 / 2201 / 2196 / 2196 / 2199 | **5 px** ✅ |
| Setup save | `frame-02-setup` | aligned | ✅ |
| Laya activity | `frame-10-laya` | 510 / 590 / 509 / 509 | 81 px |
| Laya config | `frame-10-laya` | 538 / 630 / 758 / 766 | 228 px |
| Laya locked list | `frame-10-laya` | 543 / 579 / 513 / 536 | 66 px |
| Connectors | `frame-09-connectors` | 508 / 574 / 664 | 156 px |
| Schedule editor | driven | 508 / 526 / 628 / 682 | 174 px |

Two regions align. Five do not, and the failure is always the same: the value starts immediately
after the label's natural width rather than at a shared column. Ten distinct starting positions
across the console.

The prior finding "the field columns not being columns" was fixed on the two regions it was found
in — and this is the same defect at the scale of the product. **It is invisible domain by domain**,
because on each screen the labels are all the same kind of string and the raggedness reads as
"labels of different lengths". It only resolves when you lay the seven value columns side by side
and notice that five of them answer to their own label.

### C4 — dim text is the console's main information channel, and three of its greys are undeclared

| role | colour | on canvas | in `docs/DESIGN.md`? |
|---|---|---|---|
| labels, values, count labels | `#8B95A7` `text.muted` | 5.95:1 | yes |
| **every placeholder, 10 fields** | `#757575` | **3.90:1** | **no** |
| **Laya checkbox border** | `#767676` | — | **no** |
| **Laya checkbox fill** | `#FFFFFF` | **17.96:1** | **no** |

**I2, restated as the sequence finding.** A placeholder is the only thing that tells an operator what
an empty field wants. The console renders all ten of them at **3.90:1** — below WCAG 2.2 SC 1.4.3's
4.5:1 for body text — in a grey that appears nowhere in the token table, 2 points below the muted
token it is clearly standing in for. Every other text role in the console matches a documented token
exactly. The one role the table forgot is the one carrying the most instruction.

The checkbox pair is the same failure inverted: the console's brightest object (17.96:1, brighter
than primary text) in a colour that does not exist in its own palette, on a control whose entire job
is to read as *not* set.

### C5 — the console names containers, and names things only when something is selected

Read the eleven frames left to right and the pattern is consistent:

- Six detail panes are headed the literal word **`Detail`** — Board, Sessions, Servers, Worktrees,
  Apocrypha, Connectors — with the subject as a line *below* it. DESIGN.md § Worktrees explicitly makes the
  opposite choice: "the branch as its heading."
- Region cards are headed by their layout-file identifiers: `setup`, `roots`, `save`, `activity`,
  `config`, `behavior`, `establish a login`, `save a schedule`, `per platform`, `per part — the 14-day
  gate reads this`, `what was counted, and over what`. These are DSL block names printed to a person.
- The one place a subject *does* get a heading is Board's detail, and only because a card happens to
  be selected.
- The Home card sets a project name and its path **2 CSS px apart** (name ink ends x499, path begins
  x504), same grey, same monospace — `alpha /private/var/folders/…/alpha` reads as one path with an
  odd first segment.

Every screen introduces its contents by naming the box they are in. DESIGN.md's own vocabulary is
the opposite — it names a branch, an id, a platform, a file — and the page uses that vocabulary only
when the page happens to have one to show.

---

## Where the page contradicts `docs/DESIGN.md`

A design doc that no longer describes the product is itself the defect. These are the places it has
drifted, ordered by how much they cost a reader.

1. **DESIGN.md § What an implementation can wire today — Schedule.** "The whole domain" is to be drawn
   unavailable. It is drawn as a live editor with a working `save` (driven). F2.
2. **DESIGN.md § Capability of a control — Schedule's head.** `unavailable` is defined as a missing route; the
   page uses it for a data refusal, which the Capability section of DESIGN.md forbids outright. F1.
3. **DESIGN.md § Servers / DESIGN.md § Schedule** each prescribe a specific "this server cannot do X yet" sentence.
   The product ships different ones that answer a different question. F3.
4. **DESIGN.md § Apocrypha** prescribes "this project has no apocrypha key". The product says "no private
   material". F5.
5. **DESIGN.md § Home** describes two count states and one rule about `0`. The product has three. F4.
6. **DESIGN.md § Usage** says "Each row has **two** numbers" and enumerates three counted figures. The product
   renders **five** columns, and `delivered` — with a definition, "those whose outcome was
   delivered" — appears nowhere in the document.
7. **DESIGN.md § Laya** gives the held-out figures as `moderation 0.530`; the page renders `0.53`. (DESIGN.md § Laya's
   own argument is that three decimals would read as this server's output, so the precision is not
   incidental.)
8. **DESIGN.md § Laya** gives `decide`'s reason verbatim as "laya does not decide."; the page renders "laya may
   propose and rank, never decide".
9. **DESIGN.md § Laya's** layout block names three regions; the product renders four (I10).
10. **DESIGN.md § Setup** specifies one copy string, for the empty case. The product ships a `setup`-titled card
    and a second sentence for the populated case, which the document does not describe at all.
11. **DESIGN.md § Board** requires the lane name as text on the row, so colour is never the only signal. No
    row renders a lane word. With one lane populated I can confirm the text is absent; I cannot show
    the consequence.

**Not a finding, stated so it is not re-raised:** DESIGN.md § Tokens: the recorded decision on the 1.25:1
list/detail divider reproduces exactly from decoded pixels (`#2A2A2A` on `#14171C` = 1.25:1), as does
its companion figure (1.77:1). I did not reopen it, and nothing above asks to.

---

## Summary

Two **function** findings that a screenshot alone would not have caught — F1, because the label's
meaning only separates when you change the state it depends on, and F2, because the contradiction
is with a table in a document rather than with the screen in front of you. One of them, F1, is the
capability vocabulary failing in the one slot an operator reads first.

One **cohesion** finding that dominates the rest: C3. The console has two layouts for one control,
and only two of seven regions use the good one. C4 is second — the console's most instruction-bearing
text is its only text in an undeclared colour, at 3.90:1.

The function axis is otherwise in good shape. **Sessions is the cleanest domain** on the two states I
could reach, and the domain I could reach least; **Usage** implements the hardest vocabulary in
DESIGN.md correctly. Both deserve the caveat that a populated state was unobservable.