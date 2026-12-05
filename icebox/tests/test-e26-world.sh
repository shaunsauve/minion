#!/usr/bin/env bash
# test-e26-world — E26's world leg, one fixture per criterion, against the shipped server.
#
#   test-e26-world.sh register|daemon|attach|boot
#
# Every fact is read from the server's own answer, the project's own file, the process
# table, or the socket table. The page is not a witness here. The operator's server
# (harness.reservedPorts, port 4247) is never bound, mutated, or stopped.
#
# Exit: 0 pass · 1 a check failed · 2 the guard could not run.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PY="${PYTHON_UNDER_TEST:-python3}"
SH="$HERE/../iahp-desktop/server/iahp-server.sh"
MODE="${1:-}"
# shellcheck source=/dev/null
source "$HERE/harness-rung.sh"
# shellcheck source=/dev/null
. "$HERE/fixture-root.sh"

case "$MODE" in
  register|daemon|attach|boot) ;;
  *) echo "usage: test-e26-world.sh register|daemon|attach|boot" >&2; exit 2 ;;
esac

command -v curl >/dev/null 2>&1 || { echo "test-e26-world: curl is not on PATH" >&2; exit 2; }
if [[ "$MODE" == attach ]]; then
  command -v tmux >/dev/null 2>&1 || { echo "test-e26-world: tmux is not on PATH" >&2; exit 2; }
fi

OP_PID="$(lsof -nP -iTCP:4247 -sTCP:LISTEN -t 2>/dev/null | head -1 || true)"
echo "OPERATOR 4247 pid=${OP_PID:-none}"

PORT="$(harness_port)" || exit 2
harness_reserved_check "$PORT" || exit 2
if [[ "$PORT" == "4247" ]]; then
  echo "test-e26-world: refused to use port 4247" >&2
  exit 2
fi

export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
export IAHP_SERVER_PORT="$PORT"

FAILED=0
SERVER_STARTED=0
FIXROOT=""
ROOT=""
DAEMON_PIDS=()

ok() { printf '  ok    %s\n' "$1"; }
bad() { FAILED=1; printf '  FAIL  %s — %s\n' "$1" "$2"; }
observe() { printf 'OBSERVE %s\n' "$*"; }

http() { # http METHOD URL [BODY]
  "$PY" - "$1" "$2" "${3:-}" <<'PY'
import sys, urllib.error, urllib.request
method, url, data = sys.argv[1], sys.argv[2], sys.argv[3]
body = data.encode() if data else None
req = urllib.request.Request(url, data=body, method=method, headers={
    "X-Iahp-Source": "harness",
    "Content-Type": "application/json",
})
try:
    with urllib.request.urlopen(req, timeout=30) as resp:
        raw, code = resp.read().decode(), resp.status
except urllib.error.HTTPError as exc:
    raw, code = exc.read().decode(), exc.code
sys.stdout.write(f"{code}\n{raw}")
PY
}

split_http() {
  HTTP_CODE="$(printf '%s\n' "$1" | head -n 1)"
  HTTP_BODY="$(printf '%s\n' "$1" | tail -n +2)"
}

jget() { # jget '["k"]'  "$body"
  printf '%s' "$2" | "$PY" -c 'import json,sys; d=json.load(sys.stdin); print(d'"$1"')'
}

cleanup() {
  if [[ "$SERVER_STARTED" == 1 && -n "$FIXROOT" ]]; then
    IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" "$SH" stop >/dev/null 2>&1 || true
  fi
  local pid
  for pid in "${DAEMON_PIDS[@]+"${DAEMON_PIDS[@]}"}"; do
    if [[ -n "$pid" ]]; then kill -TERM "$pid" 2>/dev/null || true; fi
  done
  if [[ -n "$ROOT" && -d "$ROOT" ]]; then rm -rf "$ROOT"; fi
  local now
  now="$(lsof -nP -iTCP:4247 -sTCP:LISTEN -t 2>/dev/null | head -1 || true)"
  if [[ "${OP_PID:-}" != "${now:-}" ]]; then
    echo "FAIL operator server on 4247 changed: was ${OP_PID:-none}, now ${now:-none}" >&2
    FAILED=1
  else
    echo "OPERATOR 4247 unchanged pid=${now:-none}"
  fi
}
trap cleanup EXIT

init_repo() { # init_repo <dir>
  git init -q "$1"
  git -C "$1" config user.email t@t
  git -C "$1" config user.name t
  echo seed > "$1/README"
  git -C "$1" add -A
  git -C "$1" commit -qm init
}

start_server() { # start_server <repo>
  FIXROOT="$1"
  export IAHP_SERVER_REPO="$FIXROOT"
  if IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" "$SH" start; then
    SERVER_STARTED=1
  else
    echo "test-e26-world: server would not start on $PORT" >&2
    exit 1
  fi
  local i
  for i in $(seq 1 40); do
    if curl -sf -m 1 "http://127.0.0.1:$PORT/health" >/dev/null; then return 0; fi
    sleep 0.1
  done
  echo "test-e26-world: server did not answer /health on $PORT" >&2
  exit 1
}

