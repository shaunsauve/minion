#!/usr/bin/env sh
# iahp-server.sh — start / stop / status for the E15.1 local server. The only user
# entry point (docs/e15-server-design.md § 2); nothing else execs iahp_server.py directly.
#
# DETACHMENT IS Popen(start_new_session=True), NOT `&` AND NOT `setsid`. `&` alone keeps
# the job in the terminal's own session, so it takes SIGHUP when the terminal closes --
# the exact failure § 6 exists to fix. `setsid(1)` would be the POSIX answer but is not
# shipped on macOS. _shared/native_ax.py already detaches _shared/supervisor.py with
# exactly `Popen([...], start_new_session=True)` (§ 6); this wrapper reuses that pattern
# via a one-shot python3 helper rather than inventing a second one, since sh itself has
# no equivalent primitive.
#
# IDEMPOTENT START, in the shape _shared/browser-resolve.py's `--ensure` already
# This script's own /health polls declare `X-Iahp-Source: server start`. They are the
# launcher checking the process it just spawned — the textbook case of the server observing
# itself, which the 14-day usage gate counts as zero. Unlabelled they were `unknown`, and an
# unknown is traffic the gate can neither keep nor discount.
#
# established: check the pidfile, `kill -0` it, curl /health, no-op if it answers. Any
# caller may invoke `start` unconditionally.
#
# THE SINGLE-INSTANCE LOCK IS PYTHON'S, NOT THIS SCRIPT'S. iahp_server.py's own
# acquire_singleton_lock() clears a stale lock dir (pid fails kill -0) the same way
# _shared/land-from-worktree.sh's land-lock does. Duplicating that check here would be a
# second copy of the doctrine the lock already enforces once.
set -eu

# THE PORT IS NOT A DEFAULT, IT IS A REQUIREMENT.
#
# This line was `PORT="${IAHP_SERVER_PORT:-4247}"`, and that one character of convenience is
# a landmine: **an empty `IAHP_SERVER_PORT` silently became 4247 — the OPERATOR'S OWN SERVER.**
# Measured 2026-10-12: a fixture whose `harness_port` call failed produced an empty string,
# the server started on 4247 at 12:52:03, and nothing in the stack said so. It had to be
# found by noticing a listener that should not exist.
#
# WHY THE FAILURE REACHED IT AT ALL. `harness_port` in `harness-rung.sh` excludes
# `reservedPorts` — and it worked; it was never reached. The real chain is: a caller fails to
# allocate → gets an EMPTY STRING → `${VAR:-default}` cannot distinguish that from unset →
# binds the one port `.agents.json` says in capitals that no harness may bind. **An empty
# value and an unset variable are the same thing to `:-`, and they must not be.**
#
# So this is `${VAR:?}` and not `${VAR:-}`. An unset or empty port now refuses with the
# remedy, before a socket exists. There is no default, because a default IS the bug.
#
# This is the same shape as the capture consolidation E19 started: a bespoke line ASSUMED
# something about its environment instead of DECLARING it, and the assumption was invisible
# until it destroyed something. `_shared/harness-rung.sh § harness_reserved_check` is the
# second line of defence and it is wired below — it was written, correct, and had ZERO
# callers, which is `baseline § A Mechanism That Reports Success and Does Nothing` wearing a
# refusal.
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="${IAHP_SERVER_REPO:-$(cd "$HERE/.." && pwd)}"
SERVER_PY="$HERE/iahp_server.py"
COMMON="$(git -C "$REPO_ROOT" rev-parse --path-format=absolute --git-common-dir 2>/dev/null)" \
  || { echo "iahp-server.sh: $REPO_ROOT is not a git repository" >&2; exit 1; }
RUNTIME_DIR="$COMMON/iahp-server"
PIDFILE="$RUNTIME_DIR/lock/pid"
LOGFILE="$RUNTIME_DIR/log"

# Second line of defence, and the one that does not depend on any caller behaving.
# `harness_reserved_check` refuses a port in `harness.reservedPorts` outright. It existed,
# correct, and had ZERO callers — written to prevent exactly the accident above and never
# invoked. Called here, at the only point where a port becomes a socket, so no fixture can
# reach the operator's server by ANY route: not a failed allocation, not a hardcoded 4247,
# not a stale export inherited from a parent shell.
# shellcheck source=/dev/null
[ -r "$HERE/harness-rung.sh" ] && . "$HERE/harness-rung.sh"
if [[ -z "${IAHP_SERVER_PORT:-}" ]]; then
  echo "iahp-server.sh: IAHP_SERVER_PORT must be set. It has no default on purpose." >&2
  echo "  The old default was 4247 -- the OPERATOR'S OWN SERVER -- and an empty value silently" >&2
  echo "  became it (2026-10-12). Allocate a port with:" >&2
  echo "    source _shared/harness-rung.sh; IAHP_SERVER_PORT=\$(harness_port)" >&2
  exit 2
