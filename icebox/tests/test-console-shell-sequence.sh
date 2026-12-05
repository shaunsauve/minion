#!/usr/bin/env bash
# test-console-shell-sequence — E18.2's flow: the whole shell, walked once, judged as a strip.
#
#   test-console-shell-sequence.sh <out-dir>   builds two throwaway projects, walks all eleven
#                                         domains in one page, asserts the sequence holds
#
# exit:  0 every check passes · 1 a check failed · 2 the harness could not run · 3 rung absent
#
# NOT NUMBERED LIKE ITS SIBLINGS, deliberately. `test-console-e1801.sh` and `test-console-e1802.sh` are
# E18.1's two domain harnesses, so the next free number would read as E18.3's. This one is named
# for its subject because its subject is the shell rather than a part.
#
# WHAT A SEQUENCE CAN CHECK THAT ELEVEN FRAMES CANNOT. Three things, and they are the three
# assertions here that no existing console harness makes:
#   - a count on Home and the rows on the screen that count sends you to are ONE fact, and this
#     compares them to each other AND to the reaper, so a page agreeing with itself is not enough;
#   - a click has a consequence, and the consequence has to be in the NEXT frame;
#   - crossing the shell and coming back does not change what a screen said.
#
# GROUND TRUTH IS NEVER THE PAGE. The expected board count comes from the fixture's own TODO
# file, which this script wrote; the expected worktree count comes from `worktree-reap.sh`
# directly. Comparing one reading of the server against another reading of the server would
# agree with any bug the two shared.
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
OUT="$(console_out test-console-shell-sequence "${1:-}")" || exit 2
PY="${PYTHON_UNDER_TEST:-python3}"

# THE PORT IS DECLARED, NOT GUESSED: `harness.agentPortRange` in `.agents.json`, proved free
# before it is returned, and never one of `harness.reservedPorts` — which is where the
# operator's own server lives. Twenty-three scripts each had their own base and span, every one
# commented "far from 4247", and one of them overflowed past 65535.
# shellcheck source=/dev/null
source "$HERE/harness-rung.sh"
PORT="$(harness_port)" || exit 2
ROOT="$(mktemp -d "${TMPDIR:-/tmp}/console-shell-seq.XXXXXX")"
FIXROOT="$ROOT/server-repo"
SCANROOT="$ROOT/projects"
PROJECT=alpha
PASS=0; FAIL=0; STARTED=0

cleanup() {
  if [[ "$STARTED" == 1 ]]; then
    IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" "$SH" stop >/dev/null 2>&1 || true
  fi
  rm -rf "$ROOT"
}
trap cleanup EXIT

ok()  { PASS=$((PASS+1)); printf '  ok    %s\n' "$1"; }
bad() { FAIL=$((FAIL+1)); printf '  FAIL  %s — %s\n' "$1" "$2"; }

export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

mkrepo() {
  git init -q -b main "$1"; git -C "$1" config user.email t@t; git -C "$1" config user.name t
  echo seed > "$1/f"; git -C "$1" add -A; git -C "$1" commit -qm init
}

mkdir -p "$SCANROOT" "$FIXROOT"
mkrepo "$FIXROOT"
mkrepo "$SCANROOT/$PROJECT"
# A SECOND PROJECT, so the switcher has something to choose between and "the project did not
# change under me" is a falsifiable claim rather than a tautology on a one-project server.
mkrepo "$SCANROOT/beta"

# THE BOARD'S GROUND TRUTH IS THIS FILE. Three queued cards and one done, so the queued count
# the page shows can be wrong in both directions — a page that counted every card would read 4.
mkdir -p "$SCANROOT/$PROJECT/docs"
cat > "$SCANROOT/$PROJECT/docs/TODO.md" <<'MD'
# TODO — alpha

## Queued Work

- [ ] **T-SEQ-ONE — the first card, and the one this flow selects.**
- [ ] **T-SEQ-TWO — a second card, so selection has somewhere to move to.**
- [ ] **T-SEQ-THREE — a third, so the queued count is not one.**
- [x] **T-SEQ-DONE — a finished card, which the queued count must not include.**
MD
git -C "$SCANROOT/$PROJECT" add -A
git -C "$SCANROOT/$PROJECT" commit -qm "a board with cards"

# AND A REAPABLE BRANCH, so Home's worktree count is non-zero. A zero on both sides of that
# comparison would pass with the count hardcoded to 0, which is the vacuous pass this fixture
# exists to make impossible.
git -C "$SCANROOT/$PROJECT" checkout -q -b spent/landed-work main
echo more > "$SCANROOT/$PROJECT/f2"
git -C "$SCANROOT/$PROJECT" add -A
git -C "$SCANROOT/$PROJECT" commit -qm "work that landed"
git -C "$SCANROOT/$PROJECT" checkout -q main
git -C "$SCANROOT/$PROJECT" merge -q --no-ff spent/landed-work -m "land it"