# ---------------------------------------------------------------- register
run_register() {
  ROOT="$(fixture_mktemp e26-register test-e26-world)" || exit $?
  local parent="$ROOT/repos" name dir
  mkdir -p "$parent"
  for name in one two three four; do
    dir="$parent/$name"
    mkdir -p "$dir"
    init_repo "$dir"
  done
  # A path that is not a directory. The picker and a scan root both refuse this.
  echo "not a directory" > "$parent/not-a-dir"
  FIXROOT="$ROOT/server"
  mkdir -p "$FIXROOT"
  init_repo "$FIXROOT"
  cat > "$FIXROOT/.agents.json" <<JSON
{"server": {"port": $PORT, "staleAfterSeconds": 3600, "scanRoots": [], "managed": []},
 "landing": {"branch": "main", "durable": ["main"]}}
JSON
  git -C "$FIXROOT" add -A && git -C "$FIXROOT" commit -qm cfg
  start_server "$FIXROOT"
  local base="http://127.0.0.1:$PORT"

  split_http "$(http GET "$base/projects")"
  observe "empty registry projects=$(printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; print(len(json.load(sys.stdin).get("projects") or []))')"
  [[ "$(printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; print(len(json.load(sys.stdin).get("projects") or []))')" == 0 ]] \
    && ok "a server with nothing registered lists no projects" \
    || bad "a server with nothing registered lists no projects" "$HTTP_BODY"

  local qparent
  qparent="$(printf '%s' "$parent" | "$PY" -c 'import sys,urllib.parse; print(urllib.parse.quote(sys.stdin.read().strip(), safe=""))')"
  split_http "$(http GET "$base/candidates?path=$qparent")"
  local count
  count="$(printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; print(json.load(sys.stdin).get("count"))')"
  [[ "$count" == 4 ]] && ok "four candidate repositories" || bad "four candidate repositories" "$HTTP_BODY"
  observe "candidates=$count"

  # Tick two of the four by name. Paths come from the server's own candidate list.
  local p_one p_two p_three p_four
  p_one="$(printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; cs=json.load(sys.stdin)["candidates"]; print(next(c["path"] for c in cs if c["name"]=="one"))')"
  p_two="$(printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; cs=json.load(sys.stdin)["candidates"]; print(next(c["path"] for c in cs if c["name"]=="two"))')"
  p_three="$(printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; cs=json.load(sys.stdin)["candidates"]; print(next(c["path"] for c in cs if c["name"]=="three"))')"
  p_four="$(printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; cs=json.load(sys.stdin)["candidates"]; print(next(c["path"] for c in cs if c["name"]=="four"))')"

  local qbad
  qbad="$(printf '%s' "$parent/not-a-dir" | "$PY" -c 'import sys,urllib.parse; print(urllib.parse.quote(sys.stdin.read().strip(), safe=""))')"
  split_http "$(http GET "$base/candidates?path=$qbad")"
  observe "refusal sentence: $(printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; print(json.load(sys.stdin).get("detail",""))')"
  printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; d=json.load(sys.stdin); raise SystemExit(0 if d.get("error")=="bad_request" and "not an existing directory" in d.get("detail","") else 1)' \
    && ok "a path that is not a directory is refused with the server's sentence" \
    || bad "a path that is not a directory is refused with the server's sentence" "$HTTP_BODY"

  split_http "$(http GET "$base/config")"
  local digest before
  digest="$(jget '["digest"]' "$HTTP_BODY")"
  before="$HTTP_BODY"
  local bad_body
  bad_body="$(DIGEST="$digest" BAD="$parent/not-a-dir" "$PY" -c 'import json,os; print(json.dumps({"digest":os.environ["DIGEST"],"set":{"scanRoots":[os.environ["BAD"]]}}))')"
  split_http "$(http PATCH "$base/config" "$bad_body")"
  observe "scan-root refusal sentence: $(printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; print(json.load(sys.stdin).get("detail",""))')"
  printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; d=json.load(sys.stdin); raise SystemExit(0 if "scanRoots entry is not an existing directory" in d.get("detail","") else 1)' \
    && ok "a scan root that is not a directory is refused with the server's sentence" \
    || bad "a scan root that is not a directory is refused with the server's sentence" "$HTTP_BODY"
  split_http "$(http GET "$base/projects")"
  [[ "$(printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; print(len(json.load(sys.stdin).get("projects") or []))')" == 0 ]] \
    && ok "the refused write did not change the registry" \
    || bad "the refused write did not change the registry" "$HTTP_BODY"
  observe "registry unchanged after refusal: projects still empty"

  split_http "$(http GET "$base/config")"
  digest="$(jget '["digest"]' "$HTTP_BODY")"
  local save_body
  save_body="$(DIGEST="$digest" P1="$p_one" P2="$p_two" "$PY" -c 'import json,os; print(json.dumps({"digest":os.environ["DIGEST"],"set":{"managed":[os.environ["P1"],os.environ["P2"]],"scanRoots":[]}}))')"
  split_http "$(http PATCH "$base/config" "$save_body")"
  [[ "$HTTP_CODE" == 200 ]] && ok "save of the two ticked paths was accepted" || bad "save of the two ticked paths was accepted" "$HTTP_BODY"
  printf '%s' "$HTTP_BODY" | P1="$p_one" P2="$p_two" "$PY" -c '
import json,os,sys
d=json.load(sys.stdin)
m=d["config"]["managed"]; s=d["config"]["scanRoots"]
want={os.environ["P1"], os.environ["P2"]}
raise SystemExit(0 if set(m)==want and s==[] else 1)' \
    && ok "managed holds the two paths and scan roots stay empty" \
    || bad "managed holds the two paths and scan roots stay empty" "$HTTP_BODY"
  observe "scanRoots=$(printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; print(json.load(sys.stdin)["config"]["scanRoots"])')"

  split_http "$(http POST "$base/rescan" "{}")"
  [[ "$HTTP_CODE" == 200 ]] && ok "rescan ran" || bad "rescan ran" "$HTTP_BODY"
  split_http "$(http GET "$base/projects")"
  observe "two-project set: $(printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; ps=json.load(sys.stdin)["projects"]; print(" ".join(sorted(p["name"] for p in ps)))')"
  printf '%s' "$HTTP_BODY" | "$PY" -c '
import json,sys
ps=json.load(sys.stdin)["projects"]
names=sorted(p["name"] for p in ps)
origins=sorted({p.get("origin") for p in ps})
raise SystemExit(0 if names==["one","two"] and origins==["declared"] else 1)' \
    && ok "exactly the two ticked projects are registered, both declared" \
    || bad "exactly the two ticked projects are registered, both declared" "$HTTP_BODY"
  printf '%s' "$HTTP_BODY" | "$PY" -c '
import json,sys
names={p["name"] for p in json.load(sys.stdin)["projects"]}
raise SystemExit(0 if "three" not in names and "four" not in names else 1)' \
    && ok "the two unticked projects are absent" \
    || bad "the two unticked projects are absent" "$HTTP_BODY"
  observe "unticked absent: three four"
  observe "origin=declared"

  # Unregister "two": take it out of managed, rescan, then forget. The directory stays.
  split_http "$(http GET "$base/config")"
  digest="$(jget '["digest"]' "$HTTP_BODY")"
  local drop_body key_two
  drop_body="$(DIGEST="$digest" P1="$p_one" "$PY" -c 'import json,os; print(json.dumps({"digest":os.environ["DIGEST"],"set":{"managed":[os.environ["P1"]],"scanRoots":[]}}))')"
  split_http "$(http PATCH "$base/config" "$drop_body")"
  [[ "$HTTP_CODE" == 200 ]] && ok "the managed list no longer names the unregistered project" || bad "the managed list no longer names the unregistered project" "$HTTP_BODY"
  observe "managed after unregister=$(printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; print(json.load(sys.stdin)["config"]["managed"])')"
  split_http "$(http POST "$base/rescan" "{}")"
  split_http "$(http GET "$base/projects")"
  key_two="$(printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; ps=json.load(sys.stdin)["projects"]; print(next(p["key"] for p in ps if p["name"]=="two"))')"
  local origin_two
  origin_two="$(printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; ps=json.load(sys.stdin)["projects"]; print(next(p["origin"] for p in ps if p["name"]=="two"))')"
  observe "origin of two after it left managed: $origin_two"
  [[ "$origin_two" != "declared" ]] && ok "leaving managed withdraws the declaration" || bad "leaving managed withdraws the declaration" "origin still $origin_two"
  local qkey
  qkey="$(printf '%s' "$key_two" | "$PY" -c 'import sys,urllib.parse; print(urllib.parse.quote(sys.stdin.read().strip(), safe=""))')"
  split_http "$(http POST "$base/projects/$qkey/forget")"
  observe "forget answer: $HTTP_BODY"
  [[ "$HTTP_CODE" == 200 ]] && ok "forget removes the project that is no longer declared" || bad "forget removes the project that is no longer declared" "$HTTP_BODY"
  split_http "$(http GET "$base/projects")"
  printf '%s' "$HTTP_BODY" | "$PY" -c '
import json,sys
names=sorted(p["name"] for p in json.load(sys.stdin)["projects"])
raise SystemExit(0 if names==["one"] else 1)' \
    && ok "the project list no longer names the unregistered project" \
    || bad "the project list no longer names the unregistered project" "$HTTP_BODY"
  observe "project list after unregister: $(printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; print(" ".join(sorted(p["name"] for p in json.load(sys.stdin)["projects"])))')"
  if [[ -d "$p_two" ]]; then
    ok "unregister leaves the directory on disk"
    observe "directory still present: $p_two"
  else
    bad "unregister leaves the directory on disk" "$p_two is gone"
  fi
  # The other project and the two that were never ticked are still on disk too.
  [[ -d "$p_one" && -d "$p_three" && -d "$p_four" ]] && ok "nothing else was deleted" || bad "nothing else was deleted" "a sibling directory is gone"
}

