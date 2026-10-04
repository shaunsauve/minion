#!/usr/bin/env bash
# test-server-decisionlog — proves server_decisionlog.py's structural guards against the
# REAL module (no mock): the option-count ceiling, the per-type cap, laya kept out of the
# decider seat, outcomes attached only later, and the per-type counts computed from the log
# itself rather than from what was declared at registration (docs/EPICS.md § E15.10's own
# PROVEN BY wording).
#
# Fixtures only — this suite never writes the corpus. Every decision recorded here is a
# mechanics fixture under a throwaway scratch file, not a real judgement about real work;
# docs/EPICS.md § E15.10's give-up condition is exactly a single agent's one-hot fixtures
# masquerading as the corpus, and this suite is careful to be the former and labelled as such.
#
# Exit 0 = every case passed. Exit 1 = at least one fell the wrong way.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PY="${PYTHON_UNDER_TEST:-python3}"
PASSED=0; FAILED=0

assert() {  # assert <label> <expected> <actual>
  if [[ "$2" == "$3" ]]; then PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"
  else FAILED=$((FAILED+1)); printf '  FAIL  %s\n    expected: %s\n    actual:   %s\n' "$1" "$2" "$3"
  fi
}

TMP="$(cd "$(mktemp -d)" && pwd -P)"
trap 'rm -rf "$TMP"' EXIT

echo "=== basic round trip: record, read back, outcome starts pending (None) ==="
LOG="$TMP/basic.jsonl"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE")
import server_decisionlog as dl
d = dl.record_decision("$LOG", dl.QUARANTINE_ADJUDICATION, ["merge", "delete", "escalate"],
                        "merge", "agent:reap-skill", context={"branch": "wip/quarantine/x274"})
entries = dl.read_entries("$LOG")
e = entries[0]
ok = (len(entries) == 1 and e.id == d.id and e.type == "quarantine_adjudication"
      and e.chosen == "merge" and e.outcome is None and e.context.get("branch") == "wip/quarantine/x274")
print("ok" if ok else "WRONG:" + repr(e))
PYEOF
)
assert "a recorded decision reads back with the same fields, outcome pending (None)" "ok" "$OUT"

echo
echo "=== an outcome is attached LATER, by a separate call, never at decision time ==="
LOG="$TMP/later.jsonl"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE")
import server_decisionlog as dl
d = dl.record_decision("$LOG", dl.QUARANTINE_ADJUDICATION, ["merge", "delete", "escalate"],
                        "delete", "agent:reap-skill")
pending_before = len(dl.pending(dl.read_entries("$LOG")))
c = dl.complete_decision("$LOG", d.id, "superseded by commit abc123", "agent:reap-skill")
entries_after = dl.read_entries("$LOG")
pending_after = len(dl.pending(entries_after))
e = entries_after[0]
ok = (pending_before == 1 and pending_after == 0 and e.outcome == "superseded by commit abc123"
      and e.outcome_ts is not None and e.outcome_ts >= e.ts)
print("ok" if ok else "WRONG:" + repr((pending_before, pending_after, e)))
PYEOF
)
assert "pending before completion, outcome merged in and pending clears after" "ok" "$OUT"

echo
echo "=== complete_decision refuses an unknown id ==="
LOG="$TMP/unknown.jsonl"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE")
import server_decisionlog as dl
try:
    dl.complete_decision("$LOG", "deadbeefdeadbeef", "x", "y")
    print("WRONG:accepted")
except dl.NoSuchDecision:
    print("ok")
PYEOF
)
assert "completing an id that was never recorded is refused" "ok" "$OUT"

echo
echo "=== complete_decision refuses a second completion of the same decision ==="
LOG="$TMP/twice.jsonl"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE")
import server_decisionlog as dl
d = dl.record_decision("$LOG", dl.QUARANTINE_ADJUDICATION, ["merge", "delete", "escalate"],
                        "escalate", "agent:reap-skill")
