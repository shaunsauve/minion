#!/usr/bin/env bash
# test-console-e1517 — E15.17's flow, driven from Home, judged against tmux, `git worktree
# list`, and the daemon registry directly.
#
# Two projects: one with a session, a worktree and a daemon all at once, one with none of the
# three. Without the empty one, "a count of zero is the digit 0" has no subject.
#
# usage: minion-watch/tests/test-console-e1517.sh [out-dir]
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
OUT="$(console_out test-console-e1517 "${1:-}")" || exit 2
PY="${PYTHON_UNDER_TEST:-python3}"

TOKEN="$$"
# THE PORT IS DECLARED, NOT GUESSED: `harness.agentPortRange` in `.agents.json`, proved free
# before it is returned, and never one of `harness.reservedPorts` — which is where the
# operator's own server lives. Twenty-three scripts each had their own base and span, every one
# commented "far from 4247", and one of them overflowed past 65535.
# shellcheck source=/dev/null
source "$HERE/harness-rung.sh"
PORT="$(harness_port)" || exit 2
ROOT="$(mktemp -d "${TMPDIR:-/tmp}/test-console-e1517.XXXXXX")"
FIXROOT="$ROOT/server-repo"
SCANROOT="$ROOT/projects"
FULL="full-project"
EMPTY="empty-project"
SESSION="e1517-${TOKEN}-session"
PASS=0; FAIL=0; STARTED=0
mkdir -p "$OUT"

cleanup() {
  if [[ "$STARTED" == 1 ]]; then
    IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" "$SH" stop >/dev/null 2>&1 || true
  fi
  tmux kill-session -t "$SESSION" 2>/dev/null
  pkill -f "e1517-daemon-marker-$$" 2>/dev/null
  rm -rf "$ROOT"
}
trap cleanup EXIT

ok()  { PASS=$((PASS+1)); printf '  ok    %s\n' "$1"; }
bad() { FAIL=$((FAIL+1)); printf '  FAIL  %s — %s\n' "$1" "$2"; }
jget() { "$PY" -c "import json,sys;d=json.load(open('$OUT/drive.json'));
import functools
print(functools.reduce(lambda o,k: o[k], '$1'.split('.'), d))" 2>/dev/null; }

export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

mkrepo() {
  git init -q "$1"; git -C "$1" config user.email t@t; git -C "$1" config user.name t
  echo "# $(basename "$1")" > "$1/README.md"; git -C "$1" add -A; git -C "$1" commit -qm init
}

mkdir -p "$SCANROOT" "$FIXROOT"
mkrepo "$FIXROOT"
mkrepo "$SCANROOT/$FULL"
mkrepo "$SCANROOT/$EMPTY"

# A session whose cwd is inside $FULL.
FULL_PATH="$(cd "$SCANROOT/$FULL" && pwd -P)"
tmux new-session -d -s "$SESSION" -c "$FULL_PATH" "bash -c 'while :; do read -r l || sleep 1; done'" \
  || { echo "test-console-e1517: could not create the session" >&2; exit 2; }

# An unlanded worktree branch on $FULL.
git -C "$SCANROOT/$FULL" worktree add -q -b "wip/e1517-seat" "$ROOT/seat" >/dev/null 2>&1
echo work > "$ROOT/seat/f.txt"
git -C "$ROOT/seat" add -A
git -C "$ROOT/seat" commit -qm "unlanded" >/dev/null

# A daemon $FULL registers.
mkdir -p "$SCANROOT/$FULL"
cat > "$SCANROOT/$FULL/daemon.json" <<JSON
{"daemons":[{"id":"$FULL-daemon",
  "command":["$PY","-u","-c","import time; print('up',flush=True); time.sleep(600)","--marker","e1517-daemon-marker-$$","--port","{port}"],
  "cwd":".", "watch":["README.md"]}]}
JSON

# `managed` lists the PROJECT ITSELF, not the scan root above it — § Servers: "a managed
# project registers by shipping the same file AT ITS ROOT", and server_daemons.discover()
# reads `Path(project)/daemon.json` for each managed entry directly. Pointing managed at
# the scan root (as other console fixtures do, correctly, for session-inventory purposes)
# made daemon discovery look for a daemon.json the scan root itself does not have, so zero
# project daemons were EVER registered regardless of start/stop — the first symptom was an
# IndexError looking up a daemon that the fixture's own config had made undiscoverable.
cat > "$FIXROOT/.agents.json" <<JSON
{"server":{"port":$PORT,"staleAfterSeconds":3600,"scanRoots":["$SCANROOT"],"managed":["$FULL_PATH"]},
 "landing":{"branch":"main","durable":["main"]}}
JSON
git -C "$FIXROOT" add -A
git -C "$FIXROOT" commit -qm init

bash "$HERE/../console/drivers/console-dist-current.sh" "$REPO" test-console-e1517 "$OUT" || exit 2

echo "test-console-e1517: port $PORT"
IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" IAHP_CONSOLE_DIR="$REPO/minion-watch/console" \
  "$SH" start >/dev/null 2>&1
STARTED=1
curl -sf -H 'X-Iahp-Source: harness' "http://127.0.0.1:$PORT/health" >/dev/null \
  || { echo "test-console-e1517: no server on $PORT" >&2; exit 2; }
curl -sf -X POST -H 'X-Iahp-Source: harness' "http://127.0.0.1:$PORT/rescan" >/dev/null

# Start the daemon through the real route, so it is a real running process the dashboard
# has to count, not a fixture the harness only pretends exists.
DKEY="$(curl -sf -H 'X-Iahp-Source: harness' "http://127.0.0.1:$PORT/daemons" \
  | "$PY" -c "import json,sys;print([d['key'] for d in json.load(sys.stdin)['daemons'] if d['id']=='$FULL-daemon'][0])")"
