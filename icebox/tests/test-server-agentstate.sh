#!/usr/bin/env bash
# test-server-agentstate — proves minion-watch/server/server_agentstate.py reads each of E19.3a's
# fields off a REAL-SHAPED transcript, and proves the two guards that would otherwise be
# unfalsifiable: the token dedup and the staleness refusal.
#
# WHAT "REAL-SHAPED" MEANS HERE. The record types and key names below were copied off a live
# transcript on this machine (a 1678-record session), not off the epic's prose: `promptSource`
# on user records, `effort`/`perTurnEffort` beside `message` on assistant records, `usage`
# carrying both the four top-level counters AND an `iterations` list that restates them, and
# `message.content` arriving as a bare string in some records and a block list in others. A
# fixture written from the same understanding as the code proves nothing
# (baseline § A Green Suite Proves the Case You Thought Of).
#
# ONE DIRECTORY PER FIXTURE, because attribution is cwd + newest mtime: two fixtures
# sharing a cwd would silently serve whichever was written last, and every assertion below
# would be reading a fixture it did not name.
#
# TWO MUTANTS, BOTH REQUIRED. A guard that has never been watched fail is not a guard. The
# dedup is red-proved by rewriting the ONE line that chooses the dedup key to return
# `record.get("uuid")` and re-running the SAME stated-total assertion against the copy — and
# by refusing the run if that sed changed nothing, because a no-op "mutant" makes the proof
# vacuous. The staleness refusal is red-proved by neutralising the threshold and watching the
# refusal disappear, so the two runs differ in the guard and nothing else.
#
# SAFETY: every tmux session created here is named "iahpagenttest-$$-<case>", swept by a trap.
# No line calls `tmux kill-session`, `send-keys` or `rename-session` against anything this
# suite did not create in this run. The fixture server gets its own port from `harness_port`,
# never 4247 — the operator's own.
#
# exit 0 = every case passed · 1 = at least one fell the wrong way.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PY="${PYTHON_UNDER_TEST:-python3}"
export HERE
PREFIX="iahpagenttest-$$-"
PASSED=0; FAILED=0

assert() {  # assert <label> <expected> <actual>
  if [[ "$2" == "$3" ]]; then PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"
  else FAILED=$((FAILED+1)); printf '  FAIL  %s\n    expected: %s\n    actual:   %s\n' "$1" "$2" "$3"; fi
}

FIXCFG=""; FIXROOT=""; PORT=""; STARTED=0
cleanup() {
  if [[ "$STARTED" == 1 ]]; then
    IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" CLAUDE_CONFIG_DIR="$FIXCFG" \
      "$HERE/../server/iahp-server.sh" stop >/dev/null 2>&1 || true
  fi
  tmux list-sessions -F '#{session_name}' 2>/dev/null | grep -F "$PREFIX" | while read -r s; do
    tmux kill-session -t "$s" 2>/dev/null
  done
  rm -rf "$TMP" 2>/dev/null
}
trap cleanup EXIT

. "$HERE/fixture-root.sh"
TMP="$(fixture_mktemp test-server-agentstate test-server-agentstate)" || exit $?
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

# ---------------------------------------------------------------------------
# The fixture config dir and the session directories. CLAUDE_CONFIG_DIR is pointed here for
# every module-level call AND for the fixture server process, which is the point: the live
# transcripts on this machine are under ~/.claude-domains/*, none under ~/.claude, and a
# reader that only knows ~/.claude finds nothing real.
# ---------------------------------------------------------------------------
FIXCFG="$TMP/cfg"
mkdir -p "$FIXCFG/projects/-fixture-session"
FIXROOT="$TMP/server-repo"; mkdir -p "$FIXROOT"
git init -q -b main "$FIXROOT"
git -C "$FIXROOT" config user.email t@t
git -C "$FIXROOT" config user.name t
echo "# agentstate fixture" > "$FIXROOT/README.md"
git -C "$FIXROOT" add -A
git -C "$FIXROOT" commit -qm seed

