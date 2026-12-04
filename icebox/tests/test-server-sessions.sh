#!/usr/bin/env bash
# test-server-sessions — proves server_sessions.py's inventory/liveness/terminate gate
# against the REAL machine's tmux, never a mock tmux (docs/EPICS.md § E15.4).
#
# SAFETY, ABSOLUTE: every fixture session this suite creates is named
# "iahptest-$$-<case>" — $$ is this run's own pid, so no name here can ever collide with
# a real session (iahp, iahp2, infra, bedbidder, gym, tether, texder, tumble, ...). No line in
# this file calls `tmux kill-session` / `send-keys` / `rename-session` / `set-option`
# against a session this suite did not itself create inside this run. Teardown sweeps only
# that prefix, both on normal exit and on failure (`trap ... EXIT`).
#
# Exit 0 = every case passed. Exit 1 = at least one fell the wrong way.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PY="${PYTHON_UNDER_TEST:-python3}"
PREFIX="iahptest-$$-"
PASSED=0; FAILED=0

assert() {  # assert <label> <expected> <actual>
  if [[ "$2" == "$3" ]]; then PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"
  else FAILED=$((FAILED+1)); printf '  FAIL  %s\n    expected: %s\n    actual:   %s\n' "$1" "$2" "$3"
  fi
}

# Scoped to $PREFIX by construction — this can never match a real session's name.
cleanup() {
  tmux list-sessions -F '#{session_name}' 2>/dev/null | grep -F "$PREFIX" | while read -r s; do
    tmux kill-session -t "$s" 2>/dev/null
  done
  rm -rf "$TMP" 2>/dev/null
}
trap cleanup EXIT

# fixture-root.sh: refuse a fixture root that is, or is inside, a real checkout
. "$HERE/fixture-root.sh"
TMP="$(fixture_mktemp test-server-sessions test-server-sessions)" || exit $?
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

mk_repo() {  # mk_repo <dir> — a minimal committed repo, nothing dirty yet
  git init -q -b main "$1"
  git -C "$1" config user.email t@t
  git -C "$1" config user.name t
  echo seed > "$1/seed.txt"
  git -C "$1" add -A
  git -C "$1" commit -qm seed
}

echo "=== list_panes: shape matches tmux's own fields ==="
NAME="${PREFIX}shape"
D="$TMP/shape"; mkdir -p "$D"; D="$(cd "$D" && pwd -P)"
tmux new-session -d -s "$NAME" -c "$D"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE/../server")
import server_sessions as ss
panes = [p for p in ss.list_panes() if p.session == "$NAME"]
ok = len(panes) == 1 and panes[0].cwd == "$D" and isinstance(panes[0].pid, int) and panes[0].pid > 0
print("found" if ok else "mismatch:" + repr(panes))
PYEOF
)
assert "list_panes finds the fixture pane with its live cwd and a real pid" "found" "$OUT"
tmux kill-session -t "$NAME" 2>/dev/null

echo
echo "=== OBSERVATION 1: a hand-started session (not named for the server) appears ==="
ROOT="$TMP/managed"; mkdir -p "$ROOT/proj"; ROOT="$(cd "$ROOT" && pwd -P)"
mk_repo "$ROOT/proj"
NAME="${PREFIX}byhand"
# Started exactly as a human would: a bare `tmux new-session`, no module involved.
tmux new-session -d -s "$NAME" -c "$ROOT/proj"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE/../server")
import server_sessions as ss
names = sorted(s.name for s in ss.inventory(["$ROOT"]))
print("present:" + repr(names) if "$NAME" in names else "ABSENT:" + repr(names))
PYEOF
)
echo "    $OUT"
case "$OUT" in present:*) assert "a hand-started session in a managed root appears in inventory" "present" "present" ;;
  *) assert "a hand-started session in a managed root appears in inventory" "present" "$OUT" ;; esac

echo
echo "=== inventory excludes a session outside every managed root ==="
NAME="${PREFIX}outside"
OUTSIDE="$TMP/outside"; mkdir -p "$OUTSIDE"; OUTSIDE="$(cd "$OUTSIDE" && pwd -P)"
tmux new-session -d -s "$NAME" -c "$OUTSIDE"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE/../server")
import server_sessions as ss
names = {s.name for s in ss.inventory(["$ROOT"])}
print("absent" if "$NAME" not in names else "present:unexpected")
PYEOF
)
assert "a session outside every managed root is not inventoried" "absent" "$OUT"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE/../server")
import server_sessions as ss
names = {s.name for s in ss.observe()}
print("present" if "$NAME" in names else "absent")
PYEOF
)
assert "observe lists a session outside every managed root" "present" "$OUT"
tmux kill-session -t "$NAME" 2>/dev/null

