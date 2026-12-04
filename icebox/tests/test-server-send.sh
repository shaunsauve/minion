#!/usr/bin/env bash
# test-server-send — E15.5's send, proven from the TARGET's side, never only the sender's.
#
# SAFETY, AND IT IS STRUCTURAL RATHER THAN CAREFUL. This machine carries 17 of the user's
# real tmux sessions, several of them live agents that would ACT on arriving text. Two
# independent things stop this suite reaching one:
#   1. Every managed root passed to the send is inside $TMP. Real sessions live in ~/src, so
#      resolve_target() refuses them BY CONSTRUCTION -- a bug in this file cannot reach one.
#   2. Every tmux command names a session this file created, with the prefix below. No
#      pattern matching, no `kill-server`, no iteration over other sessions.
# The claim this suite makes about tmux is SCOPED TO ITS OWN ACTIONS: it left none of its
# own sessions behind, it killed nothing that was not its own, and it holds no kill that
# escaped the guard (_shared/tmux-guard.sh). The OLD claim -- "the real session table is
# byte-identical after teardown" -- was a fact about the WORLD, and it reddened this suite
# for a reason that had nothing to do with the code: another agent's session appeared, or
# another suite's fixture was live, and the table moved. A suite that a stranger can redden
# is a suite nobody trusts.
#
# WHAT IS PROVEN, and the obligation each discharges:
#   1. two INDEPENDENT records of one event: the ledger row, and a transcript the TARGET
#      process wrote itself. Attribution proven from one side only is the wrong-subject
#      problem the epic names.
#   2. a mid-turn send lands AFTER the turn -- shown by the target's own timestamps and by
#      its rendered pane never carrying the text while busy.
#   3. an unresolvable target is refused; and an EXISTING but unmanaged target is refused,
#      red-then-green against a raw send-keys that does reach it.
#   4. content is delivered literally: "C-c" arrives as three characters, not an interrupt.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
pass=0; fail=0; skip=0
ok(){   pass=$((pass+1)); printf '  ok   %s\n' "$1"; }
bad(){  fail=$((fail+1)); printf '  FAIL %s\n    expected: %s\n    actual:   %s\n' "$1" "$2" "$3"; }
is(){   [[ "$2" == "$3" ]] && ok "$1" || bad "$1" "$2" "$3"; }
skipm(){ skip=$((skip+1)); printf '  skip %s (%s)\n' "$1" "$2"; }

command -v tmux >/dev/null 2>&1 || { echo "tmux not on PATH — cannot test a send"; exit 2; }

# fixture-root.sh: refuse a fixture root that is, or is inside, a real checkout
. "$HERE/fixture-root.sh"
. "$HERE/tmux-guard.sh"
TMP="$(fixture_mktemp test-server-send test-server-send)" || exit $?
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
PREFIX="sendtest-$$"
CANARY="guardcanary-$$"
IN="$TMP/managed"; OUT="$TMP/unmanaged"
mkdir -p "$IN" "$OUT"
git init -q -b main "$IN" >/dev/null 2>&1
# THE NAMES THIS SUITE OWNS, AND THE FAMILY IT BELONGS TO.
#
# THE OWN PREFIX is this run's: "sendtest-12345-". Every assertion is scoped to it, and it
# is scoped to it ON PURPOSE. A concurrent run of this same suite has a different pid in its
# names — and a suite that treats another run's live fixture as its own will either report
# a phantom leftover or kill a stranger's fixture. Both happened here.
#
# THE FAMILY is every session this suite's family creates ("sendtest-"). It is used for ONE
# thing only: reaping the debris an earlier run left behind when it died abnormally, and
# only when the process that owned it is gone. Nothing is asserted about the family.
#
# AND THE `probe-` TERM IS GONE FROM THE FAMILY, for a reason that is itself an isolation
# defect: `probe-` is a SUBSTRING of the inject suite's `e1519probe-`, so this suite's sweep
# was reaching into another suite's live fixtures — and, worse, `probe-` is broad enough to
# match a real session. A family has to be specific, because it is the thing that says
# "this session is mine".
FAMILY='sendtest-|sendlog-test-'
tmux_guard_init "sendtest-$$-" "$FAMILY"
# Sweeps by this run's OWN PREFIX, and reaps the family's debris separately. The invariant
# the suite promises is "no session of THIS RUN survives" -- and a sweep keyed on the family
# pattern would also reap a CONCURRENT run's live fixtures, which is the same interference
# this guard exists to end. The debris reap is separate and safe: it only touches a family
# session whose owning pid is DEAD.
kill_fixtures(){
  tmux_guard_sweep
  tmux_guard_reap_stale
}
# THE COUNT, SCOPED TO THIS RUN. The old count was over EVERY test-shaped session on the
# machine, so a concurrent suite's live fixture made it non-zero and reddened this suite --
# the same class of defect as the table compare it sat next to. This counts THIS run's own
# sessions, which is the claim the label actually makes.
fixtures_alive(){ tmux list-sessions -F '#{session_name}' 2>/dev/null | grep -cE "^$PREFIX-"; }

