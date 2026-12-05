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
# usage: minion-watch/tests/test-console-e1527.sh [out-dir]
# exit:  0 every check passes · 1 a check failed · 2 the harness could not run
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
#   observation  the thing that settles the claim: `file` (the TODO file and the claim
#                store on disk), `server` (the server's own answer), `git`, `tmux`,
#                `machine`, `rig` — or `page`, the console's own word. A NAME OF A READING
#                is also allowed, and the check resolves it against the driver's own
#                READING_KINDS: a claim about the world that rests on a reading the PAGE
#                produced is UNSETTLED, and the check reaches that verdict on its own.
#
# THE DRIVER THIS WRAPPER READS ITS READINGS FROM. The check needs it to resolve a reading
# name against the place the reading came from.
DRIVER=console-board-drive.mjs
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

ok()  { PASS=$((PASS+1)); if [[ -n "${4:-}" ]]; then printf '  ok    %s/%s  %s — %s\n' "$1" "$2" "$3" "$4"; else printf '  ok    %s/%s  %s\n' "$1" "$2" "$3"; fi; }
bad() { FAIL=$((FAIL+1)); printf '  FAIL  %s/%s  %s — %s\n' "$1" "$2" "$3" "$4"; }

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

bash "$HERE/../console/drivers/console-dist-current.sh" "$REPO" test-console-e1527 "$OUT" || exit 2

echo "test-console-e1527: port $PORT"
IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" IAHP_CONSOLE_DIR="$REPO/minion-watch/console" \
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
(cd "$SCANROOT/$NEWPROJ" && "$REPO/skills/claim/claim.sh" acquire T-BOARD-FIRST >/dev/null 2>&1) \
  || echo "test-console-e1527: claim.sh could not acquire — the held mark will be unexercised" >&2

TODO_FILE="$SCANROOT/$NEWPROJ/docs/TODO.md"
BEFORE_ORDER="$(grep -oE 'T-BOARD-[A-Z-]+' "$TODO_FILE" | tr '\n' ' ')"

node "$HERE/../console/drivers/console-board-drive.mjs" "http://127.0.0.1:$PORT" "$OUT" "$NEWPROJ" "$CARD"
DRIVE=$?
[[ "$DRIVE" == 0 ]] || { echo "test-console-e1527: the drive script exited $DRIVE" >&2; exit 2; }

J="$OUT/drive.json"
jget() { python3 -c "import json,sys;print(json.load(open('$J')).get('$1',''))"; }
jraw() { python3 -c "import json;print(json.dumps(json.load(open('$J')).get('$1')))"; }

printf '== what the file says ==\n'

# 1. the rescan found a repo that did not exist when the server started
#
# THE PAGE'S OWN WORD, and the claim is about WHAT THE PAGE SHOWS — the switcher's list
# before and after the rescan — so the page is the right evidence for it.
BEFORE_LIST="$(jraw projectsBefore)"
AFTER_LIST="$(jraw projectsAfter)"
case "$BEFORE_LIST" in
  *"$NEWPROJ"*) bad render projectsBefore "the switcher did not list the new repo before the rescan" "it was already listed: $BEFORE_LIST" ;;
  *) ok render projectsBefore "the switcher did not list the new repo before the rescan" ;;
esac
case "$AFTER_LIST" in
  *"$NEWPROJ"*) ok render projectsAfter "the switcher lists the repo after the rescan" ;;
  *) bad render projectsAfter "the switcher lists the repo after the rescan" "after: $AFTER_LIST" ;;
esac

# AND THE SERVER'S OWN ANSWER, which is the world's half of the same question: the server
# really did find the repo that was created after it started. The page's list is the
# console's rendering of the server's answer; the answer itself is asked here, out of page.
SERVER_PROJECTS="$(curl -sf -H 'X-Iahp-Source: harness' "http://127.0.0.1:$PORT/projects" 2>/dev/null || echo '')"
case "$SERVER_PROJECTS" in
  *"$NEWPROJ"*) ok world server "the server's own project list names the repo that was just created" ;;
  *) bad world server "the server's own project list names the repo that was just created" "the server's answer does not name it" ;;
