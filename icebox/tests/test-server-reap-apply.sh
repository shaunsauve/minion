#!/usr/bin/env bash
# E15.15 — a reap applied THROUGH THE SERVER deletes exactly what its preview named, refuses a
# preview the repo has moved under, and cannot delete a quarantine row at all.
#
#   test-server-reap-apply.sh     builds throwaway fixture repos, asserts, cleans up
#
# Exit 0 = every case fell the right way. Exit 1 = one did not.
#
# WHY THIS IS A SEPARATE SUITE FROM test-server-reap.sh. That one calibrates the RELAY and the
# GATE and never deletes anything, which is what let it run against fixtures casually. This one
# deletes. Everything it touches is a repo it created under its own mktemp root, and the one
# assertion that would be worth faking — "nothing else went" — is made by enumerating the repo's
# whole branch list before and after, not by checking that the target is absent. A deletion
# proven only by its target's absence is half a proof; the half that matters is collateral.
#
# NEVER RUN AGAINST A REAL REPO. Every path below is under $ROOT.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PY="${PYTHON_UNDER_TEST:-python3}"
# fixture-root.sh: refuse a fixture root that is, or is inside, a real checkout
. "$HERE/fixture-root.sh"
ROOT="$(fixture_mktemp server-reap-apply test-server-reap-apply)" || exit $?
FAILED=0; PASSED=0
cleanup() { rm -rf "$ROOT"; }
trap cleanup EXIT

export GIT_AUTHOR_DATE="2026-01-01T00:00:00" GIT_COMMITTER_DATE="2026-01-01T00:00:00"
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

assert() {  # assert <label> <expected> <actual>
  if [[ "$2" == "$3" ]]; then PASSED=$((PASSED+1)); printf '  ok    %s\n' "$1"
  else FAILED=$((FAILED+1)); printf '  FAIL  %s — expected %s, got %s\n' "$1" "$2" "$3"; fi
}

mkrepo() {
  local n="$1"
  git init -q "$ROOT/$n"
  git -C "$ROOT/$n" symbolic-ref HEAD refs/heads/main
  echo seed > "$ROOT/$n/file.txt"
  git -C "$ROOT/$n" add -A && git -C "$ROOT/$n" commit -qm init
}

spent_branch() {  # fully merged into main — the reapable shape
  local r="$1" b="$2"
  git -C "$ROOT/$r" checkout -q -b "$b"
  echo "$b" >> "$ROOT/$r/file.txt"
  git -C "$ROOT/$r" commit -qam "$b work"
  git -C "$ROOT/$r" checkout -q main
  git -C "$ROOT/$r" merge -q --no-ff "$b" -m "merge $b"
}

spent_worktree() {  # a spent branch that also has a real checkout — so the apply must
                    # remove a WORKTREE, not just delete a ref
  local r="$1" b="$2"
  spent_branch "$r" "$b"
  git -C "$ROOT/$r" worktree add -q "$ROOT/$r-wt-$b" "$b"
}

squash_landed_branch() {  # the discriminating fixture: its content is on main under a NEW
                          # sha, so `git rev-list` counts it as unlanded while `git cherry`
                          # marks it already landed. A re-derivation calls this stranded.
  local r="$1" b="$2"
  git -C "$ROOT/$r" checkout -q -b "$b" main
  echo "$b-one" >> "$ROOT/$r/file.txt"
  git -C "$ROOT/$r" commit -qam "$b part one"
  echo "$b-two" >> "$ROOT/$r/file.txt"
  git -C "$ROOT/$r" commit -qam "$b part two"
  git -C "$ROOT/$r" checkout -q main
  git -C "$ROOT/$r" merge -q --squash "$b" >/dev/null
  git -C "$ROOT/$r" commit -qm "squash $b"
}

unlanded_branch() {  # one commit main never got — must survive every apply
  local r="$1" b="$2"
  git -C "$ROOT/$r" checkout -q -b "$b" main
  echo "$b" >> "$ROOT/$r/file.txt"
  git -C "$ROOT/$r" commit -qam "$b stranded work"
  git -C "$ROOT/$r" checkout -q main
}

