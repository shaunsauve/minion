#!/usr/bin/env bash
# test-console-e1527 — E15.27's flow, driven from the page, judged against the FILE.
#
# The division is the same one E15.26 keeps: the browser script drives the UI and records
# what the UI said; this script reads `docs/TODO.md` before and after and answers the only
# question that matters — did the priority change land in the file. A page confirming its
# own write proves that an HTTP call returned, not that a line moved.
#
# The repo the rescan is supposed to find is created AFTER the server is already running
# and has already scanned once, so "a rescan shows a repo that was just created" is a
# claim about the rescan rather than about startup.
#
# usage: _shared/test-console-e1527.sh [out-dir]
# exit:  0 every check passes · 1 a check failed · 2 the harness could not run
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/.." && pwd)"
SH="$HERE/iahp-server.sh"
# THE OUT-DIRECTORY IS OPTIONAL, and `run-suites.sh` runs every suite with NO arguments.
# A suite that needs one is a suite nobody runs, which is the state this whole rename
# exists to end. A bare invocation gets a fresh directory under `docs/captures/`, where
# git carries it, and the receipt names it so the frames can be read afterwards.
# shellcheck source=/dev/null
. "$HERE/console-out.sh"
OUT="$(console_out test-console-e1527 "${1:-}")" || exit 2

# THE PORT IS DECLARED, NOT GUESSED: `harness.agentPortRange` in `.agents.json`, proved free
# before it is returned, and never one of `harness.reservedPorts` — which is where the
# operator's own server lives. Twenty-three scripts each had their own base and span, every one
# commented "far from 4247", and one of them overflowed past 65535.
# shellcheck source=/dev/null
source "$HERE/harness-rung.sh"
PORT="$(harness_port)" || exit 2
ROOT="$(mktemp -d "${TMPDIR:-/tmp}/test-console-e1527.XXXXXX")"
FIXROOT="$ROOT/server-repo"
SCANROOT="$ROOT/projects"
NEWPROJ="latecomer"
CARD="T-BOARD-SECOND"
STARTED=0
PASS=0
FAIL=0
mkdir -p "$OUT"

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
  git init -q "$1"
  git -C "$1" config user.email t@t
  git -C "$1" config user.name t
  echo "# $(basename "$1")" > "$1/README.md"
  git -C "$1" add -A
  git -C "$1" commit -qm init
}

mkdir -p "$SCANROOT" "$FIXROOT"
mkrepo "$FIXROOT"
mkrepo "$SCANROOT/early"

cat > "$FIXROOT/.agents.json" <<JSON
{
  "server": { "port": $PORT, "staleAfterSeconds": 3600, "scanRoots": ["$SCANROOT"] },
  "landing": { "branch": "main", "durable": ["main"] }
}
JSON
git -C "$FIXROOT" add -A
git -C "$FIXROOT" commit -qm "fixture config"

bash "$HERE/console-dist-current.sh" "$REPO" test-console-e1527 "$OUT" || exit 2

echo "test-console-e1527: port $PORT"
IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" IAHP_CONSOLE_DIR="$REPO/console" \
  "$SH" start >/dev/null 2>&1
STARTED=1
curl -sf "http://127.0.0.1:$PORT/health" >/dev/null || { echo "test-console-e1527: no server on $PORT" >&2; exit 2; }
# The first scan sees only `early`. This is what makes the rescan below a measurement.
curl -sf -X POST "http://127.0.0.1:$PORT/rescan" >/dev/null || true

# NOW create the repo the operator will rescan to find. Three backlog cards, so a move has
# somewhere to go and the ids differ in a way a truncation would hide: two share a long
# prefix, which is the pair that collapses into one string the moment anything elides.
mkrepo "$SCANROOT/$NEWPROJ"
mkdir -p "$SCANROOT/$NEWPROJ/docs"
cat > "$SCANROOT/$NEWPROJ/docs/TODO.md" <<'MD'
# TODO — latecomer

## Queued Work

- [ ] **T-BOARD-FIRST — the card that starts at the top of the backlog.**
- [ ] **T-BOARD-SECOND — the card the operator moves up, so its rank changes in the file.**
- [ ] **T-BOARD-SECOND-BUT-LONGER-IDENTIFIER — shares a prefix with the one above, so an elided id would collapse the pair.**
- [x] **T-BOARD-DONE — a finished card, so the done list is not empty.**
MD
git -C "$SCANROOT/$NEWPROJ" add -A
git -C "$SCANROOT/$NEWPROJ" commit -qm "a board"

