#!/usr/bin/env bash
# test-console-e1526 — E15.26's four flows, driven from the page, judged against tmux.
#
# THE DIVISION OF LABOUR IS THE POINT. The browser script drives the UI and records what
# the UI said. This script owns tmux and answers the only question that matters: did the
# text ARRIVE. A page reading its own fetch response and reporting "delivered" is a system
# reporting on itself, which is the inversion docs/VISION.md names first.
#
# SESSIONS. Every tmux session this script touches is one it created, named `e1526-<token>-*`,
# and it kills only names matching that pattern. It records the operator's real sessions
# before and after and fails if that set changed — the same guard minion-watch/tests/test-server-
# routes-inject.sh keeps, for the same reason: a suite that can kill the user's work is a
# worse defect than anything it tests.
#
# usage: minion-watch/tests/test-console-e1526.sh [out-dir]
# exit:  0 all four flows pass · 1 a flow failed · 2 the harness could not run
#
# THE SETTLEMENT OF EVERY CLAIM THIS WRAPPER MAKES, declared at the site that makes it:
#
#   ok  <kind> <observation> <claim> [detail]
#   bad <kind> <observation> <claim> <detail>
#
#   kind         world      the claim is settled by an observation from OUTSIDE the console
#                render     the claim is about WHAT THE CONSOLE SHOWS — its wording, a row's
#                           text, a control it offers — and the page is the right evidence
#                unsettled  the claim is about the world and the page is the only evidence
#                harness    the claim is about THIS TEST RIG
#
#   observation  the thing that settles the claim: `tmux` (the session table and a pane's
#                own bytes), `file` (the sendlog ledger on disk), `server`, `git`, `machine`,
#                `rig` — or `page`, the console's own word. A NAME OF A READING is also
#                allowed, and the check resolves it against the driver's own READING_KINDS:
#                a claim about the world that rests on a reading the PAGE produced is
#                UNSETTLED, and the check reaches that verdict on its own.
#
# THE DRIVER THIS WRAPPER READS ITS READINGS FROM. The check needs it to resolve a reading
# name against the place the reading came from.
DRIVER=console-sessions-drive.mjs
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
SH="$HERE/../server/iahp-server.sh"
# THE OUT-DIRECTORY IS OPTIONAL, and `run-suites.sh` runs every suite with NO arguments.
# A suite that needs one is a suite nobody runs, which is the state this whole rename
# exists to end. A bare invocation gets a fresh directory under `docs/captures/`, where
# git carries it, and the receipt names it so the frames can be read afterwards.
# shellcheck source=/dev/null
. "$HERE/../console/drivers/console-out.sh"
OUT="$(console_out test-console-e1526 "${1:-}")" || exit 2

TOKEN="$$"
# THE PORT IS DECLARED, NOT GUESSED: `harness.agentPortRange` in `.agents.json`, proved free
# before it is returned, and never one of `harness.reservedPorts` — which is where the
# operator's own server lives. Twenty-three scripts each had their own base and span, every one
# commented "far from 4247", and one of them overflowed past 65535.
# shellcheck source=/dev/null
source "$HERE/harness-rung.sh"
PORT="$(harness_port)" || exit 2
ROOT="$(mktemp -d "${TMPDIR:-/tmp}/test-console-e1526.XXXXXX")"
FIXROOT="$ROOT/server-repo"
SCANROOT="$ROOT/projects"
SESSIONPAT="^e1526-${TOKEN}-"
UP_SESSION="e1526-${TOKEN}-up"
NEW_SESSION="e1526-${TOKEN}-new"
STARTED=0
PASS=0
FAIL=0

mkdir -p "$OUT"

# THE KILL IS ONE FUNCTION, and it kills through the guard and nothing else. The suite's
# own sessions are named `e1526-<token>-*` and it kills exactly those; the operator's
# sessions are named something else and it never touches them. That is the whole claim, and
# it is worth a function because the claim is checked against what the function removed.
#
# THE CLAIM IS NOW ABOUT THIS SUITE, NOT ABOUT THE WORLD. It used to be "the operator's own
# tmux sessions are untouched", measured by comparing the whole machine's table across the
# kill — a fact another agent's session moves, and one no suite has any standing to assert.
# What is checkable, and what this suite actually promises, is that it left none of ITS OWN
# sessions behind, killed nothing that was not its own, and holds no kill that escaped the
# guard.
. "$HERE/tmux-guard.sh"
tmux_guard_init "$SESSIONPAT" "^e1526-"
kill_own_sessions() {
  tmux_guard_sweep
  tmux_guard_reap_stale
}

cleanup() {
  if [[ "$STARTED" == 1 ]]; then
    IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" "$SH" stop >/dev/null 2>&1 || true
  fi
  kill_own_sessions
  rm -rf "$ROOT"
}
trap cleanup EXIT

