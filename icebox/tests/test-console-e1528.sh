#!/usr/bin/env bash
# test-console-e1528 — E15.28's flow, driven from the page, judged against the FILE, the
# REAPER and the LOG.
#
# Three claims, three different subjects, and none of them is the page's own response:
#   - a file opened from Apocrypha shows its text and a save round-trips  → read the file
#     on disk, which lives OUTSIDE the project (apocrypha is a separate repo);
#   - the worktree rows match the preview                                 → run the
#     reaper's own --porcelain and compare;
#   - a decision whose decider is laya is refused                         → read the
#     decision log and confirm nothing was appended.
#
# usage: iahp-desktop/tests/test-console-e1528.sh [out-dir]
# exit:  0 every check passes · 1 a check failed · 2 the harness could not run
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
OUT="$(console_out test-console-e1528 "${1:-}")" || exit 2

# THE PORT IS DECLARED, NOT GUESSED: `harness.agentPortRange` in `.agents.json`, proved free
# before it is returned, and never one of `harness.reservedPorts` — which is where the
# operator's own server lives. Twenty-three scripts each had their own base and span, every one
# commented "far from 4247", and one of them overflowed past 65535.
# shellcheck source=/dev/null
source "$HERE/harness-rung.sh"
PORT="$(harness_port)" || exit 2
ROOT="$(mktemp -d "${TMPDIR:-/tmp}/test-console-e1528.XXXXXX")"
FIXROOT="$ROOT/server-repo"
SCANROOT="$ROOT/projects"
APO="$ROOT/apocrypha"
PROJ="subject"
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
# Apocrypha resolves its directory from this, so the fixture's private material never
# touches the operator's real apocrypha clone.
export APOCRYPHA_DIR="$APO"

mkrepo() {
  git init -q "$1"
  git -C "$1" config user.email t@t
  git -C "$1" config user.name t
  echo "# $(basename "$1")" > "$1/README.md"
  git -C "$1" add -A
  git -C "$1" commit -qm init
}

mkdir -p "$SCANROOT" "$FIXROOT" "$APO"
mkrepo "$FIXROOT"
mkrepo "$SCANROOT/$PROJ"

# A worktree whose branch is unlanded, so the reap preview has a row to show rather than
# an empty list that would pass every assertion vacuously.
git -C "$SCANROOT/$PROJ" worktree add -q -b wip/e1528-seat "$ROOT/seat" >/dev/null 2>&1
echo "work" > "$ROOT/seat/scratch.txt"
git -C "$ROOT/seat" add -A
git -C "$ROOT/seat" commit -qm "unlanded work" >/dev/null

# A QUARANTINE branch WITH UNLANDED CONTENT, so "a quarantine row has no delete" is
# exercised rather than asserted about a preview that produced none. The content matters:
# worktree-reap.sh gives a `wip/quarantine/*` branch whose commits already landed the code
# `spent` and reaps it, deliberately — "a quarantine ref is a claim to adjudicate, not a
# grave". Only an UNLANDED one gets the `quarantine` code, and an empty branch therefore
# produced a row the page was right not to flag.
QUAR_BRANCH="wip/quarantine/$(date -u +%Y%m%dT%H%M%SZ)"
git -C "$SCANROOT/$PROJ" checkout -q -b "$QUAR_BRANCH"
echo "unadjudicated" > "$SCANROOT/$PROJ/quarantined.txt"
git -C "$SCANROOT/$PROJ" add -A
git -C "$SCANROOT/$PROJ" commit -qm "dirty state nobody has judged"
git -C "$SCANROOT/$PROJ" checkout -q main 2>/dev/null || git -C "$SCANROOT/$PROJ" checkout -q master

cat > "$FIXROOT/.agents.json" <<JSON
{
  "server": { "port": $PORT, "staleAfterSeconds": 3600, "scanRoots": ["$SCANROOT"], "apocrypha": "$APO" },
  "landing": { "branch": "main", "durable": ["main"] }
}
JSON
git -C "$FIXROOT" add -A
git -C "$FIXROOT" commit -qm "fixture config"

bash "$HERE/../console/drivers/console-dist-current.sh" "$REPO" test-console-e1528 "$OUT" || exit 2

echo "test-console-e1528: port $PORT"
IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" IAHP_CONSOLE_DIR="$REPO/iahp-desktop/console" \
  APOCRYPHA_DIR="$APO" "$SH" start >/dev/null 2>&1
STARTED=1
curl -sf "http://127.0.0.1:$PORT/health" >/dev/null || { echo "test-console-e1528: no server on $PORT" >&2; exit 2; }
curl -sf -X POST "http://127.0.0.1:$PORT/rescan" >/dev/null || true