# HOLD one card, so the row's first element — the held mark and the holder's name — is
# exercised rather than rendered empty on every card. A real claim through claim.sh, not a
# hand-written record: the holder and `since` the board reports come from the store, and a
# fixture that fakes the store is testing the fake.
(cd "$SCANROOT/$NEWPROJ" && "$REPO/claim/claim.sh" acquire T-BOARD-FIRST >/dev/null 2>&1) \
  || echo "test-console-e1527: claim.sh could not acquire — the held mark will be unexercised" >&2

TODO_FILE="$SCANROOT/$NEWPROJ/docs/TODO.md"
BEFORE_ORDER="$(grep -oE 'T-BOARD-[A-Z-]+' "$TODO_FILE" | tr '\n' ' ')"

node "$HERE/console-board-drive.mjs" "http://127.0.0.1:$PORT" "$OUT" "$NEWPROJ" "$CARD"
DRIVE=$?
[[ "$DRIVE" == 0 ]] || { echo "test-console-e1527: the drive script exited $DRIVE" >&2; exit 2; }

J="$OUT/drive.json"
jget() { python3 -c "import json,sys;print(json.load(open('$J')).get('$1',''))"; }
jraw() { python3 -c "import json;print(json.dumps(json.load(open('$J')).get('$1')))"; }

printf '== what the file says ==\n'

# 1. the rescan found a repo that did not exist when the server started
BEFORE_LIST="$(jraw projectsBefore)"
AFTER_LIST="$(jraw projectsAfter)"
case "$BEFORE_LIST" in
  *"$NEWPROJ"*) bad "the new repo was absent before the rescan" "it was already listed: $BEFORE_LIST" ;;
  *) ok "the new repo was absent before the rescan" ;;
esac
case "$AFTER_LIST" in
  *"$NEWPROJ"*) ok "the rescan listed the repo that was just created" ;;
  *) bad "the rescan listed the repo that was just created" "after: $AFTER_LIST" ;;
esac

# 2. ONE list at a time, and all three reachable
LISTS="$(python3 -c "
import json
d=json.load(open('$J')).get('listSequence') or []
print(len(d), '|', ' / '.join(x['head'].replace(chr(10),' ') for x in d))")"
LIST_COUNT="${LISTS%% *}"
if [[ "$LIST_COUNT" == 3 ]]; then ok "all three lists are reachable: ${LISTS#*| }"
else bad "all three lists are reachable" "saw $LIST_COUNT"; fi
if [[ "$(jget lanesVisible)" == 1 ]]; then ok "one list is on screen at a time"
else bad "one list is on screen at a time" "$(jget lanesVisible) lists rendered"; fi

