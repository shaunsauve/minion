#!/usr/bin/env bash
# test-server-routes-board — E15.13's per-part suite for board.py: a REAL server
# process, started on a non-default port against throwaway fixture repos, driven over
# real HTTP exactly the way a client would. Separate from _shared/test-server-routes.sh
# (shared, another part's file) and from kb/test-edit.sh (which proves kb/edit.py's own
# mutations directly, no HTTP) — this one proves only the wiring: a project key resolves
# to a repo, a mutation lands in the markdown file and is readable back through git, and
# an unknown card id or project key comes back as a structured error, never a 500.
#
# PERCEPTUAL GAP, DELIBERATELY NOT CLOSED HERE (docs/EPICS.md § E15.2 / E15.13): a 200
# from GET .../board proves the JSON shape, never that a rendered board would show the
# right lane to a person looking at it. This repo declares no `harness`, so that
# criterion stays UNPROVEN and routed to /visual-tester — this suite does not claim it.
#
# EMPTY IS A REFUSAL HERE TOO: if the server fails to start, this suite reports FAILED
# and exits nonzero rather than skipping quietly.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PY="${PYTHON_UNDER_TEST:-python3}"
SH="$HERE/iahp-server.sh"
PORT=$(( 51000 + ($$ % 9000) ))  # far from 4247 and from test-server-routes.sh's own range
ROOT="$(mktemp -d "${TMPDIR:-/tmp}/server-routes-board.XXXXXX")"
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

jget() { "$PY" -c "import json,sys; d=json.load(sys.stdin); print(d$1)"; }  # jget '["key"]'

export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

# -- fixtures: the server's OWN repo (config lives here), plus a project repo with a
# real docs/TODO.md and docs/EPICS.md — same shape kb/test-edit.sh seeds, so this suite
# exercises the identical parser/editor kb's own gate already proved. ------------------
FIXROOT="$ROOT/fixroot"
mkdir -p "$FIXROOT"
git init -q -b main "$FIXROOT"
git -C "$FIXROOT" config user.email t@t
git -C "$FIXROOT" config user.name t
echo seed > "$FIXROOT/f.txt"
git -C "$FIXROOT" add -A
git -C "$FIXROOT" commit -qm init

PROJECT="$ROOT/project"
mkdir -p "$PROJECT/docs"
git init -q -b main "$PROJECT"
git -C "$PROJECT" config user.email t@t
git -C "$PROJECT" config user.name t
cat > "$PROJECT/docs/TODO.md" <<'EOF'
# TODO

## Queued Work

- [ ] **T-ALPHA — first task.**
  a continuation line that must travel with it

- [ ] **T-BETA — second task.**
EOF
cat > "$PROJECT/docs/EPICS.md" <<'EOF'
# EPICS

### E1 — an epic part
**Priority:** 3 · **Stream:** `x`

body of E1
EOF
git -C "$PROJECT" add -A
git -C "$PROJECT" commit -qm seed

cat > "$FIXROOT/.agents.json" <<JSON
{"server": {"port": $PORT, "staleAfterSeconds": 3600, "managed": ["$PROJECT"]}, "landing": {"branch": "main", "durable": ["main"]}}
JSON

export IAHP_SERVER_REPO="$FIXROOT"

# -- start: EMPTY IS A REFUSAL applies to the suite itself ----------------------------
if "$SH" start; then
  SERVER_STARTED=1
else
  echo "test-server-routes-board: the server would not start — refusing to report any pass" >&2
  echo "  0 passed, 1 failed."
  exit 1
fi

BASE="http://127.0.0.1:$PORT"

curl -s -X POST "$BASE/rescan" -d '{}' >/dev/null

PROJECT_COMMON="$(git -C "$PROJECT" rev-parse --path-format=absolute --git-common-dir)"
KEY="$("$PY" -c "import urllib.parse; print(urllib.parse.quote('$PROJECT_COMMON', safe=''))")"

