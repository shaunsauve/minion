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
SH="$HERE/../server/iahp-server.sh"
# THE PORT IS DECLARED, NOT GUESSED: `harness.agentPortRange` in `.agents.json`, proved free
# before it is returned, and never one of `harness.reservedPorts` — which is where the
# operator's own server lives. Twenty-three scripts each had their own base and span, every one
# commented "far from 4247", and one of them overflowed past 65535.
# shellcheck source=/dev/null
source "$HERE/harness-rung.sh"
PORT="$(harness_port)" || exit 2
# THE DAEMON RANGE IS DECLARED IN THE FIXTURE REPO, not hardcoded in the server. Four ports
# wide with BOTH ENDS reserved, and that shape is the whole reason: a range whose first and
# last ports are reserved cannot be satisfied by an allocator that ignores reservedPorts —
# it hands out the low end immediately and the assertions below go red. Four wide is also
# what makes the forget section decidable: releasing one port is OBSERVABLE as the next
# daemon claiming exactly that one, rather than inferred from an empty record.
LO=$(( PORT + 400 ))
HI=$(( PORT + 403 ))
RESERVED="$LO $HI"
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
# Prints the field, or a marker when the answer has no such field — so a route that 404s
# fails as a readable mismatch instead of a traceback. Still loud: the assertion below
# compares it against a value and prints both.
jget() { "$PY" -c "import json,sys; d=json.load(sys.stdin); print(d$1)" 2>/dev/null || printf '<no such field>\n'; }
# A daemon key is "<dir>::<id>", so it needs encoding before it is a path segment. Named
# once because the same 120-character encode was pasted into four call sites.
q() { printf '%s' "$1" | "$PY" -c 'import sys,urllib.parse; print(urllib.parse.quote(sys.stdin.read().strip(), safe=""))'; }
daemon() { api -X POST "$BASE/daemons/$(q "$1")/$2"; }
daemon_pid() { api "$BASE/daemons" | "$PY" -c "import json,sys; print([d['pid'] for d in json.load(sys.stdin)['daemons'] if d.get('key')=='$1'][0])"; }
daemon_port() { api "$BASE/daemons" | "$PY" -c "import json,sys; print([d['port'] for d in json.load(sys.stdin)['daemons'] if d.get('key')=='$1'][0])"; }
# One field of one daemon's row, or a marker when NO row carries that key. The three above index
# [0] and would raise IndexError on a row that has vanished; this one turns that into a readable
# mismatch, which matters here because the row surviving is the claim this section is about.
row_field() { api "$BASE/daemons" | "$PY" -c "import json,sys; r=[d for d in json.load(sys.stdin)['daemons'] if d.get('key')=='$1']; print(r[0].get('$2') if r else '<no such row>')"; }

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
  "landing": { "branch": "main", "durable": ["main"] },
  "harness": { "agentPortRange": [$LO, $HI], "reservedPorts": [$LO, $HI] } }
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
# The page prints this range, so it is a CLAIM about where a daemon may bind, read off the
# repo that declared it. It used to be the server's own constant echoed back, which is why
# an agent could read .agents.json and still not know.
assert "the reported range is the range the repo declared" "[$LO, $HI]" \
  "$(printf '%s' "$LIST" | jget "['port_range']")"

ALPHA_KEY="$(printf '%s' "$LIST" | "$PY" -c "import json,sys; print([d['key'] for d in json.load(sys.stdin)['daemons'] if d.get('id')=='alpha-daemon'][0])")"
BETA_KEY="$(printf '%s' "$LIST" | "$PY" -c "import json,sys; print([d['key'] for d in json.load(sys.stdin)['daemons'] if d.get('id')=='beta-daemon'][0])")"

# And the PROCESS TABLE agrees that nothing was started.
RUNNING_BEFORE="$(pgrep -f "alpha-daemon" | wc -l | tr -d ' ')"
assert "no process exists before any start" 0 "$RUNNING_BEFORE"

printf '== start runs the argv in the cwd, on an allocated port ==\n'
START="$(daemon "$ALPHA_KEY" start)"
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
if [[ "$ALPHA_PORT" -ge "$LO" && "$ALPHA_PORT" -le "$HI" ]]; then ok "the port is inside the declared range $LO-$HI"
else bad "the port is inside the declared range $LO-$HI" "got $ALPHA_PORT"; fi
case " $RESERVED " in
  *" $ALPHA_PORT "*)
    bad "the port is never one of harness.reservedPorts" "it handed out reserved $ALPHA_PORT" ;;
  *)
    ok "the port is never one of harness.reservedPorts ($RESERVED)" ;;
