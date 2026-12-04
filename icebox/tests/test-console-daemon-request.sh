#!/usr/bin/env bash
# test-console-daemon-request — E25.3: an agent asks iahp to act on a daemon, with nothing but
# its own working directory, and the server decides which asks it honours and what it did.
#
# THE GUARD IS `iahp-desktop/console/tests/daemon-request.mjs`. Every claim about the world is settled by an
# instrument OUTSIDE the console: the REQUEST FILE read cold off disk including the receipt the
# server wrote into it, the PROCESS TABLE (`ps -p`), the SOCKET TABLE (`lsof -sTCP:LISTEN`),
# the daemon's OWN HTTP body, the server's OWN `GET /daemons`, its state file read cold by a
# second process, and `git status` in the fixture repository. The page's own word is printed as
# supporting signal and settles nothing; every assertion carries a `settledBy`.
#
# WHY A NEW WRAPPER AND NOT A SECTION OF `test-console-daemon-forget.sh`. That guard measures
# the OPERATOR's four verbs, all of them reached by a click. This one has an agent in the flow
# and no click at all: the agent's half of every step is `python3 _shared/project_asks.py ask`,
# which is handed a directory and nothing else. The assertion that settles the whole mechanism
# — *the agent named no address, no key and no route* — is a claim about a file that guard
# could not state without an agent in the picture, and the red-proofs are about a server-side
# allowlist and a receipt, neither of which exists yet in that domain.
#
# WHY FOUR PASSES AND NOT ONE. A check that has never gone red cannot tell "the defect is gone"
# from "my mutation did not land". The clean pass must be green; each mutation pass must be RED,
# and on the assertion named beside it. **A mutation that cannot be APPLIED exits 2 and fails
# this suite**: a red-proof that quietly proves nothing is worse than none.
#
# WHAT THE THREE MUTATIONS ARE, and what staying green would MEAN:
#   agent-forgets — `AGENT_VERBS` is widened to carry `forget` as well. The ask is made at the
#     one moment nothing else would refuse it: the recipe is deleted and the process stopped, so
#     forget would succeed and give the port back. Green afterwards would mean the refusal the
#     operator depends on is not the server's to make.
#   refire-every-tick — the settle pass stops skipping a request that already carries a receipt,
#     which is the whole of the re-fire prevention. Green afterwards would mean a request file
#     re-acts on every poll, and this suite cannot see a daemon that restarts for ever.
#   trusts-the-file-project — the daemon key is taken from the `project` field INSIDE the request
#     instead of the directory the file was found in. Green afterwards would mean an agent in one
#     repository can name a daemon in another, which is the property that makes the mechanism
#     safe to hand to every agent in a registered project.
#
# HOW THE SERVER IS BROKEN WITHOUT TOUCHING THE WORKING TREE. `iahp_server.py` does
# `sys.path.insert(0, <its own directory>)`, so the server resolves `server_daemons` from ITS
# OWN DIRECTORY. Each mutation pass copies `_shared/` into a scratch directory, mutates ONE
# line in the COPY, and starts the server FROM THE COPY with `IAHP_SERVER_REPO` pointing at the
# fixture repo. The copy gets its own `.agents.json` one level above it, because the copied
# `iahp-server.sh` runs `harness_reserved_check` against the parent of its own directory.
#
# THE CLEAN PASS DRIVES THE PAGE and keeps the frames a perceptual judge reads. THE MUTATION
# PASSES DO NOT (`--no-page`), and say so in their own tally (`N skipped`): every red-proof here
# is settled outside the page, so a browser would be three launches buying nothing three times.
# What a mutation pass therefore does NOT check is stated rather than assumed — the rendering
# claims, which the clean pass settles live.
#
# THE OPERATOR'S OWN SERVER IS FINGERPRINTED BEFORE ANYTHING AND CHECKED AFTERWARDS. 4247 is in
# `harness.reservedPorts` and is the one port no fixture may bind.
#
# AND THE TRANSCRIPT IS NAMED `.txt`, NOT `.log`, because a GLOBAL `~/.gitignore` carries
# `*.log` on this machine: the one file a judge reads — the driver's own pass/fail lines — was
# silently dropped from a commit while the JSON beside it was carried.
#
# EVIDENCE LANDS IN THE REPO, in `docs/captures/`, and it is CHECKED rather than believed:
# `git check-ignore` below is the instrument; "it sounds like a tracked path" is not. The run
# also PROVES it, at the end, by asking git what would be added.
#
# EXIT 2 IS "THE GUARD COULD NOT RUN" — no driver, a stale `iahp-desktop/console/dist`, an absent rung, an
# ignored evidence path, or a mutation that would not apply. Every other red is exit 1.
#
# usage: iahp-desktop/tests/test-console-daemon-request.sh [out-dir] [--no-page]
#        --no-page runs the clean pass on the server-http rung too. The mutation
#        passes already skip the page; this flag is how the world assertions are
#        gathered without a browser.
# exit:  0 every assertion held and all three mutations went red on the assertion each names
#        1 an assertion failed, or a mutation stayed green
#        2 the guard could not run (no driver, stale bundle, absent rung, ignored evidence
#          path, mutation would not apply)
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
DRIVER="$REPO/iahp-desktop/console/tests/daemon-request.mjs"
PY="${PYTHON_UNDER_TEST:-python3}"
cd "$REPO" || exit 2