# The private file the operator will open and edit. Placed through the server's own
# resolver so the fixture cannot disagree with it about where apocrypha lives.
APO_DIR="$(curl -sf "http://127.0.0.1:$PORT/apocrypha" 2>/dev/null)" || true
PRIVATE_DIR="$(python3 - <<PY
import sys
sys.path.insert(0, "$REPO/iahp-desktop/server")
import server_apocrypha as apo
print(apo.apocrypha_dir_for("$SCANROOT/$PROJ"))
PY
)"
mkdir -p "$PRIVATE_DIR"
# A REAL markdown heading, so "the row shows the first heading in the file" is tested as
# heading extraction rather than as first-line extraction — with no `#` anywhere the two
# are indistinguishable and the check proves whichever one the page happens to do.
printf '# Notes On The Subject\n\nthe original line\n' > "$PRIVATE_DIR/notes.md"
# A SECOND file for the stale-digest case. Sharing one file made the stale test overwrite
# the saved edit before the harness could read it, so "the save round-tripped" failed on
# evidence the harness had destroyed itself.
printf 'the second file\n' > "$PRIVATE_DIR/stale.md"
echo "test-console-e1528: private material at $PRIVATE_DIR"

node "$HERE/../console/drivers/console-access-drive.mjs" "http://127.0.0.1:$PORT" "$OUT" "$PROJ" "notes.md" "stale.md"
DRIVE=$?
[[ "$DRIVE" == 0 ]] || { echo "test-console-e1528: the drive script exited $DRIVE" >&2; exit 2; }

J="$OUT/drive.json"
jget() { python3 -c "import json,sys;print(json.load(open('$J')).get('$1',''))"; }

printf '== what the disk says ==\n'

# 1. apocrypha: the page showed the file's text, and the save round-tripped to disk
SHOWN="$(jget openedContent)"
case "$SHOWN" in
  *"the original line"*) ok "the page showed the file's own text" ;;
  *) bad "the page showed the file's own text" "editor read: ${SHOWN:-(empty)}" ;;
esac

ON_DISK="$(cat "$PRIVATE_DIR/notes.md" 2>/dev/null)"
WROTE="$(jget savedText)"
if [[ -n "$WROTE" && "$ON_DISK" == *"$WROTE"* ]]; then ok "the save round-tripped to the file on disk"
else bad "the save round-tripped to the file on disk" "file holds: ${ON_DISK:-(missing)}"; fi

# A stale digest is REFUSED, and the page does not merge. Driven by writing the file out
# from under the editor between its read and its save.
STALE_STATUS="$(jget staleStatus)"
case "$STALE_STATUS" in
  "") bad "a stale save is refused on the page" "the status line was empty" ;;
  *) ok "a stale save is refused: $STALE_STATUS" ;;
esac
AFTER_STALE="$(cat "$PRIVATE_DIR/stale.md" 2>/dev/null)"
if [[ "$AFTER_STALE" == *"changed underneath"* ]]; then ok "the refused save did not overwrite the file"
else bad "the refused save did not overwrite the file" "file holds: $AFTER_STALE"; fi

# 2. worktrees: the rows on screen are the reaper's own rows
# <repo>\t<verdict>\t<branch>\t<code>\t<reason> — the branch is column THREE. Taking
# column two gave the verdict word and the comparison read 'keep' against a branch name,
# which is a check that could never pass and never say why.
REAPER_BRANCHES="$("$REPO/_shared/worktree-reap.sh" "$SCANROOT/$PROJ" --porcelain 2>/dev/null | awk -F'\t' 'NF>=5 {print $3}' | sort | tr '\n' ' ')"
PAGE_BRANCHES="$(python3 -c "
import json
rows=json.load(open('$J')).get('reapBranches') or []
print(' '.join(sorted(rows)), end=' ')")"
if [[ -n "$PAGE_BRANCHES" && "$REAPER_BRANCHES" == "$PAGE_BRANCHES" ]]; then
  ok "the rows on screen are the reaper's rows: $PAGE_BRANCHES"
else
  bad "the rows on screen are the reaper's rows" "reaper: '$REAPER_BRANCHES' page: '$PAGE_BRANCHES'"
fi

