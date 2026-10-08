#!/usr/bin/env bash
# console-dist-current — refuse to drive the console page unless the bundle is CURRENT.
#
#   console-dist-current.sh <repo-root> <caller-name>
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
