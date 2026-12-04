#!/usr/bin/env bash
# test-server-routes-laya — E15.22's control panel, over real HTTP against a REAL server
# process.
#
# WHY A SUITE AT ALL: `GET /laya` and `POST /laya` were referenced by NO test file as a
# route. What existed was the FILENAME STRING `server_routes/laya.py` inside other
# suites' grep lists — an absence check about which files may name a model. That is not a
# test of the route: nothing ever asked the server for /laya. The page calls both
# (iahp-desktop/console/src/api.ts:496 and :501), so the panel the operator edits was never exercised
# over the wire.
#
# WHAT IS SETTLED, AND BY WHAT. Every claim is settled by a real HTTP response AND by the
# server's OWN state on disk — laya's state is the machine-local runtime file
# (`<git-common-dir>/iahp-server/laya.json`, docs/DESIGN.md: "Saving config is
# digest-gated and machine-local"), so the file is read back to prove what the response
# claimed:
#
#   GET  /laya    the panel: config, behavior, digest, corpus, held-out figures
#   POST /laya    a digest-gated save over BOTH regions at once
#
# THE DIGEST GATE IS THE POINT. `POST /laya` is digest-gated, the same contract as
# PATCH /config: a stale digest is REFUSED rather than silently merged, so an operator's
# unsent edit stays theirs. A save that ignores the digest would pass every "the value
# round-trips" check in this file, so the gate is checked directly, twice — once before
# a save and once after, against the digest the server itself handed out.
#
# THE HELD-OUT FIGURES ARE STRINGS, and that is load-bearing: DESIGN.md § Laya's argument
# is "three decimals read as a measured figure, two read as something this server
# produced", so the values must survive the round trip as "0.762" and not as 0.762.
#
# ISOLATED ROUTES DIRECTORY ON PURPOSE, the same reason as
# iahp-desktop/tests/test-server-routes-decisions.sh: IAHP_SERVER_ROUTES points at a fixture
# directory holding a fresh copy of config.py (for /health, which iahp-server.sh's own
# start() polls) and this part's laya.py, so a WIP module another session is editing
# cannot fail this suite for a reason that has nothing to do with laya.
#
# EXIT CODES: 0 pass, 1 fail, 2 the guard could not run. NEVER green when it could not run.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PY="${PYTHON_UNDER_TEST:-python3}"
SH="$HERE/../server/iahp-server.sh"
# THE PORT IS DECLARED, NOT GUESSED: `harness.agentPortRange` in `.agents.json`, proved free
# before it is returned, and never one of `harness.reservedPorts` — which is where the
# operator's own server (4247) lives.
# shellcheck source=/dev/null
source "$HERE/harness-rung.sh"
command -v curl >/dev/null 2>&1 || { echo "test-server-routes-laya: curl is not on PATH — the guard cannot run" >&2; exit 2; }
PORT="$(harness_port)" || { echo "test-server-routes-laya: no free harness port — the guard cannot run" >&2; exit 2; }
if (( PORT < 1 || PORT > 65535 )); then
  echo "test-server-routes-laya: computed PORT=$PORT is not a valid port — refusing to start" >&2
  exit 2
fi
# fixture-root.sh: refuse a fixture root that is, or is inside, a real checkout
. "$HERE/fixture-root.sh"
ROOT="$(fixture_mktemp server-routes-laya test-server-routes-laya)" || exit $?
FAILED=0; PASSED=0; SERVER_STARTED=0; RED_STARTED=0
# The clock is reported, because a suite slow enough to skip is a gate that is not running.
START_S="$(date +%s)"

export IAHP_SERVER_PORT="$PORT"

cleanup() {
  if [[ "$RED_STARTED" == 1 ]]; then
    IAHP_SERVER_REPO="$RED_ROOT" IAHP_SERVER_PORT="$RED_PORT" "$SH" stop >/dev/null 2>&1 || true
  fi
  if [[ "$SERVER_STARTED" == 1 ]]; then
    IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" "$SH" stop >/dev/null 2>&1 || true
  fi
  rm -rf "$ROOT"
}
trap cleanup EXIT
trap 'cleanup; exit 130' INT
trap 'cleanup; exit 143' TERM

