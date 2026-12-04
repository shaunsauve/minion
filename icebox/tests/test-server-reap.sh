#!/usr/bin/env bash
# Calibration for server_reap.py — the pure-logic half of E15.6 (docs/EPICS.md § E15.6):
# worktree-reap.sh's porcelain rows relayed byte-identical, never re-derived, plus the
# preview-then-apply gate that makes an apply unreachable without a preceding preview.
#
#   test-server-reap.sh            builds throwaway fixture repos, asserts, cleans up
#   test-server-reap.sh --mutations   proves the apply-without-preview guard actually guards
#
# Exit 0 = calibration passed. Exit 1 = a case fell the wrong way.
#
# Fixtures carry no worktree of their own (git worktree add / --porcelain's recency, dirty,
# occupied, standing and liveness nets all key off `-n "$wp"`, the worktree path) -- so a branch
# built straight from a direct commit, with no checkout ever created for it, exercises exactly
# the min_unlanded/cherry/quarantine-relabel logic this suite is calibrating, with none of
# test-worktree-reap.sh's aging/IDLE_MINUTES machinery needed to keep those other nets quiet.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PY="${PYTHON_UNDER_TEST:-python3}"
# fixture-root.sh: refuse a fixture root that is, or is inside, a real checkout
. "$HERE/fixture-root.sh"
ROOT="$(fixture_mktemp server-reap-cal test-server-reap)" || exit $?
FAILED=0; PASSED=0
cleanup() { rm -rf "$ROOT"; }
trap cleanup EXIT

export GIT_AUTHOR_DATE="2026-01-01T00:00:00" GIT_COMMITTER_DATE="2026-01-01T00:00:00"
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

assert() {  # assert <label> <expected> <actual>
  if [[ "$2" == "$3" ]]; then PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"
  else FAILED=$((FAILED+1)); printf '  FAIL  %s — expected %s, got %s\n' "$1" "$2" "$3"; fi
}

mkrepo() {  # mkrepo <name> -> a repo on `main` with one commit, no durable-branch ambiguity
  local n="$1"
  git init -q "$ROOT/$n"
  git -C "$ROOT/$n" symbolic-ref HEAD refs/heads/main
  echo seed > "$ROOT/$n/file.txt"
  git -C "$ROOT/$n" add -A && git -C "$ROOT/$n" commit -qm init
}

spent_branch() {  # spent_branch <repo> <branch> -- fully merged into main, no worktree ever made
  local r="$1" b="$2"
  git -C "$ROOT/$r" checkout -q -b "$b"
  echo "$b" >> "$ROOT/$r/file.txt"
  git -C "$ROOT/$r" commit -qam "$b work"
  git -C "$ROOT/$r" checkout -q main
  git -C "$ROOT/$r" merge -q --no-ff "$b" -m "merge $b"
}

unlanded_branch() {  # unlanded_branch <repo> <branch> -- one commit main never got
  local r="$1" b="$2"
  git -C "$ROOT/$r" checkout -q -b "$b" main
  echo "$b" >> "$ROOT/$r/file.txt"
  git -C "$ROOT/$r" commit -qam "$b stranded work"
  git -C "$ROOT/$r" checkout -q main
}

# --- fixture repos, three different shapes ----------------------------------
mkrepo repoA
spent_branch repoA worktree-spent

mkrepo repoB
unlanded_branch repoB worktree-stranded

mkrepo repoC
unlanded_branch repoC worktree-ordinary
unlanded_branch repoC "wip/quarantine/dirty-rescue"

# --- 1. byte-identical relay, the measure E15.6 is proven against ----------
for repo in repoA repoB repoC; do
  direct="$("$HERE/worktree-reap.sh" "$ROOT/$repo" --porcelain)"
  via_module="$(HERE="$HERE" REPO="$ROOT/$repo" "$PY" - <<'PY'
