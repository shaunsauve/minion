#!/usr/bin/env bash
# test-server-routes-reap — E15.13's HTTP-level suite for server_routes/reap.py: a REAL
# server process, started on a non-default port, driven over real HTTP exactly the way a
# client would — the same posture as test-server-routes.sh (E15.1), applied to E15.6's two
# new endpoints. This is NOT a repeat of test-server-reap.sh (which calibrates
# server_reap.py's relay/gate against 45 cases with no HTTP involved); this suite proves
# the WIRING: that POST /reap/<repo>/preview hands back the exact same bytes
# worktree-reap.sh prints, and that POST /reap/<repo>/apply cannot be reached without a
# preceding preview, over the wire.
#
# NEVER applies anything real: worktree-reap.sh is only ever invoked here via this
# server's --porcelain preview path, through fixture repos built fresh under $TMPDIR and
# torn down on exit. apply() either refuses (bogus token, wrong repo, reused token, a preview
# the repo has moved under) or DELETES — E15.15 carries the deletion that E15.6 deliberately
# stopped short of. § 4 asserts the HTTP SHAPE of that: the status, the error code, the body's
# own fields. It deliberately does not re-prove the behaviour against git — that is
# test-server-reap-apply.sh's job, and proving it in both places grows the test population
# without adding coverage.
#
# EMPTY IS A REFUSAL HERE TOO (run-suites.sh's own rule): if the server fails to start,
# this suite reports FAILED and exits nonzero rather than skipping quietly.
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
ROOT="$(fixture_mktemp server-routes-reap-cal test-server-routes-reap)" || exit $?
FAILED=0; PASSED=0
SERVER_STARTED=0

export IAHP_SERVER_PORT="$PORT"
export GIT_AUTHOR_DATE="2026-01-01T00:00:00" GIT_COMMITTER_DATE="2026-01-01T00:00:00"
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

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
urlenc() { "$PY" -c "import urllib.parse,sys; print(urllib.parse.quote(sys.argv[1], safe=''))" "$1"; }

# post_with_status <url> <json-body> -> "<status>\t<body>", one line, no embedded
# newlines (json.dumps escapes any real newline inside a string field as \n, two
# characters) so splitting on the trailing marker is safe.
post_with_status() {
  local resp status body
  resp="$(curl -s -w $'\nHTTPSTATUS:%{http_code}' -X POST "$1" -d "$2")"
  status="${resp##*HTTPSTATUS:}"
  body="${resp%$'\n'HTTPSTATUS:*}"
  printf '%s\t%s\n' "$status" "$body"
}

mkrepo() {  # mkrepo <name> -> a repo on `main` with one commit
  local n="$1"
  git init -q "$ROOT/$n"
  git -C "$ROOT/$n" symbolic-ref HEAD refs/heads/main
  echo seed > "$ROOT/$n/file.txt"
  git -C "$ROOT/$n" add -A && git -C "$ROOT/$n" commit -qm init
}

unlanded_branch() {  # unlanded_branch <repo> <branch> -- one commit main never got
  local r="$1" b="$2"
  git -C "$ROOT/$r" checkout -q -b "$b" main
  echo "$b" >> "$ROOT/$r/file.txt"
  git -C "$ROOT/$r" commit -qam "$b stranded work"
  git -C "$ROOT/$r" checkout -q main
}

spent_branch() {  # spent_branch <repo> <branch> -- fully merged into main, so REAPABLE
  local r="$1" b="$2"
  git -C "$ROOT/$r" checkout -q -b "$b" main
  echo "$b" >> "$ROOT/$r/file.txt"
  git -C "$ROOT/$r" commit -qam "$b work"
  git -C "$ROOT/$r" checkout -q main
  git -C "$ROOT/$r" merge -q --no-ff "$b" -m "merge $b"
}

# -- fixtures: the server's OWN repo (config lives here), plus two reap targets ------
FIXROOT="$ROOT/fixroot"
mkdir -p "$FIXROOT"
mkrepo "fixroot"
cat > "$FIXROOT/.agents.json" <<JSON
{"server": {"port": $PORT, "staleAfterSeconds": 3600}, "landing": {"branch": "main", "durable": ["main"]}}
JSON

