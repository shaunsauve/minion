#!/usr/bin/env bash
# test-server-routes — the E15.1 route-contract suite: a REAL server process, started on
# a non-default port against throwaway fixture repos, driven over real HTTP exactly the
# way a client would. This is deliberately NOT the same suite as test-server.sh (which
# calls server_config.py/server_registry.py's functions directly, no HTTP) — this one
# proves the wiring: bind, dispatch, the kill-9 restart transcript docs/e15-server-
# design.md § 6 specifies verbatim, and the met-when's full forget/rescan cycle through
# the actual endpoints a client calls.
#
# EMPTY IS A REFUSAL HERE TOO: if the server fails to start, this suite reports FAILED
# and exits nonzero — it does not skip quietly and call that a pass (run-suites.sh's own
# rule, one level down, per docs/e15-server-design.md's T5).
#
# Binds 127.0.0.1 on a port far from the production default (4247, § 5) so a run of this
# suite can never collide with a real server already running on this machine. Always
# stops its own server on exit, success or failure — nothing is left behind.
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
ROOT="$(fixture_mktemp server-routes-cal test-server-routes)" || exit $?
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

mkrepo() {
  git init -q "$1"
  git -C "$1" config user.email t@t
  git -C "$1" config user.name t
  echo seed > "$1/f.txt"
  git -C "$1" add -A
  git -C "$1" commit -qm init
}

# -- fixtures: the server's OWN repo (config lives here), plus a scan root ------------
FIXROOT="$ROOT/fixroot"
mkdir -p "$FIXROOT"
mkrepo "$FIXROOT"
cat > "$FIXROOT/.agents.json" <<JSON
{"server": {"port": $PORT, "staleAfterSeconds": 3600}, "landing": {"branch": "main", "durable": ["main"]}}
JSON

SCANROOT="$ROOT/scanroot"
mkdir -p "$SCANROOT"
mkrepo "$SCANROOT/discovered-plain"
mkrepo "$SCANROOT/has-claims"
mkdir -p "$SCANROOT/has-claims/.git/iahp-claims/T1"
touch "$SCANROOT/has-claims/.git/iahp-claims/T1/meta"

export IAHP_SERVER_REPO="$FIXROOT"

# =============================================================================
# KNOWN_METHODS structural guard (T-SERVER-PUT-DEAD): a method admitted by the
# validator with no Handler.do_<METHOD> loads clean and 501s on every real
# request -- the exact shape PUT was in. One assertion kills the whole class,
# checked before the server even starts since it needs no running process.
# =============================================================================
missing_handlers="$("$PY" -c "
import sys; sys.path.insert(0, '$HERE/../server')
import iahp_server as S
print(','.join(m for m in sorted(S.KNOWN_METHODS) if not hasattr(S.Handler, 'do_' + m)))
")"
assert "KNOWN_METHODS: every admitted method has a Handler.do_<METHOD>" "" "$missing_handlers"

# -- start: EMPTY IS A REFUSAL applies to the suite itself ----------------------------
if "$SH" start; then
  SERVER_STARTED=1
else
  echo "test-server-routes: the server would not start — refusing to report any pass" >&2
  echo "  0 passed, 1 failed."
  exit 1
fi

BASE="http://127.0.0.1:$PORT"