# ---------------------------------------------------------------- daemon
free_port() {
  local salt="$1" p
  p="$(harness_port "$salt")" || return 2
  harness_reserved_check "$p" || return 2
  if [[ "$p" == "4247" || "$p" == "$PORT" ]]; then
    echo "test-e26-world: daemon port collided with a reserved port" >&2
    return 2
  fi
  printf '%s\n' "$p"
}

socket_table() { # socket_table <port>
  echo "SOCKET TABLE port $1:"
  lsof -nP -iTCP:"$1" -sTCP:LISTEN 2>/dev/null || echo "(no listener)"
}
process_table() { # process_table <pid>
  echo "PROCESS TABLE pid $1:"
  if [[ -n "$1" ]]; then ps -o pid=,args= -p "$1" 2>/dev/null || echo "(no process)"; else echo "(no pid)"; fi
}

run_daemon() {
  local dport
  dport="$(free_port "$(($$ + 41))")" || exit 2
  ROOT="$(fixture_mktemp e26-daemon test-e26-world)" || exit $?
  FIXROOT="$ROOT/server"
  mkdir -p "$FIXROOT"
  init_repo "$FIXROOT"
  cat > "$FIXROOT/.agents.json" <<JSON
{"server": {"port": $PORT, "staleAfterSeconds": 3600, "scanRoots": [], "managed": []},
 "landing": {"branch": "main", "durable": ["main"]},
 "harness": {"agentPortRange": [$dport, $dport], "reservedPorts": []}}
JSON
  git -C "$FIXROOT" add -A && git -C "$FIXROOT" commit -qm cfg

  local alpha="$ROOT/alpha" beta="$ROOT/beta"
  mkdir -p "$alpha" "$beta"
  init_repo "$alpha"
  init_repo "$beta"
  cat > "$ROOT/listen.py" <<'PY'
import os, sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
port = int(sys.argv[sys.argv.index("--port") + 1])
class H(BaseHTTPRequestHandler):
    def do_GET(self):
        b = str(os.getpid()).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)
    def log_message(self, fmt, *args):
        return
