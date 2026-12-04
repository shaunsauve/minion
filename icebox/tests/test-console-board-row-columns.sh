#!/usr/bin/env bash
# test-console-board-row-columns - the board row's title still has a column to be read in,
# at every width, in whatever box the page actually gave it.
#
# THE GUARD IS `iahp-desktop/console/tests/board-row-columns.mjs`. Sixty assertions across TWELVE widths
# (380 through 1440, clustered either side of the 800px chrome breakpoint and either side of
# the width at which the remainder stops holding a row) and FOUR cards, each one a child's
# measured column against the text inside it, laid out by a browser from the shipped
# stylesheet and the compiled `ConsoleShell`. It is not a parse of `console.css`: `.ic-card`
# declared SIX tracks while the row builder appended SEVEN children, so the title fell into an
# implicit track of min-content width (3px) and wrapped one word per line, with nothing in the
# file syntactically wrong. Only a laid-out box has the width.
#
# AND IT MOUNTS THE SHELL, NOT `renderBoardBody` - the second version of this guard, and the
# reason the first one was GREEN over a broken product. It rendered the row into a `<div>`, so
# every card got the FULL viewport width, and T-SWEEP-11 is not in the row at all: it is in
# the split, where a fixed 420px detail pane sits beside a list that stops stacking at 800 and
# a 169px nav column sits beside that. The measured title column was 635 / 295 / 219 / 195 /
# 155 / 95 / 45 / ZERO px at 1440/1100/1024/1000/960/900/850/800, with cards 1615px tall.
# A fixture that never builds the split cannot see any of it. A fixture has to contain the
# thing the defect is in. The driver answers `/health`, `/config`, `/projects` and `/board`
# from a stub, opens the board by CLICKING THE NAV ITEM, and measures the product's own tree.
#
# AND IT MEASURES THE WORST CARD, NOT THE FIRST TWO. The first version sampled cards by
# POSITION and reported green while a third collapsed to zero. Every card is asserted at every
# width now, the per-width verdict is the minimum over the fleet, and the card the detail is
# printed for is whichever one measured worst.
#
# WHY THIS FILE EXISTS. The driver was run by typing its path. `run-suites.sh` discovers
# `git ls-files -- '*test*.sh'`, so a `.mjs` under `iahp-desktop/console/tests/` is invisible to it, and
# `_shared/console-gates.sh` discovered `_shared/console-*.sh` — and that runner was
# itself discovered by nothing, so neither runner could see it. (It is gone as of
# 2026-10-20: the harnesses it drove are `iahp-desktop/tests/test-console-*.sh` now, and
# `run-suites.sh` discovers them.) **A guard
# that runs on demand is a guard that runs when somebody remembers, and the defect it exists to
# catch is a LAYOUT regression that ships as a one-line CSS change nobody opens a browser for.**
# So the fix is the convention `iahp-desktop/tests/test-console-ui.sh` already records in its own header:
# "once this file is TRACKED it runs with the rest, and no change to the runner was needed. An
# untracked copy is invisible to that glob, which is the same reason `find` was replaced with
# `git ls-files`: what the runner reads is what it will run."
#
# WHY THIS IS IN THE FAST PATH, WHICH USED TO BE THE OTHER RUNNER. The console CAPTURE harnesses
# cost minutes each because each one starts a real server and drives a real browser, and the
# suite's headline target is a wall clock under sixty seconds — that is why they used to live in
# `_shared/console-gates.sh`, a runner nothing discovered, and why they are
# `iahp-desktop/tests/test-console-*.sh` in the suite now. This one starts
# an ephemeral `node:http` server on port 0, launches ONE chromium, resizes ONE page through
# twelve widths and measures four cards at each: all four passes together run in a few seconds.
# And the ceiling was never "no browser" — `iahp-desktop/tests/test-console-ui.sh` already carries a fixture
# fleet, a real server and thirteen browser drivers into the fast path. The line is minutes, not
# engines, and this is on the right side of it. The console capture harnesses each take a capture
# directory; this driver captures nothing, because its verdict is measured widths and not a frame.
#
# THREE RED-PROOFS RUN INSIDE THE SUITE, because this surface has now carried THREE defects and
# one of them (the six tracks) was fixed while the other two were still live:
# `--mutate=implicit-track` re-asserts the six-track defect,
# `--mutate=container-blind` re-asserts the card's arrangement being chosen by the WINDOW
# instead of by the box the card is in, and `--mutate=split-too-early` puts the split's
# threshold back to the chrome's 800. Each is REQUIRED to go red. A suite that only ever runs
# the green pass is the mechanism this repo has already been bitten by twice: it cannot tell
# "the defect is gone" from "the mutation did not land", and a guard that cannot be seen failing
# is not a guard. **A mutation that cannot be APPLIED exits 2 and fails the suite** - the first
# version of the driver appended its mutation to a variable the asset server then ignored, and
# `--mutate=implicit-track` reported green on the unmutated page until that was fixed.
#
# THE RUNG BEING ABSENT IS A RED SUITE HERE. The console capture runner used to call exit 3 "not a
# failure, a missing instrument"; run-suites does not, and `iahp-desktop/tests/test-console-ui.sh` states why: "It is still a red suite here, because a gate
# that did not run is the one thing run-suites.sh exists to prevent." run-suites' own header agrees
# — "EMPTY IS A REFUSAL, NOT A PASS. A runner that reports green having executed nothing is the
# defect it exists to prevent." The line below says WHICH instrument was absent, so the reader fixes
# the machine rather than chasing a phantom product defect.
#
# usage: iahp-desktop/tests/test-console-board-row-columns.sh
# exit:  0 every assertion held and the mutation went red
#        1 an assertion failed, or the mutation did not
#        2 the guard could not run (no driver, stale bundle, rung absent)
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
DRIVER="$REPO/iahp-desktop/console/tests/board-row-columns.mjs"
# FROM THE CHECKOUT ROOT. `run-suites.sh` already cds here for exactly this class of reason, and the
# driver's paths are resolved from the module file — but a suite that can be invoked from anywhere
# must not depend on where the caller happened to be.
cd "$REPO" || exit 2