echo
echo "=== inventory does not string-prefix-match a sibling project name ==="
SIB1="$TMP/sib/iahp"; mkdir -p "$SIB1"; SIB1="$(cd "$SIB1" && pwd -P)"
SIB2="$TMP/sib/iahp-private"; mkdir -p "$SIB2"; SIB2="$(cd "$SIB2" && pwd -P)"
NAME="${PREFIX}sibling"
tmux new-session -d -s "$NAME" -c "$SIB2"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE/../server")
import server_sessions as ss
names = {s.name for s in ss.inventory(["$SIB1"])}
print("absent" if "$NAME" not in names else "present:unexpected")
PYEOF
)
assert "a managed root is never a string prefix of a sibling project's path" "absent" "$OUT"
tmux kill-session -t "$NAME" 2>/dev/null

echo
echo "=== liveness: a freshly created session is exists=True, pane_alive=True ==="
NAME="${PREFIX}alive"
D="$TMP/alive"; mkdir -p "$D"; D="$(cd "$D" && pwd -P)"
tmux new-session -d -s "$NAME" -c "$D"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE/../server")
import server_sessions as ss
lv = ss.liveness("$NAME")
print(f"{lv.exists}:{lv.pane_alive}")
PYEOF
)
assert "a live session reads exists=True pane_alive=True" "True:True" "$OUT"
tmux kill-session -t "$NAME" 2>/dev/null

echo
echo "=== liveness: a name tmux never had reads exists=False ==="
NAME="${PREFIX}never-existed-${RANDOM}"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE/../server")
import server_sessions as ss
lv = ss.liveness("$NAME")
print(f"{lv.exists}:{lv.pane_alive}")
PYEOF
)
assert "a name with no session reads exists=False pane_alive=None" "False:None" "$OUT"

echo
echo "=== THE AMUX TRAP: has-session says alive, the pane's own process already died ==="
NAME="${PREFIX}deadpane"
D="$TMP/deadpane"; mkdir -p "$D"; D="$(cd "$D" && pwd -P)"
tmux new-session -d -s "$NAME" -c "$D"
tmux set-option -t "$NAME" remain-on-exit on
tmux send-keys -t "$NAME" 'exit' Enter
# WAIT FOR THE PANE TO ACTUALLY DIE, and say so if it never does. The wait was ten
# times 300ms -- three seconds -- and on a loaded machine tmux can take longer to notice
# a pane has gone, so the test went on to assert on a PREMISE THAT HAD NOT HAPPENED YET:
# the pane was still alive, liveness() said so truthfully, and the assertion failed on a
# correct reading.
#
# So the wait is longer, and the pane's own state is recorded, because 'the pane never died'
# and 'the pane died and liveness disagreed about it' are DIFFERENT findings and only one
# of them is a defect in the product.
DEADSTATE=""
for _ in $(seq 1 60); do
  DEADSTATE="$(tmux list-panes -t "$NAME" -F '#{pane_dead}' 2>/dev/null)"
  [[ "$DEADSTATE" == "1" ]] && break
  sleep 0.3
done
HASSESSION=$(tmux has-session -t "$NAME" 2>/dev/null; echo $?)
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE/../server")
import server_sessions as ss
lv = ss.liveness("$NAME")
print(f"{lv.exists}:{lv.pane_alive}:{lv.reason}")
PYEOF
)
echo "    tmux has-session still exits $HASSESSION (0=exists) for this session"
echo "    liveness() -> $OUT"
if [[ "$DEADSTATE" != "1" ]]; then
  assert "the pane died, so the trap's premise holds" "1" "the pane was still alive (pane_dead=${DEADSTATE:-unknown}) after 18s -- the trap's PREMISE never held, so the reading below is not about the product"
else
  assert "the pane died, so the trap's premise holds" "1" "1"
fi
case "$OUT" in True:False:*) assert "amux trap: pane_alive is False even though has-session still says the session exists" "True:False" "True:False" ;;
  *) assert "amux trap: pane_alive is False even though has-session still says the session exists" "True:False" "$OUT" ;; esac
tmux kill-session -t "$NAME" 2>/dev/null