branches() {  # every branch, sorted, one per line — the collateral instrument
  git -C "$ROOT/$1" for-each-ref --format='%(refname:short)' refs/heads | sort
}

worktrees() {  # every worktree path, sorted — the other half of A44's read-back
  git -C "$ROOT/$1" worktree list --porcelain | sed -n 's/^worktree //p' | sort
}

# A freshly-created worktree is held by the reaper's recency net ("touched 0m ago — assume
# someone is working in it"), which is correct in the field and makes a worktree unreapable
# in a test that just built one. REAP_IDLE_MINUTES is that net's own documented override, so
# the fixture lowers the threshold rather than ageing the directory or stubbing the net.
export REAP_IDLE_MINUTES=0

# =============================================================================
# 1. The happy path: apply deletes exactly the preview's reapable set
# =============================================================================
mkrepo repoA
spent_branch   repoA worktree-spent-one
spent_branch   repoA worktree-spent-two
unlanded_branch repoA keep-me-unlanded

before="$(branches repoA)"
result="$(HERE="$HERE" REPO="$ROOT/repoA" "$PY" - <<'PY'
import os, sys
sys.path.insert(0, os.path.join(os.environ["HERE"], "..", "server"))
import server_reap
r = os.environ["REPO"]
pv = server_reap.preview(r)
approved = sorted(x.branch for x in pv.rows if x.verdict == "reapable")
res = server_reap.apply(r, pv.token)
print("APPROVED:" + ",".join(approved))
print("REAPED:" + ",".join(sorted(x.branch for x in res.reaped)))
print("UNEXPECTED:" + ",".join(sorted(x.branch for x in res.unexpected)))
PY
)"
after="$(branches repoA)"
approved="$(sed -n 's/^APPROVED://p' <<<"$result")"
reaped="$(sed -n 's/^REAPED://p' <<<"$result")"
unexpected="$(sed -n 's/^UNEXPECTED://p' <<<"$result")"

assert "the preview approved both spent branches" "worktree-spent-one,worktree-spent-two" "$approved"
assert "apply reports reaping exactly those" "worktree-spent-one,worktree-spent-two" "$reaped"
assert "apply reports no unexpected deletions" "" "$unexpected"

# The claim above is the server's. These two are git's.
gone="$(comm -23 <(echo "$before") <(echo "$after") | tr '\n' ',' | sed 's/,$//')"
assert "git agrees exactly those branches are gone" "worktree-spent-one,worktree-spent-two" "$gone"
survived="$(echo "$after" | tr '\n' ',' | sed 's/,$//')"
assert "the unlanded branch and main survived — collateral enumerated, not assumed" \
  "keep-me-unlanded,main" "$survived"

# =============================================================================
# 1b. A WORKTREE, not just a ref. A44's read-back names "the repo's full branch AND
#     worktree list"; a fixture with no worktree proves only half the deletion path, and
#     the worktree half is the one with the `git worktree remove` refusals behind it.
# =============================================================================
mkrepo repoW
spent_worktree  repoW worktree-with-checkout
unlanded_branch repoW keep-me-w

wt_before="$(worktrees repoW)"
# Precondition, not a product claim: an abort rather than a counted check. A fixture that
# failed to build is a broken suite, and reporting it alongside product failures both inflates
# the test population and buries the real signal.
[[ "$(echo "$wt_before" | wc -l | tr -d ' ')" == "2" ]] || {
  echo "  ABORT  repoW has no second worktree — § 1b would be vacuous" >&2; exit 1; }
result="$(HERE="$HERE" REPO="$ROOT/repoW" "$PY" - <<'PY'
import os, sys
sys.path.insert(0, os.path.join(os.environ["HERE"], "..", "server"))
import server_reap
r = os.environ["REPO"]
pv = server_reap.preview(r)
res = server_reap.apply(r, pv.token)
print("REAPED:" + ",".join(sorted(x.branch for x in res.reaped)))
print("UNEXPECTED:" + ",".join(sorted(x.branch for x in res.unexpected)))
PY
)"
assert "apply reaped the branch that had a checkout" \
  "worktree-with-checkout" "$(sed -n 's/^REAPED://p' <<<"$result")"
assert "apply reports no unexpected deletions (worktree case)" \
  "" "$(sed -n 's/^UNEXPECTED://p' <<<"$result")"
