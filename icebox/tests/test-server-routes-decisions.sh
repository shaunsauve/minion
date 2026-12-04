#!/usr/bin/env bash
# test-server-routes-decisions — E15.13's HTTP suite for server_routes/decisions.py,
# which exposes E15.10's server_decisionlog.py. A REAL server process, a throwaway
# fixture repo, a non-default port (docs/e15-server-design.md § 8's route-module
# contract; test-server-routes.sh is the sibling suite this one deliberately does not
# touch or duplicate).
#
# ISOLATED ROUTES DIRECTORY ON PURPOSE: this suite does NOT point IAHP_SERVER_ROUTES at
# the real iahp-desktop/server/server_routes/ directory, because other parts' route modules are
# being added there concurrently right now (docs/e15-server-design.md § 8's whole point
# is that this is safe to do in parallel) and a WIP file mid-edit would fail this
# suite's server for a reason that has nothing to do with decisions.py. The fixture
# directory holds exactly two files: a fresh copy of config.py (for /health, which
# iahp-server.sh's own start() polls to confirm the server came up) and this part's
# decisions.py.
#
# EMPTY IS A REFUSAL HERE TOO (test-server-routes.sh's own rule, one level down): if the
# server fails to start, this suite reports FAILED and exits nonzero rather than
# skipping quietly.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$HERE/lib.sh"  # server_population(), absence_control() -- T-ABSENCE-POPULATION
PY="${PYTHON_UNDER_TEST:-python3}"
SH="$HERE/../server/iahp-server.sh"
# THE PORT IS DECLARED, NOT GUESSED: `harness.agentPortRange` in `.agents.json`, proved free
# before it is returned, and never one of `harness.reservedPorts` — which is where the
# operator's own server lives. Twenty-three scripts each had their own base and span, every one
# commented "far from 4247", and one of them overflowed past 65535.
# shellcheck source=/dev/null
source "$HERE/harness-rung.sh"
PORT="$(harness_port)" || exit 2
# fixture-root.sh: refuse a fixture root that is, or is inside, a real checkout
. "$HERE/fixture-root.sh"
ROOT="$(fixture_mktemp server-routes-decisions test-server-routes-decisions)" || exit $?
FAILED=0; PASSED=0
SERVER_STARTED=0

FIXROOT="$ROOT/fixroot"
ROUTES_FIXTURE="$ROOT/routes"

export IAHP_SERVER_PORT="$PORT"
export IAHP_SERVER_REPO="$FIXROOT"
export IAHP_SERVER_ROUTES="$ROUTES_FIXTURE"

cleanup() {
  if [[ "$SERVER_STARTED" == 1 ]]; then
    IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" "$SH" stop >/dev/null 2>&1 || true
  fi
  rm -rf "$ROOT"
}
trap cleanup EXIT

assert() {  # assert <label> <expected> <actual>
  if [[ "$2" == "$3" ]]; then PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"
  else FAILED=$((FAILED+1)); printf '  FAIL  %s — expected %s, got %s\n' "$1" "$2" "$3"; fi
}

jget() { "$PY" -c "import json,sys; d=json.load(sys.stdin); print(d$1)"; }  # jget '["key"]'

export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

# -- fixtures --------------------------------------------------------------------------
mkdir -p "$FIXROOT"
git init -q "$FIXROOT"
git -C "$FIXROOT" config user.email t@t
git -C "$FIXROOT" config user.name t
echo seed > "$FIXROOT/f.txt"
git -C "$FIXROOT" add -A
git -C "$FIXROOT" commit -qm init
cat > "$FIXROOT/.agents.json" <<JSON
{"server": {"port": $PORT}}
JSON

mkdir -p "$ROUTES_FIXTURE"
cp "$HERE/../server/server_routes/config.py" "$HERE/../server/server_routes/decisions.py" "$ROUTES_FIXTURE/"

LOG_PATH="$(git -C "$FIXROOT" rev-parse --path-format=absolute --git-common-dir)/iahp-server/decisions.jsonl"

# -- start: EMPTY IS A REFUSAL applies to the suite itself ------------------------------
if "$SH" start; then
  SERVER_STARTED=1
else
  echo "test-server-routes-decisions: the server would not start — refusing to report any pass" >&2
  echo "  0 passed, 1 failed."
  exit 1
fi

BASE="http://127.0.0.1:$PORT"

