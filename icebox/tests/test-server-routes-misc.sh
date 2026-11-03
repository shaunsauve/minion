#!/usr/bin/env bash
# test-server-routes-misc — the five routes that had NO test reference at all, over real
# HTTP against a REAL server process.
#
#   POST   /config/reload          reload_config   (called by nothing outside its module)
#   GET    /questions              list_questions  (no client calls it)
#   GET    /sendlog/<repo>         get_sendlog     (the page calls it: api.ts:524)
#   GET    /daemons/<key>/log      get_log         (the page calls it: api.ts:483, state.ts:927)
#   GET    /@tswb/runtime/<rest>   get_tswb_runtime(the console mounts only @tswb/core)
#
# EACH ONE IS SETTLED BY A REAL HTTP RESPONSE AND BY THE SERVER'S OWN STATE, never by
# calling the route module in-process:
#
#   /config/reload   the config file the server re-read, and the digest it computed
#   /questions       the live tmux table the question was computed from
#   /sendlog/<repo>  the ledger FILE the server wrote the row into
#   /daemons/<k>/log the log FILE the daemon's own stdout was written into
#   /@tswb/runtime/  the fixture console tree the bytes were read from
#
# THE REAL ROUTES DIRECTORY, deliberately: this suite is the integration one. It needs the
# console module mounted ALONGSIDE the rest (a fixture console tree is served at
# /@tswb/runtime/), and the parts it reports are the whole set. The sibling suites that
# isolate a routes directory do so to keep a WIP module from failing them; this one is
# about the server as it ships.
#
# TMUX FIXTURES, THIS SUITE'S OWN, AND NOBODY ELSE'S. Two sessions are created, both
# inside this suite's own fixture project, both named within the family pattern below.
#
# EVERY ASSERTION ABOUT TMUX IN THIS SUITE IS SCOPED TO THE SESSIONS THIS SUITE CREATED.
# It used to snapshot the machine's WHOLE session table and compare the two snapshots for
# equality, which does not report on this suite at all: the table is machine-global, so one
# session created by an unrelated agent between the two snapshots turned the suite red.
# Measured: this suite went 57/1 in one run of three, and the assertion that failed was
# that one. The scoped form is in `_shared/tmux-scope.sh`, and the reason it can be scoped
# is that the teardown sweep is keyed on this suite's OWN prefix, so it cannot reach
# somebody else's session in the first place.
#
# EXIT CODES: 0 pass, 1 fail, 2 the guard could not run. NEVER green when it could not run.
set -uo pipefail

TESTPAT='routemisc'
# THE NAMESPACE this suite's session names carry, and the part of a name before THIS
# run's pid — which is what says WHOSE session it is. $OWNPREFIX is how a teardown
# sweep tells this run's fixtures from another run of this same suite's.
NAMESPACE='routemisc'
OWNPREFIX="${PREFIX%$$}"


HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PY="${PYTHON_UNDER_TEST:-python3}"
SH="$HERE/iahp-server.sh"
# THE PORT IS DECLARED, NOT GUESSED: `harness.agentPortRange` in `.agents.json`, proved free
# before it is returned, and never one of `harness.reservedPorts` — which is where the
# operator's own server (4247) lives.
# shellcheck source=/dev/null
source "$HERE/harness-rung.sh"
# shellcheck source=/dev/null
source "$HERE/tmux-scope.sh"
command -v curl >/dev/null 2>&1 || { echo "test-server-routes-misc: curl is not on PATH — the guard cannot run" >&2; exit 2; }
command -v tmux  >/dev/null 2>&1 || { echo "test-server-routes-misc: tmux is not on PATH — the guard cannot run" >&2; exit 2; }
PORT="$(harness_port)" || { echo "test-server-routes-misc: no free harness port — the guard cannot run" >&2; exit 2; }
if (( PORT < 1 || PORT > 65535 )); then
  echo "test-server-routes-misc: computed PORT=$PORT is not a valid port — refusing to start" >&2
  exit 2
