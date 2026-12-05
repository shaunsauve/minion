#!/usr/bin/env bash
# console-fleet — N real repos under one scan root, so the page is measured at the size it
# is actually used at.
#
# WHY THIS EXISTS, AND WHY IT IS NOT THE SAME AS test-console-fixture.sh.
#
# Every fixture this repo has ever built makes TWO projects. The richest makes thirteen ROWS of
# worktree, not thirteen repos. So eleven screens have been built and judged, and none of them has
# ever been rendered at the size an operator actually runs: a directory of repositories with live
# sessions. That is E20.1's finding, and this script is its instrument.
#
# WHAT IS REAL HERE, and why each piece matters:
#   - real `git init` repos with real commits, because the counts are git facts
#   - real BRANCHES, so the Board and the switcher have something to switch between
#   - real LINKED WORKTREES, so Sessions and Worktrees have rows at all
#   - real TMUX SESSIONS holding a cwd inside a repo, so "which session is running where" is answerable
#   - a real claim store per repo, because the Board's doing-lane reads it
#
# Nothing here is a stub. A fixture of fakes measures the fixture.
#
# IT IS ALSO THE SLOW PART, and that is the finding: a real repo costs real time to create, and
# 40 of them cost 40× something. Building the fleet is itself measured (see TIMING below) because
# "how long does it take to have 40 projects" is an answer an operator wants.
#
# usage: minion-watch/console/drivers/console-fleet.sh <count> <out-dir-root>
# prints: the scan root on stdout, and a timing line per phase on stderr
# exit:   0 built · 2 refused (the path is not a throwaway) · 3 a repo failed to build
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
[ -r "$HERE/../../../_shared/fixture-root.sh" ] && . "$HERE/../../../_shared/fixture-root.sh"
[ -r "$HERE/../../../_shared/harness-rung.sh" ] && . "$HERE/../../../_shared/harness-rung.sh"

N="${1:-12}"
OUT="${2:-$(mktemp -d "${TMPDIR:-/tmp}/fleet.XXXXXX")}"
declare -a TMPSESSIONS=()
# SESSIONS OUTLIVE THE BUILD, or the fleet measures nothing.
#
# The first version killed its own sessions on exit, which meant a caller could never hold the
# fleet open long enough to measure it: the script built 4 repos, exited, and took the only
# live session with it. **A fixture that cannot be observed is not a fixture.** So the session
# lifetime is EXPLICIT — default is to keep them (the caller owns the cleanup, and says how in
# the receipt), and `FLEET_KEEP_SESSIONS=0` restores the kill-on-exit behaviour for a one-shot run.
KEEP="${FLEET_KEEP_SESSIONS:-1}"
cleanup() {
  [[ "$KEEP" == "1" ]] && return 0
  for s in "${TMPSESSIONS[@]:-}"; do [[ -n "$s" ]] && tmux kill-session -t "$s" 2>/dev/null; done
  return 0
}
trap cleanup EXIT

# THE REFUSAL, before a single directory exists. A harness that writes fixture files into
# whatever path it is handed destroyed this repo's README once already; `_shared/fixture-root.sh`
# exists for exactly that and is not optional here.
if declare -F fixture_guard >/dev/null 2>&1; then
  fixture_guard "$OUT" "console-fleet" || exit 2
fi

SCAN="$OUT/scan"
mkdir -p "$SCAN"