SESSION="$TMP/session"; mkdir -p "$SESSION"; SESSION="$(cd "$SESSION" && pwd -P)"
for d in main trunc notyped zeros stale nogit; do mkdir -p "$SESSION/$d"; done
# One session is a real git worktree on a branch that is NOT the branch every transcript record
# claims, so the branch assertion can tell "read from git" from "read from gitBranch".
git init -q -b main "$SESSION/main"
git -C "$SESSION/main" config user.email t@t
git -C "$SESSION/main" config user.name t
echo seed > "$SESSION/main/seed.txt"
git -C "$SESSION/main" add -A
git -C "$SESSION/main" commit -qm seed
git -C "$SESSION/main" checkout -q -b feature/agent-surface

# ---------------------------------------------------------------------------
# mkfixture <name> <cwd-to-record> <mode> [age-hours]
#   main      — the full real-shaped transcript: a system blob first, then typed prompts,
#               six assistant records over THREE distinct message.ids (one written three
#               times, one twice) so the dedup has something to catch.
#   truncated — main, plus a half-written final assistant record.
#   notyped   — a session whose only user record is a system blob.
#   zeros     — a session whose usage is genuinely all zeros.
#
# STATED TOTAL, which every token assertion is checked against: the three distinct messages
# carry 100 + 10 + 20 = 130. The six records carry 340 — 2.6x. The measured real-session
# error was 41% high; the shape is the same, and the assertion is against the NUMBER, never
# against a distinct count.
# ---------------------------------------------------------------------------
mkfixture() {
  "$PY" - "$FIXCFG/projects/-fixture-session/$1.jsonl" "$2" "$3" "${4:-0}" <<'PYEOF'
import json, os, sys, time
out, cwd, mode, age_h = sys.argv[1], sys.argv[2], sys.argv[3], float(sys.argv[4])
now = "2026-10-12T18:00:00.000Z"

def user(uuid, content, source=None):
    rec = {"type": "user", "uuid": uuid, "timestamp": now, "sessionId": "sess-1",
           "session_id": "sess-1", "cwd": cwd, "gitBranch": "main", "isSidechain": False,
           "entrypoint": "cli", "userType": "external", "version": "2.0.0",
           "parentUuid": None, "promptId": "p-" + uuid,
           "message": {"role": "user", "content": content}}
    if source:
        rec["promptSource"] = source
        rec["origin"] = {"kind": "human"}
    return rec

def assistant(uuid, mid, model, text, usage, effort="high", per_turn=None):
    return {"type": "assistant", "uuid": uuid, "timestamp": now, "sessionId": "sess-1",
            "session_id": "sess-1", "cwd": cwd, "gitBranch": "main", "isSidechain": False,
            "entrypoint": "cli", "userType": "external", "version": "2.0.0",
            "apiBlockIndex": 0, "parentUuid": None, "requestId": "req-" + mid,
            "effort": effort, "perTurnEffort": per_turn,
            "message": {"id": mid, "type": "message", "role": "assistant", "model": model,
                        "stop_reason": "end_turn",
                        "content": [{"type": "thinking", "thinking": "internal, not a message"},
                                    {"type": "text", "text": text}],
                        "usage": usage}}

U = lambda i, o, c, r: {"input_tokens": i, "output_tokens": o,
                       "cache_creation_input_tokens": c, "cache_read_input_tokens": r,
                       "output_tokens_details": {"thinking_tokens": 0},
                       # present on the real records and deliberately NOT summed: it
                       # restates this same request's tokens once per internal iteration.
                       "iterations": [{"input_tokens": i, "output_tokens": o,
                                       "cache_read_input_tokens": r,
                                       "cache_creation_input_tokens": c,
                                       "type": "message"}]}

recs = []
if mode == "notyped":
    recs.append(user("u-blob", "SYSTEM-BLOB-MARKER: <task-notification> not a prompt",
                     source="system"))
    recs.append(assistant("u-a1", "msg_z", "claude-opus-5", "done", U(0, 0, 0, 0)))
elif mode == "zeros":
    recs.append(user("u-p1", "zero usage", source="typed"))
    recs.append(assistant("u-a1", "msg_z", "claude-opus-5", "done", U(0, 0, 0, 0)))
else:
    recs.append(user("u-blob", "SYSTEM-BLOB-MARKER: <task-notification> not a prompt",
                     source="system"))
    recs.append(user("u-p1", "Implement the per-agent surface", source="typed"))
    recs.append(assistant("u-a1", "msg_1", "claude-sonnet-5", "first answer", U(10, 20, 30, 40)))
    # msg_1 written a second time, byte-identical usage
    recs.append(assistant("u-a2", "msg_1", "claude-sonnet-5", "first answer", U(10, 20, 30, 40)))
    # msg_1 a third time
    recs.append(assistant("u-a6", "msg_1", "claude-sonnet-5", "first answer",
                          U(10, 20, 30, 40)))
    recs.append(assistant("u-a3", "msg_2", "claude-opus-5", "second answer", U(1, 2, 3, 4)))
    # msg_2 again — identical usage, distinct uuid AND distinct parentUuid, which is exactly
    # what makes "count the distinct uuids" pass while charging the copy twice.
    recs.append(assistant("u-a4", "msg_2", "claude-opus-5", "second answer", U(1, 2, 3, 4)))
    # The LAST model-bearing record, carrying 20 tokens, a null `effort` whose perTurnEffort
    # carries the value, and the <synthetic> placeholder in place of a model. This is the
    # record the epic measured: 6 in one session end in `<synthetic>`, and the last REAL
    # model must win — here claude-opus-5, one record back.
    recs.append(assistant("u-a5", "msg_3", "<synthetic>", "third answer", U(5, 5, 5, 5),
                          effort=None, per_turn="high"))
    if mode == "main":
        recs.append(user("u-p2", "and the prompt selector reaches the second one",
                         source="typed"))

with open(out, "w", encoding="utf-8") as fh:
    for r in recs:
        fh.write(json.dumps(r) + "\n")
    if mode == "truncated":
        # A record caught mid-write: the tail line is half a JSON object, which is what a
        # transcript looks like while the session that owns it is still appending.
        fh.write(json.dumps(assistant("u-a7", "msg_4", "claude-opus-5", "never finished",
                                      U(1, 1, 1, 1)))[:70])
    fh.write(json.dumps({"type": "mode", "mode": "default"}) + "\n")
if age_h:
    t = time.time() - age_h * 3600
    os.utime(out, (t, t))
PYEOF
}

