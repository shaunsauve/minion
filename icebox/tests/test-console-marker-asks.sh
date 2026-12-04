#!/usr/bin/env bash
# test-console-marker-asks — E24.3: a skill running in a registered project registers a daemon
# the server discovers, and leaves a ledger block a second reader finds.
#
# THE GUARD IS `_shared/marker-asks-check.py` — python, no browser, no page. The claims are
# "what the server answers", "what is on disk", "what a second reader finds" and "what the
# skill's own document says", and `harness.escalationRule` picks the rung by the EVIDENCE the
# question needs: this is the declared `server-http` rung (curl plus the server itself) plus the
# filesystem. Nothing here needs pixels, so **there is deliberately no `console-dist-current.sh`
# gate** — the guard never loads `iahp-desktop/console/dist`, so a stale bundle cannot make it report green,
# and adding the gate would let an unrelated rebuild failure read as a defect in the marker's
# asks. E24.2's sibling wrapper runs it because its driver drives the page in a browser.
#
# THE TIER IS NAMED ON EVERY RESULT, because "tests pass" without the engine is not a result
# (baseline § Harness Defaults). Rung: `server-http`. Rung probe: `curl --version`, run below
# before the fixture is built.
#
# **WHAT RUNS THE AGENT: NOTHING, AND THAT IS STATED RATHER THAN PAPERED OVER.**
# `harness.engineTiers` declares three rungs — `console-l0` (playwright pixels),
# `console-contract` (python, no browser) and `server-http` (curl plus this server). None of
# them starts a language model, and `.agents.json → harness` declares no agent CLI, so **no
# configured rung can run a real agent in a marked project.** What this guard runs instead is
# the instruction itself: the commands `skills/claim/SKILL.md § Act on the marker` carries are read
# out of that file and executed in a project this fixture server really registered, and the
# results are settled against the server, the disk, `git status` and a separate process. That
# catches a skill that reads the marker and does nothing, a tool that writes where the server
# cannot see it, and asks that do not survive into an artefact. It does NOT catch a model that
# reads those instructions and declines to follow them — that needs an agent rung, which is
# missing, and is reported to `/pm` rather than claimed here.
#
# ONE SERVER, FOUR MUTATIONS, AND NO RESTART FOR ANY OF THEM. Each pass gets its OWN pair of
# fixture projects (`declared/<label>` and `scanroot/<label>/unmanaged`) and its own overlay of
# the three library files the guard reads, so no pass can inherit a registration, a marker, a
# `daemon.json`, a ledger block or a document from the pass before it. Nothing a mutation
# touches is loaded by the server, so the four mutating passes all run against the one clean
# server — which is most of why this fits in a fraction of the budget.
#
# WHAT THE FOUR MUTATIONS ARE, and what staying green would MEAN:
#   entry-point-without-the-line — `skills/AGENTS.md § What to do now` loses its marker bullet, so the
#     entry point every model reads says nothing about project-local state. Green afterwards
#     would mean the structural layer cannot see the line it exists to hold.
#   skill-without-the-act — `skills/claim/SKILL.md` loses § Act on the marker entirely, so no skill
#     carries the procedure and the guard has no command to run. Green afterwards would mean
#     the wiring assertion is reading something other than the skill.
#   daemon-where-the-server-cannot-see — `write_recipe` writes `.iahp/daemon.json` instead of the
#     project root. The recipe is perfect and the server has never heard of it: the exact
#     "did everything it was told and got nothing back" outcome E24.3 names as its likely
#     blocker. Green afterwards would mean `GET /daemons` is not what settles this.
#   post-writes-nothing — `post_block` returns success without touching the file. Green
#     afterwards would mean the second reader is reading the writer's own memory.
# **A mutation that cannot be APPLIED exits 2 and fails this suite**: a red-proof that quietly
# proves nothing is worse than none.
#
# THE OPERATOR'S OWN SERVER IS FINGERPRINTED BEFORE ANYTHING AND CHECKED AFTERWARDS. 4247 is in
# `harness.reservedPorts` and is the one port no fixture may bind.
#
# EVIDENCE LANDS IN THE REPO, in `docs/captures/`, and it is CHECKED rather than believed:
# `docs/internal/` is gitignored ("internal working files, AI scratch and notes"), so an intent
# to keep durable evidence there fails silently and the evidence is uncommittable where it was
# written — which is how E24.2's captures were lost with their seat. `git check-ignore` below is
# the instrument, asked about the directory AND about the driver transcript, because a global
# `~/.gitignore` `*.log` rule drops the one file a judge reads while carrying the frames beside
# it. "It sounds like a tracked path" is not. A caller who wants it elsewhere — a CI job, say —
# passes the directory and gets the same run.
#
# EXIT 2 IS "THE GUARD COULD NOT RUN" — no driver, an absent rung, a server that would not start,
# or a mutation that would not apply. Every other red is exit 1.
#
# usage: iahp-desktop/tests/test-console-marker-asks.sh [out-dir]
# exit:  0 every assertion held and all four mutations went red on the assertion each names
#        1 an assertion failed, or a mutation stayed green
#        2 the guard could not run
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
DRIVER="$HERE/../../_shared/marker-asks-check.py"
PY="${PYTHON_UNDER_TEST:-python3}"
cd "$REPO" || exit 2