t0=$(python3 -c 'import time;print(time.time())')
built=0; sessions=0
# THE NAME MUST NOT DEPEND ON THE COUNT. `seq -w 1 3` gives 1/2/3 and `seq -w 1 12`
# gives 01..12, so a fixture that worked at three repos named itself differently at twelve
# and every caller that assumed `repo-3` broke. **`FLEET_N` was a decorative parameter on
# the suite for exactly this reason** (2026-12-13): the suite passed at 3 and could not be
# raised. The width is now stated, not inferred from the count.
_width="${#N}"
for i in $(seq 1 "$N"); do
  printf -v i "%0${_width}d" "$i"
  R="$SCAN/repo-$i"
  git init -q -b main "$R" || { echo "console-fleet: repo-$i failed to init" >&2; exit 3; }
  git -C "$R" config user.email "f$i@fleet.test"; git -C "$R" config user.name "Fleet $i"
  git -C "$R" config receive.denyCurrentBranch updateInstead

  # a few commits, so a history exists to measure against
  for c in 1 2 3; do
    mkdir -p "$R/src"
    echo "line $c" >> "$R/src/file.txt"
    git -C "$R" add -A
    GIT_AUTHOR_DATE="2026-01-0${c}T12:00:00" GIT_COMMITTER_DATE="2026-01-0${c}T12:00:00" \
      git -C "$R" commit -qm "commit $c"
  done

  # branches, so the Board and the switcher have something to switch between
  git -C "$R" branch "feature/$i-a"
  git -C "$R" branch "feature/$i-b"

  # a task file, so the Board is not empty in every repo
  mkdir -p "$R/docs"
  {
    echo "- [ ] **T-FLEET-$i-A — a real task so the board is not empty.**"
    echo "- [ ] **T-FLEET-$i-B — a second, so lanes are plural.**"
  } > "$R/docs/TODO.md"
  git -C "$R" add -A; git -C "$R" commit -qm "backlog"

  # a claim store entry, because the doing-lane reads the COMMON DIR and not the working tree
  COMMON="$(git -C "$R" rev-parse --path-format=absolute --git-common-dir)"
  mkdir -p "$COMMON/iahp-claims/T-FLEET-$i-B"
  printf 'id=T-FLEET-$i-B\nworker=fleet\nstatus=in_progress\npid=%s\n' "$$" \
    > "$COMMON/iahp-claims/T-FLEET-$i-B/meta"

  # a linked worktree, so Sessions and Worktrees have rows. Only every third repo: 40 sessions
  # would measure tmux's ceiling rather than the page's.
  # `(( i % 3 ))` where i is ZERO-PADDED ("08") is an OCTAL parse error in bash, and
  # `set -u` is not the only thing that stops here: repos 08 and 09 silently got no
  # worktree and no session. A fixture that quietly drops what it meant to build measures
  # less than it claims. 10# forces base ten.
  if (( 10#$i % 3 == 0 )); then
    git -C "$R" worktree add -q "$OUT/wt/repo-$i-live" "feature/$i-a" 2>/dev/null \
      && mkdir -p "$(dirname "$OUT/wt/repo-$i-live")"
    # a REAL session holding that cwd — this is what "many agents" means here, and it is the only
    # way Sessions can have a row with a live process behind it.
    # NAMESPACED BY FLEET, not by repo number. Two fleets built minutes apart both
    # wanted a session called `fleet-03`, and `tmux new-session` FAILS SILENTLY on a
    # duplicate: the first fleet kept its session, the second reported 9 built when it
    # had attempted 13. **A fixture that reports the count it achieved as though it
    # were the count it intended is measuring itself, not the product.**
    s="fleet$$-$i"
    tmux new-session -d -s "$s" -c "$OUT/wt/repo-$i-live" "exec sleep 600" 2>/dev/null \
      && TMPSESSIONS+=("$s") && sessions=$((sessions+1))
  fi
  built=$((built+1))
done

mkdir -p "$OUT/wt" 2>/dev/null
t1=$(python3 -c 'import time;print(time.time())')

{
  echo "console-fleet: $built repo(s), $sessions live session(s), $((built*3)) branch(es) under $SCAN"
  echo "console-fleet: built in $(python3 -c "print(f'{$t1-$t0:.1f}')")s for $built repos"
  if [[ "$KEEP" == "1" ]]; then
    echo "console-fleet: $sessions session(s) LEFT RUNNING — kill them with: tmux kill-session -t fleet$$-*"
  fi
} >&2

printf '%s\n' "$SCAN"