# =============================================================================
# /health — sanity, and the evidence for the E15.13 finding restated in the report
# (NOT asserted: /health's parts list is config.py's/iahp_server.py's to add, and
# neither is a file this part owns — see the report for the full finding).
# =============================================================================
health="$(curl -s "$BASE/health")"
assert "GET /health: ok=true (sanity -- iahp-server.sh's own start() already required this)" \
  "True" "$(echo "$health" | jget '["ok"]')"
echo "  note  GET /health body (for the report, not asserted): $health"

# =============================================================================
# GET /decision-types — BEFORE any decision is recorded: logged_max_options is 0 for
# both known types, never a restatement of declared_max_options (which is 3 and 20).
# =============================================================================
types0="$(curl -s "$BASE/decision-types")"
assert "GET /decision-types: quarantine_adjudication declared_max_options=3" \
  "3" "$(echo "$types0" | "$PY" -c "import json,sys; d=json.load(sys.stdin); print([t for t in d['types'] if t['name']=='quarantine_adjudication'][0]['declared_max_options'])")"
assert "GET /decision-types: quarantine_adjudication logged_max_options=0 before any decision" \
  "0" "$(echo "$types0" | "$PY" -c "import json,sys; d=json.load(sys.stdin); print([t for t in d['types'] if t['name']=='quarantine_adjudication'][0]['logged_max_options'])")"
assert "GET /decision-types: session_attention declared_max_options=20" \
  "20" "$(echo "$types0" | "$PY" -c "import json,sys; d=json.load(sys.stdin); print([t for t in d['types'] if t['name']=='session_attention'][0]['declared_max_options'])")"

# =============================================================================
# GUARD 1 (red before, green after — see report for the actual red/green transcript,
# captured by temporarily removing this module's own 'outcome' check): a create call
# attempting to pass an outcome is refused, never logged.
# =============================================================================
outcome_attempt_status="$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/decisions" \
  -d '{"type":"quarantine_adjudication","options":["merge","delete","escalate"],"chosen":"merge","decided_by":"human:shaun","outcome":"applied"}')"
assert "POST /decisions with 'outcome' in the body: refused (400)" "400" "$outcome_attempt_status"
outcome_attempt_body="$(curl -s -X POST "$BASE/decisions" \
  -d '{"type":"quarantine_adjudication","options":["merge","delete","escalate"],"chosen":"merge","decided_by":"human:shaun","outcome":"applied"}')"
assert "POST /decisions with 'outcome' in the body: error=bad_request" \
  "bad_request" "$(echo "$outcome_attempt_body" | jget '["error"]')"

# =============================================================================
# GUARD 2 (red before, green after — see report): decided_by naming laya is refused
# with its own structured code, never a 500.
# =============================================================================
laya_decide_status="$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/decisions" \
  -d '{"type":"session_attention","options":["session-a","session-b","session-c"],"chosen":"session-b","decided_by":"laya-v0"}')"
assert "POST /decisions with decided_by=laya: refused, not a 500" "400" "$laya_decide_status"
laya_decide_body="$(curl -s -X POST "$BASE/decisions" \
  -d '{"type":"session_attention","options":["session-a","session-b","session-c"],"chosen":"session-b","decided_by":"laya-v0"}')"
assert "POST /decisions with decided_by=laya: error=laya_may_not_decide" \
  "laya_may_not_decide" "$(echo "$laya_decide_body" | jget '["error"]')"

# =============================================================================
# A real decision, with a laya suggestion riding along labelled -- never the decider.
# =============================================================================
create1="$(curl -s -X POST "$BASE/decisions" \
  -d '{"type":"quarantine_adjudication","options":["merge","delete","escalate"],"chosen":"merge","decided_by":"human:shaun","laya_suggestion":{"model":"laya-v0","confidence":0.66,"suggested":"delete"}}')"
ID1="$(echo "$create1" | jget '["id"]')"
assert "POST /decisions: decided_by is the human, not laya" "human:shaun" "$(echo "$create1" | jget '["decided_by"]')"
assert "POST /decisions: laya_suggestion rides along labelled, with its confidence" \
  "0.66" "$(echo "$create1" | jget '["laya_suggestion"]["confidence"]')"
assert "POST /decisions: laya_suggestion.suggested != chosen -- laya did not decide" \
  "delete" "$(echo "$create1" | jget '["laya_suggestion"]["suggested"]')"
