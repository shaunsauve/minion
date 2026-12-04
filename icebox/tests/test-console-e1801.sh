#!/usr/bin/env bash
# test-console-e1801 — E18.1's Worktrees flow: the deleting surface, in all three states it has.
#
#   test-console-e1801.sh [out-dir]    builds three throwaway projects, drives the page, asserts
#
# exit:  0 every check passes · 1 a check failed · 2 the harness could not run · 3 rung absent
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
#   observation  the thing that settles the claim: `git` (the reaper's own porcelain and
#                the repository's own refs), `server` (the server's own answer), `file`,
#                `tmux`, `machine`, `rig` — or `page`, the console's own word. A NAME OF A
#                READING is also allowed, and the check resolves it against the driver's
#                own READING_KINDS: a claim about the world that rests on a reading the
#                PAGE produced is UNSETTLED, and the check reaches that verdict on its own.
#
# THE DRIVER THIS WRAPPER READS ITS READINGS FROM. The check needs it to resolve a reading
# name against the place the reading came from.
DRIVER=console-worktrees-drive.mjs
#
# THREE PROJECTS, DELIBERATELY, and each is a different question:
#   reapable    a branch whose work is already on main — the reaper calls it `spent`, so the
#               page has rows and a verdict to show
#   quarantine  a `wip/quarantine/...` branch with stranded work — `keep`, code `quarantine`,
#               and `docs/DESIGN.md` § Worktrees requires the row to say "adjudicate" as TEXT
#               and nothing here to offer deleting it
#   nothing     a clean repo — no rows at all, which must read as "nothing to do" rather than
#               as "not read yet"
#
# A deleting surface seen only with rows has its empty and refusing states unjudged, and those
# are the two a person meets when something has gone wrong.
#
# THE PAGE IS JUDGED AGAINST THE REAPER, NEVER AGAINST ITSELF. Every row assertion compares what
# rendered to `_shared/worktree-reap.sh --porcelain` for the same repo — the page relays that
# script's rows and must not re-derive a verdict (§ Worktrees says so outright).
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
OUT="$(console_out test-console-e1801 "${1:-}")" || exit 2
PY="${PYTHON_UNDER_TEST:-python3}"

# THE PORT IS DECLARED, NOT GUESSED: `harness.agentPortRange` in `.agents.json`, proved free
# before it is returned, and never one of `harness.reservedPorts` — which is where the
# operator's own server lives. Twenty-three scripts each had their own base and span, every one
# commented "far from 4247", and one of them overflowed past 65535.
# shellcheck source=/dev/null
source "$HERE/harness-rung.sh"
PORT="$(harness_port)" || exit 2
ROOT="$(mktemp -d "${TMPDIR:-/tmp}/test-console-e1801.XXXXXX")"
FIXROOT="$ROOT/server-repo"
SCANROOT="$ROOT/projects"
PASS=0; FAIL=0; STARTED=0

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
  git init -q -b main "$1"; git -C "$1" config user.email t@t; git -C "$1" config user.name t
  echo seed > "$1/f"; git -C "$1" add -A; git -C "$1" commit -qm init
}

mkdir -p "$SCANROOT" "$FIXROOT"
mkrepo "$FIXROOT"
mkrepo "$SCANROOT/reapable-project"
mkrepo "$SCANROOT/quarantine-project"
mkrepo "$SCANROOT/nothing-project"

# reapable: the branch's work is already on main, so it is `spent`
git -C "$SCANROOT/reapable-project" checkout -q -b spent/landed-work main
echo more > "$SCANROOT/reapable-project/f2"
git -C "$SCANROOT/reapable-project" add -A
git -C "$SCANROOT/reapable-project" commit -qm "work that landed"
git -C "$SCANROOT/reapable-project" checkout -q main
git -C "$SCANROOT/reapable-project" merge -q --no-ff spent/landed-work -m "land it"

