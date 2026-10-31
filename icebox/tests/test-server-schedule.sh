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
#      tmux session, recorded in the real append-only send-log under `via: scheduled_fire`,
#      with the TARGET's own transcript as an independent second record.
#
# SAFETY, inherited from test-server-send.sh: every managed root is inside $TMP, and every
# tmux command names a session this file created.
#
# EVERY ASSERTION ABOUT TMUX IS SCOPED TO THE SESSIONS THIS SUITE CREATED. It used to
# snapshot the machine's WHOLE session table and compare the two snapshots for equality,
# which reports on the MACHINE rather than on this suite: the table is machine-global, so
# one session created by an unrelated agent between the two snapshots turned the suite
# red. The scoped form is in `_shared/tmux-scope.sh`.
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
# shellcheck source=/dev/null
. "$HERE/tmux-scope.sh"
TMP="$(fixture_mktemp test-server-schedule test-server-schedule)" || exit $?
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
PREFIX="schedtest-$$"
TESTPAT='schedtest-'
# THE NAMESPACE this suite's session names carry, and the part of a name before THIS
# run's pid — which is what says WHOSE session it is. $OWNPREFIX is how a teardown
# sweep tells this run's fixtures from another run of this same suite's.
NAMESPACE='schedtest-'
OWNPREFIX="${PREFIX%$$}"

PROJECT="$TMP/managed"; RUNTIME="$TMP/runtime"
LEDGER="$PROJECT/.git/iahp-sendlog.jsonl"
TRANSCRIPT="$TMP/target-transcript.txt"
mkdir -p "$PROJECT" "$RUNTIME"
git init -q -b main "$PROJECT" >/dev/null 2>&1

# THE SWEEP REAPS WHAT THIS RUN OWNS, AND DEBRIS, AND NOTHING ELSE. A session whose
# owning run is STILL RUNNING belongs to another run of this same suite, and one run
# must never destroy another run's fixtures.
kill_fixtures(){
  local n
  while IFS= read -r n; do
    [[ -n "$n" ]] || continue
    tmux_scope_reapable "$n" "$OWNPREFIX" "$$" || continue
    tmux kill-session -t "$n" 2>/dev/null
  done < <(tmux list-sessions -F '#{session_name}' 2>/dev/null | grep -E "$TESTPAT")
}
cleanup(){ kill_fixtures; rm -rf "$TMP"; }
trap cleanup EXIT
trap 'cleanup; exit 130' INT
trap 'cleanup; exit 143' TERM

# A target that writes its OWN transcript — the independent record. The file is written by
# the session process from what it read on its stdin, not by the sender, which is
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
RUNTIME = sys.argv[2]
CASES = [
    ("* * * * *", True),               # the every-minute form the sweep sat through
    ("*/5 * * * *", True),
    ("0 9 * * 1-5", True),
    ("0,30 0 1 1 *", True),
    ("0 0 29 2 *", True),              # a leap day CAN occur — see the probe_cron table
    ("0 0 31 * *", True),              # …and a 31st is fine in the months that have one
    ("2026-10-08T12:00:00Z", False),    # an ISO instant is a moment, not an interval
    ("0 0 1 1 * 2026", False),         # six fields is not the supported five
    ("*/0 * * * *", False),            # a zero step
    ("70 * * * *", False),             # minute 70
    ("0 0 30 2 *", False),             # T-SWEEP-16: a day-of-month the month never has
    ("0 0 31 2 *", False),
    ("0 0 31 4 *", False),
    ("every morning", False),
    ("", False),
]
for expr, accepted in CASES:
    try:
        SS.save(RUNTIME, P, None, "sess", expr, {"kind": "prompt", "text": "t"})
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

