#!/usr/bin/env bash
# console-dist-current — refuse to drive the console page unless the bundle is CURRENT.
#
#   console-dist-current.sh <repo-root> <caller-name> [out-dir]
#
# The page under test is `console/dist`, never `minion-watch/console/src`. A harness that only checks the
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

if [[ ! -d "$REPO/minion-watch/console/dist" ]]; then
  echo "$WHO: $REPO/minion-watch/console/dist is missing — run 'just console-build' first" >&2
  exit 2
fi

# Compared against the newest FILE in `dist`, never against `dist` itself: a directory's mtime
# only moves when an entry is added or removed, so a rebuild that overwrites the same filenames
# leaves it untouched and a `-newer dist` test would refuse forever once src was touched.
NEWEST_DIST="$(find "$REPO/minion-watch/console/dist" -name '*.js' -print0 2>/dev/null | xargs -0 ls -t 2>/dev/null | head -1)"
if [[ -z "$NEWEST_DIST" ]]; then
  echo "$WHO: console/dist holds no built .js — run 'just console-build' first" >&2
  exit 2
fi

NEWER_SRC="$(find "$REPO/minion-watch/console/src" -name '*.ts' -newer "$NEWEST_DIST" -print -quit 2>/dev/null)"
if [[ -n "$NEWER_SRC" ]]; then
  echo "$WHO: REFUSED — minion-watch/console/src is newer than console/dist." >&2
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

# AND EVERY `file:` DEPENDENCY MUST STILL BE THERE, because the page is served from it rather
# than bundled into dist. The install extracts a copy from minion-watch/console/.pin; a directory `file:`
# link is a symlink, and when that target disappeared `dist` was current, the server started, the
# health route answered — and the page served a blank body with four 404s on its stylesheets and
# its one import. Every console harness then sat for thirty seconds and died on
# `waitForSelector('.ic-health .ic-health-value')`, which names nothing a reader can act on.
#
# The dependency names come from `minion-watch/console/package.json`, never from this file: a second list of
# packages is a second thing to forget to update.
PKG="$REPO/minion-watch/console/package.json"
if [[ -f "$PKG" ]]; then
  while IFS= read -r dep; do
    [[ -n "$dep" ]] || continue
    target="$REPO/minion-watch/console/node_modules/$dep"
    if [[ ! -e "$target" ]]; then
      echo "$WHO: REFUSED — the page's dependency $dep is not there." >&2
      if [[ -L "$target" ]]; then
        echo "  $target is a symlink whose target is gone:" >&2
        echo "    $(readlink "$target")" >&2
        echo "  The page would serve a blank body and 404 on its stylesheets and its import," >&2
        echo "  and the driver would die on a thirty-second wait for the health readout." >&2
      else
        echo "  $target does not exist — run 'npm install' in console/." >&2
      fi
      exit 2
    fi
  done < <("${PYTHON_UNDER_TEST:-python3}" -c "
import json
deps = json.load(open('$PKG')).get('dependencies') or {}
for name, spec in deps.items():
    if str(spec).startswith('file:'):
        print(name)")
fi
