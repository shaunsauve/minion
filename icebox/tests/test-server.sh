#!/usr/bin/env bash
# test-server — the core E15.1 suite: server_config.py, server_registry.py, and
# iahp_server.py's route loader. NO HTTP and no running server process (T1/T2/T3's own
# proofs are "asserted on function returns, no HTTP needed" — docs/e15-server-design.md
# § Implementation tasks). The HTTP/route-contract behaviour lives in
# test-server-routes.sh, which does start a real server.
#
# Every fixture is a throwaway repo under mktemp, torn down on exit. Nothing here reads
# or writes ~/src, ~/src/apocrypha, or any of the user's 68 real repos.
#
# Exit 0 = every case passed. Exit 1 = at least one fell the wrong way.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PY="${PYTHON_UNDER_TEST:-python3}"
ROOT="$(mktemp -d "${TMPDIR:-/tmp}/server-cal.XXXXXX")"
FAILED=0; PASSED=0
cleanup() { rm -rf "$ROOT"; }
trap cleanup EXIT

assert() {  # assert <label> <expected> <actual>
  if [[ "$2" == "$3" ]]; then PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"
  else FAILED=$((FAILED+1)); printf '  FAIL  %s — expected %s, got %s\n' "$1" "$2" "$3"; fi
}

# A result line comes back as `label\tPASS` or `label\tFAIL: detail`. One assert per
# line keeps a single Python process's failure from hiding every case after it, the
# same reasoning _shared/test-worktree-reap.sh's per-case asserts follow.
run_cases() {  # run_cases <<'PY' ... PY   -- reads python from stdin, asserts each line
  local out line label verdict
  out="$("$PY" - "$@" 2> "$ROOT/stderr.log")"
  local rc=$?
  if [[ -z "$out" ]]; then
    FAILED=$((FAILED+1))
    printf '  FAIL  case block produced no output (exit %s) — stderr:\n' "$rc"
    sed 's/^/    /' "$ROOT/stderr.log"
    return
  fi
  while IFS=$'\t' read -r label verdict; do
    [[ -z "$label" ]] && continue
    if [[ "$verdict" == "PASS" ]]; then
      PASSED=$((PASSED+1)); printf '  ok    %s\n' "$label"
    else
      FAILED=$((FAILED+1)); printf '  FAIL  %s — %s\n' "$label" "$verdict"
    fi
  done <<< "$out"
}

export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

# =============================================================================
# A. server_config.py — T1
# =============================================================================
run_cases <<PY
import sys, os, json, threading
sys.path.insert(0, "$HERE/../server")
import server_config as sc

def report(label, cond, detail=""):
    print(label + "\t" + ("PASS" if cond else ("FAIL: " + detail if detail else "FAIL")))

root = "$ROOT/cfg-resolve"
os.makedirs(root)
with open(os.path.join(root, ".agents.json"), "w") as f:
    json.dump({"server": {"port": 9000}, "pm": {"keep": "me"}}, f)
cs = sc.ConfigStore(root)
r = cs.resolve()
report("resolve(): committed port overrides default", r.config["port"] == 9000)
report("resolve(): sources attributes port to .agents.json", r.sources["port"] == ".agents.json")
report("resolve(): unset keys default and are sourced 'default'",
       r.config["managed"] == [] and r.sources["managed"] == "default")

# patch_hand_keys: reject a non-hand key
try:
    cs.patch_hand_keys(r.digest, {"forgotten": {}})
    report("patch_hand_keys(): refuses a non-hand key (forgotten)", False, "did not raise")
except sc.ApiError as e:
    report("patch_hand_keys(): refuses a non-hand key (forgotten)", e.code == "bad_request", e.code)

# patch_hand_keys: reject a scanRoots entry that is not a directory
try:
    cs.patch_hand_keys(r.digest, {"scanRoots": ["/no/such/dir/at/all"]})
    report("patch_hand_keys(): refuses a non-directory scanRoots entry", False, "did not raise")
