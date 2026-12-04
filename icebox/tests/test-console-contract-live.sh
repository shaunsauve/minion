#!/usr/bin/env bash
# test-console-contract-live — the LIVE half of the contract check: does a running server
# serve every route the modules declare?
#
# WHY THIS EXISTS. `iahp-desktop/console/drivers/console-contract.py` answered ONE direction of the contract:
# does every call the PAGE makes name a route the server has? The other direction decides
# whether the server is working at all — does every route the server DECLARES get
# SERVED? A route can be declared, pass the loader's PART/ROUTES/ERRORS validation, and
# still be unreachable, and the ordinary case of it is a STALE server: one started
# before a module landed serves the old table, and every call that names the new route
# 404s.
#
# WHAT IS SETTLED, AND BY WHAT. The check starts a REAL server process and asks it, over
# HTTP, one question per declared route: "is this path yours?" The answer that matters
# is the DISPATCHER'S — a path no route matches comes back
# {"error": "not_found", "detail": "no route matches GET /path"} — and a handler's own
# 404 says something else entirely, so the two are distinguishable. The route is SERVED
# whenever the answer is not the dispatcher's.
#
# IT MUST BE ABLE TO FAIL, and here is the proof, every run: a server started with a
# routes directory that is missing a module goes RED, and the check NAMES the route it
# cannot serve. A check that cannot go red is a check that cannot say anything.
#
# AND IT MUST REFUSE when it could not run: a port with nothing listening on it is
# exit 2, never green. A check pointed at a dead port would otherwise report a complete
# route table for a server that was never asked.
#
# THE OPERATOR'S SERVER ON 4247 IS NEVER TOUCHED. The port comes from the declared
# harness range (`harness_port`, which skips `harness.reservedPorts`), and the suite
# asserts that the port the check used is not 4247. The operator's own server is not
# this suite's to bind, drive, or stop.
#
# EXIT CODES: 0 pass, 1 fail, 2 the guard could not run. NEVER green when it could not run.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PY="${PYTHON_UNDER_TEST:-python3}"
CHECK="$HERE/../console/drivers/console-contract.py"
ROUTES_SRC="$HERE/../server/server_routes"
FAILED=0; PASSED=0
START_S="$(date +%s)"

# fixture-root.sh: refuse a fixture root that is, or is inside, a real checkout
. "$HERE/fixture-root.sh"
ROOT="$(fixture_mktemp console-contract-live test-console-contract-live)" || exit $?

cleanup() { rm -rf "$ROOT"; }
trap cleanup EXIT
trap 'cleanup; exit 130' INT
trap 'cleanup; exit 143' TERM

assert() {  # assert <label> <expected> <actual>
  if [[ "$2" == "$3" ]]; then PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"
  else FAILED=$((FAILED+1)); printf '  FAIL  %s — expected %s, got %s\n' "$1" "$2" "$3"; fi
}

assert_contains() {  # assert_contains <label> <needle> <haystack>
  if [[ "$3" == *"$2"* ]]; then PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"
  else FAILED=$((FAILED+1)); printf '  FAIL  %s — %s is not in: %s\n' "$1" "$2" "$3"; fi
}

assert_not_contains() {  # assert_not_contains <label> <needle> <haystack>
  if [[ "$3" != *"$2"* ]]; then PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"
  else FAILED=$((FAILED+1)); printf '  FAIL  %s — %s is in: %s\n' "$1" "$2" "$3"; fi
}

[[ -f "$CHECK" ]] || { echo "test-console-contract-live: no $CHECK — the guard cannot run" >&2; exit 2; }
[[ -d "$ROUTES_SRC" ]] || { echo "test-console-contract-live: no $ROUTES_SRC — the guard cannot run" >&2; exit 2; }

# =============================================================================
# THE STATIC HALF STILL WORKS. The live half is an ADDITION; the check that shipped
# before it must not have been broken by it.
# =============================================================================
static_out="$("$PY" "$CHECK" 2>&1)"; static_rc=$?
assert "the client-call check still passes" "0" "$static_rc"
assert_contains "the client-call check still names its population" "client call(s) checked against" "$static_out"