mine(){ printf '%s-%s' "$PREFIX" "$1"; }
cleanup(){
  kill_fixtures
  # The guard self-test's stand-in is deliberately named OUTSIDE $TESTPAT, so the guard
  # treats it as somebody else's session. That makes reaping it here mandatory, not tidy:
  # one left behind would look like a real session appearing, to this suite and to the next
  # one. It is destroyed through the guard's stand-in path, which is the only way to kill a
  # name the guard does not own.
  tmux_guard_kill_stand_in "$CANARY"
  tmux_guard_kill_stand_in "${CANARY}-renamed"
  rm -rf "$TMP"
}
# EXIT alone does not survive a signal that kills the process outright (SIGKILL cannot be
# trapped, full stop -- no handler fixes that). INT and TERM are the ones a harness or a
# Ctrl-C actually sends, and relying on bash to chain an untrapped signal's default action
# into the EXIT trap is implementation behavior, not a guarantee. Trapping them explicitly,
# then exiting with the conventional 128+signal code, makes "the suite was asked to stop"
# reap fixtures the same way "the suite finished" does.
trap cleanup EXIT
trap 'cleanup; exit 130' INT
trap 'cleanup; exit 143' TERM

py(){ PYTHONPATH="$HERE/../server" python3 "$@"; }

# A target that writes its OWN transcript. This is the independent record: the file is
# written by the target's process from what it read on its stdin, not by the sender.
cat > "$TMP/reader.sh" <<'READER'
T="$1"
while IFS= read -r line; do
  printf 'arrived\t%s\t%s\n' "$(date +%s.%N)" "$line" >> "$T"
done
READER
# A target that is BUSY first -- and that EMITS while busy, so output-silence is genuinely
# unsatisfied during the turn. A silent sleep would make the boundary trivially true.
cat > "$TMP/busy.sh" <<'BUSY'
T="$1"; N="$2"
for i in $(seq 1 "$N"); do echo "working $i"; sleep 1; done
printf 'turn-ended\t%s\n' "$(date +%s.%N)" >> "$T"
while IFS= read -r line; do
  printf 'arrived\t%s\t%s\n' "$(date +%s.%N)" "$line" >> "$T"
done
BUSY

echo "1. a delivered send produces a ledger row AND the target's own transcript entry"
TR1="$TMP/t-idle.txt"; : > "$TR1"
tmux new-session -d -s "$(mine idle)" -c "$IN" "bash $TMP/reader.sh $TR1" 2>/dev/null
sleep 2   # let window_activity go stale so the boundary is genuinely reached
if ! tmux has-session -t "$(mine idle)" 2>/dev/null; then
  skipm "delivered send" "could not create our own target session"
else
  res=$(py - "$(mine idle)" "$IN" "$TR1" <<'D1'
import sys, os, json
sys.path.insert(0, os.environ["PYTHONPATH"])
import server_send as S, server_sendlog as SL
sess, root, tr = sys.argv[1], sys.argv[2], sys.argv[3]
r = S.send_text(sess, "LEDGER-PROOF-ALPHA", [root], repo=root, dry_run=False, timeout_s=25)
print(json.dumps({"delivered": r.delivered, "row_id": r.row_id, "reason": r.reason}))
D1
)
  deliv=$(echo "$res" | py -c 'import sys,json;print(json.load(sys.stdin)["delivered"])')
  rowid=$(echo "$res" | py -c 'import sys,json;print(json.load(sys.stdin)["row_id"])')
  is "the send reports delivered" "True" "$deliv"
  sleep 1
  # RECORD 1: the target's own transcript.
  grep -q "LEDGER-PROOF-ALPHA" "$TR1" && ok "RECORD 1 — the TARGET's own transcript has the text" \
    || bad "target transcript missing the text" "LEDGER-PROOF-ALPHA" "$(cat "$TR1" 2>&1)"
  # RECORD 2: the ledger, read back from the file by row id.
  led=$(py - "$IN" "$rowid" <<'D2'
import sys, os
sys.path.insert(0, os.environ["PYTHONPATH"])
import server_sendlog as SL
rows = [r for r in SL.read_rows(sys.argv[1]) if r.get("row_id") == sys.argv[2]]
r = rows[0]
print(f'{r["outcome"]} {r["content"]} {r["sender"]["pid"]} {r["session"]["session_id"]}')
D2
)
  read -r oc content spid sid <<<"$led"
  is "RECORD 2 — the ledger row settled 'delivered'" "delivered" "$oc"
  is "the ledger row carries the same content the target received" "LEDGER-PROOF-ALPHA" "$content"
  [[ -n "$sid" && "$sid" != "None" ]] && ok "the ledger row names a durable session_id ($sid)" \
    || bad "no session_id on the row" "a session id" "$sid"
  [[ "$spid" -gt 0 ]] && ok "the ledger row names the true sender pid ($spid)" \
    || bad "no sender pid" ">0" "$spid"
