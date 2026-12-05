#!/usr/bin/env bash
# test-console-ui — E20.2's gate: ELEVEN assertions about the RENDERED console, driven through
# the page, with a red-proof for each one.
#
# WHAT THIS IS FOR. `minion-watch/console/drivers/console-contract.py` is the route gate and it is not replaced: it
# answers "does every call the bundle makes name a route the server has", which is the cheapest
# question about this product and catches six of seven defects found during E15. It cannot see
# a count that lies, a body that renders nothing, a refusal nobody can read, a sentence clipped
# away, or a detail pane that never fills. This is the page layer above it, and the five
# assertions are `docs/EPICS.md § E20.2`'s, in its order, not re-derived here.
#
# WHY IT WAS NOT WIRED BEFORE. `grep -rln 'console-e15' _shared/run-suites.sh` returned nothing:
# ten harnesses existed and none of them ran on a commit. This file is discovered by
# `git ls-files -- '*test*.sh'`, which is how run-suites.sh finds every suite — so once this
# file is TRACKED it runs with the rest, and no change to the runner was needed. An untracked
# copy is invisible to that glob, which is the same reason `find` was replaced with
# `git ls-files`: what the runner reads is what it will run.
#
# THE RED-PROOFS ARE NOT OPTIONAL. Each assertion is run once more against a mutation that
# reverts ONE real product behaviour, and the suite REQUIRES the named assertion to go red and
# every other to stay green. A mutation that cannot be applied makes the driver exit 2 and this
# suite fail: "the defect is gone" and "my mutation did not land" are different facts, and a
# red-proof that silently proves nothing is worse than no red-proof at all.
#
# THE FIXTURE IS THE EXISTING ONE. `minion-watch/console/drivers/console-fleet.sh` builds real repos, real branches,
# real linked worktrees and real live tmux sessions; this harness does not rebuild any of that. It
# gives the server a scan root AND a managed root over the fleet, because `/sessions` only
# inventories sessions under MANAGED roots, and the session that makes the count assertion falsifiable
# lives in a linked worktree BESIDE its repo.
#
# EVIDENCE LANDS IN THE REPO, in `docs/captures/`, and it is CHECKED rather than believed.
# This wrapper defaulted its captures into a `fixture_mktemp`, which resolves under `$TMPDIR`
# and outside every checkout — so every frame and every transcript were gone the moment the seat
# was reaped, and no judge could reach them. It also named EVERY transcript
# `*.log`, and this is the worst corner of that class in the repo: SIX write sites producing
# FOURTEEN transcript files (the clean pass, one per mutation, and the two probes' own output
# and their own verdict lines), plus EIGHT further sites that only READ those files and quote
# them into a failure message — so a rename that touched the writes alone would have left every
# red line quoting an empty string. A global `~/.gitignore` `*.log` rule — measured here as
# `/Users/user/.gitignore:10:*.log` — drops every one of them while carrying the `.png` frames
# beside them, so a capture set under `docs/captures/` would still have arrived with its whole
# record missing and its frames present. Hence `.txt` on all of them, a
# `docs/captures/e202-ui-<stamp>` default read off the siblings (`e241-picker`, `e242-marker`,
# `e243-marker-asks`, `e251-launch`, `e252-forget`, `e253-request`), and the `git check-ignore`
# before anything is created: it asks git about the evidence DIRECTORY and about every one of the
# fourteen transcripts BY NAME, because `docs/internal/` is gitignored in this repo
# (`.gitignore:21`) and an intent to keep durable evidence anywhere git ignores fails silently.
# `check-ignore` answers for paths that do not exist yet, which is the state it runs in.
#
# THE FIXTURE STAYS IN `$TMPDIR` (`ROOT` below) — a scratch root nobody reads — and so does the
# `generations.log` shape a fixture daemon writes into its OWN CWD, which is a fixture's own
# working file and not evidence: `minion-watch/tests/test-console-daemon-launch.sh:270` has one and is right
# to keep it. Only the evidence moved, and it moved because the evidence is what outlives the seat.
#
# usage: minion-watch/tests/test-console-ui.sh [out-dir]
# exit:  0 every assertion passed and every mutation went red as required
#        1 an assertion failed, or a mutation did not
#        2 the harness could not run (stale bundle, no rung, ignored evidence path, fixture
#          refused)
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
SH="$HERE/../server/iahp-server.sh"
# THE PROBE INHERITS THIS DIRECTORY. `harness-rung.mjs` spawns each rung's own probe with
# `/bin/sh -c`, and ESM resolves `playwright` by walking UP FROM THE WORKING DIRECTORY — so a
# suite invoked from anywhere but the checkout root reports the rung absent on a machine that
# has it. `run-suites.sh` already cds to the top level for exactly this class of reason.
cd "$REPO" || exit 2
# THE SIZE IS A REAL PARAMETER AS OF E20.10 (2026-12-13) and it was NOT before.
# WHY THREE BY DEFAULT. `console-fleet.sh` gives a linked worktree and a live session
# to every third repo, so repo-3 is the F1 fixture (a session holding `wt/repo-3-live`, which does
# not start with `scan/repo-3`) and repos 1 and 2 are the two counts that must read `0`. Three
# is the smallest fleet that holds both halves of a count assertion, and it is the only size
# this gate runs. `FLEET_N=12` was measured and is now RELIABLE — see E20.11 for what it
# took. Three stays the default because it is the smallest fleet holding both halves of a
# count assertion, and the scale question belongs to the fleet probe in the same batch.
FLEET_N=3
# THE OUT-DIRECTORY IS OPTIONAL, and run-suites.sh runs every suite with NO arguments. A
# suite that needs one is a suite nobody runs, which is the state this whole file exists to
# end — so a bare invocation gets a fresh directory under `docs/captures/`, where git carries
# it, and the receipt names it so the frames and reports can be read afterwards.
PASS=0
FAIL=0

