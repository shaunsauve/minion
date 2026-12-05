#!/usr/bin/env bash
# test-console-project-marker — E24.2: a registered project carries a marker, and that
# marker's presence leaves `git status` clean.
#
# THE GUARD IS `minion-watch/console/tests/project-marker.mjs`. It registers two projects by clicking —
# Setup → the `scanRoots` and `managed` textareas → save and rescan — and then settles every
# claim with an instrument that is NOT the page: `GET /projects` asked by the driver itself,
# `.iahp/marker.json` read off disk with `readFileSync`, and `git status --porcelain` run IN
# each project. The console's rendering is screenshotted and printed and decides nothing.
#
# WHY A REAL SERVER HERE AND NOT `picker-backend.py`. E24.1's guard calls the route handlers
# INSTEAD of binding a socket, which is the right trade when the claim is about what the
# server SAYS. This part's claim is about what the server DOES TO A REPOSITORY, and two of
# its done-means are refusals — a marker that could not be excluded must not be written, and
# a rescan must not fail because a project is read-only. A refusal that is only ever
# exercised in-process is a refusal nobody has watched refuse. It also lets the suite prove
# the marker names the port the server actually BOUND, which an in-process handler could only
# prove against a number the fixture invented.
#
# WHY A COPY OF `_shared/` FOR THE MUTATION PASSES, and why the working tree is never edited:
# `iahp_server.py` does `sys.path.insert(0, Path(__file__).parent)`, so the server resolves
# `server_marker.py` and `server_routes/` from ITS OWN DIRECTORY. Each mutating pass copies
# `_shared`, mutates ONE line in the COPY, and starts the server from the copy.
# `IAHP_SERVER_ROUTES` is left unset on purpose: its default is the copy's own. The page is
# always the REAL `console/` in this checkout, because the console is the shipped page and
# only the server is under test. **A mutation that cannot be APPLIED exits 2 and fails this
# suite**: a red-proof that quietly proves nothing is worse than none.
#
# WHAT THE TWO MUTATIONS ARE, and what staying green would MEAN:
#   forget-leaves-marker — `forget_project()` stops taking the marker away, so the row
#     leaves the registry and the marker stays. An agent in that project then reads a marker
#     naming a server that does not manage it, and believes it. Green afterwards would mean
#     the suite cannot see a marker that outlived its truth — the defect docs/EPICS.md § E24.2
#     done-means 3 names as worse than no marker at all.
#   skip-exclusion — `ensure_excluded()` writes nothing, so the marker lands un-excluded and
#     `git status` in the project answers `?? .iahp/`. Green afterwards would mean the suite
#     is asking the page, or the response body, whether a repository is clean.
#
# THE OPERATOR'S OWN SERVER IS FINGERPRINTED BEFORE ANYTHING AND CHECKED AFTERWARDS. 4247 is in
# `harness.reservedPorts` and is the one port no fixture may bind; its `/health` pid and
# `started_at` are read once up front and again at the end, and a difference fails this suite.
# Every fixture project is a real repository under a `mktemp` directory, so nothing here can
# write into a checkout the operator works in.
#
# THE RESTART PHASE, and why it is a separate invocation rather than a step. "Refreshed when
# the server's address changes" is most literally a server restarting on a different port, and
# the WRAPPER owns the process — the driver asking a process to restart itself would be a
# second server lifecycle in the guard. So after the clean pass's browser run the wrapper
# stops that server, starts one on a second `harness_port`, and runs the driver again with
# `--phase=restart --url=...`. One rescan, no browser, two files read off disk.
#
# EXIT 2 IS "THE GUARD COULD NOT RUN" — no driver, a stale `minion-watch/console/dist`, an absent rung, or
# a mutation that would not apply. Every other red is exit 1, and the line says which of the
# two it was, because a machine with no rung is not a product with a broken marker.
#
# usage: minion-watch/tests/test-console-project-marker.sh [out-dir]
# exit:  0 every assertion held and both mutations went red on the assertion each names
#        1 an assertion failed, or a mutation stayed green
#        2 the guard could not run (no driver, stale bundle, absent rung, ignored evidence
#          path, mutation would not apply)
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
DRIVER="$REPO/minion-watch/console/tests/project-marker.mjs"
PY="${PYTHON_UNDER_TEST:-python3}"
# FROM THE CHECKOUT ROOT. `run-suites.sh` already cds here for exactly this class of reason, and
# a suite invoked from anywhere must not depend on where the caller happened to be.
cd "$REPO" || exit 2

