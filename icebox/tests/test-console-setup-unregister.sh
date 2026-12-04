#!/usr/bin/env bash
# test-console-setup-unregister - an operator can take one directory entry out of Setup, and
# nothing can empty the registration by accident.
#
# THE GUARD IS `iahp-desktop/console/tests/setup-unregister.mjs`: 32 assertions across nine sections, driven
# through a real browser against the SHIPPED panel and the SHIPPED save path — the entry counts
# the server attributes, the accessible names of the remove controls, Tab and Shift+Tab across a
# removal, that a removal stages and sends nothing, that the save carries the digest the page
# read, the stray-press confirmation, a conflict keeping the operator's text, the empty state
# shared with five other screens, and the row at 380px.
#
# WHY THIS FILE EXISTS. The driver was run by typing its path, which means it ran whenever
# somebody remembered. `run-suites.sh` discovers `git ls-files -- '*test*.sh'`, so a `.mjs` under
# `iahp-desktop/console/tests/` is invisible to it; `_shared/console-gates.sh` discovered `_shared/console-*.sh`
# and was itself discovered by nothing — neither runner could see it, and 505 lines of driver,
# two mutation modes and three careful
# non-zero exits gated nothing. **A guard that runs on demand is a guard that runs when somebody
# remembers, and the defect it exists to catch is a CONFIRMATION DIALOG that stops confirming —
# a one-line panel change nobody opens a browser for.** The fix is the convention
# `iahp-desktop/tests/test-console-board-row-columns.sh` already records: once this file is TRACKED it runs
# with the rest, and no change to the runner was needed. An untracked copy is invisible to that
# glob, which is the same reason `find` was replaced with `git ls-files` — what the runner reads
# is what it will run.
#
# WHY THIS IS IN THE FAST PATH, WHICH USED TO BE THE OTHER RUNNER. The console CAPTURE harnesses
# cost minutes each because each one starts a real server and drives a real browser, and the
# suite's headline target is a wall clock under sixty seconds — that is why they used to live in
# `_shared/console-gates.sh`, a runner nothing discovered, and why they are
# `iahp-desktop/tests/test-console-*.sh` in the suite now. This one starts
# an ephemeral `node:http` server on port 0, launches ONE chromium three times, and makes one
# page's worth of gestures — twelve seconds measured, against the sibling's four for twelve
# widths. The ceiling was never "no browser"; `iahp-desktop/tests/test-console-ui.sh` already carries a
# fixture fleet and thirteen browser drivers into the fast path. The line is minutes, not
# engines, and this is on the right side of it.
#
# AND THE TWELVE SECONDS TOOK A MEASUREMENT TO EARN. The driver cost 66s before its two
# `.catch(() => '')` probes were bounded, because `innerText()` waits for the element and
# Playwright's default is thirty seconds: a red-proof whose mutation removed the confirmation
# dialog paid sixty seconds to report what it already knew. "A suite slow enough to skip is a
# gate that is not running" is run-suites' own line, and at 66s this suite was the reason to put
# it back in the on-demand runner. The bound is on WAITING, not on an assertion — every count in
# the output below is the same before and after.
#
# ONE THING IS DIFFERENT FROM ITS SIBLING, and it is stated rather than left for the next reader
# to find. `board-row-columns.mjs` captures no frames; this one writes three PNGs into
# `iahp-desktop/console/dist` for a human to look at. Nothing CONSUMES them — no L0 judge reads this
# directory, and its verdict is the stub's write log and the measured DOM — so it is not a
# capture harness in the console CAPTURE sense and does not need one of those harnesses' capture
# directories. The three images are a by-product of driving a page that renders one, not the
# measurement.
#
# TWO RED-PROOFS RUN INSIDE THE SUITE, because a guard that has never gone red cannot tell "the
# defect is gone" from "the mutation did not land", and this surface has already shipped the
# defect once. `--mutate=stray-wipe` gives the clear button the behaviour the confirm exists to
# prevent — one press, lists emptied — which is what a stray Enter key does.
# `--mutate=save-on-clear` makes the confirm write immediately, the second way into the
# digest-gated write. Each is REQUIRED to go red. **A mutation that cannot be APPLIED exits 2 and
# fails this suite**: a red-proof that quietly proves nothing is worse than none.
#
# AND THE STALE-BUNDLE TRAP IS MEASURED, NOT ASSUMED. Before this wrapper existed, running the
# driver by hand drove a `iahp-desktop/console/dist` that predated the unregister panel entirely — zero of the
# three source markers the driver asserts were in the bundle, and it reported five failures and
# died on a 30s locator timeout. A guard that can be green over last build's code is not a guard,
# which is why `console-dist-current.sh` is called here and not only in the sibling.
#
# THE RUNG BEING ABSENT IS A RED SUITE HERE. The console capture runner used to call exit 3 "not a
# failure, a missing instrument"; run-suites does not, and `iahp-desktop/tests/test-console-ui.sh` states why: "It is
# still a red suite here, because a gate that did not run is the one thing run-suites.sh exists
# to prevent." The line below says WHICH instrument was absent, so the reader fixes the machine
# rather than chasing a phantom product defect.
#
# usage: iahp-desktop/tests/test-console-setup-unregister.sh
# exit:  0 every assertion held and both mutations went red
#        1 an assertion failed, or a mutation did not
#        2 the guard could not run (no driver, stale bundle, dependency gone)
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
DRIVER="$REPO/iahp-desktop/console/tests/setup-unregister.mjs"
# FROM THE CHECKOUT ROOT. `run-suites.sh` already cds here for exactly this class of reason, and
# the driver's paths are resolved from the module file — but a suite that can be invoked from
# anywhere must not depend on where the caller happened to be.
cd "$REPO" || exit 2