mkrepo repoA
unlanded_branch repoA worktree-stranded
# A branch that is actually reapable, so § 4's apply has something to delete. Without one,
# "apply reaped exactly what the preview approved" compares "" to "" and passes vacuously.
spent_branch repoA worktree-spent

mkrepo repoB
unlanded_branch repoB worktree-other-stranded

mkrepo repoC
unlanded_branch repoC worktree-ordinary
unlanded_branch repoC "wip/quarantine/dirty-rescue"

export IAHP_SERVER_REPO="$FIXROOT"

if "$SH" start; then
  SERVER_STARTED=1
else
  echo "test-server-routes-reap: the server would not start — refusing to report any pass" >&2
  echo "  0 passed, 1 failed."
  exit 1
fi

BASE="http://127.0.0.1:$PORT"

health="$(curl -s "$BASE/health")"
assert "GET /health: ok=true with reap.py loaded" "True" "$(echo "$health" | jget '["ok"]')"

# =============================================================================
# 1. Byte-identical relay — the measure E15.6 is proven against, now over HTTP.
#    Both sides go through the same bash command-substitution trailing-newline
#    strip, so the comparison is fair (mirrors test-server-reap.sh's own proof).
# =============================================================================
for repo in repoA repoB repoC; do
  direct="$("$HERE/worktree-reap.sh" "$ROOT/$repo" --porcelain)"
  key="$(urlenc "$ROOT/$repo")"
  via_http="$(curl -s -X POST "$BASE/reap/$key/preview" \
    | "$PY" -c "import json,sys; sys.stdout.write(json.load(sys.stdin)['raw'])")"
  assert "POST /reap/<repo>/preview: raw byte-identical to worktree-reap.sh — $repo" \
    "$direct" "$via_http"
done

# =============================================================================
# 2. Quarantine surfaced distinctly in the HTTP response, never filtered out of rows
# =============================================================================
keyC="$(urlenc "$ROOT/repoC")"
previewC="$(curl -s -X POST "$BASE/reap/$keyC/preview")"
adjud_branches="$(echo "$previewC" | "$PY" -c "
import json, sys
d = json.load(sys.stdin)
print(sorted(r['branch'] for r in d['needing_adjudication']))
")"
assert "preview: needing_adjudication flags only the quarantine branch" \
  "['wip/quarantine/dirty-rescue']" "$adjud_branches"
rows_branches="$(echo "$previewC" | "$PY" -c "
import json, sys
d = json.load(sys.stdin)
print(sorted(r['branch'] for r in d['rows']))
")"
assert "preview: rows still carries the quarantine branch too (nothing filtered)" \
  "['wip/quarantine/dirty-rescue', 'worktree-ordinary']" "$rows_branches"

# =============================================================================
# 3. apply() is unreachable without a preceding preview — the hard property, over HTTP
# =============================================================================
keyA="$(urlenc "$ROOT/repoA")"
IFS=$'\t' read -r status body <<< "$(post_with_status "$BASE/reap/$keyA/apply" '{"token":"never-issued"}')"
assert "POST .../apply with a bogus token: refused (not 200)" "True" "$([[ "$status" != "200" ]] && echo True || echo False)"
assert "POST .../apply with a bogus token: error=no_preview" "no_preview" "$(echo "$body" | jget '["error"]')"

IFS=$'\t' read -r status body <<< "$(post_with_status "$BASE/reap/$keyA/apply" '{}')"
assert "POST .../apply with no token in body: error=bad_request" "bad_request" "$(echo "$body" | jget '["error"]')"

