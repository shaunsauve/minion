#!/usr/bin/env bash
# test-server-routes-sessions — E15.13's per-part suite for sessions.py: a REAL server
# process, driven over real HTTP, against tmux fixtures THIS suite creates and reaps
# itself. SAFETY, ABSOLUTE: every session this suite touches is named within the
# family pattern below — it never issues a mutating tmux command against a session
# outside that pattern, and it kills only through _shared/tmux-guard.sh, which refuses
# any name that is not its own.
#
# THE CLAIM ABOUT TMUX IS SCOPED TO THIS SUITE'S OWN ACTIONS, and that is a change. The
# old claim was "the real sessions on this machine are byte-identical before and after" —
# a fact about the WORLD, which another agent's session moves, and which no suite has any
# standing to assert. It reddened this suite for a reason that had nothing to do with the
# code. What is true, checkable, and about this suite alone: it left none of its own
# sessions behind, it killed nothing that was not its own, and it holds no kill that
# escaped the guard.
#
# FILTERS AND SWEEPS BY FAMILY PATTERN, NOT BY THIS RUN'S OWN PID (mirrors
# minion-watch/tests/test-server-send.sh's TESTPAT fix, 10548d5). A sweep/filter keyed on
# "${PREFIX}" (this run's own $$) can only ever recognise and reap the names THIS run
# just made. A fixture left behind by an earlier run that died abnormally (SIGKILL, a
# closed terminal, a harness timeout — none of which run an EXIT trap) carries a
# DIFFERENT pid and is then permanently invisible to both the filter and the sweep: it
# masquerades as a real session forever, failing the equality check on every future
# run regardless of that run's own correctness. Measured, in this exact file: a
# session named with a dead run's pid was still alive at the start of a later run and
# tripped the real-session guard — not because the guard was wrong, but because
# nothing recognised that name as one of ours. Membership in $TESTPAT is the proof of
# being a fixture, so both the filter and the sweep key on the pattern, not the pid.
#
# EMPTY IS A REFUSAL HERE TOO: if the server fails to start, this suite reports FAILED
# and exits nonzero rather than skipping quietly.
set -uo pipefail

TESTPAT='e1513test-'

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PY="${PYTHON_UNDER_TEST:-python3}"
SH="$HERE/../server/iahp-server.sh"
# THE PORT IS DECLARED, NOT GUESSED: `harness.agentPortRange` in `.agents.json`, proved free
# before it is returned, and never one of `harness.reservedPorts` — which is where the
# operator's own server lives. Twenty-three scripts each had their own base and span, every one
# commented "far from 4247", and one of them overflowed past 65535.
# shellcheck source=/dev/null
source "$HERE/harness-rung.sh"
PORT="$(harness_port)" || exit 2
                                 # on a high pid (OverflowError: bind(): port must be
                                 # 0-65535) -- the guard below makes that class of
                                 # mistake a loud refusal rather than a pid-dependent flake.
if (( PORT < 1 || PORT > 65535 )); then
  echo "test-server-routes-sessions: computed PORT=$PORT is not a valid port — refusing to start" >&2
  echo "  0 passed, 1 failed."
  exit 1
fi
# fixture-root.sh: refuse a fixture root that is, or is inside, a real checkout
. "$HERE/fixture-root.sh"
. "$HERE/tmux-guard.sh"
ROOT="$(fixture_mktemp server-routes-sessions test-server-routes-sessions)" || exit $?
FAILED=0; PASSED=0
SERVER_STARTED=0
PREFIX="${TESTPAT}$$"       # this run's own fixtures: still unique per-run (no two
SESSION="${PREFIX}-a"       # concurrent runs collide), but every teardown/filter
RENAMED="${PREFIX}-renamed" # below keys on $TESTPAT, not on $PREFIX, so a PAST run's
                             # debris is swept too, not just this run's own two names.

export IAHP_SERVER_PORT="$PORT"

# Sweeps every session matching $TESTPAT, not just this run's own $SESSION/$RENAMED —
# see the header comment for why keying on $PREFIX alone cannot reap another run's
# leftovers. Never touches a session outside the pattern, named or wildcarded: the kill
# goes through the guard, which refuses a name that is not ours and remembers the refusal.
kill_fixtures() {
  tmux_guard_sweep
  tmux_guard_reap_stale
}

cleanup() {
  if [[ "$SERVER_STARTED" == 1 ]]; then
    IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" "$SH" stop >/dev/null 2>&1 || true
  fi
  kill_fixtures
  rm -rf "$ROOT"
}
# EXIT alone does not survive SIGKILL (untrappable), but INT and TERM are what a
# Ctrl-C or a harness timeout actually sends, and relying on bash to chain an
# untrapped signal into the EXIT trap is implementation behaviour, not a guarantee.
# A run killed by a signal is exactly how today's leftover debris got created.
trap cleanup EXIT
trap 'cleanup; exit 130' INT
trap 'cleanup; exit 143' TERM

