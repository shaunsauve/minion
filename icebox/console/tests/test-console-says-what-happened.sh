#!/usr/bin/env bash
# test-console-says-what-happened - the console says what the server already knows.
#
# THE GUARD IS `iahp-desktop/console/tests/console-says-what-happened.mjs`: four assertions about a page
# the server is already answering correctly and the page was discarding. T-SWEEP-13, a
# duplicate task id that reached the row as two ordinary cards; T-SWEEP-14, a status line
# emptied by the page's OWN per-project reads 322ms after it was set; T-SWEEP-15, a Schedule
# list that has to learn a fire happened underneath it; T-SWEEP-18, the same wipe on the
# SECOND screen that walks projects — Apocrypha, a loop over projects each holding a loop
# over files, whose reads can be refused.
#
# WHY THIS FILE EXISTS. `run-suites.sh` discovers `git ls-files -- '*test*.sh'`, so an `.mjs`
# under `iahp-desktop/console/tests/` is invisible to it and a guard that runs when somebody remembers is a
# guard that does not run. The wrapper lives beside the driver it wraps rather than in
# `_shared/` because the driver is the console's own and so is its gate; `claim/` and
# `skills/park/scripts/` already keep their `test-*.sh` in their own tree.
#
# FOUR RED-PROOFS RUN INSIDE THE SUITE, one per assertion group, each reverting a behaviour
# this project has SHIPPED: `--mutate=no-collision` restores the row that computes the
# duplicate notice and throws it away, `--mutate=loop-loud` turns `asBackground` into a
# pass-through so the window marks nothing, and `--mutate=no-schedule-poll` takes the Schedule
# list off the liveness tick. A mutation that cannot be APPLIED exits 2 and fails this suite —
# "the defect is gone" and "my mutation did not land" are different facts and only one is green.
#
# A FOURTH, `apoc-walk-loud`, is deliberately not a global one: it leaves `asBackground`
# alone and takes the window off the ONE walk under test, because T-SWEEP-18 is a claim about
# that walk rather than about the window's mechanism, and `loop-loud` would otherwise be the
# only thing able to prove it. It is also the mutation that shows the window does not swallow
# a refusal: it turns the status-line assertion red while the two panel-refusal assertions
# stay green, which is the whole difference between a walk that is quiet and a walk that says
# nothing.
#
# WHY IT IS CHEAP ENOUGH FOR THE FAST PATH. One `node:http` server on port 0, one chromium,
# one page, one boot, and the whole run is about half a minute — the 10s liveness tick is the
# longest wait in it and it cannot be shortened without shortening the thing under test. It
# starts no fixture fleet, forks no reaper subprocess and captures no frames, so it belongs on
# the same side of the line as `test-console-board-row-columns.sh`.
#
# THE RUNG BEING ABSENT IS A RED SUITE HERE, and for the reason `test-console-ui.sh` states:
# a gate that did not run is the one thing `run-suites.sh` exists to prevent. The line says
# WHICH instrument was absent, so the reader fixes the machine rather than chasing a phantom
# product defect.
#
# usage: _shared/../console/tests/test-console-says-what-happened.sh
# exit:  0 every assertion held and every mutation went red
#        1 an assertion failed, or a mutation did not
#        2 the guard could not run (no driver, stale bundle, mutation would not apply)
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../../.." && pwd)"
DRIVER="$HERE/console-says-what-happened.mjs"
# FROM THE CHECKOUT ROOT. ESM resolves `playwright` by walking UP FROM THE WORKING DIRECTORY,
# and `run-suites.sh` already cds here for exactly this class of reason.
cd "$REPO" || exit 2

PASSED=0; FAILED=0
ok()  { PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"; }
bad() { FAILED=$((FAILED+1)); printf '  FAIL  %s — %s\n' "$1" "$2"; }

[[ -f "$DRIVER" ]] || { echo "test-console-says-what-happened: no guard at $DRIVER" >&2; exit 2; }

# THE BUNDLE IS THE PAGE UNDER TEST, and driving last build's code is how ten harnesses in this
# repo reported green on a change that was never loaded. The driver refuses a stale bundle too;
# this is where the `file:` dependency the page is served FROM is checked as well.
bash "$REPO/iahp-desktop/console/drivers/console-dist-current.sh" "$REPO" test-console-says-what-happened || exit 2

# `RUN_TALLY` is the driver's own "N passed, M failed" line and `RUN_RC` its exit code and
# nothing else: 0 held, 1 an assertion failed, 2 the check could not run, 3 the rung is absent.
drive() {  # drive <label> [args...]
  local label="$1" out; shift
  printf '\n== %s ==\n' "$label"
  out="$(node "$DRIVER" "$@" 2>&1)"; RUN_RC=$?
  printf '%s\n' "$out" | sed 's/^/    /'
  RUN_TALLY="$(printf '%s\n' "$out" | grep -oE '[0-9]+ passed, [0-9]+ failed' | tail -1)"
}

drive 'the shipped bundle'
CLEAN=$RUN_RC
if [ "$CLEAN" -eq 0 ]; then
  ok "every sentence the server already sent is on screen — $RUN_TALLY"
elif [ "$CLEAN" -eq 3 ]; then
  bad "the console-l0 pixel rung is available" \
    "playwright could not be imported, so zero of the assertions ran — that is an absent instrument, not a passed guard"
else
  bad "every sentence the server already sent is on screen" "${RUN_TALLY:-the driver died before printing a tally}"
fi

# THE MUTATIONS ARE A LIST, NOT A LINE, because the count follows the defect count and a second
# defect found later must not be able to arrive without its own red-proof. Each name carries the
# sentence that says what staying green would MEAN.
MUTATIONS=(
  'no-collision:the row computes the duplicate notice and throws it away'
  'loop-loud:the quiet window marks nothing, so every page read clears the line'
  'no-schedule-poll:the Schedule list stops riding the liveness tick'
  'apoc-walk-loud:the apocrypha walk is not a background window, so its reads clear the line'
)

for entry in "${MUTATIONS[@]}"; do
  name="${entry%%:*}"; what="${entry#*:}"
  drive "the mutation: $what" --mutate="$name"
  rc=$RUN_RC
  if [ "$rc" -eq 2 ]; then
    # EXIT 2 IS "THE MUTATION DID NOT LAND", never green.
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
if [ "$FAILED" -ne 0 ]; then
  if [ "$CLEAN" -ge 2 ]; then exit 2; fi
  exit 1
fi
exit 0