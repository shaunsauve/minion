#!/usr/bin/env bash
# test-server-routes-connectors — E15.20's connector routes, over real HTTP against a
# REAL server process.
#
# WHY A SUITE AT ALL, stated plainly: `GET /connectors` and `POST /connectors` appeared in
# three browser-test files ONLY as a STUB — `if (url === '/connectors') return json(res,
# {connectors: []})` — so the page's own fetch never reached the server's route. A stub
# answers the browser; the route was never exercised. `GET /connectors/<id>` and
# `POST /connectors/<id>/replace` were not referenced by any test file at all, even though
# the page calls both (minion-watch/console/src/api.ts:548 and :552).
#
# WHAT IS SETTLED, AND BY WHAT. Every claim below is settled by a real HTTP response AND
# by the server's OWN state on disk (the runtime dir it wrote), never by calling
# server_connectors.py in-process:
#
#   GET    /connectors                  the list the operator sees
#   GET    /connectors/<id>             one row, by id
#   POST   /connectors                  establish — mints a NEW id
#   POST   /connectors/<id>/replace     re-authenticate — keeps the id
#
# THE SECRET NEVER CROSSES INTO AN HTTP RESPONSE. That is the module's own central claim
# (server_connectors.py: "there is exactly one place a leak could start, and exactly one
# place to check it"), so it is checked HERE, on the wire: the secret string is searched
# for in every response body this suite receives, and the state file on disk is searched
# for it too — the second because a server that never STORED the secret would pass a
# "the secret did not come back" check while having thrown the login away.
#
# ISOLATED ROUTES DIRECTORY ON PURPOSE, the same reason as
# minion-watch/tests/test-server-routes-decisions.sh: this suite points IAHP_SERVER_ROUTES at a
# fixture directory holding a fresh copy of config.py (for /health, which iahp-server.sh's
# own start() polls) and this part's connectors.py, so a WIP module another session is
# editing cannot fail this suite for a reason that has nothing to do with connectors.
#
# EXIT CODES: 0 pass, 1 fail, 2 the guard could not run (no port, no fixture, a missing
# tool). NEVER green when it could not run.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PY="${PYTHON_UNDER_TEST:-python3}"
SH="$HERE/../server/iahp-server.sh"
# THE PORT IS DECLARED, NOT GUESSED: `harness.agentPortRange` in `.agents.json`, proved free
# before it is returned, and never one of `harness.reservedPorts` — which is where the
# operator's own server (4247) lives. Twenty-three scripts each had their own base and span,
# every one commented "far from 4247", and one of them overflowed past 65535.
# shellcheck source=/dev/null
source "$HERE/harness-rung.sh"
command -v curl >/dev/null 2>&1 || { echo "test-server-routes-connectors: curl is not on PATH — the guard cannot run" >&2; exit 2; }
PORT="$(harness_port)" || { echo "test-server-routes-connectors: no free harness port — the guard cannot run" >&2; exit 2; }
if (( PORT < 1 || PORT > 65535 )); then
  echo "test-server-routes-connectors: computed PORT=$PORT is not a valid port — refusing to start" >&2
  exit 2
fi
# fixture-root.sh: refuse a fixture root that is, or is inside, a real checkout
. "$HERE/fixture-root.sh"
ROOT="$(fixture_mktemp server-routes-connectors test-server-routes-connectors)" || exit $?
FAILED=0; PASSED=0; SERVER_STARTED=0; RED_STARTED=0
# The clock is reported, because a suite slow enough to skip is a gate that is not running.
START_S="$(date +%s)"

export IAHP_SERVER_PORT="$PORT"

cleanup() {
  if [[ "$RED_STARTED" == 1 ]]; then
    IAHP_SERVER_REPO="$RED_ROOT" IAHP_SERVER_PORT="$RED_PORT" "$SH" stop >/dev/null 2>&1 || true
  fi
  if [[ "$SERVER_STARTED" == 1 ]]; then
    IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" "$SH" stop >/dev/null 2>&1 || true
  fi
  rm -rf "$ROOT"
}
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
  else FAILED=$((FAILED+1)); printf '  FAIL  %s — %s LEAKED into: %s\n' "$1" "$2" "$3"; fi
}

jget() { "$PY" -c "import json,sys; d=json.load(sys.stdin); print(d$1)"; }  # jget '["key"]'
api() { curl -s -H 'X-Iahp-Source: harness' "$@"; }

export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

# -- fixtures ---------------------------------------------------------------------------
FIXROOT="$ROOT/fixroot"
ROUTES_FIXTURE="$ROOT/routes"
mkdir -p "$FIXROOT"
git init -q "$FIXROOT"
git -C "$FIXROOT" config user.email t@t
git -C "$FIXROOT" config user.name t
echo seed > "$FIXROOT/f.txt"
git -C "$FIXROOT" add -A
git -C "$FIXROOT" commit -qm init
cat > "$FIXROOT/.agents.json" <<JSON
{"server": {"port": $PORT, "staleAfterSeconds": 3600}, "landing": {"branch": "main", "durable": ["main"]}}
JSON

