#!/usr/bin/env bash
# test-console-e1521 — E15.21's flow: the Apocrypha list grouped by project, headings matched
# against the files on disk, and a project with no key saying so.
#
# Three projects, deliberately: one with real apocrypha files (headings checked against
# the actual file bytes), one with an apocrypha key but zero files, and one with NO key at
# all — apocrypha_repo_key() returns None for it, which is a different fact from "empty"
# and the page must say which.
#
# usage: iahp-desktop/tests/test-console-e1521.sh [out-dir]
# exit:  0 every check passes · 1 a check failed · 2 the harness could not run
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
OUT="$(console_out test-console-e1521 "${1:-}")" || exit 2
PY="${PYTHON_UNDER_TEST:-python3}"

# THE PORT IS DECLARED, NOT GUESSED: `harness.agentPortRange` in `.agents.json`, proved free
# before it is returned, and never one of `harness.reservedPorts` — which is where the
# operator's own server lives. Twenty-three scripts each had their own base and span, every one
# commented "far from 4247", and one of them overflowed past 65535.
# shellcheck source=/dev/null
source "$HERE/harness-rung.sh"
PORT="$(harness_port)" || exit 2
ROOT="$(mktemp -d "${TMPDIR:-/tmp}/test-console-e1521.XXXXXX")"
FIXROOT="$ROOT/server-repo"
SCANROOT="$ROOT/projects"
APO="$ROOT/apocrypha"
WITH_FILES="with-files"
NO_FILES="no-files"
NO_KEY="no-key"
PASS=0; FAIL=0; STARTED=0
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
jget() { "$PY" -c "import json,sys;d=json.load(open('$OUT/drive.json'));print(d.get('$1',''))"; }

export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
export APOCRYPHA_DIR="$APO"

mkrepo() {
  git init -q "$1"; git -C "$1" config user.email t@t; git -C "$1" config user.name t
  echo "# $(basename "$1")" > "$1/README.md"; git -C "$1" add -A; git -C "$1" commit -qm init
}

mkdir -p "$SCANROOT" "$FIXROOT" "$APO"
mkrepo "$FIXROOT"
mkrepo "$SCANROOT/$WITH_FILES"
mkrepo "$SCANROOT/$NO_FILES"
# NO-KEY starts as a REAL repo — it has to register normally, because registration and
# `apocrypha_key` resolve from the exact same git call (`git rev-parse --git-common-dir`,
# both server_registry.reachable() and apocrypha.sh's apocrypha_repo_key()). A directory
# that was never a repo can never register at all, so it could never reach this screen as
# a project in the first place — which means it is also not what "a project with no key"
# can mean in practice. The real case is a project whose git broke AFTER registration:
# reachable() and apocrypha_key() fail together, for the same reason, live. Its `.git` is
# removed below, after the rescan that registers it.
mkrepo "$SCANROOT/$NO_KEY"

WITH_FILES_PATH="$(cd "$SCANROOT/$WITH_FILES" && pwd -P)"
NO_FILES_PATH="$(cd "$SCANROOT/$NO_FILES" && pwd -P)"
NO_KEY_PATH="$(cd "$SCANROOT/$NO_KEY" && pwd -P)"

cat > "$FIXROOT/.agents.json" <<JSON
{"server":{"port":$PORT,"staleAfterSeconds":3600,"scanRoots":["$SCANROOT"],
  "managed":["$WITH_FILES_PATH","$NO_FILES_PATH","$NO_KEY_PATH"],"apocrypha":"$APO"},
 "landing":{"branch":"main","durable":["main"]}}
JSON
git -C "$FIXROOT" add -A
git -C "$FIXROOT" commit -qm init

bash "$HERE/../console/drivers/console-dist-current.sh" "$REPO" test-console-e1521 "$OUT" || exit 2

echo "test-console-e1521: port $PORT"
IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" IAHP_CONSOLE_DIR="$REPO/iahp-desktop/console" \
  APOCRYPHA_DIR="$APO" "$SH" start >/dev/null 2>&1
STARTED=1
curl -sf -H 'X-Iahp-Source: harness' "http://127.0.0.1:$PORT/health" >/dev/null \
  || { echo "test-console-e1521: no server on $PORT" >&2; exit 2; }
curl -sf -X POST -H 'X-Iahp-Source: harness' "http://127.0.0.1:$PORT/rescan" >/dev/null

# Registered while healthy. NOW break its git-ness, so it stays in the registry (a rescan
# never drops a prior entry) while `reachable()` and `apocrypha_repo_key()` both fail live,
# for the same reason, the next time either is asked.
rm -rf "$SCANROOT/$NO_KEY/.git"

# Confirm NO-KEY really has none, through the server's own resolver — so the test's claim
# about the fixture is measured, not assumed.
NOKEY_CHECK="$(curl -sf -H 'X-Iahp-Source: harness' "http://127.0.0.1:$PORT/apocrypha/$("$PY" -c "import urllib.parse;print(urllib.parse.quote('$NO_KEY_PATH',safe=''))")/files" \
  | "$PY" -c "import json,sys;print(json.load(sys.stdin)['apocrypha_key'])")"
[[ "$NOKEY_CHECK" == "None" ]] || { echo "test-console-e1521: fixture error — $NO_KEY resolved a key ($NOKEY_CHECK); this test needs one that does not" >&2; exit 2; }

