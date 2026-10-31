#!/usr/bin/env bash
# test-server-routes-sessions — E15.13's per-part suite for sessions.py: a REAL server
# process, driven over real HTTP, against tmux fixtures THIS suite creates and reaps
# itself. SAFETY, ABSOLUTE: every session this suite touches is named within the
# family pattern below — it never issues a mutating tmux command against a session
# outside that pattern, and every assertion it makes about tmux is about the sessions
# IT CREATED, named one at a time.
#
# WHY NOT THE MACHINE'S WHOLE SESSION TABLE, WHICH IS WHAT IT USED TO COMPARE. The table
# is machine-global: one table holds the operator's sessions, every other agent's, and
# this suite's fixtures. An assertion of the form "the whole table is byte-identical
# before and after" therefore reports on the MACHINE, not on this suite, and one
# unrelated session appearing between the two snapshots turns it red — measured, this
# suite was red in a full run for exactly that reason. The scoped form is in
# `_shared/tmux-scope.sh`: this suite's own fixtures exist while it needs them, and none
# of them survives its teardown.
#
# FILTERS AND SWEEPS BY FAMILY PATTERN, NOT BY THIS RUN'S OWN PID (mirrors
# _shared/test-server-send.sh's TESTPAT fix, 10548d5). A sweep/filter keyed on
# "${PREFIX}" (this run's own $$) can only ever recognise and reap the names THIS run
# just made. A fixture left behind by an earlier run that died abnormally (SIGKILL, a
# closed terminal, a harness timeout — none of which run an EXIT trap) carries a
# DIFFERENT pid and is then permanently invisible to both the filter and the sweep: it
# masquerades as a real session forever, and a count of the whole machine would then
# report it as somebody else's. Measured, in this exact file: a session named with a
# dead run's pid was still alive at the start of a later run. Membership in $TESTPAT is
# the proof of being a fixture, so both the filter and the sweep key on the pattern, not
# the pid.
#
# EMPTY IS A REFUSAL HERE TOO: if the server fails to start, this suite reports FAILED
# and exits nonzero rather than skipping quietly.
set -uo pipefail

TESTPAT='e1513test-'
# THE NAMESPACE this suite's session names carry, and the part of a name before THIS
# run's pid — which is what says WHOSE session it is. $OWNPREFIX is how a teardown
# sweep tells this run's fixtures from another run of this same suite's.
NAMESPACE='e1513test-'
OWNPREFIX="${PREFIX%$$}"


HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PY="${PYTHON_UNDER_TEST:-python3}"
SH="$HERE/iahp-server.sh"
# THE PORT IS DECLARED, NOT GUESSED: `harness.agentPortRange` in `.agents.json`, proved free
# before it is returned, and never one of `harness.reservedPorts` — which is where the
# operator's own server lives. Twenty-three scripts each had their own base and span, every one
# commented "far from 4247", and one of them overflowed past 65535.
# shellcheck source=/dev/null
source "$HERE/harness-rung.sh"
# shellcheck source=/dev/null
source "$HERE/tmux-scope.sh"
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
# leftovers. Never touches a session outside the pattern, named or wildcarded.
# THE SWEEP REAPS WHAT THIS RUN OWNS, AND DEBRIS, AND NOTHING ELSE. A session whose
# owning run is STILL RUNNING belongs to another run of this same suite, and one run
# must never destroy another run's fixtures.
kill_fixtures() {
  local n
  while IFS= read -r n; do
    [[ -n "$n" ]] || continue
    tmux_scope_reapable "$n" "$OWNPREFIX" "$$" || continue
    tmux kill-session -t "$n" >/dev/null 2>&1
  done < <(tmux list-sessions -F '#{session_name}' 2>/dev/null | grep -E "$TESTPAT")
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

# -- SAFETY: the sweep may only reach THIS SUITE's own namespace ------------------------
# The teardown below kills every session matching $TESTPAT, so a pattern that reached
# further would be a sweep that could kill ANOTHER AGENT'S session — the one harm no
# assertion can see, because it lands on somebody else's table. Asserted, not commented.
assert "the teardown sweep reaches only this suite's own namespace" "True" \
  "$(tmux_scope_owned_only "$TESTPAT" "$NAMESPACE" && echo True || echo False)"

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

# SCOPED: the session THIS suite created, asked about by name. The server moved it from
# $SESSION to $RENAMED, so the name it now answers to is the one asserted — the suite's
# own fixture, not the machine's table.
assert "the session this suite created exists under the name the server gave it" "True" \
  "$(tmux_scope_alive "$RENAMED" && echo True || echo False)"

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
# SAFETY, SCOPED TO THIS SUITE'S OWN SESSIONS. It used to compare the machine's WHOLE
# session table before and after, byte for byte — an assertion that reported on the
# machine rather than on this suite, because the table is global and another agent's
# session appearing between the two snapshots reddened it. What it reached for is asked
# of the sessions THIS SUITE CREATED, named one at a time: the fixture exists while the
# suite needs it (above, under the name the server gave it), and none of this suite's
# sessions survives its teardown.
# =============================================================================
leftover="$(tmux_scope_live "$TESTPAT")"
assert "no fixture session of ours survives this suite" "" "$leftover"
assert "the count of this suite's own surviving sessions is zero" "0" "$(tmux_scope_count "$TESTPAT")"

echo
echo "  ${PASSED} passed, ${FAILED} failed."
[[ "$FAILED" -eq 0 ]]