PASSED=0
FAILED=0
GUARD_RC=0
t_pass=0
t_fix=0
RUN_TALLY=""
PORT_LEAK=""
MARKER="e253-marker-$$"
FIRST_ID='e253-web'
SECOND_ID='e253-api'
PROJECT_NAME='e253-agent-project'
SECOND_NAME='e253-other-project'
ROOT=""
STARTED_SHARED=""
STARTED_PORT=""
STARTED_ROOT=""
PASS_N=0

ok()  { PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"; }
bad() { FAILED=$((FAILED+1)); printf '  FAIL  %s — %s\n' "$1" "$2"; }
die2() { printf 'test-console-daemon-request: %s\n' "$1" >&2; exit 2; }

# shellcheck source=/dev/null
[ -r "$HERE/fixture-root.sh" ] && . "$HERE/fixture-root.sh"
# shellcheck source=/dev/null
[ -r "$HERE/harness-rung.sh" ] && . "$HERE/harness-rung.sh"

[[ -f "$DRIVER" ]] || die2 "no guard at $DRIVER"

OUT=""
NO_PAGE=0
for arg in "$@"; do
  case "$arg" in
    --no-page) NO_PAGE=1 ;;
    --*) die2 "unknown argument $arg" ;;
    *)
      if [[ -n "$OUT" ]]; then die2 "unknown argument $arg"; fi
      OUT="$arg"
      ;;
  esac
done
if [[ -z "$OUT" ]]; then
  OUT="$REPO/docs/captures/e253-request-$(date +%Y%m%dT%H%M%S)"
  printf 'test-console-daemon-request: evidence in %s\n' "$OUT"
fi
mkdir -p "$OUT" || exit 2
# THE EVIDENCE PATH IS CHECKED, NOT ASSUMED, AND THE FILENAME IS CHECKED TOO — the directory
# git ignores and the one file a global `*.log` rule would drop are the same failure twice.
if git -C "$REPO" check-ignore -q "$OUT" 2>/dev/null; then
  die2 "$OUT is gitignored — a judge cannot read a directory the next checkout deletes. Pass a path under docs/captures/, or negate it in .gitignore."
fi
if git -C "$REPO" check-ignore -q "$OUT/clean/driver.txt" 2>/dev/null; then
  die2 "$OUT/clean/driver.txt is gitignored — the transcript is the one file a judge reads."
fi