# Wednesday 2026-10-14 09:05 local, and the same Wednesday at midnight. Two reference
# moments, because the day-of-month/day-of-week OR rule can only be read at a minute the
# expression actually names.
WED = datetime.datetime(2026, 10, 14, 9, 5)
MID = datetime.datetime(2026, 10, 14, 0, 0)
CASES = [
    ("* * * * *", WED, True),
    ("*/5 * * * *", WED, True),        # 5 is a multiple of 5
    ("*/7 * * * *", WED, False),
    ("0 * * * *", WED, False),
    ("5 * * * *", WED, True),
    ("5,10,15 * * * *", WED, True),    # 5 is one of the listed minutes
    ("6,10,15 * * * *", WED, False),
    ("5-5 * * * *", WED, True),        # a one-value range
    ("5-8 * * * *", WED, True),
    ("6-8 * * * *", WED, False),
    ("5-9/2 * * * *", WED, True),      # 5, 7, 9
    ("6-9/2 * * * *", WED, False),     # 6, 8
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
    ("0 0 14 10 *", MID, True),        # every field agreeing — the AND case
    ("0 0 15 10 *", MID, False),
    # crontab(5): when BOTH day fields are restricted the day matches if EITHER does, so
    # these fire on the named day AND on every named weekday — 2026-10-14 IS a Wednesday.
    ("0 0 14 * 3", MID, True),        # both match
    ("0 0 15 * 3", MID, True),        # only the weekday matches
    ("0 0 16 * 3", MID, True),        # only the weekday matches
    ("0 0 14 * 4", MID, True),        # only the day-of-month matches
    ("0 0 16 * 4", MID, False),       # neither matches
    ("0 0 2 * 3", MID, True),         # only the weekday matches
    ("0 0 2 * 4", MID, False),        # neither matches
    ("0 0 1 1 *", MID, False),         # 1 January only, and it is not January
]
bad = 0
for expr, when, want in CASES:
    got = C.parse(expr).matches(when)
    if got != want:
        bad += 1
        print("BAD %s @ %s want=%s got=%s" % (expr, when, want, got))
print("CASES:%d" % len(CASES))
print("MISMATCHES:%d" % bad)
for expr in ("*/0 * * * *", "* * * * 8", "1-2-3 * * * *", "* * * *", "x * * * *",
             "5/2 * * * *", "1 2 3 4 5 6"):
    try:
        C.parse(expr)
        print("ACCEPTED:" + expr)
    except C.CronError:
        pass
# …and the two that MUST be accepted, so the step guard is not a blanket refusal:
# a step on `*` and a step on a RANGE are both supported forms.
for expr in ("*/5 * * * *", "5-59/2 * * * *", "0-59/2 * * * *"):
    try:
        C.parse(expr)
    except C.CronError as exc:
        print("REFUSED:" + expr)
# T-SWEEP-16: A DATE THAT CANNOT OCCUR IS REFUSED, and the refusal NAMES IT. Field ranges
# are not the only way an expression can be unrunnable — `30` is a legal day-of-month and
# February has no 30th — so a schedule whose date never occurs was accepted, stored, and
# sat at last_result: never forever. The reason is emitted on its own line below the
# expression, because "the message names the month" is the claim worth making: a bare
# "invalid" would be a refusal whose cause the operator cannot act on.
for expr in ("0 0 30 2 *", "0 0 31 2 *", "0 0 31 4 *", "0 0 30-31 2 *"):
    try:
        C.parse(expr)
        print("REACHABLE:" + expr)
    except C.CronError as exc:
        print("WHY:" + expr)
        print("SAYS:" + str(exc))
# …and the near-misses that CAN fire, which a blanket "day-of-month must be <= 28" rule
# would refuse. crontab(5)'s day-of-month/day-of-week OR is what makes several of them
# reachable, so this half is the control for the refusal above, not an extra case.
import calendar
for expr in ("0 0 31 * *", "0 0 29 2 *", "0 0 29-31 2 *", "0 0 30,31 4 *",
            "0 0 31 2 3", "0 0 31 2,4 5", "0 0 */2 2 *", "0 0 30-31 2,4 *"):
    try:
        c = C.parse(expr)
        # …and a reachable expression really does match SOMEWHERE across nine years, which
        # is the property the refusal above is standing in for. Nine covers a leap year,
        # which is the only thing that makes `0 0 29 2 *` reachable at all.
        hit = any(c.matches(datetime.datetime(y, m, d, 0, 0))
                  for y in range(2024, 2033)
                  for m in range(1, 13)
                  for d in range(1, calendar.monthrange(y, m)[1] + 1))
        if not hit:
            print("NEVER_MATCHES:" + expr)
    except C.CronError as exc:
        print("REFUSED:" + expr)
