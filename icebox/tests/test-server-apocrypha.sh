#!/usr/bin/env bash
# test-server-apocrypha — prove the pure-logic half of E15.7 holds: the server
# derives the SAME apocrypha directory apocrypha.sh does (never a second
# source of truth), a write is confined and digest-guarded against a
# concurrent edit, an edit is visible in apocrypha's own git history, and the
# privacy predicate holds by DEMONSTRATED ABSENCE over a stated population --
# this module's own public functions -- not by a path check or an assurance.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# fixture-root.sh: refuse a fixture root that is, or is inside, a real checkout
. "$HERE/fixture-root.sh"
TMP="$(fixture_mktemp server-apocrypha test-server-apocrypha)" || exit $?; trap 'rm -rf "$TMP"' EXIT
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

# --- fixtures: a throwaway apocrypha repo, never ~/src/apocrypha -----------
APO="$TMP/throwaway-apocrypha"; git init -q -b main "$APO"
git -C "$APO" config user.email t@t; git -C "$APO" config user.name t

PROJECT="$TMP/myrepo"; git init -q -b main "$PROJECT"
git -C "$PROJECT" config user.email t@t; git -C "$PROJECT" config user.name t
echo x > "$PROJECT/f"; git -C "$PROJECT" add -A; git -C "$PROJECT" commit -qm seed
git -C "$PROJECT" worktree add -q -b seat2 "$TMP/seat2" >/dev/null 2>&1
WORKTREE="$TMP/seat2"

SUPER="$TMP/super"; git init -q -b main "$SUPER"
git -C "$SUPER" config user.email t@t; git -C "$SUPER" config user.name t
echo y > "$SUPER/g"; git -C "$SUPER" add -A; git -C "$SUPER" commit -qm seed
git -C "$SUPER" -c protocol.file.allow=always submodule add -q "$PROJECT" sub >/dev/null 2>&1
SUB="$SUPER/sub"

BARE="$TMP/bare.git"; git init -q --bare "$BARE"
ABSENT_APO="$TMP/not-cloned"

export APOCRYPHA_DIR="$APO"
export PYTHONPATH="$HERE/../server${PYTHONPATH:+:$PYTHONPATH}"
export TEST_PROJECT="$PROJECT" TEST_WORKTREE="$WORKTREE" TEST_SUB="$SUB" \
       TEST_BARE="$BARE" TEST_APO="$APO" TEST_ABSENT_APO="$ABSENT_APO" \
       TEST_APOCRYPHA_SH="$HERE/../../_shared/apocrypha.sh"

python3 - <<'PY'
import os, shutil, subprocess, sys, tempfile, inspect

pass_n = 0
fail_n = 0


def ok(name):
    global pass_n
    pass_n += 1
    print(f"  ok   {name}")


def bad(name, expected, actual):
    global fail_n
    fail_n += 1
    print(f"  FAIL {name}\n    expected: {expected}\n    actual:   {actual}")


def is_(name, expected, actual):
    ok(name) if expected == actual else bad(name, expected, actual)


def case(name, fn):
    try:
        fn()
    except NotImplementedError:
        bad(name, "implemented", "NotImplementedError (stub)")
    except Exception as e:  # noqa: BLE001 - a test case, not production code
        bad(name, "no exception", f"{type(e).__name__}: {e}")


import server_apocrypha as M

PROJECT = os.environ["TEST_PROJECT"]
WORKTREE = os.environ["TEST_WORKTREE"]
SUB = os.environ["TEST_SUB"]
BARE = os.environ["TEST_BARE"]
APO = os.environ["TEST_APO"]
ABSENT_APO = os.environ["TEST_ABSENT_APO"]
APOCRYPHA_SH = os.environ["TEST_APOCRYPHA_SH"]


def sh_apocrypha_dir(repo, apo_dir):
    """apocrypha.sh's OWN answer, run the way a human would: sourced, cwd
    set to the repo, APOCRYPHA_DIR set to apo_dir. The cross-check this
    module exists to satisfy -- a server disagreeing with apocrypha.sh about
    one repo's directory is unfindable private material."""
    out = subprocess.run(
        ["/bin/bash", "-c", f". '{APOCRYPHA_SH}'; apocrypha_dir"],
        cwd=repo, capture_output=True, text=True,
        env={**os.environ, "APOCRYPHA_DIR": apo_dir},
    )
    return out.stdout.strip()