# =============================================================================
# /health
# =============================================================================
health="$(curl -s "$BASE/health")"
assert "GET /health: ok=true" "True" "$(echo "$health" | jget '["ok"]')"
PID1="$(echo "$health" | jget '["pid"]')"
# E15.13.a: /health must report every part the loader actually discovered — not a
# literal — against the REAL server_routes/ directory (IAHP_SERVER_ROUTES unset above),
# so the reported set includes E15.19 once that module has loaded. config.py and
# projects.py share the part name E15.1, and /health reports the set, not the files.
parts="$(echo "$health" | "$PY" -c "import json,sys; print(sorted(json.load(sys.stdin)['parts']))")"
# The expectation is DERIVED from the route modules on disk, not restated as a literal.
# A literal here went stale twice on 2026-10-08 alone, each time a part landed — and a list
# that must be hand-edited to stay true tests the editor's memory, not the server.
#
# This is not tautological: the two sides come from different paths. The server's `parts` is
# what its loader actually IMPORTED and registered at runtime; this side reads every
# `server_routes/*.py` PART declaration straight off disk with the AST. A module that exists
# and did not load shows up as a difference — which is exactly the E15.13 defect (six verified
# modules unreachable through the server they were parts of) that the old literal could not
# have caught, because a hand-written list is updated from the same belief that the module is
# wired up.
#
# Not oversold: the loader refuses to START on a module that fails its PART/ROUTES/ERRORS
# contract, so the commonest "on disk, not loaded" case aborts the server rather than reaching
# this assertion. What this still catches that the literal did not is a module whose PART
# changed, one added without the suite being told, and any future path where a module is
# skipped rather than refused.
declared_parts="$("$PY" - "$HERE/../server/server_routes" <<'PY'
import ast, pathlib, sys
parts = set()
for p in sorted(pathlib.Path(sys.argv[1]).glob("*.py")):
    tree = ast.parse(p.read_text())
    for node in tree.body:
        if isinstance(node, ast.Assign) and any(
            isinstance(t, ast.Name) and t.id == "PART" for t in node.targets
        ) and isinstance(node.value, ast.Constant):
            parts.add(node.value.value)
print(sorted(parts))
PY
)"
assert "GET /health: parts is every part declared by a route module on disk, not just E15.1" \
  "$declared_parts" "$parts"
assert "and that set is more than one part (the original claim this replaced)" \
  "True" "$("$PY" -c "import sys; print(len(eval(sys.argv[1])) > 1)" "$parts")"

# =============================================================================
# /config + PATCH /config (digest gate)
# =============================================================================
cfg="$(curl -s "$BASE/config")"
assert "GET /config: port from .agents.json" "$PORT" "$(echo "$cfg" | jget '["config"]["port"]')"
assert "GET /config: scanRoots sourced 'default' when unset" "default" "$(echo "$cfg" | jget '["sources"]["scanRoots"]')"
DIGEST1="$(echo "$cfg" | jget '["digest"]')"

patch1="$(curl -s -X PATCH "$BASE/config" -d "{\"digest\":\"$DIGEST1\",\"set\":{\"scanRoots\":[\"$SCANROOT\"]}}")"
assert "PATCH /config: scanRoots round-trips in the response" "$SCANROOT" "$(echo "$patch1" | jget '["config"]["scanRoots"][0]')"
DIGEST2="$(echo "$patch1" | jget '["digest"]')"

status_stale="$(curl -s -o /dev/null -w '%{http_code}' -X PATCH "$BASE/config" -d "{\"digest\":\"$DIGEST1\",\"set\":{\"port\":1}}")"
assert "PATCH /config: a stale digest is refused (409)" "409" "$status_stale"

status_bad="$(curl -s -o /dev/null -w '%{http_code}' -X PATCH "$BASE/config" -d "{\"digest\":\"$DIGEST2\",\"set\":{\"forgotten\":{}}}")"
assert "PATCH /config: a non-hand key is refused (400)" "400" "$status_bad"

# =============================================================================
# T-SWEEP-17: `managed` KEEPS a path that is not there, and SAYS SO.
#
# Two lines above, `scanRoots` answers 400 for a directory that does not exist; here the
# same class of input in `managed` answered 200 with a clean save, and the path vanished
# from the rescan result entirely. One form, two verdicts about whether a path exists.
#
# THE ASYMMETRY IS DELIBERATE AND STAYS. A scan root is walked the moment the server runs,
# so a root that is not there is a dead input; `managed` is a DECLARATION, and a declared
# project on an unmounted volume is exactly the case docs/EPICS.md E15.1 calls out
# ("regenerating it must never drop a managed project that is merely offline") and that
# `rescan()`'s union-merge and its `retained_unreachable` bucket exist to survive.
# Refusing would make those repos unmanageable. What was wrong is that the acceptance
# reached the operator as a silent success — so the verdict is added, not the refusal.
# =============================================================================
ABSENT="$FIXROOT/never-created"
managed_patch="$(curl -s -X PATCH "$BASE/config" -d "{\"digest\":\"$DIGEST2\",\"set\":{\"managed\":[\"$ABSENT\"]}}")"
assert "PATCH /config: a declared path that does not exist is still ACCEPTED (managed is a declaration)" \
  "$ABSENT" "$(echo "$managed_patch" | jget '["config"]["managed"][0]')"
