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
# The real sessions are snapshotted before and after and compared, as E15.4's suite does.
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
TMP="$(fixture_mktemp test-server-send test-server-send)" || exit $?
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
PREFIX="sendtest-$$"
CANARY="guardcanary-$$"
IN="$TMP/managed"; OUT="$TMP/unmanaged"
mkdir -p "$IN" "$OUT"
git init -q -b main "$IN" >/dev/null 2>&1
SNAP_BEFORE="$TMP/real.before"; SNAP_AFTER="$TMP/real.after"
# Exclude EVERY test-shaped session from both snapshots, not just this run's. An earlier or
# overlapping run of this suite leaves sessions that are mine but not the user's, and if one
# exists when the "before" is taken and is gone by the "after", the comparison reports a
# change in the real table that did not happen. Measured: that false failure appeared once
# the suite was run back to back. Both sides are filtered identically so the assertion is
# about real sessions only, and is order-independent.
TESTPAT='sendtest-|sendlog-test-|probe-'
real_sessions(){ tmux list-sessions -F '#{session_id}|#{session_name}|#{session_created}' 2>/dev/null \
                   | grep -vE "$TESTPAT" | sort; }
real_sessions > "$SNAP_BEFORE"

# Compare the real table against a snapshot. Name-exact and line-exact on purpose: an
# APPEARANCE, a DISAPPEARANCE and a RENAME must each show up. Deliberately NOT a count --
# 17 before and 17 after would pass while one real session had been killed and a fixture left
# in its place, which is the failure this guard exists to catch.
compare_real(){
  # Explicit template for the same reason as fixture_mktemp: a bare `mktemp` inherits
  # $TMPDIR, so this snapshot file could land in a real checkout.
  local b="$1" a rc; a="$(mktemp "${TMPDIR:-$TMP}/sessionsnap.XXXXXX")"
  real_sessions > "$a"
  if diff -q "$b" "$a" >/dev/null 2>&1; then printf 'OK\n'; else diff "$b" "$a" | head -8; fi
  rm -f "$a"
}
# Sweeps by PATTERN, not by this run's own $PREFIX. The invariant the suite promises is
# "no test-shaped session survives this run" -- and a sweep keyed on $PREFIX (this run's own
# $$) can only ever reap the four names THIS run just made. Any fixture left behind by an
# earlier run that died abnormally (SIGKILL, a closed terminal, a harness timeout -- none of
# which run an EXIT trap) carries a DIFFERENT pid in its name and is permanently outside that
# sweep's reach: no future run, however clean, could ever remove it, and the global
# fixtures_alive() count below would fail every run forever regardless of that run's own
# correctness. Measured: this is exactly the "actual: 3" failure -- three sessions named with
# pids belonging to no process that exists any more.
# This is safe to broaden to "every name matching $TESTPAT" rather than "every name I made"
# because membership in $TESTPAT *is* the proof of being a fixture: it is the same pattern
# real_sessions() uses to say "not one of the user's", verified against the live table at
# the top of this file, and the guard self-test below (§8) deliberately keeps its canaries
# OUTSIDE this pattern so this sweep can never reach them.
kill_fixtures(){
  local n
  while IFS= read -r n; do
    [[ -n "$n" ]] && tmux kill-session -t "$n" 2>/dev/null
  done < <(tmux list-sessions -F '#{session_name}' 2>/dev/null | grep -E "$TESTPAT")
}
fixtures_alive(){ tmux list-sessions -F '#{session_name}' 2>/dev/null | grep -cE "$TESTPAT"; }