fi

echo
echo "2. a MID-TURN send lands after the turn, not during"
TR2="$TMP/t-busy.txt"; : > "$TR2"
tmux new-session -d -s "$(mine busy)" -c "$IN" "bash $TMP/busy.sh $TR2 6" 2>/dev/null
sleep 1   # the loop is now emitting once a second: output-silence is NOT satisfied
if ! tmux has-session -t "$(mine busy)" 2>/dev/null; then
  skipm "mid-turn send" "could not create our own busy session"
else
  pre=$(py - "$(mine busy)" <<'B0'
import sys, os
sys.path.insert(0, os.environ["PYTHONPATH"])
import server_send as S
b = S.boundary_state(sys.argv[1])
print(f"{b.at_boundary} {b.foreground}")
B0
)
  read -r atb fg <<<"$pre"
  is "the session reads as NOT at a boundary while mid-turn (foreground=$fg)" "False" "$atb"
  # Watch the target's RENDERED pane while the send waits. If the text were delivered
  # mid-turn the tty would echo it on screen, so its absence is target-side evidence.
  ( for _ in $(seq 1 10); do
      tmux capture-pane -p -t "$(mine busy)" 2>/dev/null | grep -q "MIDTURN-BETA" && echo LEAKED >> "$TMP/leak"
      sleep 0.5
    done ) &
  watcher=$!
  res2=$(py - "$(mine busy)" "$IN" <<'B1'
import sys, os, json
sys.path.insert(0, os.environ["PYTHONPATH"])
import server_send as S
r = S.send_text(sys.argv[1], "MIDTURN-BETA", [sys.argv[2]], repo=sys.argv[2],
                dry_run=False, timeout_s=25)
print(json.dumps({"delivered": r.delivered, "waited": r.waited_s}))
B1
)
  wait "$watcher" 2>/dev/null
  d2=$(echo "$res2" | py -c 'import sys,json;print(json.load(sys.stdin)["delivered"])')
  waited=$(echo "$res2" | py -c 'import sys,json;print(round(json.load(sys.stdin)["waited"],2))')
  is "the mid-turn send eventually delivered" "True" "$d2"
  [[ ! -f "$TMP/leak" ]] && ok "the text NEVER appeared in the target's pane while it was busy" \
    || bad "text leaked into the pane mid-turn" "no leak" "$(cat "$TMP/leak")"
  awk_ok=$(py - "$TR2" <<'B2'
import sys
end = None; arrived = None
for ln in open(sys.argv[1]):
    f = ln.rstrip("\n").split("\t")
    if f[0] == "turn-ended": end = float(f[1])
    if f[0] == "arrived" and "MIDTURN-BETA" in ln: arrived = float(f[1])
if end is None or arrived is None:
    print(f"MISSING end={end} arrived={arrived}")
else:
    print(f"OK {arrived - end:.3f}")
B2
)
  case "$awk_ok" in
    OK*) gap=$(echo "$awk_ok" | cut -d' ' -f2)
         ok "the target recorded the turn ending BEFORE the text arrived (gap ${gap}s)"
         py -c "import sys;sys.exit(0 if float('$gap')>0 else 1)" \
           && ok "the gap is positive — arrival is strictly after the turn ended" \
           || bad "arrival not after turn end" ">0" "$gap" ;;
    *)   bad "target transcript did not record both the turn end and the arrival" "both" "$awk_ok" ;;
  esac
  py -c "import sys;sys.exit(0 if float('$waited')>=4.0 else 1)" \
    && ok "the sender waited ${waited}s for the boundary rather than sending at once" \
    || bad "sender did not wait" ">=4s" "$waited"
