#!/usr/bin/env bash
# test-server-routes-apocrypha — E15.13's HTTP-level suite for server_routes/apocrypha.py:
# a REAL server process on a non-default port, driven over real HTTP, against a
# THROWAWAY apocrypha fixture — NEVER ~/src/apocrypha. APOCRYPHA_DIR is exported to a
# scratch directory before the server starts, so this suite never touches the user's
# real private material, on disk or in any assertion.
#
# This is NOT a repeat of test-server-apocrypha.sh (which proves the bare module's
# path derivation, confinement and digest gate with no HTTP involved, and already runs
# its own population sweep over the module's six functions). This suite:
#   1. proves the HTTP wiring (list/read/write round-trip through real requests),
#   2. WIDENS that population sweep to the HTTP layer — docs/EPICS.md § E15.7: the
#      module's own sweep "was scoped to its six functions ... widen it once
#      endpoints existed. That is now."
#
# STATED POPULATION for the widened sweep (printed again at run time):
#   - This module's three routes: GET .../files (list), GET .../files/<p> (read),
#     POST .../files/<p> (write) — only read may carry file content in its response.
#   - A cross-surface probe of GET /health, GET /config, GET /projects — other
#     parts' general-listing routes — to demonstrate none of them carry apocrypha
#     content or the apocrypha root path, which is the leak docs/e15-server-design.md
#     § 10.4 and docs/EPICS.md § E15.7 are both worried about.
#
# EMPTY IS A REFUSAL HERE TOO: a server that fails to start is reported FAILED, not
# skipped quietly.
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
SCRATCH_BASE="/private/tmp/claude-501/-Users-user-src-iahp-private/322cb579-e7ec-4c8b-aacb-f58959276e95/scratchpad"
OWNER_DIR="$SCRATCH_BASE/apocrypha-route-fixture-owner-route-reap-apocrypha"
mkdir -p "$OWNER_DIR"
# fixture-root.sh: refuse a fixture root that is, or is inside, a real checkout
. "$HERE/fixture-root.sh"
ROOT="$(fixture_mktemp run test-server-routes-apocrypha "$OWNER_DIR")" || exit $?
FAILED=0; PASSED=0
SERVER_STARTED=0

export IAHP_SERVER_PORT="$PORT"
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

jget() { "$PY" -c "import json,sys; d=json.load(sys.stdin); print(d$1)"; }
urlenc() { "$PY" -c "import urllib.parse,sys; print(urllib.parse.quote(sys.argv[1], safe=''))" "$1"; }

req() {  # req <method> <url> [json-body] -> "<status>\t<body>", body on one line
  local method="$1" url="$2" data="${3:-}" resp status body
  if [[ -n "$data" ]]; then
    resp="$(curl -s -w $'\nHTTPSTATUS:%{http_code}' -X "$method" "$url" -d "$data")"
  else
    resp="$(curl -s -w $'\nHTTPSTATUS:%{http_code}' -X "$method" "$url")"
  fi
  status="${resp##*HTTPSTATUS:}"
  body="${resp%$'\n'HTTPSTATUS:*}"
  printf '%s\t%s\n' "$status" "$body"
}

mkrepo() {
  git init -q "$1"
  git -C "$1" config user.email t@t
  git -C "$1" config user.name t
  echo seed > "$1/f.txt"
  git -C "$1" add -A
  git -C "$1" commit -qm init
}

# -- fixtures -------------------------------------------------------------------------
# APOCRYPHA_FAKE: a throwaway git repo standing in for ~/src/apocrypha. NEVER the real
# one — this directory lives entirely under the session scratchpad and is removed on exit.
APOCRYPHA_FAKE="$ROOT/apocrypha-fake"
mkrepo "$APOCRYPHA_FAKE"

# PROJECT: a plain repo whose "private material" server_apocrypha will resolve INTO
# APOCRYPHA_FAKE (apocrypha_dir_for() needs a real git working tree to derive a key from
# — see server_apocrypha.py's apocrypha_repo_key(); a non-repo path falls back to TMPDIR
# and would never touch our fixture at all, which would make this suite prove nothing).
PROJECT="$ROOT/project"
mkrepo "$PROJECT"

FIXROOT="$ROOT/fixroot"
mkdir -p "$FIXROOT"
mkrepo "$FIXROOT"
cat > "$FIXROOT/.agents.json" <<JSON
{"server": {"port": $PORT, "staleAfterSeconds": 3600}, "landing": {"branch": "main", "durable": ["main"]}}
JSON

