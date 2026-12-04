#!/usr/bin/env bash
# test-console-fixture — stand up a server with REAL projects in it, capture the console against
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
# usage: iahp-desktop/tests/test-console-fixture.sh [out-dir-root]
# exit:  0 every assertion held · 1 an assertion failed · 2 the harness could not run
#
# WHY THIS FILE IS A SUITE AND NOT A HELPER. It was `iahp-desktop/tests/test-console-fixture.sh` — a
# fixture that stood a server up and took two captures — and NOTHING SOURCED IT. Every
# other console fixture is called by a suite; this one was called by nothing, which makes
# it dead code carrying claims: the "refuses to capture a state this fixture did not
# reach" guard was guarding nothing, because nothing ran it. So it was renamed into the
# discovered set and its refusals became ASSERTIONS: the guard that used to be a refusal
# nobody reached is now a check that can go red.
#
# WHAT IT ASSERTS, and why each one can fail:
#   - the bundle is current before anything is driven (`console-dist-current.sh`)
#   - the EMPTY state was really captured — a report and frames on disk
#   - the rescan really registered the fixture's projects, so the POPULATED capture is a
#     capture of a state that HAPPENED and not of one that was hoped for
#   - the POPULATED state was really captured
#   - and the two captures DIFFER, so the populated frame is not the empty frame wearing
#     another name
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
SH="$HERE/../server/iahp-server.sh"
PASS=0; FAIL=0
ok()  { PASS=$((PASS+1)); printf '  ok    %s\n' "$1"; }
bad() { FAIL=$((FAIL+1)); printf '  FAIL  %s — %s\n' "$1" "$2"; }

# THE OUT-DIRECTORY IS OPTIONAL, and `run-suites.sh` runs every suite with NO arguments.
# A suite that needs one is a suite nobody runs, which is the state this whole rename
# exists to end. A bare invocation gets a fresh directory under `docs/captures/`, where
# git carries it, and the receipt names it so the frames can be read afterwards.
# shellcheck source=/dev/null
. "$HERE/../console/drivers/console-out.sh"
OUT_ROOT="$(console_out test-console-fixture "${1:-}")" || exit 2

# THE PORT IS DECLARED, NOT GUESSED: `harness.agentPortRange` in `.agents.json`, proved free
# before it is returned, and never one of `harness.reservedPorts` — which is where the
# operator's own server lives. Twenty-three scripts each had their own base and span, every one
# commented "far from 4247", and one of them overflowed past 65535.
# shellcheck source=/dev/null
source "$HERE/harness-rung.sh"
PORT="$(harness_port)" || exit 2
ROOT="$(mktemp -d "${TMPDIR:-/tmp}/test-console-fixture.XXXXXX")"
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

# THE BUNDLE IS THE PAGE UNDER TEST, and driving last build's code is how ten harnesses once
# reported green on a change that was never loaded. Refused, not warned. This file used to
# carry its OWN copy of that check — the duplication `console-dist-current.sh`'s header
# complains about, in a file that also never ran — so it calls the one guard now, which
# also refuses a capture directory that already holds files.
bash "$HERE/../console/drivers/console-dist-current.sh" "$REPO" test-console-fixture "$OUT_ROOT" || exit 2

echo "test-console-fixture: port $PORT, scan root $SCANROOT"
IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" IAHP_CONSOLE_DIR="$REPO/iahp-desktop/console" \
  "$SH" start >/dev/null 2>&1
STARTED=1

BASE="http://127.0.0.1:$PORT"
if ! curl -sf "$BASE/health" >/dev/null; then
  echo "test-console-fixture: the server did not answer on $PORT" >&2
  exit 2
fi

FAILED=0

# EMPTY FIRST, and this ordering is the point: the setup region only exists while the registry
# is empty, so the five domains docs/DESIGN.md § Shell sends there can only be photographed
# BEFORE the rescan. Capturing populated first and then trying to get back would mean forgetting
# projects, which is a different code path and a worse fixture.
echo "test-console-fixture: capturing the empty state"
node "$HERE/../console/drivers/console-capture.mjs" "$BASE" "$OUT_ROOT/empty" || FAILED=1
if [[ -f "$OUT_ROOT/empty/capture-report.json" ]]; then
  ok "the empty state was captured"
else
  bad "the empty state was captured" "no capture-report.json under $OUT_ROOT/empty"
fi

echo "test-console-fixture: rescan"
curl -sf -X POST "$BASE/rescan" >/dev/null || { echo "test-console-fixture: rescan failed" >&2; exit 2; }
REGISTERED="$(curl -sf "$BASE/projects" | python3 -c 'import json,sys; print(len(json.load(sys.stdin).get("projects", [])))')"
echo "test-console-fixture: $REGISTERED project(s) registered"
if [[ "$REGISTERED" -lt 2 ]]; then
  # A capture of a state that did not happen is worse than no capture: it would be judged as
  # though the page had been shown real projects. This was a REFUSAL in a file nothing ran,
  # so it guarded nothing; as an assertion it is a check that can go red.
  bad "the rescan registered the fixture's projects" \
      "expected 2, got $REGISTERED — the populated capture would photograph a state that did not happen"
  exit 1
fi
ok "the rescan registered $REGISTERED project(s), so the populated state is a state that happened"

echo "test-console-fixture: capturing the populated state"
node "$HERE/../console/drivers/console-capture.mjs" "$BASE" "$OUT_ROOT/populated" || FAILED=1
if [[ -f "$OUT_ROOT/populated/capture-report.json" ]]; then
  ok "the populated state was captured"
else
  bad "the populated state was captured" "no capture-report.json under $OUT_ROOT/populated"
fi

# AND THE TWO CAPTURES ARE NOT THE SAME PICTURE. A populated capture that is byte-for-byte
# the empty one is a populated capture of nothing: the fixture reached the state and the
# page did not show it. This is the check that turns "a capture exists" into "a capture of
# the state the fixture reached", and it is the one thing the old refusal could not say —
# a refusal stops the run, an assertion is a fact about the run.
DIFFER="$(python3 - "$OUT_ROOT/empty" "$OUT_ROOT/populated" <<'PY'
import hashlib, os, sys
def digest(d):
    if not os.path.isdir(d):
        return None
    h = hashlib.sha256()
    for name in sorted(os.listdir(d)):
        p = os.path.join(d, name)
        if os.path.isfile(p):
            h.update(name.encode())
            with open(p, 'rb') as f:
                h.update(f.read())
    return h.hexdigest()
a, b = sys.argv[1], sys.argv[2]
da, db = digest(a), digest(b)
if da is None or db is None:
    print("missing")
elif da == db:
    print("same")
else:
    print("different")
PY
)"
case "$DIFFER" in
  different) ok "and the populated capture is not the empty capture wearing another name" ;;
  same)      bad "the populated capture differs from the empty one" "the two capture directories hash the same" ;;
  *)         bad "the populated capture differs from the empty one" "a capture directory is missing, so there is nothing to compare" ;;
esac

printf '\n  %s passed, %s failed — captures under %s/{empty,populated}\n' "$PASS" "$FAIL" "$OUT_ROOT"
[[ "$FAIL" -eq 0 ]] || exit 1
exit "$FAILED"