assert() {  # assert <label> <expected> <actual>
  if [[ "$2" == "$3" ]]; then PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"
  else FAILED=$((FAILED+1)); printf '  FAIL  %s — expected %s, got %s\n' "$1" "$2" "$3"; fi
}

assert_contains() {  # assert_contains <label> <needle> <haystack>
  if [[ "$3" == *"$2"* ]]; then PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"
  else FAILED=$((FAILED+1)); printf '  FAIL  %s — %s is not in: %s\n' "$1" "$2" "$3"; fi
}

jget() { "$PY" -c "import json,sys; d=json.load(sys.stdin); print(d$1)"; }  # jget '["key"]'
api() { curl -s -H 'X-Iahp-Source: harness' "$@"; }

export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

# -- fixtures ---------------------------------------------------------------------------
FIXROOT="$ROOT/fixroot"
ROUTES_FIXTURE="$ROOT/routes"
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

mkdir -p "$ROUTES_FIXTURE"
cp "$HERE/../server/server_routes/config.py" "$HERE/../server/server_routes/laya.py" "$ROUTES_FIXTURE/"

export IAHP_SERVER_REPO="$FIXROOT"
export IAHP_SERVER_ROUTES="$ROUTES_FIXTURE"

RUNTIME="$FIXROOT/.git/iahp-server"
STATE="$RUNTIME/laya.json"

# -- start: EMPTY IS A REFUSAL applies to the suite itself --------------------------------
if "$SH" start; then
  SERVER_STARTED=1
else
  echo "test-server-routes-laya: the server would not start — refusing to report any pass" >&2
  echo "  0 passed, 1 failed."
  exit 1
fi

BASE="http://127.0.0.1:$PORT"

# =============================================================================
# /health — laya.py was LOADED, not merely present on disk.
# =============================================================================
health="$(api "$BASE/health")"
assert "GET /health: ok=true" "True" "$(echo "$health" | jget '["ok"]')"
assert "GET /health: parts carries E15.22 (laya.py actually loaded)" "True" \
  "$(echo "$health" | "$PY" -c "import json,sys; print('E15.22' in json.load(sys.stdin)['parts'])")"

# =============================================================================
# GET /laya — the panel, on a machine that has never had laya configured.
# =============================================================================
panel0="$(api "$BASE/laya")"
assert "GET /laya: the default behavior is off" "off" "$(echo "$panel0" | jget '["behavior"]["mode"]')"
assert "GET /laya: the default behavior types are empty" "[]" "$(echo "$panel0" | jget '["behavior"]["types"]')"
assert "GET /laya: the default option_ceiling is 20" "20" "$(echo "$panel0" | jget '["config"]["option_ceiling"]')"
assert "GET /laya: the default min_confidence is 0.0" "0.0" "$(echo "$panel0" | jget '["config"]["min_confidence"]')"
assert "GET /laya: there is no daemon configured yet" "None" "$(echo "$panel0" | jget '["config"]["daemon_id"]')"
assert "GET /laya: there is no endpoint configured yet" "None" "$(echo "$panel0" | jget '["config"]["endpoint"]')"

# THE DIGEST IS THE GATE'S TOKEN, and it is a digest, not a version number.
assert "GET /laya: the digest is a sha256 digest" "True" \
  "$(echo "$panel0" | "$PY" -c "import json,sys; print(json.load(sys.stdin)['digest'].startswith('sha256:'))")"
DIGEST0="$(echo "$panel0" | jget '["digest"]')"

# THE CORPUS COUNT IS A COUNT OF RECORDS, INCLUDING ZERO.
assert "GET /laya: the corpus count is 0 on a machine with no decisions" "0" \
  "$(echo "$panel0" | jget '["corpus_count"]')"
assert "GET /laya: the corpus target is 8000" "8000" "$(echo "$panel0" | jget '["corpus_target"]')"
assert "GET /laya: there has been no consultation" "None" "$(echo "$panel0" | jget '["last_consultation"]')"

