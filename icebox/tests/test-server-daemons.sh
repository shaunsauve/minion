#!/usr/bin/env bash
# test-server-daemons — E15.16's supervisor, judged against the PROCESS TABLE.
#
# Every claim here has a subject outside the server: `ps` for whether a process exists and
# what its argv and cwd are, `lsof`/a connect for the port, and the recipe file on disk for
# what survived a stop. The server's own answer is read too, but it never decides.
#
# THE RULE THE PART IS BUILT ON, from the amux gate: a status field in the server's own
# database is the defect, not the feature. So the suite deliberately kills a daemon BEHIND
# the server's back and then asks the server what state it is in. A supervisor that stored
# `running` would still say running; one that computes from `kill -0` says exited. That
# assertion is the whole point of this file.
#
# Every process it starts is its own, started from a throwaway recipe in a temp dir, and it
# kills only pids it recorded.
set -uo pipefail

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
# fixture-root.sh: refuse a fixture root that is, or is inside, a real checkout
. "$HERE/fixture-root.sh"
ROOT="$(fixture_mktemp server-daemons test-server-daemons)" || exit $?
FIXROOT="$ROOT/server-repo"
PASSED=0
FAILED=0
STARTED=0
SPAWNED=()

cleanup() {
  if [[ "$STARTED" == 1 ]]; then
    IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" "$SH" stop >/dev/null 2>&1 || true
  fi
  for pid in ${SPAWNED[@]+"${SPAWNED[@]}"}; do
    kill -TERM "$pid" 2>/dev/null
  done
  rm -rf "$ROOT"
}
trap cleanup EXIT

assert() { if [[ "$2" == "$3" ]]; then PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1";
           else FAILED=$((FAILED+1)); printf '  FAIL  %s — expected %s, got %s\n' "$1" "$2" "$3"; fi }
