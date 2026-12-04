#!/usr/bin/env bash
# test-console-contract — the contract check, and the proof that it can fail.
#
# A guard you cannot demonstrate failing is not a guard. So this suite asserts the real
# client is clean, then reintroduces four defects that actually reached a browser during
# the E15 console drive and asserts the check catches each one — plus a BENIGN change that
# it must not flag, because a check that always failed would pass the other four and prove
# nothing.
#
# The mutants live in console-contract-mutants.py rather than here: their text contains
# backticks and `${`, and passing that through a shell heredoc mangled every one. The
# suite's own "the mutation did not apply" refusal is what caught it.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
CHECK="$HERE/../console/drivers/console-contract.py"
MUTANTS="$HERE/../console/drivers/console-contract-mutants.py"
REAL="$REPO/iahp-desktop/console/src/api.ts"
ROOT="$(mktemp -d "${TMPDIR:-/tmp}/console-contract.XXXXXX")"
PASSED=0; FAILED=0
trap 'rm -rf "$ROOT"' EXIT

ok()  { PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"; }
bad() { FAILED=$((FAILED+1)); printf '  FAIL  %s — %s\n' "$1" "$2"; }

[[ -f "$REAL" ]] || { echo "test-console-contract: no client at $REAL" >&2; exit 2; }

if python3 "$CHECK" >/dev/null 2>&1; then
  ok "the real client's calls all name a declared route"
else
  bad "the real client's calls all name a declared route" "$(python3 "$CHECK" 2>&1 | grep 'NO ROUTE' | head -3)"
fi

MUTANT_LIST="$(python3 "$MUTANTS" "$REAL" "$ROOT")" || {
  # A mutant whose target text has moved is a suite that has stopped testing what it says.
  echo "test-console-contract: could not build the mutants — they no longer match the client" >&2
  echo "$MUTANT_LIST" >&2
  exit 2
}

COUNT=0
while IFS=$'\t' read -r kind name path; do
  [[ -z "$kind" ]] && continue
  COUNT=$((COUNT+1))
  if python3 "$CHECK" --client "$path" >/dev/null 2>&1; then
    verdict="clean"
  else
    verdict="flagged"
  fi
  if [[ "$kind" == "defect" && "$verdict" == "flagged" ]]; then
    ok "caught: $name"
  elif [[ "$kind" == "benign" && "$verdict" == "clean" ]]; then
    ok "and it does NOT flag $name"
  elif [[ "$kind" == "defect" ]]; then
    bad "caught: $name" "the check reported the mutant clean"
  else
    bad "does not flag $name" "the check flagged a change that moves no call"
  fi
done <<< "$MUTANT_LIST"

# EMPTY IS A REFUSAL: a run that built no mutants and reported green would be a red-proof
# that proved nothing.
if [[ "$COUNT" -lt 5 ]]; then
  bad "every mutant was built and run" "only $COUNT of 5"
else
  ok "every mutant was built and run ($COUNT)"
fi

printf '\n%d passed, %d failed\n' "$PASSED" "$FAILED"
[[ "$FAILED" == 0 ]] || exit 1