fi
# The daemon port range, declared in the FIXTURE repo (not hardcoded in the server), four
# wide with BOTH ends reserved — the same shape _shared/test-server-daemons.sh uses.
LO=$(( PORT + 400 )); HI=$(( PORT + 403 ))
if (( HI > 65535 )); then LO=$(( PORT - 403 )); HI=$(( PORT - 400 )); fi
RESERVED="$LO $HI"
# fixture-root.sh: refuse a fixture root that is, or is inside, a real checkout
. "$HERE/fixture-root.sh"
ROOT="$(fixture_mktemp server-routes-misc test-server-routes-misc)" || exit $?
FAILED=0; PASSED=0; SERVER_STARTED=0; RED_STARTED=0
# The clock is reported, because a suite slow enough to skip is a gate that is not running.
START_S="$(date +%s)"
SPAWNED_PIDS=()
PREFIX="${TESTPAT}$$"
LIVE_SESSION="${PREFIX}-live"
DEAD_SESSION="${PREFIX}-dead"

export IAHP_SERVER_PORT="$PORT"

cleanup() {
  if [[ "$RED_STARTED" == 1 ]]; then
    IAHP_SERVER_REPO="$RED_ROOT" IAHP_SERVER_PORT="$RED_PORT" "$SH" stop >/dev/null 2>&1 || true
  fi
  if [[ "$SERVER_STARTED" == 1 ]]; then
    IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" "$SH" stop >/dev/null 2>&1 || true
  fi
  for pid in ${SPAWNED_PIDS[@]+"${SPAWNED_PIDS[@]}"}; do
    kill -TERM "$pid" 2>/dev/null
  done
  kill_fixtures
  rm -rf "$ROOT"
}
# Sweeps every session matching $TESTPAT, not just this run's own two names — a fixture
# left behind by a run that died abnormally carries a different pid and would otherwise
# masquerade as a real session for ever.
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
q() { printf '%s' "$1" | "$PY" -c 'import sys,urllib.parse; print(urllib.parse.quote(sys.stdin.read().strip(), safe=""))'; }

export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

# -- fixtures ---------------------------------------------------------------------------
FIXROOT="$ROOT/fixroot"
PROJECT="$ROOT/project"
CONSOLE="$ROOT/console"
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
{"server": {"port": $PORT, "staleAfterSeconds": 3600, "managed": ["$PROJECT"]},
 "landing": {"branch": "main", "durable": ["main"]},
 "harness": {"agentPortRange": [$LO, $HI], "reservedPorts": [$LO, $HI]}}
JSON

# A daemon recipe, so the daemons route has a real row and a real log file.
mkdir -p "$FIXROOT/log-daemon/watched"
printf -- '---\nname: log-daemon\n---\n' > "$FIXROOT/log-daemon/SKILL.md"
echo one > "$FIXROOT/log-daemon/watched/file.txt"
cat > "$FIXROOT/log-daemon/daemon.json" <<JSON
{
  "daemons": [
    {
      "id": "log-daemon",
      "command": ["$PY", "-c", "import sys,time; sys.stdout.write('DAEMON-LOG-MARKER\\n'); sys.stdout.flush(); time.sleep(600)", "--port", "{port}"],
      "cwd": ".",
      "watch": ["watched"]
    }
  ]
}
JSON

# A console tree of our OWN — never this repo's console/dist, which another session may
# be rewriting (the reason _shared/test-server-routes-console.sh builds its own).
mkdir -p "$CONSOLE/public" "$CONSOLE/dist" \
         "$CONSOLE/node_modules/@tswb/core/dist" "$CONSOLE/node_modules/@tswb/core/css" \
         "$CONSOLE/node_modules/@tswb/runtime/dist" "$CONSOLE/node_modules/@tswb/runtime/css"