# =============================================================================
# THE LIVE HALF, GREEN: a server started NOW serves every route the modules declare.
# =============================================================================
live_out="$("$PY" "$CHECK" --live 2>&1)"; live_rc=$?
assert "the live check passes against a server it started" "0" "$live_rc"
assert_contains "the live check says how many routes it probed" "declared route(s) probed" "$live_out"
assert_contains "the live check reports every declared route served" "is served by the live server" "$live_out"
assert_contains "the live check compares the live parts with the modules on disk" "PARTS" "$live_out"
assert_contains "the live check checks the parts against the epics" "EPICS" "$live_out"

# THE OPERATOR'S SERVER IS NOT THE ONE THAT WAS ASKED. 4247 is reserved, and
# `harness_port` skips reservedPorts — this asserts the outcome rather than the rule.
LIVE_PORT="$(printf '%s' "$live_out" | "$PY" -c "
import re,sys
m = re.search(r'live server on port (\d+)', sys.stdin.read())
print(m.group(1) if m else 'none')
")"
assert "the live check bound a port, and it is not the operator's 4247" "True" \
  "$([[ "$LIVE_PORT" != "4247" && "$LIVE_PORT" != "none" ]] && echo True || echo False)"

# =============================================================================
# THE RED-PROOF: a server that is MISSING a route goes red, and names the route.
#
# The subset is built HERE, from the real route modules, by removing exactly one. The
# module that was removed is asserted to EXIST first: a red-proof built from a file that
# has been renamed or moved would prove nothing, and would quietly stop being a
# red-proof at all.
# =============================================================================
SUBSET="$ROOT/routes-missing-one"
mkdir -p "$SUBSET"
cp "$ROUTES_SRC/"*.py "$SUBSET/"
if [[ -f "$SUBSET/candidates.py" ]]; then
  PASSED=$((PASSED+1)); printf '  ok    red-proof: the module the subset removes is really there\n'
else
  FAILED=$((FAILED+1)); printf '  FAIL  red-proof: $SUBSET/candidates.py does not exist — the red-proof below would be vacuous\n'
  echo
  echo "  ${PASSED} passed, ${FAILED} failed."
  exit 1
fi
rm "$SUBSET/candidates.py"

red_out="$("$PY" "$CHECK" --live --routes "$SUBSET" 2>&1)"; red_rc=$?
assert "the live check goes RED against a server that is missing a route" "1" "$red_rc"
assert_contains "the red names the route the server cannot serve" "MISSING  GET /candidates" "$red_out"
assert_contains "the red names the part that route belongs to" "part E24.1" "$red_out"
assert_contains "the red says the live parts differ from the modules on disk" "the live server's parts differ" "$red_out"
assert_contains "the red says how many routes were not served" "route(s) not served" "$red_out"

# AND THE OTHER DIRECTION OF THE RED: a server that HAS the route is green for it. The
# subset is missing exactly one module, so exactly one route is missing — a red that
# named more than one would mean the probe is not specific.
assert "exactly ONE route is missing, and it is the one that was removed" "1" \
  "$(printf '%s' "$red_out" | grep -c '^  MISSING')"

# =============================================================================
# IT MUST REFUSE WHEN IT COULD NOT RUN. A port with nothing on it is exit 2 — never
# green. A check pointed at a dead port would otherwise report a complete route table
# for a server that was never asked.
# =============================================================================
DEAD_PORT="$("$PY" -c "
import socket
s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); print(p)
")"
dead_out="$("$PY" "$CHECK" --live --port "$DEAD_PORT" 2>&1)"; dead_rc=$?
assert "the live check REFUSES (exit 2) when no server is answering" "2" "$dead_rc"
assert_contains "the refusal says why" "refusing to report green" "$dead_out"

# A routes directory that does not exist is also a refusal, not a green.
missing_routes="$("$PY" "$CHECK" --live --routes "$ROOT/no-such-routes-dir" 2>&1)"; missing_rc=$?
assert "the live check REFUSES (exit 2) for a routes directory that is not there" "2" "$missing_rc"

ELAPSED=$(( $(date +%s) - START_S ))
echo
echo "  ${PASSED} passed, ${FAILED} failed, ${ELAPSED}s."
[[ "$FAILED" -eq 0 ]] || exit 1
exit 0