except sc.ApiError as e:
    report("patch_hand_keys(): refuses a non-directory scanRoots entry", e.code == "bad_request", e.code)

# foreign-key preservation: "pm" (committed) untouched by a local-file hand-key write
r2 = cs.patch_hand_keys(r.digest, {"scanRoots": [root]})
with open(os.path.join(root, ".agents.json")) as f:
    committed_after = json.load(f)
report("patch_hand_keys(): foreign committed key 'pm' value-identical after write",
       committed_after.get("pm") == {"keep": "me"}, repr(committed_after.get("pm")))
report("patch_hand_keys(): the hand key actually changed", r2.config["scanRoots"] == [root])

# stale digest: must raise, must not write
stale_digest = r.digest  # pre-dates the scanRoots write above
before = open(os.path.join(root, ".agents.local.json")).read()
try:
    cs.patch_hand_keys(stale_digest, {"port": 1234})
    report("patch_hand_keys(): stale digest is refused, not clobbered", False, "did not raise")
except sc.ApiError as e:
    after = open(os.path.join(root, ".agents.local.json")).read()
    report("patch_hand_keys(): stale digest is refused, not clobbered",
           e.code == "stale_config" and after == before, f"code={e.code} unchanged={after==before}")

# two-writer race on the raw primitive (no digest involved): both keys must land
root2 = "$ROOT/cfg-race"
os.makedirs(root2)
cs2 = sc.ConfigStore(root2)
def set_key(k, v):
    cs2._atomic_update_local(lambda data: data.setdefault("server", {}).update({k: v}))
t1 = threading.Thread(target=set_key, args=("scanRoots", [root2]))
t2 = threading.Thread(target=set_key, args=("managed", [root2]))
t1.start(); t2.start(); t1.join(); t2.join()
final = cs2.resolve(force=True).config
report("two-writer race: both concurrently-written keys survive",
       final["scanRoots"] == [root2] and final["managed"] == [root2],
       repr(final))

# write_forgotten / read_forgotten round trip, and None deletes
root3 = "$ROOT/cfg-forgotten"
os.makedirs(root3)
cs3 = sc.ConfigStore(root3)
cs3.write_forgotten("k1", {"at": 1, "watermark": 2})
report("write_forgotten/read_forgotten round-trips", cs3.read_forgotten() == {"k1": {"at": 1, "watermark": 2}})
report("'forgotten' never leaks into the public resolve() surface", "forgotten" not in cs3.resolve().config)
cs3.write_forgotten("k1", None)
report("write_forgotten(key, None) deletes the entry", cs3.read_forgotten() == {})

# reload(): changed-keys diff
root4 = "$ROOT/cfg-reload"
os.makedirs(root4)
cs4 = sc.ConfigStore(root4)
cs4.resolve()  # prime the cache
with open(os.path.join(root4, ".agents.local.json"), "w") as f:
    json.dump({"server": {"port": 7777}}, f)
_, changed = cs4.reload()
report("reload(): reports exactly the changed key", changed == ["port"], repr(changed))

# T-SWEEP-17: `managed` REFUSES NOTHING and the response's `unreachable` map names what
# it could not reach instead. Asserted at the store so a later "make the two fields
# agree" edit has to come back here and say why it decided the declaration should be
# refused — EPICS.md E15.1 asks that a merely-offline managed project survive, and this
# is the line that would stop it.
r5 = cs4.patch_hand_keys(cs4.resolve(force=True).digest, {"managed": ["/no/such/dir/at/all"]})
report("patch_hand_keys(): a managed entry that does not exist is ACCEPTED, not refused "
       "(a declaration may name an offline project)",
       r5.config["managed"] == ["/no/such/dir/at/all"], repr(r5.config.get("managed")))
PY

# =============================================================================
# B. server_registry.py — T2 (the part the epic's met-when is actually about)
# =============================================================================
run_cases <<PY
import sys, os, json, subprocess, time
sys.path.insert(0, "$HERE/../server")
import server_registry as sr
import server_config as sc