echo
echo "=== OBSERVATION 2: a session killed OUTSIDE the module disappears on the next read ==="
ROOT2="$TMP/managed2"; mkdir -p "$ROOT2/session"; ROOT2="$(cd "$ROOT2" && pwd -P)"
mk_repo "$ROOT2/session"
NAME="${PREFIX}willbekilled"
tmux new-session -d -s "$NAME" -c "$ROOT2/session"
BEFORE_LV=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE/../server")
import server_sessions as ss
print(ss.liveness("$NAME").exists)
PYEOF
)
BEFORE_INV=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE/../server")
import server_sessions as ss
print("$NAME" in {s.name for s in ss.inventory(["$ROOT2"])})
PYEOF
)
echo "    before external kill: liveness.exists=$BEFORE_LV, in inventory=$BEFORE_INV"
# Killed exactly as a human would — OUTSIDE the module, no help from it.
tmux kill-session -t "$NAME"
AFTER_LV=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE/../server")
import server_sessions as ss
print(ss.liveness("$NAME").exists)
PYEOF
)
AFTER_INV=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE/../server")
import server_sessions as ss
print("$NAME" in {s.name for s in ss.inventory(["$ROOT2"])})
PYEOF
)
echo "    after external kill:  liveness.exists=$AFTER_LV, in inventory=$AFTER_INV"
assert "before the external kill, liveness saw it" "True" "$BEFORE_LV"
assert "before the external kill, it was in inventory" "True" "$BEFORE_INV"
assert "an externally killed session reads exists=False on the very next liveness() call" "False" "$AFTER_LV"
assert "an externally killed session is gone from the very next inventory() call" "False" "$AFTER_INV"

echo
echo "=== terminate_check: a clean worktree session is allowed ==="
NAME="${PREFIX}clean"
R="$TMP/clean_repo"; mk_repo "$R"; R="$(cd "$R" && pwd -P)"
tmux new-session -d -s "$NAME" -c "$R"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE/../server")
import server_sessions as ss
rc = ss.terminate_check("$NAME")
print(rc.allowed)
PYEOF
)
assert "a clean worktree's session is allowed to terminate" "True" "$OUT"
tmux kill-session -t "$NAME" 2>/dev/null

echo
echo "=== terminate_check: refuses a park marker, reason carries the summary ==="
NAME="${PREFIX}parked"
R="$TMP/parked_repo"; mk_repo "$R"; R="$(cd "$R" && pwd -P)"
( cd "$R" && . "$HERE/../../_shared/park-marker.sh" && park_marker_write "server_sessions suite probe" )
tmux new-session -d -s "$NAME" -c "$R"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE/../server")
import server_sessions as ss
rc = ss.terminate_check("$NAME")
ok = (not rc.allowed) and "server_sessions suite probe" in rc.reason and any("server_sessions suite probe" in e for e in rc.evidence)
print(("refused:" + rc.reason) if ok else "WRONG:" + repr(rc))
PYEOF
)
echo "    $OUT"
case "$OUT" in refused:*) assert "a parked session is refused with the park-marker summary as its reason" "refused" "refused" ;;
  *) assert "a parked session is refused with the park-marker summary as its reason" "refused" "$OUT" ;; esac
tmux kill-session -t "$NAME" 2>/dev/null

echo
echo "=== OBSERVATION 3: a dirty tracked file refuses terminate — reason read back ==="
NAME="${PREFIX}dirty"
R="$TMP/dirty_repo"; mk_repo "$R"
echo "uncommitted change" >> "$R/seed.txt"   # a TRACKED file, dirtied, never staged
R="$(cd "$R" && pwd -P)"
tmux new-session -d -s "$NAME" -c "$R"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE/../server")
import server_sessions as ss
rc = ss.terminate_check("$NAME")
ok = (not rc.allowed) and len(rc.evidence) >= 1 and "seed.txt" in rc.evidence[0]
print(("refused:" + rc.reason + " | evidence: " + rc.evidence[0]) if ok else "WRONG:" + repr(rc))
PYEOF
)
echo "    $OUT"
case "$OUT" in refused:*) assert "a dirty tracked file refuses terminate, with classify-dirty's own row as evidence" "refused" "refused" ;;
  *) assert "a dirty tracked file refuses terminate, with classify-dirty's own row as evidence" "refused" "$OUT" ;; esac
tmux kill-session -t "$NAME" 2>/dev/null

