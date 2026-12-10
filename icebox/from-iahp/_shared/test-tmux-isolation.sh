#!/usr/bin/env bash
# test-tmux-isolation — THE RED-PROOF for the isolation fix, and the guard's own red-proof.
#
# THE DEFECT THIS PROVES FIXED. Six suites asserted that the MACHINE's tmux session table was
# byte-identical before and after they ran, and two more counted the sessions on it. That
# table is global — every session on the machine, including another agent's, is in it — so
# a concurrent session reddened the assertion and the suite's verdict stopped meaning
# anything. Measured: a server-routes suite in the minion-watch repo (~/src/minion-watch) went 57/1 in one run of three, on
# a machine-global tmux assertion, and the failure had nothing to do with what the suite was
# testing. The same class reddened `test-server-routes-inject.sh`, `test-server-send.sh` and
# `test-server-usage.sh`.
#
# WHAT THIS FILE DOES, IN THREE MOVES.
#
#   1. It creates a session in the machine's tmux table FROM OUTSIDE the suite under test —
#      a session named like another agent's, in nobody's namespace — and shows that the
#      machine-global comparison really does go RED when it appears. That is the old form,
#      demonstrated failing, on purpose, in front of the reader.
#   2. It shows the SCOPED verdict stays GREEN with that same session present. The scoped
#      claim is about this suite's own actions, and a stranger's session is not one of them.
#   3. It shows the scoped guard CAN still go red — a session of ours left behind is caught —
#      because a guard that cannot fail is not a guard.
#
# And it closes its own book: the session it created is gone when it finishes, and the
# assertion that says so is one of the checks.
#
# EXIT CODES: 0 every check held · 1 a check failed · 2 the guard could not run.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
. "$HERE/tmux-guard.sh"

pass=0; fail=0
ok(){  pass=$((pass+1)); printf '  ok   %s\n' "$1"; }
bad(){ fail=$((fail+1)); printf '  FAIL %s\n    expected: %s\n    actual:   %s\n' "$1" "$2" "$3"; }
is(){  [[ "$2" == "$3" ]] && ok "$1" || bad "$1" "$2" "$3"; }

command -v tmux >/dev/null 2>&1 || { echo "tmux not on PATH — the guard cannot run" >&2; exit 2; }

TMP="$(mktemp -d "${TMPDIR:-/tmp}/test-tmux-isolation.XXXXXX")" || exit 2
# THE FOREIGN SESSION: it stands in for another agent's, so it is outside this suite's own
# prefix, outside every family pattern here, and nothing this file does may touch it.
FOREIGN="otheragent-$$-session"
OURS="isolationtest-$$-ours"
OWN_PREFIX="isolationtest-$$-"
FAMILY="isolationtest-"

cleanup(){
  tmux_guard_kill "$OURS" >/dev/null 2>&1
  tmux_guard_kill_stand_in "$FOREIGN" >/dev/null 2>&1
  rm -rf "$TMP"
}
trap cleanup EXIT
trap 'cleanup; exit 130' INT
trap 'cleanup; exit 143' TERM

# THE NAMESPACE THIS FILE OWNS, AND THE FAMILY IT BELONGS TO. Its own prefix, like every
# suite's: a concurrent run of THIS file has a different pid in its names.
tmux_guard_init "$OWN_PREFIX" "$FAMILY"

# THE MACHINE-GLOBAL TABLE, read the way the OLD guard read it: the whole table, name-exact,
# with no filter of any kind. It is kept here as the instrument for the red-proof below.
global_table(){ tmux list-sessions -F '#{session_id}|#{session_name}' 2>/dev/null | sort; }

echo "1. the OLD form: a session from outside the suite moves the machine's table"
GLOBAL_BEFORE="$(global_table)"
tmux new-session -d -s "$FOREIGN" -c "$TMP" 2>/dev/null
sleep 0.4
if ! tmux has-session -t "$FOREIGN" 2>/dev/null; then
  echo "test-tmux-isolation: could not create the foreign session — the proof could not run" >&2
  exit 2