echo '<!DOCTYPE html><title>fixture console</title>' > "$CONSOLE/index.html"
echo '.fixture { color: red }'                        > "$CONSOLE/public/console.css"
echo 'export const FIXTURE_APP = 1'                   > "$CONSOLE/dist/main.js"
echo 'export const FIXTURE_CORE = 1'                  > "$CONSOLE/node_modules/@tswb/core/dist/index.js"
echo ':root { --fixture: 1 }'                         > "$CONSOLE/node_modules/@tswb/core/css/tokens.css"
echo 'export const FIXTURE_CORE_SHADOW = 1'           > "$CONSOLE/node_modules/@tswb/core/index.js"
echo 'export const FIXTURE_RUNTIME_DIST = 1'          > "$CONSOLE/node_modules/@tswb/runtime/dist/index.js"
echo 'export const FIXTURE_RUNTIME_SHADOW = 1'        > "$CONSOLE/node_modules/@tswb/runtime/index.js"
echo ':root { --runtime-fixture: 1 }'                 > "$CONSOLE/node_modules/@tswb/runtime/css/tokens.css"
echo 'not a type this server declares'                > "$CONSOLE/public/thing.exe"
# A secret OUTSIDE the console tree, so "leaves its mount" is a claim about this file
# rather than about a 404 that would have happened anyway.
echo "OUTSIDE-THE-MOUNT" > "$ROOT/outside.txt"

export IAHP_SERVER_REPO="$FIXROOT"
export IAHP_CONSOLE_DIR="$CONSOLE"

PROJECT_RESOLVED="$("$PY" -c "import os; print(os.path.realpath('$PROJECT'))")"
PROJECT_Q="$(q "$PROJECT_RESOLVED")"
DAEMON_KEY="$FIXROOT/log-daemon::log-daemon"
DAEMON_KEY_Q="$(q "$DAEMON_KEY")"
LEDGER="$PROJECT_RESOLVED/.git/iahp-sendlog.jsonl"
RUNTIME="$FIXROOT/.git/iahp-server"

# -- SAFETY: the sweep may only reach THIS SUITE's own namespace ------------------------
# The teardown below kills every session matching $TESTPAT, so a pattern that reached
# further would be a sweep that could kill ANOTHER AGENT'S session — the one harm no
# assertion can see, because it lands on somebody else's table. Asserted, not commented.
assert "the teardown sweep reaches only this suite's own namespace" "True" \
  "$(tmux_scope_owned_only "$TESTPAT" "$NAMESPACE" && echo True || echo False)"

# -- start: EMPTY IS A REFUSAL applies to the suite itself --------------------------------
if "$SH" start; then
  SERVER_STARTED=1
else
  echo "test-server-routes-misc: the server would not start — refusing to report any pass" >&2
  echo "  0 passed, 1 failed."
  exit 1
fi

BASE="http://127.0.0.1:$PORT"
SERVER_PID="$(api "$BASE/health" | jget '["pid"]')"

# =============================================================================
# /health — the parts are what the loader actually imported.
# =============================================================================
assert "GET /health: parts carries E15.25 (the console module is mounted)" "True" \
  "$(api "$BASE/health" | "$PY" -c "import json,sys; print('E15.25' in json.load(sys.stdin)['parts'])")"
assert "GET /health: parts carries E15.29 (the questions module is mounted)" "True" \
  "$(api "$BASE/health" | "$PY" -c "import json,sys; print('E15.29' in json.load(sys.stdin)['parts'])")"

# =============================================================================
# POST /config/reload — the route nothing outside its own module called.
#
# WHAT IT PROVES: every request already re-reads the config, and this endpoint is the
# one that SAYS so — it forces a fresh read and names the keys that actually changed
# against the last-observed snapshot. So the settlement is: change the config FILE,
# reload, and the answer must NAME the key — plus the new value must be the one the
# server then serves.
#
# THE RACE, AND WHY THE HELPER BELOW RETRIES. The server's daemon watcher re-resolves
# the config once a second, and a re-resolve IS a re-read — so a change made more than
# a millisecond before the reload may already be in the snapshot the reload compares
# against, and the reload would honestly report "nothing changed". The helper therefore
# writes a NEW value and reloads in the same process, and retries a few times. Each
# attempt writes a different value, so every attempt is a genuine change against the
# snapshot; the assertion is about the route reporting a change, and the retry is about
# the WATCHER's clock, not about the route's behaviour.
# =============================================================================
reload0="$(api -X POST "$BASE/config/reload" -d '{}')"
assert "POST /config/reload: reloaded=true" "True" "$(echo "$reload0" | jget '["reloaded"]')"
assert "POST /config/reload: nothing had changed yet, so nothing is named" "[]" \
  "$(echo "$reload0" | jget '["changed"]')"

