#!/usr/bin/env bash
# test-console-board-row-columns — the board row's title still has a column to be read in.
#
# THE GUARD IS `console/tests/board-row-columns.mjs`. Forty assertions across 1440/1024/800/420,
# each one a child's measured column against the text inside it, laid out by a browser from the
# shipped stylesheet and the compiled `renderBoardBody`. It is not a parse of `console.css`:
# `.ic-card` declared SIX tracks while the row builder appended SEVEN children, so the title
# fell into an implicit track of min-content width — 3px — and wrapped one word per line, with
# nothing in the file syntactically wrong. Only a laid-out box has the width.
#
# WHY THIS FILE EXISTS. The driver was run by typing its path. `run-suites.sh` discovers
# `git ls-files -- '*test*.sh'`, so a `.mjs` under `console/tests/` is invisible to it, and
# `console-gates.sh` discovers `_shared/console-*.sh` — neither runner could see it. **A guard
# that runs on demand is a guard that runs when somebody remembers, and the defect it exists to
# catch is a LAYOUT regression that ships as a one-line CSS change nobody opens a browser for.**
# So the fix is the convention `_shared/test-console-ui.sh` already records in its own header:
# "once this file is TRACKED it runs with the rest, and no change to the runner was needed. An
# untracked copy is invisible to that glob, which is the same reason `find` was replaced with
# `git ls-files`: what the runner reads is what it will run."
#
# WHY run-suites AND NOT console-gates.sh. `console-gates.sh` excludes itself from run-suites in
# its own words — "these cost minutes each because each one starts a real server and drives a real
# browser, and the suite's headline target is a wall clock under sixty seconds". This one starts
# an ephemeral `node:http` server on port 0, launches ONE chromium and measures four widths: both
# passes here together run in well under a second. And the ceiling was never "no browser" —
# `_shared/test-console-ui.sh` already carries a fixture fleet, a real server and thirteen browser
# drivers into the fast path. The line is minutes, not engines, and this is on the right side of
# it. `console-gates.sh` is also the runner whose harnesses each take a capture directory; this
# driver captures nothing, because its verdict is forty measured widths and not a frame.
#
# THE RED-PROOF RUNS INSIDE THE SUITE, as in both sibling console suites. `--mutate=implicit-track`
# re-asserts the shipped defect's declarations on the way to the browser and the driver is REQUIRED
# to go red. A suite that only ever runs the green pass is the mechanism this repo has already been
# bitten by twice: it cannot tell "the defect is gone" from "the mutation did not land", and a guard
# that cannot be seen failing is not a guard.
#
# THE RUNG BEING ABSENT IS A RED SUITE HERE, and the two console runners disagree about this on
# purpose. `console-gates.sh` calls exit 3 "not a failure, a missing instrument"; run-suites does
# not, and `_shared/test-console-ui.sh` states why: "It is still a red suite here, because a gate
# that did not run is the one thing run-suites.sh exists to prevent." run-suites' own header agrees
# — "EMPTY IS A REFUSAL, NOT A PASS. A runner that reports green having executed nothing is the
# defect it exists to prevent." The line below says WHICH instrument was absent, so the reader fixes
# the machine rather than chasing a phantom product defect.
#
# usage: _shared/test-console-board-row-columns.sh
# exit:  0 every assertion held and the mutation went red
#        1 an assertion failed, or the mutation did not
#        2 the guard could not run (no driver, stale bundle, rung absent)
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/.." && pwd)"
DRIVER="$REPO/console/tests/board-row-columns.mjs"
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
# that is the reason `_shared/console-dist-current.sh` exists at all. The driver refuses a stale
# bundle too — this is belt and braces, and it is the one place the `file:` dependencies are checked.
bash "$HERE/console-dist-current.sh" "$REPO" test-console-board-row-columns || exit 2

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

drive 'the shipped stylesheet'
CLEAN=$RUN_RC
if [ "$CLEAN" -eq 0 ]; then
  ok "every child's column fits its own text at 1440/1024/800/420 — $RUN_TALLY"
elif [ "$CLEAN" -eq 3 ]; then
  bad "the console-l0 pixel rung is available" \
    "playwright could not be imported, so zero of the forty assertions ran — that is an absent instrument, not a passed guard"
else
  bad "every child's column fits its own text at 1440/1024/800/420" "${RUN_TALLY:-the driver died before printing a tally}"
fi

drive 'the mutation: the shipped defect, restored' --mutate=implicit-track
MUT=$RUN_RC
if [ "$MUT" -eq 2 ]; then
  # EXIT 2 IS "THE MUTATION DID NOT LAND", never green. A red-proof that quietly proves nothing is
  # worse than no red-proof, because it buys the reader the confidence it never earned.
  bad "the implicit-track mutation turns the guard red" \
    "the mutation could not be applied (exit 2) — the guard proved nothing about the defect"
elif [ "$MUT" -eq 3 ]; then
  bad "the implicit-track mutation turns the guard red" "the rung is absent, so the mutation never ran"
elif [ "$MUT" -eq 0 ]; then
  bad "the implicit-track mutation turns the guard red" \
    "the driver stayed GREEN with six tracks for seven children restored — the measurement cannot see the defect"
else
  ok "the implicit-track mutation turns the guard red — $RUN_TALLY"
fi

printf '\n%d passed, %d failed\n' "$PASSED" "$FAILED"
# THE DRIVER'S "COULD NOT RUN" EXITS BECOME 2 RATHER THAN 1, so a reader can tell a machine with no
# rung from a product with a broken row. Both are red here; they are not the same red.
if [ "$FAILED" -ne 0 ]; then
  if [ "$CLEAN" -ge 2 ] || [ "$MUT" -ge 2 ]; then exit 2; fi
  exit 1
fi
exit 0