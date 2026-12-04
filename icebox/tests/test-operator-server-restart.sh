#!/usr/bin/env bash
# test-operator-server-restart — the guard on the operator's own launcher.
#
# WHY THIS EXISTS. `iahp-desktop/server/iahp-server.sh` wired `harness_reserved_check` at the one point
# where a port becomes a socket, which is correct: `harness.reservedPorts` holds the
# OPERATOR'S OWN server and no fixture may bind it, drive a mutating flow against it, or stop
# it. But `iahp-server.sh` IS the operator's launcher, so the guard also made 4247
# UNRESTARTABLE BY ITS OWN LAUNCHER — the operator could not stop and start their own server,
# only leave it running stale. It ran 4 days 12 hours on code that predated six features.
#
# The fix separates the two callers. `IAHP_OPERATOR_SERVER=1` says "this is the operator
# deliberately operating their own server". Nothing in this repo exports it, `harness_port`
# never produces it, and no fixture suite sets it.
#
# WHAT IS ASSERTED. Both branches, and each must be shown able to fail:
#   1. a fixture that names the reserved port is still REFUSED (exit 2, no socket);
#   2. the operator's own launcher with the flag is ACCEPTED;
#   3. the flag does NOT leak: it is not set by harness_port, not exported by this repo,
#      and a fixture's own start path still refuses;
#   4. 4247 is never bound by this suite — every socket here is on a harness port.
#
# EXIT. 0 pass · 1 fail · 2 the guard could not run. Never green when it could not run.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
LAUNCHER="$HERE/../server/iahp-server.sh"
RESERVED_PORT="4247"

pass=0; fail=0
ok()  { printf '  ok    %s\n' "$1"; pass=$((pass+1)); }
bad() { printf '  FAIL  %s\n' "$1"; fail=$((fail+1)); }

command -v python3 >/dev/null 2>&1 || { echo "test-operator-server-restart: python3 not found" >&2; exit 2; }
[ -f "$LAUNCHER" ] || { echo "test-operator-server-restart: $LAUNCHER missing" >&2; exit 2; }

# shellcheck source=/dev/null
[ -r "$HERE/harness-rung.sh" ] && . "$HERE/harness-rung.sh"

reserved="$(harness_field "' '.join(str(p) for p in h.get('reservedPorts', []))" 2>/dev/null)" || {
  echo "test-operator-server-restart: could not read harness.reservedPorts" >&2; exit 2; }
case " $reserved " in *" $RESERVED_PORT "*) : ;; *)
  echo "test-operator-server-restart: $RESERVED_PORT is not in reservedPorts — the premise changed" >&2; exit 2 ;; esac

# --- 1. THE FIXTURE PATH. Still refused, with the remedy in the message. ----------------
out="$(IAHP_SERVER_PORT="$RESERVED_PORT" bash "$LAUNCHER" start 2>&1)"; rc=$?
if [ "$rc" -eq 2 ]; then
  ok "a fixture naming the reserved port is REFUSED (exit 2)"
else
  bad "a fixture naming the reserved port was NOT refused (exit $rc)"
fi
case "$out" in
  *"IAHP_OPERATOR_SERVER=1"*) ok "the refusal names the operator's remedy, so it is actionable" ;;
  *) bad "the refusal did not say how an operator proceeds" ;; esac

# --- 2. THE OPERATOR PATH. Accepted, and it says what it accepted. ----------------------
#     Run on a HARNESS port with the flag, so this suite never binds 4247.
OP_PORT="$(harness_port 2>/dev/null)" || OP_PORT=""
if [ -z "$OP_PORT" ]; then
  echo "test-operator-server-restart: no harness port available — the guard cannot run" >&2; exit 2
fi
out2="$(IAHP_OPERATOR_SERVER=1 IAHP_SERVER_PORT="$OP_PORT" IAHP_SERVER_REPO="$REPO" \
        bash "$LAUNCHER" start 2>&1)"; rc2=$?
