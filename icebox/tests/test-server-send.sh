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
#
# EVERY ASSERTION ABOUT TMUX IS SCOPED TO THE SESSIONS THIS SUITE CREATED. It used to
# snapshot the machine's WHOLE session table and compare the two snapshots for equality,
# which reports on the MACHINE rather than on this suite: the table is machine-global, so
# one session created by an unrelated agent between the two snapshots turned the suite
# red -- measured, this suite failed in a full run on exactly that assertion. The scoped
# form is in `_shared/tmux-scope.sh`: the sessions this suite created exist while it
# needs them, and none of them survives its teardown.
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

# THE FIXTURE IS A PRECONDITION, NOT A SKIP. A tmux session this suite could not create
# is a check that could not run, and the standard this repo holds is 0 pass, 1 fail, 2 the
# guard could not run -- and NEVER GREEN WHEN IT COULD NOT RUN. Measured, before this:
# the suite skipped the delivered send when its target session would not start, and then
# reported thirteen red assertions downstream, every one of them a consequence of the
# missing fixture rather than of the product. Exit 2 says what actually happened.
die2(){ printf 'test-server-send: %s — the guard could not run\n' "$1" >&2; exit 2; }

command -v tmux >/dev/null 2>&1 || { echo "tmux not on PATH — cannot test a send"; exit 2; }

# fixture-root.sh: refuse a fixture root that is, or is inside, a real checkout
. "$HERE/fixture-root.sh"
# shellcheck source=/dev/null
. "$HERE/tmux-scope.sh"
TMP="$(fixture_mktemp test-server-send test-server-send)" || exit $?
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
PREFIX="sendtest-$$"
# THE CANARY IS INSIDE THIS SUITE'S OWN NAMESPACE, and that is the change. The guard is
# scoped to the sessions this suite creates, so the canary that proves the guard can fail
# has to be one of those sessions -- a canary outside the namespace would be testing a
# guard this suite no longer has.
CANARY="${PREFIX}-canary"
IN="$TMP/managed"; OUT="$TMP/unmanaged"
mkdir -p "$IN" "$OUT"
git init -q -b main "$IN" >/dev/null 2>&1
# THIS SUITE'S OWN NAMESPACE, AND NOTHING ELSE. It used to be
# 'sendtest-|sendlog-test-|probe-', which reached into two OTHER suites' namespaces: a
# sweep on that pattern would have killed `sendlog-test-*` (test-server-sendlog.sh's) and
# `probe-*` -- which is a PREFIX OF `e1519probe-`, test-server-routes-inject.sh's. Two
# suites running at once, one sweeping the other's fixtures, is the same defect this file
# is being fixed for, in the other direction. A pattern that reaches no further than the
# suite's own namespace cannot do that, and `tmux_scope_owned_only` is the guard on it.
TESTPAT='sendtest-'
# THE NAMESPACE this suite's session names carry, and the part of a name before THIS
# run's pid — which is what says WHOSE session it is. $OWNPREFIX is how a teardown
# sweep tells this run's fixtures from another run of this same suite's.
NAMESPACE='sendtest-'
OWNPREFIX="${PREFIX%$$}"

# Sweeps by PATTERN, not by this run's own $PREFIX. The invariant the suite promises is
# "no session of mine survives this run" -- and a sweep keyed on $PREFIX (this run's own
# $$) can only ever reap the four names THIS run just made. Any fixture left behind by an
# earlier run that died abnormally (SIGKILL, a closed terminal, a harness timeout -- none of
# which run an EXIT trap) carries a DIFFERENT pid in its name and is permanently outside that
# sweep's reach: no future run, however clean, could ever remove it, and the count below
# would fail every run forever regardless of that run's own correctness. Measured: this is
# exactly the "actual: 3" failure -- three sessions named with pids belonging to no process
# that exists any more.
# The pattern is THIS SUITE'S OWN NAMESPACE and nothing wider, so the sweep cannot reach
# another agent's session -- and `tmux_scope_owned_only` below is the guard that proves it
# stayed that way, rather than a comment that would have allowed it to widen quietly.
# THE SWEEP REAPS WHAT THIS RUN OWNS, AND DEBRIS, AND NOTHING ELSE. A session whose
# owning run is STILL RUNNING belongs to another run of this same suite, and one run
# must never destroy another run's fixtures: measured, a suite that fails because a
# DIFFERENT run of the same suite was alive at the same time is a suite reporting on
# the machine rather than on the product.
kill_fixtures(){
  local n
  while IFS= read -r n; do
    [[ -n "$n" ]] || continue
    tmux_scope_reapable "$n" "$OWNPREFIX" "$$" || continue
    tmux kill-session -t "$n" 2>/dev/null
  done < <(tmux list-sessions -F '#{session_name}' 2>/dev/null | grep -E "$TESTPAT")
}
# THE COUNT IS SCOPED TO THIS SUITE'S OWN PREFIX, which is the whole point of it: a count of
# the machine's sessions is a count of every other agent's sessions too.
fixtures_alive(){ tmux_scope_count "$TESTPAT"; }