PY

# ---- probe: one scheduler pass at a supplied minute ------------------------------
cat > "$TMP/probe_tick.py" <<'PY'
import datetime, os, sys
sys.path.insert(0, os.environ["HERE"])
import server_schedule as SS

project, runtime, session = sys.argv[1], sys.argv[2], sys.argv[3]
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

project, ledger_repo, session = sys.argv[1], sys.argv[2], sys.argv[3]
fires = [r for r in SL.read_rows(ledger_repo)
         if (r.get("sender") or {}).get("via") == SL.VIA_SCHEDULED_FIRE
         and "unparseable" not in r and "orphan_settlement" not in r]
print("LEDGER_FIRES:%d" % len(fires))
if fires:
    row = fires[-1]
    print("CONTENT:" + str(row["content"]))
    print("OUTCOME:" + str(row["outcome"]))
    # A session id is 16 hex characters by construction (server_sendlog.session_id_of), so the
    # shape is the assertion — a non-empty string would pass on a placeholder.
    sid = str(row["session"]["session_id"])
    print("SEAT_OK:%s" % (len(sid) == 16 and all(c in "0123456789abcdef" for c in sid)))
schedules = SS.list_schedules(project)
print("SCHEDULES:%d" % len(schedules))
print("NEVER_DUE_STORED:%d"
      % sum(1 for r in schedules if r["time"] == "0 0 1 1 *"))
for row in schedules:
    if row["tmux"] == session:
        print("LAST:%s FIRED:%s" % (row["last_result"], bool(row.get("last_fired_at"))))
PY

echo "1. a time the scheduler cannot honour is REFUSED at save, and nothing inert is stored"
saved="$(HERE="$HERE" "$PY" "$TMP/probe_save.py" "$PROJECT" "$RUNTIME" 2>&1)"
while IFS= read -r row; do
  expr="${row#CASE:}"; expr="${expr% *}"
  want="${row##* }"
  if [[ "$want" == "accepted" ]]; then
    is "save() accepts $expr" "accepted" "$want"
  else
    is "save() refuses $expr rather than storing it inert" "refused" "$want"
  fi
done <<<"$(grep '^CASE:' <<<"$saved")"
is "nothing refused was written to schedule.json" \
  "['* * * * *', '*/5 * * * *', '0 0 29 2 *', '0 0 31 * *', '0 9 * * 1-5', '0,30 0 1 1 *']" \
  "$(sed -n 's/^STORED://p' <<<"$saved")"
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
is "…and no supported step form was refused along with them" "" \
  "$(sed -n 's/^REFUSED://p' <<<"$matched")"

echo
echo "3. a date that cannot occur is refused by name — and a date that CAN is not"
is "no impossible date was accepted as a runnable schedule" "" \
  "$(sed -n 's/^REACHABLE://p' <<<"$matched")"
is "…and every near-miss that can fire still parses" "" \
  "$(sed -n 's/^REFUSED://p' <<<"$matched")$(sed -n 's/^NEVER_MATCHES://p' <<<"$matched")"
# The refusal must NAME the date it is refusing, or it is a "no" the operator cannot act
# on. One lookup per expression, so each message is matched against its own expression
# rather than against the blob — a message that named the wrong month would otherwise pass.
says_for(){ awk -v e="WHY:$1" '$0==e{getline; sub(/^SAYS:/, ""); print; exit}' <<<"$matched"; }
has "a February-30 refusal says February has no 30th" "February" "$(says_for '0 0 30 2 *')"
has "…and names the 30th" "30th" "$(says_for '0 0 30 2 *')"
has "a February-31 refusal says February has no 31st" "February" "$(says_for '0 0 31 2 *')"
has "…and names the 31st" "31st" "$(says_for '0 0 31 2 *')"
has "an April-31 refusal says APRIL has no 31st, not February" "April" "$(says_for '0 0 31 4 *')"
has "…and it says the expression can never fire" "can never fire" "$(says_for '0 0 31 4 *')"