assert "git agrees the worktree is gone, not merely the ref" \
  "1" "$(worktrees repoW | wc -l | tr -d ' ')"
assert "the worktree's directory is actually removed from disk" \
  "absent" "$([[ -d "$ROOT/repoW-wt-worktree-with-checkout" ]] && echo present || echo absent)"
assert "the unlanded branch survived the worktree reap" \
  "keep-me-w,main" "$(branches repoW | tr '\n' ',' | sed 's/,$//')"

# =============================================================================
# 2. Staleness: the repo moves between preview and apply, and the apply refuses
# =============================================================================
mkrepo repoB
spent_branch   repoB worktree-spent-b
unlanded_branch repoB keep-me-b

before_b="$(branches repoB)"
result="$(HERE="$HERE" REPO="$ROOT/repoB" ROOTDIR="$ROOT" "$PY" - <<'PY'
import os, subprocess, sys
sys.path.insert(0, os.path.join(os.environ["HERE"], "..", "server"))
import server_reap
r = os.environ["REPO"]
pv = server_reap.preview(r)
# The repo moves under the preview: a NEW spent branch appears that the operator never saw.
# This is the shape that matters — an apply trusting the stale preview would delete something
# nobody approved.
subprocess.run(["git", "-C", r, "checkout", "-q", "-b", "worktree-appeared-later"], check=True)
subprocess.run(["git", "-C", r, "commit", "-q", "--allow-empty", "-m", "later"], check=True)
subprocess.run(["git", "-C", r, "checkout", "-q", "main"], check=True)
subprocess.run(["git", "-C", r, "merge", "-q", "--no-ff", "worktree-appeared-later",
                "-m", "merge later"], check=True)
try:
    server_reap.apply(r, pv.token)
    print("APPLIED — NOT REFUSED")
except server_reap.StalePreview as e:
    print("REFUSED")
    print("REASON:" + str(e))
except Exception as e:
    print(f"WRONG EXCEPTION: {type(e).__name__}")
PY
)"
after_b="$(branches repoB)"
assert "a repo that moved between preview and apply is refused" \
  "REFUSED" "$(grep -c '^REFUSED$' <<<"$result" | tr -d ' ' | sed 's/^1$/REFUSED/')"
# The refusal must NAME what moved — a bare "stale" sends the operator back with no idea
# whether something they approved vanished or something new appeared.
reason="$(sed -n 's/^REASON://p' <<<"$result")"
case "$reason" in
  *"newly listed: worktree-appeared-later"*) assert "the refusal names what moved" "named" "named" ;;
  *) assert "the refusal names what moved" "named" "not named: $reason" ;;
esac
# Compare for DELETIONS only. The drift this test introduces is itself a new branch, so an
# equality check would flag the test's own fixture move as a product failure — the assertion
# has to contain the case it is actually about, which is "nothing went", not "nothing changed".
deleted_b="$(comm -23 <(echo "$before_b") <(echo "$after_b") | tr '\n' ',' | sed 's/,$//')"
assert "a refused apply deleted nothing at all" "" "$deleted_b"

# A stale token is consumed: retrying it is refused as a missing preview, not re-evaluated.
retry="$(HERE="$HERE" REPO="$ROOT/repoB" "$PY" - <<'PY'
import os, subprocess, sys
sys.path.insert(0, os.path.join(os.environ["HERE"], "..", "server"))
import server_reap
r = os.environ["REPO"]
pv = server_reap.preview(r)
subprocess.run(["git", "-C", r, "commit", "-q", "--allow-empty", "-m", "drift"], check=True)
try:
    server_reap.apply(r, pv.token)
except server_reap.StalePreview:
    pass
try:
    server_reap.apply(r, pv.token)
    print("REUSABLE")
except server_reap.PreviewNotFound:
    print("CONSUMED")
except Exception as e:
    print(f"WRONG EXCEPTION: {type(e).__name__}")
PY
)"
assert "a token consumed by a stale refusal cannot be retried" "CONSUMED" "$retry"

