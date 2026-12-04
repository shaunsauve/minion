#!/usr/bin/env bash
# test-server-routes-schedule — E15.18's schedule routes, over real HTTP against a REAL
# server process.
#
# WHY A SUITE AT ALL: `GET /schedule/<repo>` and `POST /schedule/<repo>` appeared in
# iahp-desktop/console/tests/console-says-what-happened.mjs ONLY as a STUB — `if (url.startsWith(
# '/schedule/'))` — so the browser's own fetch never reached the server's route.
# `DELETE /schedule/<repo>/<id>` and `POST /schedule/<repo>/<id>/fire` were referenced by
# NO test file at all, even though the page calls both (iahp-desktop/console/src/api.ts:542, :545).
#
# WHAT IS SETTLED, AND BY WHAT. Every claim is settled by a real HTTP response AND by the
# server's OWN state — for a schedule, that state lives IN THE TARGET PROJECT
# (`<project>/schedule.json`, docs/DESIGN.md § Schedule: "Save writes the definition into
# the target project"), so the file on disk is read back to prove what the response
# claimed:
#
#   GET    /schedule/<repo>            the project's schedules
#   POST   /schedule/<repo>            create
#   POST   /schedule/<repo>/<id>/fire  fire now
#   DELETE /schedule/<repo>/<id>       delete
#
# THE FIRE IS SETTLED THE WAY THE PRODUCT MEANS IT. A fire's whole point is that the
# login is checked FIRST — docs/DESIGN.md: a named login that is `expired` or `unknown`
# means "nothing is sent, and no session is started". The `expired` state cannot be
# reached over HTTP (establish() always mints `ready`), so the fixture establishes a
# connector THROUGH THE ROUTE and then flips that one field in the state file the route
# itself wrote. The fire must then answer `connector expired`, the project's own
# schedule.json must record that result, and NO tmux session may exist — because a
# session started before the refusal is exactly the defect the ordering prevents.
#
# ISOLATED ROUTES DIRECTORY ON PURPOSE, the same reason as
# iahp-desktop/tests/test-server-routes-decisions.sh: this suite points IAHP_SERVER_ROUTES at a
# fixture directory holding fresh copies of config.py (for /health, which iahp-server.sh's
# own start() polls), schedule.py, and connectors.py (the fixture needs a connector to
# name). A WIP module another session is editing cannot fail this suite for a reason that
# has nothing to do with schedules.
#
# EXIT CODES: 0 pass, 1 fail, 2 the guard could not run. NEVER green when it could not run.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PY="${PYTHON_UNDER_TEST:-python3}"
SH="$HERE/../server/iahp-server.sh"
# THE PORT IS DECLARED, NOT GUESSED: `harness.agentPortRange` in `.agents.json`, proved free
# before it is returned, and never one of `harness.reservedPorts` — which is where the
# operator's own server (4247) lives.
# shellcheck source=/dev/null
source "$HERE/harness-rung.sh"
command -v curl >/dev/null 2>&1 || { echo "test-server-routes-schedule: curl is not on PATH — the guard cannot run" >&2; exit 2; }
command -v tmux  >/dev/null 2>&1 || { echo "test-server-routes-schedule: tmux is not on PATH — the guard cannot run" >&2; exit 2; }
PORT="$(harness_port)" || { echo "test-server-routes-schedule: no free harness port — the guard cannot run" >&2; exit 2; }
if (( PORT < 1 || PORT > 65535 )); then
  echo "test-server-routes-schedule: computed PORT=$PORT is not a valid port — refusing to start" >&2
  exit 2
fi
# fixture-root.sh: refuse a fixture root that is, or is inside, a real checkout
. "$HERE/fixture-root.sh"
ROOT="$(fixture_mktemp server-routes-schedule test-server-routes-schedule)" || exit $?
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