mine(){ printf '%s-%s' "$PREFIX" "$1"; }
cleanup(){
  kill_fixtures
  # The guard self-test's canary lives INSIDE this suite's own namespace, so the sweep
  # above reaps it. Reaping it again by name is belt and braces: one left behind would
  # fail the next run's own count, which is this suite's problem and nobody else's.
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
  die2 "could not create our own target session"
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
  die2 "could not create our own busy session"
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
  die2 "could not create our own out-of-root session"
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
  die2 "could not create our own session"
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
echo "6. every session THIS suite created is gone, and none of anybody else's was touched"
# Teardown runs BEFORE the count, so the count is about this run's state rather than about
# what cleanup will do in a moment.
#
# SCOPED. This used to compare the machine's WHOLE session table against a snapshot taken
# before the run — an assertion that reported on the MACHINE rather than on this suite,
# because the table is machine-global. Measured, in this exact file: a session belonging
# to a console harness running at the same time (`e1524-*`) read as a change to the
# user's table and failed this check. That is the right answer to the question as it was
# asked and the wrong diagnosis to act on — the table did change, and it was not this
# suite's doing. The question this suite can actually answer is the one below.
kill_fixtures
sleep 0.5
left="$(fixtures_alive)"
is "every fixture this suite created was reaped (none left)" "0" "$left"
is "the count of this suite's own surviving sessions is zero" "0" "$(tmux_scope_count "$TESTPAT")"
# AND THE SWEEP'S REACH IS PROVEN, not assumed: a pattern that reached past this suite's
# own namespace could kill ANOTHER AGENT'S session, and no assertion inside this suite
# could ever see that happen.
is "the teardown sweep reaches only this suite's own namespace" "True" \
  "$(tmux_scope_owned_only "$TESTPAT" "$NAMESPACE" && echo True || echo False)"

echo
echo "8. the guard itself goes RED — red-then-green, on the SCOPED guard"
# THE GUARD IS SCOPED TO THIS SUITE'S OWN SESSIONS, so the canary that proves it can fail
# has to be one of them: a canary outside the namespace would be testing a guard this
# suite no longer has. Three ways the scoped guard can fail, each shown RED and then GREEN.
tmux new-session -d -s "$CANARY" -c "$TMP" 2>/dev/null
sleep 0.5
if ! tmux has-session -t "$CANARY" 2>/dev/null; then
  die2 "could not create the guard self-test canary session"
else
  is "GREEN — the canary is one of this suite's own sessions, and it exists" "True" \
    "$(tmux_scope_alive "$CANARY" && echo True || echo False)"
  is "GREEN — and the count of this suite's own sessions is one while it is up" "1" \
    "$(tmux_scope_count "$TESTPAT")"

  # RED ON A MISSING FIXTURE. The check this suite's assertions make about a session it
  # created is "does it still exist" — so a fixture that is not there must fail it.
  tmux kill-session -t "$CANARY" 2>/dev/null; sleep 0.5
  [[ "$(tmux_scope_alive "$CANARY" && echo True || echo False)" == "False" ]] \
    && ok "RED on DISAPPEARANCE — a fixture of ours that is gone fails the existence check" \
    || bad "guard missed a missing fixture" "False" "True"

  # RED ON A SURVIVING FIXTURE. The check this suite's assertions make after teardown is
  # "no session of mine survives" — so a fixture left behind must fail it.
  tmux new-session -d -s "$CANARY" -c "$TMP" 2>/dev/null; sleep 0.5
  left_over="$(tmux_scope_count "$TESTPAT")"
  [[ "$left_over" != "0" ]] && ok "RED on a LEAK — a fixture of ours that survives fails the count" \
    || bad "guard missed a surviving fixture" "not 0" "0"
  kill_fixtures; sleep 0.5

  # RED ON A RENAME. A fixture that answers to a name this suite does not know is a
  # fixture this suite can no longer see, and that is a failure, not a detail.
  tmux new-session -d -s "$CANARY" -c "$TMP" 2>/dev/null; sleep 0.5
  tmux rename-session -t "$CANARY" "${CANARY}-renamed" 2>/dev/null; sleep 0.5
  [[ "$(tmux_scope_alive "$CANARY" && echo True || echo False)" == "False" ]] \
    && ok "RED on RENAME — the same session under a new name fails the existence check" \
    || bad "guard missed a rename" "False" "True"
  is "…and the new name is the one it answers to" "True" \
    "$(tmux_scope_alive "${CANARY}-renamed" && echo True || echo False)"
  tmux kill-session -t "${CANARY}-renamed" 2>/dev/null; sleep 0.5

  # RED ON A WIDENED SWEEP. The pattern is what decides whose sessions a teardown may
  # kill, so a pattern that reaches past this suite's namespace is a real defect, and the
  # guard on it has to be able to fail.
  [[ "$(tmux_scope_owned_only "sendtest-|probe-" "sendtest-" && echo True || echo False)" == "False" ]] \
    && ok "RED on a WIDENED SWEEP — a pattern reaching past this suite's own namespace is refused" \
    || bad "guard accepted a widened sweep" "False" "True"
  is "GREEN — the sweep pattern this suite actually uses is inside its own namespace" "True" \
    "$(tmux_scope_owned_only "$TESTPAT" "$NAMESPACE" && echo True || echo False)"

  is "GREEN again once the canary is gone — the guard is not stuck red" "0" "$(tmux_scope_count "$TESTPAT")"
fi

echo
printf 'pass=%d fail=%d skip=%d\n' "$pass" "$fail" "$skip"
[[ "$fail" -eq 0 ]] || exit 1
[[ "$pass" -gt 0 ]] || { echo "refusing to report green having asserted nothing" >&2; exit 2; }