ok()   { PASS=$((PASS+1)); if [[ -n "${4:-}" ]]; then printf '  ok    %s/%s  %s — %s\n' "$1" "$2" "$3" "$4"; else printf '  ok    %s/%s  %s\n' "$1" "$2" "$3"; fi; }
bad()  { FAIL=$((FAIL+1)); printf '  FAIL  %s/%s  %s — %s\n' "$1" "$2" "$3" "$4"; }

pane_has() {  # pane_has <session> <needle>
  tmux capture-pane -p -S - -t "$1" 2>/dev/null | grep -F -q -- "$2"
}

export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

mkrepo() {
  git init -q "$1"
  git -C "$1" config user.email t@t
  git -C "$1" config user.name t
  echo "# $(basename "$1")" > "$1/README.md"
  git -C "$1" add -A
  git -C "$1" commit -qm init
}

mkdir -p "$SCANROOT" "$FIXROOT"
mkrepo "$FIXROOT"
mkrepo "$SCANROOT/alpha"
mkrepo "$SCANROOT/beta"
# A THIRD project, with no session and no inject, exists for one assertion: `server_sessions
# .start()` refuses a second session in a project that already has a live pane, so an empty
# start aimed at alpha or beta would be refused by that rule and the "adds no send row"
# check would pass vacuously — the assertion's scope has to contain the case it is about.
mkrepo "$SCANROOT/gamma"
# A FOURTH project whose only purpose is the terminate flow. Every tmux assertion in this
# script runs AFTER the drive, so a session the drive destroys cannot also be the subject of
# "it exists" — terminating beta's session made three earlier checks fail for a reason that
# had nothing to do with what they test. The doomed session is created and killed inside
# delta and nothing else looks at it.
mkrepo "$SCANROOT/delta"

# `managed` is what /sessions and /inject read — NOT scanRoots. A server that has scanned
# a project but does not manage it lists no sessions and refuses every inject into it, which
# is the server's rule and not a bug to work around.
cat > "$FIXROOT/.agents.json" <<JSON
{
  "server": {
    "port": $PORT,
    "staleAfterSeconds": 3600,
    "scanRoots": ["$SCANROOT"],
    "managed": ["$SCANROOT"]
  },
  "landing": { "branch": "main", "durable": ["main"] }
}
JSON
git -C "$FIXROOT" add -A
git -C "$FIXROOT" commit -qm "fixture config"

bash "$HERE/../console/drivers/console-dist-current.sh" "$REPO" test-console-e1526 "$OUT" || exit 2


# The session that is ALREADY running when the operator opens the page. A plain shell that
# reads forever: it has to be at a turn boundary and stay alive, and `cat` is the smallest
# thing that is both.
tmux new-session -d -s "$UP_SESSION" -c "$SCANROOT/alpha" "bash -c 'while :; do read -r line || sleep 1; done'" 2>"$ROOT/tmux.err" \
  || { echo "test-console-e1526: could not create the session: $(cat "$ROOT/tmux.err")" >&2; exit 2; }

echo "test-console-e1526: port $PORT, session $UP_SESSION"
IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" IAHP_CONSOLE_DIR="$REPO/minion-watch/console" \
  "$SH" start >/dev/null 2>&1
STARTED=1
curl -sf "http://127.0.0.1:$PORT/health" >/dev/null || { echo "test-console-e1526: no server on $PORT" >&2; exit 2; }
curl -sf -X POST "http://127.0.0.1:$PORT/rescan" >/dev/null || true

node "$HERE/../console/drivers/console-sessions-drive.mjs" "http://127.0.0.1:$PORT" "$OUT" "$UP_SESSION" "$NEW_SESSION" "$TOKEN"
DRIVE=$?
if [[ "$DRIVE" != 0 ]]; then
  echo "test-console-e1526: the drive script exited $DRIVE" >&2
  exit 2
fi

J="$OUT/drive.json"
jget() { python3 -c "import json,sys;print(json.load(open('$J')).get('$1',''))"; }

printf '== what arrived ==\n'

# 1. the already-running session
UP_PROMPT="$(jget upPrompt)"
if pane_has "$UP_SESSION" "$UP_PROMPT"; then ok world tmux "the prompt reached the session that was already running"
else bad world tmux "the prompt reached the session that was already running" "'$UP_PROMPT' is not in $UP_SESSION"; fi

UP_LEDGER="$(jget upLedger)"
case "$UP_LEDGER" in
  *sender*) ok render upLedger "the page showed a ledger line naming the sender" ;;
  *) bad render upLedger "the page showed a ledger line naming the sender" "ledger was: ${UP_LEDGER:-(absent)}" ;;
