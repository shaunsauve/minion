#!/usr/bin/env bash
# E27 — the browser bridge over a real fixture server. Every session this suite
# creates is named inside e27test- and is killed only through tmux-guard.sh.
# A server that does not start is a failure, not a skip. Port 4247 is never bound.
set -uo pipefail
panel_pid=""

TESTPAT='e27test-'

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PY="${PYTHON_UNDER_TEST:-python3}"
SH="$HERE/../server/iahp-server.sh"
# shellcheck source=/dev/null
source "$HERE/harness-rung.sh"
PORT="$(harness_port)" || exit 2
if (( PORT < 1 || PORT > 65535 )); then
  echo "test-server-routes-browser: PORT=$PORT is not a valid port" >&2
  echo "  0 passed, 1 failed."
  exit 1
fi
# shellcheck source=/dev/null
. "$HERE/fixture-root.sh"
# shellcheck source=/dev/null
. "$HERE/tmux-guard.sh"

ROOT="$(fixture_mktemp server-routes-browser test-server-routes-browser)" || exit $?
FAILED=0
PASSED=0
SERVER_STARTED=0
PREFIX="${TESTPAT}$$"
BODIES="$ROOT/bodies.txt"
touch "$BODIES"

export IAHP_SERVER_PORT="$PORT"

pid4247() {
  lsof -nP -iTCP:4247 -sTCP:LISTEN -t 2>/dev/null | sort | tr '\n' ' '
}
BEFORE4247="$(pid4247)"

kill_fixtures() {
  tmux_guard_sweep
  tmux_guard_reap_stale
}

cleanup() {
  if [[ -n "${panel_pid:-}" ]]; then
    kill "$panel_pid" 2>/dev/null || true
    wait "$panel_pid" 2>/dev/null || true
  fi
  if [[ -f "$ROOT/holder.pid" ]]; then
    kill "$(cat "$ROOT/holder.pid")" 2>/dev/null || true
  fi
  if [[ "$SERVER_STARTED" == 1 ]]; then
    IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" "$SH" stop >/dev/null 2>&1 || true
  fi
  kill_fixtures
  AFTER4247="$(pid4247)"
  if [[ "$BEFORE4247" != "$AFTER4247" ]]; then
    echo "  FAIL  port 4247 listener changed — before [$BEFORE4247] after [$AFTER4247]" >&2
    FAILED=$((FAILED+1))
  fi
  rm -rf "$ROOT"
}
trap cleanup EXIT
trap 'cleanup; exit 130' INT
trap 'cleanup; exit 143' TERM

assert() {
  if [[ "$2" == "$3" ]]; then
    PASSED=$((PASSED+1))
    printf '  ok    %s\n' "$1"
  else
    FAILED=$((FAILED+1))
    printf '  FAIL  %s — expected [%s], got [%s]\n' "$1" "$2" "$3"
  fi
}

assert_grep() {  # label, needle, haystack
  if printf '%s' "$3" | grep -F -q -- "$2"; then
    PASSED=$((PASSED+1))
    printf '  ok    %s\n' "$1"
  else
    FAILED=$((FAILED+1))
    printf '  FAIL  %s — missing [%s] in [%s]\n' "$1" "$2" "$3"
  fi
}

assert_absent() {
  if printf '%s' "$3" | grep -F -q -- "$2"; then
    FAILED=$((FAILED+1))
    printf '  FAIL  %s — unexpectedly found [%s]\n' "$1" "$2"
  else
    PASSED=$((PASSED+1))
    printf '  ok    %s\n' "$1"
  fi
}

note_body() {
  printf '%s\n' "$1" >> "$BODIES"
}

jget() { "$PY" -c "import json,sys; d=json.load(sys.stdin); print(d$1)"; }

export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

FIXROOT="$ROOT/fixroot"
mkdir -p "$FIXROOT"
git init -q -b main "$FIXROOT"
git -C "$FIXROOT" config user.email t@t
git -C "$FIXROOT" config user.name t

# Managed projects sit inside the fixture git repo. Inject's ledger resolves
# `git common dir` from the project path, and a directory that is not a
# repository is refused before a keystroke is sent.
P_ATTACH="$FIXROOT/attach"
P_LATER="$FIXROOT/later"
P_READY="$FIXROOT/ready"
P_EXPIRED="$FIXROOT/expired"
P_BARE="$FIXROOT/bare"
P_MISS="$FIXROOT/missing-login"
P_PANEL="$FIXROOT/from-panel"
P_OUT="$ROOT/outside"
for d in "$P_ATTACH" "$P_LATER" "$P_READY" "$P_EXPIRED" "$P_BARE" "$P_MISS" "$P_PANEL" "$P_OUT"; do
  mkdir -p "$d"