PASSED=0; FAILED=0
ok()  { PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"; }
bad() { FAILED=$((FAILED+1)); printf '  FAIL  %s — %s\n' "$1" "$2"; }

[[ -f "$DRIVER" ]] || { echo "test-console-setup-unregister: no guard at $DRIVER" >&2; exit 2; }

# THE BUNDLE IS THE PAGE UNDER TEST, and driving last build's code is how ten harnesses in this
# repo reported green on a change that was never loaded — measurably, in this file's own case.
bash "$HERE/../console/drivers/console-dist-current.sh" "$REPO" test-console-setup-unregister || exit 2

# THE DRIVER'S OWN NUMBERS ARE REPORTED, NOT A VERDICT THIS SUITE FORMED. `RUN_TALLY` is its
# "N passed, M failed" line, so a red run reads with the shape of the failure rather than as a
# bare FAIL. `RUN_RC` is the driver's exit code and nothing else: 0 held, 1 an assertion failed,
# 2 the check could not run, 3 the rung is absent.
drive() {  # drive <label> [args...]
  local label="$1" out; shift
  printf '\n== %s ==\n' "$label"
  out="$(node "$DRIVER" "$@" 2>&1)"; RUN_RC=$?
  printf '%s\n' "$out" | sed 's/^/    /'
  RUN_TALLY="$(printf '%s\n' "$out" | grep -oE '[0-9]+ passed, [0-9]+ failed' | tail -1)"
}

# THE MUTATIONS ARE A LIST, NOT A LINE, because the count follows the defect count and a second
# defect found later must not be able to arrive without its own red-proof. Each name carries the
# sentence that says what staying green would MEAN, because "the mutation turns the guard red" on
# its own is not a claim a reader can check.
MUTATIONS=(
  'stray-wipe:one press on the clear button empties both lists, which is what the confirm exists to prevent'
  'save-on-clear:the confirmation writes immediately, the second way into the digest-gated save'
)

drive 'the shipped panel and the shipped save path'
CLEAN=$RUN_RC
if [ "$CLEAN" -eq 0 ]; then
  ok "an operator can remove one entry, and nothing can empty the registration by accident — $RUN_TALLY"
elif [ "$CLEAN" -eq 3 ]; then
  bad "the console-l0 pixel rung is available" \
    "playwright could not be imported, so zero of the assertions ran — that is an absent instrument, not a passed guard"
else
  bad "an operator can remove one entry, and nothing can empty the registration by accident" \
      "${RUN_TALLY:-the driver died before printing a tally}"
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
  fi
done

printf '\n%d passed, %d failed\n' "$PASSED" "$FAILED"
# THE DRIVER'S "COULD NOT RUN" EXITS BECOME 2 RATHER THAN 1, so a reader can tell a machine with
# no rung from a product with a broken panel. Both are red here; they are not the same red.
if [ "$FAILED" -ne 0 ]; then
  if [ "$CLEAN" -ge 2 ]; then exit 2; fi
  exit 1
fi
exit 0