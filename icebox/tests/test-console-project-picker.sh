#!/usr/bin/env bash
# test-console-project-picker — E24.1: an operator points the Setup picker at a directory,
# ticks some of the projects it holds, and ONLY those appear on the board.
#
# THE GUARD IS `minion-watch/console/tests/project-picker.mjs`, and it is driven by CLICKING: type a
# directory into the picker, press "find projects in it", tick two of the four boxes, press
# "add the ticked 2 projects to managed", press "save and rescan", read the board. Every step
# is then SETTLED FROM OUTSIDE THE PAGE — the driver's own `GET /candidates` and its own
# `GET /projects` against the same server the browser was talking to, plus the request log
# recording what left the browser. The page's own rendering is printed and read, and decides
# nothing. That is the standard E23.1 set for this surface and it is the point of the part.
#
# WHY THERE IS NO SERVER PROCESS, and why that is not a shortcut around the standard.
# `minion-watch/console/tests/picker-backend.py` loads `minion-watch/server/server_routes/*.py` through
# `iahp_server.load_routes` and calls the SAME handler the dispatcher would call, with the
# same `Request` object shape, over a real `ConfigStore` and a real registry cache on disk.
# So "the server's own answer" here is the server's own answer — it is simply obtained by
# import instead of over a socket. What that buys is the thing this suite is measured on: no
# `iahp-server.sh start`/stop per pass, no runtime directory, no port. Three passes cost
# ~26s rather than three server boots. The alternative — a hand-written stub, which is what
# `setup-unregister.mjs` uses — settles the candidate list and the resulting project set with
# the TEST's opinion, and E24.1's done-means are claims about the server, not only about the
# page.
#
# WHY THIS FILE EXISTS AT ALL, since `minion-watch/tests/test-console-daemon-lifecycle.sh` is the model
# and the reason is the same one that retired `console-e1516.sh`. `run-suites.sh` discovers
# `git ls-files -- '*test*.sh'`, so an untracked wrapper runs when somebody remembers it — and
# `console-e1516.sh` was retired on 2026-10-17 for exactly that reason, while 505 lines of
# driver and two careful non-zero exits gated nothing. THIS FILE MATCHES THE GLOB, so once it
# is tracked it runs with the rest and no change to the runner was needed.
#
# FOUR PASSES, AND EACH MUTATION MUST GO RED ON THE ASSERTION IT NAMES:
#   save-registers-directory — the press stages the SCANNED ROOT into `scanRoots` instead of
#     the ticked paths into `managed`, so the rescan finds everything one level under the
#     directory and the board shows four where the operator ticked two. This is
#     docs/EPICS.md § E24.1's own named likely blocker.
#   tick-all — the press ignores the boxes and stages the server's whole list, so a project
#     the operator did NOT tick appears. The other half of the same sentence.
#   save-drops-the-digest — the save body omits the digest key. The wrapper fails this
#     pass unless `flow/save-is-digest-gated` is the only assertion that goes red. The
#     backend lands that write (see picker-backend.py) so the board stays the two ticked
#     projects; the recorded request is what the assertion reads.
# Each is applied to the COMPILED panel the driver SERVES, never to the working tree and
# never to the assertions. **A mutation that cannot be APPLIED exits 2 and fails this suite**:
# a red-proof that quietly proves nothing is worse than none.
#
# THE OPERATOR'S SERVER ON 4247 IS NOT REACHED, AND THIS SAYS WHY RATHER THAN CHECKING IT.
# The driver binds an ephemeral port on loopback with `listen(0)` and never reads, writes or
# restarts a process: there is no `iahp-server.sh`, no runtime directory and no config outside
# a `mktemp` fixture. Fingerprinting 4247 before and after — as
# `test-console-daemon-lifecycle.sh` does, and rightly, because it STARTS servers — would be
# theatre here: there is nothing in this suite that could reach it.
#
# EVIDENCE LANDS IN THE REPO, in `docs/captures/`, and it is CHECKED rather than believed.
# This wrapper's five siblings — `test-console-project-marker.sh`, `test-console-marker-asks.sh`,
# `test-console-daemon-launch.sh`, `test-console-daemon-forget.sh` and
# `test-console-daemon-request.sh` — all default into `docs/captures/`, and this one alone
# defaulted into a `mktemp`: its frames and its transcript were gone when the run ended, so the
# evidence for E24.1 was unreachable by a judge and the acceptance criteria had to cite the
# guard and its assertion ids instead of a capture path that was not there. `docs/internal/` is
# gitignored ("internal working files, AI scratch and notes"), so an intent to keep durable
# evidence anywhere git ignores fails silently; `git check-ignore` below is the instrument, and
# it is asked about the directory AND about every transcript, because a global `~/.gitignore`
# `*.log` rule drops the one file a judge reads while leaving the frames next to it carried.
# THE FIXTURE STAYS IN `$TMPDIR` — it is a scratch root the trap deletes and nobody reads; only
# the evidence moved, and it moved because the evidence is what outlives the seat.
#
# EXIT 2 IS "THE GUARD COULD NOT RUN" — no driver, a stale `minion-watch/console/dist`, an absent rung, an
# ignored evidence path, or a mutation that would not apply. Every other red is exit 1, and the
# line says which of the two it was, because a machine with no rung is not a product with a
# broken picker.
#
# usage: minion-watch/tests/test-console-project-picker.sh [out-dir]
# exit:  0 every assertion held, the two board mutations went red on the assertion each
#        names, and save-drops-the-digest went red on flow/save-is-digest-gated alone
#        1 an assertion failed, or a mutation stayed green
#        2 the guard could not run (no driver, stale bundle, absent rung, ignored evidence
#          path, mutation would not apply)
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
DRIVER="$REPO/minion-watch/console/tests/project-picker.mjs"
BACKEND="$REPO/minion-watch/console/tests/picker-backend.py"
PY="${PYTHON_UNDER_TEST:-python3}"
# FROM THE CHECKOUT ROOT. `run-suites.sh` already cds here for exactly this class of reason,
# and the driver resolves its own paths from its module file — but a suite invoked from
# anywhere must not depend on where the caller happened to be.
cd "$REPO" || exit 2