curl -sf -X POST -H 'X-Iahp-Source: harness' \
  "http://127.0.0.1:$PORT/daemons/$("$PY" -c "import urllib.parse;print(urllib.parse.quote('$DKEY',safe=''))")/start" >/dev/null
sleep 0.8

node "$HERE/../console/drivers/console-home-drive.mjs" "http://127.0.0.1:$PORT" "$OUT" "$FULL" "$EMPTY"
DRIVE=$?
[[ "$DRIVE" == 0 ]] || { echo "test-console-e1517: the drive script exited $DRIVE" >&2; exit 2; }

printf '== page counts vs direct reads ==\n'

DIRECT_SESSIONS="$(tmux list-sessions -F '#{session_name} #{pane_start_path}' 2>/dev/null | grep -c "^$SESSION ")"
DIRECT_WORKTREES="$(git -C "$SCANROOT/$FULL" worktree list --porcelain | grep -c '^worktree ')"
DIRECT_WORKTREES=$((DIRECT_WORKTREES - 1))  # the main checkout is not a worktree E15.6 lists
DIRECT_DAEMONS="$(curl -sf -H 'X-Iahp-Source: harness' "http://127.0.0.1:$PORT/daemons" \
  | "$PY" -c "import json,sys;print(sum(1 for d in json.load(sys.stdin)['daemons'] if d.get('source')=='project:$FULL'))")"

PAGE_SESSIONS="$(jget fullCounts | python3 -c "import sys,ast; print(ast.literal_eval(sys.stdin.read())[0].split()[0])" 2>/dev/null || true)"
PAGE_SESSIONS="$(python3 -c "
import json
d=json.load(open('$OUT/drive.json'))
print(d['fullCounts'][0].split()[0])")"
PAGE_WORKTREES="$(python3 -c "
import json
d=json.load(open('$OUT/drive.json'))
print(d['fullCounts'][1].split()[0])")"
PAGE_DAEMONS="$(python3 -c "
import json
d=json.load(open('$OUT/drive.json'))
print(d['fullCounts'][2].split()[0])")"

[[ "$PAGE_SESSIONS" == "$DIRECT_SESSIONS" ]] && ok "sessions: page $PAGE_SESSIONS matches tmux $DIRECT_SESSIONS" \
  || bad "sessions: page vs tmux" "page=$PAGE_SESSIONS tmux=$DIRECT_SESSIONS"
[[ "$PAGE_WORKTREES" == "$DIRECT_WORKTREES" ]] && ok "worktrees: page $PAGE_WORKTREES matches git $DIRECT_WORKTREES" \
  || bad "worktrees: page vs git" "page=$PAGE_WORKTREES git=$DIRECT_WORKTREES"
[[ "$PAGE_DAEMONS" == "$DIRECT_DAEMONS" ]] && ok "daemons: page $PAGE_DAEMONS matches registry $DIRECT_DAEMONS" \
  || bad "daemons: page vs registry" "page=$PAGE_DAEMONS registry=$DIRECT_DAEMONS"

EMPTY_SESSIONS="$(python3 -c "import json;d=json.load(open('$OUT/drive.json'));print(d['emptyCounts'][0].split()[0])")"
EMPTY_WT="$(python3 -c "import json;d=json.load(open('$OUT/drive.json'));print(d['emptyCounts'][1].split()[0])")"
EMPTY_D="$(python3 -c "import json;d=json.load(open('$OUT/drive.json'));print(d['emptyCounts'][2].split()[0])")"
[[ "$EMPTY_SESSIONS" == 0 && "$EMPTY_WT" == 0 && "$EMPTY_D" == 0 ]] && ok "the project with nothing shows 0, 0, 0" \
  || bad "the project with nothing shows 0, 0, 0" "sessions=$EMPTY_SESSIONS worktrees=$EMPTY_WT daemons=$EMPTY_D"

NAMED="$(jget fullNamed)"
case "$(python3 -c "import json;print(json.load(open('$OUT/drive.json'))['fullNamed'])")" in
  *"$SESSION"*) ok "the session is named under the card" ;;
  *) bad "the session is named under the card" "named rows: $(python3 -c "import json;print(json.load(open('$OUT/drive.json'))['fullNamed'])")" ;;