ThreadingHTTPServer(("127.0.0.1", port), H).serve_forever()
PY
  for dir in "$alpha" "$beta"; do
    mkdir -p "$dir/watched"
    echo one > "$dir/watched/file.txt"
    cat > "$dir/daemon.json" <<JSON
{"daemons": [{"id": "helper", "command": ["$PY", "$ROOT/listen.py", "--port", "{port}"], "cwd": ".", "watch": ["watched"]}]}
JSON
    git -C "$dir" add -A && git -C "$dir" commit -qm recipe
  done

  start_server "$FIXROOT"
  local base="http://127.0.0.1:$PORT"
  split_http "$(http GET "$base/config")"
  local digest
  digest="$(jget '["digest"]' "$HTTP_BODY")"
  # Real paths, so the registry and the process cwd agree on macOS /var vs /private/var.
  alpha="$(cd "$alpha" && pwd -P)"
  beta="$(cd "$beta" && pwd -P)"
  local save_body
  save_body="$(DIGEST="$digest" A="$alpha" B="$beta" "$PY" -c 'import json,os; print(json.dumps({"digest":os.environ["DIGEST"],"set":{"managed":[os.environ["A"],os.environ["B"]],"scanRoots":[]}}))')"
  split_http "$(http PATCH "$base/config" "$save_body")"
  [[ "$HTTP_CODE" == 200 ]] || { bad "register the two projects" "$HTTP_BODY"; return; }
  split_http "$(http POST "$base/rescan" "{}")"
  [[ "$HTTP_CODE" == 200 ]] || { bad "rescan" "$HTTP_BODY"; return; }

  split_http "$(http GET "$base/daemons")"
  local akey
  akey="$(printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; ds=json.load(sys.stdin)["daemons"]; print(next(d["key"] for d in ds if d.get("id")=="helper" and "alpha" in d.get("key","")))')"
  local bkey
  bkey="$(printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; ds=json.load(sys.stdin)["daemons"]; print(next(d["key"] for d in ds if d.get("id")=="helper" and "beta" in d.get("key","")))')"
  observe "daemon listed: $akey"
  local qakey qbkey
  qakey="$(printf '%s' "$akey" | "$PY" -c 'import sys,urllib.parse; print(urllib.parse.quote(sys.stdin.read().strip(), safe=""))')"
  qbkey="$(printf '%s' "$bkey" | "$PY" -c 'import sys,urllib.parse; print(urllib.parse.quote(sys.stdin.read().strip(), safe=""))')"

  split_http "$(http POST "$base/daemons/$qakey/start")"
  [[ "$HTTP_CODE" == 200 ]] || { bad "start" "$HTTP_BODY"; return; }
  local pid port
  pid="$(jget '["pid"]' "$HTTP_BODY")"
  port="$(jget '["port"]' "$HTTP_BODY")"
  DAEMON_PIDS+=("$pid")
  observe "named port: $port"
  [[ "$port" == "$dport" ]] && ok "the daemon's port is the port its record's range names" || bad "the daemon's port is the port its record's range names" "got $port wanted $dport"
  sleep 0.4
  process_table "$pid"
  socket_table "$port"
  if ps -o pid= -p "$pid" >/dev/null 2>&1; then ok "process table shows the daemon"; else bad "process table shows the daemon" "pid $pid absent"; fi
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null | grep -qx "$pid"; then
    ok "socket table shows that pid listening on the named port"
    observe "socket table holds pid $pid on port $port"
  else
    bad "socket table shows that pid listening on the named port" "$(lsof -nP -iTCP:"$port" -sTCP:LISTEN 2>/dev/null || true)"
  fi

  split_http "$(http POST "$base/daemons/$qakey/stop")"
  sleep 0.4
  process_table "$pid"
  if ps -o pid= -p "$pid" >/dev/null 2>&1; then bad "stop ends the process" "pid $pid still alive"; else ok "stop ends the process"; fi
  split_http "$(http GET "$base/daemons")"
  local held
  held="$(printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; ds=json.load(sys.stdin)["daemons"]; print(next(d.get("port") for d in ds if d.get("key")==sys.argv[1]))' "$akey")"
  [[ "$held" == "$port" ]] && ok "stop keeps the port assignment" || bad "stop keeps the port assignment" "port field is $held"
  observe "port still held after stop: $held"
  socket_table "$port"

  split_http "$(http POST "$base/daemons/$qakey/start")"
  pid="$(jget '["pid"]' "$HTTP_BODY")"
  port="$(jget '["port"]' "$HTTP_BODY")"
  DAEMON_PIDS+=("$pid")
  sleep 0.3
  split_http "$(http POST "$base/daemons/$qakey/forget")"
  observe "forget while registered: $HTTP_BODY"
  printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; d=json.load(sys.stdin); raise SystemExit(0 if "still registered" in d.get("detail","") else 1)' \
    && ok "forget is refused while the recipe is registered" \
    || bad "forget is refused while the recipe is registered" "$HTTP_BODY"
  if ps -o pid= -p "$pid" >/dev/null 2>&1; then
    ok "the registered-forget refusal left the process alive"
    observe "registered-forget left live pid $pid"
    process_table "$pid"
  else
    bad "the registered-forget refusal left the process alive" "pid $pid is gone"
  fi

  # Launch edit: the running argv stays, the next launch differs.
  "$PY" - "$alpha/daemon.json" <<'PY'
