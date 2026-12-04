#!/usr/bin/env bash
# test-server-routes-inject — E15.19. A real server process, driven over HTTP, against
# tmux sessions this suite creates and reaps. Delivery goes through POST /inject, which
# calls server_send.send_text (dry_run false). The suite does not send by calling
# server_send itself, and it does not type the payload with tmux send-keys.
#
# SAFETY: every session this suite mutates matches $TESTPAT. The guard is
# _shared/tmux-guard.sh: this suite kills only through it, and it refuses a name that is
# not this suite's own. The OLD guard compared the whole machine's tmux table before and
# after, which is a fact about the WORLD — another agent's session appearing mid-run
# reddened this suite (9/1 in the acceptance run) and the failure had nothing to do with
# what the suite was testing. Membership in $TESTPAT is the proof of being a fixture, so
# the sweep keys on the PATTERN, not on this run's pid: a sweep keyed on the pid would
# leave an earlier run's fixture behind for ever (test-server-routes-sessions.sh).
#
# The Claude session is `claude` with --strict-mcp-config and --permission-mode plan.
# A default `claude` on this machine puts `uv` in the pane's foreground process
# group (user MCP servers). boundary_state treats that as busy and never reports a
# boundary, so the REPL half would be the give-up. The binary is still claude, and
# the recorded reason has to be the one send_text writes. If claude cannot start,
# the suite writes the launcher's own error to $E1519_SCRATCH/e15-19-repl.txt when
# that directory is set, and exits nonzero. A bash delivery is not that proof.
#
# EMPTY IS A REFUSAL: a server that will not start fails the suite.
# Usage: test-server-routes-inject.sh [suite|launch]
set -uo pipefail

MODE="${1:-suite}"
if [[ "$MODE" != "suite" && "$MODE" != "launch" ]]; then
  echo "test-server-routes-inject: mode must be suite or launch, got $MODE" >&2
  exit 1
fi

TESTPAT='e1519test-|e1519probe-'
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PY="${PYTHON_UNDER_TEST:-python3}"
export PYTHONPATH="$HERE/../server"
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
. "$HERE/tmux-guard.sh"
ROOT="$(fixture_mktemp server-routes-inject test-server-routes-inject)" || exit $?
FAILED=0
PASSED=0
SERVER_STARTED=0
PREFIX="e1519test-$$"
SCRATCH="${E1519_SCRATCH:-}"
# THE NAMES THIS SUITE OWNS, AND THE FAMILY IT BELONGS TO. The own prefix is THIS RUN's,
# and every assertion is scoped to it: a concurrent run of this same suite has a different
# pid in its names, and a suite that treats another run's live fixture as its own will
# either report a phantom leftover or kill a stranger's fixture. The family is used for one
# thing only — reaping the debris an earlier run left behind when it died abnormally, and
# only when the process that owned it is gone.
tmux_guard_init "${PREFIX}-" "$TESTPAT"

export IAHP_SERVER_PORT="$PORT"
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

kill_fixtures() {
  tmux_guard_sweep
  tmux_guard_reap_stale
}

cleanup() {
  if [[ "$SERVER_STARTED" == 1 ]]; then
    IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" "$SH" stop >/dev/null 2>&1 || true
  fi
  kill_fixtures
  # A repl_fail() stop exists TO LEAVE EVIDENCE, so its fixture survives. Every
  # other exit is an ordinary run whose per-check detail is already in the output
  # above, and its root is a mktemp dir nobody needs.
  if [[ "${KEEP_ROOT:-0}" == 1 ]]; then
    echo "test-server-routes-inject: kept $ROOT — the panes, logs and ps output under it are the evidence" >&2
  else
    rm -rf "$ROOT"
  fi
}
trap cleanup EXIT
trap 'cleanup; exit 130' INT
trap 'cleanup; exit 143' TERM

assert() {
  if [[ "$2" == "$3" ]]; then PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"
  else FAILED=$((FAILED+1)); printf '  FAIL  %s — expected %s, got %s\n' "$1" "$2" "$3"; fi
}

jget() { "$PY" -c "import json,sys; d=json.load(sys.stdin); print(d$1)"; }

