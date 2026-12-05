#!/usr/bin/env bash
# test-console-claim-settlement — WHAT SETTLES EACH CLAIM A CONSOLE SUITE MAKES.
#
# THE RULE THIS CHECK EXISTS TO ENFORCE. A console tells the operator things about the
# world: that a daemon is running, that a project has three sessions, that a port is free.
# Each of those is a CLAIM, and a claim needs a witness that is not the thing making the
# claim. Some claims are settled by an observation from OUTSIDE the console — the server's
# own answer, the server's own state on disk, the machine, a real process. Some rest only
# on the PAGE'S OWN WORD, and a claim the page cannot falsify about itself is the defect
# this check names.
#
# WHY IT IS A CHECK AND NOT A SURVEY. Every console driver declares, AT THE SITE where it
# makes the claim, what settles that claim — the assertion helper takes the settlement
# kind as its first parameter, and a reading driver declares the kind of every reading it
# hands its wrapper. The list is therefore not kept anywhere else: it is read out of the
# suites themselves, so it cannot disagree with them. A hand-maintained list would be a
# second copy of a fact, and a second copy is one that will disagree with the first.
#
# THE POPULATION is every tracked console driver, discovered by `git ls-files` so an
# untracked file is invisible and a new one is picked up without anybody editing a list.
# The console's claims are made in the drivers; the shell wrappers are the rig that drives
# them, and their own assertions are about the rig.
#
# TWO SHAPES, AND BOTH CARRY THE FACT AT THE SITE.
#   AN ASSERTION SUITE asserts: `minion-watch/console/tests/*.mjs` and `minion-watch/console/drivers/console-ui-suite.mjs`.
#       function settle(kind, id, name, settledBy, passed, detail, why) { ... }
#   A READING SUITE drives the page and hands its wrapper what it read:
#   `_shared/console-*-drive.mjs`, each declaring a READING_KINDS map.
#
# THE RED-PROOF IS THE CHECK'S OWN, and it runs on EVERY invocation, because a check that
# has never gone red cannot tell "the defect is gone" from "my instrument is blind". It
# copies the console drivers into a SCRATCH DIRECTORY — the working tree is never edited —
# introduces an assertion whose claim rests on the page's own word, and requires the check
# to NAME that suite and fail. A check that cannot see the defect it exists for is a
# check that has stopped being one.
#
# THE OPERATOR'S OWN SERVER IS FINGERPRINTED BEFORE ANYTHING AND CHECKED AFTERWARDS. 4247
# is in `harness.reservedPorts` and is the one port no fixture may bind; this check binds
# nothing at all, and the fingerprint is the proof of that.
#
# usage: minion-watch/tests/test-console-claim-settlement.sh
# exit:  0 the classification completed and no suite carries an unsettled claim
#        1 a suite carries a claim about the world whose only evidence is the page's word
#        2 the check could not run, could not complete the classification, or its own
#          red-proof would not go red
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
#   observation  the thing that settles the claim. This wrapper's claims are about the
#                rig and about the operator's own server, so `rig` and `server` are the
#                names it uses.
#
# THE DRIVER THIS WRAPPER READS ITS READINGS FROM. This wrapper drives no driver — it
# drives the CHECK — so it declares none, and the check knows a wrapper with no claims
# about readings from the outside the population rather than failing on it.
DRIVER=none
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
CHECK="$HERE/../console/drivers/console-claim-settlement.py"
PY="${PYTHON_UNDER_TEST:-python3}"
cd "$REPO" || exit 2

PASSED=0
FAILED=0
ok()  { PASSED=$((PASSED+1)); if [[ -n "${4:-}" ]]; then printf '  ok    %s/%s  %s — %s\n' "$1" "$2" "$3" "$4"; else printf '  ok    %s/%s  %s\n' "$1" "$2" "$3"; fi; }
bad() { FAILED=$((FAILED+1)); printf '  FAIL  %s/%s  %s — %s\n' "$1" "$2" "$3" "$4"; }

[[ -f "$CHECK" ]] || { echo "test-console-claim-settlement: no checker at $CHECK" >&2; exit 2; }
command -v "$PY" >/dev/null 2>&1 || { echo "test-console-claim-settlement: no python3 — the guard cannot run" >&2; exit 2; }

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
printf 'test-console-claim-settlement: the operator'"'"'s server on 4247 reads %s (pid:started_at)\n' "$OPERATOR_BEFORE"