echo
echo "=== terminate_check: gitignored build output does not hold the session ==="
NAME="${PREFIX}ignored"
R="$TMP/ignored_repo"; mk_repo "$R"
echo "build/" > "$R/.gitignore"; git -C "$R" add .gitignore; git -C "$R" commit -qm "ignore build/"
mkdir -p "$R/build"; echo "artifact bytes" > "$R/build/out.bin"
R="$(cd "$R" && pwd -P)"
tmux new-session -d -s "$NAME" -c "$R"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE/../server")
import server_sessions as ss
rc = ss.terminate_check("$NAME")
print(rc.allowed)
PYEOF
)
assert "gitignored build output never holds the session" "True" "$OUT"
tmux kill-session -t "$NAME" 2>/dev/null

echo
echo "=== terminate_check: a non-git cwd has nothing to protect ==="
NAME="${PREFIX}nongit"
D="$TMP/nongit"; mkdir -p "$D"; D="$(cd "$D" && pwd -P)"
tmux new-session -d -s "$NAME" -c "$D"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE/../server")
import server_sessions as ss
rc = ss.terminate_check("$NAME")
print(rc.allowed)
PYEOF
)
assert "a cwd outside any git worktree is allowed (nothing tracked to protect)" "True" "$OUT"
tmux kill-session -t "$NAME" 2>/dev/null

echo
echo "=== terminate(): refuses and does NOT kill when the check fails ==="
NAME="${PREFIX}refuseterm"
R="$TMP/refuseterm_repo"; mk_repo "$R"
echo "uncommitted change" >> "$R/seed.txt"
R="$(cd "$R" && pwd -P)"
tmux new-session -d -s "$NAME" -c "$R"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE/../server")
import server_sessions as ss
res = ss.terminate("$NAME")
print(f"{res.terminated}|{res.reason}")
PYEOF
)
STILL_RC=0; tmux has-session -t "$NAME" 2>/dev/null || STILL_RC=1
assert "terminate() refuses a dirty session" "False" "${OUT%%|*}"
assert "the session is still alive after a refused terminate()" "0" "$STILL_RC"
tmux kill-session -t "$NAME" 2>/dev/null

echo
echo "=== terminate(): kills only after the check passes ==="
NAME="${PREFIX}killme"
R="$TMP/killme_repo"; mk_repo "$R"; R="$(cd "$R" && pwd -P)"
tmux new-session -d -s "$NAME" -c "$R"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE/../server")
import server_sessions as ss
res = ss.terminate("$NAME")
print(f"{res.terminated}|{res.reason}")
PYEOF
)
GONE_RC=0; tmux has-session -t "$NAME" 2>/dev/null || GONE_RC=1
assert "terminate() kills a clean session" "True" "${OUT%%|*}"
assert "the session is gone after a passed terminate()" "1" "$GONE_RC"
tmux kill-session -t "$NAME" 2>/dev/null  # no-op if terminate() already did it

echo
echo "=== start_check: refuses a cwd that does not exist (tmux itself would NOT fail here) ==="
NAME="${PREFIX}baddir"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE/../server")
import server_sessions as ss
rc = ss.start_check("$NAME", "/no/such/dir/at/all")
print(rc.allowed)
PYEOF
)
assert "start_check refuses a nonexistent cwd" "False" "$OUT"

echo
echo "=== start_check: refuses a name that already exists ==="
NAME="${PREFIX}taken"
D="$TMP/taken"; mkdir -p "$D"; D="$(cd "$D" && pwd -P)"
tmux new-session -d -s "$NAME" -c "$D"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE/../server")
import server_sessions as ss
rc = ss.start_check("$NAME", "$D")
print(rc.allowed)
PYEOF
)
assert "start_check refuses an already-taken name" "False" "$OUT"
tmux kill-session -t "$NAME" 2>/dev/null

echo
echo "=== start_check: refuses a cwd another live session already occupies ==="
OCCUPIED="${PREFIX}occupied"
D="$TMP/occupied"; mkdir -p "$D"; D="$(cd "$D" && pwd -P)"
tmux new-session -d -s "$OCCUPIED" -c "$D"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE/../server")
import server_sessions as ss
rc = ss.start_check("${PREFIX}second", "$D")
ok = (not rc.allowed) and "$OCCUPIED" in rc.reason
print("refused_citing_occupant" if ok else "WRONG:" + repr(rc))
PYEOF
)
assert "start_check refuses a cwd another live session already holds, naming it" "refused_citing_occupant" "$OUT"
tmux kill-session -t "$OCCUPIED" 2>/dev/null

