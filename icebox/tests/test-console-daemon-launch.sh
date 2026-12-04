#!/usr/bin/env bash
# test-console-daemon-launch — E25.1: the launch is a thing iahp owns. Which of the two reload
# modes a recipe declares, that exactly ONE supervisor acts on a `self` daemon, and that a
# recipe edited on disk is reported as a PENDING launch against the one running.
#
# THE GUARD IS `iahp-desktop/console/tests/daemon-launch.mjs`. It drives the flow by clicking — Setup, the
# `managed` and `scanRoots` textareas, save and rescan, Servers, the row, start, stop — and
# settles every claim about the world against something that is not the page: the FIXTURE
# DAEMON'S OWN GENERATION LOG on disk, the process table, the socket table, the daemon's own
# HTTP body, the server's own `GET /daemons`, and the server's own state file read cold. The
# page's own word is printed as supporting signal and never decides a step; every assertion
# carries a `settledBy` naming which instrument settled it.
#
# WHY A NEW WRAPPER AND NOT ANOTHER SECTION OF `iahp-desktop/tests/test-console-daemon-lifecycle.sh`.
# That guard measures a different claim — that the recipe is RE-READ and the process is NOT
# replaced by the read — and it settles it with a 0.75s debounce it can afford because it
# only ever starts one daemon. This one starts two, waits out iahp's worst-case poll to prove
# a second supervisor did NOT act, and edits a recipe mid-flow. Folding that into the
# lifecycle guard would have made one suite whose every step is somebody else's edge case,
# and a guard nobody can read is a guard nobody trusts. Three assertions here are the ones
# E25.1 added; the rest is the fixture and the instruments.
#
# WHY FOUR PASSES AND NOT ONE. A check that has never gone red cannot tell "the defect is
# gone" from "my mutation did not land". The clean pass must be green; each mutation pass
# must be RED, and on the assertion named beside it. **A mutation that cannot be APPLIED
# exits 2 and fails this suite**: a red-proof that quietly proves nothing is worse than none.
#
# WHAT THE THREE MUTATIONS ARE, and what staying green would MEAN:
#   self-still-polls — `_watch_daemons`' skip for a `self` row is neutered, so iahp polls the
#     paths it agreed not to poll and restarts a process that reloads itself. The fixture's own
#     log then holds THREE generations where one was expected. Green afterwards would mean the
#     suite cannot see a second supervisor.
#   pending-hidden — `view()` stops comparing the launch it would run next against the one
#     running, so an edited recipe is invisible: the page says nothing differs, and the
#     operator presses Restart not knowing whether there was anything to apply. Green
#     afterwards would mean the page's "they differ" claim is not being tested.
#   discovery-managed-only — `servable_projects()` returns the declared list alone again, so a
#     project reached only by a scan root gets no daemon row at all and the marker in it is
#     back to promising something the server will not do. Green afterwards would mean the
#     marker's first ask is honoured by nothing.
#
# HOW THE SERVER IS BROKEN WITHOUT TOUCHING THE WORKING TREE. `iahp_server.py` does
# `sys.path.insert(0, <its own directory>)`, so the server resolves `server_daemons` and
# `server_routes/` from ITS OWN DIRECTORY. Each mutation pass copies `_shared/` into a scratch
# directory, mutates ONE line in the COPY, and starts the server FROM THE COPY with
# `IAHP_SERVER_REPO` pointing at the fixture repo. The copy gets its own `.agents.json` one
# level above it, because the copied `iahp-server.sh` runs `harness_reserved_check` against
# the parent of its own directory.
#
# THE OPERATOR'S OWN SERVER IS FINGERPRINTED BEFORE ANYTHING AND CHECKED AFTERWARDS. 4247 is in
# `harness.reservedPorts` and is the one port no fixture may bind.
#
# AND THE TRANSCRIPT IS NAMED `.txt`, NOT `.log`, because a GLOBAL `~/.gitignore` carries
# `*.log` on this machine: the one file a judge reads — the driver's own pass/fail lines — was
# silently dropped from every commit while the JSON beside it was carried. A directory that
# `git check-ignore` says is tracked can still hide a file from it, which is the lesson; the
# end-of-run check below asks git what it would carry rather than what it would ignore.
#
# EVIDENCE LANDS IN THE REPO, in `docs/captures/`, and it is CHECKED rather than believed:
# `docs/internal/` is gitignored, so an intent to keep durable evidence there fails silently
# and the evidence is uncommittable where it was written. `git check-ignore` below is the
# instrument; "it sounds like a tracked path" is not. The run also PROVES it, at the end, by
# asking git what would be added — a capture that cannot be committed is not evidence.
#
# EXIT 2 IS "THE GUARD COULD NOT RUN" — no driver, a stale `iahp-desktop/console/dist`, an absent rung, an
# ignored evidence path, or a mutation that would not apply. Every other red is exit 1.
#
# usage: iahp-desktop/tests/test-console-daemon-launch.sh [out-dir]
# exit:  0 every assertion held and all three mutations went red on the assertion each names
#        1 an assertion failed, or a mutation stayed green
#        2 the guard could not run (no driver, stale bundle, absent rung, ignored evidence path,
#          mutation would not apply)
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
DRIVER="$REPO/iahp-desktop/console/tests/daemon-launch.mjs"
PY="${PYTHON_UNDER_TEST:-python3}"
cd "$REPO" || exit 2