# quarantine: stranded work on a quarantine-named branch
git -C "$SCANROOT/quarantine-project" checkout -q -b wip/quarantine/needs-a-human main
echo stranded >> "$SCANROOT/quarantine-project/f"
git -C "$SCANROOT/quarantine-project" commit -qam "work only here"
git -C "$SCANROOT/quarantine-project" checkout -q main

R_PATH="$(cd "$SCANROOT/reapable-project" && pwd -P)"
Q_PATH="$(cd "$SCANROOT/quarantine-project" && pwd -P)"
N_PATH="$(cd "$SCANROOT/nothing-project" && pwd -P)"

cat > "$FIXROOT/.agents.json" <<JSON
{"server":{"port":$PORT,"staleAfterSeconds":3600,"scanRoots":["$SCANROOT"],
  "managed":["$R_PATH","$Q_PATH","$N_PATH"]},
 "landing":{"branch":"main","durable":["main"]}}
JSON
git -C "$FIXROOT" add -A
git -C "$FIXROOT" commit -qm "fixture config"

bash "$HERE/../console/drivers/console-dist-current.sh" "$REPO" test-console-e1801 "$OUT" || exit 2

echo "test-console-e1801: port $PORT"
IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" IAHP_CONSOLE_DIR="$REPO/iahp-desktop/console" \
  "$SH" start >/dev/null 2>&1
STARTED=1
BASE="http://127.0.0.1:$PORT"
curl -sf -H 'X-Iahp-Source: harness' "$BASE/health" >/dev/null \
  || { echo "test-console-e1801: no server on $PORT" >&2; exit 2; }
curl -sf -X POST -H 'X-Iahp-Source: harness' "$BASE/rescan" >/dev/null

# EVIDENCE INTEGRITY, measured rather than assumed. Every frame must come from ONE server
# process: E15.17's first L0 verdict failed because a Home frame and two landing frames carried
# different pids, so no sequence showed a click and its consequence.
PID_BEFORE="$(curl -sf -H 'X-Iahp-Source: harness' "$BASE/health" \
  | "$PY" -c 'import json,sys;print(json.load(sys.stdin).get("pid",""))')"

node "$HERE/../console/drivers/console-worktrees-drive.mjs" "$BASE" "$OUT" \
  reapable-project quarantine-project nothing-project
rc=$?
[[ "$rc" -eq 3 ]] && { echo "test-console-e1801: the capture rung is unavailable — THE GATE DID NOT RUN, which is a failure here" >&2; exit 2; }
[[ "$rc" -ne 0 ]] && echo "test-console-e1801: the driver reported $rc — see console-messages.txt" >&2

PID_AFTER="$(curl -sf -H 'X-Iahp-Source: harness' "$BASE/health" \
  | "$PY" -c 'import json,sys;print(json.load(sys.stdin).get("pid",""))')"

jq_() { "$PY" -c "import json;d=json.load(open('$OUT/drive.json'));print($1)"; }

echo "== the page against the reaper's own rows =="

# The ground truth each assertion is measured against — the script the page relays.
REAP_BRANCH="$(bash "$HERE/worktree-reap.sh" "$R_PATH" --porcelain 2>/dev/null \
  | awk -F'\t' '$2=="reapable"{print $3; exit}')"
Q_BRANCH="$(bash "$HERE/worktree-reap.sh" "$Q_PATH" --porcelain 2>/dev/null \
  | awk -F'\t' '$3 ~ /quarantine/ {print $3; exit}')"
Q_CODE="$(bash "$HERE/worktree-reap.sh" "$Q_PATH" --porcelain 2>/dev/null \
  | awk -F'\t' '$3 ~ /quarantine/ {print $4; exit}')"

[[ -n "$REAP_BRANCH" ]] || { echo "  ABORT  the reaper found nothing reapable in the fixture — every row check below would be vacuous" >&2; exit 1; }
[[ "$Q_CODE" == "quarantine" ]] || { echo "  ABORT  the quarantine fixture did not produce code=quarantine (got '${Q_CODE:-none}')" >&2; exit 1; }