PASSED=0
FAILED=0
GUARD_RC=0
RUN_RC=0
RUN_TALLY=""
PORT_LEAK=""
ROOT=""
STARTED_PORT=""
STARTED_ROOT=""
SESSION="e243-seat-$$"

ok()  { PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"; }
bad() { FAILED=$((FAILED+1)); printf '  FAIL  %s — %s\n' "$1" "$2"; }
die2() { printf 'test-console-marker-asks: %s\n' "$1" >&2; exit 2; }

# shellcheck source=/dev/null
[ -r "$HERE/fixture-root.sh" ] && . "$HERE/fixture-root.sh"
# shellcheck source=/dev/null
[ -r "$HERE/harness-rung.sh" ] && . "$HERE/harness-rung.sh"

[[ -f "$DRIVER" ]] || die2 "no guard at $DRIVER"
[[ -f "$HERE/project_asks.py" ]] || die2 "no tool at $HERE/project_asks.py"

OUT="${1:-}"
if [[ -z "$OUT" ]]; then
  OUT="$REPO/docs/captures/e243-marker-asks-$(date +%Y%m%dT%H%M%S)"
  printf 'test-console-marker-asks: evidence in %s\n' "$OUT"
fi
# THE EVIDENCE PATH IS CHECKED, NOT ASSUMED. A default that lands somewhere git ignores is the
# exact way E24.2's captures died with their seat: the run looked fine and the record was
# uncommittable. `git check-ignore` is the instrument; if it says the directory is ignored, this
# says so and exits 2 rather than writing a record nobody can reach.
if git -C "$REPO" check-ignore -q "$OUT" 2>/dev/null; then
  die2 "$OUT is gitignored — a judge cannot read a directory the next checkout deletes. Pass a path under docs/captures/, or add the directory to .gitignore's negations."
fi
mkdir -p "$OUT" || exit 2
# AND THE FILENAME IS CHECKED TOO, because the directory git ignores and the one file a global
# `~/.gitignore` `*.log` rule would drop are the same failure twice: a judge gets half a record.
# The transcript is `driver.txt` for that reason, and this asks git about it by name —
# `check-ignore` answers for a path that does not exist yet, which is the state it is in.
if git -C "$REPO" check-ignore -q "$OUT/clean/driver.txt" 2>/dev/null; then
  die2 "$OUT/clean/driver.txt is gitignored — the transcript is the one file a judge reads."
fi

# THE RUNG IS PROBED BEFORE THE FIXTURE IS BUILT, so an absent engine costs a second and not a
# minute — and `server-http`'s declared probe is `curl --version`, because this guard's only
# engine besides python is curl.
if ! curl --version >"$OUT/rung.txt" 2>&1; then
  sed 's/^/  rung: /' "$OUT/rung.txt" >&2
  die2 "the server-http rung is unavailable — $(head -1 "$OUT/rung.txt")"
fi
"$PY" -c 'import ast,sys; ast.parse(open(sys.argv[1]).read())' "$DRIVER" 2>"$OUT/rung.txt" \
  || die2 "the guard does not parse: $(head -1 "$OUT/rung.txt")"
printf 'test-console-marker-asks: rung server-http (curl plus this server) probed\n'

ROOT="$(fixture_mktemp console-marker-asks-work "test-console-marker-asks-work")" || exit 2

stop_started() {
  [[ -n "$STARTED_PORT" ]] || return 0
  IAHP_SERVER_REPO="$STARTED_ROOT" IAHP_SERVER_PORT="$STARTED_PORT" \
    "$HERE/../server/iahp-server.sh" stop >/dev/null 2>&1 || true
  STARTED_PORT=""; STARTED_ROOT=""
  return 0
}
cleanup() { stop_started; [[ -n "$ROOT" ]] && rm -rf "$ROOT"; return 0; }
trap cleanup EXIT

operator_fingerprint() {
  curl -sf -m 2 -H 'X-Iahp-Source: harness' http://127.0.0.1:4247/health 2>/dev/null \
    | "$PY" -c '
import json, sys
try:
    d = json.load(sys.stdin)
except Exception:
    print("none"); raise SystemExit
print(str(d.get("pid")) + ":" + str(d.get("started_at")))
' 2>/dev/null || echo none
}
OPERATOR_BEFORE="$(operator_fingerprint)"
printf "test-console-marker-asks: the operator's own server on 4247 reads %s (pid:started_at)\n" \
  "$OPERATOR_BEFORE"

# --- the fixture ----------------------------------------------------------------
# THE PASSES, DECLARED FIRST, because the fixture is a function of them. Every pass needs its own
# declared project and its own scan-root-only project; building them for the whole run at once is
# what lets ONE server and ONE rescan register all of them.
PASSES=(clean entry-point-without-the-line skill-without-the-act daemon-where-the-server-cannot-see post-writes-nothing)

seed_repo() {  # seed_repo <dir> <name>
  local dir="$1" name="$2"
  mkdir -p "$dir" || return 2
  git init -q -b main "$dir" 2>/dev/null || return 2
  git -C "$dir" config user.email t@t
  git -C "$dir" config user.name t
  printf '# %s\n' "$name" > "$dir/README.md"
  # A payload file that exists and is never touched: `watch` must name something real, and a
  # watcher that restarted the daemon would destroy the difference being measured.
  printf 'untouched by every pass\n' > "$dir/payload.txt"
  git -C "$dir" add -A >/dev/null 2>&1
  git -C "$dir" commit -qm "seed $name" 2>/dev/null || return 2
  return 0
}

build_fixture() {  # build_fixture <root> <port> -> 0, or non-zero naming the refusal
  local fixroot="$1" port="$2" label
  mkdir -p "$fixroot/server-repo" "$fixroot/declared" "$fixroot/scanroot" || return 2
  seed_repo "$fixroot/server-repo" "e243 fixture server repo" || return 2
  # THE HARNESS BLOCK IS COPIED FROM THE REAL REPO, never retyped: `iahp-server.sh` refuses to
  # start against a `harness.reservedPorts` it cannot read, and the daemon port plan comes from
  # `agentPortRange`. Copying keeps the declared range and the real one the same fact.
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
  git -C "$fixroot/server-repo" commit -qm "e243 fixture server repo" || return 2
  for label in "${PASSES[@]}"; do
    seed_repo "$fixroot/declared/$label" "e243 declared $label" || return 2
    mkdir -p "$fixroot/scanroot/$label" || return 2
    seed_repo "$fixroot/scanroot/$label/unmanaged" "e243 scanned-only $label" || return 2
  done
  return 0
}

# THE DECLARATION, and why the paths are RESOLVED before they go in it. `server_daemons.discover`
# keys a recipe `<the path string it was handed>::<id>`, and a symlinked TMPDIR means the
# unresolved form and the realpath are two different keys for one directory — a fixture that
# declared `/var/...` and computed `/private/var/...` would make the assertion false by
# construction, for the same reason `_shared/fixture_mktemp` prints the physical path.
declare_projects() {  # declare_projects <url> <root> -> 0, or non-zero naming the refusal
  local url="$1" fixroot="$2"
  "$PY" - "$url" "$fixroot" "${PASSES[@]}" <<'PY' || return 2
import json, os, sys, urllib.request

url, fixroot = sys.argv[1], sys.argv[2]
labels = sys.argv[3:]
real = lambda p: os.path.realpath(os.path.join(fixroot, p))
managed = [real(os.path.join("declared", l)) for l in labels]
scan_roots = [real(os.path.join("scanroot", l)) for l in labels]

def call(url_, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url_, data=data, method="PATCH" if data else "GET",
                                 headers={"Content-Type": "application/json",
                                          "X-Iahp-Source": "harness"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode())

digest = call(url + "/config")["digest"]
call(url + "/config", {"digest": digest, "set": {"managed": managed, "scanRoots": scan_roots}})
print("declared %d managed project(s) and %d scan root(s)" % (len(managed), len(scan_roots)))
PY
}

rescan() {  # rescan <url> -> 0 when every marker landed
  curl -sf -m 60 -X POST -H 'X-Iahp-Source: harness' -H 'content-type: application/json' \
    -d '{}' "$1/rescan" -o "$OUT/rescan.json" 2>/dev/null || return 2
  return 0
}

start_server() {  # start_server <fixroot> <port> <label> -> 0 ready, 2 not
  local fixroot="$1" port="$2" label="$3" i ready=0
  if ! IAHP_SERVER_REPO="$fixroot/server-repo" IAHP_SERVER_PORT="$port" IAHP_CONSOLE_DIR="$REPO/iahp-desktop/console" \
       "$HERE/../server/iahp-server.sh" start >"$OUT/server-start.txt" 2>&1; then
    printf '  FAIL  %s — the server did not start on %s; see %s\n' "$label" "$port" "$OUT/server-start.txt"
    return 2
  fi
  # THE SERVER REPO, NOT ITS PARENT. `iahp-server.sh` derives its runtime directory — pidfile,
  # registry, daemon records — from `git rev-parse --git-common-dir` of IAHP_SERVER_REPO, so a
  # stop pointed at the parent reads a pidfile that was never written, finds nothing to kill,
  # and the fixture port stays held while the suite reports a leak that is its own.
  STARTED_PORT="$port"; STARTED_ROOT="$fixroot/server-repo"
  for i in $(seq 1 60); do
    if curl -sf -m 2 -H 'X-Iahp-Source: harness' "http://127.0.0.1:$port/health" 2>/dev/null | grep -q '"ok"'; then
      ready=1; break
    fi
    sleep 0.25
  done
  [[ "$ready" == 1 ]] || { printf '  FAIL  %s — the server bound %s but never answered /health\n' "$label" "$port"; return 2; }
  return 0
}

# --- the overlays and the mutations ---------------------------------------------
# Each mutating pass gets an OVERLAY of exactly the three library files the guard reads, so the
# working tree is never edited and no pass can be contaminated by another's mutation. The
# overlay is what `--repo` points at: `skills/AGENTS.md`, `skills/claim/SKILL.md`, and `_shared/` holding the
# tool plus the `server_marker` it imports.
make_overlay() {  # make_overlay <label> <dest> -> 0
  local label="$1" dest="$2"
  rm -rf "$dest"; mkdir -p "$dest/skills/claim" "$dest/_shared" || return 2
  cp "$REPO/skills/AGENTS.md" "$dest/skills/AGENTS.md" || return 2
  cp "$REPO/skills/claim/SKILL.md" "$dest/skills/claim/SKILL.md" || return 2
  cp "$REPO/_shared/project_asks.py" "$dest/_shared/project_asks.py" || return 2
  cp "$REPO/_shared/server_marker.py" "$dest/_shared/server_marker.py" || return 2
  return 0
}

apply_mutation() {  # apply_mutation <overlay> <name> -> 0 applied, 2 could not apply
  "$PY" - "$1" "$2" <<'PY'
import re, sys
overlay, name = sys.argv[1:3]

# The marker bullet, as the entry point carries it today.
LINE = ("2. **A registered project leaves a marker: if `.iahp/marker.json` exists in the project, "
        "read it before planning work** — it says an iahp server manages this project, and it "
        "carries the server's address, the coordination ledger's path and the two things this "
        "project is asked to do; `skills/claim/SKILL.md § Act on the marker` is the procedure, and it is "
        "two commands. The substance lives in the marker, not here, so what it asks for can "
        "change without an edit to this file. **No marker means nothing to do** — say so and "
        "move on; do not go looking for one.\n")


def sub_once(path, before, after, what):
    try:
        text = open(path).read()
    except OSError as exc:
        sys.stderr.write("cannot read %s: %s\n" % (path, exc)); raise SystemExit(2)
    found = text.count(before)
    if found != 1:
        sys.stderr.write("%s: %s appears %d time(s), exactly 1 required\n"
                         % (path, what, found))
        raise SystemExit(2)
    open(path, "w").write(text.replace(before, after))
    print("%s: %s" % (name, what))


agents = overlay + "/skills/AGENTS.md"
skill = overlay + "/skills/claim/SKILL.md"
tool = overlay + "/_shared/project_asks.py"

if name == "entry-point-without-the-line":
    sub_once(agents, LINE, "2. You have the purpose. Pick your skill.\n",
             "removed the marker bullet from skills/AGENTS.md § What to do now")
elif name == "skill-without-the-act":
    text = open(skill).read()
    m = re.search(r"^## Act on the marker.*?(?=^## )", text, re.M | re.S)
    if not m:
        sys.stderr.write("skills/claim/SKILL.md has no `## Act on the marker` section to remove\n")
        raise SystemExit(2)
    open(skill, "w").write(text[:m.start()] + text[m.end():])
    print("%s: removed § Act on the marker from skills/claim/SKILL.md" % name)
elif name == "daemon-where-the-server-cannot-see":
    sub_once(tool, '    path = Path(project) / RECIPE_BASENAME\n',
             '    path = Path(project) / ".iahp" / RECIPE_BASENAME  # MUTANT: a recipe the\n'
             '    # server does not discover. This is the defect.\n',
             "write_recipe now writes .iahp/daemon.json")
elif name == "post-writes-nothing":
    sub_once(tool,
             "    p = Path(path)\n    try:\n        p.parent.mkdir(parents=True, exist_ok=True)\n",
             "    # MUTANT: the block is never written; the caller is told it was. This is the\n"
             "    # defect — an agent that posts and sees success, and nobody else sees anything.\n"
             "    if True:\n        return True, f\"posted a block in {path}\"\n\n"
             "    p = Path(path)\n    try:\n        p.parent.mkdir(parents=True, exist_ok=True)\n",
             "post_block reports success without writing")
else:
    sys.stderr.write("unknown mutation %r\n" % (name,))
    raise SystemExit(2)
PY
}

# --- the passes ------------------------------------------------------------------
# `mutation:assertion` — the assertion the mutation is REQUIRED to turn red.
run_pass() {  # run_pass <label> <url> <fixroot> <want> -> the driver's own exit code
  local label="$1" url="$2" fixroot="$3" want="${4:-}"
  local repo out rc freed
  case "$label" in
    clean) repo="$REPO" ;;
    *)     repo="$ROOT/$label-overlay"
           make_overlay "$label" "$repo" || return 2
           if ! apply_mutation "$repo" "$label" >"$OUT/$label-mutation.txt" 2>&1; then
            printf '  FAIL  %s — %s\n' "$label" \
              "$(grep -v '^$' "$OUT/$label-mutation.txt" | head -1) — a red-proof that quietly proves nothing is worse than none"
            return 3
          fi
           ok "the $label mutation applied to an overlay of the library files — $(head -1 "$OUT/$label-mutation.txt")"
           ;;
  esac
  out="$OUT/$label"; mkdir -p "$out" || return 2
  printf '\n== %s ==\n' "$label"
  "$PY" "$DRIVER" --url "$url" \
    --project "$fixroot/declared/$label" \
    --unmanaged "$fixroot/scanroot/$label/unmanaged" \
    --repo "$repo" --session "$SESSION" --out "$out" >"$out/driver.txt" 2>&1
  rc=$?
  sed 's/^/    /' "$out/driver.txt"
  RUN_TALLY="$(grep -oE '[0-9]+ passed, [0-9]+ failed' "$out/driver.txt" | tail -1)"
  return "$rc"
}

