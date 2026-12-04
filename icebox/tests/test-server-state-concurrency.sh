#!/usr/bin/env bash
# test-server-state-concurrency — the guard on the server's SHARED state files.
#
# The defect this guards is a lost update, and a lost update is invisible to a suite that
# runs one writer at a time: it needs two writers, at the same time, on the same file.
# So this suite starts SEPARATE PROCESSES — two servers, which is a supported state now
# that the singleton lock is per-PORT — and widens the window between each writer's read
# and its write on purpose, so that the two windows certainly overlap.
#
# The work is in `iahp-desktop/tests/server-state-concurrency.test.py`, which is also runnable on its
# own. This wrapper is here so the guard is found by the same `test-*.sh` glob every other
# server guard is found by, and so the exit-code contract is stated in one place:
#
#     0  pass        1  fail        2  the guard could not run
#
# NO PORT IS BOUND AND NO SERVER IS STARTED. The state files are read and written through
# the modules' own functions in throwaway temp directories, so the operator's live server
# on 4247 is never touched.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PY="${PYTHON_UNDER_TEST:-python3}"

"$PY" "$HERE/server-state-concurrency.test.py"
rc=$?

case "$rc" in
  0) printf 'test-server-state-concurrency: PASS\n' ;;
  2) printf 'test-server-state-concurrency: GUARD COULD NOT RUN\n' >&2 ;;
  *) printf 'test-server-state-concurrency: FAIL\n' >&2 ;;
esac
exit "$rc"