echo
echo "4. a due schedule FIRES on its own time — real project, real tmux, real ledger"
SESSION="$PREFIX-session"
tmux new-session -d -s "$SESSION" -c "$PROJECT" "bash $TMP/reader.sh $TRANSCRIPT" 2>/dev/null
sleep 2   # let window_activity go stale so the boundary is genuinely reached
tmux has-session -t "$SESSION" 2>/dev/null || { echo "could not create session $SESSION" >&2; exit 2; }
: > "$TRANSCRIPT"

HERE="$HERE" "$PY" -c "
import os, sys
sys.path.insert(0, '$HERE')
import server_schedule as SS
SS.save('$RUNTIME', '$PROJECT', None, '$SESSION', '* * * * *', {'kind': 'prompt', 'text': 'SCHED-PROOF-ALPHA'})
"
t1="$(HERE="$HERE" "$PY" "$TMP/probe_tick.py" "$PROJECT" "$RUNTIME" "$SESSION" 0 2>&1)"
is "the pass that finds the schedule due fires exactly one schedule" "1" "$(sed -n 's/^COUNT://p' <<<"$t1")"
is "…and the fire reused the existing session rather than starting one" "fired" "$(sed -n 's/^RESULT://p' <<<"$t1")"
sleep 0.5
state="$(HERE="$HERE" "$PY" "$TMP/probe_state.py" "$PROJECT" "$PROJECT" "$SESSION" 2>&1)"
is "the REAL send-log gained exactly one scheduled_fire row" "1" "$(sed -n 's/^LEDGER_FIRES://p' <<<"$state")"
is "the ledger row carries the schedule exact stored bytes" "SCHED-PROOF-ALPHA" "$(sed -n 's/^CONTENT://p' <<<"$state")"
is "the fire settled DELIVERED" "delivered" "$(sed -n 's/^OUTCOME://p' <<<"$state")"
is "the row names a durable 16-hex session id" "True" "$(sed -n 's/^SEAT_OK://p' <<<"$state")"
# The independent record: the session OWN transcript, written by the session process.
if grep -q "SCHED-PROOF-ALPHA" "$TRANSCRIPT"; then
  ok "RECORD 2 — the TARGET own transcript has the schedule text"
else
  bad "the target transcript is missing the text" "SCHED-PROOF-ALPHA" "$(cat "$TRANSCRIPT" 2>&1)"
fi
is "the stored schedule reads last_result=fired and carries when it last fired" \
  "LAST:fired FIRED:True" "$(grep '^LAST:' <<<"$state")"

echo
# ---- probe: which projects the background pass actually looks at -----------------
cat > "$TMP/probe_discovery.py" <<'PY'
import os, sys
sys.path.insert(0, os.environ["HERE"])
import server_registry, server_schedule

runtime, project, outside = sys.argv[1], sys.argv[2], sys.argv[3]
# The registry cache is what server_routes/usage.py already answers "which projects does
# this server know about" from, and the thread reads the same one rather than deriving a
# second answer by scanning.
cache = {"taken_at": 1, "entries": {
    "a": {"path": project},        # managed, has a schedule.json
    "b": {"path": outside},        # has one, but OUTSIDE every managed root
}}
server_registry.save_registry_cache(os.path.join(runtime, "registry.json"), cache)
print("FOUND:%s" % (server_schedule.managed_schedule_projects(runtime, [project]) == [project]))
# Drop the schedule.json and the project must leave the pass.
os.remove(os.path.join(project, "schedule.json"))
print("WITHOUT:%s" % (server_schedule.managed_schedule_projects(runtime, [project]) == []))
PY

# ---- probe: the server starts the pass as a daemon thread -----------------------
cat > "$TMP/probe_thread.py" <<'PY'
import os, sys, threading
sys.path.insert(0, os.environ["HERE"])
import iahp_server

iahp_server._run_schedules(sys.argv[1], [sys.argv[2]], interval=3600)
print("STARTED:%s" % [t.name for t in threading.enumerate() if t.name == "schedule"])
print("DAEMON:%s" % [t.daemon for t in threading.enumerate() if t.name == "schedule"])
PY