ok()  { PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"; }
bad() { FAILED=$((FAILED+1)); printf '  FAIL  %s — %s\n' "$1" "$2"; }

api() { curl -s -H 'X-Iahp-Source: harness' "$@"; }
jget() { "$PY" -c "import json,sys; d=json.load(sys.stdin); print(d$1)"; }

export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

mkdir -p "$FIXROOT"
git init -q "$FIXROOT"
git -C "$FIXROOT" config user.email t@t
git -C "$FIXROOT" config user.name t

# TWO skills, each with a recipe. The second is never started, and exists so "a parent
# restart brings back only what was started" has a negative case — without it the
# assertion passes for a supervisor that restores everything.
for name in alpha-daemon beta-daemon; do
  mkdir -p "$FIXROOT/$name"
  printf -- '---\nname: %s\n---\n' "$name" > "$FIXROOT/$name/SKILL.md"
  mkdir -p "$FIXROOT/$name/watched"
  echo "one" > "$FIXROOT/$name/watched/file.txt"
  cat > "$FIXROOT/$name/daemon.json" <<JSON
{
  "daemons": [
    {
      "id": "$name",
      "command": ["$PY", "-c", "import os,sys,time; sys.stderr.write(os.getcwd()); time.sleep(600)", "--port", "{port}"],
      "cwd": ".",
      "watch": ["watched"]
    }
  ]
}
JSON
done

# A third recipe that does not parse. An invalid registration must be REPORTED, not
# skipped: a daemon that silently fails to register is indistinguishable from one nobody
# wrote, and the person who wrote it will be looking for it.
mkdir -p "$FIXROOT/broken-daemon"
printf -- '---\nname: broken\n---\n' > "$FIXROOT/broken-daemon/SKILL.md"
echo '{"daemons": [{"id": "no-command"}]}' > "$FIXROOT/broken-daemon/daemon.json"

cat > "$FIXROOT/.agents.json" <<JSON
{ "server": { "port": $PORT, "staleAfterSeconds": 3600 },
  "landing": { "branch": "main", "durable": ["main"] } }
JSON
git -C "$FIXROOT" add -A
git -C "$FIXROOT" commit -qm init

printf '== registration lists and starts nothing ==\n'
IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" "$SH" start >/dev/null 2>&1
STARTED=1
BASE="http://127.0.0.1:$PORT"
api "$BASE/health" >/dev/null || { echo "no server on $PORT" >&2; exit 2; }

LIST="$(api "$BASE/daemons")"
assert "both valid recipes are listed" 2 \
  "$(printf '%s' "$LIST" | "$PY" -c "import json,sys; print(sum(1 for d in json.load(sys.stdin)['daemons'] if d.get('state')!='invalid'))")"
assert "the unparseable recipe is reported, not dropped" 1 \
  "$(printf '%s' "$LIST" | "$PY" -c "import json,sys; print(sum(1 for d in json.load(sys.stdin)['daemons'] if d.get('state')=='invalid'))")"
assert "a registered daemon starts stopped" "stopped" \
  "$(printf '%s' "$LIST" | "$PY" -c "import json,sys; print([d['state'] for d in json.load(sys.stdin)['daemons'] if d.get('id')=='alpha-daemon'][0])")"
assert "registration allocates no port" "None" \
  "$(printf '%s' "$LIST" | "$PY" -c "import json,sys; print([d['port'] for d in json.load(sys.stdin)['daemons'] if d.get('id')=='alpha-daemon'][0])")"

ALPHA_KEY="$(printf '%s' "$LIST" | "$PY" -c "import json,sys; print([d['key'] for d in json.load(sys.stdin)['daemons'] if d.get('id')=='alpha-daemon'][0])")"
BETA_KEY="$(printf '%s' "$LIST" | "$PY" -c "import json,sys; print([d['key'] for d in json.load(sys.stdin)['daemons'] if d.get('id')=='beta-daemon'][0])")"

# And the PROCESS TABLE agrees that nothing was started.
RUNNING_BEFORE="$(pgrep -f "alpha-daemon" | wc -l | tr -d ' ')"
assert "no process exists before any start" 0 "$RUNNING_BEFORE"

printf '== start runs the argv in the cwd, on an allocated port ==\n'
START="$(api -X POST "$BASE/daemons/$(printf '%s' "$ALPHA_KEY" | "$PY" -c 'import sys,urllib.parse; print(urllib.parse.quote(sys.stdin.read().strip(), safe=""))')/start")"
ALPHA_PID="$(printf '%s' "$START" | jget "['pid']")"
ALPHA_PORT="$(printf '%s' "$START" | jget "['port']")"
SPAWNED+=("$ALPHA_PID")
sleep 0.6

if kill -0 "$ALPHA_PID" 2>/dev/null; then ok "the process exists, asked of the OS"
else bad "the process exists, asked of the OS" "pid $ALPHA_PID is not alive"; fi

PS_ARGS="$(ps -o args= -p "$ALPHA_PID" 2>/dev/null)"
case "$PS_ARGS" in
  *"--port $ALPHA_PORT"*) ok "the allocated port reached the argv: $ALPHA_PORT" ;;
  *) bad "the allocated port reached the argv" "argv is: $PS_ARGS" ;;
esac
if [[ "$ALPHA_PORT" -ge 4300 && "$ALPHA_PORT" -le 4399 ]]; then ok "the port is inside 4300-4399"
else bad "the port is inside 4300-4399" "got $ALPHA_PORT"; fi
if [[ "$ALPHA_PORT" != "$PORT" ]]; then ok "the server never allocated its own port"
else bad "the server never allocated its own port" "it handed out $PORT"; fi

printf '== a status nobody stored: killed behind the server back ==\n'
# THE ASSERTION THIS FILE EXISTS FOR. Kill it without telling the server, then ask.
kill -KILL "$ALPHA_PID" 2>/dev/null
for _ in $(seq 1 40); do kill -0 "$ALPHA_PID" 2>/dev/null || break; sleep 0.05; done
AFTER_KILL="$(api "$BASE/daemons" | "$PY" -c "import json,sys; print([d['state'] for d in json.load(sys.stdin)['daemons'] if d.get('id')=='alpha-daemon'][0])")"
assert "a daemon killed behind the server's back reads exited, not running" "exited" "$AFTER_KILL"
AFTER_KILL_PORT="$(api "$BASE/daemons" | "$PY" -c "import json,sys; print([d['port'] for d in json.load(sys.stdin)['daemons'] if d.get('id')=='alpha-daemon'][0])")"
assert "and it keeps its port assignment" "$ALPHA_PORT" "$AFTER_KILL_PORT"