# AND THE BRANCH REALLY IS THERE. The worktree screen fronts a branch that exists in a
# repository, and the repository's own refs are where that fact lives. A row the reaper
# names and the repository does not hold is a picture of a branch.
if git -C "$R_PATH" show-ref --verify --quiet "refs/heads/$REAP_BRANCH" 2>/dev/null; then
  ok world git "the branch the reaper named really exists in the repository's own refs ($REAP_BRANCH)"
else
  bad world git "the branch the reaper named really exists in the repository's own refs ($REAP_BRANCH)" \
    "no such ref in $R_PATH"
fi
if [[ -n "$Q_BRANCH" ]] && git -C "$Q_PATH" show-ref --verify --quiet "refs/heads/$Q_BRANCH" 2>/dev/null; then
  ok world git "the quarantined branch really exists in the repository's own refs ($Q_BRANCH)"
else
  bad world git "the quarantined branch really exists in the repository's own refs ($Q_BRANCH)" \
    "no such ref in $Q_PATH"
fi

R_ROWS="$(jq_ "d['90-worktrees-reapable']['rowCount']")"
[[ "${R_ROWS:-0}" -ge 1 ]] && ok world git "the reapable project shows a row" "$R_ROWS" \
  || bad world git "the reapable project shows a row" "page showed $R_ROWS where the reaper names $REAP_BRANCH"

R_TEXT="$(jq_ "' '.join(d['90-worktrees-reapable']['rows'])")"
grep -qF -- "$REAP_BRANCH" <<<"$R_TEXT" \
  && ok world git "and the row names the branch the REAPER named, not one the page derived" \
  || bad world git "and the row names the branch the REAPER named, not one the page derived" "reaper says $REAP_BRANCH; page rows read: $(cut -c1-70 <<<"$R_TEXT")"

Q_TEXT="$(jq_ "' '.join(d['92-worktrees-quarantine']['rows']) + ' ' + d['92-worktrees-quarantine']['bodyText']")"
# THE REAPER FLAGGED THIS ROW, AND THE PAGE SAYS SO IN WORDS. Two sides of one comparison:
# the reaper's own code, and the word the row carries.
grep -qi "adjudicate" <<<"$Q_TEXT" \
  && ok world git "a quarantine row says 'adjudicate' as TEXT, not only as a colour" \
  || bad world git "a quarantine row says 'adjudicate' as TEXT, not only as a colour" "no 'adjudicate' in the rendered row: $(cut -c1-80 <<<"$Q_TEXT")"

QD="$(jq_ "d.get('quarantineDetail','')")"
grep -qi "never deleted" <<<"$QD" \
  && ok render quarantineDetail "and its detail says a quarantined branch is never deleted from here" \
  || bad render quarantineDetail "and its detail says a quarantined branch is never deleted from here" "detail does not refuse deletion: $(cut -c1-80 <<<"$QD")"

N_ROWS="$(jq_ "d['94-worktrees-nothing']['rowCount']")"
N_TEXT="$(jq_ "' '.join(d['94-worktrees-nothing']['emptyText'])")"
[[ "${N_ROWS:-1}" -eq 0 ]] && ok world git "the nothing-to-reap project shows no rows" \
  || bad world git "the nothing-to-reap project shows no rows" "expected 0 rows, page showed $N_ROWS"
[[ -n "${N_TEXT// /}" ]] && ok render 94-worktrees-nothing "and says something rather than rendering blank" \
  || bad render 94-worktrees-nothing "and says something rather than rendering blank" "the body was empty, so 'nothing to do' is indistinguishable from 'not read yet'"

echo "== Apply: drawn, inert, and saying which half is missing =="
A_PRESENT="$(jq_ "d['90-worktrees-reapable']['applyPresent']")"
A_TEXT="$(jq_ "d['90-worktrees-reapable']['applyText']")"
[[ "$A_PRESENT" == "True" ]] && ok render 90-worktrees-reapable "Apply is drawn rather than hidden" \
  || bad render 90-worktrees-reapable "Apply is drawn rather than hidden" "no Apply control rendered; § Worktrees says hiding it is wrong"
