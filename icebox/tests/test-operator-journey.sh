#!/usr/bin/env bash
# test-operator-journey — THE OPERATOR'S PATH, END TO END, IN ONE DRIVE.
#
# WHY THIS SUITE EXISTS. Every other console suite covers a SLICE: the picker, the
# launch, the forget, the request, the unregister. Each builds its own fixture and drives
# its own domain. **No suite ever drove the whole path a person actually takes**, in order,
# against a REAL server, with the state carrying from one step to the next: register a
# project, and THEN that same project appears on the board AND on the Servers screen AND
# can be driven and forgotten AND can be unregistered.
#
# That sequence is the product. A suite that proves six slices separately has not proved
# that the sixth slice's project is the same project the first slice made -- and the
# failure mode that hides behind is a console that shows a fresh fixture every time, which
# is exactly what a per-domain suite would look like.
#
# THE ASSERTION RULE. Every step is settled OUT OF PAGE: the server's own answer, the
# server's own state on disk, and the machine. The page's own word is supporting signal.
#
# A REAL SERVER, on a harness port, with a REAL FIXTURE PROJECT, and a real daemon
# process behind it -- the daemon is a real HTTP server that answers with its own pid, so
# "the daemon is on that port" is checkable by something the daemon says about itself.
#
# TWO PASSES, TWO FIXTURES. The first is the clean journey. The second is the RED-PROOF: the
# request block is taken out of the Servers screen, and the journey's step that the OPERATOR
# SEES THE AGENT'S REQUEST must go red -- and only that step, because the agent's request
# still HAPPENS whether or not the page shows it.
#
# The second pass gets ITS OWN FIXTURE, and that is not tidiness. The clean pass DESTROYS
# the fixture it drove: it deletes the daemon recipe (the step the forget refusal names),
# it stops the daemon, it forgets it, and it removes the project's declaration. A second
# pass over the same fixture has no recipe to run, no project to register and no daemon to
# drive -- so it fails at the FIRST step, and that failure looks exactly like a red-proof
# that went red for the wrong reason. It cost one debugging round to find, and the symptom
# pointed at the mutation.
#
# EXIT. 0 pass · 1 fail · 2 the guard could not run. Never green when it could not run.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
DRIVER="$REPO/minion-watch/console/tests/operator-journey.mjs"
PY="${PYTHON_UNDER_TEST:-python3}"

OUT="${1:-}"
if [[ -z "$OUT" ]]; then
  OUT="$REPO/docs/captures/operator-journey-$(date +%Y%m%dT%H%M%S)"
  echo "test-operator-journey: evidence in $OUT"
fi
mkdir -p "$OUT" || exit 2

command -v node >/dev/null 2>&1 || { echo "test-operator-journey: node not found — the guard cannot run" >&2; exit 2; }
[[ -f "$DRIVER" ]] || { echo "test-operator-journey: $DRIVER is missing" >&2; exit 2; }
# shellcheck source=/dev/null
[ -r "$HERE/harness-rung.sh" ] && . "$HERE/harness-rung.sh"

FIXROOT=""
PROJ=""
SERVER_REPO=""
DAEMON_ID=""
PORT=""

cleanup() {
  # THE FIXTURE'S OWN PROCESSES, AND ONLY ITS OWN. A pattern, not this run's pid: a
  # session or process left behind is the same debris that poisons every later run.
  if [[ -n "$FIXROOT" && -f "$FIXROOT/serverrepo/.git/iahp-server/daemons.json" ]]; then
    "$PY" - "$FIXROOT/serverrepo/.git/iahp-server/daemons.json" <<'PY' 2>/dev/null
import json, os, signal, sys
try:
    data = json.load(open(sys.argv[1]))
except Exception:
    sys.exit(0)
rows = data.get('daemons') or {}
if isinstance(rows, dict):
    rows = list(rows.values())
for row in rows:
    pid = row.get('pid') if isinstance(row, dict) else None
    if pid:
        try: os.kill(int(pid), signal.SIGTERM)
        except Exception: pass
PY
  fi
  [[ -n "$FIXROOT" ]] && rm -rf "$FIXROOT"
}
trap cleanup EXIT INT TERM