jget() { "$PY" -c "import json,sys; d=json.load(sys.stdin); print(d$1)"; }  # jget '["key"]'
api() { curl -s -H 'X-Iahp-Source: harness' "$@"; }
# A path segment: a filesystem path has slashes, and the route's `[^/]+` group needs the
# slashes percent-encoded or the path stops being one segment. Same helper as
# iahp-desktop/tests/test-server-daemons.sh's q().
q() { printf '%s' "$1" | "$PY" -c 'import sys,urllib.parse; print(urllib.parse.quote(sys.stdin.read().strip(), safe=""))'; }

export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

# -- fixtures ---------------------------------------------------------------------------
FIXROOT="$ROOT/fixroot"
ROUTES_FIXTURE="$ROOT/routes"
PROJECT="$ROOT/project"
mkdir -p "$FIXROOT"
git init -q "$FIXROOT"
git -C "$FIXROOT" config user.email t@t
git -C "$FIXROOT" config user.name t
echo seed > "$FIXROOT/f.txt"
git -C "$FIXROOT" add -A
git -C "$FIXROOT" commit -qm init

mkdir -p "$PROJECT"
git init -q "$PROJECT"
git -C "$PROJECT" config user.email t@t
git -C "$PROJECT" config user.name t
echo seed > "$PROJECT/f.txt"
git -C "$PROJECT" add -A
git -C "$PROJECT" commit -qm seed

cat > "$FIXROOT/.agents.json" <<JSON
{"server": {"port": $PORT, "staleAfterSeconds": 3600, "managed": ["$PROJECT"]}, "landing": {"branch": "main", "durable": ["main"]}}
JSON

mkdir -p "$ROUTES_FIXTURE"
cp "$HERE/../server/server_routes/config.py" "$HERE/../server/server_routes/schedule.py" "$HERE/../server/server_routes/connectors.py" "$ROUTES_FIXTURE/"

export IAHP_SERVER_REPO="$FIXROOT"
export IAHP_SERVER_ROUTES="$ROUTES_FIXTURE"

# The RESOLVED project path — the same string the console sends (encodeURIComponent of the
# project's path), and the one the server resolves a schedule onto.
PROJECT_RESOLVED="$("$PY" -c "import os; print(os.path.realpath('$PROJECT'))")"
PROJECT_Q="$(q "$PROJECT_RESOLVED")"
FIXROOT_Q="$(q "$("$PY" -c "import os; print(os.path.realpath('$FIXROOT'))")")"
# The definition lives in the project, beside .agents.json.
SCHEDULE_FILE="$PROJECT_RESOLVED/schedule.json"
RUNTIME="$FIXROOT/.git/iahp-server"
CONNECTOR_STATE="$RUNTIME/connectors.json"

# -- start: EMPTY IS A REFUSAL applies to the suite itself --------------------------------
if "$SH" start; then
  SERVER_STARTED=1
else
  echo "test-server-routes-schedule: the server would not start — refusing to report any pass" >&2
  echo "  0 passed, 1 failed."
  exit 1
fi

BASE="http://127.0.0.1:$PORT"

# =============================================================================
# /health — schedule.py was LOADED, not merely present on disk.
# =============================================================================
health="$(api "$BASE/health")"
assert "GET /health: ok=true" "True" "$(echo "$health" | jget '["ok"]')"
assert "GET /health: parts carries E15.18 (schedule.py actually loaded)" "True" \
  "$(echo "$health" | "$PY" -c "import json,sys; print('E15.18' in json.load(sys.stdin)['parts'])")"

# =============================================================================
# GET /schedule/<repo> — the empty list for a project with no schedules.
# =============================================================================
list0="$(api "$BASE/schedule/$PROJECT_Q")"
assert "GET /schedule/<repo>: 200 with an empty list" "[]" "$(echo "$list0" | jget '["schedules"]')"

# A repo that is not managed is refused, with a sentence naming the reason.
not_managed="$(api "$BASE/schedule/$FIXROOT_Q")"
assert "GET /schedule/<a repo outside managed>: 400, not a 500" "bad_request" \
  "$(echo "$not_managed" | jget '["error"]')"