# THE SCOPED CLAIM, and it is three checks, all of them about this suite's own actions.
# The old one was "the machine's tmux table is byte-identical before and after", which is
# a fact about the WORLD: another agent's session appearing mid-run reddened this suite
# (9/1 in the acceptance run) and said nothing about the code. What this suite actually
# promises is that it left nothing behind, killed nothing that was not its own, and holds
# no unguarded kill — and none of those three can be moved by a stranger.
assert_isolation() {  # assert_isolation <where>
  assert "$1: no tmux session of this suite survives" "" "$(tmux_guard_leftovers)"
  assert "$1: every tmux session this suite killed was its own" "" "$(tmux_guard_refusals)"
  assert "$1: this suite issues no raw tmux session-kill of its own" "" "$(tmux_guard_audit_source)"
}

git_repo() {
  local dir="$1"
  mkdir -p "$dir"
  git init -q -b main "$dir"
  git -C "$dir" config user.email t@t
  git -C "$dir" config user.name t
  echo seed > "$dir/f.txt"
  git -C "$dir" add -A
  git -C "$dir" commit -qm init
}

# A reader whose stdout is the pane (so capture-pane shows the payload) and whose
# transcript records the arrival epoch from the session itself.
write_reader() {
  local path="$1" transcript="$2"
  cat > "$path" <<EOF
#!/bin/bash
T=$(printf '%q' "$transcript")
while IFS= read -r line; do
  printf 'arrived\t%s\t%s\n' "\$(date +%s.%N)" "\$line" >> "\$T"
  printf '%s\n' "\$line"
done
EOF
  chmod +x "$path"
}

post_inject() {
  local project="$1" session="$2" text="$3" agent="${4:-}"
  local body
  body="$("$PY" -c 'import json,sys
d={"project":sys.argv[1],"session":sys.argv[2],"text":sys.argv[3]}
if sys.argv[4]:
    d["agent"]=sys.argv[4]
print(json.dumps(d))' "$project" "$session" "$text" "$agent")"
  curl -s -m 45 -w '\n%{http_code}' -X POST "$BASE/inject" \
    -H 'Content-Type: application/json' -d "$body"
}

split_resp() {
  RESP_STATUS="$(echo "$1" | tail -1)"
  RESP_BODY="$(echo "$1" | sed '$d')"
}

pane_has() {
  tmux capture-pane -p -S - -t "$1" 2>/dev/null | grep -F -q -- "$2"
}

repl_fail() {
  local why="$1"
  # Default INTO $ROOT, because the panes, tmux logs and ps output beside this
  # file are the whole reason someone reads it — and KEEP_ROOT is set below so
  # cleanup does not delete them on the same line that reports writing them.
  # E1519_SCRATCH overrides the location; the file's header says when to use it.
  local dest="${SCRATCH:-$ROOT}/e15-19-repl.txt"
  [[ -n "${SCRATCH:-}" ]] || KEEP_ROOT=1
  {
    echo "$why"
    echo "--- tmux ---"
    cat "$ROOT/claude-tmux.err" 2>/dev/null || true
    echo "--- pane ---"
    tmux capture-pane -p -S - -t "$CLAUDE_SESS" 2>&1 || true
    echo "--- ps ---"
    local tty
    tty="$(tmux display-message -p -t "$CLAUDE_SESS" '#{pane_tty}' 2>/dev/null || true)"
    if [[ -n "$tty" ]]; then
      ps -t "${tty#/dev/}" -o stat=,comm=,args= 2>&1 || true
    fi
  } > "$dest"
  echo "test-server-routes-inject: claude REPL proof stopped — $why" >&2
  echo "  wrote $dest"
  echo "  ${PASSED} passed, ${FAILED} failed."
  exit 1
}

# -- fixtures -----------------------------------------------------------------
FIXROOT="$ROOT/fixroot"
git_repo "$FIXROOT"
PROJECT_UP="$ROOT/project-up"
PROJECT_NONE="$ROOT/project-none"
PROJECT_EMPTY="$ROOT/project-empty"
git_repo "$PROJECT_UP"
git_repo "$PROJECT_NONE"
git_repo "$PROJECT_EMPTY"