PASSED=0
FAILED=0
GUARD_RC=0
RUN_TALLY=""
PORT_LEAK=""
ROOT=""
STARTED_SHARED=""
STARTED_PORT=""
STARTED_ROOT=""
PASS_N=0

ok()  { PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"; }
bad() { FAILED=$((FAILED+1)); printf '  FAIL  %s — %s\n' "$1" "$2"; }
die2() { printf 'test-console-project-marker: %s\n' "$1" >&2; exit 2; }

# shellcheck source=/dev/null
[ -r "$HERE/fixture-root.sh" ] && . "$HERE/fixture-root.sh"
# shellcheck source=/dev/null
[ -r "$HERE/harness-rung.sh" ] && . "$HERE/harness-rung.sh"

[[ -f "$DRIVER" ]] || die2 "no guard at $DRIVER"

OUT="${1:-}"
if [[ -z "$OUT" ]]; then
  # EVIDENCE LANDS IN THE REPO, IN A PATH GIT CARRIES. It used to land in `docs/internal/`, and
  # the comment here used to argue that was safe because the directory is gitignored and the
  # working tree stayed clean. That argument was inverted — gitignored is precisely why a
  # capture set dies with its seat: the run looks fine and the record is uncommittable where it
  # was written. `docs/captures/` is the path the siblings use, `e242-marker` is this one's own
  # id, and the stamp is second-resolution like theirs. A caller who wants it elsewhere — a CI
  # job, say — passes the directory and gets the same refusal on an ignored one.
  OUT="$REPO/docs/captures/e242-marker-$(date +%Y%m%dT%H%M%S)"
  printf 'test-console-project-marker: evidence in %s\n' "$OUT"
fi
# THE EVIDENCE PATH IS CHECKED, NOT ASSUMED, AND THE FILENAMES ARE CHECKED TOO. `docs/internal/`
# is gitignored ("internal working files, AI scratch and notes"), so a default that lands there
# is evidence written in the one place it cannot be committed from — and a global `~/.gitignore`
# `*.log` rule drops the driver and restart transcripts, the one file a judge reads, while
# carrying every frame beside them. Hence `driver.txt` and `restart.txt`, and hence this:
# `check-ignore` is the instrument and it answers for paths that do not exist yet.
if git -C "$REPO" check-ignore -q "$OUT" 2>/dev/null; then
  die2 "$OUT is gitignored — a judge cannot read a directory the next checkout deletes. Pass a path under docs/captures/, or negate it in .gitignore."
fi
mkdir -p "$OUT" || exit 2
for transcript in "$OUT/clean/driver.txt" "$OUT/clean-restart/restart.txt"; do
  if git -C "$REPO" check-ignore -q "$transcript" 2>/dev/null; then
    die2 "$transcript is gitignored — the transcript is the one file a judge reads."
  fi
done

# THE BUNDLE IS THE PAGE UNDER TEST. Driving last build's code is how ten harnesses in this
# repo reported green on a change that was never loaded; this refuses rather than warns. It
# also refuses a non-empty capture directory, so a judge never scores one pass's frames beside
# another's.
bash "$HERE/../console/drivers/console-dist-current.sh" "$REPO" test-console-project-marker "$OUT" || exit 2

# THE RUNG IS PROBED BEFORE THE FIXTURE IS BUILT, so an absent engine costs a second and not a
# minute. Exit 3 from `probe()` means "this machine has no console-l0": an absent instrument,
# not a failed check — and still a red suite here, because a gate that did not run is the one
# thing `run-suites.sh` exists to prevent.
if ! node --input-type=module -e "
import { probe } from '$HERE/harness-rung.mjs'
probe('console-l0')
" 2>"$OUT/rung.txt"; then
  sed 's/^/  rung: /' "$OUT/rung.txt" >&2
  die2 "the console-l0 pixel rung is unavailable — $(head -1 "$OUT/rung.txt")"
fi

ROOT="$(fixture_mktemp console-project-marker-work "test-console-project-marker-work")" || exit 2

stop_started() {
  [[ -n "$STARTED_SHARED" ]] || return 0
  IAHP_SERVER_REPO="$STARTED_ROOT" IAHP_SERVER_PORT="$STARTED_PORT" \
    "$STARTED_SHARED/iahp-server.sh" stop >/dev/null 2>&1 || true
  STARTED_SHARED=""; STARTED_PORT=""; STARTED_ROOT=""
  return 0
}
cleanup() { stop_started; [[ -n "$ROOT" ]] && rm -rf "$ROOT"; return 0; }
trap cleanup EXIT

# --- the operator's own server, fingerprinted -----------------------------------
# Read with an `X-Iahp-Source: harness` header so the server's usage gate records a harness,
# and with no body-changing verb: this is a witness, not an action. `none` is a legitimate
# answer — an operator with no server running must not be failed by this suite, but then this
# suite must not be the thing that started one.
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
printf 'test-console-project-marker: the operator'"'"'s server on 4247 reads %s (pid:started_at)\n' "$OPERATOR_BEFORE"

# --- the fixture ----------------------------------------------------------------
# FOUR REAL REPOSITORIES AND ONE REAL LINKED WORKTREE, and the shape is the measurement.
#
#   src/alpha, src/bravo  — two plain repos one level under the scan root, so ONE declaration
#                           registers both and neither can be singled out by its path. `alpha`
#                           is the one the journey forgets.
#   elsewhere/delta        — a repo the server never holds, so "no marker" has something to be
#                           true OF. An absent marker measured only where nothing was ever
#                           written is an absence nobody can act on.
#   primary/charlie        — the PRIMARY checkout of a repository whose LINKED WORKTREE is the
#                           registered path. It must NOT get a marker: it is not the path that
#                           was registered, and a marker landing here would be the common-dir
#                           mistake docs/EPICS.md § E24.2 warns about.
#   worktree/charlie-wt    — `git worktree add`ed from that primary, and the case the part
#                           names as its likely blocker: `.git` in here is a FILE.
build_fixture() {  # build_fixture <fixroot> <port> -> 0, or non-zero naming the refusal
  local fixroot="$1" port="$2" dir
  mkdir -p "$fixroot/src" "$fixroot/elsewhere" "$fixroot/primary" "$fixroot/worktree" || return 2
  git init -q -b main "$fixroot/server-repo" 2>/dev/null || return 2
  git -C "$fixroot/server-repo" config user.email t@t
  git -C "$fixroot/server-repo" config user.name t
  printf '# e242 fixture server repo\n' > "$fixroot/server-repo/README.md"
  # THE HARNESS BLOCK IS COPIED FROM THE REAL REPO, never retyped: `iahp-server.sh` refuses to
  # start against a `harness.reservedPorts` it cannot read, so the fixture repo must declare one
  # and copying keeps the declared range and the real one the same fact instead of two.
  "$PY" - "$REPO/.agents.json" "$fixroot/server-repo/.agents.json" "$port" <<'PY' || return 2
import json, sys
src, dst, port = sys.argv[1:4]
harness = json.load(open(src)).get("harness") or {}
json.dump({
    "server": {"port": int(port), "staleAfterSeconds": 3600, "scanRoots": [], "managed": []},
    "landing": {"branch": "main", "durable": ["main"]},
    "harness": harness,
}, open(dst, "w"), indent=1)
PY
  git -C "$fixroot/server-repo" add -A >/dev/null 2>&1
  git -C "$fixroot/server-repo" commit -qm "e242 fixture server repo" || return 2

  for dir in "$fixroot/src/alpha" "$fixroot/src/bravo" "$fixroot/elsewhere/delta" \
             "$fixroot/primary/charlie"; do
    mkdir -p "$dir" || return 2
    git init -q -b main "$dir" 2>/dev/null || return 2
    git -C "$dir" config user.email t@t
    git -C "$dir" config user.name t
    printf '# %s\n' "$(basename "$dir")" > "$dir/README.md"
    git -C "$dir" add -A >/dev/null 2>&1
    git -C "$dir" commit -qm "seed $(basename "$dir")" || return 2
  done
  # THE LINKED WORKTREE, and a branch name that is not the default so nothing about it depends
  # on a checked-out ref. Its `.git` is a FILE, which is the whole point: every git answer this
  # suite reads out of it has to survive that.
  git -C "$fixroot/primary/charlie" worktree add -q -b e242-side \
    "$fixroot/worktree/charlie-wt" || return 2
  return 0
}

# --- the mutations ----------------------------------------------------------------
# Each is ONE exact string, replaced in the COPY, and each must match EXACTLY ONCE. Zero
# matches means the mutation no longer exists and the red-proof would prove nothing; more
# than one means this line cannot be addressed uniquely. Both are refusals.
apply_mutation() {  # apply_mutation <shared-copy> <name> -> 0 applied, 2 could not apply
  "$PY" - "$1" "$2" <<'PY'
import sys
shared, name = sys.argv[1:3]

MUTATIONS = {
    # The forget that forgets nothing an agent can see. The row leaves the registry, the
    # marker stays, and an agent in that project keeps reading a server that no longer holds
    # it. This is docs/EPICS.md § E24.2 done-means 3's own claim, turned into a defect.
    'forget-leaves-marker': (
        'server_routes/projects.py',
        '    result["marker"] = server_marker.remove_marker(key, row.get("path"))\n',
        '    # MUTANT: the marker is not taken away, so it outlives the row that justified it.\n'
        '    # This is the defect.\n',
    ),
    # The marker written into a repository nothing excludes. `git status` in the project then
    # answers `?? .iahp/` — a repository dirtied by a file the operator never asked for.
    'skip-exclusion': (
        '../../_shared/server_marker.py',   # the library's; <shared> is the server copy
        '    if _excluded_lines(text):\n        return True, "already excluded"\n',
        '    if True:\n        return True, "MUTANT: the exclusion is never written, so the marker dirties git status. This is the defect."\n',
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
# A pass gets its OWN fixture root, its OWN server port and its OWN capture directory, so no
# pass can inherit a registration, a marker, a port or a set of frames from the one before it.
run_pass() {  # run_pass <label> <shared> <mutate> -> the driver's own exit code
  local label="$1" shared="$2" mutate="${3:-}"
  local port fixroot out rc i ready=0 freed
  PASS_N=$((PASS_N+1))
  # THE PORT IS DECLARED, NOT GUESSED: `harness.agentPortRange`, proved free before it is
  # returned, never one of `harness.reservedPorts` — where the operator's own server lives.
  port="$(harness_port $(( $$ + PASS_N * 7 )))" || { printf '  FAIL  %s — no free port in the declared range\n' "$label"; return 2; }
  fixroot="$ROOT/$label"
  out="$OUT/$label"
  rm -rf "$fixroot" "$out"
  mkdir -p "$out" || return 2
  if ! build_fixture "$fixroot" "$port"; then
    printf '  FAIL  %s — the fixture would not build under %s\n' "$label" "$fixroot"
    return 2
  fi
  start_server "$shared" "$fixroot/server-repo" "$port" "$out" "$label" || return 2
  if [[ -n "$mutate" ]]; then
    node "$DRIVER" "http://127.0.0.1:$port" "$out" "$fixroot" "--mutate=$mutate" >"$out/driver.txt" 2>&1
  else
    node "$DRIVER" "http://127.0.0.1:$port" "$out" "$fixroot" >"$out/driver.txt" 2>&1
  fi
  rc=$?
  sed 's/^/    /' "$out/driver.txt"
  RUN_TALLY="$(grep -oE '[0-9]+ passed, [0-9]+ failed' "$out/driver.txt" | tail -1)"
  stop_started
  # "FREE" HERE MEANS "NOTHING IS LISTENING", read from the socket table: a bind() test
  # without SO_REUSEADDR fails on a port whose closed connections are still in TIME_WAIT, which
  # every pass that drove a browser through this server leaves behind.
  freed="$(/usr/sbin/lsof -nP -iTCP:"$port" -sTCP:LISTEN 2>/dev/null | head -2 || true)"
  if [[ -z "$freed" ]]; then freed=free; else freed="still held by ${freed//$'\n'/ }"; fi
  if [[ "$freed" != "free" ]]; then
    printf '  cleanup: fixture port %s is %s after the pass\n' "$port" "$freed"
    PORT_LEAK="$port ($freed)"
  fi
  # THE FIXTURE GOES, and with it every marker the server wrote and every registration it made.
  # A pass that leaves a `.iahp/` behind hands the next pass a marker it did not earn.
  rm -rf "$fixroot"
  return "$rc"
}

start_server() {  # start_server <shared> <fixture-repo> <port> <out> <label> -> 0 ready, 2 not
  local shared="$1" fixroot="$2" port="$3" out="$4" label="$5" i ready=0
  if ! IAHP_SERVER_REPO="$fixroot" IAHP_SERVER_PORT="$port" IAHP_CONSOLE_DIR="$REPO/minion-watch/console" \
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
  return 0
}

# The restart phase, run once, after the CLEAN pass only: it re-proves the refresh rule through
# a genuinely different port, and a mutation pass has already made its point.
run_restart_phase() {  # run_restart_phase <shared> <label>
  local shared="$1" label="$2"
  local port fixroot out rc freed
  PASS_N=$((PASS_N+1))
  port="$(harness_port $(( $$ + PASS_N * 7 )))" || { printf '  FAIL  restart — no free port in the declared range\n'; return 2; }
  fixroot="$ROOT/$label-restart"
  out="$OUT/$label-restart"
  rm -rf "$fixroot" "$out"
  mkdir -p "$out" || return 2
  printf '\n== %s-restart ==\n' "$label"
  # A FRESH FIXTURE, because the clean pass deleted its own and the registry a server reads is
  # the whole of what a marker is a function of. Rebuilding is cheaper than trusting a leftover.
  if ! build_fixture "$fixroot" "$port"; then
    printf '  FAIL  %s-restart — the fixture would not build under %s\n' "$label" "$fixroot"
    return 2
  fi
  # TWO SERVERS, TWO PORTS, ONE PROJECT TREE: the first is started and stopped so the second
  # has a registry that already holds a project whose marker names the FIRST port, which is the
  # only way "the server's address changed" is a fact rather than an initial condition.
  # A SEED, NOT A BROWSER RUN. All this needs to establish is a registry holding a project
  # whose marker names THIS port; one digest-gated PATCH and one rescan over HTTP do that in
  # about a second, and the claim the phase after this one settles is about a file on disk.
  start_server "$shared" "$fixroot/server-repo" "$port" "$out" "$label-restart" || return 2
  node "$DRIVER" "http://127.0.0.1:$port" "$out" "$fixroot" "--phase=seed" >"$out/driver.txt" 2>&1
  if [[ $? -ne 0 ]]; then
    sed 's/^/    /' "$out/driver.txt"
    printf '  FAIL  %s-restart — the first server run failed, so there is nothing to refresh\n' "$label"
    stop_started
    rm -rf "$fixroot"
    return 2
  fi
  # WHAT THE FIRST SERVER'S MARKER SAID, read off disk by the wrapper rather than out of any
  # response. A refresh is only a refresh if the two addresses genuinely differ.
  sed 's/^/    /' "$out/driver.txt"
  local before_url
  before_url="$("$PY" -c '
import json, sys
try:
    d = json.load(open(sys.argv[1]))
except Exception:
    print("")
    raise SystemExit
print((d.get("server") or {}).get("url", ""))
' "$out/marker-still-there.json" 2>/dev/null)"
  if [[ "$before_url" != "http://127.0.0.1:$port" ]]; then
    printf '  FAIL  %s-restart — the first run left no marker naming %s, so there is nothing to refresh (read "%s")\n' \
      "$label" "$port" "$before_url"
    stop_started
    rm -rf "$fixroot"
    return 1
  fi
  stop_started

  local port2
  PASS_N=$((PASS_N+1))
  port2="$(harness_port $(( $$ + PASS_N * 7 )))" || { printf '  FAIL  restart — no second free port in the declared range\n'; rm -rf "$fixroot"; return 2; }
  start_server "$shared" "$fixroot/server-repo" "$port2" "$out" "$label-restart" || { rm -rf "$fixroot"; return 2; }
  node "$DRIVER" "http://127.0.0.1:$port" "$out" "$fixroot" \
    "--phase=restart" "--url=http://127.0.0.1:$port2" >"$out/restart.txt" 2>&1
  rc=$?
  sed 's/^/    /' "$out/restart.txt"
  RUN_TALLY="$(grep -oE '[0-9]+ passed, [0-9]+ failed' "$out/restart.txt" | tail -1)"
  stop_started
  freed="$(/usr/sbin/lsof -nP -iTCP:"$port2" -sTCP:LISTEN 2>/dev/null | head -2 || true)"
  if [[ -n "$freed" ]]; then
    printf '  cleanup: fixture port %s is still held after the restart phase\n' "$port2"
    PORT_LEAK="$port2"
  fi
  rm -rf "$fixroot"
  return "$rc"
}

# --- the three passes --------------------------------------------------------------
# `mutation:assertion` — the assertion the mutation is REQUIRED to turn red.
PASSES=(
  'clean:'
  'forget-leaves-marker:forget/the-marker-goes-when-the-row-does'
  'skip-exclusion:clean/git-status-stays-clean'
)

for entry in "${PASSES[@]}"; do
  label="${entry%%:*}"
  want="${entry#*:}"
  [[ "$want" == "$label" ]] && want=""
  out="$OUT/$label"
  # A MUTATING PASS RUNS FROM A COPY OF THE SERVER, NEVER FROM THE WORKING TREE. The copy
  # mirrors the repo's layout — `minion-watch/server/` beside the whole `_shared/` under a
  # scratch root holding an `.agents.json` — because the copied `iahp-server.sh` reads
  # `harness.reservedPorts` and sources the harness two levels up from its own directory, and
  # `iahp_server.py` puts `<root>/_shared` on its path for the library modules it imports.
  if [[ -z "$want" ]]; then
    shared="$HERE/../server"
  else
    mutant="$ROOT/$label-mutant"
    shared="$mutant/minion-watch/server"
    rm -rf "$mutant"
    mkdir -p "$mutant" || exit 2
    cp "$REPO/.agents.json" "$mutant/.agents.json" || exit 2
    mkdir -p "$mutant/minion-watch" || exit 2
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
      ok "a registered project carries a true marker and git status stays clean — $RUN_TALLY"
    elif [[ "$rc" -eq 3 ]]; then
      bad "a registered project carries a true marker and git status stays clean" \
        "the console-l0 rung is absent, so zero assertions ran — an absent instrument, not a passed guard"
      GUARD_RC=2
    elif [[ "$rc" -ge 2 ]]; then
      bad "a registered project carries a true marker and git status stays clean" \
        "the check could not run (exit $rc) — see $out/driver.txt"
      GUARD_RC=2
    else
      bad "a registered project carries a true marker and git status stays clean" "${RUN_TALLY:-the driver died before printing a tally}"
    fi
    # The address refresh, through a server that genuinely moved. Only the clean pass runs it:
    # a mutation pass has already made its point, and this phase costs a second server.
    if [[ "$rc" -eq 0 ]]; then
      run_restart_phase "$shared" "$label"
      rrc=$?
      if [[ "$rrc" -eq 0 ]]; then
        ok "a server on a new port rewrote the marker on disk — $RUN_TALLY"
      elif [[ "$rrc" -eq 3 ]]; then
        bad "a server on a new port rewrote the marker on disk" \
          "the console-l0 rung is absent, so the phase never ran"
        GUARD_RC=2
      elif [[ "$rrc" -ge 2 ]]; then
        bad "a server on a new port rewrote the marker on disk" \
          "the check could not run (exit $rrc) — see $OUT/$label-restart/restart.txt"
        GUARD_RC=2
      else
        bad "a server on a new port rewrote the marker on disk" "${RUN_TALLY:-the driver died before printing a tally}"
      fi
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
' "$out/project-marker.json" 2>/dev/null)"
  if [[ "$rc" -eq 2 ]]; then
    bad "the $label mutation turns $want red" \
      "the check could not run (exit 2) — the mutation did not apply, so it proved nothing. See $out/driver.txt"
    GUARD_RC=2
  elif [[ "$rc" -eq 3 ]]; then
    bad "the $label mutation turns $want red" "the rung is absent, so the mutation never ran"
    GUARD_RC=2
  elif [[ "$rc" -eq 0 ]]; then
    bad "the $label mutation turns $want red" \
      "the driver stayed GREEN with the defect restored — $want cannot see this defect"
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
# were. This wrapper used to write into `docs/internal/` and its own comment counted the
# gitignore as a virtue; `docs/captures/` is a path this repo carries, and this is the reading
# that says so from this run rather than from the fact that it sounds like one.
UNTRACKED="$(git -C "$REPO" status --porcelain --untracked-files=all -- "$OUT")"
if [[ -n "$UNTRACKED" ]]; then
  ok "the evidence is committable — git would carry $(printf '%s\n' "$UNTRACKED" | wc -l | tr -d ' ') file(s) under $OUT"
  printf '%s\n' "$UNTRACKED" | head -3 | sed 's/^/    /'
else
  bad "the evidence is committable" "git would carry nothing from $OUT — the run produced no record"
fi

printf '\n%d passed, %d failed — captures for a perceptual judge in %s\n' "$PASSED" "$FAILED" "$OUT"
ls -1 "$OUT"/*/*.png 2>/dev/null | sed 's/^/  frame  /'
ls -1 "$OUT"/*/judge.md 2>/dev/null | sed 's/^/  judge  /'

# EXIT 2 WHEN THE GUARD ITSELF COULD NOT RUN, so a machine with no rung is never read as a
# product with a broken marker. Both are red; they are not the same red.
if [[ "$GUARD_RC" -eq 2 ]]; then exit 2; fi
if [[ "$FAILED" -ne 0 ]]; then exit 1; fi
exit 0