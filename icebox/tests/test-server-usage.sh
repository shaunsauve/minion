#!/usr/bin/env bash
# test-server-usage — E15.24's usage counters are read from the server's own records.
#
# T-SWEEP-4. `server_usage.platform_rows()` hardcoded `"fires": 0` into every platform row
# and labelled it `"no scheduler exists yet — E15.18"`. Both halves were false at once, and
# false ON ONE SCREEN: E15.18 was loaded, the Schedule domain read `live`, a real fire was in
# the append-only send-log, and the same page's own "sends into a non-platform" line found
# that send — while the fires column said zero because no scheduler exists.
#
# So this suite writes scheduled_fire rows through the module that OWNS the ledger and the
# kernel-derived peer constructor that names a fire, then reads the counter back. Nothing
# here asserts a literal: a test that asserts the constant it is removing passes before and
# after the fix, which is the definition of a test that proves nothing.
#
# The python probes are written to FILES rather than piped in through `<<'PY'` inside a
# `$( )`. macOS bash is 3.2, and 3.2 mis-parses a command substitution whose heredoc body
# contains an apostrophe — measured here as "unexpected EOF while looking for matching `''"
# on a body whose only apostrophe was in a comment. A file has no such parser.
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

command -v tmux >/dev/null 2>&1 || { echo "tmux not on PATH — a ledger row needs a real session"; exit 2; }

# fixture-root.sh: refuse a fixture root that is, or is inside, a real checkout
. "$HERE/fixture-root.sh"
. "$HERE/tmux-guard.sh"
TMP="$(fixture_mktemp test-server-usage test-server-usage)" || exit $?
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
PREFIX="usagetest-$$"
FAMILY='usagetest-'
PROJECT="$TMP/project"; RUNTIME="$TMP/runtime"; SESSION="$PREFIX-session"
mkdir -p "$PROJECT" "$RUNTIME"
git init -q -b main "$PROJECT" >/dev/null 2>&1

# THE NAMES THIS SUITE OWNS, AND THE FAMILY IT BELONGS TO. The own prefix is THIS RUN's
# and every assertion is scoped to it — a concurrent run of this same suite has a different
# pid in its names, and a suite that treats another run's live fixture as its own will
# either report a phantom leftover or kill a stranger's fixture. The family is used for one
# thing only: reaping the debris an earlier run left behind when it died abnormally, and
# only when the process that owned it is gone.
tmux_guard_init "$PREFIX-" "$FAMILY"
cleanup(){
  tmux_guard_sweep
  tmux_guard_reap_stale
  rm -rf "$TMP"
}
trap cleanup EXIT
trap 'cleanup; exit 130' INT
trap 'cleanup; exit 143' TERM

tmux new-session -d -s "$SESSION" -c "$PROJECT" bash 2>/dev/null
sleep 0.4
tmux has-session -t "$SESSION" 2>/dev/null || { echo "could not create session $SESSION" >&2; exit 2; }

# ---- probe: write real scheduled_fire rows, then read the counter back -----------
cat > "$TMP/probe_fires.py" <<'PY'
import os, sys
sys.path.insert(0, os.path.join(os.environ["HERE"], "..", "server"))
import server_sendlog as SL, server_usage

project, runtime, session = sys.argv[1], sys.argv[2], sys.argv[3]
st = SL.resolve_session(session)

# One fire into a known platform, and one into a plain shell. Recorded through the module
# that owns the ledger and the constructor that names a fire. test-console-e1524.sh sets the
# same precedent for the same reason: hand-written JSON would be this harness agreeing
# with its own idea of the format rather than with the writer.
for content, fg in (("fire-into-claude", "claude"), ("fire-into-bash", "bash")):
    row = SL.append(st, SL.peer_from_scheduled_fire(), content=content, repo=project)
    SL.settle(row.row_id, "delivered", "synthetic row: counted, never delivered",
              repo=project, foreground=fg)

# ...and one send that is NOT a fire, so a counter that counted every send would not pass.
row = SL.append(st, SL.peer_from_current_process(), content="not-a-fire", repo=project)
SL.settle(row.row_id, "delivered", "synthetic row: an operator own inject",
          repo=project, foreground="claude")

body = server_usage.platform_rows(runtime, repos=[project])


def counted(platform):
    for row in body["platforms"]:
        if row["platform"] == platform:
            return row["counted_here"]
    raise SystemExit("no row for " + platform)