dl.complete_decision("$LOG", d.id, "user said keep it", "human:shaun")
try:
    dl.complete_decision("$LOG", d.id, "a different answer", "human:shaun")
    print("WRONG:accepted a second outcome")
except dl.AlreadyCompleted:
    print("ok")
PYEOF
)
assert "an outcome is observed once; a second observation is refused, not overwritten" "ok" "$OUT"

echo
echo "=== record_decision refuses when chosen is not one of options ==="
LOG="$TMP/notamember.jsonl"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE")
import server_decisionlog as dl
try:
    dl.record_decision("$LOG", dl.QUARANTINE_ADJUDICATION, ["merge", "delete", "escalate"],
                        "ignore", "agent:x")
    print("WRONG:accepted")
except dl.UnknownOption:
    print("ok")
PYEOF
)
assert "chosen must be one of options" "ok" "$OUT"

echo
echo "=== laya may propose, never decide: decided_by naming laya is refused ==="
LOG="$TMP/layadecide.jsonl"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE")
import server_decisionlog as dl
try:
    dl.record_decision("$LOG", dl.QUARANTINE_ADJUDICATION, ["merge", "delete", "escalate"],
                        "merge", "laya-v0")
    print("WRONG:accepted laya as decider")
except dl.LayaMayNotDecide:
    print("ok")
PYEOF
)
assert "decided_by naming laya is refused — laya never decides" "ok" "$OUT"

echo
echo "=== a laya suggestion may ride along with a human/agent decider, labelled with confidence ==="
LOG="$TMP/layaride.jsonl"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE")
import server_decisionlog as dl
d = dl.record_decision("$LOG", dl.QUARANTINE_ADJUDICATION, ["merge", "delete", "escalate"],
                        "delete", "human:shaun",
                        laya_suggestion=dl.LayaSuggestion(model="laya-v0", confidence=0.66, suggested="delete"))
e = dl.read_entries("$LOG")[0]
ok = (e.decided_by == "human:shaun" and e.laya_suggestion is not None
      and e.laya_suggestion.model == "laya-v0" and e.laya_suggestion.confidence == 0.66
      and e.laya_suggestion.suggested == "delete")
print("ok" if ok else "WRONG:" + repr(e))
PYEOF
)
assert "laya's suggestion is carried, labelled, confidence intact — decider is still the human" "ok" "$OUT"

echo
echo "=== THE >20 REFUSAL, RED then GREEN against the real module (monkeypatch, not a file swap) ==="
RED=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE")
import server_decisionlog as dl
dl._MAX_OPTIONS_HARD_CEILING = 1000   # simulates the guard's constant being widened/removed
try:
    dl.register_decision_type("red_demo_toomany", "fixture only", 77)
    print("accepted_without_guard")
except dl.TooManyOptions:
    print("still_refused")
PYEOF
)
echo "    with the ceiling constant patched away (simulating the guard removed): $RED"
assert "RED: without the ceiling check, a 77-option type (Banking77's own size) is accepted" "accepted_without_guard" "$RED"

GREEN=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE")
import server_decisionlog as dl
# Fresh process, real unpatched module — the guard is in its normal state.
try:
    dl.register_decision_type("green_demo_toomany", "fixture only", 77)
    print("accepted_without_guard")
except dl.TooManyOptions as e:
    print("refused:" + str(e))
PYEOF
)
echo "    with the real, unpatched module (fresh process): $GREEN"
case "$GREEN" in refused:*) assert "GREEN: the real module refuses the same 77-option type" "refused" "refused" ;;
  *) assert "GREEN: the real module refuses the same 77-option type" "refused" "$GREEN" ;; esac

echo
echo "=== the per-type cap is enforced at record time too, independent of the 20-ceiling ==="
LOG="$TMP/typecap.jsonl"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE")
import server_decisionlog as dl
t = dl.register_decision_type("fixture_capped_3", "fixture only", 3)
try:
    dl.record_decision("$LOG", t, ["a", "b", "c", "d"], "a", "human:x")
    print("WRONG:accepted 4 options under a cap-3 type")