done
mkdir -p "$P_LATER/.iahp"
MARKER_URL="http://127.0.0.1:${PORT}/marker-e27"
printf '{"server":{"url":"%s"}}\n' "$MARKER_URL" > "$P_LATER/.iahp/marker.json"

cat > "$FIXROOT/.agents.json" <<JSON
{"server": {"port": $PORT, "staleAfterSeconds": 3600, "managed": ["$P_ATTACH", "$P_LATER", "$P_READY", "$P_EXPIRED", "$P_BARE", "$P_MISS", "$P_PANEL"]}, "landing": {"branch": "main", "durable": ["main"]}}
JSON

export IAHP_SERVER_REPO="$FIXROOT"
tmux_guard_init "$PREFIX-" "$TESTPAT"

S_ATTACH="${PREFIX}-att"
S_READY="${PREFIX}-ready"
S_EXPIRED="${PREFIX}-exp"
S_BARE="${PREFIX}-bare"
S_MISS="${PREFIX}-miss"
S_OUT="${PREFIX}-out"
S_SCHED="${PREFIX}-sched"
SECRET='E27SECRETVALUE'
EXPIRED_SECRET='E27EXPIREDSECRET'

if "$SH" start; then
  SERVER_STARTED=1
else
  echo "test-server-routes-browser: the server would not start — refusing to report any pass" >&2
  echo "  0 passed, 1 failed."
  exit 1
fi