def report(label, cond, detail=""):
    print(label + "\t" + ("PASS" if cond else ("FAIL: " + detail if detail else "FAIL")))

def sh(*args, cwd=None):
    subprocess.run(args, cwd=cwd, check=True, capture_output=True)

def mkrepo(path):
    os.makedirs(path, exist_ok=True)
    sh("git", "init", "-q", path)
    sh("git", "-C", path, "config", "user.email", "t@t")
    sh("git", "-C", path, "config", "user.name", "t")
    open(os.path.join(path, "f.txt"), "w").write("seed")
    sh("git", "-C", path, "add", "-A")
    sh("git", "-C", path, "commit", "-qm", "init")

root = "$ROOT/reg"
os.makedirs(root)
scanroot = os.path.join(root, "scanroot")
os.makedirs(scanroot)

# -- identity --
plain = os.path.join(scanroot, "plain")  # inside scanroot: the rescan cycle below needs it findable
mkrepo(plain)
common = sr.git_common_dir(plain)
report("git_common_dir(): resolves a real repo", common.endswith(".git"))
try:
    sr.git_common_dir(os.path.join(root, "not-a-repo-at-all"))
    report("git_common_dir(): raises not_a_repo for a non-repo", False, "did not raise")
except sc.ApiError as e:
    report("git_common_dir(): raises not_a_repo for a non-repo", e.code == "not_a_repo", e.code)

# apocrypha_key() must equal apocrypha.sh's own apocrypha_repo_key() -- called, not re-derived
shell_key = subprocess.run(
    ["bash", "-c", ". '$HERE/../../_shared/apocrypha.sh' && apocrypha_repo_key"],
    cwd=plain, capture_output=True, text=True).stdout.strip()
report("apocrypha_key() matches apocrypha.sh's apocrypha_repo_key() exactly",
       sr.apocrypha_key(plain) == shell_key, f"{sr.apocrypha_key(plain)!r} != {shell_key!r}")

# reachable(): live, and survives a vanished path without raising (the bug this suite
# was written to catch -- GET /projects crashed on an offline project before this fix)
gone = os.path.join(root, "gone")
mkrepo(gone)
gone_common = sr.git_common_dir(gone)
import shutil
shutil.rmtree(gone)
try:
    answer = sr.reachable(gone_common)
    report("reachable(): a vanished path answers False, never raises", answer is False, repr(answer))
except Exception as e:
    report("reachable(): a vanished path answers False, never raises", False, repr(e))

# -- footprints --
report("has_durable_footprint(): false with no footprint", sr.has_durable_footprint(common) is False)
os.makedirs(os.path.join(common, "iahp-claims", "T1"))
open(os.path.join(common, "iahp-claims", "T1", "meta"), "w").write("x")
report("has_durable_footprint(): true once iahp-claims/ exists", sr.has_durable_footprint(common) is True)

n1 = sr.footprint_newest_ns(common)
time.sleep(0.05)
open(os.path.join(common, "iahp-claims", "T1", "meta"), "w").write("y")  # heartbeat rewrite
n2 = sr.footprint_newest_ns(common)
report("footprint_newest_ns(): advances when claim meta is rewritten (heartbeat)", n2 > n1, f"{n1} -> {n2}")

# -- should_register(): the § 4 predicate, each branch --
report("should_register(): declared always True even if forgotten",
       sr.should_register(common, True, {"watermark": 10**18}) is True)
report("should_register(): True when key not in forgotten",
       sr.should_register(common, False, None) is True)
report("should_register(): True when watermark is null",
       sr.should_register(common, False, {"watermark": None}) is True)
report("should_register(): False when newest <= watermark",
       sr.should_register(common, False, {"watermark": n2 + 10**9}) is False)
report("should_register(): True when newest > watermark",
       sr.should_register(common, False, {"watermark": n1 - 1}) is True)