RELOAD_OUT="$("$PY" - "$FIXROOT/.agents.json" "$PORT" <<'PY'
import json, os, sys, urllib.request
agents, port = sys.argv[1], sys.argv[2]
for i in range(1, 6):
    value = 3600 + i
    data = json.load(open(agents))
    data["server"]["staleAfterSeconds"] = value
    tmp = agents + ".tmp"
    with open(tmp, "w") as fh:
        json.dump(data, fh)
    os.replace(tmp, agents)
    req = urllib.request.Request(f"http://127.0.0.1:{port}/config/reload",
                                 data=b"{}", method="POST")
    with urllib.request.urlopen(req) as r:
        body = json.load(r)
    if "staleAfterSeconds" in (body.get("changed") or []):
        print(json.dumps({"ok": True, "attempts": i, "changed": body["changed"],
                          "digest": body["digest"], "value": value}))
        sys.exit(0)
print(json.dumps({"ok": False, "attempts": 5, "changed": None}))
sys.exit(1)
PY
)"
RELOAD_RC=$?
assert "POST /config/reload: a changed config file is NAMED by the reload" "True" \
  "$(echo "$RELOAD_OUT" | "$PY" -c "import json,sys; print(json.load(sys.stdin).get('ok'))")"
RELOAD_VALUE="$(echo "$RELOAD_OUT" | "$PY" -c "import json,sys; print(json.load(sys.stdin).get('value'))")"
RELOAD_DIGEST="$(echo "$RELOAD_OUT" | "$PY" -c "import json,sys; print(json.load(sys.stdin).get('digest'))")"

# THE SERVER'S OWN STATE: the value the reload reported is the value the server now
# serves, and the digest the reload returned is the digest GET /config reports.
assert "POST /config/reload: the reloaded value is the one the server serves" "$RELOAD_VALUE" \
  "$(api "$BASE/config" | jget '["config"]["staleAfterSeconds"]')"
assert "POST /config/reload: the reload's digest is the digest the server serves" "$RELOAD_DIGEST" \
  "$(api "$BASE/config" | jget '["digest"]')"

# AND IT IS IDEMPOTENT: a second reload with nothing changed names nothing.
reload1="$(api -X POST "$BASE/config/reload" -d '{}')"
assert "POST /config/reload: a second reload with no change names nothing" "[]" \
  "$(echo "$reload1" | jget '["changed"]')"
assert "POST /config/reload: the digest is unchanged by a no-op reload" "$RELOAD_DIGEST" \
  "$(echo "$reload1" | jget '["digest"]')"

# A body that is not JSON is refused by the dispatcher, never a 500.
bad_body="$(api -X POST "$BASE/config/reload" -d 'not json at all')"
assert "POST /config/reload with a body that is not JSON: 400, not a 500" "bad_request" \
  "$(echo "$bad_body" | jget '["error"]')"

# =============================================================================
# GET /questions — the route no client calls.
#
# An EMPTY LIST IS THE CORRECT AND COMMON ANSWER (the module's own words): a clean repo
# with a healthy session has nothing to decide. So the first assertion is that the empty
# answer is given, and the SECOND is a real question — raised by a live signal read off
# the machine: a session whose pane is dead.
#
# THE FIXTURE, and why it is two panes. `inventory()` keeps a session when ANY pane's cwd
# is inside a managed root, and `liveness()` reports the ACTIVE pane. A single dead pane
# has no cwd at all (tmux reports an empty `pane_current_path` for it), so a one-pane dead
# session is invisible to the inventory and no question is raised about it. Two panes —
# one live, in the managed project, and one dead and active — satisfy both rules, and
# that is the shape the question is actually about.
# =============================================================================
questions0="$(api "$BASE/questions")"
assert "GET /questions: 200" "200" "$(api -o /dev/null -w '%{http_code}' "$BASE/questions")"
assert "GET /questions: a clean machine has NO questions (an empty list is the answer)" "[]" \
  "$(echo "$questions0" | jget '["questions"]')"
assert "GET /questions: the idle threshold is reported" "1800" "$(echo "$questions0" | jget '["idle_seconds"]')"