esac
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
daemon "$ALPHA_KEY" start >/dev/null
sleep 0.6
ALPHA_PID2="$(daemon_pid "$ALPHA_KEY")"
SPAWNED+=("$ALPHA_PID2")
daemon "$ALPHA_KEY" stop >/dev/null
sleep 0.4
if kill -0 "$ALPHA_PID2" 2>/dev/null; then bad "stop ended the process" "pid $ALPHA_PID2 is still alive"
else ok "stop ended the process"; fi
if [[ -f "$FIXROOT/alpha-daemon/daemon.json" ]]; then ok "stop left the recipe on disk"
else bad "stop left the recipe on disk" "daemon.json is gone"; fi
assert "and it is listed again as stopped" "stopped" \
  "$(api "$BASE/daemons" | "$PY" -c "import json,sys; print([d['state'] for d in json.load(sys.stdin)['daemons'] if d.get('id')=='alpha-daemon'][0])")"

printf '== a parent restart brings back only what was started ==\n'
daemon "$ALPHA_KEY" start >/dev/null
sleep 0.6
PRE_RESTART_PORT="$(daemon_port "$ALPHA_KEY")"
PRE_PID="$(daemon_pid "$ALPHA_KEY")"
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

# THE WATCHER MUST SEE WHAT THE ROUTES SEE. `/daemons` has always re-resolved `managed` per
# request; the watcher used to hold the snapshot main() resolved at startup. So a project
# added to `managed` while the server runs LISTS immediately and is never watched at all —
# the server disagreeing with itself about which projects exist. The project is created
# AFTER the restart above, so there is no reading of the run in which the watcher could
# have snapshotted it.
printf '== a project added after the server started is watched ==\n'
LATE="$ROOT/late-project"
mkdir -p "$LATE/watched"
echo "one" > "$LATE/watched/file.txt"
cat > "$LATE/daemon.json" <<JSON
{
  "daemons": [
    {
      "id": "late-daemon",
      "command": ["$PY", "-c", "import os,sys,time; sys.stderr.write(os.getcwd()); time.sleep(600)", "--port", "{port}"],
      "cwd": ".",
      "watch": ["watched"]
    }
  ]
}
JSON
DIGEST="$(api "$BASE/config" | jget "['digest']")"
api -X PATCH "$BASE/config" -d "{\"digest\": \"$DIGEST\", \"set\": {\"managed\": [\"$LATE\"]}}" >/dev/null
sleep 0.4

LATE_KEY="$LATE::late-daemon"
assert "the new project lists immediately — the route re-resolves per request" "stopped" \
  "$(api "$BASE/daemons" | "$PY" -c "import json,sys; print([d['state'] for d in json.load(sys.stdin)['daemons'] if d.get('key')=='$LATE_KEY'][0])")"

LATE_PID="$(daemon "$LATE_KEY" start | jget "['pid']")"
[[ "$LATE_PID" != "None" ]] && SPAWNED+=("$LATE_PID")
LATE_PORT="$(daemon_port "$LATE_KEY")"
case " $RESERVED " in
  *" $LATE_PORT "*) bad "its port is inside the declared range and not reserved" "reserved $LATE_PORT" ;;
  *) ok "its port ($LATE_PORT) is inside the declared range and not reserved" ;;
esac
# Longer than one watcher tick, so the poller has certainly taken a baseline fingerprint.
# Without a baseline it records the post-touch state and compares it to itself.
sleep 2.0
echo "two" > "$LATE/watched/file.txt"
LATE_PID2="None"
for _ in $(seq 1 60); do
  LATE_PID2="$(daemon_pid "$LATE_KEY")"
  [[ "$LATE_PID2" != "None" && "$LATE_PID2" != "$LATE_PID" ]] && break
  sleep 0.25
done
[[ "$LATE_PID2" != "None" && "$LATE_PID2" != "$LATE_PID" ]] && SPAWNED+=("$LATE_PID2")
if [[ "$LATE_PID2" != "None" && "$LATE_PID2" != "$LATE_PID" ]]; then
  ok "a change to its watched path restarted it: $LATE_PID -> $LATE_PID2"
else bad "a change to its watched path restarted it" "pid is still $LATE_PID" ; fi
assert "on the same port" "$LATE_PORT" "$(daemon_port "$LATE_KEY")"
daemon "$LATE_KEY" stop >/dev/null