PASSED=0
FAILED=0
GUARD_RC=0
RUN_TALLY=""
PORT_LEAK=""
MARKER="e251-dmn-marker-$$"
WATCH_ID='e251-watch-daemon'
SELF_ID='e251-self-daemon'
SCAN_ID='e251-scan-only-daemon'
PROJECT_NAME='e251-fixture-project'
SCAN_NAME='e251-scan-only'
ROOT=""
STARTED_SHARED=""
STARTED_PORT=""
STARTED_ROOT=""
PASS_N=0

ok()  { PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"; }
bad() { FAILED=$((FAILED+1)); printf '  FAIL  %s — %s\n' "$1" "$2"; }
die2() { printf 'test-console-daemon-launch: %s\n' "$1" >&2; exit 2; }

# shellcheck source=/dev/null
[ -r "$HERE/fixture-root.sh" ] && . "$HERE/fixture-root.sh"
# shellcheck source=/dev/null
[ -r "$HERE/harness-rung.sh" ] && . "$HERE/harness-rung.sh"

[[ -f "$DRIVER" ]] || die2 "no guard at $DRIVER"

OUT="${1:-}"
if [[ -z "$OUT" ]]; then
  OUT="$REPO/docs/captures/e251-launch-$(date +%Y%m%dT%H%M%S)"
  printf 'test-console-daemon-launch: evidence in %s\n' "$OUT"
fi
mkdir -p "$OUT" || exit 2
# THE EVIDENCE PATH IS CHECKED, NOT ASSUMED. A default that lands somewhere git ignores is the
# exact way a previous part's captures died with their seat: the run looked fine and the record
# was uncommittable. `git check-ignore` is the instrument; if it says the directory is ignored
# this says so and exits 2 rather than writing a record nobody can reach.
if git -C "$REPO" check-ignore -q "$OUT" 2>/dev/null; then
  die2 "$OUT is gitignored — a judge cannot read a directory the next checkout deletes. Pass a path under docs/captures/, or negate it in .gitignore."
fi

# THE BUNDLE IS THE PAGE UNDER TEST. Driving last build's code is how harnesses in this repo
# report green on a change that was never loaded; this refuses rather than warns.
bash "$HERE/../console/drivers/console-dist-current.sh" "$REPO" test-console-daemon-launch "$OUT" || exit 2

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
  "$HERE/../server/server_daemons.py" 2>"$OUT/rung.txt" || die2 "server_daemons.py does not parse"
printf 'test-console-daemon-launch: rung console-l0 (playwright pixels) probed\n'

ROOT="$(fixture_mktemp console-daemon-launch-work "test-console-daemon-launch-work")" || exit 2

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
printf 'test-console-daemon-launch: the operator'"'"'s server on 4247 reads %s (pid:started_at)\n' "$OPERATOR_BEFORE"

# --- the fixture ----------------------------------------------------------------
# THREE REPOS PER PASS. The server repo is a git repository because `iahp-server.sh` takes its
# runtime directory from `git rev-parse --git-common-dir`, which is also what keeps this run's
# daemon records, logs and pidfile inside the fixture and nowhere near the operator's instance.
# The DECLARED project is a sibling, never inside the server repo: a project inside it would
# be discovered as a SKILL, and "the operator registered this" would be false by construction.
# The SCAN-ONLY project is a sibling one level under a scan root and is named in NOTHING —
# `server.managed` does not mention it — which is the whole of the marker claim.
build_fixture() {  # build_fixture <fixroot> <project> <scanroot> <port> -> 0, or non-zero naming the refusal
  local fixroot="$1" project="$2" scanroot="$3" port="$4"
  mkdir -p "$fixroot" "$project" "$scanroot" || return 2
  # `git init` AND NOTHING ELSE. No commit, because nothing here needs one: what the fixture
  # reads off a repository is its common dir (a fresh repo has one) and its working tree, and
  # the three commits this used to make cost about a second a pass for a state nobody asserts.
  local d
  for d in "$fixroot" "$project" "$scanroot/$SCAN_NAME"; do
    git init -q -b main "$d" || return 2
    git -C "$d" config user.email t@t
  done
  printf '# fixture server repo\n' > "$fixroot/README.md"
  printf '# e251 fixture project\n' > "$project/README.md"
  printf '# e251 scanned-only project\n' > "$scanroot/$SCAN_NAME/README.md"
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
  # TWO PAYLOAD FILES AND ONE PER DAEMON, and never a watched DIRECTORY: touching a file
  # inside a watched directory would also move the directory's own mtime and make one save look
  # like two changes. Each daemon gets exactly one path, so "the self daemon reloaded and the
  # watch daemon reloaded" are two independent facts rather than one observation twice.
  printf 'untouched until step 5\n' > "$project/self-payload.txt"
  printf 'untouched until step 6\n' > "$project/watch-payload.txt"
  "$PY" - "$project/daemon.json" "$project/reload_daemon.py" "$MARKER" <<'PY' || return 2
import json, sys
out, script, marker = sys.argv[1:4]
json.dump({"daemons": [
    {"id": "e251-watch-daemon",
     "command": [sys.executable, "-u", "reload_daemon.py",
                 "--marker", marker, "--port", "{port}", "--gen", "1"],
     "cwd": ".", "watch": ["watch-payload.txt"]},
    {"id": "e251-self-daemon",
     "command": [sys.executable, "-u", "reload_daemon.py",
                 "--marker", marker, "--port", "{port}", "--gen", "1", "--watch-arg", "{watch}"],
     "cwd": ".", "watch": ["self-payload.txt"], "reload": "self"},
]}, open(out, "w"), indent=1)
PY
  cat > "$project/reload_daemon.py" <<'PY'
#!/usr/bin/env python3
"""The fixture daemon. ONE PROCESS, WHICH RESTARTS ITSELF — and only when the mode iahp handed
it says the daemon is the supervisor.

WHY IT RELOADS IN PLACE (`os.execv`, same pid) rather than spawning a replacement: a changed pid
is then unambiguously somebody ELSE replacing the process, which is exactly the claim the
`self` step measures. A fixture that forked a child would leave "the pid moved" ambiguous
between the daemon's own reload and iahp's, and an ambiguous instrument cannot carry a
red-proof.

WHY IT GENERATION-LOGS: "how many times did this come back" is not a question the server's
record can answer — it keeps one row. The log is appended at every start, before anything is
bound, so a generation that fails to bind is still counted rather than silently lost.

THE HANDOVER IS READ, NOT ASSUMED. `IAHP_RELOAD_MODE` and `IAHP_WATCH_PATHS` are quoted back
over HTTP, so the driver can see whether iahp really handed the paths over rather than the
fixture watching them because it was told to in some other way. If the handover is missing the
daemon says so and does NOT self-reload — a silent self-reload would let a broken handover
pass a check about the handover.
"""
import json
import os
import socket
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

MODE = os.environ.get("IAHP_RELOAD_MODE", "")
WATCH_PATHS = os.environ.get("IAHP_WATCH_PATHS", "")
LOG = Path("generations.log")


def arg(flag, default=None):
    return sys.argv[sys.argv.index(flag) + 1] if flag in sys.argv else default


def log_generation():
    record = {
        "daemon": arg("--daemon-id", "reload_daemon"),
        "gen": arg("--gen", "1"),
        "pid": os.getpid(),
        "argv": sys.argv,
        "mode": MODE or "(unset)",
        "watch_paths": WATCH_PATHS,
        "at": time.time(),
    }
    with open(LOG, "a") as fh:
        fh.write(json.dumps(record) + "\n")


def fingerprint(paths):
    out = {}
    for rel in paths:
        p = Path(rel)
        if p.is_file():
            try:
                out[str(p)] = p.stat().st_mtime
            except OSError:
                pass
        elif p.is_dir():
            for root, dirs, files in os.walk(p):
                dirs[:] = [d for d in dirs if d not in ("node_modules", ".git", "dist", "__pycache__")]
                for name in files:
                    q = Path(root) / name
                    try:
                        out[str(q)] = q.stat().st_mtime
                    except OSError:
                        pass
    return out


def self_reload_when_changed(paths):
    """Poll the handed-over paths and re-exec this process in place. 0.25s: the driver waits
    out iahp's own worst case (1.0s tick + 0.75s debounce) before counting, so a fast reload
    makes the contrast sharper rather than adding noise."""
    base = fingerprint(paths)
    while True:
        time.sleep(0.25)
        now = fingerprint(paths)
        changed = [p for p, m in now.items() if base.get(p) != m]
        changed += [p for p in base if p not in now]
        if not changed:
            continue
        base = now
        print(f"fixture: self-reloading on {sorted(set(changed))[0]}", flush=True)
        # Same process, same pid, same argv, same environment. `os.execv` is the honest form of
        # "the daemon reloads itself": no second process exists to mistake for the server's.
        os.execv(sys.executable, [sys.executable, "-u"] + sys.argv)


class Answer(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"

    def do_GET(self):
        body = json.dumps({
            "service": "e251-fixture-daemon",
            "daemon": arg("--daemon-id", "reload_daemon"),
            "generation": arg("--gen"),
            "pid": os.getpid(),
            "argv": sys.argv,
            "port": int(arg("--port", "0")),
            "bound_port": self.server.server_address[1],
            "mode": MODE or None,
            "watch_paths": WATCH_PATHS,
            "handover": "complete" if (MODE == "self" and WATCH_PATHS) else
                        f"incomplete (mode={MODE or '(unset)'}, watch_paths={WATCH_PATHS!r})",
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
    log_generation()
    # Only in `self` mode, and only with a real handover. Under `watch` mode this daemon does
    # NOT watch anything: the whole point of the pair is that exactly one of them reloads.
    if MODE == "self" and WATCH_PATHS:
        threading = __import__("threading")
        threading.Thread(target=self_reload_when_changed,
                         args=(WATCH_PATHS.split(":"),), daemon=True,
                         name="self-reload").start()
    ThreadingHTTPServer.allow_reuse_address = True
    # SO_REUSEADDR, set BEFORE the bind, is what lets the reloaded process take the same port
    # straight back: `os.execv` closes the listening socket, and the reloaded image rebinds
    # immediately, so without it this daemon would lose its own port to its predecessor's
    # TIME_WAIT every time it reloaded — a defect in the fixture that would read as a defect
    # in the mode.
    ThreadingHTTPServer((host := "127.0.0.1", port := int(arg("--port", "0"))), Answer).serve_forever()
PY
  # The daemon records WHICH registered daemon it is, so one generation log can carry both
  # without the driver guessing which lines belong to which row.
  "$PY" - "$project/daemon.json" <<'PY' || return 2
import json, sys
p = sys.argv[1]
doc = json.load(open(p))
for d in doc["daemons"]:
    d["command"].extend(["--daemon-id", d["id"]])
json.dump(doc, open(p, "w"), indent=1)
PY
  # THE SCANNED-ONLY PROJECT SHIPS ITS DAEMON ALREADY, which is what "an agent obeyed the
  # marker" looks like on disk: the marker is written by the rescan, and the recipe is the
  # thing the marker asked for. Whether the server LISTS it is the claim under test.
  "$PY" - "$scanroot/$SCAN_NAME/daemon.json" "$SCAN_ID" <<'PY' || return 2
import json, sys
out, daemon_id = sys.argv[1:3]
json.dump({"daemons": [{
    "id": daemon_id,
    "command": [sys.executable, "-u", "-c", "import time; time.sleep(600)", "--port", "{port}"],
    "cwd": ".",
}]}, open(out, "w"), indent=1)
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
    # The skip that says "a `self` daemon is not iahp's to poll". Removed, the poller stats
    # the very paths it handed over and restarts a process that restarts itself.
    'self-still-polls': (
        'iahp_server.py',
        '            if row.get("reload") != server_daemons.RELOAD_WATCH:\n'
        '                prints.pop(key, None)\n'
        '                continue\n',
        '            if False and row.get("reload") != server_daemons.RELOAD_WATCH:\n'
        '                prints.pop(key, None)\n'
        '                continue\n',
    ),
    # The comparison that makes "they differ" a fact. Removed, an edited recipe is pending
    # nothing and the page says nothing needs applying.
    'pending-hidden': (
        'server_daemons.py',
        '        changes = launch_changes(running, pending)\n',
        '        changes = []  # MUTANT: the pending launch is never compared with the running\n'
        '        # one, so an edited recipe reports no difference and Restart has nothing to apply.\n',
    ),
    # The union that lets a project reached only by a scan root serve a daemon at all.
    'discovery-managed-only': (
        'server_daemons.py',
        '    for path in list(managed or []) + _registered_project_paths(registry_cache_path):\n',
        '    for path in list(managed or []) + []:  # MUTANT: the declared list alone again\n',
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
# pass can inherit a daemon record, a generation log or a set of frames from the pass before it.
run_pass() {  # run_pass <label> <shared> <mutate> -> the driver's own exit code
  local label="$1" shared="$2" mutate="${3:-}"
  local port fixroot project scanroot out rc i ready=0 freed
  PASS_N=$((PASS_N+1))
  port="$(harness_port $(( $$ + PASS_N + 7000 )))" || { printf '  FAIL  %s — no free port in the declared range\n' "$label"; return 2; }
  fixroot="$ROOT/$label/server-repo"
  project="$ROOT/$label/$PROJECT_NAME"
  scanroot="$ROOT/$label/scanroot"
  out="$OUT/$label"
  mkdir -p "$out" || return 2
  if ! build_fixture "$fixroot" "$project" "$scanroot" "$port"; then
    printf '  FAIL  %s — the fixture would not build under %s\n' "$label" "$ROOT/$label"
    return 2
  fi
  if ! IAHP_SERVER_REPO="$fixroot" IAHP_SERVER_PORT="$port" IAHP_CONSOLE_DIR="$REPO/iahp-desktop/console" \
       "$shared/iahp-server.sh" start >"$out/server-start.txt" 2>&1; then
    printf '  FAIL  %s — the server did not start on %s; see %s\n' "$label" "$port" "$out/server-start.txt"
    return 2
  fi
  STARTED_SHARED="$shared"; STARTED_PORT="$port"; STARTED_ROOT="$fixroot"
  # WAIT FOR THE PAGE, NOT FOR THE SOCKET: `/health` answers the moment the process binds and
  # the bundle it serves arrives after.
  for i in $(seq 1 60); do
    if curl -sf "http://127.0.0.1:$port/" 2>/dev/null | grep -q '<script'; then ready=1; break; fi
    sleep 0.5
  done
  if [[ "$ready" != 1 ]]; then
    printf '  FAIL  %s — the server bound %s but never served a page\n' "$label" "$port"
    return 2
  fi
  # THE CLEAN PASS DRIVES THE PAGE and keeps the frames a perceptual judge reads. The
  # MUTATION PASSES DO NOT, and say so in their own tally (`N skipped`): every red-proof this
  # guard exists for is settled outside the page — the fixture's generation log, the process
  # table, the server's own body — so a browser would be four launches buying nothing four
  # times. What a mutation pass therefore does NOT check is stated rather than assumed: the
  # rendering claims, which the clean pass settles live.
  local extra=()
  [[ -n "$mutate" ]] && extra+=("--mutate=$mutate" "--no-page")
  node "$DRIVER" "http://127.0.0.1:$port" "$out" "$project" "$fixroot" \
    "$scanroot/$SCAN_NAME" ${extra[@]+"${extra[@]}"} >"$out/driver.txt" 2>&1
  rc=$?
  sed 's/^/    /' "$out/driver.txt"
  RUN_TALLY="$(grep -oE '[0-9]+ passed, [0-9]+ failed(, [0-9]+ skipped[^—]*)?' "$out/driver.txt" | tail -1)"
  stop_started
  kill_marker_procs
  # "FREE" MEANS "NOTHING IS LISTENING", which is the socket table's question and not "can a
  # socket be bound" — a bind test without SO_REUSEADDR fails on a port whose closed
  # connections are still in TIME_WAIT, which every pass that drove a browser leaves behind.
  freed="$("/usr/sbin/lsof" -nP -iTCP:"$port" -sTCP:LISTEN 2>/dev/null | head -2 || true)"
  if [[ -z "$freed" ]]; then freed=free; else freed="still held by ${freed//$'\n'/ }"; fi
  if [[ "$freed" != "free" ]]; then
    printf '  cleanup: fixture port %s is %s after the pass\n' "$port" "$freed"
    PORT_LEAK="$port ($freed)"
  fi
  rm -rf "$fixroot" "$project" "$scanroot"
  return "$rc"
}

# --- the four passes --------------------------------------------------------------
# `mutation:assertion` — the assertion the mutation is REQUIRED to turn red. More than one may
# go red: `discovery-managed-only` is ONE defect with TWO symptoms (the daemon row and the
# marker ask that depends on it), and a ratchet demanding exactly one would be demanding that
# a defect have exactly one symptom.
PASSES=(
  'clean:'
  'self-still-polls:self/one-restart'
  'pending-hidden:pending/server-names-the-difference'
  'discovery-managed-only:discovery/scan-discovered-project-serves-its-daemon'
)

for entry in "${PASSES[@]}"; do
  label="${entry%%:*}"
  want="${entry#*:}"
  [[ "$want" == "$label" ]] && want=""
  out="$OUT/$label"
  # A MUTATING PASS RUNS FROM A COPY OF THE SERVER, NEVER FROM THE WORKING TREE. The copy
  # mirrors the repo's layout — `iahp-desktop/server/` beside the whole `_shared/` under a
  # scratch root holding an `.agents.json` — because the copied `iahp-server.sh` reads
  # `harness.reservedPorts` and sources the harness two levels up from its own directory, and
  # `iahp_server.py` puts `<root>/_shared` on its path for the library modules it imports.
  if [[ -z "$want" ]]; then
    shared="$HERE/../server"
  else
    mutant="$ROOT/$label/mutant"
    shared="$mutant/iahp-desktop/server"
    rm -rf "$mutant"
    mkdir -p "$mutant" || exit 2
    cp "$REPO/.agents.json" "$mutant/.agents.json" || exit 2
    mkdir -p "$mutant/iahp-desktop" || exit 2
    cp -R "$HERE/../server" "$shared" || exit 2
    cp -R "$REPO/_shared" "$mutant/_shared" || exit 2
    rm -rf "$shared/__pycache__" "$shared/server_routes/__pycache__" "$mutant/_shared/__pycache__"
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
      ok "the launch is settled by the world, not by the page — $RUN_TALLY"
    elif [[ "$rc" -eq 3 ]]; then
      bad "the launch is settled by the world, not by the page" \
        "the console-l0 rung is absent, so zero assertions ran — an absent instrument, not a passed guard"
      GUARD_RC=2
    elif [[ "$rc" -ge 2 ]]; then
      bad "the launch is settled by the world, not by the page" \
        "the check could not run (exit $rc) — see $out/driver.txt"
      GUARD_RC=2
    else
      bad "the launch is settled by the world, not by the page" "${RUN_TALLY:-the driver died before printing a tally}"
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
' "$out/daemon-launch.json" 2>/dev/null)"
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
  ok "the operator's own server on 4247 is untouched — pid:started_at $OPERATOR_BEFORE before and after"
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
# were. `docs/captures/` is a tracked path and this is the reading that says so from this run.
UNTRACKED="$(git -C "$REPO" status --porcelain --untracked-files=all -- "$OUT" | head -20)"
if [[ -n "$UNTRACKED" ]]; then
  ok "the evidence is committable — git would carry $(printf '%s\n' "$UNTRACKED" | wc -l | tr -d ' ') file(s) under $OUT"
  printf '%s\n' "$UNTRACKED" | head -3 | sed 's/^/    /'
else
  bad "the evidence is committable" "git would carry nothing from $OUT — the run produced no record"
fi

printf '\n%d passed, %d failed — captures for a perceptual judge in %s\n' "$PASSED" "$FAILED" "$OUT"
ls -1 "$OUT"/*/*.png 2>/dev/null | sed 's/^/  frame  /'

# EXIT 2 WHEN THE GUARD ITSELF COULD NOT RUN, so a machine with no rung is never read as a
# product with a broken launch. Both are red; they are not the same red.
if [[ "$GUARD_RC" -eq 2 ]]; then exit 2; fi
if [[ "$FAILED" -ne 0 ]]; then exit 1; fi
exit 0