fi

echo
echo "3. refusals — red then green"
red=$(py - "nope-$PREFIX-nonexistent" "$IN" <<'R1'
import sys, os
sys.path.insert(0, os.environ["PYTHONPATH"])
import server_send as S
try:
    S.send_text(sys.argv[1], "x", [sys.argv[2]], repo=sys.argv[2], dry_run=False)
    print("DELIVERED")
except S.TargetRefused as e:
    print("REFUSED_IDENTITY" if "durable identity" in str(e) else f"REFUSED_OTHER {e}")
R1
)
is "a target with no durable identity is refused, naming that reason" "REFUSED_IDENTITY" "$red"

# The dangerous case: a session that EXISTS but is outside every managed root. Raw send-keys
# reaches it (RED, proving the danger is real); the send refuses it (GREEN). Both targets are
# sessions this file created.
TR3="$TMP/t-unmanaged.txt"; : > "$TR3"
tmux new-session -d -s "$(mine unmanaged)" -c "$OUT" "bash $TMP/reader.sh $TR3" 2>/dev/null
sleep 1
if ! tmux has-session -t "$(mine unmanaged)" 2>/dev/null; then
  skipm "unmanaged refusal" "could not create our own out-of-root session"
else
  tmux send-keys -t "$(mine unmanaged)" -l -- "RAW-REACHES-IT" 2>/dev/null
  tmux send-keys -t "$(mine unmanaged)" Enter 2>/dev/null
  sleep 1
  grep -q "RAW-REACHES-IT" "$TR3" \
    && ok "RED — a raw send-keys DOES reach an out-of-root session, so the danger is real" \
    || bad "raw send-keys did not reach our own session; the red half is unproven" "arrival" "$(cat "$TR3")"
  green=$(py - "$(mine unmanaged)" "$IN" <<'R2'
import sys, os
sys.path.insert(0, os.environ["PYTHONPATH"])
import server_send as S
try:
    S.send_text(sys.argv[1], "GUARDED-GAMMA", [sys.argv[2]], repo=sys.argv[2], dry_run=False)
    print("DELIVERED")
except S.TargetRefused as e:
    print("REFUSED_UNMANAGED" if "not inside any managed root" in str(e) else f"OTHER {e}")
R2
)
  is "GREEN — the send refuses the same session because it is outside the managed roots" \
     "REFUSED_UNMANAGED" "$green"
  grep -q "GUARDED-GAMMA" "$TR3" \
    && bad "the refused text reached the session anyway" "no arrival" "$(cat "$TR3")" \
    || ok "nothing from the refused send reached the session"
fi

echo
echo "4. content is delivered LITERALLY — 'C-c' is three characters, not an interrupt"
TR4="$TMP/t-literal.txt"; : > "$TR4"
tmux new-session -d -s "$(mine literal)" -c "$IN" "bash $TMP/reader.sh $TR4" 2>/dev/null
sleep 2
if ! tmux has-session -t "$(mine literal)" 2>/dev/null; then
  skipm "literal delivery" "could not create our own session"
else
  py - "$(mine literal)" "$IN" <<'L1' >/dev/null
import sys, os
sys.path.insert(0, os.environ["PYTHONPATH"])
import server_send as S
S.send_text(sys.argv[1], "C-c and $(whoami) and -n DELTA", [sys.argv[2]],
            repo=sys.argv[2], dry_run=False, timeout_s=25)
L1
  sleep 1
  grep -q 'C-c and \$(whoami) and -n DELTA' "$TR4" \
    && ok "the payload arrived byte-for-byte, unexpanded and uninterpreted" \
    || bad "payload was altered in flight" 'C-c and $(whoami) and -n DELTA' "$(cat "$TR4")"
  tmux has-session -t "$(mine literal)" 2>/dev/null \
    && ok "the session survived — 'C-c' was not delivered as an interrupt" \
    || bad "the session died; C-c was interpreted as a key" "alive" "dead"
fi