import json, sys
path = sys.argv[1]
doc = json.load(open(path))
doc["daemons"][0]["command"].append("--gen")
doc["daemons"][0]["command"].append("2")
json.dump(doc, open(path, "w"))
PY
  sleep 0.3
  split_http "$(http GET "$base/daemons")"
  printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; d=next(x for x in json.load(sys.stdin)["daemons"] if "alpha" in x.get("key","")); raise SystemExit(0 if d.get("pending_differs") else 1)' \
    && ok "a changed launch is reported as differing from the one running" \
    || bad "a changed launch is reported as differing from the one running" "$HTTP_BODY"
  observe "running versus next: $(printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; d=next(x for x in json.load(sys.stdin)["daemons"] if "alpha" in x.get("key","")); print(json.dumps({"pending_differs": d.get("pending_differs"), "pending_changes": d.get("pending_changes")}))')"
  local args
  args="$(ps -o args= -p "$pid" 2>/dev/null || true)"
  process_table "$pid"
  if [[ "$args" != *"--gen"* ]]; then ok "the running process still has the old argv"; else bad "the running process still has the old argv" "$args"; fi

  # A crash does not restart it.
  kill -KILL "$pid" 2>/dev/null || true
  sleep 3
  if ps -o pid= -p "$pid" >/dev/null 2>&1; then bad "a crash stays down" "pid $pid came back"; else ok "a crash stays down"; fi
  split_http "$(http GET "$base/daemons")"
  local state after
  state="$(printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; print(next(d.get("state") for d in json.load(sys.stdin)["daemons"] if "alpha" in d.get("key","")))')"
  after="$(printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; print(next(d.get("pid") for d in json.load(sys.stdin)["daemons"] if "alpha" in d.get("key","")))')"
  [[ "$state" == "exited" ]] && ok "the row reads exited after the crash" || bad "the row reads exited after the crash" "state=$state pid=$after"
  observe "crash stayed down: state=$state pid=$after"
  socket_table "$port"

  split_http "$(http POST "$base/daemons/$qakey/start")"
  pid="$(jget '["pid"]' "$HTTP_BODY")"
  port="$(jget '["port"]' "$HTTP_BODY")"
  DAEMON_PIDS+=("$pid")
  sleep 0.4
  local before_pid="$pid"
  "$PY" "$HERE/project_asks.py" --project "$alpha" ask --id helper --verb restart --why "e26 apply" --session e26 \
    || bad "the agent could ask from inside the project" "project_asks exited $?"
  local i newpid
  newpid="$before_pid"
  for i in $(seq 1 20); do
    split_http "$(http GET "$base/daemons")"
    newpid="$(printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; print(next(d.get("pid") for d in json.load(sys.stdin)["daemons"] if "alpha" in d.get("key","")))')"
    if [[ -n "$newpid" && "$newpid" != "$before_pid" && "$newpid" != "None" ]]; then break; fi
    sleep 0.4
  done
  DAEMON_PIDS+=("$newpid")
  observe "agent restart pid $before_pid -> $newpid on port $port"
  [[ "$newpid" != "$before_pid" && -n "$newpid" && "$newpid" != "None" ]] && ok "an in-project request replaced the process once" || bad "an in-project request replaced the process once" "pid stayed $before_pid"
  local nowport
  nowport="$(printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; print(next(d.get("port") for d in json.load(sys.stdin)["daemons"] if "alpha" in d.get("key","")))')"
  [[ "$nowport" == "$port" ]] && ok "the replacement is on the same port" || bad "the replacement is on the same port" "port $nowport was $port"
  sleep 0.3
  process_table "$newpid"
  socket_table "$port"
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null | grep -qx "$newpid"; then
    ok "socket table shows the new pid on the same port"
  else
    bad "socket table shows the new pid on the same port" "$(lsof -nP -iTCP:"$port" -sTCP:LISTEN 2>/dev/null || true)"
  fi
  pid="$newpid"

  # A request that names the other project's daemon, written inside beta, does not touch alpha.
  "$PY" - "$beta" "$alpha" <<'PY'