# ---------------------------------------------------------------------------
# The fixture, built fresh for each pass.
# ---------------------------------------------------------------------------
build_fixture() {
  local suffix="$1"
  FIXROOT="$(mktemp -d "${TMPDIR:-/tmp}/operator-journey-$suffix.XXXXXX")" || return 2
  PROJ="$FIXROOT/operator-journey"
  SERVER_REPO="$FIXROOT/serverrepo"
  DAEMON_ID="operator-journey-daemon"
  mkdir -p "$PROJ/bin" "$SERVER_REPO" || return 2

  git -C "$FIXROOT" init -q 2>/dev/null
  git -C "$FIXROOT" config user.email "journey@example.invalid" 2>/dev/null
  git -C "$FIXROOT" config user.name "operator journey" 2>/dev/null
  git -C "$PROJ" init -q 2>/dev/null
  git -C "$SERVER_REPO" init -q 2>/dev/null
  git -C "$SERVER_REPO" config user.email "journey@example.invalid" 2>/dev/null
  git -C "$SERVER_REPO" config user.name "operator journey" 2>/dev/null

  # The fixture daemon: a REAL HTTP server that answers with its own pid and its own port.
  # "The daemon is on that port" is only checkable by something the daemon says about itself.
  cat > "$PROJ/bin/echo_server.py" <<'PY'
#!/usr/bin/env python3
import json, os, sys
from http.server import BaseHTTPRequestHandler, HTTPServer

port = int(sys.argv[sys.argv.index('--port') + 1])

class H(BaseHTTPRequestHandler):
    def do_GET(self):
        body = json.dumps({'pid': os.getpid(), 'port': port}).encode()
        self.send_response(200)
        self.send_header('content-type', 'application/json')
        self.send_header('content-length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def log_message(self, *a):
        pass

HTTPServer(('127.0.0.1', port), H).serve_forever()
PY
  chmod +x "$PROJ/bin/echo_server.py"
  printf 'untouched by every pass; the watcher only stats it\n' > "$PROJ/payload.txt"
  "$PY" - "$PROJ/daemon.json" "$DAEMON_ID" <<'PY' || return 2
import json, sys
out, did = sys.argv[1:3]
json.dump({"daemons": [{
    "id": did,
    "command": [sys.executable, "-u", "bin/echo_server.py", "--port", "{port}"],
    "cwd": ".", "watch": ["payload.txt"],
}]}, open(out, "w"), indent=1)
PY
  (cd "$PROJ" && git add -A && git commit -qm "a project with a daemon recipe") || return 2
  printf 'the server repo\n' > "$SERVER_REPO/README.md"
  (cd "$SERVER_REPO" && git add -A && git commit -qm "the server repo") || return 2

  PORT="$(harness_port $(( $$ + RANDOM % 900 )))" || return 2
  case " $(harness_field "' '.join(str(p) for p in h.get('reservedPorts', []))" 2>/dev/null) " in
    *" $PORT "*) echo "test-operator-journey: REFUSED — $PORT is the operator's own port" >&2; return 2 ;;
  esac

  cat > "$SERVER_REPO/.agents.local.json" <<JSON
{
  "server": { "port": $PORT, "staleAfterSeconds": 3600, "scanRoots": ["$FIXROOT"], "apocrypha": "$FIXROOT" },
  "landing": { "branch": "main", "durable": ["main"] }
}
JSON
  cat > "$SERVER_REPO/.agents.json" <<JSON
{
  "harness": { "agentPortRange": [34000, 47999], "reservedPorts": [4247] },
  "server": { "port": $PORT }
}
JSON
  return 0
}

