#!/usr/bin/env bash
# test-console-e1522 — E15.22's flow: Laya's three regions, `off` as the starting behavior,
# saving `propose` on one ticked type changing whether the next decision of that type
# carries a suggestion, and the locked controls staying locked after the save.
#
# usage: iahp-desktop/tests/test-console-e1522.sh [out-dir]
# exit:  0 every check passes · 1 a check failed · 2 the harness could not run
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
SH="$HERE/../server/iahp-server.sh"
# THE OUT-DIRECTORY IS OPTIONAL, and `run-suites.sh` runs every suite with NO arguments.
# A suite that needs one is a suite nobody runs, which is the state this whole rename
# exists to end. A bare invocation gets a fresh directory under `docs/captures/`, where
# git carries it, and the receipt names it so the frames can be read afterwards.
# shellcheck source=/dev/null
. "$HERE/../console/drivers/console-out.sh"
OUT="$(console_out test-console-e1522 "${1:-}")" || exit 2
PY="${PYTHON_UNDER_TEST:-python3}"

# THE PORT IS DECLARED, NOT GUESSED: `harness.agentPortRange` in `.agents.json`, proved free
# before it is returned, and never one of `harness.reservedPorts` — which is where the
# operator's own server lives. Twenty-three scripts each had their own base and span, every one
# commented "far from 4247", and one of them overflowed past 65535.
# shellcheck source=/dev/null
source "$HERE/harness-rung.sh"
PORT="$(harness_port)" || exit 2
ROOT="$(mktemp -d "${TMPDIR:-/tmp}/test-console-e1522.XXXXXX")"
FIXROOT="$ROOT/server-repo"
TICK_TYPE="session_attention"
PASS=0; FAIL=0; STARTED=0
mkdir -p "$OUT" "$FIXROOT"

cleanup() {
  if [[ "$STARTED" == 1 ]]; then
    IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" "$SH" stop >/dev/null 2>&1 || true
  fi
  rm -rf "$ROOT"
}
trap cleanup EXIT

ok()  { PASS=$((PASS+1)); printf '  ok    %s\n' "$1"; }
bad() { FAIL=$((FAIL+1)); printf '  FAIL  %s — %s\n' "$1" "$2"; }
jget() { "$PY" -c "import json,sys;d=json.load(open('$OUT/drive.json'));print(d.get('$1',''))"; }

export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

git init -q "$FIXROOT"; git -C "$FIXROOT" config user.email t@t; git -C "$FIXROOT" config user.name t
cat > "$FIXROOT/.agents.json" <<JSON
{"server":{"port":$PORT,"staleAfterSeconds":3600,"scanRoots":[],"managed":[]},
 "landing":{"branch":"main","durable":["main"]}}
JSON
git -C "$FIXROOT" add -A
git -C "$FIXROOT" commit -qm init

bash "$HERE/../console/drivers/console-dist-current.sh" "$REPO" test-console-e1522 "$OUT" || exit 2

echo "test-console-e1522: port $PORT"
IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" IAHP_CONSOLE_DIR="$REPO/iahp-desktop/console" "$SH" start >/dev/null 2>&1
STARTED=1
curl -sf -H 'X-Iahp-Source: harness' "http://127.0.0.1:$PORT/health" >/dev/null \
  || { echo "test-console-e1522: no server on $PORT" >&2; exit 2; }

# This MUST run before the drive script, not after: the drive script's own job is to open
# the page AND perform the save in one pass, so a check meant to observe the state BEFORE
# that save has to happen before the script that causes it, not after the whole script
# (save included) has already finished.
PRE_SUGGESTION="$(curl -sf -X POST -H 'X-Iahp-Source: harness' -H 'Content-Type: application/json' \
  "http://127.0.0.1:$PORT/decisions" \
  -d "{\"type\":\"$TICK_TYPE\",\"options\":[\"a\",\"b\"],\"chosen\":\"a\",\"decided_by\":\"harness:pre\"}" \
  | "$PY" -c "import json,sys;print(json.load(sys.stdin)['laya_suggestion'])")"
[[ "$PRE_SUGGESTION" == "None" ]] && ok "before the save, a $TICK_TYPE decision carries no suggestion (behavior was off)" \
  || bad "before the save, a $TICK_TYPE decision carries no suggestion" "got: $PRE_SUGGESTION"