# The live session runs /bin/sh DELIBERATELY. The turn-boundary predicate asks the
# session's foreground process group whether anything but the shell is running, and the
# operator's own login shell here runs a prompt engine in that group — which the
# predicate (correctly) reads as "a command is running", so a send into a session running
# the login shell waits out its whole timeout. A plain sh is idle from the first second.
tmux new-session -d -s "$LIVE_SESSION" -c "$PROJECT_RESOLVED" /bin/sh
tmux new-session -d -s "$DEAD_SESSION" -c "$PROJECT_RESOLVED" /bin/sh
tmux set-option -t "$DEAD_SESSION" remain-on-exit on
tmux split-window -t "$DEAD_SESSION:0" -c "$PROJECT_RESOLVED" /bin/sh
tmux respawn-pane -k -t "$DEAD_SESSION:0.1" "true"
sleep 0.4
tmux select-pane -t "$DEAD_SESSION:0.1"

# SCOPED: the two sessions THIS suite created, by name. This is the assertion the
# machine-global one was reaching for, asked of the suite's OWN sessions — and it is
# asked of each of them separately, so "one of mine is missing" is visible rather than
# hidden inside a set comparison.
assert "the live session this suite created exists" "True" \
  "$(tmux_scope_alive "$LIVE_SESSION" && echo True || echo False)"
assert "the dead session this suite created exists" "True" \
  "$(tmux_scope_alive "$DEAD_SESSION" && echo True || echo False)"

questions1="$(api "$BASE/questions")"
assert "GET /questions: a dead pane raises exactly one question" "1" \
  "$(echo "$questions1" | "$PY" -c "import json,sys; print(len(json.load(sys.stdin)['questions']))")"
assert "GET /questions: the question is the session-attention one" "session_attention" \
  "$(echo "$questions1" | jget '["questions"][0]["type"]')"
assert "GET /questions: the question asks which session wants attention" "which session wants attention" \
  "$(echo "$questions1" | jget '["questions"][0]["subject"]')"
assert "GET /questions: the options are the live sessions" "True" \
  "$(echo "$questions1" | "$PY" -c "import json,sys; print('$DEAD_SESSION' in json.load(sys.stdin)['questions'][0]['options'])")"
assert "GET /questions: the reason names the dead pane" "True" \
  "$(echo "$questions1" | "$PY" -c "import json,sys; print('not running' in json.load(sys.stdin)['questions'][0]['because'])")"

# =============================================================================
# GET /sendlog/<repo> — the ledger, readable.
#
# THE ROW IS WRITTEN BY THE SERVER, THROUGH THE SERVER'S OWN ROUTE. `POST /inject` is
# the one path that writes a ledger row, and it writes it BEFORE any delivery is
# attempted (server_sendlog.py: "Build the record first and the send second"), so the
# row exists whether or not the delivery lands. That row is then read back over HTTP by
# the route under test — and the sender it carries is the SERVER PROCESS's own pid, which
# is read from /health and compared.
# =============================================================================
sendlog0="$(api "$BASE/sendlog/$PROJECT_Q")"
assert "GET /sendlog/<repo>: the repo is echoed" "$PROJECT_RESOLVED" "$(echo "$sendlog0" | jget '["repo"]')"
assert "GET /sendlog/<repo>: no session filter yet" "None" "$(echo "$sendlog0" | jget '["session"]')"
assert "GET /sendlog/<repo>: the ledger is empty to begin with" "[]" "$(echo "$sendlog0" | jget '["rows"]')"
assert "GET /sendlog/<repo>: the cap is reported" "50" "$(echo "$sendlog0" | jget '["truncated_at"]')"

LEDGER_TEXT="ledger-route-probe-text"
inject="$(api -X POST "$BASE/inject" \
  -d "{\"project\": \"$PROJECT_RESOLVED\", \"session\": \"$LIVE_SESSION\", \"text\": \"$LEDGER_TEXT\"}")"

sendlog1="$(api "$BASE/sendlog/$PROJECT_Q")"
assert "GET /sendlog/<repo>: the row the server wrote is readable" "1" \
  "$(echo "$sendlog1" | "$PY" -c "import json,sys; print(len(json.load(sys.stdin)['rows']))")"