# =============================================================================
# 4. preview() then apply() in the SAME logical request pair passes the gate and
#    DELETES — E15.15. Through E15.6 this ended in a deliberate 500; the part that
#    was cut to carry the deletion has landed, so the 200 and its enumeration are
#    the contract now. The deletion itself is proved against real git state in
#    minion-watch/tests/test-server-reap-apply.sh; here the claim is the HTTP shape.
# =============================================================================
preview1="$(curl -s -X POST "$BASE/reap/$keyA/preview")"
token1="$(echo "$preview1" | jget '["token"]')"
approved1="$(echo "$preview1" | "$PY" -c 'import json,sys; d=json.load(sys.stdin); print(",".join(sorted(r["branch"] for r in d["rows"] if r["verdict"]=="reapable")))')"
IFS=$'\t' read -r status body <<< "$(post_with_status "$BASE/reap/$keyA/apply" "{\"token\":\"$token1\"}")"
assert "POST .../apply with a token from preview(): 200" "200" "$status"
reaped1="$(echo "$body" | "$PY" -c 'import json,sys; d=json.load(sys.stdin); print(",".join(sorted(r["branch"] for r in d["reaped"])))')"
assert "POST .../apply reaped exactly what the preview listed as reapable" "$approved1" "$reaped1"
assert "POST .../apply reports no unexpected deletions" \
  "" "$(echo "$body" | "$PY" -c 'import json,sys; d=json.load(sys.stdin); print(",".join(sorted(r["branch"] for r in d["unexpected"])))')"
# Deliberately NOT re-asserted here: that git agrees the branches are gone, that the drifted
# branch survived the refusal, and that the refusal names what moved. All three are proved
# against real git state in minion-watch/tests/test-server-reap-apply.sh, which is where the behaviour
# lives. Re-asserting them here would grow the test population without adding coverage — this
# file's whole job is the shape assertions above, not the behaviour itself.
#
# The one thing worth keeping from that impulse: a non-vacuity floor, so a green here cannot
# mean "there was nothing to delete". It is an abort rather than a check — a fixture
# precondition is not a product claim and should not be counted as one.
if [[ -z "$approved1" ]]; then
  echo "  ABORT  fixture carries nothing reapable, so § 4 would pass vacuously" >&2
  exit 1
fi

# -- 4a. a preview the repo has moved under is refused, not reconciled -------------
preview_stale="$(curl -s -X POST "$BASE/reap/$keyA/preview")"
token_stale="$(echo "$preview_stale" | jget '["token"]')"
git -C "$ROOT/repoA" checkout -q -b drifted-after-preview
git -C "$ROOT/repoA" commit -q --allow-empty -m "drift"
git -C "$ROOT/repoA" checkout -q main
git -C "$ROOT/repoA" merge -q --no-ff drifted-after-preview -m "merge drift"
IFS=$'\t' read -r status body <<< "$(post_with_status "$BASE/reap/$keyA/apply" "{\"token\":\"$token_stale\"}")"
assert "POST .../apply after the repo moved: 409" "409" "$status"
assert "POST .../apply after the repo moved: error=stale_preview" \
  "stale_preview" "$(echo "$body" | jget '["error"]')"

# -- 4b. the same token cannot be replayed — it was already consumed above ----------
IFS=$'\t' read -r status body <<< "$(post_with_status "$BASE/reap/$keyA/apply" "{\"token\":\"$token1\"}")"
assert "POST .../apply: a consumed token is refused on reuse (no_preview)" \
  "no_preview" "$(echo "$body" | jget '["error"]')"

# =============================================================================
# 5. a token is scoped to the repo preview() issued it for
# =============================================================================
keyB="$(urlenc "$ROOT/repoB")"
preview2="$(curl -s -X POST "$BASE/reap/$keyA/preview")"
token2="$(echo "$preview2" | jget '["token"]')"
IFS=$'\t' read -r status body <<< "$(post_with_status "$BASE/reap/$keyB/apply" "{\"token\":\"$token2\"}")"
assert "POST .../apply against a DIFFERENT repo than preview() issued for: repo_mismatch" \
  "repo_mismatch" "$(echo "$body" | jget '["error"]')"

echo
echo "  ${PASSED} passed, ${FAILED} failed."
[[ "$FAILED" -eq 0 ]]