printf '== a record whose recipe is gone keeps its row, and its port with it ==\n'
# THE PORT HAS TO COME BACK, AND THE ROW THAT OWNS IT HAS TO SURVIVE TO SAY SO. `start()`
# treats every recorded port as taken, so a record that outlives its project reserves that port
# against every future daemon for ever — and `forget` is the only verb that gives it back.
#
# THE PROJECT GOES FIRST, taken out of `managed`, which is what an operator does to unregister
# one. WHAT MUST NOT HAPPEN IS THE ROW VANISHING WITH THE PORT STILL RESERVED, and before E25.2
# that is exactly what happened: `view()` built every row from `discover()`, so a listed row was
# BY DEFINITION a registered recipe, and `forget()` refuses a registered daemon — which made the
# one control that could release the port refused on every press, ever, and the step that refusal
# names (delete the recipe) is the step that made `discover()` stop yielding the key. The leak
# `forget` exists to close was unreachable from the only surface that could reach it. So a record
# whose recipe is gone KEEPS ITS ROW, and every assertion below is about that row.
#
# THE INSTRUMENT IS A LATER ALLOCATOR'S CHOICE, in both directions, and that is why the declared
# range is four wide with BOTH ends reserved: by this point in the run alpha and the gone project
# are the only two records holding a port, and together they are exactly the two allocatable
# ports in the range. So "a daemon registered now is refused" and "this gone project's port is
# still counted against the allocator" are the SAME statement, and after the forget the very
# next daemon is handed that exact port. Nothing weaker would settle it: a stop leaves a quiet
# socket too, and a row that merely still prints the port says nothing about whether the allocator
# counts it.
GAMMA_KEY="$FIXROOT/gamma-daemon::gamma-daemon"
mkdir -p "$FIXROOT/gamma-daemon"
printf -- '---\nname: gamma\n---\n' > "$FIXROOT/gamma-daemon/SKILL.md"
cat > "$FIXROOT/gamma-daemon/daemon.json" <<JSON
{ "daemons": [ { "id": "gamma-daemon",
                 "command": ["$PY", "-c", "import time; time.sleep(600)", "--port", "{port}"] } ] }
JSON

DIGEST="$(api "$BASE/config" | jget "['digest']")"
api -X PATCH "$BASE/config" -d "{\"digest\": \"$DIGEST\", \"set\": {\"managed\": []}}" >/dev/null
assert "unregistering the project leaves its daemon's ROW on the list — the port has to be visible to be freed" 1 \
  "$(api "$BASE/daemons" | "$PY" -c "import json,sys; print(sum(1 for d in json.load(sys.stdin)['daemons'] if d.get('key')=='$LATE_KEY'))")"
assert "…saying the recipe is gone rather than claiming a live registration" "False" \
  "$(row_field "$LATE_KEY" registered)"
assert "…still on the port it was holding" "$LATE_PORT" "$(row_field "$LATE_KEY" port)"
assert "…and with no next launch, because there is no recipe left to compose one from" "None" \
  "$(row_field "$LATE_KEY" pending)"

# THE PORT IS STILL RESERVED. Said first because "the next allocator's choice" only reads as the
# gone project's port if the refusal cannot be anybody else's — and the two recorded ports are
# exactly the range's two allocatable ones, so nothing else can be holding them.
assert "the two recorded ports are exactly the two the range allows, so only these two hold it" \
  "[$((LO+1)), $((LO+2))]" \
  "$(api "$BASE/daemons" | "$PY" -c "import json,sys; print(sorted(d.get('port') for d in json.load(sys.stdin)['daemons'] if d.get('port') and d.get('key') in ('$ALPHA_KEY','$LATE_KEY')))")"
RESERVED_PROBE="$(daemon "$GAMMA_KEY" start)"
case "$RESERVED_PROBE" in
  *"no free port in the declared range"*)
    ok "the port is still reserved — a daemon registered now is offered nothing" ;;
  *) bad "the port is still reserved — a daemon registered now is offered nothing" "it answered $RESERVED_PROBE" ;;
esac
assert "and the refused start allocated nothing either" "None" "$(row_field "$GAMMA_KEY" port)"

# …AND THE OPERATOR CAN STILL FREE IT, through the one verb that frees a port. Both of `forget`'s
# refusals are false here — the recipe is gone and the process is not running — so it succeeds.
# The RELEASE is settled by the next allocator in the section below, on beta.
LATE_FORGOT="$(daemon "$LATE_KEY" forget)"
assert "the operator can still free it — forget takes the record" "True" \
  "$(printf '%s' "$LATE_FORGOT" | jget "['forgotten']")"