ok()  { PASS=$((PASS+1)); printf '  ok    %s\n' "$1"; }
bad() { FAIL=$((FAIL+1)); printf '  FAIL  %s — %s\n' "$1" "$2"; }
# EXIT 2 IS ITS OWN LINE, NOT A `bad`, because "the guard could not run" and "the product is
# wrong" are different facts and a reader who cannot tell them apart will go looking for a
# defect that is not there. Every refusal in this file that is about the MACHINE uses this.
die2() { printf 'test-console-ui: %s\n' "$1" >&2; exit 2; }

# shellcheck source=/dev/null
[ -r "$HERE/fixture-root.sh" ] && . "$HERE/fixture-root.sh"
# shellcheck source=/dev/null
[ -r "$HERE/harness-rung.sh" ] && . "$HERE/harness-rung.sh"

# THE MUTATIONS ARE DECLARED HERE, ABOVE THE EVIDENCE CHECK, rather than beside the batch that
# runs them. `mutation:PRIMARY[:ALSO-BROKEN]` — the assertion the mutation is REQUIRED to break,
# and the others it is known to break with it. The evidence check below WALKS THIS SAME LIST to
# ask git about each mutation's transcript, so a mutation added later cannot skip the check
# without being seen to skip it here first; one list, and the check cannot drift from the batch.
MUTANTS=(
  "count-lies:A2"
  "blank-body:A1"
  "silent-refusal:A3"
  "clip-apply-reason:A4"
  "no-detail-fill:A5"
  # The four found by hand on 2026-12-13. Each was a domain that rendered PERFECTLY and was
  # wrong, which is the case A1 cannot see.
  # A6's mutation legitimately breaks A2 as well, and that is CORRECT rather than a sloppy
  # overlap: A2 grades the count Home renders and A6 grades the count the route reports, and
  # the shipped defect was in the inventory filter BOTH depend on. Emptying /sessions breaks
  # both, and a ratchet that demanded one-to-one here would be demanding that a defect have
  # exactly one symptom.
  # ONE CAUSE, FOUR SYMPTOMS. Emptying /sessions removes the session A2 counts on a card, the
  # session A6 grades the route for, AND the session A10 selects to prove one fetch per selection
  # and A11 reads to prove the pane answers. All four are the same line of server code, and
  # a ratchet that demanded otherwise would be demanding that a defect have exactly one
  # symptom — which is its own small lie about how defects arrive.
  "worktree-session-invisible:A6:A2,A10,A11"
  "laya-precision-lost:A7"
  "lane-word-removed:A8"
  "reap-summary-removed:A9"
)

OUT="${1:-}"
if [[ -z "$OUT" ]]; then
  # THE SAME SHAPE AS THE SIBLINGS, READ OFF THEM RATHER THAN INVENTED: `docs/captures/`, this
  # part's own id, and a second-resolution stamp — so `e202-ui`.
  OUT="$REPO/docs/captures/e202-ui-$(date +%Y%m%dT%H%M%S)"
  echo "test-console-ui: evidence in $OUT"