# -- 2b. the OTHER move the part names: a worktree goes dirty between preview and apply --
# E15.15's PROVEN BY names two ways to move the repo — "add a commit to a candidate branch,
# dirty a worktree". A gate proven against only the first is proven against half the case,
# and the dirty one is the one a live session actually produces.
mkrepo repoE
spent_worktree repoE worktree-goes-dirty
wt_before_e="$(worktrees repoE)"
br_before_e="$(branches repoE)"
result="$(HERE="$HERE" REPO="$ROOT/repoE" DIRTY="$ROOT/repoE-wt-worktree-goes-dirty" "$PY" - <<'PY'
import os, sys
sys.path.insert(0, os.path.join(os.environ["HERE"], "..", "server"))
import server_reap
r = os.environ["REPO"]
pv = server_reap.preview(r)
approved = sorted(x.branch for x in pv.rows if x.verdict == "reapable")
# The checkout the preview just called disposable now has uncommitted work in it: the
# live-session-checkout-queued-as-reapable case that the reaper preview caught once,
# arriving in the window a token cannot see.
# NO APOSTROPHES IN THIS HEREDOC. It sits inside $( ), where bash scans the body for the
# closing paren and counts quotes it has no business reading — and an apostrophe whose
# partner is swallowed by a double-quoted span opens a string that never closes, failing
# the whole file at EOF with no line number near the cause. Recorded in
# skills/baseline/references/isolation.md; paid for again here on 2026-10-08.
open(os.path.join(os.environ["DIRTY"], "file.txt"), "a").write("someone is working here\n")
try:
    server_reap.apply(r, pv.token)
    print("APPLIED — NOT REFUSED")
except server_reap.StalePreview as e:
    print("REFUSED")
    print("REASON:" + str(e))
except Exception as e:
    print(f"WRONG EXCEPTION: {type(e).__name__}")
print("APPROVED:" + ",".join(approved))
PY
)"
[[ "$(sed -n 's/^APPROVED://p' <<<"$result")" == "worktree-goes-dirty" ]] || {
  echo "  ABORT  the preview did not call the clean checkout reapable — § 2b would be vacuous" >&2
  exit 1; }
assert "a worktree that went dirty between preview and apply is refused" \
  "REFUSED" "$(grep -c '^REFUSED$' <<<"$result" | tr -d ' ' | sed 's/^1$/REFUSED/')"
assert "the dirty-worktree refusal deleted no branch" "$br_before_e" "$(branches repoE)"
assert "the dirty-worktree refusal removed no worktree" "$wt_before_e" "$(worktrees repoE)"
assert "the dirty work is still on disk, unharmed" "present" \
  "$(grep -q 'someone is working here' "$ROOT/repoE-wt-worktree-goes-dirty/file.txt" && echo present || echo absent)"

# =============================================================================
# 3. Quarantine: never deletable through this path
# =============================================================================
mkrepo repoC
unlanded_branch repoC wip/quarantine/stashed-work
spent_branch    repoC worktree-spent-c

before_c="$(branches repoC)"
result="$(HERE="$HERE" REPO="$ROOT/repoC" "$PY" - <<'PY'
import os, sys
sys.path.insert(0, os.path.join(os.environ["HERE"], "..", "server"))
import server_reap
r = os.environ["REPO"]
pv = server_reap.preview(r)
quarantined = sorted(x.branch for x in pv.needing_adjudication)
res = server_reap.apply(r, pv.token)
print("QUARANTINED:" + ",".join(quarantined))
print("REAPED:" + ",".join(sorted(x.branch for x in res.reaped)))
PY
)"
after_c="$(branches repoC)"
assert "the preview flags the quarantine branch for adjudication" \
  "wip/quarantine/stashed-work" "$(sed -n 's/^QUARANTINED://p' <<<"$result")"
assert "apply reaped only the ordinary spent branch" \
  "worktree-spent-c" "$(sed -n 's/^REAPED://p' <<<"$result")"
assert "the quarantine branch is still there afterwards, per git" \
  "main,wip/quarantine/stashed-work" "$(echo "$after_c" | tr '\n' ',' | sed 's/,$//')"

