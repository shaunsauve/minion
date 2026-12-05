#!/usr/bin/env bash
# test-console-e233 — E23.3: the five domains' world-claims carry an out-of-page
# observation, and the gate can see it.
#
# WHAT THIS IS FOR. E23.2 built the rule and the gate: a console claim about the world is
# settled by an observation from OUTSIDE the console, and `minion-watch/tests/test-console-claim-settlement.sh`
# names every suite whose claim rests on the page's own word. What E23.2 could not do was
# reach the WRAPPERS — the shell around each driver, where the readings the driver brought
# become claims — because a wrapper makes claims of its own and that dispatch could not
# edit them.
#
# E23.3 brings them in. The wrappers for the five domains that claim about the world —
# sessions, worktrees, board, usage and schedules — now carry the settlement kind AND the
# observation at the site that makes the claim, and the gate judges them.
#
# FOUR THINGS ARE ASSERTED HERE, and the last three are the red-proofs:
#
#   1. The gate runs, and reports ZERO page-only world-claims across the five domains.
#   2. The five wrappers are IN the gate's population — named as judged, and NOT named as
#      outside it. A wrapper that quietly dropped out of the population would still leave
#      the count at zero, so the population itself is asserted, not just the verdict.
#   3. THE RED-PROOF, AND IT IS THE MECHANICAL ONE. A wrapper claim that says `world` and
#      names a READING THE PAGE PRODUCED is UNSETTLED, and the gate reaches that verdict on
#      its own — it does not take the wrapper's word for what settles a claim. Without
#      this, the count going to zero would be worth nothing: a wrapper could relabel a
#      page-only claim as `world` and the gate would have nothing to say.
#   4. A wrapper that declares SOME of its assertions and not others is a wrapper the gate
#      CANNOT CLASSIFY, and the gate exits 2 rather than reporting a clean result it did
#      not earn.
#
# THE WORKING TREE IS NEVER EDITED. Every red-proof runs against a COPY in a scratch
# directory — the same discipline the daemon suites use when they mutate the server.
#
# THE OPERATOR'S OWN SERVER IS FINGERPRINTED BEFORE ANYTHING AND CHECKED AFTERWARDS. 4247
# is in `harness.reservedPorts` and is the one port no fixture may bind; this suite binds
# nothing at all, and the fingerprint is the proof of that.
#
# usage: minion-watch/tests/test-console-e233.sh [out-dir]
# exit:  0 every assertion held · 1 an assertion failed · 2 the guard could not run
#
# THE SETTLEMENT OF EVERY CLAIM THIS WRAPPER MAKES, declared at the site that makes it:
#
#   ok  <kind> <observation> <claim> [detail]
#   bad <kind> <observation> <claim> <detail>
#
#   kind         world      the claim is settled by an observation from OUTSIDE the console
#                render     the claim is about WHAT THE CONSOLE SHOWS
#                unsettled  the claim is about the world and the page is the only evidence
#                harness    the claim is about THIS TEST RIG
#
#   observation  the thing that settles the claim. This wrapper's claims are about the rig
#                and about the operator's own server, so `rig` and `server` are the names
#                it uses.
#
# THE DRIVER THIS WRAPPER READS ITS READINGS FROM. This wrapper drives no driver — it
# drives the CHECK — so it declares none.
DRIVER=none
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
CHECK="$HERE/../console/drivers/console-claim-settlement.py"
PY="${PYTHON_UNDER_TEST:-python3}"

PASSED=0
FAILED=0
ok()  { PASSED=$((PASSED+1)); if [[ -n "${4:-}" ]]; then printf '  ok    %s/%s  %s — %s\n' "$1" "$2" "$3" "$4"; else printf '  ok    %s/%s  %s\n' "$1" "$2" "$3"; fi; }
bad() { FAILED=$((FAILED+1)); printf '  FAIL  %s/%s  %s — %s\n' "$1" "$2" "$3" "$4"; }

[[ -f "$CHECK" ]] || { echo "test-console-e233: no checker at $CHECK" >&2; exit 2; }
command -v "$PY" >/dev/null 2>&1 || { echo "test-console-e233: no python3 — the guard cannot run" >&2; exit 2; }

