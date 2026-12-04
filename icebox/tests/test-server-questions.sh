#!/usr/bin/env bash
# E15.29 — the server flags what wants deciding, grounded in a live reading, and stays SILENT
# when there is nothing to decide.
#
#   test-server-questions.sh     builds throwaway repos and tmux sessions, asserts, cleans up
#
# Exit 0 = every case fell the right way. Exit 1 = one did not.
#
# THE ZERO CASE IS THE POINT. A surface that raises "which session wants attention?" whenever
# anyone looks produces exactly the corpus of non-decisions docs/EPICS.md § E15.10 names as
# fatal to the training use. So the healthy fixture — a clean repo and a live, recently-active
# session — must produce an EMPTY list, and that assertion is as load-bearing as the positive
# ones. A suite that only proves questions appear cannot tell a flag from noise.
#
# Sessions are ones this suite started, named with its own pid, and killed on exit. It never
# touches a session it did not create.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PY="${PYTHON_UNDER_TEST:-python3}"
# fixture-root.sh: refuse a fixture root that is, or is inside, a real checkout
. "$HERE/fixture-root.sh"
ROOT="$(fixture_mktemp server-questions test-server-questions)" || exit $?
FAILED=0; PASSED=0
SEAT_CLEAN="q-clean-$$"
SEAT_DEAD="q-dead-$$"

cleanup() {
  tmux kill-session -t "$SEAT_CLEAN" >/dev/null 2>&1 || true
  tmux kill-session -t "$SEAT_DEAD" >/dev/null 2>&1 || true
  rm -rf "$ROOT"
}
trap cleanup EXIT

export GIT_AUTHOR_DATE="2026-01-01T00:00:00" GIT_COMMITTER_DATE="2026-01-01T00:00:00"
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

assert() {  # assert <label> <expected> <actual>
  if [[ "$2" == "$3" ]]; then PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"
  else FAILED=$((FAILED+1)); printf '  FAIL  %s — expected %s, got %s\n' "$1" "$2" "$3"; fi
}

mkrepo() {
  local n="$1"
  git init -q "$ROOT/$n"
  git -C "$ROOT/$n" symbolic-ref HEAD refs/heads/main
  echo seed > "$ROOT/$n/file.txt"
  git -C "$ROOT/$n" add -A && git -C "$ROOT/$n" commit -qm init
}

unlanded_branch() {
  local r="$1" b="$2"
  git -C "$ROOT/$r" checkout -q -b "$b" main
  echo "$b" >> "$ROOT/$r/file.txt"
  git -C "$ROOT/$r" commit -qam "$b stranded work"
  git -C "$ROOT/$r" checkout -q main
}

# =============================================================================
# 1. A quarantine branch raises exactly one adjudication question, grounded in
#    the reaper's own row
# =============================================================================
mkrepo repoQ
unlanded_branch repoQ "wip/quarantine/needs-a-human"
unlanded_branch repoQ "worktree-ordinary-stranded"

result="$(HERE="$HERE" REPO="$ROOT/repoQ" "$PY" - <<'PY'
import os, sys
sys.path.insert(0, os.path.join(os.environ["HERE"], "..", "server"))
import server_questions as sq
qs = sq.quarantine_questions([os.environ["REPO"]])
print("COUNT:%d" % len(qs))
for q in qs:
    print("TYPE:" + q.type)
    print("SUBJECT:" + q.subject)
    print("OPTIONS:" + ",".join(q.options))
    print("BECAUSE:" + q.because)
PY
)"
assert "one quarantine branch raises exactly one question" "COUNT:1" "$(grep '^COUNT:' <<<"$result")"
assert "the question carries the registered type" \
  "TYPE:quarantine_adjudication" "$(grep '^TYPE:' <<<"$result")"
assert "the question names the quarantine branch, not the ordinary stranded one" \
  "SUBJECT:wip/quarantine/needs-a-human" "$(grep '^SUBJECT:' <<<"$result")"
assert "the options are skills/reap/SKILL.md's own three" \
  "OPTIONS:merge,delete,escalate" "$(grep '^OPTIONS:' <<<"$result")"

# The grounding claim: `because` must quote the REAPER, not a sentence this module composed.
# Checked by finding the same reason text in the script's own porcelain for that branch.
reaper_reason="$("$HERE/worktree-reap.sh" "$ROOT/repoQ" --porcelain \
  | awk -F'\t' '$3=="wip/quarantine/needs-a-human" {print $5}')"
because="$(sed -n 's/^BECAUSE:the reaper flagged it: //p' <<<"$result")"
[[ -n "$reaper_reason" ]] || {
  echo "  ABORT  the reaper produced no reason for that branch — the comparison below is vacuous" >&2
  exit 1; }
assert "'because' quotes the reaper's own reason verbatim" "$reaper_reason" "$because"

# =============================================================================
# 2. THE ZERO CASE: a clean repo raises nothing
# =============================================================================
mkrepo repoClean
result="$(HERE="$HERE" REPO="$ROOT/repoClean" "$PY" - <<'PY'
import os, sys
sys.path.insert(0, os.path.join(os.environ["HERE"], "..", "server"))
import server_questions as sq
print("COUNT:%d" % len(sq.quarantine_questions([os.environ["REPO"]])))
PY
)"
assert "a clean repo raises no adjudication question" "COUNT:0" "$result"