A_PATH="$(cd "$SCANROOT/$PROJECT" && pwd -P)"
B_PATH="$(cd "$SCANROOT/beta" && pwd -P)"

cat > "$FIXROOT/.agents.json" <<JSON
{"server":{"port":$PORT,"staleAfterSeconds":3600,"scanRoots":["$SCANROOT"],
  "managed":["$A_PATH","$B_PATH"]},
 "landing":{"branch":"main","durable":["main"]}}
JSON
git -C "$FIXROOT" add -A
git -C "$FIXROOT" commit -qm "fixture config"

bash "$HERE/../console/drivers/console-dist-current.sh" "$REPO" test-console-shell-sequence "$OUT" || exit 2

echo "test-console-shell-sequence: port $PORT"
IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" IAHP_CONSOLE_DIR="$REPO/minion-watch/console" \
  "$SH" start >/dev/null 2>&1
STARTED=1
BASE="http://127.0.0.1:$PORT"
curl -sf -H 'X-Iahp-Source: harness' "$BASE/health" >/dev/null \
  || { echo "test-console-shell-sequence: no server on $PORT" >&2; exit 2; }
curl -sf -X POST -H 'X-Iahp-Source: harness' "$BASE/rescan" >/dev/null

health_pid() {
  curl -sf -H 'X-Iahp-Source: harness' "$BASE/health" \
    | "$PY" -c 'import json,sys;print(json.load(sys.stdin).get("pid",""))'
}
PID_BEFORE="$(health_pid)"

node "$HERE/../console/drivers/console-shell-drive.mjs" "$BASE" "$OUT" "$PROJECT"
rc=$?
[[ "$rc" -eq 3 ]] && { echo "test-console-shell-sequence: the capture rung is unavailable — THE GATE DID NOT RUN, which is a failure here" >&2; exit 2; }

PID_AFTER="$(health_pid)"

J="$OUT/drive.json"
[[ -s "$J" ]] || { echo "test-console-shell-sequence: the driver left no drive.json" >&2; exit 2; }

# One python per question, each printing one value — the step list is a list of dicts and
# awk-ing JSON is how a harness starts agreeing with malformed evidence.
q() { "$PY" -c "
import json
d = json.load(open('$J'))
steps = d['steps']
by_action = {s['action']: s for s in steps}
print($1)"; }

echo "== the shell as one strip =="

# 1. ALL ELEVEN DOMAINS ARE IN THE NAV. docs/DESIGN.md § Shell sketches ten and names Setup as
#    the eleventh; a domain missing from the nav is unreachable regardless of how it renders.
EXPECTED_DOMAINS="home setup board sessions servers worktrees apocrypha schedule connectors laya usage"
NAV="$(q "' '.join(by_action['land-home'].get('navDomains') or [])")"
MISSING=""
for d in $EXPECTED_DOMAINS; do
  case " $NAV " in *" $d "*) ;; *) MISSING="$MISSING $d" ;; esac
done
if [[ -z "$MISSING" ]]; then ok "all eleven domains are in the nav"
else bad "all eleven domains are in the nav" "missing:$MISSING (nav reads: $NAV)"; fi

# 2. AND EVERY ONE WAS ACTUALLY STOOD ON. A nav entry that does not open its domain reads as
#    present and is not reachable, which is the failure a nav-only check cannot see.
VISITED="$(q "' '.join(sorted({s['domain'] for s in steps if s.get('domain')}))")"
UNVISITED=""
for d in $EXPECTED_DOMAINS; do
  case " $VISITED " in *" $d "*) ;; *) UNVISITED="$UNVISITED $d" ;; esac
done
if [[ -z "$UNVISITED" ]]; then ok "and the walk stood on every one of them ($(q "len(steps)") steps)"
else bad "the walk stood on every domain" "never reached:$UNVISITED"; fi

# 3. EVIDENCE INTEGRITY: one server process behind every frame. E15.17's first L0 verdict failed
#    here — frames from two pids cannot show a click and its consequence.
if [[ -n "$PID_BEFORE" && "$PID_BEFORE" == "$PID_AFTER" ]]; then
  ok "every frame came from ONE server process (pid $PID_BEFORE)"
else bad "every frame came from one server process" "pid $PID_BEFORE before, $PID_AFTER after"; fi

echo "== a count on one screen and the rows on the next are one fact =="