# THE HELD-OUT FIGURES ARE STRINGS, and the three decimals must survive.
assert "GET /laya: the held-out figures are the measured ones" \
  "[('guardrails', '0.762'), ('moderation', '0.530'), ('routing', '0.659')]" \
  "$(echo "$panel0" | "$PY" -c "import json,sys; print(sorted(json.load(sys.stdin)['held_out'].items()))")"
assert "GET /laya: a held-out figure is a STRING, not a float" "True" \
  "$(echo "$panel0" | "$PY" -c "import json,sys; print(isinstance(json.load(sys.stdin)['held_out']['moderation'], str))")"

# A READ IS NOT A WRITE. Nothing on disk until a save happens.
if [[ -f "$STATE" ]]; then
  FAILED=$((FAILED+1)); printf '  FAIL  GET /laya: a read created state on disk (%s)\n' "$STATE"
else
  PASSED=$((PASSED+1)); printf '  ok    GET /laya: a read creates no state on disk\n'
fi

# =============================================================================
# THE GATE — a stale digest is refused, not merged.
# =============================================================================
stale="$(api -X POST "$BASE/laya" -d '{"digest": "sha256:0000", "config": {"option_ceiling": 7}}')"
assert "POST /laya with a stale digest: error=stale_laya" "stale_laya" "$(echo "$stale" | jget '["error"]')"
assert "POST /laya with a stale digest: 400, not a 500" "400" \
  "$(api -o /dev/null -w '%{http_code}' -X POST "$BASE/laya" -d '{"digest": "sha256:0000", "config": {"option_ceiling": 7}}')"
assert "POST /laya with a stale digest: the panel did NOT change" "20" \
  "$(api "$BASE/laya" | jget '["config"]["option_ceiling"]')"

# =============================================================================
# POST /laya — a real, digest-gated save.
# =============================================================================
save1="$(api -X POST "$BASE/laya" -d "{\"digest\": \"$DIGEST0\", \"config\": {\"option_ceiling\": 7}}")"
assert "POST /laya: the save round-trips the config it was given" "7" \
  "$(echo "$save1" | jget '["config"]["option_ceiling"]')"
assert "POST /laya: the save left the behavior alone" "off" \
  "$(echo "$save1" | jget '["behavior"]["mode"]')"
DIGEST1="$(echo "$save1" | jget '["digest"]')"
assert "POST /laya: the digest CHANGED after a save" "True" \
  "$([[ "$DIGEST1" != "$DIGEST0" ]] && echo True || echo False)"

# THE SERVER'S OWN STATE: the save landed in the machine-local file.
if [[ -f "$STATE" ]]; then
  PASSED=$((PASSED+1)); printf '  ok    POST /laya: the state file was written\n'
else
  FAILED=$((FAILED+1)); printf '  FAIL  POST /laya: the state file was NOT written (%s)\n' "$STATE"
fi
assert "POST /laya: the stored config holds the saved value" "7" \
  "$("$PY" -c "import json; print(json.load(open('$STATE'))['config']['option_ceiling'])")"

# AND IT ROUND-TRIPS: a fresh read sees the saved value and the new digest.
panel1="$(api "$BASE/laya")"
assert "GET /laya: the saved value comes back" "7" "$(echo "$panel1" | jget '["config"]["option_ceiling"]')"
assert "GET /laya: the digest comes back as the save left it" "$DIGEST1" "$(echo "$panel1" | jget '["digest"]')"

# THE GATE IS LIVE, NOT DECORATIVE: the OLD digest is refused now that the state moved.
stale2="$(api -X POST "$BASE/laya" -d "{\"digest\": \"$DIGEST0\", \"config\": {\"option_ceiling\": 9}}")"
assert "POST /laya with the PREVIOUS digest: refused" "stale_laya" "$(echo "$stale2" | jget '["error"]')"
assert "POST /laya with the previous digest: the panel did not change" "7" \
  "$(api "$BASE/laya" | jget '["config"]["option_ceiling"]')"

# A BEHAVIOR-ONLY SAVE DOES NOT HAVE TO RESTATE THE CONFIG — the page shows one panel
# with one save action, and either region may be omitted.
save2="$(api -X POST "$BASE/laya" -d "{\"digest\": \"$DIGEST1\", \"behavior\": {\"mode\": \"propose\"}}")"
assert "POST /laya: a behavior-only save applied" "propose" "$(echo "$save2" | jget '["behavior"]["mode"]')"
assert "POST /laya: a behavior-only save left the config alone" "7" \
  "$(echo "$save2" | jget '["config"]["option_ceiling"]')"