assert "GET /sendlog/<repo>: the row carries the text that was sent" "$LEDGER_TEXT" \
  "$(echo "$sendlog1" | jget '["rows"][0]["content"]')"
assert "GET /sendlog/<repo>: the row names the session it was sent to" "$LIVE_SESSION" \
  "$(echo "$sendlog1" | jget '["rows"][0]["session"]["name_at_send"]')"
assert "GET /sendlog/<repo>: the row's sender is THIS SERVER PROCESS" "$SERVER_PID" \
  "$(echo "$sendlog1" | jget '["rows"][0]["sender"]["pid"]')"
assert "GET /sendlog/<repo>: the sender is attributed to the current process" "current_process" \
  "$(echo "$sendlog1" | jget '["rows"][0]["sender"]["via"]')"

# THE SERVER'S OWN STATE: the ledger FILE the server wrote holds the row.
if [[ -f "$LEDGER" ]]; then
  PASSED=$((PASSED+1)); printf '  ok    GET /sendlog/<repo>: the ledger file holds the row\n'
else
  FAILED=$((FAILED+1)); printf '  FAIL  GET /sendlog/<repo>: no ledger file at %s\n' "$LEDGER"
fi
assert "the ledger file holds the row the route reported" "True" \
  "$(grep -q "$LEDGER_TEXT" "$LEDGER" 2>/dev/null && echo True || echo False)"

# THE SESSION FILTER — the detail panel asks for one session's rows.
sendlog_filtered="$(api "$BASE/sendlog/$PROJECT_Q?session=$LIVE_SESSION")"
assert "GET /sendlog/<repo>?session=<name>: the row is returned" "1" \
  "$(echo "$sendlog_filtered" | "$PY" -c "import json,sys; print(len(json.load(sys.stdin)['rows']))")"
assert "GET /sendlog/<repo>?session=<name>: the filter is echoed" "$LIVE_SESSION" \
  "$(echo "$sendlog_filtered" | jget '["session"]')"
sendlog_other="$(api "$BASE/sendlog/$PROJECT_Q?session=no-such-session")"
assert "GET /sendlog/<repo>?session=<a name that was never sent to>: no rows" "[]" \
  "$(echo "$sendlog_other" | jget '["rows"]')"

# THE LIMIT — it lowers the cap and nothing raises it.
sendlog_limit="$(api "$BASE/sendlog/$PROJECT_Q?limit=1")"
assert "GET /sendlog/<repo>?limit=1: the cap is lowered" "1" "$(echo "$sendlog_limit" | jget '["truncated_at"]')"
sendlog_big="$(api "$BASE/sendlog/$PROJECT_Q?limit=999")"
assert "GET /sendlog/<repo>?limit=999: the cap is NOT raised" "50" "$(echo "$sendlog_big" | jget '["truncated_at"]')"
sendlog_bad="$(api "$BASE/sendlog/$PROJECT_Q?limit=not-a-number")"
assert "GET /sendlog/<repo>?limit=<not a number>: 400, not a 500" "bad_request" \
  "$(echo "$sendlog_bad" | jget '["error"]')"

# A real repo with no ledger at all is an empty list, not an error. (A path that is not
# a repo at all is a DIFFERENT fact — and see the next assertion for what the server
# actually does with it.)
sendlog_none="$(api "$BASE/sendlog/$(q "$FIXROOT")")"
assert "GET /sendlog/<a repo with no ledger>: 200 with no rows" "[]" \
  "$(echo "$sendlog_none" | jget '["rows"]')"
# A PATH THAT IS NOT A REPOSITORY IS A BAD REQUEST, NOT A 500.
#
# This asserted the DEFECT for a while: `server_sendlog.git_common_dir()` raised a plain
# RuntimeError, which the dispatcher cannot map, so the route answered 500 write_failed —
# where the sibling resolver (`server_registry.git_common_dir`) raises ApiError and the
# same server answers 400. The route's own declared ERRORS set is {"bad_request"}, so the
# 500 was outside its contract as well as wrong.
#
# The characterisation was written to make the fix VISIBLE rather than absorbed: when the
# route was fixed, this assertion went red. It is now the assertion of the fixed behaviour,
# and the red-proof below re-proves the check can still fail.
sendlog_not_a_repo="$(api "$BASE/sendlog/$(q "$ROOT/no-such-repo")")"
assert "GET /sendlog/<a path that is not a repo>: 400 bad_request — a typed error, the same answer the sibling registry resolver gives" \
  "bad_request" "$(echo "$sendlog_not_a_repo" | jget '["error"]')"