echo
echo "5. dry run is the default, and it delivers nothing"
TR5="$TMP/t-idle.txt"
dry=$(py - "$(mine idle)" "$IN" <<'DR'
import sys, os
sys.path.insert(0, os.environ["PYTHONPATH"])
import server_send as S, server_sendlog as SL
r = S.send_text(sys.argv[1], "DRYRUN-EPSILON", [sys.argv[2]], repo=sys.argv[2])  # no dry_run=
row = [x for x in SL.read_rows(sys.argv[2]) if x.get("row_id") == r.row_id][0]
print(f"{r.delivered} {row['outcome']}")
DR
)
read -r ddel doc <<<"$dry"
is "send_text with no dry_run= argument does NOT deliver" "False" "$ddel"
is "and the row is settled 'refused' with the dry-run reason" "refused" "$doc"
grep -q "DRYRUN-EPSILON" "$TR5" 2>/dev/null \
  && bad "a dry run reached the session" "no arrival" "$(cat "$TR5")" \
  || ok "the dry-run text never reached the target"

echo
echo "7. the image half — the location is the interface, and retention is real"
printf '\x89PNG\r\n\x1a\nFAKEIMAGEBYTES' > "$TMP/pic.png"
img=$(py - "$(mine idle)" "$IN" "$TMP/pic.png" <<'IMG'
import sys, os, json, hashlib, pathlib
sys.path.insert(0, os.environ["PYTHONPATH"])
import server_send as S, server_sendlog as SL
sess, root, pic = sys.argv[1], sys.argv[2], sys.argv[3]
r = S.send_image(sess, pic, [root], repo=root, dry_run=False, timeout_s=25,
                 message="look at this:")
row = [x for x in SL.read_rows(root) if x.get("row_id") == r.row_id][0]
want = hashlib.sha256(open(pic, "rb").read()).hexdigest()
final = pathlib.Path(r.image_path)
print(json.dumps({
    "delivered": r.delivered,
    "in_outbox": str(SL.outbox_dir(root)) in str(final),
    "exists": final.is_file(),
    "digest_matches": row.get("image_sha256") == want,
    "kind": row.get("kind"),
    "content_is_none": row.get("content") is None,
    "path": str(final),
    "no_staging_left": not any(p.name.startswith(".staging-") for p in SL.outbox_dir(root).iterdir()),
}))
IMG
)
g(){ echo "$img" | py -c "import sys,json;print(json.load(sys.stdin)['$1'])"; }
is "the image send delivered" "True" "$(g delivered)"
is "the bytes landed in the outbox, not /tmp" "True" "$(g in_outbox)"
is "the file is there for the session to read" "True" "$(g exists)"
is "the ledger row records the image digest" "True" "$(g digest_matches)"
is "the row is kind=image with no inline content" "image" "$(g kind)"
is "and content is null — the bytes are never in the ledger" "True" "$(g content_is_none)"
is "no staging file is left behind" "True" "$(g no_staging_left)"
sleep 1
ipath=$(g path)
grep -q "$ipath" "$TMP/t-idle.txt" \
  && ok "the TARGET received the PATH, not the bytes" \
  || bad "target did not receive the image path" "$ipath" "$(tail -2 "$TMP/t-idle.txt")"
# Retention: real, not aspirational. Age the file past the window and prune.
pruned=$(py - "$IN" "$ipath" <<'PRUNE'
import sys, os, time, pathlib
sys.path.insert(0, os.environ["PYTHONPATH"])
import server_sendlog as SL
root, p = sys.argv[1], pathlib.Path(sys.argv[2])
old = time.time() - 40 * 86400
os.utime(p, (old, old))
before = p.is_file()
removed = SL.prune_outbox(7.0, repo=root)
print(f"{before} {p.is_file()} {len(removed)}")
PRUNE
)
read -r was_there still_there nremoved <<<"$pruned"
is "the aged image existed before pruning" "True" "$was_there"
is "prune_outbox actually deleted it — retention is enforced, not documented" "False" "$still_there"
[[ "$nremoved" -ge 1 ]] && ok "prune reported what it removed ($nremoved)" || bad "prune removed nothing" ">=1" "$nremoved"
survives=$(py - "$IN" <<'SURV'
import sys, os
sys.path.insert(0, os.environ["PYTHONPATH"])
import server_sendlog as SL
rows = [r for r in SL.read_rows(sys.argv[1]) if r.get("kind") == "image"]
print("YES" if rows and rows[-1].get("image_sha256") else "NO")
SURV
)
is "attribution outlives the bytes — the digest is still in the ledger" "YES" "$survives"