want_of() {
  case "$1" in
    entry-point-without-the-line)     echo 'structural/entry-point-carries-the-line' ;;
    skill-without-the-act)            echo 'structural/skill-carries-the-act' ;;
    daemon-where-the-server-cannot-see) echo 'daemon/the-server-discovers-it' ;;
    post-writes-nothing)              echo 'ledger/a-second-reader-finds-the-block' ;;
  esac
}

# --- the run ----------------------------------------------------------------------
printf '\n== fixture ==\n'
PORT="$(harness_port $(( $$ )))" || exit 2
build_fixture "$ROOT" "$PORT" || die2 "the fixture would not build under $ROOT"
ok "the fixture built: a server repo, and a declared + a scan-root-only project per pass (${#PASSES[@]} passes)"
URL="http://127.0.0.1:$PORT"
start_server "$ROOT" "$PORT" setup || exit 2
declare_projects "$URL" "$ROOT" >"$OUT/declare.txt" 2>&1 || die2 "the projects could not be declared — $(head -1 "$OUT/declare.txt")"
ok "$(head -1 "$OUT/declare.txt") — the digest-gated PATCH /config wrote server.managed and server.scanRoots"
rescan "$URL" || die2 "the rescan did not answer"
MISSING=0
for label in "${PASSES[@]}"; do
  [[ -f "$ROOT/declared/$label/.iahp/marker.json" ]] || MISSING=$((MISSING+1))
  [[ -f "$ROOT/scanroot/$label/unmanaged/.iahp/marker.json" ]] || MISSING=$((MISSING+1))