export APOCRYPHA_DIR="$APOCRYPHA_FAKE"
export IAHP_SERVER_REPO="$FIXROOT"

if "$SH" start; then
  SERVER_STARTED=1
else
  echo "test-server-routes-apocrypha: the server would not start — refusing to report any pass" >&2
  echo "  0 passed, 1 failed."
  exit 1
fi

BASE="http://127.0.0.1:$PORT"
SECRET="sk-nobody-should-see-this-marker-$$"
repoKey="$(urlenc "$PROJECT")"
fileKey="$(urlenc "secret.md")"

echo "population (HTTP routes): list_apocrypha, read_apocrypha, write_apocrypha"
echo "population (cross-surface probe): GET /health, GET /config, GET /projects"

# =============================================================================
# 1. Wiring: list starts empty, write creates, list/read see it
# =============================================================================
IFS=$'\t' read -r status body <<< "$(req GET "$BASE/apocrypha/$repoKey/files")"
assert "GET .../files before any write: empty list" "[]" "$(echo "$body" | jget '["files"]')"

IFS=$'\t' read -r status body <<< "$(req POST "$BASE/apocrypha/$repoKey/files/$fileKey" \
  "{\"content\":\"$SECRET\\n\",\"expect_digest\":\"\"}")"
assert "POST .../files/secret.md (new file): 200" "200" "$status"
DIGEST1="$(echo "$body" | jget '["digest"]')"
assert "POST response carries a digest, never the content" "True" \
  "$([[ -n "$DIGEST1" && "$DIGEST1" != "None" ]] && echo True || echo False)"

IFS=$'\t' read -r status body <<< "$(req GET "$BASE/apocrypha/$repoKey/files")"
assert "GET .../files after write: lists secret.md" "['secret.md']" "$(echo "$body" | jget '["files"]')"

IFS=$'\t' read -r status body <<< "$(req GET "$BASE/apocrypha/$repoKey/files/$fileKey")"
assert "GET .../files/secret.md: content round-trips" "$SECRET" "$(echo "$body" | jget '["content"]' | tr -d '\n')"
assert "GET .../files/secret.md: digest matches the write's digest" "$DIGEST1" "$(echo "$body" | jget '["digest"]')"

# =============================================================================
# 2. Digest gate: a stale expect_digest is refused, content on disk is untouched
# =============================================================================
IFS=$'\t' read -r status body <<< "$(req POST "$BASE/apocrypha/$repoKey/files/$fileKey" \
  "{\"content\":\"clobber\\n\",\"expect_digest\":\"\"}")"
assert "POST with a stale expect_digest: error=stale_apocrypha" "stale_apocrypha" "$(echo "$body" | jget '["error"]')"

IFS=$'\t' read -r status body <<< "$(req GET "$BASE/apocrypha/$repoKey/files/$fileKey")"
assert "after refused write: original content preserved on disk" "$SECRET" "$(echo "$body" | jget '["content"]' | tr -d '\n')"

# -- a correctly-digested second write succeeds and changes the digest --------------
IFS=$'\t' read -r status body <<< "$(req POST "$BASE/apocrypha/$repoKey/files/$fileKey" \
  "{\"content\":\"$SECRET-v2\\n\",\"expect_digest\":\"$DIGEST1\"}")"
DIGEST2="$(echo "$body" | jget '["digest"]')"
assert "POST with the correct expect_digest: succeeds" "200" "$status"
assert "POST with the correct expect_digest: digest changed" "True" "$([[ "$DIGEST2" != "$DIGEST1" ]] && echo True || echo False)"

# =============================================================================
# 3. Confinement: a relpath that resolves outside the apocrypha dir is refused
# =============================================================================
traversalKey="$(urlenc "../outside.md")"
IFS=$'\t' read -r status body <<< "$(req GET "$BASE/apocrypha/$repoKey/files/$traversalKey")"
assert "GET with a path-traversal relpath: error=bad_request" "bad_request" "$(echo "$body" | jget '["error"]')"

# =============================================================================
# 4. not_found and bad_request on the expected edges
# =============================================================================
missingKey="$(urlenc "does-not-exist.md")"
IFS=$'\t' read -r status body <<< "$(req GET "$BASE/apocrypha/$repoKey/files/$missingKey")"
assert "GET a file that was never written: error=not_found" "not_found" "$(echo "$body" | jget '["error"]')"

