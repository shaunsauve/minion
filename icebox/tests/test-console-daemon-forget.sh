#!/usr/bin/env bash
# test-console-daemon-forget — E25.2: the operator drives the whole lifecycle of a daemon
# without knowing how it is built, and every verb's effect is settled OUTSIDE the console.
#
# THE GUARD IS `console/tests/daemon-forget.mjs`. It drives the flow by clicking — Setup, the
# `managed` and `scanRoots` textareas, save and rescan, Servers, the row, start, restart, stop,
# forget, confirm forget — and settles every claim about the world against something that is
# not the page: the PROCESS TABLE (`ps -p`), the SOCKET TABLE (`lsof -sTCP:LISTEN`), the
# daemon's OWN HTTP body, the server's OWN `GET /daemons` / `POST` answers, and the server's
# OWN STATE FILE read COLD from disk by a second process. The page's own word is printed as
# supporting signal and settles nothing; every assertion carries a `settledBy` naming which
# instrument settled it.
#
# WHY A NEW WRAPPER AND NOT ANOTHER SECTION OF `test-console-daemon-lifecycle.sh`. That guard
# measures a restart and a stop; this one measures the verb whose whole reason to exist is a
# claim about a PORT THAT MUST BE GIVEN BACK, and the assertion that settles it — *a second
# daemon, started after the forget, is handed the same port* — is one a lifecycle guard could
# not state without two daemons and a fixture whose recipes can be deleted. Folding it in
# would give one suite whose every step is somebody else's edge case.
#
# THE CLAIM A STOP CANNOT SETTLE, WHICH IS WHY THIS SUITE EXISTS. A stop makes the socket
# quiet too, so "is the port free?" passes on both verbs. Only the NEXT daemon's allocator
# distinguishes a port that was released from one that merely has nothing listening on it —
# and that is the exact failure E25.2 exists to end: a port held against every future daemon.
#
# WHY FOUR PASSES AND NOT ONE. A check that has never gone red cannot tell "the defect is
# gone" from "my mutation did not land". The clean pass must be green; each mutation pass
# must be RED, and on the assertion named beside it. **A mutation that cannot be APPLIED
# exits 2 and fails this suite**: a red-proof that quietly proves nothing is worse than none.
#
# WHAT THE THREE MUTATIONS ARE, and what staying green would MEAN:
#   forget-keeps-record — `forget()` returns without deleting the key. The row disappears (it
#     was already a gone-recipe row) and the page says forgotten, while `start()` still counts
#     the port as taken and the next daemon is allocated somewhere else. Green afterwards
#     would mean the suite cannot see a released port that never went back into the pool.
#   forget-ignores-running — the liveness refusal in `forget()` is neutered, so forgetting a
#     live daemon drops the only handle this server has on a pid it started. Green afterwards
#     would mean the suite cannot see an orphaned process.
#   gone-rows-hidden — `view()` stops listing a record whose recipe is gone, so the row the
#     operator needs in order to press forget at all vanishes with the port it is holding.
#     Green afterwards would mean the suite cannot see the flow being unreachable.
#
# HOW THE SERVER IS BROKEN WITHOUT TOUCHING THE WORKING TREE. `iahp_server.py` does
# `sys.path.insert(0, <its own directory>)`, so the server resolves `server_daemons` and
# `server_routes/` from ITS OWN DIRECTORY. Each mutation pass copies `_shared/` into a scratch
# directory, mutates ONE line in the COPY, and starts the server FROM THE COPY with
# `IAHP_SERVER_REPO` pointing at the fixture repo. The copy gets its own `.agents.json` one
# level above it, because the copied `iahp-server.sh` runs `harness_reserved_check` against
# the parent of its own directory.
#
# THE CLEAN PASS DRIVES THE PAGE and keeps the frames a perceptual judge reads. THE MUTATION
# PASSES DO NOT (`--no-page`), and say so in their own tally (`N skipped`): every red-proof
# here is settled outside the page, so a browser would be three launches buying nothing three
# times. What a mutation pass therefore does NOT check is stated rather than assumed — the
# rendering claims, which the clean pass settles live.
#
# THE OPERATOR'S OWN SERVER IS FINGERPRINTED BEFORE ANYTHING AND CHECKED AFTERWARDS. 4247 is in
# `harness.reservedPorts` and is the one port no fixture may bind.
#
# AND THE TRANSCRIPT IS NAMED `.txt`, NOT `.log`, because a GLOBAL `~/.gitignore` carries
# `*.log` on this machine: the one file a judge reads — the driver's own pass/fail lines — was
# silently dropped from a commit while the JSON beside it was carried.
#
# EVIDENCE LANDS IN THE REPO, in `docs/captures/`, and it is CHECKED rather than believed:
# `docs/internal/` is gitignored, so an intent to keep durable evidence there fails silently.
# `git check-ignore` below is the instrument; "it sounds like a tracked path" is not. The run
# also PROVES it, at the end, by asking git what would be added.
#
# EXIT 2 IS "THE GUARD COULD NOT RUN" — no driver, a stale `console/dist`, an absent rung, an
# ignored evidence path, or a mutation that would not apply. Every other red is exit 1.
#
# usage: _shared/test-console-daemon-forget.sh [out-dir]
# exit:  0 every assertion held and all three mutations went red on the assertion each names
#        1 an assertion failed, or a mutation stayed green
#        2 the guard could not run (no driver, stale bundle, absent rung, ignored evidence
#          path, mutation would not apply)
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/.." && pwd)"
DRIVER="$REPO/console/tests/daemon-forget.mjs"
PY="${PYTHON_UNDER_TEST:-python3}"
cd "$REPO" || exit 2

