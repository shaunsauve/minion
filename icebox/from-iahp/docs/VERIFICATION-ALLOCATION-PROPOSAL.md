# Where a lesson goes — a proposal, not yet adopted

*Written 2026-10-07 from the E15 console drive: 28 commits, six epic parts, five L0
verdicts. Proposed by pm; nothing here is doctrine until the user says so.*

## The concern, stated as one thing rather than twenty

Across this drive, roughly twenty-three defects were found. They look unrelated — a
truncated path, a zombie process, `[object Object]`, a header one column left of its
numbers — and they are not. Sorted by **what made them findable**, they fall into four
classes, and each class is caught by exactly one channel and is invisible to the others:

| Class | Count | Example | Caught by |
|---|---|---|---|
| **A. Contract guessed, not observed** | 7 | the board read `cards`; the route answers `lanes` | a fixture with real state |
| **B. Assertion does not contain its case** | 7 | "the empty start wrote no send row" — the seat was never created | a counterpart check, added by hand |
| **C. Check runs after its subject is destroyed** | 3 | `ps` asked after the drive stopped the daemon | the check failing for the wrong reason |
| **D. Evidence discarded or mis-measured** | 3 | the alignment check measured the grid track, not the glyphs | an independent judge reading pixels |

Plus four product defects the above surfaced: a zombie answering `kill -0`, `/var` vs
`/private/var`, a per-repo ledger never aggregated, `ch` units at two font sizes.

**The root is one sentence.** The harness and the product are written by the same agent
from the same assumptions, so they share blind spots exactly. The harness cannot catch
what the agent did not think to doubt, and the judge cannot catch what is not on screen.

## The tension that makes this a strategy rather than a checklist

Four pulls, all real:

1. **Rigor costs wall clock.** E15.24's proof needs a live Claude REPL — minutes per run
   against a count the counter answers in milliseconds.
2. **Independence costs a round trip.** Every L0 verdict in this drive took 2–5 passes.
3. **Doctrine costs load.** `skills/baseline/SKILL.md` is already 1,487 lines, and its own north
   star is that every token is paid on every invocation.
4. **The same agent writes both halves**, and no amount of discipline fixes that from
   inside.

A strategy has to say which pull wins where, not that all four matter.

## The proposal: allocate each lesson to the cheapest tier that can catch it

**Tier 1 — mechanize.** Runs every time, costs no attention after the first write. This is
where a lesson belongs if a machine can hold it.

- *Contract conformance (kills class A).* The server already validates `PART`/`ROUTES` at
  load. Emit that table, and add a check that every path the client calls matches a
  declared route's method and pattern, and that every key the client reads is present in a
  recorded real response. Six of the seven class-A defects were a wrong path, a wrong verb
  or a missing key — all three are machine-checkable, and none needs a browser.
- *Rendering invariants (kills most of D).* Clipping, elision and head-over-column are
  already asserted in `console-capture.mjs` and `console-usage-drive.mjs` — generalise
  them into one shared module every console drive imports, measured on **glyphs** via
  `Range`, never on the container.
- *Evidence retention.* Done: `run-suites.sh` keeps a failing suite's output. The general
  rule is that any gate which can fail keeps what it saw.

**Tier 2 — structure the harness.** A pattern that makes the mistake unavailable, rather
than a rule to remember mid-task.

- *Phase around the subject's lifetime (kills class C).* A drive that destroys something
  runs in phases, and the shell asks its questions between them. Three defects this drive,
  identical shape; the fix is structural and costs nothing once the shape exists.
- *Every absence needs a presence (kills class B).* An assertion that something is absent
  — no send row, no delete control, no laya row, nothing clipped — is paired, in the same
  run, with a case proving the mechanism can produce the thing. Written by hand twice here
  and it caught two false passes immediately.

**Tier 3 — the independent judge.** Expensive, irreplaceable, and the only channel that
caught `[object Object]` twice, a header offset twice, an unlicensed row, a stale status
line and a control that looked disabled rather than unavailable.

- Keep the L0 verdict as the gate for every page part — already the epic's rule.
- **The instruction that produced most of the findings is "cannot judge is not a pass."**
  Three "cannot judge" verdicts in this drive turned into real defects when the thing was
  finally exercised. It should be in every judge brief verbatim.
- Give the judge the DONE text and the prose, never the implementation. Its value is that
  it does not share the builder's assumptions.

**Tier 0 — doctrine.** Only where a lesson changes a decision an agent makes *before* any
of the above exists, and only with its why. Candidates from this drive: **two**, not
twenty — "a status from a different step is not evidence about this one" (already in
`docs/internal/AGENT_FEEDBACK.md`), and "ask the OS" is not sufficient when you are the
parent, because a zombie answers.

## The allocation rule, which is the actual proposal

> **A lesson goes to the cheapest tier that can catch it, and never to prose if a machine
> can hold it. A tier is only allowed to be slower than the one above it if the one above
> is structurally blind to that class.**

That is why the real REPL is justified and the shim was not: no cheaper tier can render a
platform's non-zero count on the page. And it is why seven contract defects should never
have reached a judge at all — a conformance check would have caught every one before a
browser opened.

## What this predicts, so it can be checked later

If this allocation is right, the next console part should show: **fewer class-A defects
reaching the judge** (the conformance check eats them), **class C extinct** (the phase
pattern makes it unavailable), and **the judge's findings concentrating in class D** —
meaning-level defects about whether the screen says what the prose says, which is the only
thing it is uniquely good at. If the judge keeps finding wrong paths and missing keys,
this proposal is wrong and the tiers are mis-drawn.