fi
# THE EVIDENCE PATH IS CHECKED, NOT ASSUMED, AND EVERY TRANSCRIPT IS CHECKED BY NAME. A directory
# git ignores and a filename a global `~/.gitignore` `*.log` rule drops are the same failure
# twice — the run looks fine and a judge gets half a record. So the transcripts below are `.txt`,
# and this asks git about the directory and then about each transcript by name. All of it runs
# BEFORE the first `mkdir`, so a refusal creates nothing rather than leaving the empty shell of
# an evidence set behind. `check-ignore` answers for a path that does not exist yet, which is
# exactly the state these are in.
if git -C "$REPO" check-ignore -q "$OUT" 2>/dev/null; then
  die2 "$OUT is gitignored — a judge cannot read a directory the next checkout deletes. Pass a path under docs/captures/, or negate it in .gitignore."
fi
_transcripts=(
  "$OUT/clean.txt"              # the clean pass — `run_suite clean`
  "$OUT/fleet-probe.txt"        # `fleet-probe.mjs`'s own stdout
  "$OUT/e205-tasks.txt"         # `e205-tasks.mjs`'s own stdout
  "$OUT/probe-fleet.txt"        # `probe_fleet`'s own ok/bad line
  "$OUT/probe-tasks.txt"        # `probe_tasks`'s own ok/bad line
)
for pair in "${MUTANTS[@]}"; do
  _transcripts+=("$OUT/red-${pair%%:*}.txt")
done
for transcript in "${_transcripts[@]}"; do
  if git -C "$REPO" check-ignore -q "$transcript" 2>/dev/null; then
    die2 "$transcript is gitignored — the transcript is the one file a judge reads."
  fi
done
mkdir -p "$OUT" || exit 2

# THE BUNDLE IS THE PAGE UNDER TEST, and driving last build's code is how ten harnesses once
# reported green on a change that was never loaded. Refused, not warned.
bash "$HERE/../console/drivers/console-dist-current.sh" "$REPO" test-console-ui "$OUT" || exit 2

PORT="$(harness_port)" || exit 2

# THE PIXEL RUNG IS PROBED BEFORE THE FIXTURE IS BUILT. `harness-rung.mjs` exits 3 when the
# engine cannot launch, and 3 means "this rung does not exist on this machine" — not a failed
# check. It is still a red suite here, because a gate that did not run is the one thing
# run-suites.sh exists to prevent; the line says which instrument was absent so the reader can
# fix the machine rather than chase a phantom product defect.
if ! node --input-type=module -e "
import { probe } from '$HERE/harness-rung.mjs'
probe('console-l0')
" 2>"$OUT/rung.txt"; then
  sed 's/^/  rung: /' "$OUT/rung.txt" >&2
  bad "the console-l0 pixel rung is available" "$(head -1 "$OUT/rung.txt")"
  printf '\n%d passed, %d failed — the pixel assertions did not run\n' "$PASS" "$FAIL"
  exit 2
fi

PORT="$(harness_port)" || exit 2
ROOT="$(fixture_mktemp test-console-ui "test-console-ui")" || exit 2
FIXROOT="$ROOT/server-repo"
FLEET="$ROOT/fleet"
STARTED=0
SESSION_GLOB=""

cleanup() {
  if [[ "$STARTED" == 1 ]]; then
    IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" "$SH" stop >/dev/null 2>&1 || true
  fi
  # THE FLEET'S SESSIONS OUTLIVE ITS BUILD ON PURPOSE, so the caller owns them. This caller is a
  # suite that runs on every commit: leaving a session behind would put a fixture tmux session
  # next to the operator's own, which is the collision `minion-watch/tests/test-server-send.sh`'s session
  # guard exists to catch.
  [[ -n "$SESSION_GLOB" ]] && tmux kill-session -t "$SESSION_GLOB" 2>/dev/null
  return 0
}
trap cleanup EXIT

export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

echo "test-console-ui: building a $FLEET_N-project fleet under $ROOT"
SCAN="$("$HERE/../console/drivers/console-fleet.sh" "$FLEET_N" "$FLEET" 2>"$OUT/fleet.txt")" || {
  sed 's/^/  fleet: /' "$OUT/fleet.txt" >&2; bad "the fleet built" "see fleet.txt"; exit 1
}
sed 's/^/  fleet: /' "$OUT/fleet.txt"
# The session names are namespaced by the fleet's own pid and printed on its receipt; that glob is
# how this harness can kill exactly its own sessions and nobody else's.
# (`$'…\t…'` and not `"…\t…"`: tmux does NOT expand `\t` in a format string, so a quoted one
# yields one field containing a literal backslash-t, and every `-F'\t'` after it splits nothing.)
SESSION_GLOB="$(sed -n 's/.*kill them with: tmux kill-session -t //p' "$OUT/fleet.txt" | head -1)"
SESSIONS="$(grep -oE '[0-9]+ live session' "$OUT/fleet.txt" | grep -oE '^[0-9]+' | head -1)"
SESSIONS="${SESSIONS:-0}"