# ask <session-subdir> <python-expr over `st`> [prompt-index] — the field reader every
# assertion below goes through, so no assertion reaches into a private helper.
ask() {
  PIDX="${3:-}" "$PY" - "$SESSION/$1" "$FIXCFG" "$2" <<'PYEOF'
import os, sys
sys.path.insert(0, os.path.join(os.environ["HERE"], "..", "server"))
import server_agentstate as sas
st = sas.agent_state("fixture-session", cwd=sys.argv[1], roots=[sys.argv[2]],
                     prompt_index=int(os.environ.get("PIDX") or 0))
print(eval(sys.argv[3]))
PYEOF
}
CODE='lambda f: f"{f.kind}:{f.value}"'
CODE_ABSENT='lambda f: f"{f.kind}:{f.reason.split(chr(58))[0].strip()}"'

mkfixture main      "$SESSION/main"    main
mkfixture trunc     "$SESSION/trunc"   truncated
mkfixture notyped   "$SESSION/notyped" notyped
mkfixture zeros     "$SESSION/zeros"   zeros
mkfixture nogit     "$SESSION/nogit"   main
# Its OWN cwd, and aged, so this transcript is the newest — and only — match for it.
mkfixture stale     "$SESSION/stale"   main 10

echo "=== field: model — the LAST REAL model wins; <synthetic> never does ==="
# u-a5 carries <synthetic> and is the last model-bearing record; serving it would be the
# placeholder rather than the model that answered.
assert "a trailing <synthetic> record does not become the model" "value:claude-opus-5" \
  "$(ask main "($CODE)(st.fields['model'])")"
assert "the synthetic record is counted, not silently dropped" "1" \
  "$(ask main "st.fields['model'].detail['synthetic_records']")"

