# E16 working notes — the width arithmetic, which is the whole design constraint

**SUPERSEDED, AND KEPT FOR THE MEASUREMENT.** The three-up layout this file reasons about
was withdrawn by the user on 2026-10-04 — *"no need to show doing and backlog on the same
screen, going right left can shift lists"* — and `columns()`/`lane_need()` went with it
(T-KB-RETIRE-THREE-UP). One list is on screen at a time and it owns the whole width, so
there is no allocation left to get right. What is still live below is the measurement and
the rule it was serving: **no card id is ever cut off**, which is now `label()`'s own
promise. The suite that asserted it over every card at every width,
`kb/test-render.sh`, was deleted along with the curses board (T-KB-TWO-FRONT-ENDS); what
carries the promise now is `kb_core.label()`'s own docstring and the width cases in
`minion-watch/icebox/tests/test-server-board.sh`.

Measured on this repo's real backlog, 2026-10-03:

    longest id overall        27   T-SETUP-HOUSEKEEPER-OVERLAP  (DONE lane)
    longest id in BACKLOG     21   T-REAP-PORCELAIN-COST
    longest id in DOING        -   lane empty
    cards                     67 backlog / 0 doing / 50 done

E16.1 says "No card id is ever cut off; the *text* may be", and also wants three lanes at
80x24. Equal thirds do not satisfy both: at w=80 there are 77 columns of card space, so each
lane gets 25 and a 27-char id does not fit. Elision would satisfy the second and break the
first, and a silently shortened id is the exact defect `kb_board.py`'s docstring records --
`T-DISPATCH-ENUM` read as `T-DISPATCH` is a DIFFERENT task.

So columns are allocated BY DEMAND, not equally: each lane asks for its own widest id plus
its fixed furniture plus a floor of text, and the slack is split. Three-column mode is taken
only when every lane's ask fits; otherwise the board falls back to one named lane. That makes
"no id is ever cut off" true in both modes, and makes a narrow terminal degrade rather than
lie.

Consequence to state rather than hide: the 80x24 three-up view fits on TODAY's data with
little slack. A second 27-char id appearing in BACKLOG would push 80x24 into the single-lane
fallback. That is the degradation the epic asks for, not a regression.