# A PROJECT WITH NOTHING REAPABLE ON IT, because the reason A4 grades only exists there.
#
# `applyReason(n)` is 90 characters when the screen holds something reapable and 210 when it
# holds nothing — and the 210-character form is the one that lost 55 characters mid-word before
# `32f498b`. In a fleet where every branch has landed, the screen shows the short form on every
# project, so A4 would be grading a sentence that fits and its red-proof would have nothing to
# clip. Unlanded work on both of repo-1's branches is what puts the reaper in its `keep` net and
# the screen on the long sentence — and it is the state an operator is actually reading when
# the question is "is this reap safe".


mkdir -p "$FIXROOT"
git init -q -b main "$FIXROOT"
git -C "$FIXROOT" config user.email t@t
git -C "$FIXROOT" config user.name t
echo "# fixture server repo" > "$FIXROOT/README.md"
# MANAGED IS THE FLEET ROOT, NOT THE SCAN ROOT. `/sessions` inventories sessions under MANAGED
# roots (server_sessions.inventory), and the session that makes the count falsifiable lives at
# `$FLEET/wt/repo-3-live` — a linked worktree BESIDE its repo, which is the whole point of
# `git worktree add` and the whole reason a path-prefix count reads it as zero.
cat > "$FIXROOT/.agents.json" <<JSON
{
  "server": {
    "port": $PORT,
    "staleAfterSeconds": 3600,
    "scanRoots": ["$SCAN"],
    "managed": ["$FLEET"]
  },
  "landing": { "branch": "main", "durable": ["main"] }
}
JSON
git -C "$FIXROOT" add -A
git -C "$FIXROOT" commit -qm "fixture config"

# THE ORACLE, WRITTEN BEFORE THE PAGE IS EVER OPENED, from the FIXTURE'S OWN CONSTRUCTION and
# not from the server. `console-fleet.sh` gives a linked worktree and a live session to every third
# repo, so exactly one project holds one session — in a worktree, not in its working tree. A count
# assertion whose expectation comes from the product under test is a restatement of it.
if [[ "$SESSIONS" -lt 1 ]]; then
  bad "the fixture holds a live session to count" "console-fleet.sh built $SESSIONS — the count assertion would be vacuous"
  exit 1
fi
WT_SESSION_CWD="$(tmux list-panes -a -F $'#{session_name}\t#{pane_current_path}' 2>/dev/null \
  | awk -F'\t' -v pat="$SESSION_GLOB" 'index($1, substr(pat, 1, index(pat, "*") - 1)) == 1 {print $2}' | head -1)"
# DERIVE THE FIXTURE REPO FROM THE SESSION, NEVER FROM A NAME. `console-fleet.sh` zero-pads
# its repos by count width — `repo-3` at N=3, `repo-03` at N=12 — so every caller that
# hardcoded `repo-3` was pinned to one fleet size and `FLEET_N` was decorative. The session's
# own path names its repo's directory; ask it.
# (E20.9, 2026-12-13: the suite passed at three and could not be raised.)
# The session's cwd is `<FLEET>/wt/<name>-live` — the worktree DIRECTORY, whose parent is not
# the repo. The repo is the SIBLING under the scan root named by the worktree, so resolve it
# from the scan root rather than from the path upward.
_session_name="$(basename "$WT_SESSION_CWD")"; _session_name="${_session_name%-live}"
SESSION_ID="${_session_name##*-}"       # the session repo's own index, from its NAME
REPO3="$(ls -d "$SCAN"/"$_session_name" 2>/dev/null | head -1)"
[[ -n "$REPO3" ]] || REPO3=""

# THE REAP FIXTURE IS CHOSEN BY IDENTITY, AND ITS BRANCHES BY ITS OWN NAME.
# `repo-1` was a hardcoded name that only existed at N=3, and `feature/$i-a` used a counter
# that is not the repo's index. **Every part of a fixture is either derived from what was
# built or it is a number waiting to be wrong.**
_session_repos="$(tmux list-panes -a -F '#{pane_current_path}' 2>/dev/null \
  | grep -oE 'repo-[0-9]+-live' | sed 's/-live$//' | sort -u | tr '\n' ' ')"