# -- discovery: one level deep, plus submodules --
outer = os.path.join(scanroot, "outer")
inner = os.path.join(root, "inner-src")  # OUTSIDE scanroot -- only reachable as a submodule
mkrepo(inner)
mkrepo(outer)
try:
    sh("git", "-c", "protocol.file.allow=always", "submodule", "-q", "add", inner, "sub", cwd=outer)
    sh("git", "-C", outer, "commit", "-qm", "add submodule")
    cands = sr.discover_candidates([scanroot])
    names = {os.path.basename(c["path"]) for c in cands}
    report("discover_candidates(): finds the top-level repo", "outer" in names)
    report("discover_candidates(): resolves a submodule through git, not the glob",
           any(c["path"].endswith("outer/sub") for c in cands), repr(names))
except subprocess.CalledProcessError as e:
    report("discover_candidates(): submodule case", False, f"git submodule setup failed: {e}")

# -- the full registry.json cache: corrupt is absent, never fatal --
bad_cache = os.path.join(root, "bad_registry.json")
open(bad_cache, "w").write("{not json")
report("load_registry_cache(): corrupt file reads as absent, not fatal",
       sr.load_registry_cache(bad_cache) == {"taken_at": None, "entries": {}})

# -- the met-when itself: forget survives two rescans, a new footprint brings it back --
cfgdir = os.path.join(root, "cfgdir")
os.makedirs(cfgdir)
cs = sc.ConfigStore(cfgdir)
cache_path = os.path.join(cfgdir, "registry.json")

r1 = sr.rescan([scanroot], [], cs, cache_path)
report("rescan(): registers the repo with a durable footprint (origin=footprint)",
       sr.load_registry_cache(cache_path)["entries"].get(common, {}).get("origin") == "footprint")

fres = sr.forget(common, cs, cache_path)
report("forget(): removes the entry immediately", common not in sr.load_registry_cache(cache_path)["entries"])
report("forget(): the claim store itself is untouched by forget",
       os.path.isdir(os.path.join(common, "iahp-claims", "T1")))

r2 = sr.rescan([scanroot], [], cs, cache_path)
r3 = sr.rescan([scanroot], [], cs, cache_path)
report("rescan() x2 over the SAME footprints: stays forgotten",
       common in r2["skipped_forgotten"] and common in r3["skipped_forgotten"] and
       common not in sr.load_registry_cache(cache_path)["entries"])

time.sleep(0.05)
open(os.path.join(common, "iahp-claims", "T1", "meta"), "w").write("z")  # a NEW agent's heartbeat
r4 = sr.rescan([scanroot], [], cs, cache_path)
report("rescan(): a NEW footprint brings the forgotten repo back",
       common in r4["registered"] and common in sr.load_registry_cache(cache_path)["entries"])

# -- forget refuses a declared project --
cs.write_forgotten(common, None)  # clear from the previous cycle
r5 = sr.rescan([scanroot], [outer], cs, cache_path)  # declare 'outer', not the footprint repo
try:
    sr.forget(sr.git_common_dir(outer), cs, cache_path)
    report("forget(): refuses a declared project", False, "did not raise")
except sc.ApiError as e:
    report("forget(): refuses a declared project", e.code == "bad_request", e.code)

# -- an offline repo is retained, not dropped, by the next rescan --
offline_repo = os.path.join(scanroot, "will-vanish")
mkrepo(offline_repo)
r6 = sr.rescan([scanroot], [outer], cs, cache_path)
offline_common = sr.git_common_dir(offline_repo)
shutil.rmtree(offline_repo)
r7 = sr.rescan([scanroot], [outer], cs, cache_path)
report("rescan(): an unreachable repo is RETAINED, not dropped",
       offline_common in r7["retained_unreachable"] and
       offline_common in sr.load_registry_cache(cache_path)["entries"])

# T-SWEEP-17: and a DECLARED path that reaches nothing is named rather than skipped in
# silence. `retained_unreachable` above is a different failure — an entry the cache keeps
# alive across a rescan that did not find it — and reporting only that one made a
# declaration that never resolved read as a rescan that found everything it was told to.
GHOST = "/no/such/dir/at/all"
r8 = sr.rescan([scanroot], [outer, GHOST], cs, cache_path)
# `.get`, NOT `[...]`: a missing key here would raise and take every later case in this
# block with it, and run_cases() cannot see an assertion that never printed — which would
# make this guard pass by not running.
report("rescan(): a declared path that reaches nothing is NAMED, not silently dropped",
       r8.get("declared_unreachable") == [GHOST], repr(r8.get("declared_unreachable")))
