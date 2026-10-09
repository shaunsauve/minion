#!/usr/bin/env bash
# console-dist-current — refuse to drive the console page unless the bundle is CURRENT.
#
#   console-dist-current.sh <repo-root> <caller-name> [out-dir]
#
# The page under test is `console/dist`, never `console/src`. A harness that only checks the
# directory EXISTS will happily drive last build's code and report green on it — the gate passes
# while the change it was written to judge was never loaded. Every verdict from that run is
# worth nothing, and nothing about the output says so.
#
# One script rather than a line in each harness: ten console harnesses each carried their own
# `[[ -d console/dist ]]` and all ten were missing the staleness half. A verification idiom
# retyped from memory is the defect, not the typo in any one copy.
set -uo pipefail
REPO="${1:?usage: console-dist-current.sh <repo-root> <caller-name>}"
WHO="${2:-console harness}"

if [[ ! -d "$REPO/console/dist" ]]; then
  echo "$WHO: $REPO/console/dist is missing — run 'just console-build' first" >&2
  exit 2
fi

# Compared against the newest FILE in `dist`, never against `dist` itself: a directory's mtime
# only moves when an entry is added or removed, so a rebuild that overwrites the same filenames
# leaves it untouched and a `-newer dist` test would refuse forever once src was touched.
NEWEST_DIST="$(find "$REPO/console/dist" -name '*.js' -print0 2>/dev/null | xargs -0 ls -t 2>/dev/null | head -1)"
if [[ -z "$NEWEST_DIST" ]]; then
  echo "$WHO: console/dist holds no built .js — run 'just console-build' first" >&2
  exit 2
fi

NEWER_SRC="$(find "$REPO/console/src" -name '*.ts' -newer "$NEWEST_DIST" -print -quit 2>/dev/null)"
if [[ -n "$NEWER_SRC" ]]; then
  echo "$WHO: REFUSED — console/src is newer than console/dist." >&2
  echo "  $NEWER_SRC changed since the last build, so the page would be last build's code." >&2
  echo "  Run 'just console-build' (or 'npm run build' in console/) and try again." >&2
  exit 2
fi

# AND THE CAPTURE DIRECTORY MUST BE EMPTY, because an L0 judge reads the WHOLE directory and
# cannot tell one run's frames from another's. No harness cleared its out dir, so a second run
# into the same path left stale PNGs beside fresh ones and the judge scored a mixture: E15.17's
# verdict caught it only because the server pid is drawn in the header — 60-home.png carried
# pid 90827 while 61 and 62 carried 7637, so no sequence in that set showed a click and its
# consequence. Every console verdict taken into a reused directory has that exposure.
#
# IT REFUSES RATHER THAN DELETING. The out dir is caller-supplied, and `rm -rf` on an argument
# is how a harness erases something that was never scratch.
OUT_DIR="${3:-}"
if [[ -n "$OUT_DIR" && -d "$OUT_DIR" ]]; then
  if [[ -n "$(ls -A "$OUT_DIR" 2>/dev/null)" ]]; then
    echo "$WHO: REFUSED — the capture directory already holds files:" >&2
    echo "    $OUT_DIR" >&2
    echo "  An L0 judge reads the whole directory, so frames from an earlier run would be" >&2
    echo "  scored alongside this one's. Point at a fresh directory, or empty this one" >&2
    echo "  yourself after checking what is in it." >&2
    exit 2
  fi
fi