# The quarantine row: present, flagged, and carrying NO delete affordance.
QUAR_ROWS="$(python3 -c "
import json
rows=json.load(open('$J')).get('quarantineRows') or []
print(len(rows), '|', ' '.join(rows))")"
if [[ "${QUAR_ROWS%% *}" != 0 ]]; then ok "the preview produced a quarantine row: ${QUAR_ROWS#*| }"
else bad "the preview produced a quarantine row" "none — the no-delete rule is untested"; fi
if [[ "$(jget quarantineDeleteControls)" == 0 ]]; then ok "a quarantine row carries no delete control"
else bad "a quarantine row carries no delete control" "$(jget quarantineDeleteControls) delete control(s)"; fi
QUAR_TEXT="$(jget quarantineDetail)"
case "$QUAR_TEXT" in
  *adjudicat*) ok "the quarantine row says it is adjudicated, never deleted" ;;
  *) bad "the quarantine row says it is adjudicated, never deleted" "detail read: ${QUAR_TEXT:-(absent)}" ;;
esac

# § Worktrees SPECIFIES THIS SENTENCE, so the sentence is what is asserted — not an epic id,
# which is what this check used to look for and which the design never asked to appear on
# screen. Both label variants carry the clause; the one shown where nothing is reapable adds a
# first sentence saying so, because a label promising the server could act here when there is
# nothing to act on misleads about the repository rather than about the page.
APPLY="$(jget applyControl)"
case "$APPLY" in
  *"this page does not send it yet"*"confirmation step is undecided"*)
    ok "apply is drawn and names which of the two halves is missing" ;;
  *) bad "apply is drawn and names which of the two halves is missing" "read: ${APPLY:-(absent)}" ;;
esac
if [[ "$(jget applyDisabled)" == "True" ]]; then ok "apply cannot be pressed"
else bad "apply cannot be pressed" "it is pressable"; fi

# 3. Laya has three regions and neither of the two surfaces § Laya does not give it.
#
# WHAT THIS USED TO CHECK, AND WHY IT DOES NOT. It drove a decision-recording form on the page
# and asserted that a laya-attributed decision was refused there. E15.22 replaced that form with
# § Laya's three hug regions, which declare no list and no detail — so the form has not existed
# for weeks, and this harness died on a thirty-second wait for one of its inputs. The refusal is
# proven at the rung it belongs to: `iahp-desktop/tests/test-server-routes-decisions.sh` asserts `POST
# /decisions` with `decided_by=laya` answers 400 `laya_may_not_decide`, red-proofed there.
# Laya's regions and its locked controls are driven by `iahp-desktop/tests/test-console-e1522.sh`.
REGIONS="$(jget layaRegions)"
case "$REGIONS" in
  *laya-activity*laya-config*laya-behavior*) ok "Laya draws its three regions in order: $REGIONS" ;;
  *) bad "Laya draws its three regions in order" "read: ${REGIONS:-(none)}" ;;
esac
# And the absences, as numbers: a page that grows a decision form or a decision list fails here.
if [[ "$(jget layaDecisionForm)" == 0 ]]; then ok "and no decision-recording form, which § Laya does not give it"
else bad "no decision-recording form on Laya" "$(jget layaDecisionForm) found — § Laya declares three hug regions and no more"; fi
if [[ "$(jget layaDecisionRows)" == 0 ]]; then ok "and no decision list, which § Laya says it does not have"
else bad "no decision list on Laya" "$(jget layaDecisionRows) row(s) found"; fi

if [[ -n "$(jget rawDisclosure)" ]]; then ok "the reaper's own output is available on the page"
else bad "the reaper's own output is available on the page" "no disclosure found"; fi
# OPENED, and holding the reaper's real text — a disclosure nobody opens is a summary line
# with an unknown behind it.
RAW_BODY="$(jget rawBody)"
case "$RAW_BODY" in
  *"wip/quarantine"*) ok "the disclosure holds the reaper's own rows" ;;
  *) bad "the disclosure holds the reaper's own rows" "read: ${RAW_BODY:0:120}" ;;
esac

# The heading on the row is a HEADING, with its marker stripped — not the first line.
HEADING="$(jget headingShown)"
case "$HEADING" in
  "Notes On The Subject") ok "a file's row carries the first heading, markers stripped" ;;
  *) bad "a file's row carries the first heading" "row read: ${HEADING:-(absent)}" ;;
esac

# The counterpart that used to make the laya refusal mean something — a HUMAN-decided decision
# being accepted — moved with it. Both halves now live in
# `iahp-desktop/tests/test-server-routes-decisions.sh`, where the pair is what proves the refusal is about
# laya rather than about a broken form, and neither half needs a page.

printf '\n%d passed, %d failed — evidence in %s\n' "$PASS" "$FAIL" "$OUT"
[[ "$FAIL" == 0 ]] || exit 1