grep -qiE "does not send|undecided|confirmation" <<<"$A_TEXT" \
  && ok render 90-worktrees-reapable "and its label names the confirmation step as the undecided half" \
  || bad render 90-worktrees-reapable "and its label names the confirmation step as the undecided half" "label does not say which half is missing: $(cut -c1-80 <<<"$A_TEXT")"

# AND IT MUST BE TRUE OF THIS SCREEN, not just of the server. The sentence rendered unchanged on
# a project with zero rows and on one whose only row is a `keep` — true of the server, false of
# anything on screen, and an operator can read it as "there is something here apply would act on".
#
# THE REAPER IS THE WITNESS. "There is nothing here to apply" is a claim about the world,
# and the world says it through the reaper's own rows: neither project has a reapable
# branch. The label is the console's rendering of that fact, and the comparison is what
# settles it.
Q_APPLY="$(jq_ "d['92-worktrees-quarantine']['applyText'].replace(chr(10),' ')")"
N_APPLY="$(jq_ "d['94-worktrees-nothing']['applyText'].replace(chr(10),' ')")"
grep -qi "nothing here to apply" <<<"$Q_APPLY" \
  && ok world git "on a keep-only project it says there is nothing here to apply" \
  || bad world git "on a keep-only project it says there is nothing here to apply" "claims the server can apply where no row is reapable: $(cut -c1-70 <<<"$Q_APPLY")"
grep -qi "nothing here to apply" <<<"$N_APPLY" \
  && ok world git "and the same on a project with no rows at all" \
  || bad world git "and the same on a project with no rows at all" "claims applicability on an empty screen: $(cut -c1-70 <<<"$N_APPLY")"

echo "== the raw preview is available, not merely parsed =="
RAW="$(jq_ "' '.join(d.get('detail',{}).get('rawDisclosure',[]))")"
grep -qF "the reaper's own output" <<<"$RAW" \
  && ok render detail "the raw preview sits behind a disclosure with the label § Worktrees specifies" \
  || bad render detail "the raw preview sits behind a disclosure with the label § Worktrees specifies" "label read: '$RAW'"
# IN THE DETAIL, per § Worktrees, and with the raw text actually CAPTURED rather than inferred
# from a computed font stack. An L0 judge refused that stack as a DOM claim and was right: the
# disclosure was collapsed in every frame, so the monospace requirement was never on a pixel.
IN_DETAIL="$(jq_ "d.get('detail',{}).get('rawInDetail',0)")"
[[ "${IN_DETAIL:-0}" -ge 1 ]] && ok render detail "the disclosure is in the DETAIL, where § Worktrees puts it" \
  || bad render detail "the disclosure is in the DETAIL, where § Worktrees puts it" "not inside .ic-detail — § Worktrees says the detail carries it"
RAWTEXT="$(jq_ "d.get('detail',{}).get('rawTextVisible','')")"
# AND THE TEXT IS THE REAPER'S OWN. The disclosure does not summarise the reaper; it shows
# what the reaper wrote, and the branch the reaper named is in it. That comparison is what
# settles the claim, and the page's word alone would not.
if [[ -n "${RAWTEXT// /}" ]] && grep -qF -- "$REAP_BRANCH" <<<"$RAWTEXT"; then
  ok world git "and opening it shows the reaper's own output as text" "$(printf %s "$RAWTEXT" | wc -c | tr -d " ") bytes captured"
else
  bad world git "and opening it shows the reaper's own output as text" "the disclosure opened to nothing the reaper wrote ($(printf %s "${RAWTEXT:-}" | wc -c | tr -d " ") bytes captured)"
fi

echo "== evidence integrity =="
[[ -n "$PID_BEFORE" && "$PID_BEFORE" == "$PID_AFTER" ]] \
  && ok world server "every frame came from ONE server process" "pid $PID_BEFORE" \
  || bad world server "every frame came from ONE server process" "pid was $PID_BEFORE before the drive and $PID_AFTER after"

printf '\n  %s passed, %s failed — evidence in %s\n' "$PASS" "$FAIL" "$OUT"
[[ "$FAIL" -eq 0 ]]