echo "5. the interval: once per matching minute, and never when it is not due"
state_of(){ HERE="$HERE" "$PY" "$TMP/probe_state.py" "$PROJECT" "$PROJECT" "$SESSION" 2>&1 \
             | sed -n "s/^$1://p"; }
t2="$(HERE="$HERE" "$PY" "$TMP/probe_tick.py" "$PROJECT" "$RUNTIME" "$SESSION" 0 2>&1)"
is "a second pass INSIDE the same matching minute fires nothing" "0" "$(sed -n 's/^COUNT://p' <<<"$t2")"
is "…and the ledger is still one row" "1" "$(state_of LEDGER_FIRES)"
t3="$(HERE="$HERE" "$PY" "$TMP/probe_tick.py" "$PROJECT" "$RUNTIME" "$SESSION" 1 2>&1)"
is "a pass in the NEXT matching minute fires again" "1" "$(sed -n 's/^COUNT://p' <<<"$t3")"
is "…and the ledger is two rows" "2" "$(state_of LEDGER_FIRES)"

HERE="$HERE" "$PY" -c "
import os, sys
sys.path.insert(0, '$HERE')
import server_schedule as SS
SS.save('$RUNTIME', '$PROJECT', None, 'sess-never', '0 0 1 1 *', {'kind': 'prompt', 'text': 'NEVER-FIRES'})
"
t4="$(HERE="$HERE" "$PY" "$TMP/probe_tick.py" "$PROJECT" "$RUNTIME" "$SESSION" - 2>&1)"
is "a schedule whose time is not due fires NOTHING at the real clock" "0" "$(sed -n 's/^COUNT://p' <<<"$t4")"
is "…and no row for it reached the ledger" "2" "$(state_of LEDGER_FIRES)"
is "the not-due schedule is still stored - an interval, not a one-shot" "1" \
  "$(state_of NEVER_DUE_STORED)"

echo
echo "6. the background pass is wired: it finds the projects and runs as a daemon thread"
mkdir -p "$TMP/outside"
git init -q -b main "$TMP/outside" >/dev/null 2>&1
HERE="$HERE" "$PY" -c "
import sys
sys.path.insert(0, '$HERE')
import server_schedule as SS
SS.save('$RUNTIME', '$TMP/outside', None, 'sess', '* * * * *', {'kind': 'prompt', 'text': 't'})
" >/dev/null 2>&1
found="$(HERE="$HERE" "$PY" "$TMP/probe_discovery.py" "$RUNTIME" "$PROJECT" "$TMP/outside" 2>&1)"
is "the pass finds the managed project that has a schedule.json" "True" \
  "$(sed -n 's/^FOUND://p' <<<"$found")"
is "…and stops finding it once the schedule.json is gone" "True" \
  "$(sed -n 's/^WITHOUT://p' <<<"$found")"
thread="$(HERE="$HERE" "$PY" "$TMP/probe_thread.py" "$RUNTIME" "$TMP/outside" 2>&1)"
is "the server starts a thread named schedule" "STARTED:['schedule']" \
  "$(grep '^STARTED:' <<<"$thread")"
is "…and it is a daemon, so it can never hold the process open" "DAEMON:[True]" \
  "$(grep '^DAEMON:' <<<"$thread")"

echo
echo "7. every session THIS suite created is gone"
# SCOPED. This used to snapshot the machine's WHOLE session table and compare the two
# snapshots for equality. The table is machine-global, so that assertion reported on the
# MACHINE rather than on this suite, and one session created by an unrelated agent
# between the two snapshots turned it red. The scoped form is in `_shared/tmux-scope.sh`.
kill_fixtures
sleep 0.2
is "the session this suite created is gone" "False" \
  "$(tmux_scope_alive "$SESSION" && echo True || echo False)"
is "no session of ours survives this suite" "0" "$(tmux_scope_count "$TESTPAT")"
is "the teardown sweep reaches only this suite's own namespace" "True" \
  "$(tmux_scope_owned_only "$TESTPAT" "$NAMESPACE" && echo True || echo False)"

echo
echo "  $pass passed, $fail failed."
[[ "$fail" -eq 0 ]]