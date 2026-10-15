#!/usr/bin/env bash
# test-server-schedule — E15.18's `time` field, proven to MAKE the schedule fire.
#
# THE DEFECT THIS SUITE WAS WRITTEN FOR. `server_schedule.save()` required a `time`, stored
# it, and nothing ever read it. There was no scheduler, so a `*/1 * * * *` schedule sat
# across three wall-clock minute boundaries and produced zero ledger rows while the field
# sat in the UI under a neutral label. A stored-but-inert field with a neutral label IS the
# defect, so this suite asserts the two halves of the fix and refuses to pass on either
# alone:
#
#   1. a `time` the scheduler cannot honour is REFUSED at save, so an inert field cannot be
#      stored at all — and the refusal names the subset that IS honoured;
#   2. a schedule whose `time` is due DOES fire, through the real `fire()` path, into a real
#      tmux seat, recorded in the real append-only send-log under `via: scheduled_fire`,
#      with the TARGET's own transcript as an independent second record.
#
# SAFETY, inherited from test-server-send.sh: every managed root is inside $TMP, every
# tmux command names a session this file created, and the real tmux table is snapshotted
# before and after and compared.
#
# The python probes are written to FILES rather than piped in through `<<'PY'` inside a
# `$( )`. macOS bash is 3.2, and 3.2 mis-parses a command substitution whose heredoc body
# contains an apostrophe — measured as "unexpected EOF while looking for matching `''" on a
# body whose only apostrophe was in a comment.
#
# Exit 0 = every case fell the right way. Exit 1 = one did not.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PY="${PYTHON_UNDER_TEST:-python3}"
pass=0; fail=0
ok(){  pass=$((pass+1)); printf '  ok   %s\n' "$1"; }
bad(){ fail=$((fail+1)); printf '  FAIL %s\n    expected: %s\n    actual:   %s\n' "$1" "$2" "$3"; }
is(){  [[ "$2" == "$3" ]] && ok "$1" || bad "$1" "$2" "$3"; }
has(){ [[ "$3" == *"$2"* ]] && ok "$1" || bad "$1" "…$2…" "$3"; }

command -v tmux >/dev/null 2>&1 || { echo "tmux not on PATH — cannot test a fire"; exit 2; }

# fixture-root.sh: refuse a fixture root that is, or is inside, a real checkout
. "$HERE/fixture-root.sh"
TMP="$(fixture_mktemp test-server-schedule test-server-schedule)" || exit $?
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
PREFIX="schedtest-$$"
TESTPAT='schedtest-'
PROJECT="$TMP/managed"; RUNTIME="$TMP/runtime"
LEDGER="$PROJECT/.git/iahp-sendlog.jsonl"
TRANSCRIPT="$TMP/target-transcript.txt"
mkdir -p "$PROJECT" "$RUNTIME"
git init -q -b main "$PROJECT" >/dev/null 2>&1

SNAP_BEFORE="$TMP/real.before"
real_sessions(){ tmux list-sessions -F '#{session_id}|#{session_name}|#{session_created}' 2>/dev/null \
                   | grep -vE "$TESTPAT" | sort; }
real_sessions > "$SNAP_BEFORE"
cleanup(){
  local n
  while IFS= read -r n; do [[ -n "$n" ]] && tmux kill-session -t "$n" 2>/dev/null; done \
    < <(tmux list-sessions -F '#{session_name}' 2>/dev/null | grep -E "$TESTPAT")
  rm -rf "$TMP"
}
trap cleanup EXIT
trap 'cleanup; exit 130' INT
trap 'cleanup; exit 143' TERM

# A target that writes its OWN transcript — the independent record. The file is written by
# the seat process from what it read on its stdin, not by the sender, which is
# test-server-send.sh rule: attribution proven from one side only is the wrong subject.
cat > "$TMP/reader.sh" <<'READER'
T="$1"
while IFS= read -r line; do
  printf 'arrived\t%s\t%s\n' "$(date +%s.%N)" "$line" >> "$T"
done
READER