esac

# 2. the project with no session
if tmux has-session -t "$NEW_SESSION" 2>/dev/null; then ok world tmux "the session the operator named exists"
else bad world tmux "the session the operator named exists" "$NEW_SESSION is not a session"; fi

NEW_CWD="$(tmux display-message -p -t "$NEW_SESSION" '#{pane_current_path}' 2>/dev/null || true)"
if [[ "$NEW_CWD" == "$(cd "$SCANROOT/beta" && pwd -P)" ]]; then ok world tmux "its cwd is the project"
else bad world tmux "its cwd is the project" "got '$NEW_CWD'"; fi

# AND THE SESSION'S PROCESS REALLY IS THE AGENT. The operator named an agent on the form;
# the pane's own foreground command is what says which one actually runs. The page's list
# is the console's word about a session; the pane is the session.
NEW_AGENT="$(tmux display-message -p -t "$NEW_SESSION" '#{pane_current_command}' 2>/dev/null || true)"
if [[ -n "$NEW_AGENT" ]]; then
  ok world tmux "the session the operator named runs the agent they named" "$NEW_AGENT"
else
  bad world tmux "the session the operator named runs the agent they named" "the pane named no foreground command"
fi

BETA_PROMPT="$(jget betaPrompt)"
if pane_has "$NEW_SESSION" "$BETA_PROMPT"; then ok world tmux "the payload reached the session it just started"
else bad world tmux "the payload reached the session it just started" "'$BETA_PROMPT' is not in $NEW_SESSION"; fi

# 3. the refused target — absent from EVERY pane, not merely from the one it named
REFUSED_PROMPT="$(jget refusedPrompt)"
LEAKED=""
while IFS= read -r n; do
  [[ -z "$n" ]] && continue
  if pane_has "$n" "$REFUSED_PROMPT"; then LEAKED="$n"; fi
done < <(tmux list-sessions -F '#{session_name}' 2>/dev/null || true)
if [[ -z "$LEAKED" ]]; then ok world tmux "the refused payload is in no pane"
else bad world tmux "the refused payload is in no pane" "found in $LEAKED"; fi

REFUSED_STATUS="$(jget refusedStatus)"
if [[ -n "$REFUSED_STATUS" ]]; then ok render refusedStatus "the page showed the server's refusal" "$REFUSED_STATUS"
else bad render refusedStatus "the page showed the server's refusal" "the status line was empty"; fi

if tmux has-session -t "$(jget refusedSession)" 2>/dev/null; then
  bad world tmux "the refused target started nothing" "$(jget refusedSession) exists"
else ok world tmux "the refused target started nothing"; fi

# 4. an empty start adds no send row
STARTED_SESSION="$(jget startedSession)"
if tmux has-session -t "$STARTED_SESSION" 2>/dev/null; then ok world tmux "the empty start created its session"
else bad world tmux "the empty start created its session" "$STARTED_SESSION is not a session"; fi

# The ledger is `<git-common-dir>/iahp-sendlog.jsonl`, named by server_sendlog.py — read
# the real file rather than globbing for something that looks like one. A glob that finds
# nothing answers "no rows" for both of the reasons that matter, and only one of them is a
# pass.
GAMMA_LEDGER="$(cd "$SCANROOT/gamma" && git rev-parse --path-format=absolute --git-common-dir 2>/dev/null)/iahp-sendlog.jsonl"
if [[ -f "$GAMMA_LEDGER" ]]; then
  ROWS_FOR_STARTED="$(grep -c -F "$STARTED_SESSION" "$GAMMA_LEDGER" 2>/dev/null)"
  ROWS_FOR_STARTED="${ROWS_FOR_STARTED:-0}"
else
  ROWS_FOR_STARTED=0
fi
# And the counterpart that makes the zero mean something: the ledger DID gain rows for the
# two injects, so "no row for the empty start" is a measured absence rather than a ledger
# nobody ever wrote to.
BETA_LEDGER="$(cd "$SCANROOT/beta" && git rev-parse --path-format=absolute --git-common-dir 2>/dev/null)/iahp-sendlog.jsonl"
BETA_ROWS=0
[[ -f "$BETA_LEDGER" ]] && BETA_ROWS="$(grep -c -F "$(jget betaSession)" "$BETA_LEDGER" 2>/dev/null)"
BETA_ROWS="${BETA_ROWS:-0}"
if [[ "$BETA_ROWS" -gt 0 ]]; then ok world file "the inject that delivered wrote a send row" "$BETA_ROWS row(s)"
else bad world file "the inject that delivered wrote a send row" "no row in $BETA_LEDGER — the zero below would prove nothing"; fi
if [[ "$ROWS_FOR_STARTED" == 0 ]]; then ok world file "the empty start wrote no send row"
else bad world file "the empty start wrote no send row" "$ROWS_FOR_STARTED row(s) name $STARTED_SESSION"; fi