DIGEST2="$(echo "$save2" | jget '["digest"]')"
assert "GET /laya: the behavior round-trips" "propose" "$(api "$BASE/laya" | jget '["behavior"]["mode"]')"

# BOTH REGIONS AT ONCE — one save, one digest.
save3="$(api -X POST "$BASE/laya" \
  -d "{\"digest\": \"$DIGEST2\", \"config\": {\"min_confidence\": 0.4}, \"behavior\": {\"types\": [\"session_attention\"]}}")"
assert "POST /laya: a combined save applied the config region" "0.4" \
  "$(echo "$save3" | jget '["config"]["min_confidence"]')"
assert "POST /laya: a combined save applied the behavior region" "['session_attention']" \
  "$(echo "$save3" | jget '["behavior"]["types"]')"
assert "POST /laya: a combined save left the other config value alone" "7" \
  "$(echo "$save3" | jget '["config"]["option_ceiling"]')"
assert "POST /laya: a combined save left the other behavior value alone" "propose" \
  "$(echo "$save3" | jget '["behavior"]["mode"]')"

# =============================================================================
# THE REFUSALS — a bad save is a 400 with a named code, never a 500, and never a
# half-applied panel.
# =============================================================================
DIGEST3="$(api "$BASE/laya" | jget '["digest"]')"
bad_field="$(api -X POST "$BASE/laya" -d "{\"digest\": \"$DIGEST3\", \"config\": {\"not_a_field\": 1}}")"
assert "POST /laya with an unknown config field: 400, not a 500" "bad_request" \
  "$(echo "$bad_field" | jget '["error"]')"
assert "POST /laya with an unknown config field: the reason names the field" "True" \
  "$(echo "$bad_field" | "$PY" -c "import json,sys; print('not_a_field' in json.load(sys.stdin).get('detail',''))")"

bad_mode="$(api -X POST "$BASE/laya" -d "{\"digest\": \"$DIGEST3\", \"behavior\": {\"mode\": \"decide\"}}")"
assert "POST /laya with behavior.mode=decide: 400, not a 500" "bad_request" \
  "$(echo "$bad_mode" | jget '["error"]')"
assert "POST /laya with behavior.mode=decide: the reason says what the modes are" "True" \
  "$(echo "$bad_mode" | "$PY" -c "import json,sys; print('propose' in json.load(sys.stdin).get('detail',''))")"

bad_types="$(api -X POST "$BASE/laya" -d "{\"digest\": \"$DIGEST3\", \"behavior\": {\"types\": [1, 2]}}")"
assert "POST /laya with behavior.types that are not strings: 400, not a 500" "bad_request" \
  "$(echo "$bad_types" | jget '["error"]')"

no_digest="$(api -X POST "$BASE/laya" -d '{"config": {"option_ceiling": 3}}')"
assert "POST /laya with no digest: 400, not a 500" "bad_request" "$(echo "$no_digest" | jget '["error"]')"

not_a_dict="$(api -X POST "$BASE/laya" -d '"a string"')"
assert "POST /laya with a non-object body: 400, not a 500" "bad_request" "$(echo "$not_a_dict" | jget '["error"]')"

# NONE OF THE REFUSALS TOUCHED THE PANEL.
panel_final="$(api "$BASE/laya")"
assert "the refusals left the config alone" "7" "$(echo "$panel_final" | jget '["config"]["option_ceiling"]')"
assert "the refusals left the behavior alone" "propose" "$(echo "$panel_final" | jget '["behavior"]["mode"]')"
assert "the refusals left the digest alone" "$DIGEST3" "$(echo "$panel_final" | jget '["digest"]')"

# The wrong verb on a route that exists is 405, not 404 — two different facts.
assert "DELETE /laya (route exists, wrong method): 405" "405" \
  "$(api -o /dev/null -w '%{http_code}' -X DELETE "$BASE/laya")"

