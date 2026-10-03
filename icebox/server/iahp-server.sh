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
# established: check the pidfile, `kill -0` it, curl /health, no-op if it answers. Any
# caller may invoke `start` unconditionally.
#
# THE SINGLE-INSTANCE LOCK IS PYTHON'S, NOT THIS SCRIPT'S. iahp_server.py's own
# acquire_singleton_lock() clears a stale lock dir (pid fails kill -0) the same way
# _shared/land-from-worktree.sh's land-lock does. Duplicating that check here would be a
# second copy of the doctrine the lock already enforces once.
set -eu

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="${IAHP_SERVER_REPO:-$(cd "$HERE/.." && pwd)}"
SERVER_PY="$HERE/iahp_server.py"
COMMON="$(git -C "$REPO_ROOT" rev-parse --path-format=absolute --git-common-dir 2>/dev/null)" \
  || { echo "iahp-server.sh: $REPO_ROOT is not a git repository" >&2; exit 1; }
RUNTIME_DIR="$COMMON/iahp-server"
PIDFILE="$RUNTIME_DIR/lock/pid"
LOGFILE="$RUNTIME_DIR/log"
PORT="${IAHP_SERVER_PORT:-4247}"

mkdir -p "$RUNTIME_DIR"

read_pid() { [ -f "$PIDFILE" ] && cat "$PIDFILE" 2>/dev/null || true; }
pid_alive() { [ -n "${1:-}" ] && kill -0 "$1" 2>/dev/null; }

health_ok() {
  curl -s -m 2 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/health" 2>/dev/null \
    | grep -q '^200$'
}

status() {
  p="$(read_pid)"
  if pid_alive "$p" && health_ok; then
    echo "running (pid $p, port $PORT)"
    return 0
  fi
  echo "not running"
  return 1
}

start() {
  if status >/dev/null 2>&1; then
    echo "iahp-server: already running (pid $(read_pid)), port $PORT — no-op"
    return 0
  fi
  IAHP_SERVER_REPO="$REPO_ROOT" IAHP_SERVER_PORT="$PORT" python3 - "$SERVER_PY" "$LOGFILE" <<'PY'
import os, subprocess, sys
server_py, logfile = sys.argv[1], sys.argv[2]
log = open(logfile, "ab")
subprocess.Popen([sys.executable, server_py], stdout=log, stderr=subprocess.STDOUT,
                  start_new_session=True, env=os.environ.copy())
PY
  i=0
  while [ "$i" -lt 20 ]; do
    if health_ok; then
      echo "iahp-server: started (pid $(read_pid)), port $PORT"
      return 0
    fi
    sleep 0.3
    i=$((i + 1))
  done
  echo "iahp-server: started but /health did not answer within 6s — check $LOGFILE" >&2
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