assert "POST /decisions: outcome is None at creation (no outcome parameter exists)" \
  "None" "$(echo "$create1" | jget '["outcome"]')"

create2="$(curl -s -X POST "$BASE/decisions" \
  -d '{"type":"session_attention","options":["session-a","session-b","session-c"],"chosen":"session-b","decided_by":"agent:route-decisionlog"}')"
ID2="$(echo "$create2" | jget '["id"]')"

# =============================================================================
# GET /decisions, /decisions?type=, /decisions?pending=true, /decisions/<id>
# =============================================================================
list_all="$(curl -s "$BASE/decisions")"
assert "GET /decisions: both recorded decisions present" "2" "$(echo "$list_all" | jget '["decisions"]' | "$PY" -c "import ast,sys; print(len(ast.literal_eval(sys.stdin.read())))" 2>/dev/null || echo "$list_all" | "$PY" -c "import json,sys; print(len(json.load(sys.stdin)['decisions']))")"

list_filtered="$(curl -s "$BASE/decisions?type=session_attention")"
assert "GET /decisions?type=session_attention: only the session_attention decision" \
  "1" "$(echo "$list_filtered" | "$PY" -c "import json,sys; print(len(json.load(sys.stdin)['decisions']))")"

list_pending="$(curl -s "$BASE/decisions?pending=true")"
assert "GET /decisions?pending=true: both still pending before any complete call" \
  "2" "$(echo "$list_pending" | "$PY" -c "import json,sys; print(len(json.load(sys.stdin)['decisions']))")"

get1="$(curl -s "$BASE/decisions/$ID1")"
assert "GET /decisions/<id>: round-trips the id" "$ID1" "$(echo "$get1" | jget '["id"]')"

get_404_status="$(curl -s -o /dev/null -w '%{http_code}' "$BASE/decisions/no-such-id-at-all")"
assert "GET /decisions/<unknown id>: refused (400 -- iahp_server.py's central status map has no entry for no_such_decision, see report)" "400" "$get_404_status"
get_404_body="$(curl -s "$BASE/decisions/no-such-id-at-all")"
assert "GET /decisions/<unknown id>: error=no_such_decision" "no_such_decision" "$(echo "$get_404_body" | jget '["error"]')"

# =============================================================================
# THE PROOF VALUE: per-type option counts COMPUTED from the log, not declared.
# quarantine_adjudication was logged with 3 options (its declared cap, no signal either
# way); session_attention was logged with 3 options despite a declared cap of 20 -- the
# computed value must reflect the 3 actually written, never the 20 declared.
# =============================================================================
types1="$(curl -s "$BASE/decision-types")"
assert "GET /decision-types: quarantine_adjudication logged_max_options=3 after one decision" \
  "3" "$(echo "$types1" | "$PY" -c "import json,sys; d=json.load(sys.stdin); print([t for t in d['types'] if t['name']=='quarantine_adjudication'][0]['logged_max_options'])")"
assert "GET /decision-types: session_attention logged_max_options=3 (computed), not 20 (declared)" \
  "3" "$(echo "$types1" | "$PY" -c "import json,sys; d=json.load(sys.stdin); print([t for t in d['types'] if t['name']=='session_attention'][0]['logged_max_options'])")"
assert "GET /decisions: option_counts (list envelope) agrees with /decision-types" \
  "3" "$(echo "$list_all" | "$PY" -c "import json,sys; print(json.load(sys.stdin)['option_counts']['session_attention'])")"

# =============================================================================
# POST /decisions/<id>/complete — the ONLY way an outcome is ever attached, always a
# new call, never present on the original decision.
# =============================================================================
complete1="$(curl -s -X POST "$BASE/decisions/$ID1/complete" -d '{"outcome":"applied","observed_by":"human:shaun"}')"
assert "POST /decisions/<id>/complete: outcome attached" "applied" "$(echo "$complete1" | jget '["outcome"]')"

list_pending_after="$(curl -s "$BASE/decisions?pending=true")"
assert "GET /decisions?pending=true: completed decision drops out, the other stays pending" \
  "1" "$(echo "$list_pending_after" | "$PY" -c "import json,sys; print(len(json.load(sys.stdin)['decisions']))")"

