#!/usr/bin/env bash
# test-console-daemon-lifecycle — E23.1: the console's daemon lifecycle, claimed by the page
# and SETTLED BY THE WORLD.
#
# THE GUARD IS `iahp-desktop/console/tests/daemon-lifecycle.mjs`. It drives the six steps by clicking — Setup
# → the `managed` textarea → save and rescan; reload the recipe on disk; the entry-point URL;
# restart; stop; follow the link — and settles every claim against the PROCESS TABLE, the
# SOCKET TABLE or the DAEMON'S OWN HTTP BODY. The page's own word is printed as supporting
# signal and never decides a step.
#
# WHY THIS FILE EXISTS AT ALL, since `_shared/console-e1516.sh` drove these same six steps on
# 2026-10-17. It passed, and three real defects were live underneath it: the `watch` poller was
# blind to a project added after startup, a removed daemon kept its port reserved for ever, and
# the "open in browser" link was never once followed. All three are fixed (`f147a6a`) and none of
# the assertions that would have caught them existed. Worse, that harness is NOT discovered by
# `run-suites.sh` — `git ls-files -- '*test*.sh'` does not match `console-e1516.sh`, so it ran on
# no commit at all. THIS FILE MATCHES THE GLOB, so once it is tracked it runs with the rest and
# no change to the runner was needed. A guard that runs when somebody remembers it is a guard
# that runs when somebody remembers it.
#
# `console-e1516.sh` was RETIRED on 2026-10-17, and not before its coverage had moved: its 14
# checks mapped onto 10 of the assertions below, and the four that did not — a never-started
# daemon shows no port, the recipe outlives the process, the port assignment survives a stop,
# and an unparseable recipe says why it does not register — were ported in first, each with an
# instrument named beside it. They are marked in the driver with the claim they came from. The
# reason to retire it rather than leave it is in the line above: it was not in the runner's
# population, so its coverage was coverage nobody was receiving.
#
# WHY THREE PASSES AND NOT ONE. A check that has never gone red cannot tell "the defect is gone"
# from "my mutation did not land", and this surface has already shipped the defect once. The
# clean pass must be green; each mutation pass must be RED, and on the assertion named beside it.
# **A mutation that cannot be APPLIED exits 2 and fails this suite**: a red-proof that quietly
# proves nothing is worse than none.
#
# HOW THE SERVER IS BROKEN WITHOUT TOUCHING THE WORKING TREE. `iahp_server.py:44` does
# `sys.path.insert(0, str(Path(__file__).resolve().parent))`, so the server resolves
# `server_daemons` and `server_routes/` from ITS OWN DIRECTORY. So each mutation pass copies
# `_shared/` into a scratch directory, mutates ONE line in the COPY, and starts the server FROM
# THE COPY with `IAHP_SERVER_REPO` pointing at the fixture repo. `IAHP_SERVER_ROUTES` is left
# unset on purpose: its default is `Path(__file__).parent / "server_routes"`, which is the
# copy's own — the same tree `sys.path` already resolved. The working tree is never edited.
#
# AND THE COPY GETS ITS OWN `.agents.json`, one level above it, for a reason that is not
# decoration: the copied `iahp-server.sh` runs `harness_reserved_check` against the parent of
# its own directory, so a copy parked somewhere with no `.agents.json` there would refuse to
# start for want of a declaration — and "the server would not start" is not a red-proof.
#
# WHAT THE TWO MUTATIONS ARE, and what staying green would MEAN:
#   restart-no-replace — the restart verb stops calling `stop` first, so a restart leaves the old
#     process running and `start` then refuses it as already-running. The old one survives and no
#     new process is ever created. Green afterwards would mean the suite cannot see a restart
#     that did not restart.
#   stop-keeps-port — the SIGTERM to the daemon's process group is removed, so a stop records
#     "stopped" in the row and leaves the process holding its port. The page will say stopped; the
#     world will not agree. Green afterwards would mean the suite asked the claimant.
#
# THE OPERATOR'S OWN SERVER IS FINGERPRINTED BEFORE ANYTHING AND CHECKED AFTERWARDS. 4247 is in
# `harness.reservedPorts` and is the one port no fixture may bind; its `/health` pid and
# `started_at` are read once up front and again at the end, and a difference fails this suite.
#
# EVIDENCE LANDS IN THE REPO, in `docs/captures/`, and it is CHECKED rather than believed.
# This wrapper defaulted its captures into a `fixture_mktemp`, which resolves under `$TMPDIR`
# and outside every checkout — so the frames and the transcript were gone the moment the seat
# was reaped and no judge could reach them. That is worth naming because
# `test-console-project-picker.sh` cites THIS FILE as the model it was written from, so the
# model was mktemp-defaulted: its readers inherited the shape without inheriting a reason to
# check it. `docs/internal/` is gitignored in this repo (`.gitignore:21`), so an intent to keep
# durable evidence anywhere git ignores fails silently too. Hence the default below, read off
# the siblings (`e241-picker`, `e242-marker`, `e243-marker-asks`, `e251-launch`, `e252-forget`,
# `e253-request`) rather than invented, and hence the `git check-ignore` below: it asks git
# about the evidence DIRECTORY and about every pass's transcript BY NAME, because a global
# `~/.gitignore` `*.log` rule drops the one file a judge reads while carrying the frames beside
# it — measured on this machine, `/Users/user/.gitignore:10:*.log` is the rule. `check-ignore`
# answers for paths that do not exist yet, which is exactly the state the check runs in, and
# every one of those checks runs BEFORE the first `mkdir`, so a refusal leaves nothing behind.
# THE FIXTURE STAYS IN `$TMPDIR` (`ROOT` below) — it is a scratch root the trap deletes and no
# judge reads. Only the evidence moved, and it moved because the evidence is what outlives the
# seat.
#
# EXIT 2 IS "THE GUARD COULD NOT RUN" — no driver, a stale `iahp-desktop/console/dist`, an absent rung, an
# ignored evidence path, or a mutation that would not apply. Every other red is exit 1, and the
# line says which of the two it was, because a machine with no rung is not a product with a
# broken lifecycle.
#
# usage: iahp-desktop/tests/test-console-daemon-lifecycle.sh [out-dir]
# exit:  0 every assertion held and both mutations went red on the assertion each names
#        1 an assertion failed, or a mutation stayed green
#        2 the guard could not run (no driver, stale bundle, absent rung, ignored evidence
#          path, mutation would not apply)
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
DRIVER="$REPO/iahp-desktop/console/tests/daemon-lifecycle.mjs"
PY="${PYTHON_UNDER_TEST:-python3}"
# FROM THE CHECKOUT ROOT. `run-suites.sh` already cds here for exactly this class of reason, and a
# suite invoked from anywhere must not depend on where the caller happened to be.
cd "$REPO" || exit 2

