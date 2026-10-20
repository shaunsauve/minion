#!/usr/bin/env bash
# test-console-e1518 — E15.18's flow: a fire into a tmux already running, a fire that starts the
# named tmux and then injects, and a fire naming an expired login that sends nothing and
# starts nothing.
#
# usage: _shared/test-console-e1518.sh [out-dir]
# exit:  0 every check passes · 1 a check failed · 2 the harness could not run
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/.." && pwd)"
SH="$HERE/iahp-server.sh"
# THE OUT-DIRECTORY IS OPTIONAL, and `run-suites.sh` runs every suite with NO arguments.
# A suite that needs one is a suite nobody runs, which is the state this whole rename
# exists to end. A bare invocation gets a fresh directory under `docs/captures/`, where
# git carries it, and the receipt names it so the frames can be read afterwards.
# shellcheck source=/dev/null
. "$HERE/console-out.sh"
OUT="$(console_out test-console-e1518 "${1:-}")" || exit 2
PY="${PYTHON_UNDER_TEST:-python3}"

# THE PORT IS DECLARED, NOT GUESSED: `harness.agentPortRange` in `.agents.json`, proved free
# before it is returned, and never one of `harness.reservedPorts` — which is where the
# operator's own server lives. Twenty-three scripts each had their own base and span, every one
# commented "far from 4247", and one of them overflowed past 65535.
# shellcheck source=/dev/null
source "$HERE/harness-rung.sh"
PORT="$(harness_port)" || exit 2
ROOT="$(mktemp -d "${TMPDIR:-/tmp}/test-console-e1518.XXXXXX")"
FIXROOT="$ROOT/server-repo"
PROJECT1="$ROOT/project-one"
PROJECT2="$ROOT/project-two"
ALREADY_TMUX="e1518-already-$$"
COLD_TMUX="e1518-cold-$$"
NEVER_TMUX="e1518-never-$$"
AGENT="bash"
PASS=0; FAIL=0; STARTED=0

mkdir -p "$OUT" "$FIXROOT" "$PROJECT1" "$PROJECT2"

cleanup() {
  if [[ "$STARTED" == 1 ]]; then
    IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" "$SH" stop >/dev/null 2>&1 || true
  fi
  tmux kill-session -t "$ALREADY_TMUX" >/dev/null 2>&1 || true
  tmux kill-session -t "$COLD_TMUX" >/dev/null 2>&1 || true
  tmux kill-session -t "$NEVER_TMUX" >/dev/null 2>&1 || true
  rm -rf "$ROOT"
}
trap cleanup EXIT

ok()  { PASS=$((PASS+1)); printf '  ok    %s\n' "$1"; }
bad() { FAIL=$((FAIL+1)); printf '  FAIL  %s — %s\n' "$1" "$2"; }
jget() { "$PY" -c "import json,sys;d=json.load(open('$OUT/drive.json'));print(d.get('$1',''))"; }

export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

git init -q "$FIXROOT"; git -C "$FIXROOT" config user.email t@t; git -C "$FIXROOT" config user.name t
git init -q "$PROJECT1"; git -C "$PROJECT1" config user.email t@t; git -C "$PROJECT1" config user.name t
echo "# project-one" > "$PROJECT1/README.md"; git -C "$PROJECT1" add -A; git -C "$PROJECT1" commit -qm init
git init -q "$PROJECT2"; git -C "$PROJECT2" config user.email t@t; git -C "$PROJECT2" config user.name t
echo "# project-two" > "$PROJECT2/README.md"; git -C "$PROJECT2" add -A; git -C "$PROJECT2" commit -qm init
PROJECT1_PATH="$(cd "$PROJECT1" && pwd -P)"
PROJECT2_PATH="$(cd "$PROJECT2" && pwd -P)"

cat > "$FIXROOT/.agents.json" <<JSON
{"server":{"port":$PORT,"staleAfterSeconds":3600,"scanRoots":["$ROOT"],"managed":["$PROJECT1_PATH","$PROJECT2_PATH"]},
 "landing":{"branch":"main","durable":["main"]}}
JSON
git -C "$FIXROOT" add -A
git -C "$FIXROOT" commit -qm init

bash "$HERE/console-dist-current.sh" "$REPO" test-console-e1518 "$OUT" || exit 2

# The "already running" target is pre-started, in project-one, so its fire must read
# 'fired', not 'started'. project-two holds the cold-start target: server_sessions'
# start_check() refuses a second session whose cwd is already another live session's pane, so
# the cold target cannot share project-one with the already-running one.
tmux new-session -d -s "$ALREADY_TMUX" -c "$PROJECT1_PATH" bash
sleep 0.3

echo "test-console-e1518: port $PORT"
IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" IAHP_CONSOLE_DIR="$REPO/console" "$SH" start >/dev/null 2>&1
STARTED=1
curl -sf -H 'X-Iahp-Source: harness' "http://127.0.0.1:$PORT/health" >/dev/null \
  || { echo "test-console-e1518: no server on $PORT" >&2; exit 2; }
curl -sf -X POST -H 'X-Iahp-Source: harness' "http://127.0.0.1:$PORT/rescan" >/dev/null

# A real connector, established and then flipped to 'expired' directly — a fixture state,
# not a live login left to rot for a day, same posture as test-console-e1520.sh's own note.
EXPIRED_ID="$(curl -sf -X POST -H 'X-Iahp-Source: harness' -H 'Content-Type: application/json' \
  "http://127.0.0.1:$PORT/connectors" -d '{"platform":"facebook","label":"e1518-expired","secret":"s"}' \
  | "$PY" -c "import json,sys;print(json.load(sys.stdin)['id'])")"