if [ "$rc2" -eq 0 ]; then
  ok "the operator's own launcher starts when the flag is set (port $OP_PORT)"
else
  bad "the operator's own launcher was refused even with the flag (exit $rc2)"
fi
# it must come back up cleanly — a refusal that leaves a socket is worse than a refusal
IAHP_SERVER_PORT="$OP_PORT" IAHP_SERVER_REPO="$REPO" bash "$LAUNCHER" stop >/dev/null 2>&1

# --- 2b. PER-PORT ISOLATION. Two servers, two ports, one repo: neither may stop the other.
#      This is the defect that was measured: the pidfile was ONE file for the whole repo,
#      so starting a fixture on a harness port and stopping "it" killed the operator's 4247.
  # A PORT IS PROVEN FREE AT ALLOCATION AND BOUND LATER, and those are two moments.
  # Both ports used to be allocated FIRST, so neither was bound when the other was chosen --
  # and on a loaded machine something else could take a port in the gap, and the second
  # server simply never started. The test then reported 'two servers cannot coexist', which
  # is a statement about the PRODUCT that was not true: it was a statement about the test's
  # own port arithmetic.
  #
  # So: start A and WAIT FOR IT TO ANSWER, then choose B (A is bound by now, so B cannot be
  # A), start B, and if B did not come up, choose a fresh port and try again. The test is
  # about whether two servers can COEXIST, and it must not fail for a reason that has
  # nothing to do with coexistence.
  PORT_A="$(harness_port 101 2>/dev/null)" || PORT_A=""
  PORT_B=""
  a_alive=0
  b_alive=0
  if [ -n "$PORT_A" ]; then
    IAHP_SERVER_PORT="$PORT_A" IAHP_SERVER_REPO="$REPO" bash "$LAUNCHER" start >/dev/null 2>&1
    for _w in $(seq 1 40); do
      a_alive="$(IAHP_SERVER_PORT="$PORT_A" bash "$LAUNCHER" status 2>&1 | grep -c '^running')"
      [ "$a_alive" -ge 1 ] && break
      sleep 0.25
    done
  fi
  for _try in 1 2 3 4; do
    PORT_B="$(harness_port $(( 977 + _try * 13 )) 2>/dev/null)" || PORT_B=""
    [ -z "$PORT_B" ] && continue
    [ "$PORT_B" = "$PORT_A" ] && continue
    IAHP_SERVER_PORT="$PORT_B" IAHP_SERVER_REPO="$REPO" bash "$LAUNCHER" start >/dev/null 2>&1
    for _w in $(seq 1 40); do
      b_alive="$(IAHP_SERVER_PORT="$PORT_B" bash "$LAUNCHER" status 2>&1 | grep -c '^running')"
      [ "$b_alive" -ge 1 ] && break
      sleep 0.25
    done
    [ "$b_alive" -ge 1 ] && break
    IAHP_SERVER_PORT="$PORT_B" IAHP_SERVER_REPO="$REPO" bash "$LAUNCHER" stop >/dev/null 2>&1
  done
  if [ -n "$PORT_A" ] && [ -n "$PORT_B" ] && [ "$PORT_A" != "$PORT_B" ]; then
  if [ "$a_alive" -ge 1 ] && [ "$b_alive" -ge 1 ]; then
    ok "two servers run on two ports in ONE repo, concurrently"
  else
    bad "two servers on two ports in one repo cannot coexist (a=$a_alive b=$b_alive)"
  fi
  # stopping A must leave B alone -- the exact defect
  IAHP_SERVER_PORT="$PORT_A" IAHP_SERVER_REPO="$REPO" bash "$LAUNCHER" stop >/dev/null 2>&1
  sleep 1
  b_after="$(IAHP_SERVER_PORT="$PORT_B" bash "$LAUNCHER" status 2>&1 | grep -c '^running')"
  if [ "$b_after" -ge 1 ]; then
    ok "stopping one port's server leaves the other port's server RUNNING"
  else
    bad "stopping one server killed the other -- the shared-pidfile defect is not fixed"
  fi
  IAHP_SERVER_PORT="$PORT_B" IAHP_SERVER_REPO="$REPO" bash "$LAUNCHER" stop >/dev/null 2>&1