import json, os, sys, time
beta, alpha = sys.argv[1], sys.argv[2]
directory = os.path.join(beta, ".iahp", "requests")
os.makedirs(directory, exist_ok=True)
doc = {"version": 1, "kind": "iahp.daemon-request", "verb": "restart", "id": "helper",
       "project": alpha, "why": "e26 cross-project", "requested_by": "e26-beta"}
path = os.path.join(directory, f"{time.time_ns()}-restart-helper.json")
with open(path, "w") as fh:
    json.dump(doc, fh)
    fh.write("\n")
print(path)
PY
  sleep 3
  split_http "$(http GET "$base/daemons")"
  local still
  still="$(printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; print(next(d.get("pid") for d in json.load(sys.stdin)["daemons"] if "alpha" in d.get("key","")))')"
  [[ "$still" == "$pid" ]] && ok "a request in the other project does not touch this daemon" || bad "a request in the other project does not touch this daemon" "alpha pid $pid became $still"
  observe "cross-project left alpha pid $still"
  if ps -o pid= -p "$pid" >/dev/null 2>&1; then ok "alpha's process is still the same one"; else bad "alpha's process is still the same one" "pid $pid is gone"; fi

  rm -f "$alpha/daemon.json"
  sleep 0.5
  split_http "$(http POST "$base/daemons/$qakey/forget")"
  observe "forget while running: $HTTP_BODY"
  printf '%s' "$HTTP_BODY" | "$PY" -c 'import json,sys; d=json.load(sys.stdin); raise SystemExit(0 if "still running" in d.get("detail","") else 1)' \
    && ok "forget is refused while the process is running" \
    || bad "forget is refused while the process is running" "$HTTP_BODY"
  if ps -o pid= -p "$pid" >/dev/null 2>&1; then
    ok "the running-forget refusal left the process alive"
    observe "running-forget left live pid $pid"
    process_table "$pid"
  else
    bad "the running-forget refusal left the process alive" "pid $pid is gone"
  fi

  split_http "$(http POST "$base/daemons/$qakey/stop")"
  sleep 0.4
  split_http "$(http POST "$base/daemons/$qakey/forget")"
  [[ "$HTTP_CODE" == 200 ]] && ok "forget after stop releases the record" || bad "forget after stop releases the record" "$HTTP_BODY"
  local released="$port"
  split_http "$(http POST "$base/daemons/$qbkey/start")"
  local bpid bport
  bpid="$(jget '["pid"]' "$HTTP_BODY")"
  bport="$(jget '["port"]' "$HTTP_BODY")"
  DAEMON_PIDS+=("$bpid")
  sleep 0.4
  [[ "$bport" == "$released" ]] && ok "the next daemon receives the port the forgotten one held" || bad "the next daemon receives the port the forgotten one held" "next port $bport released $released"
  observe "next daemon port: $bport (released $released)"
  process_table "$bpid"
  socket_table "$bport"
  if lsof -nP -iTCP:"$bport" -sTCP:LISTEN -t 2>/dev/null | grep -qx "$bpid"; then
    ok "socket table shows the next daemon on that port"
  else
    bad "socket table shows the next daemon on that port" "$(lsof -nP -iTCP:"$bport" -sTCP:LISTEN 2>/dev/null || true)"
  fi
}