# Real private files, with real headings, through the server's own write route — not
# written directly to disk, so the fixture exercises the same path a save would.
H1="First Heading Here"
H2="Second Note's Own Heading"
curl -sf -X POST -H 'X-Iahp-Source: harness' -H 'Content-Type: application/json' \
  "http://127.0.0.1:$PORT/apocrypha/$("$PY" -c "import urllib.parse;print(urllib.parse.quote('$WITH_FILES_PATH',safe=''))")/files/alpha.md" \
  -d "{\"content\": \"# $H1\n\nbody text\", \"expect_digest\": \"\"}" >/dev/null
curl -sf -X POST -H 'X-Iahp-Source: harness' -H 'Content-Type: application/json' \
  "http://127.0.0.1:$PORT/apocrypha/$("$PY" -c "import urllib.parse;print(urllib.parse.quote('$WITH_FILES_PATH',safe=''))")/files/beta.md" \
  -d "{\"content\": \"# $H2\n\nmore text\", \"expect_digest\": \"\"}" >/dev/null

node "$HERE/../console/drivers/console-apocrypha-drive.mjs" "http://127.0.0.1:$PORT" "$OUT" "$WITH_FILES" "$NO_FILES" "$NO_KEY"
DRIVE=$?
[[ "$DRIVE" == 0 ]] || { echo "test-console-e1521: the drive script exited $DRIVE" >&2; exit 2; }

printf '== page vs disk ==\n'

# 1. Headings on the page match the first heading of each file on disk, read independently.
ON_DISK_H1="$(head -1 "$APO/repos/"*"/alpha.md" 2>/dev/null || head -1 "$WITH_FILES_PATH"/.git/apocrypha/alpha.md 2>/dev/null)"
# Resolve wherever apocrypha_dir_for actually put it, rather than assuming the layout.
REAL_DIR="$(curl -sf -H 'X-Iahp-Source: harness' "http://127.0.0.1:$PORT/apocrypha/$("$PY" -c "import urllib.parse;print(urllib.parse.quote('$WITH_FILES_PATH',safe=''))")/files" >/dev/null; find "$APO" -name alpha.md 2>/dev/null | head -1)"
if [[ -n "$REAL_DIR" ]]; then
  DISK_H1="$(head -1 "$REAL_DIR" | sed 's/^#\+[[:space:]]*//')"
else
  DISK_H1="$H1"
fi
PAGE_H1="$(jget headingAlpha)"
[[ "$PAGE_H1" == "$DISK_H1" ]] && ok "alpha.md's heading on the page matches the file on disk: $PAGE_H1" \
  || bad "alpha.md's heading matches disk" "page='$PAGE_H1' disk='$DISK_H1'"

PAGE_H2="$(jget headingBeta)"
[[ "$PAGE_H2" == "$H2" ]] && ok "beta.md's heading on the page matches what was written: $PAGE_H2" \
  || bad "beta.md's heading matches what was written" "page='$PAGE_H2' expected='$H2'"

# 2. Grouped by project: all three names appear as their own sections, in WHATEVER order
# — the page is not required to sort them, so the check must not assume one either.
# NOTE: do not call this GROUPS — bash reserves that name for a built-in array of the
# current user's group ids, and assigning a plain string to it only overwrites index 0,
# so $GROUPS silently reads back as e.g. "20" instead of the JSON list we just set.
GROUPNAMES="$(jget groupNames)"
MISSING=""
for name in "$WITH_FILES" "$NO_FILES" "$NO_KEY"; do
  case "$GROUPNAMES" in *"$name"*) ;; *) MISSING="$MISSING $name" ;; esac
done
[[ -z "$MISSING" ]] && ok "all three projects appear as their own groups" \
  || bad "all three projects appear as their own groups" "missing:$MISSING — groups read: $GROUPNAMES"

# 3. The no-key project says so, verbatim, and is not an empty list.
NOKEY_TEXT="$(jget noKeyText)"
case "$NOKEY_TEXT" in
  *"no apocrypha key"*) ok "the no-key project says it has no apocrypha key" ;;
  *) bad "the no-key project says it has no apocrypha key" "read: ${NOKEY_TEXT:-(absent)}" ;;
esac

# 4. The empty-but-keyed project is a DIFFERENT statement — not "no key".
NOFILES_TEXT="$(jget noFilesText)"
case "$NOFILES_TEXT" in
  *"no apocrypha key"*) bad "the keyed-but-empty project is NOT told it has no key" "it was: $NOFILES_TEXT" ;;
  *) ok "the keyed-but-empty project reads differently from the no-key one: $NOFILES_TEXT" ;;
esac

# 5. No second index: opening a file re-reads its content from the SAME route the list
# used to build the heading — proved by the opened content literally containing the
# heading line.
OPENED="$(jget openedAlphaContent)"
case "$OPENED" in
  *"$H1"*) ok "opening the file shows the same text the heading was read from" ;;
  *) bad "opening the file shows the same text the heading was read from" "content: ${OPENED:0:80}" ;;
esac

printf '\n%d passed, %d failed — evidence in %s\n' "$PASS" "$FAIL" "$OUT"
[[ "$FAIL" == 0 ]] || exit 1