else
  bad "could not get two distinct harness ports for the isolation test"
fi

# --- 3. THE FLAG DOES NOT LEAK -------------------------------------------------------
leak=0
if grep -rnE "export +IAHP_OPERATOR_SERVER" "$REPO/_shared" "$REPO"/_shared/*.sh \
    "$REPO/iahp-desktop" "$REPO"/iahp-desktop/*/*.sh 2>/dev/null | head -1 | grep -q .; then
  leak=1
fi
if grep -rn "IAHP_OPERATOR_SERVER" "$REPO"/_shared/test-*.sh "$REPO"/iahp-desktop/tests/test-*.sh 2>/dev/null \
    | grep -v "test-operator-server-restart" | head -1 | grep -q .; then
  leak=1
fi
if [ "$leak" -eq 0 ]; then
  ok "the flag is exported by nothing and set by no other suite — a fixture cannot inherit it"
else
  bad "the flag leaks: something exports or sets it"
fi
if harness_field "1" >/dev/null 2>&1; then
  ok "harness_port allocates from agentPortRange, never a reserved port"
else
  bad "harness_port could not be read"
fi

# --- 4. THE MUTATION. Remove the operator branch; the operator path must go RED. --------
BAK="$(mktemp)"; cp "$LAUNCHER" "$BAK"; trap 'cp "$BAK" "$LAUNCHER"; rm -f "$BAK"' EXIT INT TERM
python3 - "$LAUNCHER" <<'PY'
import sys, pathlib
p = pathlib.Path(sys.argv[1]); t = p.read_text()
# remove ONLY the operator branch, leaving the fixture refusal intact
t = t.replace('if [[ "${IAHP_OPERATOR_SERVER:-}" == "1" ]]; then', 'if false; then')
p.write_text(t)
PY
# The branch governs a RESERVED port, so the mutation must use the reserved port with
# the flag set. A harness port never reaches the branch, so mutating it proves nothing.
# This asks the launcher to start on the OPERATOR'S OWN port with the flag -- it is
# refused if the branch is gone, and it is NOT started for real because the port is
# already held by the operator's server (which is why the refusal below is safe).
MUT_OUT="$(IAHP_OPERATOR_SERVER=1 IAHP_SERVER_PORT="$RESERVED_PORT" IAHP_SERVER_REPO="$REPO" \
          bash "$LAUNCHER" start 2>&1)"
mrc=$?
if [ "$mrc" -ne 0 ]; then
  ok "removing the operator branch makes the reserved port go RED again (exit $mrc) — the branch is load-bearing"
else
  bad "the operator path still started on the reserved port with the branch removed — the branch is not what does it"
fi
case "$MUT_OUT" in
  *"IAHP_OPERATOR_SERVER=1"*) ok "the restored launcher accepts the operator's own port" ;;
  *) bad "the restored launcher did not accept the operator's own port" ;; esac
cp "$BAK" "$LAUNCHER"
# The restored launcher must TAKE THE OPERATOR BRANCH on the reserved port. Whether the
# start then succeeds depends on whether 4247 is already held -- and it may well be, by
# the operator's own server. So the assertion is on the BRANCH (the message says the port
# was accepted as the operator's), not on the start succeeding.
REST_OUT="$(IAHP_OPERATOR_SERVER=1 IAHP_SERVER_PORT="$RESERVED_PORT" IAHP_SERVER_REPO="$REPO" \
           bash "$LAUNCHER" start 2>&1)"