# --- THE CHECK ITSELF ------------------------------------------------------------
echo
"$PY" "$CHECK" "$REPO"
CLASSIFY_RC=$?
echo

if [[ "$CLASSIFY_RC" -eq 2 ]]; then
  echo "  FAIL  the classification could not be completed — the check could not run" \
       >&2
  exit 2
fi
if [[ "$CLASSIFY_RC" -eq 1 ]]; then
  bad harness rig "no suite carries a claim resting on the page's own word" \
      "the suites are named above — the claim has to be settled out of page, or the console has to stop making it"
else
  ok harness rig "no suite carries a claim resting on the page's own word — every world-claim the console suites make is settled by an observation from outside the console"
fi

# --- THE RED-PROOF: the check has to be able to see the defect it exists for -----
# A COPY of the console drivers, in a scratch directory, with ONE assertion added whose
# claim is about the world and whose only evidence is the page's own word. The working
# tree is never edited — that is the point of the copy, and it is the same discipline the
# daemon suites use when they mutate the server.
echo
echo "  -- the red-proof: a page-only claim introduced into a copy of the drivers --"
SCRATCH="$(mktemp -d "${TMPDIR:-/tmp}/console-claim-settlement.XXXXXX")" || exit 2
cleanup() { rm -rf "$SCRATCH"; }
trap cleanup EXIT INT TERM

mkdir -p "$SCRATCH/minion-watch/console/tests" "$SCRATCH/minion-watch/console/drivers" || exit 2
cp "$REPO"/minion-watch/console/tests/*.mjs "$SCRATCH/console/tests/" 2>/dev/null
cp "$REPO"/minion-watch/console/drivers/console-*.mjs "$SCRATCH/minion-watch/console/drivers/" 2>/dev/null
# THE POPULATION THE COPY IS JUDGED OVER — the same discovery the real check uses, so the
# red-proof judges the same population and not a hand-written one. `console-capture.mjs` and
# `console-capture-manifest.mjs` are capture TOOLS, not suites: the real check's glob does
# not name them, and a copy judged over a wider population would grade a tool's `settle()` —
# which waits for the page — as an assertion helper.
( cd "$SCRATCH" && find minion-watch/console/tests -name '*.mjs'; \
  find minion-watch/console/drivers -name 'console-*-drive.mjs'; \
  find minion-watch/console/drivers -name 'console-ui-suite.mjs' ) | sed "s|^|$SCRATCH/|" | sort > "$SCRATCH/population.txt"
sed "s|^$SCRATCH/||" "$SCRATCH/population.txt" > "$SCRATCH/population-rel.txt"

# THE INJECTION. A driver whose assertion helper is a module-level function, so the
# added call is a real assertion the check can find — and a claim about the world whose
# only evidence is the page's own word, which is the defect class this check names.
cat >> "$SCRATCH/console/tests/board-row-columns.mjs" <<'EOF'

// THE RED-PROOF'S ASSERTION. A claim about the world — the daemon is running — whose only
// evidence is the page's own word. Nothing outside the console can check it.
ok('unsettled', 'red-proof/the-page-alone-settles-it', 'the daemon is running')
EOF

RED_OUT="$("$PY" "$CHECK" "$SCRATCH" --files="$SCRATCH/population-rel.txt" 2>&1)"
RED_RC=$?
if [[ "$RED_RC" -eq 2 ]]; then
  bad harness rig "the red-proof goes red on a page-only claim" \
      "the check could not run against the copy (exit 2) — a red-proof that proves nothing"
elif [[ "$RED_RC" -eq 0 ]]; then
  bad harness rig "the red-proof goes red on a page-only claim" \
      "the check stayed GREEN with the page-only claim in it — this instrument cannot see the defect it exists for"
elif ! printf '%s\n' "$RED_OUT" | grep -q 'minion-watch/console/tests/board-row-columns.mjs'; then
  bad harness rig "the red-proof goes red on a page-only claim" \
      "it went red but did not NAME the suite that carries the page-only claim"
else
  ok harness rig "the red-proof goes red on a page-only claim — the check names the suite that carries it"
  printf '%s\n' "$RED_OUT" | grep -A3 'SUITES THAT CARRY' | sed 's/^/      /'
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