mine(){ printf '%s-%s' "$PREFIX" "$1"; }
cleanup(){
  kill_fixtures
  # The guard self-test's canaries are deliberately named OUTSIDE $TESTPAT so the guard
  # treats them as real sessions. That makes reaping them here mandatory, not tidy: one left
  # behind would look like a real session appearing, to this suite and to the next one.
  for c in "$CANARY" "${CANARY}-renamed"; do
    tmux has-session -t "$c" 2>/dev/null && tmux kill-session -t "$c" 2>/dev/null
  done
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

py(){ PYTHONPATH="$HERE" python3 "$@"; }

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
echo "6. the user's real sessions are untouched"
# Teardown runs BEFORE the comparison, so the two tables are comparable at the moment they
# are compared rather than one of them carrying live fixtures. The $TESTPAT filter stays as
# well, because a PREVIOUS run's residue would otherwise appear on one side only -- measured:
# that produced a false red when the suite was run twice in a row.
kill_fixtures
sleep 0.5
left="$(fixtures_alive)"
# This assertion is why filtering is safe. Excluding $TESTPAT from the comparison would
# otherwise HIDE a fixture this suite failed to reap; here a leak is its own failure.
#
# A SESSION FROM ANOTHER HARNESS reads as a change to the user's table and fails this check —
# measured, with an `e1524-*` session belonging to a console harness running at the same time.
# That is the right answer for the question being asked (the table did change under it) and
# the wrong diagnosis to act on, so: run this suite serially with anything that creates
# sessions. The suite runner already does; a hand-run harness alongside it does not.
is "every fixture this suite created was reaped (none left)" "0" "$left"
cmp6="$(compare_real "$SNAP_BEFORE")"
is "the real session table is byte-identical after teardown" "OK" "$cmp6"
[[ "$cmp6" == "OK" ]] && ok "all $(wc -l < "$SNAP_BEFORE" | tr -d ' ') real sessions present, unrenamed, unkilled"

echo
echo "8. the guard itself goes RED when a real session changes — red-then-green"
# The canary is named outside $TESTPAT, so this suite's own guard treats it as one of the
# user's sessions. That is the point: it lets the guard be tested without touching a real one.
tmux new-session -d -s "$CANARY" -c "$TMP" 2>/dev/null
sleep 0.5
if ! tmux has-session -t "$CANARY" 2>/dev/null; then
  skipm "guard self-test" "could not create the canary session"
else
  CB="$TMP/canary.before"; real_sessions > "$CB"
  grep -q "$CANARY" "$CB" && ok "the canary is treated as a REAL session by the guard" \
    || bad "canary was filtered out; the self-test would be vacuous" "present" "absent"
  is "GREEN — with nothing changed, the guard passes" "OK" "$(compare_real "$CB")"

  tmux kill-session -t "$CANARY" 2>/dev/null; sleep 0.5
  killed="$(compare_real "$CB")"
  [[ "$killed" != "OK" ]] && ok "RED on DISAPPEARANCE — a killed session is detected" \
    || bad "guard missed a killed session" "a diff" "OK"

  tmux new-session -d -s "$CANARY" -c "$TMP" 2>/dev/null; sleep 0.5
  CB2="$TMP/canary.before2"; real_sessions > "$CB2"
  tmux rename-session -t "$CANARY" "${CANARY}-renamed" 2>/dev/null; sleep 0.5
  renamed="$(compare_real "$CB2")"
  [[ "$renamed" != "OK" ]] && ok "RED on RENAME — the same session under a new name is detected" \
    || bad "guard missed a rename" "a diff" "OK"
  tmux kill-session -t "${CANARY}-renamed" 2>/dev/null; sleep 0.5

  CB3="$TMP/canary.before3"; real_sessions > "$CB3"
  tmux new-session -d -s "$CANARY" -c "$TMP" 2>/dev/null; sleep 0.5
  appeared="$(compare_real "$CB3")"
  [[ "$appeared" != "OK" ]] && ok "RED on APPEARANCE — a new session is detected" \
    || bad "guard missed a new session" "a diff" "OK"
  tmux kill-session -t "$CANARY" 2>/dev/null; sleep 0.5

  is "GREEN again once the canary is gone — the guard is not stuck red" "OK" "$(compare_real "$SNAP_BEFORE")"
fi

echo
printf 'pass=%d fail=%d skip=%d\n' "$pass" "$fail" "$skip"
[[ "$fail" -eq 0 ]] || exit 1
[[ "$pass" -gt 0 ]] || { echo "refusing to report green having asserted nothing" >&2; exit 2; }