# 4. THE REAPER IS THE GROUND TRUTH, not the page. Both the Home count and the Worktrees rows
#    are compared against it, so a page that is internally consistent and wrong fails.
REAP_ROWS="$(bash "$HERE/worktree-reap.sh" "$A_PATH" --porcelain 2>/dev/null | grep -c . || true)"
REAP_BRANCH="$(bash "$HERE/worktree-reap.sh" "$A_PATH" --porcelain 2>/dev/null \
  | awk -F'\t' '$2=="reapable"{print $3; exit}')"
[[ "${REAP_ROWS:-0}" -ge 1 ]] || {
  echo "  ABORT  the reaper found nothing in the fixture — the count comparison would be 0 == 0" >&2
  exit 1; }

HOME_COUNTS="$(q "' | '.join(by_action['land-home'].get('cardCounts') or [])")"
WT_ROWS="$(q "by_action['click-worktrees-count']['rows']")"
WT_DOMAIN="$(q "by_action['click-worktrees-count']['domain']")"

if [[ "$WT_DOMAIN" == "worktrees" ]]; then ok "clicking the worktree count on Home lands on Worktrees"
else bad "clicking the worktree count lands on Worktrees" "landed on '$WT_DOMAIN'"; fi

if [[ "$WT_ROWS" == "$REAP_ROWS" ]]; then
  ok "and the rows it lands on are the reaper's own rows ($REAP_ROWS)"
else bad "the rows it lands on are the reaper's own rows" "page $WT_ROWS, reaper $REAP_ROWS"; fi

# The Home count itself, read out of the card's own text rather than inferred from where the
# click landed. `q` prints one expression, so the picking-apart happens here.
HOME_WT="$(printf '%s\n' "$HOME_COUNTS" | tr '|' '\n' | awk '/worktree/{gsub(/[^0-9]/,"");print;exit}')"
if [[ -n "$HOME_WT" && "$HOME_WT" == "$REAP_ROWS" ]]; then
  ok "and Home had said the same number before the click ($HOME_WT)"
else bad "Home's worktree count agrees with the reaper" "Home read '$HOME_WT', reaper $REAP_ROWS (counts: $HOME_COUNTS)"; fi

echo "== a click has a consequence, and it is in the next frame =="

# 5. THE DETAIL IS ABOUT THE ROW THAT WAS CLICKED, and that is a claim about TWO frames: the
#    branch is absent from the detail before the click and present after it. A contains-check on
#    the after-frame alone passes while the pane shows a stale selection, and the detail's first
#    line is the word "Detail" on every screen, so neither settles it on its own.
DETAIL_BEFORE="$(q "by_action['click-worktrees-count'].get('detailText', '')")"
DETAIL_AFTER="$(q "by_action.get('select-worktree-row', {}).get('detailText', '')")"
if [[ -z "${REAP_BRANCH:-}" ]]; then
  bad "selecting a worktree row puts that branch in the detail" "the reaper named no reapable branch to look for"
elif [[ "$DETAIL_BEFORE" == *"$REAP_BRANCH"* ]]; then
  bad "the detail named the branch BEFORE anything was selected" "it already read '$DETAIL_BEFORE'"
elif [[ "$DETAIL_AFTER" == *"$REAP_BRANCH"* ]]; then
  ok "selecting a worktree row brings $REAP_BRANCH into a detail that did not name it before"
else bad "selecting a worktree row puts that branch in the detail" \
  "after the click the detail reads '$DETAIL_AFTER'"; fi

# 6. THE BOARD'S QUEUED COUNT COMES FROM THE FILE THIS SCRIPT WROTE: three queued, one done.
BOARD_ROWS="$(q "by_action['open-board']['rows']")"
if [[ "$BOARD_ROWS" == 3 ]]; then ok "the board shows the three queued cards and not the done one"
else bad "the board shows the three queued cards" "rendered $BOARD_ROWS rows against 3 queued, 1 done"; fi

# Same two-frame test on the board, against an id this script put in the fixture file.
CARD_BEFORE="$(q "by_action['open-board'].get('detailText', '')")"
CARD_AFTER="$(q "by_action.get('select-board-card', {}).get('detailText', '')")"
if [[ "$CARD_BEFORE" == *T-SEQ-ONE* ]]; then
  bad "the detail named a card BEFORE anything was selected" "it already read '$CARD_BEFORE'"
elif [[ "$CARD_AFTER" == *T-SEQ-ONE* ]]; then
  ok "selecting the first card brings T-SEQ-ONE into a detail that did not name it before"
else bad "selecting a card puts that card in the detail" "after the click the detail reads '$CARD_AFTER'"; fi

echo "== a refusal reaches the status line, and stays there =="