PASSED=0
FAILED=0
GUARD_RC=0
RUN_RC=0
RUN_TALLY=""
PORT_LEAK=""
MARKER="e231-dmn-marker-$$"
DAEMON_ID='e231-daemon'
PROJECT_NAME='e231-fixture-project'
# THE BAD RECIPE. Its name and id are declared here rather than inside `build_fixture` so a
# reader of the driver's assertions can match `daemon-lifecycle.mjs`'s
# `invalid/server-names-why` back to the file that produced the row.
INVALID_NAME='e231-invalid-recipe'
INVALID_ID='no-command-here'
ROOT=""
STARTED_SHARED=""
STARTED_PORT=""
STARTED_ROOT=""
PASS_N=0

ok()  { PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"; }
bad() { FAILED=$((FAILED+1)); printf '  FAIL  %s — %s\n' "$1" "$2"; }
die2() { printf 'test-console-daemon-lifecycle: %s\n' "$1" >&2; exit 2; }

# shellcheck source=/dev/null
[ -r "$HERE/fixture-root.sh" ] && . "$HERE/fixture-root.sh"
# shellcheck source=/dev/null
[ -r "$HERE/harness-rung.sh" ] && . "$HERE/harness-rung.sh"

[[ -f "$DRIVER" ]] || die2 "no guard at $DRIVER"

# THE THREE PASSES, DECLARED HERE AND NOT BESIDE THE LOOP. `mutation:assertion` — the assertion
# the mutation is REQUIRED to turn red, and empty for the clean pass. More than one assertion may
# go red: `stop-keeps-port` is ONE defect with THREE world symptoms (the process, the socket, the
# refused connection), and a ratchet demanding exactly one would be demanding that a defect have
# exactly one symptom, which is its own small lie about how defects arrive. It is quoted here
# rather than down at the loop because the evidence check below WALKS THIS SAME LIST to ask git
# about each pass's transcript — one source for both, so a pass added later cannot skip the
# check without being seen to skip it here first.
PASSES=(
  'clean:'
  'restart-no-replace:restart/new-process'
  'stop-keeps-port:stop/port-free-in-the-socket-table'
)

OUT="${1:-}"
if [[ -z "$OUT" ]]; then
  # THE SAME SHAPE AS THE SIBLINGS, READ OFF THEM RATHER THAN INVENTED: `docs/captures/`, this
  # part's own id, and a second-resolution stamp — so `e231-lifecycle`.
  OUT="$REPO/docs/captures/e231-lifecycle-$(date +%Y%m%dT%H%M%S)"
  printf 'test-console-daemon-lifecycle: evidence in %s\n' "$OUT"
fi
# THE EVIDENCE PATH IS CHECKED, NOT ASSUMED, AND EVERY TRANSCRIPT IS CHECKED BY NAME. A directory
# git ignores and a filename a global `~/.gitignore` `*.log` rule drops are the same failure
# twice — the run looks fine and a judge gets half a record — so the driver transcript is
# `driver.txt`, and this asks git about the directory and then about each pass's transcript. All
# of it runs BEFORE the first `mkdir`, so a refusal creates nothing at all rather than leaving
# the empty shell of an evidence set behind.
if git -C "$REPO" check-ignore -q "$OUT" 2>/dev/null; then
  die2 "$OUT is gitignored — a judge cannot read a directory the next checkout deletes. Pass a path under docs/captures/, or negate it in .gitignore."
fi
for entry in "${PASSES[@]}"; do
  transcript="$OUT/${entry%%:*}/driver.txt"
  if git -C "$REPO" check-ignore -q "$transcript" 2>/dev/null; then
    die2 "$transcript is gitignored — the transcript is the one file a judge reads."
  fi
done
mkdir -p "$OUT" || exit 2

# THE BUNDLE IS THE PAGE UNDER TEST. Driving last build's code is how ten harnesses in this repo
# reported green on a change that was never loaded; this refuses rather than warns. It also
# refuses a non-empty capture directory, so a judge never scores one run's frames beside
# another's.
bash "$HERE/../console/drivers/console-dist-current.sh" "$REPO" test-console-daemon-lifecycle "$OUT" || exit 2

# THE RUNG IS PROBED BEFORE THE FIXTURE IS BUILT, so an absent engine costs a second and not a
# minute. Exit 3 from `probe()` means "this machine has no console-l0": an absent instrument, not
# a failed check — and still a red suite here, because a gate that did not run is the one thing
# `run-suites.sh` exists to prevent.
if ! node --input-type=module -e "
import { probe } from '$HERE/harness-rung.mjs'
probe('console-l0')
" 2>"$OUT/rung.txt"; then
  sed 's/^/  rung: /' "$OUT/rung.txt" >&2
  die2 "the console-l0 pixel rung is unavailable — $(head -1 "$OUT/rung.txt")"
fi

ROOT="$(fixture_mktemp console-daemon-lifecycle-work "test-console-daemon-lifecycle-work")" || exit 2

# --- cleanup: the same work in the trap and at the end of each pass -----------
# A suite that leaves a daemon running is a worse defect than the one it guards, so the kill is
# reported rather than silent, and it targets THIS run's daemon and nothing else: the marker is
# in the daemon's own argv and is unique per run.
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
# Read with an `X-Iahp-Source: harness` header so the server's usage gate records a harness
# rather than an unlabelled caller, and read with no body-changing verb: this is a witness, not
# an action. `none` is a legitimate answer — an operator with no server running must not be
# failed by this suite, but then this suite must not be the thing that started one.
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
printf 'test-console-daemon-lifecycle: the operator'"'"'s server on 4247 reads %s (pid:started_at)\n' "$OPERATOR_BEFORE"

# --- the fixture ----------------------------------------------------------------
# TWO REPOS, NOT ONE, and that is the whole shape of the fixture rather than an arrangement of
# directories. `iahp-desktop/server/server_daemons.py § discover` finds recipes two ways — a `daemon.json`
# beside a `SKILL.md` in the server's OWN repo (`skill:<name>`): `skills/<name>/SKILL.md`
# when that tree holds any, otherwise `<name>/SKILL.md` one level down. And a `daemon.json` at the
# ROOT of a directory named in `server.managed` (`project:<name>`). The first version of this
# fixture built the project INSIDE the server repo, so `discover` registered it as a skill on the
# very first read: `register/nothing-before` failed in all three passes, and step 1 — the whole
# point of which is that an operator REGISTERS the project through Setup — measured a recipe that
# was never registered. A fixture that made the assertion vacuous by construction is worse than no
# fixture, so the project is a SIBLING repo and the only route to it is `server.managed`.
#
# The server repo is a real git repository because `iahp-server.sh` takes its runtime directory
# from `git rev-parse --git-common-dir`, which is also what keeps this suite's daemon records,
# logs and pidfile inside the fixture and nowhere near the operator's instance.
build_fixture() {  # build_fixture <fixroot> <project> <port> -> 0, or non-zero naming the refusal
  local fixroot="$1" project="$2" port="$3"
  mkdir -p "$fixroot" "$project" || return 2
  git init -q -b main "$fixroot" || return 2
  git -C "$fixroot" config user.email t@t
  git -C "$fixroot" config user.name t
  git init -q -b main "$project" || return 2
  git -C "$project" config user.email t@t
  git -C "$project" config user.name t
  printf '# fixture server repo\n' > "$fixroot/README.md"
  printf '# e231 fixture project\n' > "$project/README.md"
  # THE HARNESS BLOCK IS COPIED FROM THE REAL REPO, never retyped, for two reasons. The server
  # allocates every daemon port from `harness.agentPortRange` (`iahp-desktop/server/server_daemons.py`
  # § port_plan) and REFUSES to guess when none is declared, so the fixture repo must declare
  # one; and copying keeps the declared range and the real one the same fact instead of two.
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
  # A watch path that exists and is never touched. `watch` must NOT name `daemon.json`: step 2
  # edits that file on disk precisely to prove the server re-read the recipe WITHOUT replacing
  # the process, and a watcher that restarted the daemon would destroy the difference being
  # measured.
  printf 'untouched by every pass; the watcher only stats it\n' > "$project/payload.txt"
  "$PY" - "$project/daemon.json" "$MARKER" <<'PY' || return 2
import json, sys
out, marker = sys.argv[1:3]
json.dump({"daemons": [{
    "id": "e231-daemon",
    "command": [sys.executable, "-u", "echo_server.py",
                "--marker", marker, "--gen", "1", "--port", "{port}"],
    "cwd": ".", "watch": ["payload.txt"],
}]}, open(out, "w"), indent=1)
PY
  cat > "$project/echo_server.py" <<'PY'
#!/usr/bin/env python3
"""The fixture daemon: a REAL HTTP server that answers with its own pid, its own argv and its
own port. "The daemon is on that port" is only checkable by something the daemon says about
itself, and its argv is the only place the generation marker survives a recipe edit — which is
what makes step 2's difference (the server's recipe is new, the process's own word is old)
observable from outside the page."""
import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def arg(flag, default=None):
    return sys.argv[sys.argv.index(flag) + 1] if flag in sys.argv else default


class Answer(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.0'

    def do_GET(self):
        body = json.dumps({
            'service': 'e231-fixture-daemon',
            'generation': arg('--gen'),
            'pid': os.getpid(),
            'argv': sys.argv,
            'port': int(arg('--port', '0')),
            'bound_port': self.server.server_address[1],
            'path': self.path,
        }, indent=1).encode()
        self.send_response(200)
        self.send_header('content-type', 'application/json')
        self.send_header('content-length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):
        pass


if __name__ == '__main__':
    ThreadingHTTPServer(('127.0.0.1', int(arg('--port', '0'))), Answer).serve_forever()
PY
  git -C "$project" add -A >/dev/null 2>&1
  git -C "$project" commit -qm "e231 fixture project: a daemon.json whose command runs a real HTTP server" || return 2
  # A RECIPE THAT DOES NOT PARSE, in the SERVER repo and as a SKILL, and the route is chosen for
  # the reason `build_fixture`'s own header gives: `discover` finds recipes two ways, and the
  # managed-project route would mean typing a second path into the same textarea step 1 fills —
  # which would make `register/config-gained-exactly-one` false by construction, since it
  # requires EXACTLY one entry to be gained. The skill route needs nothing from the operator, so
  # the registration claim keeps measuring what it was written to measure and the refusal is
  # still discovered by the same read every other row is.
  #
  # NO `command` KEY AT ALL: `_read_recipe_file` refuses that entry and REPORTS it as
  # `{"id": ..., "invalid": "`command` must be a non-empty list of strings"}` — which is the
  # sentence the operator is owed. An id is kept so the row has a name to be listed under, and
  # so the refusal is about the command rather than about the file being unreadable.
  mkdir -p "$fixroot/$INVALID_NAME" || return 2
  printf -- '---\nname: %s\n---\n' "$INVALID_NAME" > "$fixroot/$INVALID_NAME/SKILL.md"
  printf '{"daemons":[{"id":"%s"}]}\n' "$INVALID_ID" > "$fixroot/$INVALID_NAME/daemon.json"
  git -C "$fixroot" add -A >/dev/null 2>&1
  git -C "$fixroot" commit -qm "e231 fixture: and a skill whose daemon.json cannot register, so the refusal has something to refuse" || return 2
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
    # The restart verb without its stop. `start` then sees a live pid and refuses it, so the old
    # process survives and no new process is created — the restart that did not restart.
    'restart-no-replace': (
        'server_routes/daemons.py',
        "        server_daemons.stop(req.runtime_dir, req.server_repo_root, key, projects)\n"
        "        return server_daemons.start(req.runtime_dir, req.server_repo_root, key,\n",
        "        return server_daemons.start(req.runtime_dir, req.server_repo_root, key,\n",
    ),
    # The stop that stops signalling. The record says stopped; the process keeps the port.
    'stop-keeps-port': (
        'server_daemons.py',
        "            os.killpg(os.getpgid(pid), signal.SIGTERM)\n"
        "            stopped = True\n",
        "            pass  # MUTANT: the SIGTERM is gone, so a stop writes 'stopped' into the\n"
        "            # record and leaves the process holding its port. This is the defect.\n"
        "            stopped = True\n",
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
# A pass gets its OWN fixture repo, its OWN server port and its OWN capture directory, so no pass
# can inherit a daemon record, a reserved port or a set of frames from the pass before it.
run_pass() {  # run_pass <label> <shared> <mutate> -> the driver's own exit code
  local label="$1" shared="$2" mutate="${3:-}"
  local port fixroot project out rc i ready=0 freed
  PASS_N=$((PASS_N+1))
  # THE PORT IS DECLARED, NOT GUESSED: `harness.agentPortRange` in `.agents.json`, proved free
  # before it is returned, and never one of `harness.reservedPorts` — where the operator's own
  # server lives. 4247 is never bound by anything here.
  port="$(harness_port $(( $$ + PASS_N )))" || { printf '  FAIL  %s — no free port in the declared range\n' "$label"; return 2; }
  # TWO SIBLING DIRECTORIES, never one containing the other. See `build_fixture`'s comment: a
  # project inside the server repo is discovered as a SKILL, and step 1 would be measuring a
  # recipe that was registered before the operator registered anything.
  fixroot="$ROOT/$label/server-repo"
  project="$ROOT/$label/$PROJECT_NAME"
  out="$OUT/$label"
  mkdir -p "$out" || return 2
  if ! build_fixture "$fixroot" "$project" "$port"; then
    printf '  FAIL  %s — the fixture would not build under %s\n' "$label" "$ROOT/$label"
    return 2
  fi
  # THE SERVER RUNS FROM `$shared`, so `iahp_server.py`'s own `sys.path.insert` (line 44) makes it
  # import the MUTATED `server_daemons.py` and the MUTATED `server_routes/`. `IAHP_SERVER_REPO`
  # is the fixture repo — that is where the registry, the config and the runtime directory live —
  # and `IAHP_CONSOLE_DIR` is the REAL console, because the page is the shipped page and only the
  # registry and the config are the fixture's.
  if ! IAHP_SERVER_REPO="$fixroot" IAHP_SERVER_PORT="$port" IAHP_CONSOLE_DIR="$REPO/iahp-desktop/console" \
       "$shared/iahp-server.sh" start >"$out/server-start.txt" 2>&1; then
    printf '  FAIL  %s — the server did not start on %s; see %s\n' "$label" "$port" "$out/server-start.txt"
    return 2
  fi
  STARTED_SHARED="$shared"; STARTED_PORT="$port"; STARTED_ROOT="$fixroot"
  # WAIT FOR THE PAGE, NOT FOR THE SOCKET. `/health` answers the moment the process binds and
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
  # THE SERVER REPO IS PASSED EXPLICITLY rather than inferred. The driver has to read the config
  # file a hand-written entry lands in, and that file is the SERVER repo's `.agents.local.json`
  # — deriving it from where the project happened to sit was what made the first version of this
  # poll a file the server never writes.
  if [[ -n "$mutate" ]]; then
    node "$DRIVER" "http://127.0.0.1:$port" "$out" "$project" "$DAEMON_ID" "$fixroot" \
      "--mutate=$mutate" >"$out/driver.txt" 2>&1
  else
    node "$DRIVER" "http://127.0.0.1:$port" "$out" "$project" "$DAEMON_ID" "$fixroot" \
      >"$out/driver.txt" 2>&1
  fi
  rc=$?
  sed 's/^/    /' "$out/driver.txt"
  RUN_TALLY="$(grep -oE '[0-9]+ passed, [0-9]+ failed' "$out/driver.txt" | tail -1)"
  # THE PASS'S OWN TEARDOWN, ALWAYS: the server stopped, this run's daemon process looked for by
  # its marker, the port proved free, the fixture repo deleted. The next pass and the next run
  # both start from nothing.
  stop_started
  kill_marker_procs
  # "FREE" HERE MEANS "NOTHING IS LISTENING", and that is the same question the driver asks of
  # the socket table — not "can a socket be bound". A bind() test without SO_REUSEADDR fails on
  # a port whose closed connections are still in TIME_WAIT, which every pass that drove a
  # browser through this server leaves behind; the first version of this check reported all three
  # fixture ports "still held" on a fully successful run, which is a false alarm in the one place
  # a reader most needs it to be true. The socket table is the honest instrument, and it is the
  # one this suite already trusts.
  freed="$("/usr/sbin/lsof" -nP -iTCP:"$port" -sTCP:LISTEN 2>/dev/null | head -2 || true)"
  if [[ -z "$freed" ]]; then freed=free; else freed="still held by ${freed//$'\n'/ }"; fi
  if [[ "$freed" != "free" ]]; then
    printf '  cleanup: fixture port %s is %s after the pass\n' "$port" "$freed"
    PORT_LEAK="$port ($freed)"
  fi
  # BOTH repos go, and with them the config file that held the registration and the runtime
  # directory that held the daemon record. A pass that leaves either behind hands the next pass a
  # registration it did not make.
  rm -rf "$fixroot" "$project"
  return "$rc"
}

# --- the three passes --------------------------------------------------------------
# The pass list is declared near the top, beside the evidence check that walks it; this loop
# reads it from there.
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
print(" ".join(a["id"] for a in d.get("results", []) if not a["ok"]))
' "$out/daemon-lifecycle.json" 2>/dev/null)"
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
# were. This is the reading that says `docs/captures/` is a path this repo carries — from this
# run, not from the fact that it sounds like one. `check-ignore` above refuses the two obvious
# failures; this catches the one that is not obvious, which is a file git would leave behind.
# THE COUNT IS `wc -l` OVER THE WHOLE `--porcelain` LIST, never `head -20`: a sibling wrapper
# printed "20" where 22 files existed, and a block whose whole job is to prove provability may
# not undercount. The first three are printed so a reader can see what is being counted, and the
# number above them is the whole of it.
UNTRACKED="$(git -C "$REPO" status --porcelain --untracked-files=all -- "$OUT")"
if [[ -n "$UNTRACKED" ]]; then
  ok "the evidence is committable — git would carry $(printf '%s\n' "$UNTRACKED" | wc -l | tr -d ' ') file(s) under $OUT"
  printf '%s\n' "$UNTRACKED" | head -3 | sed 's/^/    /'
else
  bad "the evidence is committable" "git would carry nothing from $OUT — the run produced no record"
fi

printf '\n%d passed, %d failed — captures for a perceptual judge in %s\n' "$PASSED" "$FAILED" "$OUT"
ls -1 "$OUT"/*/*.png 2>/dev/null | sed 's/^/  frame  /'

# EXIT 2 WHEN THE GUARD ITSELF COULD NOT RUN, so a machine with no rung is never read as a
# product with a broken lifecycle. Both are red; they are not the same red.
if [[ "$GUARD_RC" -eq 2 ]]; then exit 2; fi
if [[ "$FAILED" -ne 0 ]]; then exit 1; fi
exit 0