assert "GET /schedule/<a repo outside managed>: the reason names the managed root" "True" \
  "$(echo "$not_managed" | "$PY" -c "import json,sys; print('managed' in json.load(sys.stdin).get('detail',''))")"

not_a_dir="$(api "$BASE/schedule/$(q "$ROOT/no-such-project")")"
assert "GET /schedule/<a path that is not a directory>: 400, not a 500" "bad_request" \
  "$(echo "$not_a_dir" | jget '["error"]')"

# =============================================================================
# POST /schedule/<repo> — create. THE BRANCH THE BROWSER STUB NEVER REACHED.
# =============================================================================
# A cron expression the scheduler can honour (the five-field subset) and one it cannot.
# "0 0 1 1 *" is deliberately never DUE (1 January, midnight) so the server's own
# 20-second background pass cannot fire it behind this suite's back.
create1="$(api -X POST "$BASE/schedule/$PROJECT_Q" \
  -d '{"tmux": "sched-route-test", "time": "0 0 1 1 *", "payload": {"kind": "prompt", "text": "do the thing"}, "agent": "claude"}')"
SID1="$(echo "$create1" | jget '["id"]')"
assert "POST /schedule/<repo>: the new schedule has an id" "True" \
  "$([[ -n "$SID1" && "$SID1" != "None" ]] && echo True || echo False)"
assert "POST /schedule/<repo>: the tmux name comes back" "sched-route-test" "$(echo "$create1" | jget '["tmux"]')"
assert "POST /schedule/<repo>: the time comes back" "0 0 1 1 *" "$(echo "$create1" | jget '["time"]')"
assert "POST /schedule/<repo>: the payload comes back" "prompt" "$(echo "$create1" | jget '["payload"]["kind"]')"
assert "POST /schedule/<repo>: the payload text comes back" "do the thing" "$(echo "$create1" | jget '["payload"]["text"]')"
assert "POST /schedule/<repo>: a schedule that has never fired says so" "never" \
  "$(echo "$create1" | jget '["last_result"]')"

# THE SERVER'S OWN STATE: the definition lives IN THE PROJECT, not in the server's
# runtime dir (docs/DESIGN.md § Schedule).
if [[ -f "$SCHEDULE_FILE" ]]; then
  PASSED=$((PASSED+1)); printf '  ok    POST /schedule/<repo>: the definition was written into the project\n'
else
  FAILED=$((FAILED+1)); printf '  FAIL  POST /schedule/<repo>: no schedule.json in the project (%s)\n' "$SCHEDULE_FILE"
fi
assert "POST /schedule/<repo>: the stored definition holds the same id" "True" \
  "$(grep -q "$SID1" "$SCHEDULE_FILE" 2>/dev/null && echo True || echo False)"

list1="$(api "$BASE/schedule/$PROJECT_Q")"
assert "GET /schedule/<repo>: the created schedule is listed" "1" \
  "$(echo "$list1" | "$PY" -c "import json,sys; print(len(json.load(sys.stdin)['schedules']))")"
assert "GET /schedule/<repo>: the listed id is the one create minted" "$SID1" \
  "$(echo "$list1" | "$PY" -c "import json,sys; print(json.load(sys.stdin)['schedules'][0]['id'])")"

# =============================================================================
# THE REFUSALS — a bad schedule is a 400 with a named code, never a 500, and never a
# row that reads `last_result: never` for the life of the project.
# =============================================================================
bad_cron="$(api -X POST "$BASE/schedule/$PROJECT_Q" \
  -d '{"tmux": "x", "time": "not-a-cron", "payload": {"kind": "prompt", "text": "t"}}')"
assert "POST /schedule/<repo> with an unparseable time: 400, not a 500" "bad_request" \
  "$(echo "$bad_cron" | jget '["error"]')"
assert "POST /schedule/<repo> with an unparseable time: the reason carries the supported subset" "True" \
  "$(echo "$bad_cron" | "$PY" -c "import json,sys; print('five space-separated fields' in json.load(sys.stdin).get('detail',''))")"

