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
# torn down on exit. apply() always ends in a refusal or a 500 (NotImplementedError) —
# deletion is out of scope for E15.6 and stays unimplemented (docs/EPICS.md § E15.6).
#
# EMPTY IS A REFUSAL HERE TOO (run-suites.sh's own rule): if the server fails to start,
# this suite reports FAILED and exits nonzero rather than skipping quietly.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PY="${PYTHON_UNDER_TEST:-python3}"
SH="$HERE/iahp-server.sh"
PORT=$(( 25000 + ($$ % 15000) ))  # far from 4247 and from test-server-routes.sh's own range
ROOT="$(mktemp -d "${TMPDIR:-/tmp}/server-routes-reap-cal.XXXXXX")"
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

# -- fixtures: the server's OWN repo (config lives here), plus two reap targets ------
FIXROOT="$ROOT/fixroot"
mkdir -p "$FIXROOT"
mkrepo "fixroot"
cat > "$FIXROOT/.agents.json" <<JSON
{"server": {"port": $PORT, "staleAfterSeconds": 3600}, "landing": {"branch": "main", "durable": ["main"]}}
JSON

mkrepo repoA
unlanded_branch repoA worktree-stranded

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
# 4. preview() then apply() in the SAME logical request pair passes the gate, and
#    the gate still ends in a 500 (NotImplementedError) — never a deletion, never a 2xx.
# =============================================================================
preview1="$(curl -s -X POST "$BASE/reap/$keyA/preview")"
token1="$(echo "$preview1" | jget '["token"]')"
IFS=$'\t' read -r status body <<< "$(post_with_status "$BASE/reap/$keyA/apply" "{\"token\":\"$token1\"}")"
assert "POST .../apply with a token from preview(): gate passes, 500 (not implemented)" "500" "$status"
assert "POST .../apply gate pass: error=write_failed naming the real NotImplementedError" \
  "True" "$([[ "$(echo "$body" | jget '["detail"]')" == *NotImplementedError* ]] && echo True || echo False)"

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