import os, sys
sys.path.insert(0, os.path.join(os.environ["HERE"], "..", "server"))
import server_reap
sys.stdout.write(server_reap.raw(os.environ["REPO"]))
PY
  )"
  assert "rows byte-identical — $repo" "$direct" "$via_module"
done

# --- 2. to_porcelain(rows(repo)) round-trips raw(repo) exactly --------------
for repo in repoA repoB repoC; do
  result="$(HERE="$HERE" REPO="$ROOT/$repo" "$PY" - <<'PY'
import os, sys
sys.path.insert(0, os.path.join(os.environ["HERE"], "..", "server"))
import server_reap
r = os.environ["REPO"]
print("MATCH" if server_reap.to_porcelain(server_reap.rows(r)) == server_reap.raw(r) else "MISMATCH")
PY
  )"
  assert "to_porcelain round-trips rows() — $repo" "MATCH" "$result"
done

# --- 3. quarantine surfaced distinctly, ordinary stranded work is not ------
result="$(HERE="$HERE" REPO="$ROOT/repoC" "$PY" - <<'PY'
import os, sys
sys.path.insert(0, os.path.join(os.environ["HERE"], "..", "server"))
import server_reap
rows = server_reap.rows(os.environ["REPO"])
flagged = {r.branch for r in rows if server_reap.needs_adjudication(r)}
codes = {r.branch: r.code for r in rows}
ok = (
    flagged == {"wip/quarantine/dirty-rescue"}
    and codes.get("wip/quarantine/dirty-rescue") == "quarantine"
    and codes.get("worktree-ordinary") == "unlanded"
)
print("OK" if ok else f"codes={codes} flagged={flagged}")
PY
  )"
assert "quarantine flagged distinctly from ordinary unlanded — repoC" "OK" "$result"

# --- 4. apply() without a preceding preview() is refused --------------------
result="$(HERE="$HERE" REPO="$ROOT/repoA" "$PY" - <<'PY'
import os, sys
sys.path.insert(0, os.path.join(os.environ["HERE"], "..", "server"))
import server_reap
try:
    server_reap.apply(os.environ["REPO"], "never-issued-token")
    print("NOT REFUSED")
except server_reap.PreviewNotFound:
    print("REFUSED")
PY
  )"
assert "apply() without preview() is refused" "REFUSED" "$result"

# --- 5. apply() after preview() passes the gate and returns a result -------
# E15.15 replaced the NotImplementedError this used to assert. The deletion itself is
# proved against real git state in iahp-desktop/tests/test-server-reap-apply.sh; here the claim is
# only that a valid token reaches a result rather than an exception.
result="$(HERE="$HERE" REPO="$ROOT/repoA" "$PY" - <<'PY'
import os, sys
sys.path.insert(0, os.path.join(os.environ["HERE"], "..", "server"))
import server_reap
r = os.environ["REPO"]
pv = server_reap.preview(r)
try:
    res = server_reap.apply(r, pv.token)
    print("APPLIED" if isinstance(res, server_reap.ApplyResult) else f"WRONG TYPE: {type(res)}")
except Exception as e:
    print(f"WRONG EXCEPTION: {type(e).__name__}: {e}")
PY
  )"
assert "apply() with a valid token passes the gate and returns an ApplyResult" "APPLIED" "$result"

# --- 6. a token is scoped to the repo it was issued for --------------------
result="$(HERE="$HERE" REPOA="$ROOT/repoA" REPOB="$ROOT/repoB" "$PY" - <<'PY'
import os, sys
sys.path.insert(0, os.path.join(os.environ["HERE"], "..", "server"))
import server_reap
pv = server_reap.preview(os.environ["REPOA"])
try:
    server_reap.apply(os.environ["REPOB"], pv.token)
    print("NOT REFUSED")
except server_reap.RepoMismatch:
    print("REFUSED")
PY
  )"
assert "apply() refuses a token issued for a different repo" "REFUSED" "$result"