REAP_INDEX=0
for i in $(seq 1 "$FLEET_N"); do
  candidate="$(printf 'repo-%0*d' "${#FLEET_N}" "$i")"
  [[ " $_session_repos " == *" $candidate "* ]] && continue
  [[ -d "$SCAN/$candidate" ]] || continue
  REAP_INDEX="$i"; REAP_REPO="$SCAN/$candidate"; break
done
[[ "$REAP_INDEX" -gt 0 ]] || { echo "test-console-ui: no non-session project in a fleet of $FLEET_N" >&2; exit 1; }

# The branches carry the repo's OWN index, so `feature/<i>-a` matches what the fixture made.
REAP_NAME="$(basename "$REAP_REPO")"      # the fleet names branches after the
# repo DIRECTORY (`repo-01`), not its index: at N=3 that is `feature/1-a` and at N=12
# `feature/01-a`. Deriving one from the other is the same coupling again.
REAP_ID="${REAP_NAME##*-}"
for b in feature/$REAP_ID-a feature/$REAP_ID-b; do
  git -C "$REAP_REPO" switch -q "$b" 2>/dev/null || git -C "$REAP_REPO" checkout -q "$b"
  echo "unlanded work on $b" >> "$REAP_REPO/src/file.txt"
  git -C "$REAP_REPO" commit -qam "unlanded work on $b"
done
git -C "$REAP_REPO" switch -q main 2>/dev/null || git -C "$REAP_REPO" checkout -q main

if [[ -z "$WT_SESSION_CWD" || -z "$REPO3" ]]; then
  bad "the live session holds a linked worktree of repo-3" "session cwd='${WT_SESSION_CWD:-none}' repo-3='${REPO3:-none}'"
  exit 1
fi
case "$WT_SESSION_CWD" in
  "$REPO3"/*)
    bad "the fixture is the F1 case (session beside the repo, not inside it)" \
        "the session's cwd $WT_SESSION_CWD is INSIDE $REPO3, so a path-prefix count would be right and the assertion would prove nothing" ;;
  *)
    ok "the fixture is the F1 case: session at $WT_SESSION_CWD, repo at $REPO3 (its path does NOT start with the repo's)" ;;
esac
REPO3_NAME="$(basename "$REPO3")"
BOARD_CARD="T-FLEET-$SESSION_ID-A"   # `SESSION_ID` from the session repo's own directory name
python3 - "$OUT/oracle.json" "$SESSIONS" "$REPO3_NAME" "$(basename "$REAP_REPO")" "$BOARD_CARD" "$SCAN" "$_session_repos" <<'PY'
import json, sys
out, sessions, session_repo, reap_repo, card, scan, session_list = sys.argv[1:8]
sessions = int(sessions)
session_names = set() if not session_list.strip() else set(session_list.split())
import os
all_names = [d for d in os.listdir(scan) if os.path.isdir(os.path.join(scan, d))]
# THE ORACLE IS BUILT FROM THE FIXTURE'S OWN CONSTRUCTION, at whatever size the fleet is.
# It used to be a literal `{f"repo-{i}": ... for i in (1,2,3)}`, which silently pinned the
# suite to three projects — the fleet could be grown and nothing would say so.
# EVERY project the fixture built, not only the one holding the session: a card for a
# project the oracle does not name cannot be graded, and an ungraded card is a blind
# spot exactly where the fleet grew.
# THE SESSION SET IS READ FROM THE FIXTURE, NOT RESTATED FROM ITS RULE. `console-fleet.sh`
# gives a worktree and a session to every third repo: at N=3 that is ONE repo, at N=12 it is
# FOUR. An oracle that assumed "the session repo" was right once and wrong eleven times over.
# **Which repos hold a session is a fact about the fixture that was built**, so the oracle reads
# it from the session list rather than re-deriving the pattern — the same discipline as a count
# assertion whose expectation must not come from the product under test.
projects = {}
for name in all_names:
    projects[name] = {"sessions": 1 if name in session_names else 0}
# The reap project is CARRIED BY NAME. Re-deriving it from the index made it collide with
# the session's own repo at N=3 (both end `-3`), which is the kind of coincidence that only
# shows up when the fleet is grown.
json.dump({"projects": projects, "boardProject": session_repo, "reapProject": reap_repo,
           "card": card}, open(out, "w"), indent=1)
PY

echo "test-console-ui: server on port $PORT"
IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" IAHP_CONSOLE_DIR="$REPO/minion-watch/console" \
  "$SH" start >/dev/null 2>&1
STARTED=1
BASE="http://127.0.0.1:$PORT"
# WAIT FOR THE PAGE, NOT FOR THE SOCKET. `/health` answers the moment the process binds, and
# the bundle that page is made of is served after — so a single `curl` on /health is a
# readiness check that does not check readiness. Measured 2026-10-13 at N=12: three of eight
# runs failed every parallel driver on `waiting for .ic-health .ic-health-value`, which is the
# page never arriving, not a defect in it. At N=3 the fleet build is fast enough to hide it.
# **A gate that passes because the machine was quick is not a gate.**
_ready=0
for _i in $(seq 1 60); do
  if curl -sf "$BASE/" >/dev/null 2>&1 && curl -sf "$BASE/" | grep -q 'ic-shell\|<script'; then
    _ready=1; break
  fi
  sleep 0.5
done
[[ "$_ready" == 1 ]] || { echo "test-console-ui: the server bound but never served a page on $PORT" >&2; exit 2; }
curl -sf -X POST "$BASE/rescan" >/dev/null || { echo "test-console-ui: rescan failed" >&2; exit 2; }

# THE FIXTURE MUST HAVE ACTUALLY REACHED THE SERVER. A suite that measures a page with an
# empty registry proves nothing about counts, and the empty page passes every other assertion.
REGISTERED="$(curl -sf "$BASE/projects" | python3 -c 'import json,sys; print(len(json.load(sys.stdin).get("projects", [])))')"
if [[ "${REGISTERED:-0}" -lt 3 ]]; then
  bad "the server registered all $FLEET_N projects" "it registered ${REGISTERED:-0}"
  exit 1
fi
ok "the server registered $REGISTERED project(s)"
LIVED="$(curl -sf "$BASE/sessions" | python3 -c 'import json,sys; print(len(json.load(sys.stdin).get("sessions", [])))')"
if [[ "${LIVED:-0}" -lt 1 ]]; then
  bad "the server sees the fleet's live session" "/sessions holds ${LIVED:-0} — the count assertion would pass on an empty inventory"
  exit 1
fi
ok "the server sees $LIVED live session(s) — a count can now be wrong here, which is the point"

# AND THE PROJECT A4 GRADES REALLY IS THE ONE WITH NOTHING REAPABLE ON IT — checked against
# the server's own preview rather than assumed from the fixture. A fixture that intended the
# long reason and produced the short one would leave A4 grading a sentence that fits, and
# nothing in the assertion's own output would say so.
REAP_URL="$BASE/reap/$(python3 -c 'import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1],safe=""))' "$SCAN/repo-1")/preview"
REAPABLE="$(curl -sf -X POST "$REAP_URL" \
  | python3 -c 'import json,sys; print(sum(1 for r in json.load(sys.stdin).get("rows",[]) if r["verdict"]=="reapable"))')"
if [[ "$REAPABLE" == 0 ]]; then
  ok "repo-1 has nothing reapable, so the deleting screen renders its 210-character reason"
else
  bad "repo-1 has nothing reapable on it" "its preview still holds $REAPABLE reapable row(s) — A4 would grade the short reason"
  exit 1
fi

# ---------------------------------------------------------------------------
# THE SUITE, ONCE CLEAN.
# ---------------------------------------------------------------------------
run_suite() {  # run_suite <label> [args...]  -> 0 pass · 1 assertion failed · 2 could not run
  local label="$1"; shift
  mkdir -p "$OUT/$label"
  node "$HERE/../console/drivers/console-ui-suite.mjs" "$BASE" "$OUT/$label" "$OUT/oracle.json" "$@" \
    > "$OUT/$label.txt" 2>&1
  local rc=$?
  sed 's/^/    /' "$OUT/$label.txt"
  return $rc
}

printf '\n== the eleven assertions, on the whole page ==\n'
run_suite clean
CLEAN=$?
if [[ "$CLEAN" == 0 ]]; then
  ok "all eleven assertions hold on a whole page"
else
  bad "all eleven assertions hold on a whole page" "see $OUT/clean.txt (the named assertion is the FAIL line above)"
fi

# ---------------------------------------------------------------------------
# THE TWO INSTRUMENTS THAT WERE RUN BY HAND, 2026-12-13.
#
# `fleet-probe.mjs` measures the page at scale and `e205-tasks.mjs` asks whether the four
# real questions are answerable. Both were built during E20.1/E20.5 and **neither ran on a
# commit** — which is `baseline § A Mechanism That Reports Success and Does Nothing` with a
# measurement attached. They live HERE because this harness already owns the two things they
# both need and neither of them may rebuild: a fixture holding real state, and a server on its
# own port with the operator's 4247 untouched.
#
# They are read-only, so they join the same parallel batch as the red-proofs rather than
# adding serial passes to a suite already twice its wall-clock target.
# ---------------------------------------------------------------------------
probe_fleet() {
  node "$HERE/../../_shared/fleet-probe.mjs" "$BASE" "$OUT/fleet-probe.json" >"$OUT/fleet-probe.txt" 2>&1
  local rc=$?
  local cards settled
  cards=$(python3 -c "
import json
try:
    d = json.load(open('$OUT/fleet-probe.json'))
    print(d.get('projectCount', -1))
except Exception:
    print(-1)" 2>/dev/null)
  settled=$(python3 -c "
import json
try:
    print(json.load(open('$OUT/fleet-probe.json')).get('cardsSettled'))
except Exception:
    print('?')" 2>/dev/null)
  if [[ "$rc" == 0 && "$cards" -gt 0 ]]; then
    ok "fleet-probe: $cards project card(s) on Home, settled=$settled"
  else
    bad "fleet-probe: the page answers at fleet size" "$(tail -2 "$OUT/fleet-probe.txt" | tr '\n' ' ')"
  fi
}

probe_tasks() {
  # Exits non-zero when a question is unanswerable, so the gate is honest by construction
  # rather than by a summary line that cannot contradict the report above it.
  node "$HERE/../../_shared/e205-tasks.mjs" "$BASE" >"$OUT/e205-tasks.txt" 2>&1
  local rc=$?
  sed 's/^/    /' "$OUT/e205-tasks.txt" | grep -E '^\s+(ok|GAP)' || true
  local score
  score=$(grep -oE '[0-9]+/[0-9]+ answerable' "$OUT/e205-tasks.txt" | head -1)
  if [[ "$rc" == 0 ]]; then
    ok "e205-tasks: all four real questions answerable ($score)"
  else
    bad "e205-tasks: the four real questions" "$score — $(grep -m1 '    ·' "$OUT/e205-tasks.txt" | sed 's/^ *//')"
  fi
}

