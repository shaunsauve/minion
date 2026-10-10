#!/usr/bin/env bash
# console-e1528 — E15.28's flow, driven from the page, judged against the FILE, the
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
# usage: _shared/console-e1528.sh <out-dir>
# exit:  0 every check passes · 1 a check failed · 2 the harness could not run
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/.." && pwd)"
SH="$HERE/iahp-server.sh"
OUT="${1:-}"
[[ -n "$OUT" ]] || { echo "usage: $0 <out-dir>" >&2; exit 64; }

# THE PORT IS DECLARED, NOT GUESSED: `harness.agentPortRange` in `.agents.json`, proved free
# before it is returned, and never one of `harness.reservedPorts` — which is where the
# operator's own server lives. Twenty-three scripts each had their own base and span, every one
# commented "far from 4247", and one of them overflowed past 65535.
# shellcheck source=/dev/null
source "$HERE/harness-rung.sh"
PORT="$(harness_port)" || exit 2
ROOT="$(mktemp -d "${TMPDIR:-/tmp}/console-e1528.XXXXXX")"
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

bash "$HERE/console-dist-current.sh" "$REPO" console-e1528 "$OUT" || exit 2

echo "console-e1528: port $PORT"
IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" IAHP_CONSOLE_DIR="$REPO/console" \
  APOCRYPHA_DIR="$APO" "$SH" start >/dev/null 2>&1
STARTED=1
curl -sf "http://127.0.0.1:$PORT/health" >/dev/null || { echo "console-e1528: no server on $PORT" >&2; exit 2; }
curl -sf -X POST "http://127.0.0.1:$PORT/rescan" >/dev/null || true

# The private file the operator will open and edit. Placed through the server's own
# resolver so the fixture cannot disagree with it about where apocrypha lives.
APO_DIR="$(curl -sf "http://127.0.0.1:$PORT/apocrypha" 2>/dev/null)" || true
PRIVATE_DIR="$(python3 - <<PY
import sys
sys.path.insert(0, "$REPO/_shared")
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
echo "console-e1528: private material at $PRIVATE_DIR"

node "$HERE/console-access-drive.mjs" "http://127.0.0.1:$PORT" "$OUT" "$PROJ" "notes.md" "stale.md"
DRIVE=$?
[[ "$DRIVE" == 0 ]] || { echo "console-e1528: the drive script exited $DRIVE" >&2; exit 2; }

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

APPLY="$(jget applyControl)"
case "$APPLY" in
  *E15.15*) ok "apply is drawn and names what is missing: $APPLY" ;;
  *) bad "apply is drawn and names what is missing" "read: ${APPLY:-(absent)}" ;;
esac
if [[ "$(jget applyDisabled)" == "True" ]]; then ok "apply cannot be pressed"
else bad "apply cannot be pressed" "it is pressable"; fi

# 3. decisions: laya is refused, and NOTHING is appended to the log
LAYA_STATUS="$(jget layaStatus)"
case "$LAYA_STATUS" in
  "") bad "a laya-decided decision is refused on the page" "the status line was empty" ;;
  *) ok "a laya-decided decision is refused: $LAYA_STATUS" ;;
esac
LAYA_ROWS="$(python3 -c "
import json
rows=json.load(open('$J')).get('decisionsAfter') or []
print(sum(1 for r in rows if 'laya' in str(r).lower()))")"
if [[ "$LAYA_ROWS" == 0 ]]; then ok "no laya-decided row reached the decision list"
else bad "no laya-decided row reached the decision list" "$LAYA_ROWS row(s) name laya"; fi

# The screen that delivers the decision list must not ship a JS coercion as body text.
# This is the SECOND time [object Object] reached this console, so it is a check now.
TYPES_SHOWN="$(jget typesShown)"
case "$TYPES_SHOWN" in
  *"[object Object]"*) bad "the known types render as names" "$TYPES_SHOWN" ;;
  *seat_attention*)    ok "the known types render as names, with their option counts" ;;
  *)                   bad "the known types render as names" "read: ${TYPES_SHOWN:-(absent)}" ;;
esac

# A refusal must not cost the operator their typing, and must be legible AT the control —
# the status line is a thousand pixels away on a tall screen.
if [[ "$(jget draftAfterRefusal)" == "laya" ]]; then ok "the refusal kept the operator's input"
else bad "the refusal kept the operator's input" "the field holds '$(jget draftAfterRefusal)'"; fi
NEAR="$(jget refusalNearForm)"
case "$NEAR" in
  *laya*) ok "the refusal is shown beside the form that caused it" ;;
  *) bad "the refusal is shown beside the form that caused it" "read: ${NEAR:-(absent)}" ;;
esac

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

# And the counterpart that makes that zero mean something: a decision with a HUMAN decider
# is accepted, so the refusal above is about laya and not about the form being broken.
HUMAN_STATUS="$(jget humanStatus)"
HUMAN_ROWS="$(python3 -c "
import json
rows=json.load(open('$J')).get('decisionsAfter') or []
print(sum(1 for r in rows if 'e1528-human' in str(r)))")"
if [[ "$HUMAN_ROWS" -gt 0 ]]; then ok "a human-decided decision IS recorded: $HUMAN_STATUS"
else bad "a human-decided decision IS recorded" "the form may simply be broken; status was: ${HUMAN_STATUS:-(empty)}"; fi

printf '\n%d passed, %d failed — evidence in %s\n' "$PASS" "$FAIL" "$OUT"
[[ "$FAIL" == 0 ]] || exit 1