complete_again_status="$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/decisions/$ID1/complete" -d '{"outcome":"applied again","observed_by":"human:shaun"}')"
assert "POST /decisions/<id>/complete twice: refused, not a silent overwrite" "400" "$complete_again_status"
complete_again_body="$(curl -s -X POST "$BASE/decisions/$ID1/complete" -d '{"outcome":"applied again","observed_by":"human:shaun"}')"
assert "POST /decisions/<id>/complete twice: error=already_completed" \
  "already_completed" "$(echo "$complete_again_body" | jget '["error"]')"

on_disk_lines="$(wc -l < "$LOG_PATH" | tr -d ' ')"
assert "the log on disk has one line per event (3 decisions attempted->2 recorded, 1 outcome) -- append-only, never rewritten" \
  "3" "$on_disk_lines"

# =============================================================================
# PROPERTY 3: no destructive verb, and this module reads no laya field to decide
# anything. Structural: no DELETE route exists in this module at all.
# =============================================================================
no_delete="$("$PY" -c "
import sys; sys.path.insert(0, '$HERE/../server')
import importlib.util
spec = importlib.util.spec_from_file_location('decisions', '$HERE/../server/server_routes/decisions.py')
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
print('DELETE' in {method for method, _p, _h in m.ROUTES})
")"
assert "server_routes/decisions.py declares no DELETE route" "False" "$no_delete"

# ABSENCE CHECK, over the FULL population this suite can state -- T-ABSENCE-POPULATION's
# half 1. The old version here greped only server_routes/*.py, and iahp-desktop/tests/test-server-
# decisionlog.sh's own check greped only server_*.py; neither looked at iahp_server.py,
# which builds the dispatch table and routes every request. Both suites now call the SAME
# _shared/lib.sh functions (server_population()/absence_control()) so they cannot drift
# back into stating different populations from each other.
if ! POPULATION=$(server_population "$HERE/../server"); then
  FAILED=$((FAILED+1)); printf '  FAIL  %s\n' "server_population() refused -- see stderr; the absence check below is skipped"
else
  POP_COUNT=$(wc -l <<<"$POPULATION" | tr -d ' ')
  echo "    population ($POP_COUNT files, every file the server loads): $(tr '\n' ' ' <<<"$POPULATION")"

  # Four declared carriers, named rather than inferred: server_decisionlog.py implements
  # laya_suggestion, server_routes/decisions.py (this part's own route module) exposes it
  # over HTTP. server_laya.py (E15.22) is laya's control panel — config, behavior, and the
  # maybe_consult() stub that decides whether to attach a suggestion — and
  # server_routes/laya.py is its HTTP exposure. All four are SUPPOSED to mention laya;
  # every other file in the population is not.
  CARRIERS="server_decisionlog.py server_routes/decisions.py server_laya.py server_routes/laya.py"
  CHECK_SET=$(comm -23 <(printf '%s\n' "$POPULATION") <(printf '%s\n' $CARRIERS | sort))
  CHECK_COUNT=$(wc -l <<<"$CHECK_SET" | tr -d ' ')

  echo
  echo "--- positive control: prove the SAME grep still catches a mention before trusting its silence ---"
  CONTROL_OUT=$(absence_control "$HERE/../server/server_board.py" "laya" "$ROOT/absence-control")
  CONTROL_RC=$?
  RED_LINE=$(grep '^RED:' <<<"$CONTROL_OUT")
  GREEN_LINE=$(grep '^GREEN:' <<<"$CONTROL_OUT")
  assert "RED: a planted laya mention in a scratch copy IS caught by the same grep" "RED:caught" "${RED_LINE:-RED:MISSING}"
  assert "GREEN: with the plant removed, the same copy goes clean under the same grep" "GREEN:clean" "${GREEN_LINE:-GREEN:MISSING}"
  if [[ "$CONTROL_RC" -ne 0 ]]; then
    FAILED=$((FAILED+1)); printf '  FAIL  %s\n' "absence_control() itself reported failure (rc=$CONTROL_RC) -- see stderr above"
  fi

  echo
  echo "--- the real result: the stated population minus its two declared carriers ---"
  laya_hits=$(cd "$HERE" && grep -il "laya" $CHECK_SET 2>/dev/null || true)
  if [[ -z "$laya_hits" ]]; then
    assert "zero of $CHECK_COUNT non-carrier files in the full population mention laya" "zero" "zero"
  else
    assert "zero of $CHECK_COUNT non-carrier files in the full population mention laya" "zero" "found in: $laya_hits"
  fi
fi

echo
echo "  ${PASSED} passed, ${FAILED} failed."
[[ "$FAILED" -eq 0 ]]