"$PY" -c 'import json,sys; json.dump({"server":{"port":int(sys.argv[1]),"staleAfterSeconds":3600,"managed":[sys.argv[2],sys.argv[3],sys.argv[4]]},"landing":{"branch":"main","durable":["main"]}}, open(sys.argv[5],"w"))' \
  "$PORT" "$PROJECT_UP" "$PROJECT_NONE" "$PROJECT_EMPTY" "$FIXROOT/.agents.json"

export IAHP_SERVER_REPO="$FIXROOT"
BASE="http://127.0.0.1:$PORT"

if "$SH" start; then
  SERVER_STARTED=1
else
  echo "test-server-routes-inject: the server would not start — refusing to report any pass" >&2
  echo "  0 passed, 1 failed."
  exit 1
fi

HEALTH="$(curl -s -m 5 "$BASE/health")"
SERVER_PID="$(echo "$HEALTH" | jget '["pid"]')"
assert "GET /health names a pid" "True" "$([[ "$SERVER_PID" =~ ^[0-9]+$ ]] && echo True || echo False)"

# =============================================================================
# launch: one inject into a fresh already-up session. The body must name the sender
# and the session, and the pane must contain the text.
# =============================================================================
if [[ "$MODE" == "launch" ]]; then
  LAUNCH_SESS="${PREFIX}-launch"
  LAUNCH_TR="$ROOT/launch.txt"
  : > "$LAUNCH_TR"
  write_reader "$ROOT/launch-reader.sh" "$LAUNCH_TR"
  tmux new-session -d -s "$LAUNCH_SESS" -c "$PROJECT_UP" "bash $ROOT/launch-reader.sh" 2>"$ROOT/launch-tmux.err"
  sleep 0.5
  TEXT="E1519-LAUNCH-${PREFIX}"
  split_resp "$(post_inject "$PROJECT_UP" "$LAUNCH_SESS" "$TEXT")"
  echo "$RESP_BODY"
  assert "launch: HTTP 200" "200" "$RESP_STATUS"
  assert "launch: body names the session" "$LAUNCH_SESS" "$(echo "$RESP_BODY" | jget '["session"]')"
  assert "launch: delivered" "True" "$(echo "$RESP_BODY" | jget '["delivered"]')"
  SENDER_PID="$(echo "$RESP_BODY" | jget '["sender"]["pid"]')"
  assert "launch: body names the sender pid" "$SERVER_PID" "$SENDER_PID"
  if pane_has "$LAUNCH_SESS" "$TEXT"; then
    assert "launch: pane contains the sent text" "yes" "yes"
  else
    assert "launch: pane contains the sent text" "yes" "no"
  fi
  # THE OLD LINE HERE WAS "launch: real tmux sessions unchanged" — a comparison of the whole
  # machine's table, which a stranger's session moved. What the launch mode actually owes is
  # that its own fixture is gone and that it killed nothing of anybody else's.
  kill_fixtures
  assert_isolation "launch"
  echo "  ${PASSED} passed, ${FAILED} failed."
  [[ "$FAILED" -eq 0 ]]
  exit $?
fi

# =============================================================================
# 1. Key sequence into a session that was already running. Ledger row first.
# =============================================================================
KEYS_SESS="${PREFIX}-keys"
KEYS_TR="$ROOT/keys.txt"
: > "$KEYS_TR"
write_reader "$ROOT/keys-reader.sh" "$KEYS_TR"
tmux new-session -d -s "$KEYS_SESS" -c "$PROJECT_UP" "bash $ROOT/keys-reader.sh" 2>"$ROOT/keys-tmux.err"
sleep 0.5
KEYS_TEXT="C-c"
split_resp "$(post_inject "$PROJECT_UP" "$KEYS_SESS" "$KEYS_TEXT")"
assert "keys: HTTP 200" "200" "$RESP_STATUS"
assert "keys: delivered" "True" "$(echo "$RESP_BODY" | jget '["delivered"]')"
assert "keys: session is the one selected" "$KEYS_SESS" "$(echo "$RESP_BODY" | jget '["session"]')"
assert "keys: this session was already up" "False" "$(echo "$RESP_BODY" | jget '["started"]')"
assert "keys: sender pid is the server" "$SERVER_PID" "$(echo "$RESP_BODY" | jget '["sender"]["pid"]')"
assert "keys: sender user is non-empty" "True" \
  "$(echo "$RESP_BODY" | "$PY" -c 'import json,sys; s=json.load(sys.stdin)["sender"]; print("True" if s.get("user") and s.get("argv0") and s.get("host") else "False")')"