# --- the operator's own server, fingerprinted BEFORE anything --------------------
# Read with a `harness` header so the server's usage gate records a harness rather than
# an unlabelled caller, and read with no body-changing verb: this is a witness, not an
# action. `none` is a legitimate answer — an operator with no server running must not be
# failed by this suite, and then this suite must not be the thing that started one.
operator_fingerprint() {
  curl -sf -m 2 -H 'X-Iahp-Source: harness' http://127.0.0.1:4247/health 2>/dev/null \
    | "$PY" -c '
import json, sys
try:
    d = json.load(sys.stdin)
except Exception:
    print("none")
    raise SystemExit
print(str(d.get("pid")) + ":" + str(d.get("started_at")))
' 2>/dev/null || echo none
}
OPERATOR_BEFORE="$(operator_fingerprint)"
printf 'test-console-e233: the operator'"'"'s server on 4247 reads %s (pid:started_at)\n' "$OPERATOR_BEFORE"

# THE FIVE DOMAINS E23.3 NAMES, and the wrapper that drives each.
DOMAINS=(
  "sessions:minion-watch/tests/test-console-e1526.sh"
  "worktrees:minion-watch/tests/test-console-e1801.sh"
  "board:minion-watch/tests/test-console-e1527.sh"
  "usage:minion-watch/tests/test-console-e1524.sh"
  "schedule:minion-watch/tests/test-console-e1518.sh"
)

# --- 1 & 2. the gate runs, and the five wrappers are in its population ------------
echo
OUT="$("$PY" "$CHECK" "$REPO" 2>&1)"
RC=$?
if [[ "$RC" -eq 2 ]]; then
  bad harness rig "the classification completed" "the gate could not complete it — see the output above"
elif [[ "$RC" -eq 1 ]]; then
  bad harness rig "no page-only world-claim across the five domains" \
      "the gate named the suites that carry one — see the output above"
else
  ok harness rig "no page-only world-claim across the five domains — every world-claim the console suites and wrappers make is settled by an observation from outside the console"
fi

# THE POPULATION, ASSERTED AND NOT INFERRED. The count alone cannot tell a wrapper that
# was judged from one that dropped out of the population — both leave the count at zero.
OUTSIDE="$(printf '%s\n' "$OUT" | sed -n '/OUTSIDE THE POPULATION/,/^  THE READING SUITES/p')"
for entry in "${DOMAINS[@]}"; do
  domain="${entry%%:*}"
  wrapper="${entry#*:}"
  if ! printf '%s\n' "$OUT" | grep -qF "$wrapper"; then
    bad harness rig "$domain's wrapper is in the gate's population" "$wrapper is not named in the gate's report at all"
  elif printf '%s\n' "$OUTSIDE" | grep -qF "$wrapper"; then
    bad harness rig "$domain's wrapper is in the gate's population" \
        "$wrapper is named OUTSIDE the population — the discipline has not reached it"
  else
    ok harness rig "$domain's wrapper is in the gate's population"
  fi
done

# --- THE RED-PROOFS. A COPY, never the working tree. ------------------------------
echo
echo "  -- the red-proofs: a page-only world-claim in a copy of the wrappers --"

SCRATCH="$(mktemp -d "${TMPDIR:-/tmp}/test-console-e233.XXXXXX")" || exit 2
cleanup() { rm -rf "$SCRATCH"; }
trap cleanup EXIT INT TERM