# =============================================================================
# 4. The apply acts on the RELAYED rows, never on rows it recomputed (A83)
# =============================================================================
# The discriminating fixture the part names itself: a squash-landed branch. `git rev-list`
# counts SHAs, so it reads as "2 commits not on main" while `git cherry` marks the patch
# already landed. Anything that re-derives a verdict with the cheap check calls this
# stranded and keeps it; the reaper's own second opinion reaps it. Whatever the preview
# says, the apply must agree with THAT — which is the property under test.
mkrepo repoS
squash_landed_branch repoS worktree-squashed
unlanded_branch      repoS keep-me-s
before_s="$(branches repoS)"

result="$(HERE="$HERE" REPO="$ROOT/repoS" "$PY" - <<'PY'
import os, sys
sys.path.insert(0, os.path.join(os.environ["HERE"], "..", "server"))
import server_reap
r = os.environ["REPO"]
pv = server_reap.preview(r)
verdicts = {x.branch: f"{x.verdict}/{x.code}" for x in pv.rows}
res = server_reap.apply(r, pv.token)
print("PREVIEW:" + ",".join(f"{b}={v}" for b, v in sorted(verdicts.items())))
print("REAPED:" + ",".join(sorted(x.branch for x in res.reaped)))
print("UNEXPECTED:" + ",".join(sorted(x.branch for x in res.unexpected)))
PY
)"
preview_s="$(sed -n 's/^PREVIEW://p' <<<"$result")"
reaped_s="$(sed -n 's/^REAPED://p' <<<"$result")"
# The reaper's cherry check is what decides this; the test asserts agreement, not an
# expected answer, because the verdict belongs to the script and re-stating it here would
# be the second copy this whole module exists to avoid.
expected_s="$("$PY" - "$preview_s" <<'PY'
import sys
pairs = dict(p.split("=", 1) for p in sys.argv[1].split(",") if p)
print(",".join(sorted(b for b, v in pairs.items() if v.startswith("reapable/"))))
PY
)"
assert "the squash-landed fixture is classified by the reaper, not re-derived here" \
  "True" "$([[ -n "$preview_s" ]] && echo True || echo False)"
assert "the apply's deletions match the preview's reapable set exactly (squash case)" \
  "$expected_s" "$reaped_s"
assert "no unexpected deletions on the squash case" "" "$(sed -n 's/^UNEXPECTED://p' <<<"$result")"
gone_s="$(comm -23 <(echo "$before_s") <(branches repoS) | tr '\n' ',' | sed 's/,$//')"
assert "git agrees: exactly the preview's reapable set is gone (squash case)" \
  "$expected_s" "$gone_s"

# -- 4b. the absence check: no second classification on the apply path -------------
# A83 asks for the apply path enumerated with its population stated, showing no call that
# re-runs classification. The population is every git-invoking call reachable from apply():
# it calls raw() (the dry run), raw_apply() (the script's own --apply), and nothing else.
apply_git_calls="$("$PY" - "$HERE/../server/server_reap.py" <<'PY'
import ast, sys
tree = ast.parse(open(sys.argv[1]).read())
fn = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "apply")
called = sorted({
    n.func.id for n in ast.walk(fn)
    if isinstance(n, ast.Call) and isinstance(n.func, ast.Name)
})
print(",".join(called))
PY
)"
# The allowed set, each entry justified rather than pasted from the output: `raw` is the
# dry-run relay, `raw_apply` is the script running its own --apply, `_parse` splits the
# script's rows into fields without judging them, `_describe_drift` builds the refusal
# sentence, and the four remaining names are the result and exception constructors. Not one
# of them classifies a branch. A new name appearing here is the finding — it means something
# on the apply path started deciding, which is what this criterion exists to detect.
assert "apply() calls only the two script relays and its own helpers — no classifier" \
  "ApplyResult,PreviewNotFound,RepoMismatch,StalePreview,_describe_drift,_parse,raw,raw_apply" \
  "$apply_git_calls"
subprocess_sites="$(grep -c 'subprocess.run' "$HERE/../server/server_reap.py")"
assert "the module has exactly two subprocess sites: the dry run and the apply" \
  "2" "$subprocess_sites"