done
if [[ "$MISSING" -eq 0 ]]; then
  ok "one rescan wrote $(( ${#PASSES[@]} * 2 )) markers — every pass's declared and scan-root-only project"
else
  bad "one rescan wrote a marker for every pass's project" "$MISSING of $(( ${#PASSES[@]} * 2 )) are absent"
  GUARD_RC=2
fi

for label in "${PASSES[@]}"; do
  want="$(want_of "$label")"
  [[ "$label" == clean ]] && want=""
  run_pass "$label" "$URL" "$ROOT" "$want"
  rc=$?
  if [[ -z "$want" ]]; then
    if [[ "$rc" -eq 0 ]]; then
      ok "a skill in a marked project registers a daemon the server discovers and a block a second reader finds — $RUN_TALLY (rung: server-http)"
    elif [[ "$rc" -ge 2 ]]; then
      bad "a skill in a marked project acts on both asks" \
        "the check could not run (exit $rc) — see $OUT/clean/driver.txt"
      GUARD_RC=2
    else
      bad "a skill in a marked project acts on both asks" "${RUN_TALLY:-the guard died before printing a tally}"
    fi
    continue
  fi
  broke="$("$PY" -c '
import json, sys
try:
    d = json.load(open(sys.argv[1]))
except Exception:
    print(""); raise SystemExit