except dl.TooManyOptions:
    print("ok")
PYEOF
)
assert "a type's own (lower) cap is enforced, not just the absolute ceiling" "ok" "$OUT"

echo
echo "=== re-registering a type with the SAME shape is idempotent; a DIFFERENT shape is refused ==="
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE")
import server_decisionlog as dl
t1 = dl.register_decision_type("fixture_idempotent", "same", 4)
t2 = dl.register_decision_type("fixture_idempotent", "same", 4)
ok1 = t1 == t2
try:
    dl.register_decision_type("fixture_idempotent", "same", 5)
    ok2 = False
except dl.DuplicateDecisionType:
    ok2 = True
print(f"{ok1}:{ok2}")
PYEOF
)
assert "identical re-registration is a no-op; a conflicting one is refused" "True:True" "$OUT"

echo
echo "=== compute_option_counts is COMPUTED FROM THE LOG, not echoed from the declared cap ==="
LOG="$TMP/computed.jsonl"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE")
import server_decisionlog as dl
# Declared cap is 10, but every real decision recorded under it only ever offers 3 options —
# compute_option_counts() must report 3 (what the log actually holds), never 10 (what the
# type merely permits). That difference is the whole point of the epic's "computed... rather
# than declared" wording.
roomy = dl.register_decision_type("fixture_roomy_cap", "cap is 10, usage is 3", 10)
dl.record_decision("$LOG", roomy, ["x", "y", "z"], "x", "agent:a")
dl.record_decision("$LOG", roomy, ["x", "y", "z"], "y", "agent:a")
dl.record_decision("$LOG", dl.QUARANTINE_ADJUDICATION, ["merge", "delete", "escalate"], "merge", "agent:b")
counts = dl.compute_option_counts(dl.read_entries("$LOG"))
ok = counts.get("fixture_roomy_cap") == 3 and counts.get("quarantine_adjudication") == 3
print(("computed:" + repr(counts)) if ok else "WRONG:" + repr(counts))
PYEOF
)
echo "    $OUT"
case "$OUT" in computed:*) assert "a type declared with headroom still measures its ACTUAL usage from the log" "measured" "measured" ;;
  *) assert "a type declared with headroom still measures its ACTUAL usage from the log" "measured" "$OUT" ;; esac

echo
echo "=== every computed per-type count is under 20 (docs/EPICS.md § E15.10's DONE line) ==="
LOG="$TMP/under20.jsonl"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE")
import server_decisionlog as dl
dl.record_decision("$LOG", dl.QUARANTINE_ADJUDICATION, ["merge", "delete", "escalate"], "merge", "agent:a")
dl.record_decision("$LOG", dl.SEAT_ATTENTION, ["iahp", "iahp2", "infra"], "iahp2", "human:shaun")
counts = dl.compute_option_counts(dl.read_entries("$LOG"))
print("all_under_20" if all(c < 20 for c in counts.values()) and counts else "WRONG:" + repr(counts))
PYEOF
)
assert "every decision type's computed option count is under 20" "all_under_20" "$OUT"

echo
echo "=== many sequential appends to one log all survive (flock does not drop or corrupt a line) ==="
LOG="$TMP/manyappends.jsonl"
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE")
import server_decisionlog as dl
for i in range(25):
    dl.record_decision("$LOG", dl.QUARANTINE_ADJUDICATION, ["merge", "delete", "escalate"], "merge", f"agent:{i}")
print(len(dl.read_entries("$LOG")))
PYEOF
)
assert "25 sequential appends read back as 25 entries, none dropped or merged" "25" "$OUT"

echo
echo "=== reading a log that does not exist yet is empty, not an error ==="
OUT=$("$PY" - <<PYEOF
import sys; sys.path.insert(0, "$HERE")
import server_decisionlog as dl
print(len(dl.read_entries("$TMP/never_written.jsonl")))
PYEOF
)
assert "a never-written log reads as empty history, not a missing-file error" "0" "$OUT"