# =============================================================================
# RED-PROOF — this suite's assertions CAN go red, and here is the proof, every run.
#
# A guard that cannot fail is not a guard. This block starts a SECOND server whose copy
# of the route module carries ONE deliberate mutation, and then asserts that the
# mutation IS visible — which is exactly what the suite's own assertion above forbids.
# If the mutation ever stopped applying (the source moved, the line was reworded), this
# block fails LOUDLY, because a red-proof that silently stopped mutating proves nothing
# at all.
#
# THE MUTATION: save_laya ignores the digest it was given and saves with the CURRENT one
# instead. That is the whole gate in one line: a save that cannot tell a stale write
# from a current one is the defect this suite's digest assertions exist to catch.
# =============================================================================
RED_PORT="$(harness_port "$(( $$ + 7 ))")" || { echo "test-server-routes-laya: no second harness port — the red-proof cannot run" >&2; exit 2; }
RED_ROOT="$ROOT/redroot"
RED_ROUTES="$ROOT/red-routes"
mkdir -p "$RED_ROOT" "$RED_ROUTES"
git init -q "$RED_ROOT"
git -C "$RED_ROOT" config user.email t@t
git -C "$RED_ROOT" config user.name t
echo seed > "$RED_ROOT/f.txt"
git -C "$RED_ROOT" add -A
git -C "$RED_ROOT" commit -qm init
cat > "$RED_ROOT/.agents.json" <<JSON
{"server": {"port": $RED_PORT, "staleAfterSeconds": 3600}, "landing": {"branch": "main", "durable": ["main"]}}
JSON
cp "$HERE/../server/server_routes/config.py" "$HERE/../server/server_routes/laya.py" "$RED_ROUTES/"

if "$PY" - "$RED_ROUTES/laya.py" <<'PY'
import sys
path = sys.argv[1]
src = open(path).read()
old = '        return 200, server_laya.save(req.runtime_dir, body["digest"], config_patch, behavior_patch)'
new = ('        return 200, server_laya.save(req.runtime_dir,  # MUTANT: the digest is ignored\n'
       '                               server_laya.resolve(req.runtime_dir)["digest"],\n'
       '                               config_patch, behavior_patch)')
if old not in src:
    sys.stderr.write(f"RED-PROOF: the mutation target is not in {path} — the proof would be vacuous\n")
    sys.exit(3)
open(path, "w").write(src.replace(old, new, 1))
PY
then
  PASSED=$((PASSED+1)); printf '  ok    red-proof: the mutation applied to the mutant route module\n'
else
  FAILED=$((FAILED+1)); printf '  FAIL  red-proof: the mutation did NOT apply — every red-proof below would be vacuous\n'
fi

RED_STARTED=0
if IAHP_SERVER_REPO="$RED_ROOT" IAHP_SERVER_PORT="$RED_PORT" IAHP_SERVER_ROUTES="$RED_ROUTES" "$SH" start >/dev/null 2>&1; then
  RED_STARTED=1
  REDBASE="http://127.0.0.1:$RED_PORT"
  RED_SAVE="$(api -X POST "$REDBASE/laya" -d '{"digest": "sha256:0000", "config": {"option_ceiling": 7}}')"
  assert "red-proof: the MUTANT route ACCEPTED a stale digest" "200" \
    "$(api -o /dev/null -w '%{http_code}' -X POST "$REDBASE/laya" -d '{"digest": "sha256:0000", "config": {"option_ceiling": 7}}')"
  assert "red-proof: the MUTANT route's panel CHANGED on a stale write" "7" \
    "$(echo "$RED_SAVE" | jget '["config"]["option_ceiling"]')"
  IAHP_SERVER_REPO="$RED_ROOT" IAHP_SERVER_PORT="$RED_PORT" "$SH" stop >/dev/null 2>&1 || true
  RED_STARTED=0
else
  FAILED=$((FAILED+1)); printf '  FAIL  red-proof: the mutant server would not start — the proof could not run\n'
fi

ELAPSED=$(( $(date +%s) - START_S ))
echo
echo "  ${PASSED} passed, ${FAILED} failed, ${ELAPSED}s."
[[ "$FAILED" -eq 0 ]] || exit 1
exit 0