KEYS_ROW="$(echo "$RESP_BODY" | jget '["row_id"]')"
if pane_has "$KEYS_SESS" "$KEYS_TEXT"; then
  assert "keys: pane contains the key sequence" "yes" "yes"
else
  assert "keys: pane contains the key sequence" "yes" "no"
fi
ORDER="$("$PY" - "$PROJECT_UP" "$KEYS_ROW" "$KEYS_TR" "$KEYS_TEXT" <<'PY'
import json, sys
import server_sendlog as SL
repo, row_id, transcript, text = sys.argv[1:]
raw = open(SL.ledger_path(repo), encoding="utf-8").read().splitlines()
intended = settle = None
for i, line in enumerate(raw):
    obj = json.loads(line)
    if obj.get("row_id") == row_id and obj.get("outcome") == "intended":
        intended = i
    if obj.get("settlement_for") == row_id:
        settle = i
rows = [r for r in SL.read_rows(repo) if r.get("row_id") == row_id]
arrived = None
for line in open(transcript, encoding="utf-8"):
    parts = line.rstrip("\n").split("\t")
    if parts and parts[0] == "arrived" and text in line:
        arrived = float(parts[1])
row = rows[0] if rows else {}
ok = (
    intended is not None and settle is not None and intended < settle
    and arrived is not None and arrived > float(row.get("at", 0))
    and row.get("outcome") == "delivered"
    and row.get("sender", {}).get("pid")
)
print("yes" if ok else f"no intended={intended} settle={settle} arrived={arrived} at={row.get('at')} outcome={row.get('outcome')}")
PY
)"
assert "keys: ledger row is before the keystrokes and names the sender" "yes" "$ORDER"

# =============================================================================
# 1b. What the operator's browser can be made to send. A page cannot read the answer, so the
#     claim is about the pane: a foreign request leaves nothing there, and the two real
#     browser clients (the console, same-origin; extension/panel.js) still deliver.
# =============================================================================
post_as() {  # post_as <text> <curl header args...>
  local text="$1"; shift
  local body
  body="$("$PY" -c 'import json,sys; print(json.dumps({"project":sys.argv[1],"session":sys.argv[2],"text":sys.argv[3]}))' \
    "$PROJECT_UP" "$KEYS_SESS" "$text")"
  curl -s -m 45 -w '\n%{http_code}' -X POST "$BASE/inject" -d "$body" "$@"
}
ROWS_BEFORE="$("$PY" -c 'import server_sendlog as SL,sys; print(len(SL.read_rows(sys.argv[1])))' "$PROJECT_UP")"
FOREIGN_TEXT="E1519-FOREIGN-${PREFIX}"
while IFS='|' read -r label header; do
  split_resp "$(post_as "$FOREIGN_TEXT" -H 'Content-Type: text/plain' -H "$header")"
  assert "foreign $label: HTTP 403" "403" "$RESP_STATUS"
  assert "foreign $label: names the refusal" "foreign_request" "$(echo "$RESP_BODY" | jget '["error"]')"
done <<EOF
page|Origin: https://evil.example
sandboxed page|Origin: null
other local page|Origin: http://127.0.0.1:1
rebound name|Host: evil.example:$PORT
loopback on another port|Host: 127.0.0.1:1
EOF
assert "foreign: GET under a rebound name is refused" "403" \
  "$(curl -s -m 5 -o /dev/null -w '%{http_code}' -H "Host: evil.example:$PORT" "$BASE/projects")"
sleep 0.5
assert "foreign: no ledger row was added" "$ROWS_BEFORE" \
  "$("$PY" -c 'import server_sendlog as SL,sys; print(len(SL.read_rows(sys.argv[1])))' "$PROJECT_UP")"