echo
echo "=== start(): creates a session that inventory() then recognises ==="
ROOT3="$TMP/managed3"; mkdir -p "$ROOT3/session"; ROOT3="$(cd "$ROOT3" && pwd -P)"
mk_repo "$ROOT3/session"
NAME="${PREFIX}started"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE/../server")
import server_sessions as ss
res = ss.start("$NAME", "$ROOT3/session")
names = {s.name for s in ss.inventory(["$ROOT3"])}
print(f"{res.started}:{'$NAME' in names}")
PYEOF
)
echo "    start()+inventory() -> $OUT"
assert "start() creates a session that inventory() immediately recognises" "True:True" "$OUT"
tmux kill-session -t "$NAME" 2>/dev/null

echo
echo "=== start(): refuses and creates nothing when start_check fails ==="
NAME="${PREFIX}refusestart"
tmux new-session -d -s "$NAME" -c "$TMP"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE/../server")
import server_sessions as ss
res = ss.start("$NAME", "$TMP")  # name already taken by the session just created above
print(res.started)
PYEOF
)
assert "start() refuses rather than touching an existing name" "False" "$OUT"
tmux kill-session -t "$NAME" 2>/dev/null

echo
echo "=== rename_check: refuses a nonexistent old name ==="
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE/../server")
import server_sessions as ss
rc = ss.rename_check("${PREFIX}never-$RANDOM", "${PREFIX}whatever")
print(rc.allowed)
PYEOF
)
assert "rename_check refuses when old does not exist" "False" "$OUT"

echo
echo "=== rename_check: refuses when new already names a live session ==="
NAME="${PREFIX}renold"; TAKEN="${PREFIX}rentaken"
D="$TMP/renold"; mkdir -p "$D"; D="$(cd "$D" && pwd -P)"
tmux new-session -d -s "$NAME" -c "$D"
tmux new-session -d -s "$TAKEN" -c "$D"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE/../server")
import server_sessions as ss
rc = ss.rename_check("$NAME", "$TAKEN")
print(rc.allowed)
PYEOF
)
assert "rename_check refuses when the new name already exists" "False" "$OUT"
tmux kill-session -t "$NAME" 2>/dev/null
tmux kill-session -t "$TAKEN" 2>/dev/null

echo
echo "=== rename(): renames; the pid and cwd behind the name are unchanged ==="
OLD="${PREFIX}before"; NEW="${PREFIX}after"
D="$TMP/renamed"; mkdir -p "$D"; D="$(cd "$D" && pwd -P)"
tmux new-session -d -s "$OLD" -c "$D"
PID_BEFORE=$(tmux list-panes -t "$OLD" -F '#{pane_pid}')
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE/../server")
import server_sessions as ss
res = ss.rename("$OLD", "$NEW")
lv_old = ss.liveness("$OLD")
lv_new = ss.liveness("$NEW")
print(f"{res.renamed}:{lv_old.exists}:{lv_new.exists}")
PYEOF
)
PID_AFTER=$(tmux list-panes -t "$NEW" -F '#{pane_pid}' 2>/dev/null)
echo "    rename()+liveness() -> $OUT ; pid before=$PID_BEFORE after=$PID_AFTER"
assert "rename() moves exists=True from old to new, old vanishes" "True:False:True" "$OUT"
assert "the underlying pid survives the rename unchanged" "$PID_BEFORE" "$PID_AFTER"
tmux kill-session -t "$NEW" 2>/dev/null

echo
echo "=== classify-dirty exit-3 ('could not verify') is handled, exercised at the helper level ==="
# Reached directly, not through terminate_check()'s public gate: _git_dir() already filters
# out every non-repo path before terminate_check() would ever call _classify_dirty() on one,
# so the only way through the PUBLIC gate is a repo vanishing between those two calls — a
# race, not something this suite will contrive. Testing the private helper directly is the
# honest way to prove exit 3 is handled, disclosed as helper-level rather than gate-level.
NOTAREPO="$TMP/not_a_repo"; mkdir -p "$NOTAREPO"; NOTAREPO="$(cd "$NOTAREPO" && pwd -P)"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE/../server")
import server_sessions as ss
from pathlib import Path
rows, could_not_verify = ss._classify_dirty(Path("$NOTAREPO"))
print(f"{could_not_verify}:{len(rows)}")
PYEOF
)
assert "_classify_dirty reports could_not_verify=True on a non-repo path (exit 3)" "True:0" "$OUT"

echo
echo "  ${PASSED} passed, ${FAILED} failed."
[[ "$FAILED" -eq 0 ]]