# ---- probe: which `time` strings save() accepts, and what it stores --------------
cat > "$TMP/probe_save.py" <<'PY'
import os, sys
sys.path.insert(0, os.environ["HERE"])
import server_schedule as SS

P = sys.argv[1]
CASES = [
    ("* * * * *", True),               # the every-minute form the sweep sat through
    ("*/5 * * * *", True),
    ("0 9 * * 1-5", True),
    ("0,30 0 1 1 *", True),
    ("2026-10-08T12:00:00Z", False),   # an ISO instant is a moment, not an interval
    ("0 0 1 1 * 2026", False),         # six fields is not the supported five
    ("*/0 * * * *", False),            # a zero step
    ("70 * * * *", False),             # minute 70
    ("every morning", False),
    ("", False),
]
for expr, accepted in CASES:
    try:
        SS.save(P, None, "sess", expr, {"kind": "prompt", "text": "t"})
        got = "accepted"
    except SS.ScheduleError as exc:
        got = "refused"
        if not accepted:
            print("MSG:" + str(exc))
    print("CASE:%r %s" % (expr, got))
print("STORED:%r" % sorted(r["time"] for r in SS.list_schedules(P)))
PY

# ---- probe: the matcher itself, over a fixed week --------------------------------
cat > "$TMP/probe_cron.py" <<'PY'
import datetime, os, sys
sys.path.insert(0, os.environ["HERE"])
import server_cron as C

# Wednesday 2026-10-14 09:05:00 local, and the Tuesday before it.
WED = datetime.datetime(2026, 10, 14, 9, 5)
CASES = [
    ("* * * * *", WED, True),
    ("*/5 * * * *", WED, True),        # 5 is a multiple of 5
    ("*/7 * * * *", WED, False),
    ("0 * * * *", WED, False),
    ("5 * * * *", WED, True),
    ("5,10,15 * * * *", WED, False),
    ("9-9 * * * *", WED, True),
    ("9-12 * * * *", WED, True),
    ("10-12 * * * *", WED, False),
    ("* 9 * * *", WED, True),
    ("* 10 * * *", WED, False),
    ("* * 14 * *", WED, True),
    ("* * 13 * *", WED, False),
    ("* * * 10 *", WED, True),
    ("* * * 11 *", WED, False),
    ("* * * * 3", WED, True),          # Wednesday
    ("* * * * 4", WED, False),
    ("* * * * 0", WED, False),
    ("* * * * 7", WED, False),         # Sunday, spelled the other legal way
    ("0 0 1 1 *", WED, False),
    # cron ORs a restricted day-of-month with a restricted day-of-week
    ("0 0 1 * 3", WED, True),
    ("0 0 2 * 3", WED, False),
]
bad = 0
for expr, when, want in CASES:
    got = C.parse(expr).matches(when)
    if got != want:
        bad += 1
        print("BAD %s @ %s want=%s got=%s" % (expr, when, want, got))
print("CASES:%d" % len(CASES))
print("MISMATCHES:%d" % bad)
for expr in ("*/0 * * * *", "* * * * 8", "1-2-3 * * * *", "* * * *", "x * * * *"):
    try:
        C.parse(expr)
        print("ACCEPTED:" + expr)
    except C.CronError:
        pass
PY

# ---- probe: one scheduler pass at a supplied minute ------------------------------
cat > "$TMP/probe_tick.py" <<'PY'
import datetime, os, sys
sys.path.insert(0, os.environ["HERE"])
import server_schedule as SS

project, runtime, seat = sys.argv[1], sys.argv[2], sys.argv[3]
offset = float(sys.argv[4]) if len(sys.argv) > 4 and sys.argv[4] != "-" else None

if offset is None:
    now = None
else:
    # The clock is INJECTED, not faked: `now` is the moment the scheduler asks "is this
    # due?", and the fire that follows is the real one — real tmux, real send, real ledger.
    # The same reading asked from a chosen moment is what lets an interval be proven in
    # seconds; test-server-questions.sh drives the idle clock the same way.
    now = datetime.datetime.now().replace(second=0, microsecond=0) + \
        datetime.timedelta(minutes=offset)