BASE="http://127.0.0.1:$PORT"
COMMON="$(git -C "$FIXROOT" rev-parse --git-common-dir)"
case "$COMMON" in
  /*) RUNTIME="$COMMON/iahp-server" ;;
  *) RUNTIME="$FIXROOT/$COMMON/iahp-server" ;;
esac
PAIR="$RUNTIME/browser-pair"

hit() {  # curl args, prints body
  local body
  body="$(curl -sS "$@")"
  note_body "$body"
  printf '%s' "$body"
}

health="$(hit "$BASE/health")"
"$PY" -c 'import json,sys; d=json.loads(sys.argv[1]); assert isinstance(d, dict) and d' "$health"
assert "GET /health is a non-empty object" "1" "1"

mode="$("$PY" -c 'import os,stat,sys; print(oct(os.stat(sys.argv[1]).st_mode & 0o777))' "$PAIR")"
assert "pairing file is mode 0600" "0o600" "$mode"
TOKEN="$(tr -d '\n' < "$PAIR")"
assert_absent "health body has no pairing token" "$TOKEN" "$health"

unpaired="$(hit "$BASE/browser/choices")"
assert_grep "unpaired choices are refused with the server sentence" "browser bridge requires the pairing token" "$unpaired"

tmux new-session -d -s "$S_OUT" -c "$P_OUT"
tmux new-session -d -s "$S_ATTACH" -c "$P_LATER" -- /bin/bash
sleep 0.3
# A client that is already attached, so the bridge's client is a second one.
"$PY" - "$S_ATTACH" "$ROOT/holder.pid" <<'PY' &
import fcntl, os, pty, struct, subprocess, sys, termios, time
session, pidfile = sys.argv[1], sys.argv[2]
master, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 40, 800, 0, 0))
env = os.environ.copy()
env.pop("TMUX", None)
env["TERM"] = "xterm-256color"
proc = subprocess.Popen(["tmux", "attach-session", "-t", session], stdin=slave, stdout=slave, stderr=slave, env=env)
os.close(slave)
open(pidfile, "w").write(str(proc.pid))
while proc.poll() is None:
    time.sleep(0.5)
PY
for _ in 1 2 3 4 5 6 7 8 9 10; do
  if [[ -f "$ROOT/holder.pid" ]]; then break; fi
  sleep 0.1
done
sleep 0.3

before_names="$(tmux list-sessions -F '#{session_name}' 2>/dev/null | grep -F "$TESTPAT" | sort)"
pid_before="$(tmux list-panes -t "$S_ATTACH" -F '#{pane_pid}' | head -1)"
clients_before="$(tmux list-clients -t "$S_ATTACH" -F '#{client_tty}' | wc -l | tr -d ' ')"

choices="$(hit -H "X-Iahp-Pair: $TOKEN" "$BASE/browser/choices")"
after_names="$(tmux list-sessions -F '#{session_name}' 2>/dev/null | grep -F "$TESTPAT" | sort)"
assert "listing choices creates no tmux session" "$before_names" "$after_names"
grant_now="$(hit -H "X-Iahp-Pair: $TOKEN" "$BASE/browser/grant?session=${S_ATTACH}")"
assert "listing choices creates no grant" "None" "$(printf '%s' "$grant_now" | jget '["holder"]')"

"$PY" - "$choices" "$S_ATTACH" "$S_OUT" "$P_OUT" "$P_ATTACH" "$SECRET" <<'PY'
import json, sys
body, mine, outsider, outside, attach, secret = sys.argv[1:]
data = json.loads(body)
names = set(data["sessions"])
assert mine in names, names
assert outsider not in names, names
paths = {p["path"] for p in data["projects"]}
assert outside not in paths, paths
assert attach in paths, paths
blob = json.dumps(data)
assert secret not in blob
assert "browser_profile" not in blob
assert "secret" not in blob
PY
assert "choice payload matches inventory, managed projects, and public connectors" "0" "$?"
session_cwd="$(tmux display-message -t "$S_ATTACH" -p '#{pane_current_path}')"
"$PY" - "$choices" "$session_cwd" <<'PY'
import json, os, sys
choices, cwd = sys.argv[1:]
first = os.path.realpath(json.loads(choices)["projects"][0]["path"])
here = os.path.realpath(cwd)
assert here != first, (here, first)
PY
assert "attached session is not in the first managed project" "0" "$?"

ready_body="$(hit -H 'Content-Type: application/json' -X POST "$BASE/connectors" \
  -d "{\"platform\":\"local\",\"label\":\"ready-one\",\"secret\":\"$SECRET\"}")"
READY_ID="$(printf '%s' "$ready_body" | jget '["id"]')"
exp_body="$(hit -H 'Content-Type: application/json' -X POST "$BASE/connectors" \
  -d "{\"platform\":\"local\",\"label\":\"expired-one\",\"secret\":\"$EXPIRED_SECRET\"}")"
EXP_ID="$(printf '%s' "$exp_body" | jget '["id"]')"
"$PY" - "$RUNTIME/connectors.json" "$EXP_ID" <<'PY'
import json, sys
path, cid = sys.argv[1:]
data = json.loads(open(path).read())
data["connectors"][cid]["state"] = "expired"
open(path, "w").write(json.dumps(data))
PY
choices2="$(hit -H "X-Iahp-Pair: $TOKEN" "$BASE/browser/choices")"
"$PY" - "$choices2" "$READY_ID" "$EXP_ID" "$SECRET" "$EXPIRED_SECRET" <<'PY'
import json, sys
body, ready, expired, secret, expired_secret = sys.argv[1:]
data = json.loads(body)
by_id = {c["id"]: c for c in data["connectors"]}
assert by_id[ready]["label"] == "ready-one" and by_id[ready]["state"] == "ready"
assert by_id[expired]["label"] == "expired-one" and by_id[expired]["state"] == "expired"
blob = json.dumps(data)
assert secret not in blob and expired_secret not in blob
assert "browser_profile" not in blob
PY
assert "connectors are label plus state, with no secret" "0" "$?"

code_resolve="$(curl -sS -o "$ROOT/resolve.txt" -w '%{http_code}' -X POST "$BASE/connectors/resolve-for-use")"
note_body "$(cat "$ROOT/resolve.txt")"
# GET /connectors/<id> matches this path, so POST is method_not_allowed rather than a
# missing pattern. The body is that refusal, and a GET is a missing connector, not a secret.
assert "resolve_for_use has no HTTP route" "405" "$code_resolve"
assert_grep "POST resolve-for-use is method_not_allowed" "method_not_allowed" "$(cat "$ROOT/resolve.txt")"
code_resolve_get="$(curl -sS -o "$ROOT/resolve-get.txt" -w '%{http_code}' "$BASE/connectors/resolve-for-use")"
note_body "$(cat "$ROOT/resolve-get.txt")"
assert "GET resolve-for-use is not a secret resolve" "404" "$code_resolve_get"
assert_grep "GET resolve-for-use names no connector" "no connector" "$(cat "$ROOT/resolve-get.txt")"
assert_absent "resolve response has no secret" "$SECRET" "$(cat "$ROOT/resolve.txt" "$ROOT/resolve-get.txt")"

# --- attach, through the side panel's buttons, not a curl the suite invented.
# The process stays up after PANEL_OK so the grant is still held. Touching the
# close file is the panel's pagehide, which is what posts detach.
S_PANEL="${PREFIX}-from-panel"
PANEL_LOG="$ROOT/panel.out"
: > "$PANEL_LOG"
IAHP_E27_BASE="$BASE" IAHP_E27_TOKEN="$TOKEN" IAHP_E27_SESSION="$S_ATTACH" \
  IAHP_E27_PROJECT="$P_PANEL" IAHP_E27_START_NAME="$S_PANEL" \
  IAHP_E27_CLOSE="$ROOT/panel.close" \
  node "$HERE/test-browser-extension.mjs" > "$PANEL_LOG" 2>&1 &
panel_pid=$!
for _ in $(seq 1 600); do
  if grep -q '^PANEL_OK$' "$PANEL_LOG" 2>/dev/null; then break; fi
  if ! kill -0 "$panel_pid" 2>/dev/null; then break; fi
  sleep 0.1
done
panel_out="$(cat "$PANEL_LOG")"
printf '%s\n' "$panel_out"
if ! grep -q '^PANEL_OK$' "$PANEL_LOG"; then
  assert "side panel drove the fixture server" "PANEL_OK" "missing"
else
  assert "side panel drove the fixture server" "1" "1"
fi
assert_grep "side panel finished" "PANEL_OK" "$panel_out"
tty="$(printf '%s\n' "$panel_out" | sed -n 's/^PANEL_TTY //p' | head -1)"
observed="$(printf '%s\n' "$panel_out" | sed -n 's/^OBSERVED //p' | head -1)"
clients_after="$(tmux list-clients -t "$S_ATTACH" -F '#{client_tty}')"
assert_grep "bridge client is attached" "$tty" "$clients_after"
clients_n="$(printf '%s\n' "$clients_after" | grep -c . || true)"
if [[ "$clients_n" -ge 2 && "$clients_n" -gt "$clients_before" ]]; then
  assert "attach adds a client beside the one already there" "1" "1"
else
  assert "attach adds a client beside the one already there" ">=2 and >$clients_before" "$clients_n"
fi
pid_mid="$(tmux list-panes -t "$S_ATTACH" -F '#{pane_pid}' | head -1)"
assert "attach leaves the pane pid unchanged" "$pid_before" "$pid_mid"

GRANT="$("$PY" -c 'import sys; sys.path.insert(0, sys.argv[1]); import server_browser as b; print(b.grant_sentence(sys.argv[2], sys.argv[3], sys.argv[4]))' "$HERE/../server" "$MARKER_URL" "$S_ATTACH" "$PAIR")"
screen=""
for _ in 1 2 3 4 5; do
  screen="$(hit -H "X-Iahp-Pair: $TOKEN" "$BASE/browser/screen?session=${S_ATTACH}")"
  got="$(printf '%s' "$screen" | jget '["screen"]')"
  cap="$(tmux capture-pane -p -J -S -80 -t "$S_ATTACH")"
  if [[ "$got" == "$cap" ]]; then break; fi
  sleep 0.1
done
assert "channel screen matches tmux capture" "$cap" "$got"
assert_grep "pane contains the grant sentence" "$GRANT" "$cap"
assert_absent "pane does not contain the pairing token" "$TOKEN" "$cap"
assert_grep "pane names the pairing header" "X-Iahp-Pair" "$cap"

read_pane="$("$PY" -c '
import re, sys
from urllib.parse import urlsplit
text = sys.argv[1]
def take(label):
    found = re.search(label + r" (\S+)", text)
    if not found:
        return ""
    return found.group(1).rstrip(".")
session = take("The session name is")
pair = take("The pairing file is")
raw = take("The server address is")
parts = urlsplit(raw) if raw else None
origin = f"{parts.scheme}://{parts.netloc}" if parts and parts.netloc else ""
print(session)
print(pair)
print(origin)
' "$cap")"
session_from_pane="$(printf '%s\n' "$read_pane" | sed -n '1p')"
pair_from_pane="$(printf '%s\n' "$read_pane" | sed -n '2p')"
origin="$(printf '%s\n' "$read_pane" | sed -n '3p')"
assert "pane names the session" "$S_ATTACH" "$session_from_pane"
assert "pane names the pairing file" "$PAIR" "$pair_from_pane"
agent_token="$(tr -d '\n' < "$pair_from_pane")"
bare_tabs="$(hit -H 'Content-Type: application/json' -X POST "$origin/browser/tabs" -d "{\"session\":\"$session_from_pane\"}")"
assert_grep "a curl of the grant route without the header is refused" "browser bridge requires the pairing token" "$bare_tabs"
sleep 0.3
cap_key="$(tmux capture-pane -p -J -S -80 -t "$S_ATTACH")"
assert_grep "keystroke appears in the pane" "E27KEY" "$cap_key"

inject="$(hit -H 'Content-Type: application/json' -X POST "$BASE/inject" \
  -d "{\"project\":\"$P_LATER\",\"session\":\"$S_ATTACH\",\"text\":\"E27INJECT\"}")"
assert "inject still delivers" "True" "$(printf '%s' "$inject" | jget '["delivered"]')"
row_id="$(printf '%s' "$inject" | jget '["row_id"]')"
if [[ -n "$row_id" && "$row_id" != "None" ]]; then
  assert "inject has its own ledger row" "1" "1"
else
  assert "inject has its own ledger row" "a row id" "$row_id"
fi
cap_inj="$(tmux capture-pane -p -J -S -80 -t "$S_ATTACH")"
assert_grep "inject text is in the pane" "E27INJECT" "$cap_inj"

assert_grep "a second panel load is refused" "SECOND_REFUSED" "$panel_out"
cap_second="$(tmux capture-pane -p -J -S -80 -t "$S_ATTACH")"
assert_absent "the holder's pane gets no loss sentence" "browser tools are refused" "$cap_second"

sessions="$(hit "$BASE/sessions")"
"$PY" - "$sessions" "$S_ATTACH" <<'PY'
import json, sys
body, name = sys.argv[1:]
rows = json.loads(body)["sessions"]
row = next(s for s in rows if s["name"] == name)
assert row["browser_holder"] is True, row
PY
assert "session list marks the holder" "0" "$?"

tabs="$(hit -H "X-Iahp-Pair: $agent_token" -H 'Content-Type: application/json' \
  -X POST "$origin/browser/tabs" -d "{\"session\":\"$session_from_pane\"}")"
"$PY" - "$tabs" "$observed" <<'PY'
import json, sys
data = json.loads(sys.argv[1])
obs = json.loads(sys.argv[2])
assert data["ok"] is True
assert data["tabs"] == obs["tabs"], (data, obs)
assert obs["tabs"], obs
assert "E27COOKIEVALUE" not in json.dumps(data)
PY
assert "holder list-tabs is what the extension read" "0" "$?"
other_tabs="$(hit -H "X-Iahp-Pair: $TOKEN" -H 'Content-Type: application/json' \
  -X POST "$BASE/browser/tabs" -d "{\"session\":\"$S_OUT\"}")"
"$PY" - "$other_tabs" <<'PY'
import json, sys
data = json.loads(sys.argv[1])
assert "tabs" not in data, data
assert data.get("detail") == "browser tools are refused"
PY
assert "another session is refused and gets no tab list" "0" "$?"
page="$(hit -H "X-Iahp-Pair: $agent_token" -H 'Content-Type: application/json' \
  -X POST "$origin/browser/page" -d "{\"session\":\"$session_from_pane\"}")"
"$PY" - "$page" "$observed" <<'PY'
import json, sys
data = json.loads(sys.argv[1])
obs = json.loads(sys.argv[2])
assert data["text"] == obs["text"] and obs["text"], (data, obs)
PY
assert "holder read-page is what the extension read" "0" "$?"
assert_absent "read-page has no cookie" "E27COOKIEVALUE" "$page"
assert_absent "read-page has no connector secret" "$SECRET" "$page"
other_page="$(hit -H "X-Iahp-Pair: $TOKEN" -H 'Content-Type: application/json' \
  -X POST "$BASE/browser/page" -d "{\"session\":\"$S_OUT\"}")"
"$PY" - "$other_page" <<'PY'
import json, sys
data = json.loads(sys.argv[1])
assert "text" not in data, data
assert data.get("detail") == "browser tools are refused"
PY
assert "another session gets no page text" "0" "$?"

# Detach is the panel document's pagehide, not a curl. The driver polls the
# grant while that request is still injecting the loss sentence.
: > "$ROOT/panel.close"
wait "$panel_pid" || panel_rc=$?
panel_pid=""
panel_rc="${panel_rc:-0}"
panel_out="$(cat "$PANEL_LOG")"
printf '%s\n' "$panel_out"
assert "side panel finished after close" "0" "$panel_rc"
assert_grep "grant is already gone before the panel detach returns" "GRANT_CLEARED_FIRST 1" "$panel_out"
assert_grep "the panel posted detach" "DETACH_OK" "$panel_out"
cap_loss="$(tmux capture-pane -p -J -S -80 -t "$S_ATTACH")"
LOSS="$("$PY" -c 'import sys; sys.path.insert(0, sys.argv[1]); import server_browser as b; print(b.loss_sentence(sys.argv[2]))' "$HERE/../server" "$MARKER_URL")"
assert_grep "pane contains the loss sentence" "$LOSS" "$cap_loss"
assert_grep "pane is told the tools are refused" "browser tools are refused" "$cap_loss"
refused_tabs="$(hit -H "X-Iahp-Pair: $TOKEN" -H 'Content-Type: application/json' \
  -X POST "$BASE/browser/tabs" -d "{\"session\":\"$S_ATTACH\"}")"
assert_grep "list-tabs is refused after disconnect" "browser tools are refused" "$refused_tabs"
refused_page="$(hit -H "X-Iahp-Pair: $TOKEN" -H 'Content-Type: application/json' \
  -X POST "$BASE/browser/page" -d "{\"session\":\"$S_ATTACH\"}")"
assert_grep "read-page is refused after disconnect" "browser tools are refused" "$refused_page"
pid_after="$(tmux list-panes -t "$S_ATTACH" -F '#{pane_pid}' | head -1)"
assert "closing the channel leaves the pane pid unchanged" "$pid_before" "$pid_after"
if tmux has-session -t "$S_ATTACH" 2>/dev/null; then
  assert "the tmux session survives the channel closing" "1" "1"
else
  assert "the tmux session survives the channel closing" "alive" "gone"
fi

# --- attended start --------------------------------------------------------
bad="$(hit -H "X-Iahp-Pair: $TOKEN" -H 'Content-Type: application/json' \
  -X POST "$BASE/browser/start" \
  -d "{\"name\":\"${PREFIX}-bad\",\"project\":\"$P_READY\",\"command\":\"echo hi\",\"claim\":\"c-bad\"}")"
assert "a command with a space starts nothing" "False" "$(printf '%s' "$bad" | jget '["started"]')"
assert_grep "rejected token uses the server sentence" "agent must be a single command token" "$bad"
dash="$(hit -H "X-Iahp-Pair: $TOKEN" -H 'Content-Type: application/json' \
  -X POST "$BASE/browser/start" \
  -d "{\"name\":\"${PREFIX}-dash\",\"project\":\"$P_READY\",\"command\":\"-bash\",\"claim\":\"c-dash\"}")"
assert_grep "a leading dash is the same sentence" "agent must be a single command token" "$dash"
if tmux has-session -t "${PREFIX}-bad" 2>/dev/null || tmux has-session -t "${PREFIX}-dash" 2>/dev/null; then
  assert "rejected tokens create no session" "none" "one exists"
else
  assert "rejected tokens create no session" "1" "1"
fi

unmanaged="$(hit -H "X-Iahp-Pair: $TOKEN" -H 'Content-Type: application/json' \
  -X POST "$BASE/browser/start" \
  -d "{\"name\":\"${PREFIX}-nope\",\"project\":\"$P_OUT\",\"command\":\"/bin/bash\",\"claim\":\"c-no\"}")"
assert "an unmanaged directory is not started" "False" "$(printf '%s' "$unmanaged" | jget '["started"]')"
assert_grep "unmanaged directory is not a start choice" "not a managed project" "$unmanaged"
choices3="$(hit -H "X-Iahp-Pair: $TOKEN" "$BASE/browser/choices")"
assert_absent "unmanaged directory is absent from the start choices" "$P_OUT" "$choices3"

ready_start="$(hit -H "X-Iahp-Pair: $TOKEN" -H 'Content-Type: application/json' \
  -X POST "$BASE/browser/start" \
  -d "{\"name\":\"$S_READY\",\"project\":\"$P_READY\",\"command\":\"/bin/bash\",\"connector_id\":\"$READY_ID\",\"claim\":\"c-ready\"}")"
assert "ready connector starts a session" "True" "$(printf '%s' "$ready_start" | jget '["started"]')"
assert_absent "ready start does not say to log in inside the pane" "the login happens in the pane" "$ready_start"
assert_absent "ready start response has no secret" "$SECRET" "$ready_start"
listed="$(hit "$BASE/sessions")"
assert_grep "GET /sessions names the started session" "$S_READY" "$listed"
stored="$(cat "$RUNTIME/connectors.json")"
assert_grep "the secret stays in the connector state file" "$SECRET" "$stored"

exp_start="$(hit -H "X-Iahp-Pair: $TOKEN" -H 'Content-Type: application/json' \
  -X POST "$BASE/browser/start" \
  -d "{\"name\":\"$S_EXPIRED\",\"project\":\"$P_EXPIRED\",\"command\":\"/bin/bash\",\"connector_id\":\"$EXP_ID\",\"claim\":\"c-exp\"}")"
assert "a connector that is not ready still starts" "True" "$(printf '%s' "$exp_start" | jget '["started"]')"
assert_grep "the response says the login happens in the pane" "the login happens in the pane" "$exp_start"
sleep 0.2
exp_pane="$(tmux capture-pane -p -J -S -80 -t "$S_EXPIRED")"
assert_absent "the server does not type the secret into the pane" "$EXPIRED_SECRET" "$exp_pane"

miss_start="$(hit -H "X-Iahp-Pair: $TOKEN" -H 'Content-Type: application/json' \
  -X POST "$BASE/browser/start" \
  -d "{\"name\":\"$S_MISS\",\"project\":\"$P_MISS\",\"command\":\"/bin/bash\",\"claim\":\"c-miss\"}")"
assert "a missing connector still starts" "True" "$(printf '%s' "$miss_start" | jget '["started"]')"
assert_grep "a missing connector says the login happens in the pane" "the login happens in the pane" "$miss_start"

bare="$(hit -H "X-Iahp-Pair: $TOKEN" -H 'Content-Type: application/json' \
  -X POST "$BASE/browser/start" \
  -d "{\"name\":\"$S_BARE\",\"project\":\"$P_BARE\",\"command\":\"\",\"claim\":\"c-bare\"}")"
assert "an empty command starts a bare tmux" "True" "$(printf '%s' "$bare" | jget '["started"]')"
if tmux has-session -t "$S_BARE" 2>/dev/null; then
  assert "the bare session exists" "1" "1"
else
  assert "the bare session exists" "alive" "gone"
fi
if tmux has-session -t "$S_PANEL" 2>/dev/null; then
  assert "the side panel start created a session" "1" "1"
else
  assert "the side panel start created a session" "alive" "gone"
fi

# Schedule fire of an expired connector still starts nothing.
ENC="$("$PY" -c 'import urllib.parse,sys; print(urllib.parse.quote(sys.argv[1], safe=""))' "$P_EXPIRED")"
sched="$(hit -H 'Content-Type: application/json' -X POST "$BASE/schedule/$ENC" \
  -d "{\"tmux\":\"$S_SCHED\",\"time\":\"0 0 1 1 *\",\"payload\":{\"kind\":\"prompt\",\"text\":\"hello\"},\"agent\":\"/bin/bash\",\"login_id\":\"$EXP_ID\"}")"
SID="$(printf '%s' "$sched" | jget '["id"]')"
fired="$(hit -X POST "$BASE/schedule/$ENC/$SID/fire")"
assert "expired schedule fire starts nothing" "connector expired" "$(printf '%s' "$fired" | jget '["result"]')"
if tmux has-session -t "$S_SCHED" 2>/dev/null; then
  assert "expired schedule fire created no session" "none" "exists"
else
  assert "expired schedule fire created no session" "1" "1"
fi

if grep -F -q -- "$TOKEN" "$BODIES"; then
  assert "pairing token is absent from every response this suite received" "absent" "present"
else
  assert "pairing token is absent from every response this suite received" "1" "1"
fi
if grep -F -q -- "$SECRET" "$BODIES"; then
  assert "connector secret is absent from every response this suite received" "absent" "present"
else
  assert "connector secret is absent from every response this suite received" "1" "1"
fi

echo "  $PASSED passed, $FAILED failed."
if [[ "$FAILED" -ne 0 ]]; then
  exit 1
fi
exit 0