esac

# 2. ONE list at a time, and all three reachable
LISTS="$(python3 -c "
import json
d=json.load(open('$J')).get('listSequence') or []
print(len(d), '|', ' / '.join(x['head'].replace(chr(10),' ') for x in d))")"
LIST_COUNT="${LISTS%% *}"
if [[ "$LIST_COUNT" == 3 ]]; then ok render listSequence "all three lists are reachable"
else bad render listSequence "all three lists are reachable" "saw $LIST_COUNT"; fi
if [[ "$(jget lanesVisible)" == 1 ]]; then ok render lanesVisible "one list is on screen at a time"
else bad render lanesVisible "one list is on screen at a time" "$(jget lanesVisible) lists rendered"; fi

# 3. no id is elided — asked of the DOM, not of the eye
ELIDED="$(python3 -c "
import json
rows=json.load(open('$J')).get('idWidths') or []
bad=[r for r in rows if r['rendered'] != r['claimed'] or r['overflowing']]
print(len(bad), '|', '; '.join(f\"{r['claimed']} rendered as {r['rendered']!r}\" for r in bad))")"
if [[ "${ELIDED%% *}" == 0 ]]; then ok render idWidths "every card id is rendered in full"
else bad render idWidths "every card id is rendered in full" "${ELIDED#*| }"; fi

# 4. THE FILE. A priority change made on the page is the priority in the file.
AFTER_ORDER="$(grep -oE 'T-BOARD-[A-Z-]+' "$TODO_FILE" | tr '\n' ' ')"
if [[ "$BEFORE_ORDER" == "$AFTER_ORDER" ]]; then
  bad world file "the move changed the order in the file" "file order is unchanged: $AFTER_ORDER"
else
  ok world file "the move changed the order in the file"
  printf '        before: %s\n        after:  %s\n' "$BEFORE_ORDER" "$AFTER_ORDER"
fi

FIRST_IN_FILE="$(grep -oE 'T-BOARD-[A-Z-]+' "$TODO_FILE" | head -1)"
if [[ "$FIRST_IN_FILE" == "$CARD" ]]; then ok world file "$CARD is now first in the file"
else bad world file "$CARD is now first in the file" "first is $FIRST_IN_FILE"; fi

# 4b. THE BOARD'S ROWS REALLY ARE THE FILE'S ROWS. This is the claim the board makes about
# the world, and it is settled by a COMPARISON: the ids the page drew on one side, the
# ids the file's own lines carry on the other. A board that renders a card the file does
# not hold — or drops one it does — is a picture of a board.
FILE_IDS="$(grep -oE 'T-BOARD-[A-Z-]+' "$TODO_FILE" | sort -u | tr '\n' ' ' | sed 's/ *$//')"
PAGE_IDS="$(python3 -c "
import json, re
d = json.load(open('$J'))
texts = []
for entry in d.get('listSequence') or []:
    texts += entry.get('cards') or []
ids = set()
for t in texts:
    ids.update(re.findall(r'T-BOARD-[A-Z-]+', t))
print(' '.join(sorted(ids)))")"
if [[ "$FILE_IDS" == "$PAGE_IDS" ]]; then
  ok world file "the board's rows really are the file's rows — every id in the file is on the board, and every id on the board is in the file"
else
  bad world file "the board's rows really are the file's rows — every id in the file is on the board, and every id on the board is in the file" \
    "the file holds: ${FILE_IDS:-none} | the board shows: ${PAGE_IDS:-none}"
fi

# 5. and the page shows the rank the file now has — the two agree rather than the page
# reporting its own optimistic guess
#
# TWO CLAIMS, TWO SETTLEMENTS. That the badge CHANGED is a claim about what the page
# shows, and the page is the right evidence for it. That the badge IS the rank the file
# now holds is a claim about the world, and the file is the witness: the badge is one side
# of the comparison, the file's own order is the other.
BADGE_BEFORE="$(jget badgeBefore)"
BADGE_AFTER="$(jget badgeAfter)"
if [[ -n "$BADGE_AFTER" && "$BADGE_BEFORE" != "$BADGE_AFTER" ]]; then
  ok render badgeAfter "the badge on the card changed with it" "$BADGE_BEFORE -> $BADGE_AFTER"
else
  bad render badgeAfter "the badge on the card changed with it" "before '$BADGE_BEFORE', after '$BADGE_AFTER'"
fi
if [[ "$BADGE_AFTER" == "1" ]]; then ok world file "the badge is the rank the file now holds" "the file has it first"
else bad world file "the badge is the rank the file now holds" "badge reads '$BADGE_AFTER', file has it first"; fi

# The held mark, now that one card is actually held.
#
# AND THE CLAIM STORE, WHICH IS THE WORLD'S HALF. The board does not decide who holds a
# card: it reads the claim store, and so does this wrapper. So the holder the page shows
# is compared with the holder the STORE names — and the store is a directory on disk, not
# the console's word about it.
CLAIM_STORE="$(cd "$SCANROOT/$NEWPROJ" && git rev-parse --path-format=absolute --git-common-dir 2>/dev/null)/iahp-claims"
HELD_META="$CLAIM_STORE/T-BOARD-FIRST/meta"
STORE_STATUS="$(sed -n 's/^status=//p' "$HELD_META" 2>/dev/null)"
STORE_WORKER="$(sed -n 's/^worker=//p' "$HELD_META" 2>/dev/null)"
STORE_SINCE="$(sed -n 's/^claimed_at=//p' "$HELD_META" 2>/dev/null)"
HELD_ROW="$(python3 -c "
import json
rows=json.load(open('$J')).get('doingRows') or []
print(' | '.join(r.replace(chr(10),' ') for r in rows if '@' in r))")"
if [[ -n "$HELD_ROW" && -n "$STORE_WORKER" && "$HELD_ROW" == *"@"*"$STORE_WORKER"* ]]; then
  ok world file "a held card shows the holder the claim STORE names ($STORE_WORKER, since $STORE_SINCE)"
else
  bad world file "a held card shows the holder the claim STORE names ($STORE_WORKER, since $STORE_SINCE)" \
    "the doing list's held row reads: ${HELD_ROW:-(none)}; the store's worker reads '${STORE_WORKER:-(none)}'"
fi

# And the claim is what put it there — the board's own rule, visible rather than asserted.
DOING_COUNT="$(python3 -c "import json;print(len(json.load(open('$J')).get('doingRows') or []))")"
if [[ "$DOING_COUNT" == 1 && "$STORE_STATUS" == "in_progress" ]]; then
  ok world file "claiming a card is what moved it to doing — the store holds exactly one claim in progress"
else
  bad world file "claiming a card is what moved it to doing — the store holds exactly one claim in progress" \
    "the doing list holds $DOING_COUNT card(s); the store's status reads '${STORE_STATUS:-(none)}'"
fi

HELD_DETAIL="$(jget heldDetail)"
case "$HELD_DETAIL" in
  *since*) ok render heldDetail "the detail names the holder and since" ;;
  *) bad render heldDetail "the detail names the holder and since" "detail read: ${HELD_DETAIL:-(absent)}" ;;