assert "GET /sendlog/<a path that is not a repo>: the detail says why, in a sentence" \
  "True" "$(echo "$sendlog_not_a_repo" | jget '["detail"]' | grep -qi 'git repository' && echo True || echo False)"

# =============================================================================
# GET /daemons/<key>/log — the daemon's own combined output.
#
# The daemon is started THROUGH THE ROUTE (`POST /daemons/<key>/start`), so the log file
# is a real process's real stdout, and the route's answer is read back over HTTP.
# =============================================================================
start_out="$(api -X POST "$BASE/daemons/$DAEMON_KEY_Q/start" -d '{}')"
assert "POST /daemons/<key>/start: the daemon started" "True" \
  "$(echo "$start_out" | jget '["started"]')"
DAEMON_PID="$(echo "$start_out" | jget '["pid"]')"
[[ "$DAEMON_PID" != "None" && -n "$DAEMON_PID" ]] && SPAWNED_PIDS+=("$DAEMON_PID")
sleep 0.6

log1="$(api "$BASE/daemons/$DAEMON_KEY_Q/log")"
assert "GET /daemons/<key>/log: the key is echoed" "$DAEMON_KEY" "$(echo "$log1" | jget '["key"]')"
assert_contains "GET /daemons/<key>/log: the daemon's own output is in the tail" \
  "DAEMON-LOG-MARKER" "$(echo "$log1" | jget '["log"]')"

# THE SERVER'S OWN STATE: the log FILE the daemon's stdout was written into.
LOG_FILE="$RUNTIME/daemon-logs/$(printf '%s' "$DAEMON_KEY" | "$PY" -c 'import sys,re; print(re.sub(r"[^A-Za-z0-9._-]", "_", sys.stdin.read().strip()))').log"
if [[ -f "$LOG_FILE" ]]; then
  PASSED=$((PASSED+1)); printf '  ok    GET /daemons/<key>/log: the log file exists\n'
else
  FAILED=$((FAILED+1)); printf '  FAIL  GET /daemons/<key>/log: no log file at %s\n' "$LOG_FILE"
fi
assert_contains "the log file holds the daemon's own output" "DAEMON-LOG-MARKER" \
  "$(cat "$LOG_FILE" 2>/dev/null || true)"

# A daemon that does not exist is a structured answer, not a 404.
log_unknown="$(api "$BASE/daemons/$(q "$ROOT/no-such-daemon::no-such-daemon")/log")"
assert "GET /daemons/<an unknown key>/log: 200 with an empty log" "" \
  "$(echo "$log_unknown" | jget '["log"]')"
assert "GET /daemons/<an unknown key>/log: the key is echoed" "True" \
  "$(echo "$log_unknown" | "$PY" -c "import json,sys; print(json.load(sys.stdin)['key'].endswith('no-such-daemon'))")"

api -X POST "$BASE/daemons/$DAEMON_KEY_Q/stop" -d '{}' >/dev/null
sleep 0.3

# =============================================================================
# GET /@tswb/runtime/<rest> — the mount the console does not use.
#
# The mount table is [package/dist, package-root] and ORDER IS THE RULE (no path
# inspection), so the same file name in both places must resolve to dist — and a name
# that is only in the package root must still be served.
# =============================================================================
rt1="$(api "$BASE/@tswb/runtime/index.js")"
assert "GET /@tswb/runtime/index.js: the dist build is served" "True" \
  "$(echo "$rt1" | "$PY" -c "import sys; print('FIXTURE_RUNTIME_DIST' in sys.stdin.read())")"
assert_not_contains "GET /@tswb/runtime/index.js: dist wins over the package root" \
  "FIXTURE_RUNTIME_SHADOW" "$rt1"