pane_has "$KEYS_SESS" "$FOREIGN_TEXT"
assert "foreign: payload never reached the pane" "1" "$?"
while IFS='|' read -r label origin; do
  OWN_TEXT="E1519-OWN-${label}-${PREFIX}"
  split_resp "$(post_as "$OWN_TEXT" -H 'Content-Type: application/json' -H "Origin: $origin")"
  assert "own $label: delivered" "200" "$RESP_STATUS"
  sleep 0.5
  pane_has "$KEYS_SESS" "$OWN_TEXT"
  assert "own $label: payload reached the pane" "0" "$?"
done <<EOF
console|http://127.0.0.1:$PORT
extension|chrome-extension://abcdefghijklmnop
EOF

# =============================================================================
# 2. Prompt into a session whose foreground is claude. Boundary rests on pane
#    stability. Setup keystrokes (trust the fresh folder) are not the payload.
# =============================================================================
CLAUDE_SESS="${PREFIX}-claude"
: > "$ROOT/claude-tmux.err"
if ! command -v claude >/dev/null 2>&1; then
  FAILED=$((FAILED+1))
  repl_fail "claude is not on PATH"
fi
if ! tmux new-session -d -s "$CLAUDE_SESS" -c "$PROJECT_UP" -- claude --strict-mcp-config --permission-mode plan \
     2>"$ROOT/claude-tmux.err"; then
  FAILED=$((FAILED+1))
  repl_fail "tmux new-session for claude exited nonzero: $(cat "$ROOT/claude-tmux.err")"
fi

ready=""
trusted=0
for _ in $(seq 1 25); do
  pane="$(tmux capture-pane -p -t "$CLAUDE_SESS" 2>/dev/null || true)"
  if [[ "$trusted" == 0 ]] && printf '%s' "$pane" | grep -q "Yes, I trust"; then
    tmux send-keys -t "$CLAUDE_SESS" Down
    sleep 0.2
    tmux send-keys -t "$CLAUDE_SESS" Enter
    trusted=1
    sleep 0.6
    continue
  fi
  if printf '%s' "$pane" | grep -q "❯"; then
    ready="yes"
    break
  fi
  if ! tmux has-session -t "$CLAUDE_SESS" 2>/dev/null; then
    break
  fi
  sleep 0.4
done
if [[ "$ready" != "yes" ]]; then
  FAILED=$((FAILED+1))
  repl_fail "claude did not reach a composer; launcher output follows"
fi

tty="$(tmux display-message -p -t "$CLAUDE_SESS" '#{pane_tty}' 2>/dev/null || true)"
# WAIT FOR `claude` TO BECOME FOREGROUND BEFORE ASKING WHO IS.
#
# The composer appearing and `claude` becoming the foreground process group are
# two different events, and the check below happened straight after the first
# one. Under load — another agent's suite on the same box, a busy machine — the
# second had not happened yet, so the foreground group was empty and the suite
# reported a FAILURE for a condition it had simply not waited for. It passed
# alone and failed in a full run, which is the definition of a race.
#
# The wait is BOUNDED, and it waits for `claude` to APPEAR in the foreground
# group -- not to be alone in it. The exact-match check below is unchanged and
# still declines to certify when a second foreground member makes a turn
# boundary unobservable; that decline is correct and is not what this wait
# touches. What this wait touches is the difference between "claude is not
# foreground yet" (wait) and "claude is foreground alongside something else"
# (decline, as before).
fg_comms=""
fg_settled="no"
for _attempt in $(seq 1 40); do
  # A ZOMBIE IS NOT A FOREGROUND MEMBER. `stat` carries Z for a process that has
  # exited and is waiting to be reaped, and a foreground zombie is "Z+" -- so the
  # plain /\+/ match swept them in. A zombie has no process running: it cannot
  # receive input, it cannot be the thing whose turn boundary matters, and it is
  # the SUITE'S OWN leftovers from earlier runs. Counting them made the group
  # 'claude <defunct> <defunct> ...' and the exact-match check below declined to
  # certify a boundary that was perfectly observable.
  fg_comms="$(ps -t "${tty#/dev/}" -o stat=,comm= 2>/dev/null | awk '/\+/ && $1 !~ /Z/ {print $2}' | xargs)"
  case " $fg_comms " in
    *" claude "*|" claude") fg_settled="yes"; break ;;
  esac
  tmux has-session -t "$CLAUDE_SESS" 2>/dev/null || break
  sleep 0.25