# ---------------------------------------------------------------- attach
run_attach() {
  ROOT="$(fixture_mktemp e26-attach test-e26-world)" || exit $?
  local project="$ROOT/project"
  mkdir -p "$project"
  init_repo "$project"
  FIXROOT="$ROOT/server"
  mkdir -p "$FIXROOT"
  init_repo "$FIXROOT"
  project="$(cd "$project" && pwd -P)"
  cat > "$FIXROOT/.agents.json" <<JSON
{"server": {"port": $PORT, "staleAfterSeconds": 3600, "scanRoots": [], "managed": ["$project"]},
 "landing": {"branch": "main", "durable": ["main"]}}
JSON
  git -C "$FIXROOT" add -A && git -C "$FIXROOT" commit -qm cfg
  start_server "$FIXROOT"
  local base="http://127.0.0.1:$PORT"
  split_http "$(http POST "$base/rescan" "{}")"
  [[ "$HTTP_CODE" == 200 ]] || { bad "rescan" "$HTTP_BODY"; return; }

  local secret_a="e26-secret-alpha-9f3c" secret_b="e26-secret-beta-9f3c"
  local bodies="$ROOT/bodies.txt"
  : > "$bodies"
  split_http "$(http POST "$base/connectors" "$(printf '%s' "$secret_a" | "$PY" -c 'import json,sys; print(json.dumps({"platform":"fixture","label":"work","secret":sys.stdin.read().strip()}))')")"
  printf '%s\n' "$HTTP_BODY" >> "$bodies"
  local cid
  cid="$(jget '["id"]' "$HTTP_BODY")"
  [[ -n "$cid" && "$cid" != "None" ]] && ok "a connector row was saved" || bad "a connector row was saved" "$HTTP_BODY"
  printf '%s' "$HTTP_BODY" | SECRET="$secret_a" "$PY" -c 'import os,sys; raise SystemExit(0 if os.environ["SECRET"] not in sys.stdin.read() else 1)' \
    && ok "the establish response does not contain the secret" \
    || bad "the establish response does not contain the secret" "$HTTP_BODY"
  split_http "$(http GET "$base/connectors")"
  printf '%s\n' "$HTTP_BODY" >> "$bodies"
  split_http "$(http GET "$base/connectors/$cid")"
  printf '%s\n' "$HTTP_BODY" >> "$bodies"
  if grep -F -q "$secret_a" "$bodies"; then
    bad "the secret is absent from every HTTP response" "it leaked"
  else
    ok "the secret is absent from every HTTP response"
    observe "secret absent from response bodies"
  fi
  local state="$FIXROOT/.git/iahp-server/connectors.json"
  # The runtime dir follows the common dir. A fresh repo's common dir is .git.
  if [[ ! -f "$state" ]]; then
    state="$(git -C "$FIXROOT" rev-parse --path-format=absolute --git-common-dir)/iahp-server/connectors.json"
  fi
  if [[ -f "$state" ]] && grep -F -q "$secret_a" "$state"; then
    ok "the secret is present in the server's stored state"
    observe "secret present in stored state: $state"
  else
    bad "the secret is present in the server's stored state" "missing from $state"
  fi
  split_http "$(http POST "$base/connectors/$cid/replace" "$(printf '%s' "$secret_b" | "$PY" -c 'import json,sys; print(json.dumps({"secret":sys.stdin.read().strip()}))')")"
  printf '%s\n' "$HTTP_BODY" >> "$bodies"
  [[ "$(jget '["id"]' "$HTTP_BODY")" == "$cid" ]] && ok "replace keeps the same row" || bad "replace keeps the same row" "$HTTP_BODY"
  if grep -F -q "$secret_b" "$bodies"; then bad "the replacement secret is absent from the response" "it leaked"; else ok "the replacement secret is absent from the response"; fi
  local nrows
  nrows="$("$PY" -c 'import json,sys; print(len(json.load(open(sys.argv[1])).get("connectors") or {}))' "$state")"
  [[ "$nrows" == 1 ]] && ok "replace keeps a single row" || bad "replace keeps a single row" "rows=$nrows"
  observe "connector rows after replace: $nrows"
  grep -F -q "$secret_b" "$state" && ok "the stored secret is the replacement" || bad "the stored secret is the replacement" "state file"
  grep -F -q "$secret_a" "$state" && bad "the old secret is gone from stored state" "still present" || ok "the old secret is gone from stored state"
  observe "secret absent from later read-back"

  local qproj
  qproj="$(printf '%s' "$project" | "$PY" -c 'import sys,urllib.parse; print(urllib.parse.quote(sys.stdin.read().strip(), safe=""))')"
  split_http "$(http POST "$base/schedule/$qproj" '{"tmux":"e26-sched","time":"0 0 1 1 *","payload":{"kind":"prompt","text":"hello"}}')"
  local sid
  sid="$(jget '["id"]' "$HTTP_BODY")"
  [[ -f "$project/schedule.json" ]] && ok "the schedule is written into the project's own file" || bad "the schedule is written into the project's own file" "no schedule.json"
  grep -F -q "$sid" "$project/schedule.json" && ok "the project's file holds the id" || bad "the project's file holds the id" "$(cat "$project/schedule.json" 2>/dev/null || true)"
  observe "schedule file: $project/schedule.json id=$sid"
  split_http "$(http DELETE "$base/schedule/$qproj/$sid")"
  [[ "$(jget '["deleted"]' "$HTTP_BODY")" == "$sid" ]] && ok "delete removes the id" || bad "delete removes the id" "$HTTP_BODY"
  if grep -F -q "$sid" "$project/schedule.json" 2>/dev/null; then
    bad "the id is gone from the project's file" "still there"
  else
    ok "the id is gone from the project's file"
  fi
  observe "delete removed id $sid"
  split_http "$(http DELETE "$base/schedule/$qproj/$sid")"
  [[ "$(jget '["error"]' "$HTTP_BODY")" == "not_found" ]] && ok "a second delete is not-found" || bad "a second delete is not-found" "$HTTP_BODY"
  observe "second delete: $(jget '["error"]' "$HTTP_BODY") $(jget '["detail"]' "$HTTP_BODY")"

  # Expired connector: establish already happened; flip the stored state, then fire.
  "$PY" - "$state" "$cid" <<'PY'
import json, os, sys
path, cid = sys.argv[1], sys.argv[2]
data = json.load(open(path))
data["connectors"][cid]["state"] = "expired"
tmp = path + ".tmp"
with open(tmp, "w") as fh:
    json.dump(data, fh)
os.replace(tmp, path)
PY
  split_http "$(http POST "$base/schedule/$qproj" "$(CID="$cid" "$PY" -c 'import json,os; print(json.dumps({"tmux":"e26-expired-never","time":"0 0 1 1 *","payload":{"kind":"prompt","text":"do not send"},"agent":"claude","login_id":os.environ["CID"]}))')")"
  local fsid
  fsid="$(jget '["id"]' "$HTTP_BODY")"
  local sessions_before
  sessions_before="$(tmux list-sessions -F '#{session_name}' 2>/dev/null || true)"
  split_http "$(http POST "$base/schedule/$qproj/$fsid/fire")"
  observe "expired fire: $HTTP_BODY"
  [[ "$(jget '["result"]' "$HTTP_BODY")" == "connector expired" ]] && ok "the fire records connector expired" || bad "the fire records connector expired" "$HTTP_BODY"
  [[ "$(jget '["sender"]' "$HTTP_BODY")" == "None" && "$(jget '["row_id"]' "$HTTP_BODY")" == "None" ]] \
    && ok "the fire sends nothing" || bad "the fire sends nothing" "$HTTP_BODY"
  local recorded
  recorded="$("$PY" -c 'import json,sys; print(json.load(open(sys.argv[1]))["schedules"][sys.argv[2]]["last_result"])' "$project/schedule.json" "$fsid")"
  [[ "$recorded" == "connector expired" ]] && ok "the project's schedule file records the result" || bad "the project's schedule file records the result" "$recorded"
  observe "schedule file records: $recorded"
  if tmux has-session -t "e26-expired-never" 2>/dev/null; then
    bad "the fire starts no session" "tmux session e26-expired-never exists"
  else
    ok "the fire starts no session"
  fi
  local sessions_after
  sessions_after="$(tmux list-sessions -F '#{session_name}' 2>/dev/null || true)"
  [[ "$sessions_before" == "$sessions_after" ]] && ok "no new tmux session appeared" || bad "no new tmux session appeared" "before [$sessions_before] after [$sessions_after]"
  observe "no send and no new session"
}