PASSED=0
FAILED=0
GUARD_RC=0
RUN_TALLY=""
PORT_LEAK=""
MARKER="e252-dmn-marker-$$"
FIRST_ID='e252-first'
SECOND_ID='e252-second'
SCAN_ID='e252-scan-only'
PROJECT_NAME='e252-fixture-project'
SECOND_NAME='e252-second-project'
SCAN_NAME='e252-scan-only'
ROOT=""
STARTED_SHARED=""
STARTED_PORT=""
STARTED_ROOT=""
PASS_N=0

ok()  { PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"; }
bad() { FAILED=$((FAILED+1)); printf '  FAIL  %s — %s\n' "$1" "$2"; }
die2() { printf 'test-console-daemon-forget: %s\n' "$1" >&2; exit 2; }

# shellcheck source=/dev/null
[ -r "$HERE/fixture-root.sh" ] && . "$HERE/fixture-root.sh"
# shellcheck source=/dev/null
[ -r "$HERE/harness-rung.sh" ] && . "$HERE/harness-rung.sh"

[[ -f "$DRIVER" ]] || die2 "no guard at $DRIVER"

OUT="${1:-}"
if [[ -z "$OUT" ]]; then
  OUT="$REPO/docs/captures/e252-forget-$(date +%Y%m%dT%H%M%S)"
  printf 'test-console-daemon-forget: evidence in %s\n' "$OUT"
fi
mkdir -p "$OUT" || exit 2
# THE EVIDENCE PATH IS CHECKED, NOT ASSUMED, AND THE FILENAME IS CHECKED TOO. A directory git
# ignores is one a judge cannot read, and a directory git carries can still hide the one file
# the run produced — which is what a global `*.log` did to a previous part's transcript.
if git -C "$REPO" check-ignore -q "$OUT" 2>/dev/null; then
  die2 "$OUT is gitignored — a judge cannot read a directory the next checkout deletes. Pass a path under docs/captures/, or negate it in .gitignore."
fi

# THE BUNDLE IS THE PAGE UNDER TEST. Driving last build's code is how harnesses in this repo
# report green on a change that was never loaded; this refuses rather than warns.
bash "$HERE/console-dist-current.sh" "$REPO" test-console-daemon-forget "$OUT" || exit 2

# THE RUNG IS PROBED BEFORE THE FIXTURE IS BUILT, so an absent engine costs a second and not a
# minute. Exit 3 from `probe()` means "this machine has no console-l0": an absent instrument,
# not a failed check — and still a red suite here.
if ! node --input-type=module -e "
import { probe } from '$HERE/harness-rung.mjs'
probe('console-l0')
" 2>"$OUT/rung.txt"; then
  sed 's/^/  rung: /' "$OUT/rung.txt" >&2
  die2 "the console-l0 pixel rung is unavailable — $(head -1 "$OUT/rung.txt")"
fi
"$PY" -c 'import ast,sys; ast.parse(open(sys.argv[1]).read())' \
  "$HERE/server_daemons.py" 2>"$OUT/rung.txt" || die2 "server_daemons.py does not parse"
printf 'test-console-daemon-forget: rung console-l0 (playwright pixels) probed\n'

ROOT="$(fixture_mktemp console-daemon-forget-work "test-console-daemon-forget-work")" || exit 2

# --- cleanup: the same work in the trap and at the end of each pass -----------
kill_marker_procs() {
  local left
  left="$(pgrep -f "$MARKER" 2>/dev/null | tr '\n' ' ')"
  [[ -n "${left// /}" ]] || return 0
  printf '  cleanup: this run left daemon process(es) %s alive (marker %s); killing them\n' "${left% }" "$MARKER"
  # shellcheck disable=SC2086
  kill $left 2>/dev/null || true
  sleep 0.5
  # shellcheck disable=SC2086
  kill -9 $left 2>/dev/null || true
  return 0
}

stop_started() {
  [[ -n "$STARTED_SHARED" ]] || return 0
  IAHP_SERVER_REPO="$STARTED_ROOT" IAHP_SERVER_PORT="$STARTED_PORT" \
    "$STARTED_SHARED/iahp-server.sh" stop >/dev/null 2>&1 || true
  STARTED_SHARED=""; STARTED_PORT=""; STARTED_ROOT=""
  return 0
}

cleanup() { stop_started; kill_marker_procs; [[ -n "$ROOT" ]] && rm -rf "$ROOT"; return 0; }
trap cleanup EXIT

# --- the operator's own server, fingerprinted ----------------------------------
operator_fingerprint() {
  curl -sf -m 2 -H 'X-Iahp-Source: harness' http://127.0.0.1:4247/health 2>/dev/null \
    | "$PY" -c '
import json, sys
try:
    d = json.load(sys.stdin)
except Exception:
    print("none")
    raise SystemExit
print(str(d.get("pid")) + ":" + str(d.get("started_at")))
' 2>/dev/null || echo none
}
OPERATOR_BEFORE="$(operator_fingerprint)"
printf 'test-console-daemon-forget: the operator'"'"'s server on 4247 reads %s (pid:started_at)\n' "$OPERATOR_BEFORE"

# --- the fixture ----------------------------------------------------------------
# FOUR SIBLING REPOS PER PASS, and every one of them is load-bearing rather than arranged.
#   server-repo  — a real git repository because `iahp-server.sh` takes its runtime directory
#                  from `git rev-parse --git-common-dir`, which is also what keeps this run's
#                  daemon records, logs and pidfile inside the fixture and nowhere near the
#                  operator's instance.
#   first        — the daemon this run FORGETS. It has to be its own project, because the
#                  step that makes a forget possible is deleting its `daemon.json`, and a
#                  recipe sharing a file with another daemon would take that one with it.
#   second       — the daemon started AFTER the forget, whose allocation is the assertion. It
#                  needs a project of its own for the same reason.
#   scanroot/…   — named in NOTHING. It is the positive half of the two-lifetime claim: a
#                  registry row that is NOT declared can be forgotten, so a block that only
#                  ever renders a refusal teaches the wrong half.
# The DECLARED projects are siblings, never inside the server repo: a project inside it is
# discovered as a SKILL, and "the operator registered this" would be false by construction.
build_fixture() {  # build_fixture <fixroot> <first> <second> <scanroot> <port> -> 0, or non-zero
  local fixroot="$1" first="$2" second="$3" scanroot="$4" port="$5"
  mkdir -p "$fixroot" "$first" "$second" "$scanroot" || return 2
  # `git init` AND NOTHING ELSE. No commit, because nothing here needs one: what the fixture
  # reads off a repository is its common dir (a fresh repo has one) and its working tree.
  local d
  for d in "$fixroot" "$first" "$second" "$scanroot/$SCAN_NAME"; do
    git init -q -b main "$d" || return 2
    git -C "$d" config user.email t@t
    git -C "$d" config user.name t
  done
  printf '# fixture server repo\n' > "$fixroot/README.md"
  printf '# e252 the daemon this run forgets\n' > "$first/README.md"
  printf '# e252 the daemon started after the forget\n' > "$second/README.md"
  printf '# e252 scanned-only project\n' > "$scanroot/$SCAN_NAME/README.md"
  # THE HARNESS BLOCK IS COPIED FROM THE REAL REPO, never retyped: the server allocates every
  # daemon port from `harness.agentPortRange` and REFUSES to guess when none is declared, and
  # `iahp-server.sh` refuses to start against a `harness.reservedPorts` it cannot read.
  "$PY" - "$REPO/.agents.json" "$fixroot/.agents.json" "$port" <<'PY' || return 2
import json, sys
src, dst, port = sys.argv[1:4]
harness = json.load(open(src)).get("harness") or {}
json.dump({
    "server": {"port": int(port), "staleAfterSeconds": 3600, "scanRoots": [], "managed": []},
    "landing": {"branch": "main", "durable": ["main"]},
    "harness": harness,
}, open(dst, "w"), indent=1)
PY
  local p
  for p in "$first" "$second"; do
    cat > "$p/port_server.py" <<'PY'
#!/usr/bin/env python3
"""The fixture daemon. A REAL HTTP server that answers with its own pid, its own argv and the
port it actually BOUND.

Why the bound port and not the port it was told to use: the assertion this fixture exists for
is about which port the server ALLOCATED, and a daemon that echoed its own argument would
report the allocation rather than the outcome — so a server that allocated wrongly and a
daemon that bound wrongly would look the same from inside the process. The socket table is the
third reader and is what settles it.

Why SO_REUSEADDR, set before the bind: the flow stops one daemon and starts another on the
port it had, and without it the predecessor's TIME_WAIT would take the port away and the run
would report a product defect that is a fixture defect."""
import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def arg(flag, default=None):
    return sys.argv[sys.argv.index(flag) + 1] if flag in sys.argv else default


class Answer(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"

    def do_GET(self):
        body = json.dumps({
            "service": "e252-fixture-daemon",
            "daemon": arg("--daemon-id", "port_server"),
            "pid": os.getpid(),
            "argv": sys.argv,
            "port": int(arg("--port", "0")),
            "bound_port": self.server.server_address[1],
            "path": self.path,
        }, indent=1).encode()
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    ThreadingHTTPServer.allow_reuse_address = True
    ThreadingHTTPServer(("127.0.0.1", int(arg("--port", "0"))), Answer).serve_forever()
PY
    # NO `watch` LIST AT ALL, and that is deliberate: this run never edits a watched path, and
    # a watcher running underneath a lifecycle flow is a second supervisor whose restart could
    # be read as the one under test. The absence is a fixture property, not an omission.
    printf 'never touched by this run\n' > "$p/payload.txt"
  done
  "$PY" - "$first/daemon.json" "$FIRST_ID" "$MARKER" <<'PY' || return 2
import json, sys
out, daemon_id, marker = sys.argv[1:4]
json.dump({"daemons": [{
    "id": daemon_id,
    "command": ["__PY__", "-u", "port_server.py", "--daemon-id", daemon_id,
                "--marker", marker, "--port", "{port}"],
    "cwd": ".",
}]}, open(out, "w"), indent=1)
PY
  "$PY" - "$second/daemon.json" "$SECOND_ID" "$MARKER" <<'PY' || return 2
import json, sys
out, daemon_id, marker = sys.argv[1:4]
json.dump({"daemons": [{
    "id": daemon_id,
    "command": ["__PY__", "-u", "port_server.py", "--daemon-id", daemon_id,
                "--marker", marker, "--port", "{port}"],
    "cwd": ".",
}]}, open(out, "w"), indent=1)
PY
  "$PY" - "$scanroot/$SCAN_NAME/daemon.json" "$SCAN_ID" <<'PY' || return 2
import json, sys
out, daemon_id = sys.argv[1:3]
json.dump({"daemons": [{
    "id": daemon_id,
    "command": ["__PY__", "-u", "-c", "import time; time.sleep(600)"],
    "cwd": ".",
}]}, open(out, "w"), indent=1)
PY
  # `__PY__` is the interpreter THIS run measured, never a retyped `python3`: a fixture that
  # launched whatever `python3` resolves to on the spawner's PATH is a fixture that reports a
  # missing interpreter as a broken daemon. And the scan-only recipe is patched in the same
  # pass, because a recipe that was patched in one place and not the other is a fixture whose
  # failure depends on which daemon the assertion happened to be about.
  "$PY" - "$first/daemon.json" "$second/daemon.json" "$scanroot/$SCAN_NAME/daemon.json" <<'PY' || return 2
import json, sys
for path in sys.argv[1:]:
    doc = json.load(open(path))
    for d in doc["daemons"]:
        d["command"][0] = sys.executable
    json.dump(doc, open(path, "w"), indent=1)
PY
  return 0
}

# --- the mutations --------------------------------------------------------------
# Each is ONE exact string, replaced in the COPY, and each must match EXACTLY ONCE. A mutation
# that matched twice would rewrite the wrong one; one that matched zero times would leave the
# server correct and the red-proof would prove nothing. Both are refusals.
apply_mutation() {  # apply_mutation <shared-copy> <name> -> 0 applied, 2 could not apply
  "$PY" - "$1" "$2" <<'PY'
import sys
shared, name = sys.argv[1:3]

MUTATIONS = {
    # The release that does not release. The row disappears and the server answers
    # `forgotten: true`, while `start()` still counts the port as taken and allocates the next
    # daemon somewhere else: the page is right and the world is not, which is the exact shape
    # E23.1's standard exists to catch.
    'forget-keeps-record': (
        'server_daemons.py',
        '    del data["daemons"][key]\n    _write_state(runtime_dir, data)\n',
        '    # MUTANT: the record survives. `start()` still counts this port as taken, so the\n'
        '    # next daemon is allocated somewhere else and the port was never released.\n'
        '    _write_state(runtime_dir, data)\n',
    ),
    # The refusal on a live process, removed. The record is the only handle this server has on
    # a pid it started, and deleting it orphans a process nothing here can ever stop again.
    'forget-ignores-running': (
        'server_daemons.py',
        '    if _pid_alive(record.get("pid")):\n'
        '        raise DaemonError(\n'
        '            f"{key} is still running on pid {record[\'pid\']} — stop it before forgetting it, "\n',
        '    if False and _pid_alive(record.get("pid")):  # MUTANT: the liveness refusal is gone\n'
        '        raise DaemonError(\n'
        '            f"{key} is still running on pid {record[\'pid\']} — stop it before forgetting it, "\n',
    ),
    # The row a gone recipe still owns, not listed. The operator deletes the recipe — the step
    # the refusal above names — and the row vanishes with the port it is holding, which is how
    # the whole flow becomes unreachable while the leak it exists to close keeps leaking.
    'gone-rows-hidden': (
        'server_daemons.py',
        '    for key in sorted(data["daemons"]):\n'
        '        if key in listed or not isinstance(data["daemons"][key], dict):\n'
        '            continue\n'
        '        rows.append(_orphan_row(key, data["daemons"][key], projects))\n',
        '    # MUTANT: a record whose recipe is gone is not listed, so the row the operator\n'
        '    # needs in order to press forget disappears while its port stays reserved.\n',
    ),
}

if name not in MUTATIONS:
    sys.stderr.write('unknown mutation %r\n' % (name,))
    sys.exit(2)
rel, before, after = MUTATIONS[name]
path = '%s/%s' % (shared, rel)
try:
    text = open(path).read()
except OSError as exc:
    sys.stderr.write('cannot read %s: %s\n' % (path, exc))
    sys.exit(2)
found = text.count(before)
if found != 1:
    # REFUSED twice over: zero means the mutation no longer exists and the red-proof would prove
    # nothing; more than one means this line cannot be addressed uniquely.
    sys.stderr.write('%s: the mutation text appears %d time(s), exactly 1 required\n' % (rel, found))
    sys.exit(2)
open(path, 'w').write(text.replace(before, after))
print('%s: applied to the copy at %s' % (name, path))
sys.exit(0)
PY
}

# --- one pass --------------------------------------------------------------------
# $1 label · $2 the `_shared` copy to start the server from · $3 the mutation name or ''
# A pass gets its OWN fixture repos, its OWN server port and its OWN capture directory, so no
# pass can inherit a daemon record, a reserved port or a set of frames from the pass before it.
run_pass() {  # run_pass <label> <shared> <mutate> -> the driver's own exit code
  local label="$1" shared="$2" mutate="${3:-}"
  local port fixroot first second scanroot out rc i ready=0 freed
  PASS_N=$((PASS_N+1))
  # THE PORT IS DECLARED, NOT GUESSED: `harness.agentPortRange` in `.agents.json`, proved free
  # before it is returned, and never one of `harness.reservedPorts` — where the operator's own
  # server lives. 4247 is never bound by anything here.
  port="$(harness_port $(( $$ + PASS_N + 9000 )))" || { printf '  FAIL  %s — no free port in the declared range\n' "$label"; return 2; }
  # FOUR SIBLING DIRECTORIES. See `build_fixture`'s comment: a project inside the server repo
  # is discovered as a SKILL, and the daemon this run forgets has to be alone in its recipe file.
  fixroot="$ROOT/$label/server-repo"
  first="$ROOT/$label/$PROJECT_NAME"
  second="$ROOT/$label/$SECOND_NAME"
  scanroot="$ROOT/$label/scanroot"
  out="$OUT/$label"
  mkdir -p "$out" || return 2
  if ! build_fixture "$fixroot" "$first" "$second" "$scanroot" "$port"; then
    printf '  FAIL  %s — the fixture would not build under %s\n' "$label" "$ROOT/$label"
    return 2
  fi
  # THE SERVER RUNS FROM `$shared`, so `iahp_server.py`'s own `sys.path.insert` makes it
  # import the MUTATED `server_daemons.py` and the MUTATED `server_routes/`. `IAHP_SERVER_REPO`
  # is the fixture repo — that is where the registry, the config and the runtime directory live
  # — and `IAHP_CONSOLE_DIR` is the REAL console, because the page is the shipped page and only
  # the registry and the config are the fixture's.
  if ! IAHP_SERVER_REPO="$fixroot" IAHP_SERVER_PORT="$port" IAHP_CONSOLE_DIR="$REPO/console" \
       "$shared/iahp-server.sh" start >"$out/server-start.txt" 2>&1; then
    printf '  FAIL  %s — the server did not start on %s; see %s\n' "$label" "$port" "$out/server-start.txt"
    return 2
  fi
  STARTED_SHARED="$shared"; STARTED_PORT="$port"; STARTED_ROOT="$fixroot"
  # WAIT FOR THE PAGE, NOT FOR THE SOCKET: `/health` answers the moment the process binds and
  # the bundle it serves arrives after; a readiness check that does not check readiness is how a
  # suite reports a defect that was never in the product.
  for i in $(seq 1 60); do
    if curl -sf "http://127.0.0.1:$port/" 2>/dev/null | grep -q '<script'; then ready=1; break; fi
    sleep 0.5
  done
  if [[ "$ready" != 1 ]]; then
    printf '  FAIL  %s — the server bound %s but never served a page\n' "$label" "$port"
    return 2
  fi
  local extra=()
  [[ -n "$mutate" ]] && extra+=("--mutate=$mutate" "--no-page")
  # THE SERVER REPO IS PASSED EXPLICITLY: the driver has to read the state file the server
  # writes, and that file lives in the fixture repo's git common dir — derived from where the
  # projects happened to sit, it would be a file the server never wrote.
  node "$DRIVER" "http://127.0.0.1:$port" "$out" "$first" "$second" \
    "$scanroot/$SCAN_NAME" "$fixroot" ${extra[@]+"${extra[@]}"} >"$out/driver.txt" 2>&1
  rc=$?
  sed 's/^/    /' "$out/driver.txt"
  RUN_TALLY="$(grep -oE '[0-9]+ passed, [0-9]+ failed(, [0-9]+ skipped[^—]*)?' "$out/driver.txt" | tail -1)"
  # THE PASS'S OWN TEARDOWN, ALWAYS: the server stopped, this run's daemon processes looked for
  # by their marker, the port proved free, the fixture repos deleted. The next pass and the next
  # run both start from nothing.
  stop_started
  kill_marker_procs
  # "FREE" HERE MEANS "NOTHING IS LISTENING", which is the socket table's question and not "can
  # a socket be bound". A bind() test without SO_REUSEADDR fails on a port whose closed
  # connections are still in TIME_WAIT, which every pass that drove a browser leaves behind.
  freed="$("/usr/sbin/lsof" -nP -iTCP:"$port" -sTCP:LISTEN 2>/dev/null | head -2 || true)"
  if [[ -z "$freed" ]]; then freed=free; else freed="still held by ${freed//$'\n'/ }"; fi
  if [[ "$freed" != "free" ]]; then
    printf '  cleanup: fixture port %s is %s after the pass\n' "$port" "$freed"
    PORT_LEAK="$port ($freed)"
  fi
  rm -rf "$fixroot" "$first" "$second" "$scanroot"
  return "$rc"
}

# --- the four passes --------------------------------------------------------------
# `mutation:assertion` — the assertion the mutation is REQUIRED to turn red. More than one may
# go red: `gone-rows-hidden` is ONE defect with FOUR symptoms (the row, the running refusal, the
# record, the port), and a ratchet demanding exactly one would be demanding that a defect have
# exactly one symptom, which is its own small lie about how defects arrive.
PASSES=(
  'clean:'
  'forget-keeps-record:forget/the-freed-port-goes-to-the-next-daemon'
  'forget-ignores-running:forget/refuses-a-running-daemon'
  'gone-rows-hidden:forget/the-row-survives-until-it-is-forgotten'
)

for entry in "${PASSES[@]}"; do
  label="${entry%%:*}"
  want="${entry#*:}"
  [[ "$want" == "$label" ]] && want=""
  out="$OUT/$label"
  # A MUTATING PASS RUNS FROM A COPY OF `_shared/`, NEVER FROM THE WORKING TREE. The copy lives
  # one level under a scratch directory that holds an `.agents.json`, because the copied
  # `iahp-server.sh` reads `harness.reservedPorts` from the parent of its own directory.
  if [[ -z "$want" ]]; then
    shared="$HERE"
  else
    mutant="$ROOT/$label/mutant"
    shared="$mutant/_shared"
    rm -rf "$mutant"
    mkdir -p "$mutant" || exit 2
    cp "$REPO/.agents.json" "$mutant/.agents.json" || exit 2
    cp -R "$HERE" "$shared" || exit 2
    rm -rf "$shared/__pycache__" "$shared/server_routes/__pycache__"
    if ! apply_mutation "$shared" "$label" >"$OUT/$label-mutation.txt" 2>&1; then
      bad "the $label mutation could be applied" \
        "$(grep -v '^$' "$OUT/$label-mutation.txt" | head -1) — a red-proof that quietly proves nothing is worse than none"
      continue
    fi
    ok "the $label mutation applied to a copy of _shared/ — $(head -1 "$OUT/$label-mutation.txt")"
  fi
  printf '\n== %s ==\n' "$label"
  run_pass "$label" "$shared" "$want"
  rc=$?
  if [[ -z "$want" ]]; then
    if [[ "$rc" -eq 0 ]]; then
      ok "the lifecycle is settled by the world, not by the page — $RUN_TALLY"
    elif [[ "$rc" -eq 3 ]]; then
      bad "the lifecycle is settled by the world, not by the page" \
        "the console-l0 rung is absent, so zero assertions ran — an absent instrument, not a passed guard"
      GUARD_RC=2
    elif [[ "$rc" -ge 2 ]]; then
      bad "the lifecycle is settled by the world, not by the page" \
        "the check could not run (exit $rc) — see $out/driver.txt"
      GUARD_RC=2
    else
      bad "the lifecycle is settled by the world, not by the page" "${RUN_TALLY:-the driver died before printing a tally}"
    fi
    continue
  fi
  # THE MUTATION'S VERDICT. Non-zero is necessary and NOT sufficient: the assertion the mutation
  # names must be among the ones that went red, or the mutation broke something else and this
  # guard still cannot see the defect it exists for.
  broke="$("$PY" -c '
import json, sys
try:
    d = json.load(open(sys.argv[1]))
except Exception:
    print("")
    raise SystemExit
# `ok: null` is a SKIPPED assertion, not a failure: a `--no-page` pass records the
# rendering claims it cannot make, and counting them as broken would make every mutation
# look like it broke everything.
print(" ".join(a["id"] for a in d.get("results", []) if a.get("ok") is False))
' "$out/daemon-forget.json" 2>/dev/null)"
  if [[ "$rc" -eq 2 ]]; then
    bad "the $label mutation turns $want red" \
      "the check could not run (exit 2), so the mutation proved nothing — see $out/driver.txt"
    GUARD_RC=2
  elif [[ "$rc" -eq 3 ]]; then
    bad "the $label mutation turns $want red" "the rung is absent, so the mutation never ran"
    GUARD_RC=2
  elif [[ "$rc" -eq 0 ]]; then
    bad "the $label mutation turns $want red" \
      "the driver stayed GREEN with the server broken — $want cannot see this defect"
  elif [[ " $broke " != *" $want "* ]]; then
    bad "the $label mutation turns $want red" \
      "it went red, but not on $want: it broke [${broke:-nothing}] — $RUN_TALLY"
  else
    ok "the $label mutation turns $want red — one defect, ${broke// /, }"
  fi
done

# --- the operator's own server, checked again, and every fixture port -------------
OPERATOR_AFTER="$(operator_fingerprint)"
if [[ "$OPERATOR_BEFORE" == "$OPERATOR_AFTER" ]]; then
  ok "the operator's own server on 4247 is untouched — pid:started_at $OPERATOR_AFTER before and after"
else
  bad "the operator's own server on 4247 is untouched" "it read $OPERATOR_BEFORE before and $OPERATOR_AFTER after"
fi
if [[ -n "$PORT_LEAK" ]]; then
  bad "every fixture port was free when its pass ended" "$PORT_LEAK"
else
  ok "every fixture port was free when its pass ended"
fi

# AND THE EVIDENCE IS PROVABLE, NOT PROMISED: git is asked which of these files a commit would
# carry, and an evidence set that would be dropped is a failed run however green the assertions
# were. `docs/captures/` is a tracked path and this is the reading that says so from this run —
# including the `.txt` transcript, which a global `*.log` would have dropped while carrying the
# JSON beside it.
#
# ONLY WHEN THE EVIDENCE IS INSIDE THIS REPOSITORY. A run pointed at a scratch directory outside
# it has nothing to commit and nothing to be dropped, and reporting that as a red would make the
# cheapest way to iterate on a driver read as a product failure — which is what it read as on
# the first run into `/tmp`, and the reason a false alarm belongs in neither place.
OUT_ABS="${OUT#"$REPO"/}"
if [[ "$OUT_ABS" == "$OUT" ]]; then
  ok "the evidence is outside this repository, so there is nothing git would drop — $OUT"
else
  UNTRACKED="$(git -C "$REPO" status --porcelain --untracked-files=all -- "$OUT" | head -20)"
  if [[ -n "$UNTRACKED" ]]; then
    ok "the evidence is committable — git would carry $(printf '%s\n' "$UNTRACKED" | wc -l | tr -d ' ') file(s) under $OUT"
    printf '%s\n' "$UNTRACKED" | head -3 | sed 's/^/    /'
  else
    bad "the evidence is committable" "git would carry nothing from $OUT — the run produced no record"
  fi
fi

printf '\n%d passed, %d failed — captures for a perceptual judge in %s\n' "$PASSED" "$FAILED" "$OUT"
ls -1 "$OUT"/*/*.png 2>/dev/null | sed 's/^/  frame  /'

# EXIT 2 WHEN THE GUARD ITSELF COULD NOT RUN, so a machine with no rung is never read as a
# product with a broken forget. Both are red; they are not the same red.
if [[ "$GUARD_RC" -eq 2 ]]; then exit 2; fi
if [[ "$FAILED" -ne 0 ]]; then exit 1; fi
exit 0