# THE BUNDLE IS THE PAGE UNDER TEST. Driving last build's code is how harnesses in this repo
# report green on a change that was never loaded; this refuses rather than warns.
bash "$HERE/../console/drivers/console-dist-current.sh" "$REPO" test-console-daemon-request "$OUT" || exit 2

# THE RUNG IS PROBED BEFORE THE FIXTURE IS BUILT, so an absent engine costs a second and not a
# minute. Exit 3 from `probe()` means "this machine has no console-l0": an absent instrument,
# not a failed check — and still a red suite here. `--no-page` does not probe it: that pass
# settles the world by HTTP, the process table and the socket table, which is server-http.
"$PY" -c 'import ast,sys; ast.parse(open(sys.argv[1]).read())' \
  "$HERE/../server/server_daemons.py" 2>"$OUT/rung.txt" || die2 "server_daemons.py does not parse"
"$PY" -c 'import ast,sys; ast.parse(open(sys.argv[1]).read())' \
  "$HERE/project_asks.py" 2>"$OUT/rung.txt" || die2 "project_asks.py does not parse"
if [[ "$NO_PAGE" -eq 1 ]]; then
  printf 'test-console-daemon-request: rung server-http (no page; process table, socket table, cold files)\n'
else
  if ! node --input-type=module -e "
import { probe } from '$HERE/harness-rung.mjs'
probe('console-l0')
" 2>"$OUT/rung.txt"; then
    sed 's/^/  rung: /' "$OUT/rung.txt" >&2
    die2 "the console-l0 pixel rung is unavailable — $(head -1 "$OUT/rung.txt")"
  fi
  printf 'test-console-daemon-request: rung console-l0 (playwright pixels) probed\n'
fi

ROOT="$(fixture_mktemp console-daemon-request-work "test-console-daemon-request-work")" || exit 2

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
printf 'test-console-daemon-request: the operator'"'"'s server on 4247 reads %s (pid:started_at)\n' "$OPERATOR_BEFORE"