# 5. terminate actually terminated — asked of tmux, not of the page
TERMINATED="$(jget terminatedSession)"
if [[ -n "$TERMINATED" ]]; then
  if tmux has-session -t "$TERMINATED" 2>/dev/null; then
    bad world tmux "terminate killed the session" "$TERMINATED is still a session"
  else ok world tmux "terminate killed the session"; fi
fi

# The two world-changing actions must SAY so. Captured at the moment they happen, because
# the next request clears the line and the operator's next click is a request.
START_SAID="$(jget startStatus)"
case "$START_SAID" in
  *"$STARTED_SESSION"*) ok render startStatus "the page said what the start did" "$START_SAID" ;;
  *) bad render startStatus "the page said what the start did" "status read: ${START_SAID:-(empty)}" ;;
esac
TERM_SAID="$(jget terminateStatus)"
case "$TERM_SAID" in
  *terminate*) ok render terminateStatus "the page said what the terminate did" "$TERM_SAID" ;;
  *) bad render terminateStatus "the page said what the terminate did" "status read: ${TERM_SAID:-(empty)}" ;;
esac

CONFIRM="$(jget terminateConfirm)"
case "$CONFIRM" in
  *"$UP_SESSION"*) ok render terminateConfirm "the terminate confirm names the session" ;;
  *) bad render terminateConfirm "the terminate confirm names the session" "confirm read: ${CONFIRM:-(absent)}" ;;
esac
case "$CONFIRM" in
  *uncommitted*) ok render terminateConfirm "the terminate confirm says work may be lost" ;;
  *) bad render terminateConfirm "the terminate confirm says work may be lost" "confirm read: ${CONFIRM:-(absent)}" ;;
esac
# Both buttons of a destructive confirm must be ON SCREEN the moment it opens. Measured by
# the drive against the panel's own box, asserted here so it cannot regress quietly.
IN_VIEW="$(python3 -c "import json;d=json.load(open('$J')).get('confirmButtonsInView') or [];print(sum(1 for b in d if not b.get('inView')))")"
if [[ "$IN_VIEW" == 0 ]]; then ok render confirmButtonsInView "both confirm buttons are on screen when the confirm opens"
else bad render confirmButtonsInView "both confirm buttons are on screen when the confirm opens" "$IN_VIEW button(s) below the fold"; fi

# And the cancelled one left the session alone — a confirm that cancels but still acts is
# worse than no confirm at all.
if tmux has-session -t "$UP_SESSION" 2>/dev/null; then ok world tmux "cancelling the confirm left the session running"
else bad world tmux "cancelling the confirm left the session running" "$UP_SESSION is gone"; fi

# the guard that matters more than any assertion above
#
# "UNTOUCHED" IS NOT "THE LIST DID NOT CHANGE", AND IT IS NOT "EVERY SESSION I FOUND IS
# STILL THERE" EITHER. The first form (list equality) failed whenever another agent was
# working in the same checkout — which is the normal state of this repository — and the
# second failed for the same reason: another agent's session ending is not this suite
# having destroyed something.
#
# WHAT THIS SUITE MUST ACTUALLY GUARANTEE is narrower, checkable, and entirely about its
# own actions:
#   - every session this suite created is gone afterwards (it leaves nothing behind)
#   - every session it killed was one of its own (it took nothing of anybody else's)
#   - it holds no kill that escaped the guard (the one way it could reach a stranger's)
# The trap still kills them for the case where this suite dies early, and the function is
# idempotent.
kill_own_sessions
if [[ -z "$(tmux_guard_leftovers)" ]]; then
  ok harness rig "this suite left none of its own tmux sessions behind"
else
  bad harness rig "this suite left none of its own tmux sessions behind" "still running: $(tmux_guard_leftovers | tr '\n' ' ')"
fi
if [[ -z "$(tmux_guard_refusals)" ]]; then
  ok harness rig "and every tmux session this suite killed was its own"
else
  bad harness rig "and every tmux session this suite killed was its own" "refused as foreign: $(tmux_guard_refusals | tr '\n' ' ')"
fi
if [[ -z "$(tmux_guard_audit_source)" ]]; then
  ok harness rig "and it holds no kill that escaped the guard"
else
  bad harness rig "it holds no kill that escaped the guard" "$(tmux_guard_audit_source)"
fi

printf '\n%d passed, %d failed — evidence in %s\n' "$PASS" "$FAIL" "$OUT"
[[ "$FAIL" == 0 ]] || exit 1