build_copy() {
  rm -rf "$SCRATCH/console" "$SCRATCH/_shared"
  mkdir -p "$SCRATCH/minion-watch/console/tests" "$SCRATCH/minion-watch/console/drivers" || return 1
  cp "$REPO"/minion-watch/console/tests/*.mjs "$SCRATCH/console/tests/" 2>/dev/null
  cp "$REPO"/minion-watch/console/drivers/console-*.mjs "$SCRATCH/minion-watch/console/drivers/" 2>/dev/null
  cp "$REPO"/minion-watch/tests/test-console-e1526.sh "$SCRATCH/_shared/" 2>/dev/null
  # THE POPULATION THE COPY IS JUDGED OVER — the same discovery the real gate uses, so the
  # red-proof judges the same population and not a hand-written one.
  ( cd "$SCRATCH" && find minion-watch/console/tests -name '*.mjs'; \
    find minion-watch/console/drivers -name 'console-*-drive.mjs'; \
    find minion-watch/console/drivers -name 'console-ui-suite.mjs'; \
    find _shared -name 'test-console-e1526.sh' ) \
    | sed "s|^|$SCRATCH/|" | sort > "$SCRATCH/population.txt"
  sed "s|^$SCRATCH/||" "$SCRATCH/population.txt" > "$SCRATCH/population-rel.txt"
}

# 3. THE MECHANICAL RED-PROOF. The claim says `world`; the observation names a reading
#    the PAGE produced. The gate must reach the verdict on its own.
build_copy || { echo "test-console-e233: could not build the copy" >&2; exit 2; }
cat >> "$SCRATCH/minion-watch/tests/test-console-e1526.sh" <<'EOF'

# THE RED-PROOF'S ASSERTION. A claim about the world — the daemon is running — whose only
# evidence is a reading the PAGE produced. The kind says `world`; the observation names
# the page's own ledger line. The gate must reach the verdict without being told.
ok world upLedger 'the world-claim that rests on the page own reading'
EOF
RED_OUT="$("$PY" "$CHECK" "$SCRATCH" --files="$SCRATCH/population-rel.txt" 2>&1)"
RED_RC=$?
if [[ "$RED_RC" -eq 2 ]]; then
  bad harness rig "a world-claim resting on a page reading goes red" \
      "the gate could not run against the copy (exit 2) — a red-proof that proves nothing"
elif [[ "$RED_RC" -eq 0 ]]; then
  bad harness rig "a world-claim resting on a page reading goes red" \
      "the gate stayed GREEN with a world-claim resting on the page's own reading — this instrument cannot see the defect it exists for"
elif ! printf '%s\n' "$RED_OUT" | grep -q 'test-console-e1526.sh'; then
  bad harness rig "a world-claim resting on a page reading goes red" \
      "it went red but did not NAME the wrapper that carries the page-only world-claim"
else
  ok harness rig "a world-claim resting on a page reading goes red — the gate reaches that verdict on its own, and names the wrapper"
  printf '%s\n' "$RED_OUT" | grep -A3 'SUITES THAT CARRY' | sed 's/^/      /'
fi

# 4. THE CANNOT-CLASSIFY RED-PROOF. A wrapper that declares SOME of its assertions and
#    not others is a wrapper the gate cannot read, and the gate exits 2 rather than
#    reporting a clean result it did not earn.
build_copy || { echo "test-console-e233: could not build the copy" >&2; exit 2; }
cat >> "$SCRATCH/minion-watch/tests/test-console-e1526.sh" <<'EOF'

# THE CANNOT-CLASSIFY RED-PROOF. One assertion that names no kind at all, in a wrapper
# whose other assertions do. The gate must refuse to classify the file rather than report
# a clean result it did not earn.
ok 'an assertion that names no settlement kind'
EOF
MIXED_OUT="$("$PY" "$CHECK" "$SCRATCH" --files="$SCRATCH/population-rel.txt" 2>&1)"
MIXED_RC=$?
if [[ "$MIXED_RC" -eq 2 ]]; then
  ok harness rig "a wrapper whose assertions do not all declare a kind is refused — the gate exits 2 rather than reporting a clean result"
elif [[ "$MIXED_RC" -eq 0 ]]; then
  bad harness rig "a wrapper whose assertions do not all declare a kind is refused" \
      "the gate stayed GREEN over a wrapper it could not classify"
else
  bad harness rig "a wrapper whose assertions do not all declare a kind is refused" \
      "the gate exited $MIXED_RC; it must exit 2 — the refusal is the result"
fi

# --- the operator's own server, checked again ------------------------------------
OPERATOR_AFTER="$(operator_fingerprint)"
if [[ "$OPERATOR_BEFORE" == "$OPERATOR_AFTER" ]]; then
  ok world server "the operator's own server on 4247 is untouched" "pid:started_at $OPERATOR_AFTER before and after"
else
  bad world server "the operator's own server on 4247 is untouched" "it read $OPERATOR_BEFORE before and $OPERATOR_AFTER after"
fi

printf '\n%d passed, %d failed\n' "$PASSED" "$FAILED"
[[ "$FAILED" -ne 0 ]] && exit 1
exit 0