echo
echo "=== field: reasoning_effort — perTurnEffort fallback, null is not a value ==="
assert "the last record's null effort falls back to perTurnEffort" "value:high" \
  "$(ask main "($CODE)(st.fields['reasoning_effort'])")"
assert "the fallback names which key it came from" "perTurnEffort" \
  "$(ask main "st.fields['reasoning_effort'].detail['source_key']")"
assert "a null on the last record is recorded as a null, not rendered as one" "True" \
  "$(ask main "st.fields['reasoning_effort'].detail['effort_null_on_last']")"

echo
echo "=== field: branch — read from git at the LIVE cwd, never from gitBranch ==="
# Every record's gitBranch says "main"; this session's worktree is on feature/agent-surface.
# git is the authority because that field was measured alternating 50x mid-session.
assert "branch comes from the live worktree, not the transcript's gitBranch" \
  "value:feature/agent-surface" "$(ask main "($CODE)(st.fields['branch'])")"
assert "a cwd that is not a git worktree answers with a named absence" \
  "absent:not_a_git_worktree" "$(ask nogit "($CODE_ABSENT)(st.fields['branch'])")"

echo
echo "=== field: prompt — a selector, because the first user record is a system blob ==="
assert "the opening prompt is the first TYPED prompt, not the system blob" \
  "value:Implement the per-agent surface" "$(ask main "($CODE)(st.fields['prompt'])")"
assert "the system blob appears nowhere in the payload" "absent" \
  "$(ask main "'absent' if 'SYSTEM-BLOB-MARKER' not in __import__('json').dumps(st._asdict()) else 'PRESENT'")"
assert "?prompt=-1 selects the LAST typed prompt" \
  "value:and the prompt selector reaches the second one" \
  "$(ask main "($CODE)(st.fields['prompt'])" -1)"
assert "an index past the end answers with a named absence" "absent:prompt_index_out_of_range" \
  "$(ask main "($CODE_ABSENT)(st.fields['prompt'])" 7)"
assert "a session with no typed prompt answers with a named absence" "absent:no_typed_prompt" \
  "$(ask notyped "($CODE_ABSENT)(st.fields['prompt'])")"

echo
echo "=== field: last_message — a truncated tail is an absence, never the previous message ==="
assert "a whole transcript serves its last assistant text" "value:third answer" \
  "$(ask main "($CODE)(st.fields['last_message'])")"
assert "a transcript truncated mid-write answers with a named absence" "absent:tail_truncated" \
  "$(ask trunc "($CODE_ABSENT)(st.fields['last_message'])")"
assert "the truncated tail does not fall back to serving the PREVIOUS message" \
  "absent" "$(ask trunc "st.fields['last_message'].kind")"
assert "the half-written message's text is absent from the truncated payload" "absent" \
  "$(ask trunc "'absent' if 'never finished' not in __import__('json').dumps(st._asdict()) else 'PRESENT'")"

echo
echo "=== TOKENS: the stated total, with duplicate records present in the fixture ==="
assert "the deduped token sum equals the stated total" "130" \
  "$(ask main "st.fields['tokens'].detail['total']")"
assert "the field renders that total as a value, not a blank" "value:130" \
  "$(ask main "($CODE)(st.fields['tokens'])")"
assert "six assistant records carry usage" "6" \
  "$(ask main "st.fields['tokens'].detail['records_with_usage']")"
assert "three distinct message.ids were charged" "3" \
  "$(ask main "st.fields['tokens'].detail['distinct_message_ids']")"
assert "three duplicate records were skipped" "3" \
  "$(ask main "st.fields['tokens'].detail['duplicate_records_skipped']")"
assert "cache-read is summed from its own top-level counter only" "49" \
  "$(ask main "st.fields['tokens'].detail['cache_read_input_tokens']")"