echo
echo "=== ABSENCE CHECK: no file the server loads consults laya (docs/EPICS.md § E15.10 PROVEN BY) ==="
# ONE enumerated population: iahp_server.py (builds the dispatch table, routes every
# request — previously omitted, which meant this "nothing consults laya" claim was never
# actually checked over the thing that dispatches every request) + every top-level
# server_*.py module + every server_routes/*.py module iahp_server.py's own discover_routes()
# loads via glob. Enumerated by globbing what is actually on disk, not a literal count — a
# literal "17" is correct today and wrong the first time a module lands, the same defect as
# a hardcoded parts list (this is the fix for T-ABSENCE-POPULATION's half 1).
POPULATION=$(cd "$HERE" && { printf '%s\n' iahp_server.py; ls server_*.py; ls server_routes/*.py; } | sort)
POP_COUNT=$(wc -l <<<"$POPULATION" | tr -d ' ')
echo "    population ($POP_COUNT files, every file the server loads): $(tr '\n' ' ' <<<"$POPULATION")"

# The two declared carriers: server_decisionlog.py implements laya_suggestion, and its HTTP
# route server_routes/decisions.py exposes it. Both are SUPPOSED to mention laya — named
# explicitly here, not inferred from grep's own result, so excluding them is an auditable
# decision rather than a side effect of the check.
CARRIERS="server_decisionlog.py server_routes/decisions.py"
CHECK_SET=$(comm -23 <(printf '%s\n' "$POPULATION") <(printf '%s\n' $CARRIERS | sort))
CHECK_COUNT=$(wc -l <<<"$CHECK_SET" | tr -d ' ')

echo
echo "--- positive control (half 2 of the fix): prove the SAME grep still catches a mention before trusting its silence ---"
# A mistyped pattern, a wrong directory, or a glob matching nothing would ALL report the
# same clean green as a genuinely clean codebase — this is what tells them apart. Scratch
# copy only; the real server_board.py is never touched.
CONTROL_DIR="$TMP/absence-control"; mkdir -p "$CONTROL_DIR"
SEED_COPY="$CONTROL_DIR/server_board_seeded.py"
cp "$HERE/server_board.py" "$SEED_COPY"
echo "# control-only probe, never a real decision: laya_suggestion" >> "$SEED_COPY"
RED_HIT=$(grep -il "laya" "$SEED_COPY" || true)
echo "    scratch copy with a planted laya_suggestion line: $([[ -n "$RED_HIT" ]] && echo "caught" || echo "MISSED")"
assert "RED: a planted laya mention in a scratch copy IS caught by the same grep" "caught" "$([[ -n "$RED_HIT" ]] && echo "caught" || echo "MISSED")"

sed -i.bak '/laya_suggestion/d' "$SEED_COPY"
GREEN_HIT=$(grep -il "laya" "$SEED_COPY" || true)
echo "    same copy with the plant removed: $([[ -z "$GREEN_HIT" ]] && echo "clean" || echo "STILL_HIT")"
assert "GREEN: with the plant removed, the same copy goes clean under the same grep" "clean" "$([[ -z "$GREEN_HIT" ]] && echo "clean" || echo "STILL_HIT")"

echo
echo "--- the real result: the stated population minus its two declared carriers ---"
HITS=$(cd "$HERE" && grep -il "laya" $CHECK_SET 2>/dev/null || true)
if [[ -z "$HITS" ]]; then
  assert "zero of $CHECK_COUNT non-carrier files in the full population mention laya" "zero" "zero"
else
  assert "zero of $CHECK_COUNT non-carrier files in the full population mention laya" "zero" "found in: $HITS"
fi

echo
echo "  ${PASSED} passed, ${FAILED} failed."
[[ "$FAILED" -eq 0 ]]