assert "GET /@tswb/runtime/index.js: it is javascript" "text/javascript; charset=utf-8" \
  "$(api -o /dev/null -w '%{content_type}' "$BASE/@tswb/runtime/index.js")"

rt_css="$(api "$BASE/@tswb/runtime/css/tokens.css")"
assert "GET /@tswb/runtime/css/tokens.css: the package root is the fallback" "True" \
  "$(echo "$rt_css" | "$PY" -c "import sys; print('--runtime-fixture' in sys.stdin.read())")"
assert "GET /@tswb/runtime/css/tokens.css: it is css" "text/css; charset=utf-8" \
  "$(api -o /dev/null -w '%{content_type}' "$BASE/@tswb/runtime/css/tokens.css")"

assert "GET /@tswb/runtime/<a file that is not there>: 404" "404" \
  "$(api -o /dev/null -w '%{http_code}' "$BASE/@tswb/runtime/nope.js")"

# A path that LEAVES its mount is refused with a sentence, and the refused body leaks
# nothing. Percent-encoded so curl cannot normalise it away client-side.
ESCAPED="/@tswb/runtime/..%2F..%2F..%2F..%2F..%2Foutside.txt"
assert "a path that leaves the @tswb/runtime mount is refused" "400" \
  "$(api -o /dev/null -w '%{http_code}' "$BASE$ESCAPED")"
assert_contains "…and says so" "leaves /@tswb/runtime/" "$(api "$BASE$ESCAPED")"
assert_not_contains "…and the refused body leaked the file" "OUTSIDE-THE-MOUNT" "$(api "$BASE$ESCAPED")"

# =============================================================================
# SAFETY, SCOPED TO THIS SUITE'S OWN SESSIONS. It used to snapshot the machine's WHOLE
# session table and compare the two snapshots for equality — an assertion that reported
# on the machine rather than on this suite, because the table is global and another
# agent's session appearing between the two snapshots reddened it. What it reached for
# is asked of the suite's OWN sessions instead, and asked of each of them by name.
# =============================================================================
# Our own fixtures are reaped HERE, not left to the EXIT trap, so the assertion below is
# about this run's state rather than about what cleanup will do in a moment.
kill_fixtures
sleep 0.2
leftover="$(tmux_scope_live "$TESTPAT")"
assert "no fixture session of ours survives this suite" "" "$leftover"
assert "the count of this suite's own surviving sessions is zero" "0" "$(tmux_scope_count "$TESTPAT")"

# =============================================================================
# RED-PROOF — this suite's assertions CAN go red, and here is the proof, every run.
#
# A guard that cannot fail is not a guard. This block starts a SECOND server whose copy
# of the route modules carries ONE deliberate mutation, and then asserts that the
# mutation IS visible — which is exactly what the suite's own assertion above forbids.
# If the mutation ever stopped applying (the source moved, the line was reworded), this
# block fails LOUDLY, because a red-proof that silently stopped mutating proves nothing
# at all.
#
# THE MUTATION: the sendlog route's session filter is dropped, so a detail panel asking
# about one session is shown every session's rows. A route that answers the wrong
# question is the class of defect this suite exists to catch, so it is the one used here.
# =============================================================================
RED_PORT="$(harness_port "$(( $$ + 7 ))")" || { echo "test-server-routes-misc: no second harness port — the red-proof cannot run" >&2; exit 2; }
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
cp "$HERE/server_routes/"*.py "$RED_ROUTES/"

if "$PY" - "$RED_ROUTES/sendlog.py" <<'PY'
import sys
path = sys.argv[1]
src = open(path).read()
old = '        rows = [r for r in rows if r.get("session", {}).get("name_at_send") == session]'
new = '        rows = [r for r in rows]  # MUTANT: the session filter is gone'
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
  RED_ROWS="$(api "$REDBASE/sendlog/$PROJECT_Q?session=no-such-session")"
  assert "red-proof: the MUTANT route returns a row for a session that was NEVER sent to" "True" \
    "$(echo "$RED_ROWS" | "$PY" -c "import json,sys; print(len(json.load(sys.stdin)['rows']) > 0)")"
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