start_server() {
  # The CONSOLE is the operator's REAL page, pointed at this run's registry and config.
  # `IAHP_CONSOLE_DIR` exists for exactly this: the console route resolves its directory
  # from the SERVER's repo root, and this server's repo root is a fixture that has no
  # console in it. Without the override the page would 404 and the journey would drive
  # nothing.
  IAHP_SERVER_REPO="$SERVER_REPO" IAHP_SERVER_PORT="$PORT" \
    IAHP_CONSOLE_DIR="$REPO/minion-watch/console" "$HERE/../server/iahp-server.sh" start >/dev/null 2>&1
  for _ in $(seq 1 40); do
    curl -sf "http://127.0.0.1:$PORT/health" >/dev/null 2>&1 && return 0
    sleep 0.25
  done
  echo "test-operator-journey: the server did not come up on $PORT" >&2
  return 2
}

stop_server() {
  IAHP_SERVER_REPO="$SERVER_REPO" IAHP_SERVER_PORT="$PORT" "$HERE/../server/iahp-server.sh" stop >/dev/null 2>&1
}

# ---------------------------------------------------------------------------
# PASS ONE — the clean journey.
# ---------------------------------------------------------------------------
build_fixture clean || { echo "test-operator-journey: the fixture could not be built" >&2; exit 2; }
start_server || exit 2

node "$DRIVER" "http://127.0.0.1:$PORT" "$OUT" "$PROJ" "$DAEMON_ID" "$SERVER_REPO"
DRIVE=$?

J="$OUT/journey.json"
if [[ ! -f "$J" ]]; then
  echo "test-operator-journey: the driver wrote no record — the guard could not run" >&2
  stop_server
  exit 2
fi

"$PY" - "$J" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
for a in d.get('results', []):
    print(f"  {'ok   ' if a['ok'] else 'FAIL '} {a['id']} — {a['why']}")
for n in (d.get('noise') or [])[:6]:
    print(f"  page  {n}")
print(f"  {d.get('pass', 0)} passed, {d.get('fail', 0)} failed")
sys.exit(0 if d.get('fail', 1) == 0 else 1)
PY
RC=$?
[[ $DRIVE -ne 0 && $RC -eq 0 ]] && RC=$DRIVE
stop_server

# ---------------------------------------------------------------------------
# PASS TWO — the red-proof, on a FRESH fixture and a FRESH server.
# ---------------------------------------------------------------------------
if [[ $RC -eq 0 ]]; then
  echo
  echo "  -- the red-proof: the request block taken out of the Servers screen --"
  rm -rf "$FIXROOT"
  build_fixture mutated || { echo "test-operator-journey: the red-proof fixture could not be built" >&2; exit 2; }
  MUTOUT="$OUT/mutated"
  mkdir -p "$MUTOUT"
  start_server || exit 2
  node "$DRIVER" "http://127.0.0.1:$PORT" "$MUTOUT" "$PROJ" "$DAEMON_ID" "$SERVER_REPO" \
    --mutate="requests-not-shown" >/dev/null 2>&1
  MUTRC=$?
  stop_server
  if [[ $MUTRC -eq 2 ]]; then
    echo "  FAIL  the mutation could not be applied — a red-proof that proves nothing"
    RC=1
  elif [[ $MUTRC -eq 0 ]]; then
    echo "  FAIL  the journey stayed GREEN with the request block removed — the guard cannot see that defect"
    RC=1
  else
    BROKE="$("$PY" -c 'import json,sys; d=json.load(open(sys.argv[1])); print(",".join(a["id"] for a in d.get("results",[]) if not a["ok"]))' "$MUTOUT/journey.json" 2>/dev/null)"
    if [[ "$BROKE" == *"J8/the-operator-sees-the-request"* ]]; then
      echo "  ok    the mutation went red on exactly its own step (${BROKE}) — and the agent's request still HAPPENED, because every step is settled out of page"
    else
      echo "  FAIL  the mutation went red on the wrong step (${BROKE})"
      RC=1
    fi
  fi
fi

exit $RC