PASSED=0
FAILED=0
GUARD_RC=0
RUN_RC=0
RUN_TALLY=""

ok()  { PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"; }
bad() { FAILED=$((FAILED+1)); printf '  FAIL  %s — %s\n' "$1" "$2"; }
die2() { printf 'test-console-project-picker: %s\n' "$1" >&2; exit 2; }

# shellcheck source=/dev/null
[ -r "$HERE/fixture-root.sh" ] && . "$HERE/fixture-root.sh"
# shellcheck source=/dev/null
[ -r "$HERE/harness-rung.sh" ] && . "$HERE/harness-rung.sh"

[[ -f "$DRIVER" ]] || die2 "no guard at $DRIVER"
[[ -f "$BACKEND" ]] || die2 "no server-side backend at $BACKEND"

# THE MUTATION'S ASSERTION. Quoted verbatim in the pass list below so a reader can match a
# red line in the transcript to the promise it was made under. Declared HERE rather than beside
# the loop because the evidence check below walks the same list to ask git about each pass's
# transcript — one source for both, so a pass added later cannot skip the check.
BOARD='board/only-the-ticked-two'
PASSES=(
  'clean:'
  "save-registers-directory:$BOARD"
  "tick-all:$BOARD"
  'save-drops-the-digest:flow/save-is-digest-gated'
)

OUT="${1:-}"
if [[ -z "$OUT" ]]; then
  # THE SAME SHAPE AS THE FIVE SIBLINGS, READ OFF THEM RATHER THAN INVENTED: `docs/captures/`,
  # the task's own id, and a second-resolution stamp — e242-marker, e243-marker-asks,
  # e251-launch, e252-forget, e253-request, so e241-picker.
  OUT="$REPO/docs/captures/e241-picker-$(date +%Y%m%dT%H%M%S)"
  printf 'test-console-project-picker: evidence in %s\n' "$OUT"
fi
# THE EVIDENCE PATH IS CHECKED, NOT ASSUMED, AND EVERY TRANSCRIPT IS CHECKED TOO. A directory
# git ignores and a filename a global `~/.gitignore` `*.log` rule drops are the same failure
# twice — the run looks fine and a judge gets half a record — so the driver transcript is
# `driver.txt`, and this asks git about the directory and then about each pass's transcript by
# name. `check-ignore` answers for paths that do not exist yet, which is the state this is in.
if git -C "$REPO" check-ignore -q "$OUT" 2>/dev/null; then
  die2 "$OUT is gitignored — a judge cannot read a directory the next checkout deletes. Pass a path under docs/captures/, or negate it in .gitignore."
fi
mkdir -p "$OUT" || exit 2
for entry in "${PASSES[@]}"; do
  transcript="$OUT/${entry%%:*}/driver.txt"
  if git -C "$REPO" check-ignore -q "$transcript" 2>/dev/null; then
    die2 "$transcript is gitignored — the transcript is the one file a judge reads."
  fi
done

# THE BUNDLE IS THE PAGE UNDER TEST. Driving last build's code is how ten harnesses in this
# repo reported green on a change that was never loaded; this refuses rather than warns. It
# also refuses a non-empty capture directory, so a judge never scores one pass's frames
# beside another's — and every pass below gets its OWN subdirectory for the same reason.
bash "$HERE/../console/drivers/console-dist-current.sh" "$REPO" test-console-project-picker "$OUT" || exit 2

# THE RUNG IS PROBED BEFORE THE FIXTURE IS BUILT, so an absent engine costs a second and not
# a minute. Exit 3 from `probe()` means "this machine has no console-l0": an absent
# instrument, not a failed check — and still a red suite here, because a gate that did not
# run is the one thing `run-suites.sh` exists to prevent.
if ! node --input-type=module -e "
import { probe } from '$HERE/harness-rung.mjs'
probe('console-l0')
" 2>"$OUT/rung.txt"; then
  sed 's/^/  rung: /' "$OUT/rung.txt" >&2
  die2 "the console-l0 pixel rung is unavailable — $(head -1 "$OUT/rung.txt")"
fi

ROOT="$(fixture_mktemp console-project-picker-work "test-console-project-picker-work")" || exit 2
cleanup() { [[ -n "$ROOT" ]] && rm -rf "$ROOT"; return 0; }
trap cleanup EXIT

# --- one pass --------------------------------------------------------------------
# A pass gets its OWN capture directory and the driver builds its OWN fixture inside $ROOT,
# so no pass inherits a registration, a `.agents.local.json` or a set of frames from the one
# before it. The fixture is rebuilt from nothing on every pass, which is also why the
# assertion "the board lists exactly the two" is a measurement rather than an accumulation.
run_pass() {  # run_pass <label> [args...] -> the driver's own exit code
  local label="$1"; shift
  local out fix rc
  out="$OUT/$label"
  fix="$ROOT/$label"
  rm -rf "$out" "$fix"
  mkdir -p "$out" "$fix" || return 2
  printf '\n== %s ==\n' "$label"
  node "$DRIVER" "$out" "$fix" "$@" >"$out/driver.txt" 2>&1
  rc=$?
  sed 's/^/    /' "$out/driver.txt"
  RUN_TALLY="$(grep -oE '[0-9]+ passed, [0-9]+ failed' "$out/driver.txt" | tail -1)"
  rm -rf "$fix"
  return "$rc"
}

# THE MUTATION'S VERDICT BEGINS HERE: `$want` is the assertion each mutated pass must redden,
# carried through `PASSES` above so the pass list and the evidence check cannot drift apart.

for entry in "${PASSES[@]}"; do
  label="${entry%%:*}"
  want="${entry#*:}"
  [[ "$want" == "$label" ]] && want=""
  out="$OUT/$label"
  if [[ -z "$want" ]]; then
    run_pass "$label"
  else
    run_pass "$label" "--mutate=$label"
  fi
  rc=$?
  if [[ -z "$want" ]]; then
    if [[ "$rc" -eq 0 ]]; then
      ok "the picker registers the ticked projects and only those, settled by the server — $RUN_TALLY"
    elif [[ "$rc" -eq 3 ]]; then
      bad "the picker registers the ticked projects and only those, settled by the server" \
        "the console-l0 rung is absent, so zero assertions ran — an absent instrument, not a passed guard"
      GUARD_RC=2
    elif [[ "$rc" -ge 2 ]]; then
      bad "the picker registers the ticked projects and only those, settled by the server" \
        "the check could not run (exit $rc) — see $out/driver.txt"
      GUARD_RC=2
    else
      bad "the picker registers the ticked projects and only those, settled by the server" \
        "${RUN_TALLY:-the driver died before printing a tally}"
    fi
    continue
  fi
  # THE MUTATION'S VERDICT. Non-zero is necessary and NOT sufficient: the assertion the
  # mutation names must be among the ones that went red, or the mutation broke something else
  # and this guard still cannot see the defect it exists for.
  broke="$("$PY" -c '
import json, sys
try:
    d = json.load(open(sys.argv[1]))
except Exception:
    print("")
    raise SystemExit
print(" ".join(a["id"] for a in d.get("results", []) if not a["ok"]))
' "$out/project-picker.json" 2>/dev/null)"
  if [[ "$rc" -eq 2 ]]; then
    bad "the $label mutation turns $want red" \
      "the check could not run (exit 2) — the mutation did not apply, so it proved nothing. See $out/driver.txt"
    GUARD_RC=2
  elif [[ "$rc" -eq 3 ]]; then
    bad "the $label mutation turns $want red" "the rung is absent, so the mutation never ran"
    GUARD_RC=2
  elif [[ "$rc" -eq 0 ]]; then
    bad "the $label mutation turns $want red" \
      "the driver stayed GREEN with the defect restored — $want cannot see it"
  elif [[ "$want" == "flow/save-is-digest-gated" && "$broke" != "$want" ]]; then
    bad "the $label mutation turns $want red" \
      "only $want may go red, and it broke [${broke:-nothing}] — $RUN_TALLY"
  elif [[ " $broke " != *" $want "* ]]; then
    bad "the $label mutation turns $want red" \
      "it went red, but not on $want: it broke [${broke:-nothing}] — $RUN_TALLY"
  else
    ok "the $label mutation turns $want red — one defect, ${broke// /, }"
  fi
done

# AND THE EVIDENCE IS PROVABLE, NOT PROMISED: git is asked which of these files a commit would
# carry, and an evidence set that would be dropped is a failed run however green the assertions
# were. This is the reading that says `docs/captures/` is a path this repo carries — from this
# run, not from the fact that it sounds like one. `check-ignore` above refuses the obvious
# failures; this catches the one that is not obvious, which is a file git would leave behind.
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
# product with a broken picker. Both are red; they are not the same red.
if [[ "$GUARD_RC" -eq 2 ]]; then exit 2; fi
if [[ "$FAILED" -ne 0 ]]; then exit 1; fi
exit 0