assert "PATCH /config: …and the response NAMES it rather than reporting a clean save" \
  "['$ABSENT']" "$(echo "$managed_patch" | jget '["unreachable"]["managed"]')"
assert "PATCH /config: …and the OTHER field answers the same question the same way (both [], or both named)" \
  "[]" "$(echo "$managed_patch" | jget '["unreachable"]["scanRoots"]')"
DIGEST3="$(echo "$managed_patch" | jget '["digest"]')"
# Left in place through the restart and the rescan below, because a verdict asserted
# once is a claim about one moment; what has to hold is that every surface keeps saying
# it until the path goes away. It is cleared there.

# =============================================================================
# The kill-9 restart transcript, verbatim (§ 6)
# =============================================================================
kill -9 "$PID1"
sleep 0.3
health_after_kill="$(curl -s -m 1 "$BASE/health" 2>/dev/null || true)"
assert "kill -9: /health does not answer right after SIGKILL" "" "$health_after_kill"

"$SH" start >/dev/null
health2="$(curl -s "$BASE/health")"
PID2="$(echo "$health2" | jget '["pid"]')"
if [[ "$PID1" != "$PID2" ]]; then PASSED=$((PASSED+1)); printf '  ok    kill -9 + restart: pid changed (%s -> %s)\n' "$PID1" "$PID2"
else FAILED=$((FAILED+1)); printf '  FAIL  kill -9 + restart: pid did not change (%s)\n' "$PID1"; fi

cfg_after_restart="$(curl -s "$BASE/config")"
assert "kill -9 + restart: PATCHed scanRoots survived (via GET /config)" \
  "$SCANROOT" "$(echo "$cfg_after_restart" | jget '["config"]["scanRoots"][0]')"
on_disk="$("$PY" -c "import json; print(json.load(open('$FIXROOT/.agents.local.json'))['server']['scanRoots'][0])")"
assert "kill -9 + restart: PATCHed scanRoots on disk via a DIFFERENT path (cat, not the server)" \
  "$SCANROOT" "$on_disk"

# =============================================================================
# /rescan + /projects + forget/unforget, through real HTTP
# =============================================================================
rescan1="$(curl -s -X POST "$BASE/rescan" -d "{\"roots\":[\"$SCANROOT\"]}")"
assert "POST /rescan: counted.repos == 2" "2" "$(echo "$rescan1" | jget '["counted"]["repos"]')"
# The same verdict on the other surface the operator's save triggers. `rescan()` already
# skipped a declared path it could not resolve — deliberately, per the union-merge — but
# it skipped it SILENTLY, so a declaration that reached nothing read as a rescan that
# found everything it was told to look for. It survives the restart above, so this also
# proves the verdict is computed from the config rather than from the write that made it.
assert "POST /rescan: a declared path that resolves to nothing is NAMED, not silently dropped" \
  "['$ABSENT']" "$(echo "$rescan1" | jget '["declared_unreachable"]')"
managed_clear="$(curl -s -X PATCH "$BASE/config" -d "{\"digest\":\"$DIGEST3\",\"set\":{\"managed\":[]}}")"
assert "…and it is recomputed, not stamped — dropping the declaration clears it" \
  "[]" "$(echo "$managed_clear" | jget '["unreachable"]["managed"]')"
assert "POST /rescan: …on the rescan surface too" \
  "[]" "$(curl -s -X POST "$BASE/rescan" -d "{\"roots\":[\"$SCANROOT\"]}" | jget '["declared_unreachable"]')"

projects1="$(curl -s "$BASE/projects")"
names="$(echo "$projects1" | "$PY" -c "import json,sys; print(sorted(p['name'] for p in json.load(sys.stdin)['projects']))")"
assert "GET /projects: both fixture repos listed" "['discovered-plain', 'has-claims']" "$names"

# The registry's key is git's own resolved --git-common-dir, which canonicalises any
# symlink in $TMPDIR (macOS: /var -> /private/var) -- hand-concatenating the path string
# would silently build a key the server never registered under. Ask git, the same way
# server_registry.py does, rather than re-deriving the resolution here.
HAS_CLAIMS_COMMON="$(git -C "$SCANROOT/has-claims" rev-parse --path-format=absolute --git-common-dir)"
HAS_CLAIMS_KEY="$("$PY" -c "import urllib.parse; print(urllib.parse.quote('$HAS_CLAIMS_COMMON', safe=''))")"
origin="$(curl -s "$BASE/projects/$HAS_CLAIMS_KEY" | jget '["origin"]')"
assert "GET /projects/<key>: the claim-store repo registered as origin=footprint" "footprint" "$origin"