echo
echo "=== THE TRAP: every duplicate-bearing record has a DISTINCT uuid ==="
# Measured on the real transcript: 203 message.ids written more than once, 0 duplicated
# uuids. So "count the distinct uuids" returns 6 — a clean-looking distinct count that is
# nonetheless 2.6x the true total. The assertion the code must pass is the STATED TOTAL.
FIXCOUNT=$("$PY" - "$FIXCFG/projects/-fixture-session/main.jsonl" <<'PYEOF'
import json, sys
uuids, mids, naive = set(), set(), 0
for line in open(sys.argv[1], encoding="utf-8"):
    line = line.strip()
    if not line:
        continue
    try:
        r = json.loads(line)
    except ValueError:
        continue
    if r.get("type") != "assistant":
        continue
    u = r.get("message", {}).get("usage", {})
    if not isinstance(u, dict):
        continue
    uuids.add(r.get("uuid"))
    mids.add(r.get("message", {}).get("id"))
    naive += sum(u.get(k, 0) for k in ("input_tokens", "output_tokens",
                                       "cache_creation_input_tokens",
                                       "cache_read_input_tokens"))
print(f"{len(uuids)}|{len(mids)}|{naive}")
PYEOF
)
echo "    distinct uuids | distinct message.ids | naive sum = $FIXCOUNT"
assert "six records carry six distinct uuids — a distinct-id check would PASS" "6|3|340" "$FIXCOUNT"

echo
echo "=== usage.iterations restates the same tokens and must not be summed beside them ==="
assert "the total is 130, not the double-charge an iterating sum would produce" "130" \
  "$(ask main "st.fields['tokens'].detail['total']")"

echo
echo "=== TOKENS: zero renders as a zero ==="
assert "a genuine all-zero usage is a value of 0, never blank and never absent" "value:0" \
  "$(ask zeros "($CODE)(st.fields['tokens'])")"

echo
echo "=== THE MUTANT: deduplicating on uuid must FAIL the same stated-total assertion ==="
# The module is copied, the ONE line that chooses the dedup key is rewritten to return
# `record.get("uuid")`, and the SAME assertion runs against the copy.
MUTANT="$TMP/mutant"; mkdir -p "$MUTANT"
cp "$HERE/../server/server_agentstate.py" "$MUTANT/server_agentstate.py"
sed -i '' 's|^\( *\)mid = message.get("id")  # MUTANT-TARGET.*|\1mid = record.get("uuid")  # MUTANT-TARGET|' \
  "$MUTANT/server_agentstate.py"
if cmp -s "$HERE/../server/server_agentstate.py" "$MUTANT/server_agentstate.py"; then
  assert "the mutant actually changed the dedup key" "mutated" \
    "the sed changed nothing, so the proof below would be vacuous"
else
  PASSED=$((PASSED+1)); printf '  ok    the mutant actually changed the dedup key\n'
fi
MUTANT_TOTAL=$("$PY" - "$MUTANT" "$SESSION/main" "$FIXCFG" <<'PYEOF'
import os, sys
sys.path.insert(0, os.path.join(os.environ["HERE"], "..", "server"))
sys.path.insert(0, sys.argv[1])
import server_agentstate as sas
st = sas.agent_state("fixture-session", cwd=sys.argv[2], roots=[sys.argv[3]])
print(st.fields["tokens"].detail["total"])
PYEOF
)
echo "    real module total: 130 · uuid-dedup mutant total: $MUTANT_TOTAL"
assert "the deduped sum matches the stated total" "130" \
  "$(ask main "st.fields['tokens'].detail['total']")"
assert "THE SAME ASSERTION FAILS on the uuid-dedup mutant" "different" \
  "$( [[ "$MUTANT_TOTAL" == "130" ]] && echo same || echo different )"

echo
echo "=== THE STALENESS GUARD: a stale transcript is refused, not served ==="
STALE=$("$PY" - "$HERE/../server" "$SESSION/stale" "$FIXCFG" <<'PYEOF'
import json, sys
sys.path.insert(0, sys.argv[1])
import server_agentstate as sas
st = sas.agent_state("fixture-session", cwd=sys.argv[2], roots=[sys.argv[3]])
print(f"{st.joined}|{st.fields['model'].kind}|"
      f"{st.fields['model'].reason.split(':')[0].strip()}|"
      f"{'LEAKED' if 'claude-' in json.dumps(st._asdict()) else 'clean'}")
PYEOF
)
echo "    session whose only transcript is 10h old -> $STALE"
assert "a session whose newest transcript is 10h old is NOT joined" "False" "$(echo "$STALE" | cut -d'|' -f1)"
assert "every field answers with the staleness refusal" "absent|transcript_too_old" \
  "$(echo "$STALE" | cut -d'|' -f2,3)"
