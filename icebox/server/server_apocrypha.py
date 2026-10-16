#!/usr/bin/env python3
"""server_apocrypha — the pure-logic half of E15.7: list, read and write a
repo's private apocrypha material, and the predicate that keeps it out of
every general listing the rest of the local server exposes.

NOT A SECOND SOURCE OF TRUTH. `_shared/apocrypha.sh` already answers "where
does this repo's private material live" -- keyed off the git COMMON dir with
three shapes (plain repo / worktree / submodule) and an `APOCRYPHA_DIR` env
var that falls back to `<common>/apocrypha` when apocrypha is not cloned. This
module ports that SAME derivation to Python (a Python process has no bash
subshell to `source`) rather than inventing a second answer to "where is this
repo's private material" -- a server and apocrypha.sh disagreeing about that
would make private material unfindable. See apocrypha.sh's own header for the
full rationale; do not re-derive it here. `test-server-apocrypha.sh` asserts
the two agree, not just that each is internally consistent.

See also:
  _shared/apocrypha.sh - the bash original this module mirrors; never diverge
                         on repo-key or directory derivation without updating
                         both.
  _shared/kb_edit.py - the digest()/Stale/os.replace contract this module's write
               path copies the SHAPE of (own WriteConflict class below; no
               import, so this module stays independent of kb/'s flat-import
               constraint -- see docs/internal/E15-server-design.md § 2).
"""
import hashlib
import os
import subprocess


def _apocrypha_root():
    """APOCRYPHA_DIR, read fresh on every call rather than cached at import
    time, so a test (or a config reload) can point it at a different
    directory without reimporting this module -- same freshness contract
    apocrypha.sh gets for free by being sourced per-invocation."""
    return os.environ.get("APOCRYPHA_DIR") or os.path.expanduser("~/src/apocrypha")


def _apocrypha_available():
    return os.path.isdir(os.path.join(_apocrypha_root(), ".git"))


def _git_common_dir(repo):
    """Resolved absolute git common dir for `repo`, or None if `repo` is not
    a git working tree. Mirrors `git rev-parse --git-common-dir`, but run
    with cwd=repo via `-C` rather than relying on the caller's cwd the way
    apocrypha.sh does -- the server fields many repos per process, never a
    single ambient cwd."""
    try:
        proc = subprocess.run(
            ["git", "-C", repo, "rev-parse", "--git-common-dir"],
            capture_output=True, text=True, check=True,
        )
    except (subprocess.CalledProcessError, FileNotFoundError, OSError):
        return None
    out = proc.stdout.strip()
    if not out:
        return None
    common = out if os.path.isabs(out) else os.path.join(repo, out)
    try:
        return os.path.realpath(common)
    except OSError:
        return None


def apocrypha_repo_key(repo):
    """The repo's identity for apocrypha, ported from apocrypha.sh's
    apocrypha_repo_key(). Three shapes -- plain repo, worktree (shares its
    parent's common dir, so already handled), submodule
    (`<super>/.git/modules/<name>`) -- because `basename(dirname(common))`
    alone gets submodule and bare repos wrong (measured on 182 repos per
    apocrypha.sh's header: every submodule on the machine would collide onto
    one key, "modules").

    Returns the key string, or None if `repo` is not a git working tree.
    """
    common = _git_common_dir(repo)
    if common is None:
        return None
    base = os.path.basename(common)
    # Bash: `*/.git/modules/*` -- a substring match on the whole common path,
    # not a parsed-segments check, kept identical here on purpose.
    if "/.git/modules/" in common.replace(os.sep, "/") + "/":
        return base
    if base == ".git":
        return os.path.basename(os.path.dirname(common))
    return base[:-len(".git")] if base.endswith(".git") else base


class NoApocryphaKey(Exception):
    """`repo` is not a git working tree, so it has no apocrypha directory."""


def apocrypha_dir_for(repo):
    """The directory for `repo`'s private material; creates nothing. Raises
    NoApocryphaKey when `repo` has no key.

    IT USED TO FALL BACK TO TMPDIR, and over HTTP that is a different question
    answered confidently. With no key the root became the system temp directory,
    so `list_private()` walked it and returned every file under it, and
    `read_private()` -- whose `_confine()` only checks the path stays inside the
    ROOT it is given -- would hand back the contents of anything in there. On a
    shared machine that is other processes' scratch, served to any caller that
    asked about a non-git path.

    The console never showed it, because it hides `files` when `apocrypha_key`
    is null, so the exposure was reachable only by calling the route directly --
    a mitigation in one client, in front of a server that still computed and
    returned the answer. The refusal belongs here, where every caller inherits
    it (`baseline § Naming One Is a Claim About All`).
    """
    key = apocrypha_repo_key(repo)
    if key is None:
        raise NoApocryphaKey(
            f"{repo!r} is not a git working tree, so it has no apocrypha directory"
        )
    if _apocrypha_available():
        return os.path.join(_apocrypha_root(), "repos", key)
    common = _git_common_dir(repo)
    return os.path.join(common, "apocrypha")