printf '== stop leaves the recipe and ends the process ==\n'
api -X POST "$BASE/daemons/$(printf '%s' "$ALPHA_KEY" | "$PY" -c 'import sys,urllib.parse; print(urllib.parse.quote(sys.stdin.read().strip(), safe=""))')/start" >/dev/null
sleep 0.6
ALPHA_PID2="$(api "$BASE/daemons" | "$PY" -c "import json,sys; print([d['pid'] for d in json.load(sys.stdin)['daemons'] if d.get('id')=='alpha-daemon'][0])")"
SPAWNED+=("$ALPHA_PID2")
api -X POST "$BASE/daemons/$(printf '%s' "$ALPHA_KEY" | "$PY" -c 'import sys,urllib.parse; print(urllib.parse.quote(sys.stdin.read().strip(), safe=""))')/stop" >/dev/null
sleep 0.4
if kill -0 "$ALPHA_PID2" 2>/dev/null; then bad "stop ended the process" "pid $ALPHA_PID2 is still alive"
else ok "stop ended the process"; fi
if [[ -f "$FIXROOT/alpha-daemon/daemon.json" ]]; then ok "stop left the recipe on disk"
else bad "stop left the recipe on disk" "daemon.json is gone"; fi
assert "and it is listed again as stopped" "stopped" \
  "$(api "$BASE/daemons" | "$PY" -c "import json,sys; print([d['state'] for d in json.load(sys.stdin)['daemons'] if d.get('id')=='alpha-daemon'][0])")"

printf '== a parent restart brings back only what was started ==\n'
api -X POST "$BASE/daemons/$(printf '%s' "$ALPHA_KEY" | "$PY" -c 'import sys,urllib.parse; print(urllib.parse.quote(sys.stdin.read().strip(), safe=""))')/start" >/dev/null
sleep 0.6
PRE_RESTART_PORT="$(api "$BASE/daemons" | "$PY" -c "import json,sys; print([d['port'] for d in json.load(sys.stdin)['daemons'] if d.get('id')=='alpha-daemon'][0])")"
PRE_PID="$(api "$BASE/daemons" | "$PY" -c "import json,sys; print([d['pid'] for d in json.load(sys.stdin)['daemons'] if d.get('id')=='alpha-daemon'][0])")"
SPAWNED+=("$PRE_PID")

IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" "$SH" stop >/dev/null 2>&1
# The daemon's own process is not the server's child in any meaningful sense — it was
# started in its own session — so it survives. Kill it so the restore has to do real work
# rather than finding it already alive.
kill -KILL "$PRE_PID" 2>/dev/null
for _ in $(seq 1 40); do kill -0 "$PRE_PID" 2>/dev/null || break; sleep 0.05; done
IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" "$SH" start >/dev/null 2>&1
sleep 1.2

POST="$(api "$BASE/daemons")"
POST_STATE="$(printf '%s' "$POST" | "$PY" -c "import json,sys; print([d['state'] for d in json.load(sys.stdin)['daemons'] if d.get('id')=='alpha-daemon'][0])")"
POST_PORT="$(printf '%s' "$POST" | "$PY" -c "import json,sys; print([d['port'] for d in json.load(sys.stdin)['daemons'] if d.get('id')=='alpha-daemon'][0])")"
POST_PID="$(printf '%s' "$POST" | "$PY" -c "import json,sys; print([d['pid'] for d in json.load(sys.stdin)['daemons'] if d.get('id')=='alpha-daemon'][0])")"
[[ "$POST_PID" != "None" ]] && SPAWNED+=("$POST_PID")
assert "the started daemon came back" "running" "$POST_STATE"
assert "on the same port" "$PRE_RESTART_PORT" "$POST_PORT"
assert "the never-started sibling is still stopped" "stopped" \
  "$(printf '%s' "$POST" | "$PY" -c "import json,sys; print([d['state'] for d in json.load(sys.stdin)['daemons'] if d.get('id')=='beta-daemon'][0])")"
BETA_RUNNING="$(pgrep -f "beta-daemon" | wc -l | tr -d ' ')"
assert "and no process exists for it" 0 "$BETA_RUNNING"

printf '\n%d passed, %d failed\n' "$PASSED" "$FAILED"
[[ "$FAILED" == 0 ]] || exit 1
