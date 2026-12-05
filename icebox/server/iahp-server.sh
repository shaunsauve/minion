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
# The launcher lives at <repo>/minion-watch/server/, so the repo root is two levels up. It
# was one before the desktop boundary (docs/specs/minion-watch.md § 4H).
REPO_ROOT="${IAHP_SERVER_REPO:-$(cd "$HERE/../.." && pwd)}"
SERVER_PY="$HERE/iahp_server.py"
COMMON="$(git -C "$REPO_ROOT" rev-parse --path-format=absolute --git-common-dir 2>/dev/null)" \
  || { echo "iahp-server.sh: $REPO_ROOT is not a git repository" >&2; exit 1; }
RUNTIME_DIR="$COMMON/iahp-server"
LOGFILE="$RUNTIME_DIR/log"

# Second line of defence, and the one that does not depend on any caller behaving.
# `harness_reserved_check` refuses a port in `harness.reservedPorts` outright. It existed,
# correct, and had ZERO callers — written to prevent exactly the accident above and never
# invoked. Called here, at the only point where a port becomes a socket, so no fixture can
# reach the operator's server by ANY route: not a failed allocation, not a hardcoded 4247,
# not a stale export inherited from a parent shell.
# shellcheck source=/dev/null
# The harness is the library's, so it is read from the library directory rather than from
# beside this file — a `[ -r "$HERE/harness-rung.sh" ]` that quietly stopped matching would
# drop the reserved-port guard with no error at all.
[ -r "$HERE/../../_shared/harness-rung.sh" ] && . "$HERE/../../_shared/harness-rung.sh"
if [[ -z "${IAHP_SERVER_PORT:-}" ]]; then
  echo "iahp-server.sh: IAHP_SERVER_PORT must be set. It has no default on purpose." >&2
  echo "  The old default was 4247 -- the OPERATOR'S OWN SERVER -- and an empty value silently" >&2
  echo "  became it (2026-10-12). Allocate a port with:" >&2
  echo "    source _shared/harness-rung.sh; IAHP_SERVER_PORT=\$(harness_port)" >&2
  exit 2
fi
PORT="$IAHP_SERVER_PORT"
# THE RESERVED PORT IS PROTECTED FROM FIXTURES, NOT FROM THE OPERATOR.
#
# `harness.reservedPorts` holds the OPERATOR'S OWN server, and the rule it encodes is
# "no HARNESS may bind it, drive a mutating flow against it, or stop it — every fixture gets
# its own port out of agentPortRange". The guard is correct, and it is wired here because it
# is the only point where a port becomes a socket.
#
# BUT THIS FILE IS THE OPERATOR'S OWN LAUNCHER. Running it IS the operator operating the
# operator's server — not a fixture reaching it. Wired unconditionally, the guard made 4247
# UNRESTARTABLE BY ITS OWN LAUNCHER: the operator's server could not be stopped and started
# again, only left running stale. That is what happened — it ran 4 days 12 hours on code
# that predated six features, serving 404s for routes that existed on disk.
#
# So the authorisation is EXPLICIT and SEPARATE, and it is not inferred from anything:
#   IAHP_OPERATOR_SERVER=1   the operator is deliberately operating THEIR OWN server.
#
# A FIXTURE CANNOT INHERIT IT. It is not exported by anything in this repo, it is not set by
# `harness_port`, and the fixture suites never set it — they get a port from `agentPortRange`
# and never need this. The guard below still refuses a reserved port when the flag is absent,
# so a fixture that hardcodes 4247 or inherits it from a parent shell is refused exactly as
# before. The difference is only the one that matters: the operator can now restart their own
# server, and has to say so.
if declare -F harness_reserved_check >/dev/null 2>&1; then
  if ! harness_reserved_check "$PORT"; then
    if [[ "${IAHP_OPERATOR_SERVER:-}" == "1" ]]; then
      echo "iahp-server.sh: $PORT is the operator's own server (harness.reservedPorts)." >&2
      echo "  IAHP_OPERATOR_SERVER=1 -- accepted. You are operating YOUR OWN server;" >&2
      echo "  a fixture must never set this, and no suite in this repo does." >&2
    else
      echo "iahp-server.sh: REFUSED — $PORT is in harness.reservedPorts (the operator's own server)" >&2
      echo "  A fixture must never bind or stop it. If you ARE the operator and are" >&2
      echo "  deliberately restarting your own server, set:" >&2
      echo "    IAHP_OPERATOR_SERVER=1" >&2
      exit 2
    fi
  fi
fi

mkdir -p "$RUNTIME_DIR"

# THE PIDFILE IS PER-PORT, AND IT MUST BE.
#
# It used to be `$RUNTIME_DIR/lock/pid` — ONE file for the whole repository, because
# `RUNTIME_DIR` is keyed on the git COMMON dir and every worktree and every port shares it.
# That conflated "the server for this repo" with "the server on this port", and the
# consequence is the worst kind: starting a FIXTURE server on a harness port and then
# stopping it KILLED THE OPERATOR'S SERVER, because `stop` kills whatever pid the shared
# pidfile names — and it named the operator's. Measured today: a test suite started on a
# harness port, stopped "its own" server, and took down the operator's 4247 with it.
#
# The other direction is the same bug: an operator stopping their own server stops whatever
# fixture happens to be running.
#
# So the lock is keyed on the PORT, and the SHAPE IS THE SERVER'S, not this file's:
# `minion-watch/server/iahp_server.py § acquire_singleton_lock` creates `<runtime_dir>/lock.<port>/pid`.
# This file reads that same path. Two files naming one path in two shapes is how they
# drift, so the shape is written once, here, and the server follows it.
LOCKDIR="$RUNTIME_DIR/lock.$PORT"
PIDFILE="$LOCKDIR/pid"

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
  # NEVER KILL A PID WE CANNOT CONFIRM IS OUR SERVER ON THIS PORT. The pidfile is a
  # number on disk; a stale one, or one whose process has since been recycled, is a pid
  # belonging to something else entirely. `/health` reports the answering process's own
  # pid, so identity is a comparison against that field -- the same instrument `status`
  # uses, and never a second mechanism invented for the sake of this one path.
  # `|| true` IS LOAD-BEARING. The script runs under `set -eu`, and `health_pid` FAILS
  # when the port does not answer -- so without this the assignment aborts the script
  # with a bare exit 1 and NO MESSAGE, and the refusal below is UNREACHABLE. The
  # "the port does not answer" case is exactly the case a stale pidfile creates, so
  # the one branch that matters most was the one that could never run. A guard whose
  # branch cannot be reached is not a guard, and the suite for it is what found this.
  hp="$(health_pid || true)"
  if [ -n "$hp" ] && [ "$hp" != "$p" ]; then
    echo "iahp-server: REFUSED -- pid $p is recorded for port $PORT, but that port answers as pid ${hp}" >&2
    echo "  Another server holds this port. Refusing to kill a pid that is not ours." >&2
    return 2
  fi
  if ! health_ok; then
    echo "iahp-server: REFUSED -- pid $p is recorded for port $PORT but that port does not answer /health." >&2
    echo "  The pid may have been recycled by an unrelated process. Refusing to kill it." >&2
    echo "  If you are certain, remove $PIDFILE and retry." >&2
    return 2
  fi
  kill "$p" 2>/dev/null || true
  i=0
  while [ "$i" -lt 20 ]; do
    pid_alive "$p" || { echo "iahp-server: stopped (was pid $p, port $PORT)"; return 0; }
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