"$PY" -c "
import sys; sys.path.insert(0, '$HERE')
import server_connectors
server_connectors.replace('$FIXROOT/.git/iahp-server', '$EXPIRED_ID', 'new-secret', state_value='expired')
"
CHECK_STATE="$(curl -sf -H 'X-Iahp-Source: harness' "http://127.0.0.1:$PORT/connectors/$EXPIRED_ID" \
  | "$PY" -c "import json,sys;print(json.load(sys.stdin)['state'])")"
[[ "$CHECK_STATE" == "expired" ]] || { echo "test-console-e1518: fixture error — connector did not read back expired (got $CHECK_STATE)" >&2; exit 2; }

node "$HERE/console-schedule-drive.mjs" "http://127.0.0.1:$PORT" "$OUT" \
  "project-one" "project-two" "$ALREADY_TMUX" "$COLD_TMUX" "$NEVER_TMUX" "$AGENT" "$EXPIRED_ID"
DRIVE=$?
[[ "$DRIVE" == 0 ]] || { echo "test-console-e1518: the drive script exited $DRIVE" >&2; exit 2; }

printf '== page vs tmux vs ledger ==\n'

# 1. Two rows in project-one, one in project-two.
ROW_COUNT1="$(jget rowCountProject1)"
ROW_COUNT2="$(jget rowCountProject2)"
[[ "$ROW_COUNT1" == "2" && "$ROW_COUNT2" == "1" ]] \
  && ok "two schedules saved in project-one, one in project-two" \
  || bad "two schedules saved in project-one, one in project-two" "read: project-one=$ROW_COUNT1 project-two=$ROW_COUNT2"

# 2. Already-running fire reads 'fired', and the session that was already there is still there
# (this fire must not have killed and restarted it).
DETAIL_ALREADY="$(jget detailAlready)"
case "$DETAIL_ALREADY" in
  *"fired"*) ok "the already-running target fires 'fired'" ;;
  *) bad "the already-running target fires 'fired'" "read: $DETAIL_ALREADY" ;;
esac
tmux has-session -t "$ALREADY_TMUX" >/dev/null 2>&1 \
  && ok "the already-running tmux is still there after its fire" \
  || bad "the already-running tmux is still there after its fire" "tmux has-session failed"

# 3. Cold-start fire reads 'started', and the named tmux now actually exists.
DETAIL_COLD="$(jget detailCold)"
case "$DETAIL_COLD" in
  *"started"*) ok "the cold target fires 'started'" ;;
  *) bad "the cold target fires 'started'" "read: $DETAIL_COLD" ;;
esac
tmux has-session -t "$COLD_TMUX" >/dev/null 2>&1 \
  && ok "the cold target's tmux now exists" \
  || bad "the cold target's tmux now exists" "tmux has-session failed"

# 4. Expired-login fire reads 'connector expired', and NO tmux was ever created for it.
DETAIL_NEVER="$(jget detailNever)"
case "$DETAIL_NEVER" in
  *"connector expired"*) ok "the expired-login target fires 'connector expired'" ;;
  *) bad "the expired-login target fires 'connector expired'" "read: $DETAIL_NEVER" ;;
esac
if tmux has-session -t "$NEVER_TMUX" >/dev/null 2>&1; then
  bad "no tmux was started for the expired-login target" "tmux has-session succeeded — a session was started"
else
  ok "no tmux was started for the expired-login target"
fi

# 5. The real sendlog ledgers — read directly, not through the page — carry both real
# sends with via=scheduled_fire, distinguishing them from a console operator's own inject.
# Two ledgers because the two real fires landed in two different projects.
LEDGER1="$PROJECT1_PATH/.git/iahp-sendlog.jsonl"
LEDGER2="$PROJECT2_PATH/.git/iahp-sendlog.jsonl"
if [[ -f "$LEDGER1" && -f "$LEDGER2" ]]; then
  SCHEDULED_COUNT="$(grep -c '"via":"scheduled_fire"' "$LEDGER1" "$LEDGER2" 2>/dev/null | awk -F: '{s+=$2} END{print s+0}')"
  [[ "${SCHEDULED_COUNT:-0}" -ge 2 ]] && ok "the ledgers record both real fires as via=scheduled_fire ($SCHEDULED_COUNT)" \
    || bad "the ledgers record both real fires as via=scheduled_fire" "found $SCHEDULED_COUNT, expected >= 2"
  ALREADY_PAYLOAD_OK=0; COLD_PAYLOAD_OK=0
  grep -q '"content":"already-running-payload"' "$LEDGER1" && ALREADY_PAYLOAD_OK=1
  grep -q '"content":"cold-start-payload"' "$LEDGER2" && COLD_PAYLOAD_OK=1
  [[ "$ALREADY_PAYLOAD_OK" == 1 && "$COLD_PAYLOAD_OK" == 1 ]] \
    && ok "each ledger's stored content is the exact bytes its schedule saved, unread by the server" \
    || bad "each ledger's stored content is the exact bytes its schedule saved" "already=$ALREADY_PAYLOAD_OK cold=$COLD_PAYLOAD_OK"
  NEVER_SENT=0
  grep -q '"content":"should-never-send-payload"' "$LEDGER1" "$LEDGER2" && NEVER_SENT=1
  [[ "$NEVER_SENT" == 0 ]] && ok "the expired-login payload never reached the ledger at all" \
    || bad "the expired-login payload never reached the ledger at all" "it did"
else
  bad "the ledgers exist to check" "missing: $([[ -f "$LEDGER1" ]] || echo "$LEDGER1 ")$([[ -f "$LEDGER2" ]] || echo "$LEDGER2")"
fi

printf '\n%d passed, %d failed — evidence in %s\n' "$PASS" "$FAIL" "$OUT"
[[ "$FAIL" == 0 ]] || exit 1