print(" ".join(a["id"] for a in d.get("results", []) if not a["ok"]))
' "$OUT/$label/marker-asks.json" 2>/dev/null)"
  if [[ "$rc" -eq 3 ]]; then
    bad "the $label mutation turns $want red" "the mutation did not apply, so it proved nothing"
    GUARD_RC=2
  elif [[ "$rc" -ge 2 ]]; then
    bad "the $label mutation turns $want red" \
      "the check could not run (exit $rc), so the mutation proved nothing — see $OUT/$label/driver.txt"
    GUARD_RC=2
  elif [[ "$rc" -eq 0 ]]; then
    bad "the $label mutation turns $want red" \
      "the guard stayed GREEN with the defect in place — $want cannot see this defect"
  elif [[ " $broke " != *" $want "* ]]; then
    bad "the $label mutation turns $want red" \
      "it went red, but not on $want: it broke [${broke:-nothing}] — $RUN_TALLY"
  else
    ok "the $label mutation turns $want red — one defect, ${broke// /, }"
  fi
done

stop_started
# "FREE" IS POLLED, NOT ASSUMED. `iahp-server.sh stop` asks a process to exit; the socket table
# reads LISTEN until it has, so a check run on the same line as the stop reports a leak on
# every successful run — which is a false alarm in the one place a reader most needs it to be
# true. Ten polls over 2.5s is long enough for a python server to die and short enough that a
# server genuinely wedged is still named.
PORT_STATE="free"
for _ in $(seq 1 10); do
  if [[ -z "$(/usr/sbin/lsof -nP -iTCP:"$PORT" -sTCP:LISTEN 2>/dev/null | head -2 || true)" ]]; then
    PORT_STATE="free"; break
  fi
  PORT_STATE="held"; sleep 0.25
