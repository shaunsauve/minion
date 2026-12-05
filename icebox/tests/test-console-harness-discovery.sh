#!/usr/bin/env bash
# test-console-harness-discovery — no console harness in this repo is dormant.
#
#   test-console-harness-discovery.sh          (no arguments; there is nothing to configure)
#
# exit:  0 every console harness is either discovered or a helper something calls
#        1 a harness is tracked, never discovered, and called by nothing
#
# WHAT THIS IS FOR. `run-suites.sh` discovers `git ls-files -- '*test*.sh'`. A harness
# whose name does not match that glob is a harness that runs when somebody remembers, and
# a reader of the repository can reasonably believe it is covered. Thirteen console
# harnesses were in exactly that state on 2026-10-20 — `_shared/console-e1517.sh` through
# `_shared/console-e1802.sh` and `_shared/console-fixture.sh` — each one carrying real
# assertions in its own file, none of them run by anything, and each of them naming
# behaviours in prose that no assertion stood behind. They were renamed into the
# discovered set. This file is what stops the next one.
#
# THE RULE, and it is two lines long:
#   - a console harness that is DISCOVERED runs with the suite, and
#   - a console harness that is NOT discovered must be a HELPER, and something that runs
#     must CALL it.
# A file that is neither is dormant: tracked, never run, and its claims unguarded.
#
# WHY "SOMETHING THAT RUNS MUST CALL IT" AND NOT "SOMETHING CALLS IT". A helper called
# only by another dormant helper is still dead code. The caller set is the DISCOVERED
# suites — the ones `run-suites.sh` will actually execute — so the question asked of every
# helper is the only one that matters: does a suite that runs call it?
#
# WHY THE FAMILY IS "ANY TRACKED `*.sh` WHOSE NAME MENTIONS CONSOLE" AND NOT THE OLD
# `_shared/console-*.sh`. The old family was a path prefix, and a path prefix is not a
# rule a later author would guess: the defect was created by naming, and a rule about
# names catches it wherever it is written. A new harness written at the repo root or
# under `console/` is in scope from the day it is added.
#
# THE COUNT IS PRINTED, because a guard that reports only its failures cannot be read by
# someone who wants to know the state rather than the incident.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
cd "$REPO" || exit 2

PASS=0; FAIL=0
ok()  { PASS=$((PASS+1)); printf '  ok    %s\n' "$1"; }
bad() { FAIL=$((FAIL+1)); printf '  FAIL  %s — %s\n' "$1" "$2"; }

# THE DISCOVERED SET, read the way the runner reads it. `run-suites.sh` excludes
# `_shared/test-budget.sh` by name — it is not a suite and is invoked once deliberately —
# and everything under `synced/` — that is a mirror of another checkout, not this one.
# THE TWO LISTS ARE READ ONCE, INTO FILES, AND THE READS ARE CHECKED. A guard that
# re-asks git for the answer inside its own loop is a guard whose verdict depends on how
# many times it asked: a list that came back short once would report a live suite as
# dormant, and a guard that cries wolf is a guard nobody runs. So both lists are written
# ONCE, and a `git ls-files` that fails is a REFUSAL — not an empty list.
LISTDIR="$(mktemp -d "${TMPDIR:-/tmp}/console-discovery.XXXXXX")"
cleanup() { rm -rf "$LISTDIR"; }
trap cleanup EXIT
DISCOVERED_FILE="$LISTDIR/discovered"
FAMILY_FILE="$LISTDIR/family"
if ! git ls-files -- '*test*.sh' | grep -vE '^synced/' | grep -vE '^_shared/test-budget\.sh$' \
    | grep -vE '^minion-watch/tests/(harness-rung|fixture-root|tmux-guard|lib|worktree-reap)\.sh$' \
    | sort > "$DISCOVERED_FILE"; then
  echo "test-console-harness-discovery: git ls-files failed — refusing to report" >&2
  exit 2
fi
if ! git ls-files -- '*console*.sh' | sort > "$FAMILY_FILE"; then
  echo "test-console-harness-discovery: git ls-files failed — refusing to report" >&2
  exit 2
fi
DISCOVERED_COUNT="$(wc -l < "$DISCOVERED_FILE" | tr -d ' ')"
FAMILY_COUNT="$(wc -l < "$FAMILY_FILE" | tr -d ' ')"

printf '== the discovered set ==\n'
[[ "$DISCOVERED_COUNT" -gt 0 ]] \
  && ok "run-suites.sh will run $DISCOVERED_COUNT suite(s) in this checkout" \
  || bad "the discovered set is not empty" "run-suites.sh refuses to report green with nothing to run"

# THE FAMILY. Every tracked shell file whose name mentions `console`, wherever it lives.
printf '== every console harness is discovered, or is a helper something calls ==\n'
DORMANT=0
HELPERS=0
SUITES=0
while IFS= read -r f; do
  [[ -n "$f" ]] || continue
  name="$(basename "$f")"
  # IS IT DISCOVERED? The runner reads the path, so the comparison is on the path.
  if grep -qxF -- "$f" "$DISCOVERED_FILE"; then
    SUITES=$((SUITES+1))
    ok "$f is discovered — it runs with the suite"
    continue
  fi
  # NOT DISCOVERED. Then it must be a helper, and a DISCOVERED suite must CALL it.
  #
  # "CALL IT" AND NOT "MENTION IT". A grep for the file name anywhere in the suite finds
  # the name in a PROSE COMMENT — and this repository's suites discuss their own siblings
  # in exactly that way ("`console-gates.sh` discovers `_shared/console-*.sh`"). A guard
  # that cannot tell a call from a mention will pass a dormant harness the moment
  # somebody writes about it, which is the exact defect it exists to catch. So the line
  # must contain an INVOCATION: `bash`, `source` or `.` in front of the name.
  CALLERS=()
  while IFS= read -r s; do
    [[ -n "$s" ]] || continue
    if grep -qE "(bash|source|\.)[[:space:]]+[^|;]*${name//./\\.}" "$s" 2>/dev/null; then
      CALLERS+=("$s")
    fi
  done < "$DISCOVERED_FILE"
  if [[ "${#CALLERS[@]}" -gt 0 ]]; then
    HELPERS=$((HELPERS+1))
    ok "$f is a helper, called by ${#CALLERS[@]} discovered suite(s) (${CALLERS[0]})"
  else
    DORMANT=$((DORMANT+1))
    bad "$f is DORMANT" "tracked, never discovered, and called by no suite that runs — its claims are unguarded"
  fi
done < "$FAMILY_FILE"

printf '== the count ==\n'
printf '  %s console harness(es): %s discovered, %s helper(s), %s dormant\n' \
  "$FAMILY_COUNT" "$SUITES" "$HELPERS" "$DORMANT"
if [[ "$DORMANT" -eq 0 ]]; then
  ok "no tracked console harness is dormant"
else
  bad "no tracked console harness is dormant" "$DORMANT of them are"
fi

printf '\n  %s passed, %s failed\n' "$PASS" "$FAIL"
[[ "$FAIL" -eq 0 ]]
