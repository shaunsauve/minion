#!/usr/bin/env bash
# test-schedule-lock-race — the guard on a schedule's DEFINITION FILE.
#
# The defect this guards is a lost update, and a lost update is invisible to a suite
# that runs one writer at a time: it needs two writers, at the same time, on the same
# file. So this suite starts SEPARATE PROCESSES — two servers, which is a supported
# state now that the singleton lock is per-PORT — and widens the window between each
# writer's read and its write on purpose, so that the two windows certainly overlap.
#
# WHAT MAKES THIS FILE DIFFERENT FROM test-server-state-concurrency.sh: the schedule's
# definition lives at the PROJECT ROOT, not in the server's runtime directory, because
# the definition travels with the project (docs/DESIGN.md § Schedule). So its lock does
# NOT live beside it either — it lives in the server's runtime directory, keyed by the
# project — and that placement is asserted here too, because "the lock is somewhere
# sensible" is a claim that a file in the operator's working tree would quietly deny.
#
# The work is in `minion-watch/tests/schedule-lock-race.test.py`, which is also runnable on its
# own. This wrapper is here so the guard is found by the same `test-*.sh` glob every
# other server guard is found by, and so the exit-code contract is stated in one place:
#
#     0  pass        1  fail        2  the guard could not run
#
# NO PORT IS BOUND AND NO SERVER IS STARTED. The file is read and written through the
# module's own functions in throwaway temp directories, so the operator's live server
# on 4247 is never touched.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PY="${PYTHON_UNDER_TEST:-python3}"

"$PY" "$HERE/schedule-lock-race.test.py"
rc=$?

case "$rc" in
  0) printf 'test-schedule-lock-race: PASS\n' ;;
  2) printf 'test-schedule-lock-race: GUARD COULD NOT RUN\n' >&2 ;;
  *) printf 'test-schedule-lock-race: FAIL\n' >&2 ;;
esac
exit "$rc"
