#!/usr/bin/env bash
# console-fixture — stand up a server with REAL projects in it, capture the console against
# both states, and take the whole thing down again.
#
# WHY THIS EXISTS. Every console capture until now photographed a server with `scanRoots: []`,
# `managed: []` and no registered projects, because that is what this machine's own server has.
# Three consequences, each of which showed up while E15.25 was being judged:
#   - five domains sit in docs/DESIGN.md § Shell's setup region, so three of them were never
#     captured at all and the L0 judge correctly refused to score them;
#   - no list anywhere had a row, so the card row, the selection mark and the populated detail
#     panel have never been judged by anything;
#   - `detail: fixed(420)` had to be evidenced against the one domain whose own section says it
#     has no list.
# E15.26, E15.27 and E15.28 are each entirely about a populated list, so this is a prerequisite
# for their verdicts rather than a convenience.
#
# WHAT IT REFUSES TO DO. It does not touch the operator's server, their port, or their
# `.agents.json` / `.agents.local.json`. Adding a scan root to this repo to make the page look
# fuller would measure the machine instead of the product, and it is the user's config either
# way. The fixture gets its own repo root, its own port and its own scan root under a temp dir,
# and the server's REAL page is reached through IAHP_CONSOLE_DIR.
#
# NO SYMLINKS ANYWHERE IN HERE, DELIBERATELY. The obvious alternative — linking the console
# tree into the fixture — puts a symlink inside a directory this script later removes, and a
# trash-aliased `rm` can resolve a link and take its TARGET instead. That has destroyed a real
# repository on this machine twice. The env override exists precisely so this script never
# creates one.
#
# usage: _shared/console-fixture.sh <out-dir-root>
# exit:  0 both captures clean · 2 a capture reported a page error or something clipped
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/.." && pwd)"
SH="$HERE/iahp-server.sh"
OUT_ROOT="${1:-}"
if [[ -z "$OUT_ROOT" ]]; then
  echo "usage: $0 <out-dir-root>" >&2
  exit 64
fi

# THE PORT IS DECLARED, NOT GUESSED: `harness.agentPortRange` in `.agents.json`, proved free
# before it is returned, and never one of `harness.reservedPorts` — which is where the
# operator's own server lives. Twenty-three scripts each had their own base and span, every one
# commented "far from 4247", and one of them overflowed past 65535.
# shellcheck source=/dev/null
source "$HERE/harness-rung.sh"
PORT="$(harness_port)" || exit 2
ROOT="$(mktemp -d "${TMPDIR:-/tmp}/console-fixture.XXXXXX")"
FIXROOT="$ROOT/server-repo"
SCANROOT="$ROOT/projects"
STARTED=0

cleanup() {
  if [[ "$STARTED" == 1 ]]; then
    IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" "$SH" stop >/dev/null 2>&1 || true
  fi
  # Nothing under $ROOT is a link; see the header. Plain tree, plain removal.
  rm -rf "$ROOT"
}
trap cleanup EXIT

export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

mkrepo() {  # mkrepo <path>
  git init -q "$1"
  git -C "$1" config user.email t@t
  git -C "$1" config user.name t
  echo "# $(basename "$1")" > "$1/README.md"
  git -C "$1" add -A
  git -C "$1" commit -qm init
}

mkdir -p "$SCANROOT" "$FIXROOT"
mkrepo "$FIXROOT"

# Two projects, so the switcher has something to choose BETWEEN — a one-row list does not
# exercise selection. The first carries a board with cards in all three lanes, because an
# empty board and a missing board look identical on screen and only one of them is a defect.
mkrepo "$SCANROOT/alpha"
mkdir -p "$SCANROOT/alpha/docs"
cat > "$SCANROOT/alpha/docs/TODO.md" <<'MD'
# TODO — alpha

## Queued Work

- [ ] **T-ALPHA-ONE — the first card, long enough that its title has to be cut and its id must not be.**
- [ ] **T-ALPHA-TWO — a second card, so selection has somewhere to move to.**
- [ ] **T-ALPHA-THREE-WITH-A-DELIBERATELY-LONG-IDENTIFIER — an id no column may shorten.**
- [x] **T-ALPHA-DONE — a finished card, so the done lane is not empty.**
MD
git -C "$SCANROOT/alpha" add -A
git -C "$SCANROOT/alpha" commit -qm "a board with cards"