# =============================================================================
# GET /projects/<key>/board — the board matches what kb/board.py itself would parse
# =============================================================================
board1="$(curl -s "$BASE/projects/$KEY/board")"
ids="$(echo "$board1" | "$PY" -c "import json,sys; d=json.load(sys.stdin); print(sorted(c['id'] for lane in d['lanes'].values() for c in lane))")"
assert "GET board: all three fixture cards present" "['E1', 'T-ALPHA', 'T-BETA']" "$ids"
assert "GET board: T-ALPHA starts in backlog" "backlog" \
  "$(echo "$board1" | "$PY" -c "import json,sys; d=json.load(sys.stdin); print(next(c['lane'] for lane in d['lanes'].values() for c in lane if c['id']=='T-ALPHA'))")"

# =============================================================================
# Each of the five mutations lands in the markdown file — proven by `git diff`,
# a DIFFERENT path than the one that wrote it (docs/EPICS.md § E15.2's own PROVEN BY).
# =============================================================================
curl -s -X POST "$BASE/projects/$KEY/board/E1/priority" -d '{"value":"1"}' >/dev/null
prio_diff="$(git -C "$PROJECT" diff -- docs/EPICS.md)"
assert "priority: git diff on EPICS.md shows the new value" "True" \
  "$([[ "$prio_diff" == *'**Priority:** 1'* ]] && echo True || echo False)"

curl -s -X POST "$BASE/projects/$KEY/board/T-ALPHA/text" -d '{"value":"**T-ALPHA — renamed first task.**"}' >/dev/null
text_diff="$(git -C "$PROJECT" diff -- docs/TODO.md)"
assert "text: git diff on TODO.md shows the new title" "True" \
  "$([[ "$text_diff" == *'renamed first task'* ]] && echo True || echo False)"

complete1="$(curl -s -X POST "$BASE/projects/$KEY/board/T-BETA/complete")"
assert "complete: message names the toggled card" "toggled T-BETA" "$(echo "$complete1" | jget '["message"]')"
done_lane="$("$PY" -c "
import re
for ln in open('$PROJECT/docs/TODO.md'):
    if 'T-BETA' in ln:
        print('x' in re.match(r'\s*- \[(.)\]', ln).group(1).lower())
        break
")"
assert "complete: T-BETA's checkbox is now [x]" "True" "$done_lane"

reorder1="$(curl -s -X POST "$BASE/projects/$KEY/board/T-ALPHA/reorder" -d '{"direction":"down"}')"
assert "reorder: message names the moved card" "moved T-ALPHA down" "$(echo "$reorder1" | jget '["message"]')"

delete1="$(curl -s -X DELETE "$BASE/projects/$KEY/board/E1")"
assert "delete: message names the deleted card" "delete applied to E1" "$(echo "$delete1" | jget '["message"]')"
assert "delete: E1 is gone from the markdown file" "False" \
  "$(grep -q '^### E1' "$PROJECT/docs/EPICS.md" && echo True || echo False)"

# =============================================================================
# Concurrent mutations against the SAME card, over REAL HTTP, never crash the
# write — each lands as a clean "toggled ..." or kb's own "REFUSED ..." string,
# never an unhandled 500. This is a regression check for a genuine race this suite
# found by driving the route concurrently: kb/edit.py's read_lines()/write_lines()
# assume one writer at a time (true for the single-keystroke TUI); ten concurrent
# HTTP requests against the same card reproduced an uncaught FileNotFoundError on
# first contact. Fixed in THIS file only (board.py's _MUTATION_LOCK) — kb/edit.py
# and server_board.py are untouched, per docs/EPICS.md § E15.13's "a module that
# cannot be exposed without changing it is a finding, not a patch": the race was in
# how this module called a single-writer module concurrently, not in the module.
# =============================================================================
concurrent="$("$PY" - "$PORT" "$KEY" <<'PYEOF'
import sys, threading, json, urllib.request, urllib.error
port, key = sys.argv[1], sys.argv[2]
out = []
lock = threading.Lock()
def fire():
    req = urllib.request.Request(
        f"http://127.0.0.1:{port}/projects/{key}/board/T-BETA/complete", data=b"", method="POST")
    try:
        with urllib.request.urlopen(req) as r:
            body = json.loads(r.read())
            with lock: out.append(r.status)
    except urllib.error.HTTPError as e:
        with lock: out.append(e.code)