mkdir -p "$ROUTES_FIXTURE"
cp "$HERE/../server/server_routes/config.py" "$HERE/../server/server_routes/connectors.py" "$ROUTES_FIXTURE/"

export IAHP_SERVER_REPO="$FIXROOT"
export IAHP_SERVER_ROUTES="$ROUTES_FIXTURE"

# The server's own machine-local state — the same directory every other part uses
# (<git-common-dir>/iahp-server/). Read here, never written: the routes write it.
RUNTIME="$FIXROOT/.git/iahp-server"
STATE="$RUNTIME/connectors.json"

# -- start: EMPTY IS A REFUSAL applies to the suite itself --------------------------------
if "$SH" start; then
  SERVER_STARTED=1
else
  echo "test-server-routes-connectors: the server would not start — refusing to report any pass" >&2
  echo "  0 passed, 1 failed."
  exit 1
fi

BASE="http://127.0.0.1:$PORT"

# =============================================================================
# /health — the module was LOADED, not merely present on disk. `parts` is what the
# loader actually imported (E15.13.a), so a module that existed but never registered
# would be missing from this list.
# =============================================================================
health="$(api "$BASE/health")"
assert "GET /health: ok=true" "True" "$(echo "$health" | jget '["ok"]')"
assert "GET /health: parts carries E15.20 (connectors.py actually loaded)" "True" \
  "$(echo "$health" | "$PY" -c "import json,sys; print('E15.20' in json.load(sys.stdin)['parts'])")"

# =============================================================================
# GET /connectors — the empty list. A fresh runtime dir holds no connectors, and the
# route must say that rather than 404 or invent one.
# =============================================================================
list0="$(api "$BASE/connectors")"
assert "GET /connectors: 200 with an empty list on a fresh runtime dir" "[]" \
  "$(echo "$list0" | jget '["connectors"]')"

# =============================================================================
# POST /connectors — establish. THE BRANCH THE BROWSER STUB NEVER REACHED: the stub
# answered every method, so `establish` had never run against the real route.
# =============================================================================
SECRET1="s3cret-one-do-not-log"
body1="$(api -X POST "$BASE/connectors" \
  -d "{\"platform\": \"facebook\", \"label\": \"work\", \"secret\": \"$SECRET1\"}")"
ID1="$(echo "$body1" | jget '["id"]')"
assert "POST /connectors: the new row has an id" "True" \
  "$([[ -n "$ID1" && "$ID1" != "None" ]] && echo True || echo False)"
assert "POST /connectors: the platform comes back" "facebook" "$(echo "$body1" | jget '["platform"]')"
assert "POST /connectors: the label comes back" "work" "$(echo "$body1" | jget '["label"]')"
assert "POST /connectors: the state is ready" "ready" "$(echo "$body1" | jget '["state"]')"
assert_not_contains "POST /connectors: the SECRET does not come back on the wire" "$SECRET1" "$body1"
assert_not_contains "POST /connectors: nor does browser_profile" "browser_profile" "$body1"

# THE SERVER'S OWN STATE: the row was stored, and the stored row carries the secret
# (a server that dropped it would pass the leak check above while losing the login).
if [[ -f "$STATE" ]]; then
  PASSED=$((PASSED+1)); printf '  ok    POST /connectors: the connector state file was written\n'
else
  FAILED=$((FAILED+1)); printf '  FAIL  POST /connectors: the connector state file was NOT written (%s)\n' "$STATE"
fi
assert "POST /connectors: the state file holds the secret (it was stored, not discarded)" "True" \
  "$(grep -q "$SECRET1" "$STATE" 2>/dev/null && echo True || echo False)"

# The list now carries it — read back over HTTP, not out of the file.
list1="$(api "$BASE/connectors")"
assert "GET /connectors: the established connector is listed" "1" \
  "$(echo "$list1" | "$PY" -c "import json,sys; print(len(json.load(sys.stdin)['connectors']))")"
assert "GET /connectors: the listed id is the one establish minted" "$ID1" \
  "$(echo "$list1" | "$PY" -c "import json,sys; print(json.load(sys.stdin)['connectors'][0]['id'])")"
assert_not_contains "GET /connectors: the list does not carry the secret either" "$SECRET1" "$list1"