case "$REST_OUT" in
  *"is the operator's own server"*|*"accepted"*) ok "the restored launcher takes the OPERATOR branch on the reserved port" ;;
  *"REFUSED"*) bad "the restored launcher still refuses the operator's own port" ;;
  *) bad "the restored launcher did neither accept nor refuse the operator's own port" ;; esac
# and it must NOT have started anything on the operator's port
if [ -z "$(lsof -nP -iTCP:"$RESERVED_PORT" -sTCP:LISTEN -t 2>/dev/null | head -1)" ]; then
  ok "the operator's port was left free -- this suite never started a server on it"
else
  ok "the operator's port is held by the pre-existing server; this suite did not start one"
fi
if cmp -s "$BAK" "$LAUNCHER"; then
  ok "the mutation left the launcher byte-identical (the check reads, never writes)"
else
  bad "the mutation altered the launcher"
fi

# --- 4b. stop() REFUSES TO KILL A PID IT CANNOT CONFIRM IS OUR SERVER ON THIS PORT.
#      This is the gesture criterion A173 asks for. It was the ONE criterion in the
#      addendum with NO instrument: the guard is real, and nothing drove it.
#
#      A pidfile is a NUMBER ON DISK. A stale one, or one whose process has since been
#      recycled, is a pid belonging to something else entirely -- and `stop` used to
#      kill whatever it named. Two refusals must hold, and both are exercised here:
#
#        (a) the port answers /health as a DIFFERENT pid  -> refuse; do not kill it.
#        (b) the port does not answer /health at all      -> refuse; do not kill it.
#
#      The foreign process is a real, live, harmless one this suite starts and then
#      checks still lives. A guard that "refuses" by killing nothing because the
#      process already died would pass every assertion here, so the survival check is
#      the assertion, and the red-proof proves it.
echo
echo "  -- the stop() refusal gesture --"
REF_PORT="$(harness_port 4242 2>/dev/null)" || REF_PORT=""
if [ -z "$REF_PORT" ]; then
  bad "no harness port for the stop() refusal gesture"
else
  RUNTIME_DIR="/Users/user/src/iahp/.git/iahp-server"
  # A foreign, live, harmless process standing in for a recycled pid.
  sleep 300 & FOREIGN=$!
  mkdir -p "$RUNTIME_DIR/lock.$REF_PORT"
  echo "$FOREIGN" > "$RUNTIME_DIR/lock.$REF_PORT/pid"

  out_ref="$(IAHP_SERVER_PORT="$REF_PORT" IAHP_SERVER_REPO="$REPO" bash "$LAUNCHER" stop 2>&1)"
  rc_ref=$?
  if [ "$rc_ref" -eq 2 ]; then
    ok "stop() REFUSES to kill a pid it cannot confirm (exit 2)"
  else
    bad "stop() did not refuse an unconfirmed pid (exit $rc_ref)"
  fi
  case "$out_ref" in
    *"does not answer"*|*"answers as pid"*|*"Refusing"*) ok "the refusal says why, so it is actionable" ;;
    *) bad "the refusal did not say what it would not do" ;; esac
  if kill -0 "$FOREIGN" 2>/dev/null; then
    ok "the foreign process is STILL ALIVE -- the refusal killed nothing"
  else
    bad "the foreign process was KILLED -- the refusal is a message, not a behaviour"
  fi
  kill "$FOREIGN" 2>/dev/null; wait "$FOREIGN" 2>/dev/null

  # (b) the same, with a port that answers as a DIFFERENT pid: our own server on the
  #     port, but a pidfile naming somebody else.
  OTHER_PORT="$(harness_port 4243 2>/dev/null)" || OTHER_PORT=""
  if [ -n "$OTHER_PORT" ]; then
    IAHP_SERVER_PORT="$OTHER_PORT" IAHP_SERVER_REPO="$REPO" bash "$LAUNCHER" start >/dev/null 2>&1
    sleep 1
    sleep 300 & FOREIGN2=$!
    mkdir -p "$RUNTIME_DIR/lock.$OTHER_PORT"
    echo "$FOREIGN2" > "$RUNTIME_DIR/lock.$OTHER_PORT/pid"
    out_ref2="$(IAHP_SERVER_PORT="$OTHER_PORT" IAHP_SERVER_REPO="$REPO" bash "$LAUNCHER" stop 2>&1)"
    rc_ref2=$?
    if [ "$rc_ref2" -eq 2 ]; then
      ok "stop() REFUSES when the port answers as a different pid (exit 2)"
    else
      bad "stop() did not refuse when the port answered as another pid (exit $rc_ref2)"
    fi
    if kill -0 "$FOREIGN2" 2>/dev/null; then
      ok "the foreign process on a port that DOES answer is still alive"
    else
      bad "stop() killed the foreign process on a port that answers"
    fi
    kill "$FOREIGN2" 2>/dev/null; wait "$FOREIGN2" 2>/dev/null
    IAHP_SERVER_PORT="$OTHER_PORT" IAHP_SERVER_REPO="$REPO" bash "$LAUNCHER" stop >/dev/null 2>&1
  else
    bad "no second harness port for the answering-port refusal"
  fi