assert "and releases the port the gone project was holding" "$LATE_PORT" \
  "$(printf '%s' "$LATE_FORGOT" | jget "['port']")"
assert "and the row goes with it — a gone-recipe row is a lease on the port, not a permanent listing" 0 \
  "$(api "$BASE/daemons" | "$PY" -c "import json,sys; print(sum(1 for d in json.load(sys.stdin)['daemons'] if d.get('key')=='$LATE_KEY'))")"

printf '== forget releases the port a removed daemon was holding ==\n'
BETA_PID="$(daemon "$BETA_KEY" start | jget "['pid']")"
[[ "$BETA_PID" != "None" ]] && SPAWNED+=("$BETA_PID")
BETA_PORT="$(daemon_port "$BETA_KEY")"
assert "beta claims the port the removed project released" "$LATE_PORT" "$BETA_PORT"
BETA_LOG="$FIXROOT/.git/iahp-server/daemon-logs/$(printf '%s' "$BETA_KEY" | "$PY" -c 'import sys,re; print(re.sub(r"[^A-Za-z0-9._-]", "_", sys.stdin.read().strip()))').log"
if [[ -f "$BETA_LOG" ]]; then ok "and its log exists while the daemon does"
else bad "and its log exists while the daemon does" "$BETA_LOG is missing"; fi

# Still registered: a forget that dropped it would free a port the next daemon takes while
# this one still lists as stopped.
FORGET="$(daemon "$BETA_KEY" forget)"
case "$FORGET" in
  *"still registered"*) ok "forget refuses a daemon that is still registered" ;;
  *) bad "forget refuses a daemon that is still registered" "it answered $FORGET" ;;
esac

# Unregistered but STILL RUNNING — the project was deleted while its process lived, which
# is the sequence that used to strand a process: forget refused it and stop could not find
# it. The refusal has to name the pid, and the stop after it has to work.
rm -f "$FIXROOT/beta-daemon/daemon.json"
FORGET="$(daemon "$BETA_KEY" forget)"
case "$FORGET" in
  *"still running on pid $BETA_PID"*) ok "forget refuses an unregistered daemon that is still running, and names the pid" ;;
  *) bad "forget refuses an unregistered daemon that is still running" "it answered $FORGET" ;;
esac
if kill -0 "$BETA_PID" 2>/dev/null; then ok "and the refusal left the process alone"
else bad "and the refusal left the process alone" "pid $BETA_PID is gone"; fi
daemon "$BETA_KEY" stop >/dev/null
if kill -0 "$BETA_PID" 2>/dev/null; then bad "stop ends an unregistered daemon, from its record alone" "pid $BETA_PID is still alive"
else ok "stop ends an unregistered daemon, from its record alone"; fi

FORGET="$(daemon "$BETA_KEY" forget)"
assert "forget removes the record" "True" "$(printf '%s' "$FORGET" | jget "['forgotten']")"
assert "and releases the port it held" "$BETA_PORT" "$(printf '%s' "$FORGET" | jget "['port']")"
if [[ ! -f "$BETA_LOG" ]]; then ok "and removes the log"
else bad "and removes the log" "$BETA_LOG is still there"; fi
STATE_PORTS="$(jget "['daemons']" < "$FIXROOT/.git/iahp-server/daemons.json" 2>/dev/null || echo '[]')"
case "$STATE_PORTS" in
  *"$BETA_KEY"*) bad "the record is gone from daemons.json, not just from the answer" "still listed" ;;
  *) ok "the record is gone from daemons.json, not just from the answer" ;;
esac
assert "forgetting twice is the idempotent answer, not an error" "False" \
  "$(daemon "$BETA_KEY" forget | jget "['forgotten']")"

# THE OBSERVABLE PROOF THAT THE PORT CAME BACK. Four ports wide, both ends reserved,
# alpha holding one: gamma can only land on the one beta was released. And gamma is the same
# daemon the gone-recipe section above was refused — so this is one allocator, asked the same
# question twice, and the two answers are the whole of the claim: refused while the record held
# the port, handed that exact port once the record was gone.
GAMMA_PID="$(daemon "$GAMMA_KEY" start | jget "['pid']")"
[[ "$GAMMA_PID" != "None" ]] && SPAWNED+=("$GAMMA_PID")
assert "a daemon registered afterwards gets the released port, not a fresh one" "$BETA_PORT" \
  "$(daemon_port "$GAMMA_KEY")"
daemon "$GAMMA_KEY" stop >/dev/null

printf '\n%d passed, %d failed\n' "$PASSED" "$FAILED"
[[ "$FAILED" == 0 ]] || exit 1
