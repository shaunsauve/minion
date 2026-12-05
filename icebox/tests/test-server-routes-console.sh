#!/usr/bin/env bash
# test-server-routes-console — E15.25's mount table and its guard, over real HTTP
# against a real server process, the same way test-server-routes.sh does it.
#
# The fixture builds its OWN console tree — an index, an asset, a dist file and a
# stand-in @tswb package — rather than pointing the server at this repo's. Two
# reasons, and the second is the one that matters: a suite that served the real
# minion-watch/console/dist would pass or fail on whether somebody had run `npx tsc` in the last
# minute, and it would be reading a tree another session may be rewriting.
#
# What it proves: every prefix resolves, dist-before-package-root ordering for
# @tswb, a path that leaves its mount is refused with a sentence, an extension this
# server declares no type for is refused rather than guessed, and E15.25 is in the
# parts list /health reports (which is what the page reads to decide a domain is
# live).
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PY="${PYTHON_UNDER_TEST:-python3}"
SH="$HERE/../server/iahp-server.sh"
# THE PORT IS DECLARED, NOT GUESSED: `harness.agentPortRange` in `.agents.json`, proved free
# before it is returned, and never one of `harness.reservedPorts` — which is where the
# operator's own server lives. Twenty-three scripts each had their own base and span, every one
# commented "far from 4247", and one of them overflowed past 65535.
# shellcheck source=/dev/null
source "$HERE/harness-rung.sh"
PORT="$(harness_port)" || exit 2
# fixture-root.sh: refuse a fixture root that is, or is inside, a real checkout
. "$HERE/fixture-root.sh"
ROOT="$(fixture_mktemp server-console test-server-routes-console)" || exit $?
FAILED=0; PASSED=0
SERVER_STARTED=0

export IAHP_SERVER_PORT="$PORT"

cleanup() {
  if [[ "$SERVER_STARTED" == 1 ]]; then
    IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" "$SH" stop >/dev/null 2>&1 || true
  fi
  rm -rf "$ROOT"
}
trap cleanup EXIT

assert() {  # assert <label> <expected> <actual>
  if [[ "$2" == "$3" ]]; then PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"
  else FAILED=$((FAILED+1)); printf '  FAIL  %s — expected %s, got %s\n' "$1" "$2" "$3"; fi
}

assert_contains() {  # assert_contains <label> <needle> <haystack>
  if [[ "$3" == *"$2"* ]]; then PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"
  else FAILED=$((FAILED+1)); printf '  FAIL  %s — %s is not in: %s\n' "$1" "$2" "$3"; fi
}

export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

FIXROOT="$ROOT/fixroot"
mkdir -p "$FIXROOT"
git init -q "$FIXROOT"
git -C "$FIXROOT" config user.email t@t
git -C "$FIXROOT" config user.name t
echo seed > "$FIXROOT/f.txt"
git -C "$FIXROOT" add -A
git -C "$FIXROOT" commit -qm init
cat > "$FIXROOT/.agents.json" <<JSON
{"server": {"port": $PORT, "staleAfterSeconds": 3600}, "landing": {"branch": "main", "durable": ["main"]}}
JSON

# A secret outside the console tree, so "leaves its mount" is a claim about this file
# rather than about a 404 that would have happened anyway.
echo "OUTSIDE-THE-MOUNT" > "$FIXROOT/outside.txt"

mkdir -p "$FIXROOT/console/public" "$FIXROOT/console/dist" \
         "$FIXROOT/console/node_modules/@tswb/core/dist" "$FIXROOT/console/node_modules/@tswb/core/css"
echo '<!DOCTYPE html><title>fixture console</title>' > "$FIXROOT/console/index.html"
echo '.fixture { color: red }'                       > "$FIXROOT/console/public/console.css"
echo 'export const FIXTURE_APP = 1'                  > "$FIXROOT/console/dist/main.js"
echo 'export const FIXTURE_CORE = 1'                 > "$FIXROOT/console/node_modules/@tswb/core/dist/index.js"
echo ':root { --fixture: 1 }'                        > "$FIXROOT/console/node_modules/@tswb/core/css/tokens.css"
# Same name in both candidate directories: dist must win, because that is the order
# the package's own `exports` map implies and the only thing that keeps
# /@tswb/core/index.js pointing at the built module.
echo 'export const FIXTURE_ROOT_SHADOW = 1'          > "$FIXROOT/console/node_modules/@tswb/core/index.js"
echo 'not a type this server declares'               > "$FIXROOT/console/public/thing.exe"

printf '== console mounts (E15.25) ==\n'
IAHP_SERVER_REPO="$FIXROOT" "$SH" start >/dev/null 2>&1
SERVER_STARTED=1
BASE="http://127.0.0.1:$PORT"

code() { curl -s -o /dev/null -w '%{http_code}' "$BASE$1"; }
ctype() { curl -s -o /dev/null -w '%{content_type}' "$BASE$1"; }
body() { curl -s "$BASE$1"; }

assert "server answers /health"              200 "$(code /health)"
assert_contains "parts carries E15.25" '"E15.25"' "$(body /health)"

assert "/ is the console"                    200 "$(code /)"
assert "/ is html"                           "text/html; charset=utf-8" "$(ctype /)"
assert_contains "/ is the index"             "fixture console" "$(body /)"

assert "/console/console.css"                200 "$(code /console/console.css)"
assert "/console/console.css is css"         "text/css; charset=utf-8" "$(ctype /console/console.css)"
assert "/app/main.js"                        200 "$(code /app/main.js)"
assert "/app/main.js is javascript"          "text/javascript; charset=utf-8" "$(ctype /app/main.js)"
assert "/@tswb/core/index.js"                200 "$(code /@tswb/core/index.js)"
assert_contains "dist wins over package root" "FIXTURE_CORE" "$(body /@tswb/core/index.js)"
assert "/@tswb/core/css/tokens.css"          200 "$(code /@tswb/core/css/tokens.css)"
assert_contains "css falls through to the package root" "--fixture" "$(body /@tswb/core/css/tokens.css)"

printf '== refusals ==\n'
# Percent-encoded so curl cannot normalise it away client-side: the guard must be the
# thing that refuses, not the HTTP client.
ESCAPED="/app/..%2F..%2Foutside.txt"
assert "a path that leaves its mount is refused" 400 "$(code "$ESCAPED")"
assert_contains "and says so"  "leaves /app/" "$(body "$ESCAPED")"
RAW="$(body "$ESCAPED")"
if [[ "$RAW" == *"OUTSIDE-THE-MOUNT"* ]]; then
  FAILED=$((FAILED+1)); printf '  FAIL  the refused body leaked the file\n'
else
  PASSED=$((PASSED+1)); printf '  ok    the refused body leaked nothing\n'
fi

assert "an undeclared extension is refused"  404 "$(code /console/thing.exe)"
assert_contains "and names the extension"    ".exe" "$(body /console/thing.exe)"
assert "a file that is not there"            404 "$(code /app/nope.js)"
assert "an unmounted prefix"                 404 "$(code /nothing/at/all.js)"
assert "the console mount is GET only"       405 "$(curl -s -o /dev/null -w '%{http_code}' -X DELETE "$BASE/app/main.js")"

printf '\n%d passed, %d failed\n' "$PASSED" "$FAILED"
[[ "$FAILED" == 0 ]] || exit 1