assert "no model name from the stale file leaks into the payload" "clean" \
  "$(echo "$STALE" | cut -d'|' -f4)"

echo
echo "=== THE SAME GUARD, NEUTRALISED: the refusal is the guard, not the fixture ==="
# Identical fixture, identical call, only the threshold differs. Without this pair the
# refusal above proves nothing — an unreadable fixture would refuse too.
UNGUARDED=$("$PY" - "$HERE/../server" "$SESSION/stale" "$FIXCFG" <<'PYEOF'
import sys
sys.path.insert(0, sys.argv[1])
import server_agentstate as sas
st = sas.agent_state("fixture-session", cwd=sys.argv[2], roots=[sys.argv[3]],
                      max_age_s=10 ** 9)
print(f"{st.joined}|{st.fields['model'].value}")
PYEOF
)
assert "with the threshold neutralised the very same fixture IS served" \
  "True|claude-opus-5" "$UNGUARDED"

echo
echo "=== ATTRIBUTION: the recorded cwd, never the directory slug ==="
# Every fixture lives under projects/-fixture-session, a slug that is NOT derived from any cwd
# it records. A module that re-derived the slug would find nothing at all.
assert "a transcript whose records carry the cwd is found under a mismatched slug" "True" \
  "$(ask main "str(st.joined)")"
assert "the payload names the heuristic it joined on" "cwd + newest mtime" \
  "$(ask main "st.attribution.split(chr(40))[0].strip()")"
NOCWD=$("$PY" - "$HERE/../server" "$FIXCFG" <<'PYEOF'
import sys
sys.path.insert(0, sys.argv[1])
import server_agentstate as sas
st = sas.agent_state("fixture-session", cwd="/no/such/cwd/anywhere", roots=[sys.argv[2]])
print(f"{st.fields['model'].reason.split(':')[0].strip()}|{len(st.fields)}|"
      f"{'clean' if all(f.kind == 'absent' and f.reason and f.source_path for f in st.fields.values()) else 'dirty'}")
PYEOF
)
assert "a cwd no transcript records is refused by name, not guessed at" \
  "no_transcript_for_cwd|7|clean" "$NOCWD"

echo
echo "=== EVERY FIELD: a value or a named absence, with read_at AND source_path ==="
SHAPE=$("$PY" - "$HERE/../server" "$SESSION/main" "$FIXCFG" <<'PYEOF'
import sys
sys.path.insert(0, sys.argv[1])
import server_agentstate as sas
st = sas.agent_state("fixture-session", cwd=sys.argv[2], roots=[sys.argv[3]])
bad = []
for name, f in st.fields.items():
    if f.kind not in ("value", "absent"):
        bad.append(f"{name}:kind")
    if f.kind == "absent" and not f.reason:
        bad.append(f"{name}:no-reason")
    if f.kind == "value" and f.value in (None, ""):
        bad.append(f"{name}:blank-value")
    if not f.read_at or not f.source_path:
        bad.append(f"{name}:no-provenance")
print(",".join(bad) if bad else "clean")
PYEOF
)
assert "no field is blank, unprovenanced, or of an unknown kind" "clean" "$SHAPE"

echo
echo "=== THE TOOL'S OWN TOKEN TOTAL IS NAMED ABSENT, NEVER APPROXIMATED ==="
assert "tokens_tool_reported is a named absence, not a number" "absent" \
  "$(ask main "st.fields['tokens_tool_reported'].kind")"
assert "its reason names why rather than approximating" "True" \
  "$(ask main "str(st.fields['tokens_tool_reported'].reason.startswith('tool_token_totals_not_obtainable'))")"

echo
echo "=== THE ROUTE, OVER REAL HTTP, AGAINST THE SAME FIXTURE ==="
# A tmux session in the fixture's own repo so the route resolves a REAL pane cwd, a fixture
# server on its own port, and CLAUDE_CONFIG_DIR pointed at the fixture — the per-domain
# config dir the module honours, exercised this time across the process boundary.
NAME="${PREFIX}session"
tmux new-session -d -s "$NAME" -c "$SESSION/main"
# shellcheck source=/dev/null
source "$HERE/harness-rung.sh"
if ! PORT="$(harness_port)"; then
  echo "  FAIL  could not allocate a harness port"; exit 1