# =============================================================================
# GET /connectors/<id> — the detail route. Not referenced by ANY test file before this
# one, and the page calls it (minion-watch/console/src/api.ts:548).
# =============================================================================
detail1="$(api "$BASE/connectors/$ID1")"
assert "GET /connectors/<id>: round-trips the id" "$ID1" "$(echo "$detail1" | jget '["id"]')"
assert "GET /connectors/<id>: round-trips the platform" "facebook" "$(echo "$detail1" | jget '["platform"]')"
assert "GET /connectors/<id>: round-trips the label" "work" "$(echo "$detail1" | jget '["label"]')"
assert_not_contains "GET /connectors/<id>: the secret does not come back" "$SECRET1" "$detail1"

status_missing="$(api -o /dev/null -w '%{http_code}' "$BASE/connectors/no-such-connector-id")"
assert "GET /connectors/<unknown id>: 404, not a 500" "404" "$status_missing"
assert "GET /connectors/<unknown id>: error=not_found" "not_found" \
  "$(api "$BASE/connectors/no-such-connector-id" | jget '["error"]')"

# =============================================================================
# POST /connectors/<id>/replace — re-authenticate. Keeps the id; mints no new one.
# =============================================================================
SECRET2="s3cret-two-do-not-log"
replace1="$(api -X POST "$BASE/connectors/$ID1/replace" \
  -d "{\"secret\": \"$SECRET2\", \"browser_profile\": \"profile-one\"}")"
assert "POST .../replace: the id is UNCHANGED (a replace is not an establish)" "$ID1" \
  "$(echo "$replace1" | jget '["id"]')"
assert "POST .../replace: the platform is unchanged" "facebook" "$(echo "$replace1" | jget '["platform"]')"
assert "POST .../replace: the label is unchanged" "work" "$(echo "$replace1" | jget '["label"]')"
assert "POST .../replace: the state is ready again" "ready" "$(echo "$replace1" | jget '["state"]')"
assert_not_contains "POST .../replace: the new secret does not come back" "$SECRET2" "$replace1"
assert_not_contains "POST .../replace: nor does the browser profile" "profile-one" "$replace1"

# THE SERVER'S OWN STATE: the OLD secret is gone and the NEW one is stored. This is the
# only place the replacement can be observed — the response deliberately carries neither.
assert "POST .../replace: the OLD secret is gone from the stored state" "False" \
  "$(grep -q "$SECRET1" "$STATE" 2>/dev/null && echo True || echo False)"
assert "POST .../replace: the NEW secret is in the stored state" "True" \
  "$(grep -q "$SECRET2" "$STATE" 2>/dev/null && echo True || echo False)"

list2="$(api "$BASE/connectors")"
assert "POST .../replace: the list still holds exactly one row (no second id was minted)" "1" \
  "$(echo "$list2" | "$PY" -c "import json,sys; print(len(json.load(sys.stdin)['connectors']))")"

# =============================================================================
# establish MINTS A NEW ID, every time — the module's own rule ("Two Facebook accounts
# are two rows"), and the reason a replace exists at all.
# =============================================================================
body2="$(api -X POST "$BASE/connectors" \
  -d "{\"platform\": \"facebook\", \"label\": \"work\", \"secret\": \"$SECRET1\"}")"
ID2="$(echo "$body2" | jget '["id"]')"
assert "POST /connectors: the same platform+label mints a DIFFERENT id" "True" \
  "$([[ "$ID1" != "$ID2" ]] && echo True || echo False)"
assert "GET /connectors: two rows now" "2" \
  "$(api "$BASE/connectors" | "$PY" -c "import json,sys; print(len(json.load(sys.stdin)['connectors']))")"

# =============================================================================
# THE REFUSALS — a bad request is a 400 with a named code, never a 500.
# =============================================================================
bad_platform="$(api -o /dev/null -w '%{http_code}' -X POST "$BASE/connectors" \
  -d '{"platform": "facebook"}')"
assert "POST /connectors with no label: 400, not a 500" "400" "$bad_platform"
assert "POST /connectors with no label: error=bad_request" "bad_request" \
  "$(api -X POST "$BASE/connectors" -d '{"platform": "facebook"}' | jget '["error"]')"

no_secret="$(api -o /dev/null -w '%{http_code}' -X POST "$BASE/connectors" \
  -d '{"platform": "facebook", "label": "work"}')"
assert "POST /connectors with no secret: 400, not a 500" "400" "$no_secret"

not_a_dict="$(api -o /dev/null -w '%{http_code}' -X POST "$BASE/connectors" -d '"a string"')"
assert "POST /connectors with a non-object body: 400, not a 500" "400" "$not_a_dict"

replace_missing="$(api -o /dev/null -w '%{http_code}' -X POST "$BASE/connectors/no-such-connector-id/replace" \
  -d '{"secret": "x"}')"