assert() {  # assert <label> <expected> <actual>
  if [[ "$2" == "$3" ]]; then PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"
  else FAILED=$((FAILED+1)); printf '  FAIL  %s — expected %s, got %s\n' "$1" "$2" "$3"; fi
}

jget() { "$PY" -c "import json,sys; d=json.load(sys.stdin); print(d$1)"; }

export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

# -- fixtures: the server's OWN repo, plus a managed project repo whose path becomes
# our fixture tmux session's cwd — "iahp-engaged" is cwd-membership, not naming. -------
FIXROOT="$ROOT/fixroot"
mkdir -p "$FIXROOT"
git init -q -b main "$FIXROOT"
git -C "$FIXROOT" config user.email t@t
git -C "$FIXROOT" config user.name t
echo seed > "$FIXROOT/f.txt"
git -C "$FIXROOT" add -A
git -C "$FIXROOT" commit -qm init

PROJECT="$ROOT/project"
mkdir -p "$PROJECT"
git init -q -b main "$PROJECT"
git -C "$PROJECT" config user.email t@t
git -C "$PROJECT" config user.name t
echo seed > "$PROJECT/f.txt"
git -C "$PROJECT" add -A
git -C "$PROJECT" commit -qm seed

cat > "$FIXROOT/.agents.json" <<JSON
{"server": {"port": $PORT, "staleAfterSeconds": 3600, "managed": ["$PROJECT"]}, "landing": {"branch": "main", "durable": ["main"]}}
JSON

export IAHP_SERVER_REPO="$FIXROOT"

# -- THE NAMES THIS SUITE OWNS -------------------------------------------------------------
# The own prefix is THIS RUN's, and every assertion is scoped to it: a concurrent run of
# this same suite has a different pid in its names, and a suite that treats another run's
# live fixture as its own will either report a phantom leftover or kill a stranger's
# fixture. The family is used for one thing only — reaping the debris an earlier run left
# behind when it died abnormally, and only when the process that owned it is gone.
tmux_guard_init "$PREFIX-" "$TESTPAT"

if "$SH" start; then
  SERVER_STARTED=1
else
  echo "test-server-routes-sessions: the server would not start — refusing to report any pass" >&2
  echo "  0 passed, 1 failed."
  exit 1
fi

BASE="http://127.0.0.1:$PORT"

# =============================================================================
# A hand-started session (never named to the server) appears, inside its managed
# project only — docs/EPICS.md § E15.4's own PROVEN BY.
# =============================================================================
tmux new-session -d -s "$SESSION" -c "$PROJECT"
sleep 0.2

sessions1="$(curl -s "$BASE/sessions")"
names="$(echo "$sessions1" | "$PY" -c "import json,sys; print(sorted(s['name'] for s in json.load(sys.stdin)['sessions']))")"
assert "GET /sessions: the hand-started fixture appears, and ONLY it" "['$SESSION']" "$names"

OUTSIDE="$ROOT/outside"
mkdir -p "$OUTSIDE"
tmux new-session -d -s "${PREFIX}-outside" -c "$OUTSIDE"
sleep 0.2
observed="$(curl -s "$BASE/sessions")"
obs_names="$(echo "$observed" | "$PY" -c "import json,sys; d=json.load(sys.stdin); print('fixture' if '$SESSION' in {s['name'] for s in d.get('observed', [])} else 'missing-fixture')")"
assert "GET /sessions observed: the managed fixture is in the dashboard list" "fixture" "$obs_names"
obs_out="$(echo "$observed" | "$PY" -c "import json,sys; d=json.load(sys.stdin); print('outside' if '${PREFIX}-outside' in {s['name'] for s in d.get('observed', [])} else 'missing-outside')")"
assert "GET /sessions observed: a session outside managed is on the dashboard" "outside" "$obs_out"
still="$(echo "$observed" | "$PY" -c "import json,sys; print(sorted(s['name'] for s in json.load(sys.stdin)['sessions']))")"
assert "GET /sessions: the outside session is not in the steer list" "['$SESSION']" "$still"
tmux_guard_kill "${PREFIX}-outside" >/dev/null

live1="$(curl -s "$BASE/sessions/$SESSION/liveness")"
assert "GET liveness: exists=True" "True" "$(echo "$live1" | jget '["exists"]')"
assert "GET liveness: pane_alive=True" "True" "$(echo "$live1" | jget '["pane_alive"]')"

# =============================================================================
# rename — touches the name table only, same pid/cwd underneath
# =============================================================================
rename1="$(curl -s -X POST "$BASE/sessions/$SESSION/rename" -d "{\"new\":\"$RENAMED\"}")"
assert "rename: renamed=true" "True" "$(echo "$rename1" | jget '["renamed"]')"
assert "rename: new name echoed back" "$RENAMED" "$(echo "$rename1" | jget '["new"]')"