PY

# =============================================================================
# C. iahp_server.py — the validating route loader (T3), failing loud
# =============================================================================
BROKEN="$ROOT/broken-routes"

one_module_dir() {  # one_module_dir <name> <content> -> a fresh dir holding one module
  local dir="$BROKEN/$1"
  mkdir -p "$dir"
  cat > "$dir/mod.py"
  printf '%s' "$dir"
}

refuses() {  # refuses <label> <dir>
  local label="$1" dir="$2" out
  out="$("$PY" -c "
import sys; sys.path.insert(0, '$HERE/../server')
import iahp_server as S
S.load_routes('$dir')
print('NOT_REFUSED')
" 2>&1)"
  if [[ "$out" == "NOT_REFUSED" ]]; then
    FAILED=$((FAILED+1)); printf '  FAIL  %s — loader did not refuse\n' "$label"
  elif [[ "$out" == *"iahp_server: refusing to start"* ]]; then
    PASSED=$((PASSED+1)); printf '  ok    %s\n' "$label"
  else
    FAILED=$((FAILED+1)); printf '  FAIL  %s — unexpected: %s\n' "$label" "$out"
  fi
}

d="$(one_module_dir raises <<'PY'
raise RuntimeError("boom at import")
PY
)"
refuses "loader refuses a module that raises on import" "$d"

d="$(one_module_dir missing_routes <<'PY'
PART = "X"
ERRORS = frozenset()
PY
)"
refuses "loader refuses a module missing ROUTES" "$d"

d="$(one_module_dir unanchored <<'PY'
def h(req): return 200, {}
PART = "X"; ERRORS = frozenset()
ROUTES = [("GET", r"/oops", h)]
PY
)"
refuses "loader refuses an unanchored pattern" "$d"

d="$(one_module_dir bad_signature <<'PY'
def h(req): return 200, {}
PART = "X"; ERRORS = frozenset()
ROUTES = [("GET", r"^/thing/(?P<id>[^/]+)$", h)]
PY
)"
refuses "loader refuses a handler whose signature does not match its named groups" "$d"

mkdir -p "$BROKEN/dup"
cat > "$BROKEN/dup/a.py" <<'PY'
def h(req): return 200, {}
PART = "X"; ERRORS = frozenset()
ROUTES = [("GET", r"^/dup$", h)]
PY
cat > "$BROKEN/dup/b.py" <<'PY'
def h(req): return 200, {}
PART = "X"; ERRORS = frozenset()
ROUTES = [("GET", r"^/dup$", h)]
PY
refuses "loader refuses two modules claiming the same (method, pattern)" "$BROKEN/dup"

mkdir -p "$BROKEN/empty"
refuses "loader refuses an empty routes directory (EMPTY IS A REFUSAL)" "$BROKEN/empty"

# Sanity: the REAL server_routes/ directory this part ships must load cleanly.
out="$("$PY" -c "
import sys; sys.path.insert(0, '$HERE/../server')
import iahp_server as S
mods = S.load_routes('$HERE/../server/server_routes')
table = S.build_dispatch_table(mods)
print(len(table))
" 2>&1)"
if [[ "$out" =~ ^[0-9]+$ ]] && [[ "$out" -ge 1 ]]; then
  PASSED=$((PASSED+1)); printf '  ok    the real server_routes/ directory loads cleanly (%s routes)\n' "$out"
else
  FAILED=$((FAILED+1)); printf '  FAIL  the real server_routes/ directory failed to load: %s\n' "$out"
fi

echo
echo "  ${PASSED} passed, ${FAILED} failed."
[[ "$FAILED" -eq 0 ]]
