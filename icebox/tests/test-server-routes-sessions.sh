#!/usr/bin/env bash
# test-server-routes-sessions — E15.13's per-part suite for sessions.py: a REAL server
# process, driven over real HTTP, against tmux fixtures THIS suite creates and reaps
# itself. SAFETY, ABSOLUTE: every session this suite touches is named within the
# family pattern below — it never issues a mutating tmux command against a session
# outside that pattern, and it snapshots the real sessions on this machine before and
# after to prove none of them moved (name-exact equality: an appearance, a
# disappearance and a rename must each show up — see the comparison below for why
# this is NOT a count and NOT a one-direction subset check).
#
# FILTERS AND SWEEPS BY FAMILY PATTERN, NOT BY THIS RUN'S OWN PID (mirrors
# _shared/test-server-send.sh's TESTPAT fix, 10548d5). A sweep/filter keyed on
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
SH="$HERE/iahp-server.sh"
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
kill_fixtures() {
  local n
  while IFS= read -r n; do
    [[ -n "$n" ]] && tmux kill-session -t "$n" >/dev/null 2>&1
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

# -- SAFETY SNAPSHOT: the real sessions on this machine, before we touch anything ----
# Excludes EVERY session matching $TESTPAT, not just this run's $PREFIX — a fixture
# left behind by an earlier, abnormally-killed run is still a fixture, not a real
# session, and must not leak into either side of the comparison below (see header).
real_sessions() { tmux list-sessions -F '#{session_name}' 2>/dev/null | grep -vE "$TESTPAT" | sort; }
real_before="$(real_sessions)"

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
# SAFETY: the real sessions on this machine are byte-identical before and after —
# EQUALITY, matching _shared/test-server-send.sh's own compare_real(). Deliberately
# NOT a count: 17 before and 17 after would pass while one real session was killed and
# a fixture left in its place, which is exactly the failure this guard exists to
# catch. This is sound here specifically BECAUSE real_sessions() excludes every
# session matching $TESTPAT from both snapshots, not just this run's own $PREFIX —
# a fixture from ANY run (this one or an earlier one that died abnormally) is
# filtered out before the comparison ever sees it, so it can never be mistaken for
# a real appearance or disappearance on either side.
# =============================================================================
real_after="$(real_sessions)"
assert "the real tmux sessions on this machine are byte-identical before/after" "$real_before" "$real_after"

leftover="$(tmux list-sessions -F '#{session_name}' 2>/dev/null | grep -E "$TESTPAT" || true)"
assert "no fixture session of ours survives this suite" "" "$leftover"

echo
echo "  ${PASSED} passed, ${FAILED} failed."
[[ "$FAILED" -eq 0 ]]