done
if [[ "$PORT_STATE" == held ]]; then
  printf '  cleanup: fixture port %s is still held 2.5s after the stop\n' "$PORT"
  PORT_LEAK="$PORT (still listening)"
fi

OPERATOR_AFTER="$(operator_fingerprint)"
if [[ "$OPERATOR_BEFORE" == "$OPERATOR_AFTER" ]]; then
  ok "the operator's own server on 4247 is untouched — pid:started_at $OPERATOR_AFTER before and after"
else
  bad "the operator's own server on 4247 is untouched" "it read $OPERATOR_BEFORE before and $OPERATOR_AFTER after"
fi
if [[ -n "$PORT_LEAK" ]]; then
  bad "the fixture port was free when the run ended" "$PORT_LEAK"
else
  ok "the fixture port was free when the run ended"
fi

printf '\n%d passed, %d failed — evidence in %s (rung: server-http; no agent rung is configured)\n' \
  "$PASSED" "$FAILED" "$OUT"
for f in "$OUT"/*/marker-asks.json; do
  [[ -f "$f" ]] && printf '  assert  %s\n' "${f#$OUT/}"
done
printf '  NOTE    no configured harness rung can run a language model, so "a real agent obeys these\n'
printf '          instructions" is NOT proven here and is reported to /pm rather than claimed.\n'

if [[ "$GUARD_RC" -eq 2 ]]; then exit 2; fi
if [[ "$FAILED" -ne 0 ]]; then exit 1; fi
exit 0