bad_payload="$(api -X POST "$BASE/schedule/$PROJECT_Q" \
  -d '{"tmux": "x", "time": "0 0 1 1 *", "payload": {"kind": "prompt"}}')"
assert "POST /schedule/<repo> with a payload that has no text: 400, not a 500" "bad_request" \
  "$(echo "$bad_payload" | jget '["error"]')"

not_a_dict="$(api -X POST "$BASE/schedule/$PROJECT_Q" -d '"a string"')"
assert "POST /schedule/<repo> with a non-object body: 400, not a 500" "bad_request" \
  "$(echo "$not_a_dict" | jget '["error"]')"

# The refusals created nothing.
assert "the refusals created no schedule" "1" \
  "$(api "$BASE/schedule/$PROJECT_Q" | "$PY" -c "import json,sys; print(len(json.load(sys.stdin)['schedules']))")"

# =============================================================================
# POST /schedule/<repo>/<id> — UPDATE. The sixth schedule route, and the one neither of
# the two tables in the coverage request named; it is the only route of this module with
# no other way in, so it is covered here rather than left as the one hole.
#
# AN UPDATE KEEPS THE ID (it is the same schedule, edited) and CARRIES `last_result`
# ACROSS rather than resetting it: "editing a schedule's prompt must not make it
# re-fire the minute it already fired."
# =============================================================================
update_missing="$(api -X POST "$BASE/schedule/$PROJECT_Q/no-such-schedule-id" \
  -d '{"tmux": "x", "time": "0 0 1 1 *", "payload": {"kind": "prompt", "text": "t"}}')"
assert "POST /schedule/<repo>/<unknown id>: 404, not a 500" "not_found" \
  "$(echo "$update_missing" | jget '["error"]')"

update1="$(api -X POST "$BASE/schedule/$PROJECT_Q/$SID1" \
  -d '{"tmux": "sched-route-test-renamed", "time": "0 0 2 1 *", "payload": {"kind": "prompt", "text": "do the other thing"}, "agent": "claude"}')"
assert "POST /schedule/<repo>/<id>: the id is UNCHANGED (an update is not a create)" "$SID1" \
  "$(echo "$update1" | jget '["id"]')"
assert "POST /schedule/<repo>/<id>: the new tmux name comes back" "sched-route-test-renamed" \
  "$(echo "$update1" | jget '["tmux"]')"
assert "POST /schedule/<repo>/<id>: the new time comes back" "0 0 2 1 *" "$(echo "$update1" | jget '["time"]')"
assert "POST /schedule/<repo>/<id>: the new payload comes back" "do the other thing" \
  "$(echo "$update1" | jget '["payload"]["text"]')"
assert "POST /schedule/<repo>/<id>: last_result is carried across, not reset" "never" \
  "$(echo "$update1" | jget '["last_result"]')"
assert "POST /schedule/<repo>/<id>: the stored definition holds the new tmux name" "True" \
  "$(grep -q "sched-route-test-renamed" "$SCHEDULE_FILE" 2>/dev/null && echo True || echo False)"
assert "POST /schedule/<repo>/<id>: it is still ONE schedule, not two" "1" \
  "$(api "$BASE/schedule/$PROJECT_Q" | "$PY" -c "import json,sys; print(len(json.load(sys.stdin)['schedules']))")"

update_bad_cron="$(api -X POST "$BASE/schedule/$PROJECT_Q/$SID1" \
  -d '{"tmux": "x", "time": "not-a-cron", "payload": {"kind": "prompt", "text": "t"}}')"
assert "POST /schedule/<repo>/<id> with an unparseable time: 400, not a 500" "bad_request" \
  "$(echo "$update_bad_cron" | jget '["error"]')"
assert "POST /schedule/<repo>/<id> with an unparseable time: the schedule did NOT change" \
  "sched-route-test-renamed" "$(api "$BASE/schedule/$PROJECT_Q" | jget '["schedules"][0]["tmux"]')"