node "$HERE/../console/drivers/console-laya-drive.mjs" "http://127.0.0.1:$PORT" "$OUT" "$TICK_TYPE"
DRIVE=$?
[[ "$DRIVE" == 0 ]] || { echo "test-console-e1522: the drive script exited $DRIVE" >&2; exit 2; }

printf '== page vs server ==\n'

# 1. Before any save: behavior reads off, and the locked controls are shown.
PRE_TEXT="$(jget beforeSave)"
case "$PRE_TEXT" in
  *"off"*) ok "the page shows 'off' as the starting behavior" ;;
  *) bad "the page shows 'off' as the starting behavior" "read: $PRE_TEXT" ;;
esac
case "$PRE_TEXT" in
  *"not configured"*) ok "an unconfigured laya shows the state 'not configured'" ;;
  *) bad "an unconfigured laya shows the state 'not configured'" "read: $PRE_TEXT" ;;
esac
for word in "decide" "terminate" "reap" "delete" "locked"; do
  case "$PRE_TEXT" in
    *"$word"*) ;;
    *) bad "locked controls are shown before the save" "missing '$word' in: $PRE_TEXT" ;;
  esac
done
ok "locked controls (decide, terminate, reap, delete) are shown before the save"

# 2. After the page saves propose+ticked: the page shows propose, and the NEXT decision of
# that type — recorded directly against the server, not through the page — carries one.
POST_TEXT="$(jget afterSave)"
case "$POST_TEXT" in
  *"propose"*) ok "the page shows 'propose' after the save" ;;
  *) bad "the page shows 'propose' after the save" "read: $POST_TEXT" ;;
esac
for word in "decide" "terminate" "reap" "delete" "locked"; do
  case "$POST_TEXT" in
    *"$word"*) ;;
    *) bad "locked controls are still locked after the save" "missing '$word' in: $POST_TEXT" ;;
  esac
done
ok "locked controls (decide, terminate, reap, delete) are still locked after the save"

POST_SUGGESTION="$(curl -sf -X POST -H 'X-Iahp-Source: harness' -H 'Content-Type: application/json' \
  "http://127.0.0.1:$PORT/decisions" \
  -d "{\"type\":\"$TICK_TYPE\",\"options\":[\"a\",\"b\"],\"chosen\":\"a\",\"decided_by\":\"harness:post\"}" \
  | "$PY" -c "import json,sys;d=json.load(sys.stdin)['laya_suggestion'];print('present' if d else 'None')")"
[[ "$POST_SUGGESTION" == "present" ]] && ok "after the save, a $TICK_TYPE decision carries a suggestion" \
  || bad "after the save, a $TICK_TYPE decision carries a suggestion" "got: $POST_SUGGESTION"

# 3. A type left unticked still carries none — the save was PER-TYPE, not global.
UNTICK_SUGGESTION="$(curl -sf -X POST -H 'X-Iahp-Source: harness' -H 'Content-Type: application/json' \
  "http://127.0.0.1:$PORT/decisions" \
  -d '{"type":"quarantine_adjudication","options":["merge","delete"],"chosen":"merge","decided_by":"harness:untick"}' \
  | "$PY" -c "import json,sys;print(json.load(sys.stdin)['laya_suggestion'])")"
[[ "$UNTICK_SUGGESTION" == "None" ]] && ok "a type left unticked still carries no suggestion" \
  || bad "a type left unticked still carries no suggestion" "got: $UNTICK_SUGGESTION"

# 4. laya still may not decide — the existing E15.10 refusal, unmoved by any of this.
REFUSAL_STATUS="$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'X-Iahp-Source: harness' -H 'Content-Type: application/json' \
  "http://127.0.0.1:$PORT/decisions" \
  -d "{\"type\":\"$TICK_TYPE\",\"options\":[\"a\",\"b\"],\"chosen\":\"a\",\"decided_by\":\"laya-v0\"}")"
[[ "$REFUSAL_STATUS" == "400" ]] && ok "a decision whose decider is laya is still refused (400)" \
  || bad "a decision whose decider is laya is still refused" "got HTTP $REFUSAL_STATUS"

printf '\n%d passed, %d failed — evidence in %s\n' "$PASS" "$FAIL" "$OUT"
[[ "$FAIL" == 0 ]] || exit 1