def _confine(root, relpath):
    """The resolved absolute path for `relpath` inside `root`, refusing to
    answer with anything outside it. Checked on the RESOLVED path (not by
    rejecting a `..` substring), so a symlink planted inside the apocrypha
    directory cannot be used to walk out of it either.
    """
    root_real = os.path.realpath(root)
    candidate = os.path.realpath(os.path.join(root, relpath))
    if candidate != root_real and not candidate.startswith(root_real + os.sep):
        raise PermissionError(
            f"{relpath!r} resolves outside this repo's apocrypha directory"
        )
    return candidate


def _digest(path):
    """sha256 of the file's current bytes, or '' if it does not exist --
    mirrors kb_edit.py's digest() exactly, including the empty-string
    convention for "no file yet"."""
    if not os.path.isfile(path):
        return ""
    with open(path, "rb") as fh:
        return hashlib.sha256(fh.read()).hexdigest()


def list_private(repo):
    """Every file under `repo`'s apocrypha directory, as POSIX-style relative
    paths, sorted. An explicit request for apocrypha content -- the whole
    point of this function existing -- and never reachable from a general
    listing path.
    """
    # NO KEY IS NO FILES, not an error: docs/DESIGN.md § Apocrypha wants a project with no
    # key to SAY so, and the route carries `apocrypha_key: null` beside this empty list to
    # tell it apart from "key exists, zero files". Reading or writing still refuses -- there
    # is no directory to confine a path to.
    try:
        root = apocrypha_dir_for(repo)
    except NoApocryphaKey:
        return []
    out = []
    for dirpath, dirnames, filenames in os.walk(root):
        # apocrypha's own .git plumbing is not "private material" to browse
        # or edit -- it is the version-control machinery writes go through.
        dirnames[:] = [d for d in dirnames if d != ".git"]
        for name in filenames:
            rel = os.path.relpath(os.path.join(dirpath, name), root)
            out.append(rel.replace(os.sep, "/"))
    return sorted(out)


def read_private(repo, relpath):
    """Read one file, confined to `repo`'s apocrypha directory.

    Returns (content, digest) -- digest is this read's sha256, suitable as
    the `expect_digest` for a later write_private() guarding against a
    concurrent change.

    Raises PermissionError if `relpath` would resolve outside the apocrypha
    directory; FileNotFoundError if it does not exist.
    """
    root = apocrypha_dir_for(repo)
    path = _confine(root, relpath)
    with open(path, "r", encoding="utf-8") as fh:
        content = fh.read()
    return content, _digest(path)


class WriteConflict(Exception):
    """The file changed on disk since `expect_digest` was read. The caller
    reports and re-reads; it never merges -- same contract as kb_edit.py's
    Stale, kept as this module's own class so it has no import dependency on
    kb/ (see module docstring).
    """


def write_private(repo, relpath, content, expect_digest):
    """Write one file, confined to `repo`'s apocrypha directory, REFUSING
    (raising WriteConflict) on a digest mismatch rather than overwriting. A
    concurrent edit made in a terminal must produce a conflict, never a
    silent last-write-wins -- apocrypha's own git history is what resolves a
    real conflict; this function's job is only to never erase one by racing
    it. The write lands in apocrypha's working tree, so `git -C <dir> diff`
    shows it -- this module writes files, it does not become the history.

    `expect_digest=""` means "this file must not already exist" (mirrors
    kb_edit.py's digest() of a missing file).

    Returns the new digest on success.
    """
    root = apocrypha_dir_for(repo)
    path = _confine(root, relpath)
    if _digest(path) != expect_digest:
        raise WriteConflict(f"{relpath} changed on disk -- nothing was written")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        fh.write(content)
    os.replace(tmp, path)  # atomic within a filesystem, same as kb_edit.py
    return _digest(path)


def is_private_path(p):
    """True if `p` denotes apocrypha material by either of apocrypha.sh's two
    rungs: inside the configured APOCRYPHA_DIR, or inside the
    `<common>/apocrypha` fallback used when APOCRYPHA_DIR is not cloned. This
    is the predicate every other listing/response the server builds must run
    every path through before including it -- see test-server-apocrypha.sh's
    population sweep for which of this module's own functions were checked
    against it.
    """
    rp = os.path.realpath(p)
    root = os.path.realpath(_apocrypha_root())
    if rp == root or rp.startswith(root + os.sep):
        return True
    parts = rp.split(os.sep)
    for i in range(len(parts) - 1):
        if parts[i] == ".git" and parts[i + 1] == "apocrypha":
            return True
    return False