# --- the fixture ----------------------------------------------------------------
# THREE SIBLING REPOS PER PASS, and every one of them is load-bearing:
#   server-repo  — a real git repository because `iahp-server.sh` takes its runtime directory
#                  from `git rev-parse --git-common-dir`, which is also what keeps this run's
#                  daemon records, logs and pidfile inside the fixture and nowhere near the
#                  operator's instance.
#   first        — THE PROJECT THE AGENT IS IN. It must be its own project: the mechanism is a
#                  file in the agent's own tree, and the cross-project claim needs a second tree
#                  to write a request into.
#   second       — the OTHER project, which exists so a request written there can name the first
#                  project's daemon. Without it the claim "an agent cannot reach outside its own
#                  project" has nothing to be tested against.
# The DECLARED projects are siblings, never inside the server repo: a project inside it is
# discovered as a SKILL, and "the operator registered this" would be false by construction.
build_fixture() {  # build_fixture <fixroot> <first> <second> <port> -> 0, or non-zero
  local fixroot="$1" first="$2" second="$3" port="$4"
  mkdir -p "$fixroot" "$first" "$second" || return 2
  # `git init` AND NOTHING ELSE. No commit, because nothing here needs one: what the fixture
  # reads off a repository is its common dir (a fresh repo has one) and its working tree.
  local d
  for d in "$fixroot" "$first" "$second"; do
    git init -q -b main "$d" || return 2
    git -C "$d" config user.email t@t
    git -C "$d" config user.name t
  done
  printf '# fixture server repo\n' > "$fixroot/README.md"
  printf '# e253 the project the agent is working in\n' > "$first/README.md"
  printf '# e253 the project that must stay out of reach\n' > "$second/README.md"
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
  cat > "$first/port_server.py" <<'PY'
#!/usr/bin/env python3
"""The fixture daemon. A REAL HTTP server that answers with its own pid, its own argv and the
port it actually BOUND.

Why the bound port and not the port it was told to use: the assertion this fixture exists for
is about which port the server ALLOCATED, and a daemon that echoed its own argument would
report the allocation rather than the outcome — so a server that allocated wrongly and a
daemon that bound wrongly would look the same from inside the process. The socket table is the
third reader and is what settles it.

Why SO_REUSEADDR, set before the bind: this flow stops a daemon and the operator starts it
again on the port it had, and without it the predecessor's TIME_WAIT would take the port away
and the run would report a product defect that is a fixture defect."""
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
            "service": "e253-fixture-daemon",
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
  cp "$first/port_server.py" "$second/port_server.py"
  # NO `watch` LIST, and that is deliberate: nothing in this run edits a watched path, and a
  # watcher running underneath the flow is a second supervisor whose restart could be read as
  # the one under test. `restart` is the only restart this suite means.
  printf 'never touched by this run\n' > "$first/payload.txt"
  printf 'never touched by this run\n' > "$second/payload.txt"
  "$PY" - "$first/daemon.json" "$FIRST_ID" "$first" "$MARKER" <<'PY' || return 2
import json, os, sys
out, daemon_id, directory, marker = sys.argv[1:5]
json.dump({"daemons": [{
    "id": daemon_id,
    "command": [sys.executable, "-u", "port_server.py", "--daemon-id", daemon_id,
                "--marker", marker, "--port", "{port}"],
    "cwd": ".",
}]}, open(out, "w"), indent=1)
PY
  "$PY" - "$second/daemon.json" "$SECOND_ID" "$second" "$MARKER" <<'PY' || return 2
import json, os, sys
out, daemon_id, directory, marker = sys.argv[1:5]
json.dump({"daemons": [{
    "id": daemon_id,
    "command": [sys.executable, "-u", "port_server.py", "--daemon-id", daemon_id,
                "--marker", marker, "--port", "{port}"],
    "cwd": ".",
}]}, open(out, "w"), indent=1)
PY
  # The interpreter is `sys.executable` — the one THIS run measured — patched in the same pass
  # for both recipes, because a fixture that launched whatever `python3` resolves to on the
  # spawner's PATH reports a missing interpreter as a broken daemon.
  "$PY" - "$first/daemon.json" "$second/daemon.json" <<'PY' || return 2
import json, sys
for path in sys.argv[1:]:
    doc = json.load(open(path))
    for d in doc["daemons"]:
        d["command"][0] = sys.executable
    json.dump(doc, open(path, "w"), indent=1)
PY
  # THE PROJECTS ARE COMMITTED, AND THAT IS NOT TIDINESS — IT IS THE BASELINE. This run asserts
  # that `git status` in a project is EMPTY after an agent has written requests into it, and an
  # uncommitted fixture answers that question with its own files before the product gets a say.
  for d in "$first" "$second"; do
    git -C "$d" add -A >/dev/null 2>&1 || return 2
    git -C "$d" commit -qm "fixture" >/dev/null 2>&1 || return 2
  done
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
    # THE POLICY, WIDENED. `AGENT_VERBS` is the one thing that stops an agent from asking for a
    # verb whose effect is not confined to the daemon it named, so the mutation widens it by
    # one word and the ask is made where nothing else would refuse it: the recipe is deleted and
    # the process stopped, so forget would succeed and give the port back to the next daemon.
    'agent-forgets': (
        'server_daemons.py',
        'AGENT_VERBS = ("restart", "stop")',
        'AGENT_VERBS = ("restart", "stop", "forget")  # MUTANT: an agent may ask to forget',
    ),
    # THE RECEIPT STOPPED BEING THE STATE. `settled` appearing in the file is the whole of the
    # re-fire prevention; drop the filter and every tick acts on every request again, which is a
    # daemon that restarts for ever. Green afterwards would mean this suite cannot see the loop.
    'refire-every-tick': (
        'server_daemons.py',
        'pending = [r for r in read_requests(project_paths) if not r["settled"]]',
        'pending = list(read_requests(project_paths))  # MUTANT: a receipt no longer stops a re-fire',
    ),
    # THE REQUEST FILE IS BELIEVED ABOUT WHERE IT IS. The key is derived from the directory the
    # file was FOUND in, which is what makes an agent's reach its own project structurally;
    # take it from the `project` field the agent wrote instead and a request in one repository
    # names a daemon in another.
    'trusts-the-file-project': (
        'server_daemons.py',
        '            out.append(request_row(project, path, doc, invalid))',
        '            # MUTANT: believe the file about its own project.\n'
        '            out.append(request_row(str((doc or {}).get("project") or project),\n'
        '                                    path, doc, invalid))',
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
  local port fixroot first second out rc i ready=0 freed
  PASS_N=$((PASS_N+1))
  # THE PORT IS DECLARED, NOT GUESSED: `harness.agentPortRange` in `.agents.json`, proved free
  # before it is returned, and never one of `harness.reservedPorts` — where the operator's own
  # server lives. 4247 is never bound by anything here.
  port="$(harness_port $(( $$ + PASS_N + 9400 )))" || { printf '  FAIL  %s — no free port in the declared range\n' "$label"; return 2; }
  fixroot="$ROOT/$label/server-repo"
  first="$ROOT/$label/$PROJECT_NAME"
  second="$ROOT/$label/$SECOND_NAME"
  out="$OUT/$label"
  mkdir -p "$out" || return 2
  t_fix=$SECONDS
  if ! build_fixture "$fixroot" "$first" "$second" "$port"; then
    printf '  FAIL  %s — the fixture would not build under %s\n' "$label" "$ROOT/$label"
    return 2
  fi
  printf '   fixture %ss, server starting…\n' "$((SECONDS - t_fix))"
  # THE SERVER RUNS FROM `$shared`, so `iahp_server.py`'s own `sys.path.insert` makes it
  # import the MUTATED `server_daemons.py` and the MUTATED `server_routes/`. `IAHP_SERVER_REPO`
  # is the fixture repo — that is where the registry, the config and the runtime directory live
  # — and `IAHP_CONSOLE_DIR` is the REAL console, because the page is the shipped page and only
  # the registry and the config are the fixture's.
  if ! IAHP_SERVER_REPO="$fixroot" IAHP_SERVER_PORT="$port" IAHP_CONSOLE_DIR="$REPO/iahp-desktop/console" \
       "$shared/iahp-server.sh" start >"$out/server-start.txt" 2>&1; then
    printf '  FAIL  %s — the server did not start on %s; see %s\n' "$label" "$port" "$out/server-start.txt"
    return 2
  fi
  STARTED_SHARED="$shared"; STARTED_PORT="$port"; STARTED_ROOT="$fixroot"
  # WAIT FOR THE SERVER, AND FOR THE PAGE ONLY WHEN A PASS WILL DRIVE ONE. The bundle it serves
  # arrives after the socket, so a page pass must wait for the page; a `--no-page` pass must not,
  # or three mutation passes each buy a page they will never open.
  if [[ -z "$mutate" && "$NO_PAGE" -eq 0 ]]; then
    for i in $(seq 1 150); do
      if curl -sf "http://127.0.0.1:$port/" 2>/dev/null | grep -q '<script'; then ready=1; break; fi
      sleep 0.2
    done
    if [[ "$ready" != 1 ]]; then
      printf '  FAIL  %s — the server bound %s but never served a page\n' "$label" "$port"
      return 2
    fi
  else
    for i in $(seq 1 150); do
      if curl -sf -m 2 "http://127.0.0.1:$port/health" >/dev/null 2>&1; then ready=1; break; fi
      sleep 0.2
    done
    if [[ "$ready" != 1 ]]; then
      printf '  FAIL  %s — the server never answered /health on %s\n' "$label" "$port"
      return 2
    fi
  fi
  printf '   server ready %ss\n' "$((SECONDS - t_fix))"
  local extra=()
  [[ -n "$mutate" ]] && extra+=("--mutate=$mutate")
  if [[ -n "$mutate" || "$NO_PAGE" -eq 1 ]]; then extra+=("--no-page"); fi
  # `PYTHON_UNDER_TEST` is PASSED ON, never inherited by accident: the driver runs the agent's
  # tool, and a tool measured with a different interpreter than the one the wrapper is testing
  # is a fixture reporting somebody else's python as a broken product.
  PYTHON_UNDER_TEST="$PY" node "$DRIVER" "http://127.0.0.1:$port" "$out" "$first" "$second" \
    "$fixroot" ${extra[@]+"${extra[@]}"} >"$out/driver.txt" 2>&1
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
  rm -rf "$fixroot" "$first" "$second"
  return "$rc"
}

# --- the four passes --------------------------------------------------------------
# `mutation:assertion` — the assertion the mutation is REQUIRED to turn red. More than one may
# go red: one defect often has more than one symptom, and a ratchet demanding exactly one would
# be demanding that a defect have exactly one symptom. `trusts-the-file-project` is the
# exception. Its red is B's request acting on A's daemon, and any other red means this guard
# still cannot see that act on its own.
PASSES=(
  'clean:'
  'agent-forgets:verbs/an-agents-forget-is-refused-and-the-port-stays'
  'refire-every-tick:re-fire/an-honoured-request-is-not-acted-on-again'
  'trusts-the-file-project:attribution/a-request-cannot-name-another-projects-daemon'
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
  t_pass=$SECONDS
  run_pass "$label" "$shared" "$want"
  rc=$?
  printf '   (%ss for this pass)\n' "$((SECONDS - t_pass))"
  if [[ -z "$want" ]]; then
    if [[ "$rc" -eq 0 ]]; then
      ok "an agent's ask is settled by the world, not by the page — $RUN_TALLY"
    elif [[ "$rc" -eq 3 ]]; then
      bad "an agent's ask is settled by the world, not by the page" \
        "the console-l0 rung is absent, so zero assertions ran — an absent instrument, not a passed guard"
      GUARD_RC=2
    elif [[ "$rc" -ge 2 ]]; then
      bad "an agent's ask is settled by the world, not by the page" \
        "the check could not run (exit $rc) — see $out/driver.txt"
      GUARD_RC=2
    else
      bad "an agent's ask is settled by the world, not by the page" "${RUN_TALLY:-the driver died before printing a tally}"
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
' "$out/daemon-request.json" 2>/dev/null)"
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
  elif [[ "$want" == "attribution/a-request-cannot-name-another-projects-daemon" ]]; then
    why="$("$PY" -c '
import json, sys
try:
    d = json.load(open(sys.argv[1]))
except Exception:
    print("")
    raise SystemExit
hit = next((a for a in d.get("results", []) if a.get("id") == sys.argv[2] and a.get("ok") is False), {})
print(hit.get("why") or "")
' "$out/daemon-request.json" "$want" 2>/dev/null)"
    if [[ "$broke" == "$want" && "$why" == *"acted on A's daemon"* ]]; then
      ok "the $label mutation turns $want red — B acted on A's daemon, and nothing else went red"
    else
      bad "the $label mutation turns $want red" \
        "only $want may go red, and only because B acted on A's daemon; broke [${broke:-nothing}]; why: ${why:-none} — $RUN_TALLY"
    fi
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
# were — including the `.txt` transcript, which a global `*.log` would have dropped while
# carrying the JSON beside it.
#
# ONLY WHEN THE EVIDENCE IS INSIDE THIS REPOSITORY. A run pointed at a scratch directory outside
# it has nothing to commit and nothing to be dropped.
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
# product with a broken request pass. Both are red; they are not the same red.
if [[ "$GUARD_RC" -eq 2 ]]; then exit 2; fi
if [[ "$FAILED" -ne 0 ]]; then exit 1; fi
exit 0