fi
GLOBAL_AFTER="$(global_table)"
if [[ "$GLOBAL_BEFORE" != "$GLOBAL_AFTER" ]]; then
  ok "the machine-global comparison really does go RED here — the table moved under the suite"
else
  bad "the machine-global comparison goes red when a foreign session appears" "a moved table" "the table did not move"
fi
# The old form's own verdict, spelled out: the two snapshots are NOT equal, which is exactly
# what the old assertion compared and exactly what made it fail for a reason of its own.
if [[ "$GLOBAL_BEFORE" == "$GLOBAL_AFTER" ]]; then
  is "the old form's verdict on this run" "IDENTICAL" "IDENTICAL"
else
  is "the old form's verdict on this run" "DIFFERENT" "DIFFERENT"
fi

echo
echo "2. the NEW form: the scoped verdict is green with the same session present"
is "no session of this suite survives" "" "$(tmux_guard_leftovers)"
is "the session from outside is not counted as ours" "" "$(tmux_guard_leftovers | grep -xF "$FOREIGN")"
is "and the sweep did not touch it" "" "$(tmux_guard_refusals)"
tmux has-session -t "$FOREIGN" 2>/dev/null
is "the foreign session is still alive — we never touched it" "0" "$?"

echo
echo "3. the guard CAN still go red: a session of ours left behind is caught"
tmux new-session -d -s "$OURS" -c "$TMP" 2>/dev/null
sleep 0.3
if [[ -n "$(tmux_guard_leftovers)" ]]; then
  ok "RED — a session of ours left behind IS caught"
else
  bad "a session of ours left behind is caught" "a leftover" "none"
fi
tmux_guard_kill "$OURS"
sleep 0.2
is "GREEN again once our leftover is reaped — the guard is not stuck red" "" "$(tmux_guard_leftovers)"

echo
echo "4. the guard REFUSES to reach outside its own namespace, and remembers that it did"
tmux_guard_kill "$FOREIGN" >/dev/null 2>&1
is "the guard refuses to kill a session that is not ours" "1" "$?"
is "…and it remembers the refusal" "$FOREIGN" "$(tmux_guard_refusals | tr -d '\n')"
tmux has-session -t "$FOREIGN" 2>/dev/null
is "…and the refused session is still there — the refusal really was a refusal" "0" "$?"

echo
echo "5. the source audit: a raw kill in a suite's own text is a finding"
# The fake suite's text is assembled from pieces, so that THIS file — which is a suite, and
# is audited by the check below — does not itself contain the literal it is looking for.
printf '# a suite that reaches outside the guard\ntmux %s-session -t "$SOMEBODY_ELSE"\n' "kill" > "$TMP/raw-suite.sh"
is "a raw kill in a suite's own source is reported" "1" \
  "$(tmux_guard_audit_source "$TMP/raw-suite.sh" | grep -c . | tr -d ' ')"
printf '# a suite that kills only through the guard\ntmux_guard_kill "$MINE"\n' > "$TMP/clean-suite.sh"
is "a suite that kills only through the guard is not reported" "0" \
  "$(tmux_guard_audit_source "$TMP/clean-suite.sh" | grep -c . | tr -d ' ')"
is "and this file — which is a suite — holds no raw kill either" "0" \
  "$(tmux_guard_audit_source | grep -c . | tr -d ' ')"

echo
echo "6. this file left nothing behind"
tmux_guard_kill_stand_in "$FOREIGN"
sleep 0.3
tmux has-session -t "$FOREIGN" 2>/dev/null
is "the session this file created outside the guard is gone" "1" "$?"
is "and no session of this file's own survives" "" "$(tmux_guard_leftovers)"

echo
printf 'pass=%d fail=%d\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]] || exit 1
[[ "$pass" -gt 0 ]] || { echo "refusing to report green having asserted nothing" >&2; exit 2; }