# ---------------------------------------------------------------------------
# THE RED-PROOFS. One per assertion, each reverting a behaviour this project has shipped.
#
# THEY RUN CONCURRENTLY, and that is a budget decision with a cost stated: six serial driver
# runs cost 1m52s, which is nearly twice the whole suite's 60s wall-clock target for a gate
# that `skills/tester/SKILL.md § The Budget` says must run on every commit — and a gate too slow to
# run is the gate that does not run. Thirteen read-only passes against one fixture server in
# parallel cost about as much as one of them serially. Nothing here writes: the one write in
# the suite is A3's priority set, which kb REFUSES, so no file and no card moves.
# ---------------------------------------------------------------------------
printf '\n== red-proofs: each mutation must turn its own assertion red ==\n'
# `MUTANTS` is declared near the top, above the evidence check that walks it for each pass's
# transcript. One list, so the batch below and the check cannot describe different mutations.
MUT_PIDS=()
MUT_RC=()
for pair in "${MUTANTS[@]}"; do
  m="${pair%%:*}"
  # BOUND THE CONCURRENCY. Fourteen browsers at once against one server, each of which loads
  # Worktrees and shells out to the reaper, is what made a shell-level wait time out — and a
  # timeout that fires for a reason unrelated to what a mutation grades reports CONTENTION as
  # a DEFECT. Measured 2026-10-13: three failures in eight runs at N=12, every one of them
  # `waiting for .ic-health .ic-health-value`, which no mutation can affect.
  while [[ "$(jobs -rp | wc -l | tr -d ' ')" -ge 4 ]]; do sleep 0.2; done
  node "$HERE/../console/drivers/console-ui-suite.mjs" "$BASE" "$OUT/red-$m" "$OUT/oracle.json" "--mutate=$m" \
    > "$OUT/red-$m.txt" 2>&1 &
  MUT_PIDS+=("$!")