# ---------------------------------------------------------------- boot
run_boot() {
  local dest="${2:-}"
  ROOT="$(fixture_mktemp e26-boot test-e26-world)" || exit $?
  local project="$ROOT/project"
  mkdir -p "$project"
  init_repo "$project"
  project="$(cd "$project" && pwd -P)"
  FIXROOT="$ROOT/server"
  mkdir -p "$FIXROOT"
  init_repo "$FIXROOT"
  cat > "$FIXROOT/.agents.json" <<JSON
{"server": {"port": $PORT, "staleAfterSeconds": 3600, "scanRoots": [], "managed": ["$project"]},
 "landing": {"branch": "main", "durable": ["main"]}}
JSON
  git -C "$FIXROOT" add -A && git -C "$FIXROOT" commit -qm cfg
  local n body
  for n in 1 2; do
    start_server "$FIXROOT"
    split_http "$(http POST "http://127.0.0.1:$PORT/rescan" "{}")"
    split_http "$(http GET "http://127.0.0.1:$PORT/projects")"
    body="$HTTP_BODY"
    printf '%s' "$body" | "$PY" -c 'import json,sys,os; d=json.load(sys.stdin); names=[p.get("name") for p in d.get("projects") or []]; raise SystemExit(0 if "project" in names else 1)' \
      && ok "boot $n names the fixture project" || bad "boot $n names the fixture project" "$body"
    observe "boot $n body names fixture project"
    if [[ -n "$dest" ]]; then printf '%s\n' "$body" > "$dest/e26-boot-$n.txt"; fi
    printf '%s\n' "$body"
    IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" "$SH" stop >/dev/null 2>&1 || true
    SERVER_STARTED=0
    sleep 0.3
  done
}

case "$MODE" in
  register) run_register ;;
  daemon) run_daemon ;;
  attach) run_attach ;;
  boot) run_boot "$@" ;;
esac

if [[ "$FAILED" -ne 0 ]]; then
  echo "test-e26-world $MODE: FAILED"
  exit 1
fi
echo "test-e26-world $MODE: passed"
exit 0