# =============================================================================
# FIRE — the route no test file referenced.
# =============================================================================
# A schedule that does not exist: 404 with a named code.
fire_missing="$(api -X POST "$BASE/schedule/$PROJECT_Q/no-such-schedule-id/fire")"
assert "POST /schedule/<repo>/<unknown id>/fire: 404, not a 500" "not_found" \
  "$(echo "$fire_missing" | jget '["error"]')"

# The REAL fire: a schedule naming a login that is not ready.
# `expired` is unreachable over HTTP — establish() always mints `ready` — so the fixture
# establishes a connector THROUGH THE ROUTE and then flips that one field in the state
# file the route itself wrote.
conn="$(api -X POST "$BASE/connectors" \
  -d '{"platform": "facebook", "label": "sched-fixture", "secret": "fixture-secret"}')"
CONN_ID="$(echo "$conn" | jget '["id"]')"
"$PY" - "$CONNECTOR_STATE" "$CONN_ID" <<'PY'
import json, os, sys
path, cid = sys.argv[1], sys.argv[2]
data = json.load(open(path))
data["connectors"][cid]["state"] = "expired"
tmp = path + ".tmp"
with open(tmp, "w") as fh:
    json.dump(data, fh)
os.replace(tmp, path)
PY
assert "the fixture connector is in the expired state" "expired" \
  "$("$PY" -c "import json; print(json.load(open('$CONNECTOR_STATE'))['connectors']['$CONN_ID']['state'])")"

fire_sched="$(api -X POST "$BASE/schedule/$PROJECT_Q" \
  -d "{\"tmux\": \"sched-route-test-never-started\", \"time\": \"0 0 1 1 *\", \"payload\": {\"kind\": \"prompt\", \"text\": \"do the thing\"}, \"agent\": \"claude\", \"login_id\": \"$CONN_ID\"}")"
FSID="$(echo "$fire_sched" | jget '["id"]')"
assert "the login_id was stored on the schedule" "$CONN_ID" "$(echo "$fire_sched" | jget '["login_id"]')"

fire1="$(api -X POST "$BASE/schedule/$PROJECT_Q/$FSID/fire")"
assert "POST /schedule/<repo>/<id>/fire: the result is 'connector expired'" "connector expired" \
  "$(echo "$fire1" | jget '["result"]')"
assert "POST /schedule/<repo>/<id>/fire: no ledger row (nothing was sent)" "None" \
  "$(echo "$fire1" | jget '["row_id"]')"
assert "POST /schedule/<repo>/<id>/fire: no sender (nothing was sent)" "None" \
  "$(echo "$fire1" | jget '["sender"]')"

# THE SERVER'S OWN STATE: the project's own schedule.json now records the result.
assert "the fire was recorded in the project's schedule.json" "connector expired" \
  "$("$PY" -c "import json; print(json.load(open('$SCHEDULE_FILE'))['schedules']['$FSID']['last_result'])")"
assert "the fire was TIMED in the project's schedule.json" "True" \
  "$("$PY" -c "import json; print(json.load(open('$SCHEDULE_FILE'))['schedules']['$FSID']['last_fired_at'] is not None)")"

# AND NO SESSION WAS STARTED — the login is checked BEFORE any tmux is touched, which is
# what "nothing is sent, and no session is started" means.
tmux has-session -t "sched-route-test-never-started" 2>/dev/null
assert "the fire started NO session (the login is checked first)" "1" "$?"

# The other fire refusal: a schedule that names a session that does not exist and no
# agent to start it with. A refusal, not a 500.
noagent="$(api -X POST "$BASE/schedule/$PROJECT_Q" \
  -d '{"tmux": "sched-route-test-no-agent", "time": "0 0 1 1 *", "payload": {"kind": "prompt", "text": "t"}}')"
NASID="$(echo "$noagent" | jget '["id"]')"
noagent_fire="$(api -X POST "$BASE/schedule/$PROJECT_Q/$NASID/fire")"
assert "POST .../fire with no agent to start the session: 400, not a 500" "bad_request" \
  "$(echo "$noagent_fire" | jget '["error"]')"