print("repo-key shapes (ported from apocrypha.sh, must agree with it)")
case("plain repo key", lambda: is_("plain repo key", "myrepo", M.apocrypha_repo_key(PROJECT)))
case("worktree shares its repo's key", lambda: is_("worktree shares its repo's key",
     M.apocrypha_repo_key(PROJECT), M.apocrypha_repo_key(WORKTREE)))
if os.path.isdir(SUB):
    case("submodule keys by its own name", lambda: is_("submodule keys by its own name",
         "sub", M.apocrypha_repo_key(SUB)))
else:
    ok("(submodule fixture unavailable in this environment)")
case("bare repo drops the .git suffix", lambda: is_("bare repo drops the .git suffix",
     "bare", M.apocrypha_repo_key(BARE)))

print("apocrypha_dir_for agrees with apocrypha.sh (no second source of truth)")
case("directory agrees with apocrypha.sh for a plain repo", lambda: is_(
     "directory agrees with apocrypha.sh for a plain repo",
     sh_apocrypha_dir(PROJECT, APO), M.apocrypha_dir_for(PROJECT)))
case("directory agrees with apocrypha.sh for a worktree", lambda: is_(
     "directory agrees with apocrypha.sh for a worktree",
     sh_apocrypha_dir(WORKTREE, APO), M.apocrypha_dir_for(WORKTREE)))
def _fallback_dir():
    os.environ["APOCRYPHA_DIR"] = ABSENT_APO
    try:
        actual = M.apocrypha_dir_for(PROJECT)
    finally:
        os.environ["APOCRYPHA_DIR"] = APO
    is_("directory falls back to <common>/apocrypha when apocrypha absent",
        sh_apocrypha_dir(PROJECT, ABSENT_APO), actual)


case("directory falls back to <common>/apocrypha when apocrypha absent", _fallback_dir)

print("list/read/write round-trip")
case("list_private is empty before any write", lambda: is_(
     "list_private is empty before any write", [], M.list_private(PROJECT)))


def _roundtrip():
    digest = M.write_private(PROJECT, "notes/session.md", "line one\n", "")
    is_("list_private sees the new file", ["notes/session.md"], M.list_private(PROJECT))
    content, read_digest = M.read_private(PROJECT, "notes/session.md")
    is_("content round-trips byte-for-byte", "line one\n", content)
    is_("digest from write matches digest from read", digest, read_digest)


case("write_private then read_private round-trips", _roundtrip)


def _git_visible():
    # --untracked-files=all: without it git collapses a wholly-untracked
    # directory to one line ("?? repos/"), which would make this check pass
    # on ANY write anywhere under APO rather than on the file actually
    # written -- all() forces the per-file listing the claim is about.
    status = subprocess.run(
        ["git", "-C", APO, "status", "--porcelain", "--untracked-files=all"],
        capture_output=True, text=True,
    ).stdout
    if "notes/session.md" not in status or "myrepo" not in status:
        bad("the write is visible in apocrypha's own git", "notes/session.md untracked/modified",
            status.strip() or "(empty — git status shows nothing)")
    else:
        ok("the write is visible in apocrypha's own git")


_git_visible()


def _conflict():
    # A "concurrent edit made in a terminal": write directly to the file,
    # bypassing write_private, the way a human's $EDITOR would.
    path = os.path.join(M.apocrypha_dir_for(PROJECT), "notes/session.md")
    stale_digest = M._digest(path)
    with open(path, "a", encoding="utf-8") as fh:
        fh.write("a concurrent edit from a terminal\n")
    try:
        M.write_private(PROJECT, "notes/session.md", "clobber attempt\n", stale_digest)
        bad("write_private refuses a stale digest (concurrent edit)",
            "WriteConflict raised", "no exception — the concurrent edit was overwritten")
        return
    except M.WriteConflict:
        pass
    with open(path, "r", encoding="utf-8") as fh:
        survived = fh.read()
    if "a concurrent edit from a terminal" in survived:
        ok("write_private refuses a stale digest (concurrent edit)")
    else:
        bad("write_private refuses a stale digest (concurrent edit)",
            "the concurrent edit's content preserved on disk",
            "concurrent edit lost despite the refusal")


case("write_private refuses a stale digest (concurrent edit)", _conflict)

print("privacy: absence over a stated population")


def _predicate():
    is_("APOCRYPHA_DIR itself is private", True, M.is_private_path(APO))
    is_("a file inside APOCRYPHA_DIR is private", True,
        M.is_private_path(os.path.join(APO, "repos", "myrepo", "notes", "session.md")))
    is_("the project repo's own tracked file is not private", False,
        M.is_private_path(os.path.join(PROJECT, "f")))
    common = subprocess.run(
        ["git", "-C", PROJECT, "rev-parse", "--git-common-dir"],
        capture_output=True, text=True,
    ).stdout.strip()
    common = common if os.path.isabs(common) else os.path.join(PROJECT, common)
    is_("the <common>/apocrypha fallback shape is private even when unused",
        True, M.is_private_path(os.path.join(common, "apocrypha", "x")))