forget1="$(curl -s -X POST "$BASE/projects/$HAS_CLAIMS_KEY/forget")"
assert "POST .../forget: forgotten=true" "True" "$(echo "$forget1" | jget '["forgotten"]')"
[[ -d "$SCANROOT/has-claims/.git/iahp-claims/T1" ]] \
  && { PASSED=$((PASSED+1)); printf '  ok    forget: the claim store itself is untouched on disk\n'; } \
  || { FAILED=$((FAILED+1)); printf '  FAIL  forget: the claim store was touched or removed\n'; }

names_after_forget="$(curl -s "$BASE/projects" | "$PY" -c "import json,sys; print(sorted(p['name'] for p in json.load(sys.stdin)['projects']))")"
assert "GET /projects: forgotten repo absent immediately" "['discovered-plain']" "$names_after_forget"

curl -s -X POST "$BASE/rescan" -d "{\"roots\":[\"$SCANROOT\"]}" >/dev/null
curl -s -X POST "$BASE/rescan" -d "{\"roots\":[\"$SCANROOT\"]}" >/dev/null
names_after_2_rescans="$(curl -s "$BASE/projects" | "$PY" -c "import json,sys; print(sorted(p['name'] for p in json.load(sys.stdin)['projects']))")"
assert "POST /rescan x2 over the SAME footprints: still forgotten" "['discovered-plain']" "$names_after_2_rescans"

sleep 0.05
echo "new-agent-heartbeat" > "$SCANROOT/has-claims/.git/iahp-claims/T1/meta"
curl -s -X POST "$BASE/rescan" -d "{\"roots\":[\"$SCANROOT\"]}" >/dev/null
names_after_new_footprint="$(curl -s "$BASE/projects" | "$PY" -c "import json,sys; print(sorted(p['name'] for p in json.load(sys.stdin)['projects']))")"
assert "POST /rescan: a NEW footprint brings the forgotten repo back" \
  "['discovered-plain', 'has-claims']" "$names_after_new_footprint"

DISCOVERED_COMMON="$(git -C "$SCANROOT/discovered-plain" rev-parse --path-format=absolute --git-common-dir)"
DISCOVERED_KEY="$("$PY" -c "import urllib.parse; print(urllib.parse.quote('$DISCOVERED_COMMON', safe=''))")"
curl -s -X POST "$BASE/projects/$DISCOVERED_KEY/forget" >/dev/null
unforget="$(curl -s -X DELETE "$BASE/projects/$DISCOVERED_KEY/forget")"
assert "DELETE .../forget: forgotten=false" "False" "$(echo "$unforget" | jget '["forgotten"]')"
# un-forget clears only the floor (§5/§7: GET /projects never scans) -- it does not
# re-add the entry itself, so one rescan is needed before "retained_unreachable" below
# has anything to retain.
curl -s -X POST "$BASE/rescan" -d "{\"roots\":[\"$SCANROOT\"]}" >/dev/null

status_404="$(curl -s -o /dev/null -w '%{http_code}' "$BASE/projects/%2Fno%2Fsuch%2Fthing")"
assert "GET /projects/<key>: an unknown key is 404" "404" "$status_404"

# A route that does not exist at all vs. a route that exists for a different method:
# two different facts, so two different codes (§5 routes on the code, never the status
# number alone -- bad_request would have conflated "malformed" with "no such route").
no_route="$(curl -s -X POST "$BASE/no/such/route/at/all")"
assert "POST on a nonexistent route: error=not_found" "not_found" "$(echo "$no_route" | jget '["error"]')"
no_route_status="$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/no/such/route/at/all")"
assert "POST on a nonexistent route: 404" "404" "$no_route_status"

wrong_method="$(curl -s -X DELETE "$BASE/config")"
assert "DELETE /config (route exists, wrong method): error=method_not_allowed" \
  "method_not_allowed" "$(echo "$wrong_method" | jget '["error"]')"