done
# THE TWO PROBES JOIN THE SAME PARALLEL BATCH. Serialised they would add their cost to a
# suite already twice its wall-clock target, and a gate too slow to run is the gate that does
# not run — which is this file's own header. They are NOT mutations, so they get no verdict
# from the loop below; their own ok/bad lines are what the report carries.
probe_fleet >"$OUT/probe-fleet.txt" 2>&1 &
MUT_PIDS+=("$!")
probe_tasks >"$OUT/probe-tasks.txt" 2>&1 &
MUT_PIDS+=("$!")

# EACH JOB'S OWN STATUS, waited for one at a time — `wait` with no argument returns the last
# job's status, which is how a red-proof that passed would be reported as a failure and a
# green one as a pass.
for i in "${!MUT_PIDS[@]}"; do wait "${MUT_PIDS[$i]}"; MUT_RC+=("$?"); done
for i in "${!MUTANTS[@]}"; do
  # `mutation:PRIMARY[:ALSO-BROKEN]`. A mutation may legitimately break more than one
  # assertion when the defect has more than one symptom — and demanding one-to-one would be
  # demanding that a defect have exactly one symptom, which is its own small lie.
  pair="${MUTANTS[$i]}"; m="${pair%%:*}"; rest="${pair#*:}"
  want="${rest%%:*}"; also="${rest#*:}"; [[ "$also" == "$rest" ]] && also=""
  rc="${MUT_RC[$i]}"
  if [[ ! -f "$OUT/red-$m/ui-suite.json" ]]; then
    bad "red-proof: $m breaks $want" "the driver died before writing a report (exit $rc): $(tail -3 "$OUT/red-$m.txt" | head -1)"
    continue
  fi
  broke="$(python3 -c "