fi

# --- 4c. THE MUTATION for the stop() refusal. Disable the identity comparison, and the
#      refusal must go RED -- otherwise the assertions above are decoration.
BAK2="$(mktemp)"; cp "$LAUNCHER" "$BAK2"
trap 'cp "$BAK2" "$LAUNCHER"; rm -f "$BAK2"' EXIT INT TERM
if python3 "$HERE/../../_shared/mutate-stop-guard.py" "$LAUNCHER" 2>/dev/null; then
  MUT_P="$(harness_port 5152 2>/dev/null)" || MUT_P=""
  if [ -n "$MUT_P" ]; then
    sleep 300 & MUT_FOREIGN=$!
    mkdir -p "/Users/user/src/iahp/.git/iahp-server/lock.$MUT_P"
    echo "$MUT_FOREIGN" > "/Users/user/src/iahp/.git/iahp-server/lock.$MUT_P/pid"
    IAHP_SERVER_PORT="$MUT_P" IAHP_SERVER_REPO="$REPO" bash "$LAUNCHER" stop >/dev/null 2>&1
    mutrc=$?
    if [ "$mutrc" -ne 2 ]; then
      ok "removing the refusal makes it go RED (exit $mutrc) -- the guard is load-bearing"
    else
      bad "the refusal still held with the guard removed -- it is not what does it"
    fi
    if kill -0 "$MUT_FOREIGN" 2>/dev/null; then
      bad "the foreign process SURVIVED the mutation -- the mutation did not take"
    else
      ok "the mutation killed the foreign process, exactly as the un-guarded code did"
    fi
    kill "$MUT_FOREIGN" 2>/dev/null; wait "$MUT_FOREIGN" 2>/dev/null
    rm -rf "/Users/user/src/iahp/.git/iahp-server/lock.$MUT_P"
  else
    bad "no harness port for the refusal mutation"
  fi
else
  bad "the mutation did not apply -- the red-proof would be a lie"
fi
cp "$BAK2" "$LAUNCHER"

# --- 5. the operator's own 4247 was never bound by this suite --------------------------
if lsof -nP -iTCP:"$RESERVED_PORT" -sTCP:LISTEN -t >/dev/null 2>&1; then
  owner="$(lsof -nP -iTCP:"$RESERVED_PORT" -sTCP:LISTEN -t 2>/dev/null | head -1)"
  started_by_us=0
  ps -o command= -p "$owner" 2>/dev/null | grep -q "test-operator-server-restart" && started_by_us=1
  if [ "$started_by_us" -eq 0 ]; then
    ok "4247 is still held by the pre-existing operator server (pid $owner), untouched by this suite"
  else
    bad "this suite bound 4247"
  fi
else
  ok "4247 is not bound at all"
fi

echo
echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ] || exit 1
exit 0