echo
echo "6. this suite left nothing of its own behind, and killed nothing that was not its own"
# Teardown runs BEFORE the check, so the check is about this run's state rather than about
# what cleanup will do in a moment.
kill_fixtures
sleep 0.5
left="$(fixtures_alive)"
# The count is over THIS RUN's own sessions, not over every test-shaped session on the
# machine: the old count was global, so a concurrent suite's live fixture made it non-zero
# and reddened this suite for a reason that had nothing to do with the code.
is "every session this suite created was reaped (none left)" "0" "$left"
# THE SCOPED GUARD, in the three forms it takes. All three are about this suite's own
# actions, and no stranger can move any of them.
is "no session of this suite survives" "" "$(tmux_guard_leftovers)"
is "every tmux session this suite killed was its own" "" "$(tmux_guard_refusals)"
is "this suite issues no raw tmux session-kill of its own" "" "$(tmux_guard_audit_source)"

echo
echo "8. the guard is SCOPED — a stranger's session is not this suite's failure, and ours still is"
# THE STAND-IN. A session OUTSIDE this suite's namespace, standing in for another agent's:
# it is in the machine's table, it is not ours, and the guard must not notice it. This is
# the exact case the OLD guard could not survive: the old guard compared the whole machine's
# table before and after, so this session appearing made the suite red for a reason that
# had nothing to do with the code under test.
GLOBAL_BEFORE="$(tmux list-sessions -F '#{session_id}|#{session_name}' 2>/dev/null | sort)"
tmux new-session -d -s "$CANARY" -c "$TMP" 2>/dev/null
sleep 0.5
if ! tmux has-session -t "$CANARY" 2>/dev/null; then
  skipm "guard self-test" "could not create the stand-in session"
else
  GLOBAL_AFTER="$(tmux list-sessions -F '#{session_id}|#{session_name}' 2>/dev/null | sort)"
  # RED-PROOF OF THE OLD FORM. The machine-global table really did move, so the old
  # assertion — "the real session table is byte-identical after teardown" — really would
  # have gone red here. The old form is not wrong about the table; it is wrong to ask it
  # a question about the table.
  if [[ "$GLOBAL_BEFORE" != "$GLOBAL_AFTER" ]]; then
    ok "the OLD machine-global compare would have gone RED here — the table moved under the suite"
  else
    bad "the old machine-global compare would have gone red" "a moved table" "the table did not move"
  fi
  # AND THE SCOPED VERDICTS STAY GREEN, which is the whole point of the fix.
  is "GREEN — a session outside this suite's namespace is not counted as ours" "" \
    "$(tmux_guard_leftovers | grep -xF "$CANARY")"
  is "GREEN — the scoped guard is clean with a stranger's session present" "" "$(tmux_guard_refusals)"

  # AND IT CAN STILL GO RED: a session of OUR OWN left behind is caught, and the catch is
  # the thing that makes the green above mean something.
  tmux new-session -d -s "$(mine leftover)" -c "$IN" 2>/dev/null
  sleep 0.4
  if [[ -n "$(tmux_guard_leftovers)" ]]; then
    ok "RED — a session of ours left behind IS caught"
  else
    bad "a session of ours left behind is caught" "a leftover" "none"
  fi
  tmux_guard_kill "$(mine leftover)"
  sleep 0.3
  is "GREEN again once our leftover is reaped — the guard is not stuck red" "" "$(tmux_guard_leftovers)"
  # AND THE GUARD REFUSES TO REACH OUTSIDE: a kill of a name that is not ours is refused
  # and remembered, rather than destroying somebody's session.
  tmux_guard_kill "$CANARY" >/dev/null 2>&1
  is "the guard REFUSES to kill a session that is not ours" "1" "$?"
  is "…and remembers the refusal" "$CANARY" "$(tmux_guard_refusals | tr -d '\n')"
  tmux has-session -t "$CANARY" 2>/dev/null
  is "…and the refused session is still there — the refusal really was a refusal" "0" "$?"
  # The stand-in is destroyed through the one path that may destroy a name the guard does
  # not own, and it is proved gone.
  tmux_guard_kill_stand_in "$CANARY"
  sleep 0.3
  tmux has-session -t "$CANARY" 2>/dev/null
  is "the stand-in this suite made is gone — this suite left nothing behind" "1" "$?"
fi

echo
printf 'pass=%d fail=%d skip=%d\n' "$pass" "$fail" "$skip"
[[ "$fail" -eq 0 ]] || exit 1
[[ "$pass" -gt 0 ]] || { echo "refusing to report green having asserted nothing" >&2; exit 2; }