# --- 7. a token is one-time: a second apply() with the same token refuses --
result="$(HERE="$HERE" REPO="$ROOT/repoA" "$PY" - <<'PY'
import os, sys
sys.path.insert(0, os.path.join(os.environ["HERE"], "..", "server"))
import server_reap
r = os.environ["REPO"]
pv = server_reap.preview(r)
server_reap.apply(r, pv.token)
try:
    server_reap.apply(r, pv.token)
    print("NOT REFUSED")
except server_reap.PreviewNotFound:
    print("REFUSED")
PY
  )"
assert "apply() token cannot be reused" "REFUSED" "$result"

# --- mutation coverage: the apply-without-preview guard must be demonstrated
# to fail, not merely assumed to. Mirrors _shared/test-worktree-reap.sh's own
# --mutations pattern: copy the module, remove ONE net, show the case that net
# protects goes the wrong way, never touch the real file.
if [[ "${1:-}" == "--mutations" ]]; then
  mutant_dir="$ROOT/mutant"; mkdir -p "$mutant_dir"
  cp "$HERE/../server/server_reap.py" "$mutant_dir/server_reap.py"
  # Remove the refusal: apply() now treats a bogus token as if preview() had issued it,
  # by substituting a fabricated repo binding instead of raising PreviewNotFound.
  python3 - "$mutant_dir/server_reap.py" "$HERE/worktree-reap.sh" <<'PY'
import sys
p, real_script = sys.argv[1], sys.argv[2]
src = open(p).read()
# The mutant lives in a scratch dir, so its _SHARED_DIR-relative path to worktree-reap.sh
# does not resolve — and apply() now runs that script. Point the copy at the real one:
# the mutation under test is the removed token guard, not where the script lives, and a
# mutant that dies on a missing file demonstrates nothing.
path_needle = '_WORKTREE_REAP = _SHARED_DIR / "worktree-reap.sh"'
assert path_needle in src, "script-path line changed shape — mutation setup is stale"
src = src.replace(path_needle, f'_WORKTREE_REAP = Path({real_script!r})')
needle = (
    "        try:\n"
    "            issued_repo, issued_raw = _tokens.pop(token)\n"
    "        except KeyError:\n"
    "            raise PreviewNotFound(\n"
    "                f\"no preview issued token {token!r} (or it was already used)\"\n"
    "            ) from None\n"
)
# A bogus token is silently treated as valid. The fabricated binding also supplies a raw
# that matches the repo's current state, so the mutant fails at the TOKEN gate rather than
# being caught downstream by the staleness gate — a mutation that trips a different net
# proves that net, not the one it removed.
mutated = (
    "        issued_repo, issued_raw = _tokens.pop(token, (repo, raw(repo)))\n"
)
assert needle in src, "mutation point not found — server_reap.py changed shape"
open(p, "w").write(src.replace(needle, mutated))
PY
  mutant_result="$(HERE="$mutant_dir" REPO="$ROOT/repoA" "$PY" - <<'PY'
import os, sys
sys.path.insert(0, os.environ["HERE"])  # HERE is the mutant dir here; server_reap is stdlib-only
import server_reap
try:
    server_reap.apply(os.environ["REPO"], "never-issued-token")
    print("NOT REFUSED")
except server_reap.PreviewNotFound:
    print("REFUSED")
except Exception:
    # Any OTHER exception means a different net caught it, which does not demonstrate
    # the removed one. Reported as its own string so it cannot be read as a pass.
    print("CAUGHT BY A DIFFERENT NET")
PY
  )"
  assert "MUTANT (guard removed): apply() without preview() wrongly passes" "NOT REFUSED" "$mutant_result"
  echo "  — mutation demonstrated the guard fails without it; real module still used above."
fi

echo
echo "  ${PASSED} passed, ${FAILED} failed."
[[ "$FAILED" -eq 0 ]]