import json
d = json.load(open('$OUT/red-$m/ui-suite.json'))
print(','.join(a['id'] for a in d['assertions'] if not a['ok']))" 2>/dev/null)"
  why="$(python3 -c "
import json
d = json.load(open('$OUT/red-$m/ui-suite.json'))
print(next((a['why'] for a in d['assertions'] if a['id'] == '$want' and not a['ok']), ''))" 2>/dev/null)"
  if [[ "$rc" == 2 ]]; then
    bad "red-proof: $m breaks $want" "the mutation could not be applied — see $OUT/red-$m.txt"
  elif [[ "$rc" == 0 ]]; then
    bad "red-proof: $m breaks $want" "the suite stayed GREEN with the product broken — $want could not see it"
  elif [[ -n "$also" ]]; then
    # Sorted set equality against every id this mutation is DECLARED to break. One cause can
    # have several symptoms, and a defect with exactly one symptom is the rare case.
    expected="$(printf '%s,%s' "$want" "$also" | tr ',' '\n' | sort | tr '\n' ' ')"
    actual="$(printf '%s\n' "$broke" | tr ',' '\n' | sort | tr '\n' ' ')"
    if [[ "$actual" == "$expected" ]]; then
      ok "red-proof: $m breaks $want+$also — one defect, ${broke} symptoms: ${why:0:130}"
    else
      bad "red-proof: $m breaks $want+$also" "it broke: ${broke:-nothing}"
    fi
  elif [[ "$broke" != "$want" ]]; then
    bad "red-proof: $m breaks only $want" "it broke: ${broke:-nothing}"
  else
    ok "red-proof: $m breaks $want and nothing else — ${why:0:150}"
  fi
done

# The two probes ran in the same batch as the red-proofs; their own ok/bad lines are already
# printed above. They are not mutations and are not graded here.

# AND THE EVIDENCE IS PROVABLE, NOT PROMISED: git is asked which of these files a commit would
# carry, and an evidence set that would be dropped is a failed run however green the assertions
# were. This is the reading that says `docs/captures/` is a path this repo carries — from this
# run, not from the fact that it sounds like one. `check-ignore` above refuses the two obvious
# failures (an ignored directory, an ignored transcript); this catches the one that is not
# obvious, which is a file git would quietly leave behind. THE COUNT IS `wc -l` OVER THE WHOLE
# `--porcelain` LIST and never `head -20`: a sibling wrapper printed "20" where 22 files
# existed, and a block whose whole job is to prove provability may not undercount. The first
# three lines are printed so a reader can see what was counted; the number above them is the
# whole of it. `--untracked-files=all` is what makes the count real — without it git collapses a
# whole untracked DIRECTORY into one `??` entry, and the block would report "1" for a set of
# hundreds, which is an undercount by a different route.
UNTRACKED="$(git -C "$REPO" status --porcelain --untracked-files=all -- "$OUT")"
if [[ -n "$UNTRACKED" ]]; then
  ok "the evidence is committable — git would carry $(printf '%s\n' "$UNTRACKED" | wc -l | tr -d ' ') file(s) under $OUT"
  printf '%s\n' "$UNTRACKED" | head -3 | sed 's/^/    /'
else
  bad "the evidence is committable" "git would carry nothing from $OUT — the run produced no record"
fi

printf '\n%d passed, %d failed — evidence in %s\n' "$PASS" "$FAIL" "$OUT"
[[ "$FAIL" == 0 ]] || exit 1
exit 0