done
if [[ "$fg_settled" != "yes" ]]; then
  FAILED=$((FAILED+1))
  repl_fail "claude never reached the foreground process group of its own pane (foreground='${fg_comms}'), so a turn boundary cannot be told"
fi
if [[ "$fg_comms" != "claude" ]]; then
  FAILED=$((FAILED+1))
  repl_fail "claude is up but the foreground process group is '$fg_comms', so a turn boundary cannot be told"
fi

PROMPT_TEXT="E1519-PROMPT-${PREFIX}"
split_resp "$(post_inject "$PROJECT_UP" "$CLAUDE_SESS" "$PROMPT_TEXT")"
assert "prompt: HTTP 200" "200" "$RESP_STATUS"
assert "prompt: delivered" "True" "$(echo "$RESP_BODY" | jget '["delivered"]' 2>/dev/null || echo missing)"
PROMPT_REASON="$(echo "$RESP_BODY" | jget '["reason"]' 2>/dev/null || echo missing)"
assert "prompt: boundary rested on pane stability" "True" \
  "$([[ "$PROMPT_REASON" == *"resting on pane stability alone"* && "$PROMPT_REASON" == *"claude"* ]] && echo True || echo False)"
assert "prompt: session is the one selected" "$CLAUDE_SESS" "$(echo "$RESP_BODY" | jget '["session"]')"
assert "prompt: sender pid is the server" "$SERVER_PID" "$(echo "$RESP_BODY" | jget '["sender"]["pid"]')"
PROMPT_ROW="$(echo "$RESP_BODY" | jget '["row_id"]')"
# WAIT FOR THE PANE TO SHOW THE PROMPT, rather than asking once.
#
# The DELIVERY is asserted on its own, three lines above, from the server's own answer. This
# checks something else: that the PANE drew it. Those are two different events, and the
# second one is a render -- the server wrote to the pane and the terminal has not yet
# painted it. Asking once read the pane before the paint, and failed on a machine that was
# merely busy.
#
# So: wait for the pane, bounded. A prompt that never arrives is a prompt that never
# arrived, and the bound is what turns "not yet" into a failure.
_pane_deadline=$(( SECONDS + 20 ))
while [[ $SECONDS -lt $_pane_deadline ]]; do
  if pane_has "$CLAUDE_SESS" "$PROMPT_TEXT"; then break; fi
  sleep 0.25
done
if pane_has "$CLAUDE_SESS" "$PROMPT_TEXT"; then
  assert "prompt: pane contains the prompt" "yes" "yes"
else
  FAILED=$((FAILED+1))
  printf '  FAIL  prompt: pane contains the prompt\n'
  repl_fail "delivered response did not leave the prompt in the pane (reason=$PROMPT_REASON)"
fi