fi
PORT="$IAHP_SERVER_PORT"
if declare -F harness_reserved_check >/dev/null 2>&1; then
  harness_reserved_check "$PORT" \
    || { echo "iahp-server.sh: REFUSED — $PORT is in harness.reservedPorts (the operator's own server)" >&2; exit 2; }
fi

mkdir -p "$RUNTIME_DIR"

read_pid() { [ -f "$PIDFILE" ] && cat "$PIDFILE" 2>/dev/null || true; }
pid_alive() { [ -n "${1:-}" ] && kill -0 "$1" 2>/dev/null; }

health_ok() {
  curl -s -m 2 -H 'X-Iahp-Source: server start' -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/health" 2>/dev/null \
    | grep -q '^200$'
}

# T-SERVER-FOREIGN-BIND: "something answers on this port" is not "my server answered" --
# a foreign process bound to $PORT returns 200 on /health same as ours would. /health
# already reports the answering process's own pid (docs/e15-server-design.md § 5), so
# identity is a comparison against that field, never a second mechanism invented here.
health_pid() {
  curl -s -m 2 -H 'X-Iahp-Source: server start' "http://127.0.0.1:$PORT/health" 2>/dev/null \
    | python3 -c "import json,sys; print(json.load(sys.stdin).get('pid',''))" 2>/dev/null
}

status() {
  p="$(read_pid)"
  if pid_alive "$p" && health_ok; then
    hp="$(health_pid)"
    if [ "$hp" = "$p" ]; then
      echo "running (pid $p, port $PORT)"
      return 0
    fi
    echo "not running (port $PORT answers as pid ${hp:-unknown}, not our pid $p)"
    return 1
  fi
  echo "not running"
  return 1
}

start() {
  if status >/dev/null 2>&1; then
    echo "iahp-server: already running (pid $(read_pid)), port $PORT — no-op"
    return 0
  fi
  # status() failed, but something may still be answering /health -- distinguish
  # "nothing is here" from "a foreign process already holds this port" BEFORE
  # spawning a second process onto a port that may already be taken. Checking
  # first (rather than spawning and sorting it out after) is what closes the race
  # that let a foreign process's 200 read as success: spawn-then-poll can only ever
  # learn the answer late, after the window the bug lives in.
  if health_ok; then
    foreign_pid="$(health_pid)"
    our_pid="$(read_pid)"
    echo "iahp-server: refusing to start — port $PORT is already held by pid ${foreign_pid:-unknown}, which is not this repo's server (pidfile: ${our_pid:-none}); stop that process or choose a different port" >&2
    return 1
  fi
  SPAWNED_PID="$(IAHP_SERVER_REPO="$REPO_ROOT" IAHP_SERVER_PORT="$PORT" python3 - "$SERVER_PY" "$LOGFILE" <<'PY'
import os, subprocess, sys
server_py, logfile = sys.argv[1], sys.argv[2]
log = open(logfile, "ab")
p = subprocess.Popen([sys.executable, server_py], stdout=log, stderr=subprocess.STDOUT,
                      start_new_session=True, env=os.environ.copy())
print(p.pid)
PY
)"
  i=0
  while [ "$i" -lt 20 ]; do
    if health_ok; then
      answered_pid="$(health_pid)"
      if [ "$answered_pid" = "$SPAWNED_PID" ]; then
        echo "iahp-server: started (pid $SPAWNED_PID), port $PORT"
        return 0
      fi
      # Something answered, but not the process this script just spawned: a foreign
      # process won the port in the window between the pre-spawn check above and now
      # (e.g. it started concurrently). Kill the spawned process rather than leave a
      # second, port-less instance to bind later once the foreign one happens to exit
      # -- the exact leak this script produced the first time this was reproduced.
      kill "$SPAWNED_PID" 2>/dev/null || true
      echo "iahp-server: refusing to report success — port $PORT answers as pid ${answered_pid:-unknown}, not the process this script spawned (pid $SPAWNED_PID, now killed); a foreign process holds this port" >&2
      return 1
    fi
    if ! pid_alive "$SPAWNED_PID"; then
      echo "iahp-server: spawned process (pid $SPAWNED_PID) exited before /health answered — likely EADDRINUSE on port $PORT (a bind failure, not a generic startup failure); see $LOGFILE" >&2
      return 1
    fi
    sleep 0.3
    i=$((i + 1))
  done
  echo "iahp-server: spawned (pid $SPAWNED_PID) but /health did not answer within 6s — check $LOGFILE" >&2
  return 1
}

stop() {
  p="$(read_pid)"
  if ! pid_alive "$p"; then
    echo "iahp-server: not running"
    return 0
  fi
  kill "$p" 2>/dev/null || true
  i=0
  while [ "$i" -lt 20 ]; do
    pid_alive "$p" || { echo "iahp-server: stopped (was pid $p)"; return 0; }
    sleep 0.3
    i=$((i + 1))
  done
  echo "iahp-server: pid $p did not exit after SIGTERM" >&2
  return 1
}

case "${1:-}" in
  start)  start ;;
  stop)   stop ;;
  status) status ;;
  *) echo "usage: $0 start|stop|status" >&2; exit 2 ;;
esac