case("is_private_path recognizes APOCRYPHA_DIR and the fallback shape", _predicate)


def _population_sweep():
    """THE PRIVACY PROOF: enumerate this module's own public functions (the
    stated population -- widen it to every endpoint once endpoints exist),
    call each, and show which ones CAN surface apocrypha content and which
    structurally CANNOT, by their return type rather than by a path
    convention. Only read_private is an explicit request for content, so
    only it is expected to carry the secret string in its result."""
    SECRET = "sk-nobody-should-see-this-marker"
    M.write_private(PROJECT, "secret.md", SECRET + "\n", M._digest(
        os.path.join(M.apocrypha_dir_for(PROJECT), "secret.md")))

    public = sorted(
        name for name, fn in vars(M).items()
        if not name.startswith("_") and inspect.isfunction(fn)
        and fn.__module__ == M.__name__
    )
    expected_population = [
        "apocrypha_dir_for", "apocrypha_repo_key", "is_private_path",
        "list_private", "read_private", "write_private",
    ]
    print(f"    population: {public}")
    is_("population is exactly the module's six public functions",
        expected_population, public)

    def probe(name):
        if name == "apocrypha_repo_key":
            return str(M.apocrypha_repo_key(PROJECT))
        if name == "apocrypha_dir_for":
            return str(M.apocrypha_dir_for(PROJECT))
        if name == "list_private":
            return str(M.list_private(PROJECT))
        if name == "read_private":
            content, digest = M.read_private(PROJECT, "secret.md")
            return content + digest
        if name == "write_private":
            return str(M.write_private(PROJECT, "secret.md", SECRET + "\n",
                       M._digest(os.path.join(M.apocrypha_dir_for(PROJECT), "secret.md"))))
        if name == "is_private_path":
            return str(M.is_private_path(os.path.join(M.apocrypha_dir_for(PROJECT), "secret.md")))
        raise AssertionError(f"unclassified public function: {name} — "
                              "widen expected_population and classify it before trusting this sweep")

    can_leak = {"read_private"}
    for name in public:
        result = probe(name)
        leaks = SECRET in result
        should_leak = name in can_leak
        label = f"{name}: {'can' if should_leak else 'cannot'} return apocrypha content"
        is_(label, should_leak, leaks)


def _no_key_refuses():
    """A path that is not a git working tree has NO apocrypha directory, and must not be
    answered with the system temp directory.

    This is the one case where falling back is a data exposure rather than a convenience:
    with TMPDIR as the root, `list_private` walks it and returns every file under it, and
    `read_private`'s confinement check only keeps a path INSIDE the root it was handed --
    so anything in there, including another process's scratch, comes back to any caller
    that asked about a non-git path. Only the console hid it, by not showing `files` when
    the key is null, which is a mitigation in one client in front of a server that still
    computed the answer.
    """
    outside = tempfile.mkdtemp(prefix="apo-notgit-")
    planted = os.path.join(os.environ.get("TMPDIR", "/tmp"), "apo-probe-not-mine.txt")
    with open(planted, "w") as fh:
        fh.write("CONTENT THAT IS NOT THIS REPO'S APOCRYPHA\n")
    try:
        is_("a non-git path has no key", None, M.apocrypha_repo_key(outside))
        is_("list_private answers EMPTY for it, never the temp directory's contents",
            [], M.list_private(outside))
        try:
            M.read_private(outside, os.path.basename(planted))
            leaked = True
        except M.NoApocryphaKey:
            leaked = False
        except Exception:
            leaked = False
        is_("read_private REFUSES rather than reading a file outside any repo", False, leaked)
        try:
            M.apocrypha_dir_for(outside)
            answered = True
        except M.NoApocryphaKey:
            answered = False
        is_("apocrypha_dir_for refuses to name a directory at all", False, answered)
    finally:
        os.path.exists(planted) and os.remove(planted)
        shutil.rmtree(outside, ignore_errors=True)


case("a path with no apocrypha key is refused, not answered with TMPDIR", _no_key_refuses)

case("population sweep: only read_private can return apocrypha content", _population_sweep)

print(f"\n{pass_n} passed, {fail_n} failed")
sys.exit(0 if fail_n == 0 else 1)
PY
exit $?