mkrepo "$SCANROOT/beta"

cat > "$FIXROOT/.agents.json" <<JSON
{
  "server": { "port": $PORT, "staleAfterSeconds": 3600, "scanRoots": ["$SCANROOT"] },
  "landing": { "branch": "main", "durable": ["main"] }
}
JSON
git -C "$FIXROOT" add -A
git -C "$FIXROOT" commit -qm "fixture config"

if [[ ! -d "$REPO/console/dist" ]]; then
  echo "console-fixture: $REPO/console/dist is missing — run 'just console-build' first" >&2
  exit 1
fi

# A BUNDLE THAT EXISTS IS NOT A BUNDLE THAT IS CURRENT. The page under test is `dist`, never
# `src`, so a harness that only checks the directory exists will drive LAST BUILD'S code and
# report green on it — the gate passes while the change it is meant to judge was never loaded.
# Every console verdict is worth exactly nothing in that state, so this refuses rather than warns.
#
# The comparison is against the newest FILE IN `dist`, never against `dist` itself: a directory's
# mtime only moves when an entry is added or removed, so a rebuild that overwrites the same
# filenames leaves it untouched and a `-newer dist` test refuses forever once src is touched.
NEWEST_DIST="$(find "$REPO/console/dist" -name '*.js' -print0 2>/dev/null | xargs -0 ls -t 2>/dev/null | head -1)"
if [[ -z "$NEWEST_DIST" ]]; then
  echo "console-fixture: REFUSED — console/dist holds no built .js at all." >&2
  echo "  Run 'just console-build' (or 'npm run build' in console/) and try again." >&2
  exit 2
fi
NEWER_SRC="$(find "$REPO/console/src" -name '*.ts' -newer "$NEWEST_DIST" -print -quit 2>/dev/null)"
if [[ -n "$NEWER_SRC" ]]; then
  echo "console-fixture: REFUSED — console/src is newer than console/dist." >&2
  echo "  $NEWER_SRC has changed since the last build, so the page would be last build's code." >&2
  echo "  Run 'just console-build' (or 'npm run build' in console/) and try again." >&2
  exit 2
fi

echo "console-fixture: port $PORT, scan root $SCANROOT"
IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" IAHP_CONSOLE_DIR="$REPO/console" \
  "$SH" start >/dev/null 2>&1
STARTED=1

BASE="http://127.0.0.1:$PORT"
if ! curl -sf "$BASE/health" >/dev/null; then
  echo "console-fixture: the server did not answer on $PORT" >&2
  exit 2
fi

FAILED=0

# EMPTY FIRST, and this ordering is the point: the setup region only exists while the registry
# is empty, so the five domains docs/DESIGN.md § Shell sends there can only be photographed
# BEFORE the rescan. Capturing populated first and then trying to get back would mean forgetting
# projects, which is a different code path and a worse fixture.
echo "console-fixture: capturing the empty state"
node "$HERE/console-capture.mjs" "$BASE" "$OUT_ROOT/empty" || FAILED=1

echo "console-fixture: rescan"
curl -sf -X POST "$BASE/rescan" >/dev/null || { echo "console-fixture: rescan failed" >&2; exit 2; }
REGISTERED="$(curl -sf "$BASE/projects" | python3 -c 'import json,sys; print(len(json.load(sys.stdin).get("projects", [])))')"
echo "console-fixture: $REGISTERED project(s) registered"
if [[ "$REGISTERED" -lt 2 ]]; then
  # A capture of a state that did not happen is worse than no capture: it would be judged as
  # though the page had been shown real projects.
  echo "console-fixture: expected 2 projects, got $REGISTERED — not capturing a state this fixture did not reach" >&2
  exit 2
fi

echo "console-fixture: capturing the populated state"
node "$HERE/console-capture.mjs" "$BASE" "$OUT_ROOT/populated" || FAILED=1

echo "console-fixture: captures under $OUT_ROOT/{empty,populated}"
exit "$FAILED"