IFS=$'\t' read -r status body <<< "$(req POST "$BASE/apocrypha/$repoKey/files/$fileKey" '{"content":"x"}')"
assert "POST missing expect_digest in body: error=bad_request" "bad_request" "$(echo "$body" | jget '["error"]')"

# =============================================================================
# 5. "Visible in the throwaway repo's own history": the write landed in
#    APOCRYPHA_FAKE's working tree, where `git diff`/`status` sees it — the same
#    claim server_apocrypha.py's own docstring makes for write_private() ("this
#    module writes files, it does not become the history" — git sees the diff
#    because nothing commits it).
# =============================================================================
APO_DIR_FOR_PROJECT="$(APOCRYPHA_DIR="$APOCRYPHA_FAKE" "$PY" -c "
import sys
sys.path.insert(0, '$HERE/../server')
import server_apocrypha as apo
print(apo.apocrypha_dir_for('$PROJECT'))
")"
git_status="$(git -C "$APOCRYPHA_FAKE" status --porcelain -uall -- "$APO_DIR_FOR_PROJECT" 2>/dev/null)"
assert "the HTTP write is visible via git status in the fixture apocrypha repo" "True" \
  "$([[ "$git_status" == *secret.md* ]] && echo True || echo False)"

# =============================================================================
# 6. ABSENCE SWEEP, widened to the HTTP layer (the stated population above).
#    Only read_apocrypha's response may ever contain SECRET.
# =============================================================================
list_resp="$(curl -s "$BASE/apocrypha/$repoKey/files")"
assert "population sweep: list_apocrypha cannot return apocrypha content" "False" \
  "$([[ "$list_resp" == *"$SECRET"* ]] && echo True || echo False)"

read_resp="$(curl -s "$BASE/apocrypha/$repoKey/files/$fileKey")"
assert "population sweep: read_apocrypha CAN return apocrypha content (the one explicit ask)" "True" \
  "$([[ "$read_resp" == *"$SECRET"* ]] && echo True || echo False)"

write_resp="$(curl -s -X POST "$BASE/apocrypha/$repoKey/files/$fileKey" \
  -d "{\"content\":\"$SECRET-v3\",\"expect_digest\":\"$DIGEST2\"}")"
assert "population sweep: write_apocrypha's response cannot echo the content it was given" "False" \
  "$([[ "$write_resp" == *"$SECRET"* ]] && echo True || echo False)"

# -- cross-surface probe: other parts' general-listing routes never carry this either
rescan_root="$ROOT/scanroot"
mkdir -p "$rescan_root"
cp -R "$PROJECT" "$rescan_root/project-copy"
curl -s -X POST "$BASE/rescan" -d "{\"roots\":[\"$rescan_root\"]}" >/dev/null

health_resp="$(curl -s "$BASE/health")"
config_resp="$(curl -s "$BASE/config")"
projects_resp="$(curl -s "$BASE/projects")"

# The secret check applies to all three — none of them is an explicit request for
# apocrypha content, so none may ever carry it.
for pair in "GET /health:$health_resp" "GET /config:$config_resp" "GET /projects:$projects_resp"; do
  label="${pair%%:*}"; resp="${pair#*:}"
  assert "cross-surface: $label never carries the apocrypha secret" "False" \
    "$([[ "$resp" == *"$SECRET"* ]] && echo True || echo False)"
done

# The PATH check applies only to /health and /projects. GET /config is E15.1's own
# route and is DOCUMENTED (docs/e15-server-design.md § 5, § 10.4) to legitimately
# return the configured apocrypha directory as part of `config.apocrypha` — that is
# metadata about where private material lives, not the material itself, and § 10.4
# already lists it as a known fail-open risk for E15.1, not a new one from this part.
# Asserting its absence here would be testing against the documented contract.
for pair in "GET /health:$health_resp" "GET /projects:$projects_resp"; do
  label="${pair%%:*}"; resp="${pair#*:}"
  assert "cross-surface: $label never carries the apocrypha fixture path" "False" \
    "$([[ "$resp" == *"$APOCRYPHA_FAKE"* ]] && echo True || echo False)"
done

echo
echo "  ${PASSED} passed, ${FAILED} failed."
[[ "$FAILED" -eq 0 ]]