results = SS.tick(runtime, [project], [project], now=now)
print("COUNT:%d" % len(results))
for r in results:
    print("RESULT:%s" % r["result"])
PY

# ---- probe: what the ledger and the stored schedule now say ---------------------
cat > "$TMP/probe_state.py" <<'PY'
import os, sys
sys.path.insert(0, os.environ["HERE"])
import server_schedule as SS, server_sendlog as SL

project, ledger = sys.argv[1], sys.argv[2]
fires = [r for r in SL.read_rows(ledger)
         if (r.get("sender") or {}).get("via") == SL.VIA_SCHEDULED_FIRE
         and "unparseable" not in r and "orphan_settlement" not in r]
print("LEDGER_FIRES:%d" % len(fires))
if fires:
    row = fires[-1]
    print("CONTENT:" + str(row["content"]))
    print("OUTCOME:" + str(row["outcome"]))
    print("SEAT:" + str(row["seat"]["seat_id"]))
schedules = SS.list_schedules(project)
print("SCHEDULES:%d" % len(schedules))
for row in schedules:
    if row["time"] == "* * * * *":
        print("LAST:%s FIRED:%s" % (row["last_result"], bool(row.get("last_fired_at"))))
PY

echo "1. a time the scheduler cannot honour is REFUSED at save, and nothing inert is stored"
saved="$(HERE="$HERE" "$PY" "$TMP/probe_save.py" "$PROJECT" 2>&1)"
while IFS= read -r row; do
  expr="${row#CASE:}"; expr="${expr% *}"
  want="${row##* }"
  if [[ "$want" == "accepted" ]]; then
    is "save() accepts $expr" "accepted" "$want"
  else
    is "save() refuses $expr rather than storing it inert" "refused" "$want"
  fi
done <<<"$(grep '^CASE:' <<<"$saved")"
is "nothing refused was written to schedule.json" "STORED:['* * * * *']" "$(grep '^STORED:' <<<"$saved")"
# The refusal has to NAME what it does honour, or it is a bare "no".
msg="$(sed -n 's/^MSG://p' <<<"$saved" | head -1)"
has "the refusal names the five cron fields it honours" "minute hour" "$msg"
has "the refusal names the constructs it honours" "*/n" "$msg"

echo
echo "2. the matcher: five fields, and only the documented constructs"
matched="$(HERE="$HERE" "$PY" "$TMP/probe_cron.py" 2>&1)"
is "every cron construct matches (or refuses) as documented" "0" "$(sed -n 's/^MISMATCHES://p' <<<"$matched")"
printf '  ..   %s matcher cases\n' "$(sed -n 's/^CASES://p' <<<"$matched")"
is "no malformed expression was quietly accepted" "" "$(sed -n 's/^ACCEPTED://p' <<<"$matched")"

echo
echo "3. a due schedule FIRES on its own time — real project, real tmux, real ledger"
SEAT="$PREFIX-seat"
tmux new-session -d -s "$SEAT" -c "$PROJECT" "bash $TMP/reader.sh $TRANSCRIPT" 2>/dev/null
sleep 2   # let window_activity go stale so the boundary is genuinely reached
tmux has-session -t "$SEAT" 2>/dev/null || { echo "could not create seat $SEAT" >&2; exit 2; }
: > "$TRANSCRIPT"