# 3. no id is elided — asked of the DOM, not of the eye
ELIDED="$(python3 -c "
import json
rows=json.load(open('$J')).get('idWidths') or []
bad=[r for r in rows if r['rendered'] != r['claimed'] or r['overflowing']]
print(len(bad), '|', '; '.join(f\"{r['claimed']} rendered as {r['rendered']!r}\" for r in bad))")"
if [[ "${ELIDED%% *}" == 0 ]]; then ok "every card id is rendered in full"
else bad "every card id is rendered in full" "${ELIDED#*| }"; fi

# 4. THE FILE. A priority change made on the page is the priority in the file.
AFTER_ORDER="$(grep -oE 'T-BOARD-[A-Z-]+' "$TODO_FILE" | tr '\n' ' ')"
if [[ "$BEFORE_ORDER" == "$AFTER_ORDER" ]]; then
  bad "the move changed the order in the file" "file order is unchanged: $AFTER_ORDER"
else
  ok "the move changed the order in the file"
  printf '        before: %s\n        after:  %s\n' "$BEFORE_ORDER" "$AFTER_ORDER"
fi

FIRST_IN_FILE="$(grep -oE 'T-BOARD-[A-Z-]+' "$TODO_FILE" | head -1)"
if [[ "$FIRST_IN_FILE" == "$CARD" ]]; then ok "$CARD is now first in the file"
else bad "$CARD is now first in the file" "first is $FIRST_IN_FILE"; fi

# 5. and the page shows the rank the file now has — the two agree rather than the page
# reporting its own optimistic guess
BADGE_BEFORE="$(jget badgeBefore)"
BADGE_AFTER="$(jget badgeAfter)"
if [[ -n "$BADGE_AFTER" && "$BADGE_BEFORE" != "$BADGE_AFTER" ]]; then
  ok "the badge on the card changed with it: $BADGE_BEFORE -> $BADGE_AFTER"
else
  bad "the badge on the card changed with it" "before '$BADGE_BEFORE', after '$BADGE_AFTER'"
fi
if [[ "$BADGE_AFTER" == "1" ]]; then ok "the badge is the rank the file now holds (1)"
else bad "the badge is the rank the file now holds" "badge reads '$BADGE_AFTER', file has it first"; fi

# The held mark, now that one card is actually held
HELD_ROW="$(python3 -c "
import json
rows=json.load(open('$J')).get('doingRows') or []
print(' | '.join(r.replace(chr(10),' ') for r in rows if '@' in r))")"
if [[ -n "$HELD_ROW" ]]; then ok "a held card shows its holder: $HELD_ROW"
else bad "a held card shows its holder" "no row in the doing list carried a holder mark"; fi

# And the claim is what put it there — the board's own rule, visible rather than asserted.
DOING_COUNT="$(python3 -c "import json;print(len(json.load(open('$J')).get('doingRows') or []))")"
if [[ "$DOING_COUNT" == 1 ]]; then ok "claiming a card is what moved it to doing"
else bad "claiming a card is what moved it to doing" "the doing list holds $DOING_COUNT card(s)"; fi

HELD_DETAIL="$(jget heldDetail)"
case "$HELD_DETAIL" in
  *since*) ok "the detail names the holder and since" ;;
  *) bad "the detail names the holder and since" "detail read: ${HELD_DETAIL:-(absent)}" ;;
esac

# The refusal § Board requires: setting a priority on a TASK is refused, with the server's
# own sentence, and the card stays put.
PRIO_REFUSAL="$(jget taskPriorityStatus)"
case "$PRIO_REFUSAL" in
  "") bad "setting a task's priority is refused on the page" "the status line was empty" ;;
  *) ok "setting a task's priority is refused: $PRIO_REFUSAL" ;;
esac
# AND IT STAYS ON THE CARD. § Board: "A refused write stays on the card and shows the server's
# REFUSED sentence." The status line is a thousand pixels away on a tall screen and the next
# request clears it, so the line alone leaves the operator with nothing where they were looking.
ON_CARD="$(jget taskPriorityOnCard)"
case "$ON_CARD" in
  *REFUSED*|*priority*) ok "and the refusal is on the card, in the server's own words" ;;
  *) bad "the refusal stays on the card" "the control shows '${ON_CARD:-(nothing)}'" ;;
esac
# With the state word beside it, because § Capability writes the state on the control — and
# `refused` is the one state the page can only be in after the server has spoken.
STATE_WORD="$(jget taskPriorityStateWord)"
[[ "$STATE_WORD" == "refused" ]] && ok "and the control says which state it is in: $STATE_WORD" \
  || bad "the control writes its state" "it reads '${STATE_WORD:-(nothing)}'"

# Delete confirms and NAMES THE ID — opened and cancelled, so nothing is destroyed by a
# check about whether the operator would be warned.
DEL_CONFIRM="$(jget deleteConfirm)"
case "$DEL_CONFIRM" in
  *"$CARD"*) ok "the delete confirm names the id" ;;
  *) bad "the delete confirm names the id" "confirm read: ${DEL_CONFIRM:-(absent)}" ;;
esac
STILL_THERE="$(grep -c -F "$CARD " "$TODO_FILE" 2>/dev/null || echo 0)"
if [[ "$STILL_THERE" -gt 0 ]]; then ok "cancelling the delete left the card in the file"
else bad "cancelling the delete left the card in the file" "$CARD is gone"; fi

MOVE_STATUS="$(jget moveStatus)"
case "$MOVE_STATUS" in
  REFUSED*) bad "the move was not refused" "$MOVE_STATUS" ;;
  "") bad "the page said what the move did" "status line was empty" ;;
  *) ok "the page said what the move did: $MOVE_STATUS" ;;
esac

printf '\n%d passed, %d failed — evidence in %s\n' "$PASS" "$FAIL" "$OUT"
[[ "$FAIL" == 0 ]] || exit 1