# =============================================================================
# 3. A project with no session: start the selected name and agent, then the payload.
# =============================================================================
NAMED_SESS="${PREFIX}-named"
NAMED_TR="$ROOT/named.txt"
: > "$NAMED_TR"
write_reader "$PROJECT_NONE/agent.sh" "$NAMED_TR"
NAMED_TEXT="E1519-NAMED-${PREFIX}"
split_resp "$(post_inject "$PROJECT_NONE" "$NAMED_SESS" "$NAMED_TEXT" "$PROJECT_NONE/agent.sh")"
assert "named: HTTP 200" "200" "$RESP_STATUS"
assert "named: delivered" "True" "$(echo "$RESP_BODY" | jget '["delivered"]')"
assert "named: started" "True" "$(echo "$RESP_BODY" | jget '["started"]')"
assert "named: session name is the selection" "$NAMED_SESS" "$(echo "$RESP_BODY" | jget '["session"]')"
assert "named: sender pid is the server" "$SERVER_PID" "$(echo "$RESP_BODY" | jget '["sender"]["pid"]')"
NAMED_ROW="$(echo "$RESP_BODY" | jget '["row_id"]')"
LIVE_NAME="$(tmux display-message -p -t "$NAMED_SESS" '#{session_name}' 2>/dev/null || echo missing)"
assert "named: tmux session name equals the selection" "$NAMED_SESS" "$LIVE_NAME"
CWD_OK="$("$PY" - "$PROJECT_NONE" "$(tmux display-message -p -t "$NAMED_SESS" '#{pane_current_path}' 2>/dev/null || true)" <<'PY'
import sys
from pathlib import Path
print("yes" if Path(sys.argv[1]).resolve() == Path(sys.argv[2]).resolve() else "no")
PY
)"
assert "named: pane cwd is the project" "yes" "$CWD_OK"
AGENT_OK="$(ps -t "$(tmux display-message -p -t "$NAMED_SESS" '#{pane_tty}' | sed 's#/dev/##')" -o args= 2>/dev/null | grep -F -q "$PROJECT_NONE/agent.sh" && echo yes || echo no)"
assert "named: the selected agent is the pane command" "yes" "$AGENT_OK"
if pane_has "$NAMED_SESS" "$NAMED_TEXT"; then
  assert "named: pane contains the payload" "yes" "yes"
else
  assert "named: pane contains the payload" "yes" "no"
fi
NAMED_ORDER="$("$PY" - "$PROJECT_NONE" "$NAMED_ROW" "$NAMED_TR" "$NAMED_TEXT" <<'PY'
import json, sys
import server_sendlog as SL
repo, row_id, transcript, text = sys.argv[1:]
raw = open(SL.ledger_path(repo), encoding="utf-8").read().splitlines()
intended = settle = None
for i, line in enumerate(raw):
    obj = json.loads(line)
    if obj.get("row_id") == row_id and obj.get("outcome") == "intended":
        intended = i
    if obj.get("settlement_for") == row_id:
        settle = i
rows = [r for r in SL.read_rows(repo) if r.get("row_id") == row_id]
arrived = None
for line in open(transcript, encoding="utf-8"):
    parts = line.rstrip("\n").split("\t")
    if parts and parts[0] == "arrived" and text in line:
        arrived = float(parts[1])
row = rows[0] if rows else {}
ok = (
    intended is not None and settle is not None and intended < settle
    and arrived is not None and arrived > float(row.get("at", 0))
    and row.get("sender", {}).get("user")
)
print("yes" if ok else "no")
PY
)"
assert "named: ledger row is before the keystrokes and names the sender" "yes" "$NAMED_ORDER"

# =============================================================================
# 4. A name that is neither inventoried nor the empty-project start is refused.
# =============================================================================
REFUSED_TEXT="E1519-REFUSED-${PREFIX}"
BEFORE_ROWS="$("$PY" -c 'import server_sendlog as SL,sys; print(len(SL.read_rows(sys.argv[1])))' "$PROJECT_UP")"
split_resp "$(post_inject "$PROJECT_UP" "${PREFIX}-not-a-session" "$REFUSED_TEXT")"
assert "refuse: HTTP 400" "400" "$RESP_STATUS"
assert "refuse: inject_refused" "inject_refused" "$(echo "$RESP_BODY" | jget '["error"]')"
AFTER_ROWS="$("$PY" -c 'import server_sendlog as SL,sys; print(len(SL.read_rows(sys.argv[1])))' "$PROJECT_UP")"
assert "refuse: no ledger row was added" "$BEFORE_ROWS" "$AFTER_ROWS"
leaked="no"
for sess in "$KEYS_SESS" "$CLAUDE_SESS" "$NAMED_SESS"; do
  if pane_has "$sess" "$REFUSED_TEXT"; then leaked="yes"; fi
done
if grep -F -q -- "$REFUSED_TEXT" "$KEYS_TR" "$NAMED_TR" 2>/dev/null; then leaked="yes"; fi
assert "refuse: payload is absent from every fixture pane" "no" "$leaked"
tmux has-session -t "${PREFIX}-not-a-session" 2>/dev/null
assert "refuse: the refused name was not started" "1" "$?"