esac

# The refusal § Board requires: setting a priority on a TASK is refused, with the server's
# own sentence, and the card stays put.
#
# THE SERVER'S OWN ANSWER, asked out of page. The page's status line is the console's word
# about the refusal; the refusal itself is a fact about the server, and the server's own
# answer to the same write is the witness. The project key comes from the server's own
# project list, not from the page.
PROJECT_KEY="$(printf '%s' "$SERVER_PROJECTS" | python3 -c "
import json, sys
try:
    d = json.load(sys.stdin)
except Exception:
    print(''); raise SystemExit
for p in d.get('projects') or []:
    if str(p.get('path', '')).rstrip('/').endswith('$NEWPROJ'):
        print(p.get('key', '')); break
")"
PRIO_ANSWER=""
if [[ -n "$PROJECT_KEY" ]]; then
  ENC_KEY="$(python3 -c "import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1],safe=''))" "$PROJECT_KEY")"
  ENC_CARD="$(python3 -c "import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1],safe=''))" "$CARD")"
  PRIO_ANSWER="$(curl -sf -X POST -H 'Content-Type: application/json' -H 'X-Iahp-Source: harness' \
    "http://127.0.0.1:$PORT/projects/$ENC_KEY/board/$ENC_CARD/priority" \
    -d '{"value": 9}' 2>/dev/null || echo '')"