assert "POST .../fire with no agent: the reason names the agent" "True" \
  "$(echo "$noagent_fire" | "$PY" -c "import json,sys; print('agent' in json.load(sys.stdin).get('detail',''))")"

# =============================================================================
# DELETE /schedule/<repo>/<id> — the route no test file referenced.
# =============================================================================
del_missing="$(api -X DELETE "$BASE/schedule/$PROJECT_Q/no-such-schedule-id")"
assert "DELETE /schedule/<repo>/<unknown id>: 404, not a 500" "not_found" \
  "$(echo "$del_missing" | jget '["error"]')"

del1="$(api -X DELETE "$BASE/schedule/$PROJECT_Q/$SID1")"
assert "DELETE /schedule/<repo>/<id>: the deleted id is echoed" "$SID1" "$(echo "$del1" | jget '["deleted"]')"
list2="$(api "$BASE/schedule/$PROJECT_Q")"
assert "GET /schedule/<repo>: the deleted schedule is gone" "True" \
  "$(echo "$list2" | "$PY" -c "import json,sys; print(all(s['id'] != '$SID1' for s in json.load(sys.stdin)['schedules']))")"
assert "DELETE /schedule/<repo>/<id>: the id is gone from the project's own file" "False" \
  "$(grep -q "$SID1" "$SCHEDULE_FILE" 2>/dev/null && echo True || echo False)"

del_again="$(api -X DELETE "$BASE/schedule/$PROJECT_Q/$SID1")"
assert "DELETE /schedule/<repo>/<id> twice: 404 the second time, not a silent success" "not_found" \
  "$(echo "$del_again" | jget '["error"]')"

# The wrong verb on a route that exists is 405, not 404 — two different facts.
assert "GET /schedule/<repo>/<id> (route exists, wrong method): 405" "405" \
  "$(api -o /dev/null -w '%{http_code}' "$BASE/schedule/$PROJECT_Q/$FSID")"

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
# THE MUTATION: delete_schedule answers "deleted" WITHOUT deleting. A route that reports
# a deletion it did not perform is the class of defect this suite exists to catch, so it
# is the one used here.
# =============================================================================
RED_PORT="$(harness_port "$(( $$ + 7 ))")" || { echo "test-server-routes-schedule: no second harness port — the red-proof cannot run" >&2; exit 2; }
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
{"server": {"port": $RED_PORT, "staleAfterSeconds": 3600, "managed": ["$PROJECT"]}, "landing": {"branch": "main", "durable": ["main"]}}
JSON
cp "$HERE/../server/server_routes/config.py" "$HERE/../server/server_routes/schedule.py" "$HERE/../server/server_routes/connectors.py" "$RED_ROUTES/"

if "$PY" - "$RED_ROUTES/schedule.py" <<'PY'
import sys
path = sys.argv[1]
src = open(path).read()
old = "    if not server_schedule.delete(req.runtime_dir, project, schedule_id):"
new = "    if False and not server_schedule.delete(req.runtime_dir, project, schedule_id):  # MUTANT: the delete never runs"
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
  RED_CREATE="$(api -X POST "$REDBASE/schedule/$PROJECT_Q" \
    -d '{"tmux": "mutant-tmux", "time": "0 0 1 1 *", "payload": {"kind": "prompt", "text": "t"}, "agent": "claude"}')"
  RED_ID="$(echo "$RED_CREATE" | jget '["id"]')"
  RED_DEL="$(api -X DELETE "$REDBASE/schedule/$PROJECT_Q/$RED_ID")"
  assert "red-proof: the MUTANT route still answers 'deleted'" "$RED_ID" "$(echo "$RED_DEL" | jget '["deleted"]')"
  RED_LIST="$(api "$REDBASE/schedule/$PROJECT_Q")"
  assert "red-proof: the MUTANT route's schedule SURVIVED the delete it reported" "True" \
    "$(echo "$RED_LIST" | "$PY" -c "import json,sys; print(any(s['id'] == '$RED_ID' for s in json.load(sys.stdin)['schedules']))")"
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