# =============================================================================
# 4. RED PROOF: without the staleness gate, the drift case deletes unapproved work
# =============================================================================
# The three greens above say the gate holds. None of them says the gate is doing the holding —
# worktree-reap.sh has its own nets, and a branch that is spent is spent whether or not anyone
# previewed it. So remove ONLY the staleness check from a copy of the module and run the exact
# drift scenario again: if the deletion that was refused above now happens, the refusal above
# was this gate's doing.
if [[ "${1:-}" == "--mutations" ]]; then
  echo
  echo "--- red proof: the staleness gate, removed ---"
  mutant_dir="$ROOT/mutant"; mkdir -p "$mutant_dir"
  cp "$HERE/../server/server_reap.py" "$mutant_dir/server_reap.py"
  "$PY" - "$mutant_dir/server_reap.py" "$HERE/worktree-reap.sh" <<'PY'
import sys
p, real_script = sys.argv[1], sys.argv[2]
src = open(p).read()
path_needle = '_WORKTREE_REAP = _SHARED_DIR / "worktree-reap.sh"'
assert path_needle in src, "script-path line changed shape — mutation setup is stale"
src = src.replace(path_needle, f'_WORKTREE_REAP = Path({real_script!r})')
needle = (
    "    current_raw = raw(repo)\n"
    "    if current_raw != issued_raw:\n"
)
assert needle in src, "staleness check changed shape — mutation setup is stale"
# Trust the preview unconditionally: exactly the "a token proves a preview was ISSUED, not
# that it is still TRUE" defect, reintroduced on purpose.
src = src.replace(needle, "    current_raw = issued_raw\n    if False:\n")
open(p, "w").write(src)
PY

  mkrepo repoD
  spent_branch    repoD worktree-spent-d
  unlanded_branch repoD keep-me-d
  before_d="$(branches repoD)"
  mutant_result="$(HERE="$mutant_dir" REPO="$ROOT/repoD" "$PY" - <<'PY'
import os, subprocess, sys
sys.path.insert(0, os.environ["HERE"])  # HERE is the mutant dir here; server_reap is stdlib-only
import server_reap
r = os.environ["REPO"]
pv = server_reap.preview(r)
subprocess.run(["git", "-C", r, "checkout", "-q", "-b", "worktree-appeared-later"], check=True)
subprocess.run(["git", "-C", r, "commit", "-q", "--allow-empty", "-m", "later"], check=True)
subprocess.run(["git", "-C", r, "checkout", "-q", "main"], check=True)
subprocess.run(["git", "-C", r, "merge", "-q", "--no-ff", "worktree-appeared-later",
                "-m", "merge later"], check=True)
try:
    res = server_reap.apply(r, pv.token)
    print("REAPED:" + ",".join(sorted(x.branch for x in res.reaped)))
    print("UNEXPECTED:" + ",".join(sorted(x.branch for x in res.unexpected)))
except server_reap.StalePreview:
    print("REAPED:still-refused")
    print("UNEXPECTED:")
PY
)"
  after_d="$(branches repoD)"
  deleted_d="$(comm -23 <(echo "$before_d") <(echo "$after_d") | tr '\n' ',' | sed 's/,$//')"
  mutant_reaped="$(sed -n 's/^REAPED://p' <<<"$mutant_result")"
  case "$mutant_reaped" in
    *worktree-appeared-later*)
      assert "MUTANT (staleness gate removed): deletes a branch the preview never named" \
        "harmed" "harmed" ;;
    *)
      assert "MUTANT (staleness gate removed): deletes a branch the preview never named" \
        "harmed" "not harmed — reaped: $mutant_reaped" ;;
  esac
  # And the collateral enumeration is the backstop: even in the harmed run it NAMES the
  # unapproved deletion rather than reporting a clean apply.
  assert "MUTANT: the collateral enumeration still names the unapproved deletion" \
    "worktree-appeared-later" "$(sed -n 's/^UNEXPECTED://p' <<<"$mutant_result")"
  # Report what the mutant REAPED, not the before/after diff: the branch whose deletion is the
  # harm was created mid-run, so it cannot appear in a snapshot taken before the run started.
  echo "  — with the gate removed the drift case reaps [${mutant_reaped}], including one the"
  echo "    preview never named; with the gate, the same case deletes nothing. Real module used above."
fi

echo
echo "  ${PASSED} passed, ${FAILED} failed."
[[ "$FAILED" -eq 0 ]]