print("CLAUDE_FIRES:%d" % counted("claude")["fires"])
print("CLAUDE_SENDS:%d" % counted("claude")["sends"])
print("GEMINI_FIRES:%d" % counted("gemini")["fires"])
print("TOTAL:%d" % body["scheduled_fires"])
print("NONPLATFORM:%d" % body["fires_into_a_non_platform"].get("bash", 0))
print("WHY:%s" % counted("claude")["fires_counted_from"])
PY

# ---- probe: an empty ledger, so a zero is not read as "impossible" ---------------
cat > "$TMP/probe_empty.py" <<'PY'
import os, subprocess, sys
sys.path.insert(0, os.path.join(os.environ["HERE"], "..", "server"))
import server_usage

os.makedirs(sys.argv[1], exist_ok=True)
subprocess.run(["git", "init", "-q", sys.argv[1]], check=True)
body = server_usage.platform_rows(sys.argv[2], repos=[sys.argv[1]])
claude = [r for r in body["platforms"] if r["platform"] == "claude"][0]["counted_here"]
print("FIRES:%d" % claude["fires"])
print("TOTAL:%d" % body["scheduled_fires"])
print("WHY:%s" % claude["fires_counted_from"])
PY

g(){ sed -n "s/^$1://p" <<<"$2"; }

echo "1. a recorded scheduled fire is counted as a fire, and the number is not a constant"
out="$(HERE="$HERE" "$PY" "$TMP/probe_fires.py" "$PROJECT" "$RUNTIME" "$SESSION" 2>&1)"
is "the platform row counts the fire into it"                 "1" "$(g CLAUDE_FIRES "$out")"
is "a platform with no fire reads zero — and is not the only number on the page" \
  "0" "$(g GEMINI_FIRES "$out")"
is "fires and sends are counted separately, so a fire is not just a send" \
  "2" "$(g CLAUDE_SENDS "$out")"
is "every scheduled fire is counted, wherever it went"        "2" "$(g TOTAL "$out")"
is "a fire into something that is not a platform is named, not dropped" \
  "1" "$(g NONPLATFORM "$out")"

echo
echo "2. the explanation names the actual state, not a condition that ended"
why="$(g WHY "$out")"
case "$why" in
  *"no scheduler exists"*)
    bad "the stale no-scheduler explanation is gone" "a sentence naming what the count is" "$why" ;;
  "") bad "the fires column still carries no explanation at all" "a sentence" "" ;;
  *) ok "the fires column explains what it counts" ;;
esac
has "…and names the ledger field the count is read from" "scheduled_fire" "$why"

echo
echo "3. an empty ledger reads zero WITHOUT claiming anything is impossible"
empty="$(HERE="$HERE" "$PY" "$TMP/probe_empty.py" "$TMP/empty" "$RUNTIME" 2>&1)"
is "no fires recorded reads zero" "0" "$(g FIRES "$empty")"
is "…and the server-wide total agrees" "0" "$(g TOTAL "$empty")"
case "$(g WHY "$empty")" in
  *"no scheduler exists"*)
    bad "the empty-ledger explanation is not the stale one" "a sentence about what has fired" "$(g WHY "$empty")" ;;
  "") bad "the empty ledger gets no explanation at all" "a sentence" "" ;;
  *) ok "a zero says what a zero means here" ;;
esac

echo
echo "4. this suite left nothing of its own behind, and killed nothing that was not its own"
# THE OLD LINE HERE compared the whole machine's tmux table before and after and called the
# two byte-identical — a fact about the WORLD, which another agent's session moved, and which
# reddened this suite ("the real tmux table changed") for a reason that had nothing to do with
# the counters under test. What is true, checkable, and about this suite alone:
#
#   - it left none of its own sessions behind;
#   - every session it killed was one of its own;
#   - it holds no `tmux kill-session` that escaped the guard — the one way a suite could
#     still reach somebody else's session.
tmux_guard_sweep
tmux_guard_reap_stale
is "no session of this suite survives" "" "$(tmux_guard_leftovers)"
is "every tmux session this suite killed was its own" "" "$(tmux_guard_refusals)"
is "this suite issues no raw tmux session-kill of its own" "" "$(tmux_guard_audit_source)"
# AND THE FIXTURE REALLY EXISTED — the scoped fact the old global compare stood in for.
tmux has-session -t "$SESSION" 2>/dev/null
is "the session this suite created is gone" "1" "$?"

echo
echo "  $pass passed, $fail failed."
[[ "$fail" -eq 0 ]]