# § Shell: the status line holds the last sentence the server returned, INCLUDING REFUSALS. A
# walk that never gets refused never shows one, and an L0 judge of this strip said so outright —
# it could not judge that clause from fifteen frames. Setting a priority on a task is refused by
# kb itself (§ Board), so this is the design's own refusal rather than a manufactured one.
#
# TWO FRAMES AGAIN: empty before, carrying the sentence after. And the "before" half is what
# catches a background read clearing the line — a liveness poll on a timer once capped every
# refusal's life on screen at ten seconds and wiped some within one.
BEFORE_STATUS="$(q "by_action['select-board-card'].get('status', '')")"
AFTER_STATUS="$(q "by_action.get('refuse-task-priority', {}).get('status', '')")"
if [[ -z "$AFTER_STATUS" ]]; then
  bad "the refusal reaches the status line" "nothing was on the line after the refused write"
elif [[ "$BEFORE_STATUS" == "$AFTER_STATUS" ]]; then
  bad "the refusal reaches the status line" "the line already read '$BEFORE_STATUS' before it"
else
  ok "a refused write puts the server's sentence on the status line: $AFTER_STATUS"
fi

# AND IT SURVIVES THE SHELL'S OWN TRAFFIC. The frame below was taken twelve seconds later with
# nothing touched, so at least one liveness read happened in between: only a request the PERSON
# makes may clear the line. Measured rather than hoped — a poll added for the uptime field once
# capped every server sentence at ten seconds on screen.
NEXT_STATUS="$(q "by_action.get('status-after-a-liveness-tick', {}).get('status', '')")"
if [[ "$NEXT_STATUS" == "$AFTER_STATUS" ]]; then
  ok "and it survives a liveness tick twelve seconds later, with nothing touched"
else
  bad "the refusal survives the shell's own traffic" \
    "after the refusal '$AFTER_STATUS', twelve seconds later '$NEXT_STATUS'"
fi

echo "== crossing the shell and coming back changes nothing =="

# 7. HOME SAYS WHAT IT SAID. A tour is read-only; a count that moved means the page re-derived
#    it differently on the second pass.
FIRST="$(q "' | '.join(by_action['land-home'].get('cardCounts') or [])")"
AGAIN="$(q "' | '.join(by_action['back-home'].get('cardCounts') or [])")"
if [[ -n "$FIRST" && "$FIRST" == "$AGAIN" ]]; then ok "Home's counts are unchanged after the crossing ($FIRST)"
else bad "Home's counts are unchanged after the crossing" "first '$FIRST', again '$AGAIN'"; fi

# 8. AND THE SAME SCREEN, EIGHT CROSSINGS LATER, STILL HAS ITS ROWS.
RETURN_ROWS="$(q "by_action['return-worktrees']['rows']")"
if [[ "$RETURN_ROWS" == "$WT_ROWS" ]]; then ok "Worktrees holds its $WT_ROWS row(s) on the return visit"
else bad "Worktrees holds its rows on the return visit" "$WT_ROWS first, $RETURN_ROWS on return"; fi

echo "== no screen was left mid-read, and every step was photographed =="

# 9. ZERO VS ABSENT, across the whole strip. A step that ended on "reading" is a step whose
#    number means nothing — and on eight of these domains the fixture has no state, so a blank
#    body and a settled empty state are the two things that must not look alike.
MIDREAD="$(q "' '.join(s['action'] for s in steps if s.get('saysReading'))")"
if [[ -z "$MIDREAD" ]]; then ok "no step ended with a screen still saying 'reading'"
else bad "no step ended mid-read" "still reading at: $MIDREAD"; fi

BLANK="$(q "' '.join(s['action'] for s in steps if (s.get('bodyLen') or 0) < 20)")"
if [[ -z "$BLANK" ]]; then ok "and no step ended with an empty body"
else bad "no step ended with an empty body" "nearly blank at: $BLANK"; fi

# 10. THE FRAMES EXIST. A record claiming a strip with no pixels behind it is the one failure
#     that would make a perceptual verdict unaskable, and it is cheap to rule out.
MISSING_FRAMES=""
while IFS= read -r f; do
  [[ -n "$f" ]] || continue
  if [[ ! -s "$OUT/$f" ]]; then MISSING_FRAMES="$MISSING_FRAMES $f"; fi
done < <(q "'\n'.join(s['frame'] for s in steps)")
if [[ -z "$MISSING_FRAMES" ]]; then ok "every step has a frame on disk, named for its action"
else bad "every step has a frame on disk" "missing:$MISSING_FRAMES"; fi

# 11. The driver's own verdict on the page's console. A pageerror during the walk means the
#     frames after it are of a shell that had already broken.
if [[ "$rc" -eq 0 ]]; then ok "the page reported no error or failed request across the walk"
else bad "the page reported no error across the walk" "driver exit $rc — see console-messages.txt"; fi

echo
echo "  $PASS passed, $FAIL failed — evidence in $OUT"
[[ "$FAIL" -eq 0 ]]