PASSED=0; FAILED=0
ok()  { PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"; }
bad() { FAILED=$((FAILED+1)); printf '  FAIL  %s — %s\n' "$1" "$2"; }

[[ -f "$DRIVER" ]] || { echo "test-console-board-row-columns: no guard at $DRIVER" >&2; exit 2; }

# THE BUNDLE IS THE PAGE UNDER TEST, and driving last build's code is how ten harnesses in this repo
# reported green on a change that was never loaded. One shared guard rather than a line per harness:
# that is the reason `iahp-desktop/console/drivers/console-dist-current.sh` exists at all. The driver refuses a stale
# bundle too — this is belt and braces, and it is the one place the `file:` dependencies are checked.
bash "$HERE/../console/drivers/console-dist-current.sh" "$REPO" test-console-board-row-columns || exit 2

# THE DRIVER'S OWN NUMBERS ARE REPORTED, NOT A VERDICT THIS SUITE FORMED. `RUN_TALLY` is its
# "N passed, M failed" line, so a red run reads with the shape of the failure rather than as a bare
# FAIL. `RUN_RC` is the driver's exit code and nothing else: 0 held, 1 an assertion failed,
# 2 the check could not run, 3 the rung is absent.
drive() {  # drive <label> [args...]
  local label="$1" out; shift
  printf '\n== %s ==\n' "$label"
  out="$(node "$DRIVER" "$@" 2>&1)"; RUN_RC=$?
  printf '%s\n' "$out" | sed 's/^/    /'
  RUN_TALLY="$(printf '%s\n' "$out" | grep -oE '[0-9]+ passed, [0-9]+ failed' | tail -1)"
}

# THE MUTATIONS ARE A LIST, NOT A LINE, because the count follows the defect count and a
# second defect found later must not be able to arrive without its own red-proof. Each name
# carries the sentence that says what staying green would MEAN, because "the mutation turns
# the guard red" on its own is not a claim a reader can check.
MUTATIONS=(
  'implicit-track:six tracks for seven children restored'
  'container-blind:the card arrangement chosen by the window instead of the box'
  'split-too-early:the split threshold back to the chrome 800'
)

drive 'the shipped stylesheet and the shipped shell'
CLEAN=$RUN_RC
if [ "$CLEAN" -eq 0 ]; then
  ok "every child's column fits its own text, on every card at all twelve widths — $RUN_TALLY"
elif [ "$CLEAN" -eq 3 ]; then
  bad "the console-l0 pixel rung is available" \
    "playwright could not be imported, so zero of the assertions ran — that is an absent instrument, not a passed guard"
else
  bad "every child's column fits its own text, on every card at all twelve widths" "${RUN_TALLY:-the driver died before printing a tally}"
fi

for entry in "${MUTATIONS[@]}"; do
  name="${entry%%:*}"
  what="${entry#*:}"
  drive "the mutation: $what" --mutate="$name"
  rc=$RUN_RC
  if [ "$rc" -eq 2 ]; then
    # EXIT 2 IS "THE MUTATION DID NOT LAND", never green. A red-proof that quietly proves
    # nothing is worse than no red-proof, because it buys the reader the confidence it
    # never earned.
    bad "the $name mutation turns the guard red" \
      "the mutation could not be applied (exit 2) — the guard proved nothing about the defect"
  elif [ "$rc" -eq 3 ]; then
    bad "the $name mutation turns the guard red" "the rung is absent, so the mutation never ran"
  elif [ "$rc" -eq 0 ]; then
    bad "the $name mutation turns the guard red" \
      "the driver stayed GREEN with $what restored — the measurement cannot see the defect"
  else
    ok "the $name mutation turns the guard red — $RUN_TALLY"
    MUT=$rc
  fi
done

printf '\n%d passed, %d failed\n' "$PASSED" "$FAILED"
# THE DRIVER'S "COULD NOT RUN" EXITS BECOME 2 RATHER THAN 1, so a reader can tell a machine with no
# rung from a product with a broken row. Both are red here; they are not the same red.
if [ "$FAILED" -ne 0 ]; then
  if [ "$CLEAN" -ge 2 ]; then exit 2; fi
  exit 1
fi
exit 0