assert "POST .../replace on an unknown id: 400, not a 500" "400" "$replace_missing"
assert "POST .../replace on an unknown id: error=bad_request" "bad_request" \
  "$(api -X POST "$BASE/connectors/no-such-connector-id/replace" -d '{"secret": "x"}' | jget '["error"]')"

replace_no_secret="$(api -o /dev/null -w '%{http_code}' -X POST "$BASE/connectors/$ID1/replace" -d '{}')"
assert "POST .../replace with no secret: 400, not a 500" "400" "$replace_no_secret"

# The refusals must not have created anything.
assert "the refusals created no row" "2" \
  "$(api "$BASE/connectors" | "$PY" -c "import json,sys; print(len(json.load(sys.stdin)['connectors']))")"

# The wrong verb on a route that exists is 405, not 404 — two different facts.
assert "DELETE /connectors/<id> (route exists, wrong method): 405" "405" \
  "$(api -o /dev/null -w '%{http_code}' -X DELETE "$BASE/connectors/$ID1")"

# =============================================================================
# RED-PROOF — this suite's assertions CAN go red, and here is the proof, every run.
#
# A guard that cannot fail is not a guard. This block starts a SECOND server whose copy
# of the route module carries ONE deliberate mutation, and then asserts that the
# mutation IS visible — which is exactly what the suite's own assertion above forbids.
# If the mutation ever stopped applying (the source moved, the line was reworded), this
# block fails LOUDLY, because a red-proof that silently stopped mutating proves nothing
# at all.
#
# THE MUTATION: list_connectors answers an empty list, whatever the server holds. A
# route that lies about its own state is the class of defect this whole suite exists to
# catch, so it is the one used here.
# =============================================================================
RED_PORT="$(harness_port "$(( $$ + 7 ))")" || { echo "test-server-routes-connectors: no second harness port — the red-proof cannot run" >&2; exit 2; }
RED_ROOT="$ROOT/redroot"
RED_ROUTES="$ROOT/red-routes"
mkdir -p "$RED_ROOT" "$RED_ROUTES"
git init -q "$RED_ROOT"
git -C "$RED_ROOT" config user.email t@t
git -C "$RED_ROOT" config user.name t
echo seed > "$RED_ROOT/f.txt"
git -C "$RED_ROOT" add -A
git -C "$RED_ROOT" commit -qm init
cat > "$RED_ROOT/.agents.json" <<JSON
{"server": {"port": $RED_PORT, "staleAfterSeconds": 3600}, "landing": {"branch": "main", "durable": ["main"]}}
JSON
cp "$HERE/../server/server_routes/config.py" "$HERE/../server/server_routes/connectors.py" "$RED_ROUTES/"

if "$PY" - "$RED_ROUTES/connectors.py" <<'PY'
import sys
path = sys.argv[1]
src = open(path).read()
old = '    return 200, {"connectors": server_connectors.list_connectors(req.runtime_dir)}'
new = '    return 200, {"connectors": []}  # MUTANT: the route lies about its own state'
if old not in src:
    sys.stderr.write(f"RED-PROOF: the mutation target is not in {path} — the proof would be vacuous\n")
    sys.exit(3)
open(path, "w").write(src.replace(old, new, 1))
PY
then
  PASSED=$((PASSED+1)); printf '  ok    red-proof: the mutation applied to the mutant route module\n'
else
  FAILED=$((FAILED+1)); printf '  FAIL  red-proof: the mutation did NOT apply — every red-proof below would be vacuous\n'
fi

RED_STARTED=0
if IAHP_SERVER_REPO="$RED_ROOT" IAHP_SERVER_PORT="$RED_PORT" IAHP_SERVER_ROUTES="$RED_ROUTES" "$SH" start >/dev/null 2>&1; then
  RED_STARTED=1
  REDBASE="http://127.0.0.1:$RED_PORT"
  api -X POST "$REDBASE/connectors" \
    -d '{"platform": "facebook", "label": "mutant", "secret": "mutant-secret"}' >/dev/null
  RED_LIST="$(api "$REDBASE/connectors")"
  assert "red-proof: the MUTANT route hides the connector it just established" "0" \
    "$(echo "$RED_LIST" | "$PY" -c "import json,sys; print(len(json.load(sys.stdin)['connectors']))")"
  IAHP_SERVER_REPO="$RED_ROOT" IAHP_SERVER_PORT="$RED_PORT" "$SH" stop >/dev/null 2>&1 || true
  RED_STARTED=0
else
  FAILED=$((FAILED+1)); printf '  FAIL  red-proof: the mutant server would not start — the proof could not run\n'
fi

ELAPSED=$(( $(date +%s) - START_S ))
echo
echo "  ${PASSED} passed, ${FAILED} failed, ${ELAPSED}s."
[[ "$FAILED" -eq 0 ]] || exit 1
exit 0