fi
if IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" CLAUDE_CONFIG_DIR="$FIXCFG" \
     "$HERE/../server/iahp-server.sh" start >/dev/null 2>&1; then
  STARTED=1
fi
if [[ "$STARTED" == 1 ]]; then
  BODY="$(curl -s --max-time 10 "http://127.0.0.1:$PORT/sessions/$NAME/agent")"
  R="$(BODY="$BODY" "$PY" - <<'PYEOF'
import json, os
b = json.loads(os.environ["BODY"])
f = b["fields"]
print("~".join([
    str(f["model"]["value"]),
    str(f["reasoning_effort"]["value"]),
    str(f["tokens"]["detail"]["total"]),
    str(f["branch"]["value"]),
    str(f["last_message"]["value"]),
    str(f["prompt"]["value"]),
    str(f["tokens_tool_reported"]["kind"]),
    "yes" if all(x.get("read_at") and x.get("source_path") for x in f.values()) else "no",
    str(b["joined"]),
]))
PYEOF
)"
  echo "    GET /sessions/$NAME/agent ->"
  IFS='~' read -r R_MODEL R_EFFORT R_TOK R_BRANCH R_LAST R_PROMPT R_TOOL R_PROV R_JOINED <<< "$R"
  echo "      model=$R_MODEL effort=$R_EFFORT tokens=$R_TOK branch=$R_BRANCH"
  echo "      last_message=$R_LAST"
  echo "      prompt=$R_PROMPT | tool tokens=$R_TOOL | provenance=$R_PROV | joined=$R_JOINED"
  assert "the route serves the model off the fixture" "claude-opus-5" "$R_MODEL"
  assert "the route serves reasoning effort" "high" "$R_EFFORT"
  assert "the route serves the deduped token total" "130" "$R_TOK"
  assert "the route serves the live branch" "feature/agent-surface" "$R_BRANCH"
  assert "the route serves the last message" "third answer" "$R_LAST"
  assert "the route serves the typed prompt, not the blob" \
    "Implement the per-agent surface" "$R_PROMPT"
  assert "the route names the tool's own token total absent" "absent" "$R_TOOL"
  assert "every field off the route carries read_at and source_path" "yes" "$R_PROV"
  assert "the route reports the session as joined" "True" "$R_JOINED"

  BODY2="$(curl -s --max-time 10 "http://127.0.0.1:$PORT/sessions/$NAME/agent?prompt=-1")"
  R2="$(BODY="$BODY2" "$PY" - <<'PYEOF'
import json, os
print(json.loads(os.environ["BODY"])["fields"]["prompt"]["value"])
PYEOF
)"
  assert "?prompt=-1 reaches the last typed prompt through the route" \
    "and the prompt selector reaches the second one" "$R2"

  BADCODE="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 \
    "http://127.0.0.1:$PORT/sessions/$NAME/agent?prompt=notanint")"
  assert "?prompt=notanint is a bad_request, not a silent default" "400" "$BADCODE"

  UNKNOWN="$("$PY" - <<PYEOF
import json, urllib.request
with urllib.request.urlopen("http://127.0.0.1:$PORT/sessions/${PREFIX}nosuchseat/agent",
                            timeout=10) as r:
    b = json.load(r)
print(f"{b['joined']}|{b['fields']['model']['kind']}|"
      f"{b['fields']['model']['reason'].split(':')[0]}")
PYEOF
)"
  echo "    GET /sessions/${PREFIX}nosuchseat/agent -> $UNKNOWN"
  assert "a session with no pane is refused by name, not served blank" \
    "False|absent|no_pane_cwd" "$UNKNOWN"
else
  assert "the fixture server started" "started" "start failed on port $PORT — see the server log"
fi

echo
echo "  ${PASSED} passed, ${FAILED} failed."
[[ "$FAILED" -eq 0 ]]