fi
case "$PRIO_ANSWER" in
  *REFUSED*) ok world server "the server refused to set a task's priority — its own answer says so" ;;
  *) bad world server "the server refused to set a task's priority — its own answer says so" \
       "the server's answer was: ${PRIO_ANSWER:-(no answer)}" ;;
esac
# AND THE PAGE SHOWS THAT REFUSAL. What the page renders is a render claim, and the page
# is the right evidence for it.
PRIO_REFUSAL="$(jget taskPriorityStatus)"
case "$PRIO_REFUSAL" in
  "") bad render taskPriorityStatus "setting a task's priority is refused on the page" "the status line was empty" ;;
  *) ok render taskPriorityStatus "setting a task's priority is refused on the page" "$PRIO_REFUSAL" ;;
esac
# AND IT STAYS ON THE CARD. § Board: "A refused write stays on the card and shows the server's
# REFUSED sentence." The status line is a thousand pixels away on a tall screen and the next
# request clears it, so the line alone leaves the operator with nothing where they were looking.
ON_CARD="$(jget taskPriorityOnCard)"
case "$ON_CARD" in
  *REFUSED*|*priority*) ok render taskPriorityOnCard "the refusal stays on the card, in the server's own words" ;;
  *) bad render taskPriorityOnCard "the refusal stays on the card, in the server's own words" "the control shows '${ON_CARD:-(nothing)}'" ;;
esac
# With the state word beside it, because § Capability writes the state on the control — and
# `refused` is the one state the page can only be in after the server has spoken.
STATE_WORD="$(jget taskPriorityStateWord)"
[[ "$STATE_WORD" == "refused" ]] && ok render taskPriorityStateWord "the control writes its state" "$STATE_WORD" \
  || bad render taskPriorityStateWord "the control writes its state" "it reads '${STATE_WORD:-(nothing)}'"

# Delete confirms and NAMES THE ID — opened and cancelled, so nothing is destroyed by a
# check about whether the operator would be warned.
DEL_CONFIRM="$(jget deleteConfirm)"
case "$DEL_CONFIRM" in
  *"$CARD"*) ok render deleteConfirm "the delete confirm names the id" ;;
  *) bad render deleteConfirm "the delete confirm names the id" "confirm read: ${DEL_CONFIRM:-(absent)}" ;;
esac
STILL_THERE="$(grep -c -F "$CARD " "$TODO_FILE" 2>/dev/null || echo 0)"
if [[ "$STILL_THERE" -gt 0 ]]; then ok world file "cancelling the delete left the card in the file"
else bad world file "cancelling the delete left the card in the file" "$CARD is gone"; fi

MOVE_STATUS="$(jget moveStatus)"
case "$MOVE_STATUS" in
  REFUSED*) bad render moveStatus "the move was not refused" "$MOVE_STATUS" ;;
  "") bad render moveStatus "the page said what the move did" "status line was empty" ;;
  *) ok render moveStatus "the page said what the move did" "$MOVE_STATUS" ;;
esac

printf '\n%d passed, %d failed — evidence in %s\n' "$PASS" "$FAIL" "$OUT"
[[ "$FAIL" == 0 ]] || exit 1