wrong_method_status="$(curl -s -o /dev/null -w '%{http_code}' -X DELETE "$BASE/config")"
assert "DELETE /config (route exists, wrong method): 405" "405" "$wrong_method_status"

# =============================================================================
# A `git init` in a scan root appears after one rescan, offline stays listed
# =============================================================================
mkrepo "$SCANROOT/brand-new"
mv "$SCANROOT/discovered-plain" "$SCANROOT/.offline-tmp"
curl -s -X POST "$BASE/rescan" -d "{\"roots\":[\"$SCANROOT\"]}" >/dev/null
names_after_new_and_offline="$(curl -s "$BASE/projects" | "$PY" -c "import json,sys; print(sorted(p['name'] for p in json.load(sys.stdin)['projects']))")"
assert "POST /rescan: a git-init'd repo appears after one rescan" \
  "True" "$([[ "$names_after_new_and_offline" == *brand-new* ]] && echo True || echo False)"
assert "POST /rescan: a now-unreachable repo stays listed (retained)" \
  "True" "$([[ "$names_after_new_and_offline" == *discovered-plain* ]] && echo True || echo False)"
mv "$SCANROOT/.offline-tmp" "$SCANROOT/discovered-plain"  # restore before teardown asserts below

# =============================================================================
# 409 scan_in_progress under real concurrency
# =============================================================================
concurrent="$("$PY" - "$PORT" "$SCANROOT" <<'PYEOF'
import sys, threading, json, urllib.request, urllib.error
port, scanroot = sys.argv[1], sys.argv[2]
out = []
def fire():
    req = urllib.request.Request(f"http://127.0.0.1:{port}/rescan",
        data=json.dumps({"roots": [scanroot]}).encode(), method="POST")
    try:
        with urllib.request.urlopen(req) as r:
            out.append(r.status)
    except urllib.error.HTTPError as e:
        out.append(e.code)
threads = [threading.Thread(target=fire) for _ in range(5)]
for t in threads: t.start()
for t in threads: t.join()
print(sorted(out))
PYEOF
)"
assert "POST /rescan x5 concurrent: exactly one 200, rest 409" "[200, 409, 409, 409, 409]" "$concurrent"

# /health answers promptly even with a rescan in flight (never shares the scan lock)
curl -s -X POST "$BASE/rescan" -d "{\"roots\":[\"$SCANROOT\"]}" >/dev/null &
BGPID=$!
sleep 0.01
health_status="$(curl -s -m 2 -o /dev/null -w '%{http_code}' "$BASE/health")"
wait "$BGPID" 2>/dev/null
assert "GET /health: answers 200 while a rescan is in flight" "200" "$health_status"

# =============================================================================
# T-SERVER-FOREIGN-BIND: a foreign process answering 200 on this port must not
# be mistaken for the server this script launches. Stop our own server, let a
# foreign HTTP stub (reporting a different pid) take the port, then prove
# iahp-server.sh refuses rather than reporting false success -- the exact
# false-success shape that was reproduced by hand before this fix landed.
# =============================================================================
"$SH" stop >/dev/null 2>&1 || true
"$PY" -c "
import http.server
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.end_headers()
        self.wfile.write(b'{\"ok\": true, \"pid\": 999999999, \"foreign\": true}')
    def log_message(self, *a): pass
http.server.HTTPServer(('127.0.0.1', $PORT), H).serve_forever()
" &
FOREIGN_PID=$!
sleep 0.3
start_out="$("$SH" start 2>&1)"; start_rc=$?
assert "foreign-bind: iahp-server.sh refuses rather than reporting success" "1" "$start_rc"
assert "foreign-bind: refusal names the held port" "True" \
  "$([[ "$start_out" == *"$PORT"* ]] && echo True || echo False)"
kill "$FOREIGN_PID" 2>/dev/null; wait "$FOREIGN_PID" 2>/dev/null; sleep 0.2
assert "foreign-bind: nothing was spawned while the port was foreign-held" "not running" "$("$SH" status 2>&1)"

# Restore the real server so cleanup's stop (and anything added after this block) sees
# consistent state -- SERVER_STARTED is already 1 from the suite's own bootstrap.
"$SH" start >/dev/null

echo
echo "  ${PASSED} passed, ${FAILED} failed."
[[ "$FAILED" -eq 0 ]]