# =============================================================================
# 3. Sessions: a healthy, recently-active session raises nothing
# =============================================================================
mkrepo repoSeat
tmux new-session -d -s "$SEAT_CLEAN" -c "$ROOT/repoSeat" bash
sleep 0.4

result="$(HERE="$HERE" MANAGED="$ROOT" "$PY" - <<'PY'
import os, sys
sys.path.insert(0, os.path.join(os.environ["HERE"], "..", "server"))
import server_questions as sq
qs = sq.session_attention_questions([os.environ["MANAGED"]])
print("COUNT:%d" % len(qs))
PY
)"
assert "a live, recently-active session raises no attention question" "COUNT:0" "$result"

# The zero above must not be "the fixture had no sessions at all" — that would pass for the
# wrong reason. Confirm the inventory actually saw the session it declined to ask about.
seen="$(HERE="$HERE" MANAGED="$ROOT" "$PY" - <<'PY'
import os, sys
sys.path.insert(0, os.path.join(os.environ["HERE"], "..", "server"))
import server_sessions
names = sorted(s.name for s in server_sessions.inventory([os.environ["MANAGED"]]))
print(",".join(names))
PY
)"
[[ "$seen" == "$SEAT_CLEAN" ]] || {
  echo "  ABORT  inventory did not see the healthy session — the zero above is vacuous" >&2; exit 1; }

# =============================================================================
# 4. A session idle past the threshold raises exactly one question, with the live
#    sessions as its options
# =============================================================================
# The idle clock is tmux's own session_activity. Rather than wait out the real threshold,
# the check is driven with an explicit `now` far in the future — the same reading, asked
# from a later moment, which is what an idle session IS. Nothing about the session is faked.
result="$(HERE="$HERE" MANAGED="$ROOT" "$PY" - <<'PY'
import os, sys, time
sys.path.insert(0, os.path.join(os.environ["HERE"], "..", "server"))
import server_questions as sq
later = time.time() + sq.IDLE_SECONDS + 60
qs = sq.session_attention_questions([os.environ["MANAGED"]], now=later)
print("COUNT:%d" % len(qs))
for q in qs:
    print("TYPE:" + q.type)
    print("OPTIONS:" + ",".join(q.options))
    print("BECAUSE:" + q.because)
PY
)"
assert "a session idle past the threshold raises one question" "COUNT:1" "$(grep '^COUNT:' <<<"$result")"
assert "the attention question carries the registered type" \
  "TYPE:session_attention" "$(grep '^TYPE:' <<<"$result")"
assert "its options are the live sessions" "OPTIONS:$SEAT_CLEAN" "$(grep '^OPTIONS:' <<<"$result")"
case "$(grep '^BECAUSE:' <<<"$result")" in
  *"quiet for"*) assert "'because' names the idle reading that raised it" "named" "named" ;;
  *) assert "'because' names the idle reading that raised it" "named" "$(grep '^BECAUSE:' <<<"$result")" ;;
esac

# =============================================================================
# 5. The option cap is the registered type's, and it is enforced
# =============================================================================
cap="$(HERE="$HERE" "$PY" - <<'PY'
import os, sys
sys.path.insert(0, os.path.join(os.environ["HERE"], "..", "server"))
import server_decisionlog as dl
print(dl.SESSION_ATTENTION.max_options)
PY
)"
assert "the session type declares a cap at or under 20 (where laya collapses)" \
  "True" "$([[ "$cap" -le 20 ]] && echo True || echo False)"

# =============================================================================
# 6. An answer goes to the EXISTING recorder and lands as a real entry
# =============================================================================
# The whole point of flagging: a question answered by a human becomes a real decision in the
# log, with the option set the server computed and the human as decided_by. This is the half
# A53 could not reach, so it is asserted rather than described.
result="$(HERE="$HERE" REPO="$ROOT/repoQ" LOG="$ROOT/decisions.jsonl" "$PY" - <<'PY'
import os, sys
sys.path.insert(0, os.path.join(os.environ["HERE"], "..", "server"))
import server_questions as sq
import server_decisionlog as dl
q = sq.quarantine_questions([os.environ["REPO"]])[0]
d = dl.record_decision(
    os.environ["LOG"], dl.QUARANTINE_ADJUDICATION, q.options, "escalate",
    "human:operator", context={"branch": q.subject, "raised_because": q.because},
)
back = dl.read_entries(os.environ["LOG"])
print("ENTRIES:%d" % len(back))
print("CHOSEN:" + back[0].chosen)
print("BY:" + back[0].decided_by)
print("OPTIONS:" + ",".join(back[0].options))
print("LAYA:" + ("none" if back[0].laya_suggestion is None else "present"))
PY
)"
assert "answering the question puts one real entry in the log" "ENTRIES:1" "$(grep '^ENTRIES:' <<<"$result")"
assert "the recorded choice is the human's" "CHOSEN:escalate" "$(grep '^CHOSEN:' <<<"$result")"
assert "the decider is the human, never the server" "BY:human:operator" "$(grep '^BY:' <<<"$result")"
assert "the recorded options are the set the server computed" \
  "OPTIONS:merge,delete,escalate" "$(grep '^OPTIONS:' <<<"$result")"
assert "no laya suggestion rode along (behavior is off by default)" \
  "LAYA:none" "$(grep '^LAYA:' <<<"$result")"

echo
echo "  ${PASSED} passed, ${FAILED} failed."
[[ "$FAILED" -eq 0 ]]