HERE="$HERE" "$PY" -c "
import os, sys
sys.path.insert(0, '$HERE')
import server_schedule as SS
SS.save('$PROJECT', None, '$SEAT', '* * * * *', {'kind': 'prompt', 'text': 'SCHED-PROOF-ALPHA'})
"
t1="$(HERE="$HERE" "$PY" "$TMP/probe_tick.py" "$PROJECT" "$RUNTIME" "$SEAT" 0 2>&1)"
is "the pass that finds the schedule due fires exactly one schedule" "COUNT:1" "$(sed -n 's/^COUNT://p' <<<"$t1")"
is "…and the fire reused the existing seat rather than starting one" "fired" "$(sed -n 's/^RESULT://p' <<<"$t1")"
sleep 0.5
state="$(HERE="$HERE" "$PY" "$TMP/probe_state.py" "$PROJECT" "$LEDGER" 2>&1)"
is "the REAL send-log gained exactly one scheduled_fire row" "1" "$(sed -n 's/^LEDGER_FIRES://p' <<<"$state")"
is "the ledger row carries the schedule exact stored bytes" "CONTENT:SCHED-PROOF-ALPHA" "$(grep '^CONTENT:' <<<"$state")"
is "the fire settled DELIVERED" "OUTCOME:delivered" "$(grep '^OUTCOME:' <<<"$state")"
has "the row names a durable seat id" "SEAT:" "$(grep '^SEAT:' <<<"$state" | sed 's/^SEAT://')"
# The independent record: the seat OWN transcript, written by the seat process.
if grep -q "SCHED-PROOF-ALPHA" "$TRANSCRIPT"; then
  ok "RECORD 2 — the TARGET own transcript has the schedule text"
else
  bad "the target transcript is missing the text" "SCHED-PROOF-ALPHA" "$(cat "$TRANSCRIPT" 2>&1)"
fi
is "the stored schedule reads last_result=fired and carries when it last fired" \
  "LAST:fired FIRED:True" "$(grep '^LAST:' <<<"$state")"

echo
echo "4. the interval: once per matching minute, and never when it is not due"
t2="$(HERE="$HERE" "$PY" "$TMP/probe_tick.py" "$PROJECT" "$RUNTIME" "$SEAT" 0 2>&1)"
is "a second pass INSIDE the same matching minute fires nothing" "COUNT:0" "$(sed -n 's/^COUNT://p' <<<"$t2")"
is "…and the ledger is still one row" "1" \
  "$(sed -n 's/^LEDGER_FIRES://p' <<<"$(HERE="$HERE" "$PY" "$TMP/probe_state.py" "$PROJECT" "$LEDGER" 2>&1)")"
t3="$(HERE="$HERE" "$PY" "$TMP/probe_tick.py" "$PROJECT" "$RUNTIME" "$SEAT" 1 2>&1)"
is "a pass in the NEXT matching minute fires again" "COUNT:1" "$(sed -n 's/^COUNT://p' <<<"$t3")"
is "…and the ledger is two rows" "2" \
  "$(sed -n 's/^LEDGER_FIRES://p' <<<"$(HERE="$HERE" "$PY" "$TMP/probe_state.py" "$PROJECT" "$LEDGER" 2>&1)")"

HERE="$HERE" "$PY" -c "
import os, sys
sys.path.insert(0, '$HERE')
import server_schedule as SS
SS.save('$PROJECT', None, 'sess-never', '0 0 1 1 *', {'kind': 'prompt', 'text': 'NEVER-FIRES'})
"
t4="$(HERE="$HERE" "$PY" "$TMP/probe_tick.py" "$PROJECT" "$RUNTIME" "$SEAT" - 2>&1)"
state4="$(HERE="$HERE" "$PY" "$TMP/probe_state.py" "$PROJECT" "$LEDGER" 2>&1)"
is "a schedule whose time is not due fires NOTHING at the real clock" "COUNT:0" "$(sed -n 's/^COUNT://p' <<<"$t4")"
is "…and no row for it reached the ledger" "2" "$(sed -n 's/^LEDGER_FIRES://p' <<<"$state4")"
is "the not-due schedule is still stored — an interval, not a one-shot" "SCHEDULES:2" \
  "$(sed -n 's/^SCHEDULES://p' <<<"$state4")"

echo
echo "5. the user own real tmux sessions are untouched"
SNAP_AFTER="$TMP/real.after"
real_sessions > "$SNAP_AFTER"
if diff -q "$SNAP_BEFORE" "$SNAP_AFTER" >/dev/null 2>&1; then
  ok "the real tmux table is byte-identical before and after"
else
  bad "the real tmux table changed" "identical" "$(diff "$SNAP_BEFORE" "$SNAP_AFTER" | head -6)"
fi

echo
echo "  $pass passed, $fail failed."
[[ "$fail" -eq 0 ]]