rename_dup="$(curl -s -X POST "$BASE/sessions/$RENAMED/rename" -d "{\"new\":\"$RENAMED\"}")"
assert "rename: renaming to its own name is refused, with a reason" "False" "$(echo "$rename_dup" | jget '["renamed"]')"

# =============================================================================
# terminate is refused on dirty tracked work, with the reason read back —
# docs/EPICS.md § E15.4's one destructive verb, gated.
# =============================================================================
echo dirty > "$PROJECT/dirty.txt"
git -C "$PROJECT" add -A

refused="$(curl -s -X POST "$BASE/sessions/$RENAMED/terminate")"
assert "terminate on a dirty session: terminated=false" "False" "$(echo "$refused" | jget '["terminated"]')"
reason="$(echo "$refused" | jget '["reason"]')"
assert "terminate refusal: reason names the dirty tracked path count" "True" \
  "$([[ "$reason" == *"tracked path"* ]] && echo True || echo False)"

sessions_after_refusal="$(curl -s "$BASE/sessions" | "$PY" -c "import json,sys; print(sorted(s['name'] for s in json.load(sys.stdin)['sessions']))")"
assert "terminate refusal: the session is still in the inventory" "['$RENAMED']" "$sessions_after_refusal"

# =============================================================================
# clean the session, then terminate succeeds and the session leaves the inventory
# on the very next read — "externally killed disappears on the next read"
# (docs/EPICS.md § E15.4's own PROVEN BY), proven here via the server's own verb.
# =============================================================================
git -C "$PROJECT" -c user.email=t@t -c user.name=t commit -qm "clean the session"

ok_terminate="$(curl -s -X POST "$BASE/sessions/$RENAMED/terminate")"
assert "terminate on a clean session: terminated=true" "True" "$(echo "$ok_terminate" | jget '["terminated"]')"

sessions_after_terminate="$(curl -s "$BASE/sessions")"
assert "GET /sessions: empty immediately after terminate" "[]" \
  "$(echo "$sessions_after_terminate" | jget '["sessions"]')"

tmux has-session -t "$RENAMED" 2>/dev/null
assert "tmux itself: the session is actually gone, not just unlisted" "1" "$?"

# =============================================================================
# terminate / rename / liveness against a session that never existed — a
# structured answer, never a 500.
# =============================================================================
no_such="$(curl -s -w '\n%{http_code}' -X POST "$BASE/sessions/${PREFIX}-never-existed/terminate")"
no_such_status="$(echo "$no_such" | tail -1)"
no_such_body="$(echo "$no_such" | head -1)"
assert "terminate on a nonexistent session: still 200 (a structured answer, not a 404)" "200" "$no_such_status"
assert "terminate on a nonexistent session: terminated=false" "False" "$(echo "$no_such_body" | jget '["terminated"]')"

bad_start="$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/sessions" -d '{}')"
assert "POST /sessions with no body fields: 400, never a 500" "400" "$bad_start"

bad_rename="$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/sessions/${PREFIX}-never-existed/rename" -d '{}')"
assert "rename with no 'new' field: 400, never a 500" "400" "$bad_rename"

# =============================================================================
# SAFETY, SCOPED TO THIS SUITE'S OWN ACTIONS. The old check here compared the whole
# machine's tmux table before and after — name-exact equality, deliberately not a count,
# because 17 before and 17 after would pass while one real session was killed and a
# fixture left in its place. The reasoning about the TABLE was sound and the CLAIM was
# not: it was a fact about every other session on the machine, which another agent's
# session moves, and which this suite has no standing to assert and no way to keep
# still. What is true, checkable, and about this suite alone:
#
#   - it left none of its own sessions behind;
#   - every session it killed was one of its own;
#   - it holds no `tmux kill-session` that escaped the guard — the one way a suite could
#     still reach somebody else's session.
# =============================================================================
kill_fixtures
assert "no session of this suite survives" "" "$(tmux_guard_leftovers)"
assert "every tmux session this suite killed was its own" "" "$(tmux_guard_refusals)"
assert "this suite issues no raw tmux session-kill of its own" "" "$(tmux_guard_audit_source)"
# AND THE FIXTURE REALLY EXISTED — the scoped fact the old global compare stood in for.
# The session was renamed by the server and then terminated by the server, so both the
# old name and the new one must be gone from the table, not merely unlisted.
tmux has-session -t "$SESSION" 2>/dev/null
assert "the session this suite created is gone under its first name" "1" "$?"
tmux has-session -t "$RENAMED" 2>/dev/null
assert "the session this suite created is gone under its renamed name" "1" "$?"

echo
echo "  ${PASSED} passed, ${FAILED} failed."
[[ "$FAILED" -eq 0 ]]