# =============================================================================
# 5. Empty start is a different action and adds no send row.
# =============================================================================
EMPTY_SESS="${PREFIX}-empty"
split_resp "$(post_inject "$PROJECT_EMPTY" "$EMPTY_SESS" "E1519-SHOULD-NOT-SEND")"
assert "empty project without an agent: 400, and not a send" "400" "$RESP_STATUS"
tmux has-session -t "$EMPTY_SESS" 2>/dev/null
assert "empty project without an agent: no session was created" "1" "$?"

empty_body="$("$PY" -c 'import json,sys; print(json.dumps({"name":sys.argv[1],"cwd":sys.argv[2]}))' "$EMPTY_SESS" "$PROJECT_EMPTY")"
EMPTY_RESP="$(curl -s -m 10 -w '\n%{http_code}' -X POST "$BASE/sessions" -H 'Content-Type: application/json' -d "$empty_body")"
split_resp "$EMPTY_RESP"
assert "empty start: HTTP 200" "200" "$RESP_STATUS"
assert "empty start: started" "True" "$(echo "$RESP_BODY" | jget '["started"]')"
tmux has-session -t "$EMPTY_SESS" 2>/dev/null
assert "empty start: the session exists" "0" "$?"
EMPTY_LEDGER="$PROJECT_EMPTY/.git/iahp-sendlog.jsonl"
assert "empty start: no send ledger was created" "absent" "$([[ -f "$EMPTY_LEDGER" ]] && echo present || echo absent)"

# =============================================================================
# Evidence survives cleanup, then the real-session guard.
# =============================================================================
if [[ -n "$SCRATCH" ]]; then
  mkdir -p "$SCRATCH/ledgers-$PREFIX"
  cp "$PROJECT_UP/.git/iahp-sendlog.jsonl" "$SCRATCH/ledgers-$PREFIX/up.jsonl"
  cp "$PROJECT_NONE/.git/iahp-sendlog.jsonl" "$SCRATCH/ledgers-$PREFIX/named.jsonl"
  "$PY" - "$SCRATCH/e15-19-evidence-$PREFIX.json" "$KEYS_ROW" "$PROMPT_ROW" "$NAMED_ROW" \
    "$SCRATCH/ledgers-$PREFIX/up.jsonl" "$SCRATCH/ledgers-$PREFIX/named.jsonl" \
    "$NAMED_SESS" "$PROJECT_NONE" "$PROMPT_REASON" <<'PY'
import json, sys
dest, keys_row, prompt_row, named_row, up_path, named_path, session, project, reason = sys.argv[1:]
def intended(path, row_id):
    for line in open(path, encoding="utf-8"):
        obj = json.loads(line)
        if obj.get("row_id") == row_id and obj.get("outcome") == "intended":
            return line.rstrip("\n")
    return ""
out = {
    "named_session": session,
    "named_project": project,
    "prompt_reason": reason,
    "lines": [
        {"which": "keys", "row_id": keys_row, "line": intended(up_path, keys_row)},
        {"which": "prompt", "row_id": prompt_row, "line": intended(up_path, prompt_row)},
        {"which": "named", "row_id": named_row, "line": intended(named_path, named_row)},
    ],
}
with open(dest, "w", encoding="utf-8") as fh:
    json.dump(out, fh, indent=1)
    fh.write("\n")
PY
fi

# THE ISOLATION CLAIM, SCOPED TO THIS SUITE. The old line here compared the whole machine's
# tmux table before and after — a fact about the WORLD, which another agent's session moved
# (this suite went 9/1 in the acceptance run for that reason alone). What is true, and
# checkable, is that this suite left nothing of its own behind, killed nothing that was not
# its own, and holds no kill that escaped the guard.
kill_fixtures
assert_isolation "teardown"
# AND THE FIXTURE REALLY EXISTED — a scoped fact, and the one the old global compare was
# standing in for. The session this suite created was in the table, and now it is not.
tmux has-session -t "$NAMED_SESS" 2>/dev/null
assert "the session this suite created is gone" "1" "$?"

echo
echo "  ${PASSED} passed, ${FAILED} failed."
[[ "$FAILED" -eq 0 ]]