esac

printf '== choosing a count opens that domain already filtered ==\n'
AFTER_DOMAIN="$(python3 -c "import json;print(json.load(open('$OUT/drive.json'))['afterSessionsClick']['domain'])")"
case "$AFTER_DOMAIN" in
  *Sessions*) ok "clicking sessions landed on Sessions" ;;
  *) bad "clicking sessions landed on Sessions" "landed on: $AFTER_DOMAIN" ;;
esac
AFTER_PROJECT="$(python3 -c "import json;print(json.load(open('$OUT/drive.json'))['afterSessionsClick']['project'])")"
case "$AFTER_PROJECT" in
  *"$FULL"*) ok "and the project switcher shows $FULL" ;;
  *) bad "and the project switcher shows $FULL" "switcher reads: $AFTER_PROJECT" ;;
esac
AFTER_ROWS="$(python3 -c "import json;print(json.load(open('$OUT/drive.json'))['afterSessionsClick']['rows'])")"
[[ "$AFTER_ROWS" == "$DIRECT_SESSIONS" ]] && ok "Sessions lists exactly the sessions this project has" \
  || bad "Sessions lists exactly the sessions this project has" "rows=$AFTER_ROWS expected=$DIRECT_SESSIONS"

# T-CONSOLE-TOKEN-CASING: Home (home.ts `p.path`) and Sessions (sessions.ts `s.cwd`) render
# the SAME project directory from two independent reads (the registry's realpath and tmux's
# pane_current_path). Compared as DOM strings, not screenshot glyphs -- this is the check the
# row asked for before any casing fix was allowed, and it never went red: both reads already
# agree, so the two-casings look in the capture was a font-legibility read, not a data bug.
HOME_PATH="$(python3 -c "import json;print(json.load(open('$OUT/drive.json'))['homeProjectPath'])")"
SESSIONS_ROW_PATH="$(python3 -c "import json;print(json.load(open('$OUT/drive.json'))['afterSessionsClick']['rowPath'])")"
[[ "$HOME_PATH" == "$SESSIONS_ROW_PATH" ]] && ok "Home and Sessions render the same project path string" \
  || bad "Home and Sessions render the same project path string" "home=$HOME_PATH sessions=$SESSIONS_ROW_PATH"

DAEMON_DOMAIN="$(python3 -c "import json;print(json.load(open('$OUT/drive.json'))['afterDaemonClick']['domain'])")"
case "$DAEMON_DOMAIN" in
  *Servers*) ok "clicking daemons landed on Servers" ;;
  *) bad "clicking daemons landed on Servers" "landed on: $DAEMON_DOMAIN" ;;
esac
FILTER_NOTE="$(python3 -c "import json;print(json.load(open('$OUT/drive.json'))['afterDaemonClick']['filterNote'])")"
case "$FILTER_NOTE" in
  *"$FULL"*) ok "and the filter note names the project" ;;
  *) bad "and the filter note names the project" "note reads: $FILTER_NOTE" ;;
esac
DAEMON_ROWS="$(python3 -c "import json;print(json.load(open('$OUT/drive.json'))['afterDaemonClick']['rows'])")"
[[ "$DAEMON_ROWS" == "$DIRECT_DAEMONS" ]] && ok "Servers lists exactly this project's daemons, not every daemon" \
  || bad "Servers lists exactly this project's daemons" "rows=$DAEMON_ROWS expected=$DIRECT_DAEMONS"

printf '== E15.23: the dashboard worktree count opens Worktrees already filtered ==\n'
WT_DOMAIN="$(python3 -c "import json;print(json.load(open('$OUT/drive.json'))['afterWorktreesClick']['domain'])")"
case "$WT_DOMAIN" in
  *Worktrees*) ok "clicking worktrees landed on Worktrees" ;;
  *) bad "clicking worktrees landed on Worktrees" "landed on: $WT_DOMAIN" ;;
esac
WT_PROJECT="$(python3 -c "import json;print(json.load(open('$OUT/drive.json'))['afterWorktreesClick']['project'])")"
case "$WT_PROJECT" in
  *"$FULL"*) ok "and the project switcher shows $FULL" ;;
  *) bad "and the project switcher shows $FULL" "switcher reads: $WT_PROJECT" ;;
esac
WT_ROWS="$(python3 -c "import json;print(json.load(open('$OUT/drive.json'))['afterWorktreesClick']['rows'])")"
[[ "$WT_ROWS" == "$DIRECT_WORKTREES" ]] && ok "Worktrees lists exactly this project's rows ($WT_ROWS)" \
  || bad "Worktrees lists exactly this project's rows" "rows=$WT_ROWS expected=$DIRECT_WORKTREES"

printf '\n%d passed, %d failed — evidence in %s\n' "$PASS" "$FAIL" "$OUT"
[[ "$FAIL" == 0 ]] || exit 1