threads = [threading.Thread(target=fire) for _ in range(10)]
for t in threads: t.start()
for t in threads: t.join()
print(sorted(out))
PYEOF
)"
assert "10 concurrent same-card mutations: all 200, zero 500s" "[200, 200, 200, 200, 200, 200, 200, 200, 200, 200]" "$concurrent"

# The claim store is never written by this module (docs/EPICS.md § E15.2's own
# prohibition) — no .git/iahp-claims directory exists in the fixture at all, and this
# whole run must not have created one.
assert "the claim store was never created" "False" \
  "$([[ -d "$PROJECT/.git/iahp-claims" ]] && echo True || echo False)"

# =============================================================================
# Error paths: unknown project key and unknown card id are structured errors,
# never an unhandled 500.
# =============================================================================
status_no_project="$(curl -s -o /dev/null -w '%{http_code}' "$BASE/projects/%2Fno%2Fsuch%2Fthing/board")"
assert "unknown project key: 404" "404" "$status_no_project"
err_no_project="$(curl -s "$BASE/projects/%2Fno%2Fsuch%2Fthing/board" | jget '["error"]')"
assert "unknown project key: error=no_such_project" "no_such_project" "$err_no_project"

status_no_card="$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/projects/$KEY/board/NOSUCHCARD/complete")"
assert "unknown card id: 400, never a 500" "400" "$status_no_card"
err_no_card="$(curl -s -X POST "$BASE/projects/$KEY/board/NOSUCHCARD/complete" | jget '["error"]')"
assert "unknown card id: error=bad_request" "bad_request" "$err_no_card"

missing_value="$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/projects/$KEY/board/T-BETA/text" -d '{}')"
assert "missing required field: 400" "400" "$missing_value"

# =============================================================================
# add: the one board route with no <cid>, because the id does not exist yet
# =============================================================================
# THE WITNESS IS THE FILE, not the response and not the render. A write route that is
# believed on its own 200 is the shape every other assertion here avoids: the card has to
# be in docs/TODO.md, in the file's own `- [ ] **...**` shape, under Queued Work.
add_status="$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/projects/$KEY/board/cards" \
  -d '{"text": "T-ADDED — created over HTTP"}')"
assert "add: 200" "200" "$add_status"
assert "add: the line is in docs/TODO.md, in the file's own shape" "1" \
  "$(grep -cxF -- '- [ ] **T-ADDED — created over HTTP**' "$PROJECT/docs/TODO.md")"
assert "add: and the board now renders it" "T-ADDED" \
  "$(curl -s "$BASE/projects/$KEY/board" | "$PY" -c "
import json,sys
b=json.load(sys.stdin)
print(next((c['id'] for c in b['lanes']['backlog'] if c['id']=='T-ADDED'), 'MISSING'))")"

# The must-fail set. A create route that accepts anything writes garbage into the one file
# claim.sh reads, so each refusal is checked for its CODE and not merely for non-200.
add_no_text="$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/projects/$KEY/board/cards" -d '{}')"
assert "add: missing text is 400, never a 500" "400" "$add_no_text"
add_blank="$(curl -s -X POST "$BASE/projects/$KEY/board/cards" -d '{"text": "   "}' | jget '["error"]')"
assert "add: whitespace-only text is refused as bad_request" "bad_request" "$add_blank"
add_nonstr="$(curl -s -X POST "$BASE/projects/$KEY/board/cards" -d '{"text": 42}' | jget '["error"]')"
assert "add: a non-string text is refused as bad_request" "bad_request" "$add_nonstr"
# And a refusal must not have written: the file is the witness here too.
assert "add: a refused create wrote nothing" "0" \
  "$(grep -c '^- \[ \] \*\*42\*\*$' "$PROJECT/docs/TODO.md")"

echo
echo "  ${PASSED} passed, ${FAILED} failed."
[[ "$FAILED" -eq 0 ]]
